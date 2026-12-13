use std::collections::VecDeque;
use std::io::Cursor;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, TryRecvError};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use rodio::cpal::traits::{DeviceTrait, HostTrait};
use rodio::cpal::{self, Device, SupportedStreamConfig};
use rodio::{Decoder, OutputStream, OutputStreamHandle, Sink};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::sync::Notify;
use tokio_util::sync::CancellationToken;

use crate::tts::{
    split_text_into_sentence_chunks, EdgeTtsClient, ProsodyOptions, TtsError,
    SENTENCE_CHUNK_THRESHOLD_CHARS,
};

#[derive(Debug, Error)]
pub enum AudioError {
    #[error("Dispositivo de áudio não encontrado: {0}")]
    DeviceNotFound(String),
    #[error("Falha ao abrir stream de áudio: {0}")]
    StreamOpen(String),
    #[error("Falha ao decodificar MP3 em memória: {0}")]
    Decode(String),
    #[error("Falha ao iniciar reprodução: {0}")]
    Playback(String),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    pub name: String,
    pub is_default: bool,
    pub is_virtual_cable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioRoutingConfig {
    /// Primary output (e.g. `CABLE Input (VB-Audio Virtual Cable)`). `None` uses system default.
    pub primary_device: Option<String>,
    /// Optional monitoring output (e.g. user headset). `None` disables monitoring sink.
    pub monitor_device: Option<String>,
    /// Gain in [0.0, 2.0], default 1.0.
    pub primary_volume: f32,
    /// Gain in [0.0, 2.0], default 0.85.
    pub monitor_volume: f32,
    /// Instant mute toggle for monitoring output without affecting primary output.
    pub monitor_muted: bool,
}

impl Default for AudioRoutingConfig {
    fn default() -> Self {
        Self {
            primary_device: None,
            monitor_device: None,
            primary_volume: 1.0,
            monitor_volume: 0.85,
            monitor_muted: false,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PlaybackPhase {
    Idle,
    Synthesizing,
    Playing,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QueueItemPreview {
    pub id: u64,
    pub text: String,
    pub voice: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QueueSnapshot {
    pub phase: PlaybackPhase,
    pub current: Option<QueueItemPreview>,
    pub pending_count: usize,
    pub pending_items: Vec<QueueItemPreview>,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone)]
pub struct SpeechJob {
    pub id: u64,
    pub text: String,
    pub voice: String,
    pub prosody: ProsodyOptions,
}

/// Pre-resolved WASAPI/CPAL output device and its default stream config cached in RAM
/// to avoid re-enumerating all system audio endpoints on every spoken phrase.
#[derive(Clone)]
struct ResolvedOutputDevice {
    resolved_name: String,
    device: Device,
    config: SupportedStreamConfig,
}

#[derive(Default)]
struct DeviceCache {
    primary: Option<ResolvedOutputDevice>,
    monitor: Option<ResolvedOutputDevice>,
}

pub struct RoutingState {
    primary_device: Mutex<Option<String>>,
    monitor_device: Mutex<Option<String>>,
    device_cache: Mutex<DeviceCache>,
    primary_volume_bits: AtomicU32,
    monitor_volume_bits: AtomicU32,
    monitor_muted: AtomicBool,
}

impl Default for RoutingState {
    fn default() -> Self {
        Self::new(AudioRoutingConfig::default())
    }
}

impl RoutingState {
    pub fn new(config: AudioRoutingConfig) -> Self {
        Self {
            primary_device: Mutex::new(normalize_device_opt(config.primary_device)),
            monitor_device: Mutex::new(normalize_device_opt(config.monitor_device)),
            device_cache: Mutex::new(DeviceCache::default()),
            primary_volume_bits: AtomicU32::new(clamp_volume(config.primary_volume).to_bits()),
            monitor_volume_bits: AtomicU32::new(clamp_volume(config.monitor_volume).to_bits()),
            monitor_muted: AtomicBool::new(config.monitor_muted),
        }
    }

    pub fn update(&self, config: AudioRoutingConfig) {
        let next_primary = normalize_device_opt(config.primary_device);
        let next_monitor = normalize_device_opt(config.monitor_device);

        let primary_changed = {
            let mut guard = self
                .primary_device
                .lock()
                .expect("primary_device mutex poisoned");
            let changed = *guard != next_primary;
            *guard = next_primary;
            changed
        };

        let monitor_changed = {
            let mut guard = self
                .monitor_device
                .lock()
                .expect("monitor_device mutex poisoned");
            let changed = *guard != next_monitor;
            *guard = next_monitor;
            changed
        };

        if primary_changed || monitor_changed {
            if let Ok(mut cache) = self.device_cache.lock() {
                if primary_changed {
                    cache.primary = None;
                }
                if monitor_changed {
                    cache.monitor = None;
                }
            }
        }

        self.primary_volume_bits
            .store(clamp_volume(config.primary_volume).to_bits(), Ordering::Relaxed);
        self.monitor_volume_bits
            .store(clamp_volume(config.monitor_volume).to_bits(), Ordering::Relaxed);
        self.monitor_muted
            .store(config.monitor_muted, Ordering::Relaxed);
    }

    pub fn invalidate_device_cache(&self) {
        if let Ok(mut cache) = self.device_cache.lock() {
            cache.primary = None;
            cache.monitor = None;
        }
    }

    fn invalidate_slot(&self, is_monitor: bool) {
        if let Ok(mut cache) = self.device_cache.lock() {
            if is_monitor {
                cache.monitor = None;
            } else {
                cache.primary = None;
            }
        }
    }

    pub fn primary_device(&self) -> Option<String> {
        self.primary_device.lock().ok().and_then(|g| g.clone())
    }

    pub fn monitor_device(&self) -> Option<String> {
        self.monitor_device.lock().ok().and_then(|g| g.clone())
    }

    pub fn primary_volume(&self) -> f32 {
        f32::from_bits(self.primary_volume_bits.load(Ordering::Relaxed))
    }

    pub fn effective_monitor_volume(&self) -> f32 {
        if self.monitor_muted.load(Ordering::Relaxed) {
            0.0
        } else {
            f32::from_bits(self.monitor_volume_bits.load(Ordering::Relaxed))
        }
    }

    /// Returns a cached `(Device, SupportedStreamConfig)` or resolves and caches it once.
    fn get_or_resolve_device(&self, is_monitor: bool) -> Result<ResolvedOutputDevice, AudioError> {
        if let Ok(cache) = self.device_cache.lock() {
            let cached = if is_monitor {
                cache.monitor.as_ref()
            } else {
                cache.primary.as_ref()
            };
            if let Some(resolved) = cached {
                return Ok(resolved.clone());
            }
        }

        let target_name = if is_monitor {
            self.monitor_device()
        } else {
            self.primary_device()
        };

        let resolved = resolve_output_device(target_name.as_deref())?;

        if let Ok(mut cache) = self.device_cache.lock() {
            if is_monitor {
                cache.monitor = Some(resolved.clone());
            } else {
                cache.primary = Some(resolved.clone());
            }
        }

        Ok(resolved)
    }

    /// Resolves whether a distinct monitoring sink should be opened without redundant OS scans.
    fn should_open_monitor_sink(&self) -> bool {
        let Some(monitor_name) = self.monitor_device() else {
            return false;
        };

        if let Some(primary_name) = self.primary_device() {
            return !primary_name.eq_ignore_ascii_case(&monitor_name);
        }

        // Primary uses system default; compare against cached resolved primary name (resolving once if needed).
        match self.get_or_resolve_device(false) {
            Ok(primary_resolved) => !primary_resolved
                .resolved_name
                .eq_ignore_ascii_case(&monitor_name),
            Err(_) => true,
        }
    }

    fn warmup_cached_devices(&self) {
        let _ = self.get_or_resolve_device(false);
        if self.monitor_device().is_some() {
            let _ = self.get_or_resolve_device(true);
        }
    }
}

/// Pure, hardware-independent FIFO queue state machine for deterministic testing.
#[derive(Debug, Default)]
pub struct QueueCore {
    pending: VecDeque<SpeechJob>,
    current: Option<QueueItemPreview>,
    phase: PlaybackPhase,
    last_error: Option<String>,
    active_cancel: Option<CancellationToken>,
}

impl Default for PlaybackPhase {
    fn default() -> Self {
        Self::Idle
    }
}

impl QueueCore {
    pub fn enqueue(&mut self, job: SpeechJob) -> QueueSnapshot {
        self.last_error = None;
        self.pending.push_back(job);
        self.snapshot()
    }

    pub fn pop_next(&mut self) -> Option<(SpeechJob, CancellationToken, QueueSnapshot)> {
        let job = self.pending.pop_front()?;
        let token = CancellationToken::new();
        self.current = Some(QueueItemPreview {
            id: job.id,
            text: job.text.clone(),
            voice: job.voice.clone(),
        });
        self.phase = PlaybackPhase::Synthesizing;
        self.last_error = None;
        self.active_cancel = Some(token.clone());
        let snap = self.snapshot();
        Some((job, token, snap))
    }

    pub fn mark_playing(&mut self, job_id: u64) -> Option<QueueSnapshot> {
        if self.current.as_ref().map(|c| c.id) == Some(job_id) {
            self.phase = PlaybackPhase::Playing;
            return Some(self.snapshot());
        }
        None
    }

    pub fn finish_job(&mut self, job_id: u64, error: Option<String>) -> QueueSnapshot {
        if self.current.as_ref().map(|c| c.id) == Some(job_id) {
            self.current = None;
            self.active_cancel = None;
            self.phase = PlaybackPhase::Idle;
            if let Some(err) = error {
                self.last_error = Some(err);
            }
        }
        self.snapshot()
    }

    pub fn stop_all(&mut self) -> QueueSnapshot {
        if let Some(token) = self.active_cancel.take() {
            token.cancel();
        }
        self.pending.clear();
        self.current = None;
        self.phase = PlaybackPhase::Idle;
        self.last_error = None;
        self.snapshot()
    }

    pub fn is_active_or_queued(&self) -> bool {
        self.phase != PlaybackPhase::Idle || !self.pending.is_empty()
    }

    pub fn snapshot(&self) -> QueueSnapshot {
        QueueSnapshot {
            phase: self.phase,
            current: self.current.clone(),
            pending_count: self.pending.len(),
            pending_items: self
                .pending
                .iter()
                .map(|j| QueueItemPreview {
                    id: j.id,
                    text: j.text.clone(),
                    voice: j.voice.clone(),
                })
                .collect(),
            last_error: self.last_error.clone(),
        }
    }
}

#[derive(Clone)]
pub struct AudioEngine {
    routing: Arc<RoutingState>,
    queue: Arc<Mutex<QueueCore>>,
    notify: Arc<Notify>,
    next_job_id: Arc<AtomicU64>,
}

impl Default for AudioEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl AudioEngine {
    pub fn new() -> Self {
        Self {
            routing: Arc::new(RoutingState::default()),
            queue: Arc::new(Mutex::new(QueueCore::default())),
            notify: Arc::new(Notify::new()),
            next_job_id: Arc::new(AtomicU64::new(1)),
        }
    }

    pub fn update_routing(&self, config: AudioRoutingConfig) {
        self.routing.update(config);
        self.warmup_devices();
    }

    pub fn invalidate_device_cache(&self) {
        self.routing.invalidate_device_cache();
    }

    /// Pre-resolves Primary and Monitor WASAPI devices off the UI thread so the first speech starts fast.
    pub fn warmup_devices(&self) {
        let routing = Arc::clone(&self.routing);
        let _ = std::thread::Builder::new()
            .name("ghostspeak-audio-warmup".to_string())
            .spawn(move || {
                routing.warmup_cached_devices();
            });
    }

    pub fn enqueue(&self, text: String, voice: String, prosody: ProsodyOptions) -> QueueSnapshot {
        let id = self.next_job_id.fetch_add(1, Ordering::Relaxed);
        let job = SpeechJob {
            id,
            text,
            voice,
            prosody,
        };
        let snapshot = {
            let mut guard = self.queue.lock().expect("queue mutex poisoned");
            guard.enqueue(job)
        };
        self.notify.notify_one();
        snapshot
    }

    pub fn stop_all(&self) -> QueueSnapshot {
        let mut guard = self.queue.lock().expect("queue mutex poisoned");
        guard.stop_all()
    }

    pub fn snapshot(&self) -> QueueSnapshot {
        let guard = self.queue.lock().expect("queue mutex poisoned");
        guard.snapshot()
    }

    pub fn is_busy(&self) -> bool {
        let guard = self.queue.lock().expect("queue mutex poisoned");
        guard.is_active_or_queued()
    }

    /// Runs the non-blocking background FIFO speech worker loop with sentence chunking,
    /// parallel background prefetching, and pre-resolved Dual-Sink WASAPI playback.
    pub async fn run_worker<F>(self, tts_client: EdgeTtsClient, on_update: F)
    where
        F: Fn(QueueSnapshot) + Send + Sync + 'static,
    {
        loop {
            let next = {
                let mut guard = self.queue.lock().expect("queue mutex poisoned");
                guard.pop_next()
            };

            let Some((job, cancel, synth_snapshot)) = next else {
                self.notify.notified().await;
                continue;
            };

            on_update(synth_snapshot);

            let chunks =
                split_text_into_sentence_chunks(&job.text, SENTENCE_CHUNK_THRESHOLD_CHARS);
            let Some((first_chunk, remaining_chunks)) = chunks.split_first() else {
                let snap = {
                    let mut guard = self.queue.lock().expect("queue mutex poisoned");
                    guard.finish_job(job.id, Some(TtsError::EmptyText.to_string()))
                };
                on_update(snap);
                continue;
            };

            let first_audio = match tts_client
                .synthesize(first_chunk, &job.voice, &job.prosody, &cancel)
                .await
            {
                Ok(bytes) => bytes,
                Err(TtsError::Cancelled) => {
                    let snap = {
                        let mut guard = self.queue.lock().expect("queue mutex poisoned");
                        guard.finish_job(job.id, None)
                    };
                    on_update(snap);
                    continue;
                }
                Err(err) => {
                    let snap = {
                        let mut guard = self.queue.lock().expect("queue mutex poisoned");
                        guard.finish_job(job.id, Some(err.to_string()))
                    };
                    on_update(snap);
                    continue;
                }
            };

            if cancel.is_cancelled() {
                let snap = {
                    let mut guard = self.queue.lock().expect("queue mutex poisoned");
                    guard.finish_job(job.id, None)
                };
                on_update(snap);
                continue;
            }

            if let Some(playing_snap) = {
                let mut guard = self.queue.lock().expect("queue mutex poisoned");
                guard.mark_playing(job.id)
            } {
                on_update(playing_snap);
            }

            let open_monitor = self.routing.should_open_monitor_sink();
            let (primary_tx, primary_rx) = mpsc::channel::<Arc<[u8]>>();
            let (monitor_tx, monitor_rx) = if open_monitor {
                let (tx, rx) = mpsc::channel::<Arc<[u8]>>();
                (Some(tx), Some(rx))
            } else {
                (None, None)
            };

            // Feed chunk 0 immediately so WASAPI playback begins with zero delay.
            let _ = primary_tx.send(Arc::clone(&first_audio));
            if let Some(ref mon_tx) = monitor_tx {
                let _ = mon_tx.send(first_audio);
            }

            // Synthesize any remaining sentence chunks in parallel while chunk 0 is actively playing.
            let prefetch_handle = if !remaining_chunks.is_empty() {
                let rest: Vec<String> = remaining_chunks.to_vec();
                let voice = job.voice.clone();
                let prosody = job.prosody.clone();
                let tts = tts_client.clone();
                let cancel_prefetch = cancel.clone();

                Some(tokio::spawn(async move {
                    let mut prefetch_error: Option<String> = None;
                    for chunk_text in rest {
                        if cancel_prefetch.is_cancelled() {
                            break;
                        }
                        match tts
                            .synthesize(&chunk_text, &voice, &prosody, &cancel_prefetch)
                            .await
                        {
                            Ok(audio_bytes) => {
                                if primary_tx.send(Arc::clone(&audio_bytes)).is_err() {
                                    break;
                                }
                                if let Some(ref mon_tx) = monitor_tx {
                                    let _ = mon_tx.send(audio_bytes);
                                }
                            }
                            Err(TtsError::Cancelled) => break,
                            Err(err) => {
                                prefetch_error = Some(err.to_string());
                                break;
                            }
                        }
                    }
                    // Dropping primary_tx and monitor_tx here signals end-of-stream to playback sinks.
                    prefetch_error
                }))
            } else {
                // Single-chunk phrase: close channels immediately so sinks drain cleanly once finished.
                drop(primary_tx);
                drop(monitor_tx);
                None
            };

            let routing = Arc::clone(&self.routing);
            let cancel_for_play = cancel.clone();
            let play_result = tokio::task::spawn_blocking(move || {
                play_dual_sink_stream(primary_rx, monitor_rx, routing, cancel_for_play)
            })
            .await;

            let prefetch_error = match prefetch_handle {
                Some(handle) => handle.await.ok().flatten(),
                None => None,
            };

            let error_msg = match play_result {
                Ok(Ok(())) => prefetch_error,
                Ok(Err(err)) => Some(err.to_string()),
                Err(join_err) => Some(format!("Audio worker panicked: {join_err}")),
            };

            let done_snap = {
                let mut guard = self.queue.lock().expect("queue mutex poisoned");
                guard.finish_job(job.id, error_msg)
            };
            on_update(done_snap);
        }
    }
}

/// Enumerates all system audio output devices via `cpal` and tags virtual audio cables.
pub fn list_output_devices() -> Result<Vec<AudioDeviceInfo>, AudioError> {
    let host = cpal::default_host();
    let default_name = host
        .default_output_device()
        .and_then(|d| d.name().ok());

    let devices_iter = host
        .output_devices()
        .map_err(|e| AudioError::StreamOpen(e.to_string()))?;

    let mut devices = Vec::new();
    let mut seen = std::collections::HashSet::new();

    for device in devices_iter {
        if let Ok(name) = device.name() {
            if !seen.insert(name.clone()) {
                continue;
            }
            let is_default = default_name.as_deref() == Some(name.as_str());
            let is_virtual_cable = is_virtual_cable_name(&name);
            devices.push(AudioDeviceInfo {
                name,
                is_default,
                is_virtual_cable,
            });
        }
    }

    devices.sort_by(|a, b| {
        b.is_virtual_cable
            .cmp(&a.is_virtual_cable)
            .then_with(|| b.is_default.cmp(&a.is_default))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(devices)
}

pub fn is_virtual_cable_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.contains("cable")
        || lower.contains("vb-audio")
        || lower.contains("virtual")
        || lower.contains("voicemeeter")
}

/// Fault-tolerant start barrier so dual sinks launch in phase without deadlocking if one device fails.
struct SyncStartGate {
    expected: usize,
    state: Mutex<usize>,
    cvar: Condvar,
}

impl SyncStartGate {
    fn new(expected: usize) -> Self {
        Self {
            expected,
            state: Mutex::new(0),
            cvar: Condvar::new(),
        }
    }

    fn arrive_and_wait(&self, timeout: Duration) {
        let mut count = self.state.lock().expect("gate mutex poisoned");
        *count += 1;
        if *count >= self.expected {
            self.cvar.notify_all();
            return;
        }
        let _ = self
            .cvar
            .wait_timeout_while(count, timeout, |c| *c < self.expected);
    }

    fn signal_aborted(&self) {
        let mut count = self.state.lock().expect("gate mutex poisoned");
        *count += 1;
        if *count >= self.expected {
            self.cvar.notify_all();
        }
    }
}

/// Plays a stream of in-memory MP3 chunks simultaneously on Primary and (optionally) Monitor sinks.
/// Opens WASAPI streams once per speech job using cached `(Device, SupportedStreamConfig)`.
fn play_dual_sink_stream(
    primary_rx: Receiver<Arc<[u8]>>,
    monitor_rx: Option<Receiver<Arc<[u8]>>>,
    routing: Arc<RoutingState>,
    cancel: CancellationToken,
) -> Result<(), AudioError> {
    if cancel.is_cancelled() {
        return Ok(());
    }

    let Some(mon_rx) = monitor_rx else {
        return play_single_sink_stream(primary_rx, &routing, false, &cancel, None);
    };

    let gate = Arc::new(SyncStartGate::new(2));

    std::thread::scope(|scope| {
        let primary_gate = Arc::clone(&gate);
        let primary_routing = Arc::clone(&routing);
        let primary_cancel = cancel.clone();

        let primary_handle = scope.spawn(move || {
            play_single_sink_stream(
                primary_rx,
                &primary_routing,
                false,
                &primary_cancel,
                Some(&primary_gate),
            )
        });

        let monitor_gate = Arc::clone(&gate);
        let monitor_routing = Arc::clone(&routing);
        let monitor_cancel = cancel.clone();

        let monitor_handle = scope.spawn(move || {
            play_single_sink_stream(
                mon_rx,
                &monitor_routing,
                true,
                &monitor_cancel,
                Some(&monitor_gate),
            )
        });

        let primary_res = primary_handle
            .join()
            .unwrap_or_else(|_| Err(AudioError::Playback("Thread primária interrompida".into())));
        let monitor_res = monitor_handle
            .join()
            .unwrap_or_else(|_| Err(AudioError::Playback("Thread de monitor interrompida".into())));

        if let Err(ref mon_err) = monitor_res {
            log::warn!("Monitor sink playback warning: {mon_err}");
        }

        // Primary audio output is authoritative; return error only if primary failed.
        primary_res
    })
}

#[allow(deprecated)]
fn open_stream_from_cached_device(
    routing: &RoutingState,
    is_monitor: bool,
) -> Result<(OutputStream, OutputStreamHandle), AudioError> {
    let resolved = routing.get_or_resolve_device(is_monitor)?;
    match OutputStream::try_from_device_config(&resolved.device, resolved.config.clone()) {
        Ok(pair) => Ok(pair),
        Err(first_err) => {
            log::warn!(
                "Cached audio device stream open failed ({first_err}); re-resolving device once"
            );
            routing.invalidate_slot(is_monitor);
            let fresh = routing.get_or_resolve_device(is_monitor)?;
            OutputStream::try_from_device_config(&fresh.device, fresh.config.clone())
                .or_else(|_| OutputStream::try_from_device(&fresh.device))
                .map_err(|e| AudioError::StreamOpen(e.to_string()))
        }
    }
}

fn play_single_sink_stream(
    chunk_rx: Receiver<Arc<[u8]>>,
    routing: &RoutingState,
    is_monitor: bool,
    cancel: &CancellationToken,
    gate: Option<&SyncStartGate>,
) -> Result<(), AudioError> {
    let first_chunk = match chunk_rx.recv() {
        Ok(bytes) => bytes,
        Err(_) => {
            if let Some(g) = gate {
                g.signal_aborted();
            }
            return Ok(());
        }
    };

    let (_stream, stream_handle) = match open_stream_from_cached_device(routing, is_monitor) {
        Ok(pair) => pair,
        Err(err) => {
            if let Some(g) = gate {
                g.signal_aborted();
            }
            return Err(err);
        }
    };

    let sink = match Sink::try_new(&stream_handle) {
        Ok(s) => s,
        Err(err) => {
            if let Some(g) = gate {
                g.signal_aborted();
            }
            return Err(AudioError::Playback(err.to_string()));
        }
    };

    let first_source = match Decoder::new_mp3(Cursor::new(first_chunk)) {
        Ok(src) => src,
        Err(err) => {
            if let Some(g) = gate {
                g.signal_aborted();
            }
            return Err(AudioError::Decode(err.to_string()));
        }
    };

    sink.pause();
    let initial_vol = if is_monitor {
        routing.effective_monitor_volume()
    } else {
        routing.primary_volume()
    };
    sink.set_volume(initial_vol);
    sink.append(first_source);

    if let Some(g) = gate {
        g.arrive_and_wait(Duration::from_millis(250));
    }

    if cancel.is_cancelled() {
        sink.stop();
        return Ok(());
    }

    sink.play();

    let mut channel_closed = false;

    loop {
        if cancel.is_cancelled() {
            sink.stop();
            return Ok(());
        }

        if !channel_closed {
            loop {
                match chunk_rx.try_recv() {
                    Ok(next_bytes) => {
                        let next_source = Decoder::new_mp3(Cursor::new(next_bytes))
                            .map_err(|e| AudioError::Decode(e.to_string()))?;
                        sink.append(next_source);
                    }
                    Err(TryRecvError::Empty) => break,
                    Err(TryRecvError::Disconnected) => {
                        channel_closed = true;
                        break;
                    }
                }
            }
        }

        let live_vol = if is_monitor {
            routing.effective_monitor_volume()
        } else {
            routing.primary_volume()
        };
        sink.set_volume(live_vol);

        if channel_closed && sink.empty() {
            break;
        }

        std::thread::sleep(Duration::from_millis(15));
    }

    Ok(())
}

fn resolve_output_device(target_name: Option<&str>) -> Result<ResolvedOutputDevice, AudioError> {
    let host = cpal::default_host();
    let device = match target_name {
        Some(name) => find_output_device_by_name(&host, name)
            .ok_or_else(|| AudioError::DeviceNotFound(name.to_string()))?,
        None => host
            .default_output_device()
            .ok_or_else(|| AudioError::DeviceNotFound("Dispositivo padrão do sistema".to_string()))?,
    };

    let resolved_name = device
        .name()
        .unwrap_or_else(|_| target_name.unwrap_or("Default").to_string());
    let config = device
        .default_output_config()
        .map_err(|e| AudioError::StreamOpen(e.to_string()))?;

    Ok(ResolvedOutputDevice {
        resolved_name,
        device,
        config,
    })
}

fn find_output_device_by_name(host: &cpal::Host, target: &str) -> Option<Device> {
    let mut devices: Vec<Device> = host.output_devices().ok()?.collect();

    // 1. Exact case-insensitive match first.
    if let Some(idx) = devices.iter().position(|d| {
        d.name()
            .map(|n| n.eq_ignore_ascii_case(target))
            .unwrap_or(false)
    }) {
        return Some(devices.swap_remove(idx));
    }

    // 2. Fallback prefix/substring match (handles legacy truncated VB-Cable names).
    let target_lower = target.to_lowercase();
    devices.into_iter().find(|d| {
        d.name()
            .map(|n| n.to_lowercase().contains(&target_lower))
            .unwrap_or(false)
    })
}

fn clamp_volume(volume: f32) -> f32 {
    if volume.is_nan() {
        1.0
    } else {
        volume.clamp(0.0, 2.0)
    }
}

fn normalize_device_opt(device: Option<String>) -> Option<String> {
    device.and_then(|s| {
        let trimmed = s.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_job(id: u64, text: &str) -> SpeechJob {
        SpeechJob {
            id,
            text: text.to_string(),
            voice: "en-US-AndrewMultilingualNeural".to_string(),
            prosody: ProsodyOptions::default(),
        }
    }

    #[test]
    fn queue_core_preserves_fifo_order_and_transitions() {
        let mut q = QueueCore::default();
        assert_eq!(q.snapshot().phase, PlaybackPhase::Idle);
        assert!(!q.is_active_or_queued());

        let snap1 = q.enqueue(sample_job(1, "First phrase"));
        assert_eq!(snap1.pending_count, 1);
        let snap2 = q.enqueue(sample_job(2, "Second phrase"));
        assert_eq!(snap2.pending_count, 2);

        let (job1, token1, synth_snap) = q.pop_next().expect("job 1 popped");
        assert_eq!(job1.id, 1);
        assert!(!token1.is_cancelled());
        assert_eq!(synth_snap.phase, PlaybackPhase::Synthesizing);
        assert_eq!(synth_snap.pending_count, 1);
        assert_eq!(synth_snap.current.as_ref().unwrap().text, "First phrase");

        let play_snap = q.mark_playing(1).expect("playing state");
        assert_eq!(play_snap.phase, PlaybackPhase::Playing);

        let done_snap = q.finish_job(1, None);
        assert_eq!(done_snap.phase, PlaybackPhase::Idle);
        assert!(done_snap.current.is_none());
        assert_eq!(done_snap.pending_count, 1);

        let (job2, _, _) = q.pop_next().expect("job 2 popped");
        assert_eq!(job2.id, 2);
    }

    #[test]
    fn queue_core_stop_all_cancels_active_token_and_clears_pending() {
        let mut q = QueueCore::default();
        q.enqueue(sample_job(1, "Active"));
        q.enqueue(sample_job(2, "Queued"));

        let (_, active_token, _) = q.pop_next().expect("active job");
        assert!(!active_token.is_cancelled());

        let stopped = q.stop_all();
        assert!(active_token.is_cancelled());
        assert_eq!(stopped.phase, PlaybackPhase::Idle);
        assert_eq!(stopped.pending_count, 0);
        assert!(stopped.current.is_none());
        assert!(!q.is_active_or_queued());
    }

    #[test]
    fn routing_state_clamps_volumes_and_applies_monitor_mute() {
        let routing = RoutingState::new(AudioRoutingConfig {
            primary_device: Some("  CABLE Input (VB-Audio Virtual Cable)  ".into()),
            monitor_device: Some("HyperX Cloud II".into()),
            primary_volume: 3.5,
            monitor_volume: 0.75,
            monitor_muted: false,
        });

        assert_eq!(
            routing.primary_device().as_deref(),
            Some("CABLE Input (VB-Audio Virtual Cable)")
        );
        assert_eq!(routing.primary_volume(), 2.0);
        assert!((routing.effective_monitor_volume() - 0.75).abs() < f32::EPSILON);
        assert!(routing.should_open_monitor_sink());

        routing.update(AudioRoutingConfig {
            primary_device: Some("CABLE Input".into()),
            monitor_device: Some("CABLE Input".into()),
            primary_volume: -1.0,
            monitor_volume: 0.75,
            monitor_muted: true,
        });

        assert_eq!(routing.primary_volume(), 0.0);
        assert_eq!(routing.effective_monitor_volume(), 0.0);
        assert!(!routing.should_open_monitor_sink());
    }

    #[test]
    fn virtual_cable_detector_identifies_vb_cable_and_virtual_sinks() {
        assert!(is_virtual_cable_name("CABLE Input (VB-Audio Virtual Cable)"));
        assert!(is_virtual_cable_name("Voicemeeter Input (VB-Audio)"));
        assert!(is_virtual_cable_name("Virtual Audio Device"));
        assert!(!is_virtual_cable_name("Headphones (Realtek High Definition Audio)"));
    }

    #[test]
    fn sync_start_gate_releases_when_peer_aborts() {
        let gate = Arc::new(SyncStartGate::new(2));
        let peer_gate = Arc::clone(&gate);

        let handle = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(15));
            peer_gate.signal_aborted();
        });

        let start = std::time::Instant::now();
        gate.arrive_and_wait(Duration::from_secs(2));
        assert!(start.elapsed() < Duration::from_millis(500));
        handle.join().unwrap();
    }
}
