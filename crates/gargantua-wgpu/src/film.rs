//! A film drawn offline, picture by picture: the shutter stays open for part
//! of each one, and the light of several instants adds up before the lens and
//! the film curve, as in a camera.

use gargantua_core::{CameraController, ImageStyle, RenderState, Settings, Shot};

/// Any clock would do, but 0 stands for a film not started yet.
const START_MS: f64 = 1000.0;

pub struct Film {
    pub settings: Settings,
    pub camera: CameraController,
    size: (u32, u32),
    steps: f32,
    picture_ms: f64,
    /// Share of a picture during which the shutter is open.
    shutter: f64,
    instants: u32,
    drawn: u32,
}

impl Film {
    /// A filmed move (a shot that has a `length`) from the opening view, the gas
    /// being `disk_time` seconds old.
    pub fn new(mut settings: Settings, shot: &str, disk_time: f64, size: (u32, u32)) -> Self {
        let mut camera = CameraController::default();
        camera.reset_interstellar();
        camera.disk_time = disk_time;
        camera.shoot(&mut settings, Shot::find(shot).expect("a shot"), START_MS, true);
        Self { settings, camera, size, steps: 220.0, picture_ms: 1000.0 / 24.0, shutter: 0.5, instants: 16, drawn: 0 }
    }

    /// Pictures a second, open share of each and instants it adds up. Below some
    /// ten a second the camera takes the gaps for a hidden window, and waits.
    pub fn with_shutter(mut self, fps: f64, shutter: f64, instants: u32) -> Self {
        (self.picture_ms, self.shutter, self.instants) = (1000.0 / fps, shutter.clamp(0.0, 1.0), instants.max(1));
        self
    }

    /// Integration steps along a ray.
    pub fn with_steps(mut self, steps: f32) -> Self {
        self.steps = steps;
        self
    }

    /// The instants of the next picture. All pictures must be asked for in
    /// turn, drawn or not: the gas and the exposure follow the camera.
    pub fn next_picture(&mut self) -> Vec<RenderState> {
        let start = START_MS + self.drawn as f64 * self.picture_ms;
        self.drawn += 1;
        let gap = self.picture_ms * self.shutter / self.instants as f64;
        let (w, h) = self.size;
        (0..self.instants)
            .map(|k| {
                // The first picture starts the clock.
                let closed = if self.drawn == 1 { 0.0 } else { self.picture_ms - gap * (self.instants - 1) as f64 };
                let delta = if k == 0 { closed } else { gap };
                let mut state = self.camera.step(&self.settings, start + k as f64 * gap, delta, w, h, self.steps, 1.0);
                (state.moving, state.use_cache, state.reuse_scene) = (false, false, false);
                state.hold = false;
                state.sample_count = k + 1;
                state.history_weight = k as f32 / (k + 1) as f32;
                // Each instant also falls elsewhere in the pixel, 2/w wide here.
                if self.instants > 1 {
                    state.jx = (halton(k + 1, 2) - 0.5) * 2.0 / w as f32;
                    state.jy = (halton(k + 1, 3) - 0.5) * 2.0 / h as f32;
                }
                state
            })
            .collect()
    }
}

/// Length of a filmed move, in seconds; None for other shots.
pub fn length(shot: &str) -> Option<f64> {
    match shot {
        "flyby" => Some(gargantua_core::camera::FLYBY_PERIOD),
        "fall" => Some(gargantua_core::fall::FALL_PERIOD),
        "tour" | "ice-tour" | "sand-tour" => Some(gargantua_core::tour::LENGTH),
        _ => None,
    }
}

/// The look of the films: the opening one, in Cinéma.
pub fn settings() -> Settings {
    Settings { style: ImageStyle::Cinema, ..Settings::interstellar() }
}

fn halton(mut i: u32, base: u32) -> f32 {
    let (mut f, mut r) = (1.0, 0.0);
    while i > 0 {
        f /= base as f32;
        r += f * (i % base) as f32;
        i /= base;
    }
    r
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blur_does_not_bend_the_path() {
        for shot in ["flyby", "fall", "tour", "ice-tour", "sand-tour"] {
            let film = |instants| Film::new(settings(), shot, 37.0, (640, 360)).with_shutter(24.0, 0.5, instants);
            let (mut sharp, mut blurred) = (film(1), film(16));
            let mut last = 0.0;
            for k in 0..24 * 12 {
                let (one, all) = (sharp.next_picture(), blurred.next_picture());
                assert_eq!((one.len(), all.len()), (1, 16));
                for j in 0..3 {
                    assert!((one[0].cam_pos[j] - all[0].cam_pos[j]).abs() < 1e-3, "{shot} image {k}");
                }
                assert!((one[0].disk_time - all[0].disk_time).abs() < 0.02, "{shot} image {k}");
                // The clock never goes back, even across the closed shutter.
                for state in &all {
                    assert!(state.disk_time >= last);
                    assert!(!state.moving && !state.use_cache && !state.reuse_scene && !state.hold);
                    last = state.disk_time;
                }
            }
        }
    }

    #[test]
    fn the_shutter_is_open_half_of_the_time() {
        let mut film = Film::new(settings(), "flyby", 37.0, (640, 360));
        let first = film.next_picture();
        let second = film.next_picture();
        let open = first[15].t - first[0].t;
        let whole = second[0].t - first[0].t;
        assert!((whole - 1.0 / 24.0).abs() < 1e-4, "{whole}");
        assert!((open / whole - 0.5 * 15.0 / 16.0).abs() < 1e-3, "{open} {whole}");
        // Every instant weighs the same.
        let mut weights = vec![0.0f32; 16];
        for (k, state) in first.iter().enumerate() {
            weights.iter_mut().for_each(|w| *w *= state.history_weight);
            weights[k] = 1.0 - state.history_weight;
        }
        assert!(weights.iter().all(|w| (w - 1.0 / 16.0).abs() < 1e-5), "{weights:?}");
    }
}
