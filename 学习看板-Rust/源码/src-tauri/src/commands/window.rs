use std::sync::atomic::{AtomicBool, Ordering};

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::store::AppStore;

static MINI_ENABLED: AtomicBool = AtomicBool::new(false);

pub(crate) fn mini_timer_enabled() -> bool {
    MINI_ENABLED.load(Ordering::Relaxed)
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
pub fn get_taskbar_visible() -> bool {
    visible_shell_tray_rect().is_some()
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
    store: State<'_, AppStore>,
    countdown_minutes: i64,
    show_elapsed: bool,
    show_today: bool,
    timer_status: String,
) -> Result<(), String> {
    let auto_timer = store.auto_timer_enabled();
    let locked = timer_status == "running";
    let countdown_running = locked && !auto_timer && countdown_minutes > 0;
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
        !countdown_running,
        !auto_timer && countdown_minutes == 0,
        None::<&str>,
    )
    .map_err(|e| format!("创建菜单项失败：{e}"))?;
    let mode_auto = CheckMenuItem::with_id(
        &app,
        "mini-mode-auto",
        "自动计时（5 分钟无操作暂停）",
        !countdown_running,
        auto_timer,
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
            !auto_timer && countdown_minutes == minutes,
            None::<&str>,
        )
        .map_err(|e| format!("创建菜单项失败：{e}"))?;
        preset_items.push(item);
    }

    let custom_item = if !auto_timer && countdown_minutes > 0 && !presets.contains(&countdown_minutes) {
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

    let display_sep = PredefinedMenuItem::separator(&app).map_err(|e| format!("创建分隔线失败：{e}"))?;
    let today_item = CheckMenuItem::with_id(
        &app,
        "mini-today-toggle",
        "任务栏显示今日累计",
        true,
        show_today,
        None::<&str>,
    )
    .map_err(|e| format!("创建菜单项失败：{e}"))?;
    let display_item = if !auto_timer && countdown_minutes > 0 {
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
        &mode_auto,
    ];
    for item in &preset_items {
        items.push(item);
    }
    if let Some(ref custom) = custom_item {
        items.push(custom);
    }
    items.push(&display_sep);
    items.push(&today_item);
    if let Some(ref display) = display_item {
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
        "mini-today-toggle" => {
            let _ = app.emit("mini://toggle-today", ());
        }
        "mini-hide" => {
            let _ = set_mini_timer(app.clone(), false);
            let _ = app.emit("mini://hidden", ());
        }
        "mini-mode-auto" => {
            if let Some(store) = app.try_state::<AppStore>() {
                let locked = store.timer_status() == crate::model::TimerStatus::Running;
                let countdown_running = locked
                    && !store.auto_timer_enabled()
                    && crate::tray::current_countdown_minutes_pref() > 0;
                if countdown_running {
                    return;
                }
                if store.set_auto_timer(true).is_err() {
                    return;
                }
                crate::tray::update(app, &store);
            }
        }
        _ => {
            if let Some(raw) = id.strip_prefix("mini-mode-") {
                if let Ok(minutes) = raw.parse::<i64>() {
                    let minutes = minutes.max(0);
                    if let Some(store) = app.try_state::<AppStore>() {
                        let locked = store.timer_status() == crate::model::TimerStatus::Running;
                        let countdown_running = locked
                            && !store.auto_timer_enabled()
                            && crate::tray::current_countdown_minutes_pref() > 0;
                        if (minutes > 0 && locked) || countdown_running {
                            return;
                        }
                        if store.auto_timer_enabled() && store.set_auto_timer(false).is_err() {
                            return;
                        }
                        crate::tray::set_countdown_minutes_pref(minutes);
                        let _ = app.emit("study://countdown-minutes", minutes);
                        crate::tray::update(app, &store);
                    } else {
                        crate::tray::set_countdown_minutes_pref(minutes);
                        let _ = app.emit("study://countdown-minutes", minutes);
                    }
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
        let scale = monitor.scale_factor();
        let monitor_bottom = monitor.position().y + monitor.size().height as i32;
        let work_bottom = area.position.y + area.size.height as i32;
        fallback_mini_position(
            area.position.x,
            work_bottom,
            monitor_bottom,
            size.height as i32,
            scale,
        )
    }))
}

fn fallback_mini_position(
    area_left: i32,
    work_bottom: i32,
    monitor_bottom: i32,
    mini_height: i32,
    scale: f64,
) -> (i32, i32) {
    let gap = (8.0 * scale) as i32;
    let reserved_bottom = monitor_bottom - work_bottom;
    let x = area_left + gap;
    // 任务栏不可探测时优先贴合底部预留栏居中，避免向上漂浮到桌面上方
    let y = if reserved_bottom >= mini_height {
        work_bottom + (reserved_bottom - mini_height) / 2
    } else {
        monitor_bottom - mini_height - (4.0 * scale) as i32
    };
    (x, y)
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
fn rect_intersection_size(
    a: &windows_sys::Win32::Foundation::RECT,
    b: &windows_sys::Win32::Foundation::RECT,
) -> (i32, i32) {
    let left = a.left.max(b.left);
    let top = a.top.max(b.top);
    let right = a.right.min(b.right);
    let bottom = a.bottom.min(b.bottom);
    ((right - left).max(0), (bottom - top).max(0))
}

#[cfg(windows)]
fn visible_shell_tray_rect() -> Option<(i32, i32, i32)> {
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONULL,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowRect, IsWindowVisible,
    };

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let mut class_buf = [0u16; 64];
        let len = GetClassNameW(hwnd, class_buf.as_mut_ptr(), class_buf.len() as i32);
        if len <= 0 {
            return 1;
        }
        if String::from_utf16_lossy(&class_buf[..len as usize]) != "Shell_TrayWnd" {
            return 1;
        }
        let mut rect: RECT = std::mem::zeroed();
        if GetWindowRect(hwnd, &mut rect) == 0 {
            return 1;
        }
        let width = rect.right - rect.left;
        let height = rect.bottom - rect.top;
        if width <= 0 || height <= 0 {
            return 1;
        }
        let monitor = MonitorFromRect(&rect, MONITOR_DEFAULTTONULL);
        if monitor.is_null() {
            return 1;
        }
        let mut info: MONITORINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(monitor, &mut info) == 0 {
            return 1;
        }
        let (vis_w, vis_h) = rect_intersection_size(&rect, &info.rcMonitor);
        // 排除隐藏占位（如第三方任务栏的 0×0 假 Shell_TrayWnd）和已收起到屏幕外的自动隐藏任务栏
        if vis_w < 24 || vis_h < 24 {
            return 1;
        }
        let out = &mut *(lparam as *mut Option<(i32, i32, i32)>);
        *out = Some((rect.left, rect.top, height));
        0
    }

    let mut found: Option<(i32, i32, i32)> = None;
    unsafe {
        let _ = EnumWindows(Some(enum_proc), &mut found as *mut _ as LPARAM);
    }
    found
}

