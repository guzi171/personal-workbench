use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use chrono::{Local, TimeZone};
use serde_json::Value;

use crate::model::*;

use super::data::*;
use super::timer::*;
use super::AppStore;

impl AppStore {
    pub fn import_data(
        &self,
        payload: ImportPayload,
        mode: &str,
    ) -> Result<(AppView, ImportResult), String> {
        let replace = mode == "replace";
        let result = self.mutate(|data| {
            let mut incoming_subjects = payload.subjects;
            incoming_subjects
                .retain(|subject| !subject.id.trim().is_empty() && !subject.name.trim().is_empty());
            let mut seen = HashSet::new();
            incoming_subjects.retain(|subject| seen.insert(subject.id.clone()));
            if incoming_subjects.is_empty() {
                return Err("导入文件里没有可用学习内容。".into());
            }
            for subject in &mut incoming_subjects {
                subject.name = subject.name.trim().chars().take(24).collect();
                subject.color = normalize_color(subject.color.clone());
                if subject.created_at.is_none() {
                    subject.created_at = Some(now_ms());
                }
            }
            incoming_subjects.dedup_by(|a, b| a.name.eq_ignore_ascii_case(&b.name));

            if replace {
                data.subjects = incoming_subjects.clone();
            } else {
                for incoming in incoming_subjects.iter() {
                    if data.subjects.iter().any(|subject| subject.id == incoming.id) {
                        continue;
                    }
                    if let Some(existing) = data
                        .subjects
                        .iter()
                        .find(|subject| subject.name.eq_ignore_ascii_case(&incoming.name))
                    {
                        let _ = existing;
                        continue;
                    }
                    data.subjects.push(incoming.clone());
                }
            }

            let mut map: HashMap<String, String> = HashMap::new();
            for incoming in incoming_subjects.iter() {
                let target = data
                    .subjects
                    .iter()
                    .find(|subject| subject.id == incoming.id)
                    .or_else(|| {
                        data.subjects
                            .iter()
                            .find(|subject| subject.name.eq_ignore_ascii_case(&incoming.name))
                    })
                    .map(|subject| subject.id.clone());
                if let Some(target) = target {
                    map.insert(incoming.id.clone(), target);
                }
            }

            if replace {
                data.sessions.clear();
                data.tasks.clear();
                data.current_task_id = None;
            }
            let mut added = 0usize;
            let mut skipped = 0usize;
            let mut session_ids: HashSet<String> =
                data.sessions.iter().map(|session| session.id.clone()).collect();
            for incoming in payload.sessions {
                let Some(subject_id) = map.get(&incoming.subject_id) else {
                    skipped += 1;
                    continue;
                };
                if incoming.ms <= 0 || incoming.end_ts <= incoming.start_ts {
                    skipped += 1;
                    continue;
                }
                if !session_ids.insert(incoming.id.clone()) {
                    skipped += 1;
                    continue;
                }
                let mut session = incoming;
                session.subject_id = subject_id.clone();
                session.task_id = None;
                session.ms = session
                    .ms
                    .min(session.end_ts - session.start_ts)
                    .max(1);
                if !valid_session_spans(&session) {
                    session.active_spans.clear();
                }
                session.note = normalize_note(session.note);
                if session.created_at.is_none() {
                    session.created_at = Some(session.end_ts);
                }
                session.updated_at = Some(now_ms());
                data.sessions.push(session);
                added += 1;
            }

            if replace {
                if let Some(settings) = payload.settings {
                    data.settings = settings;
                    clamp_settings(&mut data.settings);
                }
                data.timer = StoredTimer {
                    status: TimerStatus::Idle,
                    subject_id: data
                        .subjects
                        .first()
                        .map(|subject| subject.id.clone())
                        .unwrap_or_default(),
                    task_id: None,
                    ..StoredTimer::default()
                };
            }
            data.meta.onboarding_done = true;
            Ok(ImportResult {
                subjects_added: incoming_subjects.len(),
                sessions_added: added,
                sessions_skipped: skipped,
                mode: mode.to_string(),
            })
        })?;
        Ok((self.view(), result))
    }

