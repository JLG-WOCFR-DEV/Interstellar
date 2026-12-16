// The Sun (docs/roadmap/SOLEIL.md). Appended to scene.wgsl in one module:
// it reuses U, the sky and the star atlas, with its own entry point fsSun.
// No hole here: rays are straight, the Sun sits at the origin and lengths are
// in solar radii. u.flags.z picks the look: Cinema shows the chromosphere in
// instrument colours (H-alpha), Physics the white-light photosphere.

// Scene gains. The bloom (bright.wgsl) takes what lies above about 8 before
// exposure: the mean disc stays just under it, plage, loops and flares go
// over. The exposure on screen is settings.expo x SUN_EXPO_CINEMA or
// SUN_EXPO_WHITE (camera.rs): gain x exposure 5.4 in Cinema, past which the
// app's AgX shoulder bleaches the orange.
const SUN_GAIN_CINEMA = 6.0;
const SUN_GAIN_WHITE = 2.2;
// Extra limb darkening of the white-light look, for the screen only.
const SUN_LIMB_DEEPEN = 0.7;
// Bands of SKY_BANDS (610, 550 and 460 nm) and the effective temperature.
const SUN_TEFF = 5772.0;
const SUN_T_PENUMBRA = 5400.0;
const SUN_T_UMBRA = 3900.0;

// Active regions: centre and size (solar radii), then the axis from the
// following spot to the leading one and the leading polarity. Latitudes 8 to
// 23 degrees; Joy's law puts the leading spot nearer the equator, Hale's law
// flips the polarity across it. Region 0 lies on the horizon of the arrival
// view (camera.rs: SUN_YAW, SUN_PITCH, SUN_DIST). The last four show only at
// the maximum of activity (sunRegionOn).
const SUN_REGION_C = array<vec4f, 10>(
  vec4f(0.48143, 0.38942, 0.78523, 0.075),
  vec4f(-0.55508, -0.29552, 0.77753, 0.055),
  vec4f(0.96482, 0.21823, 0.14660, 0.085),
  vec4f(-0.97761, -0.19867, 0.06933, 0.070),
  vec4f(-0.14776, 0.14944, 0.97767, 0.045),
  vec4f(0.76127, -0.35227, 0.54440, 0.060),
  vec4f(-0.72431, 0.32557, 0.60777, 0.060),
  vec4f(0.20174, -0.24192, 0.94909, 0.050),
  vec4f(0.90342, -0.22495, -0.36501, 0.065),
  vec4f(-0.81099, 0.29237, -0.50676, 0.070)
);
const SUN_REGION_E = array<vec4f, 10>(
  vec4f(0.87597, -0.18299, -0.44631, 1.0),
  vec4f(0.77908, 0.14276, 0.61045, -1.0),
  vec4f(0.17300, -0.10713, -0.97908, 1.0),
  vec4f(0.05060, 0.09784, 0.99391, -1.0),
  vec4f(0.98432, -0.07409, 0.16009, 1.0),
  vec4f(0.62359, 0.16755, -0.76359, -1.0),
  vec4f(0.59281, -0.15606, 0.79008, 1.0),
  vec4f(0.97699, 0.11825, -0.17752, -1.0),
  vec4f(-0.34859, 0.11030, -0.93076, -1.0),
  vec4f(-0.56075, -0.14135, 0.81583, 1.0)
);

// The options (SOL8), in slots the Sun leaves free: activity in
// u.rot1_physx.w (0 near the minimum, 1 between, 2 at the maximum), loops
// and corona in u.jitter_pad.zw (0 or 1).
fn sunActivity() -> i32 {
  return i32(round(u.rot1_physx.w));
}

// Whether region i shows at this activity: regions 0 and 2, which frame the
// arrival view, near the minimum; the first six between; all ten at the
// maximum. As SUN_ACTIVE in camera.rs.
fn sunRegionOn(i: i32) -> bool {
  let a = sunActivity();
  return a >= 2 || (i < 6 && (a == 1 || i == 0 || i == 2));
}

// Lengths on the surface, in solar radii.
const SUN_MM = 0.0014374;
const SUN_GRANULE = 1.5*SUN_MM;
const SUN_SUPER = 30.0*SUN_MM;
// Depth of the umbra below the photosphere (Wilson effect).
const SUN_WILSON = 0.6*SUN_MM;
// Granulation: mean of the raw cell profile, and the gain that gives an rms
// contrast of about 15 % at disc centre (measured by sun_photosphere_profile
// in headless.rs). Network: mean of the lane profile.
const SUN_GRAN_MEAN = 0.61;
const SUN_GRAN_GAIN = 0.78;
const SUN_WEB_MEAN = 0.165;

// Planck radiance in the three bands, relative to the effective temperature.
fn sunBlackbody(T: f32) -> vec3f {
  return (exp(SKY_BANDS/SUN_TEFF) - 1.0)/(exp(SKY_BANDS/T) - 1.0);
}

// Centre-to-limb intensity in the three bands: a fifth-degree polynomial in
// mu with wavelength-dependent coefficients after Neckel (2005), noted from
// memory: it gives 1 at the centre and 0.27 at the limb at 550 nm.
fn sunLimb(mu: f32) -> vec3f {
  let m = clamp(mu, 0.0, 1.0);
  return vec3f(0.31730, 0.26980, 0.17532) + m*(vec3f(1.32563, 1.34024, 1.31728)
    + m*(vec3f(-1.74390, -1.64288, -1.28199) + m*(vec3f(2.21967, 2.08224, 1.59126)
    + m*(vec3f(-1.56969, -1.47354, -1.13000) + m*vec3f(0.45099, 0.42412, 0.32812)))));
}

// Integer hashes of lattice points, 0 to 1. The float hash of scene.wgsl
// left seams along the lattice planes of the finest noises: near 2000 the
// two sides of a cell face rounded apart by 1e-5, which it amplifies.
// Two multiplies only: 32-bit integer products are slow on older GPUs. The
// coordinates are folded by rotation, then mixed (lowbias32 finaliser).
fn sunHashU(p: vec3i) -> u32 {
  let q = bitcast<vec3u>(p);
  var h = q.x ^ ((q.y << 11u) | (q.y >> 21u)) ^ ((q.z << 22u) | (q.z >> 10u));
  h ^= h >> 16u;
  h *= 0x7feb352du;
  h ^= h >> 15u;
  h *= 0x846ca68bu;
  return h ^ (h >> 16u);
}
fn sunHash1(p: vec3i) -> f32 {
  return f32(sunHashU(p) >> 8u)*(1.0/16777216.0);
}
// Three values from the same word, 11, 11 and 10 bits.
fn sunHash3(p: vec3i) -> vec3f {
  let h = sunHashU(p);
  return (vec3f(vec3u(h & 0x7ffu, (h >> 11u) & 0x7ffu, h >> 22u)) + 0.5)
    /vec3f(2048.0, 2048.0, 1024.0);
}
// Value noise, 0 to 1, scalar then vector.
fn sunNoise(x: vec3f) -> f32 {
  let c = floor(x);
  let i = vec3i(c);
  var f = x - c;
  f = f*f*(3.0 - 2.0*f);
  return mix(mix(mix(sunHash1(i), sunHash1(i + vec3i(1, 0, 0)), f.x),
                 mix(sunHash1(i + vec3i(0, 1, 0)), sunHash1(i + vec3i(1, 1, 0)), f.x), f.y),
             mix(mix(sunHash1(i + vec3i(0, 0, 1)), sunHash1(i + vec3i(1, 0, 1)), f.x),
                 mix(sunHash1(i + vec3i(0, 1, 1)), sunHash1(i + vec3i(1, 1, 1)), f.x), f.y), f.z);
}
fn sunNoise3(x: vec3f) -> vec3f {
  let c = floor(x);
  let i = vec3i(c);
  var f = x - c;
  f = f*f*(3.0 - 2.0*f);
  return mix(mix(mix(sunHash3(i), sunHash3(i + vec3i(1, 0, 0)), f.x),
                 mix(sunHash3(i + vec3i(0, 1, 0)), sunHash3(i + vec3i(1, 1, 0)), f.x), f.y),
             mix(mix(sunHash3(i + vec3i(0, 0, 1)), sunHash3(i + vec3i(1, 0, 1)), f.x),
                 mix(sunHash3(i + vec3i(0, 1, 1)), sunHash3(i + vec3i(1, 1, 1)), f.x), f.y), f.z);
}
// Detail from the step budget (u.res_time_steps.w): 1 from 120 steps, the
// default, down to 0 at the pilot's floor of 48. Below 120 (the Low and
// Medium presets, or a GPU the pilot has already brought to its smallest
// picture) fewer strands, threads, curtain steps and octaves are drawn; each
// one kept counts for those it stands for, so the light stays the same.
fn sunDetail() -> f32 {
  return clamp((u.res_time_steps.w - 48.0)/72.0, 0.0, 1.0);
}

// Fractal noise, mean 0. Each octave fades to its mean before it can alias:
// foot is the pixel footprint in units of x.
fn sunFbm(x: vec3f, n: i32, foot: f32) -> f32 {
  var s = 0.0;
  var a = 0.5;
  var p = x;
  var fq = foot;
  for (var i = 0; i < n; i++) {
    s += a*(sunNoise(p) - 0.5)*(1.0 - smoothstep(0.2, 0.5, fq));
    p = p.yzx*2.03 + 7.1;
    a *= 0.55;
    fq *= 2.03;
  }
  return s;
}

// Convection cells: a power diagram over the 27 nearest seeds whose weights
// pulse, so cells are born, swell and die. Eight seeds left seams where a
// heavy seed outside the block won. x = distance to the border (in squared
// units), y = cell id, z = squared distance to the seed.
fn sunCells(x: vec3f, t: f32) -> vec3f {
  let i = floor(x);
  let ii = vec3i(i);
  let base = 0.5 - (x - i);
  let tt = t/6.2832;
  var a = 9.0;
  var b = 9.0;
  var id = 0.0;
  var c = 9.0;
  // Nested loops: no integer division per seed, one conversion per cell.
  for (var z = -1; z <= 1; z++) {
    for (var y = -1; y <= 1; y++) {
      for (var xx = -1; xx <= 1; xx++) {
        let gi = vec3i(xx, y, z);
        let h = sunHash3(ii + gi);
        let d = vec3f(gi) + base + 0.85*(h - 0.5);
        let q = dot(d, d);
        // A smoothed triangle wave rather than a sine, 27 times per pixel.
        let w = abs(fract(tt*(0.7 + 0.6*h.y) + h.z)*2.0 - 1.0);
        let r = q - 0.30*w*w*(3.0 - 2.0*w);
        if (r < a) { b = a; a = r; id = h.x; c = q; } else if (r < b) { b = r; }
      }
    }
  }
  return vec3f(b - a, id, c);
}

