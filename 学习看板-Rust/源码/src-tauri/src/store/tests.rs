use super::*;
use super::timer::*;
use super::data::*;
    use super::{fs, now_ms, pause_at, set_subject_archive, stats, ActiveSpan, AppData, AppStore};
    use crate::model::TimerStatus;

    #[test]
    fn archive_switches_current_subject_and_restore_preserves_records() {
        let mut data = AppData::default();
        data.timer.subject_id = "stm32".into();
        let sessions = data.sessions.clone();
        set_subject_archive(&mut data, "stm32", true).unwrap();
        assert!(data.subjects.iter().find(|subject| subject.id == "stm32").unwrap().archived_at.is_some());
        assert_eq!(data.timer.subject_id, "lvgl");
        set_subject_archive(&mut data, "stm32", false).unwrap();
        assert!(data.subjects.iter().find(|subject| subject.id == "stm32").unwrap().archived_at.is_none());
        assert_eq!(data.sessions.len(), sessions.len());
    }

    #[test]
    fn notes_roundtrip_and_validation() {
        let dir = tempfile::tempdir().unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        assert!(store.add_note("   ".into()).is_err());
        let view = store.add_note("hello".into()).unwrap();
        assert_eq!(view.notes.len(), 1);
        let id = view.notes[0].id.clone();
        let view = store.update_note(&id, "updated".into()).unwrap();
        assert_eq!(view.notes[0].content, "updated");
        let view = store.delete_note(&id).unwrap();
        assert!(view.notes.is_empty());
    }

    #[test]
    fn archive_rejects_active_timer_and_last_available_subject() {
        let mut running = AppData::default();
        running.timer.status = TimerStatus::Running;
        running.timer.subject_id = "stm32".into();
        assert!(set_subject_archive(&mut running, "stm32", true).is_err());

        let mut data = AppData::default();
        set_subject_archive(&mut data, "lvgl", true).unwrap();
        set_subject_archive(&mut data, "freertos", true).unwrap();
        assert!(set_subject_archive(&mut data, "stm32", true).is_err());
    }

    #[test]
    fn switch_subject_while_running_and_split_while_paused() {
        let dir = tempfile::tempdir().unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        let view = store.start_timer().unwrap();
        assert_eq!(view.timer.status, TimerStatus::Running);
        let before = view.sessions.len();

        let view = store.switch_timer_subject("lvgl", false).unwrap();
        assert_eq!(view.timer.subject_id, "lvgl");
        assert_eq!(view.timer.status, TimerStatus::Running);
        assert_eq!(view.sessions.len(), before);

        store.pause_timer().unwrap();
        let boundary = stats::day_start_ms(now_ms());
        store.mutate(|data| {
            data.timer.active_spans = vec![ActiveSpan {
                start_ts: boundary - 120_000,
                end_ts: boundary - 60_000,
            }];
            data.timer.accumulated_ms = 60_000;
            Ok(())
        }).unwrap();
        let view = store.switch_timer_subject("stm32", true).unwrap();
        assert_eq!(view.timer.subject_id, "stm32");
        assert_eq!(view.timer.status, TimerStatus::Paused);
        assert_eq!(view.timer.accumulated_ms, 0);
        assert_eq!(view.sessions.len(), before + 1);
        let record = view.sessions.last().unwrap();
        assert_eq!((record.subject_id.as_str(), record.end_ts, record.ms), ("lvgl", boundary - 60_000, 60_000));
        assert_eq!(stats::overlap_ms(record, boundary, now_ms()), 0);

        let view = store.switch_timer_subject("freertos", false).unwrap();
        assert_eq!(view.timer.subject_id, "freertos");
        assert_eq!(view.timer.status, TimerStatus::Paused);
    }

    #[test]
    fn resumed_timer_excludes_overnight_pause_after_reloading() {
        let dir = tempfile::tempdir().unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        let boundary = stats::day_start_ms(now_ms() - 86_400_000);
        store.mutate(|data| {
            let timer = &mut data.timer;
            timer.status = TimerStatus::Running;
            timer.started_at = Some(boundary - 60_000);
            pause_at(timer, boundary - 30_000);
            timer.status = TimerStatus::Running;
            timer.started_at = Some(boundary + 30_000);
            pause_at(timer, boundary + 50_000);
            Ok(())
        }).unwrap();
        let reloaded = AppStore::load(dir.path().to_path_buf());
        let (_, record) = reloaded.end_timer(50_000, None).unwrap();
        let record = record.unwrap();
        assert_eq!(record.ms, 50_000);
        assert_eq!(stats::overlap_ms(&record, boundary - 60_000, boundary), 30_000);
        assert_eq!(stats::overlap_ms(&record, boundary, boundary + 60_000), 20_000);
        assert_eq!(stats::overlap_ms(&record, boundary - 30_000, boundary + 30_000), 0);
    }

    #[test]
    fn failed_disk_write_keeps_the_timer_and_allows_one_retry() {
        let dir = tempfile::tempdir().unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        let saved_at = now_ms();
        store.mutate(|data| {
            data.timer.status = TimerStatus::Paused;
            data.timer.accumulated_ms = 60_000;
            data.timer.active_spans = vec![ActiveSpan { start_ts: saved_at - 60_000, end_ts: saved_at }];
            Ok(())
        }).unwrap();
        let path = dir.path().join("study-data.json");
        let saved = dir.path().join("original.json");
        fs::rename(&path, &saved).unwrap();
        fs::create_dir(&path).unwrap();
        assert!(store.end_timer(60_000, Some("保留备注".into())).is_err());
        let view = store.view();
        assert!(view.save_error.is_some());
        assert_eq!(view.timer.status, TimerStatus::Paused);
        assert!(view.sessions.is_empty());
        fs::remove_dir(&path).unwrap();
        fs::rename(&saved, &path).unwrap();
        let (view, session) = store.end_timer(60_000, Some("保留备注".into())).unwrap();
        assert_eq!(session.unwrap().note.as_deref(), Some("保留备注"));
        assert_eq!(view.sessions.len(), 1);
        assert!(view.save_error.is_none());
    }

    #[test]
    fn idle_deduction_and_resume_commit_together_and_retry_only_once() {
        let dir = tempfile::tempdir().unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        let stopped_at = now_ms();
        store.mutate(|data| {
            data.timer.status = TimerStatus::Paused;
            data.timer.accumulated_ms = 120_000;
            data.timer.active_spans = vec![ActiveSpan { start_ts: stopped_at - 120_000, end_ts: stopped_at }];
            Ok(())
        }).unwrap();
        let path = dir.path().join("study-data.json");
        let saved = dir.path().join("original.json");
        fs::rename(&path, &saved).unwrap();
        fs::create_dir(&path).unwrap();
        assert!(store.resume_timer(60_000).is_err());
        assert_eq!(store.view().timer.status, TimerStatus::Paused);
        assert_eq!(store.view().timer.accumulated_ms, 120_000);
        fs::remove_dir(&path).unwrap();
        fs::rename(&saved, &path).unwrap();
        let view = store.resume_timer(60_000).unwrap();
        assert_eq!(view.timer.status, TimerStatus::Running);
        assert_eq!(view.timer.accumulated_ms, 60_000);
        assert!(store.resume_timer(60_000).is_err());
        assert_eq!(store.view().timer.accumulated_ms, 60_000);
    }

    #[test]
    fn backup_restores_learning_data_and_retains_previous_checkpoint() {
        let dir = tempfile::tempdir().unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        let backup = dir.path().join("export.json");
        store.add_note("被备份的笔记".into()).unwrap();
        store.mutate(|data| {
            data.tasks.push(serde_json::from_value(serde_json::json!({
                "id": "task-one", "title": "被备份的任务", "subjectId": "stm32",
            })).unwrap());
            data.current_task_id = Some("task-one".into());
            data.settings.weekly_goal_min = 350;
            Ok(())
        }).unwrap();
        let now = now_ms();
        store.add_manual_session("stm32", now - 100_000, now - 10_000, None).unwrap();
        store.export_to_path("json", backup.to_str().unwrap()).unwrap();
        store.clear_data("all").unwrap();
        store.add_note("覆盖前的笔记".into()).unwrap();
        let view = store.restore_backup(&backup).unwrap();
        assert_eq!(view.notes[0].content, "被备份的笔记");
        assert_eq!(view.tasks[0].title, "被备份的任务");
        assert_eq!(view.current_task_id.as_deref(), Some("task-one"));
        assert_eq!(view.settings.weekly_goal_min, 350);
        assert_eq!(view.sessions.len(), 1);
        let checkpoint = fs::read_dir(dir.path().join("backups")).unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|path| path.file_name().unwrap().to_string_lossy().starts_with("study-before-restore"))
            .unwrap();
        let previous = store.restore_backup(&checkpoint).unwrap();
        assert_eq!(previous.notes[0].content, "覆盖前的笔记");
    }

    #[test]
    fn damaged_learning_file_recovers_from_valid_backup_without_losing_original() {
        let dir = tempfile::tempdir().unwrap();
        let primary = dir.path().join("study-data.json");
        let backup = primary.with_extension("json.bak");
        let store = AppStore::load(dir.path().to_path_buf());
        store.add_note("可恢复的笔记".into()).unwrap();
        let original = fs::read(&primary).unwrap();
        fs::write(&backup, &original).unwrap();
        fs::write(&primary, b"{broken").unwrap();

        let restored = AppStore::load(dir.path().to_path_buf());
        assert_eq!(restored.view().notes[0].content, "可恢复的笔记");
        assert!(restored.view().save_error.is_none());
        assert_eq!(fs::read(backup).unwrap(), original);
        let corrupt = fs::read_dir(dir.path()).unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|path| path.file_name().unwrap().to_string_lossy().starts_with("study-data.corrupt-"))
            .unwrap();
        assert_eq!(fs::read(corrupt).unwrap(), b"{broken");
    }

    #[test]
    fn unavailable_learning_data_blocks_writes_and_incompatible_versions_are_preserved() {
        let dir = tempfile::tempdir().unwrap();
        let primary = dir.path().join("study-data.json");
        let backup = primary.with_extension("json.bak");
        fs::write(&primary, b"{}").unwrap();
        fs::write(&backup, b"{bad backup").unwrap();

        let store = AppStore::load(dir.path().to_path_buf());
        assert!(store.view().save_error.is_some());
        assert!(store.add_note("不能覆盖".into()).is_err());
        assert!(store.retry_save().save_error.is_some());
        assert_eq!(fs::read(&primary).unwrap(), b"{}");
        assert_eq!(fs::read(&backup).unwrap(), b"{bad backup");

        let valid = serde_json::to_vec(&AppData::default()).unwrap();
        let higher = format!("{{\"version\":{}}}", super::SCHEMA_VERSION + 1);
        fs::write(&backup, &valid).unwrap();
        fs::write(&primary, &higher).unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        assert!(store.view().save_error.unwrap().contains("高于当前程序"));
        assert_eq!(fs::read_to_string(primary).unwrap(), higher);
        assert_eq!(fs::read(backup).unwrap(), valid);
    }
