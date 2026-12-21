use std::f32::consts::PI;

/// 1st-order high-pass filter rejecting DC offset and low-frequency fan/desk hum.
#[derive(Debug, Clone)]
pub struct HighPassFilter {
    alpha: f32,
    prev_in: f32,
    prev_out: f32,
}

impl HighPassFilter {
    pub fn new(cutoff_hz: f32, sample_rate: f32) -> Self {
        let rc = 1.0 / (2.0 * PI * cutoff_hz.max(10.0));
        let dt = 1.0 / sample_rate.max(1.0);
        let alpha = rc / (rc + dt);
        Self {
            alpha,
            prev_in: 0.0,
            prev_out: 0.0,
        }
    }

    pub fn process_in_place(&mut self, samples: &mut [f32]) {
        for s in samples.iter_mut() {
            let x = *s;
            let y = self.alpha * (self.prev_out + x - self.prev_in);
            self.prev_in = x;
            self.prev_out = y;
            *s = y;
        }
    }
}

pub fn compute_rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let sum_sq: f32 = samples.iter().map(|s| s * s).sum();
    (sum_sq / samples.len() as f32).sqrt()
}

pub fn compute_zero_crossing_rate(samples: &[f32]) -> f32 {
    if samples.len() < 2 {
        return 0.0;
    }
    let mut crossings = 0usize;
    for pair in samples.windows(2) {
        if (pair[0] >= 0.0) != (pair[1] >= 0.0) {
            crossings += 1;
        }
    }
    crossings as f32 / (samples.len() - 1) as f32
}

/// Downsamples/aggregates audio frames into normalized `[0.0, 1.0]` UI waveform bars.
pub fn compute_waveform_bars(samples: &[f32], bars: usize) -> Vec<f32> {
    if bars == 0 {
        return Vec::new();
    }
    if samples.is_empty() {
        return vec![0.0; bars];
    }
    let chunk = (samples.len() / bars).max(1);
    (0..bars)
        .map(|i| {
            let start = i * chunk;
            if start >= samples.len() {
                return 0.0;
            }
            let end = ((i + 1) * chunk).min(samples.len());
            (compute_rms(&samples[start..end]) * 4.5).clamp(0.0, 1.0)
        })
        .collect()
}

/// Linear interpolation resampler suitable for cross-platform speech rates (16k/24k/44.1k/48k).
pub fn linear_resample(samples: &[f32], from_rate: u32, to_rate: u32) -> Vec<f32> {
    if samples.is_empty() || from_rate == 0 || to_rate == 0 || from_rate == to_rate {
        return samples.to_vec();
    }
    let ratio = from_rate as f64 / to_rate as f64;
    let out_len = ((samples.len() as f64) / ratio).ceil().max(1.0) as usize;
    let mut out = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let src_pos = i as f64 * ratio;
        let idx = src_pos.floor() as usize;
        if idx >= samples.len() - 1 {
            out.push(*samples.last().unwrap_or(&0.0));
        } else {
            let frac = (src_pos - idx as f64) as f32;
            let a = samples[idx];
            let b = samples[idx + 1];
            out.push(a + (b - a) * frac);
        }
    }
    out
}

pub fn encode_pcm16_le(samples: &[f32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(samples.len() * 2);
    for &s in samples {
        let clamped = s.clamp(-1.0, 1.0);
        let q = (clamped * i16::MAX as f32) as i16;
        out.extend_from_slice(&q.to_le_bytes());
    }
    out
}

pub fn decode_pcm16_le(bytes: &[u8]) -> Vec<f32> {
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for chunk in bytes.chunks_exact(2) {
        let q = i16::from_le_bytes([chunk[0], chunk[1]]);
        out.push(q as f32 / i16::MAX as f32);
    }
    out
}

/// Encodes mono PCM16 WAV bytes (standard RIFF/WAVE header) for STT multipart upload.
pub fn encode_wav_pcm16(samples: &[f32], sample_rate: u32) -> Vec<u8> {
    let pcm = encode_pcm16_le(samples);
    let data_len = pcm.len() as u32;
    let byte_rate = sample_rate * 2;
    let mut wav = Vec::with_capacity(44 + pcm.len());
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36 + data_len).to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes()); // PCM chunk size
    wav.extend_from_slice(&1u16.to_le_bytes()); // PCM format
    wav.extend_from_slice(&1u16.to_le_bytes()); // mono
    wav.extend_from_slice(&sample_rate.to_le_bytes());
    wav.extend_from_slice(&byte_rate.to_le_bytes());
    wav.extend_from_slice(&2u16.to_le_bytes()); // block align
    wav.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_len.to_le_bytes());
    wav.extend_from_slice(&pcm);
    wav
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VadEvent {
    Silence,
    SpeechStart,
    SpeechFrame,
    SpeechEnd,
    BargeInDetected,
}

