use std::collections::HashSet;

use crate::model::*;

use super::data::*;
use super::{AppStore, SUBJECT_COLORS};

pub(super) fn set_subject_archive(data: &mut AppData, id: &str, archived: bool) -> Result<(), String> {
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

}
