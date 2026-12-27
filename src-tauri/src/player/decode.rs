use std::io::Cursor;

use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::{MediaSource, MediaSourceStream};
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::default::{get_codecs, get_probe};

use super::PlayerError;

#[cfg(test)]
#[derive(Debug, Clone)]
pub struct DecodedAudio {
    pub samples: Vec<f32>,
    pub channels: usize,
    pub sample_rate: u32,
    #[allow(dead_code)]
    pub duration_ms: u64,
}

#[derive(Debug)]
pub struct DecodedChunk {
    pub samples: Vec<f32>,
    pub channels: usize,
    pub sample_rate: u32,
    pub estimated_duration_ms: Option<u64>,
    pub is_first: bool,
}

#[cfg(test)]
pub fn decode_bytes(bytes: Vec<u8>) -> Result<DecodedAudio, PlayerError> {
    decode_bytes_with_hint(bytes, None)
}

#[cfg(test)]
pub fn decode_bytes_with_hint(
    bytes: Vec<u8>,
    extension: Option<&str>,
) -> Result<DecodedAudio, PlayerError> {
    if bytes.is_empty() {
        return Err(PlayerError::Decode("音频数据为空".into()));
    }

    let source = Cursor::new(bytes);
    decode_media_source_with_hint(Box::new(source), extension)
}

/// 流式边解码边回调：支持任意 MediaSource（包括边下载边解码的网络流），首批约 0.35 秒 PCM 即刻回调开播。
pub fn decode_media_source_streaming<F>(
    source: Box<dyn MediaSource>,
    extension: Option<&str>,
    mut on_chunk: F,
) -> Result<u64, PlayerError>
where
    F: FnMut(DecodedChunk) -> Result<(), PlayerError>,
{
    let mss = MediaSourceStream::new(source, Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = extension {
        hint.with_extension(ext);
    }
    let probed = get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|error| PlayerError::Decode(error.to_string()))?;

    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|track| track.codec_params.codec != symphonia::core::codecs::CODEC_TYPE_NULL)
        .ok_or_else(|| PlayerError::Decode("找不到音频轨道".into()))?
        .clone();

    let estimated_duration_ms = match (track.codec_params.n_frames, track.codec_params.sample_rate)
    {
        (Some(frames), Some(rate)) if frames > 0 && rate > 0 => {
            Some(frames.saturating_mul(1000) / u64::from(rate))
        }
        _ => None,
    };

    let mut decoder = get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|error| PlayerError::Decode(error.to_string()))?;

    let mut pending = Vec::new();
    let mut sample_rate = 0u32;
    let mut channels = 0usize;
    let mut total_frames = 0u64;
    let mut sent_first = false;

    loop {
        let packet = match format.next_packet() {
            Ok(packet) => packet,
            Err(symphonia::core::errors::Error::IoError(error))
                if error.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break;
            }
            Err(symphonia::core::errors::Error::ResetRequired) => break,
            Err(error) => return Err(PlayerError::Decode(error.to_string())),
        };

        if packet.track_id() != track.id {
            continue;
        }

        let decoded = match decoder.decode(&packet) {
            Ok(decoded) => decoded,
            Err(symphonia::core::errors::Error::DecodeError(_)) => continue,
            Err(error) => return Err(PlayerError::Decode(error.to_string())),
        };

        let spec = decoded.spec();
        let frame_channels = spec.channels.count();
        let frame_rate = spec.rate;
        if frame_channels == 0 || frame_rate == 0 {
            continue;
        }
        if channels == 0 {
            channels = frame_channels;
            sample_rate = frame_rate;
        } else if channels != frame_channels || sample_rate != frame_rate {
            return Err(PlayerError::Decode("音频轨道格式在播放中发生变化".into()));
        }

        let frame_count = decoded.frames();
        if frame_count == 0 {
            continue;
        }
        let mut frame_samples = SampleBuffer::<f32>::new(frame_count as u64, *decoded.spec());
        frame_samples.copy_interleaved_ref(decoded);
        pending.extend_from_slice(frame_samples.samples());
        total_frames = total_frames.saturating_add(frame_count as u64);

        let threshold_frames = if !sent_first {
            (sample_rate as usize / 5).max(4096)
        } else {
            sample_rate as usize
        };
        if pending.len() >= threshold_frames * channels {
            let chunk_samples = std::mem::take(&mut pending);
            let is_first = !sent_first;
            sent_first = true;
            on_chunk(DecodedChunk {
                samples: chunk_samples,
                channels,
                sample_rate,
                estimated_duration_ms,
                is_first,
            })?;
        }
    }

    if total_frames == 0 || channels == 0 || sample_rate == 0 {
        return Err(PlayerError::Decode("没有解码出 PCM 音频".into()));
    }

    if !pending.is_empty() {
        let is_first = !sent_first;
        on_chunk(DecodedChunk {
            samples: pending,
            channels,
            sample_rate,
            estimated_duration_ms,
            is_first,
        })?;
    }

    Ok(total_frames.saturating_mul(1000) / u64::from(sample_rate))
}

