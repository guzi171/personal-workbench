use crate::model::*;

use super::data::*;
use super::timer::*;
use super::AppStore;

impl AppStore {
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

}
