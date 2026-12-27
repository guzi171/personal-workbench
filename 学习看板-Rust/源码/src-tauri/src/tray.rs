use std::thread;
use std::sync::atomic::{AtomicI64, Ordering};
use std::time::Duration;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::model::TimerStatus;
use crate::store::AppStore;

pub struct TrayHandles {
    pub status: MenuItem<Wry>,
    pub mode_submenu: Submenu<Wry>,
    pub mode_stopwatch: CheckMenuItem<Wry>,
    pub mode_auto: CheckMenuItem<Wry>,
    pub mode_presets: Vec<CheckMenuItem<Wry>>,
    pub toggle: MenuItem<Wry>,
    pub end: MenuItem<Wry>,
}

pub const TRAY_COUNTDOWN_PRESETS: [i64; 4] = [15, 25, 45, 60];
static COUNTDOWN_MINUTES_PREF: AtomicI64 = AtomicI64::new(0);

pub fn set_countdown_minutes_pref(minutes: i64) {
    COUNTDOWN_MINUTES_PREF.store(minutes.max(0), Ordering::Relaxed);
}

pub(crate) fn current_countdown_minutes_pref() -> i64 {
    COUNTDOWN_MINUTES_PREF.load(Ordering::Relaxed).max(0)
}

pub fn build_tray(app: &tauri::App, store: &AppStore) -> tauri::Result<()> {
    let status = MenuItem::with_id(app, "status", "状态：空闲", false, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let show = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
    let mode_stopwatch = CheckMenuItem::with_id(app, "tray-mode-0", "正计时", true, true, None::<&str>)?;
    let mode_auto = CheckMenuItem::with_id(
        app,
        "tray-mode-auto",
        "自动计时（5 分钟无操作暂停）",
        true,
        false,
        None::<&str>,
    )?;
    let mode_sep = PredefinedMenuItem::separator(app)?;
    let mut mode_presets = Vec::with_capacity(TRAY_COUNTDOWN_PRESETS.len());
    for minutes in TRAY_COUNTDOWN_PRESETS {
        mode_presets.push(CheckMenuItem::with_id(
            app,
            format!("tray-mode-{minutes}"),
            format!("倒计时 {minutes} 分钟"),
            true,
            false,
            None::<&str>,
        )?);
    }
    let mut mode_refs: Vec<&dyn tauri::menu::IsMenuItem<Wry>> = vec![&mode_stopwatch, &mode_auto, &mode_sep];
    for item in &mode_presets {
        mode_refs.push(item);
    }
    let mode_submenu = Submenu::with_items(app, "计时模式", true, &mode_refs)?;
    let toggle = MenuItem::with_id(app, "toggle", "开始计时", true, None::<&str>)?;
    let end = MenuItem::with_id(app, "end", "结束并保存", false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出个人工作台", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[&status, &separator, &show, &mode_submenu, &toggle, &end, &quit],
    )?;

    TrayIconBuilder::with_id("main-tray")
        .icon(app.default_window_icon().expect("应用图标缺失").clone())
        .tooltip("个人工作台")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            id if id.starts_with("tray-mode-") => {
                handle_mode_event(app, id);
            }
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
        mode_submenu,
        mode_stopwatch,
        mode_auto,
        mode_presets,
        toggle,
        end,
    });
    update(app.handle(), store);
    Ok(())
}

fn handle_mode_event(app: &AppHandle, id: &str) {
    let Some(store) = app.try_state::<AppStore>() else {
        return;
    };
    let snap = store.tray_snapshot();
    let locked = snap.status == TimerStatus::Running;
    let countdown_running =
        locked && !snap.auto_timer && current_countdown_minutes_pref() > 0;
    if id == "tray-mode-auto" {
        if snap.auto_timer || !countdown_running {
            let _ = store.set_auto_timer(true);
        }
        return;
    }
    if let Some(raw) = id.strip_prefix("tray-mode-") {
        if let Ok(minutes) = raw.parse::<i64>() {
            let minutes = minutes.max(0);
            if (minutes > 0 && locked) || countdown_running {
                return;
            }
            if snap.auto_timer && store.set_auto_timer(false).is_err() {
                return;
            }
            set_countdown_minutes_pref(minutes);
            let _ = app.emit("study://countdown-minutes", minutes);
            update(app, &store);
        }
    }
}

pub fn spawn_updater(app: AppHandle, store: AppStore) {
    thread::spawn(move || loop {
        thread::sleep(Duration::from_secs(15));
        if store.timer_running() {
            update(&app, &store);
        }
    });
}

pub fn update(app: &AppHandle, store: &AppStore) {
    let snap = store.tray_snapshot();
    let handles = app.state::<TrayHandles>();
    let status = match snap.status {
        TimerStatus::Idle => {
            if snap.auto_timer {
                "自动待机"
            } else {
                "空闲"
            }
        }
        TimerStatus::Running => {
            if snap.auto_timer {
                "自动计时中"
            } else {
                "计时中"
            }
        }
        TimerStatus::Paused => match snap.auto_timer_state {
            crate::model::AutoTimerState::IdlePaused => "已自动暂停",
            crate::model::AutoTimerState::ManualPaused => "已手动暂停",
            _ => "已暂停",
        },
    };
    let elapsed = format_elapsed(snap.elapsed_ms);
    let status_text = format!("状态：{status} · {elapsed}");
    let _ = handles.status.set_text(&status_text);
    let toggle_text = match snap.status {
        TimerStatus::Running => "暂停计时",
        TimerStatus::Paused => "继续计时",
        TimerStatus::Idle => "开始计时",
    };
    let mode_pref = current_countdown_minutes_pref();
    let locked = snap.status == TimerStatus::Running;
    let countdown_running = locked && !snap.auto_timer && mode_pref > 0;
    let _ = handles.mode_stopwatch.set_enabled(!countdown_running);
    let _ = handles.mode_stopwatch.set_checked(!snap.auto_timer && mode_pref == 0);
    let _ = handles.mode_auto.set_enabled(!countdown_running);
    let _ = handles.mode_auto.set_checked(snap.auto_timer);
    for item in &handles.mode_presets {
        let _ = item.set_enabled(!locked);
    }
    for (index, minutes) in TRAY_COUNTDOWN_PRESETS.iter().enumerate() {
        if let Some(item) = handles.mode_presets.get(index) {
            let _ = item.set_checked(!snap.auto_timer && mode_pref == *minutes);
        }
    }
    let mode_label = if snap.auto_timer {
        "计时模式：自动计时"
    } else if mode_pref > 0 {
        if TRAY_COUNTDOWN_PRESETS.contains(&mode_pref) {
            "计时模式：倒计时"
        } else {
            "计时模式：自定义倒计时"
        }
    } else {
        "计时模式：正计时"
    };
    let _ = handles.mode_submenu.set_text(mode_label);
    let _ = handles.toggle.set_text(toggle_text);
    let _ = handles.toggle.set_enabled(snap.has_subjects);
    let _ = handles
        .end
        .set_enabled(snap.status != TimerStatus::Idle);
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