// White-light granulation, mean 1: bright domed cells, wide dark lanes and a
// few exploding granules with a dark heart. The contrast fades to the mean
// once the footprint nears a granule, before it can alias, and drops towards
// the limb.
fn sunGranules(n: vec3f, mu: f32, foot: f32, t: f32) -> f32 {
  let see = 1.0 - smoothstep(0.3, 1.0, foot/SUN_GRANULE);
  if (see <= 0.0) { return 1.0; }
  let x = n/SUN_GRANULE;
  let q = x + 0.50*(sunNoise3(x*0.6 + t*0.004) - 0.5) + 0.20*(sunNoise3(x*2.1) - 0.5);
  let g = sunCells(q, t*0.5);
  // Soft valleys between the cells, rounded bright cores. Each side of a
  // lane takes its width from its own cell: both meet at the lane's floor.
  let wide = 0.03 + 0.05*fract(g.y*3.7);
  let lane = exp(-g.x*g.x/wide);
  let core = 1.0 - smoothstep(0.02, 0.30, g.z);
  let burst = step(0.9, fract(g.y*7.31))*exp(-g.z*10.0);
  let mott = sunNoise(x*3.7 + g.y*9.0);
  let raw = 0.80 + 0.10*core + 0.14*(g.y - 0.5) + 0.08*(mott - 0.5) - 0.45*lane - 0.24*burst;
  return 1.0 + see*(0.45 + 0.55*mu)*SUN_GRAN_GAIN*(raw - SUN_GRAN_MEAN);
}

// Supergranular network: ridges of a noise at the 30 Mm scale, of relative
// width w; cells would cost as much as the granules for it. Patchy, as the
// flux gathers in clumps along the lanes. x = ridges, y = their fade.
fn sunWeb(n: vec3f, foot: f32, w: f32) -> vec2f {
  let see = 1.0 - smoothstep(0.3, 1.0, foot/(2.0*w*SUN_SUPER));
  if (see <= 0.0) { return vec2f(0.0); }
  let x = n/SUN_SUPER*1.6;
  let r = (sunNoise(x) - 0.5)/w;
  let clump = mix(1.0, 0.4 + 1.2*sunNoise(x*4.0 + 3.0), 1.0 - smoothstep(0.2, 0.5, foot*6.4/SUN_SUPER));
  return vec2f(exp(-r*r)*clump*see, see);
}
// The white-light network, mean 0, as faint at disc centre as the real one.
fn sunNetwork(n: vec3f, foot: f32) -> f32 {
  let web = sunWeb(n, foot, 0.05);
  return web.x - web.y*SUN_WEB_MEAN;
}

// One spot in its tangent plane: d from its centre, du the same for the
// sunken umbra, axes e and up, radius R; kind 0 leading, 1 following, 2 pore.
// x = umbra, y = cover, z = intensity under the cover against quiet Sun.
fn sunSpot(d: vec3f, du: vec3f, e: vec3f, up: vec3f, R: f32, kind: i32, seed: f32, foot: f32, t: f32) -> vec3f {
  let p = vec2f(dot(d, e), dot(d, up));
  let pu = vec2f(dot(du, e), dot(du, up));
  let l = max(length(p), 1e-6);
  var dir = p/l;
  // A lumpy outline, the same for umbra and penumbra, read on a circle off
  // the noise lattice's nodes (centred on one, the outline turned square).
  let shape = 1.0 + select(0.28, 0.42, kind == 1)*(sunNoise(vec3f(dir*1.3 + vec2f(0.37, 0.61), seed + 0.5)) - 0.5);
  let q = l/R*shape;
  let qu = length(pu)/R*shape;
  if (kind == 2) {
    // Pores: dark knots without penumbra.
    return vec3f(0.0, 1.0 - smoothstep(0.7, 1.0, q), 0.12 + 0.25*q);
  }
  // Filaments curve a little as they run outward.
  let twist = (sunHash3(vec3i(i32(seed), 1, 2)).x - 0.5)*0.6*q;
  dir = vec2f(dir.x*cos(twist) - dir.y*sin(twist), dir.x*sin(twist) + dir.y*cos(twist));
  // Penumbral filaments, a few hundred around a large spot, long and
  // radial, drifting inward. Each octave fades to its mean with the footprint.
  let fin = mix(0.5, sunNoise(vec3f(dir*40.0, q*2.6 + t*0.02 + seed)),
    1.0 - smoothstep(0.4, 1.0, foot*40.0/l));
  let hair = mix(0.5, sunNoise(vec3f(dir*110.0, q*3.0 + t*0.05 + seed)),
    1.0 - smoothstep(0.4, 1.0, foot*110.0/l));
  let f = 0.6*fin + 0.4*hair;
  // The following spot often has a penumbra on one side only.
  let half = select(1.0, smoothstep(0.3, 0.6, sunNoise(vec3f(dir*0.9 + vec2f(0.61, 0.29), seed + 7.5))), kind == 1);
  let inner = 0.45;
  let outer = mix(inner + 0.17, 1.0, half);
  let cover = 1.0 - smoothstep(outer - 0.06, outer + 0.03, q*(1.0 + 0.05*(hair - 0.5) + 0.08*(fin - 0.5)));
  var um = 1.0 - smoothstep(inner - 0.05, inner + 0.04, qu + 0.14*(fin - 0.5));

  // Penumbra: dark and bright filaments, bright heads at their inner ends.
  var light = mix(0.36, 0.76, smoothstep(0.25, 0.75, f));
  let head = (qu - inner - 0.06)/0.05;
  light += 0.25*smoothstep(0.55, 0.75, fin)*exp(-head*head);
  // Umbra: nearly black, a little lighter at its rim, sparse umbral dots.
  var umb = 0.022 + 0.05*smoothstep(inner - 0.15, inner, qu);
  let dots = 1.0 - smoothstep(0.4, 1.0, foot*16.0/R);
  if (um > 0.0 && dots > 0.0) {
    // One jittered dot in eight grid cells, kept off the cell borders.
    let g = pu/R*16.0;
    let h = sunHash3(vec3i(vec2i(floor(g)), i32(seed)));
    let r = fract(g) - 0.5 - 0.3*(h.xy - 0.5);
    umb += 0.12*dots*step(0.875, h.z)*exp(-dot(r, r)/0.012);
  }
  light = mix(light, umb, um);
  // A light bridge across the leading umbra of every other region (seed is
  // five times the region), off its centre.
  let hb = sunHash3(vec3i(i32(seed), 3, 11));
  if (kind == 0 && i32(seed) % 10 == 0 && qu < inner + 0.05) {
    let across = vec2f(cos(hb.y*6.2832), sin(hb.y*6.2832));
    let bd = abs(dot(pu, across)/R - 0.2) + 0.06*(sunNoise(vec3f(pu/R*4.0, seed)) - 0.5);
    let bridge = (1.0 - smoothstep(0.03, 0.07, bd))*(1.0 - smoothstep(inner - 0.05, inner + 0.05, qu));
    if (bridge > 0.0) {
      um *= 1.0 - bridge;
      let grains = 0.5 + 0.3*(sunNoise(vec3f(pu/R*30.0, seed)) - 0.5);
      light = mix(light, grains*(1.0 - 0.4*exp(-bd*bd/1e-4)), bridge);
    }
  }
  return vec3f(um, max(cover, um), light);
}

struct SunSpots { umbra: f32, cover: f32, light: f32, plage: f32 }

// Region i's plage, then its spots and pores k0 to k1 - 1, at surface point
// n, into o (sunSpots).
fn sunSpotsOf(o: SunSpots, i: i32, k0: i32, k1: i32, n: vec3f, wil: vec3f, foot: f32, t: f32, plage: bool) -> SunSpots {
  var r = o;
  let c = SUN_REGION_C[i];
  let d0 = (n - c.xyz)/c.w;
  let m = dot(d0, d0);
  if (m > 16.0) { return r; }
  let rk = f32(i);
  if (plage && k0 == 0) {
    r.plage = max(r.plage, exp(-m*0.30)*smoothstep(-0.16, 0.26, sunFbm(n*48.0 + rk, 4, foot*48.0) + 0.20*exp(-m*0.5)));
  }
  let e = SUN_REGION_E[i].xyz;
  let up = cross(c.xyz, e);
  for (var k = k0; k < k1; k++) {
    let h = sunHash3(vec3i(k, i, 5));
    // The leading spot is the larger one; then pores between them.
    var R = c.w*0.36;
    var at = e*0.85;
    if (k == 1) {
      R = c.w*0.23;
      at = -e*0.9;
    } else if (k > 1) {
      R = c.w*(0.025 + 0.035*h.x);
      at = e*(h.y*2.0 - 1.0) + up*(h.z - 0.5)*0.9;
    }
    let dd = n - normalize(c.xyz + at*c.w);
    if (dot(dd, dd) > 2.25*R*R) { continue; }
    let s = sunSpot(dd, dd - wil, e, up, R, min(k, 2), rk*5.0 + f32(k)*3.0, foot, t);
    if (s.y > r.cover) {
      r.cover = s.y;
      r.light = s.z;
    }
    r.umbra = max(r.umbra, s.x);
  }
  return r;
}

// Spots and plage at surface point n, seen from v (towards the camera) at
// cosine mu with footprint foot. The plage noise only where it shows.
fn sunSpots(n: vec3f, v: vec3f, mu: f32, foot: f32, t: f32, plage: bool) -> SunSpots {
  var o = SunSpots(0.0, 0.0, 1.0, 0.0);
  // The umbra floor lies about 600 km down: seen obliquely it shows shifted
  // towards the disc centre, and the penumbra there thins near the limb.
  let vt = v - n*dot(v, n);
  let wil = vt*(SUN_WILSON/max(mu, 0.15));
  // Near the minimum only regions 0 and 2 show: the others fall outside the
  // bound through the data, not a branch, so the default costs what it did
  // before the options (any test more in this loop costs 0.1 ms on a GTX
  // 1070). The maximum's pores and regions come after, in their own branch.
  let a = sunActivity();
  for (var i = 0; i < 6; i++) {
    let c = SUN_REGION_C[i];
    let d0 = (n - c.xyz)/c.w;
    let m = dot(d0, d0) + select(0.0, 1e9, a <= 0 && i != 0 && i != 2);
    if (m > 16.0) { continue; }
    let rk = f32(i);
    if (plage) {
      o.plage = max(o.plage, exp(-m*0.30)*smoothstep(-0.16, 0.26, sunFbm(n*48.0 + rk, 4, foot*48.0) + 0.20*exp(-m*0.5)));
    }
    let e = SUN_REGION_E[i].xyz;
    let up = cross(c.xyz, e);
    for (var k = 0; k < 5; k++) {
      let h = sunHash3(vec3i(k, i, 5));
      // The leading spot is the larger one; then three pores between them.
      var R = c.w*0.36;
      var at = e*0.85;
      if (k == 1) {
        R = c.w*0.23;
        at = -e*0.9;
      } else if (k > 1) {
        R = c.w*(0.025 + 0.035*h.x);
        at = e*(h.y*2.0 - 1.0) + up*(h.z - 0.5)*0.9;
      }
      let dd = n - normalize(c.xyz + at*c.w);
      if (dot(dd, dd) > 2.25*R*R) { continue; }
      let s = sunSpot(dd, dd - wil, e, up, R, min(k, 2), rk*5.0 + f32(k)*3.0, foot, t);
      if (s.y > o.cover) {
        o.cover = s.y;
        o.light = s.z;
      }
      o.umbra = max(o.umbra, s.x);
    }
  }
  // At the maximum, three more pores in each region, and four more regions.
  if (a >= 2) {
    for (var i = 0; i < 10; i++) { o = sunSpotsOf(o, i, select(5, 0, i >= 6), 8, n, wil, foot, t, plage); }
  }
  return o;
}

