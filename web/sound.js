// The sounds: nothing carries them in space, the ship is alive aboard (SON1), and
// the planets have air: wind, giant waves, cracking ice (SON2). An organ may play
// over all of it (SON3). Among the Pillars of Creation nothing sounds either: there an
// ambience plays (NEB4).
// Original Sound recordings plus procedural detail, mixed in real time.
// Both web editions stay in step with crates/gargantua-core/src/sound.rs (tools/test-sound.js).
const SOUND_RATE = 24000;
const SOUND_ENGINE = 2, SOUND_PULSE = 4, SOUND_VALVE = 18, SOUND_STRAIN = 19, SOUND_PUMP = 20, SOUND_FRAME = 21, SOUND_VENT = 22;
const SOUND_WIND = 23, SOUND_CREST = SOUND_WIND + 5, SOUND_ORGAN = SOUND_CREST + 4, SOUND_NEBULA = SOUND_ORGAN + 4;
const soundBank = (() => {
  const TAU = 2*Math.PI, R = SOUND_RATE;
  const noise = seed => () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return (seed >>> 0)/2147483648 - 1;
  };
  const low = f => { const k = 1 - Math.exp(-TAU*f/R); let y = 0; return x => y += k*(x - y); };
  // Rings at f, for about 0.5/wide seconds.
  const ring = (f, wide) => {
    const r = Math.exp(-Math.PI*wide/R), w = TAU*f/R, a = 2*r*Math.cos(w), g = 2*(1 - r)*Math.sin(w);
    let y1 = 0, y2 = 0;
    return x => { const y = g*x + a*y1 - r*r*y2; y2 = y1; y1 = y; return y; };
  };
  // Lets through what lies around f, which may move. The smaller q, the purer.
  const sweep = q => {
    let low = 0, band = 0;
    return (x, f) => { const k = 2*Math.sin(Math.PI*f/R); low += k*band; band += k*(x - low - q*band); return q*band; };
  };
  // Comes and goes, from 0 to 1, about f times a second.
  const gust = (seed, f) => {
    const n = noise(seed), a = low(f), b = low(f), k = 90/Math.sqrt(f);
    return () => Math.min(1, Math.max(0, 0.45 + k*b(a(n()))));
  };
  const level = (out, want, peak) => {
    let sum = 0, top = 0;
    for (const x of out) { sum += x*x; top = Math.max(top, Math.abs(x)); }
    const k = want/(peak ? top : Math.sqrt(sum/out.length));
    const made = new Float32Array(out.length);
    for (let i = 0; i < made.length; i++) made[i] = out[i]*k;
    return made;
  };
  // A loop without a seam: what follows its end melts into its start. Tones
  // [turns in the loop, level, turns of its swell] close by themselves.
  // In slices, for the page to go on drawing.
  const loop = function* (seconds, rms, next, tones) {
    const n = seconds*R, fade = R, out = new Float64Array(n + fade);
    for (let i = 0; i < n + fade; i++) { out[i] = next(); if (i%4096 === 0) yield; }
    for (let i = 0; i < fade; i++) { const k = i/fade; out[i] = out[i]*Math.sqrt(k) + out[n + i]*Math.sqrt(1 - k); }
    const body = level(out.subarray(0, n), 1);
    out.set(body);
    for (const [turns, gain, swell] of tones) for (let i = 0; i < n; i++) {
      const u = TAU*i/n;
      out[i] += gain*Math.sin(turns*u)*(0.75 + 0.25*Math.sin(swell*u + turns));
      if (i%4096 === 0) yield;
    }
    return level(out.subarray(0, n), rms);
  };
  // In a small metal room: four echoes that go on and grow dull.
  const room = (dry, wet, peak) => {
    const out = new Float64Array(dry.length + 0.45*R);
    for (const d of [701, 887, 1051, 1231]) {
      const line = new Float64Array(d), dull = low(1900);
      for (let i = 0; i < out.length; i++) {
        const y = line[i%d];
        line[i%d] = (dry[i] ?? 0) + 0.62*dull(y);
        out[i] += 0.25*wet*y;
      }
    }
    for (let i = 0; i < out.length; i++) out[i] = (out[i] + (dry[i] ?? 0))*Math.min(1, (out.length - i)/(0.1*R));
    return level(out, peak, true);
  };
  // In the open: cliffs and clouds send it back, late and dull.
  const afar = (dry, peak) => {
    const out = new Float64Array(dry.length + 1.9*R);
    for (const [late, gain, f] of [[0, 1, 9000], [8900, 0.34, 1300], [17300, 0.24, 800], [30100, 0.15, 500]]) {
      const dull = low(f);
      for (let i = late; i < out.length; i++) out[i] += gain*dull(dry[i - late] ?? 0);
    }
    for (let i = 0; i < out.length; i++) out[i] *= Math.min(1, (out.length - i)/(0.4*R));
    return level(out, peak, true);
  };
  const shot = (seconds, next) => { const out = new Float64Array(Math.round(seconds*R)); for (let i = 0; i < out.length; i++) out[i] = next(i/R, i/out.length); return out; };
  const beep = (notes, each) => shot(notes.length*each + 0.05, t => {
    const k = Math.min(notes.length - 1, Math.floor(t/each)), s = t - k*each;
    return (Math.sin(TAU*notes[k]*t) + 0.18*Math.sin(TAU*2*notes[k]*t))*Math.min(1, s/0.004)*Math.exp(-s*15);
  });
  // Small things that ring when struck: [Hz, level, seconds].
  const struck = (seconds, seed, grit, modes) => {
    const n = noise(seed), soft = low(3200);
    return shot(seconds, t => {
      let x = grit*soft(n())*Math.exp(-t*160);
      for (const [f, gain, last] of modes) x += gain*Math.sin(TAU*f*t)*Math.exp(-t/last);
      return x*Math.min(1, t/0.0012);
    });
  };
  // Metal that gives way in small slips, faster then slower.
  const creak = (seconds, seed, slow, fast, modes) => {
    const n = noise(seed), rings = modes.map(([f, wide]) => ring(f, wide)), wander = low(5);
    let phase = 0;
    return shot(seconds, (t, u) => {
      const bow = Math.sin(Math.PI*u);
      phase += (slow + (fast - slow)*bow)*(1 + 6*wander(n()))/R;
      let kick = 0;
      if (phase >= 1) { phase -= 1; kick = 0.65 + 0.35*n(); }
      let x = 0;
      for (const r of rings) x += r(kick);
      return x*Math.pow(bow, 0.7);
    });
  };
  // A handful of sand thrown at the ship: grains that tick on the glass, more and
  // more, then the last ones; the heavier knock on the hull, the finest only hiss.
  const sand = (seconds, seed, many) => {
    const n = noise(seed), gusts = gust(seed ^ 0x5bd1e995, 7), high = low(3800);
    const glass = [[2350, 420], [3180, 520], [4260, 640], [5570, 800], [7240, 950]].map(([f, wide]) => ring(f, wide));
    const panel = [ring(690, 90), ring(1120, 130)];
    return shot(seconds, (t, u) => {
      const come = Math.min(1, t/0.12)*Math.pow(1 - u, 1.4)*(0.35 + 0.9*gusts());
      const lands = 0.5 + 0.5*n() < many*come/R, on = Math.floor(2.5 + 2.499*n()), size = Math.pow(0.5 + 0.5*n(), 3), w = n();
      let x = 0.022*come*(w - high(w));
      for (let i = 0; i < 5; i++) x += glass[i](lands && i === on ? 1 + 3*size : 0);
      for (const r of panel) x += r(lands && size > 0.6 ? 3*size : 0);
      return Math.tanh(4*x);
    });
  };
  // Air and machines behind the panels, the engines through the metal, and the
  // lowest note of all, the hole's.
  const hull = () => {
    const n = noise(0x2f6e2b1), a = low(95), b = low(130), cut = low(24), mid = ring(148, 60), sway = low(0.7);
    return loop(13, 0.050, () => { const w = n(), x = b(a(w)); return (x - cut(x))*(1 + 22*sway(w)) + 0.10*mid(w); },
      [[481, 0.34, 2], [702, 0.22, 3], [1066, 0.10, 5]]);
  };
  // G.711 μ-law at 12 kHz. Interpolate up to the bank rate, wrapping only loops.
  const clip = (name, gain, looped = false) => () => {
    const bytes = atob(SOUND_CLIPS[name]), out = new Float32Array(2*bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      const u = ~bytes.charCodeAt(i);
      const magnitude = ((132 + ((u & 15) << 3)) << ((u >> 4) & 7)) - 132;
      out[2*i] = (u & 128 ? -1 : 1)*magnitude*gain/32768;
    }
    for (let i = 1; i < out.length; i += 2)
      out[i] = 0.5*(out[i-1] + (out[i+1] ?? (looped ? out[0] : 0)));
    return out;
  };
  const deep = () => {
    const n = noise(0x3c6ef35), a = low(48), b = low(48), cut = low(18);
    return loop(17, 0.075, () => { const x = b(a(n())); return x - cut(x); },
      [[527, 0.9, 1], [697, 0.8, 2], [935, 0.6, 3], [1394, 0.22, 2]]);
  };
  // A front of energy under the ship: a swell, a fall, and the hull that answers.
  const pulse = () => {
    const n = noise(0x1db7104), a = low(110), b = low(110), rattle = [ring(236, 14), ring(391, 18)];
    let phase = 0;
    return room(shot(4.2, t => {
      phase += TAU*(33 + 34*Math.exp(-t*1.9))/R;
      const w = n(), swell = 1 - Math.exp(-t*9), fall = Math.exp(-t*1.25);
      const shake = Math.exp(-Math.pow((t - 0.42)/0.28, 2));
      return swell*fall*(Math.sin(phase) + 0.35*Math.sin(2*phase) + 0.12*Math.sin(3*phase) + 1.6*b(a(w))) + shake*(rattle[0](w) + 0.7*rattle[1](w));
    }), 0.35, 0.39);
  };
  const wind = () => {
    const n = noise(0x1f123bb5), blow = gust(0x5bd1e995, 0.28), air = sweep(0.55), a = low(120), b = low(170), cut = low(28);
    return loop(19, 0.085, () => {
      const w = n(), g = blow(), x = b(a(w));
      return air(w, 190 + 430*g)*(0.22 + 1.1*g*g) + 0.9*(x - cut(x))*(0.5 + g);
    }, []);
  };
  // Tons of water that fall, far and near.
  const roar = () => {
    const n = noise(0x27220a95), blow = gust(0x165667b1, 0.5), fall = gust(0x3d4d51cb, 2.6), a = low(85), b = low(210), cut = low(24), mid = sweep(0.8);
    return loop(17, 0.13, () => {
      const w = n(), g = blow(), f = fall(), x = b(a(w));
      return 3.2*(x - cut(x))*(0.55 + 0.9*f) + 0.85*mid(w, 330 + 260*g)*(0.4 + g);
    }, []);
  };
  const foam = () => {
    const n = noise(0x9e3779b), blow = gust(0x7f4a7c15, 0.45), fall = gust(0x41c64e6d, 5), cut = low(850), soft = low(4200);
    return loop(13, 0.070, () => { const w = n(); return soft(w - cut(w))*(0.35 + 0.8*blow())*(0.6 + 0.5*fall()); }, []);
  };
  // Thin air between blades of ice: three whistles that wander.
  const cold = () => {
    const n = noise(0x2c1b3c6d), air = sweep(0.7);
    const whistles = [[0x297a2d39, 0.21, 520, 1], [0x12fad5c9, 0.17, 810, 0.7], [0x6b43a9b5, 0.26, 1270, 0.4]]
      .map(([seed, pace, f, gain]) => { const blow = gust(seed, pace), through = sweep(0.035); return w => { const g = blow(); return gain*2.6*g*g*through(w, f*(0.86 + 0.28*g)); }; });
    return loop(23, 0.050, () => { const w = n(); let sum = 0; for (const x of whistles) sum += x(w); return sum + 0.42*air(w, 700); }, []);
  };
  // Drops on the canopy, the small ones many and high, the big ones few and dull,
  // over the wash of all those too fine to tell apart.
  const rain = () => {
    const n = noise(0x3ab1f69d), squall = gust(0x62e2ac0d, 0.35), cut = low(600), soft = low(3000);
    const glass = [[3150, 780], [2080, 560], [1340, 420], [830, 330], [510, 260]].map(([f, wide]) => ring(f, wide)), weigh = [1, 2, 4, 8, 16];
    return loop(17, 0.050, () => {
      const come = 0.30 + squall(), lands = 0.5 + 0.5*n() < 130*come/R, size = 0.5 + 0.5*n(), w = n(), on = Math.floor(5*size*size);
      let x = 0.06*come*soft(w - cut(w));
      for (let i = 0; i < 5; i++) x += glass[i](lands && i === on ? weigh[i]*(0.5 + size*size) : 0);
      return Math.tanh(4*x);
    }, []);
  };
  // The crest goes over: it swells, falls all around, and drains away.
  const crest = () => {
    const n = noise(0x53a9b4d1), fall = gust(0x2e1b2138, 4), a = low(75), b = low(160), cut = low(22), high = low(700), soft = low(3600);
    return level(shot(7.5, (t, u) => {
      const w = n(), f = fall(), x = b(a(w));
      const body = (1 - Math.exp(-t*1.6))*Math.exp(-Math.max(0, t - 0.9)*0.75), spray = (1 - Math.exp(-t*0.9))*Math.exp(-Math.max(0, t - 1.6)*0.55);
      return (5*(x - cut(x))*body*(0.7 + 0.6*f) + 0.34*soft(w - high(w))*spray*(0.6 + 0.6*f))*Math.min(1, 8*(1 - u));
    }), 1.3, true);
  };
  // A long crack: in a sheet of ice the high notes travel faster than the low
  // ones, and a snap far away arrives as a falling cry.
  const crack = (seed, from, slow, boom) => () => {
    const n = noise(seed), soft = low(2400);
    let phase = 0;
    return afar(shot(1.6, (t, u) => {
      phase += TAU*(55 + from/(1 + t/slow)**2)/R;
      const snap = 1.4*soft(n())*Math.exp(-t*70), cry = (Math.sin(phase) + 0.3*Math.sin(2*phase))*Math.exp(-t*7);
      const deep = boom*Math.sin(TAU*47*t)*(1 - Math.exp(-t*30))*Math.exp(-t*3.2);
      return (snap + cry + deep)*Math.min(1, t/0.002)*Math.min(1, 10*(1 - u));
    }), 0.52);
  };
  // A long stone room: eight echoes that go on for seconds, spread by two more.
  const nave = function* (dry, peak) {
    const n = dry.length + 3.6*R, far = new Float64Array(n);
    for (const d of [1129, 1277, 1433, 1601, 1759, 1913, 2069, 2221]) {
      const line = new Float64Array(d), dull = low(2300);
      for (let i = 0; i < n; i++) {
        const y = line[i%d];
        line[i%d] = (dry[i] ?? 0) + 0.88*dull(y);
        far[i] += 0.125*y;
        if (i%32768 === 0) yield;
      }
    }
    for (const d of [353, 113]) {
      const line = new Float64Array(d);
      for (let i = 0; i < n; i++) { const y = line[i%d] - 0.6*far[i]; line[i%d] = far[i] + 0.6*y; far[i] = y; }
      yield;
    }
    for (let i = 0; i < n; i++) far[i] = (0.55*(dry[i] ?? 0) + 0.9*far[i])*Math.min(1, (n - i)/(0.8*R));
    return level(far, peak, true);
  };
  // One stop of the organ: its partials, each on two ranks a hair apart that beat
  // slowly, and the wind in the pipes. It swells, holds, and dies in a long echo.
  const step = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a)/(b - a))); return k*k*(3 - 2*k); };
  const stop = (seed, note, seconds, breath, partials, peak) => function* () {
    const n = noise(seed), air = sweep(0.5), f = 440*Math.pow(2, (note - 69)/12), dry = new Float64Array(seconds*R);
    for (let i = 0; i < dry.length; i++) {
      const t = i/R;
      let x = breath*air(n(), 3.1*f);
      for (let h = 1; h <= partials.length; h++)
        x += partials[h - 1]*(Math.sin(TAU*f*h*t) + 0.38*Math.sin(TAU*f*h*1.0017*t + 1.7*h))*step(0, 1.5 + 0.25*h, t);
      dry[i] = x*step(0, 0.9, t)*(1 - step(0.62, 1, i/dry.length));
      if (i%4096 === 0) yield;
    }
    return yield* nave(dry, peak);
  };
  // The nebula: fifths and seconds piled up from a low D, each doubled a hair apart,
  // that swell and sink in turn; dust that slides by; a note of glass, far away.
  const chord = () => {
    const n = noise(0x2a5f1c37), blow = gust(0x4be98134, 0.15), air = sweep(0.6);
    return loop(17, 0.075, () => { const w = n(), g = blow(); return air(w, 240 + 420*g)*(0.3 + g); },
      [[1248, 1.6, 3], [1250, 1.1, 2], [1870, 1.2, 2], [1873, 0.8, 5], [2496, 0.8, 4], [2497, 0.6, 3], [2802, 0.55, 1], [2804, 0.45, 2], [3740, 0.42, 3], [3743, 0.34, 1], [4198, 0.28, 2], [4200, 0.24, 5], [11207, 0.07, 3], [11210, 0.06, 2]]);
  };
  const breath = () => {
    const n = noise(0x3d20adea), blow = gust(0x1c69b3f7, 0.16), fine = gust(0x6ed9eba1, 0.6), air = sweep(0.5), high = low(2600), soft = low(5200);
    return loop(19, 0.060, () => { const w = n(), g = blow(), f = fine(); return air(w, 130 + 260*g)*(0.35 + g*g) + 0.10*soft(w - high(w))*f*f; }, []);
  };
  const star = note => () => nave(shot(2.6, (t, u) =>
    (Math.sin(TAU*note*t)*Math.exp(-t/0.80) + 0.30*Math.sin(TAU*2.003*note*t)*Math.exp(-t/0.45) + 0.10*Math.sin(TAU*3.011*note*t)*Math.exp(-t/0.25))
      *step(0, 0.05, t)*Math.min(1, 10*(1 - u))), 0.115);
  // In the order of sound.rs. Those of the organ and of the nebula are only made for them.
  return {
    loops: [0, 1, 2, 3, SOUND_WIND, SOUND_WIND + 1, SOUND_WIND + 2, SOUND_WIND + 3, SOUND_WIND + 4],
    make: [
      hull, clip('cabin', 0.20, true), clip('reactor', 0.47, true), deep, pulse,
      () => room(beep([1046.5], 0.10), 0.55, 0.054),
      () => room(beep([784, 1174.7], 0.085), 0.55, 0.047),
      () => room(beep([523.3, 523.3], 0.13), 0.55, 0.054),
      () => room(struck(0.16, 0x6c078965 | 0, 0.5, [[1870, 0.5, 0.022], [2963, 0.35, 0.016], [4230, 0.2, 0.010]]), 0.9, 0.190),
      () => room(struck(0.20, 0x5d588b65, 0.4, [[1130, 0.6, 0.030], [1742, 0.4, 0.024], [2590, 0.2, 0.012]]), 0.9, 0.200),
      () => room(creak(1.5, 0x4c957f2d, 26, 64, [[212, 26], [338, 34], [617, 60], [893, 80]]), 0.8, 0.155),
      () => room(creak(0.9, 0x14057b7e, 34, 47, [[163, 20], [281, 30], [454, 40], [1210, 110]]), 0.8, 0.145),
      () => room(struck(0.12, 0x2545f491, 1.6, [[912, 0.35, 0.012], [1586, 0.25, 0.008]]), 0.7, 0.130),
      () => room(struck(0.10, 0x369dea0f, 2.2, [[2140, 0.25, 0.006], [3270, 0.15, 0.004]]), 0.7, 0.100),
      () => room(struck(0.14, 0x11c9dc5, 1.2, [[604, 0.45, 0.018], [1033, 0.25, 0.010]]), 0.7, 0.152),
      () => room(sand(1.5, 0x3ad8025f, 90), 0.5, 0.20), () => room(sand(2.8, 0x0fc19dc6, 330), 0.5, 0.26), () => room(sand(4.2, 0x76f988da, 170), 0.5, 0.22),
      clip('valve', 0.21), clip('strain', 0.51),
      clip('pump', 0.19), clip('frame', 0.32), clip('vent', 0.23),
      wind, roar, foam, cold, rain, crest, crack(0x71374491, 2900, 0.055, 0.5), crack(0x3956c25b, 1700, 0.085, 0.9),
      () => afar(creak(2.8, 0x59f111f1, 9, 23, [[71, 12], [118, 16], [187, 24], [322, 40]]), 0.42),
      stop(0x243185be, 36, 14, 0.10, [1, 0.55, 0.34, 0.20, 0.10, 0.07], 0.240),
      stop(0x550c7dc3, 58, 12.5, 0.12, [1, 0.50, 0.24, 0.20, 0.07, 0.09, 0, 0.05], 0.175),
      stop(0x72be5d74, 67, 12.5, 0.14, [1, 0.42, 0.20, 0.14, 0.05, 0.05], 0.135),
      stop(0x80deb1fe | 0, 79, 4.5, 0.20, [1, 0.10, 0.16, 0.02, 0.03], 0.090),
      chord, breath, star(587.33), star(659.26), star(880), star(987.77),
    ],
  };
})();
// The bow rises under thrust. Catch the pressure valve on the way up,
// then the panels shaking. Cuts into the middle of a burn start no cues.
function soundBurn(last, load) {
  if (last === null) return [];
  const out = [];
  if (last < 0.56 && load >= 0.56) out.push([SOUND_VALVE, 1, -0.46, 1], [SOUND_PUMP, 1, 0.08, 1]);
  if (last < 0.82 && load >= 0.82) out.push([SOUND_STRAIN, 1, 0.18, 1]);
  if (last < 0.93 && load >= 0.93) out.push([SOUND_FRAME, 1, -0.32, 0.90]);
  if (last > 0.45 && load <= 0.45) out.push([SOUND_VENT, 1, 0.44, 0.86]);
  return out;
}
// The shuttle leaves the ring (DET9): its latches, the frame that is let go, the
// last of the air between the two doors, then the pumps. When each starts (s), then
// [sound, level, side, pace].
const SOUND_UNDOCK = [
  [0.10, SOUND_VALVE, 1, -0.20, 0.92], [0.42, SOUND_VALVE, 0.9, 0.25, 0.84], [0.70, SOUND_FRAME, 1, 0, 0.80],
  [0.95, SOUND_VENT, 1, 0.10, 0.80], [2.40, SOUND_PUMP, 0.8, -0.10, 0.90], [5.20, SOUND_STRAIN, 0.6, 0.30, 0.88],
];
// Those of them heard from one image to the next, `was` the time in the last one. It
// starts with its shot, not in the middle of it.
function soundUndock(was, t) {
  if (t === null) return [];
  const from = was ?? (t < 0.3 ? 0 : t);
  return SOUND_UNDOCK.filter(([at]) => at > from && at <= t).map(([, ...cue]) => cue);
}
// What happens by itself: every so many seconds, how often it does, the first of
// its sounds and how many there are. Aboard, dust and sand only fly in Cinema, and
// never over the ocean, where it rains; then on the ice, which cracks and groans; last,
// the notes of the nebula.
const SOUND_HAPPENS = [[7.3, 0.54, 5, 3], [2.9, 0.50, 8, 2], [12.7, 0.80, 10, 2], [1.13, 0.32, 12, 3], [17.3, 0.85, 15, 3], [8.3, 0.70, SOUND_CREST + 1, 2], [15.1, 0.75, SOUND_CREST + 3, 1], [6.7, 0.72, SOUND_NEBULA + 2, 4]];
const SOUND_ABOARD = [0, 3], SOUND_DUSTY = [0, 5], SOUND_ICE = [5, 7], SOUND_FAR = [7, 8];
const soundHash = (a, b) => {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae3d); h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
  return ((h ^ (h >>> 16)) >>> 0)/4294967296;
};
// The short sounds that start in ]from, to] of the time spent there: [sound, level, side, pace].
function soundCues(from, to, there) {
  const out = [];
  for (let i = there[0]; i < there[1]; i++) {
    const [every, often, first, count] = SOUND_HAPPENS[i];
    for (let k = Math.floor(from/every); k <= Math.floor(to/every); k++) {
      const h = j => soundHash(k, 8*i + j), at = (k + h(0))*every;
      if (at <= from || at > to || h(1) >= often) continue;
      out.push([first + Math.floor(h(2)*count), 0.45 + 0.55*h(3), 1.6*h(4) - 0.8, 0.88 + 0.24*h(5)]);
    }
  }
  return out;
}
// The notes of the organ that start in ]from, to] of the time it has played:
// [sound, level, side, pace]. The chords (a pedal, four voices) come back every
// minute or so; which voices rest, and the flute that wanders over them, never do.
const SOUND_STOPS = [36, 58, 67, 79], SOUND_CHORD = 8.4, SOUND_CHORDS = [
  [38, 57, 62, 64, 69], [34, 58, 62, 65, 69], [31, 58, 62, 65, 70], [36, 55, 62, 64, 72],
  [41, 57, 60, 67, 72], [39, 55, 58, 65, 70], [34, 53, 62, 65, 70], [33, 57, 62, 64, 67],
];
function soundNotes(from, to) {
  const out = [];
  const add = (at, note, loud, side) => {
    if (at <= from || at > to) return;
    const stop = [43, 62, 73].filter(top => note > top).length;
    out.push([SOUND_ORGAN + stop, loud, side, Math.pow(2, (note - SOUND_STOPS[stop])/12)]);
  };
  for (let k = Math.max(0, Math.floor(from/SOUND_CHORD) - 1); k <= Math.floor(to/SOUND_CHORD); k++) {
    const start = k*SOUND_CHORD, chord = SOUND_CHORDS[k%8], h = j => soundHash(k, 64 + j);
    chord.forEach((note, i) => {
      // The third voice breathes now and then, never the pedal nor the top.
      if (i === 2 && h(20) < 0.3) return;
      add(start + 0.05 + 0.16*i + 0.12*h(5 + i), note, 0.80 + 0.20*h(10 + i), i === 0 ? 0 : 0.35*i - 0.875 + 0.2*h(i));
    });
    for (let j = 0; j < 8; j++) {
      if (h(30 + j) >= 0.27) continue;
      const note = chord[1 + Math.floor(4*h(40 + j))];
      add(start + (j + 0.5)/8*SOUND_CHORD, note < 62 ? note + 24 : note + 12, 0.45 + 0.45*h(50 + j), 1.2*h(60 + j) - 0.6);
    }
  }
  return out;
}
// Whether the front of energy (flashAt, scene.wgsl) went by at radius r.
function soundFront(from, to, r) {
  const turn = t => Math.floor((t - (r - 1.2)/0.47)/21);
  return to > from && to - from < 1 && turn(to) > turn(from);
}
// Levels of the loops: outside, only a very low note near the hole.
const soundNear = r => { const k = Math.min(1, Math.max(0, (16 - r)/13)); return k*k*(3 - 2*k); };
// Level of the organ: it swells near the hole.
const soundOrgan = near => 0.7 + 0.5*near;
// Levels of the chord and of the breath of the nebula, by how close its matter is.
const soundMist = close => [1 - 0.45*close, 0.12 + 0.88*close*close];
// How close a crest is, from 0 to 1. A place in the air of a planet, in planet
// radii: {world, high (altitude), s (ahead of the nearest crest), crest, breaks}.
function soundWave({ high, s, crest }) {
  if (crest < 1e-5) return 0;
  const x = s/crest/(s > 0 ? 4 : 1.5);
  return Math.min(1, crest/0.0075)/(1 + x*x)*Math.exp(-Math.max(0, high - 1.2*crest)/0.008);
}
// What the glass lets through of the wind, the roar, the foam and the cold, and of
// the short sounds of the planets.
const SOUND_GLASS = [0.45, 0.50, 0.10, 0.20], SOUND_MUFFLED = 0.45;
// Levels of the wind, the roar, the foam, the cold and the rain, and the pace of the
// wind. The air thins out to nothing over the clouds. Aboard, the glass lets the low
// sounds through and keeps the others out; the drops that show on it (vsCabin,
// cabin.wgsl) are heard.
function soundAir(air, aboard) {
  const [wind, roar, foam, cold, pace] = soundOutdoors(air), glass = aboard ? SOUND_GLASS : [1, 1, 1, 1];
  const k = Math.min(1, Math.max(0, (air.high - 0.0225)/0.0225));
  return [wind*glass[0], roar*glass[1], foam*glass[2], cold*glass[3], aboard && air.world === 'ocean' ? 1 - k*k*(3 - 2*k) : 0, pace];
}
// The same but for the rain, in the open.
function soundOutdoors(air) {
  const { world, high, breaks } = air, k = Math.min(1, Math.max(0, (high - 0.03)/0.09));
  const thin = 1 - k*k*(3 - 2*k), low = Math.exp(-high/0.010);
  if (world === 'sand') {
    // A dry wind that rumbles over the crests, and the sand it drives hisses.
    return [0.62*thin*(0.45 + 0.55*low), 0.10*thin*low, 0.46*thin*Math.exp(-high/0.006), 0, 0.74 + 0.16*low];
  }
  if (world === 'ice') {
    // It whistles between the plates of cloud, and the snow hisses along the ground.
    const howl = Math.exp(-(((high - 0.0165)/0.0075)**2)), snow = Math.exp(-high/0.004);
    return [0.40*thin*(0.5 + 0.5*low), 0, 0.70*thin*snow, thin*(0.40 + 0.60*howl), 0.82 + 0.30*howl];
  }
  const wave = soundWave(air);
  return [
    thin*(0.30 + 0.50*low + 0.20*wave), thin*(0.22*low + 0.90*wave*(0.6 + 0.4*breaks)),
    thin*(0.20*low + wave*(0.25 + 0.75*breaks)), 0, 0.90 + 0.24*wave
  ];
}
// The crest catches the camera, which did not jump over it.
function soundCaught(was, air) {
  const x = ({ s, crest }) => s/Math.max(crest, 1e-5);
  return was?.world === 'ocean' && air.world === 'ocean' && x(was) > 0 && x(air) <= 0 && x(was) - x(air) < 0.5;
}
const soundGain = volume => 1.4*volume*volume;

