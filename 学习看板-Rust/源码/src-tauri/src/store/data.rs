use std::collections::HashSet;
use std::io::ErrorKind;
use std::path::Path;

use serde_json::Value;

use super::*;

pub(super) fn valid_subject_id(data: &AppData, current: &str) -> String {
    if data.subjects.iter().any(|subject| subject.id == current) {
        current.to_string()
    } else {
        data.subjects
            .first()
            .map(|subject| subject.id.clone())
            .unwrap_or_default()
    }
}

pub(super) fn normalize_note(note: Option<String>) -> Option<String> {
    note.map(|value| value.trim().chars().take(200).collect::<String>())
        .filter(|value| !value.is_empty())
}

pub(super) fn normalize_long_note(note: Option<String>) -> Option<String> {
    note.map(|value| value.trim().chars().take(5000).collect::<String>())
        .filter(|value| !value.is_empty())
}

pub(super) fn normalize_note_content(content: String) -> Result<String, String> {
    let content = content.trim().chars().take(4000).collect::<String>();
    if content.is_empty() {
        return Err("记录内容不能为空。".into());
    }
    Ok(content)
}

pub(super) fn normalize_task_title(title: String) -> Result<String, String> {
    let title = title.trim().chars().take(80).collect::<String>();
    if title.is_empty() {
        return Err("请输入任务名称。".into());
    }
    Ok(title)
}

pub(super) fn task_depth(tasks: &[StudyTask], parent_id: Option<&str>) -> i32 {
    let mut depth = 0;
    let mut cursor = parent_id.map(str::to_string);
    let mut guard = 0;
    while let Some(id) = cursor {
        depth += 1;
        guard += 1;
        if guard > 32 {
            break;
        }
        cursor = tasks
            .iter()
            .find(|task| task.id == id)
            .and_then(|task| task.parent_id.clone());
    }
    depth
}


pub(super) fn is_legacy_default_subjects(subjects: &[Subject]) -> bool {
    if subjects.len() != 3 {
        return false;
    }
    let mut names: Vec<&str> = subjects
        .iter()
        .map(|subject| subject.name.as_str())
        .collect();
    names.sort_unstable();
    names == ["嵌入式", "数学", "英语"]
}

pub(super) fn normalize_subject_name(name: String) -> Result<String, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("请输入学习内容名称。".into());
    }
    if name.chars().count() > 24 {
        return Err("学习内容名称请控制在 24 个字以内。".into());
    }
    Ok(name)
}

pub(super) fn normalize_color(color: String) -> String {
    let color = color.trim().to_string();
    if color.len() == 7
        && color.starts_with('#')
        && color[1..].chars().all(|ch| ch.is_ascii_hexdigit())
    {
        color
    } else {
        SUBJECT_COLORS[0].into()
    }
}

pub(super) fn validate_session_range(start_ts: i64, end_ts: i64) -> Result<(), String> {
    if start_ts <= 0 {
        return Err("开始时间不合法。".into());
    }
    if end_ts <= start_ts {
        return Err("结束时间必须晚于开始时间。".into());
    }
    if end_ts - start_ts > 24 * 60 * 60 * 1000 {
        return Err("单条记录不能超过 24 小时。".into());
    }
    let now = now_ms();
    if start_ts > now + 5 * 60_000 || end_ts > now + 5 * 60_000 {
        return Err("不能记录未来的学习时间。".into());
    }
    Ok(())
}

// ---- loading / parsing ----

pub(super) fn load_data(data_path: &Path) -> Result<(AppData, bool, bool), String> {
    let locked = |reason: &str| format!("{reason}。原学习数据未覆盖；请修复文件后从托盘退出并重开。");
    let (damaged, main_error) = match fs::read(data_path) {
        Ok(body) => match parse_study_file(&body) {
            Ok((mut data, migrated)) => {
                normalize_data(&mut data, migrated);
                let restored = data.timer.status == TimerStatus::Paused && data.timer.accumulated_ms > 1000;
                return Ok((data, restored, migrated));
            }
            Err(error) if error.kind() == ErrorKind::Unsupported => return Err(locked(&error.to_string())),
            Err(error) => (Some(body), error),
        },
        Err(error) if error.kind() == ErrorKind::NotFound => (None, error),
        Err(error) => return Err(locked(&format!("无法读取学习数据：{error}"))),
    };
    let backup = data_path.with_extension("json.bak");
    let body = match fs::read(&backup) {
        Ok(body) => body,
        Err(error) if error.kind() == ErrorKind::NotFound && damaged.is_none() => {
            let mut data = AppData::default();
            normalize_data(&mut data, false);
            return Ok((data, false, true));
        }
        Err(error) => return Err(locked(&format!("无法加载学习数据：{main_error}；备份：{error}"))),
    };
    let (mut data, _) = parse_study_file(&body)
        .map_err(|error| locked(&format!("学习数据备份无效：{error}")))?;
    if let Some(damaged) = damaged {
        let stamp = Local::now().format("%Y%m%d-%H%M%S");
        let id = uuid::Uuid::new_v4();
        let corrupt = data_path.with_file_name(format!("study-data.corrupt-{stamp}-{id}.json"));
        write_atomic(&corrupt, &damaged)
            .map_err(|error| locked(&format!("无法保留损坏的学习数据：{error}")))?;
    }
    write_atomic(data_path, &body)
        .map_err(|error| locked(&format!("无法恢复学习数据备份：{error}")))?;
    normalize_data(&mut data, true);
    let restored = data.timer.status == TimerStatus::Paused && data.timer.accumulated_ms > 1000;
    Ok((data, restored, true))
}

