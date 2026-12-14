use std::sync::atomic::{AtomicBool, Ordering};

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::model::*;
use crate::store::AppStore;

static MINI_ENABLED: AtomicBool = AtomicBool::new(false);

pub(crate) fn mini_timer_enabled() -> bool {
    MINI_ENABLED.load(Ordering::Relaxed)
}

#[tauri::command]
pub fn get_app_state(store: State<'_, AppStore>) -> AppView {
    store.view()
}

#[tauri::command]
pub fn retry_save(store: State<'_, AppStore>) -> AppView {
    store.retry_save()
}

#[tauri::command]
pub fn complete_onboarding(
    store: State<'_, AppStore>,
    names: Vec<String>,
    goal_mode: String,
    daily_goal_min: i64,
    weekly_goal_min: i64,
    rest_weekdays: Vec<u8>,
) -> Result<AppView, String> {
    let mode = if goal_mode == "weekly" {
        GoalMode::Weekly
    } else {
        GoalMode::Daily
    };
    store.complete_onboarding(
        names,
        mode,
        daily_goal_min,
        weekly_goal_min,
        rest_weekdays,
    )
}

#[tauri::command]
pub fn start_timer(store: State<'_, AppStore>) -> Result<AppView, String> {
    store.start_timer()
}

#[tauri::command]
pub fn pause_timer(store: State<'_, AppStore>) -> Result<AppView, String> {
    store.pause_timer()
}

#[tauri::command]
pub fn toggle_timer(store: State<'_, AppStore>) -> Result<AppView, String> {
    store.toggle_timer()
}

#[tauri::command]
pub fn resume_timer(store: State<'_, AppStore>, deduct_ms: i64) -> Result<AppView, String> {
    store.resume_timer(deduct_ms)
}

#[tauri::command]
pub fn reset_timer(store: State<'_, AppStore>) -> Result<AppView, String> {
    store.reset_timer()
}

#[tauri::command]
pub fn set_active_subject(
    store: State<'_, AppStore>,
    subject_id: String,
) -> Result<AppView, String> {
    store.set_active_subject(&subject_id)
}

#[tauri::command]
pub fn switch_timer_subject(
    store: State<'_, AppStore>,
    subject_id: String,
    split: bool,
) -> Result<AppView, String> {
    store.switch_timer_subject(&subject_id, split)
}

#[tauri::command]
pub fn end_timer(
    store: State<'_, AppStore>,
    duration_ms: i64,
    note: Option<String>,
) -> Result<EndTimerResult, String> {
    let (view, session) = store.end_timer(duration_ms, note)?;
    Ok(EndTimerResult {
        saved: session.is_some(),
        view,
        session,
    })
}

#[tauri::command]
pub fn add_manual_session(
    store: State<'_, AppStore>,
    subject_id: String,
    start_ts: i64,
    end_ts: i64,
    note: Option<String>,
) -> Result<AppView, String> {
    store.add_manual_session(&subject_id, start_ts, end_ts, note)
}

#[tauri::command]
pub fn update_session(
    store: State<'_, AppStore>,
    id: String,
    subject_id: String,
    start_ts: i64,
    end_ts: i64,
    note: Option<String>,
) -> Result<AppView, String> {
    store.update_session(&id, &subject_id, start_ts, end_ts, note)
}

#[tauri::command]
pub fn delete_session(store: State<'_, AppStore>, id: String) -> Result<AppView, String> {
    store.delete_session(&id)
}

#[tauri::command]
pub fn restore_session(
    store: State<'_, AppStore>,
    session: StudySession,
) -> Result<AppView, String> {
    store.restore_session(session)
}

#[tauri::command]
pub fn add_subject(
    store: State<'_, AppStore>,
    name: String,
    color: String,
) -> Result<AppView, String> {
    store.add_subject(name, color)
}

#[tauri::command]
pub fn update_subject(
    store: State<'_, AppStore>,
    id: String,
    name: String,
    color: String,
) -> Result<AppView, String> {
    store.update_subject(&id, name, color)
}

#[tauri::command]
pub fn set_subject_archived(
    store: State<'_, AppStore>,
    id: String,
    archived: bool,
) -> Result<AppView, String> {
    store.set_subject_archived(&id, archived)
}

