use std::sync::Arc;

use tauri::{Manager, State};

use crate::player::{cache, AudioPlayer, AudioSource, EffectSettings, PlayerSnapshot, QueueItem};

fn map_error(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[tauri::command]
pub fn player_load(
    player: State<'_, Arc<dyn AudioPlayer>>,
    source: AudioSource,
    auto_play: Option<bool>,
) -> Result<(), String> {
    player
        .load(source, auto_play.unwrap_or(false))
        .map_err(map_error)
}

#[tauri::command]
pub fn player_load_asset(
    app: tauri::AppHandle,
    player: State<'_, Arc<dyn AudioPlayer>>,
    path: String,
    auto_play: Option<bool>,
) -> Result<(), String> {
    let normalized = path.trim_start_matches('/');
    let asset = app
        .asset_resolver()
        .get(normalized.to_string())
        .ok_or_else(|| format!("未找到内置音频资源: {normalized}"))?;
    player
        .load(AudioSource::Bytes { data: asset.bytes }, auto_play.unwrap_or(false))
        .map_err(map_error)
}

#[tauri::command]
pub fn player_load_bytes(
    player: State<'_, Arc<dyn AudioPlayer>>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let data = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        tauri::ipc::InvokeBody::Json(value) => value
            .get("data")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| item.as_u64().map(|n| n as u8))
                    .collect()
            })
            .unwrap_or_default(),
    };
    player
        .load(AudioSource::Bytes { data }, false)
        .map_err(map_error)
}

#[tauri::command]
pub fn player_play(player: State<'_, Arc<dyn AudioPlayer>>) -> Result<(), String> {
    player.play().map_err(map_error)
}

#[tauri::command]
pub fn player_pause(player: State<'_, Arc<dyn AudioPlayer>>) -> Result<(), String> {
    player.pause().map_err(map_error)
}

#[tauri::command]
pub fn player_seek(
    player: State<'_, Arc<dyn AudioPlayer>>,
    position_ms: u64,
) -> Result<(), String> {
    player.seek(position_ms).map_err(map_error)
}

#[tauri::command]
pub fn player_stop(player: State<'_, Arc<dyn AudioPlayer>>) -> Result<(), String> {
    player.stop().map_err(map_error)
}

#[tauri::command]
pub fn player_set_volume(
    player: State<'_, Arc<dyn AudioPlayer>>,
    volume: f32,
) -> Result<(), String> {
    player.set_volume(volume).map_err(map_error)
}

#[tauri::command]
pub fn player_set_playback_rate(
    player: State<'_, Arc<dyn AudioPlayer>>,
    rate: f32,
) -> Result<(), String> {
    player.set_playback_rate(rate).map_err(map_error)
}

#[tauri::command]
pub fn player_apply_effects(
    player: State<'_, Arc<dyn AudioPlayer>>,
    effects: EffectSettings,
) -> Result<(), String> {
    player.apply_effects(effects).map_err(map_error)
}

#[tauri::command]
pub fn player_snapshot(player: State<'_, Arc<dyn AudioPlayer>>) -> Result<PlayerSnapshot, String> {
    player.snapshot().map_err(map_error)
}

#[tauri::command]
pub fn player_get_cached_audio(app: tauri::AppHandle, cache_key: String) -> Option<String> {
    let cache_dir = app.path().app_cache_dir().ok()?;
    cache::find_cached_audio(&cache_dir, &cache_key)
        .map(|path| path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn player_set_queue(
    player: State<'_, Arc<dyn AudioPlayer>>,
    items: Vec<QueueItem>,
    current_index: usize,
    play_mode: String,
) {
    player.set_queue(items, current_index, play_mode);
}

#[tauri::command]
pub fn player_update_queue_item_url(
    player: State<'_, Arc<dyn AudioPlayer>>,
    track_id: String,
    url: String,
    cache_key: Option<String>,
) {
    player.update_queue_item_url(track_id, url, cache_key);
}
