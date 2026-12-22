use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use reqwest::Client;
use tokio::sync::broadcast;

use super::decode::DecodedAudio;
use super::direct::{is_hls_url, load_path, load_url};
use super::hls::load_hls;
use super::output::PcmOutput;
use super::{AudioPlayer, AudioSource, PlayerError, PlayerEvent, PlayerSnapshot, PlayerStatus};

struct Inner {
    source: Option<AudioSource>,
    status: PlayerStatus,
    current_ms: u64,
    duration_ms: Option<u64>,
    buffered_ms: u64,
    volume: f32,
    playback_rate: f32,
    desired_playing: bool,
}

impl Inner {
    fn new() -> Self {
        Self {
            source: None,
            status: PlayerStatus::Idle,
            current_ms: 0,
            duration_ms: None,
            buffered_ms: 0,
            volume: 0.68,
            playback_rate: 1.0,
            desired_playing: false,
        }
    }
}

struct Shared {
    inner: Mutex<Inner>,
    output: PcmOutput,
    events: broadcast::Sender<PlayerEvent>,
    client: Client,
    generation: AtomicU64,
    position_started: std::sync::atomic::AtomicBool,
    abort: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
}

pub struct NativeAudioPlayer {
    shared: Arc<Shared>,
}

impl NativeAudioPlayer {
    pub fn new() -> Result<Self, PlayerError> {
        let client = Client::builder()
            .user_agent("Mosheng/0.1")
            .connect_timeout(std::time::Duration::from_secs(15))
            .build()
            .map_err(|error| PlayerError::Request(error.to_string()))?;
        let (events, _) = broadcast::channel(128);
        Ok(Self {
            shared: Arc::new(Shared {
                inner: Mutex::new(Inner::new()),
                output: PcmOutput::new()?,
                events,
                client,
                generation: AtomicU64::new(0),
                position_started: std::sync::atomic::AtomicBool::new(false),
                abort: Mutex::new(None),
            }),
        })
    }

    fn emit(&self, event: PlayerEvent) {
        let _ = self.shared.events.send(event);
    }

    fn set_status(&self, status: PlayerStatus, error: Option<String>) {
        if let Ok(mut inner) = self.shared.inner.lock() {
            inner.status = status;
        }
        self.emit(PlayerEvent::Status { status, error });
    }

    fn snapshot_inner(&self) -> Result<PlayerSnapshot, PlayerError> {
        let inner = self
            .shared
            .inner
            .lock()
            .map_err(|_| PlayerError::Playback("播放状态锁损坏".into()))?;
        Ok(PlayerSnapshot {
            status: inner.status,
            current_ms: inner.current_ms,
            duration_ms: inner.duration_ms,
            buffered_ms: inner.buffered_ms,
            volume: inner.volume,
            playback_rate: inner.playback_rate,
        })
    }
}

impl AudioPlayer for NativeAudioPlayer {
    fn load(&self, source: AudioSource) -> Result<(), PlayerError> {
        match &source {
            AudioSource::Url { url, .. } | AudioSource::Hls { url, .. } => {
                if url.trim().is_empty() {
                    return Err(PlayerError::InvalidSource("音频 URL 为空".into()));
                }
            }
            AudioSource::Path { path } => {
                if path.trim().is_empty() {
                    return Err(PlayerError::InvalidSource("音频路径为空".into()));
                }
            }
            AudioSource::Bytes { data } => {
                if data.is_empty() {
                    return Err(PlayerError::InvalidSource("音频数据为空".into()));
                }
            }
        }

        let generation = self.shared.generation.fetch_add(1, Ordering::AcqRel) + 1;
        if let Some(abort) = self
            .shared
            .abort
            .lock()
            .ok()
            .and_then(|mut abort| abort.take())
        {
            abort.abort();
        }
        self.shared.output.clear();
        self.shared.position_started.store(false, Ordering::Release);
        if let Ok(mut inner) = self.shared.inner.lock() {
            inner.source = Some(source.clone());
            inner.status = PlayerStatus::Loading;
            inner.current_ms = 0;
            inner.duration_ms = None;
            inner.buffered_ms = 0;
            inner.desired_playing = false;
        }
        self.set_status(PlayerStatus::Loading, None);

        let shared = Arc::clone(&self.shared);
        let task = tauri::async_runtime::spawn(async move {
            let result = run_load(shared.clone(), generation, source).await;
            if generation != shared.generation.load(Ordering::Acquire) {
                return;
            }
            if let Err(error) = result {
                shared.output.pause();
                if let Ok(mut inner) = shared.inner.lock() {
                    inner.status = PlayerStatus::Error;
                    inner.desired_playing = false;
                }
                let _ = shared.events.send(PlayerEvent::Status {
                    status: PlayerStatus::Error,
                    error: Some(error.to_string()),
                });
                let _ = shared.events.send(PlayerEvent::Error {
                    message: error.to_string(),
                    retryable: error.retryable(),
                });
            }
        });
        if let Ok(mut abort) = self.shared.abort.lock() {
            *abort = Some(task);
        }
        Ok(())
    }

