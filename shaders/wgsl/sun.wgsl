// The Sun (docs/roadmap/SOLEIL.md). Appended to scene.wgsl in one module:
// it reuses U, the sky and the star atlas, with its own entry point fsSun.
// No hole here: rays are straight, the Sun sits at the origin and lengths are
// in solar radii. u.flags.z picks the look: Cinema shows the chromosphere in
// instrument colours (H-alpha), Physics the white-light photosphere.

// Scene gains against the hole's exposure (camera.rs: settings.expo x 1.8).
// The disc stays under the bloom threshold (bright.wgsl, 7.4). Above about 3
// the app's AgX shoulder bleaches the orange of the Cinema look.
const SUN_GAIN_CINEMA = 3.0;
const SUN_GAIN_WHITE = 2.2;
// Bands of SKY_BANDS (610, 550 and 460 nm) and the effective temperature.
const SUN_TEFF = 5772.0;
const SUN_T_PENUMBRA = 5400.0;
const SUN_T_UMBRA = 3900.0;

// Active regions: centre and size (solar radii), then the axis from the
// following spot to the leading one and the leading polarity. Latitudes 8 to
// 23 degrees; Joy's law puts the leading spot nearer the equator, Hale's law
// flips the polarity across it. Region 0 lies on the horizon of the arrival
// view (camera.rs: SUN_YAW, SUN_PITCH, SUN_DIST).
const SUN_REGION_C = array<vec4f, 6>(
  vec4f(0.48143, 0.38942, 0.78523, 0.075),
  vec4f(-0.55508, -0.29552, 0.77753, 0.055),
  vec4f(0.96482, 0.21823, 0.14660, 0.085),
  vec4f(-0.97761, -0.19867, 0.06933, 0.070),
  vec4f(-0.14776, 0.14944, 0.97767, 0.045),
  vec4f(0.76127, -0.35227, 0.54440, 0.060)
);
const SUN_REGION_E = array<vec4f, 6>(
  vec4f(0.87597, -0.18299, -0.44631, 1.0),
  vec4f(0.77908, 0.14276, 0.61045, -1.0),
  vec4f(0.17300, -0.10713, -0.97908, 1.0),
  vec4f(0.05060, 0.09784, 0.99391, -1.0),
  vec4f(0.98432, -0.07409, 0.16009, 1.0),
  vec4f(0.62359, 0.16755, -0.76359, -1.0)
);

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