// Instrument colours of the H-alpha look: dark red, orange, cream.
fn sunRamp(x: f32) -> vec3f {
  let a = mix(vec3f(0.030, 0.0015, 0.0002), vec3f(0.42, 0.045, 0.004), smoothstep(0.0, 0.35, x));
  let b = mix(a, vec3f(1.05, 0.26, 0.030), smoothstep(0.25, 0.75, x));
  return mix(b, vec3f(2.3, 1.35, 0.50), smoothstep(0.75, 1.6, x));
}

// White-light photosphere, relative to the quiet Sun at disc centre.
fn sunPhotosphere(n: vec3f, v: vec3f, mu: f32, foot: f32, t: f32) -> vec3f {
  let lm = (1.0 - mu)*(1.0 - mu);
  // Faculae show from mu = 0.8 outward, where (1 - mu)^2 lifts them.
  let facW = 0.55*lm*smoothstep(0.03, 0.06, lm);
  let sp = sunSpots(n, v, mu, foot, t, facW > 0.0);
  // The quiet surface, skipped where a spot covers it.
  var quiet = 1.0;
  if (sp.cover < 1.0) {
    quiet = sunGranules(n, mu, foot, t)*(1.0 + (0.02 + 0.15*lm)*sunNetwork(n, foot));
    // Faculae: bright only towards the limb, around the regions.
    if (sp.plage > 0.0) {
      let see = 1.0 - smoothstep(0.3, 1.0, foot/SUN_GRANULE);
      quiet *= 1.0 + facW*sp.plage*mix(1.0, 0.3 + 1.4*sunNoise(n/SUN_GRANULE*1.7), see);
    }
  }
  let T = mix(mix(SUN_TEFF, SUN_T_PENUMBRA, sp.cover), SUN_T_UMBRA, sp.umbra);
  let bb = sunBlackbody(T);
  return bb/dot(bb, SKY_LUMA)*sunLimb(mu)*mix(quiet, sp.light, sp.cover);
}

// Region i's two poles, of opposite polarity, added at n to the field
// acc.xyz and the nearness acc.w (sunField).
fn sunFieldOf(acc: vec4f, n: vec3f, i: i32) -> vec4f {
  var r = acc;
  let c = SUN_REGION_C[i];
  let e = SUN_REGION_E[i];
  let d0 = (n - c.xyz)/c.w;
  if (dot(d0, d0) > 64.0) { return r; }
  for (var k = 0; k < 2; k++) {
    let lead = k == 0;
    let d = (n - normalize(c.xyz + e.xyz*c.w*select(-0.9, 0.85, lead)))/c.w;
    let q = dot(d, d) + 0.05;
    r = vec4f(r.xyz + select(-e.w, e.w, lead)*d/(q*sqrt(q))*0.9, r.w + exp(-q*0.35));
  }
  return r;
}

// Horizontal magnetic field at surface point n: the two poles of each region
// over a weak random field. xyz = the field along the surface, w = nearness
// to the regions. The activity as in sunSpots.
fn sunField(n: vec3f) -> vec4f {
  var b = (sunNoise3(n*21.0) - 0.5)*1.1;
  var near = 0.0;
  let a = sunActivity();
  for (var i = 0; i < 6; i++) {
    let c = SUN_REGION_C[i];
    let e = SUN_REGION_E[i];
    let d0 = (n - c.xyz)/c.w;
    if (dot(d0, d0) + select(0.0, 1e9, a <= 0 && i != 0 && i != 2) > 64.0) { continue; }
    for (var k = 0; k < 2; k++) {
      let lead = k == 0;
      let d = (n - normalize(c.xyz + e.xyz*c.w*select(-0.9, 0.85, lead)))/c.w;
      let q = dot(d, d) + 0.05;
      b += select(-e.w, e.w, lead)*d/(q*sqrt(q))*0.9;
      near += exp(-q*0.35);
    }
  }
  if (a >= 2) {
    var acc = vec4f(b, near);
    for (var i = 6; i < 10; i++) { acc = sunFieldOf(acc, n, i); }
    b = acc.xyz;
    near = acc.w;
  }
  return vec4f(b - n*dot(n, b), near);
}

// Unit direction of field b, turned to agree with the unit vector toward.
// Where b is nearly across it, the sign would flip from one pixel to the
// next: blend back to toward there, so the result stays continuous.
fn sunAlong(b: vec3f, toward: vec3f) -> vec3f {
  let d = b/max(length(b), 1e-4);
  let c = dot(d, toward);
  return normalize(mix(toward, d*sign(c), min(abs(c)*3.0, 1.0)) + toward*1e-4);
}

// Fibrils: noise smeared along the field over seven taps, coarse (4 Mm),
// fine (1.2 Mm) and hair (0.4 Mm, for close views), each faded with the
// footprint. The path bends with the
// field: its direction is read again 1.5 taps out on each side, which keeps
// the taps on the field lines where they turn fast near the spots (straight
// taps left hatching there). The fine octaves step less than half a noise
// cell per tap: at 0.9 their seven copies showed as ripples across them.
// x = coarse, y = fine, z = hair, of mean 0.
fn sunFibrils(n: vec3f, b: vec3f, foot: f32, t: f32) -> vec3f {
  let fr = 175.0;
  let ff = 560.0;
  let fh = 1800.0;
  let seeR = 1.0 - smoothstep(0.2, 0.5, foot*fr);
  if (seeR <= 0.0) { return vec3f(0.0); }
  let seeF = 1.0 - smoothstep(0.2, 0.5, foot*ff);
  let seeH = 1.0 - smoothstep(0.2, 0.5, foot*fh);
  let d0 = b/max(length(b), 1e-4);
  let sr = 0.8/fr;
  let dp = sunAlong(sunField(n + d0*sr*1.5).xyz, d0);
  let dm = sunAlong(sunField(n - d0*sr*1.5).xyz, d0);
  var s = 0.0;
  var f = 0.0;
  var hr = 0.0;
  for (var k = -3; k <= 3; k++) {
    let a = f32(abs(k));
    let path = (d0*min(a, 1.0) + select(dm, dp, k > 0)*max(a - 1.0, 0.0))*select(-1.0, 1.0, k > 0);
    let g = 1.0 - a*0.22;
    s += g*sunNoise((n + path*sr)*fr + vec3f(0.0, t*0.04, 0.0));
    if (seeF > 0.0) { f += g*sunNoise((n + path*(0.45/ff))*ff + vec3f(t*0.03, 0.0, 0.0)); }
    if (seeH > 0.0) { hr += g*sunNoise((n + path*(0.3/fh))*fh + vec3f(0.0, 0.0, t*0.08)); }
  }
  return vec3f((s/4.36 - 0.5)*seeR, (f/4.36 - 0.5)*seeF, (hr/4.36 - 0.5)*seeH);
}

// Flares (SOL6), worked out once per frame by sun_events (camera.rs,
// mirrored in index.html) from the disc time: u.diskSpin holds the
// scheduled flare, u.beta_pad the one asked for, as x = age (s),
// y = energy (0: none), z = rise time (s), w = region. Everything follows
// the time: pause and speed hold, and the same time gives the same image.
const SUN_FLARE_LIFE = 50.0;

// The flare under way on region i (x, y, z as above), the latest if two
// overlap.
fn sunFlare(i: i32) -> vec3f {
  let s = u.diskSpin;
  let m = u.beta_pad;
  var f = select(vec3f(0.0), s.xyz, s.y > 0.0 && i32(s.w + 0.5) == i);
  if (m.y > 0.0 && i32(m.w + 0.5) == i && (f.y == 0.0 || m.x < f.x)) { f = m.xyz; }
  return f;
}

// Envelope shared by every part of a flare: nothing left as its life ends.
fn sunFlareEnd(a: f32) -> f32 {
  return 1.0 - smoothstep(SUN_FLARE_LIFE - 15.0, SUN_FLARE_LIFE, a);
}

// The two flare ribbons of region i at surface point n, footprint foot: they
// run along the line where the polarity reverses, one on each side, offset
// along it, hooked at their ends, and draw apart as the flare goes on.
// x = ribbons, y = the region's wider brightening, z = white-light kernels.
fn sunRibbons(n: vec3f, foot: f32, i: i32, f: vec3f) -> vec3f {
  let c = SUN_REGION_C[i];
  let w = c.w;
  let dn = n - c.xyz;
  if (dot(dn, dn) > 2.0*w*w) { return vec3f(0.0); }
  let e = SUN_REGION_E[i].xyz;
  let side = normalize(cross(c.xyz, e));
  let ue = dot(dn, e)/w;
  let vs = dot(dn, side)/w;
  let a = f.x;
  let sep = 0.12 + 0.32*(1.0 - exp(-a/10.0));
  // Width, the pixel's footprint added with the flux kept.
  let wr = 0.035;
  var rib = 0.0;
  var kern = 0.0;
  for (var k = 0; k < 2; k++) {
    let sg = f32(k)*2.0 - 1.0;
    let v = vs - 0.15*sg;
    // Ragged: the line wanders, the width and the brightness break up.
    let nq = sunNoise3(vec3f(v*7.0, sg*3.0 + f32(i)*2.0, 0.0)) - 0.5;
    let line = sg*(sep + 0.25*v*v) + 0.08*sin(2.5*v + 1.3*sg + f32(i)) + 0.05*nq.x;
    let along = 1.0 - smoothstep(0.45 + 0.2*nq.y, 0.8, abs(v));
    let wk = wr*(0.75 + 0.9*nq.z);
    let wk2 = sqrt(wk*wk + (foot/w)*(foot/w));
    let x = (ue - line)/wk2;
    let g = exp(-x*x)*wk/wk2*along;
    // Bright kernels flicker along the ribbon, between dimmer stretches.
    let kn = sunNoise(vec3f(v*11.0, sg*3.0 + f32(i), a*0.4));
    let pch = sunNoise(vec3f(v*4.0, sg*5.0 + f32(i), 3.0));
    rib += g*(0.25 + 1.3*pch*pch + 0.8*kn);
    kern += g*smoothstep(0.6, 0.85, kn);
  }
  let rise = smoothstep(0.0, f.z, a);
  let fade = rise*exp(-max(a - f.z, 0.0)/10.0)*sunFlareEnd(a)*f.y;
  let wide = exp(-(ue*ue + vs*vs)/0.45);
  // White light shows only the strongest flares, and only at their peak.
  let peak = rise*exp(-max(a - f.z, 0.0)/2.5)*smoothstep(0.6, 0.9, f.y);
  return vec3f(rib*fade, wide*fade, kern*peak);
}