/// 流式边解码边回调：首批解码出约 0.35 秒 PCM 即刻回调开播，后续每约 1 秒追加，支持中途取消。
pub fn decode_bytes_streaming<F>(
    bytes: Vec<u8>,
    extension: Option<&str>,
    on_chunk: F,
) -> Result<u64, PlayerError>
where
    F: FnMut(DecodedChunk) -> Result<(), PlayerError>,
{
    if bytes.is_empty() {
        return Err(PlayerError::Decode("音频数据为空".into()));
    }

    let source: Box<dyn MediaSource> = Box::new(Cursor::new(bytes));
    decode_media_source_streaming(source, extension, on_chunk)
}

#[cfg(test)]
pub fn decode_media_source_with_hint(
    source: Box<dyn MediaSource>,
    extension: Option<&str>,
) -> Result<DecodedAudio, PlayerError> {
    let mss = MediaSourceStream::new(source, Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = extension {
        hint.with_extension(ext);
    }
    let probed = get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|error| PlayerError::Decode(error.to_string()))?;

    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|track| track.codec_params.codec != symphonia::core::codecs::CODEC_TYPE_NULL)
        .ok_or_else(|| PlayerError::Decode("找不到音频轨道".into()))?
        .clone();

    let mut decoder = get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|error| PlayerError::Decode(error.to_string()))?;

    let mut samples = Vec::new();
    let mut sample_rate = 0u32;
    let mut channels = 0usize;

    loop {
        let packet = match format.next_packet() {
            Ok(packet) => packet,
            Err(symphonia::core::errors::Error::IoError(error))
                if error.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break;
            }
            Err(symphonia::core::errors::Error::ResetRequired) => break,
            Err(error) => return Err(PlayerError::Decode(error.to_string())),
        };

        if packet.track_id() != track.id {
            continue;
        }

        let decoded = match decoder.decode(&packet) {
            Ok(decoded) => decoded,
            Err(symphonia::core::errors::Error::DecodeError(_)) => continue,
            Err(error) => return Err(PlayerError::Decode(error.to_string())),
        };

        let spec = decoded.spec();
        let frame_channels = spec.channels.count();
        let frame_rate = spec.rate;
        if frame_channels == 0 || frame_rate == 0 {
            continue;
        }
        if channels == 0 {
            channels = frame_channels;
            sample_rate = frame_rate;
        } else if channels != frame_channels || sample_rate != frame_rate {
            return Err(PlayerError::Decode("音频轨道格式在播放中发生变化".into()));
        }

        let frame_count = decoded.frames();
        let mut frame_samples = SampleBuffer::<f32>::new(frame_count as u64, *decoded.spec());
        frame_samples.copy_interleaved_ref(decoded);
        samples.extend_from_slice(frame_samples.samples());
    }

    if samples.is_empty() || channels == 0 || sample_rate == 0 {
        return Err(PlayerError::Decode("没有解码出 PCM 音频".into()));
    }

    let duration_ms = (samples.len() / channels) as u64 * 1000 / u64::from(sample_rate);
    Ok(DecodedAudio {
        samples,
        channels,
        sample_rate,
        duration_ms,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_bundled_mp3() {
        let path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../public/audio/track-1.mp3");
        let bytes = std::fs::read(path).expect("bundled mp3 should exist");
        let audio = decode_bytes(bytes).expect("bundled mp3 should decode");
        assert!(audio.samples.len() > audio.channels);
        assert!(audio.sample_rate >= 8_000);
        assert!(audio.duration_ms > 0);
    }

    #[test]
    fn streams_first_chunk_fast_and_supports_cancel() {
        let path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../public/audio/track-1.mp3");
        let bytes = std::fs::read(path).expect("bundled mp3 should exist");
        let mut chunks = 0usize;
        let result = decode_bytes_streaming(bytes, Some("mp3"), |chunk| {
            chunks += 1;
            if chunks == 1 {
                assert!(chunk.is_first);
                assert!(chunk.samples.len() > chunk.channels);
                return Err(PlayerError::Stopped);
            }
            Ok(())
        });
        assert!(matches!(result, Err(PlayerError::Stopped)));
        assert_eq!(chunks, 1, "切歌取消后应立即停止后续解码");
    }
}
