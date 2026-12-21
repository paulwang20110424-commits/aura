use crate::dsp::linear_resample;
use crate::playback::PlaybackBuffer;
use crate::state::{AudioDeviceInfo, VoiceError};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{SampleFormat, Stream};
use std::sync::Arc;

/// Wrapper holding an active `cpal::Stream`. Dropping it stops audio I/O cleanly.
pub struct AudioStreamHandle {
    _stream: Stream,
}

// `cpal::Stream` is intentionally `!Send` on some platforms; encapsulate creation/drop carefully.
unsafe impl Send for AudioStreamHandle {}

pub fn list_input_devices() -> Vec<AudioDeviceInfo> {
    let host = cpal::default_host();
    let default_name = host.default_input_device().and_then(|d| d.name().ok());

    let Ok(devices) = host.input_devices() else {
        return Vec::new();
    };

    devices
        .enumerate()
        .filter_map(|(idx, device)| {
            let name = device.name().ok()?;
            let cfg = device.default_input_config().ok()?;
            Some(AudioDeviceInfo {
                id: format!("in:{idx}:{name}"),
                is_default: default_name.as_deref() == Some(name.as_str()),
                name,
                sample_rate: cfg.sample_rate().0,
                channels: cfg.channels(),
            })
        })
        .collect()
}

pub fn start_input_stream<F>(
    device_id: Option<&str>,
    mut on_mono_samples: F,
) -> Result<(AudioStreamHandle, String, u32), VoiceError>
where
    F: FnMut(&[f32], u32) + Send + 'static,
{
    let host = cpal::default_host();
    let device = match device_id.filter(|id| !id.trim().is_empty()) {
        Some(target_id) => host
            .input_devices()
            .map_err(|e| VoiceError::Device(e.to_string()))?
            .enumerate()
            .find(|(idx, dev)| {
                dev.name()
                    .map(|n| format!("in:{idx}:{n}") == target_id || n == target_id)
                    .unwrap_or(false)
            })
            .map(|(_, dev)| dev)
            .ok_or_else(|| VoiceError::Device(format!("Microphone '{target_id}' not found.")))?,
        None => host
            .default_input_device()
            .ok_or_else(|| VoiceError::Device("No default microphone device available.".to_string()))?,
    };

    let dev_name = device.name().unwrap_or_else(|_| "Default Microphone".to_string());
    let supported = device
        .default_input_config()
        .map_err(|e| VoiceError::Device(e.to_string()))?;
    let sample_rate = supported.sample_rate().0;
    let channels = supported.channels() as usize;
    let fmt = supported.sample_format();
    let config: cpal::StreamConfig = supported.into();

    let err_fn = |err| {
        tracing::warn!("Audio input stream error: {err}");
    };

    let stream = match fmt {
        SampleFormat::F32 => device.build_input_stream(
            &config,
            move |data: &[f32], _| {
                let mono = downmix_f32(data, channels);
                on_mono_samples(&mono, sample_rate);
            },
            err_fn,
            None,
        ),
        SampleFormat::I16 => device.build_input_stream(
            &config,
            move |data: &[i16], _| {
                let f32_buf: Vec<f32> = data.iter().map(|&s| s as f32 / i16::MAX as f32).collect();
                let mono = downmix_f32(&f32_buf, channels);
                on_mono_samples(&mono, sample_rate);
            },
            err_fn,
            None,
        ),
        SampleFormat::U16 => device.build_input_stream(
            &config,
            move |data: &[u16], _| {
                let f32_buf: Vec<f32> = data
                    .iter()
                    .map(|&s| (s as f32 / u16::MAX as f32) * 2.0 - 1.0)
                    .collect();
                let mono = downmix_f32(&f32_buf, channels);
                on_mono_samples(&mono, sample_rate);
            },
            err_fn,
            None,
        ),
        other => {
            return Err(VoiceError::Device(format!(
                "Unsupported microphone sample format: {other:?}"
            )));
        }
    }
    .map_err(|e| VoiceError::Device(format!("Failed to open microphone: {e}")))?;

    stream
        .play()
        .map_err(|e| VoiceError::Device(format!("Failed to start microphone capture: {e}")))?;

    Ok((AudioStreamHandle { _stream: stream }, dev_name, sample_rate))
}

pub fn start_output_stream(
    playback: Arc<PlaybackBuffer>,
) -> Result<(AudioStreamHandle, u32), VoiceError> {
    let host = cpal::default_host();
    let device = host
        .default_output_device()
        .ok_or_else(|| VoiceError::Device("No default speaker output device available.".to_string()))?;

    let supported = device
        .default_output_config()
        .map_err(|e| VoiceError::Device(e.to_string()))?;
    let out_rate = supported.sample_rate().0;
    let channels = supported.channels() as usize;
    let fmt = supported.sample_format();
    let src_rate = playback.sample_rate();
    let config: cpal::StreamConfig = supported.into();

    let err_fn = |err| {
        tracing::warn!("Audio output stream error: {err}");
    };

    let fill_mono = {
        let pb = Arc::clone(&playback);
        move |frames: usize| -> Vec<f32> {
            if src_rate == out_rate {
                let mut mono = vec![0.0; frames];
                pb.drain_into(&mut mono);
                mono
            } else {
                let src_frames =
                    ((frames as f64) * (src_rate as f64) / (out_rate as f64)).ceil() as usize;
                let mut src = vec![0.0; src_frames.max(1)];
                pb.drain_into(&mut src);
                let mut resampled = linear_resample(&src, src_rate, out_rate);
                resampled.truncate(frames);
                while resampled.len() < frames {
                    resampled.push(0.0);
                }
                resampled
            }
        }
    };

    let stream = match fmt {
        SampleFormat::F32 => device.build_output_stream(
            &config,
            move |data: &mut [f32], _| {
                let frames = data.len() / channels.max(1);
                let mono = fill_mono(frames);
                for (i, frame) in data.chunks_exact_mut(channels.max(1)).enumerate() {
                    let s = mono.get(i).copied().unwrap_or(0.0);
                    for ch in frame {
                        *ch = s;
                    }
                }
            },
            err_fn,
            None,
        ),
        SampleFormat::I16 => device.build_output_stream(
            &config,
            move |data: &mut [i16], _| {
                let frames = data.len() / channels.max(1);
                let mono = fill_mono(frames);
                for (i, frame) in data.chunks_exact_mut(channels.max(1)).enumerate() {
                    let q = (mono.get(i).copied().unwrap_or(0.0).clamp(-1.0, 1.0)
                        * i16::MAX as f32) as i16;
                    for ch in frame {
                        *ch = q;
                    }
                }
            },
            err_fn,
            None,
        ),
        other => {
            return Err(VoiceError::Device(format!(
                "Unsupported speaker sample format: {other:?}"
            )));
        }
    }
    .map_err(|e| VoiceError::Device(format!("Failed to open speaker output: {e}")))?;

    stream
        .play()
        .map_err(|e| VoiceError::Device(format!("Failed to start speaker output: {e}")))?;

    Ok((AudioStreamHandle { _stream: stream }, out_rate))
}

fn downmix_f32(interleaved: &[f32], channels: usize) -> Vec<f32> {
    if channels <= 1 {
        return interleaved.to_vec();
    }
    interleaved
        .chunks_exact(channels)
        .map(|frame| frame.iter().sum::<f32>() / channels as f32)
        .collect()
}
