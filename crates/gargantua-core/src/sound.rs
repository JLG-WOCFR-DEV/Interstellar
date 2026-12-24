//! The sounds (SON1): nothing carries them outside, the ship is alive aboard.
//! Original Sound recordings and procedural details: loops and short sounds, which
//! of them play, then a mixer for the native edition. Kept in step with
//! `web/sound.js`; both are held to `tools/fixtures/sound.json`.

use std::{f64::consts::TAU, sync::Arc};

use crate::{
    camera::RenderState,
    settings::{CameraMode, ImageStyle, Settings},
};

pub const RATE: f64 = 24_000.0;
/// The loops: air and machines behind the panels, the fans, the engines through
/// the metal, and the lowest note of all, the hole's.
const LOOPS: usize = 4;
const ENGINE: usize = 2;
const DEEP: usize = 3;
const VALVE: usize = 15;
const STRAIN: usize = 16;
/// A front of energy under the ship.
const PULSE: usize = 4;
/// What happens aboard by itself: every so many seconds, how often it does, the
/// first of its sounds and how many there are. Dust only flies in Cinema.
const HAPPENS: [(f64, f64, usize, usize); 4] = [(7.3, 0.54, 5, 3), (2.9, 0.50, 8, 2), (12.7, 0.80, 10, 2), (1.13, 0.32, 12, 3)];
const DUST: usize = 3;

struct Noise(u32);
impl Noise {
    fn next(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f64 / 2_147_483_648.0 - 1.0
    }
}
struct Low(f64, f64);
impl Low {
    fn new(f: f64) -> Self {
        Self(1.0 - (-TAU * f / RATE).exp(), 0.0)
    }
    fn run(&mut self, x: f64) -> f64 {
        self.1 += self.0 * (x - self.1);
        self.1
    }
}
/// Rings at f, for about 0.5/wide seconds.
struct Ring {
    r: f64,
    a: f64,
    g: f64,
    y: [f64; 2],
}
impl Ring {
    fn new((f, wide): (f64, f64)) -> Self {
        let (r, w) = ((-std::f64::consts::PI * wide / RATE).exp(), TAU * f / RATE);
        Self { r, a: 2.0 * r * w.cos(), g: 2.0 * (1.0 - r) * w.sin(), y: [0.0; 2] }
    }
    fn run(&mut self, x: f64) -> f64 {
        let y = self.g * x + self.a * self.y[0] - self.r * self.r * self.y[1];
        self.y = [y, self.y[0]];
        y
    }
}

