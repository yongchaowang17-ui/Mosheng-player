use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{mpsc, Arc, Mutex};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::StreamConfig;

use super::{EffectSettings, PlayerError};

struct PcmBuffer {
    samples: Vec<f32>,
    channels: usize,
    source_rate: u32,
    source_pos: f64,
    duration_ms: u64,
}

#[derive(Clone)]
struct Biquad {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1: f32,
    z2: f32,
}

impl Biquad {
    fn new(sample_rate: u32, frequency: f32, gain_db: f32) -> Self {
        let mut filter = Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
            z1: 0.0,
            z2: 0.0,
        };
        filter.update(sample_rate, frequency, gain_db);
        filter
    }

    fn update(&mut self, sample_rate: u32, frequency: f32, gain_db: f32) {
        let nyquist = sample_rate.max(2) as f32 * 0.49;
        let frequency = frequency.clamp(10.0, nyquist);
        let a = 10.0_f32.powf(gain_db / 40.0);
        let omega = 2.0 * std::f32::consts::PI * frequency / sample_rate as f32;
        let sin = omega.sin();
        let cos = omega.cos();
        let alpha = sin / (2.0 * 1.4);
        let b0 = 1.0 + alpha * a;
        let b1 = -2.0 * cos;
        let b2 = 1.0 - alpha * a;
        let a0 = 1.0 + alpha / a;
        let a1 = -2.0 * cos;
        let a2 = 1.0 - alpha / a;
        self.b0 = b0 / a0;
        self.b1 = b1 / a0;
        self.b2 = b2 / a0;
        self.a1 = a1 / a0;
        self.a2 = a2 / a0;
    }

    fn process(&mut self, input: f32) -> f32 {
        let output = self.b0 * input + self.z1;
        self.z1 = self.b1 * input - self.a1 * output + self.z2;
        self.z2 = self.b2 * input - self.a2 * output;
        output
    }
}

struct Comb {
    buffer: Vec<f32>,
    index: usize,
    feedback: f32,
    damping: f32,
    store: f32,
}

impl Comb {
    fn new(sample_rate: u32, delay_ms: f32, feedback: f32, damping: f32) -> Self {
        let length = ((sample_rate as f32 * delay_ms / 1000.0) as usize).max(1);
        Self {
            buffer: vec![0.0; length],
            index: 0,
            feedback,
            damping,
            store: 0.0,
        }
    }

    fn process(&mut self, input: f32) -> f32 {
        let output = self.buffer[self.index];
        self.store = output * (1.0 - self.damping) + self.store * self.damping;
        self.buffer[self.index] = input + self.store * self.feedback;
        self.index = (self.index + 1) % self.buffer.len();
        output
    }
}

struct Allpass {
    buffer: Vec<f32>,
    index: usize,
    feedback: f32,
}

impl Allpass {
    fn new(sample_rate: u32, delay_ms: f32, feedback: f32) -> Self {
        let length = ((sample_rate as f32 * delay_ms / 1000.0) as usize).max(1);
        Self {
            buffer: vec![0.0; length],
            index: 0,
            feedback,
        }
    }

    fn process(&mut self, input: f32) -> f32 {
        let buffered = self.buffer[self.index];
        let output = -input + buffered;
        self.buffer[self.index] = input + buffered * self.feedback;
        self.index = (self.index + 1) % self.buffer.len();
        output
    }
}

struct Reverb {
    combs: Vec<Comb>,
    allpasses: Vec<Allpass>,
    wet: f32,
}

impl Reverb {
    fn new(sample_rate: u32) -> Self {
        let mut reverb = Self {
            combs: Vec::new(),
            allpasses: Vec::new(),
            wet: 0.0,
        };
        reverb.configure(sample_rate, "none");
        reverb
    }

