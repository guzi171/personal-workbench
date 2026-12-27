use std::collections::HashMap;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{Emitter, State};
use uuid::Uuid;

use crate::store::write_atomic;

#[cfg(windows)]
use std::ffi::OsStr;
#[cfg(windows)]
use std::os::windows::ffi::OsStrExt;

mod icons;
mod process;
mod scan;
#[cfg(test)]
mod tests;

use icons::{
    extract_shell_appsfolder_local_path, icon_data_url, normalize_shell_appsfolder_path,
    prune_unused_icons,
};
use process::{process_snapshot_for_targets, resolve_running};
use scan::{ensure_named_category, organize_store, resolve_shortcut_target, scan_shortcuts, should_skip, suggest_category};

const STORE_VERSION: u32 = 1;
const STORE_FILE: &str = "launcher-data.json";
const BACKUP_FILE: &str = "launcher-data.json.bak";
const UNFILED_CATEGORY: &str = "未分类";
const UNFILED_MOVE_TARGET: &str = "__unfiled__";

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherCategory {
    pub id: String,
    pub name: String,
    pub order: i64,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherItem {
    pub id: String,
    pub name: String,
    pub path: String,
    #[serde(default)]
    pub args: String,
    pub category_id: String,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub order: i64,
    #[serde(default)]
    pub last_launched_at: i64,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherStore {
    #[serde(default = "store_version")]
    pub version: u32,
    pub categories: Vec<LauncherCategory>,
    pub items: Vec<LauncherItem>,
    #[serde(default)]
    pub imported_jianqi: bool,
    #[serde(default)]
    pub manual_categories: Vec<String>,
}

fn store_version() -> u32 {
    STORE_VERSION
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherItemView {
    pub id: String,
    pub name: String,
    pub path: String,
    pub args: String,
    pub category_id: String,
    pub pinned: bool,
    pub order: i64,
    pub last_launched_at: i64,
    pub icon: Option<String>,
    pub running: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherView {
    pub dir: String,
    pub categories: Vec<LauncherCategory>,
    pub items: Vec<LauncherItemView>,
    pub manual_categories: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    pub added: usize,
    pub view: LauncherView,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizeSummary {
    pub removed: usize,
    pub classified: usize,
    pub view: LauncherView,
}

pub struct LauncherState {
    dir: PathBuf,
    store: Mutex<Option<LauncherStore>>,
    resolved_paths: Mutex<HashMap<String, String>>,
    icon_cache: Mutex<HashMap<String, Option<String>>>,
    icons_pruned: AtomicBool,
}

impl LauncherState {
    pub fn load(dir: PathBuf) -> Self {
        Self {
            dir,
            store: Mutex::new(None),
            resolved_paths: Mutex::new(HashMap::new()),
            icon_cache: Mutex::new(HashMap::new()),
            icons_pruned: AtomicBool::new(false),
        }
    }

    fn icon_source(&self, path: &str) -> String {
        if let Some(local) = extract_shell_appsfolder_local_path(path) {
            return local.to_string();
        }
        if !path.to_ascii_lowercase().ends_with(".lnk") {
            return path.to_string();
        }
        if let Some(resolved) = self
            .resolved_paths
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .get(path)
        {
            return resolved.clone();
        }
        let resolved = resolve_shortcut_target(path).unwrap_or_else(|| path.to_string());
        self.resolved_paths
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(path.to_string(), resolved.clone());
        resolved
    }

    fn icon_for(&self, original_path: &str, source_path: &str) -> Option<String> {
        if let Some(cached) = self
            .icon_cache
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .get(original_path)
        {
            return cached.clone();
        }
        let icon = icon_data_url(&self.dir, original_path, source_path);
        self.icon_cache
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(original_path.to_string(), icon.clone());
        icon
    }

    fn clear_failed_icons(&self) {
        if let Ok(mut cache) = self.icon_cache.lock() {
            cache.retain(|_, value| value.is_some());
        }
    }

    fn with_store<T>(
        &self,
        action: impl FnOnce(&mut LauncherStore) -> Result<T, String>,
    ) -> Result<T, String> {
        let mut store = self
            .store
            .lock()
            .map_err(|_| "快捷方式数据被占用".to_string())?;
        if store.is_none() {
            *store = Some(load_store(&self.dir)?);
        }
        action(store.as_mut().expect("launcher store was loaded"))
    }

    fn edit<T>(
        &self,
        action: impl FnOnce(&mut LauncherStore) -> Result<T, String>,
    ) -> Result<T, String> {
        self.with_store(|store| {
            let mut next = store.clone();
            let result = match action(&mut next) {
                Ok(value) => value,
                Err(error) => {
                    crate::logging::write("ERROR", "launcher.action", &error);
                    return Err(error);
                }
            };
            if next != *store {
                if let Err(error) = persist_store(&self.dir, &next) {
                    crate::logging::write("ERROR", "launcher.save", &error);
                    return Err(error);
                }
                *store = next;
            }
            Ok(result)
        })
    }

    pub fn export_snapshot(&self) -> Result<LauncherStore, String> {
        self.with_store(|store| Ok(store.clone()))
    }

    pub fn replace_store(&self, mut incoming: LauncherStore) -> Result<LauncherView, String> {
        if incoming.categories.is_empty() {
            return Err("启动器备份缺少分类列表。".to_string());
        }
        let first_cat = incoming.categories[0].id.clone();
        let valid_cats: std::collections::HashSet<String> =
            incoming.categories.iter().map(|c| c.id.clone()).collect();
        for item in &mut incoming.items {
            if !valid_cats.contains(&item.category_id) {
                item.category_id = first_cat.clone();
            }
        }
        incoming.version = STORE_VERSION;
        let backups_dir = self.dir.join("backups");
        let _ = fs::create_dir_all(&backups_dir);
        let current_file = self.dir.join(STORE_FILE);
        if current_file.exists() {
            let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
            let backup_path = backups_dir.join(format!("launcher-before-restore-{stamp}.json"));
            let _ = fs::copy(&current_file, backup_path);
        }
        self.edit(|store| {
            *store = incoming;
            Ok(())
        })?;
        if let Ok(mut cache) = self.resolved_paths.lock() {
            cache.clear();
        }
        if let Ok(mut cache) = self.icon_cache.lock() {
            cache.clear();
        }
        self.view()
    }
    fn view(&self) -> Result<LauncherView, String> {
        let LauncherStore { mut categories, mut items, manual_categories, .. } =
            self.with_store(|store| Ok(store.clone()))?;
        categories.sort_by(|a, b| a.order.cmp(&b.order).then(a.name.cmp(&b.name)));
        items.sort_by(|a, b| {
            b.pinned
                .cmp(&a.pinned)
                .then(a.order.cmp(&b.order))
                .then(a.name.cmp(&b.name))
        });
        let sources: Vec<String> = items
            .iter()
            .map(|item| self.icon_source(&item.path))
            .collect();
        let active_pairs: Vec<(String, String)> = items
            .iter()
            .zip(sources.iter())
            .map(|(item, source)| (item.path.clone(), source.clone()))
            .collect();
        let snapshot = process_snapshot_for_targets(sources.iter().map(String::as_str));
        let items = items
            .into_iter()
            .zip(sources.iter())
            .map(|(item, source_path)| {
                LauncherItemView {
                    icon: None,
                    running: resolve_running(source_path, &snapshot),
                    last_launched_at: item.last_launched_at,
                    id: item.id,
                    name: item.name,
                    path: item.path,
                    args: item.args,
                    category_id: item.category_id,
                    pinned: item.pinned,
                    order: item.order,
                }
            })
            .collect();

        if !active_pairs.is_empty() && !self.icons_pruned.swap(true, Ordering::Relaxed) {
            let _ = prune_unused_icons(&self.dir, &active_pairs);
        }

        Ok(LauncherView {
            dir: self.dir.display().to_string(),
            categories,
            items,
            manual_categories,
        })
    }
}

fn parse_store(body: &[u8]) -> io::Result<LauncherStore> {
    let store: LauncherStore = serde_json::from_slice(body)
        .map_err(|error| io::Error::new(ErrorKind::InvalidData, error))?;
    if store.version != STORE_VERSION {
        return Err(io::Error::new(ErrorKind::Unsupported, "快捷方式数据版本不兼容"));
    }
    if store.categories.is_empty() {
        return Err(io::Error::new(ErrorKind::InvalidData, "分类为空"));
    }
    Ok(store)
}

fn load_store(dir: &Path) -> Result<LauncherStore, String> {
    let path = dir.join(STORE_FILE);
    let (damaged, main_error) = match fs::read(&path) {
        Ok(body) => match parse_store(&body) {
            Ok(store) => return Ok(store),
            Err(error) if error.kind() == ErrorKind::Unsupported => return Err(format!("{error}，原文件未改动。")),
            Err(error) => (Some(body), error),
        },
        Err(error) if error.kind() == ErrorKind::NotFound => (None, error),
        Err(error) => return Err(format!("读取快捷方式失败，原文件未改动：{error}")),
    };

    match fs::read(dir.join(BACKUP_FILE)) {
        Ok(body) => {
            let store = parse_store(&body)
                .map_err(|error| format!("快捷方式备份无效，原文件未改动：{error}"))?;
            if let Some(damaged) = damaged {
                let recovery = dir.join(format!("launcher-data.corrupt-{}.json", new_id()));
                write_atomic(&recovery, &damaged)
                    .map_err(|error| format!("保留损坏的快捷方式文件失败：{error}"))?;
            }
            write_atomic(&path, &body)
                .map_err(|error| format!("恢复快捷方式备份失败：{error}"))?;
            Ok(store)
        }
        Err(error) if error.kind() == ErrorKind::NotFound && damaged.is_none() => {
            let store = import_jianqi().unwrap_or_else(default_store);
            persist_store(dir, &store)?;
            Ok(store)
        }
        Err(error) => Err(format!(
            "快捷方式数据无法加载，原文件未改动。主文件：{main_error}；备份：{error}"
        )),
    }
}

fn persist_store(dir: &Path, store: &LauncherStore) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|error| format!("创建快捷方式目录失败：{error}"))?;
    let path = dir.join(STORE_FILE);
    let body = serde_json::to_vec_pretty(store)
        .map_err(|error| format!("序列化快捷方式失败：{error}"))?;

    match fs::read(&path) {
        Ok(previous) => {
            parse_store(&previous)
                .map_err(|error| format!("当前快捷方式文件无效，未覆盖：{error}"))?;
            write_atomic(&dir.join(BACKUP_FILE), &previous)
                .map_err(|error| format!("备份快捷方式失败：{error}"))?;
        }
        Err(error) if error.kind() == ErrorKind::NotFound => {}
        Err(error) => return Err(format!("无法读取当前快捷方式文件，未覆盖：{error}")),
    }
    write_atomic(&path, &body).map_err(|error| format!("写入快捷方式失败：{error}"))
}

fn default_store() -> LauncherStore {
    let id = new_id();
    LauncherStore {
        version: STORE_VERSION,
        categories: vec![LauncherCategory {
            id,
            name: UNFILED_CATEGORY.to_string(),
            order: 0,
        }],
        items: Vec::new(),
        imported_jianqi: false,
        manual_categories: Vec::new(),
    }
}

fn new_id() -> String {
    Uuid::new_v4().to_string()
}

fn jianqi_config_path() -> Option<PathBuf> {
    std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .map(|base| base.join("GuziLauncher").join("config.json"))
}

fn import_jianqi() -> Option<LauncherStore> {
    let path = jianqi_config_path()?;
    let text = fs::read_to_string(path).ok()?;
    let root: serde_json::Value = serde_json::from_str(&text).ok()?;
    let raw_categories = root.get("categories")?.as_array()?;

    let mut categories = Vec::new();
    let mut items = Vec::new();
    for (category_index, category) in raw_categories.iter().enumerate() {
        let name = category
            .get("name")
            .and_then(|value| value.as_str())
            .unwrap_or("未命名")
            .to_string();
        let category_id = category
            .get("id")
            .and_then(|value| value.as_str())
            .filter(|value| !value.trim().is_empty())
            .map(str::to_string)
            .unwrap_or_else(new_id);
        let raw_items = category
            .get("items")
            .and_then(|value| value.as_array())
            .cloned()
            .unwrap_or_default();
        if raw_items.is_empty() {
            continue;
        }

        categories.push(LauncherCategory {
            id: category_id.clone(),
            name,
            order: category_index as i64,
        });

        for (item_index, item) in raw_items.iter().enumerate() {
            let Some(path) = item.get("path").and_then(|value| value.as_str()) else {
                continue;
            };
            if path.trim().is_empty() {
                continue;
            }
            items.push(LauncherItem {
                id: new_id(),
                name: item
                    .get("name")
                    .and_then(|value| value.as_str())
                    .unwrap_or("快捷方式")
                    .to_string(),
                path: path.to_string(),
                args: String::new(),
                category_id: category_id.clone(),
                pinned: item
                    .get("pinned")
                    .and_then(|value| value.as_bool())
                    .unwrap_or(false),
                order: item_index as i64,
                last_launched_at: 0,
            });
        }
    }

    if categories.is_empty() {
        return None;
    }

    Some(LauncherStore {
        version: STORE_VERSION,
        categories,
        items,
        imported_jianqi: true,
        manual_categories: Vec::new(),
    })
}

fn resolve_category(store: &mut LauncherStore, category_id: Option<&str>) -> String {
    if let Some(id) = category_id {
        if store.categories.iter().any(|category| category.id == id) {
            return id.to_string();
        }
    }
    if let Some(category) = store.categories.first() {
        return category.id.clone();
    }
    let id = new_id();
    store.categories.push(LauncherCategory {
        id: id.clone(),
        name: UNFILED_CATEGORY.to_string(),
        order: 0,
    });
    id
}

fn ensure_unfiled_category(store: &mut LauncherStore) -> String {
    if let Some(category) = store
        .categories
        .iter()
        .find(|category| category.name == UNFILED_CATEGORY)
    {
        return category.id.clone();
    }
    let id = new_id();
    let order = store
        .categories
        .iter()
        .map(|category| category.order)
        .max()
        .unwrap_or(-1)
        + 1;
    store.categories.push(LauncherCategory {
        id: id.clone(),
        name: UNFILED_CATEGORY.to_string(),
        order,
    });
    id
}

fn next_item_order(store: &LauncherStore, category_id: &str) -> i64 {
    store
        .items
        .iter()
        .filter(|item| item.category_id == category_id)
        .map(|item| item.order)
        .max()
        .unwrap_or(-1)
        + 1
}

fn path_exists(path: &str) -> bool {
    if let Some(local) = extract_shell_appsfolder_local_path(path) {
        return Path::new(local).exists();
    }
    let trimmed = path.trim();
    let is_shell = trimmed.len() >= 6 && trimmed[..6].eq_ignore_ascii_case("shell:");
    is_shell || Path::new(path).exists()
}

fn name_from_path(path: &str) -> String {
    Path::new(path)
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.trim().is_empty())
        .unwrap_or("快捷方式")
        .to_string()
}

#[tauri::command]
pub fn get_launcher_state(state: State<'_, LauncherState>) -> Result<LauncherView, String> {
    state.clear_failed_icons();
    state.view()
}

#[tauri::command]
pub fn get_launcher_icons(
    state: State<'_, LauncherState>,
    ids: Vec<String>,
) -> Result<HashMap<String, Option<String>>, String> {
    let wanted: std::collections::HashSet<String> = ids.into_iter().collect();
    if wanted.is_empty() {
        return Ok(HashMap::new());
    }
    let targets: Vec<(String, String)> = state.with_store(|store| {
        Ok(store
            .items
            .iter()
            .filter(|item| wanted.contains(&item.id))
            .map(|item| (item.id.clone(), item.path.clone()))
            .collect())
    })?;
    let mut out = HashMap::with_capacity(targets.len());
    for (id, path) in targets {
        let source = state.icon_source(&path);
        let icon = state.icon_for(&path, &source);
        out.insert(id, icon);
    }
    Ok(out)
}

#[tauri::command]
pub fn get_launcher_running(state: State<'_, LauncherState>) -> Result<HashMap<String, bool>, String> {
    let items: Vec<(String, String)> = state.with_store(|store| {
        Ok(store.items.iter().map(|item| (item.id.clone(), item.path.clone())).collect())
    })?;
    let resolved: Vec<(String, String)> = items
        .into_iter()
        .map(|(id, path)| (id, state.icon_source(&path)))
        .collect();
    let snapshot = process_snapshot_for_targets(resolved.iter().map(|(_, source)| source.as_str()));
    Ok(resolved
        .into_iter()
        .map(|(id, source)| (id, resolve_running(&source, &snapshot)))
        .collect())
}

#[tauri::command]
pub fn get_launcher_recent(state: State<'_, LauncherState>) -> Result<HashMap<String, i64>, String> {
    state.with_store(|store| {
        Ok(store
            .items
            .iter()
            .filter(|item| item.last_launched_at > 0)
            .map(|item| (item.id.clone(), item.last_launched_at))
            .collect())
    })
}

#[tauri::command]
pub fn add_launcher_item(
    state: State<'_, LauncherState>,
    name: String,
    path: String,
    args: String,
    category_id: Option<String>,
) -> Result<LauncherView, String> {
    let path = path.trim().to_string();
    if !path_exists(&path) {
        return Err("找不到这个文件或快捷方式".to_string());
    }
    state.edit(|store| {
        let category_id = resolve_category(store, category_id.as_deref());
        let name = if name.trim().is_empty() {
            name_from_path(&path)
        } else {
            name.trim().to_string()
        };
        let order = next_item_order(store, &category_id);
        store.items.push(LauncherItem {
            id: new_id(),
            name,
            path,
            args: args.trim().to_string(),
            category_id,
            pinned: false,
            order,
            last_launched_at: 0,
        });
        Ok(())
    })?;
    state.view()
}

#[tauri::command]
pub fn update_launcher_item(
    state: State<'_, LauncherState>,
    id: String,
    name: String,
    path: String,
    args: String,
    category_id: String,
) -> Result<LauncherView, String> {
    let path = path.trim().to_string();
    if !path_exists(&path) {
        return Err("找不到这个文件或快捷方式".to_string());
    }
    state.edit(|store| {
        let category_id = resolve_category(store, Some(category_id.as_str()));
        let item = store
            .items
            .iter_mut()
            .find(|item| item.id == id)
            .ok_or_else(|| "快捷方式不存在".to_string())?;
        item.name = if name.trim().is_empty() {
            name_from_path(&path)
        } else {
            name.trim().to_string()
        };
        item.path = path.clone();
        item.args = args.trim().to_string();
        item.category_id = category_id;
        Ok(())
    })?;
    if let Ok(mut cache) = state.icon_cache.lock() {
        cache.remove(&path);
    }
    if let Ok(mut resolved) = state.resolved_paths.lock() {
        resolved.remove(&path);
    }
    state.view()
}

#[tauri::command]
pub fn delete_launcher_item(
    state: State<'_, LauncherState>,
    id: String,
) -> Result<LauncherView, String> {
    state.edit(|store| {
        let before = store.items.len();
        store.items.retain(|item| item.id != id);
        if store.items.len() == before {
            return Err("快捷方式不存在".to_string());
        }
        Ok(())
    })?;
    state.icons_pruned.store(false, Ordering::Relaxed);
    state.view()
}

#[tauri::command]
pub fn set_launcher_pin(
    state: State<'_, LauncherState>,
    id: String,
    pinned: bool,
) -> Result<LauncherView, String> {
    state.edit(|store| {
        let item = store
            .items
            .iter_mut()
            .find(|item| item.id == id)
            .ok_or_else(|| "快捷方式不存在".to_string())?;
        item.pinned = pinned;
        Ok(())
    })?;
    state.view()
}

#[tauri::command]
pub fn reorder_launcher_items(
    state: State<'_, LauncherState>,
    category_id: String,
    ids: Vec<String>,
) -> Result<LauncherView, String> {
    state.edit(|store| reorder_items(store, &category_id, &ids))?;
    state.view()
}

fn reorder_items(store: &mut LauncherStore, category_id: &str, ids: &[String]) -> Result<(), String> {
    if !store.categories.iter().any(|category| category.id == category_id) {
        return Err("分类不存在".to_string());
    }
    let mut seen = std::collections::HashSet::new();
    for id in ids {
        if !seen.insert(id.as_str()) {
            return Err("排序列表包含重复条目".to_string());
        }
        match store.items.iter().find(|item| item.id == *id) {
            Some(item) if item.category_id == category_id => {}
            Some(_) => return Err("条目不属于该分类".to_string()),
            None => return Err("条目不存在".to_string()),
        }
    }
    for (index, id) in ids.iter().enumerate() {
        if let Some(item) = store.items.iter_mut().find(|item| item.id == *id) {
            item.order = index as i64;
        }
    }
    let mut extra = ids.len() as i64;
    for item in store.items.iter_mut().filter(|item| item.category_id == category_id) {
        if !ids.iter().any(|id| id == &item.id) {
            item.order = extra;
            extra += 1;
        }
    }
    if !store.manual_categories.iter().any(|id| id == category_id) {
        store.manual_categories.push(category_id.to_string());
    }
    Ok(())
}

fn move_category(store: &mut LauncherStore, id: &str, target_id: Option<&str>) -> bool {    if target_id == Some(id) {
        return false;
    }
    let mut ordered = store.categories.clone();
    ordered.sort_by_key(|category| category.order);
    let Some(from) = ordered.iter().position(|category| category.id == id) else {
        return false;
    };
    if let Some(target) = target_id {
        if !ordered.iter().any(|category| category.id == target) {
            return false;
        }
    }
    let category = ordered.remove(from);
    let destination = target_id
        .and_then(|target| ordered.iter().position(|entry| entry.id == target))
        .unwrap_or(ordered.len());
    ordered.insert(destination, category);
    for (index, category) in ordered.iter_mut().enumerate() {
        category.order = index as i64;
    }
    store.categories = ordered;
    true
}

#[tauri::command]
pub fn move_launcher_category(
    state: State<'_, LauncherState>,
    id: String,
    target_id: Option<String>,
) -> Result<LauncherView, String> {
    state.edit(|store| {
        move_category(store, &id, target_id.as_deref());
        Ok(())
    })?;
    state.view()
}

#[tauri::command]
pub fn add_launcher_category(
    state: State<'_, LauncherState>,
    name: String,
) -> Result<LauncherView, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("分类名称不能为空".to_string());
    }
    state.edit(|store| {
        if store.categories.iter().any(|category| category.name.eq_ignore_ascii_case(&name)) {
            return Err("已经有同名分类".to_string());
        }
        let order = store.categories.iter().map(|category| category.order).max().unwrap_or(-1) + 1;
        store.categories.push(LauncherCategory { id: new_id(), name, order });
        Ok(())
    })?;
    state.view()
}

