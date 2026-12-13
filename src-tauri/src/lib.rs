pub mod audio;
pub mod tray;
pub mod tts;
pub mod win_focus;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_store::StoreExt;

use crate::audio::{
    list_output_devices, AudioDeviceInfo, AudioEngine, AudioRoutingConfig, QueueSnapshot,
};
use crate::tray::{setup_system_tray, TrayMenuHandles};
use crate::tts::{EdgeTtsClient, ProsodyOptions, VoiceInfo};
use crate::win_focus::{extract_window_hwnd, FocusTracker};

pub const DEFAULT_GLOBAL_SHORTCUT: &str = "Alt+Space";
const SETTINGS_STORE_FILE: &str = "settings.json";
const STORE_KEY_SHORTCUT: &str = "globalShortcut";

pub struct AppState {
    pub tts_client: EdgeTtsClient,
    pub audio_engine: AudioEngine,
    pub focus_tracker: FocusTracker,
    pub current_shortcut: Mutex<Option<String>>,
    pub return_focus_enabled: AtomicBool,
    pub always_on_top: AtomicBool,
    pub tray_handles: Mutex<Option<TrayMenuHandles>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

impl AppState {
    pub fn new() -> Self {
        Self {
            tts_client: EdgeTtsClient::new(),
            audio_engine: AudioEngine::new(),
            focus_tracker: FocusTracker::new(),
            current_shortcut: Mutex::new(None),
            return_focus_enabled: AtomicBool::new(true),
            always_on_top: AtomicBool::new(true),
            tray_handles: Mutex::new(None),
        }
    }

    pub fn is_always_on_top(&self) -> bool {
        self.always_on_top.load(Ordering::Relaxed)
    }

    pub fn sync_tray_pin(&self, enabled: bool) {
        if let Ok(guard) = self.tray_handles.lock() {
            if let Some(handles) = guard.as_ref() {
                let _ = handles.pin_item.set_checked(enabled);
            }
        }
    }

    pub fn sync_tray_autostart(&self, enabled: bool) {
        if let Ok(guard) = self.tray_handles.lock() {
            if let Some(handles) = guard.as_ref() {
                let _ = handles.autostart_item.set_checked(enabled);
            }
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeakRequest {
    pub text: String,
    pub voice: String,
    #[serde(default)]
    pub prosody: ProsodyOptions,
    pub return_focus: Option<bool>,
}

/// Validates and parses a Tauri global shortcut accelerator string (e.g. `"Alt+Space"`, `"CommandOrControl+Shift+S"`).
pub fn validate_and_parse_shortcut(raw: &str) -> Result<(String, Shortcut), String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("O atalho global não pode estar vazio".into());
    }
    let parsed = trimmed
        .parse::<Shortcut>()
        .map_err(|err| format!("Atalho global inválido '{trimmed}': {err}"))?;
    Ok((trimmed.to_string(), parsed))
}

/// Validates a `SpeakRequest` before enqueuing it to the audio worker.
pub fn validate_speak_request(req: &SpeakRequest) -> Result<(String, String), String> {
    let text = req.text.trim();
    if text.is_empty() {
        return Err("Digite algum texto para falar".into());
    }
    let voice = req.voice.trim();
    if voice.is_empty() {
        return Err("Selecione uma voz antes de sintetizar".into());
    }
    Ok((text.to_string(), voice.to_string()))
}

const ALLOWED_EXTERNAL_PREFIX: &str = "https://github.com/RxSaturn";

/// Strictly validates external URLs against an HTTPS allowlist and blocks shell metacharacters.
pub fn validate_external_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let is_allowed = trimmed == ALLOWED_EXTERNAL_PREFIX
        || trimmed
            .strip_prefix(ALLOWED_EXTERNAL_PREFIX)
            .is_some_and(|rest| rest.starts_with('/'));

    if !is_allowed {
        return Err(format!("URL externa não autorizada: '{trimmed}'"));
    }

    if trimmed.chars().any(|c| {
        c.is_whitespace()
            || matches!(
                c,
                '&' | '|' | ';' | '`' | '$' | '(' | ')' | '<' | '>' | '"' | '\'' | '\\' | '^'
            )
    }) {
        return Err("URL externa contém caracteres inválidos".into());
    }