fn level(out: &[f64], want: f64, peak: bool) -> Vec<f32> {
    let top = out.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    let rms = (out.iter().map(|x| x * x).sum::<f64>() / out.len() as f64).sqrt();
    let k = want / if peak { top } else { rms };
    out.iter().map(|x| (x * k) as f32).collect()
}
/// A loop without a seam: what follows its end melts into its start. Tones
/// (turns in the loop, level, turns of its swell) close by themselves.
fn looped(seconds: usize, rms: f64, mut next: impl FnMut() -> f64, tones: &[[f64; 3]]) -> Vec<f32> {
    let fade = RATE as usize;
    let n = seconds * fade;
    let mut out: Vec<f64> = (0..n + fade).map(|_| next()).collect();
    for i in 0..fade {
        let k = i as f64 / fade as f64;
        out[i] = out[i] * k.sqrt() + out[n + i] * (1.0 - k).sqrt();
    }
    let mut out: Vec<f64> = level(&out[..n], 1.0, false).into_iter().map(f64::from).collect();
    for [turns, gain, swell] in tones {
        for (i, x) in out.iter_mut().enumerate() {
            let u = TAU * i as f64 / n as f64;
            *x += gain * (turns * u).sin() * (0.75 + 0.25 * (swell * u + turns).sin());
        }
    }
    level(&out, rms, false)
}
/// In a small metal room: four echoes that go on and grow dull.
fn room(dry: &[f64], wet: f64, peak: f64) -> Vec<f32> {
    let n = dry.len() + (0.45 * RATE) as usize;
    let mut out = vec![0.0; n];
    let dry = |i: usize| dry.get(i).copied().unwrap_or(0.0);
    for d in [701, 887, 1051, 1231] {
        let (mut line, mut dull) = (vec![0.0; d], Low::new(1900.0));
        for (i, out) in out.iter_mut().enumerate() {
            let y = line[i % d];
            line[i % d] = dry(i) + 0.62 * dull.run(y);
            *out += 0.25 * wet * y;
        }
    }
    for (i, out) in out.iter_mut().enumerate() {
        *out = (*out + dry(i)) * ((n - i) as f64 / (0.1 * RATE)).min(1.0);
    }
    level(&out, peak, true)
}
fn shot(seconds: f64, mut next: impl FnMut(f64, f64) -> f64) -> Vec<f64> {
    let n = (seconds * RATE).round() as usize;
    (0..n).map(|i| next(i as f64 / RATE, i as f64 / n as f64)).collect()
}
fn beep(notes: &[f64], each: f64) -> Vec<f64> {
    shot(notes.len() as f64 * each + 0.05, |t, _| {
        let k = ((t / each) as usize).min(notes.len() - 1);
        let s = t - k as f64 * each;
        ((TAU * notes[k] * t).sin() + 0.18 * (TAU * 2.0 * notes[k] * t).sin()) * (s / 0.004).min(1.0) * (-s * 15.0).exp()
    })
}
/// Small things that ring when struck: [Hz, level, seconds].
fn struck(seconds: f64, seed: u32, grit: f64, modes: &[[f64; 3]]) -> Vec<f64> {
    let (mut n, mut soft) = (Noise(seed), Low::new(3200.0));
    shot(seconds, |t, _| {
        let mut x = grit * soft.run(n.next()) * (-t * 160.0).exp();
        for [f, gain, last] in modes {
            x += gain * (TAU * f * t).sin() * (-t / last).exp();
        }
        x * (t / 0.0012).min(1.0)
    })
}
/// Metal that gives way in small slips, faster then slower.
fn creak(seconds: f64, seed: u32, slow: f64, fast: f64, modes: [(f64, f64); 4]) -> Vec<f64> {
    let (mut n, mut rings, mut wander) = (Noise(seed), modes.map(Ring::new), Low::new(5.0));
    let mut phase = 0.0;
    shot(seconds, |_, u| {
        let bow = (std::f64::consts::PI * u).sin();
        phase += (slow + (fast - slow) * bow) * (1.0 + 6.0 * wander.run(n.next())) / RATE;
        let mut kick = 0.0;
        if phase >= 1.0 {
            phase -= 1.0;
            kick = 0.65 + 0.35 * n.next();
        }
        rings.iter_mut().map(|r| r.run(kick)).sum::<f64>() * bow.powf(0.7)
    })
}
fn hull() -> Vec<f32> {
    let mut n = Noise(0x2f6e2b1);
    let [mut a, mut b, mut cut, mut sway] = [95.0, 130.0, 24.0, 0.7].map(Low::new);
    let mut mid = Ring::new((148.0, 60.0));
    let next = || {
        let w = n.next();
        let x = b.run(a.run(w));
        (x - cut.run(x)) * (1.0 + 22.0 * sway.run(w)) + 0.10 * mid.run(w)
    };
    looped(13, 0.050, next, &[[481.0, 0.34, 2.0], [702.0, 0.22, 3.0], [1066.0, 0.10, 5.0]])
}
/// G.711 μ-law at 12 kHz. Interpolate up to the bank rate, wrapping only loops.
fn clip(bytes: &[u8], gain: f32, looped: bool) -> Vec<f32> {
    let mut out = vec![0.0; 2 * bytes.len()];
    for (i, &byte) in bytes.iter().enumerate() {
        let u = !byte;
        let magnitude = ((132 + 8 * (u & 15) as i32) << ((u >> 4) & 7)) - 132;
        out[2 * i] = (if u & 128 != 0 { -gain } else { gain }) * magnitude as f32 / 32768.0;
    }
    let end = if looped { out[0] } else { 0.0 };
    for i in (1..out.len()).step_by(2) {
        out[i] = 0.5 * (out[i - 1] + out.get(i + 1).copied().unwrap_or(end));
    }
    out
}
fn deep() -> Vec<f32> {
    let mut n = Noise(0x3c6ef35);
    let [mut a, mut b, mut cut] = [48.0, 48.0, 18.0].map(Low::new);
    let next = || {
        let x = b.run(a.run(n.next()));
        x - cut.run(x)
    };
    looped(17, 0.075, next, &[[527.0, 0.9, 1.0], [697.0, 0.8, 2.0], [935.0, 0.6, 3.0], [1394.0, 0.22, 2.0]])
}
/// A swell, a fall, and the hull that answers.
fn pulse() -> Vec<f32> {
    let mut n = Noise(0x1db7104);
    let [mut a, mut b] = [110.0; 2].map(Low::new);
    let mut rattle = [(236.0, 14.0), (391.0, 18.0)].map(Ring::new);
    let mut phase = 0.0f64;
    let dry = shot(4.2, |t, _| {
        phase += TAU * (33.0 + 34.0 * (-t * 1.9).exp()) / RATE;
        let w = n.next();
        let (swell, fall) = (1.0 - (-t * 9.0).exp(), (-t * 1.25).exp());
        let shake = (-((t - 0.42) / 0.28).powi(2)).exp();
        let body = phase.sin() + 0.35 * (2.0 * phase).sin() + 0.12 * (3.0 * phase).sin() + 1.6 * b.run(a.run(w));
        swell * fall * body + shake * (rattle[0].run(w) + 0.7 * rattle[1].run(w))
    });
    room(&dry, 0.35, 0.39)
}