pub(super) fn parse_study_file(body: &[u8]) -> std::io::Result<(AppData, bool)> {
    let invalid = |message: String| std::io::Error::new(ErrorKind::InvalidData, message);
    let raw = std::str::from_utf8(body).map_err(|error| invalid(error.to_string()))?;
    let value: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
        .map_err(|error| invalid(error.to_string()))?;
    if let Some(version) = value.get("version").and_then(Value::as_u64) {
        if version > SCHEMA_VERSION as u64 {
            return Err(std::io::Error::new(ErrorKind::Unsupported, format!("学习数据版本 {version} 高于当前程序支持的版本")));
        }
    }
    if !value.get("subjects").is_some_and(Value::is_array) || !value.get("sessions").is_some_and(Value::is_array) {
        return Err(invalid("学习内容或记录结构不完整".into()));
    }
    let mut migrated = false;
    let data = parse_data(value, &mut migrated).map_err(invalid)?;
    Ok((data, migrated))
}

pub(super) fn read_json(path: &Path) -> Result<Value, String> {
    let raw = fs::read_to_string(path).map_err(|error| format!("读取数据失败：{error}"))?;
    serde_json::from_str(raw.trim_start_matches('\u{feff}'))
        .map_err(|error| format!("解析数据失败：{error}"))
}

pub(super) fn parse_data(mut value: Value, migrated: &mut bool) -> Result<AppData, String> {
    let version = value
        .get("version")
        .and_then(Value::as_u64)
        .unwrap_or(1);
    if version > SCHEMA_VERSION as u64 {
        return Err(format!("数据版本 {version} 高于当前程序支持的版本。"));
    }
    if version < SCHEMA_VERSION as u64 {
        *migrated = true;
        if let Some(timer) = value.get_mut("timer").and_then(Value::as_object_mut) {
            if !timer.contains_key("accumulatedMs") {
                if let Some(elapsed) = timer.get("elapsedMs").and_then(Value::as_i64) {
                    timer.insert("accumulatedMs".into(), serde_json::json!(elapsed));
                }
            }
        }
        if version < 4 {
            if let Some(settings) = value.get_mut("settings").and_then(Value::as_object_mut) {
                if !settings.contains_key("goalMode") {
                    settings.insert("goalMode".into(), serde_json::json!("daily"));
                }
                if !settings.contains_key("weeklyGoalMin") {
                    let daily = settings
                        .get("dailyGoalMin")
                        .and_then(Value::as_i64)
                        .unwrap_or(DEFAULT_GOAL_MIN);
                    settings.insert(
                        "weeklyGoalMin".into(),
                        serde_json::json!(daily.saturating_mul(7)),
                    );
                }
                if !settings.contains_key("restWeekdays") {
                    settings.insert("restWeekdays".into(), serde_json::json!([]));
                }
            }
        }
    }
    let mut data: AppData = serde_json::from_value(value.take())
        .map_err(|error| format!("数据格式不正确：{error}"))?;
    data.version = SCHEMA_VERSION;
    Ok(data)
}

