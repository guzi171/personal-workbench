use std::path::Path;

use serde::{Deserialize, Serialize};

use super::*;

pub(super) fn export_bundle(data: &AppData) -> Result<String, String> {
    let mut snapshot = data.clone();
    let now = now_ms();
    if snapshot.timer.status == TimerStatus::Running {
        pause_at(&mut snapshot.timer, now);
    }
    snapshot.saved_at = now;
    let mut bundle = serde_json::to_value(snapshot).map_err(|error| format!("导出失败：{error}"))?;
    bundle["app"] = serde_json::json!("study-board");
    bundle["exportedAt"] = serde_json::json!(Local::now().to_rfc3339());
    serde_json::to_string_pretty(&bundle).map_err(|error| format!("导出失败：{error}"))
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct TimerSnapshot {
    pub(super) status: TimerStatus,
    pub(super) subject_id: String,
    pub(super) task_id: Option<String>,
    pub(super) accumulated_ms: i64,
    pub(super) started_at: Option<i64>,
    pub(super) saved_at: i64,
    #[serde(default)]
    pub(super) active_spans: Vec<ActiveSpan>,
}

pub(crate) fn write_atomic(path: &Path, body: &[u8]) -> std::io::Result<()> {
    let dir = path.parent().filter(|parent| !parent.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let mut temp = NamedTempFile::new_in(dir)?;
    temp.write_all(body)?;
    temp.as_file().sync_all()?;
    temp.persist(path).map_err(|error| error.error)?;
    Ok(())
}

pub(super) fn read_timer_snapshot(path: &Path) -> Option<TimerSnapshot> {
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

pub(super) fn timer_elapsed(timer: &StoredTimer, now: i64) -> i64 {
    if timer.status == TimerStatus::Running {
        timer.accumulated_ms
            + timer
                .started_at
                .map(|started| (now - started).max(0))
                .unwrap_or(0)
    } else {
        timer.accumulated_ms.max(0)
    }
}

pub(super) fn span_total(spans: &[ActiveSpan]) -> i64 {
    spans.iter().fold(0i64, |total, span| {
        total.saturating_add(span.end_ts.saturating_sub(span.start_ts).max(0))
    })
}

pub(super) fn valid_spans(spans: &[ActiveSpan], duration: i64) -> bool {
    spans.iter().all(|span| span.start_ts > 0 && span.start_ts < span.end_ts)
        && spans.windows(2).all(|pair| pair[0].end_ts <= pair[1].start_ts)
        && span_total(spans) == duration
}

pub(super) fn valid_session_spans(session: &StudySession) -> bool {
    valid_spans(&session.active_spans, session.ms)
        && session.active_spans.first().is_some_and(|span| span.start_ts == session.start_ts)
        && session.active_spans.last().is_some_and(|span| span.end_ts == session.end_ts)
}

pub(super) fn anchor_legacy_timer(timer: &mut StoredTimer, saved_at: i64) {
    if !valid_spans(&timer.active_spans, timer.accumulated_ms) {
        timer.active_spans.clear();
        if timer.accumulated_ms > 0 && saved_at > timer.accumulated_ms {
            timer.active_spans.push(ActiveSpan {
                start_ts: saved_at - timer.accumulated_ms,
                end_ts: saved_at,
            });
        }
    }
}

pub(super) fn timer_spans(timer: &StoredTimer, now: i64) -> Vec<ActiveSpan> {
    let mut spans = timer.active_spans.clone();
    if timer.status == TimerStatus::Running {
        if let Some(start) = timer.started_at {
            let start_ts = spans.last().map_or(start, |span| span.end_ts.max(start));
            if start_ts < now {
                spans.push(ActiveSpan { start_ts, end_ts: now });
            }
        }
    }
    spans
}

pub(super) fn pause_at(timer: &mut StoredTimer, now: i64) {
    timer.active_spans = timer_spans(timer, now);
    timer.accumulated_ms = span_total(&timer.active_spans);
    timer.status = TimerStatus::Paused;
    timer.started_at = None;
}

pub(super) fn trim_spans(spans: Vec<ActiveSpan>, mut remaining: i64) -> Vec<ActiveSpan> {
    spans.into_iter()
        .scan((), |_, mut span| {
            if remaining <= 0 {
                return None;
            }
            let duration = (span.end_ts - span.start_ts).min(remaining);
            span.end_ts = span.start_ts + duration;
            remaining -= duration;
            Some(span)
        })
        .collect()
}

pub(super) fn timer_session(
    timer: &StoredTimer,
    subject_id: String,
    now: i64,
    requested_ms: i64,
    note: Option<String>,
) -> Option<StudySession> {
    let active_spans = trim_spans(timer_spans(timer, now), requested_ms.min(86_400_000));
    let ms = span_total(&active_spans);
    if ms < 1000 {
        return None;
    }
    Some(StudySession {
        id: new_id("session-timer"),
        subject_id,
        start_ts: active_spans.first()?.start_ts,
        end_ts: active_spans.last()?.end_ts,
        ms,
        active_spans,
        note: normalize_note(note),
        source: SessionSource::Timer,
        created_at: Some(now),
        updated_at: None,
        client_id: None,
        client_seq: None,
        task_id: timer.task_id.clone(),
    })
}

pub(super) fn crossed_midnight(timer: &StoredTimer, today_start: i64) -> bool {
    if timer.status == TimerStatus::Idle {
        return false;
    }
    timer
        .active_spans
        .first()
        .map(|span| span.start_ts)
        .or(timer.started_at)
        .is_some_and(|start| start < today_start)
}

pub(super) fn settle_midnight_timer(
    data: &mut AppData,
    now: i64,
    away_ms: i64,
    idle_threshold_ms: i64,
) -> Option<MidnightEndedNotice> {
    let today_start = stats::day_start_ms(now);
    if !crossed_midnight(&data.timer, today_start) {
        return None;
    }

    let effective_end = if data.timer.status == TimerStatus::Running {
        let started_at = data.timer.started_at.unwrap_or(now);
        if away_ms >= idle_threshold_ms {
            (now - away_ms).max(started_at)
        } else {
            now
        }
    } else {
        now
    };

    let active_spans: Vec<ActiveSpan> = timer_spans(&data.timer, effective_end)
        .into_iter()
        .filter(|span| span.start_ts < today_start)
        .map(|span| ActiveSpan {
            start_ts: span.start_ts,
            end_ts: span.end_ts.min(today_start),
        })
        .filter(|span| span.start_ts > 0 && span.start_ts < span.end_ts)
        .collect();
    let ms = span_total(&active_spans);
    let subject_id = valid_subject_id(data, &data.timer.subject_id);
    let has_subject = !subject_id.is_empty()
        && data.subjects.iter().any(|subject| subject.id == subject_id);

    let mut saved = false;
    if ms >= 1_000 && has_subject && !active_spans.is_empty() {
        let session = StudySession {
            id: new_id("session-timer"),
            subject_id: subject_id.clone(),
            start_ts: active_spans[0].start_ts,
            end_ts: active_spans.last().map(|span| span.end_ts).unwrap_or(today_start),
            ms,
            active_spans,
            note: None,
            source: SessionSource::Timer,
            created_at: Some(now),
            updated_at: None,
            client_id: None,
            client_seq: None,
            task_id: data.timer.task_id.clone(),
        };
        data.sessions.push(session);
        saved = true;
    }

    let subject_name = subject_name(&data.subjects, &subject_id);
    data.timer = StoredTimer {
        subject_id: subject_id.clone(),
        ..StoredTimer::default()
    };
    data.meta.auto_timer_manual_paused = false;

    Some(MidnightEndedNotice {
        duration_ms: if saved { ms } else { 0 },
        subject_id,
        subject_name,
        saved,
    })
}