// Plays them. `step` each frame: {playing, aboard, load (0..1), r (null away from the hole),
// cinema, front: disk time while the fronts show, else null, air (soundWave) over a planet,
// else null, nebula: how close its matter is (0..1), else null, undock:
// seconds since the shuttle left the ring, else null}, and the time in ms.
function createSound({ changed }) {
  const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="${d}"/></svg>`;
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'btnSound';
  let on = false, volume = 0.6, ctx = null, out = null, cabin = null, deep = null, bank = null;
  const engines = [];
  let reactor, load = null, throttle = null, playing = false;
  const burns = new Set();
  const winds = [];
  let last = null, clock = 0, front = null, aboard = false, near = 0;
  // The organ: wanted, its bus, its level, the time it has played, its stops.
  let organ = false, choir = null, swell = 0, music = 0, stops = null;
  // The nebula: its bus, whether it is heard, the time spent there, its two loops, its sounds.
  let far = null, drifts = false, adrift = 0, mists = null, mist = null;
  let open = null, outside = 0, air = null, airs = [0, 0, 0, 0, 0, 1];
  const show = () => {
    button.innerHTML = icon(on ? 'M16 9a5 5 0 0 1 0 6M19.4 18.4a9 9 0 0 0 0-12.8' : 'm22 9-6 6M16 9l6 6');
    button.title = (on ? 'Couper le son' : 'Activer le son') + ' (U)';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(on));
  };
  const gain = (level, to) => { const g = ctx.createGain(); g.gain.value = level; g.connect(to); return g; };
  const play = (sound, to, { side = 0, pace = 1, at = 0, loops = false } = {}) => {
    const source = ctx.createBufferSource(), pan = ctx.createStereoPanner();
    source.buffer = bank[sound]; source.loop = loops; source.playbackRate.value = pace;
    pan.pan.value = side;
    source.connect(pan).connect(to);
    source.start(0, at);
    return source;
  };
  // A few milliseconds at a time.
  async function bake(make) {
    let made = make();
    if (made.next) {
      const slices = made;
      for (let slice = slices.next(), t = performance.now(); ; slice = slices.next()) {
        if (slice.done) { made = slice.value; break; }
        if (performance.now() - t > 5) { await new Promise(go => setTimeout(go)); t = performance.now(); }
      }
    }
    const buffer = ctx.createBuffer(1, made.length, SOUND_RATE);
    buffer.copyToChannel(made, 0);
    return buffer;
  }
  async function start() {
    if (ctx) return;
    ctx = new (window.AudioContext ?? window.webkitAudioContext)({ latencyHint: 'playback' });
    const made = [];
    for (const make of soundBank.make.slice(0, SOUND_ORGAN)) { made.push(await bake(make)); await new Promise(go => setTimeout(go)); }
    bank = made;
    // Never past full scale, whatever adds up.
    const curve = ctx.createWaveShaper();
    curve.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i/512 - 1)*2));
    curve.connect(ctx.destination);
    const master = gain(0, curve);
    cabin = gain(0, master); deep = gain(0, master);
    reactor = gain(0, cabin); open = gain(0, master); choir = gain(0, master); far = gain(0, master);
    for (const i of soundBank.loops) {
      const outdoors = i >= SOUND_WIND, bus = outdoors ? gain(0, open) : i === 3 ? deep : i === SOUND_ENGINE ? reactor : cabin;
      if (outdoors) winds.push({ bus, sources: [] });
      for (const side of [-1, 1]) {
        const source = play(i, bus, { side: (outdoors ? 0.8 : i === SOUND_ENGINE ? 0.36 : 0.7)*side, loops: true, at: side < 0 ? 0 : 0.43*bank[i].duration });
        if (i === SOUND_ENGINE) engines.push(source);
        if (outdoors) winds.at(-1).sources.push(source);
      }
    }
    out = master;
    level();
  }
  // The curve takes half of what it is given.
  const level = () => out?.gain.setTargetAtTime(on && playing ? 0.5*soundGain(volume) : 0, ctx.currentTime, 0.03);
  const wake = () => { if (on) { start(); if (ctx.state !== 'running') ctx.resume(); } };
  // Browsers stay silent until the page is touched.
  for (const event of ['pointerdown', 'keydown']) addEventListener(event, wake, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) ctx?.suspend(); else if (on) ctx?.resume(); });
  function set(next, loud = volume, pipes = organ) {
    const was = on;
    organ = pipes;
    on = next; volume = Math.min(1, Math.max(0, loud));
    show();
    if (on && !was && navigator.userActivation?.hasBeenActive) wake();
    level();
    if (was && !on) setTimeout(() => { if (!on) ctx?.suspend(); }, 250);
  }
  // The organ, whose stops are made the first time it is asked for.
  function sing(playing, near, dt) {
    if (playing && !stops) {
      stops = 'soon';
      (async () => {
        const made = [];
        for (const make of soundBank.make.slice(SOUND_ORGAN, SOUND_NEBULA)) made.push(await bake(make));
        made.forEach((sound, i) => { bank[SOUND_ORGAN + i] = sound; });
        stops = 'made';
      })();
    }
    const to = playing && stops === 'made' ? soundOrgan(near) : 0;
    if (Math.abs(to - swell) > 0.01 || (to === 0 && swell > 0)) { swell = to; choir.gain.setTargetAtTime(to, ctx.currentTime, to > 0 ? 1.5 : 0.35); }
    if (to === 0) return;
    for (const [sound, loud, side, pace] of soundNotes(music, music + dt)) play(sound, gain(loud, choir), { side, pace });
    music += dt;
  }
  // The ambience of the nebula, whose sounds are made on the first visit.
  function drift(close, dt) {
    const t = ctx.currentTime, on = close !== null;
    if (on && !mist) {
      mist = 'soon';
      (async () => {
        const made = [];
        for (const make of soundBank.make.slice(SOUND_NEBULA)) made.push(await bake(make));
        made.forEach((sound, i) => { bank[SOUND_NEBULA + i] = sound; });
        mists = [0, 1].map(i => {
          const bus = gain(0, far);
          for (const side of [-1, 1]) play(SOUND_NEBULA + i, bus, { side: 0.8*side, loops: true, at: side < 0 ? 0 : 0.43*made[i].duration });
          return bus.gain;
        });
        mist = [0, 0];
      })();
    }
    if (!mists) return;
    if (on !== drifts) { drifts = on; far.gain.setTargetAtTime(on ? 1 : 0, t, on ? 1.2 : 0.25); }
    if (!on) return;
    soundMist(close).forEach((x, i) => { if (Math.abs(x - mist[i]) > 0.004) { mist[i] = x; mists[i].setTargetAtTime(x, t, 0.6); } });
    for (const [sound, loud, side] of soundCues(adrift, adrift + dt, SOUND_FAR)) play(sound, gain(loud, far), { side });
    adrift += dt;
  }
  // The air of a planet, where there is some.
  function breathe(next, inside, dt) {
    const t = ctx.currentTime, was = air;
    air = next;
    if (!air !== !was) open.gain.setTargetAtTime(air ? 1 : 0, t, air ? 0.45 : 0.05);
    if (!air) return;
    const levels = soundAir(air, inside), glass = inside ? SOUND_MUFFLED : 1;
    levels.forEach((x, i) => {
      if (Math.abs(x - airs[i]) < 0.004 && (x > 0 || airs[i] === 0)) return;
      airs[i] = x;
      for (const param of i < 5 ? [winds[i].bus.gain] : winds[0].sources.map(source => source.playbackRate)) param.setTargetAtTime(x, t, 0.4);
    });
    const cues = [];
    if (air.world === 'ice') {
      cues.push(...soundCues(outside, outside + dt, SOUND_ICE));
      for (const cue of cues) cue[1] *= soundOutdoors(air)[3]*glass;
      outside += dt;
    } else if (soundCaught(was, air)) cues.push([SOUND_CREST, soundWave(air)*(0.75 + 0.25*air.breaks)*glass, 0, 1]);
    for (const [sound, loud, side, pace] of cues) play(sound, gain(loud, open), { side, pace });
  }
  function step(view, now) {
    const dt = last === null ? 0 : Math.min(0.25, Math.max(0, (now - last)/1000));
    last = now;
    const was = front;
    if (!on || !out || ctx.state !== 'running') { front = load = left = null; return; }
    if (playing !== view.playing) { playing = view.playing; level(); }
    sing(view.playing && organ, view.playing && view.r !== null ? soundNear(view.r) : 0, dt);
    const t = ctx.currentTime, inside = view.playing && view.aboard;
    front = inside ? view.front : null;
    const before = left;
    left = inside ? view.undock ?? null : null;
    // Do not carry a burn across a cut to the planet, a pause or the exterior.
    if (!inside || view.air) {
      load = null;
      for (const bus of burns) bus.gain.setTargetAtTime(0, t, 0.02);
      burns.clear();
    }
    drift(view.playing ? view.nebula ?? null : null, dt);
    breathe(view.playing && view.air?.high < 0.12 ? view.air : null, inside, dt);
    // It fades in, and stops dead: outside there is no air.
    if (inside !== aboard) { aboard = inside; cabin.gain.setTargetAtTime(inside ? 1 : 0, t, inside ? 0.45 : 0.02); }
    const close = view.playing && view.r !== null ? soundNear(view.r) : 0;
    if (Math.abs(close - near) > 0.002 || (close === 0 && near > 0)) { near = close; deep.gain.setTargetAtTime(near, t, 0.6); }
    if (!inside) return;
    const cues = soundCues(clock, clock + dt, view.cinema && view.air?.world !== 'ocean' ? SOUND_DUSTY : SOUND_ABOARD);
    clock += dt;
    if (!view.air) {
      for (const [sound, loud, side, pace] of soundBurn(load, view.load)) {
        const bus = gain(loud, cabin);
        burns.add(bus);
        play(sound, bus, { side, pace }).onended = () => burns.delete(bus);
      }
    }
    load = view.air ? null : view.load;
    cues.push(...soundUndock(before, left));
    if (throttle !== view.load) {
      throttle = view.load;
      reactor.gain.setTargetAtTime(0.18 + 0.88*throttle*throttle, t, 0.32);
      for (const source of engines) source.playbackRate.setTargetAtTime(0.82 + 0.24*throttle, t, 0.32);
    }
    if (was !== null && front !== null && soundFront(was, front, view.r)) cues.push([SOUND_PULSE, 1, 0, 1]);
    for (const [sound, loud, side, pace] of cues) play(sound, gain(loud, cabin), { side, pace });
  }
  button.onclick = event => { changed(!on); if (event.detail > 0) button.blur(); };
  show();
  return { button, set, step, get context() { return ctx; }, get output() { return out; } };
}
