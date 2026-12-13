use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_autostart::ManagerExt;

use crate::{apply_always_on_top, summon_hud_window, AppState};

pub const TRAY_ID: &str = "ghostspeak-tray";
const MENU_SHOW_FOCUS: &str = "tray_show_focus";
const MENU_ALWAYS_ON_TOP: &str = "tray_always_on_top";
const MENU_STOP_AUDIO: &str = "tray_stop_audio";
const MENU_AUTOSTART: &str = "tray_autostart";
const MENU_QUIT: &str = "tray_quit";

pub struct TrayMenuHandles {
    pub pin_item: CheckMenuItem<Wry>,
    pub autostart_item: CheckMenuItem<Wry>,
}

pub fn setup_system_tray(app: &AppHandle) -> tauri::Result<TrayMenuHandles> {
    let state = app.state::<AppState>();
    let initial_pin = state.is_always_on_top();
    let initial_autostart = app.autolaunch().is_enabled().unwrap_or(false);

    let show_item = MenuItem::with_id(app, MENU_SHOW_FOCUS, "Mostrar / Focar", true, None::<&str>)?;
    let pin_item = CheckMenuItem::with_id(
        app,
        MENU_ALWAYS_ON_TOP,
        "Fixar no Topo",
        true,
        initial_pin,
        None::<&str>,
    )?;
    let stop_item = MenuItem::with_id(app, MENU_STOP_AUDIO, "Parar Áudio", true, None::<&str>)?;
    let sep_top = PredefinedMenuItem::separator(app)?;
    let autostart_item = CheckMenuItem::with_id(
        app,
        MENU_AUTOSTART,
        "Iniciar com o Windows",
        true,
        initial_autostart,
        None::<&str>,
    )?;
    let sep_bottom = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, "Sair", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &show_item,
            &pin_item,
            &stop_item,
            &sep_top,
            &autostart_item,
            &sep_bottom,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("GhostSpeak HUD")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_SHOW_FOCUS => {
                summon_hud_window(app);
            }
            MENU_ALWAYS_ON_TOP => {
                let state = app.state::<AppState>();
                let next_val = !state.is_always_on_top();
                if let Err(err) = apply_always_on_top(app, &state, next_val) {
                    log::warn!("Falha ao alternar Fixar no Topo via Tray: {err}");
                }
            }
            MENU_STOP_AUDIO => {
                let state = app.state::<AppState>();
                let snap = state.audio_engine.stop_all();
                let _ = app.emit("queue-updated", &snap);
            }
            MENU_AUTOSTART => {
                let autolaunch = app.autolaunch();
                let currently_enabled = autolaunch.is_enabled().unwrap_or(false);
                let result = if currently_enabled {
                    autolaunch.disable()
                } else {
                    autolaunch.enable()
                };

                match result {
                    Ok(()) => {
                        let new_state = !currently_enabled;
                        let state = app.state::<AppState>();
                        state.sync_tray_autostart(new_state);
                        let _ = app.emit("autostart-changed", new_state);
                    }
                    Err(err) => {
                        log::warn!("Falha ao alternar Autostart via Tray: {err}");
                    }
                }
            }
            MENU_QUIT => {
                let state = app.state::<AppState>();
                let _ = state.audio_engine.stop_all();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                summon_hud_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;

    Ok(TrayMenuHandles {
        pin_item,
        autostart_item,
    })
}