/// Adaptive energy + zero-crossing Voice Activity Detector with noise-floor
/// tracking and simultaneous-speech echo-guarded barge-in detection.
#[derive(Debug, Clone)]
pub struct AdaptiveVad {
    sensitivity: f32,
    echo_guard_multiplier: f32,
    barge_in_enabled: bool,
    barge_in_min_speech_ms: u32,
    silence_end_ms: u32,
    noise_floor_rms: f32,
    in_speech: bool,
    silence_accum_ms: u32,
    barge_in_accum_ms: u32,
    initialized: bool,
}

impl AdaptiveVad {
    pub fn new(
        sensitivity: f32,
        echo_guard_multiplier: f32,
        barge_in_enabled: bool,
        barge_in_min_speech_ms: u32,
        silence_end_ms: u32,
    ) -> Self {
        Self {
            sensitivity: sensitivity.clamp(0.1, 0.95),
            echo_guard_multiplier: echo_guard_multiplier.clamp(1.0, 4.0),
            barge_in_enabled,
            barge_in_min_speech_ms: barge_in_min_speech_ms.max(40),
            silence_end_ms: silence_end_ms.max(150),
            noise_floor_rms: 0.005,
            in_speech: false,
            silence_accum_ms: 0,
            barge_in_accum_ms: 0,
            initialized: false,
        }
    }

    pub fn noise_floor(&self) -> f32 {
        self.noise_floor_rms
    }

    pub fn reset_utterance(&mut self) {
        self.in_speech = false;
        self.silence_accum_ms = 0;
        self.barge_in_accum_ms = 0;
    }

    /// Processes a single audio frame. `speaker_rms` reports live output volume
    /// so the detector raises its barge-in threshold during simultaneous playback.
    pub fn process_frame(
        &mut self,
        frame: &[f32],
        frame_ms: u32,
        speaker_rms: f32,
    ) -> VadEvent {
        let rms = compute_rms(frame);
        let zcr = compute_zero_crossing_rate(frame);

        if !self.initialized {
            self.noise_floor_rms = rms.clamp(0.002, 0.08);
            self.initialized = true;
        }

        // Higher sensitivity => lower multiplier above the ambient noise floor.
        let snr_factor = 4.6 - (self.sensitivity * 3.0);
        let base_threshold = (self.noise_floor_rms * snr_factor).max(0.012);
        let voice_like_zcr = (0.01..=0.45).contains(&zcr);

        let speaker_active = speaker_rms > 0.008;
        if speaker_active && self.barge_in_enabled {
            let barge_threshold =
                (base_threshold * self.echo_guard_multiplier).max(speaker_rms * 0.72 + 0.025);
            if rms > barge_threshold && voice_like_zcr {
                self.barge_in_accum_ms = self.barge_in_accum_ms.saturating_add(frame_ms);
                if self.barge_in_accum_ms >= self.barge_in_min_speech_ms {
                    self.barge_in_accum_ms = 0;
                    self.in_speech = true;
                    self.silence_accum_ms = 0;
                    return VadEvent::BargeInDetected;
                }
            } else {
                self.barge_in_accum_ms = self.barge_in_accum_ms.saturating_sub(frame_ms / 2);
            }
            return VadEvent::Silence;
        }

        self.barge_in_accum_ms = 0;
        let is_voice = rms > base_threshold && voice_like_zcr;

        if !self.in_speech {
            if is_voice {
                self.in_speech = true;
                self.silence_accum_ms = 0;
                return VadEvent::SpeechStart;
            }
            // Adapt noise floor smoothly while non-speech.
            let alpha = if rms < self.noise_floor_rms { 0.15 } else { 0.05 };
            self.noise_floor_rms = (self.noise_floor_rms * (1.0 - alpha) + rms * alpha)
                .clamp(0.001, 0.12);
            return VadEvent::Silence;
        }

        if is_voice {
            self.silence_accum_ms = 0;
            VadEvent::SpeechFrame
        } else {
            self.silence_accum_ms = self.silence_accum_ms.saturating_add(frame_ms);
            if self.silence_accum_ms >= self.silence_end_ms {
                self.in_speech = false;
                self.silence_accum_ms = 0;
                VadEvent::SpeechEnd
            } else {
                VadEvent::SpeechFrame
            }
        }
    }
}

/// Case-insensitive word-boundary wake-word detector. Returns the trailing
/// command with the wake phrase stripped when matched.
pub fn strip_wake_word(transcript: &str, wake_phrase: &str) -> Option<String> {
    let phrase = wake_phrase.trim().to_ascii_lowercase();
    if phrase.is_empty() {
        return Some(transcript.trim().to_string());
    }
    let trimmed = transcript.trim();
    let lower = trimmed.to_ascii_lowercase();
    let idx = lower.find(&phrase)?;

    let before_ok = idx == 0
        || !trimmed[..idx]
            .chars()
            .last()
            .map(|c| c.is_ascii_alphanumeric())
            .unwrap_or(false);
    let end = idx + phrase.len();
    let after_ok = end == trimmed.len()
        || !trimmed[end..]
            .chars()
            .next()
            .map(|c| c.is_ascii_alphanumeric())
            .unwrap_or(false);

    if !(before_ok && after_ok) {
        return None;
    }

    let remainder = trimmed[end..]
        .trim_start_matches(|c: char| c.is_whitespace() || matches!(c, ',' | ':' | '.' | '!' | '?'))
        .trim();
    Some(remainder.to_string())
}