#[tauri::command]
pub fn rename_launcher_category(
    state: State<'_, LauncherState>,
    id: String,
    name: String,
) -> Result<LauncherView, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("分类名称不能为空".to_string());
    }
    state.edit(|store| {
        if store.categories.iter().any(|category| category.id != id && category.name.eq_ignore_ascii_case(&name)) {
            return Err("已经有同名分类".to_string());
        }
        let category = store.categories.iter_mut().find(|category| category.id == id)
            .ok_or_else(|| "分类不存在".to_string())?;
        category.name = name;
        Ok(())
    })?;
    state.view()
}

fn delete_category(
    store: &mut LauncherStore,
    id: &str,
    move_to: Option<&str>,
) -> Result<(), String> {
    if store.categories.len() <= 1 {
        return Err("至少保留一个分类".to_string());
    }
    if !store.categories.iter().any(|category| category.id == id) {
        return Err("分类不存在".to_string());
    }
    let has_items = store.items.iter().any(|item| item.category_id == id);
    let deleting_unfiled = store
        .categories
        .iter()
        .any(|category| category.id == id && category.name == UNFILED_CATEGORY);
    let target = if !has_items {
        None
    } else if deleting_unfiled {
        store
            .categories
            .iter()
            .find(|category| category.id != id)
            .map(|category| category.id.clone())
    } else {
        match move_to {
            Some(UNFILED_MOVE_TARGET) | None | Some("") => {
                Some(ensure_unfiled_category(store))
            }
            Some(target)
                if target != id
                    && store
                        .categories
                        .iter()
                        .any(|category| category.id == target) =>
            {
                Some(target.to_string())
            }
            _ => Some(ensure_unfiled_category(store)),
        }
    };
    if has_items {
        let Some(target) = target else {
            return Err("没有可迁移的分类".to_string());
        };
        for item in store
            .items
            .iter_mut()
            .filter(|item| item.category_id == id)
        {
            item.category_id = target.clone();
        }
    }
    store.categories.retain(|category| category.id != id);
    store.manual_categories.retain(|manual| manual != id);
    Ok(())
}

