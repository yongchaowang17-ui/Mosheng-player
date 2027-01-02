#[cfg(target_os = "android")]
pub mod android_jni;
pub mod cache;
mod decode;
mod direct;
mod hls;
mod output;
mod state;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;

pub use state::NativeAudioPlayer;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueItem {
    pub id: String,
    pub title: String,
    pub artist: String,
    #[serde(default)]
    pub album: String,
    #[serde(default)]
    pub artwork_url: String,
    #[serde(default)]
    pub duration_ms: u64,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub cache_key: Option<String>,
}

pub const EQ_FREQUENCIES: [f32; 10] = [
    31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AudioSource {
    Url {
        url: String,
        #[serde(default)]
        headers: HashMap<String, String>,
        #[serde(default)]
        cache_key: Option<String>,
    },
    Hls {
        url: String,
        #[serde(default)]
        headers: HashMap<String, String>,
    },
    Path {
        path: String,
    },
    Bytes {
        data: Vec<u8>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlayerStatus {
    Idle,
    Loading,
    Paused,
    Playing,
    Buffering,
    Ended,
    Error,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
#[serde(rename_all_fields = "camelCase")]
pub enum PlayerEvent {
    Status {
        status: PlayerStatus,
        error: Option<String>,
    },
    Position {
        current_ms: u64,
        duration_ms: Option<u64>,
        buffered_ms: u64,
    },
    Ended,
    TrackChanged {
        track_id: String,
        index: usize,
        title: String,
        artist: String,
        album: String,
        artwork_url: String,
        duration_ms: u64,
    },
    Error {
        message: String,
        retryable: bool,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerSnapshot {
    pub status: PlayerStatus,
    pub current_ms: u64,
    pub duration_ms: Option<u64>,
    pub buffered_ms: u64,
    pub volume: f32,
    pub playback_rate: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectSettings {
    pub eq: Vec<f32>,
    pub bass: f32,
    pub width: f32,
    pub loudness: bool,
    pub reverb: f32,
    #[serde(default = "default_reverb_mode")]
    pub reverb_mode: String,
    #[serde(default = "default_input_gain")]
    pub input_gain: f32,
    #[serde(default = "default_pitch")]
    pub pitch: f32,
    #[serde(default)]
    pub surround_enabled: bool,
    #[serde(default = "default_surround_speed")]
    pub surround_speed: f32,
    #[serde(default = "default_surround_radius")]
    pub surround_radius: f32,
    pub bypass: bool,
}

fn default_reverb_mode() -> String {
    "none".to_string()
}

fn default_input_gain() -> f32 {
    1.0
}

fn default_pitch() -> f32 {
    1.0
}

fn default_surround_speed() -> f32 {
    50.0
}

fn default_surround_radius() -> f32 {
    5.0
}

impl Default for EffectSettings {
    fn default() -> Self {
        Self {
            eq: vec![0.0; 10],
            bass: 0.0,
            width: 0.0,
            loudness: true,
            reverb: 0.0,
            reverb_mode: default_reverb_mode(),
            input_gain: default_input_gain(),
            pitch: default_pitch(),
            surround_enabled: false,
            surround_speed: default_surround_speed(),
            surround_radius: default_surround_radius(),
            bypass: false,
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum PlayerError {
    #[error("invalid audio source: {0}")]
    InvalidSource(String),
    #[error("audio request failed: {0}")]
    Request(String),
    #[error("audio decode failed: {0}")]
    Decode(String),
    #[error("audio output failed: {0}")]
    Output(String),
    #[error("audio playback failed: {0}")]
    Playback(String),
    #[error("audio playback stopped")]
    Stopped,
}

impl PlayerError {
    pub fn retryable(&self) -> bool {
        matches!(self, Self::Request(_) | Self::Playback(_))
    }
}

pub trait AudioPlayer: Send + Sync {
    fn set_cache_dir(&self, dir: PathBuf);
    fn set_queue(&self, items: Vec<QueueItem>, current_index: usize, play_mode: String);
    fn update_queue_item_url(&self, track_id: String, url: String, cache_key: Option<String>);
    #[allow(dead_code)]
    fn set_native_track_observer(&self, observer: Arc<dyn Fn(&QueueItem, bool) + Send + Sync>);
    #[allow(dead_code)]
    fn play_next(&self, from_ended: bool) -> Result<Option<QueueItem>, PlayerError>;
    #[allow(dead_code)]
    fn play_prev(&self) -> Result<Option<QueueItem>, PlayerError>;
    fn load(&self, source: AudioSource, auto_play: bool) -> Result<(), PlayerError>;
    fn play(&self) -> Result<(), PlayerError>;
    fn pause(&self) -> Result<(), PlayerError>;
    fn seek(&self, position_ms: u64) -> Result<(), PlayerError>;
    fn stop(&self) -> Result<(), PlayerError>;
    fn set_volume(&self, volume: f32) -> Result<(), PlayerError>;
    fn set_playback_rate(&self, rate: f32) -> Result<(), PlayerError>;
    fn apply_effects(&self, effects: EffectSettings) -> Result<(), PlayerError>;
    fn snapshot(&self) -> Result<PlayerSnapshot, PlayerError>;
    fn subscribe(&self) -> broadcast::Receiver<PlayerEvent>;
}

pub fn create_player() -> Result<Arc<dyn AudioPlayer>, PlayerError> {
    Ok(Arc::new(NativeAudioPlayer::new()?))
}