// Every flare's ribbons at n: the scheduled one and one asked for.
fn sunFlareSurface(n: vec3f, foot: f32) -> vec3f {
  // Not on a region the activity hides, should it change mid-flare.
  var r = vec3f(0.0);
  let s = u.diskSpin;
  let si = clamp(i32(s.w + 0.5), 0, 9);
  if (s.y > 0.0 && sunRegionOn(si)) { r += sunRibbons(n, foot, si, s.xyz); }
  let m = u.beta_pad;
  let mi = clamp(i32(m.w + 0.5), 0, 9);
  if (m.y > 0.0 && sunRegionOn(mi)) { r += sunRibbons(n, foot, mi, m.xyz); }
  return r;
}

// H-alpha chromosphere at point n seen from v at cosine mu, footprint foot,
// as an instrument colour ramp. Long fibrils near the regions, short low
// mottling elsewhere, the network, bright plage, a slow large-scale swell.
fn sunChromosphere(n: vec3f, v: vec3f, mu: f32, foot: f32, t: f32) -> vec3f {
  let sp = sunSpots(n, v, mu, foot, t, true);
  let b = sunField(n);
  let org = clamp(b.w*1.4, 0.0, 1.0);
  let fib = sunFibrils(n, b.xyz, foot, t);
  let mottle = sunFbm(n*130.0 + vec3f(0.0, 0.0, t*0.01), 3 + i32(round(2.0*sunDetail())), foot*130.0);
  let s = mix(0.72*(mottle*1.5 + 0.5*fib.x), fib.x, 0.30 + 0.70*org);
  let web = sunWeb(n, foot, 0.2).x;
  let large = sunFbm(n*4.5 + 3.0, 3, foot*4.5);
  let f = fib.y + 0.8*fib.z;
  var h = 0.60 + 1.15*s + f + 0.10*web*(0.7 + 2.0*s) + 0.55*large
    + 0.55*sp.plage*(0.75 + 1.6*s + 1.2*f);
  // Spots show through: filamentary penumbrae, dark umbrae.
  let pen = clamp((sp.light - 0.36)/0.45, 0.0, 1.0);
  h = mix(h, 0.30 + 0.75*(pen - 0.5), sp.cover*0.55);
  h = mix(h, 0.03, sp.umbra*0.9);
  // A softer darkening than in white light, and a thin bright rim.
  h *= 0.66 + 0.34*mu + 0.55*pow(1.0 - mu, 5.0);
  // Flare ribbons: past the ramp's cream, toward white.
  let fl = sunFlareSurface(n, foot);
  return sunRamp(max(h + 0.5*fl.y + 1.2*fl.x, 0.0)) + vec3f(1.5, 1.25, 0.95)*fl.x;
}

// Surface radiance at point n seen from v at cosine mu, footprint foot.
fn sunSurface(n: vec3f, v: vec3f, mu: f32, foot: f32) -> vec3f {
  let t = u.res_time_steps.z;
  if (cinemaLook() < 0.5) {
    // The tone curves work on the log of the light and would halve the limb
    // darkening on screen (0.73 of the centre at mu = 0.3 instead of 0.56):
    // it is deepened once more here, in luminance only, so the disc reads
    // as a linear photograph would.
    let deep = pow(dot(sunLimb(mu), SKY_LUMA), SUN_LIMB_DEEPEN);
    let kern = sunFlareSurface(n, foot).z;
    return sunPhotosphere(n, v, mu, foot, t)*deep*(1.0 + 0.35*kern)*3.0*SUN_GAIN_WHITE;
  }
  return sunChromosphere(n, v, mu, foot, t)*1.35*SUN_GAIN_CINEMA;
}

// Coronal loops (Cinema): each strand is a field line of a dipole buried
// under its region, r = L sin^2(theta) in a tilted plane. The ray's closest
// approach is found on 8 chords, one minimum per leg, then two Newton steps
// and the distance to the true curve, so the segments never show. No
// marching; the width is widened to the pixel with the flux kept. Boxes for
// the region, each bundle and each strand skip what the light cannot reach.
const SUN_BUNDLES = 6;
const SUN_STRANDS = 8;
const SUN_TH0 = 0.42;
const SUN_TH1 = 2.72;
const SUN_APEX = 0.5*(SUN_TH0 + SUN_TH1);
// (sin² cos, sin³) at the 9 coarse angles from SUN_TH0 to SUN_TH1.
const SUN_ARC = array<vec2f, 9>(
  vec2f(0.151818, 0.067798), vec2f(0.321032, 0.274544), vec2f(0.383067, 0.590081),
  vec2f(0.261336, 0.881228), vec2f(0.000796, 0.999999), vec2f(-0.260177, 0.882474),
  vec2f(-0.382916, 0.591911), vec2f(-0.321789, 0.276079), vec2f(-0.152793, 0.068525)
);

// Point of a strand at angle th: c0 the dipole, ax its
// axis, up the plane's other direction, L the strand's size.
fn sunStrandPoint(c0: vec3f, ax: vec3f, up: vec3f, L: f32, th: f32) -> vec3f {
  let s = sin(th);
  return c0 + L*s*s*(ax*cos(th) + up*s);
}

// Closest approach of the ray (o, d) to a strand near angle th0, kept within
// the leg from lo to hi: x = squared distance across the ray, y = depth along
// it, z = angle, w = how much the strand runs along the ray (1 across, up to
// 2 along). A leg never takes the other's crossing, which it would count twice.
fn sunStrandHit(o: vec3f, d: vec3f, c0: vec3f, ax: vec3f, up: vec3f, L: f32, th0: f32, lo: f32, hi: f32) -> vec4f {
  var th = th0;
  var T = vec3f(0.0);
  for (var n = 0; n < 2; n++) {
    let s = sin(th);
    let c = cos(th);
    T = L*(ax*(2.0*s*c*c - s*s*s) + up*3.0*s*s*c);
    let p = c0 + L*s*s*(ax*c + up*s) - o;
    let Tp = T - d*dot(T, d);
    let m = p - d*dot(p, d);
    th = clamp(th + clamp(-dot(m, Tp)/max(dot(Tp, Tp), 1e-12), -0.15, 0.15), lo, hi);
  }
  // Distance to the true curve, not to its tangent.
  let p = sunStrandPoint(c0, ax, up, L, th) - o;
  let m = p - d*dot(p, d);
  let Tp = T - d*dot(T, d);
  let along = 1.0/max(length(Tp)/max(length(T), 1e-9), 0.5);
  return vec4f(dot(m, m), dot(p, d), th, along);
}

// Light of a strand hit: a Gaussian across it widened to the pixel with its
// flux kept, brighter where the strand runs along the ray, with knots
// flowing down the legs (flow = time scaled per strand). The feet sink into
// the surface.
fn sunStrandLight(o: vec3f, d: vec3f, hit: vec4f, far: f32, pix: f32, wide: f32, w: f32, flow: f32, seed: f32, rain: vec2f) -> f32 {
  if (hit.y < 0.0 || hit.y > far) { return 0.0; }
  let fw = hit.y*pix;
  // Tops blur out, flux kept.
  let s2 = sin(hit.z)*sin(hit.z);
  let wd = wide*(1.0 + 1.5*s2*s2*s2);
  let W2 = wd*wd + 0.5*fw*fw;
  let x2 = hit.x/W2;
  if (x2 > 12.0) { return 0.0; }
  let hgt = length(o + d*hit.y) - 1.0;
  let kn = hit.z*9.0 - flow*0.35 + seed;
  var knots = 1.0 + 0.3*sin(kn) + 0.15*sin(2.7*kn + 1.3*seed);
  // Coronal rain: beads that condense near the top and fall down either
  // leg, slow at first, faster toward the foot (x = how much, y = time).
  if (rain.x > 0.0) {
    let leg = select(0.0, 1.0, hit.z > SUN_APEX);
    let q = abs(hit.z - SUN_APEX)/(SUN_APEX - SUN_TH0);
    for (var j = 0; j < 2; j++) {
      let r = fract(rain.y*(0.08 + 0.03*f32(j)) + fract(seed*0.618 + 0.37*f32(j) + 0.5*leg));
      let x = (q - r*r)/0.03;
      knots += rain.x*4.5*exp(-x*x)*smoothstep(0.0, 0.15, r);
    }
  }
  return exp(-x2)*wide/sqrt(W2)*hit.w*knots*smoothstep(-0.002, 0.004, hgt)*(0.22 + 0.95*exp(-hgt/(0.75*w)));
}

// Whether a ray, at rl with inverse direction inv in some frame, meets the
// box from lo to hi of that frame between depths 0 and far.
fn sunSlabs(rl: vec3f, inv: vec3f, lo: vec3f, hi: vec3f, far: f32) -> bool {
  let ta = (lo - rl)*inv;
  let tb = (hi - rl)*inv;
  let tn = min(ta, tb);
  let tf = max(ta, tb);
  let t0 = max(max(tn.x, tn.y), tn.z);
  let t1 = min(min(tf.x, tf.y), tf.z);
  return t1 >= max(t0, 0.0) && t0 <= far;
}

// One chord of the coarse search, from prev to cur ending at angle th, kept
// in best.xy (first leg) or best.zw.
fn sunArcSeg(best: vec4f, prev: vec3f, cur: vec3f, th: f32, leg: bool) -> vec4f {
  let sg = cur - prev;
  let a = clamp(-dot(prev, sg)/max(dot(sg, sg), 1e-14), 0.0, 1.0);
  let q = prev + sg*a;
  let q2 = dot(q, q);
  let tq = th - (SUN_TH1 - SUN_TH0)/8.0*(1.0 - a);
  var r = best;
  if (!leg && q2 < r.x) { r.x = q2; r.y = tq; }
  if (leg && q2 < r.z) { r.z = q2; r.w = tq; }
  return r;
}