    fn play(&self) -> Result<(), PlayerError> {
        let snapshot = self.snapshot_inner()?;
        if snapshot.duration_ms.unwrap_or(0) == 0 {
            if let Ok(mut inner) = self.shared.inner.lock() {
                inner.desired_playing = true;
            }
            self.set_status(PlayerStatus::Loading, None);
            return Ok(());
        }
        self.shared.output.ensure_started()?;
        if let Ok(mut inner) = self.shared.inner.lock() {
            inner.desired_playing = true;
        }
        self.shared.output.play();
        self.set_status(PlayerStatus::Playing, None);
        Ok(())
    }

    fn pause(&self) -> Result<(), PlayerError> {
        if let Ok(mut inner) = self.shared.inner.lock() {
            inner.desired_playing = false;
        }
        self.shared.output.pause();
        self.set_status(PlayerStatus::Paused, None);
        Ok(())
    }

    fn seek(&self, position_ms: u64) -> Result<(), PlayerError> {
        let duration = self.shared.output.duration_ms();
        let position_ms = if duration > 0 {
            position_ms.min(duration.saturating_sub(1))
        } else {
            position_ms
        };
        self.shared.output.seek_ms(position_ms);
        if let Ok(mut inner) = self.shared.inner.lock() {
            inner.current_ms = position_ms;
        }
        self.emit(PlayerEvent::Position {
            current_ms: position_ms,
            duration_ms: (duration > 0).then_some(duration),
            buffered_ms: duration,
        });
        Ok(())
    }

    fn stop(&self) -> Result<(), PlayerError> {
        self.shared.generation.fetch_add(1, Ordering::AcqRel);
        if let Some(abort) = self
            .shared
            .abort
            .lock()
            .ok()
            .and_then(|mut abort| abort.take())
        {
            abort.abort();
        }
        self.shared.output.clear();
        if let Ok(mut inner) = self.shared.inner.lock() {
            inner.source = None;
            inner.status = PlayerStatus::Idle;
            inner.current_ms = 0;
            inner.duration_ms = None;
            inner.buffered_ms = 0;
            inner.desired_playing = false;
        }
        self.set_status(PlayerStatus::Idle, None);
        Ok(())
    }

    fn set_volume(&self, volume: f32) -> Result<(), PlayerError> {
        let volume = volume.clamp(0.0, 1.0);
        self.shared.output.set_volume(volume);
        if let Ok(mut inner) = self.shared.inner.lock() {
            inner.volume = volume;
        }
        Ok(())
    }

    fn set_playback_rate(&self, rate: f32) -> Result<(), PlayerError> {
        let rate = rate.clamp(0.25, 4.0);
        self.shared.output.set_rate(rate);
        if let Ok(mut inner) = self.shared.inner.lock() {
            inner.playback_rate = rate;
        }
        Ok(())
    }

    fn apply_effects(&self, effects: super::EffectSettings) -> Result<(), PlayerError> {
        self.shared.output.set_effects(effects);
        Ok(())
    }

    fn snapshot(&self) -> Result<PlayerSnapshot, PlayerError> {
        self.snapshot_inner()
    }

    fn subscribe(&self) -> broadcast::Receiver<PlayerEvent> {
        self.shared.events.subscribe()
    }
}

async fn run_load(
    shared: Arc<Shared>,
    generation: u64,
    source: AudioSource,
) -> Result<(), PlayerError> {
    match source {
        AudioSource::Path { path } => {
            let audio = load_path(&path).await?;
            if generation != shared.generation.load(Ordering::Acquire) {
                return Err(PlayerError::Stopped);
            }
            apply_decoded(&shared, generation, audio, true)?;
        }
        AudioSource::Bytes { data } => {
            let audio = tokio::task::spawn_blocking(move || super::decode::decode_bytes(data))
                .await
                .map_err(|error| PlayerError::Decode(error.to_string()))??;
            if generation != shared.generation.load(Ordering::Acquire) {
                return Err(PlayerError::Stopped);
            }
            apply_decoded(&shared, generation, audio, true)?;
        }
        AudioSource::Url { url, headers } => {
            if is_hls_url(&url) {
                load_hls_audio(Arc::clone(&shared), generation, &url, &headers).await?;
            } else {
                let audio = load_url(&shared.client, &url, &headers).await?;
                if generation != shared.generation.load(Ordering::Acquire) {
                    return Err(PlayerError::Stopped);
                }
                apply_decoded(&shared, generation, audio, true)?;
            }
        }
        AudioSource::Hls { url, headers } => {
            load_hls_audio(Arc::clone(&shared), generation, &url, &headers).await?;
        }
    }

    if generation != shared.generation.load(Ordering::Acquire) {
        return Err(PlayerError::Stopped);
    }
    let desired = shared
        .inner
        .lock()
        .map(|inner| inner.desired_playing)
        .unwrap_or(false);
    if desired {
        shared.output.ensure_started()?;
        shared.output.play();
        send_status(&shared, PlayerStatus::Playing, None);
    } else {
        shared.output.pause();
        send_status(&shared, PlayerStatus::Paused, None);
    }
    start_position_loop(shared, generation);
    Ok(())
}