    fn configure(&mut self, sample_rate: u32, mode: &str) {
        let (delays, feedback, damping, allpass_feedback) = match mode {
            "telephone" => ([2.7, 3.9, 5.3, 6.8], 0.24, 0.56, 0.2),
            "church" => ([43.7, 56.3, 67.1, 79.9], 0.94, 0.08, 0.62),
            "hall" => ([34.1, 43.7, 51.7, 61.3], 0.91, 0.12, 0.58),
            "cinema" => ([27.3, 35.9, 44.7, 53.1], 0.88, 0.18, 0.56),
            "dining" => ([17.3, 23.1, 29.7, 35.3], 0.79, 0.28, 0.5),
            "bathroom" => ([11.7, 15.9, 20.3, 24.7], 0.72, 0.36, 0.46),
            "room" => ([8.3, 11.7, 14.9, 18.1], 0.66, 0.4, 0.44),
            "stereo" => ([21.1, 29.3, 37.9, 46.7], 0.84, 0.2, 0.66),
            "matrix" => ([23.7, 31.1, 40.3, 49.9], 0.86, 0.18, 0.7),
            "matrix2" => ([29.1, 37.7, 47.9, 58.7], 0.89, 0.15, 0.74),
            "cardioid" => ([19.7, 26.3, 34.1, 41.9], 0.82, 0.24, 0.62),
            "magnetic" => ([15.1, 21.7, 28.3, 34.9], 0.76, 0.3, 0.76),
            "spring" => ([6.1, 8.7, 12.3, 16.9], 0.7, 0.42, 0.82),
            _ => ([29.7, 37.1, 41.1, 43.7], 0.84, 0.22, 0.5),
        };
        self.combs = delays
            .into_iter()
            .map(|delay| Comb::new(sample_rate, delay, feedback, damping))
            .collect();
        self.allpasses = [5.0, 1.7]
            .into_iter()
            .map(|delay| Allpass::new(sample_rate, delay, allpass_feedback))
            .collect();
    }

    fn process(&mut self, input: f32) -> f32 {
        if self.wet <= 0.0 {
            return 0.0;
        }
        let mut value = 0.0;
        for comb in &mut self.combs {
            value += comb.process(input);
        }
        value /= self.combs.len() as f32;
        for allpass in &mut self.allpasses {
            value = allpass.process(value);
        }
        value * self.wet
    }
}

struct EffectState {
    settings: EffectSettings,
    filters: Vec<Vec<Biquad>>,
    reverb: Reverb,
    sample_rate: u32,
    surround_phase: f32,
}

impl EffectState {
    fn new(sample_rate: u32) -> Self {
        let mut state = Self {
            settings: EffectSettings::default(),
            filters: vec![vec![Biquad::new(sample_rate, 32.0, 0.0); 10]; 2],
            reverb: Reverb::new(sample_rate),
            sample_rate,
            surround_phase: 0.0,
        };
        state.apply(EffectSettings::default());
        state
    }

    fn update_sample_rate(&mut self, sample_rate: u32) {
        if self.sample_rate == sample_rate {
            return;
        }
        self.sample_rate = sample_rate.max(1);
        let current = self.settings.clone();
        self.reverb.configure(self.sample_rate, &current.reverb_mode);
        self.apply(current);
    }

    fn apply(&mut self, mut settings: EffectSettings) {
        settings.eq.resize(10, 0.0);
        settings.bass = settings.bass.clamp(-12.0, 12.0);
        settings.width = settings.width.clamp(-100.0, 100.0);
        settings.reverb = settings.reverb.clamp(0.0, 100.0);
        settings.input_gain = settings.input_gain.clamp(0.0, 2.0);
        settings.pitch = settings.pitch.clamp(0.5, 1.5);
        settings.surround_speed = settings.surround_speed.clamp(20.0, 100.0);
        settings.surround_radius = settings.surround_radius.clamp(1.0, 30.0);
        if self.settings.reverb_mode != settings.reverb_mode {
            self.reverb.configure(self.sample_rate, &settings.reverb_mode);
        }
        self.reverb.wet = settings.reverb / 100.0 * 0.42;
        for channel_filters in &mut self.filters {
            for (index, filter) in channel_filters.iter_mut().enumerate() {
                let gain = settings.eq[index] + if index == 0 { settings.bass } else { 0.0 };
                filter.update(self.sample_rate, crate::player::EQ_FREQUENCIES[index], gain);
            }
        }
        self.settings = settings;
    }