// Coarse search on the 8 chords of an arch already projected across the ray
// (foot csQ, frame axQ, upQ scaled by its size), one minimum per leg: seen
// edge-on the ray crosses both, and keeping one made half a strand jump.
// Returns (squared distance, angle) for each leg. Unrolled: a table indexed
// in a loop would be copied to slow local memory.
fn sunArcNear(csQ: vec3f, axQ: vec3f, upQ: vec3f) -> vec4f {
  let st = (SUN_TH1 - SUN_TH0)/8.0;
  let p0 = csQ + axQ*SUN_ARC[0].x + upQ*SUN_ARC[0].y;
  let p1 = csQ + axQ*SUN_ARC[1].x + upQ*SUN_ARC[1].y;
  let p2 = csQ + axQ*SUN_ARC[2].x + upQ*SUN_ARC[2].y;
  let p3 = csQ + axQ*SUN_ARC[3].x + upQ*SUN_ARC[3].y;
  let p4 = csQ + axQ*SUN_ARC[4].x + upQ*SUN_ARC[4].y;
  let p5 = csQ + axQ*SUN_ARC[5].x + upQ*SUN_ARC[5].y;
  let p6 = csQ + axQ*SUN_ARC[6].x + upQ*SUN_ARC[6].y;
  let p7 = csQ + axQ*SUN_ARC[7].x + upQ*SUN_ARC[7].y;
  let p8 = csQ + axQ*SUN_ARC[8].x + upQ*SUN_ARC[8].y;
  var b = vec4f(1e9, SUN_TH0, 1e9, SUN_TH0 + 4.0*st);
  b = sunArcSeg(b, p0, p1, SUN_TH0 + st, false);
  b = sunArcSeg(b, p1, p2, SUN_TH0 + 2.0*st, false);
  b = sunArcSeg(b, p2, p3, SUN_TH0 + 3.0*st, false);
  b = sunArcSeg(b, p3, p4, SUN_TH0 + 4.0*st, false);
  b = sunArcSeg(b, p4, p5, SUN_TH0 + 5.0*st, true);
  b = sunArcSeg(b, p5, p6, SUN_TH0 + 6.0*st, true);
  b = sunArcSeg(b, p6, p7, SUN_TH0 + 7.0*st, true);
  b = sunArcSeg(b, p7, p8, SUN_TH0 + 8.0*st, true);
  return b;
}

// Loops of every region along the ray (o, d), up to depth far.
fn sunLoops(o: vec3f, d: vec3f, far: f32, t: f32) -> vec3f {
  let pix = pixAng();
  var sum = vec3f(0.0);
  let strands = SUN_STRANDS/2 + i32(round(f32(SUN_STRANDS/2)*sunDetail()));
  let each = f32(SUN_STRANDS)/f32(strands);
  var lit = vec3f(0.0);
  // The regions of the activity: near the minimum 0 and 2, else the first
  // six or all ten.
  let a = sunActivity();
  let count = select(select(6, 10, a >= 2), 2, a <= 0);
  for (var j = 0; j < 10; j++) {
    if (j == count) { break; }
    let i = select(j, 2*j, a <= 0);
    let reg = SUN_REGION_C[i];
    let w = reg.w;
    // Bounding sphere of all the region's bundles (tallest 4.9w, tilted 1 rad).
    let top = reg.xyz*(1.0 + 1.6*w) - o;
    let off = top - d*dot(top, d);
    if (dot(off, off) > 34.0*w*w || dot(top, d) < -5.9*w) { continue; }
    let c0 = reg.xyz*(1.0 - 0.5*w);
    let e = SUN_REGION_E[i].xyz;
    let side0 = cross(reg.xyz, e);
    let fl = sunFlare(i);
    for (var bi = 0; bi < SUN_BUNDLES; bi++) {
      let g = sunHash3(vec3i(bi, i, 21));
      let g2 = sunHash3(vec3i(bi, i, 22));
      // Very unequal bundles, a few dominant; each sways and shears slowly.
      let Lb = w*(0.9 + 2.4*pow(g.x, 1.7));
      let phiB = (g.y - 0.5)*2.0 + 0.06*sin(t*(0.02 + 0.03*g2.x) + 6.2832*g2.y);
      let skewB = (g.z - 0.5)*0.7 + 0.05*sin(t*(0.015 + 0.02*g2.y) + 6.2832*g2.z);
      let glowB = 0.25 + 1.6*pow(g2.x, 3.0);
      let axB = normalize(e + side0*skewB);
      let upB = reg.xyz*cos(phiB) + cross(reg.xyz, axB)*sin(phiB);
      // Feet spread over the region, so the bundles don't nest.
      let cB = c0 + side0*(g2.z - 0.5)*1.4*w + e*(g2.y - 0.5)*0.5*w;
      let cBP = cB - o;
      let mid = cBP + upB*Lb*0.6;
      // The ray in the bundle's frame (axis, up, across), from its foot.
      let nB = cross(axB, upB);
      let rl = -vec3f(dot(cBP, axB), dot(cBP, upB), dot(cBP, nB));
      var rd = vec3f(dot(d, axB), dot(d, upB), dot(d, nB));
      rd = select(rd, vec3f(1e-7), abs(rd) < vec3f(1e-7));
      let inv = 1.0/rd;
      // The box round the bundle's arches: along its axis, up, and across
      // (strand tilts and spread), grown by the widest blur (the light is
      // cut at e^-12), and for the halo by three of its widths.
      let hw = Lb*0.09;
      let hb = vec3f(0.49*Lb, 0.62*Lb, 0.16*Lb + 0.125*w) + 3.5*(0.053*w + 0.71*(length(mid) + 1.9*Lb)*pix);
      let cen = vec3f(0.0, 0.6*Lb, 0.0);
      if (!sunSlabs(rl, inv, cen - hb - 3.0*hw, cen + hb + 3.0*hw, far)) { continue; }
      let colour = mix(vec3f(1.45, 0.45, 0.09), vec3f(1.2, 0.68, 0.30), smoothstep(1.3*w, 3.6*w, Lb));
      // Post-flare arcade: the low bundles light first, the high ones
      // later, each hot and white, then cooling to orange; rain falls once
      // they have cooled. The long loops overhead take a little.
      var flareGlow = 0.0;
      var tint = colour;
      var flareRain = 0.0;
      if (fl.y > 0.0) {
        let dl = fl.z + 1.5 + 9.0*clamp((Lb/w - 0.7)/3.0, 0.0, 1.0);
        let end = sunFlareEnd(fl.x);
        let on = smoothstep(dl - 1.5, dl, fl.x)*exp(-max(fl.x - dl, 0.0)/7.0)*end*fl.y;
        flareGlow = 2.5*on*(1.0 - 0.75*smoothstep(1.6, 3.2, Lb/w));
        let heat = smoothstep(dl - 1.5, dl, fl.x)*(1.0 - smoothstep(0.0, 9.0, fl.x - dl));
        tint = mix(colour, vec3f(1.6, 1.35, 1.05), heat);
        flareRain = fl.y*smoothstep(dl + 4.0, dl + 8.0, fl.x)*end;
      }
      // A wide halo round the bundle's middle arch gives it volume.
      let axQB = axB - d*dot(axB, d);
      let upQB = upB - d*dot(upB, d);
      let nQB = nB - d*dot(nB, d);
      let cBQ = cBP - d*dot(cBP, d);
      let arc = sunArcNear(cBQ, axQB*Lb, upQB*Lb);
      let near = min(arc.x, arc.z);
      sum += 0.05*glowB*exp(-near/(hw*hw))*colour*select(0.0, 1.0, dot(mid, d) < far && dot(mid, d) > -Lb);
      if (!sunSlabs(rl, inv, cen - hb, cen + hb, far)) { continue; }
      // Strands are small turns of the bundle's frame: ax = axB + nB skew,
      // up = upB - nB phi, foot cB + nB z0. The ray goes into that frame once;
      // per strand, its box is then a few multiply-adds and the projections
      // across the ray are sums of the bundle's.
      // Farthest depth of any strand point, for the pixel's footprint.
      let pixFar = 0.71*(length(cBP) + 0.125*w + 1.2*Lb)*pix;
      // A constant bound: a variable one cost 0.1 ms at full detail.
      for (var k = 0; k < SUN_STRANDS; k++) {
        if (k == strands) { break; }
        let h = sunHash3(vec3i(k, bi, i*7 + 23));
        let z = sunHash3(vec3i(k, bi, i*7 + 24));
        let L = Lb*(1.0 + 0.4*(h.x - 0.5));
        let phi = (h.y - 0.5)*0.22;
        let skew = (h.z - 0.5)*0.10;
        // Strands fill the bundle's cross-section.
        let z0 = (z.z - 0.5)*0.25*w;
        let wide = w*(0.005 + 0.016*z.x*z.x);
        // The strand's box: x = a L within the arch's half width, y = b L up
        // to its top, and its plane z = z0 + skew x - phi y, all grown by the
        // widest blur (tops 2.5x, the pixel at the far end).
        let blur = 3.5*(2.5*wide + pixFar);
        let xa = (vec2f(-0.386*L, 0.386*L) + vec2f(-blur, blur) - rl.x)*inv.x;
        let ya = (vec2f(0.0, L) + vec2f(-blur, blur) - rl.y)*inv.y;
        let f0 = rl.z - z0 - skew*rl.x + phi*rl.y;
        var f1 = rd.z - skew*rd.x + phi*rd.y;
        f1 = select(f1, 1e-7, abs(f1) < 1e-7);
        let za = (vec2f(-1.01*blur, 1.01*blur) - f0)/f1;
        let t0 = max(max(min(xa.x, xa.y), min(ya.x, ya.y)), min(za.x, za.y));
        let t1 = min(min(max(xa.x, xa.y), max(ya.x, ya.y)), max(za.x, za.y));
        if (t1 < max(t0, 0.0) || t0 > far) { continue; }
        let axQ = (axQB + nQB*skew)*L;
        let upQ = (upQB - nQB*phi)*L;
        let best = sunArcNear(cBQ + nQB*z0, axQ, upQ);
        // Out of reach of the blur, the chords' sag added: nothing to refine.
        let reach = blur + 0.031*L;
        let r2 = reach*reach;
        if (min(best.x, best.z) > r2) { continue; }
        let cs = cB + nB*z0;
        let ax = axB + nB*skew;
        let up = upB - nB*phi;
        let life = 0.35 + 0.65*(0.5 + 0.5*sin(t*(0.03 + 0.06*z.y) + 6.2832*z.z));
        let glow = glowB*(0.25 + 2.2*pow(z.y, 4.0))*life + flareGlow;
        // A quiet trickle of rain on one strand in four.
        let rain = vec2f(max(select(0.0, 0.5, h.x > 0.75), flareRain), t);
        // A leg out of reach gives nothing: only the other is refined.
        let seed = f32(k)*3.1 + f32(bi)*17.0 + f32(i)*41.0;
        var hitA = vec4f(0.0, -1.0, best.y, 1.0);
        var hitB = vec4f(0.0, -1.0, best.w + 1.0, 1.0);
        var EA = 0.0;
        var EB = 0.0;
        if (best.x <= r2) {
          hitA = sunStrandHit(o, d, cs, ax, up, L, best.y, SUN_TH0 - 0.3, SUN_APEX);
          EA = sunStrandLight(o, d, hitA, far, pix, wide, w, t*(h.z + 0.4), seed, rain);
        }
        if (best.z <= r2) {
          hitB = sunStrandHit(o, d, cs, ax, up, L, best.w, SUN_APEX, SUN_TH1 + 0.3);
          EB = sunStrandLight(o, d, hitB, far, pix, wide, w, t*(h.z + 0.4), seed, rain);
        }
        // Near the apex both legs find the same crossing: blend to one.
        let same = 1.0 - smoothstep(0.03, 0.15, abs(hitA.z - hitB.z));
        let E = mix(EA + EB, max(EA, EB), same);
        lit += E*glow*tint;
      }
    }
  }
  return sum + lit*each;
}

