use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter};

use crate::model::now_ms;
use crate::store::AppStore;

const IDLE_THRESHOLD_MS: i64 = 5 * 60_000;

pub fn spawn(app: AppHandle, store: AppStore) {
    thread::spawn(move || {
        let mut last_tick = now_ms();
        loop {
            thread::sleep(Duration::from_secs(5));
            let now = now_ms();
            let gap = (now - last_tick).max(0);
            last_tick = now;

            if !store.timer_running() {
                continue;
            }

            let idle_ms = system_idle_ms();
            let suspend_gap = if gap >= 60_000 { gap } else { 0 };
            let away = idle_ms.max(suspend_gap);
            if away < IDLE_THRESHOLD_MS {
                continue;
            }

            if let Some(notice) = store.pause_for_idle(away) {
                let _ = app.emit("study://idle", &notice);
            }
        }
    });
}

#[cfg(windows)]
fn system_idle_ms() -> i64 {
    use windows_sys::Win32::System::SystemInformation::GetTickCount64;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

    let mut info = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    let ok = unsafe { GetLastInputInfo(&mut info) };
    if ok == 0 {
        return 0;
    }
    let now = unsafe { GetTickCount64() };
    idle_elapsed_ms(now, info.dwTime)
}

#[cfg(any(windows, test))]
fn idle_elapsed_ms(now: u64, last_input: u32) -> i64 {
    i64::from((now as u32).wrapping_sub(last_input))
}

#[cfg(not(windows))]
fn system_idle_ms() -> i64 {
    0
}

#[cfg(test)]
mod tests {
    use super::idle_elapsed_ms;

    #[test]
    fn idle_elapsed_uses_the_windows_input_clock_across_rollovers() {
        let wrap = 1_u64 << 32;
        assert_eq!(idle_elapsed_ms(300_000, 0), 300_000);
        assert_eq!(idle_elapsed_ms(wrap + 1_000, (wrap - 1_000) as u32), 2_000);
        assert_eq!(idle_elapsed_ms(3 * wrap + 123_000, 121_000), 2_000);
    }
}