    fn process(&mut self, left: f32, right: f32, stereo: bool) -> (f32, f32) {
        if self.settings.bypass {
            return (left, right);
        }
        let input_gain = self.settings.input_gain;
        let mut processed_left = left * input_gain;
        let mut processed_right = (if stereo { right } else { left }) * input_gain;
        for filter in &mut self.filters[0] {
            processed_left = filter.process(processed_left);
        }
        if stereo {
            for filter in &mut self.filters[1] {
                processed_right = filter.process(processed_right);
            }
        }

        if stereo {
            let mid = (processed_left + processed_right) * 0.5;
            let side = (processed_left - processed_right) * 0.5 * (1.0 + self.settings.width / 100.0);
            processed_left = mid + side;
            processed_right = mid - side;
        }

        if self.settings.loudness {
            processed_left = processed_left / (1.0 + 0.22 * processed_left.abs());
            processed_right = processed_right / (1.0 + 0.22 * processed_right.abs());
        }

        let reverb_input = if stereo {
            (processed_left + processed_right) * 0.5
        } else {
            processed_left
        };
        let wet = if self.settings.reverb_mode == "none" {
            0.0
        } else {
            self.reverb.process(reverb_input)
        };
        let mut wet_left = wet;
        let mut wet_right = wet;
        if stereo && self.settings.reverb_mode == "stereo" {
            wet_left += wet * 0.12;
            wet_right -= wet * 0.12;
        }

        processed_left += wet_left;
        processed_right += wet_right;

        if stereo && self.settings.surround_enabled {
            let interval_ms = (101.0 - self.settings.surround_speed).max(8.0);
            let degrees_per_frame = 1000.0 / interval_ms / self.sample_rate as f32;
            self.surround_phase = (self.surround_phase + degrees_per_frame) % 360.0;
            let radians = self.surround_phase.to_radians();
            let pan = radians.sin() * (self.settings.surround_radius / 30.0) * 0.78;
            if pan > 0.0 {
                processed_left *= 1.0 - pan;
            } else {
                processed_right *= 1.0 + pan;
            }
        }

        (processed_left, processed_right)
    }
}

impl PcmBuffer {
    fn new() -> Self {
        Self {
            samples: Vec::new(),
            channels: 0,
            source_rate: 0,
            source_pos: 0.0,
            duration_ms: 0,
        }
    }

    fn reset(&mut self, samples: Vec<f32>, channels: usize, source_rate: u32) {
        self.samples = samples;
        self.channels = channels.max(1);
        self.source_rate = source_rate.max(1);
        self.source_pos = 0.0;
        self.duration_ms = self.total_frames() * 1000 / u64::from(self.source_rate.max(1));
    }

    fn append(&mut self, samples: &[f32], channels: usize, source_rate: u32) {
        if channels == 0 || source_rate == 0 {
            return;
        }
        if self.samples.is_empty() {
            self.reset(samples.to_vec(), channels, source_rate);
            return;
        }
        if self.channels != channels || self.source_rate != source_rate {
            return;
        }
        self.samples.extend_from_slice(samples);
        self.duration_ms = self.total_frames() * 1000 / u64::from(self.source_rate.max(1));
    }

    fn total_frames(&self) -> u64 {
        if self.channels == 0 {
            return 0;
        }
        (self.samples.len() / self.channels) as u64
    }

    fn position_ms(&self) -> u64 {
        if self.source_rate == 0 {
            return 0;
        }
        ((self.source_pos * 1000.0) / f64::from(self.source_rate)) as u64
    }

