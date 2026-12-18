use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use super::*;
pub(super) fn scan_shortcuts() -> Vec<(String, String)> {
    let mut roots = Vec::new();
    if let Some(appdata) = std::env::var_os("APPDATA") {
        roots.push(
            PathBuf::from(&appdata)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs"),
        );
    }
    if let Some(programdata) = std::env::var_os("PROGRAMDATA") {
        roots.push(
            PathBuf::from(&programdata)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs"),
        );
    }
    if let Some(userprofile) = std::env::var_os("USERPROFILE") {
        roots.push(PathBuf::from(&userprofile).join("Desktop"));
    }
    if let Some(public) = std::env::var_os("PUBLIC") {
        roots.push(PathBuf::from(&public).join("Desktop"));
    }

    let mut files = Vec::new();
    for root in roots {
        collect_shortcuts(&root, &mut files, 0);
    }

    let mut seen = Vec::new();
    let mut result = Vec::new();
    for path in files {
        let Some(name) = path
            .file_stem()
            .and_then(|value| value.to_str())
            .map(str::to_string)
        else {
            continue;
        };
        if should_skip(&name) {
            continue;
        }
        let path_text = path.display().to_string();
        let key = path_text.to_lowercase();
        if seen.iter().any(|value| value == &key) {
            continue;
        }
        seen.push(key);
        result.push((name, path_text));
        if result.len() >= 200 {
            break;
        }
    }
    result.sort_by_key(|item| item.0.to_lowercase());
    result
}

fn collect_shortcuts(dir: &Path, out: &mut Vec<PathBuf>, depth: u32) {
    if depth > 4 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_shortcuts(&path, out, depth + 1);
        } else {
            let extension = path
                .extension()
                .and_then(|value| value.to_str())
                .unwrap_or_default()
                .to_ascii_lowercase();
            if extension == "lnk" || extension == "url" {
                out.push(path);
            }
        }
    }
}

pub(super) fn should_skip(name: &str) -> bool {
    let lower = name.trim().to_lowercase();
    let exact = [
        "administrative tools",
        "command prompt",
        "component services",
        "computer management",
        "control panel",
        "device manager",
        "disk cleanup",
        "disk management",
        "event viewer",
        "local security policy",
        "performance monitor",
        "print management",
        "registry editor",
        "resource monitor",
        "services",
        "system configuration",
        "system information",
        "task manager",
        "windows memory diagnostic",
        "windows tools",
        "dfrgui",
        "tools for desktop apps",
        "tools for uwp apps",
        "character map",
        "git faqs (frequently asked questions)",
        "iscsi initiator",
        "memory diagnostics tool",
        "node.js website",
        "odbc data sources (32-bit)",
        "odbc data sources (64-bit)",
        "python 3.12 manuals (64-bit)",
        "python 3.12 module docs (64-bit)",
        "recoverydrive",
        "run",
        "security configuration management",
        "settings",
        "steps recorder",
        "task scheduler",
        "tutorials",
        "vctl 的命令提示符",
        "windows app cert kit",
    ];
    let contains = [
        "uninstall",
        "卸载",
        "readme",
        "帮助",
        "help",
        "license",
        "更新",
        "update",
        "changelog",
        "application verifier",
        "debuggable package manager",
        "developer command prompt",
        "developer powershell",
        "device provisioner",
        "remove ",
        "support center",
        "install additional",
        "documentation for",
        "windows defender",
        "windows firewall",
        "release note",
        "sample desktop apps",
        "sample uwp apps",
        "sample apps",
        "code samples",
        "sdk samples",
        "documentation",
        "user guide",
        "um080",
        "文档",
        "示例",
        "manuals",
        "module docs",
        "faqs",
        "app cert kit",
        "odbc data sources",
        "memory diagnostics",
        "steps recorder",
        "security configuration management",
        "recoverydrive",
        "task scheduler",
        "iscsi initiator",
        "node.js website",
        "git faqs",
        "vctl ",
    ];
    exact.contains(&lower.as_str()) || contains.iter().any(|keyword| lower.contains(keyword))
}

