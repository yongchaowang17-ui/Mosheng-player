use std::collections::HashMap;
use std::sync::Arc;

use aes::Aes128;
use cbc::cipher::{block_padding::Pkcs7, BlockDecryptMut, KeyIvInit};
use futures_util::{StreamExt, TryStreamExt};
use reqwest::Client;
use url::Url;

use super::decode::{decode_bytes_streaming, DecodedChunk};
use super::direct::{build_headers, fetch_bytes};
use super::PlayerError;

#[derive(Debug, Clone)]
struct HlsSegment {
    url: Url,
    #[allow(dead_code)]
    duration_ms: u64,
    media_sequence: u64,
}

#[derive(Debug, Clone, PartialEq)]
struct HlsKey {
    url: Url,
    iv: Option<[u8; 16]>,
}

#[derive(Debug)]
struct MediaPlaylist {
    segments: Vec<HlsSegment>,
    key: Option<HlsKey>,
    init: Option<Url>,
    endlist: bool,
    target_duration_ms: u64,
}

pub async fn load_hls<F>(
    client: &Client,
    playlist_url: &str,
    headers: &HashMap<String, String>,
    mut on_chunk: F,
) -> Result<(), PlayerError>
where
    F: FnMut(DecodedChunk) -> Result<(), PlayerError>,
{
    let request_headers = build_headers(headers)?;
    let master_url =
        Url::parse(playlist_url).map_err(|error| PlayerError::InvalidSource(error.to_string()))?;
    let master_text = fetch_text(client, &master_url, &request_headers).await?;
    let media_url = select_media_playlist(&master_text, &master_url)?;
    let mut last_sequence: Option<u64> = None;
    let mut current_key: Option<(HlsKey, Vec<u8>)> = None;

    loop {
        let media_text = fetch_text(client, &media_url, &request_headers).await?;
        let playlist = parse_media_playlist(&media_text, &media_url)?;
        if playlist.segments.is_empty() && playlist.endlist {
            return Err(PlayerError::InvalidSource(
                "HLS 播放列表没有音频分片".into(),
            ));
        }

        let new_segments: Vec<HlsSegment> = playlist
            .segments
            .iter()
            .filter(|segment| {
                last_sequence
                    .map(|last| segment.media_sequence > last)
                    .unwrap_or(true)
            })
            .cloned()
            .collect();

        if new_segments.is_empty() {
            if playlist.endlist {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(
                playlist.target_duration_ms.max(250) / 2,
            ))
            .await;
            continue;
        }

        let next_key = match &playlist.key {
            Some(key) => match &current_key {
                Some((current, bytes)) if current == key => Some((key.clone(), bytes.clone())),
                _ => {
                    let bytes = fetch_bytes(client, key.url.as_str(), headers).await?;
                    Some((key.clone(), bytes))
                }
            },
            None => None,
        };
        current_key = next_key;

        let next_init = match &playlist.init {
            Some(init_url) => Some(fetch_bytes(client, init_url.as_str(), headers).await?),
            None => None,
        };
        let batch_last_sequence = new_segments
            .iter()
            .map(|segment| segment.media_sequence)
            .max();
        let client = client.clone();
        let request_headers = Arc::new(headers.clone());
        let key = Arc::new(current_key.clone());
        let init_bytes = Arc::new(next_init);
        let downloads = futures_util::stream::iter(new_segments.into_iter().enumerate())
            .map(|(index, segment)| {
                let client = client.clone();
                let headers = Arc::clone(&request_headers);
                let key = Arc::clone(&key);
                let init_bytes = Arc::clone(&init_bytes);
                async move {
                    let bytes =
                        fetch_with_retry(&client, segment.url.as_str(), &headers, 3).await?;
                    let decrypted = match key.as_ref() {
                        Some((key, key_bytes)) => decrypt_segment(
                            &bytes,
                            key_bytes,
                            key.iv
                                .unwrap_or_else(|| sequence_iv(segment.media_sequence)),
                        )?,
                        None => bytes,
                    };
                    let mut payload = Vec::new();
                    if let Some(init) = init_bytes.as_ref() {
                        payload.extend_from_slice(init);
                    }
                    payload.extend_from_slice(&decrypted);
                    Ok::<_, PlayerError>((index, payload))
                }
            })
            .buffered(3);

        tokio::pin!(downloads);
        while let Some(result) = downloads.try_next().await? {
            let (_index, payload) = result;
            let (tx, mut rx) = tokio::sync::mpsc::channel::<DecodedChunk>(4);
            let decode_task = tokio::task::spawn_blocking(move || {
                decode_bytes_streaming(payload, None, |chunk| {
                    tx.blocking_send(chunk).map_err(|_| PlayerError::Stopped)
                })
            });
            while let Some(chunk) = rx.recv().await {
                if let Err(err) = on_chunk(chunk) {
                    drop(rx);
                    let _ = decode_task.await;
                    return Err(err);
                }
            }
            decode_task
                .await
                .map_err(|error| PlayerError::Decode(error.to_string()))??;
        }

        if let Some(sequence) = batch_last_sequence {
            last_sequence = Some(sequence);
        }
        if playlist.endlist {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(
            playlist.target_duration_ms.max(250) / 2,
        ))
        .await;
    }
    Ok(())
}