    fn seek_ms(&mut self, position_ms: u64) {
        if self.source_rate == 0 {
            return;
        }
        let target = position_ms as f64 * f64::from(self.source_rate) / 1000.0;
        self.source_pos = target.clamp(0.0, self.total_frames() as f64);
    }
}

enum StreamCommand {
    Play,
    Pause,
}

pub struct PcmOutput {
    buffer: Arc<Mutex<PcmBuffer>>,
    playing: Arc<AtomicBool>,
    volume: Arc<AtomicU32>,
    rate: Arc<AtomicU32>,
    effects: Arc<Mutex<EffectState>>,
    stream_ready: AtomicBool,
    init_lock: Mutex<()>,
    stream_tx: Mutex<Option<mpsc::Sender<StreamCommand>>>,
}

impl PcmOutput {
    pub fn new() -> Result<Self, PlayerError> {
        Ok(Self {
            buffer: Arc::new(Mutex::new(PcmBuffer::new())),
            playing: Arc::new(AtomicBool::new(false)),
            volume: Arc::new(AtomicU32::new((0.68f32).to_bits())),
            rate: Arc::new(AtomicU32::new((1.0f32).to_bits())),
            effects: Arc::new(Mutex::new(EffectState::new(48_000))),
            stream_ready: AtomicBool::new(false),
            init_lock: Mutex::new(()),
            stream_tx: Mutex::new(None),
        })
    }

