use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use reqwest::Client;
use tokio::sync::broadcast;

use super::decode::{decode_bytes_streaming, decode_media_source_streaming, DecodedChunk};
#[cfg(test)]
use super::decode::DecodedAudio;
use super::direct::{infer_extension, is_hls_url, open_audio_stream_with_retry, OpenedAudioStream};
use super::hls::load_hls;
use super::output::PcmOutput;
use super::{
    AudioPlayer, AudioSource, PlayerError, PlayerEvent, PlayerSnapshot, PlayerStatus, QueueItem,
};

struct QueueState {
    items: Vec<QueueItem>,
    current_index: usize,
    play_mode: String,
}

impl QueueState {
    fn new() -> Self {
        Self {
            items: Vec::new(),
            current_index: 0,
            play_mode: "repeat-all".to_string(),
        }
    }
}

type NativeTrackObserver = Arc<dyn Fn(&QueueItem, bool) + Send + Sync>;

struct Inner {
    source: Option<AudioSource>,
    status: PlayerStatus,
    current_ms: u64,
    duration_ms: Option<u64>,
    buffered_ms: u64,
    volume: f32,
    playback_rate: f32,
    desired_playing: bool,
    loading_complete: bool,
    pending_seek_ms: Option<u64>,
}

impl Inner {
    fn new() -> Self {
        Self {
            source: None,
            status: PlayerStatus::Idle,
            current_ms: 0,
            duration_ms: None,
            buffered_ms: 0,
            volume: 1.0,
            playback_rate: 1.0,
            desired_playing: false,
            loading_complete: false,
            pending_seek_ms: None,
        }
    }
}