pub(super) fn normalize_data(data: &mut AppData, onboarding: bool) {
    if data.subjects.is_empty() {
        data.subjects = default_subjects();
    }
    let mut ids = HashSet::new();
    data.subjects
        .retain(|subject| !subject.id.trim().is_empty() && ids.insert(subject.id.clone()));
    if data.subjects.is_empty() {
        data.subjects = default_subjects();
        ids = data
            .subjects
            .iter()
            .map(|subject| subject.id.clone())
            .collect();
    }
    for subject in &mut data.subjects {
        subject.name = subject.name.trim().chars().take(24).collect();
        if subject.name.is_empty() {
            subject.name = "未命名".into();
        }
        subject.color = normalize_color(subject.color.clone());
        if subject.created_at.is_none() {
            subject.created_at = Some(now_ms());
        }
    }
    clamp_settings(&mut data.settings);

    let mut task_ids = HashSet::new();
    data.tasks.retain(|task| {
        ids.contains(&task.subject_id)
            && !task.title.trim().is_empty()
            && task_ids.insert(task.id.clone())
    });
    for task in &mut data.tasks {
        task.title = task.title.trim().chars().take(80).collect();
        task.note = normalize_long_note(task.note.clone());
        if task.created_at <= 0 {
            task.created_at = now_ms();
        }
        if task.updated_at <= 0 {
            task.updated_at = task.created_at;
        }
        if task.status == TaskStatus::Done {
            task.completed_at = task.completed_at.or(Some(task.updated_at));
        } else {
            task.completed_at = None;
        }
    }
    for task in &mut data.tasks {
        if let Some(parent) = task.parent_id.as_ref() {
            if parent == &task.id || !task_ids.contains(parent) {
                task.parent_id = None;
            }
        }
    }
    for index in 0..data.tasks.len() {
        let mut cursor = data.tasks[index].parent_id.clone();
        let mut seen = HashSet::new();
        let mut cycle = false;
        let mut guard = 0;
        while let Some(parent) = cursor {
            guard += 1;
            if guard > 64 || !seen.insert(parent.clone()) {
                cycle = true;
                break;
            }
            cursor = data
                .tasks
                .iter()
                .find(|task| task.id == parent)
                .and_then(|task| task.parent_id.clone());
        }
        if cycle {
            data.tasks[index].parent_id = None;
        }
    }
    let task_subjects: std::collections::HashMap<String, String> = data
        .tasks
        .iter()
        .map(|task| (task.id.clone(), task.subject_id.clone()))
        .collect();
    for task in &mut data.tasks {
        if let Some(parent_id) = task.parent_id.as_ref() {
            if task_subjects
                .get(parent_id)
                .map(|subject| subject != &task.subject_id)
                .unwrap_or(false)
            {
                task.parent_id = None;
            }
        }
    }
    if data
        .current_task_id
        .as_ref()
        .map(|id| !task_ids.contains(id))
        .unwrap_or(false)
    {
        data.current_task_id = None;
    }

    let mut session_ids = HashSet::new();
    data.sessions.retain(|session| {
        ids.contains(&session.subject_id)
            && session.ms > 0
            && session.end_ts > session.start_ts
            && session_ids.insert(session.id.clone())
    });
    for session in &mut data.sessions {
        session.ms = session
            .ms
            .min(session.end_ts - session.start_ts)
            .max(1);
        session.note = normalize_note(session.note.clone());
        if !valid_session_spans(session) {
            session.active_spans.clear();
        }
        if session.created_at.is_none() {
            session.created_at = Some(session.end_ts);
        }
        if session
            .task_id
            .as_ref()
            .map(|task| !task_ids.contains(task))
            .unwrap_or(false)
        {
            session.task_id = None;
        }
        if onboarding
            && session.source == SessionSource::Timer
            && session.note.as_deref() == Some("手动补录")
        {
            session.source = SessionSource::Manual;
        }
    }
    let legacy_reset = onboarding
        && data.sessions.is_empty()
        && is_legacy_default_subjects(&data.subjects);
    if onboarding || (!data.meta.onboarding_done && !data.sessions.is_empty()) {
        data.meta.onboarding_done = true;
    }
    if legacy_reset {
        data.subjects = default_subjects();
        data.tasks.clear();
        data.current_task_id = None;
        data.meta.onboarding_done = false;
    }

    data.timer.subject_id = valid_subject_id(data, &data.timer.subject_id);
    if data
        .timer
        .task_id
        .as_ref()
        .map(|task| !task_ids.contains(task))
        .unwrap_or(false)
    {
        data.timer.task_id = None;
    }
    if let Some(task) = data
        .timer
        .task_id
        .as_ref()
        .and_then(|id| data.tasks.iter().find(|task| &task.id == id))
    {
        data.timer.subject_id = task.subject_id.clone();
    }
    data.timer.accumulated_ms = data.timer.accumulated_ms.max(0);
    if data.timer.status == TimerStatus::Running {
        data.timer.status = TimerStatus::Paused;
        data.timer.started_at = None;
    }
    if data.timer.accumulated_ms < 1000 {
        data.timer.status = TimerStatus::Idle;
        data.timer.accumulated_ms = 0;
        data.timer.active_spans.clear();
    } else {
        data.timer.status = TimerStatus::Paused;
        data.timer.started_at = None;
    }
    if data.saved_at <= 0 {
        data.saved_at = now_ms();
    }
    anchor_legacy_timer(&mut data.timer, data.saved_at);
    data.version = SCHEMA_VERSION;
}

