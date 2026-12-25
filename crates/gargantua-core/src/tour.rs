//! The guided flight over each planet: from orbit down through the clouds to
//! the wave or the cliffs, then up again to face the hole. index.html holds the
//! same path. Seconds, then yaw, pitch and altitude in planet radii.

use crate::{ice, sea};

/// Length of the flight, in seconds.
pub const LENGTH: f64 = 70.0;
const KEYS: usize = 10;
/// Under the first altitude the flight goes before its wave wherever it is,
/// over the second it does not know about it.
const WITH: [f64; 2] = [0.006, 0.024];

/// Where the ship waits, and the path.
#[derive(Clone, Copy, Debug)]
pub struct Tour {
    keys: [[f64; 4]; KEYS],
    pub ice: bool,
}

impl Tour {
    /// Over the ocean, to the wave that stands before the hole when the flight
    /// gets there: `time` is that of the disk as it leaves, `speed` its pace.
    pub fn ocean(time: f64, speed: f64) -> Self {
        let (yaw, pitch) = sea::view(time + 48.0 * speed);
        Self {
            keys: [
                [0.0, -1.90, 0.16, 2.6],
                [9.0, -0.95, 0.33, 0.85],
                [16.0, 0.35, 0.36, 0.34],
                [25.0, 1.22, 0.5 * (0.36 + pitch), 0.095],
                [34.0, yaw + 0.13, pitch + 0.07, 0.0300],
                [40.0, yaw + 0.04, pitch + 0.02, 0.0100],
                [45.0, yaw, pitch, 0.0032],
                [55.0, yaw, pitch, 0.0034],
                [61.0, yaw - 0.02, pitch + 0.02, 0.0150],
                [LENGTH, 1.42, pitch + 0.06, 0.0800],
            ],
            ice: false,
        }
    }

    /// Over the ice: down a gap in the frozen clouds, along the ground, and
    /// through the canyon to the hole.
    pub fn ice(cliffs: [f64; 3]) -> Self {
        let [gap, along] = gap();
        let [yaw, pitch, dist] = cliffs;
        Self {
            keys: [
                [0.0, -1.90, 0.16, 2.6],
                [9.0, -0.95, 0.33, 0.85],
                [16.0, 0.35, 0.30, 0.34],
                [25.0, 1.22, 0.5 * (0.30 + along), 0.095],
                [34.0, gap + 0.05, along + 0.01, 0.0330],
                [40.0, gap, along, 0.0120],
                [46.0, 0.5 * (gap + yaw), 0.5 * (along + pitch), 0.0060],
                [54.0, yaw + 0.015, pitch, 0.0150],
                [61.0, yaw, pitch, dist - 1.0],
                [LENGTH, yaw - 0.03, pitch - 0.01, 0.0600],
            ],
            ice: true,
        }
    }

    /// Yaw, pitch and distance `t` seconds after it left, and whether it is over.
    pub fn at(&self, t: f64, disk_time: f64) -> ([f64; 3], bool) {
        let t = t.clamp(0.0, LENGTH);
        let i = self.keys.iter().rposition(|k| k[0] <= t).unwrap_or(0).min(KEYS - 2);
        let (from, to) = (self.keys[i], self.keys[i + 1]);
        let span = to[0] - from[0];
        let x = (t - from[0]) / span;
        let value = |i: usize, c: usize| if c == 3 { self.keys[i][3].ln() } else { self.keys[i][c] };
        let pace = |i: usize, c: usize| (value(i + 1, c) - value(i, c)) / (self.keys[i + 1][0] - self.keys[i][0]);
        // It passes each place without a stop, and never beyond it.
        let slope = |i: usize, c: usize| {
            if i == 0 || i == KEYS - 1 {
                return 0.0;
            }
            let (a, b) = (pace(i - 1, c), pace(i, c));
            if a * b <= 0.0 { 0.0 } else { 2.0 * a * b / (a + b) }
        };
        let [yaw, pitch, high] = [1, 2, 3].map(|c| {
            let (a, b) = (value(i, c), value(i + 1, c));
            let (da, db) = (slope(i, c) * span, slope(i + 1, c) * span);
            a + x * (da + x * (3.0 * (b - a) - 2.0 * da - db + x * (2.0 * (a - b) + da + db)))
        });
        let high = high.exp();
        let mut yaw = yaw;
        if !self.ice {
            let k = ((high - WITH[0]) / (WITH[1] - WITH[0])).clamp(0.0, 1.0);
            let near = 1.0 - k * k * (3.0 - 2.0 * k);
            if near > 0.0 {
                yaw += near * (sea::before(yaw, pitch, sea::AHEAD, disk_time) - yaw);
            }
        }
        ([yaw, pitch, 1.0 + high], t >= LENGTH)
    }