#[tauri::command]
pub fn delete_subject(
    store: State<'_, AppStore>,
    id: String,
    mode: String,
    target_id: Option<String>,
) -> Result<AppView, String> {
    store.delete_subject(&id, &mode, target_id)
}

#[tauri::command]
pub fn add_task(
    store: State<'_, AppStore>,
    subject_id: String,
    parent_id: Option<String>,
    title: String,
) -> Result<TaskResult, String> {
    store.add_task(&subject_id, parent_id, title)
}

#[tauri::command]
pub fn update_task(
    store: State<'_, AppStore>,
    id: String,
    title: String,
    note: Option<String>,
    status: String,
) -> Result<AppView, String> {
    let status = match status.as_str() {
        "doing" => TaskStatus::Doing,
        "done" => TaskStatus::Done,
        _ => TaskStatus::Todo,
    };
    store.update_task(&id, title, note, status)
}

#[tauri::command]
pub fn delete_task(store: State<'_, AppStore>, id: String) -> Result<AppView, String> {
    store.delete_task(&id)
}

#[tauri::command]
pub fn move_task(
    store: State<'_, AppStore>,
    id: String,
    action: String,
) -> Result<AppView, String> {
    store.move_task(&id, &action)
}

#[tauri::command]
pub fn add_note(store: State<'_, AppStore>, content: String) -> Result<AppView, String> {
    store.add_note(content)
}

#[tauri::command]
pub fn update_note(
    store: State<'_, AppStore>,
    id: String,
    content: String,
) -> Result<AppView, String> {
    store.update_note(&id, content)
}

#[tauri::command]
pub fn delete_note(store: State<'_, AppStore>, id: String) -> Result<AppView, String> {
    store.delete_note(&id)
}

#[tauri::command]
pub fn set_note_pinned(
    store: State<'_, AppStore>,
    id: String,
    pinned: bool,
) -> Result<AppView, String> {
    store.set_note_pinned(&id, pinned)
}

#[tauri::command]
pub fn set_current_task(
    store: State<'_, AppStore>,
    id: Option<String>,
) -> Result<AppView, String> {
    store.set_current_task(id)
}

#[tauri::command]
pub fn start_task_timer(store: State<'_, AppStore>, id: String) -> Result<AppView, String> {
    store.start_task_timer(&id)
}

#[tauri::command]
pub fn set_goal_settings(
    store: State<'_, AppStore>,
    goal_mode: String,
    daily_goal_min: i64,
    weekly_goal_min: i64,
    rest_weekdays: Vec<u8>,
) -> Result<AppView, String> {
    let mode = if goal_mode == "weekly" {
        GoalMode::Weekly
    } else {
        GoalMode::Daily
    };
    store.set_goal_settings(mode, daily_goal_min, weekly_goal_min, rest_weekdays)
}

#[tauri::command]
pub fn import_data(
    store: State<'_, AppStore>,
    payload: ImportPayload,
    mode: String,
) -> Result<ImportResponse, String> {
    let (view, result) = store.import_data(payload, &mode)?;
    Ok(ImportResponse { view, result })
}

#[tauri::command]
pub fn clear_data(store: State<'_, AppStore>, scope: String) -> Result<AppView, String> {
    store.clear_data(&scope)
}

#[tauri::command]
pub fn restore_backup(
    store: State<'_, AppStore>,
    launcher: State<'_, crate::launcher::LauncherState>,
    path: String,
) -> Result<AppView, String> {
    let raw = std::fs::read_to_string(&path).map_err(|error| format!("读取备份文件失败：{error}"))?;
    if let Ok(value) = serde_json::from_str::<serde_json::Value>(&raw) {
        if value.get("bundleType").and_then(|v| v.as_str()) == Some("full") {
            let study_val = value
                .get("study")
                .ok_or_else(|| "全量备份缺少学习数据。".to_string())?;
            let launcher_val = value
                .get("launcher")
                .ok_or_else(|| "全量备份缺少启动器数据。".to_string())?;
            let incoming_launcher: crate::launcher::LauncherStore =
                serde_json::from_value(launcher_val.clone())
                    .map_err(|error| format!("解析启动器备份失败：{error}"))?;
            let temp = tempfile::NamedTempFile::new()
                .map_err(|error| format!("创建临时恢复文件失败：{error}"))?;
            let study_text = serde_json::to_string_pretty(study_val)
                .map_err(|error| format!("序列化学习数据失败：{error}"))?;
            std::fs::write(temp.path(), study_text)
                .map_err(|error| format!("写入临时恢复文件失败：{error}"))?;
            let view = store.restore_backup(temp.path())?;
            launcher.replace_store(incoming_launcher)?;
            return Ok(view);
        }
    }
    store.restore_backup(std::path::Path::new(&path))
}

