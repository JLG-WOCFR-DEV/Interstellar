use crate::settings::DEFAULT_MOTION_SCALE;

#[derive(Debug, Clone)]
pub struct QualityPilot {
    samples: Vec<f32>,
    epoch: u64,
    motion: Option<bool>,
    auto_mode: Option<bool>,
    changed_at_ms: f64,
    calibrated: bool,
    tuned_at_rest: bool,
    pub scale: f32,
    pub motion_scale: f32,
    pub steps: f32,
    pub median_ms: Option<f32>,
    pub source_gpu: bool,
}

impl QualityPilot {
    pub fn new(software_gpu: bool) -> Self {
        Self {
            samples: Vec::with_capacity(32),
            epoch: 0,
            motion: None,
            auto_mode: None,
            changed_at_ms: -1e9,
            calibrated: false,
            tuned_at_rest: false,
            scale: if software_gpu { 0.40 } else { 0.70 },
            motion_scale: DEFAULT_MOTION_SCALE,
            steps: if software_gpu { 48.0 } else { 120.0 },
            median_ms: None,
            source_gpu: false,
        }
    }

    pub fn reset(&mut self) {
        self.epoch += 1;
        self.samples.clear();
        self.tuned_at_rest = false;
    }

    /// Tags a frame whose GPU time `report` receives a few frames later
    /// (index.html `track`). A change of motion or mode restarts the samples.
    pub fn track(&mut self, moving: bool, auto_quality: bool) -> u64 {
        if self.motion != Some(moving) || self.auto_mode != Some(auto_quality) {
            self.motion = Some(moving);
            self.auto_mode = Some(auto_quality);
            self.reset();
        }
        self.epoch
    }

    /// Observes the GPU time of a frame tagged by `track`. A frame tagged before
    /// the last change or restart is ignored: it ran at the old settings.
    pub fn report(&mut self, tag: u64, ms: f32, now_ms: f64, kerr_visual: bool) -> (bool, bool) {
        let (Some(moving), Some(auto_quality)) = (self.motion, self.auto_mode) else {
            return (false, false);
        };
        if tag != self.epoch {
            return (false, false);
        }
        self.observe(ms, now_ms, moving, auto_quality, kerr_visual, true)
    }

    /// Observes one GPU (or frame) timing in milliseconds.
    /// Returns `(scale_changed, changed)` so the host knows whether to resize targets.
    pub fn observe(
        &mut self,
        ms: f32,
        now_ms: f64,
        moving: bool,
        auto_quality: bool,
        kerr_visual: bool,
        from_gpu: bool,
    ) -> (bool, bool) {
        if self.motion != Some(moving) || self.auto_mode != Some(auto_quality) {
            self.motion = Some(moving);
            self.auto_mode = Some(auto_quality);
            self.reset();
        }
        if !ms.is_finite() || ms <= 0.0 {
            return (false, false);
        }
        self.samples.push(ms);
        if self.samples.len() > 30 {
            self.samples.remove(0);
        }
        let mut sorted = self.samples.clone();
        sorted.sort_by(|a, b| a.total_cmp(b));
        let mid = sorted.len() / 2;
        let med = 0.5 * (sorted[mid] + sorted[(sorted.len() - 1) / 2]);
        self.median_ms = Some(med);
        self.source_gpu = from_gpu;

        let severe_slow = med > 45.0;
        let calibrating = !self.calibrated && moving && self.samples.len() == 30;
        let min_samples = if severe_slow {
            10
        } else if calibrating {
            20
        } else {
            30
        };
        let cooldown_ms = if severe_slow { 800.0 } else { 2000.0 };
        if !auto_quality
            || self.samples.len() < min_samples
            || (now_ms - self.changed_at_ms) < cooldown_ms
            || (!moving && self.tuned_at_rest)
        {
            return (false, false);
        }

        let budget = if moving { 28.0_f32 } else { 14.0_f32 };
        let ratio = budget / med;
        let cur_scale = if moving { self.motion_scale } else { self.scale };
        let mut next_scale = cur_scale;
        let mut next_steps = self.steps;

        if (med - budget).abs() > budget * 0.1 {
            let min_factor = if severe_slow { 0.70 } else { 0.85 };
            let factor = ratio.sqrt().clamp(min_factor, 1.10);
            next_scale = (cur_scale * factor).clamp(0.25, 1.0);
            if next_scale == 0.25 && cur_scale == 0.25 && ratio < 1.0 {
                next_steps = (self.steps - 15.0).max(48.0);
            }
            if moving && next_scale == 1.0 && cur_scale == 1.0 && ratio > 1.0 {
                let max_steps = if kerr_visual { 260.0 } else { 200.0 };
                next_steps = (self.steps + 15.0).min(max_steps);
            }
        }

        let scale_changed = (next_scale - cur_scale).abs() > 0.005;
        let changed = scale_changed || (next_steps - self.steps).abs() > 0.5;
        if changed {
            if moving {
                self.motion_scale = next_scale;
            } else {
                self.scale = next_scale;
            }
            self.steps = next_steps;
            self.changed_at_ms = now_ms;
            self.reset();
            self.tuned_at_rest = !moving;
        }
        if moving && (calibrating || changed) {
            self.calibrated = true;
        }
        (scale_changed && !moving, changed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gpu_reports_tune_at_rest_and_drop_stale_frames() {
        let mut pilot = QualityPilot::new(false);
        // Thirty 7 ms frames at rest: half the 14 ms budget, so the scale grows.
        let mut tags = Vec::new();
        for _ in 0..30 {
            tags.push(pilot.track(false, true));
        }
        let start = pilot.scale;
        let mut resized = false;
        for (i, tag) in tags.iter().enumerate() {
            resized |= pilot.report(*tag, 7.0, 5000.0 + i as f64, false).0;
        }
        assert!(resized && pilot.scale > start && pilot.source_gpu);

        // Frames tagged before that change ran at the old scale: ignored.
        let scale = pilot.scale;
        let stale = tags[0];
        for i in 0..40 {
            assert_eq!(pilot.report(stale, 50.0, 9000.0 + i as f64, false), (false, false));
        }
        assert_eq!(pilot.scale, scale);

        // Starting to move restarts the samples: rest frames still in flight are ignored.
        let rest = pilot.track(false, true);
        let moving = pilot.track(true, true);
        assert_ne!(rest, moving);
        assert_eq!(pilot.report(rest, 7.0, 9100.0, false), (false, false));
    }
}