/// Every sound, at RATE: a quarter of a second of work.
pub fn bank() -> Vec<Vec<f32>> {
    vec![
        hull(),
        clip(include_bytes!("../../../assets/sound/cabin.ulaw"), 0.20, true),
        clip(include_bytes!("../../../assets/sound/reactor.ulaw"), 0.47, true),
        deep(),
        pulse(),
        room(&beep(&[1046.5], 0.10), 0.55, 0.054),
        room(&beep(&[784.0, 1174.7], 0.085), 0.55, 0.047),
        room(&beep(&[523.3, 523.3], 0.13), 0.55, 0.054),
        room(&struck(0.16, 0x6c078965, 0.5, &[[1870.0, 0.5, 0.022], [2963.0, 0.35, 0.016], [4230.0, 0.2, 0.010]]), 0.9, 0.190),
        room(&struck(0.20, 0x5d588b65, 0.4, &[[1130.0, 0.6, 0.030], [1742.0, 0.4, 0.024], [2590.0, 0.2, 0.012]]), 0.9, 0.200),
        room(&creak(1.5, 0x4c957f2d, 26.0, 64.0, [(212.0, 26.0), (338.0, 34.0), (617.0, 60.0), (893.0, 80.0)]), 0.8, 0.155),
        room(&creak(0.9, 0x14057b7e, 34.0, 47.0, [(163.0, 20.0), (281.0, 30.0), (454.0, 40.0), (1210.0, 110.0)]), 0.8, 0.145),
        room(&struck(0.12, 0x2545f491, 1.6, &[[912.0, 0.35, 0.012], [1586.0, 0.25, 0.008]]), 0.7, 0.130),
        room(&struck(0.10, 0x369dea0f, 2.2, &[[2140.0, 0.25, 0.006], [3270.0, 0.15, 0.004]]), 0.7, 0.100),
        room(&struck(0.14, 0x11c9dc5, 1.2, &[[604.0, 0.45, 0.018], [1033.0, 0.25, 0.010]]), 0.7, 0.152),
        clip(include_bytes!("../../../assets/sound/valve.ulaw"), 0.21, false),
        clip(include_bytes!("../../../assets/sound/strain.ulaw"), 0.51, false),
    ]
}

fn hash(a: u32, b: u32) -> f64 {
    let mut h = a.wrapping_add(1).wrapping_mul(0x9e3779b1) ^ b.wrapping_add(1).wrapping_mul(0x85ebca77);
    h = (h ^ (h >> 15)).wrapping_mul(0xc2b2ae3d);
    h = (h ^ (h >> 13)).wrapping_mul(0x27d4eb2f);
    (h ^ (h >> 16)) as f64 / 4_294_967_296.0
}

/// A short sound that starts: which one, its level, its side (-1 left, 1 right)
/// and its pace.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Cue {
    pub sound: usize,
    pub level: f64,
    pub side: f64,
    pub pace: f64,
}