#[tauri::command]
pub fn export_full_backup(
    store: State<'_, AppStore>,
    launcher: State<'_, crate::launcher::LauncherState>,
    path: String,
) -> Result<(), String> {
    let study_raw = store.export_json()?;
    let study_val: serde_json::Value =
        serde_json::from_str(&study_raw).map_err(|error| format!("解析学习数据失败：{error}"))?;
    let launcher_snapshot = launcher.export_snapshot()?;
    let bundle = serde_json::json!({
        "app": "personal-workbench",
        "bundleType": "full",
        "version": 1,
        "exportedAt": chrono::Utc::now().to_rfc3339(),
        "study": study_val,
        "launcher": launcher_snapshot,
    });
    let text = serde_json::to_string_pretty(&bundle)
        .map_err(|error| format!("序列化全量备份失败：{error}"))?;
    let target = std::path::PathBuf::from(path);
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|error| format!("创建目录失败：{error}"))?;
        }
    }
    crate::store::write_atomic(&target, text.as_bytes())
        .map_err(|error| format!("写入全量备份失败：{error}"))
}

#[tauri::command]
pub fn export_to_path(
    store: State<'_, AppStore>,
    kind: String,
    path: String,
) -> Result<(), String> {
    store.export_to_path(&kind, &path)
}

#[tauri::command]
pub fn open_data_dir(store: State<'_, AppStore>) -> Result<(), String> {
    let path = store.data_dir();
    std::process::Command::new("explorer")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("打开数据目录失败：{error}"))
}

#[tauri::command]
pub fn set_window_theme(app: AppHandle, dark: bool) -> Result<(), String> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let theme = if dark {
        tauri::Theme::Dark
    } else {
        tauri::Theme::Light
    };
    window
        .set_theme(Some(theme))
        .map_err(|error| format!("设置窗口主题失败：{error}"))
}

#[cfg(windows)]
fn taskbar_uses_light_theme() -> bool {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY_CURRENT_USER, KEY_READ, REG_DWORD,
    };

    fn wide(value: &str) -> Vec<u16> {
        std::ffi::OsStr::new(value)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    let subkey = wide(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
    let value = wide("SystemUsesLightTheme");
    let mut key = std::ptr::null_mut();
    let mut light = true;

    unsafe {
        if RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_READ, &mut key) != ERROR_SUCCESS {
            return light;
        }
        let mut data: u32 = 1;
        let mut size = std::mem::size_of::<u32>() as u32;
        let mut kind = 0u32;
        let status = RegQueryValueExW(
            key,
            value.as_ptr(),
            std::ptr::null(),
            &mut kind,
            &mut data as *mut u32 as *mut u8,
            &mut size,
        );
        if status == ERROR_SUCCESS && kind == REG_DWORD {
            light = data != 0;
        }
        RegCloseKey(key);
    }

    light
}

#[cfg(not(windows))]
fn taskbar_uses_light_theme() -> bool {
    true
}

#[tauri::command]
pub fn get_taskbar_theme() -> bool {
    taskbar_uses_light_theme()
}

#[tauri::command]
pub fn window_action(app: AppHandle, action: String) -> Result<(), String> {
    let Some(window) = app.get_webview_window("main") else {
        return Err("主窗口不存在，无法执行窗口操作".into());
    };
    match action.as_str() {
        "minimize" => window.minimize(),
        "maximize" => window.is_maximized().and_then(|maximized| {
            if maximized { window.unmaximize() } else { window.maximize() }
        }),
        "close" => window.close(),
        _ => return Err("未知窗口操作".into()),
    }
    .map_err(|error| format!("窗口操作失败：{error}"))
}

