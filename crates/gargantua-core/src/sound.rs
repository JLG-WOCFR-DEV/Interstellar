//! The sounds: nothing carries them in space, the ship is alive aboard (SON1), and
//! the planets have air: wind, giant waves, cracking ice (SON2). Original Sound
//! recordings and procedural details: loops and short sounds, which of them play,
//! then a mixer for the native edition. Kept in step with `web/sound.js`; both are
//! held to `tools/fixtures/sound.json`. An organ may play over all of it (SON3). Among
//! the Pillars of Creation nothing sounds either: there an ambience plays (NEB4).

use std::{f64::consts::TAU, ops::Range, sync::Arc};

use crate::{
    camera::RenderState,
    nebula,
    sea::{self, smoothstep},
    settings::{CameraMode, ImageStyle, Settings, World},
};

pub const RATE: f64 = 24_000.0;
/// The loops: air and machines behind the panels, the fans, the engines through
/// the metal, and the lowest note of all, the hole's; then those of the planets:
/// the wind, the roar and the foam of the waves, the whistling cold, and the rain
/// on the glass of the ship; then the chord and the breath of the nebula.
const LOOPS: [usize; 11] = [0, 1, 2, 3, WIND, WIND + 1, WIND + 2, WIND + 3, WIND + 4, NEBULA, NEBULA + 1];
const ENGINE: usize = 2;
const DEEP: usize = 3;
const VALVE: usize = 18;
const STRAIN: usize = 19;
const PUMP: usize = 20;
const FRAME: usize = 21;
const VENT: usize = 22;
const WIND: usize = 23;
/// What the glass lets through of the wind, the roar, the foam and the cold, and
/// of the short sounds of the planets.
const GLASS: [f64; 4] = [0.45, 0.50, 0.10, 0.20];
const MUFFLED: f64 = 0.45;
/// A wave that goes by. From here on, the short sounds of the planets.
const CREST: usize = WIND + 5;
/// The stops of the organ, each a note swelling and dying in a nave: the pedal,
/// two ranks of principals and a flute.
const ORGAN: usize = CREST + 4;
/// The MIDI note each was recorded at.
const STOPS: [f64; 4] = [36.0, 58.0, 67.0, 79.0];
/// The ambience of the nebula: a wide chord, the breath of the dust, then four
/// notes that ring far away, now and then.
const NEBULA: usize = ORGAN + 4;
/// Seconds of a chord, then the chords: pedal and four voices.
const CHORD: f64 = 8.4;
const CHORDS: [[u32; 5]; 8] = [
    [38, 57, 62, 64, 69],
    [34, 58, 62, 65, 69],
    [31, 58, 62, 65, 70],
    [36, 55, 62, 64, 72],
    [41, 57, 60, 67, 72],
    [39, 55, 58, 65, 70],
    [34, 53, 62, 65, 70],
    [33, 57, 62, 64, 67],
];
/// A front of energy under the ship.
const PULSE: usize = 4;
/// What happens by itself: every so many seconds, how often it does, the first of
/// its sounds and how many there are. Aboard, dust and sand only fly in Cinema, and
/// never over the ocean, where it rains; then on the ice, which cracks and groans; last, the notes of the nebula.
const HAPPENS: [(f64, f64, usize, usize); 8] = [
    (7.3, 0.54, 5, 3),
    (2.9, 0.50, 8, 2),
    (12.7, 0.80, 10, 2),
    (1.13, 0.32, 12, 3),
    (17.3, 0.85, 15, 3),
    (8.3, 0.70, CREST + 1, 2),
    (15.1, 0.75, CREST + 3, 1),
    (6.7, 0.72, NEBULA + 2, 4),
];
const ABOARD: Range<usize> = 0..3;
const DUSTY: Range<usize> = 0..5;
const ICE: Range<usize> = 5..7;
const FAR: Range<usize> = 7..8;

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
/// Lets through what lies around f, which may move. The smaller q, the purer.
struct Sweep {
    q: f64,
    low: f64,
    band: f64,
}
impl Sweep {
    fn new(q: f64) -> Self {
        Self { q, low: 0.0, band: 0.0 }
    }
    fn run(&mut self, x: f64, f: f64) -> f64 {
        let k = 2.0 * (std::f64::consts::PI * f / RATE).sin();
        self.low += k * self.band;
        self.band += k * (x - self.low - self.q * self.band);
        self.q * self.band
    }
}
/// Comes and goes, from 0 to 1, about f times a second.
struct Gust(Noise, Low, Low, f64);
impl Gust {
    fn new(seed: u32, f: f64) -> Self {
        Self(Noise(seed), Low::new(f), Low::new(f), 90.0 / f.sqrt())
    }
    fn next(&mut self) -> f64 {
        let slow = self.2.run(self.1.run(self.0.next()));
        (0.45 + self.3 * slow).clamp(0.0, 1.0)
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
/// In the open: cliffs and clouds send it back, late and dull.
fn afar(dry: &[f64], peak: f64) -> Vec<f32> {
    let n = dry.len() + (1.9 * RATE) as usize;
    let mut out = vec![0.0; n];
    let dry = |i: usize| dry.get(i).copied().unwrap_or(0.0);
    for (late, gain, f) in [(0, 1.0, 9000.0), (8900, 0.34, 1300.0), (17300, 0.24, 800.0), (30100, 0.15, 500.0)] {
        let mut dull = Low::new(f);
        for (i, out) in out.iter_mut().enumerate().skip(late) {
            *out += gain * dull.run(dry(i - late));
        }
    }
    for (i, out) in out.iter_mut().enumerate() {
        *out *= ((n - i) as f64 / (0.4 * RATE)).min(1.0);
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
/// A handful of sand thrown at the ship: grains that tick on the glass, more and
/// more, then the last ones; the heavier knock on the hull, the finest only hiss.
fn sand(seconds: f64, seed: u32, many: f64) -> Vec<f64> {
    let (mut n, mut gusts, mut high) = (Noise(seed), Gust::new(seed ^ 0x5bd1e995, 7.0), Low::new(3800.0));
    let mut glass = [(2350.0, 420.0), (3180.0, 520.0), (4260.0, 640.0), (5570.0, 800.0), (7240.0, 950.0)].map(Ring::new);
    let mut panel = [(690.0, 90.0), (1120.0, 130.0)].map(Ring::new);
    shot(seconds, |t, u| {
        let come = (t / 0.12).min(1.0) * (1.0 - u).powf(1.4) * (0.35 + 0.9 * gusts.next());
        let lands = 0.5 + 0.5 * n.next() < many * come / RATE;
        let on = (2.5 + 2.499 * n.next()) as usize;
        let (size, w) = ((0.5 + 0.5 * n.next()).powi(3), n.next());
        let mut x = 0.022 * come * (w - high.run(w));
        for (i, ring) in glass.iter_mut().enumerate() {
            x += ring.run(if lands && i == on { 1.0 + 3.0 * size } else { 0.0 });
        }
        for ring in &mut panel {
            x += ring.run(if lands && size > 0.6 { 3.0 * size } else { 0.0 });
        }
        (4.0 * x).tanh()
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
fn wind() -> Vec<f32> {
    let (mut n, mut gust, mut air) = (Noise(0x1f123bb5), Gust::new(0x5bd1e995, 0.28), Sweep::new(0.55));
    let [mut a, mut b, mut cut] = [120.0, 170.0, 28.0].map(Low::new);
    let next = || {
        let (w, g) = (n.next(), gust.next());
        let x = b.run(a.run(w));
        air.run(w, 190.0 + 430.0 * g) * (0.22 + 1.1 * g * g) + 0.9 * (x - cut.run(x)) * (0.5 + g)
    };
    looped(19, 0.085, next, &[])
}
/// Tons of water that fall, far and near.
fn roar() -> Vec<f32> {
    let (mut n, mut gust, mut fall) = (Noise(0x27220a95), Gust::new(0x165667b1, 0.5), Gust::new(0x3d4d51cb, 2.6));
    let ([mut a, mut b, mut cut], mut mid) = ([85.0, 210.0, 24.0].map(Low::new), Sweep::new(0.8));
    let next = || {
        let (w, g, f) = (n.next(), gust.next(), fall.next());
        let x = b.run(a.run(w));
        3.2 * (x - cut.run(x)) * (0.55 + 0.9 * f) + 0.85 * mid.run(w, 330.0 + 260.0 * g) * (0.4 + g)
    };
    looped(17, 0.13, next, &[])
}
fn foam() -> Vec<f32> {
    let (mut n, mut gust, mut fall) = (Noise(0x9e3779b), Gust::new(0x7f4a7c15, 0.45), Gust::new(0x41c64e6d, 5.0));
    let [mut cut, mut soft] = [850.0, 4200.0].map(Low::new);
    let next = || {
        let w = n.next();
        soft.run(w - cut.run(w)) * (0.35 + 0.8 * gust.next()) * (0.6 + 0.5 * fall.next())
    };
    looped(13, 0.070, next, &[])
}
/// Thin air between blades of ice: three whistles that wander.
fn cold() -> Vec<f32> {
    let (mut n, mut air) = (Noise(0x2c1b3c6d), Sweep::new(0.7));
    let mut whistles = [(0x297a2d39, 0.21, 520.0, 1.0), (0x12fad5c9, 0.17, 810.0, 0.7), (0x6b43a9b5, 0.26, 1270.0, 0.4)]
        .map(|(seed, pace, f, gain)| (Gust::new(seed, pace), Sweep::new(0.035), f, gain));
    let next = || {
        let w = n.next();
        whistles.iter_mut().fold(0.0, |sum, (gust, sweep, f, gain)| {
            let g = gust.next();
            sum + *gain * 2.6 * g * g * sweep.run(w, *f * (0.86 + 0.28 * g))
        }) + 0.42 * air.run(w, 700.0)
    };
    looped(23, 0.050, next, &[])
}
/// Drops on the canopy, the small ones many and high, the big ones few and dull,
/// over the wash of all those too fine to tell apart.
fn rain() -> Vec<f32> {
    let (mut n, mut squall) = (Noise(0x3ab1f69d), Gust::new(0x62e2ac0d, 0.35));
    let [mut cut, mut soft] = [600.0, 3000.0].map(Low::new);
    let mut glass = [(3150.0, 780.0), (2080.0, 560.0), (1340.0, 420.0), (830.0, 330.0), (510.0, 260.0)].map(Ring::new);
    let next = || {
        let come = 0.30 + squall.next();
        let lands = 0.5 + 0.5 * n.next() < 130.0 * come / RATE;
        let (size, w) = (0.5 + 0.5 * n.next(), n.next());
        let on = (5.0 * size.powi(2)) as usize;
        let mut x = 0.06 * come * soft.run(w - cut.run(w));
        for (i, ring) in glass.iter_mut().enumerate() {
            x += ring.run(if lands && i == on { (1 << i) as f64 * (0.5 + size * size) } else { 0.0 });
        }
        (4.0 * x).tanh()
    };
    looped(17, 0.050, next, &[])
}
/// The crest goes over: it swells, falls all around, and drains away.
fn crest() -> Vec<f32> {
    let (mut n, mut fall) = (Noise(0x53a9b4d1), Gust::new(0x2e1b2138, 4.0));
    let [mut a, mut b, mut cut, mut high, mut soft] = [75.0, 160.0, 22.0, 700.0, 3600.0].map(Low::new);
    let dry = shot(7.5, |t, u| {
        let (w, f) = (n.next(), fall.next());
        let x = b.run(a.run(w));
        let body = (1.0 - (-t * 1.6).exp()) * (-(t - 0.9).max(0.0) * 0.75).exp();
        let spray = (1.0 - (-t * 0.9).exp()) * (-(t - 1.6).max(0.0) * 0.55).exp();
        (5.0 * (x - cut.run(x)) * body * (0.7 + 0.6 * f) + 0.34 * soft.run(w - high.run(w)) * spray * (0.6 + 0.6 * f)) * (8.0 * (1.0 - u)).min(1.0)
    });
    level(&dry, 1.3, true)
}
/// A long crack: in a sheet of ice the high notes travel faster than the low
/// ones, and a snap far away arrives as a falling cry.
fn crack(seed: u32, from: f64, slow: f64, boom: f64) -> Vec<f32> {
    let (mut n, mut soft, mut phase) = (Noise(seed), Low::new(2400.0), 0.0f64);
    let dry = shot(1.6, |t, u| {
        phase += TAU * (55.0 + from / (1.0 + t / slow).powi(2)) / RATE;
        let snap = 1.4 * soft.run(n.next()) * (-t * 70.0).exp();
        let cry = (phase.sin() + 0.3 * (2.0 * phase).sin()) * (-t * 7.0).exp();
        let low = boom * (TAU * 47.0 * t).sin() * (1.0 - (-t * 30.0).exp()) * (-t * 3.2).exp();
        (snap + cry + low) * (t / 0.002).min(1.0) * (10.0 * (1.0 - u)).min(1.0)
    });
    afar(&dry, 0.52)
}
/// Fifths and seconds piled up from a low D, each doubled a hair apart: they swell
/// and sink in turn, for ever.
fn chord() -> Vec<f32> {
    let (mut n, mut blow, mut air) = (Noise(0x2a5f1c37), Gust::new(0x4be98134, 0.15), Sweep::new(0.6));
    looped(17, 0.075, || { let (w, g) = (n.next(), blow.next()); air.run(w, 240.0 + 420.0 * g) * (0.3 + g) }, &[
        [1248.0, 1.6, 3.0],
        [1250.0, 1.1, 2.0],
        [1870.0, 1.2, 2.0],
        [1873.0, 0.8, 5.0],
        [2496.0, 0.8, 4.0],
        [2497.0, 0.6, 3.0],
        [2802.0, 0.55, 1.0],
        [2804.0, 0.45, 2.0],
        [3740.0, 0.42, 3.0],
        [3743.0, 0.34, 1.0],
        [4198.0, 0.28, 2.0],
        [4200.0, 0.24, 5.0],
        [11207.0, 0.07, 3.0],
        [11210.0, 0.06, 2.0],
    ])
}
/// Dust that slides by, with grains too fine to tell apart.
fn breath() -> Vec<f32> {
    let (mut n, mut blow, mut fine) = (Noise(0x3d20adea), Gust::new(0x1c69b3f7, 0.16), Gust::new(0x6ed9eba1, 0.6));
    let (mut air, mut high, mut soft) = (Sweep::new(0.5), Low::new(2600.0), Low::new(5200.0));
    looped(19, 0.060, || {
        let (w, g, f) = (n.next(), blow.next(), fine.next());
        air.run(w, 130.0 + 260.0 * g) * (0.35 + g * g) + 0.10 * soft.run(w - high.run(w)) * f * f
    }, &[])
}
/// A star far away: a note of glass that opens slowly, in a nave.
fn star(note: f64) -> Vec<f32> {
    let dry = shot(2.6, |t, u| {
        let x = (TAU * note * t).sin() * (-t / 0.80).exp() + 0.30 * (TAU * 2.003 * note * t).sin() * (-t / 0.45).exp() + 0.10 * (TAU * 3.011 * note * t).sin() * (-t / 0.25).exp();
        x * smoothstep(0.0, 0.05, t) * (10.0 * (1.0 - u)).min(1.0)
    });
    nave(&dry, 0.115)
}
/// One stop: its partials, each on two ranks a hair apart that beat slowly, and
/// the wind in the pipes. It swells, holds, and dies in a long echo.
fn stop(seed: u32, note: f64, seconds: f64, breath: f64, partials: &[f64], peak: f64) -> Vec<f32> {
    let (mut n, mut air) = (Noise(seed), Sweep::new(0.5));
    let f = 440.0 * ((note - 69.0) / 12.0).exp2();
    let dry = shot(seconds, |t, u| {
        let fall = 1.0 - smoothstep(0.62, 1.0, u);
        let mut x = breath * air.run(n.next(), 3.1 * f);
        for (i, gain) in partials.iter().enumerate() {
            let h = i as f64 + 1.0;
            let ranks = (TAU * f * h * t).sin() + 0.38 * (TAU * f * h * 1.0017 * t + 1.7 * h).sin();
            x += gain * ranks * smoothstep(0.0, 1.5 + 0.25 * h, t);
        }
        x * smoothstep(0.0, 0.9, t) * fall
    });
    nave(&dry, peak)
}
/// A long stone room: eight echoes that go on for seconds, spread by two more.
fn nave(dry: &[f64], peak: f64) -> Vec<f32> {
    let n = dry.len() + (3.6 * RATE) as usize;
    let dry = |i: usize| dry.get(i).copied().unwrap_or(0.0);
    let mut far = vec![0.0; n];
    for d in [1129, 1277, 1433, 1601, 1759, 1913, 2069, 2221] {
        let (mut line, mut dull) = (vec![0.0; d], Low::new(2300.0));
        for (i, far) in far.iter_mut().enumerate() {
            let y = line[i % d];
            line[i % d] = dry(i) + 0.88 * dull.run(y);
            *far += 0.125 * y;
        }
    }
    for d in [353, 113] {
        let mut line = vec![0.0; d];
        for (i, x) in far.iter_mut().enumerate() {
            let y = line[i % d] - 0.6 * *x;
            line[i % d] = *x + 0.6 * y;
            *x = y;
        }
    }
    for (i, x) in far.iter_mut().enumerate() {
        *x = (0.55 * dry(i) + 0.9 * *x) * ((n - i) as f64 / (0.8 * RATE)).min(1.0);
    }
    level(&far, peak, true)
}

/// Every sound, at RATE: half a second of work, the organ
/// included.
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
        room(&sand(1.5, 0x3ad8025f, 90.0), 0.5, 0.20),
        room(&sand(2.8, 0x0fc19dc6, 330.0), 0.5, 0.26),
        room(&sand(4.2, 0x76f988da, 170.0), 0.5, 0.22),
        clip(include_bytes!("../../../assets/sound/valve.ulaw"), 0.21, false),
        clip(include_bytes!("../../../assets/sound/strain.ulaw"), 0.51, false),
        clip(include_bytes!("../../../assets/sound/pump.ulaw"), 0.19, false),
        clip(include_bytes!("../../../assets/sound/frame.ulaw"), 0.32, false),
        clip(include_bytes!("../../../assets/sound/vent.ulaw"), 0.23, false),
        wind(),
        roar(),
        foam(),
        cold(),
        rain(),
        crest(),
        crack(0x71374491, 2900.0, 0.055, 0.5),
        crack(0x3956c25b, 1700.0, 0.085, 0.9),
        afar(&creak(2.8, 0x59f111f1, 9.0, 23.0, [(71.0, 12.0), (118.0, 16.0), (187.0, 24.0), (322.0, 40.0)]), 0.42),
        stop(0x243185be, STOPS[0], 14.0, 0.10, &[1.0, 0.55, 0.34, 0.20, 0.10, 0.07], 0.240),
        stop(0x550c7dc3, STOPS[1], 12.5, 0.12, &[1.0, 0.50, 0.24, 0.20, 0.07, 0.09, 0.0, 0.05], 0.175),
        stop(0x72be5d74, STOPS[2], 12.5, 0.14, &[1.0, 0.42, 0.20, 0.14, 0.05, 0.05], 0.135),
        stop(0x80deb1fe, STOPS[3], 4.5, 0.20, &[1.0, 0.10, 0.16, 0.02, 0.03], 0.090),
        chord(),
        breath(),
        star(587.33),
        star(659.26),
        star(880.0),
        star(987.77),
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

/// Those that start in ]from, to] of the time spent there.
fn cues(from: f64, to: f64, there: Range<usize>) -> Vec<Cue> {
    let mut out = Vec::new();
    for i in there {
        let (every, often, first, count) = HAPPENS[i];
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

/// The notes of the organ that start in ]from, to] of the time it has played. The
/// chords come back every minute or so; which voices rest, and the flute that
/// wanders over them, never do.
fn notes(from: f64, to: f64) -> Vec<Cue> {
    let mut out = Vec::new();
    let mut add = |at: f64, note: u32, level: f64, side: f64| {
        if at > from && at <= to {
            let stop = [43, 62, 73].iter().filter(|&&top| note > top).count();
            out.push(Cue { sound: ORGAN + stop, level, side, pace: ((note as f64 - STOPS[stop]) / 12.0).exp2() });
        }
    };
    for k in ((from / CHORD).floor() as u32).saturating_sub(1)..=(to / CHORD).floor() as u32 {
        let (start, chord) = (k as f64 * CHORD, CHORDS[k as usize % 8]);
        let h = |j: u32| hash(k, 64 + j);
        for (i, note) in chord.into_iter().enumerate() {
            let j = i as u32;
            // The third voice breathes now and then, never the pedal nor the top.
            if i == 2 && h(20) < 0.3 {
                continue;
            }
            let side = if i == 0 { 0.0 } else { 0.35 * j as f64 - 0.875 + 0.2 * h(j) };
            add(start + 0.05 + 0.16 * j as f64 + 0.12 * h(5 + j), note, 0.80 + 0.20 * h(10 + j), side);
        }
        for j in 0..8 {
            if h(30 + j) < 0.27 {
                let note = chord[1 + (4.0 * h(40 + j)) as usize];
                let note = if note < 62 { note + 24 } else { note + 12 };
                add(start + (j as f64 + 0.5) / 8.0 * CHORD, note, 0.45 + 0.45 * h(50 + j), 1.2 * h(60 + j) - 0.6);
            }
        }
    }
    out
}

/// The shuttle leaves the ring (DET9): its latches, the frame that is let go, the
/// last of the air between the two doors, then the pumps. When each starts (s).
const UNDOCK: [(f64, Cue); 6] = [
    (0.10, Cue { sound: VALVE, level: 1.0, side: -0.20, pace: 0.92 }),
    (0.42, Cue { sound: VALVE, level: 0.9, side: 0.25, pace: 0.84 }),
    (0.70, Cue { sound: FRAME, level: 1.0, side: 0.0, pace: 0.80 }),
    (0.95, Cue { sound: VENT, level: 1.0, side: 0.10, pace: 0.80 }),
    (2.40, Cue { sound: PUMP, level: 0.8, side: -0.10, pace: 0.90 }),
    (5.20, Cue { sound: STRAIN, level: 0.6, side: 0.30, pace: 0.88 }),
];
/// Those of them heard from one image to the next, `was` the time in the last one.
fn undock(was: Option<f64>, t: f64) -> impl Iterator<Item = Cue> {
    // It starts with its shot, not in the middle of it.
    let from = was.unwrap_or(if t < 0.3 { 0.0 } else { t });
    UNDOCK.into_iter().filter(move |&(at, _)| at > from && at <= t).map(|(_, cue)| cue)
}

/// Whether the front of energy (`flashAt`, scene.wgsl) went by at radius r.
fn front(from: f64, to: f64, r: f64) -> bool {
    let turn = |t: f64| ((t - (r - 1.2) / 0.47) / 21.0).floor();
    to > from && to - from < 1.0 && turn(to) > turn(from)
}

/// Level of the organ: it swells near the hole.
fn organ(near: f64) -> f64 {
    0.7 + 0.5 * near
}

/// Levels of the chord and of the breath of the nebula, by how close its matter is.
fn mist(close: f64) -> [f64; 2] {
    [1.0 - 0.45 * close, 0.12 + 0.88 * close * close]
}

/// The lowest note, near the hole.
fn near(r: f64) -> f64 {
    let k = ((16.0 - r) / 13.0).clamp(0.0, 1.0);
    k * k * (3.0 - 2.0 * k)
}

/// The place of a camera in the air of a planet, in planet radii: its altitude,
/// how far ahead of the nearest crest it lies (`sea::swell`), how high that crest
/// is and how much it breaks.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Air {
    pub world: World,
    pub high: f64,
    pub s: f64,
    pub crest: f64,
    pub breaks: f64,
}
impl Air {
    /// Levels of the wind, the roar, the foam, the cold and the rain, and the pace
    /// of the wind. The air thins out to nothing over the clouds. Aboard, the glass
    /// lets the low sounds through and keeps the others out; the drops that show on
    /// it (vsCabin, cabin.wgsl) are heard.
    fn levels(&self, aboard: bool) -> [f64; 6] {
        let glass = if aboard { GLASS } else { [1.0; 4] };
        let air = self.outdoors();
        let rain = if aboard && self.world == World::Ocean { 1.0 - smoothstep(0.0225, 0.045, self.high) } else { 0.0 };
        [air[0] * glass[0], air[1] * glass[1], air[2] * glass[2], air[3] * glass[3], rain, air[4]]
    }
    /// The same but for the rain, in the open.
    fn outdoors(&self) -> [f64; 5] {
        let thin = 1.0 - smoothstep(0.03, 0.12, self.high);
        let low = (-self.high / 0.010).exp();
        if self.world == World::Sand {
            // A dry wind that rumbles over the crests, and the sand it drives hisses.
            let drift = (-self.high / 0.006).exp();
            return [0.62 * thin * (0.45 + 0.55 * low), 0.10 * thin * low, 0.46 * thin * drift, 0.0, 0.74 + 0.16 * low];
        }
        if self.world == World::Ice {
            // It whistles between the plates of cloud, and the snow hisses along
            // the ground.
            let howl = (-((self.high - 0.0165) / 0.0075).powi(2)).exp();
            let snow = (-self.high / 0.004).exp();
            return [0.40 * thin * (0.5 + 0.5 * low), 0.0, 0.70 * thin * snow, thin * (0.40 + 0.60 * howl), 0.82 + 0.30 * howl];
        }
        let wave = self.wave();
        [
            thin * (0.30 + 0.50 * low + 0.20 * wave),
            thin * (0.22 * low + 0.90 * wave * (0.6 + 0.4 * self.breaks)),
            thin * (0.20 * low + wave * (0.25 + 0.75 * self.breaks)),
            0.0,
            0.90 + 0.24 * wave,
        ]
    }
    /// How close a crest is, from 0 to 1.
    fn wave(&self) -> f64 {
        if self.crest < 1e-5 {
            return 0.0;
        }
        let x = self.s / self.crest / if self.s > 0.0 { 4.0 } else { 1.5 };
        (self.crest / 0.0075).min(1.0) / (1.0 + x * x) * (-(self.high - 1.2 * self.crest).max(0.0) / 0.008).exp()
    }
    /// The crest catches the camera, which did not jump over it.
    fn caught(&self, was: &Air) -> bool {
        let x = |air: &Air| air.s / air.crest.max(1e-5);
        self.world == World::Ocean && was.world == World::Ocean && x(was) > 0.0 && x(self) <= 0.0 && x(was) - x(self) < 0.5
    }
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
    /// Over a planet, the ship far from it included: there the air is none.
    pub air: Option<Air>,
    /// Among the Pillars of Creation, how close their matter is, from 0 to 1.
    pub nebula: Option<f64>,
    /// Seconds since the shuttle left the ring.
    pub undock: Option<f64>,
    pub organ: bool,
}
impl Heard {
    pub fn of(state: &RenderState, settings: &Settings) -> Self {
        let cinema = settings.style == ImageStyle::Cinema;
        let away = matches!(settings.cam, CameraMode::Planet | CameraMode::Sun | CameraMode::Nebula | CameraMode::Wormhole);
        Self {
            playing: !settings.paused,
            organ: settings.organ,
            aboard: state.ship.is_some_and(|ship| ship.inside),
            undock: state.undock,
            nebula: state.nebula.then(|| nebula::close(state.cam_pos.map(f64::from))),
            r: (!away).then(|| state.cam_pos.iter().map(|&x| x as f64 * x as f64).sum::<f64>().sqrt()),
            cinema,
            // Over a planet it cruises.
            load: match state.ship {
                Some(ship) if !ship.ocean => crate::ship::thrust(state.disk_time as f64).0,
                Some(ship) if ship.inside => 0.3,
                _ => 0.0,
            },
            front: (cinema && settings.gas_glow && !away).then_some(state.disk_time as f64),
            air: state.over.map(|[yaw, pitch, high]| {
                let sea::Swell { s, high: crest, breaks } = sea::swell(sea::place(yaw, pitch), state.disk_time as f64);
                Air { world: settings.world, high, s, crest, breaks }
            }),
        }
    }
}

/// From one image to the next: the levels to go to, and what starts.
#[derive(Debug, Clone, Default)]
pub struct Score {
    clock: f64,
    outside: f64,
    adrift: f64,
    music: f64,
    air: Option<Air>,
    load: Option<f64>,
    front: Option<f64>,
    undock: Option<f64>,
}
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Orders {
    pub paused: bool,
    pub burning: bool,
    pub aboard: bool,
    pub near: f64,
    pub load: f64,
    /// `Air::levels`, when there is some to hear.
    pub air: Option<[f64; 6]>,
    /// `mist`, at the nebula.
    pub nebula: Option<[f64; 2]>,
    /// Level of the organ, fuller near the hole.
    pub organ: f64,
    pub cues: Vec<Cue>,
}
impl Score {
    /// `dt`: seconds since the last image.
    pub fn step(&mut self, heard: &Heard, dt: f64) -> Orders {
        let aboard = heard.playing && heard.aboard;
        let burning = aboard && heard.air.is_none();
        let was = std::mem::replace(&mut self.front, if aboard { heard.front } else { None });
        let left = std::mem::replace(&mut self.undock, if aboard { heard.undock } else { None });
        let load = std::mem::replace(&mut self.load, burning.then_some(heard.load));
        let mut orders = Orders { paused: !heard.playing, burning, aboard, load: heard.load, near: if heard.playing { heard.r.map_or(0.0, near) } else { 0.0 }, ..Orders::default() };
        if aboard {
            let from = self.clock;
            self.clock += dt.clamp(0.0, 0.25);
            let wet = heard.air.is_some_and(|air| air.world == World::Ocean);
            orders.cues = cues(from, self.clock, if heard.cinema && !wet { DUSTY } else { ABOARD });
            if let Some(t) = heard.undock {
                orders.cues.extend(undock(left, t));
            }
            if let Some(last) = load.filter(|_| burning) {
                if last < 0.56 && heard.load >= 0.56 {
                    orders.cues.push(Cue { sound: VALVE, level: 1.0, side: -0.46, pace: 1.0 });
                    orders.cues.push(Cue { sound: PUMP, level: 1.0, side: 0.08, pace: 1.0 });
                }
                if last < 0.82 && heard.load >= 0.82 {
                    orders.cues.push(Cue { sound: STRAIN, level: 1.0, side: 0.18, pace: 1.0 });
                }
                if last < 0.93 && heard.load >= 0.93 {
                    orders.cues.push(Cue { sound: FRAME, level: 1.0, side: -0.32, pace: 0.90 });
                }
                if last > 0.45 && heard.load <= 0.45 {
                    orders.cues.push(Cue { sound: VENT, level: 1.0, side: 0.44, pace: 0.86 });
                }
            }
            if let (Some(a), Some(b), Some(r)) = (was, heard.front, heard.r)
                && front(a, b, r)
            {
                orders.cues.push(Cue { sound: PULSE, level: 1.0, side: 0.0, pace: 1.0 });
            }
        }
        if heard.organ && heard.playing {
            orders.organ = organ(orders.near);
            let from = self.music;
            self.music += dt.clamp(0.0, 0.25);
            orders.cues.extend(notes(from, self.music));
        }
        if let Some(close) = heard.nebula.filter(|_| heard.playing) {
            orders.nebula = Some(mist(close));
            let from = self.adrift;
            self.adrift += dt.clamp(0.0, 0.25);
            orders.cues.extend(cues(from, self.adrift, FAR).into_iter().map(|cue| Cue { pace: 1.0, ..cue }));
        }
        let air = heard.air.filter(|air| heard.playing && air.high < 0.12);
        let was = std::mem::replace(&mut self.air, air);
        if let Some(air) = air {
            let levels = air.levels(aboard);
            orders.air = Some(levels);
            let glass = if aboard { MUFFLED } else { 1.0 };
            if air.world == World::Ice {
                let from = self.outside;
                self.outside += dt.clamp(0.0, 0.25);
                let cold = air.outdoors()[3] * glass;
                orders.cues.extend(cues(from, self.outside, ICE).into_iter().map(|cue| Cue { level: cue.level * cold, ..cue }));
            } else if was.is_some_and(|was| air.caught(&was)) {
                orders.cues.push(Cue { sound: CREST, level: air.wave() * (0.75 + 0.25 * air.breaks) * glass, side: 0.0, pace: 1.0 });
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
    loops: [[f64; 2]; LOOPS.len()],
    voices: Vec<(Cue, f64, bool)>,
    aboard: f64,
    near: f64,
    volume: f64,
    engine: f64,
    pace: f64,
    to: [f64; 5],
    /// Whether there is air to hear, then its levels (`Air::levels`).
    open: f64,
    air: [f64; 6],
    air_to: Option<[f64; 6]>,
    /// The same for the nebula.
    adrift: f64,
    mist: [f64; 2],
    mist_to: Option<[f64; 2]>,
    organ: [f64; 2],
}
impl Mixer {
    pub fn new(bank: Arc<Vec<Vec<f32>>>, rate: f64) -> Self {
        let loops = LOOPS.map(|i| [0.0, 0.43 * bank[i].len() as f64]);
        let air = [0.0, 0.0, 0.0, 0.0, 0.0, 1.0];
        Self { bank, rate, loops, voices: vec![], aboard: 0.0, near: 0.0, volume: 0.0, engine: 0.0, pace: 1.0, to: [0.0; 5], open: 0.0, air, air_to: None, adrift: 0.0, mist: [0.0; 2], mist_to: None, organ: [0.0; 2] }
    }
    pub fn obey(&mut self, orders: &Orders, volume: f64) {
        let volume = if orders.paused { 0.0 } else { volume };
        if !orders.burning {
            for (cue, _, fading) in &mut self.voices {
                if (VALVE..WIND).contains(&cue.sound) {
                    *fading = true;
                }
            }
        }
        self.to = [f64::from(u8::from(orders.aboard)), orders.near, 1.4 * volume * volume, 0.18 + 0.88 * orders.load.powi(2), 0.82 + 0.24 * orders.load];
        self.air_to = orders.air;
        self.mist_to = orders.nebula;
        self.organ[1] = orders.organ;
        self.voices.extend(orders.cues.iter().map(|&cue| (cue, 0.0, false)));
    }
    pub fn hush(&mut self) {
        self.to[..3].fill(0.0);
        self.air_to = None;
        self.mist_to = None;
        self.organ[1] = 0.0;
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
        ease(&mut self.open, f64::from(u8::from(self.air_to.is_some())), if self.air_to.is_some() { 0.45 } else { 0.05 });
        let to = self.organ[1];
        ease(&mut self.organ[0], to, if to > 0.0 { 1.5 } else { 0.35 });
        if let Some(to) = self.air_to {
            for (x, to) in self.air.iter_mut().zip(to) {
                ease(x, to, 0.4);
            }
        }
        ease(&mut self.adrift, f64::from(u8::from(self.mist_to.is_some())), if self.mist_to.is_some() { 1.2 } else { 0.25 });
        if let Some(to) = self.mist_to {
            for (x, to) in self.mist.iter_mut().zip(to) {
                ease(x, to, 0.6);
            }
        }
        let step = RATE / self.rate;
        let mut sum = [0.0; 2];
        for (i, places) in LOOPS.into_iter().zip(&mut self.loops) {
            let data = &self.bank[i];
            let (gain, stride, width) = match i {
                WIND => (self.open * self.air[0], step * self.air[5], 0.8),
                NEBULA.. => (self.adrift * self.mist[i - NEBULA], step, 0.8),
                WIND.. => (self.open * self.air[i - WIND], step, 0.8),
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
        self.voices.retain_mut(|(cue, at, fading)| {
            if *fading {
                ease(&mut cue.level, 0.0, 0.02);
                if cue.level < 1e-5 {
                    return false;
                }
            }
            let data = &self.bank[cue.sound];
            let bus = [self.aboard, self.open, self.organ[0], self.adrift][[CREST, ORGAN, NEBULA].iter().filter(|&&first| cue.sound >= first).count()];
            add(&mut sum, bus * cue.level * sample(data, *at), cue.side);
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
            let (first, last) = (data[0], data[data.len() - 1]);
            if LOOPS.contains(&i) {
                let step = data.windows(2).map(|x| (x[1] - x[0]).abs()).fold(0.0, f32::max);
                assert!((first - last).abs() < step, "{i} clicks at its seam");
            } else {
                assert!(first.abs() < 0.01 && last.abs() < 0.01, "{i} clicks at its ends");
            }
        }
        let mut started = cues(0.0, 120.0, DUSTY);
        let aboard = started.len();
        started.extend(cues(0.0, 120.0, ICE));
        started.extend(cues(0.0, 120.0, FAR));
        let expected = fixture["cues"].as_array().unwrap();
        assert_eq!(started.len(), expected.len());
        for (cue, expected) in started.iter().zip(expected) {
            assert_eq!(cue.sound as u64, expected[0].as_u64().unwrap());
            for (k, x) in [cue.level, cue.side, cue.pace].into_iter().enumerate() {
                assert!((x - expected[k + 1].as_f64().unwrap()).abs() < 1e-9);
            }
        }
        // Cut in images, the time starts the same sounds.
        let cut: usize = (0..7200).map(|i| cues(i as f64 / 60.0, (i + 1) as f64 / 60.0, DUSTY).len()).sum();
        assert_eq!(cut, aboard);
        assert!(cues(0.0, 120.0, ABOARD).iter().all(|cue| cue.sound < 12));
        // The organ plays the same notes.
        let played: Vec<Cue> = (0..12000).flat_map(|i| notes(i as f64 / 60.0, (i + 1) as f64 / 60.0)).collect();
        let whole = notes(0.0, 200.0);
        assert_eq!(played.len(), whole.len());
        let expected = fixture["notes"].as_array().unwrap();
        assert_eq!(whole.len(), expected.len());
        for (cue, expected) in whole.iter().zip(expected) {
            assert!(played.contains(cue));
            assert_eq!(cue.sound as u64, expected[0].as_u64().unwrap());
            for (k, x) in [cue.level, cue.side, cue.pace].into_iter().enumerate() {
                assert!((x - expected[k + 1].as_f64().unwrap()).abs() < 1e-9);
            }
            // A stop is never stretched far from the note it was made at.
            assert!((0.74..1.37).contains(&cue.pace), "{cue:?}");
        }
        // The air carries the same levels.
        for row in fixture["air"].as_array().unwrap() {
            let x: Vec<f64> = row.as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).collect();
            let air = Air { world: [World::Ocean, World::Ice, World::Sand][x[0] as usize], high: x[1], s: x[2], crest: x[3], breaks: x[4] };
            for (got, want) in air.levels(false).into_iter().chain(air.levels(true)).chain([air.wave()]).zip(&x[5..]) {
                assert!((got - want).abs() < 1e-9, "{air:?}: {got} {want}");
            }
        }
    }

    #[test]
    fn burn_stages_only_on_threshold_crossings() {
        let mut score = Score::default();
        let mut run = |load, aboard| {
            let heard = Heard { playing: true, aboard, r: Some(12.6), cinema: true, front: None, load, air: None, nebula: None, undock: None, organ: false };
            score.step(&heard, 0.0).cues.into_iter().map(|cue| cue.sound).collect::<Vec<_>>()
        };
        assert!(run(0.9, true).is_empty());
        assert_eq!(run(0.4, true), [VENT]);
        assert_eq!(run(0.56, true), [VALVE, PUMP]);
        assert_eq!(run(0.82, true), [STRAIN]);
        assert!(run(0.9, true).is_empty());
        assert!(run(0.2, false).is_empty());
        assert!(run(0.9, true).is_empty());
        assert_eq!(run(0.2, true), [VENT]);
        assert_eq!(run(0.97, true), [VALVE, PUMP, STRAIN, FRAME]);
        assert!(run(0.99, true).is_empty());
        let mut cut = Heard { playing: true, aboard: true, r: None, cinema: true, front: None, load: 0.3, air: Some(Air { world: World::Ocean, high: 0.01, s: 1.0, crest: 0.0, breaks: 0.0 }), nebula: None, undock: None, organ: false };
        assert!(score.step(&cut, 0.0).cues.is_empty());
        cut.air = None;
        cut.load = 0.99;
        assert!(score.step(&cut, 0.0).cues.is_empty());
        // Boarding from exterior follow at full thrust (6.2 Rs) never fires a valve cue.
        let ext = Heard { playing: true, aboard: false, r: Some(6.2), cinema: true, front: None, load: 0.99, air: None, nebula: None, undock: None, organ: false };
        assert!(score.step(&ext, 0.0).cues.is_empty());
        let boarded = Heard { aboard: true, ..ext };
        assert!(score.step(&boarded, 0.0).cues.is_empty());
    }

    /// The latches of the undocking are heard once, from its start, aboard.
    #[test]
    fn latches_let_go_once() {
        let mut heard = Heard { playing: true, aboard: true, r: Some(12.6), cinema: false, front: None, load: 0.5, air: None, nebula: None, undock: None, organ: false };
        let mut run = |ts: &[f64], aboard| {
            let mut score = Score { clock: 1e-3, ..Score::default() };
            heard.aboard = aboard;
            ts.iter().flat_map(|&t| {
                heard.undock = Some(t);
                score.step(&heard, 0.0).cues
            }).map(|cue| cue.sound).collect::<Vec<_>>()
        };
        let film: Vec<f64> = (1..60 * 8).map(|i| i as f64 / 60.0).collect();
        assert_eq!(run(&film, true), [VALVE, VALVE, FRAME, VENT, PUMP, STRAIN]);
        assert!(run(&film, false).is_empty());
        assert!(run(&[4.0, 4.01], true).is_empty());
        assert_eq!(run(&[4.0, 5.3], true), [STRAIN]);
    }

    /// Each crest that catches the sea view falls once; one jumped over does not.
    #[test]
    fn one_crash_per_wave() {
        let (mut cam, mut settings) = (CameraController::default(), Settings::interstellar());
        cam.shoot(&mut settings, crate::Shot::find("sea").unwrap(), 0.0, false);
        let (mut score, mut crashes) = (Score::default(), vec![]);
        for frame in 0..600 * 30 {
            let state = cam.step(&settings, 0.0, 1000.0 / 30.0, 1280, 720, 120.0, 0.6);
            let orders = score.step(&Heard::of(&state, &settings), 1.0 / 30.0);
            crashes.extend(orders.cues.iter().filter(|cue| cue.sound == CREST).map(|cue| (frame / 30, cue.level)));
        }
        assert!(crashes.len() == 2 && crashes[1].0 - crashes[0].0 > 100 && crashes.iter().all(|x| x.1 > 0.3), "{crashes:?}");
        let at = |s| Air { world: World::Ocean, high: 0.009, s, crest: 0.008, breaks: 1.0 };
        assert!(at(-0.0008).caught(&at(0.0008)) && !at(-0.16).caught(&at(0.16)) && !at(0.0008).caught(&at(-0.0008)));
    }

    /// Over the ocean the glass rings with rain and not with sand, over the ice the
    /// other way round; it keeps the hiss of the foam out, less so the roar.
    #[test]
    fn rain_on_the_glass() {
        let heard = |shot: &str| {
            let (mut cam, mut settings) = (CameraController::default(), Settings::interstellar());
            cam.shoot(&mut settings, crate::Shot::find(shot).unwrap(), 0.0, false);
            let (mut score, mut sand, mut last) = (Score::default(), 0, None);
            for _ in 0..120 * 10 {
                let state = cam.step(&settings, 0.0, 100.0, 1280, 720, 120.0, 0.6);
                let orders = score.step(&Heard::of(&state, &settings), 0.1);
                sand += orders.cues.iter().filter(|cue| (12..VALVE).contains(&cue.sound)).count();
                last = orders.air;
            }
            (last.unwrap(), sand)
        };
        let [(sea, _), (over_sea, wet), (ice, _), (over_ice, dry)] = ["sea", "sea-cabin", "ice-cliffs", "ice-cabin"].map(heard);
        assert!(sea[4] == 0.0 && over_sea[4] == 1.0 && ice[4] == 0.0 && over_ice[4] == 0.0);
        assert!(wet == 0 && dry > 20, "{wet} {dry}");
        assert!(over_ice[3] < 0.3 * ice[3], "{over_ice:?} {ice:?}");
        let air = Air { world: World::Ocean, high: 0.003, s: 0.02, crest: 0.008, breaks: 0.7 };
        let (open, shut) = (air.levels(false), air.levels(true));
        assert!(shut[1] / open[1] > 4.0 * shut[2] / open[2]);
        // Nothing falls over the clouds.
        assert_eq!(Air { high: 0.05, ..air }.levels(true)[4], 0.0);
    }

    /// Aboard the ship is heard, outside only a low note, and the air of the planets.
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
        // The planets have air, which stops below the ships that arrive.
        for (shot, levels) in [
            ("sea", 0.08..0.2),
            ("clouds", 0.03..0.08),
            ("arrival", 0.0..1e-4),
            ("ice-ground", 0.04..0.15),
            ("ice-cliffs", 0.04..0.15),
            ("ice-arrival", 0.0..1e-4),
            ("sea-cabin", 0.06..0.2),
            ("ice-cabin", 0.05..0.2),
        ] {
            let (_, air, peak) = run(play(shot, true, false), 12);
            assert!(levels.contains(&air) && peak < 0.95, "{shot}: {air} {peak}");
        }
        let (_, paused, _) = run(play("sea", true, true), 4);
        assert!(paused < 1e-4, "{paused}");
        // Among the pillars an ambience, which leaves with them.
        for (shot, levels) in [("nebula-face", 0.03..0.12), ("nebula-heads", 0.03..0.12), ("nebula-cluster", 0.03..0.12), ("ice-arrival", 0.0..1e-4)] {
            let (_, adrift, peak) = run(play(shot, false, false), 14);
            assert!(levels.contains(&adrift) && peak < 0.8, "{shot}: {adrift} {peak}");
        }
        // The organ is no sound of the scene: it plays in space too, not in pause.
        for (shot, paused, levels) in [("arrival", false, 0.03..0.15), ("arrival", true, 0.0..1e-4), ("wide", false, 0.03..0.18)] {
            let (cam, mut settings) = play(shot, false, paused);
            settings.organ = true;
            let (_, organ, peak) = run((cam, settings), if paused { 6 } else { 20 });
            assert!(levels.contains(&organ) && peak < 0.95, "{shot}, paused {paused}: {organ} {peak}");
        }
        run(play("cabin", false, false), 4);
        let (pulses, paused, _) = run(play("cabin", false, true), 1);
        assert!(pulses == 0 && paused < 1e-4, "{paused}");
    }
}