pub(super) fn suggest_category(name: &str) -> Option<&'static str> {
    let lower = name.to_lowercase();
    let matches = |keywords: &[&str]| keywords.iter().any(|keyword| lower.contains(keyword));
    if matches(&["j-link", "j-flash", "j-mem", "j-scope", "segger"]) {
        return Some("J-Link");
    }
    if matches(&["claude", "cherry studio", "deepseek", "cursor", "qoder", "opencode", "cline", "trae", "kiro", "codex", "copilot", "gemini", "chatgpt"]) {
        return Some("AI 工具");
    }
    if matches(&["qq音乐", "网易云", "酷狗", "酷我", "spotify", "汽水音乐"]) {
        return Some("音乐");
    }
    if matches(&["visual studio", "github", "tortoisegit", "stm32", "keil", "atk_xcom", "python", "node.js", "docker", "postman", "wireshark", "git ", " git"]) {
        return Some("开发");
    }
    if matches(&["blender", "open design", "photoshop", "figma", "canva", "剪映"]) {
        return Some("设计");
    }
    if matches(&["obsidian", "siyuan", "typora", "todo清单", "番茄", "有道翻译"]) {
        return Some("学习");
    }
    if matches(&["飞书", "钉钉", "企业微信", "wps", "word", "excel", "powerpoint", "onenote", "onedrive"]) {
        return Some("办公");
    }
    if matches(&["steam", "xbox", "epic games", "原神", "英雄联盟"]) {
        return Some("游戏");
    }
    if matches(&["todesk", "uu远程", "clash", "everything", "listary", "7-zip", "winrar", "magpie", "twinkle tray"]) {
        return Some("工具");
    }
    None
}

pub(super) fn ensure_named_category(store: &mut LauncherStore, name: &str) -> String {
    if let Some(category) = store.categories.iter().find(|category| category.name == name) {
        return category.id.clone();
    }
    let id = new_id();
    let order = store.categories.iter().map(|category| category.order).max().unwrap_or(-1) + 1;
    store.categories.push(LauncherCategory {
        id: id.clone(),
        name: name.to_string(),
        order,
    });
    id
}