#[tauri::command]
pub fn start_window_drag(app: AppHandle) -> Result<(), String> {
    let Some(window) = app.get_webview_window("main") else {
        return Err("主窗口不存在，无法拖动".into());
    };
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::{HWND, POINT};
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
            GetAsyncKeyState, ReleaseCapture, VK_LBUTTON,
        };
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetCursorPos, PostMessageW, HTCAPTION, WM_NCLBUTTONDOWN,
        };

        let hwnd_raw = window
            .hwnd()
            .map_err(|error| format!("获取主窗口句柄失败：{error}"))?
            .0 as isize;
        app.run_on_main_thread(move || {
            // 仅在左键仍按住时交由系统拖动，避免误触或竞态导致消息丢失
            let pressed = unsafe { (GetAsyncKeyState(i32::from(VK_LBUTTON)) as u16 & 0x8000) != 0 };
            if !pressed {
                return;
            }
            let mut pos = POINT { x: 0, y: 0 };
            if unsafe { GetCursorPos(&mut pos) } == 0 {
                return;
            }
            let packed_pos =
                (((pos.y as i16 as u16) as isize) << 16) | ((pos.x as i16 as u16) as isize);
            unsafe {
                let _ = ReleaseCapture();
                let _ = PostMessageW(
                    hwnd_raw as HWND,
                    WM_NCLBUTTONDOWN,
                    HTCAPTION as usize,
                    packed_pos,
                );
            }
        })
        .map_err(|error| format!("调度窗口拖动失败：{error}"))
    }
    #[cfg(not(windows))]
    {
        window
            .start_dragging()
            .map_err(|error| format!("窗口拖动失败：{error}"))
    }
}

#[tauri::command]
pub fn set_mini_timer(app: AppHandle, enabled: bool) -> Result<(), String> {
    MINI_ENABLED.store(enabled, Ordering::Relaxed);
    let Some(window) = app.get_webview_window("mini") else {
        return Err("迷你计时窗口不存在".into());
    };
    if !enabled {
        return window.hide().map_err(|error| format!("隐藏迷你计时失败：{error}"));
    }
    position_mini_window(&app, &window)?;
    window.show().map_err(|error| format!("显示迷你计时失败：{error}"))?;
    window
        .set_always_on_top(true)
        .map_err(|error| format!("设置迷你计时置顶失败：{error}"))?;
    position_mini_window(&app, &window)?;
    raise_mini_window(&window);
    Ok(())
}

#[tauri::command]
pub fn show_mini_menu(
    app: AppHandle,
    window: tauri::WebviewWindow,
    countdown_minutes: i64,
    show_elapsed: bool,
    timer_status: String,
) -> Result<(), String> {
    let locked = timer_status == "running";
    let idle = timer_status == "idle";
    let toggle_label = match timer_status.as_str() {
        "running" => "暂停计时",
        "paused" => "继续计时",
        _ => "开始计时",
    };

    let show_item = MenuItem::with_id(&app, "mini-show", "显示主窗口", true, None::<&str>)
        .map_err(|e| format!("创建菜单项失败：{e}"))?;
    let toggle_item = MenuItem::with_id(&app, "mini-toggle", toggle_label, true, None::<&str>)
        .map_err(|e| format!("创建菜单项失败：{e}"))?;
    let end_item = MenuItem::with_id(&app, "mini-end", "结束并保存", !idle, None::<&str>)
        .map_err(|e| format!("创建菜单项失败：{e}"))?;
    let sep1 = PredefinedMenuItem::separator(&app).map_err(|e| format!("创建分隔线失败：{e}"))?;

    let mode_0 = CheckMenuItem::with_id(
        &app,
        "mini-mode-0",
        "正计时",
        !locked,
        countdown_minutes == 0,
        None::<&str>,
    )
    .map_err(|e| format!("创建菜单项失败：{e}"))?;
    let presets = [15_i64, 25, 45, 60];
    let mut preset_items = Vec::with_capacity(presets.len());
    for minutes in presets {
        let item = CheckMenuItem::with_id(
            &app,
            format!("mini-mode-{minutes}"),
            format!("倒计时 {minutes} 分钟"),
            !locked,
            countdown_minutes == minutes,
            None::<&str>,
        )
        .map_err(|e| format!("创建菜单项失败：{e}"))?;
        preset_items.push(item);
    }

    let custom_item = if countdown_minutes > 0 && !presets.contains(&countdown_minutes) {
        Some(
            CheckMenuItem::with_id(
                &app,
                "mini-mode-custom",
                format!("当前：倒计时 {countdown_minutes} 分钟"),
                false,
                true,
                None::<&str>,
            )
            .map_err(|e| format!("创建菜单项失败：{e}"))?,
        )
    } else {
        None
    };

    let display_sep = if countdown_minutes > 0 {
        Some(PredefinedMenuItem::separator(&app).map_err(|e| format!("创建分隔线失败：{e}"))?)
    } else {
        None
    };
    let display_item = if countdown_minutes > 0 {
        Some(
            CheckMenuItem::with_id(
                &app,
                "mini-display-toggle",
                "任务栏显示倒计时剩余",
                true,
                !show_elapsed,
                None::<&str>,
            )
            .map_err(|e| format!("创建菜单项失败：{e}"))?,
        )
    } else {
        None
    };

    let sep2 = PredefinedMenuItem::separator(&app).map_err(|e| format!("创建分隔线失败：{e}"))?;
    let hide_item = MenuItem::with_id(&app, "mini-hide", "隐藏迷你计时器", true, None::<&str>)
        .map_err(|e| format!("创建菜单项失败：{e}"))?;

    let mut items: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = vec![
        &show_item,
        &toggle_item,
        &end_item,
        &sep1,
        &mode_0,
    ];
    for item in &preset_items {
        items.push(item);
    }
    if let Some(ref custom) = custom_item {
        items.push(custom);
    }
    if let (Some(ref sep), Some(ref display)) = (&display_sep, &display_item) {
        items.push(sep);
        items.push(display);
    }
    items.push(&sep2);
    items.push(&hide_item);

    let menu = Menu::with_items(&app, &items).map_err(|e| format!("创建迷你菜单失败：{e}"))?;
    window
        .popup_menu(&menu)
        .map_err(|e| format!("弹出迷你菜单失败：{e}"))
}

