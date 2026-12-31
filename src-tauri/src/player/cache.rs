use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

const MAX_CACHE_BYTES: u64 = 500 * 1024 * 1024;
const KNOWN_EXTS: [&str; 6] = ["flac", "m4a", "mp3", "ogg", "wav", "aac"];

pub fn sanitize_cache_key(raw: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in raw.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

pub fn audio_cache_dir(cache_root: &Path) -> PathBuf {
    cache_root.join("audio")
}

pub fn find_cached_audio(cache_root: &Path, cache_key: &str) -> Option<PathBuf> {
    let dir = audio_cache_dir(cache_root);
    let hashed = sanitize_cache_key(cache_key);
    for ext in KNOWN_EXTS {
        let candidate = dir.join(format!("{hashed}.{ext}"));
        if let Ok(meta) = fs::metadata(&candidate) {
            if meta.is_file() && meta.len() > 1024 {
                return Some(candidate);
            }
        }
    }
    None
}

pub fn save_cached_audio(
    cache_root: &Path,
    cache_key: &str,
    ext: Option<&str>,
    data: &[u8],
) -> std::io::Result<PathBuf> {
    if data.len() <= 1024 {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "音频数据过小，跳过缓存",
        ));
    }
    let dir = audio_cache_dir(cache_root);
    fs::create_dir_all(&dir)?;

    let hashed = sanitize_cache_key(cache_key);
    let normalized_ext = ext
        .filter(|value| KNOWN_EXTS.contains(value))
        .unwrap_or("mp3");
    let target = dir.join(format!("{hashed}.{normalized_ext}"));
    let tmp = dir.join(format!("{hashed}.{normalized_ext}.part"));

    fs::write(&tmp, data)?;
    fs::rename(&tmp, &target)?;
    let _ = prune_cache_if_needed(&dir, MAX_CACHE_BYTES);
    Ok(target)
}

fn prune_cache_if_needed(dir: &Path, max_bytes: u64) -> std::io::Result<()> {
    let mut entries: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
    let mut total: u64 = 0;

    for entry in fs::read_dir(dir)?.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        if path.extension().and_then(|s| s.to_str()) == Some("part") {
            let _ = fs::remove_file(&path);
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            let len = meta.len();
            let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            total = total.saturating_add(len);
            entries.push((path, len, modified));
        }
    }

    if total <= max_bytes {
        return Ok(());
    }

    entries.sort_by_key(|(_, _, modified)| *modified);
    for (path, len, _) in entries {
        if total <= max_bytes {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(len);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_and_finds_cached_audio_atomically() {
        let tmp = std::env::temp_dir().join(format!(
            "mosheng-cache-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&tmp);
        let payload = vec![0x42u8; 4096];

        let saved = save_cached_audio(&tmp, "track-demo:320k", Some("m4a"), &payload)
            .expect("保存缓存应成功");
        assert!(saved.exists());

        let found = find_cached_audio(&tmp, "track-demo:320k").expect("应命中已写入的缓存");
        assert_eq!(found, saved);

        let _ = fs::remove_dir_all(&tmp);
    }
}