pub(super) fn organize_store(store: &mut LauncherStore) -> (usize, usize) {
    let before = store.items.len();
    store.items.retain(|item| !should_skip(&item.name));
    let items = std::mem::take(&mut store.items);
    let mut preferred: HashMap<String, usize> = HashMap::new();
    for (index, item) in items.iter().enumerate() {
        let key = item.name.trim().to_lowercase();
        preferred
            .entry(key)
            .and_modify(|current| {
                let existing = &items[*current];
                if (item.pinned && !existing.pinned)
                    || (item.pinned == existing.pinned && item.order < existing.order)
                {
                    *current = index;
                }
            })
            .or_insert(index);
    }
    store.items = items
        .into_iter()
        .enumerate()
        .filter_map(|(index, item)| {
            (preferred.get(&item.name.trim().to_lowercase()) == Some(&index)).then_some(item)
        })
        .collect();
    let removed = before - store.items.len();
    let unfiled_ids: Vec<String> = store
        .categories
        .iter()
        .filter(|category| category.name == UNFILED_CATEGORY)
        .map(|category| category.id.clone())
        .collect();
    let assignments: Vec<(usize, &'static str)> = store
        .items
        .iter()
        .enumerate()
        .filter_map(|(index, item)| {
            if !unfiled_ids.contains(&item.category_id) {
                return None;
            }
            suggest_category(&item.name).map(|name| (index, name))
        })
        .collect();
    let classified = assignments.len();
    for (index, name) in assignments {
        let category_id = ensure_named_category(store, name);
        store.items[index].category_id = category_id;
    }
    (removed, classified)
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct ShortcutMetadata {
    pub(super) target: Option<String>,
    pub(super) icon_path: Option<String>,
    pub(super) icon_index: i32,
}

#[cfg(windows)]
pub(super) fn resolve_shortcut_metadata(path: &str) -> Option<ShortcutMetadata> {
    use std::ffi::c_void;
    use windows_sys::core::GUID;
    use windows_sys::Win32::Foundation::RPC_E_CHANGED_MODE;
    use windows_sys::Win32::Storage::FileSystem::WIN32_FIND_DATAW;
    use windows_sys::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
        CoUninitialize, STGM_READ,
    };
    use windows_sys::Win32::UI::Shell::ShellLink;

    type QueryInterface = unsafe extern "system" fn(
        *mut c_void,
        *const GUID,
        *mut *mut c_void,
    ) -> i32;
    type Release = unsafe extern "system" fn(*mut c_void) -> u32;
    type GetPath = unsafe extern "system" fn(
        *mut c_void,
        *mut u16,
        u32,
        *mut WIN32_FIND_DATAW,
        u32,
    ) -> i32;
    type GetIconLocation = unsafe extern "system" fn(
        *mut c_void,
        *mut u16,
        i32,
        *mut i32,
    ) -> i32;
    type Load = unsafe extern "system" fn(*mut c_void, *const u16, u32) -> i32;

    #[repr(C)]
    struct ShellLinkVtable {
        query_interface: QueryInterface,
        add_ref: *const c_void,
        release: Release,
        get_path: GetPath,
        get_id_list: *const c_void,
        set_id_list: *const c_void,
        get_description: *const c_void,
        set_description: *const c_void,
        get_working_directory: *const c_void,
        set_working_directory: *const c_void,
        get_arguments: *const c_void,
        set_arguments: *const c_void,
        get_hotkey: *const c_void,
        set_hotkey: *const c_void,
        get_show_cmd: *const c_void,
        set_show_cmd: *const c_void,
        get_icon_location: GetIconLocation,
    }
    #[repr(C)]
    struct ShellLinkObject {
        vtable: *const ShellLinkVtable,
    }
    #[repr(C)]
    struct PersistFileVtable {
        query_interface: QueryInterface,
        add_ref: *const c_void,
        release: Release,
        get_class_id: *const c_void,
        is_dirty: *const c_void,
        load: Load,
    }
    #[repr(C)]
    struct PersistFileObject {
        vtable: *const PersistFileVtable,
    }

    const IID_SHELL_LINK_W: GUID = GUID::from_u128(0x000214f9_0000_0000_c000_000000000046);
    const IID_PERSIST_FILE: GUID = GUID::from_u128(0x0000010b_0000_0000_c000_000000000046);

    unsafe {
        let initialized = CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as u32);
        if initialized < 0 && initialized != RPC_E_CHANGED_MODE {
            return None;
        }
        let should_uninitialize = initialized >= 0;
        let result = (|| {
            let mut shell: *mut c_void = std::ptr::null_mut();
            if CoCreateInstance(
                &ShellLink,
                std::ptr::null_mut(),
                CLSCTX_INPROC_SERVER,
                &IID_SHELL_LINK_W,
                &mut shell,
            ) < 0 || shell.is_null()
            {
                return None;
            }
            let shell_object = shell as *mut ShellLinkObject;
            let result = (|| {
                let mut persist: *mut c_void = std::ptr::null_mut();
                if ((*(*shell_object).vtable).query_interface)(shell, &IID_PERSIST_FILE, &mut persist) < 0
                    || persist.is_null()
                {
                    return None;
                }
                let persist_object = persist as *mut PersistFileObject;
                let wide: Vec<u16> = OsStr::new(path)
                    .encode_wide()
                    .chain(std::iter::once(0))
                    .collect();
                let loaded = ((*(*persist_object).vtable).load)(persist, wide.as_ptr(), STGM_READ);
                let metadata = if loaded >= 0 {
                    let mut buffer = vec![0u16; 1024];
                    let mut find_data: WIN32_FIND_DATAW = std::mem::zeroed();
                    let read = ((*(*shell_object).vtable).get_path)(
                        shell,
                        buffer.as_mut_ptr(),
                        buffer.len() as u32,
                        &mut find_data,
                        0,
                    );
                    let target = if read >= 0 {
                        let length = buffer.iter().position(|value| *value == 0).unwrap_or(buffer.len());
                        String::from_utf16(&buffer[..length])
                            .ok()
                            .filter(|value| !value.trim().is_empty())
                    } else {
                        None
                    };

                    let mut icon_buf = vec![0u16; 1024];
                    let mut icon_index: i32 = 0;
                    let icon_read = ((*(*shell_object).vtable).get_icon_location)(
                        shell,
                        icon_buf.as_mut_ptr(),
                        icon_buf.len() as i32,
                        &mut icon_index,
                    );
                    let icon_path = if icon_read >= 0 {
                        let length = icon_buf.iter().position(|value| *value == 0).unwrap_or(icon_buf.len());
                        String::from_utf16(&icon_buf[..length])
                            .ok()
                            .filter(|value| !value.trim().is_empty())
                    } else {
                        None
                    };

                    Some(ShortcutMetadata {
                        target,
                        icon_path,
                        icon_index,
                    })
                } else {
                    None
                };
                ((*(*persist_object).vtable).release)(persist);
                metadata
            })();
            ((*(*shell_object).vtable).release)(shell);
            result
        })();
        if should_uninitialize {
            CoUninitialize();
        }
        result
    }
}

#[cfg(not(windows))]
pub(super) fn resolve_shortcut_metadata(_path: &str) -> Option<ShortcutMetadata> {
    None
}

pub(super) fn resolve_shortcut_target(path: &str) -> Option<String> {
    resolve_shortcut_metadata(path).and_then(|meta| meta.target)
}