// Prominences (Cinema): two arches (flux ropes), two curtains (hedgerows)
// and a long filament. Each stands on a line where the polarity reverses
// between two regions: at the midpoint of two opposite poles, its axis
// across the line joining them. xyz = foot centre, w = half length; then the
// axis along it, and the height.
const SUN_PROM_C = array<vec4f, 5>(
  vec4f(0.94771, -0.07198, 0.31091, 0.16),   // arch, regions 2 and 5
  vec4f(0.79135, 0.32114, 0.52023, 0.12),    // arch, regions 0 and 2
  vec4f(-0.84174, -0.26592, 0.46985, 0.17),  // curtain, regions 1 and 3
  vec4f(0.63401, 0.02200, 0.77301, 0.12),    // curtain, regions 0 and 5
  vec4f(-0.33000, -0.07500, 0.94100, 0.26)   // filament, regions 1 and 4
);
const SUN_PROM_E = array<vec4f, 5>(
  vec4f(0.19503, -0.64051, -0.74278, 0.15),
  vec4f(-0.13392, 0.92132, -0.36503, 0.10),
  vec4f(0.15402, -0.95240, -0.26309, 0.085),
  vec4f(0.68534, 0.44708, -0.57483, 0.06),
  vec4f(-0.67928, 0.71107, -0.18154, 0.045)
);
const SUN_ROPE_THREADS = 64;
// Colour of the prominences' source function, red-brown where thin and
// light orange where thick.
fn sunPromColour(a: f32) -> vec3f {
  return mix(vec3f(0.75, 0.16, 0.02), vec3f(1.0, 0.36, 0.07), a*a);
}

// Source function of the prominences, before the Cinema gain: well below
// the disc, so that filaments show dark.
const SUN_PROM_S = 0.55;

const SUN_ROPE_SEGS = 16;

// Axis of an arch at x in [-1, 1] from foot to foot, in its frame (along,
// up, across), uneven by the phases ph.
fn sunRopeAxis(x: f32, W: f32, H: f32, ph: vec3f) -> vec3f {
  let x2 = x*x;
  let y = H*(1.0 - x2)*(1.0 + 0.3*x2)*(0.92 + 0.10*sin(4.0*x + ph.x)) + H*0.06*sin(9.0*x + ph.y)*(1.0 - x2);
  return vec3f(W*x*(0.78 + 0.35*(1.0 - x2)), y, 0.12*W*sin(3.0*x + ph.z));
}

// A rare eruption (sun_events): one arch climbs, its feet in place, thinning
// as it swells, until it is gone; then it forms again. u.probe holds the
// height and density factors of arch 0 (xy) and arch 1 (zw).
fn sunLift(i: i32) -> vec2f {
  return select(u.probe.xy, u.probe.zw, i == 1);
}

// Arch i: threads wound round an uneven arched axis, a few of them sagging
// back toward the surface. Returns the optical depth along the ray and its
// mean brightness. Each thread is a polyline of SUN_ROPE_SEGS chords, tried
// only on the chords of the axis that pass near the ray; one crossing per
// half, as a ray seen edge-on meets both legs.
fn sunRope(o: vec3f, d: vec3f, far: f32, pix: f32, t: f32, i: i32) -> vec2f {
  let lift = sunLift(i);
  if (lift.y <= 0.0) { return vec2f(0.0); }
  let c = SUN_PROM_C[i].xyz;
  let W = SUN_PROM_C[i].w;
  let e = SUN_PROM_E[i].xyz;
  let H = SUN_PROM_E[i].w*lift.x;
  let sd = cross(c, e);
  // The ray in the arch's frame, from its foot centre. Heights above the
  // sphere become y - (x^2 + z^2)/2 in that frame.
  let oc = o - c;
  let rl = vec3f(dot(oc, e), dot(oc, c), dot(oc, sd));
  let ru = vec3f(dot(d, e), dot(d, c), dot(d, sd));
  let rd = select(ru, vec3f(1e-7), abs(ru) < vec3f(1e-7));
  // A thread of radius rad strays at most 1.4 rad + 0.04 H from the axis:
  // 0.30 H for the widest, sagging ones 0.7 H more.
  let blur = 3.0*(0.033*H + 0.71*(length(oc) + 1.2*W)*pix);
  let RN = 0.30*H + blur + 0.02*H;
  // Narrower threads, rad up to 0.09, 0.12 and 0.15 H, stay closer.
  let R3 = vec3f(0.186, 0.228, 0.27)*H + blur;
  let RD = RN + 0.7*H;
  let xm = 1.13*W + RN;
  let zm = 0.12*W + RN;
  let lo = vec3f(-xm, -0.5*(xm*xm + zm*zm) - blur, -zm);
  let hi = vec3f(xm, 1.13*H + RN, zm);
  if (!sunSlabs(rl, 1.0/rd, lo - vec3f(0.0, RD - RN, 0.0), hi, far)) { return vec2f(0.0); }
  let ph = sunHash3(vec3i(i, 31, 0))*6.2832;
  // Chords of the axis near the ray, for ordinary and sagging threads.
  var maskN = 0u;
  var maskD = 0u;
  var mask3 = vec3u(0u);
  var prev = vec3f(0.0);
  var pv = vec3f(0.0);
  // Nearest point of the axis per half: squared distance, along, depth.
  var cA = vec3f(1e9, 0.0, 0.0);
  var cB = vec3f(1e9, 0.0, 0.0);
  for (var j = 0; j <= SUN_ROPE_SEGS; j++) {
    let a = sunRopeAxis(2.0*f32(j)/f32(SUN_ROPE_SEGS) - 1.0, W, H, ph);
    let v = vec3f(a.x, a.y - 0.5*(a.x*a.x + a.z*a.z), a.z) - rl;
    let m = v - ru*dot(v, ru);
    if (j > 0) {
      let sg = m - prev;
      let f = clamp(-dot(prev, sg)/max(dot(sg, sg), 1e-14), 0.0, 1.0);
      let q = prev + sg*f;
      let q2 = dot(q, q);
      let bit = 1u << u32(j - 1);
      if (q2 < RN*RN) { maskN |= bit; }
      mask3 |= select(vec3u(0u), vec3u(bit), vec3f(q2) < R3*R3);
      if (q2 < RD*RD) { maskD |= bit; }
      let cand = vec3f(q2, (f32(j) - 1.0 + f)/f32(SUN_ROPE_SEGS), dot(mix(pv, v, f), ru));
      if (j <= SUN_ROPE_SEGS/2) {
        if (cand.x < cA.x) { cA = cand; }
      } else if (cand.x < cB.x) { cB = cand; }
    }
    prev = m;
    pv = v;
  }
  if (maskD == 0u) { return vec2f(0.0); }
  let half = SUN_ROPE_SEGS/2;
  var tau = 0.0;
  var lum = 0.0;
  // A diffuse core round the axis gives the arch its body, clumpy along it.
  // Near the apex both halves find the same crossing: blend to one.
  let cw = 0.16*H;
  var gc = vec2f(0.0);
  for (var leg = 0; leg < 2; leg++) {
    let cc = select(cA, cB, leg == 1);
    if (cc.z < 0.0 || cc.z > far) { continue; }
    let clump = sunNoise(vec3f(cc.y*9.0 - t*0.02, f32(i)*5.0, 1.5));
    gc[leg] = 0.35*exp(-cc.x/(cw*cw))*(0.3 + clump);
  }
  let gcore = mix(gc.x + gc.y, max(gc.x, gc.y), 1.0 - smoothstep(0.01, 0.05, abs(cA.y - cB.y)));
  tau += gcore;
  lum += gcore*0.5;
  let threads = SUN_ROPE_THREADS/2 + i32(round(f32(SUN_ROPE_THREADS/2)*sunDetail()));
  let each = f32(SUN_ROPE_THREADS)/f32(threads);
  for (var k = 0; k < threads; k++) {
    let h = sunHash3(vec3i(k, i, 41));
    let z = sunHash3(vec3i(k, i, 42));
    let sags = z.z > 0.9;
    // rad = H (0.03 + 0.15 sqrt(h.z)): 0.09 H at h.z 0.16, 0.12 H at 0.36,
    // 0.15 H at 0.64.
    var mask = select(maskN, maskD, sags);
    if (!sags) {
      mask = select(mask, mask3.z, h.z <= 0.64);
      mask = select(mask, mask3.y, h.z <= 0.36);
      mask = select(mask, mask3.x, h.z <= 0.16);
    }
    if (mask == 0u) { continue; }
    let tw = 2.0 + 2.5*h.x;
    let a0 = 6.2832*h.y + t*0.03;
    let rad = H*(0.03 + 0.15*sqrt(h.z));
    let sag = select(0.0, H*(0.3 + 0.4*h.x), sags);
    let s0 = 0.25 + 0.5*z.x;
    // Per half: squared distance, position along, depth, height.
    var bA = vec4f(1e9, 0.0, 0.0, 0.0);
    var bB = vec4f(1e9, 0.0, 0.0, 0.0);
    var pm = vec3f(0.0);
    var pv = vec3f(0.0);
    // Only the ends of the chords near the ray, in order: bit j of todo is
    // point j, needed by chord j or chord j - 1.
    var todo = mask | (mask << 1u);
    var last = -2;
    while (todo != 0u) {
      let j = i32(countTrailingZeros(todo));
      todo &= todo - 1u;
      let s = f32(j)/f32(SUN_ROPE_SEGS);
      let x = 2.0*s - 1.0;
      let ax = sunRopeAxis(x, W, H, ph);
      let env = rad*(0.35 + 0.9*(1.0 - x*x));
      let a = tw*s + a0;
      let ds = (s - s0)/0.2;
      let q = ax + vec3f(env*0.5*cos(1.3*a), env*sin(a) + H*0.04*sin(7.0*s + z.y*6.0) - sag*exp(-ds*ds), env*cos(a));
      let v = vec3f(q.x, q.y - 0.5*(q.x*q.x + q.z*q.z), q.z) - rl;
      let m = v - ru*dot(v, ru);
      if (last == j - 1 && ((mask >> u32(j - 1)) & 1u) == 1u) {
        let sg = m - pm;
        let f = clamp(-dot(pm, sg)/max(dot(sg, sg), 1e-14), 0.0, 1.0);
        let w = pm + sg*f;
        let vv = mix(pv, v, f);
        let cand = vec4f(dot(w, w), s - (1.0 - f)/f32(SUN_ROPE_SEGS), dot(vv, ru), q.y);
        if (j <= half) {
          if (cand.x < bA.x) { bA = cand; }
        } else if (cand.x < bB.x) { bB = cand; }
      }
      pm = m;
      pv = v;
      last = j;
    }
    let wide = H*(0.006 + 0.016*z.y*z.y);
    var gt = vec2f(0.0);
    for (var leg = 0; leg < 2; leg++) {
      let b = select(bA, bB, leg == 1);
      let W2 = wide*wide + 0.5*(b.z*pix)*(b.z*pix);
      let x2 = b.x/W2;
      if (x2 > 9.0 || b.z < 0.0 || b.z > far || b.w < -0.002) { continue; }
      let knot = 0.5 + 0.3*sin(b.y*22.0 - t*0.12*(z.z - 0.3) + 6.2832*z.y) + 0.2*sin(b.y*37.0 + t*0.04 + 6.2832*h.y);
      gt[leg] = exp(-x2)*wide/sqrt(W2)*(0.3 + 6.0*knot*knot*sqrt(knot))*smoothstep(-0.002, 0.003, b.w);
    }
    // Both halves meeting at the apex count once.
    let g = mix(gt.x + gt.y, max(gt.x, gt.y), 1.0 - smoothstep(0.01, 0.05, abs(bA.y - bB.y)));
    tau += g*each;
    lum += g*each*(0.6 + 0.9*z.x);
  }
  return vec2f(tau*lift.y, lum/max(tau, 1e-4));
}