async fn fetch_text(
    client: &Client,
    url: &Url,
    headers: &reqwest::header::HeaderMap,
) -> Result<String, PlayerError> {
    let response = client
        .get(url.clone())
        .headers(headers.clone())
        .send()
        .await
        .map_err(|error| PlayerError::Request(error.to_string()))?;
    if !response.status().is_success() {
        return Err(PlayerError::Request(format!(
            "HLS 播放列表返回 {}",
            response.status()
        )));
    }
    response
        .text()
        .await
        .map_err(|error| PlayerError::Request(error.to_string()))
}

fn select_media_playlist(master_text: &str, base: &Url) -> Result<Url, PlayerError> {
    let lines: Vec<&str> = master_text.lines().collect();
    let mut pending_audio_uri: Option<&str> = None;

    for (index, line) in lines.iter().enumerate() {
        let line = line.trim();
        if let Some(attrs) = line.strip_prefix("#EXT-X-MEDIA:") {
            if attrs.contains("TYPE=AUDIO") {
                if let Some(uri) = attribute_value(attrs, "URI") {
                    pending_audio_uri = Some(uri);
                }
            }
        }
        if line.starts_with("#EXT-X-STREAM-INF:") {
            if let Some(uri) = lines
                .get(index + 1)
                .map(|value| value.trim())
                .filter(|value| !value.starts_with('#') && !value.is_empty())
            {
                return resolve_url(base, uri);
            }
        }
    }

    if let Some(uri) = pending_audio_uri {
        return resolve_url(base, uri);
    }
    if master_text.contains("#EXTINF:") || master_text.contains("#EXT-X-TARGETDURATION:") {
        return Ok(base.clone());
    }
    Err(PlayerError::InvalidSource(
        "HLS Master Playlist 没有音频轨道".into(),
    ))
}

