use std::collections::{HashMap, HashSet};
use std::path::Path;

#[derive(Default, Clone)]
pub(super) struct ProcessSnapshot {
    pub(super) processes: HashMap<String, Vec<Option<String>>>,
}

#[cfg(windows)]
fn process_image_name(path: &str) -> Option<String> {
    let name = Path::new(path)
        .file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.to_lowercase())?;
    name.ends_with(".exe").then_some(name)
}

#[cfg(not(windows))]
fn process_image_name(_path: &str) -> Option<String> {
    None
}

pub(super) fn target_image_names<'a>(targets: impl IntoIterator<Item = &'a str>) -> HashSet<String> {
    targets
        .into_iter()
        .filter_map(process_image_name)
        .collect()
}

pub(super) fn resolve_running(target_path: &str, snapshot: &ProcessSnapshot) -> bool {
    let Some(image) = process_image_name(target_path) else {
        return false;
    };
    let Some(candidates) = snapshot.processes.get(&image) else {
        return false;
    };
    let target = target_path.to_lowercase();
    candidates
        .iter()
        .any(|candidate| match candidate {
            Some(path) => *path == target,
            None => true,
        })
}

#[cfg(windows)]
pub(super) fn process_snapshot_for_targets<'a>(
    targets: impl IntoIterator<Item = &'a str>,
) -> ProcessSnapshot {
    let filter = target_image_names(targets);
    if filter.is_empty() {
        return ProcessSnapshot::default();
    }
    cached_process_snapshot(Some(filter))
}

#[cfg(not(windows))]
pub(super) fn process_snapshot_for_targets<'a>(
    _targets: impl IntoIterator<Item = &'a str>,
) -> ProcessSnapshot {
    ProcessSnapshot::default()
}

#[cfg(windows)]
#[cfg_attr(not(test), allow(dead_code))]
pub(super) fn process_snapshot() -> ProcessSnapshot {
    cached_process_snapshot(None)
}

#[cfg(windows)]
fn cached_process_snapshot(filter: Option<HashSet<String>>) -> ProcessSnapshot {
    use std::sync::Mutex;
    use std::time::{Duration, Instant};

    struct CachedEntry {
        stamp: Instant,
        // None 表示全量快照；Some(set) 表示仅包含该目标进程名集合的快照
        covered_images: Option<HashSet<String>>,
        snapshot: ProcessSnapshot,
    }

    static CACHE: Mutex<Option<CachedEntry>> = Mutex::new(None);
    if let Ok(guard) = CACHE.lock() {
        if let Some(entry) = guard.as_ref() {
            if entry.stamp.elapsed() < Duration::from_secs(4) {
                let covered = match (&entry.covered_images, &filter) {
                    (None, _) => true,
                    (Some(existing), Some(requested)) => requested.is_subset(existing),
                    (Some(_), None) => false,
                };
                if covered {
                    return entry.snapshot.clone();
                }
            }
        }
    }
    let snapshot = build_process_snapshot(filter.as_ref());
    if let Ok(mut guard) = CACHE.lock() {
        *guard = Some(CachedEntry {
            stamp: Instant::now(),
            covered_images: filter,
            snapshot: snapshot.clone(),
        });
    }
    snapshot
}

#[cfg(not(windows))]
#[cfg_attr(not(test), allow(dead_code))]
pub(super) fn process_snapshot() -> ProcessSnapshot {
    ProcessSnapshot::default()
}

#[cfg(windows)]
fn build_process_snapshot(filter: Option<&HashSet<String>>) -> ProcessSnapshot {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    let mut snapshot = ProcessSnapshot::default();
    unsafe {
        let handle = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if handle == INVALID_HANDLE_VALUE {
            return snapshot;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        if Process32FirstW(handle, &mut entry) != 0 {
            loop {
                let length = entry
                    .szExeFile
                    .iter()
                    .position(|value| *value == 0)
                    .unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..length]).to_lowercase();
                if filter.is_none_or(|targets| targets.contains(&name)) {
                    let path = process_path(entry.th32ProcessID);
                    snapshot.processes.entry(name).or_default().push(path);
                }
                if Process32NextW(handle, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(handle);
    }
    snapshot
}

#[cfg(windows)]
fn process_path(pid: u32) -> Option<String> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };

    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut buffer = [0u16; 1024];
        let mut size = buffer.len() as u32;
        let status = QueryFullProcessImageNameW(handle, 0, buffer.as_mut_ptr(), &mut size);
        CloseHandle(handle);
        if status == 0 {
            return None;
        }
        Some(String::from_utf16_lossy(&buffer[..size as usize]).to_lowercase())
    }
}

#[cfg(test)]
pub(super) fn is_target_running(path: &str) -> bool {
    resolve_running(path, &process_snapshot())
}

