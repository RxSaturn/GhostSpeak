use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use msedge_tts::tts::{client::connect, SpeechConfig};
use msedge_tts::voice::{get_voices_list, Voice as MsEdgeVoice};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

pub const OUTPUT_FORMAT: &str = "audio-24khz-48kbitrate-mono-mp3";

/// Cache lifetime for voices_cache.json (24 hours).
const VOICE_CACHE_TTL_SECS: u64 = 60 * 60 * 24;

/// Maximum entries and total RAM budget for the in-memory synthesized MP3 LRU cache.
pub const AUDIO_CACHE_MAX_ENTRIES: usize = 48;
pub const AUDIO_CACHE_MAX_BYTES: usize = 15 * 1024 * 1024;

/// Threshold above which multi-sentence input is split into streamed sentence chunks.
pub const SENTENCE_CHUNK_THRESHOLD_CHARS: usize = 120;

/// Microsoft Edge Read Aloud drops idle WebSockets after ~55-60s; proactively refresh after 45s.
const IDLE_RECONNECT_THRESHOLD: Duration = Duration::from_secs(45);

#[derive(Debug, Error)]
pub enum TtsError {
    #[error("Texto vazio para síntese")]
    EmptyText,
    #[error("Síntese cancelada pelo usuário")]
    Cancelled,
    #[error("Erro no serviço Edge TTS: {0}")]
    MsEdge(String),
    #[error("Nenhum dado de áudio retornado pelo servidor Edge TTS")]
    EmptyAudio,
    #[error("Erro interno ao executar tarefa de síntese: {0}")]
    TaskJoin(String),
    #[error("Erro de serialização/cache: {0}")]
    Cache(String),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProsodyOptions {
    /// Percentage delta clamped to [-50, +100], e.g., 0 -> "+0%", 20 -> "+20%".
    pub rate_percent: i32,
    /// Pitch delta in Hz clamped to [-50, +50], e.g., -5 -> "-5Hz".
    pub pitch_hz: i32,
    /// Volume delta percentage clamped to [-100, +100], e.g., 0 -> "+0%".
    pub volume_percent: i32,
}

impl Default for ProsodyOptions {
    fn default() -> Self {
        Self {
            rate_percent: 0,
            pitch_hz: 0,
            volume_percent: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VoiceInfo {
    pub short_name: String,
    pub friendly_name: String,
    pub locale: String,
    pub gender: String,
    pub is_multilingual: bool,
    pub personalities: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
struct VoiceCacheFile {
    fetched_at_unix: u64,
    voices: Vec<VoiceInfo>,
}

/// Canonical RAM cache key for synthesized MP3 audio.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct AudioCacheKey {
    pub voice: String,
    pub rate_percent: i32,
    pub pitch_hz: i32,
    pub volume_percent: i32,
    pub normalized_text: String,
}

impl AudioCacheKey {
    pub fn new(voice_short_name: &str, prosody: &ProsodyOptions, text: &str) -> Self {
        Self {
            voice: voice_short_name.trim().to_string(),
            rate_percent: prosody.rate_percent.clamp(-50, 100),
            pitch_hz: prosody.pitch_hz.clamp(-50, 50),
            volume_percent: prosody.volume_percent.clamp(-100, 100),
            normalized_text: normalize_cache_text(text),
        }
    }
}

/// Bounded in-memory LRU cache for synthesized MP3 buffers (zero disk I/O).
#[derive(Debug)]
pub struct AudioLruCache {
    max_entries: usize,
    max_bytes: usize,
    total_bytes: usize,
    order: VecDeque<AudioCacheKey>,
    entries: HashMap<AudioCacheKey, Arc<[u8]>>,
}

impl Default for AudioLruCache {
    fn default() -> Self {
        Self::new(AUDIO_CACHE_MAX_ENTRIES, AUDIO_CACHE_MAX_BYTES)
    }
}

impl AudioLruCache {
    pub fn new(max_entries: usize, max_bytes: usize) -> Self {
        Self {
            max_entries: max_entries.max(1),
            max_bytes: max_bytes.max(1024),
            total_bytes: 0,
            order: VecDeque::with_capacity(max_entries.min(64)),
            entries: HashMap::with_capacity(max_entries.min(64)),
        }
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn total_bytes(&self) -> usize {
        self.total_bytes
    }

    pub fn get(&mut self, key: &AudioCacheKey) -> Option<Arc<[u8]>> {
        let audio = self.entries.get(key).cloned()?;
        if let Some(pos) = self.order.iter().position(|k| k == key) {
            self.order.remove(pos);
        }
        self.order.push_back(key.clone());
        Some(audio)
    }

    pub fn insert(&mut self, key: AudioCacheKey, audio: Arc<[u8]>) {
        let bytes_len = audio.len();
        if bytes_len == 0 || bytes_len > self.max_bytes {
            return;
        }

        if let Some(prev) = self.entries.remove(&key) {
            self.total_bytes = self.total_bytes.saturating_sub(prev.len());
            if let Some(pos) = self.order.iter().position(|k| k == &key) {
                self.order.remove(pos);
            }
        }

        while (self.entries.len() >= self.max_entries
            || self.total_bytes.saturating_add(bytes_len) > self.max_bytes)
            && !self.order.is_empty()
        {
            if let Some(oldest_key) = self.order.pop_front() {
                if let Some(evicted) = self.entries.remove(&oldest_key) {
                    self.total_bytes = self.total_bytes.saturating_sub(evicted.len());
                }
            }
        }

        self.order.push_back(key.clone());
        self.entries.insert(key, audio);
        self.total_bytes = self.total_bytes.saturating_add(bytes_len);
    }
}

enum ConnCommand {
    Warmup,
    Synthesize {
        text: String,
        config: SpeechConfig,
        reply: oneshot::Sender<Result<Arc<[u8]>, TtsError>>,
    },
}

struct EdgeTtsInner {
    worker_tx: OnceLock<Mutex<Sender<ConnCommand>>>,
    audio_cache: Mutex<AudioLruCache>,
    warmup_in_flight: Arc<AtomicBool>,
}

#[derive(Clone)]
pub struct EdgeTtsClient {
    inner: Arc<EdgeTtsInner>,
}

impl Default for EdgeTtsClient {
    fn default() -> Self {
        Self::new()
    }
}

impl EdgeTtsClient {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(EdgeTtsInner {
                worker_tx: OnceLock::new(),
                audio_cache: Mutex::new(AudioLruCache::default()),
                warmup_in_flight: Arc::new(AtomicBool::new(false)),
            }),
        }
    }

    fn worker_sender(&self) -> &Mutex<Sender<ConnCommand>> {
        self.inner.worker_tx.get_or_init(|| {
            let (tx, rx) = mpsc::channel::<ConnCommand>();
            let warmup_flag = Arc::clone(&self.inner.warmup_in_flight);

            let _ = std::thread::Builder::new()
                .name("ghostspeak-tts-conn".to_string())
                .spawn(move || {
                    run_persistent_tts_connection_worker(rx, warmup_flag);
                });

            Mutex::new(tx)
        })
    }

    /// Fire-and-forget pre-warm of the persistent Edge TTS TLS/WebSocket connection.
    /// Safe to invoke on app boot and every time the HUD is summoned; deduplicated in flight.
    pub fn warmup(&self) {
        if self.inner.warmup_in_flight.swap(true, Ordering::AcqRel) {
            return;
        }
        let sent = self
            .worker_sender()
            .lock()
            .ok()
            .and_then(|tx| tx.send(ConnCommand::Warmup).ok())
            .is_some();

        if !sent {
            self.inner.warmup_in_flight.store(false, Ordering::Release);
        }
    }

    fn get_cached_audio(&self, key: &AudioCacheKey) -> Option<Arc<[u8]>> {
        self.inner
            .audio_cache
            .lock()
            .ok()
            .and_then(|mut cache| cache.get(key))
    }

    fn insert_cached_audio(&self, key: AudioCacheKey, audio: Arc<[u8]>) {
        if let Ok(mut cache) = self.inner.audio_cache.lock() {
            cache.insert(key, audio);
        }
    }

    /// Lists Edge TTS voices using `voices_cache.json` when fresh, or fetches remotely via `msedge-tts`.
    /// Falls back to stale cache if offline or if remote fetch fails.
    pub async fn list_voices(
        &self,
        cache_dir: &Path,
        force_refresh: bool,
    ) -> Result<Vec<VoiceInfo>, TtsError> {
        let cache_path = cache_dir.join("voices_cache.json");
        let cached = read_voice_cache(&cache_path).await;

        if !force_refresh {
            if let Some(ref cache_data) = cached {
                let now_unix = current_unix_secs();
                if now_unix.saturating_sub(cache_data.fetched_at_unix) < VOICE_CACHE_TTL_SECS
                    && !cache_data.voices.is_empty()
                {
                    return Ok(cache_data.voices.clone());
                }
            }
        }

        match self.fetch_voices_remote().await {
            Ok(voices) => {
                if let Err(err) = write_voice_cache(&cache_path, &voices).await {
                    log::warn!("Failed to persist voices_cache.json: {err}");
                }
                Ok(voices)
            }
            Err(err) => {
                if let Some(stale) = cached {
                    if !stale.voices.is_empty() {
                        log::warn!("Remote voice fetch failed ({err}); returning stale cache");
                        return Ok(stale.voices);
                    }
                }
                Err(err)
            }
        }
    }

    async fn fetch_voices_remote(&self) -> Result<Vec<VoiceInfo>, TtsError> {
        let mut last_err: Option<TtsError> = None;

        for attempt in 0..2 {
            let result = tokio::task::spawn_blocking(get_voices_list)
                .await
                .map_err(|e| TtsError::TaskJoin(e.to_string()))?;

            match result {
                Ok(raw_voices) => {
                    let mut voices: Vec<VoiceInfo> = raw_voices
                        .into_iter()
                        .map(map_msedge_voice_to_voice_info)
                        .collect();
                    voices.sort_by(|a, b| a.short_name.cmp(&b.short_name));
                    return Ok(voices);
                }
                Err(err) => {
                    let detail = err.to_string();
                    log::warn!(
                        "msedge-tts get_voices_list failed (attempt {}): {detail}",
                        attempt + 1
                    );
                    last_err = Some(TtsError::MsEdge(detail));
                    if attempt == 0 {
                        tokio::time::sleep(Duration::from_millis(200)).await;
                    }
                }
            }
        }

        Err(last_err.unwrap_or_else(|| {
            TtsError::MsEdge("Falha desconhecida ao listar vozes Edge TTS".to_string())
        }))
    }

    /// Synthesizes speech 100% in memory into a shared MP3 buffer (`Arc<[u8]>`) using:
    /// 1. RAM LRU cache lookup (< 1ms for Soundboard / repeated phrases).
    /// 2. Persistent warm `msedge-tts` WebSocket worker with transparent 1-retry reconnect.
    pub async fn synthesize(
        &self,
        text: &str,
        voice_short_name: &str,
        prosody: &ProsodyOptions,
        cancel: &CancellationToken,
    ) -> Result<Arc<[u8]>, TtsError> {
        let trimmed = text.trim();
        if trimmed.is_empty() {
            return Err(TtsError::EmptyText);
        }

        if cancel.is_cancelled() {
            return Err(TtsError::Cancelled);
        }

        let cache_key = AudioCacheKey::new(voice_short_name, prosody, trimmed);
        if let Some(cached_audio) = self.get_cached_audio(&cache_key) {
            return Ok(cached_audio);
        }

        let safe_text = escape_xml(trimmed);
        let config = build_speech_config(voice_short_name, prosody);
        let (reply_tx, reply_rx) = oneshot::channel();

        {
            let sender = self
                .worker_sender()
                .lock()
                .map_err(|_| TtsError::TaskJoin("TTS worker lock poisoned".to_string()))?;
            sender
                .send(ConnCommand::Synthesize {
                    text: safe_text,
                    config,
                    reply: reply_tx,
                })
                .map_err(|_| TtsError::TaskJoin("TTS connection worker stopped".to_string()))?;
        }

        let result = tokio::select! {
            biased;
            _ = cancel.cancelled() => {
                return Err(TtsError::Cancelled);
            }
            res = reply_rx => {
                match res {
                    Ok(inner_res) => inner_res,
                    Err(_) => Err(TtsError::TaskJoin("TTS response channel dropped".to_string())),
                }
            }
        }?;

        self.insert_cached_audio(cache_key, Arc::clone(&result));
        Ok(result)
    }
}

/// Dedicated single-thread worker owning a persistent reusable `msedge_tts` WebSocket client.
/// Automatically reconnects transparently if the remote socket expires or errors out.
fn run_persistent_tts_connection_worker(
    rx: mpsc::Receiver<ConnCommand>,
    warmup_flag: Arc<AtomicBool>,
) {
    let mut client = None;
    let mut last_used: Option<Instant> = None;

    while let Ok(cmd) = rx.recv() {
        match cmd {
            ConnCommand::Warmup => {
                let is_stale = last_used
                    .map(|t| t.elapsed() >= IDLE_RECONNECT_THRESHOLD)
                    .unwrap_or(true);

                if client.is_none() || is_stale {
                    client = None;
                    match connect() {
                        Ok(new_client) => {
                            client = Some(new_client);
                            last_used = Some(Instant::now());
                            log::debug!("Edge TTS persistent connection pre-warmed");
                        }
                        Err(err) => {
                            log::debug!("Edge TTS pre-warm skipped ({err})");
                        }
                    }
                }
                warmup_flag.store(false, Ordering::Release);
            }
            ConnCommand::Synthesize {
                text,
                config,
                reply,
            } => {
                if reply.is_closed() {
                    continue;
                }

                // Proactively drop connections older than Microsoft's idle window before writing.
                if last_used
                    .map(|t| t.elapsed() >= IDLE_RECONNECT_THRESHOLD)
                    .unwrap_or(false)
                {
                    client = None;
                }

                let mut last_err: Option<TtsError> = None;
                let mut synthesized_audio: Option<Arc<[u8]>> = None;

                for attempt in 0..2 {
                    if reply.is_closed() {
                        break;
                    }

                    if client.is_none() {
                        match connect() {
                            Ok(new_client) => {
                                client = Some(new_client);
                                last_used = Some(Instant::now());
                            }
                            Err(err) => {
                                log::warn!(
                                    "msedge-tts connect failed (attempt {}): {err}",
                                    attempt + 1
                                );
                                last_err = Some(TtsError::MsEdge(err.to_string()));
                                if attempt == 0 {
                                    std::thread::sleep(Duration::from_millis(120));
                                }
                                continue;
                            }
                        }
                    }

                    let synth_res = client
                        .as_mut()
                        .expect("client initialized above")
                        .synthesize(&text, &config);

                    match synth_res {
                        Ok(audio) if !audio.audio_bytes.is_empty() => {
                            last_used = Some(Instant::now());
                            synthesized_audio = Some(Arc::from(audio.audio_bytes.into_boxed_slice()));
                            break;
                        }
                        Ok(_) => {
                            client = None;
                            last_used = None;
                            last_err = Some(TtsError::EmptyAudio);
                            log::warn!(
                                "msedge-tts returned empty audio (attempt {}); reconnecting",
                                attempt + 1
                            );
                        }
                        Err(err) => {
                            client = None;
                            last_used = None;
                            last_err = Some(TtsError::MsEdge(err.to_string()));
                            log::warn!(
                                "msedge-tts synthesize failed on persistent socket (attempt {}): {err}",
                                attempt + 1
                            );
                        }
                    }
                }

                if !reply.is_closed() {
                    let outcome = match synthesized_audio {
                        Some(bytes) => Ok(bytes),
                        None => Err(last_err.unwrap_or_else(|| {
                            TtsError::MsEdge(
                                "Falha desconhecida ao sintetizar áudio via Edge TTS".to_string(),
                            )
                        })),
                    };
                    let _ = reply.send(outcome);
                }
            }
        }
    }
}

/// Normalizes text for deterministic RAM cache hits (trims and collapses whitespace).
pub fn normalize_cache_text(input: &str) -> String {
    input.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Splits long multi-sentence texts (> `threshold_chars`) into sentence chunks so the
/// first sentence can begin playing immediately while subsequent sentences synthesize in parallel.
pub fn split_text_into_sentence_chunks(text: &str, threshold_chars: usize) -> Vec<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }

    if trimmed.chars().count() <= threshold_chars {
        return vec![trimmed.to_string()];
    }

    let chars: Vec<char> = trimmed.chars().collect();
    let len = chars.len();
    let mut raw_sentences: Vec<String> = Vec::new();
    let mut current = String::new();

    for i in 0..len {
        let ch = chars[i];
        current.push(ch);

        let is_newline = ch == '\n';
        let is_sentence_punct = matches!(ch, '.' | '!' | '?' | '…');
        let next_char = chars.get(i + 1).copied();

        // Only split on `.` / `!` / `?` when followed by whitespace, closing quote/paren + whitespace, or end of input.
        // This preserves decimals (`3.14`), versions (`v0.1.0`), and URLs.
        let boundary_after_punct = is_sentence_punct
            && match next_char {
                None => true,
                Some(next) if next.is_whitespace() => true,
                Some('"' | '\'' | ')' | ']') => chars
                    .get(i + 2)
                    .map(|c| c.is_whitespace())
                    .unwrap_or(true),
                _ => false,
            };

        if is_newline || boundary_after_punct {
            let candidate = current.trim();
            if !candidate.is_empty() {
                raw_sentences.push(candidate.to_string());
            }
            current.clear();
        }
    }

    let tail = current.trim();
    if !tail.is_empty() {
        raw_sentences.push(tail.to_string());
    }

    if raw_sentences.len() <= 1 {
        return vec![trimmed.to_string()];
    }

    // Keep chunk 0 short and snappy for fast time-to-first-audio, while merging very tiny trailing fragments.
    let mut merged: Vec<String> = Vec::with_capacity(raw_sentences.len());
    for sentence in raw_sentences {
        if merged.len() >= 2 && sentence.chars().count() < 24 {
            if let Some(last) = merged.last_mut() {
                last.push(' ');
                last.push_str(&sentence);
                continue;
            }
        }
        merged.push(sentence);
    }

    merged
}

/// Builds a clamped `msedge_tts::tts::SpeechConfig` using `audio-24khz-48kbitrate-mono-mp3`.
pub fn build_speech_config(voice_short_name: &str, prosody: &ProsodyOptions) -> SpeechConfig {
    let safe_voice = escape_xml(voice_short_name.trim());
    SpeechConfig {
        voice_name: safe_voice,
        audio_format: OUTPUT_FORMAT.to_string(),
        pitch: prosody.pitch_hz.clamp(-50, 50),
        rate: prosody.rate_percent.clamp(-50, 100),
        volume: prosody.volume_percent.clamp(-100, 100),
    }
}

/// Maps a raw `msedge_tts::voice::Voice` catalog entry into GhostSpeak's `VoiceInfo`.
pub fn map_msedge_voice_to_voice_info(raw: MsEdgeVoice) -> VoiceInfo {
    let fallback_name = raw.name.trim().to_string();
    let short_name = raw
        .short_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| fallback_name.clone());