fn parse_media_playlist(text: &str, base: &Url) -> Result<MediaPlaylist, PlayerError> {
    let mut segments = Vec::new();
    let mut key: Option<HlsKey> = None;
    let mut init: Option<Url> = None;
    let mut pending_duration_ms = 0u64;
    let mut media_sequence = 0u64;
    let mut endlist = false;
    let mut target_duration_ms = 1_000u64;

    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with("#EXT-X-BYTERANGE:") {
            return Err(PlayerError::InvalidSource(
                "暂不支持 HLS ByteRange 分片".into(),
            ));
        }
        if let Some(value) = line.strip_prefix("#EXT-X-MEDIA-SEQUENCE:") {
            media_sequence = value.trim().parse().unwrap_or(0);
            continue;
        }
        if let Some(value) = line.strip_prefix("#EXT-X-TARGETDURATION:") {
            target_duration_ms = (value.trim().parse::<f64>().unwrap_or(1.0) * 1000.0) as u64;
            continue;
        }
        if line == "#EXT-X-ENDLIST" {
            endlist = true;
            continue;
        }
        if let Some(value) = line.strip_prefix("#EXTINF:") {
            let duration = value.split(',').next().unwrap_or("0");
            pending_duration_ms = (duration.parse::<f64>().unwrap_or(0.0) * 1000.0) as u64;
            continue;
        }
        if let Some(attrs) = line.strip_prefix("#EXT-X-KEY:") {
            let method = attribute_value(attrs, "METHOD").unwrap_or("");
            if method.eq_ignore_ascii_case("NONE") {
                key = None;
            } else if method.eq_ignore_ascii_case("AES-128") {
                let uri = attribute_value(attrs, "URI")
                    .ok_or_else(|| PlayerError::InvalidSource("AES-128 缺少密钥 URI".into()))?;
                let url = resolve_url(base, uri)?;
                let iv = attribute_value(attrs, "IV").and_then(parse_iv);
                key = Some(HlsKey { url, iv });
            } else {
                return Err(PlayerError::InvalidSource(format!(
                    "不支持的 HLS 加密方式: {method}"
                )));
            }
            continue;
        }
        if let Some(attrs) = line.strip_prefix("#EXT-X-MAP:") {
            if let Some(uri) = attribute_value(attrs, "URI") {
                init = Some(resolve_url(base, uri)?);
            }
            continue;
        }
        if line.starts_with('#') {
            continue;
        }

        let url = resolve_url(base, line)?;
        segments.push(HlsSegment {
            url,
            duration_ms: pending_duration_ms,
            media_sequence,
        });
        media_sequence += 1;
        pending_duration_ms = 0;
    }

    Ok(MediaPlaylist {
        segments,
        key,
        init,
        endlist,
        target_duration_ms,
    })
}

fn attribute_value<'a>(attributes: &'a str, key: &str) -> Option<&'a str> {
    let mut quoted = false;
    let mut part_start = 0;
    for (index, byte) in attributes.bytes().enumerate() {
        if byte == b'"' {
            quoted = !quoted;
        }
        if byte == b',' && !quoted {
            if let Some(value) = parse_attribute_part(&attributes[part_start..index], key) {
                return Some(value);
            }
            part_start = index + 1;
        }
    }
    parse_attribute_part(&attributes[part_start..], key)
}

fn parse_attribute_part<'a>(part: &'a str, key: &str) -> Option<&'a str> {
    let equals = part.find('=')?;
    let name = part[..equals].trim();
    if !name.eq_ignore_ascii_case(key) {
        return None;
    }
    Some(part[equals + 1..].trim().trim_matches('"'))
}

fn parse_iv(value: &str) -> Option<[u8; 16]> {
    let value = value.trim();
    let value = value
        .strip_prefix("0x")
        .or_else(|| value.strip_prefix("0X"))
        .unwrap_or(value);
    if value.len() != 32 {
        return None;
    }
    let mut iv = [0u8; 16];
    let (chunks, _) = value.as_bytes().as_chunks::<2>();
    for (index, chunk) in chunks.iter().enumerate() {
        let text = std::str::from_utf8(chunk).ok()?;
        iv[index] = u8::from_str_radix(text, 16).ok()?;
    }
    Some(iv)
}

fn sequence_iv(media_sequence: u64) -> [u8; 16] {
    let mut iv = [0u8; 16];
    iv[8..].copy_from_slice(&media_sequence.to_be_bytes());
    iv
}

