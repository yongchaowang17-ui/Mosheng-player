use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{Emitter, Manager};

mod commands;
mod player;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("墨声 Mosheng, {}!", name)
}

#[tauri::command]
fn scan_music_directory(directory: String) -> Result<Vec<String>, String> {
    let root = Path::new(&directory);
    if !root.is_dir() {
        return Err(format!("目录不存在: {}", directory));
    }

    let mut tracks = Vec::new();
    collect_audio_files(root, &mut tracks)?;
    tracks.sort();
    Ok(tracks)
}

fn collect_audio_files(directory: &Path, tracks: &mut Vec<String>) -> Result<(), String> {
    let entries = fs::read_dir(directory).map_err(|error| error.to_string())?;
    for entry in entries {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        if path.is_dir() {
            collect_audio_files(&path, tracks)?;
            continue;
        }
        let extension = path
            .extension()
            .and_then(|value| value.to_str())
            .map(|value| value.to_ascii_lowercase());
        if matches!(
            extension.as_deref(),
            Some("mp3" | "flac" | "wav" | "m4a" | "ogg")
        ) {
            tracks.push(path.to_string_lossy().into_owned());
        }
    }
    Ok(())
}

fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|ch| match ch {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "mosheng-track".to_string()
    } else {
        trimmed.chars().take(120).collect()
    }
}

fn infer_audio_ext(url: &str, content_type: Option<&str>) -> &'static str {
    if let Some(ct) = content_type {
        let ct = ct.to_ascii_lowercase();
        if ct.contains("flac") {
            return "flac";
        }
        if ct.contains("mp4") || ct.contains("m4a") || ct.contains("aac") {
            return "m4a";
        }
        if ct.contains("ogg") {
            return "ogg";
        }
        if ct.contains("wav") {
            return "wav";
        }
        if ct.contains("mpeg") || ct.contains("mp3") {
            return "mp3";
        }
    }
    let path_part = url.split('?').next().unwrap_or(url).to_ascii_lowercase();
    for ext in ["flac", "m4a", "ogg", "wav", "mp3"] {
        if path_part.ends_with(&format!(".{ext}")) {
            return ext;
        }
    }
    "mp3"
}

fn resolve_download_dir() -> Result<PathBuf, String> {
    if let Ok(home) = std::env::var("HOME") {
        let dir = PathBuf::from(home).join("Music").join("墨声 Mosheng");
        fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
        return Ok(dir);
    }
    if let Ok(profile) = std::env::var("USERPROFILE") {
        let dir = PathBuf::from(profile).join("Music").join("墨声 Mosheng");
        fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
        return Ok(dir);
    }
    Err("无法定位本地音乐下载目录".to_string())
}

#[tauri::command]
async fn download_track_to_music(url: String, filename: String) -> Result<String, String> {
    let dir = resolve_download_dir()?;
    let client = reqwest::Client::builder()
        .user_agent("Mosheng/0.1")
        .connect_timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|error| error.to_string())?;
    let response = client
        .get(&url)
        .send()
        .await
        .map_err(|error| format!("下载请求失败: {error}"))?;
    if !response.status().is_success() {
        return Err(format!("音频下载失败: HTTP {}", response.status()));
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_owned());
    let ext = infer_audio_ext(&url, content_type.as_deref());
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("读取音频数据失败: {error}"))?;
    if bytes.is_empty() {
        return Err("下载到的音频内容为空".to_string());
    }
    let safe_base = sanitize_filename(&filename);
    let mut target = dir.join(format!("{safe_base}.{ext}"));
    let mut counter = 1u32;
    while target.exists() {
        target = dir.join(format!("{safe_base} ({counter}).{ext}"));
        counter += 1;
    }
    let write_path = target.clone();
    tokio::task::spawn_blocking(move || fs::write(&write_path, &bytes))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| format!("保存文件失败: {error}"))?;
    Ok(target.to_string_lossy().into_owned())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct StorageUsage {
    cache_bytes: u64,
    data_bytes: u64,
    download_bytes: u64,
    download_files: usize,
    total_bytes: u64,
}

fn dir_size_and_count(path: &Path) -> (u64, usize) {
    let mut bytes = 0u64;
    let mut files = 0usize;
    let Ok(entries) = fs::read_dir(path) else {
        return (0, 0);
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            let (sub_bytes, sub_files) = dir_size_and_count(&p);
            bytes = bytes.saturating_add(sub_bytes);
            files = files.saturating_add(sub_files);
        } else if let Ok(meta) = entry.metadata() {
            bytes = bytes.saturating_add(meta.len());
            files = files.saturating_add(1);
        }
    }
    (bytes, files)
}

#[tauri::command]
async fn get_storage_usage(app: tauri::AppHandle) -> Result<StorageUsage, String> {
    let cache_dir = app.path().app_cache_dir().ok();
    let data_dir = app.path().app_data_dir().ok();
    let download_dir = resolve_download_dir().ok();

    tokio::task::spawn_blocking(move || {
        let (cache_bytes, _) = cache_dir
            .as_deref()
            .map(dir_size_and_count)
            .unwrap_or((0, 0));
        let (data_bytes, _) = data_dir
            .as_deref()
            .map(dir_size_and_count)
            .unwrap_or((0, 0));
        let (download_bytes, download_files) = download_dir
            .as_deref()
            .map(dir_size_and_count)
            .unwrap_or((0, 0));
        let total_bytes = cache_bytes
            .saturating_add(data_bytes)
            .saturating_add(download_bytes);
        StorageUsage {
            cache_bytes,
            data_bytes,
            download_bytes,
            download_files,
            total_bytes,
        }
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
async fn clear_app_cache(app: tauri::AppHandle) -> Result<u64, String> {
    let Some(cache_dir) = app.path().app_cache_dir().ok() else {
        return Ok(0);
    };
    tokio::task::spawn_blocking(move || {
        let (before, _) = dir_size_and_count(&cache_dir);
        if let Ok(entries) = fs::read_dir(&cache_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    let _ = fs::remove_dir_all(&p);
                } else {
                    let _ = fs::remove_file(&p);
                }
            }
        }
        let (after, _) = dir_size_and_count(&cache_dir);
        before.saturating_sub(after)
    })
    .await
    .map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let audio_player = player::create_player().expect("failed to create native audio player");
    #[cfg(target_os = "android")]
    player::android_jni::register_global_player(Arc::clone(&audio_player));
    let event_player = Arc::clone(&audio_player);

    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .manage(audio_player)
        .setup(move |app| {
            if let Ok(cache_dir) = app.path().app_cache_dir() {
                event_player.set_cache_dir(cache_dir);
            }
            let app_handle = app.handle().clone();
            let mut events = event_player.subscribe();
            tauri::async_runtime::spawn(async move {
                loop {
                    match events.recv().await {
                        Ok(event) => {
                            let _ = app_handle.emit("player://event", &event);
                        }
                        Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                        Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            scan_music_directory,
            download_track_to_music,
            get_storage_usage,
            clear_app_cache,
            commands::player::player_load,
            commands::player::player_load_asset,
            commands::player::player_load_bytes,
            commands::player::player_play,
            commands::player::player_pause,
            commands::player::player_seek,
            commands::player::player_stop,
            commands::player::player_set_volume,
            commands::player::player_set_playback_rate,
            commands::player::player_apply_effects,
            commands::player::player_snapshot,
            commands::player::player_get_cached_audio,
            commands::player::player_set_queue,
            commands::player::player_update_queue_item_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running 墨声 Mosheng");
}
