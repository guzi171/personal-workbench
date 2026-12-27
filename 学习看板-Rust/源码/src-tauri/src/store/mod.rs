use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, RwLock};

use chrono::Local;
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;
use tempfile::NamedTempFile;

use crate::model::*;
use crate::stats;

mod data;
mod sessions;
mod subjects;
mod tasks;
mod timer;
mod transfer;
#[cfg(test)]
mod tests;

use data::*;
#[cfg(test)]
use subjects::set_subject_archive;
use timer::*;
pub(crate) use timer::write_atomic;

const SUBJECT_COLORS: [&str; 8] = [
    "#3b82f6", "#22c55e", "#f59e0b", "#14b8a6", "#ec4899", "#8b5cf6", "#f97316",
    "#64748b",
];

#[derive(Clone, Debug)]
pub struct TraySnapshot {
    pub status: TimerStatus,
    pub auto_timer: bool,
    pub auto_timer_state: AutoTimerState,
    pub elapsed_ms: i64,
    pub has_subjects: bool,
}

#[derive(Clone)]
pub struct AppStore {
    inner: Arc<StoreInner>,
}

#[derive(Default)]
struct AutoTimerRuntime {
    cooldown_until_ms: i64,
    last_pause_input_tick: Option<u32>,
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
    auto_runtime: Mutex<AutoTimerRuntime>,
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
        if load_error.is_none() && crossed_midnight(&data.timer, stats::day_start_ms(now_ms())) {
            let now = now_ms();
            if settle_midnight_timer(&mut data, now, 0, crate::idle::IDLE_THRESHOLD_MS).is_some() {
                restored_timer = false;
                needs_save = true;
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
                auto_runtime: Mutex::new(AutoTimerRuntime {
                    cooldown_until_ms: now_ms() + 1_500,
                    last_pause_input_tick: crate::idle::current_input_tick(),
                }),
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

    pub fn timer_status(&self) -> TimerStatus {
        self.inner.data.lock().unwrap_or_else(|e| e.into_inner()).timer.status
    }

    pub fn timer_running(&self) -> bool {
        self.timer_status() == TimerStatus::Running
    }

    pub fn auto_timer_enabled(&self) -> bool {
        self.inner.data.lock().unwrap_or_else(|e| e.into_inner()).meta.auto_timer
    }

    pub fn tray_snapshot(&self) -> TraySnapshot {
        let data = self.inner.data.lock().unwrap_or_else(|e| e.into_inner());
        TraySnapshot {
            status: data.timer.status,
            auto_timer: data.meta.auto_timer,
            auto_timer_state: self.compute_auto_timer_state(&data),
            elapsed_ms: timer_elapsed(&data.timer, now_ms()),
            has_subjects: !data.subjects.is_empty(),
        }
    }

    fn compute_auto_timer_state(&self, data: &AppData) -> AutoTimerState {
        if !data.meta.auto_timer {
            return AutoTimerState::Off;
        }
        match data.timer.status {
            TimerStatus::Running => AutoTimerState::Tracking,
            TimerStatus::Paused => {
                if data.meta.auto_timer_manual_paused {
                    AutoTimerState::ManualPaused
                } else {
                    AutoTimerState::IdlePaused
                }
            }
            TimerStatus::Idle => {
                if data.meta.auto_timer_manual_paused {
                    AutoTimerState::ManualPaused
                } else {
                    AutoTimerState::Waiting
                }
            }
        }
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
                active_spans: data.timer.active_spans.clone(),
            },
            elapsed_ms: elapsed,
            auto_timer: data.meta.auto_timer,
            auto_timer_state: self.compute_auto_timer_state(data),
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
        match result {
            Ok(()) => {
                if self.inner.load_error.is_none() {
                    let is_snapshot_error = self
                        .inner
                        .save_error
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .as_deref()
                        .is_some_and(|message| message.contains("计时快照"));
                    if is_snapshot_error {
                        self.set_save_error(None);
                    }
                }
            }
            Err(error) => {
                crate::logging::write("WARN", "store.timer_snapshot", &error);
                self.set_save_error(Some(error));
            }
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

    fn begin_timer_run(data: &mut AppData, now: i64) {
        if data.subjects.is_empty() {
            return;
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
                item.updated_at = now;
            }
        } else {
            task_id = None;
        }
        if data.timer.status == TimerStatus::Paused {
            data.timer.status = TimerStatus::Running;
            data.timer.started_at = Some(now);
            data.timer.subject_id = subject_id;
        } else {
            data.timer = StoredTimer {
                status: TimerStatus::Running,
                subject_id,
                task_id,
                started_at: Some(now),
                ..StoredTimer::default()
            };
        }
    }

    fn start_or_toggle_timer(&self, toggle: bool) -> Result<AppView, String> {
        self.mutate(|data| {
            if data.subjects.is_empty() {
                return Ok(());
            }
            if data.timer.status == TimerStatus::Running {
                if toggle {
                    pause_at(&mut data.timer, now_ms());
                    data.meta.auto_timer_manual_paused = true;
                }
                return Ok(());
            }
            Self::begin_timer_run(data, now_ms());
            data.meta.auto_timer_manual_paused = false;
            let mut runtime = self.inner.auto_runtime.lock().unwrap_or_else(|e| e.into_inner());
            runtime.cooldown_until_ms = 0;
            runtime.last_pause_input_tick = None;
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn pause_timer(&self) -> Result<AppView, String> {
        self.mutate(|data| {
            if data.meta.auto_timer {
                data.meta.auto_timer_manual_paused = true;
            }
            if data.timer.status != TimerStatus::Running {
                return Ok(());
            }
            pause_at(&mut data.timer, now_ms());
            data.meta.auto_timer_manual_paused = true;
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
            data.meta.auto_timer_manual_paused = false;
            let mut runtime = self.inner.auto_runtime.lock().unwrap_or_else(|e| e.into_inner());
            runtime.cooldown_until_ms = 0;
            runtime.last_pause_input_tick = None;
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
            data.meta.auto_timer_manual_paused = false;
            let mut runtime = self.inner.auto_runtime.lock().unwrap_or_else(|e| e.into_inner());
            runtime.cooldown_until_ms = now_ms() + 5_000;
            runtime.last_pause_input_tick = crate::idle::current_input_tick();
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn set_auto_timer(&self, enabled: bool) -> Result<AppView, String> {
        self.mutate(|data| {
            data.meta.auto_timer = enabled;
            data.meta.auto_timer_manual_paused = false;
            if enabled && data.timer.status != TimerStatus::Running {
                let now = now_ms();
                let mut runtime = self.inner.auto_runtime.lock().unwrap_or_else(|e| e.into_inner());
                runtime.cooldown_until_ms = now + 3_000;
                runtime.last_pause_input_tick = crate::idle::current_input_tick();
            } else {
                let mut runtime = self.inner.auto_runtime.lock().unwrap_or_else(|e| e.into_inner());
                runtime.cooldown_until_ms = 0;
                runtime.last_pause_input_tick = None;
            }
            Ok(())
        })?;
        Ok(self.view())
    }

    pub fn tick_auto_timer(
        &self,
        now: i64,
        idle_ms: i64,
        suspend_gap: i64,
        input_tick: Option<u32>,
        idle_threshold_ms: i64,
        active_window_ms: i64,
    ) -> Result<bool, String> {
        let (auto_enabled, status, has_subjects) = {
            let data = self.inner.data.lock().unwrap_or_else(|e| e.into_inner());
            (data.meta.auto_timer, data.timer.status, !data.subjects.is_empty())
        };
        if !auto_enabled || !has_subjects {
            return Ok(false);
        }
        let away = idle_ms.max(suspend_gap);
        if status == TimerStatus::Running {
            if away < idle_threshold_ms {
                return Ok(false);
            }
            return self.mutate(|data| {
                if !data.meta.auto_timer
                    || data.meta.auto_timer_manual_paused
                    || data.timer.status != TimerStatus::Running
                {
                    return Ok(false);
                }
                let started_at = data.timer.started_at.unwrap_or(now);
                let active_end = (now - away).max(started_at);
                pause_at(&mut data.timer, active_end);
                if data.timer.accumulated_ms < 1_000 {
                    data.timer = StoredTimer {
                        subject_id: valid_subject_id(data, &data.timer.subject_id),
                        ..StoredTimer::default()
                    };
                }
                let mut runtime = self.inner.auto_runtime.lock().unwrap_or_else(|e| e.into_inner());
                runtime.last_pause_input_tick = input_tick;
                runtime.cooldown_until_ms = now + 3_000;
                Ok(true)
            });
        }

        let manual_paused = self
            .inner
            .data
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .meta
            .auto_timer_manual_paused;
        let can_start = {
            let runtime = self.inner.auto_runtime.lock().unwrap_or_else(|e| e.into_inner());
            if manual_paused || now < runtime.cooldown_until_ms {
                false
            } else {
                match (runtime.last_pause_input_tick, input_tick) {
                    (Some(prev), Some(curr)) => {
                        curr != prev && idle_ms < active_window_ms && suspend_gap == 0
                    }
                    _ => idle_ms < active_window_ms && idle_ms < 4_000 && suspend_gap == 0,
                }
            }
        };
        if !can_start {
            return Ok(false);
        }

        self.mutate(|data| {
            if !data.meta.auto_timer
                || data.meta.auto_timer_manual_paused
                || data.subjects.is_empty()
                || data.timer.status == TimerStatus::Running
            {
                return Ok(false);
            }
            let mut runtime = self.inner.auto_runtime.lock().unwrap_or_else(|e| e.into_inner());
            if now < runtime.cooldown_until_ms {
                return Ok(false);
            }
            let last_end = data.timer.active_spans.last().map(|span| span.end_ts).unwrap_or(0);
            let start_at = (now - idle_ms.max(0)).max(last_end).max(0).min(now);
            Self::begin_timer_run(data, start_at);
            runtime.cooldown_until_ms = 0;
            runtime.last_pause_input_tick = None;
            Ok(true)
        })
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
            data.meta.auto_timer_manual_paused = false;
            let mut runtime = self.inner.auto_runtime.lock().unwrap_or_else(|e| e.into_inner());
            runtime.cooldown_until_ms = now_ms() + 5_000;
            runtime.last_pause_input_tick = crate::idle::current_input_tick();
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

    pub fn auto_end_at_midnight(
        &self,
        now: i64,
        away_ms: i64,
        input_tick: Option<u32>,
    ) -> Option<MidnightEndedNotice> {
        {
            let data = self.inner.data.lock().unwrap_or_else(|e| e.into_inner());
            if !crossed_midnight(&data.timer, stats::day_start_ms(now)) {
                return None;
            }
        }
        let notice = self
            .mutate(|data| {
                let Some(notice) = settle_midnight_timer(
                    data,
                    now,
                    away_ms,
                    crate::idle::IDLE_THRESHOLD_MS,
                ) else {
                    return Ok(None);
                };
                if data.meta.auto_timer {
                    let mut runtime = self
                        .inner
                        .auto_runtime
                        .lock()
                        .unwrap_or_else(|e| e.into_inner());
                    runtime.cooldown_until_ms = now + 3_000;
                    runtime.last_pause_input_tick = input_tick;
                }
                Ok(Some(notice))
            })
            .ok()
            .flatten();
        if notice.as_ref().is_some_and(|notice| notice.saved) {
            self.maybe_notify_goal();
        }
        notice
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