    pub fn ensure_started(&self) -> Result<(), PlayerError> {
        if self.stream_ready.load(Ordering::Acquire) {
            return Ok(());
        }
        let _guard = self
            .init_lock
            .lock()
            .map_err(|_| PlayerError::Output("音频初始化锁损坏".into()))?;
        if self.stream_ready.load(Ordering::Acquire) {
            return Ok(());
        }

        let (cmd_tx, cmd_rx) = mpsc::channel::<StreamCommand>();
        let (init_tx, init_rx) = mpsc::sync_channel::<Result<(), PlayerError>>(1);
        let buffer = Arc::clone(&self.buffer);
        let playing = Arc::clone(&self.playing);
        let volume = Arc::clone(&self.volume);
        let rate = Arc::clone(&self.rate);
        let effects = Arc::clone(&self.effects);

        std::thread::Builder::new()
            .name("mosheng-audio-stream".into())
            .spawn(move || {
                let build_result = (|| -> Result<cpal::Stream, PlayerError> {
                    let host = cpal::default_host();
                    let device = host
                        .default_output_device()
                        .ok_or_else(|| PlayerError::Output("没有可用的音频输出设备".into()))?;

                    let supported = match device.default_output_config() {
                        Ok(config) => config,
                        Err(_) => device
                            .supported_output_configs()
                            .map_err(|error| PlayerError::Output(error.to_string()))?
                            .find(|config| {
                                matches!(
                                    config.sample_format(),
                                    cpal::SampleFormat::F32
                                        | cpal::SampleFormat::I16
                                        | cpal::SampleFormat::U16
                                )
                            })
                            .ok_or_else(|| PlayerError::Output("音频设备没有可用的输出格式".into()))?
                            .with_max_sample_rate(),
                    };

                    let sample_format = supported.sample_format();
                    let config: StreamConfig = supported.into();
                    let output_rate = config.sample_rate.0.max(1);
                    let output_channels = config.channels.max(1);

                    if let Ok(mut fx) = effects.lock() {
                        fx.update_sample_rate(output_rate);
                    }

                    let callback_state = OutputCallbackState {
                        buffer,
                        playing,
                        volume,
                        rate,
                        effects,
                        output_rate,
                        output_channels,
                    };

                    let stream = match sample_format {
                        cpal::SampleFormat::F32 => device
                            .build_output_stream(
                                &config,
                                move |data: &mut [f32], _| {
                                    write_output(data, &callback_state);
                                },
                                |error| {
                                    tracing::error!(%error, "cpal output stream error");
                                },
                                None,
                            )
                            .map_err(|error| PlayerError::Output(error.to_string()))?,
                        cpal::SampleFormat::I16 => {
                            let mut scratch = Vec::new();
                            device
                                .build_output_stream(
                                    &config,
                                    move |data: &mut [i16], _| {
                                        if scratch.len() != data.len() {
                                            scratch.resize(data.len(), 0.0);
                                        }
                                        write_output(&mut scratch, &callback_state);
                                        for (dst, &src) in data.iter_mut().zip(scratch.iter()) {
                                            *dst = (src.clamp(-1.0, 1.0) * f32::from(i16::MAX)) as i16;
                                        }
                                    },
                                    |error| {
                                        tracing::error!(%error, "cpal output stream error");
                                    },
                                    None,
                                )
                                .map_err(|error| PlayerError::Output(error.to_string()))?
                        }
                        cpal::SampleFormat::U16 => {
                            let mut scratch = Vec::new();
                            device
                                .build_output_stream(
                                    &config,
                                    move |data: &mut [u16], _| {
                                        if scratch.len() != data.len() {
                                            scratch.resize(data.len(), 0.0);
                                        }
                                        write_output(&mut scratch, &callback_state);
                                        for (dst, &src) in data.iter_mut().zip(scratch.iter()) {
                                            *dst = ((src.clamp(-1.0, 1.0) * 0.5 + 0.5)
                                                * f32::from(u16::MAX))
                                                as u16;
                                        }
                                    },
                                    |error| {
                                        tracing::error!(%error, "cpal output stream error");
                                    },
                                    None,
                                )
                                .map_err(|error| PlayerError::Output(error.to_string()))?
                        }
                        other => {
                            return Err(PlayerError::Output(format!(
                                "不支持的音频采样格式: {:?}",
                                other
                            )));
                        }
                    };

                    stream
                        .play()
                        .map_err(|error| PlayerError::Output(error.to_string()))?;
                    Ok(stream)
                })();

                match build_result {
                    Ok(stream) => {
                        let _ = init_tx.send(Ok(()));
                        // 暂停时真正调用 stream.pause() 释放硬件音频通路进入省电休眠，恢复播放时再 stream.play()
                        while let Ok(cmd) = cmd_rx.recv() {
                            match cmd {
                                StreamCommand::Play => {
                                    let _ = stream.play();
                                }
                                StreamCommand::Pause => {
                                    let _ = stream.pause();
                                }
                            }
                        }
                    }
                    Err(error) => {
                        let _ = init_tx.send(Err(error));
                    }
                }
            })
            .map_err(|error| PlayerError::Output(error.to_string()))?;

        init_rx
            .recv()
            .map_err(|_| PlayerError::Output("音频线程初始化中止".into()))??;

        if let Ok(mut tx) = self.stream_tx.lock() {
            *tx = Some(cmd_tx);
        }
        self.stream_ready.store(true, Ordering::Release);
        Ok(())
    }

    fn send_stream_command(&self, cmd: StreamCommand) {
        if let Ok(guard) = self.stream_tx.lock() {
            if let Some(tx) = guard.as_ref() {
                let _ = tx.send(cmd);
            }
        }
    }

    pub fn reset(&self, samples: Vec<f32>, channels: usize, source_rate: u32) {
        if let Ok(mut buffer) = self.buffer.lock() {
            buffer.reset(samples, channels, source_rate);
        }
        self.playing.store(false, Ordering::Release);
    }

    pub fn append(&self, samples: &[f32], channels: usize, source_rate: u32) {
        if let Ok(mut buffer) = self.buffer.lock() {
            buffer.append(samples, channels, source_rate);
        }
    }

    pub fn clear(&self) {
        if let Ok(mut buffer) = self.buffer.lock() {
            buffer.samples.clear();
            buffer.channels = 0;
            buffer.source_rate = 0;
            buffer.source_pos = 0.0;
            buffer.duration_ms = 0;
        }
        self.playing.store(false, Ordering::Release);
        self.send_stream_command(StreamCommand::Pause);
    }

