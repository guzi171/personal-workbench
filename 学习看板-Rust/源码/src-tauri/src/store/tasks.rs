use std::collections::HashSet;

use crate::model::*;

use super::data::*;
use super::timer::*;
use super::AppStore;

impl AppStore {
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

}
