
struct U {
  res_time_steps: vec4f,
  camPos_focal: vec4f,
  rot0_sky: vec4f,
  rot1_physx: vec4f,
  rot2_physy: vec4f,
  jitter_pad: vec4f,
  beta_pad: vec4f,
  flags: vec4f,
  stars: vec4f, // enabled, diffuse face size, diffuse only, minimum pixel solid angle
  probe: vec4f,
  diskSpin: vec4f, // ISCO radius and the three Page–Thorne roots
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var skyTex: texture_cube<f32>;
@group(0) @binding(2) var skySamp: sampler;
@group(0) @binding(3) var deflTex: texture_2d<f32>;
@group(0) @binding(4) var apsisTex: texture_2d<f32>;
@group(0) @binding(5) var invTex: texture_2d<f32>;
// Point stars (E1): a Milky Way diffuse sky and a cube grid of every catalogue star.
@group(0) @binding(6) var skyDiff: texture_cube<f32>;
@group(0) @binding(7) var starGrid: texture_2d_array<u32>;
// Integer cache textures live in a separate group: fsCacheShade uses only
// the scene uniform from group 0 (auto layouts omit its unused sky/tables).
@group(1) @binding(0) var rcTex0: texture_2d<u32>;
@group(1) @binding(1) var rcTex1: texture_2d<u32>;
@group(1) @binding(2) var rcTex2: texture_2d<u32>;
@group(1) @binding(3) var rcTex3: texture_2d<u32>;
override rcTraversals: i32 = 3;
override kerrCinemaSingle: bool = false;
override schwarzschildOnly: bool = false;
// Enabled only for a lensed Schwarzschild Cinema view with tables and no probe.
override schwarzschildCinemaTable: bool = false;
// The Mino-time plunge test only pays for itself at spins near 1. The Kerr
// Cinema pipeline compiles it out below that (see sceneFor).
override plungeRace: bool = true;
struct CacheOut {
  @location(0) q0: vec4u,
  @location(1) q1: vec4u,
  @location(2) q2: vec4u,
  @location(3) q3: vec4u,
}
var<private> rcTrace: bool = false;
// Lookback in horizon light-crossing units at the sampled disk layer.
var<private> hitDelay: f32 = 0.0;
var<private> segmentStart: f32 = 0.0;
var<private> segmentDuration: f32 = 0.0;
// Light-travel time already spent when a trace starts: nonzero for a ray
// that continues past the wormhole (E6).
var<private> traceElapsed0: f32 = 0.0;
// Set by probeHit when a ray leaves the wormhole's far mouth back into the
// hole's space: it continues at wormX along wormD, its energy scaled by wormK
// against a static observer there, behind transmission wormT, at lookback
// wormTime.
var<private> wormNext: bool = false;
var<private> wormX: vec3f = vec3f(0.0);
var<private> wormD: vec3f = vec3f(0.0, 0.0, 1.0);
var<private> wormK: f32 = 1.0;
var<private> wormT: f32 = 1.0;
var<private> wormTime: f32 = 0.0;
// Cache layers in ray order (see rcRecord). Each holds its first point
// (x, z, delay) and its path weight. Cinema layers also sum their extinction
// weight and their (source, 1, g), weighted by path weight and expected
// visibility; rcLast sums (x, z, delay, 1) of the last layer, also weighted
// by source.
var<private> rcPoint: array<vec3f, 6> = array<vec3f, 6>();
var<private> rcPath: array<f32, 6> = array<f32, 6>();
var<private> rcExt: array<f32, 6> = array<f32, 6>();
var<private> rcSrc: array<vec3f, 6> = array<vec3f, 6>();
var<private> rcLast: vec4f = vec4f(0.0);
var<private> rcCurrent: i32 = -1;
var<private> rcDepth: f32 = 0.0;
// Sign of the recorded kTau: negative for the Kerr Cinema slab.
var<private> rcSign: f32 = 1.0;
var<private> rcCount: i32 = 0;
// Kerr Cinema material noise is prefiltered over rayFoot, the length of ray
// along which the slab holds its density at the sample, projected onto the
// disk plane: one sample per step otherwise aliases the fine noise along a
// grazing ray, which shows as streaks from one pixel to the next. rayAlong is
// the projected length per unit of slab thickness, |ray.xz|/|ray.y|; the ray
// cache stores its mean, weighted by the light of the samples, per pixel.
var<private> rayFoot: f32 = 0.0;
var<private> rayAlong: f32 = 1.0;
var<private> rcAlong: vec2f = vec2f(0.0);
var<private> rcEnd: vec3f = vec3f(1e30);
var<private> rcRing: f32 = 0.0;
struct FSIn { @location(0) uv: vec2f }
var<private> gUvX: f32 = 0.0;
// Escaping sky sample of this pixel: direction, weight (T·gain·look),
// frequency shift and filtering parameters for the baked texture.
var<private> gSkyDir: vec3f = vec3f(0.0, 0.0, 1.0);
var<private> gSkyW: f32 = 0.0;
var<private> gSkyShift: f32 = 1.0;
var<private> gSkyLod: f32 = 0.0;
var<private> gSkyBlur: f32 = 0.0;

const PI = 3.14159265358979;
const RS = 1.0;
const DISK_IN = 3.0;
const DISK_OUT = 9.0;
const MATERIAL_PERIOD = 6.0;
const NT_PEAK = 0.00091671575;
const SCH_MU = 4.0/27.0;
const SQRT_2_3 = 0.816496580927726;
const SQRT_1_3 = 0.5773502691896257;

fn cinemaLook() -> f32 {
  if (kerrCinemaSingle || schwarzschildCinemaTable) { return 1.0; }
  return u.flags.z;
}
fn photonRingLight(strength: f32, T: f32) -> vec3f {
  // The painted ring sits at the end of the ray. Apply six times the
  // accumulated disk optical depth to keep it behind translucent lanes.
  let T3 = T*T*T;
  return vec3f(1.00, 0.68, 0.22) * strength * (T3*T3);
}
fn paintPhotonRing(strength: f32, T: f32) -> vec3f {
  if (rcTrace) {
    rcRing = strength;
    return vec3f(0.0);
  }
  return photonRingLight(strength, T);
}
fn tableOn() -> f32 {
  return select(u.flags.w, 1.0, schwarzschildCinemaTable);
}
fn hash12(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.xyx)*0.1031);
  p3 += dot(p3, p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
const SKY_LUMA = vec3f(0.2126, 0.7152, 0.0722);
const SKY_BANDS = vec3f(23586.5, 26159.6, 31277.8); // hc/(lambda k_B)

// Preserve the rest palette. Shift a thermal spectrum in three representative
// bands (610, 550, 460 nm), then normalize chromaticity before applying g^4.
fn skyChroma(sample: vec4f, g: f32) -> vec3f {
  if (g == 1.0) { return sample.rgb; }
  let Y = dot(sample.rgb, SKY_LUMA);
  if (Y <= 0.0 || g <= 0.0) { return vec3f(0.0); }
  let T = clamp(10000.0*sample.a/Y, 1000.0, 40000.0);
  let x = SKY_BANDS/T;
  // Cancel the common exponential before normalization to avoid overflow on
  // the Wien tail. x.r is the smallest exponent of the three bands.
  let shifted = sample.rgb*(exp(x)-1.0)*exp((x.r-x)/g)/(1.0-exp(-x/g));
  return shifted * (Y/max(dot(shifted, SKY_LUMA), 1e-30));
}

fn fullSky(dir: vec3f, lod: f32, blur: f32) -> vec4f {
  let cat = textureSampleLevel(skyTex, skySamp, dir, lod);
  if (blur > 0.0) {
    let meanC = textureSampleLevel(skyTex, skySamp, dir, min(lod + 2.4, 8.0));
    return mix(cat, meanC, blur);
  }
  return cat;
}
fn observedBackground(dir: vec3f, w: f32, lod: f32, blur: f32, E: f32) -> vec3f {
  // launchPhoton normalizes p.u_obs to 1. Its past-directed p_t is the
  // energy seen by a static emitter at infinity. E <= 0 cannot reach it.
  var g = 1.0;
  if (u.rot2_physy.w > 0.5) { g = select(0.0, 1.0/max(E, 1e-5), E > 0.0); }
  let g2 = g*g;
  gSkyShift = g;
  gSkyDir = dir; gSkyW = w*(g2*g2);
  if (pointStarsOn()) {
    gSkyLod = lod;
    gSkyBlur = blur;
    return vec3f(0.0);
  }
  return skyChroma(fullSky(dir, lod, blur), g)*gSkyW;
}
// The sky is a cubemap: no pole fold or forced polar mip (E2).
fn background(dir: vec3f, gain: f32, rMin: f32, T: f32, E: f32) -> vec3f {
  var lod = 0.0;
  if (rMin < 1.65) { lod = (1.0-smoothstep(1.502, 1.65, rMin))*1.55; }
  var look = 1.0;
  if (cinemaLook() > 0.5) { look = 1.0 - 0.58*(1.0-smoothstep(1.505, 2.05, rMin)); }
  let w = T * gain * look;
  return observedBackground(dir, w, lod, 0.0, E);
}
fn periodicNoise2D(q: vec2f, cells: f32) -> f32 {
  let cell = floor(q);
  var f = fract(q);
  f = f*f*(3.0-2.0*f);
  var rows = vec2f(cell.y, cell.y + 1.0);
  rows -= floor(rows/cells)*cells;
  return mix(mix(hash12(vec2f(cell.x, rows.x)), hash12(vec2f(cell.x + 1.0, rows.x)), f.x),
             mix(hash12(vec2f(cell.x, rows.y)), hash12(vec2f(cell.x + 1.0, rows.y)), f.x), f.y);
}
// Returns (density multiplier, broad sheet envelope).
// Broad octaves (0..3) carry slow brightness waves; fine octaves (4..8) ride
// predominantly on the crests of those sheets when close in Cinema mode.
fn diskNoise(r: f32, xz: vec2f, t: f32, a: f32, octaves: f32, close: f32) -> vec2f {
  let LANE_FLOOR = select(0.14, 0.24, cinemaLook() > 0.5);
  const LANE_CREST = 1.28;
  const LANE_EDGE0 = 0.30;
  const LANE_EDGE1 = 0.70;
  const FILAMENT_MEAN = 1.25;
  const FILAMENT_CONTRAST = 2.40;
  let LANE_MEAN = 0.5*(LANE_FLOOR + LANE_CREST);
  if (octaves <= 0.0) { return vec2f(LANE_MEAN*FILAMENT_MEAN, LANE_MEAN); }
  let Omega = 1.0 / (pow(max(r, 0.2), 1.5)/0.70710678118 + a);
  let phi = atan2(xz.y, xz.x);
  let Kphi = 8.0 / (2.0*PI);
  let radial = log(max(r, 0.2)) * (10.0*Kphi);
  let cycle = fract(t/MATERIAL_PERIOD);
  var n = 0.0;
  var sheetSum = 0.0;
  for (var k=0; k<2; k++) {
    // A phase has zero weight when it wraps; the two triangular weights sum to 1.
    let phase = fract(cycle + f32(k)*0.5);
    let weight = 1.0 - abs(2.0*phase - 1.0);
    if (weight <= 0.0) { continue; }
    var q = vec2f(radial, (phi - Omega*(phase*MATERIAL_PERIOD))*Kphi);
    var cells = 8.0; var lanes = LANE_MEAN;
    var broad = 0.0; var fine = 0.0; var amplitude = 0.5;
    if (close > 0.005) {
      // Close-range Kelvin-Helmholtz domain warp: bends concentric bands into
      // swirling convective plasma sheets (zero cost when camera is far).
      let w1 = periodicNoise2D(q * 2.0 + vec2f(1.7, 3.1), cells * 2.0) - 0.5;
      let w2 = periodicNoise2D(q * 4.0 + vec2f(5.3, 2.4), cells * 4.0) - 0.5;
      q += vec2f(w1 * 0.55 + w2 * 0.28, w2 * 0.72 - w1 * 0.32) * close;
    }
    for (var i=0; i<9; i++) {
      if (f32(i) >= octaves) { break; }
      var v = periodicNoise2D(q, cells);
      let fade = smoothstep(0.0, 1.0, clamp(octaves - f32(i), 0.0, 1.0));
      v = mix(0.5, v, fade);
      if (i == 0) { lanes = mix(LANE_FLOOR, LANE_CREST, smoothstep(LANE_EDGE0, LANE_EDGE1, v)); }
      else if (i < 4) {
        broad += amplitude*(v - 0.5);
        amplitude *= 0.5;
      } else {
        var sampleVal = v - 0.5;
        if (close > 0.005) {
          // Ridged plasma threads mixed with billowy convection on fine octaves.
          let ridged = (1.0 - abs(2.0*v - 1.0)) - 0.5;
          sampleVal = mix(sampleVal, ridged * 1.45, close * 0.72);
        }
        let baseGain = select(1.8, 2.35, i >= 6);
        let gain = mix(baseGain, select(2.35, 3.15, i >= 6), close);
        fine += amplitude*gain*sampleVal;
        amplitude *= 0.5;
      }
      q *= 2.0;
      cells *= 2.0;
    }
    // Broad sheet structure carries slow luminance waves; fine filaments
    // concentrate along the crests while keeping dark absorption lanes structured.
    let sheet = max(lanes * (1.0 + mix(0.85, 1.05, close)*broad), 0.03);
    let crest = smoothstep(0.30, 1.20, sheet);
    let fineWeight = mix(1.0, 0.52 + 1.25*crest, close * 0.88);
    let detail = broad + fine * fineWeight;
    n += weight * lanes * (FILAMENT_MEAN + FILAMENT_CONTRAST*detail);
    sheetSum += weight * sheet;
  }
  return vec2f(max(n, 0.02), max(sheetSum, 0.04));
}
fn bbColor(t: f32) -> vec3f {
  var c = mix(vec3f(0.38, 0.04, 0.008), vec3f(0.92, 0.18, 0.02), smoothstep(0.0, 0.18, t));
  c = mix(c, vec3f(1.00, 0.38, 0.04), smoothstep(0.18, 0.42, t));
  c = mix(c, vec3f(1.00, 0.58, 0.10), smoothstep(0.42, 0.68, t));
  return mix(c, vec3f(1.00, 0.78, 0.28), smoothstep(0.68, 1.0, t));
}
fn rHorizon(astar0: f32) -> f32 {
  let a = clamp(astar0, 0.0, 0.998)*0.5;
  return 0.5 + sqrt(max(0.25 - a*a, 0.0));
}
fn rPhoton(astar0: f32) -> f32 {
  let astar = clamp(astar0, 0.0, 0.998);
  return 1.0 + cos((2.0/3.0)*acos(clamp(-astar, -1.0, 1.0)));
}
fn kerrOn() -> f32 {
  if (kerrCinemaSingle) { return 1.0; }
  if (schwarzschildOnly) { return 0.0; }
  if (u.flags.x > 0.5) { return select(0.0, 1.0, gUvX >= 0.5); }
  return u.jitter_pad.z;
}
fn coneWidth() -> f32 {
  return (2.0 / max(u.camPos_focal.w * max(u.res_time_steps.y, 8.0), 1.0)) * max(length(camWorld()), 1.0);
}
fn pixAng() -> f32 {
  return 2.0 / max(u.camPos_focal.w * max(u.res_time_steps.y, 8.0), 1.0);
}
fn skyFoot(D0: vec3f, rMin: f32) -> f32 {
  let pix = pixAng();
  var foot = pix;
  let rph = rPhoton(u.jitter_pad.w);
  let q = clamp((rMin - rph) / 0.38, 0.0, 1.0);
  foot = max(foot, mix(0.048, pix, q*q));
  return clamp(foot, 0.0, 0.06);
}
fn backgroundFoot(dir: vec3f, gain: f32, rMin: f32, foot: f32, T: f32, E: f32) -> vec3f {
  let pix = pixAng();
  var lod = log2(max(foot / max(pix, 1e-6), 1.0));
  if (rMin < 1.65) { lod = max(lod, (1.0-smoothstep(1.502, 1.65, rMin))*1.55); }
  lod = min(lod, 8.0);
  let blur = smoothstep(0.08, 1.0, clamp(foot / 0.052, 0.0, 1.0));
  var look = 1.0;
  if (cinemaLook() > 0.5) { look = 1.0 - 0.58*(1.0-smoothstep(1.505, 2.05, rMin)); }
  let w = T * gain * look;
  return observedBackground(dir, w, lod, blur, E);
}
// E6: a small self-luminous probe on a circular timelike geodesic.
// u.probe: x on, y orbit radius (Boyer-Lindquist), z inclination, w body radius.
// Kerr keeps it equatorial: only there does a circular orbit stay a circle.
const PROBE_REST = vec4f(0.80, 0.90, 1.00, 0.709); // ~8000 K, see skyChroma
const PROBE_GAIN = 9.0;
fn probeOn() -> bool {
  return !kerrCinemaSingle && !schwarzschildCinemaTable && u.probe.x > 0.5;
}
fn probeInclination() -> f32 {
  return select(u.probe.z, 0.0, kerrOn() > 0.5);
}
fn probeNormal() -> vec3f {
  // Angular velocity direction; -y at zero inclination, like the disk.
  let i = probeInclination();
  return vec3f(0.0, -cos(i), sin(i));
}
fn probeCenter(t: f32) -> vec3f {
  if (wormOn()) { return wormMouth(); }
  let r = u.probe.y;
  let a = select(0.0, u.jitter_pad.w*0.5, kerrOn() > 0.5);
  // Same prograde frequency as the disk (diskG): Omega = sqrt(M)/(r^1.5 + a sqrt(M)).
  let Omega = 1.0 / (pow(r, 1.5)/0.70710678118 + a);
  let ph = Omega*t;
  let i = probeInclination();
  // Kerr-Schild Cartesian radius of an equatorial BL circle is sqrt(r^2+a^2).
  return sqrt(r*r + a*a) * (vec3f(cos(ph), 0.0, 0.0) + vec3f(0.0, sin(i), cos(i))*sin(ph));
}
// Planet (u.probe.x = 2): an ocean world on the probe's orbit, tidally
// locked to the hole and lit by the disk. The lensed disk seen from the
// planet is a wide source around the hole: lighting treats it as a sphere of
// angular radius asin(PLANET_SOURCE/r) centred on the hole, without lensing.
// Atmosphere: scale height and the radius past which it is not traced, in
// planet radii. Far thicker than the Earth's (0.0013) so that it reads.
const PLANET_H = 0.020;
const PLANET_ATMO = 0.18;
const PLANET_GLOW = 0.92;
const PLANET_LIGHT = 21.0;
const PLANET_SOURCE = 5.0; // radius of the lighting disk (Rs)
const PLANET_SUN = vec3f(1.00, 0.90, 0.78);
fn planetOn() -> bool { return u.probe.x > 1.5 && u.probe.x < 2.5; }
fn hash13(p: vec3f) -> f32 {
  var p3 = fract(p*0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y)*p3.z);
}
fn noise3(p: vec3f) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f*f*(3.0 - 2.0*f);
  let a = mix(mix(hash13(i), hash13(i + vec3f(1.0, 0.0, 0.0)), f.x),
              mix(hash13(i + vec3f(0.0, 1.0, 0.0)), hash13(i + vec3f(1.0, 1.0, 0.0)), f.x), f.y);
  let b = mix(mix(hash13(i + vec3f(0.0, 0.0, 1.0)), hash13(i + vec3f(1.0, 0.0, 1.0)), f.x),
              mix(hash13(i + vec3f(0.0, 1.0, 1.0)), hash13(i + vec3f(1.0, 1.0, 1.0)), f.x), f.y);
  return mix(a, b, f.z);
}
// Fractal noise with a fractional octave count, faded like diskNoise.
fn planetFbm(p: vec3f, octaves: f32) -> f32 {
  var sum = 0.0;
  var amp = 0.5;
  var q = p;
  for (var i = 0; i < 7; i++) {
    if (f32(i) >= octaves) { break; }
    let fade = clamp(octaves - f32(i), 0.0, 1.0);
    sum += amp*mix(0.5, noise3(q), fade);
    q = q*2.03 + vec3f(1.7, 9.2, 4.1);
    amp *= 0.5;
  }
  return sum + amp;
}
// Swirling cloud field in planet-locked coordinates (q = toHole, up, side),
// animated slowly by zonal Coriolis winds so cloud decks evolve over time.
fn planetCloudDensity(q: vec3f, octaves: f32, time: f32) -> f32 {
  let drift = time * 0.0045;
  let lat = q.y;
  let zonal = vec3f(q.x, q.y, q.z) + vec3f(-q.z, 0.0, q.x) * (drift * (0.45 + 0.55 * (1.0 - lat * lat)));
  let wOct = min(octaves, 3.0);
  let w1 = planetFbm(zonal * 2.1 + vec3f(3.1, 0.4, 7.7), wOct) - 0.5;
  let w2 = planetFbm(zonal * 3.8 + vec3f(8.4, -2.1, 1.9) + vec3f(w1 * 1.4, 0.0, -w1 * 1.4), min(octaves, 3.5)) - 0.5;
  // Cyclonic Coriolis shear bands + wispy high-altitude filaments.
  let bands = 0.5 + 0.5 * sin(lat * 10.5 + w1 * 6.5 + w2 * 2.4);
  let p = zonal * 3.2 + vec3f(w1 * 2.4 + w2 * 0.85, w1 * 0.9 - w2 * 0.6, -w1 * 2.1 + w2 * 1.1);
  let macroC = planetFbm(p, octaves);
  let wisps = planetFbm(p * 2.4 + vec3f(13.2, -5.7, 4.3), max(octaves - 1.0, 1.0));
  let density = macroC * (0.76 + 0.34 * bands) + (wisps - 0.5) * 0.22;
  return smoothstep(0.46, 0.72, density);
}
// Ocean swell height field in planet-locked coordinates: long Miller-style
// tidal wave trains aligned toward Gargantua plus finer wind chop.
fn planetWaveHeight(q: vec3f, time: f32, detail: f32) -> f32 {
  let swell = sin(q.x * 46.0 - time * 0.55 + sin(q.z * 14.0 + q.y * 11.0) * 1.35) * 0.55;
  let crossW = sin((q.x * 29.0 + q.z * 23.0) - time * 0.42) * 0.28;
  let chop = (noise3(q * 34.0 + vec3f(-time * 0.12, 0.0, time * 0.08)) - 0.5) * 0.65;
  let micro = (noise3(q * 78.0 + vec3f(time * 0.18, 4.2, -time * 0.14)) - 0.5) * 0.38;
  return (swell + crossW + chop + micro * detail) * detail;
}
// Twilight: the atmosphere stays lit past the geometric terminator.
fn atmoLit(x: f32, s: f32) -> f32 {
  return smoothstep(-s - 0.22, s + 0.30, x);
}
// Irradiance from a spherical source of angular radius asin(s) at cos(angle) x.
fn sphereLight(x: f32, s: f32) -> f32 {
  if (x >= s) { return x; }
  if (x <= -s) { return 0.0; }
  return (x + s)*(x + s)/(4.0*s);
}
struct PlanetFrame { toHole: vec3f, up: vec3f, side: vec3f, light: vec3f, size: f32 }
fn planetFrame(c: vec3f) -> PlanetFrame {
  var f: PlanetFrame;
  let r = length(c);
  f.toHole = -c/max(r, 1e-6);
  f.up = -probeNormal();
  f.side = normalize(cross(f.up, f.toHole));
  // The inner disk carries most of the light.
  f.size = PLANET_SOURCE*inverseSqrt(r*r + PLANET_SOURCE*PLANET_SOURCE);
  f.light = PLANET_SUN*PLANET_LIGHT*(144.0/max(r*r, 1.0));
  return f;
}
// Rest-frame radiance towards V of the surface with outward normal n.
fn planetSurface(n: vec3f, V: vec3f, f: PlanetFrame, octaves: f32, time: f32) -> vec3f {
  // Locked texture coordinates: features keep their place under the hole.
  let q = vec3f(dot(n, f.toHole), dot(n, f.up), dot(n, f.side));
  let x = dot(n, f.toHole);
  let mu = max(dot(n, V), 0.0);
  let E = sphereLight(x, f.size);

  // Tangent basis in planet-locked frame for wave normals & cloud shadows.
  let upRef = select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(q.y) > 0.92);
  let t1 = normalize(cross(upRef, q));
  let t2 = cross(q, t1);

  // Multi-layer animated clouds + directional offset for 3D self-shadowing
  // and cast shadows on the ocean surface below.
  let cloud = planetCloudDensity(q, octaves, time);
  let lightTan = vec3f(1.0, 0.0, 0.0) - q * q.x;
  let ltLen = length(lightTan);
  let lDir = select(vec3f(0.0), lightTan / ltLen, ltLen > 1e-4);
  let cloudSun = planetCloudDensity(normalize(q + lDir * 0.022), min(octaves, 4.5), time);
  let cloudShadowRaw = planetCloudDensity(normalize(q + lDir * 0.048), min(octaves, 4.0), time);
  let oceanShadow = 1.0 - 0.72 * cloudShadowRaw * smoothstep(-f.size, f.size + 0.15, x);

  // Deep cobalt abyss -> luminous cerulean/turquoise shallows + subtle swell foam.
  let shallow = planetFbm(q * 4.6 + vec3f(11.0, 2.0, 5.0), min(octaves, 5.0));
  let reef = smoothstep(0.46, 0.78, shallow);
  let detail = smoothstep(1.5, 5.0, octaves);
  let eps = 0.008;
  let w0 = planetWaveHeight(q, time, detail);
  let wx = planetWaveHeight(normalize(q + t1 * eps), time, detail);
  let wy = planetWaveHeight(normalize(q + t2 * eps), time, detail);
  let grad1 = (wx - w0) / eps;
  let grad2 = (wy - w0) / eps;
  // Convert perturbed wave normal back to world space.
  let bumpAmp = 0.0028 * detail * (1.0 - 0.85 * cloud);
  let nQ = normalize(q - (t1 * grad1 + t2 * grad2) * bumpAmp);
  let nWave = normalize(nQ.x * f.toHole + nQ.y * f.up + nQ.z * f.side);
  let foam = smoothstep(0.68, 1.15, w0) * (0.28 + 0.45 * reef) * detail;

  let deepOcean = vec3f(0.008, 0.044, 0.125);
  let midOcean = vec3f(0.022, 0.135, 0.260);
  let shallowOcean = vec3f(0.055, 0.285, 0.360);
  var oceanAlbedo = mix(deepOcean, midOcean, smoothstep(0.32, 0.65, shallow));
  oceanAlbedo = mix(oceanAlbedo, shallowOcean, reef * 0.68);
  oceanAlbedo = mix(oceanAlbedo, vec3f(0.76, 0.88, 0.96), foam * 0.55);

  // Subtle golden sunset tint only right on the terminator; keep day ocean vivid blue.
  let termWarm = (1.0 - smoothstep(-f.size * 0.6, f.size + 0.18, x)) * smoothstep(-f.size - 0.12, f.size * 0.25, x);
  let sunTint = mix(vec3f(1.00, 0.99, 0.98), vec3f(1.00, 0.72, 0.44), termWarm * 0.62);

  // Ocean diffuse + vivid azure Fresnel sky reflection + dual-lobe golden disk glitter.
  let oceanDiff = oceanAlbedo * (E * oceanShadow) * mix(vec3f(1.0), sunTint, 0.45);
  let muW = max(dot(nWave, V), 0.0);
  let fres = 0.02 + 0.98 * pow(1.0 - muW, 4.5);
  let hv = f.toHole + V;
  let hLen = length(hv);
  let h = select(nWave, hv / hLen, hLen > 1e-4);
  let ndh = max(dot(nWave, h), 0.0);
  let wideGlint = pow(ndh, 24.0) * 0.45;
  let sharpGlint = pow(ndh, 150.0) * 2.15;
  let glintVis = (1.0 - cloud) * (0.25 + 0.75 * oceanShadow) * smoothstep(-f.size - 0.04, 0.18, x) * smoothstep(0.02, 0.20, hLen);
  let diskGlintColor = mix(vec3f(1.00, 0.84, 0.52), vec3f(1.00, 0.64, 0.24), termWarm * 0.65);
  let oceanSpec = diskGlintColor * (wideGlint + sharpGlint) * (0.26 + 2.4 * fres) * glintVis;
  // Sky reflection on open water: vivid cobalt-azure in day & twilight so grazing
  // water stays oceanic blue rather than muddy grey.
  let skyRefl = mix(vec3f(0.03, 0.12, 0.34), vec3f(0.14, 0.48, 1.00), smoothstep(-0.22, 0.45, x))
    * fres * (0.26 + 0.58 * atmoLit(x, f.size)) * (1.0 - cloud);

  // Cloud shading: crisp bright tops, cool blue-slate shadowed undersides, warm twilight rim.
  let selfShade = clamp(0.66 + 0.72 * (cloud - cloudSun), 0.32, 1.22);
  let cloudLit = mix(vec3f(0.22, 0.34, 0.58), vec3f(0.98, 0.96, 0.94) * sunTint, smoothstep(0.32, 1.02, selfShade));
  let forward = pow(max(dot(-V, f.toHole), 0.0), 4.0);
  let silverLining = vec3f(1.00, 0.76, 0.42) * forward * smoothstep(0.15, 0.55, cloud) * (1.0 - 0.55 * cloud) * atmoLit(x, f.size) * 0.55;
  let cloudRad = cloudLit * (E * 0.96 + 0.022 * atmoLit(x, f.size)) + silverLining;

  var L = mix(oceanDiff + oceanSpec + skyRefl, cloudRad, cloud);
  // Subtle deep-cobalt twilight/night scatter from the upper atmosphere.
  let nightAmb = mix(vec3f(0.010, 0.030, 0.078), vec3f(0.045, 0.072, 0.140), cloud);
  L += nightAmb * (0.18 + 0.38 * atmoLit(x, f.size));
  // Aerial perspective: blend grazing surface smoothly into vivid azure Rayleigh haze.
  let limbFade = pow(1.0 - mu, 3.0);
  let aerialTint = mix(vec3f(0.12, 0.48, 1.00), vec3f(0.38, 0.58, 0.96), termWarm * 0.45);
  L = mix(L, L * 0.62 + aerialTint * (0.16 * atmoLit(x, f.size)), limbFade * 0.58);
  return L * f.light;
}
// Light scattered by an atmosphere column G, in units of the column grazing
// the whole limb; nb is the surface normal under the column, V points towards
// the camera. Keeps upper Rayleigh scattering electric azure-blue while adding
// a golden sunset rim in the lower twilight layer without muddying to grey.
fn planetGlow(G: f32, nb: vec3f, V: vec3f, f: PlanetFrame) -> vec3f {
  let x = dot(nb, f.toHole);
  let lit = atmoLit(x, f.size);
  let gSoft = 1.0 - exp(-G * 1.35);
  let termBand = (1.0 - smoothstep(-f.size * 0.4, f.size + 0.18, x)) * smoothstep(-f.size - 0.18, f.size * 0.25, x);
  let cosTheta = max(dot(-V, f.toHole), 0.0);
  let mie = pow(cosTheta, 6.0);
  // Pure vivid sapphire-azure Rayleigh scattering + separate golden sunset rim.
  let rayleighCol = vec3f(0.11, 0.47, 1.00) * (0.95 - 0.35 * termBand);
  let sunsetRim = vec3f(1.00, 0.52, 0.16) * (termBand * (0.42 + 0.38 * mie) * smoothstep(0.08, 0.65, gSoft));
  return (rayleighCol + sunsetRim) * (gSoft * lit * PLANET_GLOW) * f.light;
}
fn planetOctaves(dist: f32, R: f32) -> f32 {
  let pixels = R/max(dist*pixAng(), 1e-6);
  return clamp(log2(max(pixels, 1.0)) - 1.0, 1.0, 7.0);
}
// E6: an Ellis wormhole, ds^2 = -dt^2 + dl^2 + (b^2 + l^2) dOmega^2, b the
// throat radius. Its far mouth rests in the hole's space at wormMouth(); the
// chart holds out to areal radius WORM_MOUTH*b there (l < 0) and spans the
// whole other universe (l > 0), which has no hole and is taken as escaped
// past WORM_ESCAPE*b. u.probe: x = 3 camera in the hole's space, 4 or 5
// camera in the chart on the l > 0 or l < 0 side (camPos = r n, the areal
// radius times the direction of the camera from the throat); y mouth
// distance; z mouth azimuth (WORM_ELEV above the disk plane); w throat radius.
// Chart vectors split into the part along +l, written along n as in the
// other universe, and the tangent part. The far side places the direction n
// at wormMouth() + r*wormFlip(n): the reflection through the plane normal to
// the axis keeps the map from the other universe to this one proper, and
// keeps a ray along the axis going straight on.
const WORM_MOUTH = 6.0;
const WORM_ESCAPE = 40.0;
const WORM_ELEV = 0.12;
fn wormOn() -> bool { return u.probe.x > 2.5; }
fn wormChart() -> bool { return u.probe.x > 3.5; }
fn wormThroat() -> f32 { return u.probe.w; }
fn wormAxis() -> vec3f { return vec3f(sin(u.probe.z)*cos(WORM_ELEV), sin(WORM_ELEV), cos(u.probe.z)*cos(WORM_ELEV)); }
fn wormMouth() -> vec3f { return u.probe.y*wormAxis(); }
fn wormFlip(v: vec3f) -> vec3f { let A = wormAxis(); return v - 2.0*dot(v, A)*A; }
// Camera position in the hole's space, for footprints and fades: a camera
// in the chart stands for its image past the far mouth, mouth + r S n.
fn camWorld() -> vec3f {
  let c = u.camPos_focal.xyz;
  if (!wormChart()) { return c; }
  let r = length(c);
  return wormMouth() + r*wormFlip(c/max(r, 1e-6));
}
fn probeRadius() -> f32 { return select(u.probe.w, u.probe.w*WORM_MOUTH, wormOn()); }
struct EllisOut { home: bool, ok: bool, pos: vec3f, dir: vec3f, path: f32 }
// Derivatives of (l, dl/dlambda, phi) along an affinely parametrized null
// geodesic in its plane, unit energy and angular momentum L.
fn ellisRate(s: vec3f, L: f32, b2: f32) -> vec3f {
  let r2 = b2 + s.x*s.x;
  return vec3f(s.y, L*L*s.x/(r2*r2), L/r2);
}
// Null geodesic from chart radius l0 in direction n0, along the unit chart
// vector w. It ends in the other universe (home: dir there, at infinity) or
// back in the hole's space on the mouth sphere (pos and dir there); path is
// its length. ok is false for a ray still winding at the throat.
fn ellisTrace(l0: f32, n0: vec3f, w: vec3f) -> EllisOut {
  let b = wormThroat();
  let b2 = b*b;
  let wl = dot(w, n0);
  let wt = w - wl*n0;
  let st = length(wt);
  var e2 = wt/max(st, 1e-12);
  if (st < 1e-6) { e2 = normalize(cross(n0, select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(n0.y) > 0.9))); }
  let L = sqrt(b2 + l0*l0)*st;
  let lMouth = b*sqrt(WORM_MOUTH*WORM_MOUTH - 1.0);
  let lEscape = max(WORM_ESCAPE*b, 2.0*abs(l0));
  var s = vec3f(l0, wl, 0.0);
  var out: EllisOut;
  out.home = false; out.ok = false; out.pos = vec3f(0.0); out.dir = vec3f(0.0, 0.0, 1.0); out.path = 0.0;
  for (var i = 0; i < 480; i++) {
    if (s.y > 0.0 && s.x > lEscape) { out.home = true; out.ok = true; break; }
    if (s.y < 0.0 && s.x <= -lMouth) { out.ok = true; break; }
    var h = 0.08*sqrt(b2 + s.x*s.x);
    // Land the outgoing ray on the mouth sphere.
    if (s.y < 0.0) { h = min(h, (s.x + lMouth)/(-s.y) + 1e-4*b); }
    let k1 = ellisRate(s, L, b2);
    let k2 = ellisRate(s + 0.5*h*k1, L, b2);
    let k3 = ellisRate(s + 0.5*h*k2, L, b2);
    let k4 = ellisRate(s + h*k3, L, b2);
    s += (h/6.0)*(k1 + 2.0*k2 + 2.0*k3 + k4);
    out.path += h;
  }
  let r = sqrt(b2 + s.x*s.x);
  let m = cos(s.z)*n0 + sin(s.z)*e2;
  let ePhi = -sin(s.z)*n0 + cos(s.z)*e2;
  // Back onto the null cone.
  let pl = select(-1.0, 1.0, s.y >= 0.0)*sqrt(max(1.0 - L*L/(r*r), 0.0));
  if (out.home) {
    out.dir = normalize(pl*m + (L/r)*ePhi);
  } else {
    out.pos = wormMouth() + r*wormFlip(m);
    out.dir = normalize(wormFlip(-pl*m + (L/r)*ePhi));
  }
  return out;
}
// Ray from a camera in the chart (u.probe.x = 4 or 5).
fn ellisChart(c: vec3f, w: vec3f) -> EllisOut {
  let b = wormThroat();
  let side = select(1.0, -1.0, u.probe.x > 4.5);
  return ellisTrace(side*sqrt(max(dot(c, c) - b*b, 0.0)), normalize(c), w);
}
// The other universe: the same catalogue turned a third of a turn about
// (1, 1, 1), so that its Milky Way crosses the sky elsewhere. E is the
// photon energy against a static observer there.
fn homeSky(dir: vec3f, T: f32, E: f32) -> vec3f {
  return observedBackground(dir.yzx, T*u.rot0_sky.w, 0.0, 0.0, E);
}
fn launchAlong(d: vec3f, x: vec3f) -> vec4f {
  return launchPhoton(d, mat3x3f(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0)), x, vec3f(0.0));
}
// A ray entering the mouth sphere at p along the unit direction d, with
// energy E against the camera: through to the other universe, or back out.
fn wormEnter(col: vec3f, T: f32, p: vec3f, d: vec3f, E: f32, lookback: f32) -> vec4f {
  // Energy seen by a static observer at the mouth; the chart is static, so
  // it holds through the wormhole.
  let eps = E/max(launchAlong(d, p).w, 1e-6);
  let P = wormMouth();
  let R = length(p - P);
  let m = wormFlip((p - P)/max(R, 1e-6));
  let Sv = wormFlip(d);
  let b = wormThroat();
  let e = ellisTrace(-sqrt(max(R*R - b*b, 0.0)), m, Sv - 2.0*dot(Sv, m)*m);
  if (!e.ok) { return vec4f(col, 0.0); }
  if (e.home) { return vec4f(col + homeSky(e.dir, T, eps), 0.0); }
  wormNext = true;
  wormX = e.pos; wormD = e.dir; wormK = eps; wormT = T;
  wormTime = lookback + e.path;
  return vec4f(col, 0.0);
}

