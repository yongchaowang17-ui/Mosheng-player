use std::fs;
use std::path::Path;
use std::sync::Arc;
use tauri::Emitter;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let audio_player = player::create_player().expect("failed to create native audio player");
    let event_player = Arc::clone(&audio_player);

    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .manage(audio_player)
        .setup(move |app| {
            let app_handle = app.handle().clone();
            let mut events = event_player.subscribe();
            tauri::async_runtime::spawn(async move {
                while let Ok(event) = events.recv().await {
                    let _ = app_handle.emit("player://event", &event);
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            scan_music_directory,
            commands::player::player_load,
            commands::player::player_load_bytes,
            commands::player::player_play,
            commands::player::player_pause,
            commands::player::player_seek,
            commands::player::player_stop,
            commands::player::player_set_volume,
            commands::player::player_set_playback_rate,
            commands::player::player_apply_effects,
            commands::player::player_snapshot,
        ])
        .run(tauri::generate_context!())
        .expect("error while running 墨声 Mosheng");
}