#[tauri::command]
pub fn delete_launcher_category(
    state: State<'_, LauncherState>,
    id: String,
    move_to: Option<String>,
) -> Result<LauncherView, String> {
    state.edit(|store| delete_category(store, &id, move_to.as_deref()))?;
    state.view()
}

#[tauri::command]
pub fn import_scanned_shortcuts(
    state: State<'_, LauncherState>,
) -> Result<ImportSummary, String> {
    let shortcuts = scan_shortcuts();
    let (pruned, added) = state.edit(|store| {
        let pruned = prune_missing_items(store);
        let added = import_shortcuts(store, shortcuts);
        Ok((pruned, added))
    })?;
    if pruned > 0 {
        state.icons_pruned.store(false, Ordering::Relaxed);
    }
    Ok(ImportSummary { added, view: state.view()? })
}

fn import_shortcuts(store: &mut LauncherStore, shortcuts: Vec<(String, String)>) -> usize {
    let mut existing: Vec<String> = store
        .items
        .iter()
        .map(|item| item.path.to_lowercase())
        .collect();
    let mut existing_names: Vec<String> = store
        .items
        .iter()
        .map(|item| item.name.trim().to_lowercase())
        .collect();
    let mut added = 0usize;

    for (name, path) in shortcuts {
        let normalized_name = name.trim().to_lowercase();
        if should_skip(&name)
            || added >= 80
            || existing.iter().any(|value| value == &path.to_lowercase())
            || existing_names.iter().any(|value| value == &normalized_name)
        {
            continue;
        }
        let target_category = suggest_category(&name)
            .map(|name| ensure_named_category(store, name))
            .unwrap_or_else(|| ensure_unfiled_category(store));
        let order = next_item_order(store, &target_category);
        store.items.push(LauncherItem {
            id: new_id(),
            name,
            path: path.clone(),
            args: String::new(),
            category_id: target_category,
            pinned: false,
            order,
            last_launched_at: 0,
        });
        existing.push(path.to_lowercase());
        existing_names.push(normalized_name);
        added += 1;
    }

    added
}

