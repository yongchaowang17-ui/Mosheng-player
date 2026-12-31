use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, CONTENT_TYPE};
use reqwest::Client;
use symphonia::core::io::MediaSource;
use url::Url;

#[cfg(test)]
use super::decode::{decode_bytes_with_hint, DecodedAudio};
use super::PlayerError;

const MAX_AUDIO_BYTES: usize = 256 * 1024 * 1024;
const STREAM_CHUNK_TIMEOUT: Duration = Duration::from_secs(20);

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

pub fn infer_extension(url: &str, content_type: Option<&str>) -> Option<&'static str> {
    if let Some(ct) = content_type {
        let ct = ct.to_ascii_lowercase();
        if ct.contains("flac") {
            return Some("flac");
        }
        if ct.contains("mp4") || ct.contains("m4a") {
            return Some("m4a");
        }
        if ct.contains("aac") {
            return Some("aac");
        }
        if ct.contains("ogg") || ct.contains("vorbis") {
            return Some("ogg");
        }
        if ct.contains("wav") || ct.contains("wave") {
            return Some("wav");
        }
        if ct.contains("mpeg") || ct.contains("mp3") {
            return Some("mp3");
        }
    }
    let path_part = url.split('?').next().unwrap_or(url).to_ascii_lowercase();
    for ext in ["flac", "m4a", "aac", "ogg", "wav", "mp3"] {
        if path_part.ends_with(&format!(".{ext}")) {
            return Some(ext);
        }
    }
    None
}

async fn fetch_bytes_once(
    client: &Client,
    url: &str,
    headers: &HashMap<String, String>,
) -> Result<(Vec<u8>, Option<&'static str>), PlayerError> {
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
        let ext = infer_extension(url, None);
        let bytes = std::fs::read(path).map_err(|error| PlayerError::Request(error.to_string()))?;
        return Ok((bytes, ext));
    }

    let request_headers = build_headers(headers)?;
    let response = tokio::time::timeout(
        Duration::from_secs(15),
        client.get(parsed).headers(request_headers).send(),
    )
    .await
    .map_err(|_| PlayerError::Request("音频流连接超时".into()))?
    .map_err(|error| PlayerError::Request(error.to_string()))?;

    let status = response.status();
    if !status.is_success() {
        return Err(PlayerError::Request(format!("音频请求返回 {status}")));
    }

    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_owned());
    let ext = infer_extension(url, content_type.as_deref());

    let capacity = response
        .content_length()
        .and_then(|len| usize::try_from(len).ok())
        .map(|len| len.min(MAX_AUDIO_BYTES))
        .unwrap_or(0);
    let mut data = Vec::with_capacity(capacity);
    let mut stream = response.bytes_stream();

    while let Some(chunk) = tokio::time::timeout(STREAM_CHUNK_TIMEOUT, stream.next())
        .await
        .map_err(|_| PlayerError::Request("音频流读取超时".into()))?
    {
        let chunk = chunk.map_err(|error| PlayerError::Request(error.to_string()))?;
        if data.len().saturating_add(chunk.len()) > MAX_AUDIO_BYTES {
            return Err(PlayerError::Request("音频文件过大".into()));
        }
        data.extend_from_slice(&chunk);
    }

    if data.is_empty() {
        return Err(PlayerError::Request("音频响应内容为空".into()));
    }
    Ok((data, ext))
}

pub async fn fetch_bytes(
    client: &Client,
    url: &str,
    headers: &HashMap<String, String>,
) -> Result<Vec<u8>, PlayerError> {
    let (bytes, _) = fetch_bytes_once(client, url, headers).await?;
    Ok(bytes)
}

struct PipeInner {
    data: Vec<u8>,
    eof: bool,
    cancelled: bool,
    error: Option<String>,
}

struct StreamPipe {
    state: Mutex<PipeInner>,
    condvar: Condvar,
    byte_len: Option<u64>,
}

impl StreamPipe {
    fn new(byte_len: Option<u64>) -> Self {
        let initial_cap = byte_len
            .and_then(|len| usize::try_from(len).ok())
            .map(|len| len.min(2 * 1024 * 1024))
            .unwrap_or(64 * 1024);
        Self {
            state: Mutex::new(PipeInner {
                data: Vec::with_capacity(initial_cap),
                eof: false,
                cancelled: false,
                error: None,
            }),
            condvar: Condvar::new(),
            byte_len,
        }
    }

