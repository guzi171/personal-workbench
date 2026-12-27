use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Listener, Manager, RunEvent, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;

mod commands;
mod idle;
mod launcher;
mod logging;
mod model;
mod stats;
mod store;
mod tray;
mod updater;

use store::AppStore;

fn data_file(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let directory = app.path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))?;
    #[cfg(debug_assertions)]
    return Ok(directory.with_file_name("com.studyboard.desktop.dev"));
    #[cfg(not(debug_assertions))]
    Ok(directory)
}

fn show_main(app: &AppHandle) {
    tray::show_main(app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let toggle_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyS);
    let end_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyE);
    let handler_toggle = toggle_shortcut;
    let handler_end = end_shortcut;

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !args.iter().any(|arg| arg == "--minimized") {
                show_main(app);
            }
        }))
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name("个人工作台")
                .args(["--minimized"])
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state != ShortcutState::Pressed {
                        return;
                    }
                    if shortcut == &handler_toggle {
                        let _ = app.emit("shortcut-start-pause", ());
                    } else if shortcut == &handler_end {
                        let _ = app.emit("shortcut-end", ());
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .on_menu_event(commands::handle_mini_menu_event)
        .invoke_handler(tauri::generate_handler![
            commands::get_app_state,
            commands::retry_save,
            commands::complete_onboarding,
            commands::start_timer,
            commands::pause_timer,
            commands::toggle_timer,
            commands::resume_timer,
            commands::reset_timer,
            commands::set_auto_timer,
            commands::set_countdown_preference,
            commands::set_active_subject,
            commands::switch_timer_subject,
            commands::end_timer,
            commands::add_manual_session,
            commands::update_session,
            commands::delete_session,
            commands::restore_session,
            commands::add_subject,
            commands::update_subject,
            commands::set_subject_archived,
            commands::delete_subject,
            commands::set_goal_settings,
            commands::add_task,
            commands::update_task,
            commands::delete_task,
            commands::move_task,
            commands::set_current_task,
            commands::start_task_timer,
            commands::add_note,
            commands::update_note,
            commands::delete_note,
            commands::set_note_pinned,
            commands::import_data,
            commands::restore_backup,
            commands::export_full_backup,
            commands::clear_data,
            commands::export_to_path,
            commands::open_data_dir,
            commands::set_window_theme,
            commands::get_taskbar_theme,
            commands::get_taskbar_visible,
            commands::set_mini_timer,
            commands::show_mini_menu,
            commands::window_action,
            commands::start_window_drag,
            commands::get_autostart,
            commands::set_autostart,
            launcher::get_launcher_state,
            launcher::get_launcher_icons,
            launcher::get_launcher_running,
            launcher::get_launcher_recent,
            launcher::add_launcher_item,
            launcher::update_launcher_item,
            launcher::delete_launcher_item,
            launcher::set_launcher_pin,
            launcher::reorder_launcher_items,
            launcher::move_launcher_category,
            launcher::add_launcher_category,
            launcher::rename_launcher_category,
            launcher::delete_launcher_category,
            launcher::import_scanned_shortcuts,
            launcher::organize_launcher_items,
            launcher::launch_launcher_item,
            launcher::get_desktop_icons_visible,
            launcher::toggle_desktop_icons,
            logging::log_client_event,
            logging::open_logs_dir,
            updater::check_for_updates,
            updater::install_update,
        ])
        .setup(move |app| {
            updater::cleanup_old_exe();
            let dir = data_file(app.handle()).expect("无法定位应用数据目录");
            logging::init(&dir.join("logs"));
            logging::write(
                "INFO",
                "app.start",
                &format!("version={} dir={}", env!("CARGO_PKG_VERSION"), dir.display()),
            );
            let launcher = launcher::LauncherState::load(dir.clone());
            let store = AppStore::load(dir);
            store.attach(app.handle().clone());
            app.manage(store.clone());
            app.manage(launcher);
            tray::build_tray(app, &store)?;

            if std::env::args().any(|arg| arg == "--minimized") {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
            }

            let shortcuts = app.global_shortcut();
            let _ = shortcuts.register(toggle_shortcut);
            let _ = shortcuts.register(end_shortcut);

            idle::spawn(app.handle().clone(), store.clone());
            tray::spawn_updater(app.handle().clone(), store.clone());

            let listener_app = app.handle().clone();
            let listener_store = store.clone();
            app.listen("study://state", move |_| {
                tray::update(&listener_app, &listener_store);
            });

            let saver = store.clone();
            thread::spawn(move || loop {
                thread::sleep(Duration::from_secs(5));
                saver.save_timer_snapshot();
            });

            #[cfg(windows)]
            {
                let mini_app = app.handle().clone();
                thread::spawn(move || loop {
                    thread::sleep(Duration::from_secs(1));
                    if !commands::mini_timer_enabled() {
                        continue;
                    }
                    if let Some(window) = mini_app.get_webview_window("mini") {
                        if commands::fullscreen_foreground(&window) {
                            let _ = window.hide();
                            continue;
                        }
                        if !window.is_visible().unwrap_or(false) {
                            let _ = commands::position_mini_window(&mini_app, &window);
                            let _ = window.show();
                            let _ = window.set_always_on_top(true);
                            let _ = commands::position_mini_window(&mini_app, &window);
                        }
                        commands::ensure_mini_window(&mini_app, &window);
                    }
                });
            }

            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                    if let Some(store) = window.app_handle().try_state::<AppStore>() {
                        if store.should_show_tray_hint() {
                            let _ = window.emit("study://tray-hint", ());
                            let _ = window
                                .app_handle()
                                .notification()
                                .builder()
                                .title("个人工作台仍在运行")
                                .body("窗口已隐藏到系统托盘，单击托盘图标可重新打开。")
                                .show();
                        }
                    }
                }
            }
            WindowEvent::Destroyed => {
                if let Some(store) = window.app_handle().try_state::<AppStore>() {
                    store.save_for_exit();
                }
            }
            _ => {}
        });

    let app = builder
        .build(tauri::generate_context!())
        .expect("启动个人工作台失败");
    app.run(|handle, event| {
        if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
            if let Some(store) = handle.try_state::<AppStore>() {
                store.save_for_exit();
            }
        }
    });
}