#[tauri::command]
pub fn organize_launcher_items(
    state: State<'_, LauncherState>,
) -> Result<OrganizeSummary, String> {
    let (removed, classified) = state.edit(|store| {
        let missing_removed = prune_missing_items(store);
        let (store_removed, classified) = organize_store(store);
        Ok((missing_removed + store_removed, classified))
    })?;
    if removed > 0 {
        state.icons_pruned.store(false, Ordering::Relaxed);
    }
    Ok(OrganizeSummary {
        removed,
        classified,
        view: state.view()?,
    })
}

fn prune_missing_items(store: &mut LauncherStore) -> usize {
    let before = store.items.len();
    store.items.retain(|item| {
        preflight_local_path(&item.path).is_none_or(|local| Path::new(local).exists())
    });
    before - store.items.len()
}

fn preflight_local_path(path: &str) -> Option<&str> {
    let trimmed = path.trim();
    if trimmed.is_empty() || trimmed.contains("://") {
        return None;
    }
    if let Some(local) = extract_shell_appsfolder_local_path(trimmed) {
        return Some(local);
    }
    if trimmed.to_ascii_lowercase().starts_with("shell:") {
        return None;
    }
    Some(trimmed)
}

#[cfg_attr(not(test), allow(dead_code))]
fn can_preflight_missing(path: &str) -> bool {
    preflight_local_path(path).is_some()
}