    fn push(&self, chunk: &[u8]) -> Result<bool, String> {
        let mut inner = self.state.lock().map_err(|_| "流缓冲锁损坏".to_string())?;
        if inner.cancelled {
            return Ok(false);
        }
        if inner.data.len().saturating_add(chunk.len()) > MAX_AUDIO_BYTES {
            inner.error = Some("音频文件过大".into());
            self.condvar.notify_all();
            return Err("音频文件过大".into());
        }
        inner.data.extend_from_slice(chunk);
        self.condvar.notify_all();
        Ok(true)
    }

    fn finish(&self) {
        if let Ok(mut inner) = self.state.lock() {
            inner.eof = true;
            self.condvar.notify_all();
        }
    }

    fn snapshot_completed_bytes(&self) -> Option<Vec<u8>> {
        let inner = self.state.lock().ok()?;
        if inner.eof && !inner.cancelled && inner.error.is_none() && !inner.data.is_empty() {
            Some(inner.data.clone())
        } else {
            None
        }
    }

    fn fail(&self, message: String) {
        if let Ok(mut inner) = self.state.lock() {
            inner.error = Some(message);
            self.condvar.notify_all();
        }
    }

    fn cancel(&self) {
        if let Ok(mut inner) = self.state.lock() {
            inner.cancelled = true;
            self.condvar.notify_all();
        }
    }
}

/// 可 Seek 的渐进式 HTTP 音频流：
/// - 顺序读取（MP3/FLAC/OGG/WAV/AAC 以及 faststart M4A）只需到达首批字节即刻边下边播；
/// - 支持向前/向后 Seek（例如 MP4 `moov` 解析、MP3/FLAC 头回溯探测），未到达位置自动等待下载推进。
pub struct ProgressiveHttpSource {
    pipe: Arc<StreamPipe>,
    pos: usize,
}

impl ProgressiveHttpSource {
    fn new(pipe: Arc<StreamPipe>) -> Self {
        Self { pipe, pos: 0 }
    }
}

impl Drop for ProgressiveHttpSource {
    fn drop(&mut self) {
        self.pipe.cancel();
    }
}

impl Read for ProgressiveHttpSource {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        if buf.is_empty() {
            return Ok(0);
        }
        let mut inner = self
            .pipe
            .state
            .lock()
            .map_err(|_| std::io::Error::other("流缓冲锁损坏"))?;
        loop {
            if inner.cancelled {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::Interrupted,
                    "音频流已取消",
                ));
            }
            if self.pos < inner.data.len() {
                let avail = inner.data.len() - self.pos;
                let count = avail.min(buf.len());
                buf[..count].copy_from_slice(&inner.data[self.pos..self.pos + count]);
                self.pos += count;
                return Ok(count);
            }
            if let Some(error) = &inner.error {
                return Err(std::io::Error::other(error.clone()));
            }
            if inner.eof {
                return Ok(0);
            }
            let (guard, timeout) = self
                .pipe
                .condvar
                .wait_timeout(inner, STREAM_CHUNK_TIMEOUT)
                .map_err(|_| std::io::Error::other("流缓冲等待失败"))?;
            inner = guard;
            if timeout.timed_out()
                && self.pos >= inner.data.len()
                && !inner.eof
                && inner.error.is_none()
            {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::TimedOut,
                    "音频流读取超时",
                ));
            }
        }
    }
}