pub(crate) fn handle_mini_menu_event(app: &AppHandle, event: tauri::menu::MenuEvent) {
    let id = event.id().as_ref();
    match id {
        "mini-show" => crate::tray::show_main(app),
        "mini-toggle" => {
            let _ = app.emit("shortcut-start-pause", ());
        }
        "mini-end" => {
            let _ = app.emit("shortcut-end", ());
            crate::tray::show_main(app);
        }
        "mini-display-toggle" => {
            let _ = app.emit("mini://toggle-display", ());
        }
        "mini-hide" => {
            let _ = set_mini_timer(app.clone(), false);
            let _ = app.emit("mini://hidden", ());
        }
        _ => {
            if let Some(raw) = id.strip_prefix("mini-mode-") {
                if let Ok(minutes) = raw.parse::<i64>() {
                    let _ = app.emit("study://countdown-minutes", minutes.max(0));
                }
            }
        }
    }
}

pub(crate) fn mini_target_position(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
) -> Result<Option<(i32, i32)>, String> {
    let size = window.outer_size().map_err(|error| error.to_string())?;
    if let Some((left, top, taskbar_height)) = taskbar_rect() {
        let x = left + 8;
        let y = top + (taskbar_height - size.height as i32) / 2;
        return Ok(Some((x, y)));
    }
    let monitor = window
        .current_monitor()
        .map_err(|error| error.to_string())?
        .or_else(|| {
            app.get_webview_window("main")
                .and_then(|main| main.current_monitor().ok().flatten())
        });
    Ok(monitor.map(|monitor| {
        let area = monitor.work_area();
        let gap = (8.0 * monitor.scale_factor()) as i32;
        let vertical_gap = 52.0 * monitor.scale_factor();
        let x = area.position.x + gap;
        let y = area.position.y + area.size.height as i32 - vertical_gap as i32;
        (x, y)
    }))
}

pub(crate) fn position_mini_window(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
) -> Result<(), String> {
    if let Some((x, y)) = mini_target_position(app, window)? {
        window
            .set_position(tauri::PhysicalPosition::new(x, y))
            .map_err(|error| format!("定位迷你计时失败：{error}"))?;
    }
    Ok(())
}

#[cfg(windows)]
pub(crate) fn ensure_mini_window(app: &AppHandle, window: &tauri::WebviewWindow) {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowRect, SetWindowPos, HWND_TOPMOST, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE,
        SWP_NOMOVE, SWP_NOSIZE,
    };

    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    if let Ok(Some((target_x, target_y))) = mini_target_position(app, window) {
        let mut rect = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        let moved = unsafe { GetWindowRect(hwnd.0, &mut rect) } != 0
            && ((rect.left - target_x).abs() > 1 || (rect.top - target_y).abs() > 1);
        if moved {
            let _ = window.set_position(tauri::PhysicalPosition::new(target_x, target_y));
            unsafe {
                SetWindowPos(
                    hwnd.0,
                    HWND_TOPMOST,
                    target_x,
                    target_y,
                    0,
                    0,
                    SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
                );
            }
            return;
        }
    }
    unsafe {
        SetWindowPos(
            hwnd.0,
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
        );
    }
}