#[tauri::command]
pub fn launch_launcher_item(
    app: tauri::AppHandle,
    state: State<'_, LauncherState>,
    id: String,
) -> Result<(), String> {
    let started = std::time::Instant::now();
    let item = state.with_store(|store| {
        store.items.iter().find(|item| item.id == id).cloned()
            .ok_or_else(|| "快捷方式不存在".to_string())
    })?;
    if let Some(local) = preflight_local_path(&item.path) {
        if !Path::new(local).exists() {
            let message = format!("找不到快捷方式目标：{}", item.path);
            crate::logging::write(
                "ERROR",
                "launch.fail",
                &format!("name={} path={} detail={message}", item.name, item.path),
            );
            return Err(message);
        }
    }

    let now = current_millis();
    let persist_start = std::time::Instant::now();
    if let Err(error) = state.edit(|store| Ok(mark_launched(store, &id, now))) {
        crate::logging::write(
            "ERROR",
            "launch.record",
            &format!("name={} detail={error}", item.name),
        );
    }
    let persist_ms = persist_start.elapsed().as_millis();
    if persist_ms > 100 {
        crate::logging::write(
            "WARN",
            "launch.persist_slow",
            &format!("name={} persist_ms={persist_ms}", item.name),
        );
    }

    // ShellExecuteW 可能阻塞 0.5-1.8 秒，放到后台线程执行，避免卡住前端响应
    std::thread::spawn(move || {
        let open_start = std::time::Instant::now();
        if let Err(error) = open_path(&item.path, &item.args) {
            crate::logging::write(
                "ERROR",
                "launch.fail",
                &format!("name={} path={} detail={error}", item.name, item.path),
            );
            let _ = app.emit(
                "launcher://launch-error",
                format!("启动「{}」失败：{error}", item.name),
            );
            return;
        }
        let open_ms = open_start.elapsed().as_millis();
        let total_ms = started.elapsed().as_millis();
        if open_ms > 250 {
            crate::logging::write(
                "WARN",
                "launch.slow",
                &format!(
                    "name={} open_ms={open_ms} persist_ms={persist_ms} total_ms={total_ms}",
                    item.name
                ),
            );
        }
    });
    Ok(())
}

