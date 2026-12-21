use crate::types::{BandwidthAllocation, MobileAppLifecycle};

/// Adaptive bandwidth controller that dynamically tunes mobile camera frame rate,
/// resolution, and JPEG quality based on EWMA frame size, network RTT, and the
/// mobile OS foreground/background lifecycle state.
#[derive(Debug, Clone)]
pub struct AdaptiveBandwidthController {
    max_kbps: u32,
    ewma_frame_bytes: f64,
    ewma_latency_ms: f64,
    samples: u64,
}

impl AdaptiveBandwidthController {
    pub fn new(max_kbps: u32) -> Self {
        Self {
            max_kbps: max_kbps.clamp(100, 2500),
            ewma_frame_bytes: 38_000.0,
            ewma_latency_ms: 80.0,
            samples: 0,
        }
    }

    pub fn set_max_kbps(&mut self, max_kbps: u32) {
        self.max_kbps = max_kbps.clamp(100, 2500);
    }

    pub fn max_kbps(&self) -> u32 {
        self.max_kbps
    }

    pub fn record_frame(&mut self, frame_bytes: usize, latency_ms: Option<u32>) {
        let alpha = 0.25;
        let b = (frame_bytes as f64).max(1_024.0);
        if self.samples == 0 {
            self.ewma_frame_bytes = b;
            if let Some(rtt) = latency_ms {
                self.ewma_latency_ms = rtt as f64;
            }
        } else {
            self.ewma_frame_bytes = alpha * b + (1.0 - alpha) * self.ewma_frame_bytes;
            if let Some(rtt) = latency_ms {
                self.ewma_latency_ms = alpha * (rtt as f64) + (1.0 - alpha) * self.ewma_latency_ms;
            }
        }
        self.samples += 1;
    }

    pub fn current_bitrate_kbps(&self, fps: f32) -> u32 {
        let bits_per_sec = self.ewma_frame_bytes * 8.0 * (fps.max(0.0) as f64);
        (bits_per_sec / 1000.0).round() as u32
    }

    pub fn compute_allocation(&self, lifecycle: MobileAppLifecycle) -> BandwidthAllocation {
        if lifecycle != MobileAppLifecycle::Active {
            return BandwidthAllocation {
                target_fps: 0.0,
                max_dimension_px: 480,
                jpeg_quality: 50,
                max_kbps: self.max_kbps,
                reason: "Mobile app is backgrounded/inactive — streaming paused per OS restrictions."
                    .to_string(),
            };
        }

        let budget_bytes_per_sec = (self.max_kbps as f64 * 1000.0) / 8.0;
        let raw_fps = budget_bytes_per_sec / self.ewma_frame_bytes.max(1_024.0);

        let mut target_fps = (raw_fps as f32).clamp(0.25, 4.0);
        let mut max_dimension_px = 1024u32;
        let mut jpeg_quality = 78u8;
        let mut reason = "Balanced LAN quality".to_string();

        if self.ewma_latency_ms > 350.0 || raw_fps < 0.8 {
            target_fps = target_fps.min(0.5).max(0.25);
            max_dimension_px = 480;
            jpeg_quality = 48;
            reason = "Constrained link or high latency — lowered FPS, resolution, and quality."
                .to_string();
        } else if self.ewma_latency_ms > 180.0 || raw_fps < 1.5 {
            target_fps = target_fps.min(1.0);
            max_dimension_px = 720;
            jpeg_quality = 62;
            reason = "Moderate bandwidth pressure — tuned for steady frames.".to_string();
        } else if self.max_kbps >= 900 && self.ewma_latency_ms < 100.0 {
            max_dimension_px = 1280;
            jpeg_quality = 82;
            reason = "High-headroom local Wi-Fi.".to_string();
        }

        BandwidthAllocation {
            target_fps: (target_fps * 100.0).round() / 100.0,
            max_dimension_px,
            jpeg_quality,
            max_kbps: self.max_kbps,
            reason,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pauses_immediately_when_app_is_backgrounded() {
        let ctrl = AdaptiveBandwidthController::new(600);
        let bg = ctrl.compute_allocation(MobileAppLifecycle::Background);
        assert_eq!(bg.target_fps, 0.0);

        let inactive = ctrl.compute_allocation(MobileAppLifecycle::Inactive);
        assert_eq!(inactive.target_fps, 0.0);
    }

    #[test]
    fn scales_down_under_bandwidth_and_latency_pressure() {
        let mut ctrl = AdaptiveBandwidthController::new(200);
        for _ in 0..8 {
            ctrl.record_frame(95_000, Some(480));
        }
        let alloc = ctrl.compute_allocation(MobileAppLifecycle::Active);
        assert!(alloc.target_fps <= 0.5);
        assert_eq!(alloc.max_dimension_px, 480);
        assert!(alloc.jpeg_quality <= 50);
    }
}
