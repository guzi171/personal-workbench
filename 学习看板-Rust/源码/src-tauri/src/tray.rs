use std::thread;
use std::time::Duration;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::model::TimerStatus;
use crate::store::AppStore;

pub struct TrayHandles {
    pub status: MenuItem<Wry>,
    pub toggle: MenuItem<Wry>,
    pub end: MenuItem<Wry>,
}

pub fn build_tray(app: &tauri::App, store: &AppStore) -> tauri::Result<()> {
    let status = MenuItem::with_id(app, "status", "状态：空闲", false, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let show = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
    let toggle = MenuItem::with_id(app, "toggle", "开始计时", true, None::<&str>)?;
    let end = MenuItem::with_id(app, "end", "结束并保存", false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出个人工作台", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[&status, &separator, &show, &toggle, &end, &quit],
    )?;

    TrayIconBuilder::with_id("main-tray")
        .icon(app.default_window_icon().expect("应用图标缺失").clone())
        .tooltip("个人工作台")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "toggle" => {
                let _ = app.emit("shortcut-start-pause", ());
                show_main(app);
            }
            "end" => {
                let _ = app.emit("shortcut-end", ());
                show_main(app);
            }
            "quit" => {
                if let Some(store) = app.try_state::<AppStore>() {
                    store.save_for_exit();
                }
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
                show_main(tray.app_handle());
            }
        })
        .build(app)?;

    app.manage(TrayHandles {
        status,
        toggle,
        end,
    });
    update(app.handle(), store);
    Ok(())
}

pub fn spawn_updater(app: AppHandle, store: AppStore) {
    thread::spawn(move || loop {
        thread::sleep(Duration::from_secs(15));
        update(&app, &store);
    });
}

pub fn update(app: &AppHandle, store: &AppStore) {
    let view = store.view();
    let handles = app.state::<TrayHandles>();
    let status = match view.timer.status {
        TimerStatus::Idle => "空闲",
        TimerStatus::Running => "计时中",
        TimerStatus::Paused => "已暂停",
    };
    let elapsed = format_elapsed(view.elapsed_ms);
    let status_text = format!("状态：{status} · {elapsed}");
    let _ = handles.status.set_text(&status_text);
    let toggle_text = match view.timer.status {
        TimerStatus::Running => "暂停计时",
        TimerStatus::Paused => "继续计时",
        TimerStatus::Idle => "开始计时",
    };
    let _ = handles.toggle.set_text(toggle_text);
    let _ = handles
        .toggle
        .set_enabled(!view.subjects.is_empty());
    let _ = handles
        .end
        .set_enabled(view.timer.status != TimerStatus::Idle);
    if let Some(tray) = app.tray_by_id("main-tray") {
        let _ = tray.set_tooltip(Some(&format!("个人工作台 · {status} {elapsed}")));
    }
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn format_elapsed(ms: i64) -> String {
    let total = (ms / 1000).max(0);
    format!(
        "{:02}:{:02}:{:02}",
        total / 3600,
        (total % 3600) / 60,
        total % 60
    )
}

