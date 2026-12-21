use crate::types::{ScreenRegion, VisionError};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::imageops::FilterType;
use image::{ColorType, ImageEncoder, ImageReader};
use std::io::Cursor;

pub struct ProcessedFrame {
    pub jpeg_bytes: Vec<u8>,
    pub data_base64: String,
    pub width: u32,
    pub height: u32,
    pub thumbnail_16x16: Vec<u8>,
}

/// Decodes raw PNG/JPEG bytes, downscales to `max_dim` preserving aspect ratio,
/// compresses as JPEG at `jpeg_quality`, and produces a 16x16 grayscale
/// fingerprint for perceptual change detection.
pub fn process_image_bytes(
    raw: &[u8],
    max_dim: u32,
    jpeg_quality: u8,
) -> Result<ProcessedFrame, VisionError> {
    let reader = ImageReader::new(Cursor::new(raw))
        .with_guessed_format()
        .map_err(|e| VisionError::Image(e.to_string()))?;
    let decoded = reader
        .decode()
        .map_err(|e| VisionError::Image(format!("Failed to decode image: {e}")))?;

    let target_max = max_dim.clamp(128, 4096);
    let (w, h) = (decoded.width(), decoded.height());
    let resized = if w.max(h) > target_max {
        decoded.resize(target_max, target_max, FilterType::Triangle)
    } else {
        decoded
    };

    let (out_w, out_h) = (resized.width(), resized.height());
    let rgb = resized.to_rgb8();
    let mut jpeg_bytes = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut jpeg_bytes, jpeg_quality.clamp(35, 95));
    encoder
        .encode(&rgb, out_w, out_h, ColorType::Rgb8.into())
        .map_err(|e| VisionError::Image(format!("JPEG encode failed: {e}")))?;

    let thumb = resized
        .resize_exact(16, 16, FilterType::Nearest)
        .to_luma8()
        .into_raw();

    Ok(ProcessedFrame {
        data_base64: BASE64.encode(&jpeg_bytes),
        jpeg_bytes,
        width: out_w,
        height: out_h,
        thumbnail_16x16: thumb,
    })
}

/// Crops an encoded image to a clamped region and returns PNG bytes.
pub fn crop_image_region(raw: &[u8], region: ScreenRegion) -> Result<Vec<u8>, VisionError> {
    let reader = ImageReader::new(Cursor::new(raw))
        .with_guessed_format()
        .map_err(|e| VisionError::Image(e.to_string()))?;
    let decoded = reader
        .decode()
        .map_err(|e| VisionError::Image(format!("Failed to decode image for crop: {e}")))?;

    let max_w = decoded.width();
    let max_h = decoded.height();
    let x = region.x.min(max_w.saturating_sub(1));
    let y = region.y.min(max_h.saturating_sub(1));
    let w = region.width.max(1).min(max_w - x);
    let h = region.height.max(1).min(max_h - y);

    let cropped = decoded.crop_imm(x, y, w, h).to_rgba8();
    let mut png_bytes = Vec::new();
    PngEncoder::new(&mut png_bytes)
        .write_image(&cropped, w, h, ColorType::Rgba8.into())
        .map_err(|e| VisionError::Image(format!("PNG encode failed: {e}")))?;
    Ok(png_bytes)
}

/// Tracks the last forwarded 16x16 grayscale thumbnail so static camera/screen
/// frames are skipped instead of flooding AI providers.
#[derive(Debug, Default)]
pub struct ChangeDetector {
    last_thumb: Option<Vec<u8>>,
}

impl ChangeDetector {
    pub fn new() -> Self {
        Self { last_thumb: None }
    }

    pub fn reset(&mut self) {
        self.last_thumb = None;
    }

    /// Computes normalized mean absolute luminance difference (`0.0..=1.0`).
    /// Returns `(should_forward, change_score)`.
    pub fn should_forward(&mut self, current: &[u8], threshold: f32, force: bool) -> (bool, f32) {
        let Some(prev) = &self.last_thumb else {
            self.last_thumb = Some(current.to_vec());
            return (true, 1.0);
        };
        if prev.len() != current.len() || current.is_empty() {
            self.last_thumb = Some(current.to_vec());
            return (true, 1.0);
        }

        let total_diff: f32 = prev
            .iter()
            .zip(current.iter())
            .map(|(a, b)| (*a as f32 - *b as f32).abs() / 255.0)
            .sum();
        let score = total_diff / current.len() as f32;

        if force || score >= threshold {
            self.last_thumb = Some(current.to_vec());
            (true, score)
        } else {
            (false, score)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb};

    fn make_solid_png(w: u32, h: u32, rgb: [u8; 3]) -> Vec<u8> {
        let img = ImageBuffer::from_fn(w, h, |_, _| Rgb(rgb));
        let mut out = Vec::new();
        PngEncoder::new(&mut out)
            .write_image(&img, w, h, ColorType::Rgb8.into())
            .unwrap();
        out
    }

    #[test]
    fn downscales_and_compresses_to_valid_jpeg() {
        let big = make_solid_png(1600, 800, [40, 120, 220]);
        let processed = process_image_bytes(&big, 800, 75).unwrap();
        assert_eq!(processed.width, 800);
        assert_eq!(processed.height, 400);
        assert_eq!(&processed.jpeg_bytes[0..2], &[0xFF, 0xD8]); // JPEG SOI
        assert_eq!(processed.thumbnail_16x16.len(), 256);
    }

    #[test]
    fn change_detector_skips_identical_frames_and_forwards_changes() {
        let mut detector = ChangeDetector::new();
        let frame_a = vec![40u8; 256];
        let frame_a_jitter = vec![42u8; 256];
        let frame_b = vec![200u8; 256];

        assert_eq!(detector.should_forward(&frame_a, 0.06, false), (true, 1.0));
        let (fwd_same, score_same) = detector.should_forward(&frame_a_jitter, 0.06, false);
        assert!(!fwd_same);
        assert!(score_same < 0.02);

        let (fwd_changed, score_changed) = detector.should_forward(&frame_b, 0.06, false);
        assert!(fwd_changed);
        assert!(score_changed > 0.5);
    }

    #[test]
    fn crop_clamps_out_of_bounds_region() {
        let png = make_solid_png(200, 100, [10, 20, 30]);
        let cropped = crop_image_region(
            &png,
            ScreenRegion {
                x: 150,
                y: 80,
                width: 400,
                height: 300,
            },
        )
        .unwrap();
        let decoded = ImageReader::new(Cursor::new(cropped))
            .with_guessed_format()
            .unwrap()
            .decode()
            .unwrap();
        assert_eq!(decoded.width(), 50);
        assert_eq!(decoded.height(), 20);
    }
}