/// Splits streaming LLM text into complete sentences/clauses so TTS can begin
/// speaking before the entire response finishes generating.
pub fn extract_speakable_sentences(buffer: &mut String, flush_all: bool) -> Vec<String> {
    let mut sentences = Vec::new();
    loop {
        let mut split_at: Option<usize> = None;
        for (i, ch) in buffer.char_indices() {
            if matches!(ch, '.' | '!' | '?' | '\n') {
                let next_idx = i + ch.len_utf8();
                let boundary_ok = ch == '\n'
                    || next_idx == buffer.len()
                    || buffer[next_idx..]
                        .chars()
                        .next()
                        .map(|c| c.is_whitespace())
                        .unwrap_or(false);
                if boundary_ok && buffer[..next_idx].trim().len() >= 6 {
                    split_at = Some(next_idx);
                    break;
                }
            }
        }
        if let Some(pos) = split_at {
            let chunk = buffer.drain(..pos).collect::<String>();
            let trimmed = chunk.trim();
            if !trimmed.is_empty() {
                sentences.push(trimmed.to_string());
            }
        } else {
            break;
        }
    }

    if flush_all {
        let tail = buffer.trim().to_string();
        buffer.clear();
        if !tail.is_empty() {
            sentences.push(tail);
        }
    }

    sentences
}

#[cfg(test)]
mod tests {
    use super::*;

    fn synth_sine(freq_hz: f32, amp: f32, sample_rate: u32, duration_ms: u32) -> Vec<f32> {
        let count = (sample_rate * duration_ms / 1000) as usize;
        (0..count)
            .map(|n| amp * (2.0 * PI * freq_hz * n as f32 / sample_rate as f32).sin())
            .collect()
    }

    #[test]
    fn background_noise_does_not_trigger_false_speech() {
        let mut vad = AdaptiveVad::new(0.55, 1.65, true, 160, 500);
        // 2 seconds of steady low-amplitude hum at 16 kHz (20ms frames)
        let frame = synth_sine(220.0, 0.025, 16_000, 20);
        for _ in 0..100 {
            let ev = vad.process_frame(&frame, 20, 0.0);
            assert!(
                matches!(ev, VadEvent::Silence | VadEvent::SpeechStart | VadEvent::SpeechFrame | VadEvent::SpeechEnd),
                "unexpected event {ev:?}"
            );
        }
        // After noise-floor adaptation, steady noise settles as Silence.
        let settled = vad.process_frame(&frame, 20, 0.0);
        assert_eq!(settled, VadEvent::Silence);
    }

    #[test]
    fn simultaneous_speech_triggers_barge_in() {
        let mut vad = AdaptiveVad::new(0.6, 1.5, true, 120, 500);
        let quiet = synth_sine(200.0, 0.004, 16_000, 20);
        for _ in 0..20 {
            vad.process_frame(&quiet, 20, 0.0);
        }
        // Speaker playing at moderate RMS, user speaks louder over it.
        let user_speech = synth_sine(440.0, 0.35, 16_000, 20);
        let mut detected = false;
        for _ in 0..10 {
            if vad.process_frame(&user_speech, 20, 0.12) == VadEvent::BargeInDetected {
                detected = true;
                break;
            }
        }
        assert!(detected, "expected barge-in detection during simultaneous speech");
    }

    #[test]
    fn wake_word_strips_prefix_cleanly() {
        assert_eq!(
            strip_wake_word("Hey AURA, what is on my screen?", "aura").as_deref(),
            Some("what is on my screen?")
        );
        assert!(strip_wake_word("The aurora borealis is bright", "aura").is_none());
    }

    #[test]
    fn sentence_chunker_streams_complete_sentences() {
        let mut buf = "Hello there. How can I help you today? I am".to_string();
        let ready = extract_speakable_sentences(&mut buf, false);
        assert_eq!(ready, vec!["Hello there.", "How can I help you today?"]);
        assert_eq!(buf, " I am");
        let tail = extract_speakable_sentences(&mut buf, true);
        assert_eq!(tail, vec!["I am"]);
    }

    #[test]
    fn wav_pcm16_has_valid_riff_header() {
        let samples = synth_sine(440.0, 0.5, 16_000, 100);
        let wav = encode_wav_pcm16(&samples, 16_000);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(wav.len(), 44 + samples.len() * 2);
    }

    #[test]
    fn resampler_changes_length_proportionally() {
        let input = synth_sine(440.0, 0.25, 48_000, 100);
        let out = linear_resample(&input, 48_000, 16_000);
        assert!((out.len() as isize - 1600).abs() <= 2);
    }
}
