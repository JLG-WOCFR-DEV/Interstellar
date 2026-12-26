//! The hole seen from near a planet, kept from one picture to the
//! next: a quarter of its rays are traced anew each time (fsHole, fsHoldHalf and
//! fsHold in scene.wgsl).

use gargantua_core::{PLANET_RADIUS, RenderState};

/// How far the disk may turn, and the camera move, between two pictures: towards
/// the hole or away from it, then around it. Past that every ray is traced anew.
const MAX_STEP: f32 = 0.06;
const MAX_DRIFT: f64 = 0.02;
const MAX_ROUND: f64 = 0.06;
/// Over its planet, a camera this high keeps the planet too as long as it moves
/// by less than this share of its altitude: a hundredth of a pixel.
const HIGH: f64 = 0.25;
const STILL: f64 = 1e-5;
/// Nor does it turn, or by less than this angle: the camera follows the hole, at
/// a third of it.
const UNTURNED: f64 = 6e-5;
/// One sphere stands for the relief of a planet, which is this thick. Its points
/// are followed as long as that moves none of them by more than this angle.
const RELIEF: f64 = 0.012;
const MAX_SLIP: f64 = 5e-4;
/// How far from the centre of its planet (HOLE_NEAR in scene.wgsl), in radii.
const NEAR: f64 = 5.0;
const RADIUS: f64 = PLANET_RADIUS as f64;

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
    below: [f64; 3],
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
            below: state.below,
            look: (state.doppler, state.spin.to_bits(), state.sky_gain.to_bits(), state.stars),
        }
    }
}

fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    (0..3).map(|i| a[i] * b[i]).sum()
}
fn less(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|i| a[i] - b[i])
}
fn size(a: [f64; 3]) -> f64 {
    dot(a, a).sqrt()
}
/// The shortest turn that leads the direction of `a` to that of `b`: the vector
/// along its axis, as long as its sine, then what does it.
fn turn(a: [f64; 3], b: [f64; 3]) -> ([f64; 3], impl Fn([f64; 3]) -> [f64; 3]) {
    let cross = |a: [f64; 3], b: [f64; 3]| [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let long = (size(a) * size(b)).max(1e-30);
    let (axis, cos) = (cross(a, b).map(|x| x / long), dot(a, b) / long);
    (axis, move |v| {
        let (side, along) = (cross(axis, v), dot(axis, v) / (1.0 + cos).max(1e-9));
        std::array::from_fn(|i| cos * v[i] + side[i] + along * axis[i])
    })
}

/// `struct Held` in scene.wgsl, for the eye `now`: from a picture seen by `was`,
/// the `turns`th of a run, or from none.
pub(crate) fn held(was: Option<&Eye>, now: &Eye, turns: u32) -> [[f32; 4]; 9] {
    was.and_then(|was| {
        let wide = |v: [f32; 3]| v.map(f64::from);
        let axis = |eye: &Eye, i: usize| wide([eye.rot[3 * i], eye.rot[3 * i + 1], eye.rot[3 * i + 2]]);
        // Around the axis of the hole, which leaves its disk as it was, then by
        // what is left, up or down.
        let (at, from) = (wide(now.pos), wide(was.pos));
        let angle = (from[0] * at[2] - from[2] * at[0]).atan2(from[0] * at[0] + from[2] * at[2]);
        let (sin, cos) = angle.sin_cos();
        let round = |v: [f64; 3]| [v[0] * cos + v[2] * sin, v[1], v[2] * cos - v[0] * sin];
        let (tilt, lift) = turn(round(at), from);
        let back = |v: [f64; 3]| lift(round(v));
        let sky = [-tilt[0], -tilt[1] - angle, -tilt[2]];
        let same = was.look == now.look
            && (now.time - was.time).abs() <= MAX_STEP
            && (size(at) - size(from)).abs() <= MAX_DRIFT
            && size(less(at, from)) <= MAX_ROUND
            && size(less(wide(now.beta), wide(was.beta))) <= MAX_DRIFT;
        same.then(|| {
            let rows = |back: &dyn Fn([f64; 3]) -> [f64; 3], w: [f64; 3]| {
                [0, 1, 2].map(|i| {
                    let scale = if i < 2 { was.focal as f64 } else { 1.0 };
                    let [x, y, z] = [0, 1, 2].map(|j| scale * dot(axis(was, i), back(axis(now, j))));
                    [x, y, z, scale * w[i]]
                })
            };
            let focal = was.focal as f64;
            let mut hole = rows(&back, [0.0; 3]);
            let turned = [hole[0][1] / focal, hole[2][0], hole[2][1]].iter().any(|v| v.abs() > UNTURNED);
            let still = !turned && was.focal == now.focal && stays(was.over, now.over);
            (hole[0][3], hole[1][3]) = (1.0, (turns % 4) as f64);
            // The planet keeps the same face to the hole: it turns as its centre goes.
            let centre = |eye: &Eye| std::array::from_fn(|i| eye.pos[i] as f64 / RADIUS + eye.below[i]);
            let (_, back) = turn(centre(now), centre(was));
            let moved = less(was.below, back(now.below));
            let land = rows(&back, [0, 1, 2].map(|i| dot(axis(was, i), moved)));
            let high = was.over[2].min(now.over[2]);
            let follows = high >= HIGH && size(moved) * RELIEF <= MAX_SLIP * high * high;
            let middle = [0, 1, 2].map(|i| dot(axis(now, i), now.below));
            [
                hole[0],
                hole[1],
                hole[2],
                [sky[0], sky[1], sky[2], f64::from(u8::from(still))],
                land[0],
                land[1],
                land[2],
                [middle[0], middle[1], middle[2], f64::from(u8::from(follows))],
                [was.beta[0] as f64, was.beta[1] as f64, was.beta[2] as f64, size(from) - size(at)],
            ]
            .map(|row| row.map(|x| x as f32))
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
            below: [0.0, -1.9, 0.0],
            look: (true, 0, 0, true),
        }
    }

    #[test]
    fn a_still_eye_looks_where_it_did() {
        let [x, y, z, still, land @ .., drift] = held(Some(&eye()), &eye(), 6);
        assert_eq!([still, drift], [[0.0, 0.0, 0.0, 1.0], [0.0; 4]]);
        assert!(land[..3].iter().all(|row| row[3].abs() < 1e-9) && land[3][3] == 1.0);
        for (row, want) in [(x, [2.0, 0.0, 0.0, 1.0]), (y, [0.0, 2.0, 0.0, 2.0]), (z, [0.0, 0.0, 1.0, 0.0])] {
            assert!(row.iter().zip(want).all(|(a, b)| (a - b).abs() < 1e-5), "{row:?}");
        }
    }

    #[test]
    fn a_turn_around_the_hole_changes_nothing_but_the_sky() {
        let (was, mut now) = (eye(), eye());
        let (sin, cos) = 0.004f32.sin_cos();
        let turn = |v: &[f32]| [v[0] * cos - v[2] * sin, v[1], v[0] * sin + v[2] * cos];
        now.pos = turn(&was.pos);
        now.rot = std::array::from_fn(|i| turn(&was.rot[i / 3 * 3..][..3])[i % 3]);
        now.time += 0.05;
        // The same half a turn away, where the angle around the hole starts over.
        let (sin, cos) = 3.4884f32.sin_cos();
        let half = |v: &[f32]| [v[0] * cos - v[2] * sin, v[1], v[0] * sin + v[2] * cos];
        let across = |eye: Eye| Eye { pos: half(&eye.pos), rot: std::array::from_fn(|i| half(&eye.rot[i / 3 * 3..][..3])[i % 3]), ..eye };
        assert!(across(was).pos[2] * across(now).pos[2] < 0.0 && across(now).pos[0] < 0.0);
        for rows in [held(Some(&was), &now, 1), held(Some(&across(was)), &across(now), 1)] {
            let [x, y, z, sky, ..] = rows;
            for (row, want) in [(x, [2.0, 0.0, 0.0, 1.0]), (y, [0.0, 2.0, 0.0, 1.0]), (z, [0.0, 0.0, 1.0, 0.0]), (sky, [0.0, -0.004, 0.0, 1.0])] {
                assert!(row.iter().zip(want).all(|(a, b)| (a - b).abs() < 1e-5), "{row:?}");
            }
        }
    }

    #[test]
    fn a_leap_starts_anew() {
        let far = Eye { time: 6.0, ..eye() };
        let away = Eye { pos: [11.03, 0.6, -4.0], ..eye() };
        assert_eq!(held(None, &eye(), 1), [[0.0; 4]; 9]);
        assert_eq!(held(Some(&eye()), &far, 1), [[0.0; 4]; 9]);
        assert_eq!(held(Some(&eye()), &away, 1), [[0.0; 4]; 9]);
    }

    /// A point of the planet, seen now, is found where the last eye saw it.
    #[test]
    fn a_point_of_the_planet_is_followed() {
        // In the plane of its orbit, which holds the hole.
        let was = Eye { pos: [11.0, 1.8 * RADIUS as f32, -4.0], below: [0.4, -1.8, 0.2], ..eye() };
        let round = |v: [f64; 3], angle: f64| {
            let (sin, cos) = angle.sin_cos();
            [v[0] * cos - v[2] * sin, v[1], v[0] * sin + v[2] * cos]
        };
        let centre = |eye: &Eye| [0, 1, 2].map(|i| eye.pos[i] as f64 / RADIUS + eye.below[i]);
        // On its orbit around the hole the planet takes the camera along, which
        // also moves over it and turns its head.
        let on = round(centre(&was), 0.0003);
        let below = [0.405, -1.797, 0.209];
        let now = Eye { pos: std::array::from_fn(|i| ((on[i] - below[i]) * RADIUS) as f32), below, over: [1.0, 0.3, 0.86], ..was };
        let rows = held(Some(&was), &now, 1);
        assert_eq!([rows[3][3], rows[7][3]], [0.0, 1.0]);
        let sees = |eye: &Eye, p: [f64; 3]| [0, 1, 2].map(|i| dot([0, 1, 2].map(|j| eye.rot[3 * i + j] as f64), p));
        for out in [[-0.4, 0.9, 0.1], [0.0, 1.0, 0.0], [0.5, 0.7, -0.5]] {
            let from = |eye: &Eye, out: [f64; 3]| sees(eye, std::array::from_fn(|i| eye.below[i] + out[i]));
            let (seen, want) = (from(&now, round(out, 0.0003)), from(&was, out));
            for i in 0..3 {
                let scale = if i < 2 { 2.0 } else { 1.0 };
                let got = (0..3).map(|j| rows[4 + i][j] as f64 * seen[j]).sum::<f64>() + rows[4 + i][3] as f64;
                assert!((got - scale * want[i]).abs() < 2e-5, "{i}: {got} {}", scale * want[i]);
            }
        }
    }

    #[test]
    fn the_planet_is_kept_from_high_and_still() {
        let over = [1.0, 0.3, 0.9];
        assert!(stays(over, over) && stays(over, [1.0 + 1e-6, 0.3, 0.9]));
        assert!(!stays(over, [1.0001, 0.3, 0.9]) && !stays(over, [1.0, 0.3, 0.9001]));
        assert!(!stays([1.0, 0.3, 0.1], [1.0, 0.3, 0.1]));
    }
}