// Curtain i (also the long filament, i = 4): a thin wavy sheet with vertical
// striations and arcades open at its foot, marched in 20 steps inside its own
// box (10 at the lowest detail), dithered by j. The sheet fades out well
// inside the box on every side, so the box never shows.
fn sunHedge(o: vec3f, d: vec3f, far: f32, j: f32, t: f32, i: i32) -> f32 {
  let c = SUN_PROM_C[i].xyz;
  let W = SUN_PROM_C[i].w;
  let e = SUN_PROM_E[i].xyz;
  let H = SUN_PROM_E[i].w;
  let sd = cross(c, e);
  // The filament winds gently along its length.
  let bend = select(0.0, 0.06*W, i == 4);
  let sig = 0.006;
  let zm = 0.010 + bend + 0.004 + 4.0*1.45*sig;
  let oc = o - c;
  let rl = vec3f(dot(oc, e), dot(oc, c), dot(oc, sd));
  let ru = vec3f(dot(d, e), dot(d, c), dot(d, sd));
  let rd = select(ru, vec3f(1e-7), abs(ru) < vec3f(1e-7));
  let lo = vec3f(-W, -0.5*(W*W + zm*zm) - 0.002, -zm);
  let hi = vec3f(W, 0.95*H + 0.006, zm);
  let ta = (lo - rl)/rd;
  let tb = (hi - rl)/rd;
  let a = max(max(max(min(ta.x, tb.x), min(ta.y, tb.y)), min(ta.z, tb.z)), 0.0);
  let b = min(min(min(max(ta.x, tb.x), max(ta.y, tb.y)), max(ta.z, tb.z)), far);
  if (b <= a) { return 0.0; }
  let steps = 10 + i32(round(10.0*sunDetail()));
  let st = (b - a)/f32(steps);
  // Seen along the sheet a step crosses several striations: they then melt
  // into their mean (0.15, by Monte Carlo) instead of into dither.
  let fine = 1.0 - smoothstep(0.7, 2.5, st*length(ru*vec3f(210.0, 30.0, 90.0)));
  var tau = 0.0;
  for (var k = 0; k < steps; k++) {
    let tt = a + (f32(k) + j)*st;
    let lp = rl + ru*tt;
    let hgt = length(o + d*tt) - 1.0;
    if (hgt < 0.0) { continue; }
    let x = lp.x;
    let k1 = x/W;
    let w = sunNoise3(vec3f(x*40.0, hgt*34.0 - t*0.03, t*0.03 + f32(i)*7.0)) - 0.5;
    let zc = 0.010*sin(x*34.0) + 0.008*w.z + bend*sin(k1*2.6 + 0.5);
    let z = lp.z - zc;
    // Thickness and opacity drift along the sheet, so a filament seen from
    // above is ragged, not a ribbon.
    let along = sunNoise(vec3f(x*14.0, 2.0 + f32(i)*3.0, t*0.01));
    let sg = sig*(0.55 + 0.9*along);
    let top = H*(0.40 + 0.55*sunNoise(vec3f(x*22.0, 4.0 + f32(i), t*0.015)))*sqrt(max(1.0 - k1*k1*k1*k1, 0.0));
    // Arcades open at the foot.
    let arc = smoothstep(-0.25, 0.25, hgt/H - 0.34*abs(sin(x*46.0 + 2.0*w.x)) + 0.10);
    let y = vec3f(x*210.0 + 5.0*w.x, hgt*30.0 + 3.0*w.y + t*0.15, z*90.0);
    var sv3 = 0.15;
    if (fine > 0.0) {
      let sv = 0.6*sunNoise(y) + 0.4*sunNoise(y*2.3);
      sv3 = mix(0.15, sv*sv*sv, fine);
    }
    tau += sv3*9.0*arc*(1.0 - smoothstep(0.72*top, top, hgt + 0.010*w.y))*exp(-z*z/(sg*sg))*(sig/sg)*(0.4 + 1.2*along)*st;
  }
  // The filament is lower and thinner: mostly translucent, so its threads
  // and gaps show from above.
  return tau*select(120.0, 140.0, i == 4);
}

// Spicules: a carpet of jets 5 to 10 Mm high beyond the limb, five deep
// along the line of sight, 1.2 Mm across. Where 10 Mm spans fewer than
// forty pixels the jets start to melt into their mean, under fourteen into a
// plain rim: thinner, they would only shimmer.
fn sunSpicules(o: vec3f, d: vec3f, pix: f32, t: f32) -> vec3f {
  let tc = -dot(o, d);
  if (tc <= 0.0) { return vec3f(0.0); }
  let p = o + d*tc;
  let h = (length(p) - 1.0)/SUN_MM;
  if (h < 0.0 || h > 15.0) { return vec3f(0.0); }
  let px10 = 10.0*SUN_MM/max(tc*pix, 1e-9);
  let detail = smoothstep(14.0, 40.0, px10);
  var s = 0.0;
  if (detail > 0.0) {
    let n = normalize(p);
    let ta = cross(n, d);
    for (var k = 0; k < 5; k++) {
      let lean = (sunNoise(n*60.0 + f32(k)*5.0) - 0.5)*1.5;
      let n1 = normalize(n + ta*lean*h*SUN_MM + d*(f32(k) - 2.0)*0.02);
      let q = n1/(SUN_MM*1.2);
      let g = sunNoise(q + f32(k)*17.0);
      let life = sunNoise(q*0.23 + vec3f(0.0, t*0.10, f32(k)*3.0));
      let top = 2.0 + 13.0*g*life;
      s += smoothstep(0.46 + 0.02*h, 0.80, g)*(1.0 - smoothstep(0.30*top, top, h));
    }
  }
  // The jets' mean, measured on this noise by Monte Carlo (within 0.03).
  let mean = 1.35*exp(-(h*h)/(4.3*4.3));
  return vec3f(1.15, 0.22, 0.030)*(mix(mean, s, detail)*0.55 + 1.6*exp(-h/1.6));
}

// Corona (Cinema): Baumbach's K+F profile at impact parameter x (solar
// radii), in units of the disc centre once divided by 1e6, compressed to show
// it; in white light it is a million times fainter than the disc. The
// structure rides on it: polar coronal holes that widen with height, fine
// plumes in them and rays elsewhere, all along the field from their
// footpoints, and a helmet streamer over each prominence channel.
fn sunBaumbach(x: f32) -> f32 {
  let r = max(x, 1.0);
  return 0.0532*pow(r, -2.5) + 1.425*pow(r, -7.0) + 2.565*pow(r, -17.0);
}

// Polar coronal hole edge (colatitude from the nearest pole, radians) at
// height r: open field fans out super-radially toward the streamer belt.
fn sunHoleEdge(r: f32) -> f32 {
  return mix(0.55, 1.12, smoothstep(1.0, 2.6, r));
}

// Fraction of a ray's line integral through the corona from s = z (in units
// of the impact parameter, from the closest approach) on, for a density
// falling as r^-4: what lies behind the camera does not shine.
fn sunAhead(z: f32) -> f32 {
  return clamp(0.5 - (z/(1.0 + z*z) + atan(z))/3.14159265, 0.0, 1.0);
}

// Line integral of a Gaussian across a tube, through a ray: p0 is where the
// ray crosses the tube's cross-section, u2 its direction there (unit), w the
// widths across and along, in solar radii. x = the column (in units of the
// ray's crossing speed), y = the exponent at the closest approach.
fn sunTubeAt(p0: vec2f, u2: vec2f, w: vec2f) -> vec2f {
  let iw = 1.0/(w*w);
  let a = dot(u2*u2, iw);
  let pm = dot(p0*u2, iw);
  return vec2f(1.7725*inverseSqrt(a), max(dot(p0*p0, iw) - pm*pm/a, 0.0));
}