#[cfg(not(windows))]
fn visible_shell_tray_rect() -> Option<(i32, i32, i32)> {
    None
}

#[cfg(windows)]
fn appbar_taskbar_rect() -> Option<(i32, i32, i32)> {
    use windows_sys::Win32::UI::Shell::{SHAppBarMessage, ABM_GETTASKBARPOS, APPBARDATA};

    unsafe {
        let mut data: APPBARDATA = std::mem::zeroed();
        data.cbSize = std::mem::size_of::<APPBARDATA>() as u32;
        if SHAppBarMessage(ABM_GETTASKBARPOS, &mut data) == 0 {
            return None;
        }
        let width = data.rc.right - data.rc.left;
        let height = data.rc.bottom - data.rc.top;
        // 仅使用水平任务栏（顶部或底部），避免竖排任务栏导致垂直居中偏移
        if width <= 0 || height <= 0 || width <= height {
            return None;
        }
        Some((data.rc.left, data.rc.top, height))
    }
}

#[cfg(windows)]
fn taskbar_rect() -> Option<(i32, i32, i32)> {
    visible_shell_tray_rect().or_else(appbar_taskbar_rect)
}

#[cfg(not(windows))]
fn taskbar_rect() -> Option<(i32, i32, i32)> {
    None
}

#[cfg(test)]
mod tests {
    use super::fallback_mini_position;

    #[test]
    fn fallback_centers_inside_reserved_bottom_band() {
        // 2560x1440 @ 125%: work_bottom=1367, monitor_bottom=1440, mini_height=55
        let (x, y) = fallback_mini_position(0, 1367, 1440, 55, 1.25);
        assert_eq!(x, 10);
        assert_eq!(y, 1376);
    }

    #[test]
    fn fallback_clamps_near_monitor_bottom_when_no_reserved_band() {
        let (x, y) = fallback_mini_position(0, 1440, 1440, 55, 1.25);
        assert_eq!(x, 10);
        assert_eq!(y, 1380);
    }
}

