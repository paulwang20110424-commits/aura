use crate::dsp::compute_rms;
use std::collections::VecDeque;
use std::sync::Mutex;

struct BufferInner {
    active_gen_id: u64,
    queue: VecDeque<f32>,
    last_output_rms: f32,
    sample_rate: u32,
}

/// Generation-tagged instant-flush audio output buffer.
///
/// Guarantees true barge-in:
/// 1. Any chunk tagged with a stale `gen_id != active_gen_id` is dropped immediately.
/// 2. `flush_and_advance(new_gen_id)` wipes every queued sample in O(1)/O(N) without
///    lowering volume or waiting for the previous utterance to finish draining.
pub struct PlaybackBuffer {
    inner: Mutex<BufferInner>,
}

impl Default for PlaybackBuffer {
    fn default() -> Self {
        Self::new(24_000)
    }
}

impl PlaybackBuffer {
    pub fn new(sample_rate: u32) -> Self {
        Self {
            inner: Mutex::new(BufferInner {
                active_gen_id: 0,
                queue: VecDeque::with_capacity(sample_rate as usize * 4),
                last_output_rms: 0.0,
                sample_rate,
            }),
        }
    }

    pub fn sample_rate(&self) -> u32 {
        self.inner.lock().expect("playback mutex").sample_rate
    }

    pub fn active_generation_id(&self) -> u64 {
        self.inner.lock().expect("playback mutex").active_gen_id
    }

    /// Pushes decoded PCM samples ONLY if `gen_id` matches the active generation.
    /// Returns `false` if the chunk was stale and discarded.
    pub fn push_pcm(&self, gen_id: u64, samples: &[f32]) -> bool {
        let mut inner = self.inner.lock().expect("playback mutex");
        if gen_id != inner.active_gen_id {
            return false;
        }
        inner.queue.extend(samples.iter().copied());
        true
    }

    /// Immediately flushes all queued audio and advances the accepted generation ID.
    /// Returns the number of stale samples discarded.
    pub fn flush_and_advance(&self, new_gen_id: u64) -> usize {
        let mut inner = self.inner.lock().expect("playback mutex");
        let dropped = inner.queue.len();
        inner.queue.clear();
        inner.active_gen_id = new_gen_id;
        inner.last_output_rms = 0.0;
        dropped
    }

    /// Pulls audio samples for the native speaker callback, outputting exact
    /// silence (`0.0`) immediately when empty or flushed.
    pub fn drain_into(&self, out: &mut [f32]) -> f32 {
        let mut inner = self.inner.lock().expect("playback mutex");
        for sample in out.iter_mut() {
            *sample = inner.queue.pop_front().unwrap_or(0.0);
        }
        let rms = compute_rms(out);
        inner.last_output_rms = rms;
        rms
    }

    pub fn last_output_rms(&self) -> f32 {
        self.inner.lock().expect("playback mutex").last_output_rms
    }

    pub fn queued_samples(&self) -> usize {
        self.inner.lock().expect("playback mutex").queue.len()
    }

    pub fn is_playing(&self) -> bool {
        !self.inner.lock().expect("playback mutex").queue.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn barge_in_flushes_immediately_and_rejects_stale_chunks() {
        let buf = PlaybackBuffer::new(24_000);
        buf.flush_and_advance(1);
        assert!(buf.push_pcm(1, &[0.5; 4800]));
        assert_eq!(buf.queued_samples(), 4800);

        // User interrupts -> advance to generation 2
        let dropped = buf.flush_and_advance(2);
        assert_eq!(dropped, 4800);
        assert_eq!(buf.queued_samples(), 0);
        assert!(!buf.is_playing());

        // Late chunk from cancelled generation 1 MUST be dropped
        assert!(!buf.push_pcm(1, &[0.9; 1200]));
        assert_eq!(buf.queued_samples(), 0);

        // New generation 2 audio plays immediately
        assert!(buf.push_pcm(2, &[0.25; 600]));
        let mut speaker_out = vec![1.0; 600];
        let rms = buf.drain_into(&mut speaker_out);
        assert!((rms - 0.25).abs() < 0.001);
    }
}