    Ok(trimmed.to_string())
}

/// Brings GhostSpeak HUD to the foreground, captures the previous game HWND, and notifies the UI.
pub fn summon_hud_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };

    let state = app.state::<AppState>();
    let self_hwnd = extract_window_hwnd(&window);
    state
        .focus_tracker
        .capture_foreground_before_summon(self_hwnd);

    let _ = window.unminimize();
    let _ = window.show();

    if let Err(err) = state.focus_tracker.force_focus_window(&window) {
        log::debug!("force_focus_window fallback to Tauri set_focus: {err}");
        let _ = window.set_focus();
    }

    // Pre-warm the persistent Edge TTS TLS/WebSocket tunnel while the user types.
    state.tts_client.warmup();

    let _ = app.emit("hud-summoned", ());
}

pub fn apply_always_on_top(
    app: &AppHandle,
    state: &AppState,
    enabled: bool,
) -> Result<bool, String> {
    if let Some(window) = app.get_webview_window("main") {
        window
            .set_always_on_top(enabled)
            .map_err(|e| format!("Erro ao alterar Always on Top: {e}"))?;
    }
    state.always_on_top.store(enabled, Ordering::Relaxed);
    state.sync_tray_pin(enabled);
    let _ = app.emit("pin-changed", enabled);
    Ok(enabled)
}

fn register_dynamic_shortcut(
    app: &AppHandle,
    state: &AppState,
    shortcut_str: &str,
) -> Result<String, String> {
    let (normalized, new_shortcut) = validate_and_parse_shortcut(shortcut_str)?;
    let gs = app.global_shortcut();

    let previous = {
        let guard = state.current_shortcut.lock().expect("shortcut mutex poisoned");
        guard.clone()
    };

    if previous.as_deref() == Some(normalized.as_str()) && gs.is_registered(new_shortcut) {
        return Ok(normalized);
    }

    if let Some(prev_str) = previous.as_deref() {
        if let Ok(prev_shortcut) = prev_str.parse::<Shortcut>() {
            let _ = gs.unregister(prev_shortcut);
        }
    }

    if let Err(err) = gs.register(new_shortcut) {
        // Attempt rollback to previous shortcut so the user isn't left without a hotkey.
        if let Some(prev_str) = previous.as_deref() {
            if let Ok(prev_shortcut) = prev_str.parse::<Shortcut>() {
                let _ = gs.register(prev_shortcut);
            }
        }
        return Err(format!(
            "Não foi possível registrar o atalho '{normalized}': {err}"
        ));
    }

    {
        let mut guard = state.current_shortcut.lock().expect("shortcut mutex poisoned");
        *guard = Some(normalized.clone());
    }

    if let Ok(store) = app.store(SETTINGS_STORE_FILE) {
        store.set(STORE_KEY_SHORTCUT, serde_json::json!(normalized));
        let _ = store.save();
    }

    Ok(normalized)
}

fn resolve_initial_shortcut(app: &AppHandle) -> String {
    if let Ok(store) = app.store(SETTINGS_STORE_FILE) {
        if let Some(val) = store.get(STORE_KEY_SHORTCUT) {
            if let Some(s) = val.as_str() {
                if !s.trim().is_empty() {
                    return s.trim().to_string();
                }
            }
        }
    }
    DEFAULT_GLOBAL_SHORTCUT.to_string()
}

#[tauri::command]
async fn list_voices(
    app: AppHandle,
    state: State<'_, AppState>,
    force_refresh: Option<bool>,
) -> Result<Vec<VoiceInfo>, String> {
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("Falha ao localizar diretório de cache: {e}"))?;

    state
        .tts_client
        .list_voices(&cache_dir, force_refresh.unwrap_or(false))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_audio_devices(state: State<'_, AppState>) -> Result<Vec<AudioDeviceInfo>, String> {
    state.audio_engine.invalidate_device_cache();
    list_output_devices().map_err(|e| e.to_string())
}

#[tauri::command]
fn warmup_tts(state: State<'_, AppState>) {
    state.tts_client.warmup();
}