    pub fn play(&self) {
        self.playing.store(true, Ordering::Release);
        self.send_stream_command(StreamCommand::Play);
    }

    pub fn pause(&self) {
        self.playing.store(false, Ordering::Release);
        self.send_stream_command(StreamCommand::Pause);
    }

    pub fn seek_ms(&self, position_ms: u64) {
        if let Ok(mut buffer) = self.buffer.lock() {
            buffer.seek_ms(position_ms);
        }
    }

    pub fn position_ms(&self) -> u64 {
        self.buffer
            .lock()
            .map(|buffer| buffer.position_ms())
            .unwrap_or(0)
    }

    pub fn duration_ms(&self) -> u64 {
        self.buffer
            .lock()
            .map(|buffer| buffer.duration_ms)
            .unwrap_or(0)
    }

    pub fn set_volume(&self, volume: f32) {
        self.volume
            .store(volume.clamp(0.0, 1.0).to_bits(), Ordering::Release);
    }

    pub fn set_rate(&self, rate: f32) {
        self.rate
            .store(rate.clamp(0.25, 4.0).to_bits(), Ordering::Release);
    }

    pub fn set_effects(&self, effects: EffectSettings) {
        if let Ok(mut state) = self.effects.lock() {
            state.apply(effects);
        }
    }
}

struct OutputCallbackState {
    buffer: Arc<Mutex<PcmBuffer>>,
    playing: Arc<AtomicBool>,
    volume: Arc<AtomicU32>,
    rate: Arc<AtomicU32>,
    effects: Arc<Mutex<EffectState>>,
    output_rate: u32,
    output_channels: u16,
}

fn write_output(data: &mut [f32], state: &OutputCallbackState) {
    data.fill(0.0);
    if !state.playing.load(Ordering::Acquire) {
        return;
    }

    let Ok(mut buffer) = state.buffer.lock() else {
        return;
    };
    let Ok(mut effects) = state.effects.lock() else {
        return;
    };
    if buffer.channels == 0 || buffer.source_rate == 0 || state.output_channels == 0 {
        return;
    }

    let volume = f32::from_bits(state.volume.load(Ordering::Acquire));
    let playback_rate = f64::from(f32::from_bits(state.rate.load(Ordering::Acquire)));
    let step = f64::from(buffer.source_rate) * playback_rate / f64::from(state.output_rate);
    let frames = data.len() / state.output_channels as usize;
    let total_frames = buffer.total_frames() as usize;
    if total_frames == 0 {
        return;
    }

    for frame in 0..frames {
        let pos = buffer.source_pos;
        if pos < 0.0 || pos >= total_frames as f64 {
            break;
        }
        let base_frame = pos.floor() as usize;
        let frac = (pos - base_frame as f64) as f32;
        let next_frame = (base_frame + 1).min(total_frames - 1);
        let base_index = base_frame * buffer.channels;
        let next_index = next_frame * buffer.channels;
        let left0 = buffer.samples.get(base_index).copied().unwrap_or(0.0);
        let left1 = buffer.samples.get(next_index).copied().unwrap_or(left0);
        let left = left0 + (left1 - left0) * frac;
        let right = if buffer.channels > 1 {
            let right0 = buffer.samples.get(base_index + 1).copied().unwrap_or(0.0);
            let right1 = buffer.samples.get(next_index + 1).copied().unwrap_or(right0);
            right0 + (right1 - right0) * frac
        } else {
            left
        };
        let (processed_left, processed_right) = effects.process(left, right, buffer.channels > 1);
        for channel in 0..state.output_channels as usize {
            let sample = if channel == 0 {
                processed_left
            } else {
                processed_right
            };
            data[frame * state.output_channels as usize + channel] = sample * volume;
        }
        buffer.source_pos += step;
    }
}