// Spots and plage at surface point n, seen from v (towards the camera) at
// cosine mu with footprint foot. The plage noise only where it shows.
fn sunSpots(n: vec3f, v: vec3f, mu: f32, foot: f32, t: f32, plage: bool) -> SunSpots {
  var o = SunSpots(0.0, 0.0, 1.0, 0.0);
  // The umbra floor lies about 600 km down: seen obliquely it shows shifted
  // towards the disc centre, and the penumbra there thins near the limb.
  let vt = v - n*dot(v, n);
  let wil = vt*(SUN_WILSON/max(mu, 0.15));
  for (var i = 0; i < 6; i++) {
    let c = SUN_REGION_C[i];
    let d0 = (n - c.xyz)/c.w;
    let m = dot(d0, d0);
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

// Horizontal magnetic field at surface point n: the two poles of each region,
// of opposite polarity, over a weak random field. xyz = the field along the
// surface, w = nearness to the regions.
fn sunField(n: vec3f) -> vec4f {
  var b = (sunNoise3(n*21.0) - 0.5)*1.1;
  var near = 0.0;
  for (var i = 0; i < 6; i++) {
    let c = SUN_REGION_C[i];
    let e = SUN_REGION_E[i];
    let d0 = (n - c.xyz)/c.w;
    if (dot(d0, d0) > 64.0) { continue; }
    for (var k = 0; k < 2; k++) {
      let lead = k == 0;
      let d = (n - normalize(c.xyz + e.xyz*c.w*select(-0.9, 0.85, lead)))/c.w;
      let q = dot(d, d) + 0.05;
      b += select(-e.w, e.w, lead)*d/(q*sqrt(q))*0.9;
      near += exp(-q*0.35);
    }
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

// H-alpha chromosphere at point n seen from v at cosine mu, footprint foot,
// as an instrument colour ramp. Long fibrils near the regions, short low
// mottling elsewhere, the network, bright plage, a slow large-scale swell.
fn sunChromosphere(n: vec3f, v: vec3f, mu: f32, foot: f32, t: f32) -> vec3f {
  let sp = sunSpots(n, v, mu, foot, t, true);
  let b = sunField(n);
  let org = clamp(b.w*1.4, 0.0, 1.0);
  let fib = sunFibrils(n, b.xyz, foot, t);
  let mottle = sunFbm(n*130.0 + vec3f(0.0, 0.0, t*0.01), 5, foot*130.0);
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
  return sunRamp(max(h, 0.0));
}

// Surface radiance at point n seen from v at cosine mu, footprint foot.
fn sunSurface(n: vec3f, v: vec3f, mu: f32, foot: f32) -> vec3f {
  let t = u.res_time_steps.z;
  if (cinemaLook() < 0.5) {
    return sunPhotosphere(n, v, mu, foot, t)*3.0*SUN_GAIN_WHITE;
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
fn sunStrandLight(o: vec3f, d: vec3f, hit: vec4f, far: f32, pix: f32, wide: f32, w: f32, flow: f32, seed: f32) -> f32 {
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
  let knots = 1.0 + 0.3*sin(kn) + 0.15*sin(2.7*kn + 1.3*seed);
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
  for (var i = 0; i < 6; i++) {
    let reg = SUN_REGION_C[i];
    let w = reg.w;
    // Bounding sphere of all the region's bundles (tallest 4.9w, tilted 1 rad).
    let top = reg.xyz*(1.0 + 1.6*w) - o;
    let off = top - d*dot(top, d);
    if (dot(off, off) > 34.0*w*w || dot(top, d) < -5.9*w) { continue; }
    let c0 = reg.xyz*(1.0 - 0.5*w);
    let e = SUN_REGION_E[i].xyz;
    let side0 = cross(reg.xyz, e);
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
      for (var k = 0; k < SUN_STRANDS; k++) {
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
        let glow = glowB*(0.25 + 2.2*pow(z.y, 4.0))*life;
        // A leg out of reach gives nothing: only the other is refined.
        let seed = f32(k)*3.1 + f32(bi)*17.0 + f32(i)*41.0;
        var hitA = vec4f(0.0, -1.0, best.y, 1.0);
        var hitB = vec4f(0.0, -1.0, best.w + 1.0, 1.0);
        var EA = 0.0;
        var EB = 0.0;
        if (best.x <= r2) {
          hitA = sunStrandHit(o, d, cs, ax, up, L, best.y, SUN_TH0 - 0.3, SUN_APEX);
          EA = sunStrandLight(o, d, hitA, far, pix, wide, w, t*(h.z + 0.4), seed);
        }
        if (best.z <= r2) {
          hitB = sunStrandHit(o, d, cs, ax, up, L, best.w, SUN_APEX, SUN_TH1 + 0.3);
          EB = sunStrandLight(o, d, hitB, far, pix, wide, w, t*(h.z + 0.4), seed);
        }
        // Near the apex both legs find the same crossing: blend to one.
        let same = 1.0 - smoothstep(0.03, 0.15, abs(hitA.z - hitB.z));
        let E = mix(EA + EB, max(EA, EB), same);
        sum += E*glow*colour;
      }
    }
  }
  return sum;
}

// Corona at impact parameter x (solar radii): Baumbach's K+F profile, in
// units of the disc centre once divided by 1e6. Cinema compresses it to show
// it; in white light it is a million times fainter than the disc.
fn sunCorona(x: f32) -> vec3f {
  let r = max(x, 1.0);
  let K = 0.0532*pow(r, -2.5) + 1.425*pow(r, -7.0) + 2.565*pow(r, -17.0);
  let look = select(0.0, 1.0, cinemaLook() > 0.5);
  return vec3f(1.0, 0.66, 0.42)*pow(K/4.05, 0.62)*0.85*SUN_GAIN_CINEMA*look;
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
    let corona = sunCorona(x);
    // Stars dim behind the corona; in white light the exposure hides them.
    let stars = select(0.06, 0.35, cinemaLook() > 0.5)*exp(-dot(corona, SKY_LUMA)*0.6);
    col += corona*rest + background(d, u.rot0_sky.w*stars, 1e3, rest, 1.0);
  }
  return vec4f(min(col + skyQuadStars(1.0), vec3f(65504.0)), 1.0);
}

// Coronal loops, Cinema only, drawn after fsSun and added to it by the
// blender: optically thin, they add up in front of whatever is behind. Their
// own pass keeps their registers from slowing the whole surface down.
@fragment fn fsSunLoops(inp: FSIn) -> @location(0) vec4f {
  let camPos = u.camPos_focal.xyz;
  let d = sunRay(inp.uv);
  let b = dot(camPos, d);
  let q = b*b - dot(camPos, camPos) + 1.0;
  // Loops behind the ball are hidden by it.
  let far = select(1e3, -b - sqrt(max(q, 0.0)), q > 0.0 && b < 0.0);
  let col = sunLoops(camPos, d, far, u.res_time_steps.z)*SUN_GAIN_CINEMA;
  return vec4f(min(col, vec3f(65504.0)), 0.0);
}
