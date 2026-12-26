use serde::{Deserialize, Serialize};

pub const SCHEMA_VERSION: u32 = 5;
pub const DEFAULT_GOAL_MIN: i64 = 60;
pub const DEFAULT_WEEKLY_GOAL_MIN: i64 = 600;

pub fn now_ms() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis() as i64)
        .unwrap_or(0)
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Subject {
    pub id: String,
    pub name: String,
    pub color: String,
    #[serde(default)]
    pub created_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub archived_at: Option<i64>,
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SessionSource {
    #[default]
    Timer,
    Manual,
    Device,
    Demo,
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TaskStatus {
    #[default]
    Todo,
    Doing,
    Done,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyTask {
    pub id: String,
    pub subject_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default)]
    pub status: TaskStatus,
    #[serde(default)]
    pub sort_order: i64,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<i64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveSpan {
    pub start_ts: i64,
    pub end_ts: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudySession {
    pub id: String,
    pub subject_id: String,
    pub start_ts: i64,
    pub end_ts: i64,
    pub ms: i64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub active_spans: Vec<ActiveSpan>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default)]
    pub source: SessionSource,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_seq: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_id: Option<String>,
}

fn is_false(value: &bool) -> bool {
    !*value
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyNote {
    pub id: String,
    pub content: String,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default, skip_serializing_if = "is_false")]
    pub pinned: bool,
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TimerStatus {
    #[default]
    Idle,
    Running,
    Paused,
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AutoTimerState {
    #[default]
    Off,
    Waiting,
    Tracking,
    IdlePaused,
    ManualPaused,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TimerState {
    pub status: TimerStatus,
    pub subject_id: String,
    pub task_id: Option<String>,
    pub accumulated_ms: i64,
    pub started_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub active_spans: Vec<ActiveSpan>,
}

impl Default for TimerState {
    fn default() -> Self {
        Self {
            status: TimerStatus::Idle,
            subject_id: String::new(),
            task_id: None,
            accumulated_ms: 0,
            started_at: None,
            active_spans: Vec::new(),
        }
    }
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum GoalMode {
    #[default]
    Weekly,
    Daily,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StudySettings {
    pub goal_mode: GoalMode,
    pub daily_goal_min: i64,
    pub weekly_goal_min: i64,
    pub rest_weekdays: Vec<u8>,
}

impl Default for StudySettings {
    fn default() -> Self {
        Self {
            goal_mode: GoalMode::Weekly,
            daily_goal_min: DEFAULT_GOAL_MIN,
            weekly_goal_min: DEFAULT_WEEKLY_GOAL_MIN,
            rest_weekdays: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AppMeta {
    pub onboarding_done: bool,
    pub tray_hint_shown: bool,
    pub last_goal_notified_day: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub auto_timer: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub auto_timer_manual_paused: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StoredTimer {
    pub status: TimerStatus,
    pub subject_id: String,
    pub task_id: Option<String>,
    pub accumulated_ms: i64,
    pub started_at: Option<i64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub active_spans: Vec<ActiveSpan>,
}

impl Default for StoredTimer {
    fn default() -> Self {
        Self {
            status: TimerStatus::Idle,
            subject_id: String::new(),
            task_id: None,
            accumulated_ms: 0,
            started_at: None,
            active_spans: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppData {
    pub version: u32,
    pub saved_at: i64,
    pub subjects: Vec<Subject>,
    pub sessions: Vec<StudySession>,
    #[serde(default)]
    pub tasks: Vec<StudyTask>,
    #[serde(default)]
    pub notes: Vec<StudyNote>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_task_id: Option<String>,
    pub settings: StudySettings,
    pub timer: StoredTimer,
    pub meta: AppMeta,
}

impl Default for AppData {
    fn default() -> Self {
        Self {
            version: SCHEMA_VERSION,
            saved_at: now_ms(),
            subjects: default_subjects(),
            sessions: Vec::new(),
            tasks: Vec::new(),
            notes: Vec::new(),
            current_task_id: None,
            settings: StudySettings::default(),
            timer: StoredTimer::default(),
            meta: AppMeta::default(),
        }
    }
}

pub fn default_subjects() -> Vec<Subject> {
    vec![
        Subject {
            id: "stm32".into(),
            name: "STM32".into(),
            color: "#3b82f6".into(),
            created_at: None,
            archived_at: None,
        },
        Subject {
            id: "lvgl".into(),
            name: "LVGL".into(),
            color: "#22c55e".into(),
            created_at: None,
            archived_at: None,
        },
        Subject {
            id: "freertos".into(),
            name: "FreeRTOS".into(),
            color: "#f59e0b".into(),
            created_at: None,
            archived_at: None,
        },
    ]
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppView {
    pub version: u32,
    pub saved_at: i64,
    pub subjects: Vec<Subject>,
    pub sessions: Vec<StudySession>,
    pub tasks: Vec<StudyTask>,
    pub notes: Vec<StudyNote>,
    pub current_task_id: Option<String>,
    pub settings: StudySettings,
    pub timer: TimerState,
    pub elapsed_ms: i64,
    pub auto_timer: bool,
    pub auto_timer_state: AutoTimerState,
    pub restored_timer: bool,
    pub data_dir: String,
    pub meta: AppMeta,
    pub save_error: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPayload {
    pub subjects: Vec<Subject>,
    pub sessions: Vec<StudySession>,
    #[serde(default)]
    pub settings: Option<StudySettings>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub subjects_added: usize,
    pub sessions_added: usize,
    pub sessions_skipped: usize,
    pub mode: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResponse {
    pub view: AppView,
    pub result: ImportResult,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EndTimerResult {
    pub view: AppView,
    pub saved: bool,
    pub session: Option<StudySession>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskResult {
    pub view: AppView,
    pub task: StudyTask,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IdleNotice {
    pub away_ms: i64,
    pub away_start_ts: i64,
    pub minutes: i64,
    pub subject_id: String,
    pub subject_name: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MidnightEndedNotice {
    pub duration_ms: i64,
    pub subject_id: String,
    pub subject_name: String,
    pub saved: bool,
}

pub fn clamp_settings(settings: &mut StudySettings) {
    settings.daily_goal_min = settings.daily_goal_min.clamp(15, 720);
    settings.weekly_goal_min = settings.weekly_goal_min.clamp(30, 5040);
    settings.rest_weekdays.retain(|day| *day <= 6);
    settings.rest_weekdays.sort_unstable();
    settings.rest_weekdays.dedup();
    if settings.rest_weekdays.len() > 6 {
        settings.rest_weekdays.truncate(6);
    }
}

pub fn new_id(prefix: &str) -> String {
    format!("{prefix}-{}", uuid::Uuid::new_v4().simple())
}

pub fn subject_name(subjects: &[Subject], id: &str) -> String {
    subjects
        .iter()
        .find(|subject| subject.id == id)
        .map(|subject| subject.name.clone())
        .unwrap_or_else(|| "未选择内容".into())
}