fn mark_launched(store: &mut LauncherStore, id: &str, now: i64) -> bool {
    let Some(item) = store.items.iter_mut().find(|entry| entry.id == id) else {
        return false;
    };
    item.last_launched_at = now;
    true
}

fn current_millis() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(windows)]
fn desktop_icons_visible() -> Result<bool, String> {
    use windows_sys::Win32::System::Registry::{
        RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetWindowInfo, WINDOWINFO, WS_VISIBLE};

    if let Some(list) = desktop_icon_list() {
        let mut info: WINDOWINFO = unsafe { std::mem::zeroed() };
        info.cbSize = std::mem::size_of::<WINDOWINFO>() as u32;
        if unsafe { GetWindowInfo(list, &mut info) } != 0 {
            return Ok(info.dwStyle & WS_VISIBLE != 0);
        }
    }

    fn wide(value: &str) -> Vec<u16> {
        OsStr::new(value).encode_wide().chain(std::iter::once(0)).collect()
    }
    let mut value = 0u32;
    let mut size = std::mem::size_of::<u32>() as u32;
    let result = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            wide("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced").as_ptr(),
            wide("HideIcons").as_ptr(),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            &mut value as *mut u32 as *mut std::ffi::c_void,
            &mut size,
        )
    };
    if result == 2 {
        return Ok(true);
    }
    if result != 0 {
        return Err(format!("读取桌面图标状态失败：{result}"));
    }
    Ok(value == 0)
}