#[cfg(not(windows))]
pub(crate) fn ensure_mini_window(_app: &AppHandle, _window: &tauri::WebviewWindow) {}

#[cfg(windows)]
pub(crate) fn fullscreen_foreground(mini_window: &tauri::WebviewWindow) -> bool {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
        MONITOR_DEFAULTTONULL,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetWindowRect, IsIconic,
    };

    let foreground = unsafe { GetForegroundWindow() };
    if foreground.is_null() {
        return false;
    }
    if let Ok(mini_hwnd) = mini_window.hwnd() {
        if foreground == mini_hwnd.0 {
            return false;
        }
    }
    if unsafe { IsIconic(foreground) } != 0 {
        return false;
    }

    let mut class_buf = [0u16; 64];
    let class_len = unsafe { GetClassNameW(foreground, class_buf.as_mut_ptr(), class_buf.len() as i32) };
    if class_len > 0 {
        let class_name = String::from_utf16_lossy(&class_buf[..class_len as usize]);
        if matches!(
            class_name.as_str(),
            "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
        ) {
            return false;
        }
    }

    let mut rect = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    if unsafe { GetWindowRect(foreground, &mut rect) } == 0 {
        return false;
    }

    let target_monitor = mini_window
        .hwnd()
        .ok()
        .map(|hwnd| unsafe { MonitorFromWindow(hwnd.0, MONITOR_DEFAULTTONEAREST) });
    let fg_monitor = unsafe { MonitorFromWindow(foreground, MONITOR_DEFAULTTONULL) };
    if fg_monitor.is_null() {
        return false;
    }
    if let Some(mini_mon) = target_monitor {
        if !mini_mon.is_null() && fg_monitor != mini_mon {
            return false;
        }
    }

    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        rcMonitor: RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        },
        rcWork: RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        },
        dwFlags: 0,
    };
    if unsafe { GetMonitorInfoW(fg_monitor, &mut info) } == 0 {
        return false;
    }

    rect.left <= info.rcMonitor.left
        && rect.top <= info.rcMonitor.top
        && rect.right >= info.rcMonitor.right
        && rect.bottom >= info.rcMonitor.bottom
}

#[cfg(not(windows))]
pub(crate) fn fullscreen_foreground(_mini_window: &tauri::WebviewWindow) -> bool {
    false
}

#[cfg(windows)]
pub(crate) fn raise_mini_window(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    };
    if let Ok(hwnd) = window.hwnd() {
        unsafe {
            SetWindowPos(
                hwnd.0,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }
}

#[cfg(not(windows))]
pub(crate) fn raise_mini_window(_window: &tauri::WebviewWindow) {}

#[cfg(windows)]
fn taskbar_rect() -> Option<(i32, i32, i32)> {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowW, GetWindowRect};
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    let class: Vec<u16> = OsStr::new("Shell_TrayWnd")
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        let handle = FindWindowW(class.as_ptr(), std::ptr::null());
        if handle.is_null() {
            return None;
        }
        let mut rect: RECT = std::mem::zeroed();
        if GetWindowRect(handle, &mut rect) == 0 {
            return None;
        }
        let height = rect.bottom - rect.top;
        if height <= 0 {
            return None;
        }
        Some((rect.left, rect.top, height))
    }
}

#[cfg(not(windows))]
fn taskbar_rect() -> Option<(i32, i32, i32)> {
    None
}

#[tauri::command]
pub fn get_autostart(app: AppHandle) -> Result<bool, String> {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch()
        .is_enabled()
        .map_err(|error| format!("读取开机启动状态失败：{error}"))
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    use tauri_plugin_autostart::ManagerExt;
    let manager = app.autolaunch();
    let result = if enabled {
        manager.enable()
    } else {
        manager.disable()
    };
    result.map_err(|error| format!("设置开机启动失败：{error}"))?;
    manager
        .is_enabled()
        .map_err(|error| format!("读取开机启动状态失败：{error}"))
}