#[tauri::command]
fn speak_text(
    app: AppHandle,
    state: State<'_, AppState>,
    request: SpeakRequest,
) -> Result<QueueSnapshot, String> {
    let (text, voice) = validate_speak_request(&request)?;
    let snapshot = state.audio_engine.enqueue(text, voice, request.prosody);
    let _ = app.emit("queue-updated", &snapshot);

    let should_return_focus = request
        .return_focus
        .unwrap_or_else(|| state.return_focus_enabled.load(Ordering::Relaxed));

    if should_return_focus {
        let main_win = app.get_webview_window("main");
        if let Err(err) = state
            .focus_tracker
            .restore_previous_window_focus(main_win.as_ref())
        {
            log::debug!("Não foi possível devolver o foco ao app anterior: {err}");
        }
    }

    Ok(snapshot)
}

#[tauri::command]
fn stop_speech(app: AppHandle, state: State<'_, AppState>) -> QueueSnapshot {
    let snapshot = state.audio_engine.stop_all();
    let _ = app.emit("queue-updated", &snapshot);
    snapshot
}

#[tauri::command]
fn get_queue_status(state: State<'_, AppState>) -> QueueSnapshot {
    state.audio_engine.snapshot()
}

#[tauri::command]
fn update_audio_routing(
    state: State<'_, AppState>,
    config: AudioRoutingConfig,
) -> Result<(), String> {
    state.audio_engine.update_routing(config);
    Ok(())
}