    pub fn clear_data(&self, scope: &str) -> Result<AppView, String> {
        let scope = scope.to_string();
        self.mutate_with_checkpoint(Some("before-clear"), |data| {
            if data.timer.status != TimerStatus::Idle {
                return Err("请先结束当前计时，再清空记录。".into());
            }
            data.sessions.clear();
            data.timer = StoredTimer {
                status: TimerStatus::Idle,
                subject_id: data
                    .subjects
                    .first()
                    .map(|subject| subject.id.clone())
                    .unwrap_or_default(),
                task_id: None,
                ..StoredTimer::default()
            };
            if scope == "all" {
                data.subjects = default_subjects();
                data.tasks.clear();
                data.notes.clear();
                data.current_task_id = None;
                data.settings = StudySettings::default();
                data.timer.subject_id = data.subjects[0].id.clone();
                data.meta = AppMeta {
                    onboarding_done: true,
                    tray_hint_shown: data.meta.tray_hint_shown,
                    last_goal_notified_day: None,
                    auto_timer: data.meta.auto_timer,
                    auto_timer_manual_paused: false,
                };
            }
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn export_json(&self) -> Result<String, String> {
        self.ensure_loaded()?;
        export_bundle(&self.snapshot())
    }

    pub fn restore_backup(&self, path: &Path) -> Result<AppView, String> {
        let value = read_json(path)?;
        if value.get("app").and_then(Value::as_str) != Some("study-board")
            || value.get("version").and_then(Value::as_u64).is_none()
            || !value.get("subjects").is_some_and(Value::is_array)
            || !value.get("sessions").is_some_and(Value::is_array)
            || !value.get("settings").is_some_and(Value::is_object)
        {
            return Err("请选择从个人工作台导出的学习备份 JSON。".into());
        }
        let contains_notes = value.get("notes").is_some_and(Value::is_array);
        let contains_tasks = value.get("tasks").is_some_and(Value::is_array);
        if (!contains_notes && value.get("notes").is_some())
            || (!contains_tasks && value.get("tasks").is_some())
        {
            return Err("备份中的笔记或任务格式不正确。".into());
        }
        let mut migrated = false;
        let mut incoming = parse_data(value, &mut migrated)?;
        if incoming.subjects.is_empty() {
            return Err("备份中没有学习内容，已取消恢复。".into());
        }
        self.mutate_with_checkpoint(Some("before-restore"), |data| {
            if data.timer.status != TimerStatus::Idle {
                return Err("请先结束当前计时，再恢复备份。".into());
            }
            if !contains_notes {
                incoming.notes = data.notes.clone();
            }
            if !contains_tasks && !data.tasks.is_empty() {
                return Err("此旧备份不包含任务；当前有任务，不能安全覆盖。".into());
            }
            incoming.meta.onboarding_done = true;
            normalize_data(&mut incoming, false);
            *data = incoming;
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn export_csv(&self) -> String {
        let data = self.snapshot();
        let subject_map: HashMap<&str, &Subject> = data
            .subjects
            .iter()
            .map(|subject| (subject.id.as_str(), subject))
            .collect();
        let mut rows: Vec<&StudySession> = data.sessions.iter().collect();
        rows.sort_by_key(|row| std::cmp::Reverse(row.start_ts));
        let mut lines = vec!["日期,开始,结束,学习内容,时长(分钟),来源,备注".to_string()];
        for session in rows {
            let start = Local
                .timestamp_millis_opt(session.start_ts)
                .single()
                .unwrap_or_else(Local::now);
            let end = Local
                .timestamp_millis_opt(session.end_ts)
                .single()
                .unwrap_or_else(Local::now);
            let subject = subject_map
                .get(session.subject_id.as_str())
                .map(|subject| subject.name.as_str())
                .unwrap_or("已删除内容");
            let source = match session.source {
                SessionSource::Timer => "计时",
                SessionSource::Manual => "补录",
                SessionSource::Device => "导入",
                SessionSource::Demo => "示例",
            };
            let cells = [
                start.format("%Y-%m-%d").to_string(),
                start.format("%H:%M").to_string(),
                end.format("%H:%M").to_string(),
                subject.to_string(),
                (session.ms / 60_000).to_string(),
                source.to_string(),
                session.note.clone().unwrap_or_default(),
            ];
            lines.push(
                cells
                    .iter()
                    .map(|cell| format!("\"{}\"", cell.replace('"', "\"\"")))
                    .collect::<Vec<_>>()
                    .join(","),
            );
        }
        format!("\u{feff}{}", lines.join("\r\n"))
    }

    pub fn export_to_path(&self, kind: &str, path: &str) -> Result<(), String> {
        self.ensure_loaded()?;
        let content = if kind == "csv" {
            self.export_csv()
        } else {
            self.export_json()?
        };
        let target = PathBuf::from(path);
        if let Some(parent) = target.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent).map_err(|error| format!("创建目录失败：{error}"))?;
            }
        }
        write_atomic(&target, content.as_bytes()).map_err(|error| format!("写入导出文件失败：{error}"))
    }

}
