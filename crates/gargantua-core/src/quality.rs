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
