//! The hole seen from near a planet, kept from one picture to the
//! next: a quarter of its rays are traced anew each time (fsHole, fsHoldHalf and
//! fsHold in scene.wgsl).

use gargantua_core::RenderState;

/// How far the disk may turn, and the camera move once turned back with its
/// planet, between two pictures. Past that every ray is traced anew.
const MAX_STEP: f32 = 0.06;
const MAX_DRIFT: f32 = 0.004;
/// Over its planet, a camera this high keeps the planet too as long as it moves
/// by less than this share of its altitude: a hundredth of a pixel.
const HIGH: f64 = 0.25;
const STILL: f64 = 1e-5;
/// Nor does it turn, or by less than this angle: the camera follows the hole, at
/// a third of it.
const UNTURNED: f32 = 6e-5;
/// How far from the centre of its planet (HOLE_NEAR in scene.wgsl), in radii.
const NEAR: f64 = 5.0;

/// Whether the camera is close to a planet, with the hole behind, and may keep it.
pub(crate) fn applies(state: &RenderState) -> bool {
    state.hold && state.planet && state.over.is_some_and(|[.., altitude]| 1.0 + altitude < NEAR)
}

/// What a kept picture depends on.
#[derive(Clone, Copy)]
pub(crate) struct Eye {
    time: f32,
    pos: [f32; 3],
    rot: [f32; 9],
    focal: f32,
    beta: [f32; 3],
    over: [f64; 3],
    look: (bool, u32, u32, bool),
}

impl From<&RenderState> for Eye {
    fn from(state: &RenderState) -> Self {
        Self {
            time: state.disk_time,
            pos: state.cam_pos,
            rot: state.cam_rot,
            focal: state.focal,
            beta: state.beta,
            over: state.over.unwrap_or_default(),
            look: (state.doppler, state.spin.to_bits(), state.sky_gain.to_bits(), state.stars),
        }
    }
}

/// `struct Held` in scene.wgsl, for the eye `now`: from a picture seen by `was`,
/// the `turn`th of a run, or from none.
pub(crate) fn held(was: Option<&Eye>, now: &Eye, turn: u32) -> [[f32; 4]; 4] {
    was.and_then(|was| {
        let round = |v: [f32; 3], angle: f32| {
            let (sin, cos) = angle.sin_cos();
            [v[0] * cos - v[2] * sin, v[1], v[0] * sin + v[2] * cos]
        };
        let far = |a: [f32; 3], b: [f32; 3]| (0..3).map(|i| (a[i] - b[i]).powi(2)).sum::<f32>().sqrt();
        let angle = now.pos[2].atan2(now.pos[0]) - was.pos[2].atan2(was.pos[0]);
        let same = was.look == now.look
            && (now.time - was.time).abs() <= MAX_STEP
            && far(round(now.pos, -angle), was.pos) <= MAX_DRIFT
            && far(now.beta, was.beta) <= MAX_DRIFT;
        same.then(|| {
            let axis = |rot: &[f32; 9], i: usize| [rot[3 * i], rot[3 * i + 1], rot[3 * i + 2]];
            let row = |i: usize, scale: f32, w: f32| {
                let of = axis(&was.rot, i);
                let at = |j: usize| {
                    let to = round(axis(&now.rot, j), -angle);
                    scale * (of[0] * to[0] + of[1] * to[1] + of[2] * to[2])
                };
                [at(0), at(1), at(2), w]
            };
            let [x, y, z] = [row(0, was.focal, 1.0), row(1, was.focal, (turn % 4) as f32), row(2, 1.0, angle)];
            let turned = [x[1] / was.focal, z[0], z[1]].iter().any(|v| v.abs() > UNTURNED);
            let still = !turned && was.focal == now.focal && stays(was.over, now.over);
            [x, y, z, [f32::from(u8::from(still)), 0.0, 0.0, 0.0]]
        })
    })
    .unwrap_or_default()
}

/// Whether a camera has stayed where it was over its planet: yaw, pitch, altitude.
fn stays(was: [f64; 3], now: [f64; 3]) -> bool {
    let place = |[yaw, pitch, high]: [f64; 3]| [yaw.cos() * pitch.cos(), pitch.sin(), yaw.sin() * pitch.cos()].map(|x| x * (1.0 + high));
    let (a, b) = (place(was), place(now));
    now[2] >= HIGH && (0..3).map(|i| (a[i] - b[i]).powi(2)).sum::<f64>().sqrt() <= STILL * now[2]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn eye() -> Eye {
        let (sin, cos) = 0.4f32.sin_cos();
        Eye {
            time: 5.0,
            pos: [11.0, 0.6, -4.0],
            rot: [cos, 0.0, -sin, 0.0, 1.0, 0.0, sin, 0.0, cos],
            focal: 2.0,
            beta: [0.0; 3],
            over: [1.0, 0.3, 0.9],
            look: (true, 0, 0, true),
        }
    }

    #[test]
    fn a_still_eye_looks_where_it_did() {
        let [x, y, z, still] = held(Some(&eye()), &eye(), 6);
        assert_eq!(still[0], 1.0);
        for (row, want) in [(x, [2.0, 0.0, 0.0, 1.0]), (y, [0.0, 2.0, 0.0, 2.0]), (z, [0.0, 0.0, 1.0, 0.0])] {
            assert!(row.iter().zip(want).all(|(a, b)| (a - b).abs() < 1e-5), "{row:?}");
        }
    }

    #[test]
    fn a_turn_around_the_hole_changes_nothing_but_the_sky() {
        let (was, mut now) = (eye(), eye());
        let (sin, cos) = 0.01f32.sin_cos();
        let turn = |v: &[f32]| [v[0] * cos - v[2] * sin, v[1], v[0] * sin + v[2] * cos];
        now.pos = turn(&was.pos);
        now.rot = std::array::from_fn(|i| turn(&was.rot[i / 3 * 3..][..3])[i % 3]);
        now.time += 0.05;
        let [x, y, z, _] = held(Some(&was), &now, 1);
        for (row, want) in [(x, [2.0, 0.0, 0.0, 1.0]), (y, [0.0, 2.0, 0.0, 1.0]), (z, [0.0, 0.0, 1.0, 0.01])] {
            assert!(row.iter().zip(want).all(|(a, b)| (a - b).abs() < 1e-5), "{row:?}");
        }
    }

    #[test]
    fn a_leap_starts_anew() {
        let far = Eye { time: 6.0, ..eye() };
        let away = Eye { pos: [11.0, 0.61, -4.0], ..eye() };
        assert_eq!(held(None, &eye(), 1), [[0.0; 4]; 4]);
        assert_eq!(held(Some(&eye()), &far, 1), [[0.0; 4]; 4]);
        assert_eq!(held(Some(&eye()), &away, 1), [[0.0; 4]; 4]);
    }

    #[test]
    fn the_planet_is_kept_from_high_and_still() {
        let over = [1.0, 0.3, 0.9];
        assert!(stays(over, over) && stays(over, [1.0 + 1e-6, 0.3, 0.9]));
        assert!(!stays(over, [1.0001, 0.3, 0.9]) && !stays(over, [1.0, 0.3, 0.9001]));
        assert!(!stays([1.0, 0.3, 0.1], [1.0, 0.3, 0.1]));
    }
}
