//! The guided flight over each planet: from orbit down through the clouds to
//! the wave, the cliffs or the dunes, then up again to face the hole. index.html holds the
//! same path. Seconds, then yaw, pitch and altitude in planet radii.

use crate::{ice, sea, settings::World};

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
    pub world: World,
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
            world: World::Ocean,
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
            world: World::Ice,
        }
    }

    /// Over the desert: down onto the dunes, along them at the height of their
    /// crests, then to the table of rock that stands before the hole.
    pub fn sand(dunes: [f64; 3], rocks: [f64; 3]) -> Self {
        let mid = |i: usize| 0.5 * (dunes[i] + rocks[i]);
        Self {
            keys: [
                [0.0, -1.90, 0.16, 2.6],
                [9.0, -0.95, 0.33, 0.85],
                [16.0, 0.35, 0.36, 0.34],
                [25.0, 1.30, 0.50, 0.095],
                [34.0, dunes[0] + 0.12, dunes[1] + 0.04, 0.0300],
                [40.0, dunes[0] + 0.04, dunes[1], dunes[2] - 1.0],
                [43.0, dunes[0], dunes[1] - 0.06, dunes[2] - 1.0],
                [54.0, mid(0) + 0.01, mid(1) - 0.06, 0.0240],
                [62.0, rocks[0], rocks[1], rocks[2] - 1.0],
                [LENGTH, rocks[0] - 0.05, rocks[1] + 0.02, 0.0500],
            ],
            world: World::Sand,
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
        if self.world == World::Ocean {
            let k = ((high - WITH[0]) / (WITH[1] - WITH[0])).clamp(0.0, 1.0);
            let near = 1.0 - k * k * (3.0 - 2.0 * k);
            if near > 0.0 {
                yaw += near * (sea::before(yaw, pitch, sea::AHEAD, disk_time) - yaw);
            }
        }
        ([yaw, pitch, 1.0 + high], t >= LENGTH)
    }

    /// Yaw and pitch the ship keeps to: before the wave, in the canyon, or over the dunes.
    pub fn low(&self) -> [f64; 2] {
        let key = self.keys[if self.world == World::Ice { 8 } else { 6 }];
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
    /// ocean, then over the ice and the sand. tools/test-physics.js holds index.html to them.
    #[test]
    fn index_html_has_the_same_flight() {
        let tours = [Tour::ocean(37.0, 1.0), Tour::ice([1.568, -0.072, 1.0178]), Tour::sand([1.62, 0.55, 1.0075], [1.52, -0.20, 1.009])];
        for (tour, samples) in tours.iter().zip(SAMPLES) {
            for [t, yaw, pitch, dist] in samples {
                let (at, _) = tour.at(t, 37.0 + t);
                for (got, want) in at.into_iter().zip([yaw, pitch, dist]) {
                    assert!((got - want).abs() < 3e-6, "{t}: {at:?}");
                }
            }
        }
    }
    const SAMPLES: [[[f64; 4]; 5]; 3] = [
        [
            [4.0, -1.636784, 0.223992, 2.849995],
            [21.0, 0.883053, 0.247383, 1.166882],
            [37.5, 1.768190, -0.083621, 1.016395],
            [50.0, 1.712179, -0.120000, 1.003250],
            [66.0, 1.528498, -0.072918, 1.049091],
        ],
        [
            [4.0, -1.636784, 0.230892, 2.849995],
            [21.0, 0.896786, 0.229098, 1.165634],
            [37.5, 1.685602, 0.019248, 1.018136],
            [50.0, 1.596112, -0.056464, 1.009112],
            [66.0, 1.547934, -0.077830, 1.037657],
        ],
        [
            [4.0, -1.636784, 0.223992, 2.849995],
            [21.0, 0.954282, 0.433226, 1.166882],
            [37.5, 1.701435, 0.573553, 1.011430],
            [50.0, 1.594666, 0.263556, 1.016920],
            [66.0, 1.488182, -0.190000, 1.021213],
        ],
    ];

    /// It starts and ends at rest, and in between nothing jumps: neither the
    /// place nor the pace, counted in altitudes.
    #[test]
    fn the_flight_is_smooth() {
        for (tour, name) in [(Tour::ocean(20.0, 1.0), "ocean"), (Tour::ice([1.568, -0.072, 1.0178]), "ice"), (Tour::sand([1.62, 0.55, 1.0075], [1.52, -0.20, 1.009]), "sand")] {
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