fn decrypt_segment(data: &[u8], key: &[u8], iv: [u8; 16]) -> Result<Vec<u8>, PlayerError> {
    if key.len() != 16 {
        return Err(PlayerError::InvalidSource("AES-128 密钥长度错误".into()));
    }
    let mut data = data.to_vec();
    let decryptor = cbc::Decryptor::<Aes128>::new_from_slices(key, &iv)
        .map_err(|error| PlayerError::Decode(error.to_string()))?;
    decryptor
        .decrypt_padded_mut::<Pkcs7>(&mut data)
        .map(|plaintext| plaintext.to_vec())
        .map_err(|error| PlayerError::Decode(error.to_string()))
}

fn resolve_url(base: &Url, value: &str) -> Result<Url, PlayerError> {
    base.join(value)
        .map_err(|error| PlayerError::InvalidSource(error.to_string()))
}

async fn fetch_with_retry(
    client: &Client,
    url: &str,
    headers: &HashMap<String, String>,
    retries: usize,
) -> Result<Vec<u8>, PlayerError> {
    let mut last_error = None;
    for attempt in 0..=retries {
        match fetch_bytes(client, url, headers).await {
            Ok(bytes) => return Ok(bytes),
            Err(error) => {
                last_error = Some(error);
                if attempt < retries {
                    tokio::time::sleep(std::time::Duration::from_millis(u64::from(
                        250 * 2u32.pow(attempt as u32),
                    )))
                    .await;
                }
            }
        }
    }
    Err(last_error.unwrap_or_else(|| PlayerError::Request("分片下载失败".into())))
}

#[cfg(test)]
mod tests {
    use cbc::cipher::BlockEncryptMut;
    use cbc::Encryptor;

    use super::*;

    fn decode_hex(value: &str) -> Vec<u8> {
        value
            .as_bytes()
            .as_chunks::<2>()
            .0
            .iter()
            .map(|chunk| u8::from_str_radix(std::str::from_utf8(chunk).unwrap(), 16).unwrap())
            .collect()
    }

    #[test]
    fn parses_media_playlist_and_relative_urls() {
        let base = Url::parse("https://example.com/live/master.m3u8").unwrap();
        let playlist = parse_media_playlist(
            "#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:42\n#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\",IV=0x0000000000000000000000000000002A\n#EXTINF:4.5,\nsegment-42.ts\n#EXTINF:3,\nsegment-43.ts\n#EXT-X-ENDLIST\n",
            &base,
        )
        .unwrap();

        assert_eq!(playlist.segments.len(), 2);
        assert_eq!(playlist.segments[0].media_sequence, 42);
        assert_eq!(playlist.segments[0].duration_ms, 4500);
        assert_eq!(
            playlist.segments[1].url.as_str(),
            "https://example.com/live/segment-43.ts"
        );
        assert_eq!(playlist.key.as_ref().unwrap().iv.unwrap()[15], 42);
        assert_eq!(
            parse_iv("0X0000000000000000000000000000002A").unwrap()[15],
            42
        );
        assert!(playlist.endlist);
        assert_eq!(playlist.target_duration_ms, 1_000);

        let live = parse_media_playlist(
            "#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-MEDIA-SEQUENCE:9\n#EXTINF:6,\nsegment-9.ts\n",
            &base,
        )
        .unwrap();
        assert!(!live.endlist);
        assert_eq!(live.target_duration_ms, 6_000);
    }

    #[test]
    fn decrypts_aes_128_cbc_segment() {
        let key = decode_hex("000102030405060708090a0b0c0d0e0f");
        let iv = [
            0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d,
            0x1e, 0x1f,
        ];
        let expected = decode_hex("6bc1bee22e409f96e93d7e117393172a");
        let mut buffer = expected.clone();
        buffer.resize(expected.len() + 16, 0);
        let encryptor = Encryptor::<Aes128>::new_from_slices(&key, &iv).unwrap();
        let ciphertext = encryptor
            .encrypt_padded_mut::<Pkcs7>(&mut buffer, expected.len())
            .expect("test encryption failed")
            .to_vec();

        assert_eq!(decrypt_segment(&ciphertext, &key, iv).unwrap(), expected);
    }
}