// Opaque sphere crossed by the segment a -> b, whose light-travel delays span
// segmentStart .. segmentStart+segmentDuration (E4). The body is placed at its
// retarded time. hit is the entry parameter on the segment (2 on a miss), c
// the centre then; s is the closest approach (unclamped), cs the centre there.
struct ProbeSeg { c: vec3f, hit: f32, cs: vec3f, s: f32, near: bool }
fn segmentTime(s: f32) -> f32 {
  return u.res_time_steps.z - (segmentStart + s*segmentDuration);
}
fn probeLocate(a: vec3f, b: vec3f) -> ProbeSeg {
  var out: ProbeSeg;
  out.hit = 2.0;
  out.near = false;
  let R = probeRadius();
  let Rout = select(R, R*(1.0 + PLANET_ATMO), planetOn());
  let d = b - a;
  let len2 = max(dot(d, d), 1e-12);
  var c = probeCenter(segmentTime(0.5));
  let s0 = clamp(dot(c - a, d)/len2, 0.0, 1.0);
  // The orbital speed stays below c: reject segments farther than R + c*duration.
  if (length(a + s0*d - c) > Rout + abs(segmentDuration) + 1e-3) { return out; }
  var s = s0;
  for (var k = 0; k < 3; k++) {
    c = probeCenter(segmentTime(s));
    s = dot(c - a, d)/len2;
    if (k < 2) { s = clamp(s, 0.0, 1.0); }
  }
  out.cs = c;
  out.s = s;
  out.near = true;
  // Intersect, then move the sphere to the retarded time of the entry point.
  var sHit = -1.0;
  for (var k = 0; k < 3; k++) {
    let oc = a - c;
    let B = dot(oc, d);
    let disc = B*B - len2*(dot(oc, oc) - R*R);
    if (disc < 0.0) { return out; }
    sHit = (-B - sqrt(disc))/len2;
    if (k < 2) { c = probeCenter(segmentTime(clamp(sHit, 0.0, 1.0))); }
  }
  if (sHit >= 0.0 && sHit <= 1.0) { out.hit = sHit; out.c = c; }
  return out;
}
// Entry parameter of the body on this segment, 2 on a miss: the disk is
// shaded only in front of it.
fn probeEntry(a: vec3f, b: vec3f) -> f32 {
  if (!probeOn() || rcTrace) { return 2.0; }
  return probeLocate(a, b).hit;
}
// Ln is the photon angular momentum along the orbit normal (Lz when
// equatorial), so diskG gives the emitter redshift. The probe emits; the
// planet reflects the disk, and its atmosphere glows at grazing incidence.
fn probeHit(col: vec3f, T: f32, a: vec3f, b: vec3f, E: f32, Ln: f32, time: f32, doppler: f32) -> vec4f {
  if (!probeOn() || rcTrace || T <= 0.0) { return vec4f(col, T); }
  let seg = probeLocate(a, b);
  if (!seg.near) { return vec4f(col, T); }
  let d = b - a;
  if (wormOn()) {
    if (seg.hit > 1.0) { return vec4f(col, T); }
    return wormEnter(col, T, a + seg.hit*d, normalize(d), E, segmentStart + seg.hit*segmentDuration);
  }
  let R = u.probe.w;
  let len2 = max(dot(d, d), 1e-12);
  let V = -normalize(d);
  let g = diskG(u.probe.y, E, Ln, doppler);
  let g2 = g*g;
  if (seg.hit > 1.0) {
    // Rays past the limb: the column along this segment, with the density
    // exp(-(r-R)/H) ~ exp(-(r^2-R^2)/(2RH)), Gaussian along the chord. The
    // segments of a ray add up; a ray that goes on to hit takes its whole
    // column there.
    // The intersection test moves the sphere to the entry time, so a ray
    // can pass inside R at its closest approach and still miss: it grazes.
    let pc = a + seg.s*d - seg.cs;
    let bRaw = length(pc);
    let inside = seg.s >= 0.0 && seg.s <= 1.0;
    let bImpact = max(bRaw, R);
    if (planetOn() && (bRaw >= R || inside) && bImpact < R*(1.0 + PLANET_ATMO)) {
      let sigma = R*sqrt(PLANET_H);
      let len = sqrt(len2);
      let edgeFade = 1.0 - smoothstep(R*(1.0 + PLANET_ATMO*0.65), R*(1.0 + PLANET_ATMO), bImpact);
      let G = 0.5*exp(-(bImpact*bImpact - R*R)/(2.0*sigma*sigma))
        *(gaussianIntegral((1.0 - seg.s)*len/sigma) - gaussianIntegral(-seg.s*len/sigma)) * edgeFade;
      let rest = planetGlow(G, pc/max(bRaw, 1e-6), V, planetFrame(seg.cs));
      return vec4f(col + T*skyChroma(vec4f(rest, dot(rest, SKY_LUMA)*0.5), g)*(g2*g2), T);
    }
    return vec4f(col, T);
  }
  let p = a + seg.hit*d;
  let n = (p - seg.c)/R;
  if (planetOn()) {
    let frame = planetFrame(seg.c);
    // Column from the surface outwards, H/mu, capped at the grazing half column.
    let G = min(0.5, sqrt(PLANET_H)/(2.5066283*max(dot(n, V), 1e-3)));
    let rest = planetSurface(n, V, frame, planetOctaves(distance(p, camWorld()), R), time) + planetGlow(G, n, V, frame);
    return vec4f(col + T*skyChroma(vec4f(rest, dot(rest, SKY_LUMA)*0.5), g)*(g2*g2), 0.0);
  }
  let mu = clamp(dot(n, V), 0.0, 1.0);
  let I = skyChroma(PROBE_REST, g) * (g2*g2) * PROBE_GAIN * (0.35 + 0.65*mu);
  return vec4f(col + T*I, 0.0);
}
fn diskIn() -> f32 {
  if (kerrOn() > 0.5) { return u.diskSpin.x; }
  return 3.0;
}
fn diskR(p: vec3f) -> f32 {
  if (kerrOn() < 0.5) { return length(p.xz); }
  let a = u.jitter_pad.w * 0.5;
  let a2 = a*a;
  let R2 = dot(p,p);
  let r2 = 0.5*(R2 - a2 + sqrt(max((R2-a2)*(R2-a2) + 4.0*a2*p.y*p.y, 0.0)));
  return sqrt(max(r2, 1e-8));
}
fn ptLogTerm(x: f32, x0: f32, astar: f32, xi: f32, xj: f32, xk: f32) -> f32 {
  if (abs(xi) < 1e-8) { return 0.0; }
  let den = xi * (xi - xj) * (xi - xk);
  if (abs(den) < 1e-10) { return 0.0; }
  let num = (x - xi) / (x0 - xi);
  if (num <= 0.0) { return 0.0; }
  return 3.0 * (xi - astar) * (xi - astar) / den * log(num);
}
fn ntFlux(R: f32, rIn: f32) -> f32 {
  if (R <= rIn) { return 0.0; }
  var astar = 0.0;
  if (kerrOn() > 0.5) { astar = u.jitter_pad.w; }
  if (astar == 0.0) {
    let sR = sqrt(R);
    let s3 = 1.73205080757;
    let s32 = 1.22474487139;
    let Q = sR - s3 + 0.5*s32*log((sR+s32)/(max(sR-s32,1e-5))*(s3-s32)/(s3+s32));
    return max(Q / ((R - 1.5)*R*R*sqrt(R)), 0.0);
  }
  let x = sqrt(R / 0.5); let x0 = sqrt(rIn / 0.5);
  let x1 = u.diskSpin.y;
  let x2 = u.diskSpin.z;
  let x3 = u.diskSpin.w;
  let brace = x - x0 - 1.5 * astar * log(x / x0)
    - ptLogTerm(x, x0, astar, x1, x2, x3)
    - ptLogTerm(x, x0, astar, x2, x1, x3)
    - ptLogTerm(x, x0, astar, x3, x1, x2);
  // Surface flux from Page–Thorne (15n), normalized to F ~ R^-3 for Rs=1.
  return max(8.0 * brace / (x*x*x*x * (x*x*x - 3.0*x + 2.0*astar)), 0.0);
}
// Ratio of observed to emitted frequency, with the direct path's arithmetic.
fn diskG(R: f32, E: f32, Lz: f32, doppler: f32) -> f32 {
  var g = 1.0;
  if (doppler > 0.5) {
    var a = 0.0;
    if (kerrOn() > 0.5) { a = u.jitter_pad.w*0.5; }
    let sqrtM = 0.70710678118;
    let Omega = 1.0 / (pow(max(R, 0.2), 1.5)/sqrtM + a);
    var ut = inverseSqrt(max(1.0 - 1.5/R, 1e-4));
    if (a > 1e-6) {
      let r32 = pow(max(R, 0.2), 1.5);
      ut = (r32 + a*sqrtM) / sqrt(max(R*R*R - 1.5*R*R + 2.0*a*sqrtM*r32, 1e-6));
    }
    g = 1.0 / max(ut*(E - Omega*Lz), 1e-4);
    g = clamp(g, 0.18, 2.15);
  }
  return g;
}
fn diskEnvelope(R: f32, din: f32) -> f32 {
  let body = smoothstep(din, din+0.06, R)
    * pow(1.0-smoothstep(DISK_OUT*0.52, DISK_OUT, R), 1.35);
  if (cinemaLook() < 0.5) { return body; }
  let rim = smoothstep(0.0, 0.15*DISK_OUT, DISK_OUT-R);
  let inner = 1.0 + 0.20*(1.0-smoothstep(din, din+1.5, R));
  return body * rim * inner;
}
fn cinemaDiskColor(R: f32, din: f32, temp: f32, g: f32) -> vec3f {
  const LUMA = vec3f(0.2126, 0.7152, 0.0722);
  let t = clamp((R-din)/(DISK_OUT-din), 0.0, 1.0);
  let gold = vec3f(1.00, 0.93, 0.80);
  let amber = vec3f(1.00, 0.72, 0.40);
  let orange = vec3f(0.85, 0.45, 0.18);
  let ramp = mix(mix(gold, amber, smoothstep(0.0, 0.5, t)), orange, smoothstep(0.5, 1.0, t));
  let restScale = mix(0.82, 1.18, (1.0-0.7)/1.3);
  let rest = bbColor(clamp(temp*restScale, 0.0, 1.0));
  let tinted = rest*ramp;
  var c = tinted*(dot(rest,LUMA)/dot(tinted,LUMA));
  if (g != 1.0) {
    // Preserve the legacy temperature shift as a channel gain on the tinted emission.
    let shift = mix(0.82, 1.18, clamp((g-0.7)/1.3, 0.0, 1.0));
    c *= bbColor(clamp(temp*shift, 0.0, 1.0))/rest;
  }
  if (g > 1.08) { c = mix(c, vec3f(1.00, 0.86, 0.42), smoothstep(1.08, 2.0, g)*0.35); }
  if (g < 0.90) { c = mix(c, vec3f(0.32, 0.04, 0.008), (1.0-smoothstep(0.24, 0.90, g))*0.90); }
  return c;
}
// Emission at a point for a cached Doppler/gravitational factor.
fn diskAtG(pos: vec3f, g: f32, time: f32) -> vec4f {
  let din = diskIn();
  let R = diskR(pos);
  if (R < din || R > DISK_OUT) { return vec4f(0.0); }
  let env = diskEnvelope(R, din);
  if (env < 0.001) { return vec4f(0.0); }
  // coneWidth already includes camera distance: recover its angular aperture,
  // then project at this point and convert to the base log-radius frequency.
  let camW = camWorld();
  let distEq = length(vec3f(pos.x, 0.0, pos.z) - camW);
  let close = select(0.0, 1.0 - smoothstep(3.5, 13.5, distEq), cinemaLook() > 0.5);
  // Keep grazing prefilter at distance, but relax it up close so close-range
  // Interstellar filaments remain crisp in Kerr Cinema as well as Schwarzschild.
  let effRayFoot = rayFoot * mix(1.0, 0.004, smoothstep(0.05, 0.65, close));
  let footprint = max(coneWidth()*length(pos - camW)/max(length(camW), 1.0), effRayFoot);
  let Kfreq = (10.0*8.0/(2.0*PI))/max(R, 0.2);
  let octaveLimit = select(4.0, 6.0 + 3.0 * close, cinemaLook() > 0.5);
  let octaves = clamp(-log2(max(footprint*Kfreq, 1e-6)), 0.0, octaveLimit);
  var a = 0.0;
  if (kerrOn() > 0.5) { a = u.jitter_pad.w*0.5; }
  let ns = diskNoise(R, pos.xz, time, a, octaves, close);
  let n = ns.x;
  let sheet = ns.y;
  let F = ntFlux(R, din);
  let temp = pow(max(F/NT_PEAK, 0.0), 0.38);
  let gSafe = clamp(select(1.0, g, g == g), 0.05, 4.0);
  var c: vec3f;
  var beam: f32;
  var dens: f32;
  var emis: vec3f;
  if (cinemaLook() > 0.5) {
    c = cinemaDiskColor(R, din, temp, gSafe);
    beam = pow(gSafe, 3.15);
    beam = 0.22 + 1.65 * beam / (1.0 + 0.48*beam);
    let inner = exp(-pow((R - (din+0.10))/0.14, 2.0));
    dens = env * n * (0.32 + 0.95*temp);
    if (close > 0.005) {
      // Two-role close-range relief: rich amber midtones, incandescent warm
      // white reserved for filament crests, and optically thicker cool dark
      // lanes that silhouette foreground sheets during grazing passes.
      let grazing = 1.0 - smoothstep(0.06, 0.38, abs(camW.y) / max(distEq, 0.25));
      let filRatio = n / max(sheet, 0.15);
      let crestHot = smoothstep(1.65, 2.55, filRatio) * smoothstep(0.65, 1.35, sheet);
      let cool = 1.0 - smoothstep(0.28, 1.15, sheet);
      let absorb = cool * close * (0.62 + 0.38 * grazing);
      let amberMid = c * vec3f(1.08, 0.74, 0.40);
      c = mix(c, amberMid, (1.0 - crestHot) * 0.72 * close);
      c = mix(c, vec3f(1.00, 0.96, 0.86), crestHot * 0.85 * close);
      c *= mix(1.0, 0.10, absorb);
      dens *= 1.0 + (0.72 + 0.78 * grazing) * cool * close;
    }
    emis = c * beam * (0.10 + 3.4*temp) * (1.0 + 1.35*inner) * 2.7;
    if (close > 0.005) {
      // Gentle highlight shoulder up close: retains filament texture inside
      // bright crests in SDR while keeping HDR peaks well above bloom threshold.
      let lumRaw = max(emis.r, max(emis.g, emis.b));
      emis *= 1.0 / (1.0 + max(lumRaw - 10.0, 0.0) * 0.038 * close);
    }
  } else {
    let tPhys = pow(max(F / NT_PEAK, 0.0), 0.25) * clamp(gSafe, 0.2, 2.5);
    c = bbColor(clamp(tPhys, 0.0, 1.0));
    beam = clamp(pow(gSafe, 3.0), 0.0, 16.0);
    dens = env * n;
    emis = c * beam * (0.10 + 3.4*tPhys) * 2.7;
  }
  return vec4f(emis, dens);
}
fn diskAt(pos: vec3f, E: f32, Lz: f32, time: f32, doppler: f32) -> vec4f {
  let R = diskR(pos);
  if (R < diskIn() || R > DISK_OUT) { return vec4f(0.0); }
  return diskAtG(pos, diskG(R, E, Lz, doppler), time);
}
// Six layers. Physique and Schwarzschild: up to three traversals, the first
// segment of each in its front layer, the joined segments in its back layer,
// shaded at their first point.
// Kerr Cinema samples each step once, and its thick slab spans many
// steps. Its layers are runs of samples within RC_CLUSTER of the run's first
// point, in ray order, the last layer taking the rest. A layer is shaded at
// its first point, where the material noise is read; the last one at the
// mean of its samples weighted by their expected light, away from the inner
// edge. Its extinction and source brightness are the smooth radial and
// Doppler profiles integrated over its samples, relative to their value at
// that point: one point with the summed path weight would misplace the light
// of a long grazing chord, along which density, temperature and beaming
// change.
const RC_CLUSTER = 0.02;
fn rcRecord(p: vec3f, a: vec3f, b: vec3f, E: f32, Lz: f32, doppler: f32, kTau: f32, kEmit: f32) {
  let din = diskIn();
  let R = diskR(p);
  if (R < din || R > DISK_OUT || kTau == 0.0) { return; }
  if (diskEnvelope(R, din) < 0.001) { return; }
  let joined = rcCount > 0 && all(a == rcEnd);
  rcEnd = b;
  if (!joined) { rcCount++; }
  let cinema = kTau < 0.0;
  rcSign = sign(kTau);
  var L = rcCurrent;
  if (cinema) {
    if (L < 0 || (L < 5 && (!joined || distance(rcPoint[L].xy, p.xz) > RC_CLUSTER))) { L++; }
  } else if (!joined) {
    L = min(2*(rcCount-1), 5);
  } else if (L % 2 == 0) {
    L++;
  }
  rcCurrent = L;
  let w = abs(kTau);
  let g = diskG(R, E, Lz, doppler);
  if (rcPath[L] == 0.0) { rcPoint[L] = vec3f(p.xz, hitDelay); }
  rcPath[L] += w;
  var vis = 1.0;
  var source = kEmit;
  if (cinema) {
    let m = rcExtinction(R, din);
    // Floored so that a layer deep behind an opaque one keeps finite means.
    vis = max(exp(-(rcDepth + 0.5*w*m)), 1e-20);
    rcDepth += w*m;
    rcExt[L] += w*m;
    source = kEmit*rcSource(R, din, g);
    rcAlong += w*vis*source*vec2f(log2(clamp(rayAlong, 1.0, 256.0)), 1.0);
  }
  rcSrc[L] += w*vis*vec3f(source, 1.0, g);
  if (L == 5) { rcLast += w*vis*source*vec4f(p.xz, hitDelay, 1.0); }
}
// Cinema extinction per unit of path weight with the material noise at its
// mean, and source brightness without the noise and colour, as in diskAtG
// and the shading transfer.
fn rcExtinction(R: f32, din: f32) -> f32 {
  let temp = pow(max(ntFlux(R, din)/NT_PEAK, 0.0), 0.38);
  let d = diskEnvelope(R, din)*0.95*(0.32 + 0.95*temp);
  return d*mix(0.50, 1.05, clamp(d, 0.0, 1.0));
}
fn rcSource(R: f32, din: f32, g: f32) -> f32 {
  let temp = pow(max(ntFlux(R, din)/NT_PEAK, 0.0), 0.38);
  let b = pow(g, 3.15);
  let beam = 0.22 + 1.65*b/(1.0 + 0.48*b);
  let inner = exp(-pow((R - (din+0.10))/0.14, 2.0));
  return beam*(0.10 + 3.4*temp)*(1.0 + 1.35*inner);
}
// Clip the segment to the slab in parameter space, including parallel rays.
fn slabInterval(y0: f32, y1: f32, thick: f32) -> vec2f {
  if (y0 == y1) { return select(vec2f(1.0, 0.0), vec2f(0.0, 1.0), abs(y0) <= thick); }
  let t0 = (-thick-y0)/(y1-y0); let t1 = (thick-y0)/(y1-y0);
  return clamp(vec2f(min(t0,t1), max(t0,t1)), vec2f(0.0), vec2f(1.0));
}
fn cinemaSlabMayHit(a: vec3f, b: vec3f) -> bool {
  let bound = vec3f(DISK_OUT+0.15, 0.09*DISK_OUT, DISK_OUT+0.15);
  return all(min(a,b) <= bound) && all(max(a,b) >= -bound);
}
// The Cinema scale height flares from 1% at the ISCO to 3% at the rim.
fn cinemaHeightAt(xz: vec2f) -> f32 {
  let R = min(length(xz), DISK_OUT);
  return max(R, 0.2) * mix(0.01, 0.03, clamp((R-DISK_IN)/(DISK_OUT-DISK_IN), 0.0, 1.0));
}
fn cinemaHeight(a: vec3f, b: vec3f) -> f32 {
  return cinemaHeightAt(mix(a.xz, b.xz, 0.5));
}
// A quarter of the Gaussian's effective thickness sqrt(2 pi) H, times the
// projected length per unit thickness: the widest filter that keeps the
// filaments of an inclined view.
fn cinemaFoot(xz: vec2f, along: f32) -> f32 {
  return min(0.25*2.5066*cinemaHeightAt(xz)*along, 2.0);
}
// Approximate the integral of the unit Gaussian from zero to z, divided
// by sqrt(pi/2). The clip at three scale heights omits 0.27% of the column.
fn gaussianIntegral(z: f32) -> f32 {
  let x = abs(z)*0.70710678118;
  let t = 1.0/(1.0+0.3275911*x);
  let poly = (((((1.061405429*t - 1.453152027)*t) + 1.421413741)*t - 0.284496736)*t + 0.254829592)*t;
  return sign(z)*(1.0 - poly*exp(-x*x));
}
// Path weight of the slab chord from a to b clipped to span, and the segment
// parameter of its density-weighted centre: E[y] = (phi(y0) - phi(y1)) /
// integral of phi, in scale heights.
fn cinemaPiece(a: vec3f, b: vec3f, span: vec2f, height: f32, column: f32) -> vec2f {
  let y0 = mix(a.y, b.y, span.x)/height;
  let y1 = mix(a.y, b.y, span.y)/height;
  let delta = y1-y0;
  var mean: f32;
  var centre = 0.5*(span.x+span.y);
  if (abs(delta) < 0.05) {
    let mid = 0.5*(y0+y1);
    mean = 0.39894228*exp(-0.5*mid*mid);
  } else {
    let mass = gaussianIntegral(y1)-gaussianIntegral(y0);
    mean = 0.5*mass/delta;
    let y = (exp(-0.5*y0*y0) - exp(-0.5*y1*y1))/(1.25331414*mass);
    centre = mix(span.x, span.y, clamp((y-y0)/delta, 0.0, 1.0));
  }
  return vec2f(mean * (column/height) * length(b-a) * (span.y-span.x), centre);
}
fn cinemaPath(a: vec3f, b: vec3f, span: vec2f, height: f32, column: f32) -> f32 {
  return cinemaPiece(a, b, span, height, column).x;
}
fn hitPlane(col: vec3f, T: f32, a: vec3f, b: vec3f, E: f32, Lz: f32, time: f32, doppler: f32, phi: f32, thick: f32) -> vec4f {
  let y0 = a.y; let y1 = b.y;
  var s = -1.0;
  var path = 0.030;
  if (thick < 1e-4) {
    // Count a shared endpoint on arrival only, never on departure.
    if (!((y0 > 0.0 && y1 <= 0.0) || (y0 < 0.0 && y1 >= 0.0))) { return vec4f(col, T); }
    s = y0 / (y0-y1);
  } else {
    let span = slabInterval(y0, y1, thick);
    if (span.y <= span.x) { return vec4f(col, T); }
    s = 0.5*(span.x+span.y);
    if (y0 != y1 && y0*y1 <= 0.0) { s = y0/(y0-y1); }
    path = length(b-a)*(span.y-span.x);
  }
  if (s < 0.0 || s > 1.0) { return vec4f(col, T); }
  var p = mix(a, b, s);
  p.y = 0.0;
  hitDelay = segmentStart + s*segmentDuration;
  if (rcTrace) {
    var wrap = 1.0;
    if (cinemaLook() > 0.5) { wrap = 1.0 + 0.18*smoothstep(2.6, 4.0, phi) + 0.40*smoothstep(5.4, 6.6, phi); }
    rcRecord(p, a, b, E, Lz, doppler, path/0.030, wrap);
    return vec4f(col, T);
  }
  let d = diskAt(p, E, Lz, time-hitDelay, doppler);
  if (d.w < 0.0002) { return vec4f(col, T); }
  var tau = d.w * mix(0.55, 1.15, clamp(d.w, 0.0, 1.0));
  tau *= path/0.030;
  var wrap = 1.0;
  if (cinemaLook() > 0.5) { wrap = 1.0 + 0.18*smoothstep(2.6, 4.0, phi) + 0.40*smoothstep(5.4, 6.6, phi); }
  return vec4f(col + T * d.xyz * (1.0 - exp(-tau)) * wrap, T * exp(-tau));
}
fn kerrBLR(p: vec3f, a: f32) -> f32 {
  let a2 = a*a; let R2 = dot(p,p);
  return sqrt(max(0.5*(R2 - a2 + sqrt(max((R2-a2)*(R2-a2) + 4.0*a2*p.y*p.y, 0.0))), 1e-10));
}
fn kerrNull(x: vec3f, a: f32) -> vec4f {
  let a2 = a*a; let r = kerrBLR(x, a); let r2 = r*r; let ra = r2 + a2;
  let k = vec3f((r*x.x - a*x.z)/ra, x.y/max(r, 1e-8), (r*x.z + a*x.x)/ra);
  let f = r2*r / max(r2*r2 + a2*x.y*x.y, 1e-12);
  return vec4f(k, f);
}
struct KerrF { dx: vec3f, dp: vec3f, delayRate: f32 }
fn kerrFlow(x: vec3f, p: vec3f, pt: f32, a: f32) -> KerrF {
  let a2 = a*a;
  let R2 = dot(x,x);
  let D = R2 - a2;
  let disc = max(D*D + 4.0*a2*x.y*x.y, 0.0);
  let S = sqrt(max(disc, 1e-16));
  let r2 = max(0.5*(D + S), 1e-10);
  let r = sqrt(r2);
  let ra = r2 + a2;
  let k = vec3f((r*x.x - a*x.z)/ra, x.y/max(r, 1e-8), (r*x.z + a*x.x)/ra);
  let den = max(r2*r2 + a2*x.y*x.y, 1e-12);
  let f = r2*r / den;
  let Qv = -pt + dot(k, p);
  var o: KerrF;
  o.dx = p - f*Qv*k;
  o.delayRate = pt - f*Qv; // -dt_KS/dlambda for a past-directed photon
  let dr = (r2*x + vec3f(0.0, a2*x.y, 0.0)) / (r*S);
  let df = ((r2/den)*(3.0 - 4.0*r2*r2/den))*dr
    - vec3f(0.0, 2.0*f*a2*x.y/den, 0.0);
  let invra = 1.0 / max(ra, 1e-12);
  // Differentiate dot(k,p) directly, collecting the terms proportional to dr.
  let invr = 1.0/r;
  let radial = (dot(x.xz,p.xz) - 2.0*r*dot(k.xz,p.xz))*invra - k.y*p.y*invr;
  let pdk = vec3f((r*p.x+a*p.z)*invra, p.y*invr, (r*p.z-a*p.x)*invra) + radial*dr;
  o.dp = 0.5*Qv*Qv*df + f*Qv*pdk;
  return o;
}
fn kerrVel(x: vec3f, p: vec3f, pt: f32, a: f32) -> vec3f {
  let k = kerrNull(x,a);
  return p - k.w*(dot(k.xyz,p)-pt)*k.xyz;
}
struct KerrS { x: vec3f, p: vec3f }
fn kerrRK4(x: vec3f, p: vec3f, pt: f32, a: f32, h: f32) -> KerrS {
  let d1 = kerrFlow(x, p, pt, a);
  let d2 = kerrFlow(x+0.5*h*d1.dx, p+0.5*h*d1.dp, pt, a);
  let d3 = kerrFlow(x+0.5*h*d2.dx, p+0.5*h*d2.dp, pt, a);
  let d4 = kerrFlow(x+h*d3.dx, p+h*d3.dp, pt, a);
  var o: KerrS;
  o.x = x + (h/6.0)*(d1.dx+2.0*d2.dx+2.0*d3.dx+d4.dx);
  o.p = p + (h/6.0)*(d1.dp+2.0*d2.dp+2.0*d3.dp+d4.dp);
  return o;
}
struct KerrTrial { x: vec3f, p: vec3f, error: f32, delay: f32 }
fn kerrTrial(x: vec3f, p: vec3f, pt: f32, a: f32, h: f32, k1: KerrF) -> KerrTrial {
  let k2=kerrFlow(x+h*0.2*k1.dx,p+h*0.2*k1.dp,pt,a);
  let k3=kerrFlow(x+h*(3.0/40.0*k1.dx+9.0/40.0*k2.dx),p+h*(3.0/40.0*k1.dp+9.0/40.0*k2.dp),pt,a);
  let k4=kerrFlow(x+h*(0.3*k1.dx-0.9*k2.dx+1.2*k3.dx),p+h*(0.3*k1.dp-0.9*k2.dp+1.2*k3.dp),pt,a);
  let k5=kerrFlow(x+h*(-11.0/54.0*k1.dx+2.5*k2.dx-70.0/27.0*k3.dx+35.0/27.0*k4.dx),p+h*(-11.0/54.0*k1.dp+2.5*k2.dp-70.0/27.0*k3.dp+35.0/27.0*k4.dp),pt,a);
  let k6=kerrFlow(x+h*(1631.0/55296.0*k1.dx+175.0/512.0*k2.dx+575.0/13824.0*k3.dx+44275.0/110592.0*k4.dx+253.0/4096.0*k5.dx),p+h*(1631.0/55296.0*k1.dp+175.0/512.0*k2.dp+575.0/13824.0*k3.dp+44275.0/110592.0*k4.dp+253.0/4096.0*k5.dp),pt,a);
  let xn=x+h*(37.0/378.0*k1.dx+250.0/621.0*k3.dx+125.0/594.0*k4.dx+512.0/1771.0*k6.dx);
  let pn=p+h*(37.0/378.0*k1.dp+250.0/621.0*k3.dp+125.0/594.0*k4.dp+512.0/1771.0*k6.dp);
  let ex=h*((37.0/378.0-2825.0/27648.0)*k1.dx+(250.0/621.0-18575.0/48384.0)*k3.dx+(125.0/594.0-13525.0/55296.0)*k4.dx-277.0/14336.0*k5.dx+(512.0/1771.0-0.25)*k6.dx);
  let ep=h*((37.0/378.0-2825.0/27648.0)*k1.dp+(250.0/621.0-18575.0/48384.0)*k3.dp+(125.0/594.0-13525.0/55296.0)*k4.dp-277.0/14336.0*k5.dp+(512.0/1771.0-0.25)*k6.dp);
  let delay = h*(37.0/378.0*k1.delayRate + 250.0/621.0*k3.delayRate + 125.0/594.0*k4.delayRate + 512.0/1771.0*k6.delayRate);
  return KerrTrial(xn,pn,max(length(ex)/max(length(x),1.0),length(ep)/max(length(p),1.0)),delay);
}
// Root in [lo, hi] of y(s) = y0 + dy*s + A*s^2, the height along an
// integration step; the chord root when there is none.
fn stepCrossing(y0: f32, dy: f32, A: f32, lo: f32, hi: f32, chord: f32) -> f32 {
  if (abs(A) < 1e-7) {
    if (dy == 0.0) { return chord; }
    let s = -y0/dy;
    return select(chord, s, s >= lo && s <= hi);
  }
  let disc = dy*dy - 4.0*A*y0;
  if (disc < 0.0) { return chord; }
  let sq = sqrt(disc);
  let r1 = (-dy - sq)/(2.0*A);
  let r2 = (-dy + sq)/(2.0*A);
  let k1 = r1 >= lo && r1 <= hi;
  let k2 = r2 >= lo && r2 <= hi;
  if (k1 && k2) { return min(r1, r2); }
  if (k1) { return r1; }
  if (k2) { return r2; }
  return chord;
}
fn hitKerrDisk(col: vec3f, T: f32, a: vec3f, b: vec3f, da: vec3f, h: f32, E: f32, Lz: f32, time: f32, doppler: f32, fade: f32, thick: f32) -> vec4f {
  // Physique shares the piecewise-linear grey slab with Schwarzschild.
  if (cinemaLook() < 0.5) { return hitPlane(col,T,a,b,E,Lz,time,doppler,0.0,thick); }
  if (!cinemaSlabMayHit(a, b)) { return vec4f(col, T); }
  // Integration steps far from the hole can be longer than the slab is thick,
  // bend around the hole, and cross a slab that flares with radius. Follow
  // the step curve c(s) = a + s*h*da + s^2*(b - a - h*da) in one or two
  // pieces and clip each against the scale height read inside it. The step
  // is sampled once, with the summed path weight, at the path-weighted mean
  // of the pieces' density-weighted centres. This point and weight move
  // continuously as step boundaries slide between neighbouring pixels; one
  // height and a sample at the equatorial crossing tore the rim into steps.
  // A step across the plane is split half a step away from the crossing, so
  // that the piece across it holds the slab. The split moves continuously
  // with the crossing, and is the mid-step split of the other long or bent
  // steps when the crossing reaches a step end. A second material sample per
  // step costs more than it shows, and the cache records the same single
  // sample, so that it matches the direct render.
  let bend = b - a - h*da;
  var split = 1.0;
  if (length(b-a) > 0.6 || length(bend) > 0.02) {
    split = 0.5;
    if (a.y*b.y < 0.0) {
      let cross = stepCrossing(a.y, h*da.y, bend.y, 0.0, 1.0, a.y/(a.y - b.y));
      split = select(cross - 0.5, cross + 0.5, cross < 0.5);
    }
  }
  let edges = array<f32, 3>(0.0, split, 1.0);
  var acc = vec4f(col, T);
  var total = 0.0;
  var centre = 0.0;
  for (var k = 0; k < 2; k++) {
    let sa = edges[k];
    let sb = edges[k+1];
    if (sb <= sa) { continue; }
    let pa = select(a + sa*(h*da) + (sa*sa)*bend, a, sa == 0.0);
    let pb = select(a + sb*(h*da) + (sb*sb)*bend, b, sb == 1.0);
    var height = cinemaHeight(pa, pb);
    var span = slabInterval(pa.y, pb.y, 3.0*height);
    if (span.y <= span.x) { continue; }
    height = cinemaHeightAt(mix(pa.xz, pb.xz, 0.5*(span.x+span.y)));
    span = slabInterval(pa.y, pb.y, 3.0*height);
    if (span.y <= span.x) { continue; }
    let piece = cinemaPiece(pa, pb, span, height, 2.0*thick);
    total += piece.x;
    centre += piece.x*mix(sa, sb, piece.y);
  }
  if (total <= 0.0) { return acc; }
  let s = centre/total;
  let dir = h*da + (2.0*s)*bend;
  rayAlong = length(dir.xz)/max(abs(dir.y), 1e-4*length(dir.xz));
  rayFoot = cinemaFoot((a + s*(h*da) + (s*s)*bend).xz, rayAlong);
  let out = kerrDiskSample(acc, a + s*(h*da) + (s*s)*bend, s, total, E, Lz, time, doppler, fade, a, b);
  rayFoot = 0.0;
  return out;
}
fn kerrDiskSample(acc: vec4f, point: vec3f, s: f32, path: f32, E: f32, Lz: f32, time: f32, doppler: f32, fade: f32,
    pa: vec3f, pb: vec3f) -> vec4f {
  var hp = point;
  hp.y = 0.0;
  let nearFade = smoothstep(0.08, 0.35, length(hp - camWorld()));
  if (nearFade < 0.005) { return acc; }
  hitDelay = segmentStart + s*segmentDuration;
  if (rcTrace) {
    rcRecord(hp, pa, pb, E, Lz, doppler, -((path/0.028) * nearFade), fade);
    return acc;
  }
  let d = diskAt(hp, E, Lz, time-hitDelay, doppler);
  if (d.w < 0.0002) { return acc; }
  let tau = d.w * mix(0.50, 1.05, clamp(d.w, 0.0, 1.0)) * (path/0.028) * nearFade;
  return vec4f(acc.xyz + acc.w * d.xyz * (1.0 - exp(-tau)) * fade, acc.w * exp(-tau));
}
fn staticTetrad(p: vec3f) -> mat3x3f {
  let r = length(p);
  let er = p / max(r, 1e-6);
  let up = select(vec3f(0.0,1.0,0.0), vec3f(1.0,0.0,0.0), abs(er.y) > 0.995);
  let ePh = normalize(cross(up, er));
  let eTh = cross(ePh, er);
  return mat3x3f(er, eTh, ePh);
}
// Four-vectors use xyz for space and w for time; signature (-,+,+,+).
fn metricDot(v: vec4f, w: vec4f, f: f32, k: vec3f) -> f32 {
  return dot(v.xyz,w.xyz)-v.w*w.w+f*(v.w+dot(k,v.xyz))*(w.w+dot(k,w.xyz));
}
fn launchPhoton(nCam: vec3f, camRot: mat3x3f, pos: vec3f, beta: vec3f) -> vec4f {
  let a = select(0.0, u.jitter_pad.w*0.5, kerrOn()>0.5);
  let geometry = kerrNull(pos,a); let k = geometry.xyz; let f = geometry.w;
  let psi = vec3f(pos.z,0.0,-pos.x);
  let kp = dot(k,psi);
  let omega = -f*kp/max(dot(psi,psi)+f*kp*kp,1e-12);
  var obs = vec4f(omega*psi,1.0);
  obs *= inverseSqrt(max(-metricDot(obs,obs,f,k),1e-10));
  let flat = staticTetrad(pos); let er = flat[0]; let et = flat[1]; let ep = flat[2];
  var br = vec4f(er,0.0); br += obs*metricDot(br,obs,f,k);
  br *= inverseSqrt(max(metricDot(br,br,f,k),1e-10));
  var bt = vec4f(et,0.0); bt += obs*metricDot(bt,obs,f,k);
  bt -= br*metricDot(bt,br,f,k);
  bt *= inverseSqrt(max(metricDot(bt,bt,f,k),1e-10));
  var bp = vec4f(ep,0.0); bp += obs*metricDot(bp,obs,f,k);
  bp -= br*metricDot(bp,br,f,k); bp -= bt*metricDot(bp,bt,f,k);
  bp *= inverseSqrt(max(metricDot(bp,bp,f,k),1e-10));
  let world = normalize(camRot*nCam);
  let n = vec3f(dot(world,er),dot(world,et),dot(world,ep));
  let gamma = inverseSqrt(1.0-clamp(dot(beta,beta),0.0,0.999));
  let bn = dot(beta,n);
  let b = n + beta*(gamma*gamma/(gamma+1.0)*bn-gamma);
  let v = -gamma*(1.0-bn)*obs + b.x*br + b.y*bt + b.z*bp;
  let kl = v.w + dot(k,v.xyz);
  return vec4f(v.xyz + f*kl*k, -v.w + f*kl);
}
// Carter Q in Cartesian oblate coordinates. Expanding p_theta^2 +
// Lz^2*cot(theta)^2 removes the polar division and finite-difference error.
fn kerrCarterQ(x: vec3f, p: vec3f, pt: f32, a: f32, E: f32, Lz: f32) -> f32 {
  let r = kerrBLR(x,a); let ra = sqrt(r*r+a*a); let c = x.y/r;
  let polar = (ra*c)*p.xz - (r/ra)*p.y*x.xz;
  return dot(polar,polar) - a*a*E*E*c*c;
}
// Differentiate the implicit BL radius along the spatial ray velocity.
fn kerrRadialRate(r: f32, x: vec3f, dx: vec3f, a: f32) -> f32 {
  let r2 = r*r;
  return (r2*dot(x,dx) + a*a*x.y*dx.y) / max(r*(2.0*r2-dot(x,x)+a*a),1e-12);
}
fn kerrDoomed(r: f32, x: vec3f, dx: vec3f, a: f32, E: f32, Lz: f32, Q: f32, rp: f32) -> bool {
  if (r <= rp*1.002) { return true; }
  let dr = kerrRadialRate(r,x,dx,a);
  if (dr >= -1e-4) { return false; }
  let K = Q + (Lz - a*E)*(Lz - a*E);
  var minR = 1e30;
  for (var i = 1; i <= 64; i++) {
    let t = f32(i) / 65.0;
    let ri = mix(rp*1.002, r, t);
    let Pterm = E*(ri*ri + a*a) - a*Lz;
    let Delta = ri*ri - ri + a*a;
    minR = min(minR, Pterm*Pterm - Delta*K);
  }
  return minR > 0.02;
}
// On [rp,r], Delta is increasing and P is monotone. If P keeps its sign,
// the smaller endpoint magnitude bounds P^2 from below over the interval.
fn noRadialTurn(r: f32, rp: f32, a: f32, E: f32, L: f32, Q: f32) -> bool {
  let horizonP = E*(rp*rp + a*a) - a*L;
  let currentP = E*(r*r + a*a) - a*L;
  let angular = L - a*E;
  let barrier = max(r*r - r + a*a, 0.0)*max(Q + angular*angular, 0.0);
  return horizonP*currentP > 0.0 &&
    min(horizonP*horizonP, currentP*currentP) > 1.001*barrier + 0.02;
}
// Lower bound of R = P^2 - Delta*K on [r0,r1] above the horizon, with the
// margins of noRadialTurn. P is monotone and Delta increasing there.
fn radialFloor(r0: f32, r1: f32, a: f32, E: f32, L: f32, K: f32) -> f32 {
  let P0 = E*(r0*r0 + a*a) - a*L;
  let P1 = E*(r1*r1 + a*a) - a*L;
  if (P0*P1 <= 0.0) { return -1.0; }
  return min(P0*P0, P1*P1) - 1.001*max(r1*r1 - r1 + a*a, 0.0)*K - 0.02;
}
// Upper bound on the Mino time (dr/dlambda_M = -sqrt(R)) needed to fall from
// r to rs, or -1 when a radial turning point on [rp,r] is not excluded.
fn minoFallBound(r: f32, rs: f32, rp: f32, a: f32, E: f32, L: f32, K: f32) -> f32 {
  for (var i = 0; i < 2; i++) {
    let r0 = mix(rp, rs, 0.5*f32(i)); let r1 = mix(rp, rs, 0.5*f32(i+1));
    if (radialFloor(r0, r1, a, E, L, K) <= 0.0) { return -1.0; }
  }
  var g = 0.0;
  for (var i = 0; i < 6; i++) {
    let r0 = mix(rs, r, f32(i)/6.0); let r1 = mix(rs, r, f32(i+1)/6.0);
    let bound = radialFloor(r0, r1, a, E, L, K);
    if (bound <= 0.0) { return -1.0; }
    g += (r1 - r0)*inverseSqrt(bound);
  }
  return g;
}
// With u = cos(theta) and w = u^2, (du/dlambda_M)^2 = Q - B*w - C*w^2,
// B = Q + L^2 - C, C = a^2 E^2. Concave in w: return its maximum on [w0,w1].
fn polarPeak(w0: f32, w1: f32, Q: f32, B: f32, C: f32) -> f32 {
  var w = select(w1, w0, B > 0.0);
  if (C > 1e-12) { w = clamp(-0.5*B/C, w0, w1); }
  let v = Q - B*vec3f(w0, w1, w) - C*vec3f(w0*w0, w1*w1, w*w);
  return max(max(v.x, v.y), v.z);
}
// Lower bound on the Mino time before |u| can fall from u to us. Qhi bounds
// the polar speed from above. A ray leaving the equator first reaches its
// turning point, which Qlo places no farther than the true one.
fn minoSlabBound(u: f32, us: f32, away: bool, Qhi: f32, Qlo: f32, L: f32, C: f32) -> f32 {
  let B = Qhi + L*L - C;
  var g = 0.0;
  for (var i = 0; i < 2; i++) {
    let u0 = mix(us, u, 0.5*f32(i)); let u1 = mix(us, u, 0.5*f32(i+1));
    let peak = polarPeak(u0*u0, u1*u1, Qhi, B, C);
    if (peak <= 1e-9) { return 0.0; }
    g += (u1 - u0)*inverseSqrt(peak);
  }
  if (away && Qlo > 0.0) {
    let Bl = Qlo + L*L - C;
    let s = sqrt(Bl*Bl + 4.0*C*Qlo);
    let wTurn = select((s - Bl)/max(2.0*C, 1e-20), 2.0*Qlo/(Bl + s), Bl > 0.0);
    let uTurn = sqrt(clamp(wTurn, 0.0, 1.0));
    if (uTurn > u) {
      let peak = polarPeak(u*u, uTurn*uTurn, Qhi, B, C);
      if (peak > 1e-9) { g += 2.0*(uTurn - u)*inverseSqrt(peak); }
    }
  }
  return g;
}
// A plunging ray stops once it can no longer reach emitting matter (no jets
// or probe). Inside the cutoff cylinder: once inward, rho <= sqrt(r^2+a^2)
// stays 6% inside the projected disk edge, covering the curved Cinema hit
// (overshoot <= h|dx|/4). Above it (checked when slab is set): the ray
// provably reaches rs (the cylinder, or the capture radius) before |y| can
// enter the emitting slab, i.e. the Physique layer (|y| <= 0.02) or three
// Cinema scale heights at a radius of at most sqrt(r^2+a^2) on every later
// chord. That race uses Mino time, in which r and cos(theta) separate.
fn capturedBeforeEmission(x: vec3f, p: vec3f, E: f32, a: f32, rp: f32, seedL: f32, seedQ: f32,
                          cutoff2: f32, rs: f32, slab: bool) -> bool {
  let r = kerrBLR(x,a);
  let inside = r*r < cutoff2;
  var us = 0.0;
  let u = abs(x.y)/r;
  if (inside) {
    if (!noRadialTurn(r,rp,a,E,seedL,seedQ)) { return false; }
  } else {
    if (!slab || r <= rs) { return false; }
    let rho = sqrt(r*r + a*a);
    let scale = max(rho, 0.2)*mix(0.01, 0.03, clamp((min(rho, DISK_OUT) - DISK_IN)/(DISK_OUT - DISK_IN), 0.0, 1.0));
    us = (1.25*max(0.020, 3.0*scale) + 0.01)/rs;
    if (u <= us) { return false; }
  }
  let geometry = kerrNull(x,a);
  let projection = dot(geometry.xyz,p) - E;
  let dx = p - geometry.w*projection*geometry.xyz;
  let dr = kerrRadialRate(r,x,dx,a);
  if (dr >= -0.001) { return false; }
  let localL = -cross(x,p).y;
  let localQ = kerrCarterQ(x,p,E,a,E,localL);
  // A rounded Hamiltonian state may be slightly off the null cone. Bound
  // its additional radial barrier by max(-2H,0)*(r^2+a^2), including
  // headroom for cancellation in the three Hamiltonian terms.
  let pp = dot(p,p);
  let kTerm = geometry.w*projection*projection;
  let headroom = 8e-6*(E*E + pp + kTerm);
  let mass2 = max((E*E - pp + kTerm) + headroom, 0.0);
  let radialQ = localQ + mass2*(r*r + a*a);
  if (inside) { return noRadialTurn(r,rp,a,E,localL,radialQ); }
  let angular = localL - a*E;
  let fall = minoFallBound(r, rs, rp, a, E, localL, max(radialQ + angular*angular, 0.0));
  if (fall < 0.0) { return false; }
  // An off-shell state changes the polar potential by at most |2H| a^2/4.
  let spread = 0.001*abs(localQ) + 0.02 + (abs(E*E - pp + kTerm) + headroom)*a*a;
  let away = (dx.y*r - x.y*dr)*x.y > 0.0;
  let polar = minoSlabBound(u, us, away, localQ + spread, localQ - spread, localL, a*a*E*E);
  return polar > 1.25*fall + 0.001;
}
struct TraceResult { color: vec3f, x: vec3f, p: vec3f, stats: vec4f }
// Bend an outgoing ray at x (r >= 80) to its direction at infinity. Kerr
// rays stop after the step that crosses r = 80, anywhere up to r ~ 97, and the
// weak-field bending still ahead of them, 2M/b (1 - s/r) with 2M = 1, jumps
// by a pixel or more between neighbours that stop one step apart.
// 1 - s/r = b^2/(r(r+s)) avoids cancellation; the bend points to the hole.
fn escapeDir(x: vec3f, v: vec3f) -> vec3f {
  let r = length(x);
  let s = dot(x, v);
  return normalize(v - (x - s*v)/max(r*(r + s), 1e-6));
}
fn traceKerrSky(pos: vec3f, photon: vec4f, dither0: f32, time: f32, doppler: f32, steps: f32, jets: f32, emission: bool) -> TraceResult {
  var col = vec3f(0.0);
  var Tr = 1.0;
  var captured = false;
  let astar = clamp(u.jitter_pad.w, 0.0, 0.998);
  let a = astar * 0.5;
  let rp = rHorizon(astar);
  let rph = rPhoton(astar);
  var x = pos;
  var p = photon.xyz;
  let pt = photon.w;
  let E = pt;
  let Lz = -cross(pos,p).y;
  let Ln = dot(cross(pos,p), probeNormal());
  let vel0 = kerrVel(x, p, pt, a);
  var rMin = kerrBLR(x, a);
  var elapsed = traceElapsed0;
  let camR = length(pos);
  let thick = select(0.020, clamp(0.0030*camR, 0.018, 0.040), cinemaLook() > 0.5);
  var nHit = 0;
  var escaped = false;
  let stepBudget = min(640.0,max(96.0,steps*2.0));
  let tolerance = 0.0000002*pow(130.0/max(steps,48.0),2.0);
  var nextH = 0.25;
  var attempts = 0.0; var accepted = 0.0; var invalid = false;
  let carter = kerrCarterQ(x,p,pt,a,E,Lz);
  let inner = diskIn();
  // Once inward, rho <= sqrt(r^2+a^2). Leave 6% clearance from the
  // projected disk edge for the curved Cinema hit (overshoot <= h|dx|/4).
  let cutoff2 = 0.94*0.94*(inner*inner + a*a) - a*a;
  let canStopInsideDisk = emission && !probeOn() && jets < 0.5;
  let rStop = max(sqrt(max(cutoff2, 0.0)), rp + 0.008);
  if (!emission && kerrDoomed(rMin, x, vel0, a, E, Lz, carter, rp)) { captured = true; }
  for (var i = 0; i < 640; i++) {
    if (captured) { break; }
    if (f32(i) >= stepBudget) { break; }
    attempts = f32(i+1);
    let r = kerrBLR(x, a);
    if (r < rp + 0.008) { captured = true; break; }
    rMin = min(rMin, r);
    let first = kerrFlow(x,p,pt,a);
    let dxp = first.dx;
    if (r > 80.0 && dot(x,dxp) > 0.0) { escaped = true; break; }
    let speed = max(length(dxp), 0.15);
    var h = min(nextH,0.22*r/speed);
    if (r < 4.0) { h = min(h,0.10*r/speed); }
    // Horizon distance is radial; azimuthal winding must not shrink this bound.
    let dr = kerrRadialRate(r,x,dxp,a);
    if (dr < 0.0) { h = min(h,0.45*max(r-rp,0.004)/max(-dr,0.15)); }
    if (emission && x.y*dxp.y < 0.0) {
      let hCross = abs(x.y) / max(abs(dxp.y), 1e-5);
      if (hCross < h*1.25) { h = min(h,max(hCross*1.02,0.00001)); }
    }
    if (h < 1e-7) { invalid = true; break; }
    let st = kerrTrial(x,p,pt,a,h,first);
    let error = st.error/tolerance;
    if (!(error < 1e30) || !all(abs(st.x)<vec3f(1e30)) || !all(abs(st.p)<vec3f(1e30))) { invalid = true; break; }
    nextH = h*clamp(0.85*pow(max(error,1e-6),-0.2),0.2,2.5);
    if (error > 1.0) { continue; }
    segmentStart = elapsed; segmentDuration = st.delay; elapsed += st.delay;
    accepted += 1.0;
    let crossed = (x.y > 0.0 && st.x.y <= 0.0) || (x.y < 0.0 && st.x.y >= 0.0);
    var fade = 1.0;
    if (cinemaLook() > 0.5) { fade = select(select(0.13, 0.28, nHit == 1), 1.0, nHit == 0); }
    if (emission) {
      // A body in this step hides the disk behind it: clip the step curve.
      var end = st.x;
      var hDisk = h;
      let full = segmentDuration;
      if (probeOn()) {
        let front = probeEntry(x, st.x);
        if (front < 1.0) {
          end = x + front*(h*dxp) + (front*front)*(st.x - x - h*dxp);
          hDisk = h*front;
          segmentDuration *= front;
        }
      }
      let acc = hitKerrDisk(col, Tr, x, end, dxp, hDisk, E, Lz, time, doppler, fade, thick);
      segmentDuration = full;
      col = acc.xyz; Tr = acc.w;
    }
    if (emission && cinemaLook() > 0.5 && jets > 0.5 && r > rp+0.08) {
      let rho = length(st.x.xz);
      let spine = exp(-rho*rho / max(0.05 + 0.014*abs(st.x.y), 0.02));
      let along = smoothstep(0.50, 1.9, abs(st.x.y)) * exp(-0.065*abs(st.x.y));
      col += Tr * vec3f(0.38, 0.68, 1.08) * spine * along * 2.4 * h;
    }
    if (emission && probeOn()) {
      let pr = probeHit(col, Tr, x, st.x, E, Ln, time, doppler);
      col = pr.xyz; Tr = pr.w;
    }
    if (crossed) { nHit = nHit + 1; }
    x = st.x; p = st.p;
    if (Tr < 0.012) { break; }
    if (canStopInsideDisk && r < 4.0 &&
        capturedBeforeEmission(x,p,E,a,rp,Lz,carter,cutoff2,rStop,plungeRace && fract(0.03125*accepted) == 0.0)) {
      captured = true; break;
    }
  }
  // Finish the last accepted step even when the attempt budget just ran out.
  // Freeze physical termination before applying any artistic attenuation.
  let absorbed = Tr < 0.012;
  let vel = normalize(kerrVel(x, p, pt, a));
  let finalR = kerrBLR(x,a);
  rMin = min(rMin, finalR);
  if (!invalid && !captured && !escaped && !absorbed) {
    if (finalR < rp + 0.008) { captured = true; }
    else if (finalR > 80.0 && dot(x,vel) > 0.0) { escaped = true; }
  }
  let diskT = Tr;
  var limbT = 1.0;
  if (cinemaLook() > 0.5 && !captured) {
    let w = max(coneWidth()*1.7, 0.005);
    let limb = 1.0 - smoothstep(rp + 0.35*w, rph + max(0.045, 3.5*w), rMin);
    limbT = mix(1.0, 0.28, limb);
    Tr *= limbT;
  }
  // Captures share an endpoint near the horizon: rMin cannot locate an image
  // ring there. At high spin rph approaches rp and would paint the whole shadow.
  if (cinemaLook() > 0.5 && !invalid && !captured && (escaped || absorbed)) {
    let k = mix(68.0, 110.0, clamp(length(camWorld())/14.0, 0.0, 1.0));
    let s0 = 1.0 / k;
    let s = max(s0, coneWidth()*0.45);
    let peak = (s0*s0) / max(s*s, 1e-8);
    let d = rMin - rph;
    let pr = peak * (exp(-0.5*(d*d)/(s*s)) + 0.005*exp(-(d*d)/(18.0*s*s)));
    col += paintPhotonRing(pr * 1.12 * limbT, diskT);
  }
  if (escaped && Tr > 0.008) {
    let D = escapeDir(x, vel);
    let foot = skyFoot(D, rMin);
    col += backgroundFoot(D, u.rot0_sky.w, rMin, foot, Tr, E);
  }
  // A budget-exhausted ray stays black: it is never treated as a sky sample.
  let geometry = kerrNull(x,a); let k = geometry.xyz; let f = geometry.w;
  let Q = -pt+dot(k,p);
  let H = (dot(p,p)-pt*pt-f*Q*Q)/max(dot(p,p)+pt*pt+f*Q*Q,1e-12);
  var status = 0.0;
  if (invalid) { status = 4.0; }
  else if (captured) { status = 1.0; }
  else if (escaped) { status = 2.0; }
  else if (absorbed) { status = 3.0; }
  return TraceResult(col,x,p,vec4f(status,attempts,accepted,H));
}
fn orbitDeriv(s: vec2f) -> vec2f {
  return vec2f(s.y, 1.5*s.x*s.x - s.x);
}
fn orbitRK4(u: f32, w: f32, dphi: f32) -> vec2f {
  let s = vec2f(u, w);
  let k1 = orbitDeriv(s);
  let k2 = orbitDeriv(s + 0.5*dphi*k1);
  let k3 = orbitDeriv(s + 0.5*dphi*k2);
  let k4 = orbitDeriv(s + dphi*k3);
  let ds = (dphi/6.0)*(k1 + 2.0*k2 + 2.0*k3 + k4);
  return vec2f(u, w) + ds;
}
// Cash-Karp 5(4) on the spherical orbit equation; xyz = (u,w,error).
fn orbitTrial(s: vec2f, h: f32) -> vec3f {
  let k1=orbitDeriv(s);
  let k2=orbitDeriv(s+h*0.2*k1);
  let k3=orbitDeriv(s+h*(3.0/40.0*k1+9.0/40.0*k2));
  let k4=orbitDeriv(s+h*(0.3*k1-0.9*k2+1.2*k3));
  let k5=orbitDeriv(s+h*(-11.0/54.0*k1+2.5*k2-70.0/27.0*k3+35.0/27.0*k4));
  let k6=orbitDeriv(s+h*(1631.0/55296.0*k1+175.0/512.0*k2+575.0/13824.0*k3+44275.0/110592.0*k4+253.0/4096.0*k5));
  let next=s+h*(37.0/378.0*k1+250.0/621.0*k3+125.0/594.0*k4+512.0/1771.0*k6);
  let error=h*((37.0/378.0-2825.0/27648.0)*k1+(250.0/621.0-18575.0/48384.0)*k3+(125.0/594.0-13525.0/55296.0)*k4-277.0/14336.0*k5+(512.0/1771.0-0.25)*k6);
  return vec3f(next,length(error)/max(length(s),1.0));
}