// Helmet streamer i: brightness over the background, in Baumbach units, and
// how much of the background its cavity hides. The streamer is a sheet over
// the prominence's channel along the line n0 + k s: a dome up to the cusp at
// qc, then a narrow stalk. Its line integral through the ray is taken across
// the sheet at the ray's closest approach to that line.
fn sunStreamer(o: vec3f, d: vec3f, i: i32) -> vec2f {
  let c = SUN_PROM_C[i];
  let n0 = normalize(c.xyz);
  // The stalk leans toward the equator, where the streamer belt lies.
  let s = normalize(n0*vec3f(1.0, 0.55, 1.0));
  let e = normalize(SUN_PROM_E[i].xyz - s*dot(SUN_PROM_E[i].xyz, s));
  let m = cross(s, e);
  let L = c.w;
  let qc = 1.55 + 1.6*L;
  // Closest approach of the ray o + t d to the line: k along the line.
  let p = o - n0;
  let b = dot(d, s);
  let dd = dot(d, p);
  let ee = dot(s, p);
  let den = max(1.0 - b*b, 0.0025);
  let t = (b*ee - dd)/den;
  let k0 = (ee - b*dd)/den;
  let x2 = n0 + max(k0, 0.0)*s;
  let r = length(x2);
  let v = o + t*d - x2;
  let p0 = vec2f(dot(v, m), dot(v, e));
  let sn = sqrt(den);
  let u2 = vec2f(dot(d, m), dot(d, e))/sn;
  // Width: a pointed dome from the base to the cusp, then the stalk.
  let h = clamp((r - 1.0)/(qc - 1.0), 0.0, 1.0);
  let w0 = vec2f(0.12 + 0.35*L, 1.1*L + 0.05);
  let w1 = vec2f(0.022, 0.5*L + 0.03);
  let w = (mix(w1, w0, sqrt(1.0 - h*h)*pow(1.0 - h, 0.35)) + w1*0.25*(r - 1.0))*r;
  let dome = sunTubeAt(p0, u2, w);
  // Nothing below the base: the line would come out at the antipode. Only
  // in front of the camera: the column's length along the ray softens the
  // cut. Seen end on, a stalk shrinks to a point where the closest
  // approach means nothing: it fades out first.
  let below = min(k0, 0.0)/(w.x + 0.02);
  let see = smoothstep(-1.2, 1.2, t*sn/max(dome.x/1.7725, 0.05*sn))*smoothstep(0.1, 0.3, sn);
  let g = exp(-dome.y - below*below)*see;
  // Along a stalk the path is bounded by the fall of density, not by the
  // width. The gas squeezed into the stalk is denser: flux across conserved.
  let col = dome.x/max(sn, 0.3)*w0.x/w.x;
  // Streamers fall off more slowly than the quiet corona and stand out
  // from it farther out.
  let kb = sunBaumbach(r) + 0.1/(r*r*r);
  // The cavity: a dark hollow around the prominence, low in the dome.
  var hollow = 0.0;
  var depth = 0.0;
  if (h < 1.0 && g > 0.002) {
    let wc = vec2f(0.06 + 0.2*L, 0.8*L + 0.03)*sqrt(1.0 - h*h)*r + 0.005;
    let cav = sunTubeAt(p0, u2, wc);
    hollow = exp(-cav.y - below*below)*see*exp(-pow((h - 0.38)/0.3, 2.0))*smoothstep(0.0, 0.1, h);
    depth = min(cav.x/max(sn, 0.3)/r*3.0, 1.0);
  }
  return vec2f(4.0*kb*col*g*(1.0 - 0.85*hollow), 0.4*hollow*depth);
}

fn sunCorona(o: vec3f, d: vec3f, b: f32, x: f32, pix: f32) -> vec3f {
  if (cinemaLook() < 0.5 || u.jitter_pad.w < 0.5) { return vec3f(0.0); }
  // The ray's closest approach to the centre, or the camera once the Sun is
  // behind it: the nearest gas the ray sees. Both agree side-on.
  let D = length(o);
  let r = select(max(x, 1e-3), D, b > 0.0);
  // The fine structure is read where the ray crosses the plane through the
  // centre facing the camera, o + d D^2/(-b): radial lines there stay radial
  // on screen, however close the camera. Turning away from the Sun, that
  // point runs off along the ray, toward the vanishing point of radial
  // structure, where it stays once the Sun is behind.
  let q = d + o*(max(-b, 0.0)/(D*D));
  let ql = max(length(q), 1e-6);
  let n = q/ql;
  // Colatitude from the nearest pole, and the footpoint's along the field.
  let th = acos(min(abs(n.y), 1.0));
  let edge = sunHoleEdge(r);
  let th0 = select(0.55 + (th - edge)*(1.5708 - 0.55)/(1.5708 - edge), th*0.55/edge, th < edge);
  let ph = atan2(n.z, n.x);
  let f0 = vec3f(sin(th0)*cos(ph), sign(n.y)*cos(th0), sin(th0)*sin(ph));
  // Fine structure fades before it can alias: the pixel's width in radians
  // where it is read.
  let foot = pix/ql;
  let hole = 1.0 - smoothstep(edge - 0.1, edge + 0.12, th);
  let plume = smoothstep(0.45, 0.8, sunNoise(f0*vec3f(48.0, 20.0, 48.0)))*(1.0 - smoothstep(0.01, 0.03, foot));
  let ray = (sunNoise(f0*22.0 + vec3f(0.0, 0.0, r*0.25)) - 0.5)*(1.0 - smoothstep(0.02, 0.07, foot));
  var K = sunBaumbach(r)*mix(1.0, 0.36 + 0.5*plume*exp(-(r - 1.0)/1.6), hole)*(1.0 + 0.45*ray);
  K *= sunAhead(b/r);
  var hollow = 0.0;
  var add = 0.0;
  for (var i = 0; i < 5; i++) {
    let st = sunStreamer(o, d, i);
    add += st.x;
    hollow = max(hollow, st.y);
  }
  K = K*(1.0 - hollow) + add;
  return vec3f(1.0, 0.66, 0.42)*pow(max(K, 0.0)/4.05, 0.62)*0.85*SUN_GAIN_CINEMA;
}

// The pixel's ray direction.
fn sunRay(uv0: vec2f) -> vec3f {
  let res = u.res_time_steps.xy;
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  // Camera coordinates point upward, unlike top-left texture coordinates.
  var uv = (vec2f(uv0.x, 1.0 - uv0.y)*2.0 - 1.0) + u.jitter_pad.xy;
  uv.x *= res.x/res.y;
  return normalize(camRot*normalize(vec3f(uv, -u.camPos_focal.w)));
}

@fragment fn fsSun(inp: FSIn) -> @location(0) vec4f {
  let camPos = u.camPos_focal.xyz;
  let d = sunRay(inp.uv);

  // Closest approach of the ray to the centre, and the pixel's width there:
  // the limb is filtered analytically, also while the camera moves.
  let b = dot(camPos, d);
  let x = length(camPos - b*d);
  let foot = max(-b, 1e-3)*pixAng();
  let cover = select(0.0, clamp((1.0 - x)/foot + 0.5, 0.0, 1.0), b < 0.0);

  var col = vec3f(0.0);
  if (cover > 0.0) {
    let q = max(b*b - dot(camPos, camPos) + 1.0, 0.0);
    let hit = -b - sqrt(q);
    let n = normalize(camPos + d*hit);
    let mu = max(-dot(n, d), 0.0);
    // Pixel footprint on the surface, stretched by the slant.
    col = sunSurface(n, -d, mu, hit*pixAng()/sqrt(max(mu, 0.04)))*cover;
  }
  if (cover < 1.0) {
    let rest = 1.0 - cover;
    let corona = sunCorona(camPos, d, b, x, pixAng());
    // Stars dim behind the corona. In white light the short exposure all
    // but hides them, as on a real frame; in Cinema they stay discreet.
    let stars = select(0.015, 0.35, cinemaLook() > 0.5)*exp(-dot(corona, SKY_LUMA)*0.3);
    col += corona*rest + background(d, u.rot0_sky.w*stars, 1e3, rest, 1.0);
  }
  return vec4f(min(col + skyQuadStars(1.0), vec3f(65504.0)), 1.0);
}

// Everything above the surface that only H-alpha shows (Cinema): coronal
// loops, spicules and prominences, drawn after fsSun in the same pass. The
// blender adds the light and dims what lies behind by the alpha:
// out = src + dst (1 - a). Prominences follow I = I_behind e^-tau +
// S (1 - e^-tau) with one source function S below the disc's brightness: in
// front of the disc they show dark (filaments), over the sky bright, and the
// change across the limb is continuous. Their own pass also keeps their
// registers from slowing the whole surface down.
@fragment fn fsSunAtmosphere(inp: FSIn) -> @location(0) vec4f {
  let camPos = u.camPos_focal.xyz;
  let d = sunRay(inp.uv);
  let b = dot(camPos, d);
  let q = b*b - dot(camPos, camPos) + 1.0;
  let pix = pixAng();
  let t = u.res_time_steps.z;
  // Everything behind the ball is hidden by it.
  let far = select(1e3, -b - sqrt(max(q, 0.0)), q > 0.0 && b < 0.0);
  var col = vec3f(0.0);
  if (u.jitter_pad.z > 0.5) { col = sunLoops(camPos, d, far, t); }
  // Spicules off the disc, with fsSun's antialiased cover of the limb.
  let x = length(camPos - b*d);
  let cover = select(0.0, clamp((1.0 - x)/(max(-b, 1e-3)*pix) + 0.5, 0.0, 1.0), b < 0.0);
  if (cover < 1.0) { col += sunSpicules(camPos, d, pix, t)*(1.0 - cover); }
  // Prominences: each an opacity and a brightness; red-brown where thin,
  // light orange where thick.
  let fp = inp.uv*u.res_time_steps.xy;
  let j = fract(52.9829189*fract(0.06711056*fp.x + 0.00583715*fp.y) + fract(dot(u.jitter_pad.xy, vec2f(97.3, 61.7))));
  var keep = 1.0;
  // Against the sky the stylised corona is bright: the same gas glows harder
  // there so it still reads as a flame, not as a stain.
  let glow = SUN_PROM_S*mix(1.9, 1.0, cover);
  for (var i = 0; i < 2; i++) {
    let r = sunRope(camPos, d, far, pix, t, i);
    let a = 1.0 - exp(-0.95*r.x);
    col = col*(1.0 - a) + glow*sunPromColour(a)*(0.55 + 0.55*r.y)*a;
    keep *= 1.0 - a;
  }
  for (var i = 2; i < 5; i++) {
    let a = 1.0 - exp(-sunHedge(camPos, d, far, j, t, i));
    col = col*(1.0 - a) + glow*sunPromColour(a)*a;
    keep *= 1.0 - a;
  }
  // Opaque, they hide nearly all of the disc behind them, but little of the
  // corona: in H-alpha that glow is a stylisation, thin and spread along the
  // whole ray, mostly not behind them. cover blends the two within the
  // limb's own pixel.
  return vec4f(min(col*SUN_GAIN_CINEMA, vec3f(65504.0)), (1.0 - keep)*mix(0.45, 0.9, cover));
}
