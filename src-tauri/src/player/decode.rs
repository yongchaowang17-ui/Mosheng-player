use std::io::Cursor;

use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::{MediaSource, MediaSourceStream};
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::default::{get_codecs, get_probe};

use super::PlayerError;

#[derive(Debug, Clone)]
pub struct DecodedAudio {
    pub samples: Vec<f32>,
    pub channels: usize,
    pub sample_rate: u32,
    pub duration_ms: u64,
}

pub fn decode_bytes(bytes: Vec<u8>) -> Result<DecodedAudio, PlayerError> {
    if bytes.is_empty() {
        return Err(PlayerError::Decode("音频数据为空".into()));
    }

    let source = Cursor::new(bytes);
    decode_media_source(Box::new(source))
}

pub fn decode_media_source(source: Box<dyn MediaSource>) -> Result<DecodedAudio, PlayerError> {
    let mss = MediaSourceStream::new(source, Default::default());
    let hint = Hint::new();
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
}