#[cfg(not(windows))]
fn desktop_icons_visible() -> Result<bool, String> {
    Err("桌面图标开关只在 Windows 可用".into())
}

#[cfg(windows)]
fn desktop_icon_list() -> Option<windows_sys::Win32::Foundation::HWND> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowExW, FindWindowW};
    fn wide(value: &str) -> Vec<u16> {
        OsStr::new(value).encode_wide().chain(std::iter::once(0)).collect()
    }
    unsafe {
        let progman = FindWindowW(wide("Progman").as_ptr(), std::ptr::null());
        let mut shell = FindWindowExW(progman, std::ptr::null_mut(), wide("SHELLDLL_DefView").as_ptr(), std::ptr::null());
        if shell.is_null() {
            let mut worker = std::ptr::null_mut();
            loop {
                worker = FindWindowExW(std::ptr::null_mut(), worker, wide("WorkerW").as_ptr(), std::ptr::null());
                if worker.is_null() {
                    break;
                }
                shell = FindWindowExW(worker, std::ptr::null_mut(), wide("SHELLDLL_DefView").as_ptr(), std::ptr::null());
                if !shell.is_null() {
                    break;
                }
            }
        }
        if shell.is_null() {
            return None;
        }
        let list = FindWindowExW(shell, std::ptr::null_mut(), wide("SysListView32").as_ptr(), std::ptr::null());
        if list.is_null() { None } else { Some(list) }
    }
}