    /// Yaw and pitch the ship keeps to: before the wave, or in the canyon.
    pub fn low(&self) -> [f64; 2] {
        let key = self.keys[if self.ice { 8 } else { 6 }];
        [key[1], key[2]]
    }
}

/// The widest gap between the frozen clouds behind the canyon, as seen from it.
fn gap() -> [f64; 2] {
    let mut best = (f64::MAX, [1.75, 0.08]);
    for i in 0..13 {
        for j in 0..13 {
            let at = [1.66 + 0.015 * i as f64, -0.06 + 0.015 * j as f64];
            // All around, not at one place.
            let side = [[0.0, 0.0], [0.012, 0.0], [-0.012, 0.0], [0.0, 0.012], [0.0, -0.012]]
                .map(|d| ice::plate(sea::place(at[0] + d[0], at[1] + d[1])).0)
                .into_iter()
                .fold(f64::MIN, f64::max);
            if side < best.0 {
                best = (side, at);
            }
        }
    }
    best.1
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Seconds, yaw, pitch and distance of a flight that leaves at 37, over the
    /// ocean, then over the ice. tools/test-physics.js holds index.html to them.
    #[test]
    fn index_html_has_the_same_flight() {
        let tours = [Tour::ocean(37.0, 1.0), Tour::ice([1.568, -0.072, 1.0178])];
        for (tour, samples) in tours.iter().zip(SAMPLES) {
            for [t, yaw, pitch, dist] in samples {
                let (at, _) = tour.at(t, 37.0 + t);
                for (got, want) in at.into_iter().zip([yaw, pitch, dist]) {
                    assert!((got - want).abs() < 3e-6, "{t}: {at:?}");
                }
            }
        }
    }
    const SAMPLES: [[[f64; 4]; 5]; 2] = [
        [
            [4.0, -1.636784, 0.223992, 2.849995],
            [21.0, 0.883036, 0.247383, 1.166882],
            [37.5, 1.768335, -0.083621, 1.016395],
            [50.0, 1.712385, -0.120000, 1.003250],
            [66.0, 1.528572, -0.072918, 1.049091],
        ],
        [
            [4.0, -1.636784, 0.230892, 2.849995],
            [21.0, 0.896786, 0.229098, 1.165634],
            [37.5, 1.685602, 0.019248, 1.018136],
            [50.0, 1.596112, -0.056464, 1.009112],
            [66.0, 1.547934, -0.077830, 1.037657],
        ],
    ];

    /// It starts and ends at rest, and in between nothing jumps: neither the
    /// place nor the pace, counted in altitudes.
    #[test]
    fn the_flight_is_smooth() {
        for (tour, name) in [(Tour::ocean(20.0, 1.0), "ocean"), (Tour::ice([1.568, -0.072, 1.0178]), "ice")] {
            let dt = 1.0 / 60.0;
            let at = |i: i32| tour.at(i as f64 * dt, 20.0 + i as f64 * dt).0;
            let mut fastest = 0.0f64;
            for i in 1..(LENGTH / dt) as i32 {
                let [a, b, c] = [at(i - 1), at(i), at(i + 1)];
                let high = b[2] - 1.0;
                let pace: f64 = (0..3).map(|k| ((c[k] - b[k]) / dt / high).powi(2)).sum::<f64>().sqrt();
                let turn: f64 = (0..3).map(|k| ((c[k] - 2.0 * b[k] + a[k]) / dt / high).powi(2)).sum::<f64>().sqrt();
                fastest = fastest.max(pace);
                assert!(pace < 4.0 && turn < 0.2, "{name} {:.2}: pace {pace:.3}, change {turn:.4} at {b:?}", i as f64 * dt);
            }
            eprintln!("{name}: up to {fastest:.2} altitudes a second");
            assert!(tour.at(LENGTH, 90.0).1 && !tour.at(LENGTH - 0.1, 90.0).1);
        }
    }
}
