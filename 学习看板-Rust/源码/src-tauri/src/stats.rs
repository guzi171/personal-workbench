use chrono::{Datelike, Duration, Local, NaiveDate, TimeZone};
use crate::model::{now_ms, StudySession};

pub fn day_start_ms(ts: i64) -> i64 {
    let date = Local
        .timestamp_millis_opt(ts)
        .single()
        .unwrap_or_else(Local::now)
        .date_naive();
    local_midnight(date)
}

fn local_midnight(date: NaiveDate) -> i64 {
    date.and_hms_opt(0, 0, 0)
        .and_then(|value| value.and_local_timezone(Local).single())
        .map(|value| value.timestamp_millis())
        .unwrap_or_else(|| date.and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp_millis())
}

fn next_day_start_ms(ts: i64) -> i64 {
    let start = day_start_ms(ts);
    let date = Local
        .timestamp_millis_opt(start)
        .single()
        .map(|value| value.date_naive())
        .unwrap_or_else(|| Local::now().date_naive());
    local_midnight(date + Duration::days(1))
}

pub fn date_key(ts: i64) -> String {
    Local
        .timestamp_millis_opt(ts)
        .single()
        .unwrap_or_else(Local::now)
        .format("%Y-%m-%d")
        .to_string()
}

pub fn date_key_today() -> String {
    date_key(now_ms())
}

/// Allocates a session's active milliseconds to the requested time window
/// proportionally to the overlap between the session range and the window.
pub fn overlap_ms(session: &StudySession, start: i64, end: i64) -> i64 {
    if !session.active_spans.is_empty() {
        return session.active_spans.iter()
            .map(|span| (span.end_ts.min(end) - span.start_ts.max(start)).max(0))
            .sum();
    }
    let from = session.start_ts.max(start);
    let to = session.end_ts.min(end);
    if to <= from {
        return 0;
    }
    if session.end_ts <= session.start_ts {
        return 0;
    }
    let ratio = (to - from) as f64 / (session.end_ts - session.start_ts) as f64;
    ((session.ms as f64) * ratio).round() as i64
}

pub fn sum_range(sessions: &[StudySession], start: i64, end: i64) -> i64 {
    sessions
        .iter()
        .map(|session| overlap_ms(session, start, end))
        .sum()
}

pub fn today_minutes(sessions: &[StudySession]) -> i64 {
    let now = now_ms();
    sum_range(sessions, day_start_ms(now), next_day_start_ms(now)) / 60_000
}

pub fn week_start_ms(ts: i64) -> i64 {
    let start = day_start_ms(ts);
    let date = Local
        .timestamp_millis_opt(start)
        .single()
        .unwrap_or_else(Local::now)
        .date_naive();
    let offset = date.weekday().num_days_from_monday() as i64;
    local_midnight(date - Duration::days(offset))
}

pub fn week_minutes(sessions: &[StudySession]) -> i64 {
    let now = now_ms();
    sum_range(sessions, week_start_ms(now), next_day_start_ms(now)) / 60_000
}

pub fn week_key(ts: i64) -> String {
    let iso = Local
        .timestamp_millis_opt(ts)
        .single()
        .unwrap_or_else(Local::now)
        .iso_week();
    format!("{}-W{:02}", iso.year(), iso.week())
}

pub fn is_rest_day(ts: i64, rest_weekdays: &[u8]) -> bool {
    let day = Local
        .timestamp_millis_opt(ts)
        .single()
        .unwrap_or_else(Local::now)
        .weekday()
        .num_days_from_sunday() as u8;
    rest_weekdays.contains(&day)
}