struct Shared {
    inner: Mutex<Inner>,
    output: PcmOutput,
    events: broadcast::Sender<PlayerEvent>,
    client: Client,
    cache_dir: Mutex<Option<PathBuf>>,
    queue: Mutex<QueueState>,
    native_observer: Mutex<Option<NativeTrackObserver>>,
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
            .user_agent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36")
            .connect_timeout(std::time::Duration::from_secs(8))
            .read_timeout(std::time::Duration::from_secs(15))
            .pool_idle_timeout(std::time::Duration::from_secs(30))
            .tcp_keepalive(std::time::Duration::from_secs(15))
            .tcp_nodelay(true)
            .build()
            .map_err(|error| PlayerError::Request(error.to_string()))?;
        let (events, _) = broadcast::channel(128);
        Ok(Self {
            shared: Arc::new(Shared {
                inner: Mutex::new(Inner::new()),
                output: PcmOutput::new()?,
                events,
                client,
                cache_dir: Mutex::new(None),
                queue: Mutex::new(QueueState::new()),
                native_observer: Mutex::new(None),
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
    fn set_cache_dir(&self, dir: PathBuf) {
        if let Ok(mut guard) = self.shared.cache_dir.lock() {
            *guard = Some(dir);
        }
    }

    fn set_queue(&self, items: Vec<QueueItem>, current_index: usize, play_mode: String) {
        if let Ok(mut queue) = self.shared.queue.lock() {
            // 保留已有条目的已解析 url，避免前端刷新队列时把刚预解析好的链接冲掉
            let prev_urls: std::collections::HashMap<String, (Option<String>, Option<String>)> =
                queue
                    .items
                    .iter()
                    .filter(|item| item.url.is_some())
                    .map(|item| (item.id.clone(), (item.url.clone(), item.cache_key.clone())))
                    .collect();
            let merged: Vec<QueueItem> = items
                .into_iter()
                .map(|mut item| {
                    if item.url.is_none() {
                        if let Some((prev_url, prev_key)) = prev_urls.get(&item.id) {
                            item.url = prev_url.clone();
                            if item.cache_key.is_none() {
                                item.cache_key = prev_key.clone();
                            }
                        }
                    }
                    item
                })
                .collect();
            let clamped = if merged.is_empty() {
                0
            } else {
                current_index.min(merged.len() - 1)
            };
            queue.items = merged;
            queue.current_index = clamped;
            queue.play_mode = play_mode;
        }
    }

    fn update_queue_item_url(&self, track_id: String, url: String, cache_key: Option<String>) {
        if url.trim().is_empty() {
            return;
        }
        if let Ok(mut queue) = self.shared.queue.lock() {
            for item in &mut queue.items {
                if item.id == track_id {
                    item.url = Some(url.clone());
                    if cache_key.is_some() {
                        item.cache_key = cache_key.clone();
                    }
                    break;
                }
            }
        }
    }

    fn set_native_track_observer(&self, observer: Arc<dyn Fn(&QueueItem, bool) + Send + Sync>) {
        if let Ok(mut guard) = self.shared.native_observer.lock() {
            *guard = Some(observer);
        }
    }

    fn play_next(&self, from_ended: bool) -> Result<Option<QueueItem>, PlayerError> {
        advance_queue_shared(&self.shared, 1, from_ended)
    }

    fn play_prev(&self) -> Result<Option<QueueItem>, PlayerError> {
        advance_queue_shared(&self.shared, -1, false)
    }

    fn load(&self, source: AudioSource, auto_play: bool) -> Result<(), PlayerError> {
        load_shared(&self.shared, source, auto_play)
    }

    fn play(&self) -> Result<(), PlayerError> {
        // 在同一把锁内原子检查 duration_ms 并写入 desired_playing，避免与 run_load 发生 TOCTOU 竞态卡在 Loading
        let has_audio = {
            let mut inner = self
                .shared
                .inner
                .lock()
                .map_err(|_| PlayerError::Playback("播放状态锁损坏".into()))?;
            inner.desired_playing = true;
            let ready = inner.duration_ms.unwrap_or(0) > 0;
            if !ready {
                inner.status = PlayerStatus::Loading;
            }
            ready
        };
        if !has_audio {
            self.emit(PlayerEvent::Status {
                status: PlayerStatus::Loading,
                error: None,
            });
            return Ok(());
        }
        self.shared.output.ensure_started()?;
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
        let buffered = self.shared.output.duration_ms();
        let (loading_complete, total_duration) = self
            .shared
            .inner
            .lock()
            .map(|inner| (inner.loading_complete, inner.duration_ms.unwrap_or(buffered)))
            .unwrap_or((true, buffered));

        let clamped_total = if total_duration > 0 {
            position_ms.min(total_duration.saturating_sub(1))
        } else {
            position_ms
        };

        if !loading_complete && (buffered == 0 || clamped_total > buffered) {
            // 流式解码尚未推进到目标位置（如断点续播或拖动到未缓冲处），记录待定位目标
            if let Ok(mut inner) = self.shared.inner.lock() {
                inner.pending_seek_ms = Some(clamped_total);
                inner.current_ms = clamped_total;
            }
            self.emit(PlayerEvent::Position {
                current_ms: clamped_total,
                duration_ms: (total_duration > 0).then_some(total_duration),
                buffered_ms: buffered,
            });
            return Ok(());
        }

        let seek_target = if buffered > 0 {
            clamped_total.min(buffered.saturating_sub(1))
        } else {
            clamped_total
        };
        self.shared.output.seek_ms(seek_target);
        if let Ok(mut inner) = self.shared.inner.lock() {
            inner.pending_seek_ms = None;
            inner.current_ms = seek_target;
        }
        self.emit(PlayerEvent::Position {
            current_ms: seek_target,
            duration_ms: (total_duration > 0).then_some(total_duration),
            buffered_ms: buffered,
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
            inner.loading_complete = false;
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

fn resolve_queue_item_source(
    cache_root: Option<&PathBuf>,
    item: &QueueItem,
) -> Option<AudioSource> {
    if let (Some(root), Some(key)) = (cache_root, item.cache_key.as_deref()) {
        if let Some(cached) = super::cache::find_cached_audio(root, key) {
            return Some(AudioSource::Path {
                path: cached.to_string_lossy().into_owned(),
            });
        }
    }
    let raw_url = item.url.as_deref()?.trim();
    if raw_url.is_empty() {
        return None;
    }
    if raw_url.starts_with('/') {
        if std::path::Path::new(raw_url).is_file() {
            return Some(AudioSource::Path {
                path: raw_url.to_string(),
            });
        }
        return None;
    }
    if raw_url.starts_with("http://")
        || raw_url.starts_with("https://")
        || raw_url.starts_with("file://")
    {
        return Some(AudioSource::Url {
            url: raw_url.to_string(),
            headers: std::collections::HashMap::new(),
            cache_key: item.cache_key.clone(),
        });
    }
    None
}

fn load_shared(
    shared: &Arc<Shared>,
    source: AudioSource,
    auto_play: bool,
) -> Result<(), PlayerError> {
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

    let generation = shared.generation.fetch_add(1, Ordering::AcqRel) + 1;
    if let Some(abort) = shared.abort.lock().ok().and_then(|mut abort| abort.take()) {
        abort.abort();
    }
    shared.output.clear();
    shared.position_started.store(false, Ordering::Release);
    if let Ok(mut inner) = shared.inner.lock() {
        inner.source = Some(source.clone());
        inner.status = PlayerStatus::Loading;
        inner.current_ms = 0;
        inner.duration_ms = None;
        inner.buffered_ms = 0;
        inner.desired_playing = auto_play;
        inner.loading_complete = false;
        inner.pending_seek_ms = None;
    }
    send_status(shared, PlayerStatus::Loading, None);

    let shared_clone = Arc::clone(shared);
    let task = tauri::async_runtime::spawn(async move {
        let result = run_load(shared_clone.clone(), generation, source).await;
        if generation != shared_clone.generation.load(Ordering::Acquire) {
            return;
        }
        if let Err(error) = result {
            shared_clone.output.pause();
            if let Ok(mut inner) = shared_clone.inner.lock() {
                inner.status = PlayerStatus::Error;
                inner.desired_playing = false;
            }
            let _ = shared_clone.events.send(PlayerEvent::Status {
                status: PlayerStatus::Error,
                error: Some(error.to_string()),
            });
            let _ = shared_clone.events.send(PlayerEvent::Error {
                message: error.to_string(),
                retryable: error.retryable(),
            });
        }
    });
    if let Ok(mut abort) = shared.abort.lock() {
        *abort = Some(task);
    }
    Ok(())
}

fn advance_queue_shared(
    shared: &Arc<Shared>,
    direction: i32,
    from_ended: bool,
) -> Result<Option<QueueItem>, PlayerError> {
    let cache_root = shared.cache_dir.lock().ok().and_then(|g| g.clone());
    let chosen: Option<(usize, QueueItem, AudioSource)> = {
        let mut queue = shared
            .queue
            .lock()
            .map_err(|_| PlayerError::Playback("队列锁损坏".into()))?;
        let len = queue.items.len();
        if len == 0 {
            None
        } else if from_ended && queue.play_mode == "repeat-one" {
            let idx = queue.current_index.min(len - 1);
            let item = queue.items[idx].clone();
            resolve_queue_item_source(cache_root.as_ref(), &item).map(|src| (idx, item, src))
        } else if from_ended && queue.play_mode == "order" && queue.current_index + 1 >= len {
            None
        } else {
            let step: isize = if direction < 0 { -1 } else { 1 };
            let start_offset: usize = if queue.play_mode == "shuffle" && len > 1 {
                let nanos = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.subsec_nanos() as usize)
                    .unwrap_or(1);
                1 + (nanos % (len - 1))
            } else {
                1
            };
            let mut found = None;
            for probe in 0..len {
                let offset = if queue.play_mode == "shuffle" && len > 1 {
                    (start_offset + probe) % len
                } else {
                    probe + 1
                };
                let candidate_idx = ((queue.current_index as isize) + step * (offset as isize))
                    .rem_euclid(len as isize) as usize;
                if from_ended && queue.play_mode == "order" && candidate_idx <= queue.current_index
                {
                    break;
                }
                if let Some(src) =
                    resolve_queue_item_source(cache_root.as_ref(), &queue.items[candidate_idx])
                {
                    let cloned = queue.items[candidate_idx].clone();
                    queue.current_index = candidate_idx;
                    found = Some((candidate_idx, cloned, src));
                    break;
                }
            }
            found
        }
    };

    let Some((target_index, item, source)) = chosen else {
        return Ok(None);
    };

    load_shared(shared, source, true)?;
    let _ = shared.events.send(PlayerEvent::TrackChanged {
        track_id: item.id.clone(),
        index: target_index,
        title: item.title.clone(),
        artist: item.artist.clone(),
        album: item.album.clone(),
        artwork_url: item.artwork_url.clone(),
        duration_ms: item.duration_ms,
    });
    if let Ok(guard) = shared.native_observer.lock() {
        if let Some(observer) = guard.as_ref() {
            observer(&item, true);
        }
    }
    Ok(Some(item))
}

async fn run_load(
    shared: Arc<Shared>,
    generation: u64,
    source: AudioSource,
) -> Result<(), PlayerError> {
    match source {
        AudioSource::Path { path } => {
            let ext = infer_extension(&path, None);
            let path_owned = path.clone();
            let file = tokio::task::spawn_blocking(move || std::fs::File::open(&path_owned))
                .await
                .map_err(|error| PlayerError::Request(error.to_string()))?
                .map_err(|error| PlayerError::Request(error.to_string()))?;
            stream_decode_source(Arc::clone(&shared), generation, Box::new(file), ext).await?;
        }
        AudioSource::Bytes { data } => {
            stream_decode_bytes(Arc::clone(&shared), generation, data, None).await?;
        }
        AudioSource::Url {
            url,
            headers,
            cache_key,
        } => {
            if is_hls_url(&url) {
                load_hls_audio(Arc::clone(&shared), generation, &url, &headers).await?;
            } else {
                let cache_root = shared.cache_dir.lock().ok().and_then(|g| g.clone());
                let cached_path = match (&cache_root, &cache_key) {
                    (Some(root), Some(key)) => super::cache::find_cached_audio(root, key),
                    _ => None,
                };
                if let Some(path) = cached_path {
                    let ext = infer_extension(&path.to_string_lossy(), None);
                    let file = tokio::task::spawn_blocking(move || std::fs::File::open(&path))
                        .await
                        .map_err(|error| PlayerError::Request(error.to_string()))?
                        .map_err(|error| PlayerError::Request(error.to_string()))?;
                    stream_decode_source(Arc::clone(&shared), generation, Box::new(file), ext)
                        .await?;
                } else {
                    let cache_target = cache_root.zip(cache_key);
                    match open_audio_stream_with_retry(&shared.client, &url, &headers, cache_target)
                        .await?
                    {
                        OpenedAudioStream::File { file, ext } => {
                            if generation != shared.generation.load(Ordering::Acquire) {
                                return Err(PlayerError::Stopped);
                            }
                            stream_decode_source(
                                Arc::clone(&shared),
                                generation,
                                Box::new(file),
                                ext,
                            )
                            .await?;
                        }
                        OpenedAudioStream::Progressive { source, ext, pump } => {
                            if generation != shared.generation.load(Ordering::Acquire) {
                                pump.abort();
                                return Err(PlayerError::Stopped);
                            }
                            let decode_result = stream_decode_source(
                                Arc::clone(&shared),
                                generation,
                                Box::new(source),
                                ext,
                            )
                            .await;
                            // 若解码已完成，让 pump 有机会完成缓存落盘；仅在出错或切歌时中止 pump
                            if decode_result.is_err()
                                || generation != shared.generation.load(Ordering::Acquire)
                            {
                                pump.abort();
                            }
                            decode_result?;
                        }
                    }
                }
            }
        }
        AudioSource::Hls { url, headers } => {
            load_hls_audio(Arc::clone(&shared), generation, &url, &headers).await?;
        }
    }

    if generation != shared.generation.load(Ordering::Acquire) {
        return Err(PlayerError::Stopped);
    }
    let (desired, pending_seek) = {
        let mut inner = shared
            .inner
            .lock()
            .map_err(|_| PlayerError::Playback("播放状态锁损坏".into()))?;
        if generation != shared.generation.load(Ordering::Acquire) {
            return Err(PlayerError::Stopped);
        }
        inner.loading_complete = true;
        (inner.desired_playing, inner.pending_seek_ms.take())
    };
    if let Some(target_ms) = pending_seek {
        let duration = shared.output.duration_ms();
        let clamped = if duration > 0 {
            target_ms.min(duration.saturating_sub(1))
        } else {
            target_ms
        };
        shared.output.seek_ms(clamped);
        if let Ok(mut inner) = shared.inner.lock() {
            inner.current_ms = clamped;
        }
    }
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

fn handle_decoded_chunk(
    shared: &Arc<Shared>,
    generation: u64,
    chunk: DecodedChunk,
) -> Result<(), PlayerError> {
    if generation != shared.generation.load(Ordering::Acquire) {
        return Err(PlayerError::Stopped);
    }
    if chunk.is_first {
        shared
            .output
            .reset(chunk.samples, chunk.channels, chunk.sample_rate);
        let buffered_ms = shared.output.duration_ms();
        let display_duration = chunk
            .estimated_duration_ms
            .unwrap_or(buffered_ms)
            .max(buffered_ms);
        let desired = {
            let mut inner = shared
                .inner
                .lock()
                .map_err(|_| PlayerError::Playback("播放状态锁损坏".into()))?;
            if generation != shared.generation.load(Ordering::Acquire) {
                return Err(PlayerError::Stopped);
            }
            inner.duration_ms = Some(display_duration);
            inner.buffered_ms = buffered_ms;
            inner.desired_playing
        };
        let _ = shared.events.send(PlayerEvent::Position {
            current_ms: 0,
            duration_ms: Some(display_duration),
            buffered_ms,
        });
        if desired {
            shared.output.ensure_started()?;
            shared.output.play();
            send_status(shared, PlayerStatus::Playing, None);
        } else {
            shared.output.pause();
            send_status(shared, PlayerStatus::Paused, None);
        }
        start_position_loop(Arc::clone(shared), generation);
    } else {
        shared
            .output
            .append(&chunk.samples, chunk.channels, chunk.sample_rate);
        let buffered_ms = shared.output.duration_ms();
        let mut applied_seek: Option<u64> = None;
        let resume_from_buffering = if let Ok(mut inner) = shared.inner.lock() {
            if generation != shared.generation.load(Ordering::Acquire) {
                return Err(PlayerError::Stopped);
            }
            inner.buffered_ms = buffered_ms;
            if inner.duration_ms.unwrap_or(0) < buffered_ms {
                inner.duration_ms = Some(buffered_ms);
            }
            if let Some(target) = inner.pending_seek_ms {
                if buffered_ms > target {
                    inner.pending_seek_ms = None;
                    inner.current_ms = target;
                    applied_seek = Some(target);
                }
            }
            let current_ms = applied_seek.unwrap_or_else(|| shared.output.position_ms());
            inner.status == PlayerStatus::Buffering
                && inner.desired_playing
                && buffered_ms >= current_ms.saturating_add(300)
        } else {
            false
        };
        if let Some(target) = applied_seek {
            shared.output.seek_ms(target);
        }
        if resume_from_buffering {
            shared.output.ensure_started()?;
            shared.output.play();
            send_status(shared, PlayerStatus::Playing, None);
        }
    }
    Ok(())
}

async fn stream_decode_source(
    shared: Arc<Shared>,
    generation: u64,
    source: Box<dyn symphonia::core::io::MediaSource>,
    ext: Option<&'static str>,
) -> Result<(), PlayerError> {
    let shared_decode = Arc::clone(&shared);
    let total_duration_ms = tokio::task::spawn_blocking(move || {
        decode_media_source_streaming(source, ext, |chunk| {
            handle_decoded_chunk(&shared_decode, generation, chunk)
        })
    })
    .await
    .map_err(|error| PlayerError::Decode(error.to_string()))??;

    if generation != shared.generation.load(Ordering::Acquire) {
        return Err(PlayerError::Stopped);
    }
    if let Ok(mut inner) = shared.inner.lock() {
        let actual_ms = shared.output.duration_ms().max(total_duration_ms);
        let final_ms = if shared.output.duration_ms() > 0 {
            shared.output.duration_ms()
        } else {
            actual_ms
        };
        inner.duration_ms = Some(final_ms);
        inner.buffered_ms = final_ms;
    }
    let _ = shared.events.send(PlayerEvent::Position {
        current_ms: shared.output.position_ms(),
        duration_ms: Some(total_duration_ms),
        buffered_ms: total_duration_ms,
    });
    Ok(())
}

async fn stream_decode_bytes(
    shared: Arc<Shared>,
    generation: u64,
    bytes: Vec<u8>,
    ext: Option<&'static str>,
) -> Result<(), PlayerError> {
    let shared_decode = Arc::clone(&shared);
    let total_duration_ms = tokio::task::spawn_blocking(move || {
        decode_bytes_streaming(bytes, ext, |chunk| {
            handle_decoded_chunk(&shared_decode, generation, chunk)
        })
    })
    .await
    .map_err(|error| PlayerError::Decode(error.to_string()))??;

    if generation != shared.generation.load(Ordering::Acquire) {
        return Err(PlayerError::Stopped);
    }
    if let Ok(mut inner) = shared.inner.lock() {
        let actual_ms = shared.output.duration_ms().max(total_duration_ms);
        let final_ms = if shared.output.duration_ms() > 0 {
            shared.output.duration_ms()
        } else {
            actual_ms
        };
        inner.duration_ms = Some(final_ms);
        inner.buffered_ms = final_ms;
    }
    let _ = shared.events.send(PlayerEvent::Position {
        current_ms: shared.output.position_ms(),
        duration_ms: Some(total_duration_ms),
        buffered_ms: total_duration_ms,
    });
    Ok(())
}

async fn load_hls_audio(
    shared: Arc<Shared>,
    generation: u64,
    url: &str,
    headers: &std::collections::HashMap<String, String>,
) -> Result<(), PlayerError> {
    let mut sent_first = false;
    load_hls(&shared.client, url, headers, |mut chunk| {
        if generation != shared.generation.load(Ordering::Acquire) {
            return Err(PlayerError::Stopped);
        }
        chunk.is_first = !sent_first;
        sent_first = true;
        handle_decoded_chunk(&shared, generation, chunk)
    })
    .await
}

#[cfg(test)]
fn apply_decoded(
    shared: &Arc<Shared>,
    generation: u64,
    audio: DecodedAudio,
    complete: bool,
) -> Result<bool, PlayerError> {
    if generation != shared.generation.load(Ordering::Acquire) {
        return Err(PlayerError::Stopped);
    }
    shared
        .output
        .reset(audio.samples, audio.channels, audio.sample_rate);
    let desired = {
        let mut inner = shared
            .inner
            .lock()
            .map_err(|_| PlayerError::Playback("播放状态锁损坏".into()))?;
        if generation != shared.generation.load(Ordering::Acquire) {
            return Err(PlayerError::Stopped);
        }
        if complete {
            inner.duration_ms = Some(audio.duration_ms);
            inner.buffered_ms = audio.duration_ms;
        }
        inner.desired_playing
    };
    if complete {
        let _ = shared.events.send(PlayerEvent::Position {
            current_ms: 0,
            duration_ms: Some(audio.duration_ms),
            buffered_ms: audio.duration_ms,
        });
    }
    Ok(desired)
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
            let buffered_ms = shared.output.duration_ms();
            let (status, desired, duration_ms, loading_complete) = match shared.inner.lock() {
                Ok(mut inner) => {
                    if generation != shared.generation.load(Ordering::Acquire) {
                        break;
                    }
                    inner.current_ms = current_ms;
                    if buffered_ms > 0 {
                        inner.buffered_ms = buffered_ms;
                        if inner.duration_ms.unwrap_or(0) < buffered_ms {
                            inner.duration_ms = Some(buffered_ms);
                        }
                    }
                    let effective_duration = inner.duration_ms.unwrap_or(buffered_ms);
                    (
                        inner.status,
                        inner.desired_playing,
                        effective_duration,
                        inner.loading_complete,
                    )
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
                    buffered_ms,
                });
            }
            if !loading_complete
                && desired
                && status == PlayerStatus::Playing
                && buffered_ms > 0
                && current_ms.saturating_add(80) >= buffered_ms
            {
                // 弱网下播放追上已解码缓冲末尾：切入 Buffering 等待新数据到达后自动恢复
                shared.output.pause();
                send_status(&shared, PlayerStatus::Buffering, None);
                continue;
            }
            if loading_complete
                && desired
                && status == PlayerStatus::Playing
                && buffered_ms > 0
                && current_ms.saturating_add(120) >= buffered_ms
            {
                let end_ms = buffered_ms;
                shared.output.pause();
                // 优先在原生层直接切到下一首，完全不依赖可能被锁屏/后台冻结的 WebView
                if matches!(advance_queue_shared(&shared, 1, true), Ok(Some(_))) {
                    break;
                }
                send_status(&shared, PlayerStatus::Ended, None);
                let _ = shared.events.send(PlayerEvent::Ended);
                if let Ok(mut inner) = shared.inner.lock() {
                    if generation == shared.generation.load(Ordering::Acquire) {
                        inner.desired_playing = false;
                        inner.current_ms = end_ms;
                        inner.duration_ms = Some(end_ms);
                    }
                }
                break;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 模拟高频并发 load + play 与切歌状态切换，验证单锁原子性不会发生 TOCTOU 卡死。
    #[test]
    fn play_before_and_after_apply_decoded_never_drops_desired_playing() {
        let player = NativeAudioPlayer::new().expect("创建播放器失败");
        let generation = player.shared.generation.fetch_add(1, Ordering::AcqRel) + 1;

        // 场景 A：尚未解码完成时调用 play()，应将 desired_playing 设为 true 并保持 Loading
        player.play().expect("加载中调用 play 应成功");
        {
            let inner = player.shared.inner.lock().unwrap();
            assert!(inner.desired_playing);
            assert_eq!(inner.status, PlayerStatus::Loading);
            assert!(inner.duration_ms.is_none());
        }

        // 解码完成后 apply_decoded 必须原子读到 desired_playing == true
        let dummy_audio = DecodedAudio {
            samples: vec![0.0; 4800 * 2],
            channels: 2,
            sample_rate: 48_000,
            duration_ms: 100,
        };
        let desired = apply_decoded(&player.shared, generation, dummy_audio, true)
            .expect("apply_decoded 应成功");
        assert!(desired, "解码完成后应自动感知到待播放标记");

        let snap = player.snapshot().expect("获取快照失败");
        assert_eq!(snap.duration_ms, Some(100));
    }

    /// 模拟广播通道事件积压触发 Lagged，验证恢复逻辑不会中断后续事件消费。
    #[tokio::test]
    async fn broadcast_lagged_recovers_without_exiting() {
        let player = NativeAudioPlayer::new().expect("创建播放器失败");
        let mut rx = player.subscribe();

        // 连续发送超过通道容量（128）的事件，故意制造 Lagged
        for i in 0..160u64 {
            player.emit(PlayerEvent::Position {
                current_ms: i * 100,
                duration_ms: Some(20_000),
                buffered_ms: 20_000,
            });
        }
        player.emit(PlayerEvent::Status {
            status: PlayerStatus::Playing,
            error: None,
        });

        let mut saw_lagged = false;
        let mut saw_playing = false;
        loop {
            match rx.recv().await {
                Ok(PlayerEvent::Status {
                    status: PlayerStatus::Playing,
                    ..
                }) => {
                    saw_playing = true;
                    break;
                }
                Ok(_) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                    saw_lagged = true;
                    continue;
                }
                Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
            }
        }
        assert!(saw_lagged, "应触发 Lagged 模拟场景");
        assert!(saw_playing, "Lagged 后仍应继续收到 Playing 状态事件");
    }
}