impl Seek for ProgressiveHttpSource {
    fn seek(&mut self, pos: SeekFrom) -> std::io::Result<u64> {
        let target: i128 = match pos {
            SeekFrom::Start(offset) => i128::from(offset),
            SeekFrom::Current(delta) => (self.pos as i128) + i128::from(delta),
            SeekFrom::End(delta) => {
                let total_len = if let Some(len) = self.pipe.byte_len {
                    len
                } else {
                    let mut inner = self
                        .pipe
                        .state
                        .lock()
                        .map_err(|_| std::io::Error::other("流缓冲锁损坏"))?;
                    while !inner.eof && !inner.cancelled && inner.error.is_none() {
                        let (guard, timeout) = self
                            .pipe
                            .condvar
                            .wait_timeout(inner, STREAM_CHUNK_TIMEOUT)
                            .map_err(|_| std::io::Error::other("流缓冲等待失败"))?;
                        inner = guard;
                        if timeout.timed_out()
                            && !inner.eof
                            && !inner.cancelled
                            && inner.error.is_none()
                        {
                            return Err(std::io::Error::new(
                                std::io::ErrorKind::TimedOut,
                                "音频流读取超时",
                            ));
                        }
                    }
                    if inner.cancelled {
                        return Err(std::io::Error::new(
                            std::io::ErrorKind::Interrupted,
                            "音频流已取消",
                        ));
                    }
                    if let Some(error) = &inner.error {
                        return Err(std::io::Error::other(error.clone()));
                    }
                    inner.data.len() as u64
                };
                i128::from(total_len) + i128::from(delta)
            }
        };

        if target < 0 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "非法的负向音频 Seek 偏移",
            ));
        }
        let next_pos = usize::try_from(target).map_err(|_| {
            std::io::Error::new(std::io::ErrorKind::InvalidInput, "音频 Seek 偏移越界")
        })?;
        self.pos = next_pos;
        Ok(self.pos as u64)
    }
}

impl MediaSource for ProgressiveHttpSource {
    fn is_seekable(&self) -> bool {
        true
    }

    fn byte_len(&self) -> Option<u64> {
        self.pipe.byte_len
    }
}

pub enum OpenedAudioStream {
    Progressive {
        source: ProgressiveHttpSource,
        ext: Option<&'static str>,
        pump: tokio::task::JoinHandle<()>,
    },
    File {
        file: std::fs::File,
        ext: Option<&'static str>,
    },
}

/// 打开音频流：
/// - HTTP/HTTPS：全格式（含 M4A/MP4/MP3/FLAC/OGG/WAV/AAC）统一走可 Seek 渐进式边下边播；
/// - 本地 file://：直接打开 `std::fs::File` 作为 `MediaSource` 流式解码，零整文件读入内存。
pub async fn open_audio_stream_with_retry(
    client: &Client,
    url: &str,
    headers: &HashMap<String, String>,
    cache_target: Option<(PathBuf, String)>,
) -> Result<OpenedAudioStream, PlayerError> {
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
        let ext = infer_extension(url, None);
        let file = tokio::task::spawn_blocking(move || std::fs::File::open(path))
            .await
            .map_err(|error| PlayerError::Request(error.to_string()))?
            .map_err(|error| PlayerError::Request(error.to_string()))?;
        return Ok(OpenedAudioStream::File { file, ext });
    }

    let request_headers = build_headers(headers)?;
    let mut last_error = None;
    let mut opened_response = None;
    for attempt in 0..3 {
        let result = tokio::time::timeout(
            Duration::from_secs(10),
            client
                .get(parsed.clone())
                .headers(request_headers.clone())
                .send(),
        )
        .await;
        match result {
            Ok(Ok(response)) if response.status().is_success() => {
                opened_response = Some(response);
                break;
            }
            Ok(Ok(response)) => {
                let status = response.status();
                let err = PlayerError::Request(format!("音频请求返回 {status}"));
                // 明确的 4xx（除 408/429）不可通过重试恢复，立刻失败避免白等
                if status.is_client_error() && status.as_u16() != 408 && status.as_u16() != 429 {
                    return Err(err);
                }
                last_error = Some(err);
            }
            Ok(Err(error)) => {
                last_error = Some(PlayerError::Request(error.to_string()));
            }
            Err(_) => {
                last_error = Some(PlayerError::Request("音频流连接超时".into()));
            }
        }
        if attempt < 2 {
            let backoff_ms = if attempt == 0 { 250 } else { 600 };
            tokio::time::sleep(Duration::from_millis(backoff_ms)).await;
        }
    }

    let response = opened_response
        .ok_or_else(|| last_error.unwrap_or_else(|| PlayerError::Request("音频下载失败".into())))?;

    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_owned());
    let ext = infer_extension(url, content_type.as_deref());
    let byte_len = response.content_length();

    let pipe = Arc::new(StreamPipe::new(byte_len));
    let pump_pipe = Arc::clone(&pipe);
    let pump = tokio::spawn(async move {
        let mut stream = response.bytes_stream();
        let mut received_any = false;
        loop {
            match tokio::time::timeout(STREAM_CHUNK_TIMEOUT, stream.next()).await {
                Ok(Some(Ok(chunk))) => {
                    if !chunk.is_empty() {
                        received_any = true;
                        match pump_pipe.push(&chunk) {
                            Ok(true) => {}
                            Ok(false) => return,
                            Err(_) => return,
                        }
                    }
                }
                Ok(Some(Err(error))) => {
                    pump_pipe.fail(error.to_string());
                    return;
                }
                Ok(None) => {
                    if !received_any {
                        pump_pipe.fail("音频响应内容为空".into());
                    } else {
                        pump_pipe.finish();
                        // 流式下载完整结束后异步原子落盘到缓存目录，下次再播零网络请求秒开
                        if let Some((cache_root, cache_key)) = cache_target {
                            if let Some(bytes) = pump_pipe.snapshot_completed_bytes() {
                                let ext_owned = ext.map(str::to_owned);
                                let _ = tokio::task::spawn_blocking(move || {
                                    let _ = super::cache::save_cached_audio(
                                        &cache_root,
                                        &cache_key,
                                        ext_owned.as_deref(),
                                        &bytes,
                                    );
                                })
                                .await;
                            }
                        }
                    }
                    return;
                }
                Err(_) => {
                    pump_pipe.fail("音频流读取超时".into());
                    return;
                }
            }
        }
    });

    Ok(OpenedAudioStream::Progressive {
        source: ProgressiveHttpSource::new(pipe),
        ext,
        pump,
    })
}