/// Those that start in ]from, to] of the time spent aboard.
pub fn cues(from: f64, to: f64, dust: bool) -> Vec<Cue> {
    let mut out = Vec::new();
    for (i, (every, often, first, count)) in HAPPENS.into_iter().enumerate() {
        if i == DUST && !dust {
            continue;
        }
        for k in (from / every).floor() as u32..=(to / every).floor() as u32 {
            let h = |j: u32| hash(k, 8 * i as u32 + j);
            let at = (k as f64 + h(0)) * every;
            if at > from && at <= to && h(1) < often {
                out.push(Cue {
                    sound: first + (h(2) * count as f64) as usize,
                    level: 0.45 + 0.55 * h(3),
                    side: 1.6 * h(4) - 0.8,
                    pace: 0.88 + 0.24 * h(5),
                });
            }
        }
    }
    out
}

/// Whether the front of energy (`flashAt`, scene.wgsl) went by at radius r.
fn front(from: f64, to: f64, r: f64) -> bool {
    let turn = |t: f64| ((t - (r - 1.2) / 0.47) / 21.0).floor();
    to > from && to - from < 1.0 && turn(to) > turn(from)
}

/// The lowest note, near the hole.
fn near(r: f64) -> f64 {
    let k = ((16.0 - r) / 13.0).clamp(0.0, 1.0);
    k * k * (3.0 - 2.0 * k)
}

/// What the sounds need to know of an image.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Heard {
    pub playing: bool,
    pub aboard: bool,
    /// How far the hole is, unless the view is of something else.
    pub r: Option<f64>,
    pub cinema: bool,
    /// Artistic engine load, following the pitch of the ship, independent of head turns.
    pub load: f64,
    /// The time of the disk, while the fronts of energy show.
    pub front: Option<f64>,
}
impl Heard {
    pub fn of(state: &RenderState, settings: &Settings) -> Self {
        let cinema = settings.style == ImageStyle::Cinema;
        let away = matches!(settings.cam, CameraMode::Planet | CameraMode::Sun | CameraMode::Wormhole);
        Self {
            playing: !settings.paused,
            aboard: state.ship.is_some_and(|ship| ship.inside),
            r: (!away).then(|| state.cam_pos.iter().map(|&x| x as f64 * x as f64).sum::<f64>().sqrt()),
            cinema,
            load: state.ship.map_or(0.0, |ship| ((ship.ahead[1] as f64 + 0.053) / 0.016).clamp(0.0, 1.0)),
            front: (cinema && settings.gas_glow && !away).then_some(state.disk_time as f64),
        }
    }
}

/// From one image to the next: the levels to go to, and what starts.
#[derive(Debug, Clone, Default)]
pub struct Score {
    clock: f64,
    load: Option<f64>,
    front: Option<f64>,
}
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Orders {
    pub aboard: bool,
    pub near: f64,
    pub load: f64,
    pub cues: Vec<Cue>,
}
impl Score {
    /// `dt`: seconds since the last image.
    pub fn step(&mut self, heard: &Heard, dt: f64) -> Orders {
        let was = std::mem::replace(&mut self.front, heard.front);
        let aboard = heard.playing && heard.aboard;
        let load = std::mem::replace(&mut self.load, aboard.then_some(heard.load));
        let mut orders = Orders { aboard, load: heard.load, near: if heard.playing { heard.r.map_or(0.0, near) } else { 0.0 }, cues: vec![] };
        if aboard {
            let from = self.clock;
            self.clock += dt.clamp(0.0, 0.25);
            orders.cues = cues(from, self.clock, heard.cinema);
            if let Some(last) = load {
                if last < 0.56 && heard.load >= 0.56 {
                    orders.cues.push(Cue { sound: VALVE, level: 1.0, side: -0.46, pace: 1.0 });
                }
                if last < 0.82 && heard.load >= 0.82 {
                    orders.cues.push(Cue { sound: STRAIN, level: 1.0, side: 0.18, pace: 1.0 });
                }
            }
            if let (Some(a), Some(b), Some(r)) = (was, heard.front, heard.r)
                && front(a, b, r)
            {
                orders.cues.push(Cue { sound: PULSE, level: 1.0, side: 0.0, pace: 1.0 });
            }
        }
        orders
    }
}