async fn load_hls_audio(
    shared: Arc<Shared>,
    generation: u64,
    url: &str,
    headers: &std::collections::HashMap<String, String>,
) -> Result<(), PlayerError> {
    let mut first = true;
    let mut total_duration = 0u64;
    load_hls(&shared.client, url, headers, |audio, segment_duration| {
        if generation != shared.generation.load(Ordering::Acquire) {
            return Err(PlayerError::Stopped);
        }
        if first {
            shared
                .output
                .reset(audio.samples, audio.channels, audio.sample_rate);
            first = false;
            start_position_loop(Arc::clone(&shared), generation);
        } else {
            shared
                .output
                .append(&audio.samples, audio.channels, audio.sample_rate);
        }
        total_duration = total_duration.saturating_add(segment_duration);
        if let Ok(mut inner) = shared.inner.lock() {
            inner.duration_ms = Some(total_duration);
            inner.buffered_ms = total_duration;
        }
        let _ = shared.events.send(PlayerEvent::Position {
            current_ms: shared.output.position_ms(),
            duration_ms: Some(total_duration),
            buffered_ms: total_duration,
        });
        if !first && shared.output.duration_ms() > 0 {
            let desired = shared
                .inner
                .lock()
                .map(|inner| inner.desired_playing)
                .unwrap_or(false);
            if desired {
                shared.output.ensure_started()?;
                shared.output.play();
                send_status(&shared, PlayerStatus::Playing, None);
            }
        }
        Ok(())
    })
    .await
}

fn apply_decoded(
    shared: &Arc<Shared>,
    generation: u64,
    audio: DecodedAudio,
    complete: bool,
) -> Result<(), PlayerError> {
    if generation != shared.generation.load(Ordering::Acquire) {
        return Err(PlayerError::Stopped);
    }
    shared
        .output
        .reset(audio.samples, audio.channels, audio.sample_rate);
    if complete {
        if let Ok(mut inner) = shared.inner.lock() {
            inner.duration_ms = Some(audio.duration_ms);
            inner.buffered_ms = audio.duration_ms;
        }
        let _ = shared.events.send(PlayerEvent::Position {
            current_ms: 0,
            duration_ms: Some(audio.duration_ms),
            buffered_ms: audio.duration_ms,
        });
    }
    Ok(())
}

fn send_status(shared: &Arc<Shared>, status: PlayerStatus, error: Option<String>) {
    if let Ok(mut inner) = shared.inner.lock() {
        inner.status = status;
    }
    let _ = shared.events.send(PlayerEvent::Status { status, error });
}

fn start_position_loop(shared: Arc<Shared>, generation: u64) {
    if shared.position_started.swap(true, Ordering::AcqRel) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_millis(250));
        let mut last_emitted_ms = u64::MAX;
        let mut last_emitted_duration = u64::MAX;
        loop {
            interval.tick().await;
            if generation != shared.generation.load(Ordering::Acquire) {
                break;
            }
            let current_ms = shared.output.position_ms();
            let duration_ms = shared.output.duration_ms();
            let (status, desired) = match shared.inner.lock() {
                Ok(mut inner) => {
                    if generation != shared.generation.load(Ordering::Acquire) {
                        break;
                    }
                    inner.current_ms = current_ms;
                    if duration_ms > 0 {
                        inner.duration_ms = Some(duration_ms);
                        inner.buffered_ms = duration_ms;
                    }
                    (inner.status, inner.desired_playing)
                }
                Err(_) => break,
            };
            // 仅在播放中或进度/时长确实变化时才向前端发送事件，暂停时零唤醒省电
            if status == PlayerStatus::Playing
                || current_ms != last_emitted_ms
                || duration_ms != last_emitted_duration
            {
                last_emitted_ms = current_ms;
                last_emitted_duration = duration_ms;
                let _ = shared.events.send(PlayerEvent::Position {
                    current_ms,
                    duration_ms: (duration_ms > 0).then_some(duration_ms),
                    buffered_ms: duration_ms,
                });
            }
            if desired
                && status == PlayerStatus::Playing
                && duration_ms > 0
                && current_ms + 100 >= duration_ms
            {
                shared.output.pause();
                send_status(&shared, PlayerStatus::Ended, None);
                let _ = shared.events.send(PlayerEvent::Ended);
                if let Ok(mut inner) = shared.inner.lock() {
                    if generation == shared.generation.load(Ordering::Acquire) {
                        inner.desired_playing = false;
                        inner.current_ms = duration_ms;
                    }
                }
                break;
            }
        }
    });
}