#[cfg(test)]
pub async fn fetch_audio_with_retry(
    client: &Client,
    url: &str,
    headers: &HashMap<String, String>,
) -> Result<(Vec<u8>, Option<&'static str>), PlayerError> {
    let mut last_error = None;
    for attempt in 0..3 {
        match fetch_bytes_once(client, url, headers).await {
            Ok(result) => return Ok(result),
            Err(error) => {
                let retryable = matches!(error, PlayerError::Request(_));
                last_error = Some(error);
                if !retryable || attempt == 2 {
                    break;
                }
                let backoff_ms = if attempt == 0 { 300 } else { 700 };
                tokio::time::sleep(Duration::from_millis(backoff_ms)).await;
            }
        }
    }
    Err(last_error.unwrap_or_else(|| PlayerError::Request("音频下载失败".into())))
}

#[cfg(test)]
pub async fn load_url(
    client: &Client,
    url: &str,
    headers: &HashMap<String, String>,
) -> Result<DecodedAudio, PlayerError> {
    let (bytes, ext) = fetch_audio_with_retry(client, url, headers).await?;
    tokio::task::spawn_blocking(move || decode_bytes_with_hint(bytes, ext))
        .await
        .map_err(|error| PlayerError::Decode(error.to_string()))?
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::*;

    fn bundled_mp3_bytes() -> Vec<u8> {
        let path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../public/audio/track-1.mp3");
        std::fs::read(path).expect("内置测试音频应存在")
    }

    fn test_client() -> Client {
        Client::builder()
            .no_proxy()
            .user_agent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36")
            .connect_timeout(Duration::from_secs(5))
            .read_timeout(Duration::from_secs(5))
            .build()
            .expect("测试 HTTP 客户端构建失败")
    }

    /// 模拟真实音乐 CDN：拒绝 HEAD、拒绝 Range、无后缀动态链接，仅允许单次 GET。
    #[tokio::test]
    async fn single_get_without_head_or_range_succeeds() {
        let mp3 = Arc::new(bundled_mp3_bytes());
        let requests = Arc::new(AtomicUsize::new(0));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let mp3_server = Arc::clone(&mp3);
        let requests_server = Arc::clone(&requests);
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buf = [0u8; 2048];
            let n = socket.read(&mut buf).await.unwrap();
            let req = String::from_utf8_lossy(&buf[..n]);
            requests_server.fetch_add(1, Ordering::SeqCst);

            // 模拟拒绝 HEAD 与 Range 请求的音源服务器
            if req.starts_with("HEAD ") {
                let _ = socket
                    .write_all(b"HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\n\r\n")
                    .await;
                return;
            }
            if req.to_ascii_lowercase().contains("range:") {
                let _ = socket
                    .write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")
                    .await;
                return;
            }

            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: audio/mpeg\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                mp3_server.len()
            );
            socket.write_all(header.as_bytes()).await.unwrap();
            socket.write_all(&mp3_server).await.unwrap();
            let _ = socket.shutdown().await;
        });

        let client = test_client();
        let url = format!("http://{addr}/stream?token=single-use");
        let decoded = load_url(&client, &url, &HashMap::new())
            .await
            .expect("单次 GET 应成功下载并解码");
        server.await.unwrap();

        assert_eq!(requests.load(Ordering::SeqCst), 1, "应只发起 1 次 HTTP GET 请求");
        assert!(decoded.duration_ms > 0);
        assert!(decoded.samples.len() > decoded.channels);
    }

    /// 模拟移动弱网：第 1 次 503、第 2 次响应为空断流、第 3 次成功，验证自动重试恢复。
    #[tokio::test]
    async fn retries_on_transient_errors_and_empty_body() {
        let mp3 = Arc::new(bundled_mp3_bytes());
        let attempts = Arc::new(AtomicUsize::new(0));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let mp3_server = Arc::clone(&mp3);
        let attempts_server = Arc::clone(&attempts);
        let server = tokio::spawn(async move {
            for _ in 0..3 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut buf = [0u8; 2048];
                let _ = socket.read(&mut buf).await;
                let current = attempts_server.fetch_add(1, Ordering::SeqCst) + 1;
                match current {
                    1 => {
                        let _ = socket
                            .write_all(b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                            .await;
                    }
                    2 => {
                        let _ = socket
                            .write_all(b"HTTP/1.1 200 OK\r\nContent-Type: audio/mpeg\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                            .await;
                    }
                    _ => {
                        let header = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: audio/mpeg\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            mp3_server.len()
                        );
                        socket.write_all(header.as_bytes()).await.unwrap();
                        socket.write_all(&mp3_server).await.unwrap();
                    }
                }
                let _ = socket.shutdown().await;
            }
        });

        let client = test_client();
        let url = format!("http://{addr}/flaky-track.mp3");
        let decoded = load_url(&client, &url, &HashMap::new())
            .await
            .expect("第 3 次重试应自动恢复并解码成功");
        server.await.unwrap();

        assert_eq!(attempts.load(Ordering::SeqCst), 3);
        assert!(decoded.duration_ms > 0);
    }

    #[test]
    fn progressive_source_supports_seek_and_streaming_reads() {
        let pipe = Arc::new(StreamPipe::new(Some(10)));
        let writer = Arc::clone(&pipe);
        let producer = std::thread::spawn(move || {
            writer.push(b"01234").unwrap();
            std::thread::sleep(Duration::from_millis(20));
            writer.push(b"56789").unwrap();
            writer.finish();
        });

        let mut source = ProgressiveHttpSource::new(pipe);
        assert!(source.is_seekable());
        assert_eq!(source.byte_len(), Some(10));

        // 顺序读取前 4 字节
        let mut head = [0u8; 4];
        source.read_exact(&mut head).unwrap();
        assert_eq!(&head, b"0123");

        // 向前 Seek 到末尾附近（此时第二块尚未到达，read 应自动等待）
        assert_eq!(source.seek(SeekFrom::End(-3)).unwrap(), 7);
        let mut tail = [0u8; 3];
        source.read_exact(&mut tail).unwrap();
        assert_eq!(&tail, b"789");

        // 向后 Seek 回到开头再次读取
        assert_eq!(source.seek(SeekFrom::Start(2)).unwrap(), 2);
        let mut mid = [0u8; 4];
        source.read_exact(&mut mid).unwrap();
        assert_eq!(&mid, b"2345");

        producer.join().unwrap();
    }
}
