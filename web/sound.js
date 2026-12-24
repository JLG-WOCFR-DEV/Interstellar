// The sounds (SON1): nothing carries them outside, the ship is alive aboard.
// Original Sound recordings plus procedural detail, mixed in real time.
// Both web editions stay in step with crates/gargantua-core/src/sound.rs (tools/test-sound.js).
const SOUND_RATE = 24000;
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
  // In the order of sound.rs: four loops, then the short sounds.
  return {
    loops: 4,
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
      clip('valve', 0.21), clip('strain', 0.51),
    ],
  };
})();
const SOUND_ENGINE = 2, SOUND_PULSE = 4, SOUND_VALVE = 15, SOUND_STRAIN = 16;
// The bow rises under thrust. Catch the pressure valve on the way up,
// then the panels shaking. Cuts into the middle of a burn start no cues.
function soundBurn(last, load) {
  if (last === null) return [];
  const out = [];
  if (last < 0.56 && load >= 0.56) out.push([SOUND_VALVE, 1, -0.46, 1]);
  if (last < 0.82 && load >= 0.82) out.push([SOUND_STRAIN, 1, 0.18, 1]);
  return out;
}
// What happens aboard by itself: every so many seconds, how often it does, the
// first of its sounds and how many there are. Dust only flies in Cinema.
const SOUND_HAPPENS = [[7.3, 0.54, 5, 3], [2.9, 0.50, 8, 2], [12.7, 0.80, 10, 2], [1.13, 0.32, 12, 3]];
const soundHash = (a, b) => {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae3d); h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
  return ((h ^ (h >>> 16)) >>> 0)/4294967296;
};
// The short sounds that start in ]from, to] of the time spent aboard: [sound, level, side, pace].
function soundCues(from, to, dust) {
  const out = [];
  for (const [i, [every, often, first, count]] of SOUND_HAPPENS.entries()) {
    if (i === 3 && !dust) continue;
    for (let k = Math.floor(from/every); k <= Math.floor(to/every); k++) {
      const h = j => soundHash(k, 8*i + j), at = (k + h(0))*every;
      if (at <= from || at > to || h(1) >= often) continue;
      out.push([first + Math.floor(h(2)*count), 0.45 + 0.55*h(3), 1.6*h(4) - 0.8, 0.88 + 0.24*h(5)]);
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
const soundGain = volume => 1.4*volume*volume;

// Plays them. `step` each frame: {playing, aboard, load (0..1), r (null away from the hole),
// cinema, front: disk time while the fronts show, else null}, and the time in ms.
function createSound({ changed }) {
  const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="${d}"/></svg>`;
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'btnSound';
  let on = false, volume = 0.6, ctx = null, out = null, cabin = null, deep = null, bank = null;
  const engines = [];
  let reactor, load = null;
  let last = null, clock = 0, front = null, aboard = false, near = 0;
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
    for (const make of soundBank.make) { made.push(await bake(make)); await new Promise(go => setTimeout(go)); }
    bank = made;
    // Never past full scale, whatever adds up.
    const curve = ctx.createWaveShaper();
    curve.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i/512 - 1)*2));
    curve.connect(ctx.destination);
    const master = gain(0, curve);
    cabin = gain(0, master); deep = gain(0, master);
    reactor = gain(0, cabin);
    for (let i = 0; i < soundBank.loops; i++) {
      const bus = i === 3 ? deep : i === SOUND_ENGINE ? reactor : cabin;
      for (const side of [-1, 1]) {
        const source = play(i, bus, { side: (i === SOUND_ENGINE ? 0.36 : 0.7)*side, loops: true, at: side < 0 ? 0 : 0.43*bank[i].duration });
        if (i === SOUND_ENGINE) engines.push(source);
      }
    }
    out = master;
    level();
  }
  // The curve takes half of what it is given.
  const level = () => out?.gain.setTargetAtTime(on ? 0.5*soundGain(volume) : 0, ctx.currentTime, 0.03);
  const wake = () => { if (on) { start(); if (ctx.state !== 'running') ctx.resume(); } };
  // Browsers stay silent until the page is touched.
  for (const event of ['pointerdown', 'keydown']) addEventListener(event, wake, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) ctx?.suspend(); else if (on) ctx?.resume(); });
  function set(next, loud = volume) {
    const was = on;
    on = next; volume = Math.min(1, Math.max(0, loud));
    show();
    if (on && !was && navigator.userActivation?.hasBeenActive) wake();
    level();
    if (was && !on) setTimeout(() => { if (!on) ctx?.suspend(); }, 250);
  }
  function step(view, now) {
    const dt = last === null ? 0 : Math.min(0.25, Math.max(0, (now - last)/1000));
    last = now;
    const was = front;
    front = view.front;
    if (!on || !out || ctx.state !== 'running') { load = null; return; }
    const t = ctx.currentTime, inside = view.playing && view.aboard;
    // It fades in, and stops dead: outside there is no air.
    if (inside !== aboard) { aboard = inside; cabin.gain.setTargetAtTime(inside ? 1 : 0, t, inside ? 0.45 : 0.02); }
    const close = view.playing && view.r !== null ? soundNear(view.r) : 0;
    if (Math.abs(close - near) > 0.002 || (close === 0 && near > 0)) { near = close; deep.gain.setTargetAtTime(near, t, 0.6); }
    if (!inside) { load = null; return; }
    const cues = soundCues(clock, clock + dt, view.cinema);
    clock += dt;
    cues.push(...soundBurn(load, view.load));
    if (load !== view.load) {
      load = view.load;
      reactor.gain.setTargetAtTime(0.18 + 0.88*load*load, t, 0.32);
      for (const source of engines) source.playbackRate.setTargetAtTime(0.82 + 0.24*load, t, 0.32);
    }
    if (was !== null && front !== null && soundFront(was, front, view.r)) cues.push([SOUND_PULSE, 1, 0, 1]);
    for (const [sound, loud, side, pace] of cues) play(sound, gain(loud, cabin), { side, pace });
  }
  button.onclick = event => { changed(!on); if (event.detail > 0) button.blur(); };
  show();
  return { button, set, step, get context() { return ctx; }, get output() { return out; } };
}