fn schUApsis(e2: f32) -> f32 {
  let x = (2.0 / SCH_MU) * e2 - 1.0;
  return 1.0/3.0 + (2.0/3.0) * sin(asin(clamp(x, -1.0, 1.0)) / 3.0);
}
fn texUfromE2(e2: f32) -> f32 {
  if (e2 < SCH_MU) { return 0.5 - sqrt(-log(max(1e-12, 1.0 - e2 / SCH_MU)) / 50.0); }
  return 0.5 + sqrt(-log(max(1e-12, 1.0 - SCH_MU / max(e2, SCH_MU + 1e-12))) / 50.0);
}
fn texVfromE2U(e2: f32, uu: f32) -> f32 {
  if (e2 > SCH_MU) {
    let x = select(sqrt(max(0.0, uu - 2.0/3.0)), -sqrt(max(0.0, 2.0/3.0 - uu)), uu < 2.0/3.0);
    return (SQRT_2_3 + x) / (SQRT_2_3 + SQRT_1_3);
  }
  return 1.0 - sqrt(max(0.0, 1.0 - uu / max(schUApsis(e2), 1e-8)));
}
fn unitToTexel(x: f32, n: f32) -> f32 {
  return 0.5 / n + x * (1.0 - 1.0 / n);
}
fn sampleBilinearRg(tex: texture_2d<f32>, uv: vec2f) -> vec2f {
  let dim = vec2f(textureDimensions(tex));
  let p = uv * dim - 0.5;
  let i0f = clamp(floor(p), vec2f(0.0), max(dim - 2.0, vec2f(0.0)));
  let f = clamp(p - i0f, vec2f(0.0), vec2f(1.0));
  let i = vec2i(i0f);
  let a = textureLoad(tex, i, 0).xy;
  let b = textureLoad(tex, i + vec2i(1, 0), 0).xy;
  let c = textureLoad(tex, i + vec2i(0, 1), 0).xy;
  let d = textureLoad(tex, i + vec2i(1, 1), 0).xy;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
fn sampleDeflection(e2: f32, uu: f32) -> vec2f {
  let dim = vec2f(textureDimensions(deflTex));
  let tu = unitToTexel(texUfromE2(e2), dim.x);
  let tv = unitToTexel(texVfromE2U(e2, uu), dim.y);
  return sampleBilinearRg(deflTex, vec2f(tu, tv));
}
fn lookupApsis(e2: f32) -> f32 {
  if (e2 >= SCH_MU) { return 1e20; }
  let n = f32(textureDimensions(apsisTex).x);
  let tu = texUfromE2(e2);
  let x = clamp(tu * n - 0.5, 1.0, n - 3.0);
  let i = i32(floor(x));
  let f = x - f32(i);
  let n1 = i32(n) - 1;
  let p0 = textureLoad(apsisTex, vec2i(max(i - 1, 0), 0), 0).x;
  let p1 = textureLoad(apsisTex, vec2i(i, 0), 0).x;
  let p2 = textureLoad(apsisTex, vec2i(i + 1, 0), 0).x;
  let p3 = textureLoad(apsisTex, vec2i(min(i + 2, n1), 0), 0).x;
  return p1 + 0.5 * f * (p2 - p0 + f * (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3 + f * (3.0 * (p1 - p2) + p3 - p0)));
}
fn phiUb(e2: f32) -> f32 {
  return (1.0 + e2) / (1.0 / 3.0 + 2.0 * e2 * sqrt(e2));
}
fn texUinv(e2: f32) -> f32 {
  return 1.0 / (1.0 + 6.0 * e2);
}
fn sampleInvColumn(col: i32, phi: f32) -> vec2f {
  let dim = vec2i(textureDimensions(invTex));
  let n = f32(dim.x); let m = f32(dim.y);
  let texu = (f32(col) + 0.5) / n;
  let e2c = select((1.0 / texu - 1.0) / 6.0, 1e6, texu <= 1e-6);
  let y = clamp(clamp(phi / phiUb(e2c), 0.0, 1.0) * m - 0.5, 0.0, m - 1.0001);
  let j = i32(floor(y));
  let fv = y - f32(j);
  let a = textureLoad(invTex, vec2i(col, j), 0).xy;
  let b = textureLoad(invTex, vec2i(col, min(j + 1, dim.y - 1)), 0).xy;
  return mix(a, b, fv);
}
fn lookupInverseRadius(e2: f32, phi: f32) -> vec2f {
  let n = i32(textureDimensions(invTex).x);
  let x = clamp(texUinv(e2) * f32(n) - 0.5, 0.0, f32(n) - 1.0001);
  let i = i32(floor(x));
  let fu = x - f32(i);
  return mix(sampleInvColumn(i, phi), sampleInvColumn(min(i + 1, n - 1), phi), fu);
}
fn schEquatorial(er: vec3f, ep: vec3f) -> bool {
  let nOrbit = cross(er, ep);
  return length(nOrbit.xz) < 1e-3;
}
fn tableHitDir(er: vec3f, ep: vec3f, phiOut: f32, uHit: f32, wHit: f32) -> vec3f {
  let rhat = er * cos(phiOut) + ep * sin(phiOut);
  let phat = -er * sin(phiOut) + ep * cos(phiOut);
  return -wHit * rhat + uHit * phat;
}
fn tableDiskColumn(col: vec3f, T: f32, pHit: vec3f, E: f32, Lz: f32, time: f32, doppler: f32, phi: f32, path: f32) -> vec4f {
  var wrap = 1.0;
  if (cinemaLook() > 0.5) { wrap = 1.0 + 0.18*smoothstep(2.6, 4.0, phi) + 0.40*smoothstep(5.4, 6.6, phi); }
  if (rcTrace) {
    rcRecord(pHit, vec3f(-1e30), vec3f(1e30), E, Lz, doppler, path/0.030, wrap);
    return vec4f(col, T);
  }
  let d = diskAt(pHit, E, Lz, time-hitDelay, doppler);
  if (d.w < 0.0002) { return vec4f(col, T); }
  let tau = d.w * mix(0.55, 1.15, clamp(d.w, 0.0, 1.0)) * (path/0.030);
  return vec4f(col + T * d.xyz * (1.0 - exp(-tau)) * wrap, T * exp(-tau));
}
fn tableApplyHit(col: vec3f, T: f32, pHit: vec3f, E: f32, Lz: f32, time: f32, doppler: f32, phi: f32, dir: vec3f) -> vec4f {
  let column = select(0.040, 0.039892008, cinemaLook() > 0.5);
  return tableDiskColumn(col, T, pHit, E, Lz, time, doppler, phi, column/max(abs(normalize(dir).y), 1e-4));
}
fn schDiskHit(col: vec3f, T: f32, a: vec3f, b: vec3f, E: f32, Lz: f32, time: f32, doppler: f32, phi: f32) -> vec4f {
  if (cinemaLook() < 0.5) { return hitPlane(col, T, a, b, E, Lz, time, doppler, phi, 0.020); }
  // Use the same projected Gaussian column as the table path.
  if (!((a.y > 0.0 && b.y <= 0.0) || (a.y < 0.0 && b.y >= 0.0))) { return vec4f(col, T); }
  let fraction = a.y/(a.y-b.y);
  let p = mix(a, b, fraction);
  hitDelay = segmentStart + fraction*segmentDuration;
  return tableApplyHit(col, T, p, E, Lz, time, doppler, phi, b-a);
}
// Schwarzschild resolves the crossings as projected columns. For nearly
// coplanar rays, approximate the foreground chord through the flared disk.
fn schChordRate(p: vec3f, dir: vec3f) -> f32 {
  // Past-directed null root along the straight foreground approximation.
  let r = length(p);
  let radial = dot(p,dir)/r;
  let lapse2 = 1.0-1.0/r;
  return (sqrt(lapse2 + radial*radial/r) - radial/r)/lapse2;
}
fn tableGrazingDisk(pos: vec3f, dir: vec3f, inclination: f32, E: f32, Lz: f32, time: f32, doppler: f32) -> vec4f {
  let speed2 = max(dot(dir.xz, dir.xz), 1e-6);
  let closest = -dot(pos.xz, dir.xz)/speed2;
  let closestXZ = pos.xz + closest*dir.xz;
  let r2 = dot(closestXZ, closestXZ);
  let entry = max(0.0, closest - sqrt(max(0.0, (DISK_OUT*DISK_OUT-r2)/speed2)));
  let exit = closest - sqrt(max(0.0, (4.5*4.5-r2)/speed2));
  if (exit <= entry) { return vec4f(0,0,0,1); }
  let a = pos + entry*dir;
  let b = pos + exit*dir;
  let height = cinemaHeight(a, b);
  let span = slabInterval(a.y, b.y, 3.0*height);
  if (span.y <= span.x) { return vec4f(0,0,0,1); }
  let fraction = mix(span.x, span.y, 0.65);
  let p = mix(a.xz, b.xz, fraction);
  let halfPath = 0.5*mix(entry, exit, fraction);
  let middle = pos + halfPath*dir;
  let offset = 0.7745966692*halfPath*dir;
  hitDelay = halfPath*(5.0*(schChordRate(middle-offset,dir)+schChordRate(middle+offset,dir))
    + 8.0*schChordRate(middle,dir))/9.0;
  let path = cinemaPath(a, b, span, height, 0.040) * (1.0-smoothstep(0.015, 0.055, inclination));
  return tableDiskColumn(vec3f(0), 1.0, vec3f(p.x, 0.0, p.y), E, Lz, time, doppler, 0.0, path);
}
// Primitive F=t_S+r* on the ingoing branch; subtract endpoints before
// converting Schwarzschild time to ingoing Kerr-Schild time.
fn tableDelay(r0: f32, r1: f32, f0: f32, f1: f32, signW: f32) -> f32 {
  let logTerm = log((r0-1.0)/(r1-1.0));
  return signW*(f1-f0 + r0-r1+logTerm) + logTerm;
}
fn tableSchwarzschildSky(pos: vec3f, photon: vec4f, er: vec3f, ep: vec3f, s: vec2f, L: f32, time: f32, doppler: f32, emission: bool) -> TraceResult {
  let uu = s.x; let w = s.y; let E = photon.w;
  let e2 = w * w + uu * uu * (1.0 - uu);
  let captured = (e2 >= SCH_MU && w > 0.0) || (e2 < SCH_MU && uu > 2.0 / 3.0);
  var rMin = 1.0 / max(uu, 1e-8);
  if (e2 < SCH_MU) { rMin = min(rMin, 1.0 / max(schUApsis(e2), 1e-8)); }
  var col = vec3f(0.0);
  var T = 1.0;
  let Lz = -cross(pos, photon.xyz).y;
  if (emission) {
    let velCam = L * (-w * er + uu * ep);
    let delta = acos(clamp(dot(er, normalize(velCam)), -1.0, 1.0));
    let nOrbit = cross(er, ep);
    var tvec = vec3f(nOrbit.z, 0.0, -nOrbit.x);
    let tlen = length(tvec);
    if (cinemaLook() > 0.5 && tlen < 0.055) {
      let acc = tableGrazingDisk(pos, normalize(velCam), tlen, E, Lz, time, doppler);
      col = acc.xyz; T = acc.w;
    }
    if (tlen >= 1e-3) {
      tvec = tvec / tlen;
      if (dot(tvec, ep) < 0.0) { tvec = -tvec; }
      let alpha = acos(clamp(dot(er, tvec), -1.0, 1.0));
      let look0 = sampleDeflection(e2, uu);
      let DaHit = lookupApsis(e2);
      let phiAhit = DaHit + 1.57079632679;
      var sg = sign(w);
      if (sg == 0.0) { sg = -1.0; }
      var phi = look0.y + select(delta, PI - delta, sg > 0.0) + sg * alpha;
      let phi0 = (phi % PI + PI) % PI;
      let ui0 = lookupInverseRadius(e2, phi0);
      if (phi0 < phiAhit) {
        let side = sg * (ui0.x - uu);
        if (side > 1e-3 || (side > -1e-3 && alpha < delta)) {
          let r = 1.0 / max(ui0.x, 1e-8);
          if (r >= DISK_IN && r <= DISK_OUT) {
            let phiOut = alpha + phi - phi0;
            let wHit = sg * sqrt(max(0.0, e2 - ui0.x * ui0.x * (1.0 - ui0.x)));
            hitDelay = tableDelay(1.0/uu,r,look0.x,ui0.y,sg);
            let acc = tableApplyHit(col, T, (er * cos(phiOut) + ep * sin(phiOut)) / max(ui0.x, 1e-8), E, Lz, time, doppler, phiOut, tableHitDir(er, ep, phiOut, ui0.x, wHit));
            col = acc.xyz; T = acc.w;
          }
        }
      }
      phi = 2.0 * phiAhit - phi;
      let phi1 = (phi % PI + PI) % PI;
      let ui1 = lookupInverseRadius(e2, phi1);
      if (e2 < SCH_MU && sg > 0.0 && phi1 < phiAhit) {
        let r = 1.0 / max(ui1.x, 1e-8);
        if (r >= DISK_IN && r <= DISK_OUT) {
          let phiOut = alpha + phi - phi1;
          let wHit = -sg * sqrt(max(0.0, e2 - ui1.x * ui1.x * (1.0 - ui1.x)));
          let ua = schUApsis(e2);
          // Where the turning point is covered by the inverse table, both
          // legs meet at the very same interpolated time and radius.
          let coverage = min(PI,phiUb(e2)) - phiAhit;
          let join = smoothstep(0.0,0.12,coverage);
          let turn = mix(vec2f(ua,sampleDeflection(e2,ua).x),
            lookupInverseRadius(e2,phiAhit),join);
          let fa = turn.y;
          hitDelay = tableDelay(1.0/uu,1.0/turn.x,look0.x,fa,1.0) + tableDelay(1.0/turn.x,r,fa,ui1.y,-1.0);
          let acc = tableApplyHit(col, T, (er * cos(phiOut) + ep * sin(phiOut)) / max(ui1.x, 1e-8), E, Lz, time, doppler, phiOut, tableHitDir(er, ep, phiOut, ui1.x, wHit));
          col = acc.xyz; T = acc.w;
        }
      }
    }
  }
  if (cinemaLook() > 0.5 && emission && rMin < 1.542 && rMin > 1.502 * 0.985) {
    let pr = exp(-pow((rMin - 1.502) * 110.0, 2.0));
    col += paintPhotonRing(pr * 0.95, T);
  }
  if (captured) { return TraceResult(col, pos, photon.xyz, vec4f(1.0, 0.0, 0.0, 0.0)); }
  if (T < 0.012) { return TraceResult(col, pos, photon.xyz, vec4f(3.0, 0.0, 0.0, 0.0)); }
  let look = sampleDeflection(e2, uu);
  let Da = lookupApsis(e2);
  let uEsc = 1.0 / 80.0;
  let lookEsc = sampleDeflection(e2, uEsc);
  let wInEsc = sqrt(max(1e-16, e2 - uEsc * uEsc * (1.0 - uEsc)));
  let phiA = Da + 1.57079632679;
  let phiCam = look.y + atan2(uu, max(abs(w), 1e-12));
  let phiEscIn = lookEsc.y + atan2(uEsc, wInEsc);
  let phiSky = 2.0 * phiA - phiEscIn - phiCam;
  let c = cos(phiSky); let sn = sin(phiSky);
  let rhat = er * c + ep * sn;
  let phat = -er * sn + ep * c;
  let ww = -sqrt(max(0.0, e2 - uEsc * uEsc * (1.0 - uEsc)));
  let vel = normalize(-ww * rhat + uEsc * phat);
  let point = rhat * 80.0;
  let p = L * uEsc * phat + ((-L * ww - uEsc * E) / max(1.0 - uEsc, 1e-5)) * rhat;
  if (T > 0.008) { col += background(vel, u.rot0_sky.w, rMin, T, E); }
  return TraceResult(col, point, p, vec4f(2.0, 0.0, 0.0, 0.0));
}

fn traceSchwarzschildSky(pos: vec3f, photon: vec4f, time: f32, doppler: f32, steps: f32, emission: bool) -> TraceResult {
  var vel=kerrVel(pos,photon.xyz,photon.w,0.0);
  let er=normalize(pos); let angular=cross(pos,vel);
  let L=length(angular); let E=photon.w; let Lz=-cross(pos,photon.xyz).y;
  let Ln=dot(cross(pos,photon.xyz),probeNormal());
  if (L < 2e-5) {
    let inward=dot(pos,vel)<0.0;
    var color=vec3f(0.0);
    if (!inward) { color=background(normalize(vel),u.rot0_sky.w,length(pos),1.0,E); }
    return TraceResult(color,pos,photon.xyz,vec4f(select(2.0,1.0,inward),0.0,0.0,0.0));
  }
  let ep=normalize(cross(angular,pos));
  var s=vec2f(1.0/length(pos),-dot(vel,er)/L);
  let e2Table=s.y*s.y+s.x*s.x*(1.0-s.x);
  // The probe needs the ray at every point: integrate instead of the tables.
  if (tableOn() > 0.5 && !(emission && probeOn()) && (!emission || cinemaLook() > 0.5 || !schEquatorial(er, ep))) {
    return tableSchwarzschildSky(pos, photon, er, ep, s, L, time, doppler, emission);
  }
  let initialOrbitEnergy=dot(s,s)-s.x*s.x*s.x;
  var elapsed = traceElapsed0;
  var phi=0.0; var nextH=0.058; var rMin=length(pos); var Tr=1.0;
  var status=0.0; var attempts=0.0; var accepted=0.0;
  let budget=min(640.0,max(96.0,steps*2.0));
  let tolerance=2e-7*pow(130.0/max(steps,48.0),2.0);
  var col=vec3f(0.0); var point=pos;
  if (emission && cinemaLook() > 0.5) {
    let inclination = length(cross(er, ep).xz);
    if (inclination < 0.055) {
      let acc = tableGrazingDisk(pos, normalize(vel), inclination, E, Lz, time, doppler);
      col = acc.xyz; Tr = acc.w;
    }
  }
  for (var i=0; i<640; i++) {
    if (f32(i)>=budget) { break; }
    attempts=f32(i+1);
    if (s.x >= 1.0/1.008) { status=1.0; break; }
    if (s.x <= 1.0/80.0 && s.y < 0.0) { status=2.0; break; }
    var h=min(nextH,0.16);
    if (emission && s.x>1.0/10.0 && abs(point.y)*s.x<0.20) { h=min(h,0.032); }
    var trial=orbitTrial(s,h);
    let error=trial.z/tolerance;
    if (!all(abs(trial)<vec3f(1e30))) { status=4.0; break; }
    nextH=h*clamp(0.85*pow(max(error,1e-6),-0.2),0.2,2.5);
    if (error>1.0) { continue; }
    if (trial.x<=1.0/80.0 && trial.y<0.0) {
      var escapeH=h*clamp((s.x-1.0/80.0)/max(s.x-trial.x,1e-12),0.0,1.0);
      for (var j=0; j<3; j++) {
        trial=orbitTrial(s,escapeH);
        escapeH=clamp(escapeH-(trial.x-1.0/80.0)/min(trial.y,-1e-8),0.0,h);
      }
      h=escapeH; trial=orbitTrial(s,h); status=2.0;
    }
    // Integrate the regular remainder at the midpoint. The radial part
    // integrates exactly even when a far-camera step spans several Rs.
    let mid = s + 0.5*h*orbitDeriv(s);
    let radialSign = select(-1.0, 1.0, mid.y >= 0.0);
    let r0 = 1.0/s.x; let r1 = 1.0/max(trial.x,1e-6);
    let logTerm = log(max(r0-1.0,1e-6)/max(r1-1.0,1e-6));
    segmentStart = elapsed;
    segmentDuration = h/(sqrt(e2Table)+abs(mid.y)) + radialSign*(r0-r1+logTerm) + logTerm;
    elapsed += segmentDuration;
    phi+=h; s=trial.xy; accepted+=1.0;
    rMin=min(rMin,1.0/max(s.x,1e-8));
    let nextPoint=(er*cos(phi)+ep*sin(phi))/max(s.x,1e-8);
    if (emission) {
      // A body in this step hides the disk behind it.
      var end=nextPoint;
      let full=segmentDuration;
      if (probeOn()) {
        let front=probeEntry(point,nextPoint);
        if (front<1.0) { end=mix(point,nextPoint,front); segmentDuration*=front; }
      }
      let acc=schDiskHit(col,Tr,point,end,E,Lz,time,doppler,phi);
      segmentDuration=full;
      col=acc.xyz; Tr=acc.w;
      let pr=probeHit(col,Tr,point,nextPoint,E,Ln,time,doppler);
      col=pr.xyz; Tr=pr.w;
    }
    point=nextPoint;
    if (Tr<0.012) { status=3.0; break; }
    if (status==2.0) { break; }
  }
  let rhat=er*cos(phi)+ep*sin(phi); let phat=-er*sin(phi)+ep*cos(phi);
  vel=L*(-s.y*rhat+s.x*phat);
  let p=L*s.x*phat+((-L*s.y-s.x*E)/max(1.0-s.x,1e-5))*rhat;
  if (cinemaLook() > 0.5 && emission && status>0.0 && status<4.0) {
    let rph = 1.502;
    if (rMin<rph+0.04 && rMin>rph*0.985) {
      let pr=exp(-pow((rMin-rph)*110.0,2.0));
      col += paintPhotonRing(pr * 0.95, Tr);
    }
  }
  if (status==2.0 && Tr>0.008) { col+=background(normalize(vel),u.rot0_sky.w,rMin,Tr,E); }
  let drift=(dot(s,s)-s.x*s.x*s.x-initialOrbitEnergy)/max(abs(initialOrbitEnergy),1e-8);
  return TraceResult(col,point,p,vec4f(status,attempts,accepted,drift));
}

// Same transfer as hitPlane/hitKerrDisk, for one cached layer.
fn rcLayer(d: vec4f, kTau: f32, kEmit: f32, col: vec3f, T: f32) -> vec4f {
  if (kTau == 0.0) { return vec4f(col, T); }
  let c = clamp(d.w, 0.0, 1.0);
  let tau = select(d.w * mix(0.50, 1.05, c) * (-kTau), d.w * mix(0.55, 1.15, c) * kTau, kTau > 0.0);
  return vec4f(col + T * d.xyz * (1.0 - exp(-tau)) * kEmit, T * exp(-tau));
}
// Sixteen uints: terminal radiance and ring, six positions in unorm16 pairs,
// six (g, kTau) half pairs, and two packed triples of kEmit in hundredths.
const RC_XZ = 19.0;
// The material repeats every six time units. Store that phase alongside
// each position, using the same attachment budget for both cache layouts.
fn packTimedPosition(p: vec2f, delay: f32) -> u32 {
  let xy = vec2u(round(clamp(p/RC_XZ+0.5,vec2f(0),vec2f(1))*4095.0));
  let phase = u32(round(fract(delay/MATERIAL_PERIOD)*256.0)) & 255u;
  return xy.x | (xy.y<<12u) | (phase<<24u);
}
// Ring strength is nonnegative. Its half-float sign bit in q0.y records
// whether the ray crossed the disk, in both full and compact cache layouts.
const RC_HAS_DISK = 0x80000000u;
fn rcWrite(col: vec3f) -> CacheOut {
  var layers: array<u32, 6> = array<u32, 6>();
  var points: array<u32, 6> = array<u32, 6>();
  var emit: array<f32, 6> = array<f32, 6>();
  for (var L = 0; L < 6; L++) {
    if (rcPath[L] <= 0.0) { continue; }
    let src = rcSrc[L];
    let wSum = max(src.y, 1e-30);
    var g = clamp(src.z/wSum, 0.18, 2.15);
    var kTau = rcPath[L];
    var e = src.x/wSum;
    var point = rcPoint[L];
    if (rcSign < 0.0) {
      if (L == 5 && rcLast.w > 0.0) {
        let m = rcLast.xyz/rcLast.w;
        let edge = diskR(vec3f(m.x, 0.0, m.y))/diskIn();
        point = mix(point, m, smoothstep(1.05, 1.25, edge));
      }
      let din = diskIn();
      let R = max(diskR(vec3f(point.x, 0.0, point.y)), din);
      kTau = rcExt[L]/max(rcExtinction(R, din), 1e-6);
      e = src.x/(wSum*max(rcSource(R, din, g), 1e-6));
    } else if (L % 2 == 1 && rcPath[L-1] > 0.0) {
      // A back layer keeps the shift of its front layer.
      g = clamp(rcSrc[L-1].z/max(rcSrc[L-1].y, 1e-30), 0.18, 2.15);
    }
    kTau = clamp(select(0.0, kTau, kTau == kTau), 0.0, 65000.0);
    e = clamp(select(0.0, e, e == e), 0.0, 2.55);
    layers[L] = pack2x16float(vec2f(g, rcSign*kTau));
    points[L] = packTimedPosition(point.xy, point.z);
    emit[L] = e;
  }
  // The fourth byte holds log2(rayAlong)/8 for Kerr Cinema.
  let along = select(0.0, rcAlong.x/max(rcAlong.y, 1e-30)/8.0, rcSign < 0.0);
  let emitFront = vec4f(emit[0], emit[2], emit[4], clamp(along, 0.0, 1.0)*2.55);
  let emitBack = vec4f(emit[1], emit[3], emit[5], 0.0);
  let safeCol = select(vec3f(0.0), clamp(col, vec3f(0.0), vec3f(65000.0)), col == col);
  let safeRing = select(0.0, clamp(rcRing, 0.0, 65000.0), rcRing == rcRing);
  let terminal = pack2x16float(vec2f(safeCol.b, safeRing)) | select(0u, RC_HAS_DISK, rcCount > 0);
  return CacheOut(
    vec4u(pack2x16float(safeCol.rg), terminal, points[0], points[1]),
    vec4u(points[2], points[3], points[4], points[5]),
    vec4u(layers[0], layers[1], layers[2], layers[3]),
    vec4u(layers[4], layers[5], pack4x8unorm(emitFront/2.55), pack4x8unorm(emitBack/2.55)));
}

// ---- E1 prototype: point stars lensed through the screen Jacobian ----
// Each cell stores its candidate stars in the coordinate system of its own
// cube face. Each star is projected to pixels with the inverse Jacobian of
// the escape direction and spread on a normalized Gaussian PSF; dividing by
// the source solid angle of the pixel yields the lensing amplification.
const STAR_SIGMA = 0.55;
const STAR_REACH = 2.2;
const STAR_MAX_EXT = 2.5;
const STAR_NEAR_EXT = 1.3;
const STAR_TIGHT_EXT = 0.6;
const STAR_FLUX = 3.7649e-5;
fn pointStarsOn() -> bool {
  return u.stars.x > 0.5;
}
// Absolute record addresses use the 256-by-256 atlas layout.
fn readStarEntry(address: u32) -> vec4u {
  let cell = vec2i(i32(address & 255u), i32((address >> 8u) & 255u));
  return textureLoad(starGrid, cell, i32(address >> 16u), 0);
}
fn pointStarChroma(address: u32, g: f32) -> vec3f {
  let rest = bitcast<vec4f>(readStarEntry(address));
  if (g == 1.0) { return rest.rgb; }
  // The atlas stores inverse temperature, the rest numerator and luminance.
  let thermal = bitcast<vec4f>(readStarEntry(address + 1u));
  let x = SKY_BANDS*rest.w;
  let shifted = thermal.rgb*exp((x.r-x)/g)/(1.0-exp(-x/g));
  return shifted * (thermal.w/max(dot(shifted, SKY_LUMA), 1e-30));
}
// Resolve the deferred sky. Call only from an entry point, in
// uniform control flow: it differentiates the escape direction across the quad.
fn skyQuadStars(footprintScale: f32) -> vec3f {
  if (!pointStarsOn()) { return vec3f(0.0); }
  let hit = select(0.0, 1.0, gSkyW > 0.0);
  let D = gSkyDir;
  let dDx = dpdxFine(D);
  let dDy = dpdyFine(D);
  let hx = dpdxFine(hit);
  let hy = dpdyFine(hit);
  var seam = 0.0;
  if (!schwarzschildOnly && u.flags.x > 0.5) { seam = dpdxFine(kerrOn()); }
  if (hit < 0.5) { return vec3f(0.0); }
  let n = 256.0; // Fixed by the atlas record layout in readStarEntry.
  // Project D and both offset directions onto the same cube face. Each
  // vector below holds one coordinate for all three directions.
  let neighbourX = D + dDx;
  let neighbourY = D + dDy;
  var faceX: vec3f;
  var faceY: vec3f;
  var normal: vec3f;
  let worldX = vec3f(D.x, neighbourX.x, neighbourY.x);
  let worldY = vec3f(D.y, neighbourX.y, neighbourY.y);
  let worldZ = vec3f(D.z, neighbourX.z, neighbourY.z);
  let ad = abs(D);
  var f: i32;
  if (ad.x >= max(ad.y, ad.z)) {
    let negative = D.x <= 0.0;
    f = select(0, 1, negative);
    normal = select(worldX, -worldX, negative);
    faceX = select(-worldZ, worldZ, negative);
    faceY = worldY;
  } else if (ad.y >= ad.z) {
    let negative = D.y <= 0.0;
    f = select(2, 3, negative);
    normal = select(worldY, -worldY, negative);
    faceX = worldX;
    faceY = select(-worldZ, worldZ, negative);
  } else {
    let negative = D.z <= 0.0;
    f = select(4, 5, negative);
    normal = select(worldZ, -worldZ, negative);
    faceX = select(worldX, -worldX, negative);
    faceY = worldY;
  }
  let reciprocal = 1.0 / max(normal, vec3f(1e-6));
  faceX *= reciprocal;
  faceY *= reciprocal;
  let uvD = vec2f(faceX.x, faceY.x);
  let jx = vec2f(faceX.y, faceY.y) - uvD;
  let jy = vec2f(faceX.z, faceY.z) - uvD;
  let ext = abs(jx) + abs(jy);
  let det = jx.x*jy.y - jx.y*jy.x;
  let invalidQuad = hx != 0.0 || hy != 0.0 || seam != 0.0 || abs(det) < 1e-16;
  let extentCells = max(ext.x, ext.y)*(0.5*n*STAR_REACH);
  let pointWeight = 1.0 - smoothstep(0.6*STAR_MAX_EXT, STAR_MAX_EXT, extentCells);
  let keep = select(pointWeight, 0.0, invalidQuad);
  var baked = vec3f(0.0);
  if (keep < 1.0) {
    baked = skyChroma(fullSky(D, gSkyLod, gSkyBlur), gSkyShift)*gSkyW;
  }
  if (keep <= 0.0) { return baked; }
  // Filter the diffuse cube by the largest singular value of the UV Jacobian.
  // This includes shear and uses the actual diffuse face size in texels.
  // In two dimensions the largest singular value equals half the sum below.
  let orthogonal = vec2f(-jy.y, jy.x);
  let width = 0.5*footprintScale*(length(jx+orthogonal)+length(jx-orthogonal));
  let texels = width * 0.5 * u.stars.y;
  let lod = log2(max(texels, 1.0));
  let diff = textureSampleLevel(skyDiff, skySamp, D, lod);
  let gain = keep*gSkyW;
  let sky = baked*(1.0-keep)+skyChroma(diff, gSkyShift)*gain;
  // ?pstars=2 shows the diffuse background without adding the points.
  if (u.stars.z > 0.5) { return sky; }
  let area = cross(dDx, dDy);
  let minArea = u.stars.w;
  let inverseOmega = inverseSqrt(max(dot(area, area), minArea*minArea));
  let inv = mat2x2f(vec2f(jy.y, -jx.y), vec2f(-jy.x, jx.x)) * (1.0/det);
  let cell = clamp(vec2i((uvD*0.5 + 0.5)*n), vec2i(0), vec2i(i32(n) - 1));
  var entry = textureLoad(starGrid, cell, f, 0);
  // The header stores the first candidate and three list lengths. Tight
  // candidates prefix the near ones, which prefix the rest, so every
  // footprint uses the same tail address. A tight count of 15 means "use near".
  let addressMask = 0x00ffffffu;
  let tightCount = (entry.z >> 20u) & 15u;
  // Lists need the bounding box of the reach ellipse, whose half-widths are
  // the row norms of the Jacobian; extentCells (L1 rows) can be sqrt(2) wider.
  let box = sqrt(vec2f(jx.x*jx.x + jy.x*jy.x, jx.y*jx.y + jy.y*jy.y));
  let listCells = max(box.x, box.y)*(0.5*n*STAR_REACH);
  var count = select(entry.w >> 24u, entry.z >> 24u, listCells <= STAR_NEAR_EXT);
  if (listCells <= STAR_TIGHT_EXT && tightCount < 15u) { count = tightCount; }
  if (count == 0u) { return sky; }
  var tail = entry.w & addressMask;
  let k2 = 0.5/(STAR_SIGMA*STAR_SIGMA);
  var sum = vec3f(0.0);
  var i = 0u;
  loop {
    let starUv = bitcast<vec2f>(entry.xy);
    let dp = inv * (starUv - uvD);
    let r2 = dot(dp, dp);
    if (r2 <= STAR_REACH*STAR_REACH) {
      sum += pointStarChroma(entry.z & 0x000fffffu, gSkyShift) * exp(-k2*r2);
    }
    i++;
    if (i >= count) { break; }
    entry = readStarEntry(tail);
    tail++;
  }
  return sky + sum*((k2/PI)*STAR_FLUX*inverseOmega*gain);
}

@fragment fn fs(inp: FSIn) -> @location(0) vec4f {
  gUvX = inp.uv.x;
  let res = u.res_time_steps.xy;
  let time = u.res_time_steps.z;
  let steps = u.res_time_steps.w;
  let camPos = u.camPos_focal.xyz;
  let focal = u.camPos_focal.w;
  let skyGain = u.rot0_sky.w;
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  let lensing = select(u.rot1_physx.w, 1.0, kerrCinemaSingle || schwarzschildCinemaTable);
  let doppler = u.rot2_physy.w;
  let jitter = u.jitter_pad.xy;
  let beta = u.beta_pad.xyz;
  let jets = select(u.beta_pad.w, 0.0, kerrCinemaSingle);

  // Camera coordinates point upward, unlike top-left texture coordinates.
  var uv = (vec2f(inp.uv.x, 1.0-inp.uv.y)*2.0-1.0) + jitter;
  uv.x *= res.x/res.y;

  var pos = camPos;
  let nCam = normalize(vec3f(uv, -focal));
  // A camera in the wormhole chart: the ray ends in the other universe, or
  // carries on from the far mouth (E6).
  var photon: vec4f;
  var home = false;
  var col = vec3f(0.0);
  if (wormChart()) {
    let e = ellisChart(camPos, normalize(camRot*nCam));
    if (!e.ok || e.home) {
      home = true;
      if (e.ok) { col = homeSky(e.dir, 1.0, 1.0); }
      photon = vec4f(0.0, 0.0, -1.0, 1.0);
    } else {
      pos = e.pos;
      photon = launchAlong(e.dir, pos);
      traceElapsed0 = e.path;
    }
  } else {
    photon = launchPhoton(nCam, camRot, pos, beta);
  }
  var vel = kerrVel(pos,photon.xyz,photon.w,select(0.0,u.jitter_pad.w*0.5,kerrOn()>0.5));
  var E = photon.w;
  var Lz = -cross(pos,photon.xyz).y;

  let dither0 = fract(dot(inp.uv*res + jitter*37.0, vec2f(0.06711, 0.005837)));
  let bundled = !kerrCinemaSingle && !schwarzschildOnly && u.flags.y > 0.5 && lensing >= 0.5 && !wormChart();

  // A ray that leaves the wormhole's far mouth carries on in a new pass.
  var scale = 1.0;
  for (var leg = 0; leg < 3; leg++) {
    if (home) { break; }
    var c = vec3f(0.0);
    if (lensing < 0.5) {
      var Tr = 1.0;
      if (abs(vel.y) > 1e-6) {
        let tHit = -pos.y / vel.y;
        // A body nearer than the disk hides it.
        segmentStart = traceElapsed0; segmentDuration = 120.0;
        var front = 1e30;
        if (probeOn()) { front = probeEntry(pos, pos + normalize(vel)*120.0)*120.0; }
        if (tHit > 0.0 && tHit*length(vel) < front) {
          let hit = pos + vel*tHit;
          segmentDuration = distance(pos, hit);
          let acc = hitPlane(c, Tr, pos, hit - vec3f(0.0, sign(pos.y)*1e-4, 0.0), E, Lz, time, doppler, 0.0, 0.0);
          c = acc.xyz; Tr = acc.w;
        }
      }
      // Straight rays: coordinate delay is the distance travelled.
      segmentStart = traceElapsed0; segmentDuration = 120.0;
      let pr = probeHit(c, Tr, pos, pos + normalize(vel)*120.0, E, dot(cross(pos, photon.xyz), probeNormal()), time, doppler);
      c = pr.xyz; Tr = pr.w;
      if (Tr>0.008) { c+=background(normalize(vel),skyGain,length(pos),Tr,E); }
    } else if (kerrOn() > 0.5) {
      if (!bundled) {
        c = traceKerrSky(pos, photon, dither0, time, doppler, steps, jets,true).color;
      }
    } else {
      c = traceSchwarzschildSky(pos,photon,time,doppler,steps,true).color;
    }
    col += scale*c;
    if (!wormNext || leg == 2) { break; }
    wormNext = false;
    scale *= wormT;
    pos = wormX;
    photon = wormK*launchAlong(wormD, pos);
    vel = kerrVel(pos,photon.xyz,photon.w,select(0.0,u.jitter_pad.w*0.5,kerrOn()>0.5));
    E = photon.w;
    Lz = -cross(pos,photon.xyz).y;
    traceElapsed0 = wormTime;
    gSkyW = 0.0;
  }
  gSkyW *= scale;
  wormNext = false;
  traceElapsed0 = 0.0;
  col += skyQuadStars(1.0);
  // Kerr 2x2 bundles: four sub-rays per pixel. Derivatives need uniform flow,
  // and kerrOn() varies per pixel in comparison, so loop outside its branch.
  // Neighbouring sub-rays give a one-pixel Jacobian for the point-star PSF.
  // Each sub-ray filters the diffuse cube for its own half-pixel footprint.
  if (bundled) {
    let kerrPixel = kerrOn() > 0.5;
    let px = 2.0 / max(res.y, 8.0);
    var acc = vec3f(0.0);
    for (var k = 0u; k < 4u; k++) {
      // Clear the sky globals so a captured or non-Kerr sub-ray adds no star.
      gSkyW = 0.0;
      if (kerrPixel) {
        let ox = select(-0.25, 0.25, (k & 1u) != 0u);
        let oy = select(-0.25, 0.25, (k & 2u) != 0u);
        var start = pos;
        var pk = launchPhoton(normalize(vec3f(uv + vec2f(ox, oy)*px, -focal)), camRot, pos, beta);
        var subScale = 1.0;
        for (var leg = 0; leg < 3; leg++) {
          acc += subScale*traceKerrSky(start, pk, fract(dither0 + f32(k)*0.37), time, doppler, steps, jets,true).color;
          if (!wormNext || leg == 2) { break; }
          wormNext = false;
          subScale *= wormT;
          start = wormX;
          pk = wormK*launchAlong(wormD, start);
          traceElapsed0 = wormTime;
          gSkyW = 0.0;
        }
        gSkyW *= subScale;
        wormNext = false;
        traceElapsed0 = 0.0;
      }
      acc += skyQuadStars(0.5);
    }
    col += acc * 0.25;
  }
  return vec4f(min(col, vec3f(65504.0)), 1.0);
}

// Keep cache entry points after fs: diagnostic tools replace fs and its tail.
fn rcTraceRay(inp: FSIn) -> vec3f {
  rcTrace = true;
  gUvX = inp.uv.x;
  let res = u.res_time_steps.xy;
  let time = u.res_time_steps.z;
  let steps = u.res_time_steps.w;
  let camPos = u.camPos_focal.xyz;
  let focal = u.camPos_focal.w;
  let skyGain = u.rot0_sky.w;
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  let lensing = u.rot1_physx.w;
  let doppler = u.rot2_physy.w;
  let jitter = u.jitter_pad.xy;
  let beta = u.beta_pad.xyz;
  let jets = u.beta_pad.w;

  // Camera coordinates point upward, unlike top-left texture coordinates.
  var uv = (vec2f(inp.uv.x, 1.0-inp.uv.y)*2.0-1.0) + jitter;
  uv.x *= res.x/res.y;

  var pos = camPos;
  let nCam = normalize(vec3f(uv, -focal));
  let photon = launchPhoton(nCam, camRot, pos, beta);
  var vel = kerrVel(pos,photon.xyz,photon.w,select(0.0,u.jitter_pad.w*0.5,kerrOn()>0.5));
  let E = photon.w;
  let Lz = -cross(pos,photon.xyz).y;

  var col = vec3f(0.0);
  var Tr = 1.0;
  var traced = false;

  if (lensing < 0.5) {
    if (abs(vel.y) > 1e-6) {
      let tHit = -pos.y / vel.y;
      if (tHit > 0.0) {
        let hit = pos + vel*tHit;
        segmentDuration = distance(pos, hit);
        let acc = hitPlane(col, Tr, pos, hit - vec3f(0.0, sign(pos.y)*1e-4, 0.0), E, Lz, time, doppler, 0.0, 0.0);
        col = acc.xyz; Tr = acc.w;
      }
    }
  } else if (kerrOn() > 0.5) {
    {
      let dither0 = fract(dot(inp.uv*res + jitter*37.0, vec2f(0.06711, 0.005837)));
      // Cache holds a single ray per pixel; 2x2 bundles are disabled.
      col = traceKerrSky(pos, photon, dither0, time, doppler, steps, jets,true).color;
    }
    traced = true;
  } else {
    col = traceSchwarzschildSky(pos,photon,time,doppler,steps,true).color;
    traced = true;
  }

  if (!traced && Tr>0.008) { col+=background(normalize(vel),skyGain,length(pos),Tr,E); }
  return min(col + skyQuadStars(1.0), vec3f(65504.0));
}

@fragment fn fsCacheTrace(inp: FSIn) -> CacheOut {
  let col = rcTraceRay(inp);
  return rcWrite(col);
}

struct CompactCacheOut {
  @location(0) q0: vec4u,
  @location(1) q1: vec4u,
  @location(2) q2: vec4u,
}
@fragment fn fsCompactCacheTrace(inp: FSIn) -> CompactCacheOut {
  let col = rcTraceRay(inp);
  let q = rcWrite(col);
  return CompactCacheOut(q.q0, vec4u(q.q1.xy, q.q3.zw), q.q2);
}

// Storage-buffer cache for devices limited to 32 color bytes per sample
// (WebGPU and downlevel defaults, e.g. the shared GPUI Fast device). q0
// stays a color target; q1..q3 go to three buffers of one vec4u per pixel,
// so a 3840x2160 cache keeps each binding under 128 MiB. Rows are
// u.res_time_steps.x pixels wide, the scene size shared by both passes.
@group(2) @binding(0) var<storage, read_write> rcStore1: array<vec4u>;
@group(2) @binding(1) var<storage, read_write> rcStore2: array<vec4u>;
@group(2) @binding(2) var<storage, read_write> rcStore3: array<vec4u>;
@group(2) @binding(3) var<storage, read> rcStoreRead1: array<vec4u>;
@group(2) @binding(4) var<storage, read> rcStoreRead2: array<vec4u>;
@group(2) @binding(5) var<storage, read> rcStoreRead3: array<vec4u>;
fn rcStoreIndex(fragPos: vec4f) -> u32 {
  let px = vec2u(fragPos.xy);
  return px.y*u32(u.res_time_steps.x) + px.x;
}
@fragment fn fsStoreCacheTrace(inp: FSIn, @builtin(position) fragPos: vec4f) -> @location(0) vec4u {
  let q = rcWrite(rcTraceRay(inp));
  let i = rcStoreIndex(fragPos);
  if (i < arrayLength(&rcStore1)) {
    rcStore1[i] = q.q1; rcStore2[i] = q.q2; rcStore3[i] = q.q3;
  }
  return q.q0;
}

fn rcCompositeTerminal(q0: vec4u, acc: vec4f) -> vec4f {
  let terminal = unpack2x16float(q0.y & ~RC_HAS_DISK);
  let sky = vec3f(unpack2x16float(q0.x), terminal.x);
  let ring = photonRingLight(terminal.y, acc.w);
  return vec4f(acc.xyz + acc.w*sky + ring, 1.0);
}

fn rcShade(q0: vec4u, q1: vec4u, q2: vec4u, q3: vec4u) -> vec4f {
  let xz = array<u32, 6>(q0.z, q0.w, q1.x, q1.y, q1.z, q1.w);
  let layers = array<u32, 6>(q2.x, q2.y, q2.z, q2.w, q3.x, q3.y);
  let emitFront = unpack4x8unorm(q3.z)*2.55;
  let emitBack = unpack4x8unorm(q3.w)*2.55;
  var acc = vec4f(0.0, 0.0, 0.0, 1.0);
  let time = u.res_time_steps.z;
  let along = exp2(emitFront.w*(8.0/2.55));
  for (var k = 0; k < rcTraversals*2; k++) {
    let layer = unpack2x16float(layers[k]);
    if (layer.y == 0.0) { continue; }
    let packed = xz[k];
    let p = (vec2f(f32(packed & 4095u),f32((packed>>12u) & 4095u))/4095.0-0.5)*RC_XZ;
    let delay = f32(packed>>24u)*(MATERIAL_PERIOD/256.0);
    // Negative kTau marks the Kerr Cinema slab, sampled with the prefilter.
    rayFoot = select(0.0, cinemaFoot(p, along), layer.y < 0.0);
    let d = diskAtG(vec3f(p.x, 0.0, p.y), layer.x, time-delay);
    if (d.w >= 0.0002) {
      let emit = select(emitFront[k/2], emitBack[k/2], k % 2 == 1);
      acc = rcLayer(d, layer.y, select(1.0, emit, cinemaLook() > 0.5), acc.xyz, acc.w);
    }
  }
  rayFoot = 0.0;
  return rcCompositeTerminal(q0, acc);
}

@fragment fn fsCacheShade(inp: FSIn, @builtin(position) fragPos: vec4f) -> @location(0) vec4f {
  gUvX = inp.uv.x;
  let px = vec2i(fragPos.xy);
  let q0 = textureLoad(rcTex0, px, 0);
  if ((q0.y & RC_HAS_DISK) == 0u) {
    return rcCompositeTerminal(q0, vec4f(0.0, 0.0, 0.0, 1.0));
  }
  return rcShade(q0, textureLoad(rcTex1, px, 0),
    textureLoad(rcTex2, px, 0), textureLoad(rcTex3, px, 0));
}

@fragment fn fsCompactCacheShade(inp: FSIn, @builtin(position) fragPos: vec4f) -> @location(0) vec4f {
  gUvX = inp.uv.x;
  let px = vec2i(fragPos.xy);
  let q0 = textureLoad(rcTex0, px, 0);
  if ((q0.y & RC_HAS_DISK) == 0u) {
    return rcCompositeTerminal(q0, vec4f(0.0, 0.0, 0.0, 1.0));
  }
  let q1 = textureLoad(rcTex1, px, 0);
  return rcShade(q0, vec4u(q1.xy, 0, 0),
    textureLoad(rcTex2, px, 0), vec4u(0, 0, q1.zw));
}

@fragment fn fsStoreCacheShade(inp: FSIn, @builtin(position) fragPos: vec4f) -> @location(0) vec4f {
  gUvX = inp.uv.x;
  let q0 = textureLoad(rcTex0, vec2i(fragPos.xy), 0);
  let i = rcStoreIndex(fragPos);
  if ((q0.y & RC_HAS_DISK) == 0u || i >= arrayLength(&rcStoreRead1)) {
    return rcCompositeTerminal(q0, vec4f(0.0, 0.0, 0.0, 1.0));
  }
  return rcShade(q0, rcStoreRead1[i], rcStoreRead2[i], rcStoreRead3[i]);
}
