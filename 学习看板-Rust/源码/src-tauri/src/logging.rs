use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const MAX_BYTES: u64 = 512 * 1024;
const KEEP: usize = 3;
const MAX_DETAIL_CHARS: usize = 400;

static DIR: Mutex<Option<PathBuf>> = Mutex::new(None);
static WRITE_LOCK: Mutex<()> = Mutex::new(());

pub fn init(dir: &Path) {
    let _ = fs::create_dir_all(dir);
    if let Ok(mut guard) = DIR.lock() {
        *guard = Some(dir.to_path_buf());
    }
}

fn dir() -> Option<PathBuf> {
    DIR.lock().ok().and_then(|guard| guard.clone())
}

fn rotate(dir: &Path) {
    for index in (1..KEEP).rev() {
        let _ = fs::rename(
            dir.join(format!("app.{index}.log")),
            dir.join(format!("app.{}.log", index + 1)),
        );
    }
    let _ = fs::rename(dir.join("app.log"), dir.join("app.1.log"));
}

pub fn write(level: &str, event: &str, detail: &str) {
    let Some(dir) = dir() else {
        return;
    };
    let detail = detail
        .replace(['\n', '\r'], " ")
        .chars()
        .take(MAX_DETAIL_CHARS)
        .collect::<String>();
    let stamp = chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f");
    let line = if detail.trim().is_empty() {
        format!("{stamp} {level} {event}\n")
    } else {
        format!("{stamp} {level} {event} {detail}\n")
    };

    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = dir.join("app.log");
    if fs::metadata(&path).map(|meta| meta.len() > MAX_BYTES).unwrap_or(false) {
        rotate(&dir);
    }
    let _ = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .and_then(|mut file| file.write_all(line.as_bytes()));
}

fn normalize_level(level: &str) -> &'static str {
    match level.to_ascii_uppercase().as_str() {
        "ERROR" => "ERROR",
        "WARN" => "WARN",
        _ => "INFO",
    }
}

#[tauri::command]
pub fn log_client_event(level: String, event: String, detail: String) {
    let event: String = event.chars().take(80).collect();
    write(normalize_level(&level), &event, &detail);
}

#[tauri::command]
pub fn open_logs_dir() -> Result<(), String> {
    let dir = dir().ok_or_else(|| "日志目录尚未初始化".to_string())?;
    std::process::Command::new("explorer")
        .arg(dir)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("打开日志目录失败：{error}"))
}
