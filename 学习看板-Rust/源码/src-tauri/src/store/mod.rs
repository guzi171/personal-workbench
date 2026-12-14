use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

use chrono::{Local, TimeZone};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;
use tempfile::NamedTempFile;

use crate::model::*;
use crate::stats;

mod data;
mod timer;
#[cfg(test)]
mod tests;

use data::*;
use timer::*;
pub(crate) use timer::write_atomic;

const SUBJECT_COLORS: [&str; 8] = [
    "#3b82f6", "#22c55e", "#f59e0b", "#14b8a6", "#ec4899", "#8b5cf6", "#f97316",
    "#64748b",
];

#[derive(Clone)]
pub struct AppStore {
    inner: Arc<StoreInner>,
}

struct StoreInner {
    data_dir: PathBuf,
    data_path: PathBuf,
    timer_path: PathBuf,
    data: Mutex<AppData>,
    load_error: Option<String>,
    save_error: Mutex<Option<String>>,
    app: RwLock<Option<AppHandle>>,
    restored_timer: bool,
}

fn set_subject_archive(data: &mut AppData, id: &str, archived: bool) -> Result<(), String> {
    if archived && data.timer.status != TimerStatus::Idle && data.timer.subject_id == id {
        return Err("请先结束当前项目的计时，再归档。".into());
    }
    if archived && data.subjects.iter().filter(|subject| subject.archived_at.is_none()).count() <= 1 {
        return Err("至少需要保留一个未归档的学习内容。".into());
    }
    let subject = data
        .subjects
        .iter_mut()
        .find(|subject| subject.id == id)
        .ok_or_else(|| "学习内容不存在。".to_string())?;
    subject.archived_at = if archived { Some(now_ms()) } else { None };
    if archived {
        if data.current_task_id.as_ref().and_then(|task_id| data.tasks.iter().find(|task| &task.id == task_id)).map(|task| task.subject_id == id).unwrap_or(false) {
            data.current_task_id = None;
            data.timer.task_id = None;
        }
        if data.timer.subject_id == id {
            data.timer.subject_id = data
                .subjects
                .iter()
                .find(|subject| subject.archived_at.is_none())
                .map(|subject| subject.id.clone())
                .unwrap_or_default();
        }
    }
    Ok(())
}