    let friendly_name = raw
        .friendly_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| short_name.clone());

    let locale = raw
        .locale
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| extract_voice_locale(&short_name));

    let gender = raw
        .gender
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Unknown".to_string());

    let personalities = raw
        .voice_tag
        .and_then(|tag| tag.voice_personalities)
        .unwrap_or_default();

    let is_multilingual =
        short_name.contains("Multilingual") || friendly_name.contains("Multilingual");

    VoiceInfo {
        short_name,
        friendly_name,
        locale,
        gender,
        is_multilingual,
        personalities,
    }
}

/// Sanitizes XML control characters and escapes XML special entities for SSML safety.
pub fn escape_xml(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 16);
    for ch in input.chars() {
        // Strip invalid XML 1.0 control characters while keeping \t, \n, \r.
        let code = ch as u32;
        if (code <= 0x08) || code == 0x0B || code == 0x0C || (0x0E..=0x1F).contains(&code) {
            continue;
        }
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

/// Formats signed prosody deltas with safe clamping.
pub fn format_prosody_rate(rate_percent: i32) -> String {
    let clamped = rate_percent.clamp(-50, 100);
    if clamped >= 0 {
        format!("+{clamped}%")
    } else {
        format!("{clamped}%")
    }
}

pub fn format_prosody_pitch(pitch_hz: i32) -> String {
    let clamped = pitch_hz.clamp(-50, 50);
    if clamped >= 0 {
        format!("+{clamped}Hz")
    } else {
        format!("{clamped}Hz")
    }
}

pub fn format_prosody_volume(volume_percent: i32) -> String {
    let clamped = volume_percent.clamp(-100, 100);
    if clamped >= 0 {
        format!("+{clamped}%")
    } else {
        format!("{clamped}%")
    }
}

/// Infers BCP-47 language tag (e.g. `pt-BR`) from an Edge voice ShortName (e.g. `pt-BR-AntonioNeural`).
pub fn extract_voice_locale(voice_short_name: &str) -> String {
    let mut parts = voice_short_name.split('-');
    match (parts.next(), parts.next()) {
        (Some(lang), Some(region)) if !lang.is_empty() && !region.is_empty() => {
            format!("{lang}-{region}")
        }
        _ => "en-US".to_string(),
    }
}

fn current_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

async fn read_voice_cache(path: &PathBuf) -> Option<VoiceCacheFile> {
    let bytes = tokio::fs::read(path).await.ok()?;
    serde_json::from_slice::<VoiceCacheFile>(&bytes).ok()
}

async fn write_voice_cache(path: &PathBuf, voices: &[VoiceInfo]) -> Result<(), TtsError> {
    if let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| TtsError::Cache(e.to_string()))?;
    }
    let cache = VoiceCacheFile {
        fetched_at_unix: current_unix_secs(),
        voices: voices.to_vec(),
    };
    let json = serde_json::to_vec_pretty(&cache).map_err(|e| TtsError::Cache(e.to_string()))?;
    tokio::fs::write(path, json)
        .await
        .map_err(|e| TtsError::Cache(e.to_string()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use msedge_tts::voice::VoiceTag;

    #[test]
    fn escape_xml_sanitizes_entities_and_control_characters() {
        let raw = "GG <team> & \"friends\" 'ok'\u{0000}\u{0007}\nline2";
        let escaped = escape_xml(raw);
        assert_eq!(
            escaped,
            "GG &lt;team&gt; &amp; &quot;friends&quot; &apos;ok&apos;\nline2"
        );
    }

    #[test]
    fn build_speech_config_clamps_prosody_and_sets_mp3_format() {
        let prosody = ProsodyOptions {
            rate_percent: 250,
            pitch_hz: -120,
            volume_percent: 150,
        };
        let cfg = build_speech_config("  pt-BR-AntonioNeural  ", &prosody);
        assert_eq!(cfg.voice_name, "pt-BR-AntonioNeural");
        assert_eq!(cfg.audio_format, OUTPUT_FORMAT);
        assert_eq!(cfg.rate, 100);
        assert_eq!(cfg.pitch, -50);
        assert_eq!(cfg.volume, 100);
    }

    #[test]
    fn prosody_formatters_clamp_out_of_bounds_values() {
        assert_eq!(format_prosody_rate(-999), "-50%");
        assert_eq!(format_prosody_rate(0), "+0%");
        assert_eq!(format_prosody_rate(250), "+100%");
        assert_eq!(format_prosody_pitch(-120), "-50Hz");
        assert_eq!(format_prosody_pitch(120), "+50Hz");
        assert_eq!(format_prosody_volume(-200), "-100%");
        assert_eq!(format_prosody_volume(200), "+100%");
    }

    #[test]
    fn extract_voice_locale_infers_bcp47_or_falls_back_to_en_us() {
        assert_eq!(extract_voice_locale("pt-BR-AntonioNeural"), "pt-BR");
        assert_eq!(
            extract_voice_locale("en-US-AndrewMultilingualNeural"),
            "en-US"
        );
        assert_eq!(extract_voice_locale("InvalidVoice"), "en-US");
    }

    #[test]
    fn map_msedge_voice_populates_multilingual_and_fallbacks() {
        let raw = MsEdgeVoice {
            name: "Microsoft Server Speech Text to Speech Voice (pt-BR, ThalitaMultilingualNeural)"
                .to_string(),
            short_name: Some("pt-BR-ThalitaMultilingualNeural".to_string()),
            gender: Some("Female".to_string()),
            locale: None,
            suggested_codec: Some(OUTPUT_FORMAT.to_string()),
            friendly_name: Some(
                "Microsoft ThalitaMultilingual Online (Natural) - Portuguese (Brazil)".to_string(),
            ),
            status: Some("GA".to_string()),
            voice_tag: Some(VoiceTag {
                content_categories: Some(vec!["General".to_string()]),
                voice_personalities: Some(vec!["Warm".to_string(), "Friendly".to_string()]),
            }),
        };

        let mapped = map_msedge_voice_to_voice_info(raw);
        assert_eq!(mapped.short_name, "pt-BR-ThalitaMultilingualNeural");
        assert_eq!(mapped.locale, "pt-BR");
        assert_eq!(mapped.gender, "Female");
        assert!(mapped.is_multilingual);
        assert_eq!(mapped.personalities, vec!["Warm", "Friendly"]);
    }

    #[test]
    fn audio_lru_cache_evicts_lru_and_enforces_byte_budget() {
        let prosody = ProsodyOptions::default();
        let mut cache = AudioLruCache::new(2, 2048);

        let k1 = AudioCacheKey::new("pt-BR-AntonioNeural", &prosody, "  Good   game! ");
        let k1_equiv = AudioCacheKey::new("pt-BR-AntonioNeural", &prosody, "Good game!");
        let k2 = AudioCacheKey::new("pt-BR-AntonioNeural", &prosody, "BRB");
        let k3 = AudioCacheKey::new("pt-BR-AntonioNeural", &prosody, "Vamos pro bomb B");

        assert_eq!(k1, k1_equiv);

        cache.insert(k1.clone(), Arc::from(vec![1u8; 600].into_boxed_slice()));
        cache.insert(k2.clone(), Arc::from(vec![2u8; 600].into_boxed_slice()));
        assert_eq!(cache.len(), 2);
        assert_eq!(cache.total_bytes(), 1200);

        // Promote k1 to MRU so k2 becomes LRU.
        assert!(cache.get(&k1_equiv).is_some());

        // Inserting k3 should evict k2 (max_entries = 2).
        cache.insert(k3.clone(), Arc::from(vec![3u8; 600].into_boxed_slice()));
        assert_eq!(cache.len(), 2);
        assert!(cache.get(&k2).is_none());
        assert!(cache.get(&k1).is_some());
        assert!(cache.get(&k3).is_some());

        // Inserting a 1600-byte entry must evict older entries to stay within 2048 bytes.
        let k4 = AudioCacheKey::new("pt-BR-AntonioNeural", &prosody, "Big phrase");
        cache.insert(k4.clone(), Arc::from(vec![4u8; 1600].into_boxed_slice()));
        assert!(cache.total_bytes() <= 2048);
        assert!(cache.get(&k4).is_some());
    }

    #[test]
    fn sentence_chunker_keeps_short_text_intact_and_splits_long_sentences() {
        let short = "GG pessoal! Bom jogo.";
        assert_eq!(
            split_text_into_sentence_chunks(short, SENTENCE_CHUNK_THRESHOLD_CHARS),
            vec![short.to_string()]
        );

        let long = "Fala time, tudo certo por aqui na versao v0.1.0! Vamos rotacionar pelo meio com calma e segurar o spike. Depois a gente fecha o round garantindo a economia do time inteiro.";
        let chunks = split_text_into_sentence_chunks(long, SENTENCE_CHUNK_THRESHOLD_CHARS);
        assert_eq!(chunks.len(), 3);
        assert_eq!(
            chunks[0],
            "Fala time, tudo certo por aqui na versao v0.1.0!"
        );
        assert_eq!(
            chunks[1],
            "Vamos rotacionar pelo meio com calma e segurar o spike."
        );
        assert_eq!(
            chunks[2],
            "Depois a gente fecha o round garantindo a economia do time inteiro."
        );
    }
}