#[tauri::command]
pub fn get_desktop_icons_visible() -> Result<bool, String> {
    desktop_icons_visible()
}

#[tauri::command]
pub fn toggle_desktop_icons() -> Result<bool, String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::Registry::{
            RegCloseKey, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_SET_VALUE,
            REG_DWORD,
        };
        use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE, SW_SHOW};
        let list = desktop_icon_list().ok_or_else(|| "找不到 Windows 桌面图标列表".to_string())?;
        let visible = desktop_icons_visible()?;
        unsafe {
            ShowWindow(list, if visible { SW_HIDE } else { SW_SHOW });
        }
        let hidden_value = if visible { 1u32 } else { 0u32 };
        let subkey: Vec<u16> = OsStr::new(
            "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced",
        )
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
        let value_name: Vec<u16> = OsStr::new("HideIcons")
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let mut key: HKEY = std::ptr::null_mut();
        if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_SET_VALUE, &mut key) } == 0 {
            unsafe {
                RegSetValueExW(
                    key,
                    value_name.as_ptr(),
                    0,
                    REG_DWORD,
                    &hidden_value as *const u32 as *const u8,
                    std::mem::size_of::<u32>() as u32,
                );
                RegCloseKey(key);
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(80));
    }
    desktop_icons_visible()
}

fn open_path(path: &str, args: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        fn wide(value: &str) -> Vec<u16> {
            OsStr::new(value)
                .encode_wide()
                .chain(std::iter::once(0))
                .collect()
        }

        let normalized = normalize_shell_appsfolder_path(path);
        let verb = wide("open");
        let file = wide(normalized.as_deref().unwrap_or(path));
        let args_wide = if args.trim().is_empty() {
            None
        } else {
            Some(wide(args))
        };
        let parameters = args_wide
            .as_ref()
            .map(|value| value.as_ptr())
            .unwrap_or(std::ptr::null());
        let result = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                file.as_ptr(),
                parameters,
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if result as isize <= 32 {
            return Err(format!("启动失败：{path}"));
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map(|_| ())
            .map_err(|error| format!("启动失败：{error}"))
    }
}