/// Between two samples, around a loop.
fn sample(data: &[f32], at: f64) -> f64 {
    let i = at as usize;
    let (a, b) = (data[i % data.len()] as f64, data[(i + 1) % data.len()] as f64);
    a + (b - a) * at.fract()
}

/// Adds everything up for the sound card.
pub struct Mixer {
    bank: Arc<Vec<Vec<f32>>>,
    rate: f64,
    /// Read twice, from two places: wide, and never twice alike.
    loops: [[f64; 2]; LOOPS],
    voices: Vec<(Cue, f64)>,
    aboard: f64,
    near: f64,
    volume: f64,
    engine: f64,
    pace: f64,
    to: [f64; 5],
}
impl Mixer {
    pub fn new(bank: Arc<Vec<Vec<f32>>>, rate: f64) -> Self {
        let loops = std::array::from_fn(|i| [0.0, 0.43 * bank[i].len() as f64]);
        Self { bank, rate, loops, voices: vec![], aboard: 0.0, near: 0.0, volume: 0.0, engine: 0.0, pace: 1.0, to: [0.0; 5] }
    }
    pub fn obey(&mut self, orders: &Orders, volume: f64) {
        self.to = [f64::from(u8::from(orders.aboard)), orders.near, 1.4 * volume * volume, 0.18 + 0.88 * orders.load.powi(2), 0.82 + 0.24 * orders.load];
        self.voices.extend(orders.cues.iter().map(|&cue| (cue, 0.0)));
    }
    pub fn hush(&mut self) {
        self.to[..3].fill(0.0);
    }
    /// The next sample, left and right.
    pub fn next(&mut self) -> [f32; 2] {
        // It fades in, and stops dead: outside there is no air.
        let ease = |x: &mut f64, to: f64, time: f64| *x += (to - *x) * (1.0 - (-1.0 / (time * self.rate)).exp());
        ease(&mut self.aboard, self.to[0], if self.to[0] > 0.0 { 0.45 } else { 0.02 });
        ease(&mut self.near, self.to[1], 0.6);
        ease(&mut self.volume, self.to[2], 0.03);
        ease(&mut self.engine, self.to[3], 0.32);
        ease(&mut self.pace, self.to[4], 0.32);
        let step = RATE / self.rate;
        let mut sum = [0.0; 2];
        for (i, places) in self.loops.iter_mut().enumerate() {
            let data = &self.bank[i];
            let (gain, stride, width) = match i {
                DEEP => (self.near, step, 0.7),
                ENGINE => (self.aboard * self.engine, step * self.pace, 0.36),
                _ => (self.aboard, step, 0.7),
            };
            for (at, side) in places.iter_mut().zip([-width, width]) {
                let x = gain * sample(data, *at);
                *at = (*at + stride) % data.len() as f64;
                add(&mut sum, x, side);
            }
        }
        self.voices.retain_mut(|(cue, at)| {
            let data = &self.bank[cue.sound];
            add(&mut sum, self.aboard * cue.level * sample(data, *at), cue.side);
            *at += step * cue.pace;
            *at < (data.len() - 1) as f64
        });
        // Never past full scale, whatever adds up.
        sum.map(|x| (self.volume * x).tanh() as f32)
    }
}
/// As StereoPannerNode places a mono sound.
fn add(sum: &mut [f64; 2], x: f64, side: f64) {
    let (s, c) = ((side + 1.0) * TAU / 8.0).sin_cos();
    sum[0] += x * c;
    sum[1] += x * s;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::camera::CameraController;

    /// Both editions make the same sounds and start them at the same times.
    #[test]
    fn sounds_are_those_of_the_web() {
        let fixture: serde_json::Value = serde_json::from_str(include_str!("../../../tools/fixtures/sound.json")).unwrap();
        let bank = bank();
        let expected = fixture["bank"].as_array().unwrap();
        assert_eq!(bank.len(), expected.len());
        for (i, (data, expected)) in bank.iter().zip(expected).enumerate() {
            assert_eq!(data.len() as u64, expected["length"].as_u64().unwrap(), "{i}");
            let levels = expected["levels"].as_array().unwrap();
            for (k, level) in levels.iter().enumerate() {
                let part = &data[k * data.len() / levels.len()..(k + 1) * data.len() / levels.len()];
                let rms = (part.iter().map(|&x| x as f64 * x as f64).sum::<f64>() / part.len() as f64).sqrt();
                assert!((rms - level.as_f64().unwrap()).abs() < 1e-5, "sound {i}, part {k}: {rms} for {level}");
            }
            assert!((data[0] - data[data.len() - 1]).abs() < 0.01, "{i} clicks at its ends");
        }
        let started = cues(0.0, 120.0, true);
        let expected = fixture["cues"].as_array().unwrap();
        assert_eq!(started.len(), expected.len());
        for (cue, expected) in started.iter().zip(expected) {
            assert_eq!(cue.sound as u64, expected[0].as_u64().unwrap());
            for (k, x) in [cue.level, cue.side, cue.pace].into_iter().enumerate() {
                assert!((x - expected[k + 1].as_f64().unwrap()).abs() < 1e-9);
            }
        }
        // Cut in images, the time starts the same sounds.
        let cut: usize = (0..7200).map(|i| cues(i as f64 / 60.0, (i + 1) as f64 / 60.0, true).len()).sum();
        assert_eq!(cut, started.len());
        assert!(cues(0.0, 120.0, false).iter().all(|cue| cue.sound < 12));
    }

    #[test]
    fn one_valve_and_one_rattle_per_burn() {
        let mut score = Score::default();
        let mut run = |load, aboard| {
            let heard = Heard { playing: true, aboard, r: Some(12.6), cinema: true, front: None, load };
            score.step(&heard, 0.0).cues.into_iter().map(|cue| cue.sound).collect::<Vec<_>>()
        };
        assert!(run(0.9, true).is_empty());
        assert!(run(0.4, true).is_empty());
        assert_eq!(run(0.56, true), [VALVE]);
        assert_eq!(run(0.82, true), [STRAIN]);
        assert!(run(0.9, true).is_empty());
        assert!(run(0.2, false).is_empty());
        assert!(run(0.9, true).is_empty());
        assert!(run(0.2, true).is_empty());
        assert_eq!(run(0.9, true), [VALVE, STRAIN]);
    }

    /// Aboard the ship is heard, and nothing of it once outside.
    #[test]
    fn silence_outside() {
        let bank = Arc::new(bank());
        let play = |shot: &str, glow: bool, paused: bool| {
            let (mut cam, mut settings) = (CameraController::default(), Settings::interstellar());
            cam.shoot(&mut settings, crate::Shot::find(shot).unwrap(), 0.0, false);
            (settings.gas_glow, settings.paused) = (glow, paused);
            (cam, settings)
        };
        let (mut score, mut mixer) = (Score::default(), Mixer::new(bank, 48_000.0));
        let mut run = |(mut cam, settings): (CameraController, Settings), seconds: usize| {
            let (mut pulses, mut sum, mut peak) = (0, 0.0f64, 0.0f32);
            for frame in 0..seconds * 60 {
                let state = cam.step(&settings, 0.0, 1000.0 / 60.0, 1280, 720, 120.0, 0.6);
                let orders = score.step(&Heard::of(&state, &settings), 1.0 / 60.0);
                pulses += orders.cues.iter().filter(|cue| cue.sound == PULSE).count();
                mixer.obey(&orders, 1.0);
                for _ in 0..800 {
                    let [a, b] = mixer.next();
                    peak = peak.max(a.abs()).max(b.abs());
                    // The last half: past the fades.
                    if 2 * frame >= seconds * 60 {
                        sum += (a as f64).powi(2) + (b as f64).powi(2);
                    }
                }
            }
            (pulses, (sum / (seconds * 48_000) as f64).sqrt(), peak)
        };
        let (pulses, aboard, peak) = run(play("cabin", true, false), 26);
        assert_eq!(pulses, 1, "a front goes by every 21 units of the time of the disk, slower here");
        assert!((0.05..0.3).contains(&aboard) && (0.2..0.98).contains(&peak), "{aboard} {peak}");
        let (_, outside, _) = run(play("ship", true, false), 4);
        assert!(outside > 0.0 && outside < 0.12, "{outside}");
        let (_, planet, _) = run(play("sea", true, false), 14);
        assert!(planet < 1e-4, "{planet}");
        run(play("cabin", false, false), 4);
        let (pulses, paused, _) = run(play("cabin", false, true), 14);
        assert!(pulses == 0 && paused < 1e-4, "{paused}");
    }
}