impl AppStore {
    pub fn load(data_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&data_dir);
        let data_path = data_dir.join("study-data.json");
        let timer_path = data_dir.join("timer-state.json");
        let (mut data, mut restored_timer, mut needs_save, load_error) = match load_data(&data_path) {
            Ok((data, restored, needs_save)) => (data, restored, needs_save, None),
            Err(error) => {
                let mut data = AppData::default();
                normalize_data(&mut data, true);
                (data, false, false, Some(error))
            }
        };
        if let Some(snapshot) = load_error.is_none().then(|| read_timer_snapshot(&timer_path)).flatten() {
            let valid_subject = data
                .subjects
                .iter()
                .any(|subject| subject.id == snapshot.subject_id);
            if valid_subject && snapshot.saved_at >= data.saved_at {
                needs_save = true;
                let elapsed = snapshot.accumulated_ms.max(0);
                if elapsed >= 1000 {
                    data.timer = StoredTimer {
                        status: TimerStatus::Paused,
                        subject_id: snapshot.subject_id,
                        task_id: snapshot.task_id,
                        accumulated_ms: elapsed,
                        started_at: None,
                        active_spans: snapshot.active_spans,
                    };
                    anchor_legacy_timer(&mut data.timer, snapshot.saved_at);
                    restored_timer = true;
                } else {
                    data.timer = StoredTimer {
                        status: TimerStatus::Idle,
                        subject_id: snapshot.subject_id,
                        task_id: snapshot.task_id,
                        accumulated_ms: 0,
                        started_at: None,
                        active_spans: Vec::new(),
                    };
                }
            }
        }
        let store = Self {
            inner: Arc::new(StoreInner {
                data_dir,
                data_path,
                timer_path,
                data: Mutex::new(data),
                save_error: Mutex::new(load_error.clone()),
                load_error,
                app: RwLock::new(None),
                restored_timer,
            }),
        };
        if needs_save {
            store.save_now();
        }
        store
    }

    pub fn attach(&self, app: AppHandle) {
        if let Ok(mut handle) = self.inner.app.write() {
            *handle = Some(app);
        }
    }

    pub fn data_dir(&self) -> PathBuf {
        self.inner.data_dir.clone()
    }

    pub fn data_dir_string(&self) -> String {
        self.inner.data_dir.to_string_lossy().to_string()
    }

    pub fn snapshot(&self) -> AppData {
        self.inner.data.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn timer_running(&self) -> bool {
        self.inner.data.lock().unwrap_or_else(|e| e.into_inner()).timer.status == TimerStatus::Running
    }

    pub fn view(&self) -> AppView {
        let data = self.inner.data.lock().unwrap_or_else(|e| e.into_inner());
        self.build_view(&data)
    }

    fn build_view(&self, data: &AppData) -> AppView {
        let elapsed = timer_elapsed(&data.timer, now_ms());
        AppView {
            version: SCHEMA_VERSION,
            saved_at: data.saved_at,
            subjects: data.subjects.clone(),
            sessions: data.sessions.clone(),
            tasks: data.tasks.clone(),
            notes: data.notes.clone(),
            current_task_id: data.current_task_id.clone(),
            settings: data.settings.clone(),
            timer: TimerState {
                status: data.timer.status,
                subject_id: data.timer.subject_id.clone(),
                task_id: data.timer.task_id.clone(),
                accumulated_ms: data.timer.accumulated_ms,
                started_at: data.timer.started_at,
            },
            elapsed_ms: elapsed,
            restored_timer: self.inner.restored_timer,
            data_dir: self.data_dir_string(),
            meta: data.meta.clone(),
            save_error: self
                .inner
                .save_error
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .clone(),
        }
    }

    fn emit_state(&self) {
        let view = self.view();
        if let Some(app) = self
            .inner
            .app
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
        {
            let _ = app.emit("study://state", &view);
        }
    }

    fn set_save_error(&self, error: Option<String>) {
        let changed = {
            let mut slot = self
                .inner
                .save_error
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            if *slot == error {
                false
            } else {
                *slot = error.clone();
                true
            }
        };
        if changed {
            if let Some(app) = self
                .inner
                .app
                .read()
                .unwrap_or_else(|e| e.into_inner())
                .as_ref()
            {
                let _ = app.emit("study://save-status", serde_json::json!({ "error": error }));
            }
        }
    }

    pub fn save_now(&self) {
        let mut data = self.inner.data.lock().unwrap_or_else(|e| e.into_inner());
        let _ = self.save_locked(&mut data);
    }

    pub fn retry_save(&self) -> AppView {
        self.save_now();
        self.view()
    }

    pub fn save_timer_snapshot(&self) {
        let data = self.inner.data.lock().unwrap_or_else(|e| e.into_inner());
        if data.timer.status != TimerStatus::Running {
            return;
        }
        self.write_timer_snapshot(&data);
    }

    fn write_timer_snapshot(&self, data: &AppData) {
        let now = now_ms();
        let snapshot = TimerSnapshot {
            status: TimerStatus::Paused,
            subject_id: data.timer.subject_id.clone(),
            task_id: data.timer.task_id.clone(),
            accumulated_ms: timer_elapsed(&data.timer, now),
            started_at: None,
            saved_at: now,
            active_spans: timer_spans(&data.timer, now),
        };
        let body = match serde_json::to_vec(&snapshot) {
            Ok(body) => body,
            Err(error) => {
                self.set_save_error(Some(format!("序列化计时快照失败：{error}")));
                return;
            }
        };
        let result = (|| -> Result<(), String> {
            let mut temp = NamedTempFile::new_in(&self.inner.data_dir)
                .map_err(|error| format!("创建计时快照失败：{error}"))?;
            temp.write_all(&body)
                .map_err(|error| format!("写入计时快照失败：{error}"))?;
            temp.persist(&self.inner.timer_path)
                .map_err(|error| format!("替换计时快照失败：{}", error.error))?;
            Ok(())
        })();
        if let Err(error) = result {
            self.set_save_error(Some(error));
        }
    }

    pub fn save_for_exit(&self) {
        let mut data = self.inner.data.lock().unwrap_or_else(|e| e.into_inner());
        if data.timer.status == TimerStatus::Running {
            let mut paused = data.clone();
            pause_at(&mut paused.timer, now_ms());
            if self.save_locked(&mut paused).is_ok() {
                *data = paused;
            }
        }
    }

    fn save_locked(&self, data: &mut AppData) -> Result<(), String> {
        self.ensure_loaded()?;
        let now = now_ms();
        let mut persisted = data.clone();
        if persisted.timer.status == TimerStatus::Running {
            pause_at(&mut persisted.timer, now);
        }
        persisted.version = SCHEMA_VERSION;
        persisted.saved_at = now;

        let result = (|| -> Result<(), String> {
            let body = serde_json::to_vec_pretty(&persisted)
                .map_err(|error| format!("序列化数据失败：{error}"))?;
            if self.inner.data_path.is_file() {
                let previous = fs::read(&self.inner.data_path)
                    .map_err(|error| format!("读取待备份数据失败：{error}"))?;
                parse_study_file(&previous)
                    .map_err(|error| format!("当前学习数据无效，未覆盖：{error}"))?;
                write_atomic(&self.inner.data_path.with_extension("json.bak"), &previous)
                    .map_err(|error| format!("更新自动备份失败：{error}"))?;
            }
            write_atomic(&self.inner.data_path, &body)
                .map_err(|error| format!("替换数据文件失败：{error}"))?;
            Ok(())
        })();

        match result {
            Ok(()) => {
                data.version = persisted.version;
                data.saved_at = persisted.saved_at;
                self.set_save_error(None);
                if data.timer.status == TimerStatus::Running {
                    self.write_timer_snapshot(data);
                } else {
                    let _ = fs::remove_file(&self.inner.timer_path);
                }
            }
            Err(ref error) => {
                crate::logging::write("ERROR", "store.save", error);
                self.set_save_error(Some(error.clone()));
            }
        }
        result
    }

    fn mutate<T>(
        &self,
        update: impl FnOnce(&mut AppData) -> Result<T, String>,
    ) -> Result<T, String> {
        self.mutate_with_checkpoint(None, update)
    }

    fn mutate_with_checkpoint<T>(
        &self,
        checkpoint: Option<&str>,
        update: impl FnOnce(&mut AppData) -> Result<T, String>,
    ) -> Result<T, String> {
        self.ensure_loaded()?;
        let mut data = self.inner.data.lock().unwrap_or_else(|e| e.into_inner());
        let mut next = data.clone();
        let result = update(&mut next)?;
        if let Some(reason) = checkpoint {
            let dir = self.inner.data_dir.join("backups");
            fs::create_dir_all(&dir).map_err(|error| format!("创建恢复点失败：{error}"))?;
            let stamp = Local::now().format("%Y%m%d-%H%M%S");
            let path = dir.join(format!("study-{reason}-{stamp}-{}.json", uuid::Uuid::new_v4()));
            write_atomic(&path, export_bundle(&data)?.as_bytes())
                .map_err(|error| format!("写入恢复点失败：{error}"))?;
        }
        self.save_locked(&mut next)?;
        *data = next;
        drop(data);
        self.emit_state();
        Ok(result)
    }

    fn ensure_loaded(&self) -> Result<(), String> {
        match &self.inner.load_error {
            Some(error) => Err(error.clone()),
            None => Ok(()),
        }
    }

    // ---- timer ----

    pub fn start_timer(&self) -> Result<AppView, String> {
        self.start_or_toggle_timer(false)
    }

    fn start_or_toggle_timer(&self, toggle: bool) -> Result<AppView, String> {
        self.mutate(|data| {
            if data.subjects.is_empty() {
                return Ok(());
            }
            if data.timer.status == TimerStatus::Running {
                if toggle {
                    pause_at(&mut data.timer, now_ms());
                }
                return Ok(());
            }
            let mut subject_id = valid_subject_id(data, &data.timer.subject_id);
            let mut task_id = data.current_task_id.clone();
            if let Some(task) = task_id
                .as_ref()
                .and_then(|id| data.tasks.iter().find(|task| &task.id == id))
            {
                subject_id = task.subject_id.clone();
                let current_id = task.id.clone();
                if let Some(item) = data.tasks.iter_mut().find(|item| item.id == current_id) {
                    item.status = TaskStatus::Doing;
                    item.completed_at = None;
                    item.updated_at = now_ms();
                }
            } else {
                task_id = None;
            }
            if data.timer.status == TimerStatus::Paused {
                data.timer.status = TimerStatus::Running;
                data.timer.started_at = Some(now_ms());
                data.timer.subject_id = subject_id;
            } else {
                data.timer = StoredTimer {
                    status: TimerStatus::Running,
                    subject_id,
                    task_id,
                    started_at: Some(now_ms()),
                    ..StoredTimer::default()
                };
            }
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn pause_timer(&self) -> Result<AppView, String> {
        self.mutate(|data| {
            if data.timer.status != TimerStatus::Running {
                return Ok(());
            }
            pause_at(&mut data.timer, now_ms());
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn toggle_timer(&self) -> Result<AppView, String> {
        self.start_or_toggle_timer(true)
    }

    pub fn resume_timer(&self, deduct_ms: i64) -> Result<AppView, String> {
        self.mutate(|data| {
            if data.timer.status != TimerStatus::Paused {
                return Err("当前没有暂停的计时。".into());
            }
            let now = now_ms();
            if deduct_ms > 0 {
                let duration = timer_elapsed(&data.timer, now).saturating_sub(deduct_ms).max(0);
                data.timer.active_spans = trim_spans(timer_spans(&data.timer, now), duration);
                data.timer.accumulated_ms = span_total(&data.timer.active_spans);
            }
            data.timer.status = TimerStatus::Running;
            data.timer.started_at = Some(now);
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn reset_timer(&self) -> Result<AppView, String> {
        self.mutate(|data| {
            data.timer.status = TimerStatus::Idle;
            data.timer.accumulated_ms = 0;
            data.timer.started_at = None;
            data.timer.active_spans.clear();
            data.timer.subject_id = valid_subject_id(data, &data.timer.subject_id);
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn set_active_subject(&self, subject_id: &str) -> Result<AppView, String> {
        self.mutate(|data| {
            if data.timer.status != TimerStatus::Idle {
                return Err("计时进行中不能切换学习内容，请先结束本次计时。".into());
            }
            if !data.subjects.iter().any(|subject| subject.id == subject_id && subject.archived_at.is_none()) {
                return Err("学习内容不存在或已归档。".into());
            }
            data.timer.subject_id = subject_id.to_string();
            let current_mismatch = data
                .current_task_id
                .as_ref()
                .and_then(|id| data.tasks.iter().find(|task| &task.id == id))
                .map(|task| task.subject_id != subject_id)
                .unwrap_or(false);
            if current_mismatch {
                data.current_task_id = None;
                if data.timer.status == TimerStatus::Idle {
                    data.timer.task_id = None;
                }
            }
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn switch_timer_subject(
        &self,
        subject_id: &str,
        split: bool,
    ) -> Result<AppView, String> {
        self.mutate(|data| {
            if data.timer.subject_id == subject_id {
                return Ok(());
            }
            if !data
                .subjects
                .iter()
                .any(|subject| subject.id == subject_id && subject.archived_at.is_none())
            {
                return Err("学习内容不存在或已归档。".into());
            }
            if data.timer.status == TimerStatus::Idle {
                data.timer.subject_id = subject_id.to_string();
                data.timer.task_id = None;
                data.current_task_id = None;
                return Ok(());
            }
            let end_ts = now_ms();
            let elapsed = timer_elapsed(&data.timer, end_ts);
            if split {
                let previous_id = valid_subject_id(data, &data.timer.subject_id);
                if elapsed >= 1_000
                    && data.subjects.iter().any(|subject| subject.id == previous_id)
                {
                    if let Some(session) = timer_session(&data.timer, previous_id, end_ts, elapsed, None) {
                        data.sessions.push(session);
                    }
                }
                data.timer.accumulated_ms = 0;
                data.timer.active_spans.clear();
                data.timer.started_at = if data.timer.status == TimerStatus::Running {
                    Some(end_ts)
                } else {
                    None
                };
            }
            data.timer.subject_id = subject_id.to_string();
            data.timer.task_id = None;
            data.current_task_id = None;
            Ok(())
        })?;
        self.maybe_notify_goal();
        Ok(self.view())
    }

    pub fn end_timer(
        &self,
        duration_ms: i64,
        note: Option<String>,
    ) -> Result<(AppView, Option<StudySession>), String> {
        let session = self.mutate(|data| {
            if data.timer.status == TimerStatus::Idle {
                return Err("没有可保存的计时。".into());
            }
            let subject_id = valid_subject_id(data, &data.timer.subject_id);
            if !data.subjects.iter().any(|subject| subject.id == subject_id) {
                return Err("没有可保存的学习内容。".into());
            }
            let session = timer_session(&data.timer, subject_id.clone(), now_ms(), duration_ms, note);
            if let Some(record) = &session {
                data.sessions.push(record.clone());
            }
            data.timer = StoredTimer {
                subject_id,
                ..StoredTimer::default()
            };
            Ok(session)
        })?;
        self.maybe_notify_goal();
        Ok((self.view(), session))
    }

    pub fn pause_for_idle(&self, away_ms: i64) -> Option<IdleNotice> {
        self.mutate(|data| {
            if data.timer.status != TimerStatus::Running {
                return Ok(None);
            }
            let subject_id = valid_subject_id(data, &data.timer.subject_id);
            let subject_name = subject_name(&data.subjects, &subject_id);
            pause_at(&mut data.timer, now_ms());
            let away = away_ms.max(60_000);
            Ok(Some(IdleNotice {
                away_ms: away,
                away_start_ts: now_ms() - away,
                minutes: (away / 60_000).max(1),
                subject_id,
                subject_name,
            }))
        })
        .ok()
        .flatten()
    }

    // ---- sessions ----

    pub fn add_manual_session(
        &self,
        subject_id: &str,
        start_ts: i64,
        end_ts: i64,
        note: Option<String>,
    ) -> Result<AppView, String> {
        validate_session_range(start_ts, end_ts)?;
        self.mutate(|data| {
            if !data.subjects.iter().any(|subject| subject.id == subject_id) {
                return Err("学习内容不存在。".into());
            }
            let session = StudySession {
                id: new_id("session-manual"),
                subject_id: subject_id.to_string(),
                start_ts,
                end_ts,
                ms: end_ts - start_ts,
                active_spans: Vec::new(),
                note: normalize_note(note).or_else(|| Some("手动补录".into())),
                source: SessionSource::Manual,
                created_at: Some(now_ms()),
                updated_at: None,
                client_id: None,
                client_seq: None,
                task_id: None,
            };
            data.sessions.push(session);
            Ok(())
        })?;
        self.maybe_notify_goal();
        Ok(self.view())
    }

    pub fn update_session(
        &self,
        id: &str,
        subject_id: &str,
        start_ts: i64,
        end_ts: i64,
        note: Option<String>,
    ) -> Result<AppView, String> {
        self.mutate(|data| {
            if !data.subjects.iter().any(|subject| subject.id == subject_id) {
                return Err("学习内容不存在。".into());
            }
            let session = data
                .sessions
                .iter_mut()
                .find(|session| session.id == id)
                .ok_or_else(|| "学习记录不存在。".to_string())?;
            session.subject_id = subject_id.to_string();
            if (session.start_ts, session.end_ts) != (start_ts, end_ts) {
                validate_session_range(start_ts, end_ts)?;
                session.start_ts = start_ts;
                session.end_ts = end_ts;
                session.ms = end_ts - start_ts;
                session.active_spans.clear();
            }
            session.note = normalize_note(note);
            session.updated_at = Some(now_ms());
            Ok(())
        })?;
        self.maybe_notify_goal();
        Ok(self.view())
    }

    pub fn delete_session(&self, id: &str) -> Result<AppView, String> {
        self.mutate(|data| {
            let before = data.sessions.len();
            data.sessions.retain(|session| session.id != id);
            if data.sessions.len() == before {
                return Err("学习记录不存在。".into());
            }
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn restore_session(&self, session: StudySession) -> Result<AppView, String> {
        if session.active_spans.is_empty() {
            validate_session_range(session.start_ts, session.end_ts)?;
        } else if !valid_session_spans(&session) {
            return Err("学习记录的计时区间无效。".into());
        }
        self.mutate(|data| {
            if !data.subjects.iter().any(|subject| subject.id == session.subject_id) {
                return Err("学习内容不存在，无法恢复记录。".into());
            }
            if data.sessions.iter().any(|item| item.id == session.id) {
                return Ok(());
            }
            data.sessions.push(session.clone());
            Ok(())
        })?;
        self.maybe_notify_goal();
        Ok(self.view())
    }

    // ---- notes ----

    pub fn add_note(&self, content: String) -> Result<AppView, String> {
        let content = normalize_note_content(content)?;
        self.mutate(|data| {
            let now = now_ms();
            data.notes.push(StudyNote {
                id: new_id("note"),
                content,
                created_at: now,
                updated_at: now,
                pinned: false,
            });
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn update_note(&self, id: &str, content: String) -> Result<AppView, String> {
        let content = normalize_note_content(content)?;
        self.mutate(|data| {
            let note = data
                .notes
                .iter_mut()
                .find(|note| note.id == id)
                .ok_or_else(|| "记录不存在。".to_string())?;
            note.content = content;
            note.updated_at = now_ms();
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn delete_note(&self, id: &str) -> Result<AppView, String> {
        self.mutate(|data| {
            let before = data.notes.len();
            data.notes.retain(|note| note.id != id);
            if data.notes.len() == before {
                return Err("记录不存在。".into());
            }
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn set_note_pinned(&self, id: &str, pinned: bool) -> Result<AppView, String> {
        self.mutate(|data| {
            let note = data
                .notes
                .iter_mut()
                .find(|note| note.id == id)
                .ok_or_else(|| "记录不存在。".to_string())?;
            note.pinned = pinned;
            Ok(())
        })?;
        Ok(self.view())
    }

    // ---- tasks / learning route ----

    pub fn add_task(
        &self,
        subject_id: &str,
        parent_id: Option<String>,
        title: String,
    ) -> Result<TaskResult, String> {
        let title = normalize_task_title(title)?;
        let task = self.mutate(|data| {
            if !data.subjects.iter().any(|subject| subject.id == subject_id) {
                return Err("学习内容不存在。".into());
            }
            if let Some(parent) = parent_id.as_deref() {
                let parent_task = data
                    .tasks
                    .iter()
                    .find(|task| task.id == parent)
                    .ok_or_else(|| "父任务不存在。".to_string())?;
                if parent_task.subject_id != subject_id {
                    return Err("子任务必须和父任务属于同一个学习内容。".into());
                }
                if task_depth(&data.tasks, Some(parent)) >= 8 {
                    return Err("任务层级最多 8 层。".into());
                }
            }
            let sort_order = data
                .tasks
                .iter()
                .filter(|task| task.subject_id == subject_id && task.parent_id == parent_id)
                .map(|task| task.sort_order)
                .max()
                .unwrap_or(-1)
                + 1;
            let now = now_ms();
            let task = StudyTask {
                id: new_id("task"),
                subject_id: subject_id.to_string(),
                parent_id,
                title,
                note: None,
                status: TaskStatus::Todo,
                sort_order,
                created_at: now,
                updated_at: now,
                completed_at: None,
            };
            data.tasks.push(task.clone());
            Ok(task)
        })?;
        Ok(TaskResult {
            view: self.view(),
            task,
        })
    }

    pub fn update_task(
        &self,
        id: &str,
        title: String,
        note: Option<String>,
        status: TaskStatus,
    ) -> Result<AppView, String> {
        let title = normalize_task_title(title)?;
        let note = normalize_long_note(note);
        self.mutate(|data| {
            let task = data
                .tasks
                .iter_mut()
                .find(|task| task.id == id)
                .ok_or_else(|| "任务不存在。".to_string())?;
            task.title = title;
            task.note = note;
            task.status = status;
            task.updated_at = now_ms();
            task.completed_at = if status == TaskStatus::Done {
                Some(now_ms())
            } else {
                None
            };
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn delete_task(&self, id: &str) -> Result<AppView, String> {
        self.mutate(|data| {
            if !data.tasks.iter().any(|task| task.id == id) {
                return Err("任务不存在。".into());
            }
            let mut remove_ids = HashSet::new();
            remove_ids.insert(id.to_string());
            loop {
                let mut changed = false;
                for task in data.tasks.iter() {
                    if let Some(parent) = task.parent_id.as_ref() {
                        if remove_ids.contains(parent) && remove_ids.insert(task.id.clone()) {
                            changed = true;
                        }
                    }
                }
                if !changed {
                    break;
                }
            }
            data.tasks.retain(|task| !remove_ids.contains(&task.id));
            if data
                .current_task_id
                .as_ref()
                .map(|current| remove_ids.contains(current))
                .unwrap_or(false)
            {
                data.current_task_id = None;
            }
            if data
                .timer
                .task_id
                .as_ref()
                .map(|task| remove_ids.contains(task))
                .unwrap_or(false)
            {
                data.timer.task_id = None;
            }
            for session in data.sessions.iter_mut() {
                if session
                    .task_id
                    .as_ref()
                    .map(|task| remove_ids.contains(task))
                    .unwrap_or(false)
                {
                    session.task_id = None;
                }
            }
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn move_task(&self, id: &str, action: &str) -> Result<AppView, String> {
        self.mutate(|data| {
            let task = data
                .tasks
                .iter()
                .find(|task| task.id == id)
                .cloned()
                .ok_or_else(|| "任务不存在。".to_string())?;
            let siblings: Vec<StudyTask> = {
                let mut list: Vec<StudyTask> = data
                    .tasks
                    .iter()
                    .filter(|item| {
                        item.subject_id == task.subject_id && item.parent_id == task.parent_id
                    })
                    .cloned()
                    .collect();
                list.sort_by_key(|item| (item.sort_order, item.id.clone()));
                list
            };
            let index = siblings
                .iter()
                .position(|item| item.id == id)
                .ok_or_else(|| "任务不存在。".to_string())?;
            match action {
                "up" | "down" => {
                    let target = if action == "up" {
                        index.checked_sub(1)
                    } else if index + 1 < siblings.len() {
                        Some(index + 1)
                    } else {
                        None
                    };
                    let target = target.ok_or_else(|| "已经到边界了。".to_string())?;
                    let other = &siblings[target];
                    let (a, b) = (task.sort_order, other.sort_order);
                    for item in data.tasks.iter_mut() {
                        if item.id == task.id {
                            item.sort_order = b;
                        } else if item.id == other.id {
                            item.sort_order = a;
                        }
                    }
                }
                "indent" => {
                    let previous = index
                        .checked_sub(1)
                        .and_then(|index| siblings.get(index))
                        .ok_or_else(|| "上面没有同级任务，无法缩进。".to_string())?;
                    if task_depth(&data.tasks, Some(&previous.id)) >= 8 {
                        return Err("任务层级最多 8 层。".into());
                    }
                    let order = data
                        .tasks
                        .iter()
                        .filter(|item| item.parent_id.as_deref() == Some(previous.id.as_str()))
                        .map(|item| item.sort_order)
                        .max()
                        .unwrap_or(-1)
                        + 1;
                    if let Some(item) = data.tasks.iter_mut().find(|item| item.id == task.id) {
                        item.parent_id = Some(previous.id.clone());
                        item.sort_order = order;
                    }
                }
                "outdent" => {
                    let parent_id = task
                        .parent_id
                        .clone()
                        .ok_or_else(|| "已经是顶层任务了。".to_string())?;
                    let grandparent_id = data
                        .tasks
                        .iter()
                        .find(|item| item.id == parent_id)
                        .and_then(|item| item.parent_id.clone());
                    let order = data
                        .tasks
                        .iter()
                        .filter(|item| {
                            item.subject_id == task.subject_id
                                && item.parent_id == grandparent_id
                        })
                        .map(|item| item.sort_order)
                        .max()
                        .unwrap_or(-1)
                        + 1;
                    if let Some(item) = data.tasks.iter_mut().find(|item| item.id == task.id) {
                        item.parent_id = grandparent_id;
                        item.sort_order = order;
                    }
                }
                _ => return Err("未知的移动方式。".into()),
            }
            if let Some(item) = data.tasks.iter_mut().find(|item| item.id == task.id) {
                item.updated_at = now_ms();
            }
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn set_current_task(&self, id: Option<String>) -> Result<AppView, String> {
        self.mutate(|data| {
            if let Some(task_id) = id.as_deref() {
                let task = data
                    .tasks
                    .iter()
                    .find(|task| task.id == task_id)
                    .ok_or_else(|| "任务不存在。".to_string())?;
                data.current_task_id = Some(task.id.clone());
                if data.timer.status == TimerStatus::Idle {
                    data.timer.subject_id = task.subject_id.clone();
                    data.timer.task_id = Some(task.id.clone());
                }
            } else {
                data.current_task_id = None;
                if data.timer.status == TimerStatus::Idle {
                    data.timer.task_id = None;
                }
            }
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn start_task_timer(&self, id: &str) -> Result<AppView, String> {
        self.mutate(|data| {
            let task = data
                .tasks
                .iter()
                .find(|task| task.id == id)
                .cloned()
                .ok_or_else(|| "任务不存在。".to_string())?;
            if data.timer.status == TimerStatus::Running {
                return Err("计时进行中，请先结束当前专注。".into());
            }
            data.current_task_id = Some(task.id.clone());
            if let Some(item) = data.tasks.iter_mut().find(|item| item.id == id) {
                item.status = TaskStatus::Doing;
                item.completed_at = None;
                item.updated_at = now_ms();
            }
            if data.timer.status == TimerStatus::Paused
                && data.timer.task_id.as_deref() == Some(id)
            {
                data.timer.status = TimerStatus::Running;
                data.timer.started_at = Some(now_ms());
            } else {
                data.timer = StoredTimer {
                    status: TimerStatus::Running,
                    subject_id: task.subject_id.clone(),
                    task_id: Some(task.id.clone()),
                    started_at: Some(now_ms()),
                    ..StoredTimer::default()
                };
            }
            Ok(())
        })?;
        Ok(self.view())
    }

    // ---- subjects / content ----

    pub fn add_subject(&self, name: String, color: String) -> Result<AppView, String> {
        let name = normalize_subject_name(name)?;
        let color = normalize_color(color);
        self.mutate(|data| {
            if data
                .subjects
                .iter()
                .any(|subject| subject.name.eq_ignore_ascii_case(&name))
            {
                return Err("已有同名学习内容，请换一个名称。".into());
            }
            let subject = Subject {
                id: new_id("subject"),
                name,
                color,
                created_at: Some(now_ms()),
                archived_at: None,
            };
            data.subjects.push(subject);
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn update_subject(
        &self,
        id: &str,
        name: String,
        color: String,
    ) -> Result<AppView, String> {
        let name = normalize_subject_name(name)?;
        let color = normalize_color(color);
        self.mutate(|data| {
            if !data.subjects.iter().any(|subject| subject.id == id) {
                return Err("学习内容不存在。".into());
            }
            if data
                .subjects
                .iter()
                .any(|subject| subject.id != id && subject.name.eq_ignore_ascii_case(&name))
            {
                return Err("已有同名学习内容，请换一个名称。".into());
            }
            if let Some(subject) = data.subjects.iter_mut().find(|subject| subject.id == id) {
                subject.name = name;
                subject.color = color;
            }
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn set_subject_archived(&self, id: &str, archived: bool) -> Result<AppView, String> {
        self.mutate(|data| set_subject_archive(data, id, archived))?;
        Ok(self.view())
    }

    pub fn delete_subject(
        &self,
        id: &str,
        mode: &str,
        target_id: Option<String>,
    ) -> Result<AppView, String> {
        self.mutate(|data| {
            if data.subjects.iter().filter(|subject| subject.archived_at.is_none()).count() <= 1 {
                return Err("至少需要保留一个未归档的学习内容。".into());
            }
            if data.timer.status != TimerStatus::Idle && data.timer.subject_id == id {
                return Err("计时中的学习内容不能删除。".into());
            }
            if !data.subjects.iter().any(|subject| subject.id == id) {
                return Err("学习内容不存在。".into());
            }
            if mode == "reassign" {
                let target = target_id
                    .filter(|target| target != id)
                    .ok_or_else(|| "请选择要迁移到的学习内容。".to_string())?;
                if !data.subjects.iter().any(|subject| subject.id == target && subject.archived_at.is_none()) {
                    return Err("目标学习内容不存在或已归档。".into());
                }
                for session in data.sessions.iter_mut() {
                    if session.subject_id == id {
                        session.subject_id = target.clone();
                        session.updated_at = Some(now_ms());
                    }
                }
            } else {
                data.sessions.retain(|session| session.subject_id != id);
            }
            let removed_tasks: HashSet<String> = data
                .tasks
                .iter()
                .filter(|task| task.subject_id == id)
                .map(|task| task.id.clone())
                .collect();
            data.tasks.retain(|task| task.subject_id != id);
            if data
                .current_task_id
                .as_ref()
                .map(|task| removed_tasks.contains(task))
                .unwrap_or(false)
            {
                data.current_task_id = None;
            }
            if data
                .timer
                .task_id
                .as_ref()
                .map(|task| removed_tasks.contains(task))
                .unwrap_or(false)
            {
                data.timer.task_id = None;
            }
            for session in data.sessions.iter_mut() {
                if session
                    .task_id
                    .as_ref()
                    .map(|task| removed_tasks.contains(task))
                    .unwrap_or(false)
                {
                    session.task_id = None;
                }
            }
            data.subjects.retain(|subject| subject.id != id);
            if data.timer.subject_id == id {
                data.timer.subject_id = data
                    .subjects
                    .first()
                    .map(|subject| subject.id.clone())
                    .unwrap_or_default();
            }
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn complete_onboarding(
        &self,
        names: Vec<String>,
        goal_mode: GoalMode,
        daily_goal_min: i64,
        weekly_goal_min: i64,
        rest_weekdays: Vec<u8>,
    ) -> Result<AppView, String> {
        self.mutate(|data| {
            if data.meta.onboarding_done {
                return Err("首次设置已完成。".into());
            }
            let mut seen = HashSet::new();
            let mut cleaned = Vec::new();
            for name in names {
                let name = name.trim().chars().take(24).collect::<String>();
                if !name.is_empty() && seen.insert(name.to_lowercase()) {
                    cleaned.push(name);
                }
            }
            if cleaned.is_empty() {
                cleaned = default_subjects()
                    .into_iter()
                    .map(|subject| subject.name)
                    .collect();
            }
            data.subjects = cleaned
                .into_iter()
                .enumerate()
                .map(|(index, name)| Subject {
                    id: new_id("subject"),
                    name,
                    color: SUBJECT_COLORS[index % SUBJECT_COLORS.len()].into(),
                    created_at: Some(now_ms()),
                    archived_at: None,
                })
                .collect();
            data.sessions.clear();
            data.tasks.clear();
            data.current_task_id = None;
            data.settings = StudySettings {
                goal_mode,
                daily_goal_min,
                weekly_goal_min,
                rest_weekdays,
            };
            clamp_settings(&mut data.settings);
            data.timer = StoredTimer {
                status: TimerStatus::Idle,
                subject_id: data.subjects[0].id.clone(),
                task_id: None,
                ..StoredTimer::default()
            };
            data.meta.onboarding_done = true;
            Ok(())
        })?;
        Ok(self.view())
    }

    // ---- settings / data ----

    pub fn set_goal_settings(
        &self,
        goal_mode: GoalMode,
        daily_goal_min: i64,
        weekly_goal_min: i64,
        rest_weekdays: Vec<u8>,
    ) -> Result<AppView, String> {
        if !(15..=720).contains(&daily_goal_min) {
            return Err("每日目标需在 15–720 分钟之间。".into());
        }
        if !(30..=5040).contains(&weekly_goal_min) {
            return Err("每周目标需在 0.5–84 小时之间。".into());
        }
        if rest_weekdays.len() > 6 {
            return Err("每周至少需要保留一天学习日。".into());
        }
        self.mutate(|data| {
            data.settings = StudySettings {
                goal_mode,
                daily_goal_min,
                weekly_goal_min,
                rest_weekdays,
            };
            clamp_settings(&mut data.settings);
            Ok(())
        })?;
        Ok(self.view())
    }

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

    pub fn should_show_tray_hint(&self) -> bool {
        let mut data = self.inner.data.lock().unwrap_or_else(|e| e.into_inner());
        if data.meta.tray_hint_shown {
            return false;
        }
        data.meta.tray_hint_shown = true;
        if self.save_locked(&mut data).is_err() {
            data.meta.tray_hint_shown = false;
            return false;
        }
        true
    }

    pub fn maybe_notify_goal(&self) {
        let app = self
            .inner
            .app
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        let Some(app) = app else { return };
        let (target, minutes, key, should, weekly) = {
            let data = self.inner.data.lock().unwrap_or_else(|e| e.into_inner());
            let now = now_ms();
            match data.settings.goal_mode {
                GoalMode::Daily => {
                    if stats::is_rest_day(now, &data.settings.rest_weekdays) {
                        return;
                    }
                    let target = data.settings.daily_goal_min;
                    let minutes = stats::today_minutes(&data.sessions);
                    let key = stats::date_key_today();
                    let should = target > 0
                        && minutes >= target
                        && data.meta.last_goal_notified_day.as_deref() != Some(key.as_str());
                    (target, minutes, key, should, false)
                }
                GoalMode::Weekly => {
                    let target = data.settings.weekly_goal_min;
                    let minutes = stats::week_minutes(&data.sessions);
                    let key = stats::week_key(now);
                    let should = target > 0
                        && minutes >= target
                        && data.meta.last_goal_notified_day.as_deref() != Some(key.as_str());
                    (target, minutes, key, should, true)
                }
            }
        };
        if !should {
            return;
        }
        let _ = self.mutate(|data| {
            data.meta.last_goal_notified_day = Some(key.clone());
            Ok(())
        });
        let title = if weekly { "本周目标达成" } else { "今日目标达成" };
        let body = if weekly {
            format!("本周已学习 {minutes} 分钟，达到每周目标 {target} 分钟。")
        } else {
            format!("今日已学习 {minutes} 分钟，达到每日目标 {target} 分钟。")
        };
        let _ = app
            .notification()
            .builder()
            .title(title)
            .body(body)
            .show();
    }
}

