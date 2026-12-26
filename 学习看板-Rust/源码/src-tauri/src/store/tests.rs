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
    fn resumed_timer_excludes_pause_gap_after_reloading() {
        let dir = tempfile::tempdir().unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        let boundary = stats::day_start_ms(now_ms()) + 60_000;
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

    #[test]
    fn legacy_study_data_and_snapshots_default_auto_timer_fields() {
        let mut value = serde_json::to_value(AppData::default()).unwrap();
        value.get_mut("meta").unwrap().as_object_mut().unwrap().remove("autoTimer");
        let data: AppData = serde_json::from_value(value).unwrap();
        assert!(!data.meta.auto_timer);
        assert!(!data.meta.auto_timer_manual_paused);

        let snapshot: TimerSnapshot = serde_json::from_value(serde_json::json!({
            "status": "paused", "subjectId": "stm32", "taskId": null,
            "accumulatedMs": 60000, "startedAt": null, "savedAt": 100_000,
            "activeSpans": [{ "startTs": 40000, "endTs": 100000 }]
        })).unwrap();
        assert_eq!(snapshot.status, TimerStatus::Paused);
        assert_eq!(snapshot.accumulated_ms, 60_000);
    }

    #[test]
    fn auto_timer_idle_pause_deducts_idle_and_resumes_on_new_input() {
        use crate::model::AutoTimerState;
        let dir = tempfile::tempdir().unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        let t0 = crate::idle::current_input_tick();
        let tick1 = t0.map(|value| value.wrapping_add(1)).unwrap_or(11);
        let tick2 = tick1.wrapping_add(1);
        let base = now_ms() + 10_000;

        let view = store.set_auto_timer(true).unwrap();
        assert!(view.auto_timer);
        assert_eq!(view.timer.status, TimerStatus::Idle);
        assert_eq!(view.auto_timer_state, AutoTimerState::Waiting);

        // Cooldown right after enabling prevents instant self-triggering.
        assert!(!store.tick_auto_timer(now_ms(), 0, 0, Some(tick1), 300_000, 10_000).unwrap());

        // First input after cooldown starts tracking.
        let started_tick = base + 10_000;
        assert!(store.tick_auto_timer(started_tick + 2_000, 2_000, 0, Some(tick1), 300_000, 10_000).unwrap());
        assert_eq!(store.view().auto_timer_state, AutoTimerState::Tracking);

        // 5 minutes later with no input, auto-pause cuts at last active moment.
        let idle_check_now = started_tick + 2_000 + 300_000;
        assert!(store.tick_auto_timer(idle_check_now, 300_000, 0, Some(tick1), 300_000, 10_000).unwrap());
        let paused = store.view();
        assert_eq!(paused.timer.status, TimerStatus::Paused);
        assert_eq!(paused.auto_timer_state, AutoTimerState::IdlePaused);
        assert_eq!(paused.timer.accumulated_ms, 2_000);

        // Same input tick does not immediately resume after cooldown; new input resumes from last input time.
        let resume_now = idle_check_now + 10_000;
        assert!(!store.tick_auto_timer(resume_now, 10_000, 0, Some(tick1), 300_000, 10_000).unwrap());
        assert!(store.tick_auto_timer(resume_now, 2_000, 0, Some(tick2), 300_000, 10_000).unwrap());
        let resumed = store.view();
        assert_eq!(resumed.timer.status, TimerStatus::Running);
        assert_eq!(resumed.auto_timer_state, AutoTimerState::Tracking);
        assert_eq!(resumed.timer.started_at, Some(resume_now - 2_000));
    }

    #[test]
    fn auto_timer_manual_pause_save_and_restart_survive_without_auto_overwrite() {
        use crate::model::AutoTimerState;
        let dir = tempfile::tempdir().unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        let t0 = crate::idle::current_input_tick().unwrap_or(50);
        let next_tick = t0.wrapping_add(1);
        let base = now_ms() + 20_000;

        store.set_auto_timer(true).unwrap();
        assert!(store.tick_auto_timer(base + 10_000, 500, 0, Some(next_tick), 300_000, 10_000).unwrap());

        let manual = store.pause_timer().unwrap();
        assert_eq!(manual.auto_timer_state, AutoTimerState::ManualPaused);
        assert!(!store.tick_auto_timer(base + 400_000, 350_000, 0, Some(next_tick.wrapping_add(1)), 300_000, 10_000).unwrap());

        let resumed = store.resume_timer(0).unwrap();
        assert_eq!(resumed.auto_timer_state, AutoTimerState::Tracking);

        store.mutate(|data| {
            let started = now_ms() - 120_000;
            data.timer.started_at = Some(started);
            Ok(())
        }).unwrap();
        store.save_timer_snapshot();
        let reloaded = AppStore::load(dir.path().to_path_buf());
        let view = reloaded.view();
        assert!(view.auto_timer);
        assert_eq!(view.timer.status, TimerStatus::Paused);
        assert_ne!(view.auto_timer_state, AutoTimerState::ManualPaused);

        // Saving clears active timer and puts auto mode back into standby after cooldown.
        reloaded.resume_timer(0).unwrap();
        let (_, record) = reloaded.end_timer(86_400_000, None).unwrap();
        assert!(record.is_some());
        assert_eq!(reloaded.view().timer.status, TimerStatus::Idle);
        assert_eq!(reloaded.view().auto_timer_state, AutoTimerState::Waiting);

        let off = store.set_auto_timer(false).unwrap();
        assert!(!off.auto_timer);
        assert_eq!(off.auto_timer_state, AutoTimerState::Off);
    }

    #[test]
    fn midnight_auto_end_saves_running_timer_before_local_day_start() {
        let dir = tempfile::tempdir().unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        let today_start = stats::day_start_ms(now_ms());
        let now = today_start + 60_000;
        store.mutate(|data| {
            data.timer.status = TimerStatus::Running;
            data.timer.subject_id = "stm32".into();
            data.timer.started_at = Some(today_start - 5 * 60_000);
            data.timer.active_spans.clear();
            Ok(())
        }).unwrap();

        let notice = store.auto_end_at_midnight(now, 0, None).expect("crossed midnight");
        assert!(notice.saved);
        assert_eq!(notice.duration_ms, 5 * 60_000);
        assert_eq!(notice.subject_name, "STM32");

        let view = store.view();
        assert_eq!(view.timer.status, TimerStatus::Idle);
        assert_eq!(view.timer.subject_id, "stm32");
        assert_eq!(view.sessions.len(), 1);
        let record = &view.sessions[0];
        assert_eq!(record.ms, 5 * 60_000);
        assert_eq!(record.end_ts, today_start);
        assert!(record.end_ts <= today_start);
        assert_eq!(record.start_ts, today_start - 5 * 60_000);
        assert_eq!(record.source, crate::model::SessionSource::Timer);
        assert!(valid_session_spans(record));
        assert!(store.auto_end_at_midnight(now + 2_000, 0, None).is_none());
    }

    #[test]
    fn midnight_auto_end_saves_yesterday_paused_timer() {
        let dir = tempfile::tempdir().unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        let today_start = stats::day_start_ms(now_ms());
        store.mutate(|data| {
            data.timer.status = TimerStatus::Paused;
            data.timer.subject_id = "lvgl".into();
            data.timer.accumulated_ms = 120_000;
            data.timer.started_at = None;
            data.timer.active_spans = vec![ActiveSpan {
                start_ts: today_start - 180_000,
                end_ts: today_start - 60_000,
            }];
            data.meta.auto_timer_manual_paused = true;
            Ok(())
        }).unwrap();

        let notice = store
            .auto_end_at_midnight(today_start + 30_000, 0, None)
            .expect("crossed midnight while paused");
        assert!(notice.saved);
        assert_eq!(notice.duration_ms, 120_000);

        let view = store.view();
        assert_eq!(view.timer.status, TimerStatus::Idle);
        assert_eq!(view.timer.subject_id, "lvgl");
        assert!(!view.meta.auto_timer_manual_paused);
        assert_eq!(view.sessions.len(), 1);
        assert_eq!(view.sessions[0].ms, 120_000);
        assert_eq!(view.sessions[0].end_ts, today_start - 60_000);
        assert!(view.sessions[0].end_ts <= today_start);
    }

    #[test]
    fn midnight_auto_end_deducts_overnight_idle_and_sleep() {
        let dir = tempfile::tempdir().unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        let today_start = stats::day_start_ms(now_ms());
        let now = today_start + 7 * 3_600_000;
        store.mutate(|data| {
            data.timer.status = TimerStatus::Running;
            data.timer.subject_id = "stm32".into();
            data.timer.started_at = Some(today_start - 60 * 60_000);
            data.timer.active_spans.clear();
            Ok(())
        }).unwrap();

        // Last input was at 23:50 yesterday; the rest of the night was idle/sleep.
        let away_ms = now - (today_start - 10 * 60_000);
        let notice = store
            .auto_end_at_midnight(now, away_ms, None)
            .expect("crossed midnight");
        assert!(notice.saved);
        assert_eq!(notice.duration_ms, 50 * 60_000);
        let view = store.view();
        assert_eq!(view.timer.status, TimerStatus::Idle);
        assert_eq!(view.sessions[0].ms, 50 * 60_000);
        assert_eq!(view.sessions[0].end_ts, today_start - 10 * 60_000);
        assert_eq!(stats::overlap_ms(&view.sessions[0], today_start, now), 0);
    }

    #[test]
    fn load_settles_stale_timer_snapshot_across_midnight() {
        let dir = tempfile::tempdir().unwrap();
        let store = AppStore::load(dir.path().to_path_buf());
        store.save_now();
        let today_start = stats::day_start_ms(now_ms());
        let snapshot = TimerSnapshot {
            status: TimerStatus::Paused,
            subject_id: "stm32".into(),
            task_id: None,
            accumulated_ms: 600_000,
            started_at: None,
            saved_at: now_ms() + 10_000,
            active_spans: vec![ActiveSpan {
                start_ts: today_start - 660_000,
                end_ts: today_start - 60_000,
            }],
        };
        let timer_path = dir.path().join("timer-state.json");
        fs::write(&timer_path, serde_json::to_vec(&snapshot).unwrap()).unwrap();

        let reloaded = AppStore::load(dir.path().to_path_buf());
        let view = reloaded.view();
        assert_eq!(view.timer.status, TimerStatus::Idle);
        assert!(!view.restored_timer);
        assert_eq!(view.sessions.len(), 1);
        assert_eq!(view.sessions[0].ms, 600_000);
        assert!(view.sessions[0].end_ts <= today_start);
        assert!(!timer_path.exists());
    }