#[tauri::command]
fn set_always_on_top(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<bool, String> {
    apply_always_on_top(&app, &state, enabled)
}

#[tauri::command]
fn set_return_focus(state: State<'_, AppState>, enabled: bool) -> bool {
    state.return_focus_enabled.store(enabled, Ordering::Relaxed);
    enabled
}

#[tauri::command]
fn restore_previous_focus(app: AppHandle, state: State<'_, AppState>) -> Result<bool, String> {
    let main_win = app.get_webview_window("main");
    state
        .focus_tracker
        .restore_previous_window_focus(main_win.as_ref())
}

#[tauri::command]
fn summon_window(app: AppHandle) {
    summon_hud_window(&app);
}

#[tauri::command]
fn hide_to_tray(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        window
            .hide()
            .map_err(|e| format!("Erro ao ocultar janela na bandeja: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn update_global_shortcut(
    app: AppHandle,
    state: State<'_, AppState>,
    shortcut: String,
) -> Result<String, String> {
    register_dynamic_shortcut(&app, &state, &shortcut)
}

#[tauri::command]
fn get_global_shortcut(state: State<'_, AppState>) -> String {
    state
        .current_shortcut
        .lock()
        .ok()
        .and_then(|g| g.clone())
        .unwrap_or_else(|| DEFAULT_GLOBAL_SHORTCUT.to_string())
}

#[tauri::command]
fn get_autostart_enabled(app: AppHandle) -> Result<bool, String> {
    app.autolaunch()
        .is_enabled()
        .map_err(|e| format!("Falha ao consultar autostart: {e}"))
}

#[tauri::command]
fn set_autostart_enabled(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<bool, String> {
    let autolaunch = app.autolaunch();
    let res = if enabled {
        autolaunch.enable()
    } else {
        autolaunch.disable()
    };
    res.map_err(|e| format!("Falha ao atualizar autostart: {e}"))?;
    state.sync_tray_autostart(enabled);
    let _ = app.emit("autostart-changed", enabled);
    Ok(enabled)
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let safe_url = validate_external_url(&url)?;

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &safe_url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Falha ao abrir link no navegador: {e}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&safe_url)
            .spawn()
            .map_err(|e| format!("Falha ao abrir link no navegador: {e}"))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&safe_url)
            .spawn()
            .map_err(|e| format!("Falha ao abrir link no navegador: {e}"))?;
    }

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app_state = AppState::new();

    tauri::Builder::default()
        .manage(app_state)
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        summon_hud_window(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let app_handle = app.handle().clone();
            let state = app.state::<AppState>();

            // 1. Setup System Tray and keep menu handles for live sync.
            match setup_system_tray(&app_handle) {
                Ok(handles) => {
                    if let Ok(mut guard) = state.tray_handles.lock() {
                        *guard = Some(handles);
                    }
                }
                Err(err) => {
                    log::error!("Falha ao inicializar System Tray: {err}");
                }
            }

            // 2. Register user-configured global shortcut dynamically (default: Alt+Space).
            let initial_shortcut = resolve_initial_shortcut(&app_handle);
            if let Err(err) = register_dynamic_shortcut(&app_handle, &state, &initial_shortcut) {
                log::warn!("Atalho inicial '{initial_shortcut}' indisponível: {err}");
            }

            // 3. Start background FIFO TTS + Dual-Sink audio worker task and pre-warm pipelines.
            state.tts_client.warmup();
            state.audio_engine.warmup_devices();

            let engine = state.audio_engine.clone();
            let tts_client = state.tts_client.clone();
            let emit_handle = app_handle.clone();
            tauri::async_runtime::spawn(async move {
                engine
                    .run_worker(tts_client, move |snapshot| {
                        let _ = emit_handle.emit("queue-updated", &snapshot);
                    })
                    .await;
            });

            // 4. Honor `--minimized` launch flag from Windows Autostart.
            if std::env::args().any(|arg| arg == "--minimized") {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    // Closing via X minimizes cleanly to System Tray instead of terminating.
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            list_voices,
            list_audio_devices,
            warmup_tts,
            speak_text,
            stop_speech,
            get_queue_status,
            update_audio_routing,
            set_always_on_top,
            set_return_focus,
            restore_previous_focus,
            summon_window,
            hide_to_tray,
            update_global_shortcut,
            get_global_shortcut,
            get_autostart_enabled,
            set_autostart_enabled,
            open_external_url,
        ])
        .run(tauri::generate_context!())
        .expect("Falha fatal ao executar GhostSpeak HUD");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_shortcut_accepts_valid_accelerators_and_rejects_empty_or_invalid() {
        let (norm, _) = validate_and_parse_shortcut("  Alt+Space  ").expect("Alt+Space valid");
        assert_eq!(norm, "Alt+Space");

        let (norm2, _) = validate_and_parse_shortcut("CommandOrControl+Shift+S")
            .expect("Ctrl+Shift+S valid");
        assert_eq!(norm2, "CommandOrControl+Shift+S");

        assert!(validate_and_parse_shortcut("   ").is_err());
        assert!(validate_and_parse_shortcut("InvalidModifier+FooBarKey").is_err());
    }

    #[test]
    fn validate_speak_request_trims_and_rejects_blank_inputs() {
        let valid = SpeakRequest {
            text: "  Bom jogo!  ".into(),
            voice: " pt-BR-AntonioNeural ".into(),
            prosody: ProsodyOptions::default(),
            return_focus: Some(true),
        };
        let (text, voice) = validate_speak_request(&valid).expect("valid request");
        assert_eq!(text, "Bom jogo!");
        assert_eq!(voice, "pt-BR-AntonioNeural");

        let empty_text = SpeakRequest {
            text: "   ".into(),
            voice: "pt-BR-AntonioNeural".into(),
            prosody: ProsodyOptions::default(),
            return_focus: None,
        };
        assert!(validate_speak_request(&empty_text).is_err());

        let empty_voice = SpeakRequest {
            text: "Oi".into(),
            voice: "".into(),
            prosody: ProsodyOptions::default(),
            return_focus: None,
        };
        assert!(validate_speak_request(&empty_voice).is_err());
    }

    #[test]
    fn validate_external_url_enforces_rxsaturn_https_whitelist() {
        assert_eq!(
            validate_external_url("https://github.com/RxSaturn").unwrap(),
            "https://github.com/RxSaturn"
        );
        assert_eq!(
            validate_external_url("https://github.com/RxSaturn/GhostSpeak").unwrap(),
            "https://github.com/RxSaturn/GhostSpeak"
        );
        assert!(validate_external_url("http://github.com/RxSaturn").is_err());
        assert!(validate_external_url("https://github.com/RxSaturnEvil").is_err());
        assert!(validate_external_url("https://example.com").is_err());
        assert!(validate_external_url("https://github.com/RxSaturn&calc.exe").is_err());
    }
}
