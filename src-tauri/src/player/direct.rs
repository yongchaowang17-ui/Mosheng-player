use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::Mutex;

use reqwest::blocking::Response;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, RANGE};
use reqwest::Client;
use url::Url;

use super::decode::{decode_bytes, decode_media_source, DecodedAudio};
use super::PlayerError;

struct HttpMediaSource {
    client: reqwest::blocking::Client,
    url: Url,
    headers: HeaderMap,
    response: Mutex<Option<Response>>,
    position: u64,
    length: Option<u64>,
}

impl HttpMediaSource {
    fn new(url: &str, headers: &HashMap<String, String>) -> Result<Self, PlayerError> {
        let parsed =
            Url::parse(url).map_err(|error| PlayerError::InvalidSource(error.to_string()))?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err(PlayerError::InvalidSource(format!(
                "不支持的流式音频协议: {}",
                parsed.scheme()
            )));
        }
        let request_headers = build_headers(headers)?;
        let client = reqwest::blocking::Client::builder()
            .user_agent("Mosheng/0.1")
            .connect_timeout(std::time::Duration::from_secs(15))
            .build()
            .map_err(|error| PlayerError::Request(error.to_string()))?;
        let length = client
            .head(parsed.clone())
            .headers(request_headers.clone())
            .send()
            .ok()
            .filter(|response| response.status().is_success())
            .and_then(|response| response.content_length());
        Ok(Self {
            client,
            url: parsed,
            headers: request_headers,
            response: Mutex::new(None),
            position: 0,
            length,
        })
    }

    fn open_at(&self, position: u64) -> Result<Response, PlayerError> {
        let mut request = self
            .client
            .get(self.url.clone())
            .headers(self.headers.clone());
        if position > 0 {
            request = request.header(RANGE, format!("bytes={position}-"));
        }
        let mut response = request
            .send()
            .map_err(|error| PlayerError::Request(error.to_string()))?;
        let status = response.status();
        if !status.is_success() {
            return Err(PlayerError::Request(format!("音频流请求返回 {status}")));
        }
        if position > 0 && status == reqwest::StatusCode::OK {
            let mut remaining = position;
            let mut buffer = [0u8; 8192];
            while remaining > 0 {
                let limit = usize::try_from(remaining).unwrap_or(buffer.len());
                let slice_len = limit.min(buffer.len());
                let read = response
                    .read(&mut buffer[..slice_len])
                    .map_err(|error| PlayerError::Request(error.to_string()))?;
                if read == 0 {
                    return Err(PlayerError::Request("音频流提前结束".into()));
                }
                remaining -= read as u64;
            }
        }
        Ok(response)
    }
}

impl Read for HttpMediaSource {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        let mut response_guard = self
            .response
            .lock()
            .map_err(|_| std::io::Error::other("音频流锁损坏"))?;
        if response_guard.is_none() {
            *response_guard = Some(
                self.open_at(self.position)
                    .map_err(|error| std::io::Error::other(error.to_string()))?,
            );
        }
        let response = response_guard
            .as_mut()
            .ok_or_else(|| std::io::Error::other("音频流未打开"))?;
        let read = response.read(buffer)?;
        if read == 0 {
            *response_guard = None;
        } else {
            self.position += read as u64;
        }
        Ok(read)
    }
}

impl Seek for HttpMediaSource {
    fn seek(&mut self, position: SeekFrom) -> std::io::Result<u64> {
        let target = match position {
            SeekFrom::Start(offset) => offset,
            SeekFrom::Current(offset) => {
                let current = i128::from(self.position);
                let next = current + i128::from(offset);
                u64::try_from(next).map_err(|_| {
                    std::io::Error::new(std::io::ErrorKind::InvalidInput, "seek 位置为负数")
                })?
            }
            SeekFrom::End(offset) => {
                let length = self
                    .length
                    .ok_or_else(|| std::io::Error::other("音频服务器没有提供 Content-Length"))?;
                let next = i128::from(length) + i128::from(offset);
                u64::try_from(next).map_err(|_| {
                    std::io::Error::new(std::io::ErrorKind::InvalidInput, "seek 位置为负数")
                })?
            }
        };
        self.position = target;
        *self
            .response
            .lock()
            .map_err(|_| std::io::Error::other("音频流锁损坏"))? = None;
        Ok(target)
    }
}

impl symphonia::core::io::MediaSource for HttpMediaSource {
    fn is_seekable(&self) -> bool {
        true
    }

    fn byte_len(&self) -> Option<u64> {
        self.length
    }
}

pub fn is_hls_url(url: &str) -> bool {
    Url::parse(url)
        .map(|parsed| {
            parsed.path().to_ascii_lowercase().ends_with(".m3u8")
                || parsed
                    .query()
                    .map(|query| query.to_ascii_lowercase().contains("m3u8"))
                    .unwrap_or(false)
        })
        .unwrap_or(false)
}

pub fn build_headers(headers: &HashMap<String, String>) -> Result<HeaderMap, PlayerError> {
    let mut map = HeaderMap::new();
    for (name, value) in headers {
        let name = HeaderName::from_bytes(name.as_bytes())
            .map_err(|error| PlayerError::InvalidSource(error.to_string()))?;
        let value = HeaderValue::from_str(value)
            .map_err(|error| PlayerError::InvalidSource(error.to_string()))?;
        map.insert(name, value);
    }
    Ok(map)
}

pub async fn fetch_bytes(
    client: &Client,
    url: &str,
    headers: &HashMap<String, String>,
) -> Result<Vec<u8>, PlayerError> {
    let parsed = Url::parse(url).map_err(|error| PlayerError::InvalidSource(error.to_string()))?;
    if !matches!(parsed.scheme(), "http" | "https" | "file") {
        return Err(PlayerError::InvalidSource(format!(
            "不支持的音频协议: {}",
            parsed.scheme()
        )));
    }

    if parsed.scheme() == "file" {
        let path = parsed
            .to_file_path()
            .map_err(|_| PlayerError::InvalidSource("无法读取本地文件".into()))?;
        return std::fs::read(path).map_err(|error| PlayerError::Request(error.to_string()));
    }

    let request_headers = build_headers(headers)?;
    let response = client
        .get(parsed)
        .headers(request_headers)
        .send()
        .await
        .map_err(|error| PlayerError::Request(error.to_string()))?;
    if !response.status().is_success() {
        return Err(PlayerError::Request(format!(
            "音频请求返回 {}",
            response.status()
        )));
    }
    response
        .bytes()
        .await
        .map(|bytes| bytes.to_vec())
        .map_err(|error| PlayerError::Request(error.to_string()))
}

pub async fn load_path(path: &str) -> Result<DecodedAudio, PlayerError> {
    let path = path.to_owned();
    tokio::task::spawn_blocking(move || {
        let bytes =
            std::fs::read(Path::new(&path)).map_err(|error| PlayerError::Request(error.to_string()))?;
        decode_bytes(bytes)
    })
    .await
    .map_err(|error| PlayerError::Decode(error.to_string()))?
}

pub async fn load_url(
    client: &Client,
    url: &str,
    headers: &HashMap<String, String>,
) -> Result<DecodedAudio, PlayerError> {
    let _ = client;
    let url = url.to_owned();
    let headers = headers.clone();
    tokio::task::spawn_blocking(move || {
        let source = HttpMediaSource::new(&url, &headers)?;
        decode_media_source(Box::new(source))
    })
    .await
    .map_err(|error| PlayerError::Decode(error.to_string()))?
}
