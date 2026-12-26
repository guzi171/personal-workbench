use tauri::{AppHandle, State};

use crate::model::*;
use crate::store::AppStore;

mod window;
pub(crate) use window::*;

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
pub fn set_countdown_preference(minutes: i64) {
    crate::tray::set_countdown_minutes_pref(minutes);
}

#[tauri::command]
pub fn set_auto_timer(store: State<'_, AppStore>, enabled: bool) -> Result<AppView, String> {
    store.set_auto_timer(enabled)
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


