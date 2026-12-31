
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
// Volume noise (noise.wgsl): 16 cells a side, wraps, value and gradient.
@group(0) @binding(8) var noiseTex: texture_3d<f32>;
// Cells of a volume (noise.wgsl): billows, plates and cracks for the planets.
@group(0) @binding(11) var cellTex: texture_3d<f32>;
// Light that reaches the gas of the near disk (bakeGasLight).
@group(0) @binding(9) var gasLight: texture_3d<f32>;
// Light the clouds of that gas send to each other (bakeGasGlow).
@group(0) @binding(10) var gasGlow: texture_3d<f32>;
// Integer cache textures live in a separate group: fsCacheShade uses only
// the scene uniform from group 0 (auto layouts omit its unused sky/tables).
@group(1) @binding(0) var rcTex0: texture_2d<u32>;
@group(1) @binding(1) var rcTex1: texture_2d<u32>;
@group(1) @binding(2) var rcTex2: texture_2d<u32>;
@group(1) @binding(3) var rcTex3: texture_2d<u32>;
// The view at half the size, read by fsFill: light, then the sky behind it.
@group(1) @binding(4) var halfLight: texture_2d<f32>;
@group(1) @binding(5) var halfSky: texture_2d<u32>;
// The hole seen from a planet, kept from one picture to the next (fsHold).
struct Held {
  back0: vec4f, // rows that lead a direction of this eye to the last one; w: 1 when there is one,
  back1: vec4f, // whose turn it is among four rays,
  back2: vec4f,
  back3: vec4f, // how the camera has gone around the hole since, as a small turn;
  // w: 1 when it has not moved over its planet, high enough, nor turned
  // The same three rows for a point of the planet, in its radii from the camera;
  // w: how far the camera has moved over it along each.
  land0: vec4f,
  land1: vec4f,
  land2: vec4f,
  land3: vec4f, // the centre of the planet from this eye; w: 1 when its points can be followed
  drift: vec4f, // the speed the last eye had (beta_pad); w: how much farther from the hole it was
}
@group(1) @binding(8) var<uniform> held: Held;
@group(1) @binding(9) var heldLight: texture_2d<f32>;
@group(1) @binding(10) var heldSky: texture_2d<u32>;
@group(1) @binding(11) var freshLight: texture_2d<f32>;
@group(1) @binding(12) var freshSky: texture_2d<u32>;
// The same hole at the whole size, in the last picture.
@group(1) @binding(13) var heldWhole: texture_2d<f32>;
// How far the rays of each square of AHEAD_BLOCK pixels meet nothing (fsAhead).
@group(1) @binding(14) var heldAhead: texture_2d<f32>;
const AHEAD_BLOCK = 8;
var<private> aheadClear: f32 = 0.0; // the same for this pixel, in planet radii from the camera
override rcTraversals: i32 = 3;
override kerrCinemaSingle: bool = false;
override schwarzschildOnly: bool = false;
// With kerrCinemaSingle: the ocean planet is in the scene too.
override planetScene: bool = false;
// With planetScene: that planet is the frozen one.
override iceScene: bool = false;
// Or the desert.
override sandScene: bool = false;
// With kerrCinemaSingle: the disk is erupting (burstAt). A pipeline of its own:
// that code, even idle, slows every ray.
override burstScene: bool = false;
// With kerrCinemaSingle, among the gas: clouds that burn from inside light those
// around them, and fronts of energy cross the ring. An option, off by default.
override glowScene: bool = false;
// With kerrCinemaSingle: two holes side by side, the left one without spin.
override pairScene: bool = false;
// The Mino-time plunge test only pays for itself at spins near 1. The Kerr
// Cinema pipeline compiles it out below that (see sceneFor).
override plungeRace: bool = true;
// First of two scales (fsHalf): the sky is recorded, not added.
override skyApart: bool = false;
// Every ray of this pipeline has its hole known already (fsHoldKnown): without the
// march it compiles sooner.
override holeGiven: bool = false;
// Of two scales near a planet whose hole is kept (fsHoldHalf): the few rays that
// go around the hole and come back to the planet are left to the whole size.
override planetBefore: bool = false;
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
// Cache layers in ray order (see rcRecord and rcRuns). Each holds the point
// where its material is read (x, z, delay), its path weight, and its
// (brightness, 1, g) weighted by path.
var<private> rcPoint: array<vec3f, 6> = array<vec3f, 6>();
var<private> rcPath: array<f32, 6> = array<f32, 6>();
var<private> rcSrc: array<vec3f, 6> = array<vec3f, 6>();
var<private> rcCurrent: i32 = -1;
// Sign of the recorded kTau: negative for the Kerr Cinema slab.
var<private> rcSign: f32 = 1.0;
var<private> rcCount: i32 = 0;
// Kerr Cinema material noise is prefiltered over rayFoot, the length of ray
// along which the slab holds its density at the sample, projected onto the
// disk plane: one sample per step otherwise aliases the fine noise along a
// grazing ray, which shows as streaks from one pixel to the next. rayAlong is
// the projected length per unit of slab thickness, |ray.xz|/|ray.y|; the ray
// cache stores its mean over three layers.
var<private> rayFoot: f32 = 0.0;
var<private> rayAlong: f32 = 1.0;
var<private> rcAlong: array<vec2f, 2> = array<vec2f, 2>();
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
  if (kerrCinemaSingle) { return 1.0; }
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
  return u.flags.w;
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
  if (pointStarsOn() || skyApart) {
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
fn diskNoise(r: f32, xz: vec2f, t: f32, octaves: f32, close: f32) -> vec2f {
  let LANE_FLOOR = select(0.14, 0.24, cinemaLook() > 0.5);
  const LANE_CREST = 1.28;
  const LANE_EDGE0 = 0.30;
  const LANE_EDGE1 = 0.70;
  const FILAMENT_MEAN = 1.25;
  const FILAMENT_CONTRAST = 2.40;
  let LANE_MEAN = 0.5*(LANE_FLOOR + LANE_CREST);
  if (octaves <= 0.0) { return vec2f(LANE_MEAN*FILAMENT_MEAN, LANE_MEAN); }
  let track = gasTrack(xz, r);
  let Kphi = 8.0 / (2.0*PI);
  let cycle = fract(t/MATERIAL_PERIOD);
  var n = 0.0;
  var sheetSum = 0.0;
  for (var k=0; k<2; k++) {
    // A phase has zero weight when it wraps; the two triangular weights sum to 1.
    let phase = fract(cycle + f32(k)*0.5);
    let weight = 1.0 - abs(2.0*phase - 1.0);
    if (weight <= 0.0) { continue; }
    var q = vec2f((track.lr + track.sink*(phase*MATERIAL_PERIOD))*10.0, track.turn - track.spin*(phase*MATERIAL_PERIOD))*Kphi;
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
// The tracer of this pixel. Cinema always takes Kerr's, the one that has gas: a
// hole that does not turn is Kerr's of zero spin.
fn kerrOn() -> f32 {
  if (kerrCinemaSingle) { return 1.0; }
  if (schwarzschildOnly) { return 0.0; }
  if (cinemaLook() > 0.5) { return 1.0; }
  if (u.flags.x > 0.5) { return select(0.0, 1.0, gUvX >= 0.5); }
  return u.jitter_pad.z;
}
// Spin of the hole of this pixel: in comparison, the one on the left stands still.
fn spinOn() -> f32 {
  if (kerrCinemaSingle && !pairScene) { return u.jitter_pad.w; }
  if (schwarzschildOnly || ((pairScene || u.flags.x > 0.5) && gUvX < 0.5)) { return 0.0; }
  return u.jitter_pad.w;
}
fn coneWidth() -> f32 {
  return (2.0 / max(u.camPos_focal.w * max(u.res_time_steps.y, 8.0), 1.0)) * max(length(camWorld()), 1.0);
}
fn pixAng() -> f32 {
  return 2.0 / max(u.camPos_focal.w * max(u.res_time_steps.y, 8.0), 1.0);
}
// 1 where little work is asked for (quality Low) or the picture is small, in
// motion or on a weak GPU: matter is then read as if pixels were twice as wide
// (readAng), marched in longer steps, and filled more freely (fsFill). What is
// left is spent on more pixels, which show more.
fn thrift() -> f32 {
  return max(1.0 - smoothstep(82.0, 98.0, u.res_time_steps.w), 1.0 - smoothstep(300.0, 440.0, u.res_time_steps.y));
}
fn readAng() -> f32 { return pixAng()*(1.0 + thrift()); }
fn skyFoot(D0: vec3f, rMin: f32) -> f32 {
  let pix = pixAng();
  var foot = pix;
  let rph = rPhoton(spinOn());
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
// Kerr keeps the probe equatorial: only there does a circular orbit stay a
// circle. The planet's orbit is tilted in both metrics, so that its sky shows
// the disk from above, then from below; the drift of its nodes in Kerr, about
// 1% of a turn per orbit at 12 Rs, is left out.
const PROBE_REST = vec4f(0.80, 0.90, 1.00, 0.709); // ~8000 K, see skyChroma
const PROBE_GAIN = 9.0;
fn probeOn() -> bool {
  return planetScene || (!kerrCinemaSingle && u.probe.x > 0.5);
}
const PLANET_PHASE = 0.6; // at time 0, from the ascending node: above the disk
fn probeInclination() -> f32 {
  return select(u.probe.z, 0.0, spinOn() > 0.0 && !planetOn());
}
fn probeNormal() -> vec3f {
  // Angular velocity direction; -y at zero inclination, like the disk.
  let i = probeInclination();
  return vec3f(0.0, -cos(i), sin(i));
}
fn probeCenter(t: f32) -> vec3f {
  if (wormOn()) { return wormMouth(); }
  let r = u.probe.y;
  let a = 0.5*spinOn();
  // Same prograde frequency as the disk (diskG): Omega = sqrt(M)/(r^1.5 + a sqrt(M)).
  let Omega = 1.0 / (pow(r, 1.5)/0.70710678118 + a);
  let ph = Omega*t + select(0.0, PLANET_PHASE, planetOn());
  let i = probeInclination();
  // Kerr-Schild Cartesian radius of an equatorial BL circle is sqrt(r^2+a^2).
  return sqrt(r*r + a*a) * (vec3f(cos(ph), 0.0, 0.0) + vec3f(0.0, sin(i), cos(i))*sin(ph));
}
// Planet (u.probe.x = 2): an ocean world on the probe's orbit, tidally
// locked to the hole and lit by the disk. The lensed disk seen from the
// planet is a wide source around the hole: lighting treats it as a sphere of
// angular radius asin(PLANET_SOURCE/r) centred on the hole, without lensing.
// The tracers only record where a ray meets the planet (planetMeet); fs then
// shades it once per ray (planetApply) along the straight line the ray
// follows there, in planet-locked coordinates: x towards the hole, y along
// the orbit normal, lengths in planet radii.
// Scale heights, cloud tops and the traced shell are several times the
// Earth's so that they read from orbit; optical depths are close to the Earth's.
const PLANET_ATMO = 0.062;
const PLANET_HR = 0.0095;
const PLANET_HM = 0.0040;
// Clouds lie between these heights, above the crests of the giant waves.
const PLANET_CLOUD_BASE = 0.0125;
const PLANET_CLOUD = 0.0225;
const PLANET_TAU_R = vec3f(0.042, 0.108, 0.280);
const PLANET_TAU_M = 0.030;
const PLANET_TAU_O = vec3f(0.020, 0.046, 0.003);
const PLANET_LIGHT = 31.0;
const PLANET_SOURCE = 5.0; // radius of the lighting disk (Rs)
const PLANET_SUN = vec3f(1.00, 0.94, 0.86);
const PLANET_STORMS = 6;
fn planetOn() -> bool { return planetScene || (!kerrCinemaSingle && u.probe.x > 1.5 && u.probe.x < 2.5); }
fn hash13(p: vec3f) -> f32 {
  var p3 = fract(p*0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y)*p3.z);
}
// Value noise in x, its gradient in yzw (noise.wgsl).
fn noiseD(p: vec3f) -> vec4f {
  return textureSampleLevel(noiseTex, skySamp, p*(1.0/16.0), 0.0);
}
// Cells: the distance to the nearest point in x, zero along the edges between
// two in y, a number for each in z, eaten billows in w (noise.wgsl).
fn cellsD(p: vec3f) -> vec4f {
  return textureSampleLevel(cellTex, skySamp, p*(1.0/8.0), 0.0);
}
// The same, blurred to size (in the units of p), at one read.
fn cellsAtSize(p: vec3f, size: f32) -> vec4f {
  return textureSampleLevel(cellTex, skySamp, p*(1.0/8.0), clamp(log2(max(size*8.0, 1e-3)), 0.0, 3.0));
}
// Each octave is turned, which hides the lattice of the value noise.
const PLANET_OCTAVE = mat3x3f(
  vec3f(0.00, 1.64, 1.23), vec3f(-1.64, 0.738, -0.984), vec3f(-1.23, -0.984, 1.312));
// Fractal noise in x and its slope along dir in y; octaves past the second are
// billows (rounded tops, sharp creases) by the share puff. The octave count is
// fractional: the last one fades in.
fn planetFbm(p: vec3f, dir: vec3f, octaves: f32, puff: f32, fall: f32) -> vec2f {
  var q = p;
  var e = dir;
  var sum = vec2f(0.0);
  var amp = 0.5;
  for (var i = 0; i < 8; i++) {
    if (f32(i) >= octaves) { break; }
    let n = noiseD(q);
    var v = vec2f(n.x - 0.5, dot(n.yzw, e));
    if (i > 1) {
      let s = select(-1.0, 1.0, v.x >= 0.0);
      v = mix(v, vec2f(2.0*s*v.x - 0.36, 2.0*s*v.y), puff);
    }
    sum += amp*clamp(octaves - f32(i), 0.0, 1.0)*v;
    q = PLANET_OCTAVE*q + vec3f(1.7, 9.2, 4.1);
    // Fine octaves shade less than they slope: light wraps around small puffs.
    e = PLANET_OCTAVE*e*0.80;
    amp *= fall;
  }
  return sum;
}
// Irradiance from a spherical source of angular radius asin(s) at cos(angle) x.
fn sphereLight(x: f32, s: f32) -> f32 {
  if (x >= s) { return x; }
  if (x <= -s) { return 0.0; }
  return (x + s)*(x + s)/(4.0*s);
}
// Sunlight (transmittance times the share of the source above the horizon)
// reaching altitude h where the source stands at cos(angle) x.
fn planetSunlight(x: f32, h: f32, s: f32) -> vec3f {
  // The horizon dips with altitude.
  let y = x + 0.9*sqrt(2.0*max(h, 0.0));
  let t = clamp((y + s)/(2.0*s), 0.0, 1.0);
  let mu = select(s*t*sqrt(t), y, y >= s);
  let mass = inverseSqrt(mu*mu + 0.0058);
  let tau = PLANET_TAU_R*exp(-h/PLANET_HR) + PLANET_TAU_O + vec3f(PLANET_TAU_M*exp(-h/PLANET_HM));
  return exp(-tau*mass)*(t*t*(3.0 - 2.0*t));
}
// What it paints on clouds and water: gold, then copper as the disk goes down.
fn planetDawn(x: f32, h: f32, s: f32) -> vec3f {
  let low = 1.0 - smoothstep(-0.05, 0.50, x);
  return planetSunlight(x, h, s)*mix(vec3f(1.0), vec3f(1.30, 1.00, 0.74), low);
}
const CLOUD_DEEP = PLANET_CLOUD - PLANET_CLOUD_BASE;
struct PlanetRay { o: vec3f, hit: bool, d: vec3f, start: f32, col: vec3f, T: f32, g: f32, met: bool, size: f32, foot: f32, shaded: bool }
var<private> planetRay: PlanetRay;
var<private> planetLook: PlanetLook;
var<private> gDither: f32 = 0.5; // per pixel and frame, for static accumulation marches
// Parabola of the current step: a + t*segVel + t*t*segBend.
var<private> segVel: vec3f;
var<private> segBend: vec3f;
// And the time along it: s*segmentDuration + s*(1 - s)*segEase.
var<private> segEase: f32 = 0.0;
// vel is the velocity times the step length. On tiny steps the bend is lost
// in rounding: drop it.
fn setSegment(a: vec3f, b: vec3f, vel: vec3f) {
  segVel = vel;
  segEase = 0.0;
  segBend = (b - a - vel)*smoothstep(0.015, 0.04, length(vel));
}
// The state of the clouds around a point q0: the map from q to noise space is
// linearized there (base + turn*(q - q0)), so that marching through the cloud
// layer does not evaluate the winds and storms again.
struct PlanetWeather { q0: vec3f, base: vec3f, turn: mat3x3f, drift: mat3x3f, cover: f32, storm: f32, eye: f32, dim: f32 }
fn planetStorm(i: i32) -> vec4f {
  // Centre (drifting frame) and radius.
  switch (i) {
    case 0: { return vec4f(0.0594, 0.9190, 0.3898, 0.46); }
    case 1: { return vec4f(0.6667, 0.3333, -0.6667, 0.40); }
    case 2: { return vec4f(0.7806, -0.4732, 0.4080, 0.50); }
    case 3: { return vec4f(-0.7004, 0.5003, -0.5092, 0.42); }
    case 4: { return vec4f(0.2425, 0.3881, 0.8892, 0.34); }
    default: { return vec4f(-0.5508, -0.6008, 0.5796, 0.44); }
  }
}
const PLANET_CLOUD_SCALE = 3.1;
// The share of billows in each octave of the decks: the third and the fourth
// crack them into banks with dark water between. In y, their weight.
fn cloudPuff(i: i32) -> vec2f { return select(vec2f(0.30, 1.0), vec2f(0.85, 1.5), i == 2 || i == 3); }
fn planetWeather(q: vec3f, time: f32) -> PlanetWeather {
  var w: PlanetWeather;
  w.q0 = q;
  // The whole cloud deck drifts around the orbit normal.
  let turn = 0.66 + time*0.0022;
  let ct = cos(turn); let st = sin(turn);
  let drift = mat3x3f(vec3f(ct, 0.0, st), vec3f(0.0, 1.0, 0.0), vec3f(-st, 0.0, ct));
  w.drift = drift;
  var p = drift*q;
  var m = drift;
  w.storm = 0.0;
  w.eye = 0.0;
  w.dim = 0.0;
  var wall = 0.0;
  for (var i = 0; i < PLANET_STORMS; i++) {
    let c = planetStorm(i);
    let e = p - c.xyz;
    let r = length(e)/c.w;
    if (r < 1.0) {
      // Spiral: the turn about the centre grows inwards like a logarithm.
      let hand = select(-1.0, 1.0, c.y > 0.0);
      let fall = (1.0 - r)*(1.0 - r);
      let k = r + 0.10;
      let ang = hand*(2.1*fall*-log(k) + 1.5*fall);
      let dAng = hand*(-2.1*fall/k + 4.2*(1.0 - r)*log(k) - 3.0*(1.0 - r));
      let ca = cos(ang); let sa = sin(ang);
      let a = c.xyz;
      let o = 1.0 - ca;
      let rot = mat3x3f(
        vec3f(o*a.x*a.x + ca, o*a.x*a.y + a.z*sa, o*a.z*a.x - a.y*sa),
        vec3f(o*a.x*a.y - a.z*sa, o*a.y*a.y + ca, o*a.y*a.z + a.x*sa),
        vec3f(o*a.z*a.x + a.y*sa, o*a.y*a.z - a.x*sa, o*a.z*a.z + ca));
      p = rot*p;
      // Jacobian of the spiral: the rotation, plus its change with the radius.
      let sweep = cross(a, p)*(dAng/(c.w*c.w*max(r, 0.02)));
      m = rot*m;
      let grad = e*drift;
      m += mat3x3f(sweep*grad.x, sweep*grad.y, sweep*grad.z);
      w.storm = (1.0 - smoothstep(0.25, 1.0, r));
      // The eye: a funnel with a ragged rim, ringed by the highest towers. Its
      // wall keeps the low disk from the side it stands on.
      let rim = r + 0.050*(noiseD(p*26.0).x - 0.5) + 0.022*(noiseD(p*83.0).x - 0.5);
      w.eye = 1.0 - smoothstep(0.022, 0.085, rim);
      wall = exp(-pow((rim - 0.110)/0.045, 2.0));
      let sunny = drift*(vec3f(1.0, 0.0, 0.0) - q*q.x);
      let long = CLOUD_DEEP*0.8/(c.w*max(q.x, 0.08));
      w.dim = w.eye*smoothstep(0.035, 0.075, dot(e, sunny)*inverseSqrt(max(dot(sunny, sunny), 1e-5))/c.w + long);
      break;
    }
  }
  // Large-scale winds: curl of a stream function, tangent to the sphere.
  let calm = 1.0 - 0.75*w.storm;
  let wind = noiseD(p*1.9 + vec3f(3.1, 0.4, 7.7)).yzw*0.30
    + noiseD(p*4.3 + vec3f(8.4, 2.1, 1.9)).yzw*0.115;
  w.base = PLANET_CLOUD_SCALE*p + calm*cross(p, wind)*1.55 + vec3f(0.0, time*0.0016, 0.0);
  w.turn = mat3x3f(m[0]*PLANET_CLOUD_SCALE, m[1]*PLANET_CLOUD_SCALE, m[2]*PLANET_CLOUD_SCALE);
  // Wet belts at the equator and mid latitudes, dry ones between them.
  let lat = q.y*q.y;
  let belts = 0.045*cos(8.5*lat - 0.4) - 0.015;
  w.cover = belts + 0.130*w.storm + 0.11*wall - 0.27*w.eye;
  return w;
}
// Cloud mass at q (clear below 0, a full tower at 1) and its slope along dir.
fn planetCloud(w: PlanetWeather, q: vec3f, dir: vec3f, octaves: f32) -> vec2f {
  // Winds and storms shape the decks and comb their edges.
  let deck = cloudDeck(w, q, dir, octaves, -9.0);
  return deck.xy;
}
// The same for the march, given up as soon as the octaves left cannot raise a
// cloud to this level of the layer: z is then how far over it the point is.
fn cloudDeck(w: PlanetWeather, q: vec3f, dir: vec3f, octaves: f32, level: f32) -> vec3f {
  var p = w.base + w.turn*(q - w.q0);
  var e = w.turn*dir;
  var sum = vec2f(w.cover + 0.030, 0.0);
  var amp = 0.5;
  // The mass that reaches this level, less what a cluster and its heads add.
  let need = (select(0.10*level, 0.10 + 1.15*(level - 0.30), level > 0.30) - 0.42)/3.4;
  for (var i = 0; i < 6; i++) {
    if (f32(i) >= octaves) { break; }
    // Half of an octave and of all the finer ones.
    let short = need - sum.x - 1.50*amp;
    if (i > 1 && short > 0.02) { return vec3f(sum*3.4, short); }
    let n = noiseD(p);
    var v = vec2f(n.x - 0.5, dot(n.yzw, e));
    if (i > 1) {
      let s = select(-1.0, 1.0, v.x >= 0.0);
      let puff = cloudPuff(i);
      v = puff.y*mix(v, vec2f(2.0*s*v.x - 0.36, 2.0*s*v.y), puff.x);
    }
    sum += amp*clamp(octaves - f32(i), 0.0, 1.0)*v;
    p = PLANET_OCTAVE*p + vec3f(1.7, 9.2, 4.1);
    e = PLANET_OCTAVE*e*0.80;
    amp *= 0.56;
  }
  return vec3f(sum*3.4, 0.0);
}
// How high the clouds of this mass stand in their layer, herd being the
// cluster of towers there: a low deck, and towers that grow out of it.
fn cloudHigh(mass: f32, herd: f32) -> f32 {
  // The clusters swell the decks; they do not break them into balls.
  let m = mass + 0.75*(herd - 0.36)*smoothstep(-0.25, 0.55, mass);
  return 0.30*smoothstep(0.0, 0.34, m) + 0.70*smoothstep(0.32, 1.45, m);
}
// Threads of ice far over the decks, which the storms shed and the winds comb:
// how much of the sky they veil at q.
const VEIL_HIGH = 0.0262;
fn cloudVeil(w: PlanetWeather, q: vec3f, foot: f32) -> f32 {
  let P = w.base + w.turn*(q - w.q0);
  let far = noiseD(P*0.9 + vec3f(5.3, 2.2, 8.1));
  let some = far.x + 0.16*w.storm - 0.25*w.eye;
  if (some < 0.46) { return 0.0; }
  // Combed along the winds, frayed across them.
  let C = P + 0.22*far.yzw + 0.035*noiseD(P*5.0).yzw;
  let size = foot*PLANET_CLOUD_SCALE;
  let a = noiseD(C*vec3f(3.0, 13.0, 3.0)).x;
  let b = noiseD(C*vec3f(8.0, 57.0, 8.0) + vec3f(2.0) + 0.9*a).x;
  let c = noiseD(C*vec3f(27.0, 230.0, 27.0) + vec3f(7.0) + 1.6*b).x;
  let comb = 0.6*a + 0.20 + 0.60*(b - 0.5)*(1.0 - smoothstep(0.2, 0.9, 57.0*size)) + 0.42*(c - 0.5)*(1.0 - smoothstep(0.2, 0.9, 230.0*size));
  return 0.75*smoothstep(0.46, 0.80, some)*smoothstep(0.34, 0.86, comb);
}
const CLOUD_HERD = 41.0; // cells per radius: clusters, heads, curls
const CLOUD_HEAD = 131.0;
const CLOUD_CURL = 390.0;
// Highest octave a feature of base frequency scale may use at pixel size foot.
fn planetDetail(scale: f32, foot: f32, top: f32) -> f32 {
  return clamp(log2(0.62/max(scale*foot, 1e-6)), 1.0, top);
}
// Sky brightness over the ground, for a white horizontal surface.
fn planetAmbient(x: f32, s: f32) -> vec3f {
  let t = smoothstep(-s - 0.30, 0.75, x);
  return vec3f(0.050, 0.098, 0.180)*t + vec3f(0.0026, 0.0044, 0.0082);
}
// The disk mirrored in a rough sea, r the mirrored ray: the lensed ring
// around the hole and the edge-on disk across it, blurred by the slopes.
fn planetGlitter(r: vec3f, rough: f32) -> f32 {
  if (r.x <= 0.0) { return 0.0; }
  let v2 = r.yz*r.yz;
  let k = rough*rough;
  let a = 0.030 + k;
  let b = 0.0035 + k;
  let c = 0.160 + k;
  return 0.060*exp(-0.5*(v2.x + v2.y)/a)/a + 0.030*exp(-0.5*(v2.x/b + v2.y/c))/sqrt(b*c);
}
// The same on waves seen one by one, each a small mirror: the ring itself.
fn seaGlitter(r: vec3f, rough: f32) -> f32 {
  if (r.x <= 0.0) { return 0.0; }
  let k = 0.0022 + rough*rough;
  let off = length(r.yz) - 0.17;
  let arm = r.y*r.y/(0.0012 + rough*rough) + r.z*r.z/(0.11 + rough*rough);
  return 0.160*exp(-0.5*off*off/k)/(sqrt(k)*0.45) + 0.030*exp(-0.5*arm)/sqrt((0.0012 + rough*rough)*0.12);
}
// Patterns laid along the parallels are drawn over longitude and latitude, in
// whole tiles of noise around the planet. Meridians draw closer towards the
// poles: there the patterns come in belts, each with half the tiles of the one
// before. x: the share of the tiles that are left, y: that of the belt before,
// with twice as many, where the two meet.
const RING_TILE = 2.546479; // 16 cells over a turn
fn beltOf(q: vec3f) -> vec2f {
  let a = 0.5 - 0.5*log2(clamp(1.0 - q.y*q.y, 1e-4, 1.0));
  let k = floor(a);
  return vec2f(exp2(-k), select(0.0, 1.0 - smoothstep(0.0, 0.3, a - k), k > 0.0));
}
fn ringTiles(count: f32, belt: f32) -> f32 { return max(round(count*belt), 1.0)*RING_TILE; }
// Latitude for them: q.y itself, until it falls behind.
fn evenY(q: vec3f) -> f32 {
  let half = q.y/(1.0 + sqrt(max(1.0 - q.y*q.y, 0.0)));
  // Twice the arc whose tangent it is, to 0.008.
  return mix(q.y, half*(2.1168 - 0.546*abs(half)), smoothstep(0.35, 0.60, abs(q.y)));
}
// The tidal waves of the shallow ocean: ridges as tall as mountains that run
// around the planet one behind the other. Returns the height at q (planet
// radii), the phase of the train there and its strength.
const PLANET_WAVE = 0.0075;
fn planetWave(q: vec3f, time: f32) -> vec3f {
  let train = smoothstep(0.30, 0.52, noiseD(q*2.3 + vec3f(0.0, 0.0, 2.0)).x)*(1.0 - smoothstep(0.50, 0.92, abs(q.y)));
  if (train <= 0.0) { return vec3f(0.0); }
  let along = atan2(q.z, q.x) - 0.55*q.y*q.y + 0.20*noiseD(q*2.6).x + 0.035*noiseD(q*8.0).x + 0.008*noiseD(q*27.0).x;
  let phase = fract(along*(18.0/6.2831853) - time*0.004);
  // A long back, then a face that stands like a wall.
  let back = smoothstep(0.86, 0.988, phase);
  let face = 1.0 - smoothstep(0.988, 0.9985, phase);
  let crest = 0.42 + 0.80*noiseD(q*9.0 + vec3f(3.0, 1.0, 7.0)).x + 0.30*(noiseD(q*41.0).x - 0.5) + 0.10*(noiseD(q*170.0).x - 0.5);
  return vec3f(PLANET_WAVE*train*back*back*face*crest, phase, train);
}
// Up close a wave is a profile carried along its crest: a long back, a hollow
// face and a lip thrown over it. s: distance ahead of the crest (it runs that
// way), high: height of the crest, both in planet radii; breaks: 0 a steep
// wall, 1 a curl; lane tells one wave from the next.
const WAVE_GAP = 0.34906585;
struct Swell { s: f32, high: f32, breaks: f32, train: f32, lane: f32 }
fn swellAt(q: vec3f, time: f32) -> Swell {
  var w = Swell(1.0, 0.0, 0.0, 0.0, 0.0);
  w.train = smoothstep(0.30, 0.52, noiseD(q*2.3 + vec3f(0.0, 0.0, 2.0)).x)*(1.0 - smoothstep(0.50, 0.92, abs(q.y)));
  if (w.train <= 0.0) { return w; }
  let along = atan2(q.z, q.x) - 0.55*q.y*q.y + 0.20*noiseD(q*2.6).x + 0.035*noiseD(q*8.0).x + 0.008*noiseD(q*27.0).x;
  let turns = along/WAVE_GAP - time*0.004 - 0.488;
  let k = floor(turns);
  w.s = (turns - k - 0.5)*WAVE_GAP*sqrt(1.0 - q.y*q.y);
  w.lane = k - 18.0*floor(k/18.0);
  w.high = PLANET_WAVE*w.train*(0.60 + 0.62*noiseD(vec3f(w.lane*5.3 + 0.5, q.y*9.0, 3.7)).x + 0.20*(noiseD(vec3f(w.lane*3.1, q.y*41.0, 8.2)).x - 0.5));
  w.breaks = smoothstep(0.36, 0.64, noiseD(vec3f(w.lane*7.7, q.y*26.0 + time*0.02, time*0.01)).x);
  return w;
}
// How far the lip reaches over the hollow, frayed along the crest.
fn waveTip(w: Swell, q: vec3f, time: f32) -> f32 {
  let z = evenY(q)/PLANET_WAVE;
  let fray = 0.6*noiseD(vec3f(z*1.7, w.lane, time*0.05)).x + 0.4*noiseD(vec3f(z*6.0, w.lane + 4.0, time*0.11)).x - 0.5;
  return mix(0.16, 1.08, w.breaks) + (0.05 + 0.40*w.breaks)*fray;
}
// Distance to the water of a wave, in heights of its crest, at x ahead of it
// and y up: below 0 inside. The flat sea is left out.
const HOLLOW = vec4f(0.74, 0.43, 0.62, 0.43); // centre and half axes
fn waveBody(x: f32, y: f32, tip: f32) -> f32 {
  if (x < 0.0) {
    let back = clamp(1.0 + x/5.5, 0.0, 1.0);
    let rise = back*back*(3.0 - 2.0*back);
    // It dives under the flat sea before it ends.
    return 0.90*(y - rise*rise + 0.006);
  }
  let v = (vec2f(x, y) - HOLLOW.xy)/HOLLOW.zw;
  let hollow = (1.0 - length(v))*HOLLOW.w;
  // The roof of the hollow, and the lip that thins out over it.
  let at = min(x, tip);
  let over = (at - HOLLOW.x)/HOLLOW.z;
  let roof = HOLLOW.y + HOLLOW.w*sqrt(max(1.0 - over*over, 0.0));
  let fall = max(at - 0.75, 0.0);
  let k = at/tip;
  let top = mix(roof, 1.0 - 0.13*at*at - 0.25*fall*fall, sqrt(max(1.0 - k*k, 0.0)));
  if (x > tip) {
    // Past the lip: open air down to the trough.
    if (y < HOLLOW.y) { return select(hollow, max(hollow, 0.8*(x - HOLLOW.x) + y), x > HOLLOW.x); }
    return max(hollow, 0.9*length(vec2f(x - tip, max(y - top, 0.0))));
  }
  if (y < HOLLOW.y && x > HOLLOW.x) { return max(hollow, 0.8*(x - HOLLOW.x) + y); }
  return max(0.75*(y - top), hollow);
}
// Spray per height of the crest: x what is torn off the crest by the wind the
// wave runs into, thrown up where the lip lands and hung over the foot; y the
// share of it the disk reaches over the crest, sun being its height as a slope.
fn waveSpray(x: f32, y: f32, tip: f32, breaks: f32, lane: f32, z: f32, time: f32, sun: f32) -> vec2f {
  let u = 0.10 + tip*0.5 - x;
  // Gusts: some stretches of the crest smoke high, others hardly.
  let gust = smoothstep(0.30, 0.72, noiseD(vec3f(z*1.3, lane, time*0.05)).x);
  let wide = 0.030 + (0.07 + 0.13*gust)*max(u, 0.0);
  let v = (y - 0.995 - (0.06 + 0.16*gust)*max(u, 0.0))/wide;
  // Gone where the march stops looking for it, or a camera that comes down
  // through that height would get it all at once.
  let plume = exp(-v*v - 0.95*max(u, 0.0))*smoothstep(-0.35, 0.10, u)*(0.15 + 0.35*gust + 0.50*breaks)*(1.0 - smoothstep(1.35, 1.88, y));
  let l = vec2f((x - tip - 0.10)/0.55, (y - 0.02)/(0.10 + 0.16*breaks));
  let splash = 0.42*breaks*exp(-dot(l, l));
  let f = (x - 0.9)/1.9;
  let bank = 0.10*exp(-f*f - max(y, 0.0)/0.13);
  let all = plume + splash + bank;
  if (all < 0.006) { return vec2f(0.0); }
  let run = time*0.16;
  let n0 = noiseD(vec3f(z*2.9, x*1.3 + run*1.7, y*3.0 - run*0.4 + lane));
  let warp = 0.35*n0.yzw;
  let n1 = cellsD(vec3f(z*5.1, x*2.4 + run*2.6, y*6.0 - run*0.8) + warp).w;
  let n2 = noiseD(vec3f(z*31.0, x*7.0 + run*5.0, y*22.0 - run*2.0) + 2.0*warp).x;
  let puff = 0.45*n0.x + 0.75*n1 + 0.22*n2;
  let dens = plume*smoothstep(0.42, 0.86, puff + 0.22*plume)*2.6 + splash*smoothstep(0.34, 0.90, puff + 0.3*splash)*1.7 + bank*(0.35 + 1.1*puff);
  return vec2f(dens, dens*smoothstep(-0.12, 0.10, y - 1.0 + max(x, 0.0)*sun));
}
// What the march below met: the wave and the place on it, and the optical
// depth of the spray before it.
struct WaveMet { hit: bool, mist: vec2f, pix: f32, x: f32, y: f32, tip: f32, w: Swell, n: vec3f }
var<private> waveMet: WaveMet;
// Height of the wave over the horizon where the ray ends, as a slope: what lies
// before it is in its shade.
var<private> waveWall: f32 = 0.0;
// The wave around o + t*d: s, high, breaks and the reach of the lip, with the
// lane in w.lane. Read at both ends of a stretch and interpolated inside it.
struct Reach { at: vec4f, lane: f32 }
fn waveReach(p: vec3f, time: f32) -> Reach {
  let q = normalize(p);
  let w = swellAt(q, time);
  if (w.high < 1e-5) { return Reach(vec4f(1.0, 0.0, 0.0, 1.0), 0.0); }
  return Reach(vec4f(w.s, w.high, w.breaks, waveTip(w, q, time)), w.lane);
}
// The crest the ray grazed before it went on, and how much of the pixel it fills.
struct WaveRim { share: f32, at: vec3f, wave: vec4f, lane: f32 }
var<private> waveRim: WaveRim;
// Notes the place o + at*d on the wave v (s, high, breaks, reach of the lip).
fn waveTouch(o: vec3f, d: vec3f, at: f32, pix: f32, v: vec4f, lane: f32) {
  let ph = o + at*d;
  let rh = length(ph);
  let q = ph/rh;
  waveMet.pix = pix;
  waveMet.w = Swell(v.x, v.y, v.z, smoothstep(0.0, 0.35, v.y/PLANET_WAVE), lane);
  waveMet.x = v.x/v.y;
  waveMet.y = (rh - 1.0)/v.y;
  waveMet.tip = v.w;
  // Slope of the profile, carried by the directions it is measured along.
  let e = clamp(1.2*pix/v.y, 0.012, 0.15);
  let gx = waveBody(waveMet.x + e, waveMet.y, v.w) - waveBody(waveMet.x - e, waveMet.y, v.w);
  let gy = waveBody(waveMet.x, waveMet.y + e, v.w) - waveBody(waveMet.x, waveMet.y - e, v.w);
  let run = vec3f(-q.z, 0.0, q.x)/max(dot(q.xz, q.xz), 0.05) - vec3f(0.0, 1.1*q.y, 0.0)
    + 0.52*noiseD(q*2.6).yzw + 0.28*noiseD(q*8.0).yzw + 0.216*noiseD(q*27.0).yzw;
  waveMet.n = normalize(gx*(run - q*dot(run, q)) + (gy + 1e-5)*q);
}
// Where the line o + t*d first meets the waves before the sphere at tSea.
fn planetWaveHit(o: vec3f, d: vec3f, start: f32, tSea: f32, B: f32, b2: f32, time: f32, foot: f32) -> f32 {
  waveMet.hit = false;
  waveMet.mist = vec2f(0.0);
  let near = start > -900.0; // else the camera is far, its distance unknown here
  let ang = readAng();
  waveMet.pix = select(foot, max(tSea - start, 0.0)*ang, near);
  const TOP = 1.0 + 2.4*PLANET_WAVE;
  let disc = TOP*TOP - b2;
  if (disc <= 0.0) { return tSea; }
  var t = max(-B - sqrt(disc), start);
  let end = min(tSea, -B + sqrt(disc));
  if (t >= end) { return tSea; }
  var here = waveReach(o + t*d, time);
  var rim = vec3f(1.0, 0.0, 0.0);
  var rimAt = vec4f(0.0);
  var rimLane = 0.0;
  for (var i = 0; i < 18; i++) {
    if (t >= end) { break; }
    let up = length(o + t*d) - 1.0;
    let high = here.at.y;
    var next = t + max(0.006, 0.5*up);
    var close = false;
    if (high > 1e-5) {
      let x = here.at.x/high;
      let away = max(max(x - 2.3, -5.6 - x), up/high - 1.9);
      close = away <= 0.0;
      next = t + high*select(max(0.7*away, 0.25), select(0.8, 1.6, x < -1.6), close);
    }
    next = min(next, end);
    var there = waveReach(o + next*d, time);
    // Past the middle between two waves, the next one takes over.
    if (close && there.at.y > 1e-5 && abs(there.at.x - here.at.x) < 0.19*WAVE_GAP) {
      var at = t;
      var last = t;
      for (var j = 0; j < 14; j++) {
        let p = o + at*d;
        let w = mix(here.at, there.at, (at - t)/(next - t));
        let r = length(p);
        let gap = waveBody(w.x/w.y, (r - 1.0)/w.y, w.w)*w.y;
        let pix = select(foot, (at - start)*ang, near);
        if (gap < 0.25*pix) {
          var lo = last;
          var hi = at;
          if (gap < 0.0 && last < at) {
            for (var k = 0; k < 5; k++) {
              let m = 0.5*(lo + hi);
              let v = mix(here.at, there.at, (m - t)/(next - t));
              if (waveBody(v.x/v.y, (length(o + m*d) - 1.0)/v.y, v.w) > 0.0) { lo = m; } else { hi = m; }
            }
          }
          waveTouch(o, d, hi, pix, mix(here.at, there.at, (hi - t)/(next - t)), here.lane);
          waveMet.hit = true;
          last = hi;
          break;
        }
        // A ray that passes within a pixel of the crest holds a share of it.
        if (near && gap < rim.x*pix) { rim = vec3f(gap/pix, at, pix); rimAt = w; rimLane = here.lane; }
        last = at;
        if (at >= next) { break; }
        at = min(at + max(0.62*gap, max(0.012*w.y, 0.6*pix)), next);
      }
      // Out of steps: go on from there.
      let far = select(at, last, waveMet.hit);
      // Spray on the way, read at places that follow the wave: no grain.
      for (var j = 0; j < 5; j++) {
        let at = mix(t, far, (f32(j) + 0.5)/5.0);
        let p = o + at*d;
        let r = length(p);
        let w = mix(here.at, there.at, (at - t)/(next - t));
        waveMet.mist += waveSpray(w.x/w.y, (r - 1.0)/w.y, w.w, w.z, here.lane, evenY(p/r)/PLANET_WAVE, time, max(p.x/r, 0.0))*(far - t)/(5.0*w.y);
      }
      if (waveMet.hit) {
        // Not the last steps down to the water it meets.
        if (last - rim.y > 0.25*waveMet.w.high) { waveRim = WaveRim(1.0 - rim.x, rim, rimAt, rimLane); }
        return last;
      }
      there.at = mix(here.at, there.at, (far - t)/(next - t));
      next = far;
    }
    t = next;
    here = there;
  }
  waveRim = WaveRim(1.0 - rim.x, rim, rimAt, rimLane);
  return tSea;
}
// The skin of a wave as tall as a mountain, z along the crest and v up the
// face in heights of it: swells that climb the face, smaller and smaller down
// to the pixel (fade). Their slopes along the crest and up the face in xy,
// their height in z, 0 on average.
fn waveSkin(z: f32, v: f32, seed: f32, fade: f32) -> vec3f {
  var sum = vec3f(0.0);
  var f = vec2f(2.3, 5.3);
  var warp = 0.0;
  var amp = 0.34;
  for (var i = 0; i < 6; i++) {
    let keep = 1.0 - smoothstep(0.16, 0.60, fade*f.y);
    if (keep <= 0.0) { break; }
    let n = noiseD(vec3f(z*f.x + 0.8*warp, v*f.y + 1.3*warp, seed + 5.0*f32(i)));
    // Sharp tops and round troughs, as wind waves have.
    let e = n.x - 0.5;
    let side = select(1.0, -1.0, e > 0.0);
    sum += keep*vec3f(side*(0.5 + abs(e))*n.yz*vec2f(0.5, 1.0), amp*(0.62 - 2.0*abs(e)*(1.0 + abs(e))));
    warp = n.x;
    f *= vec2f(2.35, 2.2);
    amp *= 0.86;
  }
  return sum;
}
// Foam on it, drawn out by the flow (z across it, v along it): in x long thin
// threads that split and join, in y the finer lace white water breaks into.
fn waveLace(z: f32, v: f32, seed: f32, fade: f32) -> vec2f {
  let bend = noiseD(vec3f(z*1.9, v*1.3, seed)).yz;
  let at = vec2f(z + 0.10*bend.x, v + 0.12*bend.y);
  let n0 = noiseD(vec3f(at.x*9.0, at.y*1.9, seed + 1.5));
  let a1 = vec2f(at.x*25.0 + 1.1*n0.y, at.y*5.2 + 0.8*n0.z);
  let n1 = noiseD(vec3f(a1, seed + 4.5));
  let a2 = vec3f(at.x*27.0 + 1.0*n1.y + 2.0*n0.x, at.y*7.5 + 1.0*n1.z + 0.9*n0.y, seed + 2.5 + 1.5*n1.x);
  let c = cellsD(a2);
  let k0 = 1.0 - smoothstep(0.15, 0.50, 25.0*fade);
  let k1 = 1.0 - smoothstep(0.15, 0.50, 31.0*fade);
  let r0 = 1.0 - abs(2.0*n0.x - 1.0);
  let r1 = mix(0.62, 1.0 - abs(2.0*n1.x - 1.0), k0);
  let web = mix(0.45, 1.0 - smoothstep(0.02, 0.12 + 0.50*n1.x, c.y), k1);
  return vec2f(smoothstep(0.60, 0.98, 0.50*r0 + 0.42*r1 + 0.12*web), web*(0.40 + 0.60*r1));
}
// Wind waves on the sea at q, seen along d by a pixel of size pix: sharp crests
// that cross each other, from the swell down to the pixel. slope: along the
// water; high: about 0; lost: the slopes the pixel cannot show, squared.
struct SeaSkin { slope: vec3f, high: f32, lost: f32 }
const SEA_WAYS = array<vec2f, 9>(vec2f(0.98, 0.20), vec2f(0.86, -0.51), vec2f(0.81, 0.59), vec2f(0.99, -0.12),
  vec2f(0.55, 0.835), vec2f(0.68, -0.73), vec2f(0.95, 0.31), vec2f(0.30, -0.954), vec2f(0.75, 0.66));
fn seaSkin(q: vec3f, d: vec3f, pix: f32, time: f32) -> SeaSkin {
  var out = SeaSkin(vec3f(0.0), 0.0, 0.0);
  let east = normalize(vec3f(-q.z, 0.0, q.x) + vec3f(1e-5, 0.0, 0.0));
  let north = cross(east, q);
  // The pixel lies long on the water, along the view.
  let long = vec2f(dot(d, east), dot(d, north))/max(-dot(d, q), 0.004);
  let belt = beltOf(q);
  let near = inverseSqrt(max(1.0 - q.y*q.y, 1e-4));
  let place = vec2f(atan2(q.z, q.x), evenY(q));
  for (var j = 0; j < 2; j++) {
    let share = select(1.0 - belt.y, belt.y, j == 1);
    if (share <= 0.0) { continue; }
    // Two seas that cross keep the height of one.
    let part = sqrt(share);
    let ring = belt.x*f32(1 + j);
    let tight = ring*near;
    var at = place;
    var f = 120.0;
    var amp = 0.016;
    for (var i = 0; i < 9; i++) {
      let way = SEA_WAYS[i];
      let keep = 1.0 - smoothstep(0.12, 0.55, pix*f*(tight + abs(dot(long*vec2f(tight, 1.0), way))));
      out.lost += share*amp*amp*(1.0 - keep*keep);
      if (keep > 0.0) {
        let side = vec2f(-way.y, way.x);
        // Slower than true ripples: the eye takes the scale from their pace.
        // Whole tiles of noise around the planet, as for the ice.
        let u = vec2f(round(way.x*f*ring/RING_TILE)*RING_TILE, way.y*f);
        let v = vec2f(round(side.x*f*ring*0.55/RING_TILE)*RING_TILE, side.y*f*0.55);
        let n = noiseF(vec3f(dot(at, u) - time*0.029*pow(f, 0.35), dot(at, v), 1.5 + 3.1*f32(i)));
        let e = n.x - 0.5;
        // Rounded, a little pinched at the top.
        let g = (1.0 + 1.6*e)*(way*n.y + side*(0.55*n.z));
        out.slope += (part*keep*amp)*(east*g.x + north*g.y);
        out.high += part*keep*amp*(e + 0.8*e*e);
        // The small ones gather on the crests of the large.
        at -= g*vec2f(1.0/ring, 1.0)*(0.09/f);
      }
      f *= 2.35;
      amp = min(amp*1.25, 0.062);
    }
  }
  return out;
}
// Radiance of the sea at q towards -d under the cloud shade, as a share of light.
fn planetSea(w: PlanetWeather, q: vec3f, d: vec3f, s: f32, foot: f32, shade: f32, time: f32, relief: f32) -> vec3f {
  let x = q.x;
  // Shoals: banks of pale sand a few metres down, cut by deeper channels.
  var water = vec3f(0.0025, 0.0200, 0.0600);
  if (!waveMet.hit || relief < 1.0) {
  let oct = planetDetail(2.2, foot, 6.5);
  let bank = planetFbm(q*2.2 + (w.base - PLANET_CLOUD_SCALE*q)*0.10 + vec3f(11.0, 2.0, 5.0), vec3f(0.0), oct, 0.0, 0.5).x;
  let ridge = planetFbm(q*7.5 + vec3f(bank*5.0, 4.0, bank*3.0), vec3f(0.0), planetDetail(7.5, foot, 5.0), 1.0, 0.5).x;
  let vein = abs(planetFbm(q*4.4 + vec3f(2.0, bank*2.0, 9.0), vec3f(0.0), planetDetail(4.4, foot, 5.0), 0.0, 0.55).x);
  let depth = bank*2.1 + ridge*0.75 - 0.22*(1.0 - smoothstep(0.0, 0.075, vein));
  water = mix(vec3f(0.0020, 0.0085, 0.0260), vec3f(0.0035, 0.0230, 0.0500), smoothstep(-0.55, 0.10, depth));
  water = mix(water, vec3f(0.0100, 0.0980, 0.1240), smoothstep(0.05, 0.42, depth));
  water = mix(water, vec3f(0.1100, 0.2900, 0.2700), smoothstep(0.40, 0.85, depth));
  }

  // Tidal waves: steep fronts running around the planet, one behind the
  // other, broken along their length. Wind waves roughen the rest.
  var n = q;
  var foam = 0.0;
  let fine = (1.0 - smoothstep(0.0025, 0.012, foot));
  if (fine > 0.01 && relief < 1.0) {
    let wave = planetWave(q, time);
    let phase = wave.y;
    let train = wave.z;
    if (train > 0.01) {
      // Slope of the relief, over a step the pixel resolves.
      let side = normalize(vec3f(-q.z, 0.0, q.x) + vec3f(1e-4, 0.0, 0.0));
      let up = normalize(cross(side, q));
      let e = max(foot, 0.0006);
      let hx = planetWave(normalize(q + side*e), time).x - wave.x;
      let hy = planetWave(normalize(q + up*e), time).x - wave.x;
      // From orbit the wall is thinner than a pixel, which then holds only a
      // share of it: at full strength it drew a scratch down the ocean.
      let share = 1.0 - 0.88*smoothstep(0.0002, 0.0011, foot);
      let blur = min(4.3*foot, 0.05);
      n -= fine*share*(side*clamp(hx/e, -2.5, 2.5) + up*clamp(hy/e, -2.5, 2.5));
      let front = share*smoothstep(0.970, 0.990, phase)*(1.0 - smoothstep(0.9975, 1.0, phase));
      let wake = smoothstep(0.60, 1.0, phase)*(1.0 - smoothstep(0.997 - blur, 1.0, phase));
      // Foam: lace on the crest, streaks down the face, a thinning wake.
      let lace = planetFbm(q*26.0 + vec3f(0.0, time*0.01, 0.0), vec3f(0.0), planetDetail(26.0, foot, 8.0), 1.0, 0.66).x;
      foam = fine*train*(0.55*front*smoothstep(-0.10, 0.30, lace) + 0.42*wake*wake*wake*smoothstep(-0.05, 0.34, lace));
      // Light comes through the thin crest; the trough lies in its shade.
      water = mix(water, vec3f(0.030, 0.230, 0.250), 0.55*fine*share*train*smoothstep(0.93, 0.988, phase)*(1.0 - smoothstep(0.992, 1.0, phase)));
      water *= 1.0 - 0.55*fine*train*(1.0 - smoothstep(0.0, 0.030, phase));
    }
  }
  var through = 0.0;
  var body = 1.0; // relief of the foam
  var calm = 0.0; // the face, which has its own ripples
  var hollow = 1.0; // the sky it sees
  if (relief > 0.0) {
    // The wave itself, where the ray met it or on the flat sea around it.
    var m = waveMet;
    if (!m.hit) {
      m.w = swellAt(q, time);
      m.x = m.w.s/max(m.w.high, 1e-5);
      m.y = 0.0;
      m.tip = waveTip(m.w, q, time);
      m.n = q;
    }
    var white = 0.0;
    if (m.w.high > 1e-5) {
      let z = evenY(q)/PLANET_WAVE;
      let run = time*0.16;
      let fade = m.pix/m.w.high; // the pixel, in heights
      let tall = m.w.train*smoothstep(0.0, 0.35, m.w.high/PLANET_WAVE);
      // Along the water: 0 in the trough, up the face to the lip at 1.6, and
      // below 0 on the sea ahead.
      let spoke = (vec2f(m.x, m.y) - HOLLOW.xy)/HOLLOW.zw;
      var arc = select(HOLLOW.x - m.x, 0.53*atan2(-spoke.x, -spoke.y), m.hit && m.x < HOLLOW.x);
      if (m.hit && m.x >= HOLLOW.x && m.y > HOLLOW.y) { arc = 1.665 + 0.5*(m.x - HOLLOW.x); }
      let face = select(0.0, 1.0 - smoothstep(0.55, 0.95, dot(m.n, q)), m.hit && m.x > 0.0);
      let back = m.x < 0.0 || (m.hit && face < 0.05 && m.y > 0.6);
      // The edge of the lip turns from the lit top to the dark face.
      let turned = select(1.0, smoothstep(0.05, 0.95, face), m.hit && m.y > 0.6);
      // Along the flow: up the face, back over the top.
      let v = select(arc*1.15 - 0.35*run, m.x*0.8, back);
      let grain = fade/max(-dot(m.n, d), 0.12);
      let lace = waveLace(z, v, m.w.lane + select(11.0, 0.0, back), grain);
      // Where foam gathers: drifts far wider than the threads.
      let drift = 0.6*noiseD(vec3f(z*0.9, v*0.7, m.w.lane + 3.0)).x + 0.4*noiseD(vec3f(z*4.3, v*0.9, m.w.lane + 6.0)).x;
      if (back) {
        // The back up to the edge of the lip, and the foam left behind.
        let age = exp(0.55*min(m.x, 0.0));
        let some = clamp((drift - 0.62 + 0.42*age)*3.2, 0.0, 1.0);
        white = max(some*lace.x*0.75, some*some*lace.y)*smoothstep(-14.0, -7.0, m.x);
        white = max(white, smoothstep(0.35*m.tip, 0.95*m.tip, m.x)*(0.45 + 0.55*lace.y));
      } else if (m.x < 12.0) {
        let high = clamp(arc/1.6, 0.0, 1.0);
        // Threads thicken towards the lip, and close under it.
        let some = clamp((drift - 0.56 + 0.30*high*high + 0.10*m.w.breaks)*3.6, 0.0, 1.0);
        // Low down it is old: torn into flakes and crumbs.
        let flat = vec2f(0.8*z + 0.6*v, 0.8*v - 0.6*z)*34.0;
        let bend = noiseF(vec3f(flat*0.40, m.w.lane)).yz;
        let crumb = 0.55*cellsAtSize(vec3f(flat + 1.1*bend, m.w.lane), grain*34.0).w
          + 0.45*cellsAtSize(vec3f(flat.yx*3.7 + 2.6*bend, m.w.lane + 0.4), grain*126.0).w;
        let torn = smoothstep(0.28, 0.80, lace.x*(0.30 + 1.25*crumb));
        let old = 1.0 - smoothstep(0.10, 0.80, arc);
        white = max(some*mix(lace.x, 0.8*torn*smoothstep(0.35, 0.65, drift + 0.25*(crumb - 0.4)), old)*(0.40 + 0.45*high), some*some*high*high*lace.y);
        white = max(white, smoothstep(1.34 + 0.16*drift, 1.62, arc)*(0.35 + 0.65*lace.y));
        // Ahead the shallows drain towards the wave, smooth and dark.
        let near = (1.0 - smoothstep(0.5, 9.0, m.x));
        waveWall = m.w.train/max(m.x, 0.6)*(1.0 - smoothstep(6.0, 12.0, m.x))*turned;
        if (arc < 0.0) {
          white = near*smoothstep(0.44, 0.70, drift)*torn*0.75;
        }
        body = 1.0 - 0.45*face*smoothstep(0.7, 1.5, arc);
        water = mix(water, vec3f(0.012, 0.050, 0.056), 0.75*near*(1.0 - face));
        water = mix(water, vec3f(0.014, 0.046, 0.052), 0.92*turned*smoothstep(-0.4, 0.5, arc));
        white = mix(0.45 + 0.55*lace.y, white, turned);
        // White water where the lip lands.
        let fell = (m.x - m.tip - 0.1)/0.5;
        white = max(white, m.w.breaks*exp(-fell*fell)*smoothstep(0.10, 0.75, crumb + 0.35*(drift - 0.5) + 0.25*lace.x)*(1.0 - smoothstep(0.0, 0.3, m.y)));
        // Only the thin top lets the light through.
        through = face*pow(clamp(m.y, 0.0, 1.0), 9.0)*(1.0 - 0.7*white);
        calm = smoothstep(-0.4, 0.3, arc)*m.w.train*turned;
        hollow = face*(0.35 + 0.65*smoothstep(0.0, 0.75, arc))*(1.0 - 0.55*smoothstep(1.0, 1.6, arc)) + 1.0 - face;
        // The swells on the face itself.
        let skin = waveSkin(z, arc*1.1 - 0.5*run, m.w.lane + 2.0, grain)*smoothstep(0.0, 0.35, arc);
        let across = normalize(vec3f(0.0, 1.0, 0.0) - m.n*m.n.y);
        water *= (1.0 + 1.9*clamp(skin.z, -0.42, 0.6))*(0.55 + 0.9*drift);
        m.n = normalize(m.n - 0.75*(skin.x*across + skin.y*cross(across, m.n)));
      }
      white *= tall;
      through *= tall;
    }
    n = normalize(mix(n, m.n, relief));
    foam = mix(foam, clamp(white, 0.0, 1.0), relief);
    through *= relief;
  }
  // Wind waves, an octave as soon as the pixel resolves it.
  let chop = (1.0 - smoothstep(0.003, 0.011, foot));
  if (chop > 0.0) {
    // Low over the sea the swell gives way to short, steep waves.
    let choppy = 1.0 - smoothstep(0.0003, 0.0022, foot);
    var ripple = noiseD(q*62.0 + vec3f(time*0.10, 0.0, -time*0.07)).yzw*mix(1.0, 0.22, choppy);
    var scale = 131.0;
    var amp = mix(1.0, 0.34, choppy);
    var run = time*0.16;
    for (var i = 0; i < 6; i++) {
      let keep = 1.0 - smoothstep(0.20, 0.72, foot*scale);
      if (keep <= 0.0 || relief >= 1.0) { break; }
      ripple += amp*keep*noiseD(q.yzx*scale + vec3f(run, -0.6*run, 5.0)).yzw.zxy;
      scale *= 2.7; amp *= mix(0.86, 1.22, choppy); run *= 1.6;
    }
    n -= (ripple - q*dot(ripple, q))*(chop*mix(0.030, 0.090, choppy)*(1.0 - 0.9*calm*relief));
  }
  // Slopes too small for the pixel widen the reflection instead.
  var rough = mix(0.190, 0.150, chop);
  if (relief > 0.0) {
    let skin = seaSkin(q, d, waveMet.pix, time);
    let ease = relief*(1.0 - 0.9*calm);
    // Steeper than they are: seen from so high, true ones would lie flat.
    n -= 2.4*ease*skin.slope;
    rough = mix(rough, sqrt(0.0010 + 1.6*skin.lost), relief);
    // The crests are thin.
    water *= 1.0 + 9.0*ease*clamp(skin.high, -0.06, 0.12);
  }
  n = normalize(n);

  let sun = planetDawn(x, 0.0, s);
  let sky = planetAmbient(x, s);
  // The disk hides behind the wave.
  let sunny = shade*mix(1.0, smoothstep(waveWall - 0.25, waveWall + 0.10, x + 0.02), 0.85*step(1e-3, waveWall));
  let lit = sphereLight(dot(n, vec3f(1.0, 0.0, 0.0)), s)*sunny;
  // A wall sees half the sky.
  let open = mix(1.0, hollow*(0.45 + 0.55*clamp(dot(n, q), 0.0, 1.0)), calm*relief);
  var L = mix(water, vec3f(0.40, 0.50, 0.58)*water.g, 0.6*relief*(1.0 - calm))*(lit*sun + sky*(1.6*open));
  // The disk shines through the thin top of a wave from behind.
  L += through*vec3f(0.026, 0.150, 0.125)*sun*(shade*(0.25 + 0.75*max(d.x, 0.0)));
  L = mix(L, (0.80*body)*((lit + 0.30*through)*sun + sky*(2.5*sqrt(open))), clamp(foam, 0.0, 0.85));
  let mu = max(-dot(n, d), 0.02);
  // Up a rough wall no slope stays grazing.
  // Waves turn towards the eye: far off, the sea mirrors less than a pane would.
  let fres = min(0.02 + 0.98*pow(1.0 - min(mu + 0.40*relief*rough*(1.0 - calm), 1.0), 5.0), 1.0 - 0.72*calm*relief);
  let r = reflect(d, n);
  let seen = smoothstep(-0.04, 0.10, dot(r, q));
  // Low mirrored rays meet the wave instead of the sky.
  let clear = 1.0 - relief*step(1e-3, waveWall)*(1.0 - smoothstep(0.6*waveWall, 1.3*waveWall, dot(r, q)));
  L += sun*(mix(planetGlitter(r, rough), seaGlitter(r, rough), relief*(1.0 - calm))*(mix(0.11, 0.004, relief*(1.0 - calm)) + mix(1.8, 0.93, relief)*fres)*seen*sunny*clear*(1.0 - foam));
  let bright = mix(vec3f(1.15, 1.6, 2.0), mix(vec3f(3.4, 2.6, 2.1), vec3f(0.75, 1.05, 1.35)*mix(1.0, 0.5, relief), smoothstep(0.0, 0.55, dot(r, q))), calm*relief);
  // Low over it the sea is a grey mirror, darker where the waves lean back.
  let dull = vec3f(dot(sky, vec3f(0.30, 0.50, 0.20)));
  let above = mix(sky, dull, 0.75*relief)*mix(vec3f(0.20, 0.34, 0.38), bright*open, clear);
  return L + fres*above*(1.0 - 0.6*foam);
}
// Northern and southern lights: thin folded sheets over two ovals.
fn planetAurora(o: vec3f, d: vec3f, t0: f32, to: f32, time: f32) -> vec3f {
  let axis = vec3f(0.1961, 0.9610, -0.1951);
  var sum = vec3f(0.0);
  let B = dot(o, d);
  let C = dot(o, o);
  for (var i = 0; i < 6; i++) {
    let up = f32(i)/5.0;
    let h = 1.012 + 0.019*up;
    let disc = B*B - C + h*h;
    if (disc <= 0.0) { continue; }
    let root = sqrt(disc);
    // Sheets are thin: a slanted view crosses more of them, up to a limit.
    let path = min(h/max(root, 0.12), 4.0)*smoothstep(0.07, 0.24, root);
    for (var j = 0; j < 2; j++) {
      let t = -B + select(root, -root, j == 0);
      if (t < t0 || t > to) { continue; }
      let n = (o + t*d)/h;
      let c = dot(n, axis);
      let a = abs(c);
      if (a < 0.80 || a > 0.975 || n.x > 0.42) { continue; }
      let fold = noiseD(n*8.0 + vec3f(time*0.020, 0.0, c));
      let e = (a - 0.900 - 0.100*(fold.x - 0.5) - 0.040*noiseD(n*19.0).x)/0.0075;
      let sheet = exp(-e*e) + 0.16*exp(-0.05*e*e);
      let rays = noiseD(vec3f(n.x*95.0, time*0.11, n.z*95.0)).x;
      let glow = sheet*(0.22 + 1.7*rays*rays)*(1.0 - smoothstep(0.02, 0.42, n.x))*smoothstep(0.30, 0.62, fold.x + 0.15);
      let tone = mix(vec3f(0.10, 1.00, 0.42), vec3f(0.48, 0.16, 0.86), smoothstep(0.25, 1.0, up));
      sum += tone*(glow*path*(1.15 - 0.75*up));
    }
  }
  return sum;
}
// Lightning inside the clouds of the night side, for the clouds above p. A stroke
// that shines, or that will within the next few pictures, leaves its mark where it
// would show, brighter than faint.
var<private> planetStruck: bool = false;
fn planetLightning(p: vec3f, mass: f32, time: f32, faint: f32) -> f32 {
  let cell = floor(p*1.35);
  let seed = hash13(cell + vec3f(17.0, 5.0, 31.0));
  let clock = time*0.45 + seed*37.0;
  let soon = fract(clock) > 0.90;
  let slot = floor(clock) + select(0.0, 1.0, soon);
  let chance = hash13(cell + vec3f(slot*1.7, slot*0.9, 3.0));
  if (chance < 0.62) { return 0.0; }
  let f = fract(clock);
  // Two strokes, the second one weaker.
  let pulse = exp(-f*16.0) + 0.6*exp(-abs(f - 0.16)*38.0);
  let at = cell + vec3f(0.5) + 0.5*(vec3f(hash13(cell + slot), hash13(cell.yzx + slot), hash13(cell.zxy + slot)) - 0.5);
  let r = p*1.35 - at;
  let wall = min(p*1.35 - cell, cell + vec3f(1.0) - p*1.35);
  let room = smoothstep(0.0, 0.22, min(wall.x, min(wall.y, wall.z)));
  let here = room*exp(-dot(r, r)*26.0)*smoothstep(0.05, 0.6, mass);
  planetStruck = planetStruck || (here > faint && (soon || f < 0.35));
  return select(pulse*here, 0.0, soon);
}
// The weather between the decks and the sea, along o + t*d from one place to
// the other: showers that hang under the clouds, and the light that comes down
// through the gaps, shaft by shaft. What they add, or keep away, and in w the
// share of what lies behind that gets through.
const RAIN_FAR = 0.24;
fn planetRain(o: vec3f, d: vec3f, start: f32, till: f32, B: f32, s: f32, hazy: f32, time: f32) -> vec4f {
  // The same winds above and below the horizon, or it would cut the curtains.
  let w = planetWeather(normalize(o + clamp(-B, start, till)*d), time);
  let c = max(d.x, 0.0);
  let mie = 0.25*(1.0 - 0.5184)/pow(1.5184 - 1.44*d.x, 1.5);
  var light = vec3f(0.0);
  var haze = 0.0;
  var t0 = start;
  // At places that do not depend on where the ray ends.
  const N = 8;
  for (var i = 1; i <= N; i++) {
    let k = f32(i)/f32(N);
    let t1 = min(start + RAIN_FAR*k*sqrt(k), till);
    let dt = t1 - t0;
    if (dt <= 0.0) { break; }
    let p = o + 0.5*(t0 + t1)*d;
    t0 = t1;
    let r = length(p);
    let q = p/r;
    let h = max(r - 1.0, 0.0);
    // The gap the light would come through on its way from the disk.
    let lean = vec3f(1.0, 0.0, 0.0) - q*q.x;
    let rise = max(PLANET_CLOUD_BASE + 0.35*CLOUD_DEEP - h, 0.0)/max(q.x, 0.08);
    let above = planetCloud(w, normalize(q + lean*min(rise, 0.06)), vec3f(0.0), planetDetail(PLANET_CLOUD_SCALE, 0.35*dt, 3.0)).x;
    let dens = PLANET_TAU_M*exp(-h/PLANET_HM)*dt/PLANET_HM;
    // The air takes itself for lit.
    light -= exp(-haze)*dens*mie*hazy*planetSunlight(q.x, h, s)*smoothstep(-0.10, 0.45, above);
    haze += dens;
  }
  // The showers, one by one: a column of rain in some of the cells of a grid
  // the winds carry, that trails under its cloud and ends before its cell does.
  var T = 1.0;
  let e = w.drift*d;
  let O = w.drift*o;
  var P = (O + start*e)*RAIN_CELL;
  var cell = floor(P);
  let way = select(vec3f(-1.0), vec3f(1.0), e >= vec3f(0.0));
  let inv = 1.0/max(abs(e*RAIN_CELL), vec3f(1e-6));
  var next = (way*(cell - P) + max(way, vec3f(0.0)))*inv;
  let side0 = cross(O + clamp(-B, start, till)*e, e);
  let side = side0*inverseSqrt(max(dot(side0, side0), 1e-9));
  let far = min(till - start, RAIN_FAR);
  for (var i = 0; i < 16; i++) {
    let seed = hash13(cell + vec3f(11.0, 3.0, 29.0));
    if (seed < RAIN_SHARE) {
      let id = seed/RAIN_SHARE;
      let C = cell + 0.5 + 0.24*(vec3f(hash13(cell.yzx + 5.0), hash13(cell.zxy + 9.0), hash13(cell.zyx + 2.0)) - 0.5);
      let far0 = length(C);
      let c0 = C/far0;
      // Only the cells the sea runs through the middle of.
      let there = 1.0 - smoothstep(0.20, 0.34, abs(far0 - RAIN_CELL));
      // Where the ray passes closest to it.
      let flat = e - c0*dot(e, c0);
      let run = max(dot(flat, flat), 1e-4);
      let t = clamp(dot(c0 - O, flat)/run, start, till);
      let p = O + t*e;
      let r = length(p);
      let under = PLANET_CLOUD_BASE - (r - 1.0);
      if (there > 0.0 && under > 0.0) {
        let fall = under/PLANET_CLOUD_BASE;
        let trail = 0.0085*(fall*(0.4 + fall) - 0.6)*normalize(cross(vec3f(0.0, 1.0, 0.0), c0) + 0.3*c0.yzx);
        let wide = mix(0.17, 0.31, fract(id*7.3))/RAIN_CELL;
        let off = p - c0*dot(p, c0) + trail;
        let u = dot(off, side)/(wide*(0.85 + 0.25*fall));
        let ahead = dot(off, off) - u*u*wide*wide;
        let room = 0.5 - abs(p*RAIN_CELL - cell - 0.5);
        let inside = smoothstep(0.0, 0.16, min(room.x, min(room.y, room.z)));
        if (abs(u) < 1.0 && inside > 0.0) {
          let mass = planetCloud(w, transpose(w.drift)*c0, vec3f(0.0), 3.0).x;
          // The finer streaks melt together before they are thinner than a pixel.
          let fine = 0.55*(1.0 - smoothstep(0.03, 0.12, t - start));
          let thread = mix(noiseD(vec3f(4.0*u + 40.0*id, 0.9*fall - 0.05*time, 7.0*id)).x,
            noiseD(vec3f(11.0*u + 90.0*id, 1.6*fall - 0.14*time, 3.0*id)).x, fine);
          let body = pow(1.0 - u*u, 3.0);
          let ragged = 1.0 - 0.75*smoothstep(0.25, 1.05, fall + 0.9*(thread - 0.5));
          let tau = RAIN*there*inside*smoothstep(0.0, 0.45, fall)*(1.0 - smoothstep(0.10, 0.19, t - start))*smoothstep(0.10, 0.50, mass)*body*ragged*(0.45 + 2.0*smoothstep(0.32, 0.62, thread))
            *smoothstep(0.7*wide, 3.0*wide, t - start)*smoothstep(-0.3*wide, 0.7*wide, till - t)*exp(-max(ahead, 0.0)/(wide*wide));
          let seen = exp(-tau);
          let q = transpose(w.drift)*(p/r);
          let sun = planetSunlight(q.x, r - 1.0, s);
          light += T*(1.0 - seen)*(sun*(hazy*(0.009 + 0.12*pow(c, 6.0))) + vec3f(0.078, 0.074, 0.076)*((0.55 + 0.45*hazy)*smoothstep(-s - 0.30, 0.75, q.x)));
          T *= seen;
        }
      }
    }
    let near = min(next.x, min(next.y, next.z));
    if (near > far || T < 0.03) { break; }
    let step = select(vec3f(0.0), vec3f(1.0), next == vec3f(near));
    cell += way*step;
    next += step*inv;
  }
  return vec4f(light, T);
}
const RAIN = 4.2;
const RAIN_SHARE = 0.72;
const RAIN_CELL = 28.0;
// Light coming along the recorded ray from the planet and its air, and the
// share of what lies behind that gets through.
struct PlanetLook { light: vec3f, through: vec3f }
// How high over the ground is what a ray mostly sees, in planet radii.
var<private> planetHigh: f32 = 0.0;
fn planetShade(ray: PlanetRay, time: f32) -> PlanetLook {
  let o = ray.o;
  let d = ray.d;
  let s = ray.size;
  let B = dot(o, d);
  let b2 = dot(o, o) - B*B;
  let shell = 1.0 + PLANET_ATMO;
  let half = sqrt(max(shell*shell - b2, 0.0));
  let t0 = max(-B - half, ray.start);
  var to = -B + half;
  if (ray.hit) { to = -B - sqrt(max(1.0 - b2, 0.0)); }
  var ground = vec3f(0.0);
  var hit = ray.hit;

  // Low over the sea the giant waves have relief.
  waveMet.hit = false;
  waveMet.mist = vec2f(0.0);
  waveWall = 0.0;
  waveRim.share = 0.0;
  let relief = 1.0 - smoothstep(0.0008, 0.0016, ray.foot);
  if (relief > 0.0) {
    to = planetWaveHit(o, d, max(t0, ray.start), to, B, b2, time, ray.foot);
    hit = hit || waveMet.hit;
  }
  let mist = waveMet.mist;
  let wave = waveMet.hit;
  var edge = 0.0;
  var crest = vec3f(0.0);
  var solid = select(0.0, 1.0, hit);

  // Clouds: a layer of gas whose tops follow the deck, broken up by billows.
  // Marched front to back, more finely as the pixels shrink.
  let top = 1.0 + PLANET_CLOUD;
  let rootTop = sqrt(max(top*top - b2, 0.0));
  var enter = max(-B - rootTop, ray.start);
  var cover = 0.0;
  var tCloud = to;
  if (b2 < top*top && -B + rootTop > ray.start) {
    var leave = select(-B + rootTop, to, hit);
    // Nothing between the bases and the sea: start or stop at the bases.
    let low = 1.0 + PLANET_CLOUD_BASE;
    if (b2 < low*low) {
      let rootLow = sqrt(low*low - b2);
      if (hit) { leave = min(leave, -B - rootLow); }
      // From below the bases: clouds beyond the gap, none before the sea.
      if (-B - rootLow < ray.start) { enter = select(max(enter, -B + rootLow), ray.start, hit); }
    }
    leave = max(leave, enter + 1e-6);
    let q0 = normalize(o + enter*d);
    let w = planetWeather(q0, time);
    let slant = max(-dot(q0, d), 0.06);
    let foot = ray.foot/sqrt(slant);
    let lean = vec3f(1.0, 0.0, 0.0) - q0*q0.x;
    let sunward = lean*inverseSqrt(max(dot(lean, lean), 1e-5));
    let toSun = normalize(vec3f(1.0, 0.0, 0.0) + 0.35*q0);
    let coarse = planetDetail(PLANET_CLOUD_SCALE, foot, 6.0);
    // How much of the billows the pixel resolves.
    let near = 1.0 - smoothstep(0.0005, 0.0036, ray.foot);
    // From orbit the heads are dots: the winds draw the decks alone.
    let bold = 1.0 - smoothstep(0.00014, 0.00060, ray.foot);
    let close = ray.start > -900.0; // else the camera is far, its distance unknown here
    let ang = readAng();
    var T = 1.0;
    var sumT = 0.0;
    var sumW = 0.0;
    let turnTo = w.drift*toSun;
    let rootLow = sqrt(max(low*low - b2, 0.0));
    let thick = mix(9.0, 24.0, near)/CLOUD_DEEP;
    const STEPS = 128;
    // A dozen steps at least, however short the way through.
    let long = (leave - enter)/mix(8.0, 12.0, near);
    var t = enter;
    var dt = 0.0;
    for (var i = 0; i < STEPS; i++) {
      // As fine as the eye can tell, coarser with the distance.
      let pix = select(ray.foot, min((t - ray.start)*ang, ray.foot), close);
      let fine = max(CLOUD_DEEP*0.055, min(max(1.2*pix, select(0.0, 0.008*(t - ray.start), close)), long));
      if (i == 0) { t += 0.5*fine; dt = fine; }
      if (t >= leave) { break; }
      let p = o + t*d;
      let r = length(p);
      // Under the bases, on to where they come back.
      if (r < low - 1e-5 && t < -B + rootLow) { t = -B + rootLow + 0.5*fine; continue; }
      let q = p/r;
      let level = clamp((r - 1.0 - PLANET_CLOUD_BASE)/CLOUD_DEEP, 0.0, 1.0);
      let mass = cloudDeck(w, q, sunward, coarse, level);
      // The decks change slowly along the layer, the more so for a cloud to
      // reach this level: a ray that skims it, or climbs, goes far in clear air.
      let down = max(-dot(q, d), 0.0);
      if (mass.z > 0.0 || mass.x < -0.25) {
        dt = max(fine, max(mass.z/(0.05 + 0.34*down), 4.0*(-0.25 - mass.x))*CLOUD_DEEP);
        if (3*i > 2*STEPS) { dt = max(dt, (leave - t)/f32(STEPS - i)); }
        t += dt;
        continue;
      }
      // The cells repeat: the decks push them out of line.
      let P = w.drift*p + mass.x*vec3f(0.007, -0.005, 0.006);
      let size = max(foot*pix/ray.foot*mix(2.0, 1.0, bold), 0.45*dt);
      let herd = cellsAtSize(P*CLOUD_HERD, size*CLOUD_HERD);
      let flock = mix(0.20, 1.0, bold);
      let high = cloudHigh(mass.x, mix(0.42, herd.w, flock));
      // Heads and curls eat into the towers, most into the thin edges.
      var body = high - level;
      var head = vec4f(0.4);
      if (body > -0.42 && mass.x > -0.40) {
        head = cellsAtSize(P*CLOUD_HEAD, size*CLOUD_HEAD);
        let curl = cellsAtSize(P.zxy*CLOUD_CURL + 0.5*head.xyx, size*CLOUD_CURL*0.45);
        body += ((head.w - 0.42)*mix(0.10, 0.62, bold) + (curl.w - 0.42)*0.46*near*(1.0 - smoothstep(0.7, 2.2, dt*CLOUD_CURL)))*(0.25 + 0.75*level);
      }
      // Ragged bases under the deck, crisp heads over it.
      let dens = smoothstep(0.0, max(mix(0.34, 0.15, near), 0.7*dt/CLOUD_DEEP), body)*smoothstep(0.02, 0.10, high)
        *smoothstep(0.0, 0.10, level + 0.05 - 0.16*(1.0 - head.w));
      if (dens > 0.002) {
        let tau = dens*dt*thick;
        let seen = exp(-tau);
        let x = q.x;
        let sun = planetDawn(x, PLANET_CLOUD_BASE + CLOUD_DEEP*level, s)*(1.0 - 0.8*w.dim*(1.0 - level));
        // What stands between here and the disk: the cloud above, then the
        // towers on the way.
        let a = CLOUD_DEEP*0.40;
        let b = CLOUD_DEEP*1.60;
        let climb = max(x, 0.0)*1.2 + 0.10;
        let ha = cloudHigh(mass.x + mass.y*a, mix(0.42, cellsAtSize((P + turnTo*a)*CLOUD_HERD, size*CLOUD_HERD).w, flock));
        let hb = cloudHigh(mass.x + mass.y*b, mix(0.42, cellsAtSize((P + turnTo*b)*CLOUD_HERD, size*CLOUD_HERD).w, flock));
        let turned = head.w - cellsAtSize((P + turnTo*(0.22/CLOUD_HEAD))*CLOUD_HEAD, size*CLOUD_HEAD).w;
        let block = 1.3*max(high - level, 0.0)/(0.35 + max(x, 0.0)) + 3.0*max(ha - level - 0.40*climb, 0.0) + 4.2*max(hb - level - 1.60*climb, 0.0);
        // Scattered again and again, light goes deeper than its first straight line.
        let lit = (0.72*exp(-1.9*block) + 0.28*exp(-0.35*block))*(0.36 + 0.64*sphereLight(x, s))*clamp(1.0 + mix(0.5, 1.6, bold)*turned - 0.06*mass.y, 0.35, 1.5);
        let open = (0.40 + 0.60*level)*(0.55 + 0.45*smoothstep(0.1, 0.7, head.w))*(1.0 - 0.5*w.eye);
        let sky = planetAmbient(x, s)*open;
        // Edges glow when the disk stands behind them.
        let rim = pow(max(d.x, 0.0), 6.0)*(1.0 - smoothstep(0.02, 0.34, body))*exp(-0.8*block)*0.80;
        // Skimmed towards the disk, the decks send its light on.
        let skim = 1.0 - min(-dot(q, d)*1.6, 1.0);
        let on = 1.0 + 0.9*skim*skim*pow(max(d.x, 0.0), 4.0)*(1.0 - 0.6*near);
        var glow = (0.92*lit*on + 0.6*rim)*sun + sky;
        let dark = (1.0 - smoothstep(-0.30, 0.05, x));
        if (dark > 0.0) {
          glow += dark*planetLightning(w.base + w.turn*(q - w.q0), mass.x, time, (1e-3 + 0.01*glow.g)/dark)*vec3f(0.55, 0.66, 1.00)*1.1;
        }
        let gain = T*(1.0 - seen);
        ground += gain*glow;
        sumT += gain*t; sumW += gain;
        T *= seen;
        if (T < 0.015) { T = 0.0; break; }
      }
      // Long strides in clear air, short ones near the clouds: down to the highest
      // that the decks could bear here, for the next cluster may stand higher.
      dt = max(fine, max(-0.80*body, (level - cloudHigh(mass.x, 0.9) - 0.15)/(0.15 + down))*CLOUD_DEEP);
      if (3*i > 2*STEPS) { dt = max(dt, (leave - t)/f32(STEPS - i)); }
      t += dt;
    }
    cover = 1.0 - T;
    if (sumW > 1e-4) { tCloud = sumT/sumW; }
    if (cover > 0.5) { planetHigh = length(o + tCloud*d) - 1.0; }
    // The sea, then the crest the ray grazed on its way. In one place: the
    // whole of it is copied at each call.
    for (var k = 0; k < 2; k++) {
      let wall = waveWall;
      var at = to;
      if (k == 1) {
        edge = waveRim.share*relief*(1.0 - cover);
        if (edge <= 0.01) { break; }
        at = waveRim.at.y;
        waveTouch(o, d, at, waveRim.at.z, waveRim.wave, waveRim.lane);
        waveMet.hit = true;
      } else if (!hit || cover >= 0.985) { continue; }
      let qs = normalize(o + at*d);
      // Shadow: the clouds between this point and the disk.
      let rise = PLANET_CLOUD*0.65/max(qs.x, 0.10);
      let leanS = vec3f(1.0, 0.0, 0.0) - qs*qs.x;
      let above = planetCloud(w, normalize(qs + leanS*min(rise, 0.05)), vec3f(0.0), min(coarse, 4.0)).x;
      let shade = select((1.0 - 0.78*smoothstep(-0.05, 0.45, above))*(1.0 - 0.7*w.dim), 1.0, k == 1);
      let footSea = ray.foot/select(sqrt(max(-dot(qs, d), 0.06)), 1.0, k == 1);
      let sea = planetSea(w, qs, d, s, footSea, shade, time, relief);
      if (k == 0) { ground += (1.0 - cover)*sea; } else { crest = sea; waveWall = wall; }
    }
    solid = max(solid, cover);
  }
  // The air before a wave lies in its shade.
  let dusk = 1.0 - 0.80*relief*clamp(waveWall, 0.0, 1.0);
  // Over the open sea the haze is thin: it would whiten the troughs.
  let thin = 1.0 - 0.60*relief*select(0.0, 1.0, hit && !wave);
  // The weather under the decks, for an eye that is not far over them.
  let low = 1.0 + PLANET_CLOUD_BASE;
  if (ray.start > -900.0 && b2 < low*low) {
    let down = 1.0 - smoothstep(PLANET_CLOUD, 2.0*PLANET_CLOUD, length(o + ray.start*d) - 1.0);
    let root = sqrt(low*low - b2);
    let from0 = max(-B - root, ray.start);
    let till = min(to, -B + root);
    if (down > 0.0 && from0 < till) {
      let rain = planetRain(o, d, from0, till, B, s, dusk*thin, time);
      // From over the decks, what they leave to see.
      let part = down*(1.0 - select(0.0, cover, from0 > ray.start));
      let clear = mix(1.0, rain.w, part);
      ground = max(ground*clear + part*rain.rgb, vec3f(0.0));
      solid = 1.0 - (1.0 - solid)*clear;
    }
  }
  // The veil: over all of it from above, behind it from below.
  let ceil = 1.0 + VEIL_HIGH;
  if (b2 < ceil*ceil) {
    let root = sqrt(ceil*ceil - b2);
    let over = -B - root > ray.start;
    let tv = select(-B + root, -B - root, over);
    if (tv > ray.start && (over || (!hit && solid < 0.98))) {
      let qv = normalize(o + tv*d);
      let slant = max(abs(dot(qv, d)), 0.05);
      let pix = select(ray.foot, min((tv - ray.start)*readAng(), ray.foot), ray.start > -900.0);
      var veil = cloudVeil(planetWeather(qv, time), qv, pix/slant);
      if (veil > 0.0) {
        // Edge-on it thins out, or its shell would draw a line in the sky.
        // Close to the eye too: crossing it would cover the sky at once.
        veil = (1.0 - exp(-veil*min(0.55/slant, 1.8)))*smoothstep(0.05, 0.22, slant)*select(0.34, 1.0, over)
          *smoothstep(0.0, 0.016, tv - ray.start);
        let c = max(d.x, 0.0);
        let shine = planetDawn(qv.x, VEIL_HIGH, s)*(0.26 + 0.40*smoothstep(-s, s, qv.x)*(0.5 + pow(c, 8.0))) + planetAmbient(qv.x, s);
        if (over) { ground = mix(ground, shine, veil); }
        else { ground += (1.0 - solid)*veil*shine; }
        solid = 1.0 - (1.0 - solid)*(1.0 - veil);
      }
    }
  }

  // Spray before the wave: it glows against the disk above the crest, and
  // hangs grey in the shade of the wave below it.
  if (mist.x > 0.001) {
    let qm = normalize(o + min(to, tCloud)*d);
    let veil = 1.0 - exp(-mist.x*relief);
    let c = max(d.x, 0.0);
    let sunlit = mist.y/mist.x;
    let glow = planetSunlight(qm.x, PLANET_WAVE, s)*(sunlit*(0.16 + 0.85*pow(c, 8.0) + 0.30*c*c) + 0.05) + planetAmbient(qm.x, s)*1.5;
    ground = mix(ground, glow, veil);
    solid = max(solid, veil);
  }

  // The crest it grazed, over what lies behind and its spray: a smooth
  // outline.
  if (edge > 0.01) {
    ground = mix(ground, crest, edge);
    solid = max(solid, edge);
  }

  // Air: single scattering along the line, samples gathered near the ground,
  // plus a share for the light scattered several times.
  let end = mix(to, min(tCloud, to), cover);
  let c = d.x;
  let rayleigh = 0.1875*(1.0 + c*c);
  // Henyey-Greenstein lobe, already blurred by the width of the source.
  let mie = 0.25*(1.0 - 0.5184)/pow(1.5184 - 1.44*c, 1.5);
  let gloom = 0.30 + 0.70*dusk;
  let mid = clamp(-B, t0, end);
  var depth = vec3f(0.0);
  var air = vec3f(0.0);
  const N = 12;
  var edge0 = t0;
  for (var i = 0; i < N; i++) {
    let v = 2.0*f32(i + 1)/f32(N) - 1.0;
    let g = v*(0.30 + 0.70*v*v);
    let edge1 = select(mix(mid, end, g), mix(mid, t0, -g), g < 0.0);
    let dt = edge1 - edge0;
    let p = o + 0.5*(edge0 + edge1)*d;
    edge0 = edge1;
    if (dt <= 0.0) { continue; }
    let r = length(p);
    let h = max(r - 1.0, 0.0);
    let densR = exp(-h/PLANET_HR)*dt/PLANET_HR;
    let densM = exp(-h/PLANET_HM)*dt/PLANET_HM;
    let step = PLANET_TAU_R*densR + PLANET_TAU_O*densR + vec3f(1.1*PLANET_TAU_M*densM);
    let mean = exp(-(depth + 0.5*step));
    let x = p.x/r;
    let sun = planetSunlight(x, h, s);
    let many = 0.075*smoothstep(-s - 0.10, 0.60, x);
    air += mean*(PLANET_TAU_R*densR*(rayleigh*sun*gloom + many*vec3f(0.55, 0.80, 1.0)) + PLANET_TAU_M*thin*densM*(mie*dusk*sun + 0.5*many));
    depth += step;
  }
  var out: PlanetLook;
  out.through = exp(-depth);
  var light = ground*out.through + air;
  // Faint green line of the upper air, seen edge-on at night.
  let lowest = sqrt(max(b2, 0.0)) - 1.0;
  if (!hit && lowest > 0.0) {
    let line = (lowest - 0.026)/0.0042;
    light += vec3f(0.10, 0.24, 0.13)*0.050*exp(-line*line);
  }
  light += planetAurora(o, d, t0, select(to, 1e3, !hit), time)*0.050;
  out.light = light;
  out.through *= 1.0 - solid;
  return out;
}
// The frozen planet (u.probe.x = 2.25), on the ocean's orbit and in its place:
// ranges of snow over glaciers, and above them a deck of clouds frozen solid,
// broken into plates with sheer edges. Near it both are marched as surfaces;
// from orbit the plain sphere carries them.
fn iceOn() -> bool { return iceScene || (!kerrCinemaSingle && u.probe.x > 2.1 && u.probe.x < 2.4); }
const ICE_HIGH = 0.0090;  // of the ranges, in planet radii
const ICE_DECK = 0.0175;  // middle of the frozen clouds,
const ICE_PLATE = 0.0042; // half their thickness,
const ICE_WHITE = vec3f(0.88, 1.01, 1.10); // snow light, paler than the sea's
const ICE_TOP = 0.0250;   // and above it all
// noiseD from very near. A sampler weighs texels in steps of 1/256, which up
// close are stairs; it is read on a step, and its slope leads from there.
fn noiseF(p: vec3f) -> vec4f {
  let at = round(p*1024.0)*(1.0/1024.0);
  let n = noiseD(at);
  return vec4f(n.x + dot(n.yzw, p - at), n.yzw);
}
// The land at q: height in x, its gradient in yzw. The octaves of its ridges
// fade in with their count.
fn iceLand(q: vec3f, octaves: f32) -> vec4f {
  // Broad plains where the glaciers lie, ranges between them.
  let a = noiseF(q*6.0 + vec3f(3.1, 0.7, 5.2));
  let e = clamp((a.x - 0.32)/0.26, 0.0, 1.0);
  let range = 0.26 + 0.74*e*e*(3.0 - 2.0*e);
  let dRange = a.yzw*(6.0*0.74*6.0*e*(1.0 - e)/0.26);
  var m = mat3x3f(vec3f(23.0, 0.0, 0.0), vec3f(0.0, 23.0, 0.0), vec3f(0.0, 0.0, 23.0));
  let bend = noiseF(q*11.0 + vec3f(5.0, 8.0, 1.0)).x - 0.5;
  var p = 23.0*q + bend*vec3f(1.9, -1.3, 1.6);
  var sum = 0.0;
  var slope = vec3f(0.0);
  var amp = 0.56;
  for (var i = 0; i < 9; i++) {
    let k = octaves - f32(i);
    if (k <= 0.0) { break; }
    let n = noiseF(p);
    // Crests rounded by the snow: 1 - |v|, smooth at the top.
    let v = 2.0*n.x - 1.0;
    let r = sqrt(v*v + 0.012);
    let w = amp*min(k, 1.0)/(1.0 + 0.0020*dot(slope, slope));
    sum += w*(1.0 - r);
    slope -= w*(2.0*v/r)*(n.yzw*m);
    p = PLANET_OCTAVE*p + vec3f(1.7, 9.2, 4.1);
    m = PLANET_OCTAVE*m;
    amp *= 0.50;
  }
  let h = sum*sum;
  let up = ICE_HIGH*range*h;
  return vec4f(up, ICE_HIGH*(dRange*h + 2.0*range*sum*slope));
}
// Frozen clouds at p: about the distance to their surface, positive inside.
// detail: 0 the plates alone, as the camera knows them, up to 4 with all that
// the cold carved.
var<private> iceClear: bool = false; // over or under all of them
// How far a ray goes before it could reach their layer, when it is clear of it: it
// skims it more often than not. near: how fast it comes closer.
fn iceSkim(flat: f32, near: f32) -> f32 { return clamp((-flat - 0.0026)/(max(near, 0.0) + 0.06), -0.70*flat, 0.05); }
fn iceCloud(p: vec3f, detail: f32) -> f32 {
  let r = length(p);
  let q = p/r;
  // Drawn out along the parallels, bent by the winds that froze with them.
  let wind = noiseF(q*4.0 + vec3f(8.4, 2.1, 1.9));
  let mid = 1.0 + ICE_DECK + 0.0014*wind.y;
  let high = r - mid;
  let flat = ICE_PLATE - abs(high);
  // Too far over or under them for the rest to matter.
  iceClear = flat < -0.0030;
  if (iceClear) { return flat; }
  let c = q*vec3f(7.0, 15.0, 7.0) + (wind.x - 0.5)*vec3f(1.8, 2.6, -1.5);
  // The finer two are turned: along the parallels they would line up in rows.
  let k0 = PLANET_OCTAVE*c;
  let chip = noiseF(k0*3.5 + vec3f(2.0, 7.0, 3.0)).x - 0.5;
  let chip2 = noiseF(k0*10.2 + vec3f(6.0, 1.0, 8.0)).x - 0.5;
  let deck = noiseF(c).x*0.60 + noiseF(c*2.7 + vec3f(4.0, 1.0, 6.0)).x*0.30 + 0.05 + 0.10*chip + 0.075*chip2;
  // Rifts split the plates into cliffs that face each other, along a broken
  // line.
  let split = noiseF(c*1.6 + vec3f(9.0, 3.0, 5.0));
  let rift = abs(split.x - 0.5 + 0.024*chip + 0.055*chip2);
  let side = min((deck - 0.465)*0.100, (rift - 0.045)*0.080);
  // Sheer walls, a round shoulder.
  let k = 0.0022;
  let b = clamp(0.5 + 0.5*(side - flat)/k, 0.0, 1.0);
  var body = mix(side, flat, b) - k*b*(1.0 - b);
  if (detail > 0.0 && body > -0.0030) {
    // Folds with sharp crests, as crumpled rock, deeper underneath.
    // Drawn out by the wind: furrows, not pits.
    let n0 = noiseF(p*vec3f(85.0, 215.0, 85.0) + 1.5*wind.yzw + 0.8*split.yzw);
    let v0 = 2.0*n0.x - 1.0;
    // They thin out away from the plate, or some would hang in the air alone.
    let held = smoothstep(-0.0016, 0.0, body);
    body += (0.0039 - 0.34*high)*((1.0 - sqrt(v0*v0 + 0.0012))*held - 0.70)*min(detail, 1.0);
    if (detail > 1.0 && body > -0.0022) {
      // Hollows melted side by side, blades of ice between them.
      let cup = max(cellsD(p*380.0 + 0.55*n0.yzw).x, 0.26);
      // Beds of old snow stand out of the walls, flutes run down them.
      var wall = 0.0;
      if (b < 0.97) {
        let bed = noiseF(q*70.0 + q*((r - 1.0)*1500.0 + 1.6*n0.x)).x;
        let flute = noiseF(q*620.0 + p*120.0 + 0.8*n0.yzw).x;
        wall = (1.0 - b)*(0.0020*(bed - 0.5) - 0.0009*abs(2.0*flute - 1.0));
      }
      body += (mix(0.0016, select(0.0017, 0.0006, high > 0.0), b)*(cup - 0.52) + wall)*min(detail - 1.0, 1.0);
      if (detail > 2.0 && body > -0.0010) {
        let n2 = noiseF(p*1300.0 + 0.5*n0.yzw);
        body += 0.00062*(0.62 - abs(2.0*n2.x - 1.0))*min(detail - 2.0, 1.0);
        if (detail > 3.0 && body > -0.0004) {
          body += 0.00026*(cellsD(p*3900.0 + 0.5*n2.yzw).x - 0.5)*min(detail - 3.0, 1.0);
        }
      }
    }
  }
  return body;
}
// Light that reaches p through the frozen clouds, the source being wide.
fn iceShade(p: vec3f, near: f32) -> f32 {
  let up = normalize(p);
  let toSun = normalize(vec3f(1.0, 0.0, 0.0) + 0.45*up);
  var dark = 0.0;
  var s = 0.0016;
  for (var i = 0; i < 5; i++) {
    dark += clamp(0.5 + iceCloud(p + s*toSun, near)/(0.10*s + 0.0006), 0.0, 1.0);
    s *= 2.1;
  }
  return exp(-0.62*dark);
}
// Where the line o + t*d meets the land or the clouds, between t0 and t1.
// share: how much of the pixel it fills.
struct IceMet { t: f32, cloud: bool, hit: bool, share: f32 }
// A step goes as far as the gap allows if the land rose towards the ray at the
// slope of its walls: a ray that skims it goes farther than one that dives.
fn iceMarch(o: vec3f, d: vec3f, t0: f32, t1: f32, foot: f32, near: bool, clear: f32) -> IceMet {
  var out = IceMet(t1, false, false, 1.0);
  var graze = vec3f(1.0, t1, 0.0); // the nearest miss: gap in pixels, place, cloud
  var t = max(t0, clear);
  var last = t;
  let ang = readAng();
  for (var i = 0; i < 200; i++) {
    if (t >= t1) { break; }
    let p = o + t*d;
    let r = length(p);
    let pix = select(foot, (t - t0)*ang, near);
    let high = r - 1.0;
    var step = 1.0;
    if (high < ICE_HIGH*1.05) {
      let land = high - iceLand(p/r, clamp(log2(0.5/(23.0*max(pix, 1e-5))), 1.0, 5.0)).x;
      if (land < 0.3*pix) {
        if (i == 0 && t > t0) { t = t0; continue; }
        out.hit = true; break;
      }
      // The highest walls are the steepest: seen along the ground, too long a step
      // jumps over their tops.
      let steep = high > 0.0035 && dot(p, d) > -0.08*r;
      step = land/max(select(1.0, 2.4, steep) - dot(p, d)/r, 0.5);
      if (land < graze.x*pix) { graze = vec3f(land/pix, t, 0.0); }
    } else {
      step = max((high - ICE_HIGH)*0.9, 0.0006);
    }
    if (high > ICE_DECK - 0.0095) {
      let body = iceCloud(p, clamp(log2(0.0018/max(pix, 1e-5)), 0.0, 4.0));
      if (body > -0.3*pix) {
        if (i == 0 && t > t0) { t = t0; continue; }
        out.hit = true; out.cloud = true; break;
      }
      let near = dot(p, d)/r*select(-1.0, 1.0, high < ICE_DECK);
      step = min(step, select(-0.70*body, iceSkim(body, near), iceClear));
      if (-body < graze.x*pix) { graze = vec3f(-body/pix, t, 1.0); }
    } else if (dot(p, d) > 0.0) {
      step = min(step, max((ICE_DECK - 0.0090 - high)/max(dot(p, d)/r, 0.15), 0.0004));
    }
    last = t;
    t += max(step, max(0.7*pix/clamp(abs(dot(p, d)), 0.25, 1.0), 0.00003));
  }
  // Out of steps, the ray grazes the ground or the clouds: it ends there. In clear
  // air it goes on, or it would draw a line over the horizon.
  if (!out.hit && t < t1) {
    let p = o + t*d;
    out.cloud = length(p) > 1.0 + ICE_DECK - 0.0095;
    if (out.cloud && iceCloud(p, 0.0) < -0.0008) { t = t1; } else { out.hit = true; last = t; }
  }
  out.t = min(t, t1);
  if (out.hit && t > t0) {
    var lo = last;
    var hi = t;
    for (var k = 0; k < 4; k++) {
      let m = 0.5*(lo + hi);
      let p = o + m*d;
      let r = length(p);
      let pix = select(foot, (m - t0)*ang, near);
      var inside = false;
      if (out.cloud) { inside = iceCloud(p, clamp(log2(0.0018/max(pix, 1e-5)), 0.0, 4.0)) > 0.0; }
      else { inside = r - 1.0 < iceLand(p/r, clamp(log2(0.5/(23.0*max(pix, 1e-5))), 1.0, 5.0)).x; }
      if (inside) { hi = m; } else { lo = m; }
    }
    out.t = hi;
  }
  if (!out.hit && graze.x < 1.0 && t1 > t0) {
    out = IceMet(graze.y, graze.z > 0.5, true, 1.0 - graze.x);
  }
  return out;
}
// What lies along the parallels on the frozen ground: drifts, long stripes of
// ash, blades of ice; the belts meet along a broken line.
struct IceLay { drift: f32, ash: f32, blade: vec4f }
fn iceLay(q: vec3f, sway: f32, broken: f32, pix: f32) -> IceLay {
  var lay = IceLay(0.0, 0.0, vec4f(0.0));
  let along = atan2(q.z, q.x);
  let lat = evenY(q);
  let belt = beltOf(q);
  let other = smoothstep(0.38, 0.62, belt.y + 0.6*(broken - 0.5));
  for (var j = 0; j < 2; j++) {
    let share = select(1.0 - other, other, j == 1);
    if (share <= 0.0) { continue; }
    let ring = belt.x*f32(1 + j);
    lay.drift += share*noiseF(vec3f(along*ringTiles(18.0, ring), lat*170.0 + 13.0*sway, 6.0)).x;
    lay.ash += share*(noiseF(vec3f(along*ringTiles(3.0, ring), lat*95.0 + 4.0*sway, 4.0)).x*0.6
      + noiseF(vec3f(along*ringTiles(8.0, ring), lat*270.0 + 15.0*sway, 9.0)).x*0.4);
    lay.blade += share*cellsAtSize(vec3f(along*ringTiles(589.0, ring) + 9.0*sway, lat*420.0, 2.0), pix*1500.0);
  }
  return lay;
}
// Snow that races over the ground, in gusts: threads that part and join, finer
// and finer down to the pixel.
fn iceBlown(q: vec3f, time: f32, pix: f32) -> f32 {
  let along = atan2(q.z, q.x);
  let lat = evenY(q);
  let sway = noiseF(q*30.0 + vec3f(0.0, time*0.05, 0.0)).x;
  let belt = beltOf(q);
  let other = smoothstep(0.38, 0.62, belt.y + 0.6*(sway - 0.5));
  var wisp = 0.0;
  var gust = 0.0;
  for (var j = 0; j < 2; j++) {
    let share = select(1.0 - other, other, j == 1);
    if (share <= 0.0) { continue; }
    let ring = belt.x*f32(1 + j);
    let wide = noiseF(vec3f(along*ringTiles(35.0, ring) + time*0.55, lat*900.0 + 5.0*sway, 3.0));
    let thin = noiseF(vec3f(along*ringTiles(102.0, ring) + time*1.10 + 0.5*wide.z, lat*2900.0 + 14.0*sway + 0.7*wide.y, 8.0));
    let hair = noiseF(vec3f(along*ringTiles(230.0, ring) + time*1.70 + 0.5*thin.z, lat*8300.0 + 40.0*sway + 0.9*thin.y, 5.0)).x;
    wisp += share*(wide.x*0.42 + thin.x*0.33 + mix(hair, 0.5, smoothstep(0.15, 0.60, pix*8300.0))*0.25);
    gust += share*noiseF(vec3f(along*ringTiles(10.0, ring) + time*0.22, lat*60.0, 1.0)).x;
  }
  return smoothstep(0.40, 0.70, gust)*smoothstep(0.48, 0.70, wisp);
}
fn iceLook(ray: PlanetRay, time: f32) -> PlanetLook {
  let o = ray.o;
  let d = ray.d;
  let s = ray.size;
  let B = dot(o, d);
  let b2 = dot(o, o) - B*B;
  let shell = 1.0 + PLANET_ATMO;
  let half = sqrt(max(shell*shell - b2, 0.0));
  let t0 = max(-B - half, ray.start);
  var to = -B + half;
  if (ray.hit) { to = -B - sqrt(max(1.0 - b2, 0.0)); }
  let near = ray.start > -900.0;
  var met = IceMet(to, false, ray.hit, 1.0);
  let top = 1.0 + ICE_TOP;
  if (b2 < top*top) {
    let root = sqrt(top*top - b2);
    let from0 = max(-B - root, ray.start);
    let till = min(to, -B + root);
    if (from0 < till) {
      let m = iceMarch(o, d, from0, till, ray.foot, near, ray.start + aheadClear);
      if (m.hit && (m.share == 1.0 || !ray.hit)) { met = m; }
    }
  }
  var ground = vec3f(0.0);
  if (met.hit) {
    let p = o + met.t*d;
    let r = length(p);
    planetHigh = r - 1.0;
    let q = p/r;
    let pix = max(select(ray.foot, (met.t - ray.start)*readAng(), near), 1e-5);
    var n = q;
    var tint = vec3f(0.80, 0.84, 0.88);
    var open = 1.0;  // to the sky
    var gloss = 0.0;
    var thin = 0.0;
    var hollowed = 1.0;
    var level = 1.0;
    let far = smoothstep(0.0002, 0.0012, pix);
    if (met.cloud) {
      let e = max(1.6*pix, 0.00006);
      let detail = clamp(log2(0.0018/pix), 0.0, 4.0);
      let k = vec2f(1.0, -1.0);
      n = -normalize(k.xyy*iceCloud(p + e*k.xyy, detail) + k.yyx*iceCloud(p + e*k.yyx, detail)
        + k.yxy*iceCloud(p + e*k.yxy, detail) + k.xxx*iceCloud(p + e*k.xxx, detail) + vec3f(1e-9));
      n = normalize(mix(n, q, 0.45*far)); // walls narrower than a pixel or so
      let up = dot(n, q);
      // How buried the point is, in its hollow and between the folds.
      let bury = clamp(1.0 + iceCloud(p + 0.0011*n, min(detail, 2.0))/0.0011, 0.0, 1.0);
      let hollow = mix(1.0 - 0.86*bury, 1.0, far);
      open = (0.42 + 0.40*up + 0.18*up*up)*hollow;
      let into = iceCloud(p - 0.0016*n, 0.0);
      thin = exp(-max(into, 0.0)*650.0)*hollow;
      // The winds drew long grey bands in the tops before they froze.
      let blown = noiseF(q*4.0 + vec3f(8.4, 2.1, 1.9)).yzw;
      let drawn = q*vec3f(9.0, 34.0, 9.0) + 1.1*blown;
      let bent = noiseF(drawn);
      let bent2 = noiseF(drawn*3.1 + vec3f(5.0));
      let band = bent.x*0.6 + bent2.x*0.4;
      // They lie in long folds, which the low light brings out.
      let fold = (bent.yzw*0.6 + bent2.yzw*(0.4*2.2))*vec3f(1.0, 3.0, 1.0);
      n = normalize(n - 0.16*smoothstep(0.5, 0.95, up)*(fold - q*dot(fold, q)));
      // Beds of old, grey ice show in the walls, ash in the folds.
      let layer = noiseF(vec3f(q.x*30.0, (r - 1.0)*2300.0 + 3.0*noiseF(q*60.0).x, q.z*30.0)).x;
      let rime = cellsAtSize(p*2600.0, pix*2600.0).w;
      tint = mix(vec3f(0.44, 0.47, 0.47), vec3f(0.76, 0.78, 0.77), smoothstep(-0.5, 0.6, up + 0.5*(rime - 0.4)));
      tint *= 1.0 - 0.45*(1.0 - smoothstep(0.35, 0.8, abs(up)))*smoothstep(0.42, 0.66, layer);
      tint *= mix(vec3f(0.42, 0.45, 0.46), vec3f(1.0), hollow);
      tint *= mix(0.62 - 0.22*far, 1.10, smoothstep(0.30, 0.66, band));
      if (far > 0.0) { tint = mix(tint, vec3f(0.36, 0.41, 0.46), 0.8*far*exp(-max(iceCloud(q*(1.0 + ICE_DECK), 0.0), 0.0)*900.0)); }
      gloss = 0.5*hollow*(1.0 - smoothstep(0.2, 0.7, up));
    } else {
      let land = iceLand(q, clamp(log2(0.62/(23.0*pix)), 1.0, 9.0));
      let slope = land.yzw - q*dot(q, land.yzw);
      n = normalize(q - slope);
      let up = dot(n, q);
      level = up;
      // Snow holds on the gentle slopes; the steep ones are bare ice, and the
      // glaciers carry long stripes of ash.
      let floor = 1.0 - smoothstep(0.42, 0.56, noiseF(q*6.0 + vec3f(3.1, 0.7, 5.2)).x);
      let sway = noiseF(q*8.0).x + 0.35*noiseF(q*27.0).x;
      let rough0 = noiseF(q*33.0 + vec3f(1.0, 6.0, 2.0)).x;
      let lay = iceLay(q, sway, rough0, pix);
      let drift = lay.drift;
      let ash = lay.ash;
      let blade = lay.blade;
      // Black grit everywhere, frosted white: by the shape of the land, by
      // drifts, by patches, then stone by stone.
      let patchy = noiseF(q*640.0 + vec3f(4.0*drift)).x;
      let clod = cellsAtSize(q*2900.0 + 0.6*patchy, 2.0*pix*2900.0);
      let lump = noiseF(q*2900.0);
      let fine = 1.0 - smoothstep(0.15, 0.80, pix*8100.0);
      var stone = vec4f(0.5, 0.0, 0.0, 0.0);
      var grit = 0.43;
      if (fine > 0.0) {
        stone = noiseF(q*8100.0 + 0.9*lump.yzw);
        let grain = cellsAtSize(q*26000.0 + 1.2*stone.yzw, pix*26000.0).w;
        grit += fine*0.9*(stone.x - 0.5) + 0.8*(grain - 0.43)*(1.0 - smoothstep(0.15, 0.80, pix*26000.0));
      }
      // What a pixel cannot hold fades to its mean.
      let cover = 1.5*(drift - 0.5)*(1.0 - smoothstep(0.10, 0.45, pix*170.0)) + 1.0*(patchy - 0.5)*(1.0 - smoothstep(0.15, 0.60, pix*640.0)) + 0.75*(clod.w - 0.43) + 1.5*(grit - 0.43);
      var snow = smoothstep(-0.34, 0.42, 1.25*cover + 1.6*(up - 0.95) - 0.10);
      snow *= 1.0 - 0.72*(0.4 + 0.6*floor)*smoothstep(0.44, 0.60, ash + 0.10*(patchy - 0.5));
      // The glaciers break into blades: ice under the frost, grey green.
      let torn = floor*smoothstep(0.40, 0.58, rough0);
      let crack = torn*(1.0 - smoothstep(0.05, 0.22 + 1500.0*pix, blade.y))*(1.0 - smoothstep(0.10, 0.60, pix*1500.0));
      let ice = max(torn*(1.0 - 0.7*snow), 0.8*(1.0 - smoothstep(0.62, 0.84, up)));
      let rock = mix(vec3f(0.027, 0.042, 0.049), vec3f(0.070, 0.101, 0.113), grit);
      tint = mix(rock, mix(vec3f(0.13, 0.19, 0.20), vec3f(0.34, 0.42, 0.42), blade.x), ice*(0.35 + 0.65*blade.z));
      tint = mix(tint, vec3f(0.70, 0.72, 0.71)*(0.80 + 0.35*clod.w), snow);
      tint = mix(tint, vec3f(0.03, 0.06, 0.07), 0.9*crack);
      // Their relief, as far as the pixel shows it.
      let rough = 1.0 - smoothstep(0.06, 0.36, pix*2900.0);
      let rougher = 1.0 - smoothstep(0.10, 0.50, pix*640.0);
      let bump = 0.17*rougher*noiseF(q*640.0 + vec3f(4.0*drift)).yzw*(0.6 + torn) + 0.13*rough*lump.yzw + 0.16*fine*stone.yzw;
      n = normalize(n - (bump - n*dot(bump, n)));
      hollowed = 1.0 - 0.55*crack - 0.30*rough*(1.0 - clod.w);
      // From orbit, the mist at the foot of the clouds and the snow they shed.
      if (far > 0.0) { tint = mix(tint, vec3f(0.13, 0.22, 0.31), 0.72*far*exp(min(iceCloud(q*(1.0 + ICE_DECK), 0.0), 0.0)*420.0)); }
      open = (0.45 + 0.55*up)*hollowed;
      gloss = ice*(1.0 - snow);
    }
    let sun = mix(planetSunlight(q.x, r - 1.0, s), planetDawn(q.x, r - 1.0, s), 0.10 + 0.60*far)*ICE_WHITE;
    let sky = planetAmbient(q.x, s)*select(vec3f(1.62, 1.42, 1.16), vec3f(2.45, 1.47, 0.87), met.cloud);
    var shade = iceShade(p + n*max(2.0*pix, 0.0003), select(0.0, clamp(log2(0.0045/pix), 0.0, 1.0), met.cloud));
    shade = mix(shade, 1.0, 0.20*far);
    let lit = sphereLight(dot(n, vec3f(1.0, 0.0, 0.0)), s)*shade;
    ground = tint*(lit*sun + sky*select(1.15, 1.5, met.cloud)*open*mix(0.55, 1.0, shade));
    // Light crosses the thin edges and comes out blue.
    let back = pow(max(d.x, 0.0), 3.0);
    ground += thin*(1.0 - 0.8*far)*vec3f(0.20, 0.31, 0.38)*sun*(0.25 + 0.75*back)*(0.35 + 0.65*shade);
    // Snow blown over the ground, in long wisps that race with the wind. It
    // does not climb the walls.
    if (!met.cloud && pix < 0.0004) {
      let low = pow(1.0 - max(-dot(q, d), 0.0), 3.0);
      let veil = 0.75*low*iceBlown(q, time, pix)*(1.0 - smoothstep(0.0001, 0.0004, pix))*smoothstep(0.80, 0.97, level);
      ground = mix(ground, vec3f(0.62)*sun*(0.35 + 0.65*shade)*(0.30 + pow(max(d.x, 0.0), 4.0)) + 1.4*sky, veil);
    }
    let mu = max(-dot(n, d), 0.02);
    ground += sun*planetGlitter(reflect(d, n), 0.22)*(0.02 + 0.6*pow(1.0 - mu, 5.0))*(0.15 + 1.2*gloss)*shade;
  }
  // Air, and the frozen haze that lies in the hollows.
  let end = met.t;
  let c = d.x;
  let rayleigh = 0.1875*(1.0 + c*c);
  let mie = 0.25*(1.0 - 0.5184)/pow(1.5184 - 1.44*c, 1.5);
  let mid = clamp(-B, t0, end);
  var depth = vec3f(0.0);
  var air = vec3f(0.0);
  const N = 10;
  var edge0 = t0;
  let tauR = vec3f(0.062, 0.092, 0.122);
  for (var i = 0; i < N; i++) {
    let v = 2.0*f32(i + 1)/f32(N) - 1.0;
    let g = v*(0.30 + 0.70*v*v);
    let edge1 = select(mix(mid, end, g), mix(mid, t0, -g), g < 0.0);
    let dt = edge1 - edge0;
    let p = o + 0.5*(edge0 + edge1)*d;
    edge0 = edge1;
    if (dt <= 0.0) { continue; }
    let r = length(p);
    let h = max(r - 1.0, 0.0);
    let densR = exp(-h/PLANET_HR)*dt/PLANET_HR;
    let densM = exp(-h/PLANET_HM)*dt/PLANET_HM;
    // Ice dust that lies on the ground.
    let densF = 0.024*exp(-h/0.0032)*dt/0.0032;
    let step = tauR*densR + vec3f(0.036*densM + densF);
    let mean = exp(-(depth + 0.5*step));
    let x = p.x/r;
    let sun = planetSunlight(x, h, s)*ICE_WHITE;
    let many = 0.110*smoothstep(-s - 0.10, 0.60, x);
    air += mean*(tauR*densR*(rayleigh*sun + many*vec3f(0.75, 0.88, 1.0)) + 0.035*densM*(mie*sun + 0.8*many) + densF*(0.3*mie*sun + 2.3*many*vec3f(0.95, 1.0, 0.99)));
    depth += step;
  }
  var look: PlanetLook;
  look.through = exp(-depth);
  look.light = ground*look.through*met.share + air;
  look.through *= 1.0 - select(0.0, met.share, met.hit);
  return look;
}
// The desert planet (u.probe.x = 2.45), on the ocean's orbit and in its place:
// seas of dunes around tables of layered rock, under a haze of dust. Near it the
// land is marched as a surface; from orbit the plain sphere carries it.
fn sandOn() -> bool { return sandScene || (!kerrCinemaSingle && u.probe.x > 2.4 && u.probe.x < 2.5); }
const SAND_HIGH = 0.0105; // of the tables of rock, in planet radii
const SAND_TOP = 0.0125;  // above it all
const DUNE = 0.175;       // height of a dune, over its width
const SAND_WHITE = vec3f(1.04, 0.97, 0.88);
// Dunes: the level lines of a noise, which run side by side, bend and join as crests
// do. phase and grad: that noise, many levels of it, and its gradient over q. The
// wind blows along east: the side it climbs is long, the other one steep. Narrow
// dunes are low and wide ones tall, so that their slopes are those of sand.
// Returns the height, where on the dune (0 in the trough, 1 on the crest), and how
// fast the height grows with the phase.
fn duneOn(phase: f32, grad: vec3f, east: vec3f, widest: f32, pix: f32) -> vec3f {
  let g2 = dot(grad, grad);
  let g = sqrt(g2 + 1e-6);
  let long = 0.5 + 0.24*dot(grad, east)/g;
  let f = fract(phase);
  let climbs = f < long;
  let w = select((1.0 - f)/(1.0 - long), f/long, climbs);
  // Where they grow wider than this they flatten out.
  let size = g/(g2 + 1.0/(widest*widest));
  // Along the crest itself a pixel sees both sides.
  let rim = clamp(abs(f - long)/(1.5*g*pix), 0.0, 1.0);
  let side = select(-1.0/(1.0 - long), 1.0/long, climbs);
  return vec3f(size*w*w*(1.35 - 0.35*w), w, size*w*(2.70 - 1.05*w)*mix(0.5*(1.0/long - 1.0/(1.0 - long)), side, rim));
}
// The land at q: its height, how far the rock stands out of the sand (negative
// under it), and its slope. pix: what a pixel covers there, finer relief is left out.
// close: it is what the light falls on that counts. The card reads a texture by
// steps of 1/256 between two texels, which put notches in the crests at one's feet;
// there it is read between them exactly.
struct SandAt { high: f32, bare: f32, slope: vec3f }
fn noiseExact(p: vec3f) -> vec4f {
  let t = p*4.0 - 0.5;
  let low = floor(t);
  let f = t - low;
  var sum = vec4f(0.0);
  for (var k = 0; k < 8; k++) {
    let corner = vec3i(k & 1, (k >> 1u) & 1, k >> 2u);
    let w = mix(1.0 - f, f, vec3f(corner));
    sum += (w.x*w.y*w.z)*textureLoad(noiseTex, (vec3i(low) + corner) & vec3i(63), 0);
  }
  return sum;
}
fn noiseSand(p: vec3f, close: bool) -> vec4f {
  if (close) { return noiseExact(p); }
  return noiseF(p);
}
fn sandLand(q: vec3f, pix: f32, close: bool) -> SandAt {
  let wide = noiseF(q*3.7 + vec3f(2.3, 6.1, 0.9));
  let bent = noiseSand(q*11.0 + vec3f(5.0, 8.0, 1.0), close).yzw;
  // The rock: broad swells cut into steps, one hard bed over a soft one.
  let p0 = q*15.0 + 0.30*bent;
  let s0 = noiseF(p0);
  let s1 = noiseF(PLANET_OCTAVE*p0 + vec3f(1.7, 9.2, 4.1));
  var k = 0.62*s0.x + 0.25*s1.x + 0.55*(wide.x - 0.5);
  var dk = 9.3*s0.yzw + 3.75*(s1.yzw*PLANET_OCTAVE) + 2.035*wide.yzw;
  let fine = 1.0 - smoothstep(0.10, 0.45, pix*130.0);
  // Under this the rock stays buried whatever its detail.
  if (fine > 0.0 && k > 0.34) {
    let s2 = noiseF(q*68.0 + vec3f(3.0, 1.0, 7.0) + 0.6*bent);
    let s3 = noiseF(q*165.0 + vec3f(8.0, 2.0, 5.0));
    let v = 2.0*s3.x - 1.0;
    let e = sqrt(v*v + 0.004);
    k += fine*(0.085*(s2.x - 0.5) + 0.030*(0.42 - e));
    dk += fine*(5.78*s2.yzw - (9.9*v/e)*s3.yzw);
  }
  let up = clamp((k - 0.42)/0.44, 0.0, 1.0)*5.0;
  let bed = floor(up);
  let f = up - bed;
  let x = clamp((f - 0.60)/0.32, 0.0, 1.0);
  let sheer = x*x*(3.0 - 2.0*x);
  var stone = SAND_HIGH*(bed + mix(0.30*f, 1.0, sheer))/5.0 - 0.0016;
  var dStone = vec3f(0.0);
  if (up > 0.0 && up < 5.0) { dStone = (SAND_HIGH/0.44*(0.30*(1.0 - sheer) + (1.0 - 0.30*f)*6.0*x*(1.0 - x)/0.32))*dk; }
  // The sand: great dunes in the basins, thinner towards the rock, and lesser ones
  // on the side the wind climbs.
  let east = normalize(vec3f(q.z, 0.0, -q.x) + 0.35*bent.yzx);
  let much = 1.0 - 0.85*smoothstep(0.34, 0.60, k);
  let a1 = noiseSand(q*vec3f(15.0, 9.0, 15.0) + 0.22*bent + vec3f(1.0, 4.0, 8.0), close);
  let a2 = noiseSand(q*vec3f(47.0, 26.0, 47.0) + vec3f(6.0, 2.0, 3.0), close);
  let dGreat = a1.yzw*vec3f(90.0, 54.0, 90.0) + a2.yzw*vec3f(35.0, 19.5, 35.0);
  let great = duneOn(6.0*a1.x + 0.75*a2.x, dGreat, east, 0.028, pix);
  let show = 1.0 - smoothstep(0.12, 0.60, pix*110.0);
  var sand = DUNE*much*mix(0.0024, great.x, show) + 0.00014*wide.y;
  var dSand = (DUNE*much*show*great.z)*dGreat;
  let lesser = 1.0 - smoothstep(0.12, 0.50, pix*420.0);
  if (lesser > 0.0 && sand + 0.0012 > stone) {
    let b1 = noiseSand(q*vec3f(74.0, 41.0, 74.0) + 0.5*a2.yzw, close);
    let dSmall = b1.yzw*vec3f(370.0, 205.0, 370.0);
    let small = duneOn(5.0*b1.x, dSmall, east, 0.0060, pix);
    let k2 = 0.55*DUNE*lesser*(1.0 - 0.75*great.y)*(0.35 + 0.65*much);
    sand += k2*small.x;
    dSand += (k2*small.z)*dSmall;
  }
  let cracked = 1.0 - smoothstep(0.10, 0.45, pix*700.0);
  if (cracked > 0.0 && stone + 0.0007 > sand) {
    // Cracked and fluted.
    let c1 = noiseF(q*430.0 + 0.9*bent);
    let v1 = 2.0*c1.x - 1.0;
    let e1 = sqrt(v1*v1 + 0.004);
    let c2 = noiseF(q*1130.0 + 1.3*v1);
    let v2 = 2.0*c2.x - 1.0;
    let e2 = sqrt(v2*v2 + 0.010);
    stone += cracked*(0.00045*(0.42 - e1) + 0.00016*(0.42 - e2));
    dStone -= cracked*((0.387*v1/e1)*c1.yzw + (0.3616*v2/e2)*c2.yzw);
  }
  // Sand leans against the foot of the walls.
  let bare = stone - sand;
  let b = clamp(0.5 + 0.5*bare/0.00035, 0.0, 1.0);
  return SandAt(mix(sand, stone, b) + 0.00035*b*(1.0 - b), bare, mix(dSand, dStone, b));
}
struct SandMet { t: f32, hit: bool, share: f32 }
fn sandMarch(o: vec3f, d: vec3f, t0: f32, t1: f32, foot: f32, near: bool, clear: f32) -> SandMet {
  var out = SandMet(t1, false, 1.0);
  var graze = vec2f(1.0, t1); // the nearest miss: gap in pixels, place
  var t = max(t0, clear);
  var last = t;
  var away = 0.0; // the last gap: far from the land, its finer relief can wait
  let ang = readAng();
  for (var i = 0; i < 130; i++) {
    if (t >= t1) { break; }
    let p = o + t*d;
    let r = length(p);
    let pix = select(foot, (t - t0)*ang, near);
    let land = sandLand(p/r, max(pix, 0.16*away), false);
    let gap = r - 1.0 - land.high;
    if (gap < 0.3*pix && away < 0.004) {
      if (i == 0 && t > t0) { t = t0; continue; }
      out.hit = true; break;
    }
    away = max(gap, 0.0);
    if (gap < graze.x*pix) { graze = vec2f(gap/pix, t); }
    last = t;
    t += max(gap/max(select(1.47, 1.09, land.bare < -0.0012) - max(dot(p, d)/r, 0.0), 0.5), max(0.9*pix/clamp(abs(dot(p, d)), 0.25, 1.0), 0.00002));
  }
  if (!out.hit && t < t1) { out.hit = true; last = t; }
  out.t = min(t, t1);
  if (out.hit && t > t0) {
    var lo = last;
    var hi = t;
    for (var k = 0; k < 4; k++) {
      let m = 0.5*(lo + hi);
      let p = o + m*d;
      let r = length(p);
      if (r - 1.0 < sandLand(p/r, select(foot, (m - t0)*ang, near), false).high) { hi = m; } else { lo = m; }
    }
    out.t = hi;
  }
  if (!out.hit && graze.x < 1.0 && t1 > t0) { out = SandMet(graze.y, true, 1.0 - graze.x); }
  return out;
}
// Light that reaches p over the dunes and the rocks, the source being wide.
fn sandShade(p: vec3f, size: f32, pix: f32) -> f32 {
  let up = normalize(p);
  let toSun = vec3f(1.0, 0.0, 0.0);
  let rise = dot(up, toSun);
  var clear = 1.0;
  var s = max(0.0005, 2.0*pix);
  for (var i = 0; i < 8; i++) {
    let at = p + s*toSun;
    let r = length(at);
    let gap = r - 1.0 - sandLand(at/r, max(pix, 0.12*s), false).high;
    clear = min(clear, gap/s);
    if (gap > SAND_HIGH) { break; }
    s *= 1.62;
  }
  // How much of the wide source stands over what is highest.
  let half = 0.42*size;
  return smoothstep(-half, half, clear + 0.10*size*step(0.0, rise));
}
// Banks of dust in the air at p: slow, tall and soft.
fn sandBank(p: vec3f, time: f32) -> f32 {
  // Combed along the parallels, and wound where the winds meet.
  let turn = noiseD(p*2.6 + vec3f(4.0, 1.0, 0.006*time)).yzw;
  let c = p*vec3f(5.0, 9.0, 5.0) + 0.75*turn + vec3f(0.0, 0.0, 0.020*time);
  let a = noiseD(c);
  return smoothstep(0.50, 0.90, a.x*0.62 + 0.38*noiseD(c*vec3f(2.6, 2.6, 2.6) + 0.6*a.yzw).x);
}
fn sandLook(ray: PlanetRay, time: f32) -> PlanetLook {
  let o = ray.o;
  let d = ray.d;
  let s = ray.size;
  let B = dot(o, d);
  let b2 = dot(o, o) - B*B;
  let shell = 1.0 + PLANET_ATMO;
  let half = sqrt(max(shell*shell - b2, 0.0));
  let t0 = max(-B - half, ray.start);
  var to = -B + half;
  if (ray.hit) { to = -B - sqrt(max(1.0 - b2, 0.0)); }
  let near = ray.start > -900.0;
  var met = SandMet(to, ray.hit, 1.0);
  let top = 1.0 + SAND_TOP;
  if (b2 < top*top) {
    let root = sqrt(top*top - b2);
    let from0 = max(-B - root, ray.start);
    let till = min(to, -B + root);
    if (from0 < till) {
      let m = sandMarch(o, d, from0, till, ray.foot, near, ray.start + aheadClear);
      if (m.hit && (m.share == 1.0 || !ray.hit)) { met = m; }
    }
  }
  var ground = vec3f(0.0);
  if (met.hit) {
    let p = o + met.t*d;
    let r = length(p);
    planetHigh = r - 1.0;
    let q = p/r;
    let pix = max(select(ray.foot, (met.t - ray.start)*readAng(), near), 1e-6);
    let far = smoothstep(0.0002, 0.0012, pix);
    let land = sandLand(q, pix, pix < 0.00015);
    var n = normalize(q - (land.slope - q*dot(q, land.slope)));
    let steep = 1.0 - dot(n, q);
    let bent = noiseF(q*11.0 + vec3f(5.0, 8.0, 1.0));
    // Ripples across the wind, and grains, as far as the pixel shows them.
    let rock = smoothstep(-0.00004, 0.00016, land.bare)*smoothstep(0.02, 0.14, steep + 0.6*max(land.bare, 0.0)/0.0012 - 0.02);
    let mottle = 0.5 + (noiseF(q*230.0 + 0.7*bent.yzw).x - 0.5)*0.6*(1.0 - smoothstep(0.1, 0.5, pix*230.0)) + (noiseF(q*1900.0).x - 0.5)*0.4*(1.0 - smoothstep(0.1, 0.5, pix*1900.0));
    // Seen at a low angle, a pixel covers more of the ground.
    let wide = pix/clamp(-dot(n, d), 0.08, 1.0);
    let ripple = 1.0 - smoothstep(0.08, 0.30, wide*8000.0);
    if (ripple > 0.0) {
      // Ripples, level lines again.
      let c = vec3f(620.0, 330.0, 620.0);
      let a = noiseF(q*c + 0.8*bent.yzw);
      let grad = a.yzw*c;
      let way = grad/(length(grad) + 1.0);
      let wave = sin(6.2832*9.0*a.x);
      n = normalize(n - 0.20*ripple*(1.0 - rock)*wave*(way - q*dot(q, way)));
      if (rock > 0.0) {
        let g = noiseF(q*4100.0 + 1.1*a.yzw).yzw*0.6 + noiseF(q*9500.0).yzw*0.4;
        n = normalize(n - 0.20*ripple*rock*(g - q*dot(g, q)));
      }
    }
    // The sand: pale gold, red or ash by provinces, each with its own dust.
    let land1 = noiseF(q*1.7 + vec3f(3.4, 7.7, 1.2) + 0.22*bent.yzw);
    let land2 = noiseF(q*4.3 + vec3f(9.1, 0.4, 5.8) + 0.30*bent.yzw);
    var tint = mix(vec3f(0.66, 0.44, 0.245), vec3f(0.52, 0.245, 0.115), smoothstep(0.44, 0.66, 0.65*land1.x + 0.35*land2.x));
    tint = mix(tint, vec3f(0.215, 0.180, 0.160), 0.80*smoothstep(0.56, 0.74, 0.6*land2.x + 0.4*(1.0 - land1.x)));
    tint *= 0.86 + 0.28*mottle;
    // The beds of the rock: rust, umber, cream, bent together.
    if (rock > 0.0) {
      let bed = land.high*1500.0 + 2.6*noiseF(q*21.0).x + 0.5*mottle;
      let layer = noiseF(vec3f(bed, 3.0*bent.x, 2.0)).x*0.65 + noiseF(vec3f(bed*3.7, 7.0, 3.0*bent.y)).x*0.35;
      var stone = mix(vec3f(0.115, 0.074, 0.055), vec3f(0.30, 0.170, 0.100), smoothstep(0.32, 0.52, layer));
      stone = mix(stone, vec3f(0.42, 0.33, 0.24), smoothstep(0.55, 0.72, layer));
      stone *= 0.70 + 0.60*mottle;
      tint = mix(tint, stone, rock);
    }
    // From orbit the dunes are too fine to see: their fields stay.
    if (far > 0.0) {
      let grain = noiseF(q*vec3f(31.0, 58.0, 31.0) + 1.5*bent.yzw).x;
      tint *= mix(1.0, 0.62 + 0.76*grain, far);
    }
    // Frost at the poles, on what is flat.
    let frost = smoothstep(0.885, 0.925, abs(q.y) + 0.055*(bent.x - 0.5) + 0.05*(land2.x - 0.5) - 0.10*steep);
    tint = mix(tint, vec3f(0.74, 0.77, 0.80), 0.88*frost);
    let sun = mix(planetSunlight(q.x, r - 1.0, s), planetDawn(q.x, r - 1.0, s), 0.5)*SAND_WHITE;
    let sky = planetAmbient(q.x, s)*vec3f(1.15, 1.00, 0.92);
    var shade = 1.0;
    if (pix < 0.004) { shade = mix(sandShade(p + n*max(1.5*pix, 0.00002), s, pix), 1.0, 0.6*far); }
    let lit = sphereLight(dot(n, vec3f(1.0, 0.0, 0.0)), 0.55*s)*shade;
    let open = 0.55 + 0.45*dot(n, q);
    // The eye opens in the dusk and closes at noon.
    ground = tint*tint*(1.9 - 0.6*tint)*(lit*sun*mix(1.75, 1.15, smoothstep(0.15, 0.85, q.x)) + sky*0.62*open*(0.50 + 0.50*shade));
    // Light the bright faces send to the ones in the shade.
    ground += tint*sun*vec3f(0.040, 0.026, 0.014)*max(q.x + s, 0.0)*(1.0 - 0.6*lit);
    // Sand that runs over the ground with the wind, and smokes off the crests.
    if (pix < 0.0004) {
      let low = pow(1.0 - max(-dot(q, d), 0.0), 3.0);
      let veil = 0.30*low*iceBlown(q, time, pix)*(1.0 - smoothstep(0.0001, 0.0004, pix))*(1.0 - 0.8*rock);
      ground = mix(ground, vec3f(0.52, 0.38, 0.24)*(sun*(0.30 + 0.70*shade)*(0.30 + pow(max(d.x, 0.0), 4.0)) + 1.8*sky), veil);
    }
    let mu = max(-dot(n, d), 0.02);
    ground += sun*planetGlitter(reflect(d, n), 0.34)*(0.012 + 0.10*pow(1.0 - mu, 5.0))*shade;
  }
  // Air, and the dust that lies in it.
  let end = met.t;
  let c = d.x;
  let rayleigh = 0.1875*(1.0 + c*c);
  let mie = 0.25*(1.0 - 0.5184)/pow(1.5184 - 1.44*c, 1.5);
  let mid = clamp(-B, t0, end);
  var depth = vec3f(0.0);
  var air = vec3f(0.0);
  const N = 14;
  var edge0 = t0;
  let tauR = vec3f(0.036, 0.062, 0.105);
  for (var i = 0; i < N; i++) {
    let v = 2.0*f32(i + 1)/f32(N) - 1.0;
    let g = v*(0.30 + 0.70*v*v);
    let edge1 = select(mix(mid, end, g), mix(mid, t0, -g), g < 0.0);
    let dt = edge1 - edge0;
    let p = o + 0.5*(edge0 + edge1)*d;
    edge0 = edge1;
    if (dt <= 0.0) { continue; }
    let r = length(p);
    let h = max(r - 1.0, 0.0);
    let densR = exp(-h/PLANET_HR)*dt/PLANET_HR;
    let bank = sandBank(p, time);
    let densF = (0.009 + 0.11*bank)*exp(-h/mix(0.0042, 0.0075, bank))*dt/0.0042;
    let step = tauR*densR + densF*vec3f(0.92, 1.00, 1.13);
    let mean = exp(-(depth + 0.5*step));
    let x = p.x/r;
    let sun = planetSunlight(x, h, s)*SAND_WHITE;
    let many = 0.110*smoothstep(-s - 0.10, 0.60, x);
    air += mean*(tauR*densR*(rayleigh*sun + many*vec3f(0.85, 0.88, 0.95)) + densF*(vec3f(0.96, 0.72, 0.46)*(0.80*mie*sun + 1.35*many)));
    depth += step;
  }
  var look: PlanetLook;
  look.through = exp(-depth);
  look.light = ground*look.through*met.share + air;
  look.through *= 1.0 - select(0.0, met.share, met.hit);
  return look;
}
// How far a ray as wide as a square of pixels goes from the camera before it could
// touch the land or the clouds. It stops early rather than late: every pixel of the
// square then starts from there, and finds the same thing.
fn worldAhead(ray: PlanetRay) -> f32 {
  let o = ray.o;
  let d = ray.d;
  if (ray.start < -900.0) { return 0.0; }
  let B = dot(o, d);
  let b2 = dot(o, o) - B*B;
  // Half the diagonal of the square, and the jitter of a view at rest.
  let wide = (0.7072*f32(AHEAD_BLOCK) + 1.0)*pixAng();
  // From afar its corners come down before its middle.
  let top = 1.0 + select(SAND_TOP, ICE_TOP, iceOn()) + wide*max(-B - ray.start, 0.0);
  if (b2 >= top*top) { return 0.0; }
  let root = sqrt(top*top - b2);
  let t0 = max(-B - root, ray.start);
  let till = select(-B + root, -B - sqrt(max(1.0 - b2, 0.0)), ray.hit);
  let ang = readAng();
  var t = t0;
  for (var i = 0; i < 80; i++) {
    if (t >= till) { break; }
    let p = o + t*d;
    let r = length(p);
    let high = r - 1.0;
    let rise = dot(p, d)/r;
    let round = wide*(t - ray.start);
    let pix = max((t - t0)*ang, 1e-5);
    var step = 0.0;
    if (iceOn()) {
      if (high - round < ICE_HIGH*1.05) {
        let gap = high - iceLand(p/r, clamp(log2(0.5/(23.0*pix)), 1.0, 5.0)).x - 2.0*round;
        step = gap/(max(2.4 - rise, 0.5) + 2.4*wide);
      } else {
        step = max((high - round - ICE_HIGH)*0.9, 0.0006);
      }
      if (high + round > ICE_DECK - 0.0095) {
        // Short of all that the cold carved on them.
        let body = iceCloud(p, 0.0);
        let near = rise*select(-1.0, 1.0, high < ICE_DECK);
        step = min(step, select(0.60*(-body - 0.0030), 0.8*iceSkim(min(body + 0.0004, -0.0026), near), iceClear) - 1.5*round);
      } else if (rise > 0.0) {
        step = min(step, max((ICE_DECK - 0.0090 - high - round)/max(rise + wide, 0.15), 0.0004));
      }
    } else {
      let land = sandLand(p/r, pix, false);
      step = (high - land.high - 2.0*round)/(max(select(2.0, 1.3, land.bare < -0.0012) - rise, 0.5) + 2.0*wide);
    }
    if (step <= 0.25*round + 2e-6) { break; }
    t += step;
  }
  return min(t, till) - ray.start;
}
// The planet of this scene.
fn worldLook(ray: PlanetRay, time: f32) -> PlanetLook {
  if (iceOn()) { return iceLook(ray, time); }
  if (sandOn()) { return sandLook(ray, time); }
  return planetShade(ray, time);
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
fn wormOn() -> bool { return !kerrCinemaSingle && u.probe.x > 2.5; }
fn wormChart() -> bool { return !kerrCinemaSingle && u.probe.x > 3.5; }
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
  return u.res_time_steps.z - (segmentStart + s*(segmentDuration + (1.0 - s)*segEase));
}
fn probeLocate(a: vec3f, b: vec3f) -> ProbeSeg {
  var out: ProbeSeg;
  out.hit = 2.0;
  out.near = false;
  let R = probeRadius();
  let d = b - a;
  let len2 = max(dot(d, d), 1e-12);
  var c = probeCenter(segmentTime(0.5));
  let s0 = clamp(dot(c - a, d)/len2, 0.0, 1.0);
  // The orbital speed stays below c: reject segments farther than R + c*duration.
  if (length(a + s0*d - c) > R + abs(segmentDuration) + 1e-3) { return out; }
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
  if (planetOn()) { return planetLocate(a, b).hit; }
  return probeLocate(a, b).hit;
}
// The ray around the planet. The chord of a step misses the bent ray by up to
// a hundredth of a radius, and by different amounts in neighbouring pixels
// whose steps differ: follow the step's parabola (segBend) to the closest
// approach and take its tangent there, in coordinates moving with the planet.
// hit is the entry parameter on the segment (2 on a miss); o + t*d is the
// line in planet radii from the closest approach, start the segment's origin.
struct PlanetSeg { hit: f32, s: f32, slack: f32, o: vec3f, d: vec3f, c: vec3f, start: f32, near: bool }
fn planetLocate(a: vec3f, b: vec3f) -> PlanetSeg {
  var out: PlanetSeg;
  out.hit = 2.0;
  out.near = false;
  let R = u.probe.w;
  let Rout = R*(1.0 + PLANET_ATMO);
  let d = b - a;
  let len2 = max(dot(d, d), 1e-12);
  var c = probeCenter(segmentTime(0.5));
  var s = clamp(dot(c - a, d)/len2, 0.0, 1.0);
  if (length(a + s*d - c) > Rout + abs(segmentDuration) + length(segBend) + 1e-3) { return out; }
  var p = a;
  var w = d;
  for (var k = 0; k < 3; k++) {
    c = probeCenter(segmentTime(s));
    p = a + s*segVel + (s*s)*segBend;
    w = segVel + (2.0*s)*segBend;
    if (k < 2) { s = clamp(s + dot(c - p, w)/max(dot(w, w), 1e-12), -0.5, 1.5); }
  }
  // Going back along the ray, the planet moves back too.
  let speed = max(length(w), 1e-6);
  let a0 = 0.5*spinOn();
  let Omega = 1.0/(pow(u.probe.y, 1.5)/0.70710678118 + a0);
  let D = (w + cross(probeNormal(), c)*(Omega*(segmentDuration + (1.0 - 2.0*s)*segEase)))/speed;
  let scale = length(D);
  let dir = D/scale;
  let oc = p - c;
  let B = dot(oc, dir);
  out.s = s - B/(scale*speed);
  out.o = (oc - B*dir)/R;
  out.d = dir;
  out.c = c;
  out.start = -out.s*scale*speed/R;
  out.near = true;
  // Neighbouring steps overlap slightly: no ray falls between two of them.
  out.slack = 0.002 + 3e-4/speed;
  let b2 = dot(out.o, out.o);
  if (b2 < 1.0) {
    let entry = out.s - sqrt(1.0 - b2)*R/(scale*speed);
    if (entry > -out.slack && entry < 1.0 + out.slack) { out.hit = clamp(entry, 0.0, 1.0); }
  }
  return out;
}
// Longest step at x along dir near the planet, so that the parabola fits the
// ray there. A ray that will pass well clear of it, whatever its bend and the
// planet's own way in the meantime, is not held back.
fn planetReach(x: vec3f, dir: vec3f, elapsed: f32) -> f32 {
  let to = probeCenter(u.res_time_steps.z - elapsed) - x;
  let ahead = max(dot(to, dir), 0.0);
  let miss = length(to - ahead*dir) - u.probe.w*(1.0 + PLANET_ATMO);
  if (miss > 0.04 + ahead*(0.30 + 0.02*ahead)) { return 1e6; }
  return max(0.30, 0.7*(length(to) - u.probe.w));
}
// Records the planet (T = 0 past it) or its air on this step, once per ray.
fn planetMeet(col: vec3f, T: f32, a: vec3f, b: vec3f, E: f32, Ln: f32, doppler: f32) -> vec4f {
  if (planetRay.met) { return vec4f(col, T); }
  let seg = planetLocate(a, b);
  if (!seg.near) { return vec4f(col, T); }
  var hit = seg.hit <= 1.0;
  let first = segmentStart <= traceElapsed0;
  if (!hit) {
    let b2 = dot(seg.o, seg.o);
    let inside = first && seg.start > 0.0 && b2 + seg.start*seg.start < (1.0 + PLANET_ATMO)*(1.0 + PLANET_ATMO);
    if (b2 >= (1.0 + PLANET_ATMO)*(1.0 + PLANET_ATMO) || (b2 < 1.0 && !inside)) { return vec4f(col, T); }
    if (!inside && (seg.s < -seg.slack || seg.s > 1.0 + seg.slack)) { return vec4f(col, T); }
  }
  let r = length(seg.c);
  let toHole = -seg.c/max(r, 1e-6);
  let up = -probeNormal();
  let axes = mat3x3f(toHole, up, normalize(cross(up, toHole)));
  planetRay.met = true;
  planetRay.hit = hit;
  planetRay.o = seg.o*axes;
  planetRay.d = seg.d*axes;
  planetRay.start = select(-1e3, seg.start, first);
  if (first) {
    // Close to the ground or to the ripples of the sea, the rounding of a point
    // far from the hole shows: the line starts from the camera itself, the same
    // everywhere.
    let c0 = probeCenter(segmentTime(0.0));
    let hole = -normalize(c0);
    let eye = (a - c0)*mat3x3f(hole, up, normalize(cross(up, hole)))/u.probe.w;
    if (iceOn() || sandOn() || dot(eye, eye) < 1.03*1.03) {
      planetRay.start = dot(eye, planetRay.d);
      planetRay.o = eye - planetRay.start*planetRay.d;
      // This line decides, or the sky would go out along the horizon.
      hit = planetRay.start < 0.0 && dot(planetRay.o, planetRay.o) < 1.0;
      planetRay.hit = hit;
    }
  }
  planetRay.col = col;
  planetRay.T = T;
  planetRay.g = diskG(u.probe.y, E, Ln, doppler);
  planetRay.size = PLANET_SOURCE*inverseSqrt(r*r + PLANET_SOURCE*PLANET_SOURCE);
  let spot = seg.c + (seg.o - select(0.0, sqrt(max(1.0 - dot(seg.o, seg.o), 0.0)), hit)*seg.d)*u.probe.w;
  planetRay.foot = max(distance(spot, camWorld())*readAng()/u.probe.w, 1e-6);
  return vec4f(col, select(T, 0.0, hit));
}
// Colour of a finished ray with the recorded planet in front of what it met later.
// The hole behind the planet, known before its ray is traced; then what this
// ray saw of it. The codes of w are those of holeCode.
const HOLE_END = 2.0;
const HOLE_OWN = 4.0;
// The light of the pixel itself is kept: on the planet, which hides the hole,
// with HOLE_AGE more for each picture since it was traced and HOLE_LEVEL for each
// HIGH_STEP of height; elsewhere, for an eye that stays only.
const HOLE_PLANET = 6.0;
const HOLE_AGE = 0.0625;
const HOLE_LEVEL = 0.00390625;
const HIGH_STEP = 0.0022;
const HOLE_SHOWN = 7.0;
fn shown(code: f32) -> bool { return code > 5.0 && code < 7.5; }
const HOLE_UNKNOWN = 8.0;
const HOLE_NEAR = 5.0; // how far from the planet it is kept, in radii (hold.rs)
var<private> holding: bool = false;
var<private> holeSkip: bool = false; // this ray of fsHole would see the planet
// Rays kept over several pictures must fall on one grid: they leave the jitter
// that smooths a view at rest to the pixels traced on their own.
var<private> holdStill: bool = false;
var<private> holeKnown: vec4f = vec4f(0.0, 0.0, 0.0, HOLE_UNKNOWN);
var<private> holeSeen: vec4f = vec4f(0.0, 0.0, 0.0, HOLE_UNKNOWN);
// What a ray met, in one number: the weight of its sky, or one of the three above.
// The rays that cross the disk three times draw lines too thin to be read between
// two rays: they only serve at the whole size, each for its own pixel.
var<private> holeWhole: bool = false;
fn holeCode(met: f32, weight: f32) -> f32 {
  if (met < 0.5 && !holeWhole) { return HOLE_OWN; }
  return select(HOLE_END, clamp(weight/u.rot0_sky.w, 0.0, 1.9), met > 1.5 || (met < 0.5 && weight > 0.0));
}
fn planetApply(col: vec3f, time: f32) -> vec3f {
  if (!planetRay.met) {
    if (planetScene && holding) { holeSeen = vec4f(col, holeCode(rayMet, gSkyW)); }
    return col;
  }
  // A planet met farther on is an image of it around the hole: not the hole's.
  let near = planetRay.shaded;
  if (!planetScene && !planetRay.shaded) { planetLook = worldLook(planetRay, time); }
  let look = planetLook;
  let r = u.probe.y;
  let light = look.light*PLANET_SUN*(PLANET_LIGHT*144.0/max(r*r, 1.0));
  let g2 = planetRay.g*planetRay.g;
  let seen = skyChroma(vec4f(light, dot(light, SKY_LUMA)*0.5), planetRay.g)*(g2*g2);
  let through = dot(look.through, SKY_LUMA);
  if (planetScene && holding && near && through >= 0.004) { holeSeen = vec4f(col, holeCode(rayMet, gSkyW)); }
  gSkyW *= through;
  rayMet = select(select(0.0, rayMet + 32.0, rayMet > 0.0), 16.0, through < 0.004);
  let out = planetRay.col + planetRay.T*seen + look.through*(col - planetRay.col);
  planetRay.met = false;
  planetRay.shaded = false;
  return out;
}
// Ln is the photon angular momentum along the orbit normal (Lz when
// equatorial), so diskG gives the emitter redshift. The probe emits; the
// planet is recorded, then shaded by planetApply.
fn probeHit(col: vec3f, T: f32, a: vec3f, b: vec3f, E: f32, Ln: f32, time: f32, doppler: f32) -> vec4f {
  if (!probeOn() || rcTrace || T <= 0.0) { return vec4f(col, T); }
  if (planetOn()) { return planetMeet(col, T, a, b, E, Ln, doppler); }
  let seg = probeLocate(a, b);
  if (!seg.near) { return vec4f(col, T); }
  let d = b - a;
  if (wormOn()) {
    if (seg.hit > 1.0) { return vec4f(col, T); }
    return wormEnter(col, T, a + seg.hit*d, normalize(d), E, segmentStart + seg.hit*segmentDuration);
  }
  let V = -normalize(d);
  let g = diskG(u.probe.y, E, Ln, doppler);
  let g2 = g*g;
  if (seg.hit > 1.0) { return vec4f(col, T); }
  let p = a + seg.hit*d;
  let n = (p - seg.c)/u.probe.w;
  let mu = clamp(dot(n, V), 0.0, 1.0);
  let I = skyChroma(PROBE_REST, g) * (g2*g2) * PROBE_GAIN * (0.35 + 0.65*mu);
  return vec4f(col + T*I, 0.0);
}
fn diskIn() -> f32 {
  return select(3.0, u.diskSpin.x, spinOn() > 0.0);
}
fn diskR(p: vec3f) -> f32 {
  if (kerrOn() < 0.5) { return length(p.xz); }
  let a = 0.5*spinOn();
  let a2 = a*a;
  let R2 = dot(p,p);
  let r2 = 0.5*(R2 - a2 + sqrt(max((R2-a2)*(R2-a2) + 4.0*a2*p.y*p.y, 0.0)));
  return sqrt(max(r2, 1e-8));
}
// Bearing around the hole, growing the way the hole and its disk turn (diskG).
fn azimuth(xz: vec2f) -> f32 { return atan2(-xz.y, xz.x); }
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
  let astar = spinOn();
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
    let a = 0.5*spinOn();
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
  if (R < din + 0.20) { return fallShare(R, din)*rim*inner; }
  return body * rim * inner;
}
// ---- Gas that falls (Cinema) ----
// No circle holds inside the ISCO. Gas that leaves it keeps the energy and the
// momentum it had there, and falls freely: with x^2 = din/r - 1, its radial
// speed is exactly -x^3/sqrt(3 din). In Kerr-Schild coordinates everything
// about it is finite down to the horizon.
const FALL_EDGE = 0.75; // density at the ISCO, over the disk's
const FALL_RIM = 0.06;  // where the light of the rim is read, past the ISCO
struct Fall { ut: f32, inward: f32, turn: f32, Em: f32, Lm: f32 }
fn fallFlow(r: f32, din: f32, a: f32) -> Fall {
  let Em = sqrt(1.0 - 1.0/(3.0*din));
  let Lm = (1.0 + 2.0*sqrt(6.0*din - 2.0))/(3.0*1.73205080757);
  let x2 = max(din/r - 1.0, 0.0);
  let s = r*r*x2*sqrt(x2/(3.0*din)); // r^2 times the speed inwards
  let j = Lm - a*Em;
  let q = (r*r + j*j)/(Em*(r*r + a*a) - a*Lm + s);
  return Fall((a*j + (r*r + a*a)*q + s)/(r*r), s/(r*r), (j + a*q)/(r*r), Em, Lm);
}
// Set by the tracer: Carter's constant of the ray, and the delay at which it
// turned back, negative for one that left the camera outwards.
var<private> rayK: f32 = 0.0;
var<private> rayTurned: f32 = 1e30;
fn rayFalls() -> bool { return (hitDelay < abs(rayTurned)) == (rayTurned > 0.0); }
// diskG for the falling gas: the product of the two momenta. Light that climbs
// out loses more and more, all of it at the horizon; the form for light that
// falls in keeps clear of the difference of two large numbers.
fn fallG(R: f32, din: f32, E: f32, Lz: f32, inward: bool, doppler: f32) -> f32 {
  let a = 0.5*spinOn();
  let m = fallFlow(R, din, a);
  let ra = R*R + a*a;
  let D = max(ra - R, 1e-5);
  let P = E*ra - a*Lz;
  let Pm = m.Em*ra - a*m.Lm;
  let j = m.Lm - a*m.Em;
  let Km = R*R + j*j;
  let both = P*Pm + sqrt(max(P*P - D*rayK, 0.0))*R*R*m.inward;
  let radial = select((P*P*Km + Pm*Pm*rayK - D*rayK*Km)/max(both, 1e-6), both/D, inward);
  let g = R*R/max(radial - (Lz - a*E)*j, 1e-4);
  // The film shows the disk without its shift: only what the fall adds is left.
  return clamp(select(g/diskG(din, E, Lz, 1.0), g, doppler > 0.5), 0.02, 2.15);
}
fn fallX(R: f32, din: f32) -> f32 { return sqrt(max(din/R - 1.0, 0.0)); }
// Where the pattern of the gas is read: bearing, log radius, and how fast each
// slides back as the pattern ages. In the disk it turns with its orbit. The flow
// of the gas that falls never changes, so the pattern rides it for good: along
// the bearing it left with, in the frame that turns with the ISCO, and along the
// time since then. Both are fits, in x, of the integrals of fallFlow. At the ISCO
// they agree with the disk, whose banks draw out into streams on their own.
struct Track { turn: f32, lr: f32, spin: f32, sink: f32 }
const FALL_PACE = 0.011; // log radius for a unit of time
fn gasTrack(xz: vec2f, R: f32) -> Track {
  let a = 0.5*spinOn();
  let din = diskIn();
  let orbit = max(R, din);
  // x starts like a root, and would draw a crease along the ISCO.
  let past = max(din/R - 1.0, 0.0);
  let x = past*inverseSqrt(past + 0.02);
  let bend = 6.0*x/(1.0 + (0.90 - 0.95/din)*x);
  // Next to the ISCO the fall takes for ever to start: its age is held back.
  let age = 32.0*x/(x + 0.3/din - 0.03);
  return Track(azimuth(xz) - bend, log(orbit) - FALL_PACE*age, gasOmega(orbit, a), FALL_PACE*min(2.5*x, 1.0));
}
// The faster it falls, the thinner it gets: what passes a circle in a unit of
// time is the same all the way down.
fn fallShare(R: f32, din: f32) -> f32 {
  if (R >= din) { return mix(FALL_EDGE, 1.0, smoothstep(din, din + 0.20, R)); }
  let x = 3.0*fallX(R, din);
  return FALL_EDGE/(1.0 + x*x*x)*smoothstep(fallEnd, mix(fallEnd, din, 0.25), R);
}
// What is left of its light: it cools as it thins, and past a point the
// reddening takes the rest.
fn fallGlow(R: f32, din: f32) -> f32 { return 1.0 - 0.93*smoothstep(0.0, 0.34, fallX(R, din)); }
fn fallRed(R: f32, din: f32, g: f32) -> f32 {
  let red = min(g/0.80, 1.0);
  return mix(1.0, red*red*red, smoothstep(0.0, 0.4, fallX(R, din)));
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
  let R0 = diskR(pos);
  if (R0 < gasIn(din) || R0 > DISK_OUT) { return vec4f(0.0); }
  let env = diskEnvelope(R0, din);
  if (env < 0.001) { return vec4f(0.0); }
  let falls = R0 < din;
  // coneWidth already includes camera distance: recover its angular aperture,
  // then project at this point and convert to the base log-radius frequency.
  let camW = camWorld();
  let distEq = length(vec3f(pos.x, 0.0, pos.z) - camW);
  let close = select(0.0, 1.0 - smoothstep(3.5, 13.5, distEq), cinemaLook() > 0.5);
  // Keep grazing prefilter at distance, but relax it up close so close-range
  // Interstellar filaments remain crisp in Cinema.
  let effRayFoot = rayFoot * mix(1.0, 0.10, smoothstep(0.05, 0.65, close));
  let footprint = max(coneWidth()*length(pos - camW)/max(length(camW), 1.0), effRayFoot);
  let Kfreq = (10.0*8.0/(2.0*PI))/max(R0, 0.2);
  let octaveLimit = select(4.0, 6.0 + 3.0 * close, cinemaLook() > 0.5);
  let octaves = clamp(-log2(max(footprint*Kfreq, 1e-6)), 0.0, octaveLimit);
  let ns = diskNoise(R0, pos.xz, time, octaves, close);
  // Inside the ISCO the gas has the light of the rim, less what the fall takes.
  let R = select(R0, max(R0, din + FALL_RIM), cinemaLook() > 0.5);
  let n = ns.x;
  let sheet = ns.y;
  let F = ntFlux(R, din);
  let temp = pow(max(F/NT_PEAK, 0.0), 0.38);
  let gSafe = clamp(select(1.0, g, g == g), 0.02, 4.0);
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
    // Thin lanes glow less than the dense ones: without it the tone curve
    // would level the whole disk to one cream.
    let dense = smoothstep(0.35, 1.75, n);
    // The colours of the gas up close (magma, smokeAt): white at the hole, then
    // orange, and outwards more and more lanes of brown smoke.
    let far = smoothstep(2.0, 6.0, R);
    let smoke = far*(1.0 - smoothstep(0.20, 1.70, 0.6*n + 0.4*sheet));
    let relief = (0.26 + 0.84*smoothstep(0.35, 2.60, n))*(1.0 - 0.78*smoke)*(1.0 - 0.30*far);
    c *= mix(vec3f(1.15, 0.56, 0.24), vec3f(1.0), dense)*mix(vec3f(1.0), vec3f(1.06, 0.60, 0.30), far);
    emis = c * beam * (0.10 + 3.4*temp) * (1.0 + 1.35*inner) * (2.7*relief*(0.80 + 2.2*exp(-(R - din)/0.90)));
    if (close > 0.005) {
      // Gentle highlight shoulder up close: retains filament texture inside
      // bright crests in SDR while keeping HDR peaks well above bloom threshold.
      let lumRaw = max(emis.r, max(emis.g, emis.b));
      emis *= 1.0 / (1.0 + max(lumRaw - 10.0, 0.0) * 0.038 * close);
    }
    if (falls) { emis *= fallGlow(R0, din)*fallRed(R0, din, gSafe); }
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
  let din = diskIn();
  if (R < gasEdge(din) || R > DISK_OUT) { return vec4f(0.0); }
  return diskAtG(pos, gasG(R, din, E, Lz, doppler), time);
}
// Shift of the gas at R on the ray being traced, falling or in orbit.
fn gasG(R: f32, din: f32, E: f32, Lz: f32, doppler: f32) -> f32 {
  if (R < din) { return fallG(R, din, E, Lz, rayFalls(), doppler); }
  return diskG(R, E, Lz, doppler);
}
// Six layers. Physique: up to three traversals, the first
// segment of each in its front layer, the joined segments in its back layer,
// shaded at their first point. Cinema keeps the runs of the direct
// render instead, in ray order (rcRuns).
fn rcRecord(p: vec3f, a: vec3f, b: vec3f, E: f32, Lz: f32, doppler: f32, kTau: f32, kEmit: f32) {
  let din = diskIn();
  let R = diskR(p);
  if (R < din || R > DISK_OUT || kTau == 0.0) { return; }
  if (diskEnvelope(R, din) < 0.001) { return; }
  let joined = rcCount > 0 && all(a == rcEnd);
  rcEnd = b;
  if (!joined) { rcCount++; }
  var L = rcCurrent;
  if (!joined) {
    L = min(2*(rcCount-1), 5);
  } else if (L % 2 == 0) {
    L++;
  }
  rcCurrent = L;
  if (rcPath[L] == 0.0) { rcPoint[L] = vec3f(p.xz, hitDelay); }
  rcPath[L] += kTau;
  rcSrc[L] += kTau*vec3f(kEmit, 1.0, diskG(R, E, Lz, doppler));
}
// Cinema extinction per unit of path weight with the material noise at its
// mean, as in diskAtG and the shading transfer.
fn rcExtinction(R: f32, din: f32) -> f32 {
  let temp = pow(max(ntFlux(R, din)/NT_PEAK, 0.0), 0.38);
  let d = diskEnvelope(R, din)*0.95*(0.32 + 0.95*temp);
  return d*mix(0.50, 1.05, clamp(d, 0.0, 1.0));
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
const FALL_SWELL = 0.018;
fn cinemaHeightAt(xz: vec2f) -> f32 {
  let R = min(length(xz), DISK_OUT);
  // Nothing holds the gas flat once it falls: it swells a little.
  return max(R, 0.2) * mix(0.01, 0.03, clamp((R-DISK_IN)/(DISK_OUT-DISK_IN), 0.0, 1.0))
    + FALL_SWELL*smoothstep(0.0, 1.2, 2.1 - R);
}
// An eighth of the Gaussian's effective thickness sqrt(2 pi) H, times the
// projected length per unit thickness: the widest filter that keeps the
// filaments of an inclined view.
fn cinemaFoot(xz: vec2f, along: f32) -> f32 {
  return min(0.06*2.5066*cinemaHeightAt(xz)*along, 2.0);
}
// Approximate the integral of the unit Gaussian from zero to z, divided
// by sqrt(pi/2). The clip at three scale heights omits 0.27% of the column.
// With the Gaussian itself, for the same exponential.
fn gaussianPair(z: f32) -> vec2f {
  let x = abs(z)*0.70710678118;
  let t = 1.0/(1.0+0.3275911*x);
  let poly = (((((1.061405429*t - 1.453152027)*t) + 1.421413741)*t - 0.284496736)*t + 0.254829592)*t;
  let g = exp(-x*x);
  return vec2f(sign(z)*(1.0 - poly*g), g);
}
fn hitPlane(col: vec3f, T: f32, a: vec3f, b: vec3f, E: f32, Lz: f32, time: f32, doppler: f32, thick: f32) -> vec4f {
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
    rcRecord(p, a, b, E, Lz, doppler, path/0.030, 1.0);
    return vec4f(col, T);
  }
  let d = diskAt(p, E, Lz, time-hitDelay, doppler);
  if (d.w < 0.0002) { return vec4f(col, T); }
  var tau = d.w * mix(0.55, 1.15, clamp(d.w, 0.0, 1.0));
  tau *= path/0.030;
  return vec4f(col + T * d.xyz * (1.0 - exp(-tau)), T * exp(-tau));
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
// The same geodesics where they separate, in Mino time (dtau = dlambda/rho^2,
// rho^2 = r^2 + a^2 cos^2): the inverse radius w obeys a cubic, w'' = W'(w)/2,
// bounded from the horizon to infinity, and the direction n on the sphere
// n'' = a^2 E^2 u y - (J + 2 a^2 E^2 u^2) n with u = n.y, regular at the poles.
// Neither force reads a velocity. The Kerr-Schild frame turns about the axis
// meanwhile, by a (E + slip) a unit of time: each step ends by turning n and
// its rate, so that x = r n + a y^n.
struct MinoRay {
  e2: f32, J: f32, K: f32, c: f32, cubic: vec3f, // constants of the ray
  q: vec4f, d: vec4f, f: vec4f, // (n, w), its rate and its force
  slip: f32, // n.p - pt, the rate the ray slips along n
}
fn minoForce(m: ptr<function, MinoRay>, q: vec4f) -> vec4f {
  let u = (*m).e2*q.y;
  let c = (*m).cubic;
  return vec4f(vec3f(0.0, u, 0.0) - ((*m).J + 2.0*u*q.y)*q.xyz, q.w*(c.x + q.w*(c.y + q.w*c.z)));
}
fn minoSlip(m: ptr<function, MinoRay>, E: f32, a: f32, w: f32, dw: f32) -> f32 {
  let P = E + (*m).c*w*w;
  // (r' - P)/Delta, without cancellation on the way out.
  if (dw < 0.0) { return -(*m).K*w*w/(P - dw); }
  return -(P + dw)/max(1.0 - w + a*a*w*w, 1e-9);
}
// y^v.
fn minoSide(v: vec3f) -> vec3f { return vec3f(v.z, 0.0, -v.x); }
fn minoRay(x: vec3f, p: vec3f, E: f32, a: f32) -> MinoRay {
  let g = kerrNull(x, a); let k = g.xyz;
  let r = kerrBLR(x, a); let rho2 = r*r + a*a*k.y*k.y;
  let slip = dot(k, p) - E;
  let v = p - g.w*slip*k;
  let dr = kerrRadialRate(r, x, v, a)*rho2;
  let Y = rho2*v - dr*k;
  let turn = a*(E + slip);
  var dn = vec3f(vec2f(r*Y.x - a*Y.z, r*Y.z + a*Y.x)/(r*r + a*a), Y.y/r).xzy
    - turn*minoSide(k);
  dn -= dot(dn, k)*k;
  let L = cross(x, p).y;
  var m: MinoRay;
  m.e2 = a*a*E*E;
  m.J = dot(dn, dn) - m.e2*k.y*k.y;
  m.K = max(m.J + 2.0*a*E*L + m.e2, 0.0);
  m.c = a*(a*E + L);
  m.cubic = vec3f(2.0*m.c*E - m.K, 1.5*m.K, 2.0*(m.c*m.c - a*a*m.K));
  m.q = vec4f(k, 1.0/r);
  m.d = vec4f(dn, -dr/(r*r));
  m.f = minoForce(&m, m.q);
  m.slip = slip;
  return m;
}
// dx/dlambda.
fn minoVel(q: vec4f, d: vec4f, slip: f32, E: f32, a: f32) -> vec3f {
  let k = q.xyz;
  let r = 1.0/q.w;
  let dk = d.xyz + a*(E + slip)*minoSide(k);
  return (r*dk - d.w*r*r*k + a*minoSide(dk))/(r*r + a*a*k.y*k.y);
}
// The momentum of the velocity v.
fn minoMomentum(m: ptr<function, MinoRay>, v: vec3f, a: f32) -> vec3f {
  let r = 1.0/(*m).q.w; let k = (*m).q.xyz;
  return v + (r/(r*r + a*a*k.y*k.y))*(*m).slip*k;
}
struct MinoTrial { q: vec4f, d: vec4f, f: vec4f, slip: f32, x: vec3f, error: f32, delay: f32 }
// One step of Nystrom's fourth-order method, three forces each; the last
// two, both at the end of the step, tell the error.
fn minoTrial(m: ptr<function, MinoRay>, x: vec3f, E: f32, a: f32, h: f32) -> MinoTrial {
  let q = (*m).q; let d = (*m).d; let f = (*m).f; let a2 = a*a;
  let r = 1.0/q.w;
  let rho2 = r*r + a2*q.y*q.y;
  let t = h/rho2;
  let qm = q + t*(0.5*d + (0.125*t)*f);
  let fm = minoForce(m, qm);
  let fe = minoForce(m, q + t*(d + (0.5*t)*fm));
  var o: MinoTrial;
  let dq = t*(d + (t/6.0)*(f + 2.0*fm));
  let qn = q + dq;
  let dn = d + (t/6.0)*(f + 4.0*fm + fe);
  let fn1 = minoForce(m, qn);
  let miss = fn1 - fe;
  o.error = (t*t/6.0)*max(abs(miss.w)*r, length(miss.xyz));
  // The turn of the frame and the delay are Simpson sums.
  let slipm = minoSlip(m, E, a, qm.w, d.w + (t/24.0)*(7.0*f.w + 6.0*fm.w - fe.w));
  o.slip = minoSlip(m, E, a, qn.w, dn.w);
  let rm = 1.0/qm.w; let rn = 1.0/qn.w;
  let sum = vec3f(1.0, 4.0, 1.0)/6.0;
  let slips = vec3f((*m).slip, slipm, o.slip);
  let rr = vec3f(rho2, rm*rm + a2*qm.y*qm.y, rn*rn + a2*qn.y*qn.y);
  o.delay = t*dot(sum, rr*E - vec3f(r, rm, rn)*slips);
  let psi = a*t*(E + dot(sum, slips));
  let c = -2.0*sin(0.5*psi)*sin(0.5*psi);
  let turn = mat2x2f(c, -sin(psi), sin(psi), c); // less the identity
  // The step itself, not the difference of two places: near a small body
  // their rounding would show.
  let dk = dq.xyz + vec3f(turn*qn.xz, 0.0).xzy;
  let k = q.xyz + dk;
  o.x = x + (r*dk - (dq.w*r*rn)*k + a*minoSide(dk));
  o.q = vec4f(k*(1.5 - 0.5*dot(k, k)), qn.w);
  o.d = dn + vec4f(turn*dn.xz, 0.0, 0.0).xzyw;
  o.f = fn1 + vec4f(turn*fn1.xz, 0.0, 0.0).xzyw;
  return o;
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
// ---- Near disk: gas with depth (Cinema) ----
// From afar the disk is a thin slab, sampled once per step in its midplane.
// Close to it that reads as a painted sheet, so within VOLUME_FAR of the
// camera the light is gathered along the ray through a real volume: the lanes
// of the slab, thicker where they are dense, broken into strands by octaves of
// volume noise that the orbit carries and shears along. Between VOLUME_NEAR
// and VOLUME_FAR the gas thins out as the slab takes over.
const VOLUME_NEAR = 4.8;
const VOLUME_FAR = 7.0;
const VOLUME_TOP = 4.6; // in scale heights of cinemaHeightAt
const VOLUME_DECK = 3.3; // no bank ever rises above this: the march starts there
var<private> nearGas: bool = false; // volumeOn() for this ray
// Once wound around the hole, a ray draws an image a few pixels thick. The
// steps of the march, made for the first image, met its gas in some pixels and
// missed it in others: the sheet replaces it, by as much as the ray winds.
// It takes over behind the hole and keeps what comes after.
var<private> marched: f32 = 0.0; // what the march still has where the step starts
var<private> marchedEnd: f32 = 0.0; // and where it ends
var<private> winds: f32 = 0.0;   // what it leaves on the way behind
var<private> allMarched: bool = false; // no sheet in this step
const BEHIND = -0.2; // cosine, seen from the hole, where it starts to
fn sideOf(p: vec3f) -> f32 {
  let cam = camWorld();
  return dot(p, cam)*inverseSqrt(max(dot(p, p)*dot(cam, cam), 1e-12));
}
fn marchShare(p: vec3f) -> f32 {
  if (winds*marched == 0.0) { return marched; }
  return min(marched, 1.0 - winds*(1.0 - smoothstep(BEHIND - 0.4, BEHIND, sideOf(p))));
}
var<private> volumeLeft: f32 = -1.0; // path to the next sample, negative on entry
var<private> volumeWas: vec4f = vec4f(0.0); // light and extinction at the last one
var<private> volumePace: f32 = 0.0; // path since then
var<private> volumeBank: vec4f = vec4f(-2.0, -2.0, 0.0, 0.0); // gasBank there
var<private> volumeReads: f32 = 0.0; // samples of this ray so far
var<private> volumeHeat: vec2f = vec2f(0.0); // gasHeat
var<private> volumeGlow: vec3f = vec3f(0.0); // and glowOf
const VOLUME_CUTS = 2; // slices of the gas between two samples
// Share of the gas drawn as a volume at this distance from the camera.
fn volumeShare(far: f32) -> f32 {
  return 1.0 - smoothstep(VOLUME_NEAR, VOLUME_FAR, far);
}
fn volumeOn() -> bool {
  if (rcTrace || cinemaLook() < 0.5) { return false; }
  // Distance from the camera to the ring of gas.
  let c = camWorld();
  let rho = length(c.xz);
  return length(vec2f(max(max(diskIn() - rho, rho - DISK_OUT), 0.0), c.y)) < VOLUME_FAR;
}
// How deep the camera is in the near disk: 1 among the gas, 0 where the
// volume is off. The far slab then takes the look of the gas.
fn volumeDepth() -> f32 {
  let c = camWorld();
  let rho = length(c.xz);
  return 1.0 - smoothstep(3.0, VOLUME_FAR, length(vec2f(max(max(diskIn() - rho, rho - DISK_OUT), 0.0), c.y)));
}
// Light of the gas: from smoke, through embers, to white-hot rock.
fn magma(heat: f32) -> vec3f {
  let ember = mix(vec3f(0.50, 0.20, 0.08), vec3f(1.0, 0.45, 0.13), smoothstep(0.0, 0.40, heat));
  return mix(ember, vec3f(1.0, 0.88, 0.60), smoothstep(0.45, 1.05, heat))*(0.02 + 1.20*heat*(0.35 + 0.65*heat));
}
// Near the hole the gas blinds.
fn magmaGlare(R: f32, din: f32) -> f32 { return 0.72 + 6.5*exp(-(R - din)/0.90); }
// What only changes slowly along a step: brightness and colour of the gas.
// The glow of the falling gas drops too fast for that (fallGlow).
struct GasTone { light: vec3f, thick: f32 }
fn gasTone(p: vec3f, E: f32, Lz: f32, doppler: f32) -> GasTone {
  let din = diskIn();
  let R0 = diskR(p);
  var g: f32;
  var red = 1.0;
  if (R0 < din && fallEnd > 0.0) {
    g = fallG(max(R0, fallEnd), din, E, Lz, rayFalls(), doppler);
    red = fallRed(R0, din, g);
  } else {
    g = clamp(diskG(clamp(R0, din, DISK_OUT), E, Lz, doppler), 0.05, 4.0);
  }
  // Inside the ISCO the gas has the light of the rim, less what the fall takes.
  let R = clamp(R0, din + FALL_RIM, DISK_OUT);
  let temp = pow(max(ntFlux(R, din)/NT_PEAK, 0.0), 0.38);
  let b = pow(g, 3.15);
  let beam = 0.22 + 1.65*b/(1.0 + 0.48*b);
  let inner = exp(-pow((R - (din + 0.10))/0.14, 2.0));
  // Amber turns khaki once dim: outwards it leans to orange.
  let lean = mix(vec3f(1.0), vec3f(1.06, 0.82, 0.62), smoothstep(2.8, 6.0, R));
  let light = red*beam*(0.10 + 3.4*temp)*(1.0 + 1.35*inner)*2.7*magmaGlare(R, din);
  return GasTone(lean*cinemaDiskColor(R, din, temp, min(g, 1.08))*light, 0.32 + 0.95*temp);
}
// Gas at p: density in x (0 to 1), light it gives in y, smoke in z.
// A thick deck with rounded tops, like clouds of molten rock: three octaves,
// each bent by the one before, and no crease or thread. The eye should glide
// over it; detail finer than that only reads as noise.
// Outwards the deck cools: more and more of it, in wide banks with ragged
// rims, is only brown smoke. wide and fine are noises from 0 to 1.
fn smokeAt(wide: f32, fine: f32, R: f32) -> f32 {
  return smoothstep(2.4, 3.4, R)*smoothstep(-0.02, 0.17, 0.62*wide + 0.38*(1.0 - fine) - mix(0.63, 0.33, smoothstep(2.0, 6.5, R)));
}
// One layer of the deck at a height y in scale heights: puff is its relief
// from 0 to 1, left how far inside a bank the point is.
struct Bank { n0: vec4f, n1: vec4f, n2: vec4f, puff: f32, left: f32 }
fn bankAt(lr: f32, turn: f32, y: f32, shift: f32, keep: f32) -> Bank {
  // Noise cells count 16 times an integer around the disk, so the pattern
  // closes on itself.
  let n0 = noiseD(vec3f(lr*9.0 + shift, turn*16.0, y*0.22 + shift));
  let bend = vec3f(n0.w, 0.30*n0.y, -n0.y)*0.55;
  let n1 = noiseD(vec3f(lr*22.0, turn*48.0, y*0.45 + 7.1) + bend);
  let bend1 = 1.7*bend + vec3f(n1.w, 0.30*n1.y, -n1.y)*0.45;
  var n2 = vec4f(0.5, 0.0, 0.0, 0.0);
  if (keep > 0.01) { n2 = mix(n2, noiseD(vec3f(lr*58.0, turn*128.0, y*1.05 + 3.3) + bend1), keep); }
  let puff = 0.52*n0.x + 0.32*n1.x + 0.16*n2.x;
  // Dome of the deck: its core never opens, its top rolls.
  let level = abs(y)/VOLUME_TOP;
  return Bank(n0, n1, n2, puff, 0.95 + 5.0*(puff - 0.5) - 4.2*level*level);
}
fn gasOmega(R: f32, a: f32) -> f32 { return 1.0/(pow(max(R, 0.2), 1.5)/0.70710678118 + a); }
// The banks shade each other. Their pattern is carried by the orbit, and only
// the shear between neighbouring orbits changes it: in its own coordinates the
// light it lets through is a fixed volume, baked once. Turns around the disk
// in x, log radius in y, height in z; the channels hold the two layers of
// gasAt early in their life, then late.
const LIGHT_LOW = 0.18;  // log radius of the first and
const LIGHT_HIGH = 2.24; // of the last texel
const SHADE_SHIFT = 13.7;
fn gasLightAt(lr: f32, turn: f32, y: f32) -> vec4f {
  let size = vec3f(textureDimensions(gasLight));
  let q = clamp(vec2f((lr - LIGHT_LOW)/(LIGHT_HIGH - LIGHT_LOW), 0.5 + 0.5*y/VOLUME_TOP), vec2f(0.0), vec2f(1.0));
  return textureSampleLevel(gasLight, skySamp, vec3f(turn, (q*(size.yz - 1.0) + 0.5)/size.yz), 0.0);
}
@group(1) @binding(7) var gasLightOut: texture_storage_3d<rgba8unorm, write>;
// Light along one ray that comes from the hole's side, slope up by unit of radius.
fn bankShadow(lr: f32, turn: f32, y: f32, shift: f32, age: f32, slope: f32) -> f32 {
  let R0 = exp(lr);
  let H0 = cinemaHeightAt(vec2f(R0, 0.0));
  let c = age*MATERIAL_PERIOD/(2.0*PI);
  let turn0 = turn + gasOmega(R0, 0.25)*c;
  var depth = 0.0;
  var s = 0.0;
  var ds = 0.35*H0;
  for (var i = 0; i < 14; i++) {
    let R = R0 - s - 0.5*ds;
    let H = cinemaHeightAt(vec2f(R, 0.0));
    let h = (y*H0 + slope*(s + 0.5*ds))/H;
    if (abs(h) > VOLUME_TOP || R < 1.0) { break; }
    let body = smoothstep(0.0, 0.80, bankAt(log(R), turn0 - gasOmega(R, 0.25)*c, h, shift, 0.0).left);
    depth += body*body*ds/H;
    s += ds;
    ds *= 1.28;
  }
  return exp(-SHADE_DEPTH*depth);
}
const SHADE_DEPTH = 0.55; // well below VOLUME_SIGMA: light scatters into the gas
@compute @workgroup_size(4, 4, 4) fn bakeGasLight(@builtin(global_invocation_id) id: vec3u) {
  let size = vec3f(textureDimensions(gasLightOut));
  let q = vec3f(id)/vec3f(size.x, size.yz - 1.0) + vec3f(0.5/size.x, 0.0, 0.0);
  let lr = mix(LIGHT_LOW, LIGHT_HIGH, q.y);
  let y = (2.0*q.z - 1.0)*VOLUME_TOP;
  var out = vec4f(0.0);
  for (var k = 0; k < 4; k++) {
    let shift = f32(k & 1)*SHADE_SHIFT;
    let age = select(0.25, 0.75, k > 1);
    // The arch of the disk stands above the hole, and its image below.
    var light = 0.0;
    for (var i = 0; i < 2; i++) {
      let side = select(-1.0, 1.0, i == 0);
      light += 0.5*(bankShadow(lr, q.x, y, shift, age, 0.14*side) + bankShadow(lr, q.x, y, shift, age, 0.38*side));
    }
    out[k] = min(light, 1.0);
  }
  textureStore(gasLightOut, id, out);
}
// Where a bank burns from inside: small knots in the thick of some of them.
fn heartAt(wide: f32, fine: f32) -> f32 {
  return smoothstep(0.52, 0.70, wide)*smoothstep(0.60, 0.80, fine);
}
// What a point receives from the hot gas around it, through the gas between: on
// the grid of gasLight, baked once too, when the option is first asked for.
fn gasGlowAt(lr: f32, turn: f32, y: f32) -> vec4f {
  let size = vec3f(textureDimensions(gasGlow));
  let q = clamp(vec2f((lr - LIGHT_LOW)/(LIGHT_HIGH - LIGHT_LOW), 0.5 + 0.5*y/VOLUME_TOP), vec2f(0.0), vec2f(1.0));
  return textureSampleLevel(gasGlow, skySamp, vec3f(turn, (q*(size.yz - 1.0) + 0.5)/size.yz), 0.0);
}
const GLOW_WAYS = 32;
@compute @workgroup_size(4, 4, 4) fn bakeGasGlow(@builtin(global_invocation_id) id: vec3u) {
  let size = vec3f(textureDimensions(gasLightOut));
  let q = vec3f(id)/vec3f(size.x, size.yz - 1.0) + vec3f(0.5/size.x, 0.0, 0.0);
  let lr = mix(LIGHT_LOW, LIGHT_HIGH, q.y);
  let R0 = exp(lr);
  let H0 = cinemaHeightAt(vec2f(R0, 0.0));
  let y0 = (2.0*q.z - 1.0)*VOLUME_TOP;
  var out = vec4f(0.0);
  for (var k = 0; k < 4; k++) {
    let shift = f32(k & 1)*SHADE_SHIFT;
    let c = select(0.25, 0.75, k > 1)*MATERIAL_PERIOD/(2.0*PI);
    let turn0 = q.x + gasOmega(R0, 0.25)*c;
    var sum = 0.0;
    for (var w = 0; w < GLOW_WAYS; w++) {
      // Even ways over the sphere: outwards, up, along the orbit.
      let up = 1.0 - (2.0*f32(w) + 1.0)/f32(GLOW_WAYS);
      let flat = sqrt(1.0 - up*up);
      let a = 2.39996323*f32(w);
      let way = vec3f(flat*cos(a), up, flat*sin(a));
      var T = 1.0;
      var s = 0.0;
      var ds = 0.30*H0;
      for (var i = 0; i < 9; i++) {
        let m = s + 0.5*ds;
        let across = vec2f(R0 + way.x*m, way.z*m);
        let R = length(across);
        let H = cinemaHeightAt(vec2f(R, 0.0));
        let y = (y0*H0 + way.y*m)/H;
        if (abs(y) > VOLUME_TOP || R < 1.0) { break; }
        let turn = turn0 + atan2(across.y, across.x)/(2.0*PI) - gasOmega(R, 0.25)*c;
        let bank = bankAt(log(R), turn, y, shift, 0.0);
        let body = smoothstep(0.0, 0.80, bank.left);
        if (body > 0.0) {
          let shade = gasLightAt(log(R), turn, y)[k];
          let ash = smokeAt(0.5 + 0.30*bank.n0.w - 0.10*bank.n1.w, bank.puff, R);
          let heat = clamp(0.75*smoothstep(0.30, 0.68, bank.puff + 0.05*bank.left)*mix(0.08, 1.5, shade), 0.0, 1.0)*(1.0 - 0.93*ash);
          let seen = exp(-SHADE_DEPTH*body*body*ds/H);
          sum += T*(1.0 - seen)*(0.35*heat*heat + 6.0*heartAt(bank.n0.x, bank.n1.x))*exp(0.35*(R0 - R));
          T *= seen;
        }
        s += ds;
        ds *= 1.32;
      }
    }
    out[k] = clamp(1.2*sum/f32(GLOW_WAYS), 0.0, 1.0);
  }
  textureStore(gasLightOut, id, out);
}
// A front of energy leaves the inner edge from time to time and crosses the
// ring: how much of it a point receives as it goes by. Slower than light, or it
// would be seen to run back to the hole.
const FLASH_PERIOD = 21.0;
const FLASH_LIGHT = 3.0;
fn flashAt(p: vec3f, R: f32, time: f32) -> f32 {
  let even = 1.2 + 0.47*(time - FLASH_PERIOD*floor(time/FLASH_PERIOD)) - R;
  if (even < -1.15 || even > 5.5) { return 0.0; }
  let phi = atan2(p.z, p.x);
  let front = even + 0.55*sin(2.0*phi + 0.7) + 0.30*sin(5.0*phi - 1.9);
  return FLASH_LIGHT*(0.7*exp(-3.0*max(front, 0.0)) + 0.3*exp(-0.9*max(front, 0.0)))*(1.0 - smoothstep(3.5, 5.5, even))*smoothstep(-0.30, 0.0, front)*(1.0 - smoothstep(6.0, 8.6, R));
}
// Of the last sample of gasAt, in glowScene: light of the banks around, light
// that comes straight from the hole, its own burning heart, and its relief.
// How much of the light of the banks counts at this sample, and whether the
// camera is among the clouds.
var<private> gasApart: f32 = 0.0;
var<private> eyeAmong: f32 = 0.0;
var<private> gasNear: f32 = 0.0;
var<private> gasShone: f32 = 0.0;
var<private> gasHeart: f32 = 0.0;
var<private> gasRelief: f32 = 0.0;
// Around the camera, light from every side would drown the dark of the gas, the
// more so among the clouds.
fn glowApart(far: f32) -> f32 {
  return smoothstep(0.30, 2.80, far)*(1.0 - eyeAmong*(1.0 - smoothstep(3.0, 9.0, far)));
}
fn amongClouds(eye: vec3f) -> f32 {
  return (1.0 - smoothstep(2.6, 4.4, abs(eye.y)/cinemaHeightAt(eye.xz)))*(1.0 - smoothstep(8.0, 10.0, length(eye.xz)));
}
// What this adds to magma().
fn glowOf(p: vec3f, R: f32, time: f32, far: f32, own: vec3f) -> vec3f {
  let flash = flashAt(p, R, time);
  let spill = pow(clamp((gasNear - 0.05)/0.50, 0.0, 1.5), 1.5);
  // Deep amber where little is left of it.
  let amber = mix(vec3f(1.0, 0.36, 0.030), vec3f(1.0, 0.62, 0.13), smoothstep(0.15, 0.85, gasNear));
  return amber*(0.95*gasApart*spill*(1.0 + flash)*(0.35 + 0.65*gasRelief))
    + vec3f(1.0, 0.72, 0.26)*(0.95*gasApart*gasHeart*(1.0 + 1.5*flash)) + own*(0.45*flash*gasShone)
    // The front shows by itself: it reaches the folds that nothing else lights.
    + vec3f(1.0, 0.60, 0.20)*(0.34*flash*(0.25 + 0.75*gasRelief)*mix(0.35, 1.0, smoothstep(0.30, 2.80, far)));
}
// How far inside a bank the last sample was, negative in the clear.
var<private> gasLeft: f32 = 0.0;
var<private> gasBank: vec4f = vec4f(-2.0, -2.0, 0.0, 0.0); // the same for its two layers, then their weights
var<private> gasHeat: vec2f = vec2f(0.0); // and their heat
const GAS_RIM = -0.8; // gasLeft from which it is known
// How much the ray heads for the hole, from -1 to 1: gas between the eye and
// the light glows at its rims, and turns its dark side to us.
var<private> gasFacing: f32 = 0.0;
fn gasAt(p: vec3f, R: f32, H: f32, time: f32, foot: f32) -> vec3f {
  let track = gasTrack(p.xz, R);
  let cycle = fract(time/MATERIAL_PERIOD);
  let y = p.y/H;
  // Light comes from the hole's side and from the arch of the disk above it, or
  // its image below: one takes over from the other across the deck.
  let side = clamp(y, -1.0, 1.0);
  let toLight = vec3f(-0.75, 0.0, 0.66*side);
  let keep = 1.0 - smoothstep(0.18, 0.52, foot*70.0/R);
  let ahead = max(gasFacing, 0.0);
  gasLeft = 0.0;
  gasBank = vec4f(-2.0, -2.0, 0.0, 0.0);
  if (glowScene) { gasNear = 0.0; gasShone = 0.0; gasHeart = 0.0; gasRelief = 0.0; }
  var out = vec3f(0.0);
  for (var k = 0; k < 2; k++) {
    let phase = fract(cycle + f32(k)*0.5);
    let weight = 1.0 - abs(2.0*phase - 1.0);
    if (weight <= 0.002) { continue; }
    let turn = (track.turn - track.spin*phase*MATERIAL_PERIOD)/(2.0*PI);
    let lr = track.lr + track.sink*phase*MATERIAL_PERIOD;
    let bank = bankAt(lr, turn, y, f32(k)*SHADE_SHIFT, keep);
    let n0 = bank.n0; let n1 = bank.n1; let n2 = bank.n2;
    let puff = bank.puff; let left = bank.left;
    gasLeft += weight*left;
    let first = k == 0;
    gasBank = select(vec4f(gasBank.x, left, gasBank.z, weight), vec4f(left, gasBank.y, weight, gasBank.w), first);
    let body = smoothstep(0.0, 0.80, left);
    if (left <= GAS_RIM) { continue; }
    let slope = dot(n0.yzw, toLight) + 0.55*dot(n1.yzw, toLight) + 0.26*dot(n2.yzw, toLight);
    // Lit from the hole, darker behind each dome and in the folds between.
    let lit = smoothstep(-0.9, 1.1, -slope);
    let ash = smokeAt(0.5 + 0.30*n0.w - 0.10*n1.w, puff, R);
    let shades = gasLightAt(lr, turn, y);
    let shade = mix(select(shades.y, shades.x, first), select(shades.w, shades.z, first), clamp(2.0*phase - 0.5, 0.0, 1.0));
    if (glowScene) {
      if (gasApart > 0.0) {
        let glows = gasGlowAt(lr, turn, y);
        gasNear += weight*mix(glows[k], glows[k + 2], clamp(2.0*phase - 0.5, 0.0, 1.0));
        gasHeart += weight*body*heartAt(n0.x, n1.x);
      }
      gasShone += weight*shade;
      gasRelief += weight*smoothstep(0.34, 0.70, puff); // folds stay darker than domes
    }
    let against = 1.0 + ahead*ahead*(1.6*shade*(1.0 - body) - 0.45*(1.0 - shade));
    let reached = mix(0.08, 1.5, shade)*against;
    let heat = clamp((0.20 + 0.95*lit)*smoothstep(0.30, 0.68, puff + 0.05*left)*reached, 0.0, 1.0)*(1.0 - 0.93*ash);
    gasHeat = select(vec2f(gasHeat.x, heat), vec2f(heat, gasHeat.y), first);
    out += weight*vec3f(body, body*heat, body*(1.0 - heat));
  }
  if (burstScene && burstOn) {
    let glow = burstGlow(track, R);
    gasHeat += glow;
    out.y += out.x*glow;
    if (glowScene) { gasNear += burstSpill; }
  }
  return out;
}
// The same gas seen as a sheet, for the far side of the disk and its arch:
// heat and density. The banks of gasAt, combed by the shear into fine strands
// that part on the cooler rim. foot is what a pixel covers.
fn strands(xz: vec2f, R: f32, time: f32, foot: f32) -> vec2f {
  let track = gasTrack(xz, R);
  let cycle = fract(time/MATERIAL_PERIOD);
  let keep = 1.0 - smoothstep(vec2f(0.18), vec2f(0.55), foot*vec2f(34.0, 90.0)/R);
  let keep1 = 1.0 - smoothstep(0.24, 0.70, foot*22.0/R);
  var out = vec2f(0.0);
  for (var k = 0; k < 2; k++) {
    let phase = fract(cycle + f32(k)*0.5);
    let weight = 1.0 - abs(2.0*phase - 1.0);
    if (weight <= 0.002) { continue; }
    let turn = (track.turn - track.spin*phase*MATERIAL_PERIOD)/(2.0*PI);
    let lr = track.lr + track.sink*phase*MATERIAL_PERIOD;
    let shift = f32(k)*13.7;
    let n0 = noiseD(vec3f(lr*9.0 + shift, turn*16.0, shift));
    let bend = vec3f(n0.w, 0.30*n0.y, -n0.y)*0.55;
    var n1 = vec4f(0.5, 0.0, 0.0, 0.0);
    if (keep1 > 0.01) { n1 = mix(n1, noiseD(vec3f(lr*22.0, turn*48.0, 7.1) + bend), keep1); }
    let bend1 = 1.7*bend + vec3f(n1.w, 0.30*n1.y, -n1.y)*0.45;
    var n2 = 0.5;
    var n3 = 0.5;
    if (keep.x > 0.01) { n2 = mix(0.5, noiseD(vec3f(lr*34.0, turn*32.0, 3.3) + bend1).x, keep.x); }
    if (keep.y > 0.01) { n3 = mix(0.5, noiseD(vec3f(lr*90.0, turn*48.0, 9.1) + 1.6*bend1).x, keep.y); }
    let puff = 0.40*n0.x + 0.22*n1.x + 0.22*n2 + 0.16*n3;
    let cool = smoothstep(2.6, 6.2, R);
    let ash = smokeAt(0.5 + 0.30*n0.w - 0.10*n1.w, puff, R);
    let heat = (0.34 + 0.62*smoothstep(0.34, 0.66, puff))*(1.0 - cool*mix(0.20, 0.75, 1.0 - smoothstep(0.40, 0.62, puff)))*(1.0 - 0.88*ash);
    let part = smoothstep(mix(0.10, 0.42, cool), mix(0.45, 0.66, cool), puff);
    out += weight*vec2f(heat, mix(0.10, 0.03, cool) + 2.6*part);
  }
  if (burstScene && burstOn) { out.x += burstGlow(track, R); }
  return out;
}
// Where the gas ends, inwards.
var<private> fallEnd: f32 = 0.0;
fn gasIn(din: f32) -> f32 {
  if (cinemaLook() < 0.5) { return din; }
  if (fallEnd == 0.0) {
    // From outside, the last of the fall is too red to see.
    let deep = smoothstep(0.75, 1.40, length(camWorld())/din);
    fallEnd = mix(rHorizon(clamp(spinOn(), 0.0, 0.998)), din, mix(0.02, 0.34, deep));
  }
  return fallEnd;
}
// The same once a ray has called gasIn.
fn gasEdge(din: f32) -> f32 { return select(din, fallEnd, fallEnd > 0.0); }
// diskAt for that sheet. Later images are squeezed: folded widens their footprint.
fn magmaSheet(pos: vec3f, E: f32, Lz: f32, time: f32, doppler: f32, folded: f32) -> vec4f {
  let R = diskR(pos);
  let din = diskIn();
  if (R < gasEdge(din) || R > DISK_OUT) { return vec4f(0.0); }
  let far = strands(pos.xz, R, time, max(ringFoot, folded*max(1.6*length(pos - camWorld())*pixAng(), 0.45*rayFoot)));
  let tone = gasTone(pos, E, Lz, doppler);
  let lit = select(1.0, fallGlow(R, din), R < din);
  return vec4f(tone.light*(lit*magma(far.x)), diskEnvelope(R, din)*tone.thick*far.y);
}
var<private> toneLast: GasTone; // at the end of the last step,
var<private> toneKept: bool = false; // if it was in the gas
// A picture gathered at rest, jittered from one sample to the next.
fn still() -> bool { return any(u.jitter_pad.xy != vec2f(0.0)); }
// Marches the step's curve through the gas; replaces the slab sample.
fn volumeStep(col: vec3f, T: f32, a: vec3f, da: vec3f, bend: vec3f, E: f32, Lz: f32, time: f32, doppler: f32, fade: f32) -> vec4f {
  let b = a + da + bend;
  let top = VOLUME_DECK*max(cinemaHeightAt(a.xz), cinemaHeightAt(b.xz));
  let sag = 0.25*abs(bend.y);
  let span = slabInterval(a.y, b.y, top + sag);
  let len = length(b - a);
  if (span.y <= span.x || len < 1e-6) { volumeLeft = -1.0; toneKept = false; return vec4f(col, T); }
  let cam = camWorld();
  if (glowScene) { eyeAmong = amongClouds(cam); }
  let din = diskIn();
  let pace = 0.058*clamp(130.0/max(u.res_time_steps.w, 48.0), 0.85, 2.0);
  let rise = max(abs(b.y - a.y)/len, 0.25);
  let ang = readAng();
  let longer = 1.0 + 0.3*thrift();
  // A step starts where the last one ended; the first in the gas reads both of
  // its ends, in one loop: the tone is a lot of code to hold twice.
  var ta = toneLast;
  var tb = toneLast;
  var started = toneKept && span.x == 0.0;
  loop {
    let e = select(span.x, span.y, started);
    ta = tb;
    tb = gasTone(a + e*da + e*e*bend, E, Lz, doppler);
    if (started) { break; }
    started = true;
  }
  toneLast = tb;
  toneKept = span.y == 1.0;
  var out = vec4f(col, T);
  if (volumeLeft < 0.0) {
    // Counted from where the ray enters the deck, the samples glide from pixel
    // to pixel with it. A random start drew a weave over the finest strands,
    // the end of the integration step seams, and a set of spheres beads.
    var e = span.x;
    for (var i = 0; i < 3; i++) {
      let p = a + e*da + (e*e)*bend;
      let over = abs(p.y) - VOLUME_DECK*cinemaHeightAt(p.xz);
      if (over <= 0.0) { break; }
      e += over/max(-sign(p.y)*(da.y + 2.0*e*bend.y), 1e-3*len);
    }
    if (e >= span.y) { toneKept = false; return vec4f(col, T); }
    volumeWas = vec4f(0.0);
    volumeBank = vec4f(-2.0, -2.0, 0.0, 0.0);
    volumePace = 0.0;
    // Nothing shows closer than this to the camera.
    volumeLeft = max((e - span.x)*len, 0.05 - distance(a + span.x*da + (span.x*span.x)*bend, cam));
    if (still()) {
      let p = a + e*da + (e*e)*bend;
      volumeLeft += gDither*min(pace*max(distance(p, cam), 0.2), 0.45*cinemaHeightAt(p.xz)/rise);
    }
  }
  var s = span.x + volumeLeft/len;
  for (var i = 0; i < 96; i++) {
    if (s >= span.y) { break; }
    volumeReads += 1.0;
    let p = a + s*da + (s*s)*bend;
    let far = distance(p, cam);
    let H = cinemaHeightAt(p.xz);
    let R = diskR(p);
    let env = select(0.0, diskEnvelope(R, din), R > fallEnd && R < DISK_OUT);
    gasFacing = -dot(p.xz, da.xz + 2.0*s*bend.xz)/(max(length(p.xz), 0.1)*len);
    var here = vec4f(0.0); // tone and extinction at this sample
    var hereGlow = vec3f(0.0);
    gasLeft = -2.0;
    gasBank = vec4f(-2.0, -2.0, 0.0, 0.0);
    if (env > 0.001 && abs(p.y) < VOLUME_DECK*H) {
      hitDelay = segmentStart + s*segmentDuration;
      if (glowScene) { gasApart = glowApart(far); }
      let stepFoot = 0.45*min(pace*far, 0.45*H/rise);
      let gas = gasAt(p, R, H, time - hitDelay, max(far*ang, stepFoot));
      let scale = env*(VOLUME_SIGMA/H)*smoothstep(0.05, 0.45, far)*volumeShare(far)*mix(marched, marchedEnd, s);
      here.w = scale;
      if (max(gasBank.x, gasBank.y) > GAS_RIM) {
        let k = clamp((s - span.x)/(span.y - span.x), 0.0, 1.0);
        var tone = mix(ta.light, tb.light, k);
        if (R < din) { tone *= fallGlow(R, din); }
        here = vec4f(tone, scale);
        if (glowScene && gas.x > 0.001) { hereGlow = tone*glowOf(p, R, time - hitDelay, far, magma(gas.y/gas.x)); }
      }
    }
    // Between two samples a bank fills evenly, and its rim lies where the line
    // says: the gas read as a bare mean drew contours as the samples crossed it.
    var hereSigma = 0.0;
    if (max(max(volumeBank.x, volumeBank.y), max(gasBank.x, gasBank.y)) > 0.0) {
      // Out of the banks nothing is known of their heat.
      let was = select(gasHeat, volumeHeat, volumeBank.xy > vec2f(GAS_RIM));
      let now = select(volumeHeat, gasHeat, gasBank.xy > vec2f(GAS_RIM));
      let fromLight = select(volumeWas.xyz, here.xyz, max(volumeBank.x, volumeBank.y) <= GAS_RIM);
      let toLight = select(here.xyz, volumeWas.xyz, max(gasBank.x, gasBank.y) <= GAS_RIM);
      var fromGlow = volumeGlow;
      var toGlow = hereGlow;
      if (glowScene) {
        if (max(volumeBank.x, volumeBank.y) <= 0.0) { fromGlow = hereGlow; }
        if (max(gasBank.x, gasBank.y) <= 0.0) { toGlow = volumeGlow; }
      }
      for (var j = 0; j < VOLUME_CUTS; j++) {
        let k = (f32(j) + 0.5)/f32(VOLUME_CUTS);
        let bank = mix(volumeBank, gasBank, k);
        let fill = smoothstep(vec2f(0.0), vec2f(0.80), bank.xy)*bank.zw;
        let body = fill.x + fill.y;
        let tau = body*body*mix(volumeWas.w, here.w, k)*volumePace/f32(VOLUME_CUTS);
        if (tau <= 1e-6) { continue; }
        // The gas stops a ray at VOLUME_STOP, and light counts from there: what
        // shines behind it fades out before, or that limit would draw a line.
        let left = max(out.w*exp(-tau), VOLUME_STOP);
        var light = mix(fromLight, toLight, k)*magma(dot(fill, mix(was, now, k))/body);
        if (glowScene) { light += mix(fromGlow, toGlow, k); }
        out = vec4f(out.xyz + ((out.w - left)/(1.0 - VOLUME_STOP)*fade)*light, left);
      }
      if (out.w == VOLUME_STOP) { out.w = 0.0; break; }
      let body = dot(smoothstep(vec2f(0.0), vec2f(0.80), gasBank.xy), gasBank.zw);
      hereSigma = body*body*here.w;
    }
    // Steps grow with distance: the eye resolves less and less of the gas.
    // A ray across the layer still gets its dozen samples there. They
    // close up towards the edge of a bank, which even steps found or missed
    // from one ray to the next, and inside keep to the depth of view.
    // The rim of the disk blazes, seen edge on over the shadow: longer steps
    // there drew a string of beads.
    let rimmed = max(mix(0.06, 1.0, smoothstep(din, 1.25*din, R)), 0.35*(1.0 - smoothstep(0.90*din, din, R)));
    let stride = select(mix(0.25, 0.60, smoothstep(0.0, 0.6, gasLeft)), mix(0.25, 1.0, smoothstep(0.0, 1.3, -gasLeft)), gasLeft < 0.0);
    // Its strands follow the orbits: only the way made in radius crosses them.
    let across = max(abs(gasFacing), 0.12);
    // The banks are as wide as their orbit is: next to the camera, steps as fine
    // as a pixel there read the same gas over and over, half of all the samples.
    // Farther off they serve better: under the disk, where little light is left,
    // long ones drew false swirls, contours of where the samples fell.
    volumePace = min(max(pace*far*stride, 0.010*R*rimmed), min(0.30*H/rise, 0.020*R*rimmed/across));
    // A few rays skim the deck all along, and read it up to three hundred times: the
    // whole picture waited for them. They take longer steps, but at the blazing rim.
    let skims = 1.0 + 2.0*smoothstep(60.0, 160.0, volumeReads)*smoothstep(din, 1.25*din, R);
    volumePace = longer*skims*max(min(volumePace, 0.35/max(hereSigma*out.w, 1e-3)), min(0.016*rimmed, 0.45*H));
    volumeWas = here;
    volumeBank = gasBank;
    volumeHeat = gasHeat;
    if (glowScene) { volumeGlow = hereGlow; }
    s += volumePace/len;
  }
  volumeLeft = max((s - span.y)*len, 0.0);
  return out;
}
const VOLUME_STOP = 0.03;
const VOLUME_SIGMA = 1.6;
const VOLUME_LIGHT = 1.0;
// Traced directly, the slab is read once per run rather than once per step. A
// run is the part of the ray inside one stratum of the gas, cut again every
// SLAB_RUN of the distance. Both depend on the ray alone, so the points where
// the material is read glide from pixel to pixel; the ends of the integration
// steps do not, and tore the filaments into feathers.
const SLAB_RUN = 0.10;
var<private> runCell: i32 = -9;
var<private> runSum: vec4f = vec4f(0.0); // xz, delay and path, path-weighted
var<private> runAlong: f32 = 0.0;
var<private> runLeft: f32 = 0.0;
// Share of its distance to the critical curve that a ray of fsRingTrace stands for,
// and the footprint this gives on the disk to the image being shaded.
var<private> ringShare: f32 = 0.0;
// What the disk let through of the light behind it, once a ray is traced.
var<private> rayThrough: f32 = 1.0;
var<private> ringFoot: f32 = 0.0;
// Closed runs, in ray order: xz, delay and path; then the slope of the ray,
// what reaches the eye past the other matter, and the dimming of this image.
// They are shaded together once the ray is done: neighbouring pixels then
// read the material at the same time, twice as fast as inside the trace.
const RUNS = 12;
var<private> runCount: i32 = 0;
var<private> runs: array<vec4f, RUNS>;
var<private> runEye: array<vec3f, RUNS>;
var<private> runLight: array<vec3f, RUNS>; // other light gathered before it
fn slabFlush(acc: vec4f, fade: f32) -> vec4f {
  let sum = runSum;
  runCell = -9;
  runSum = vec4f(0.0);
  if (sum.w <= 1e-7) { return acc; }
  if (runCount == RUNS) {
    // No room left: the last run takes it too.
    let k = RUNS-1;
    let path = runs[k].w + sum.w;
    runs[k] = vec4f((runs[k].xyz*runs[k].w + sum.xyz)/path, path);
    runAlong = 0.0;
    return acc;
  }
  runs[runCount] = vec4f(sum.xyz/sum.w, sum.w);
  // The volume stops at 3 % (volumeStep): what lies behind fades out before,
  // or the blazing arch would show the cut as a jagged edge.
  let through = select(1.0, smoothstep(0.03, 0.22, acc.w), nearGas);
  runEye[runCount] = vec3f(runAlong/sum.w, acc.w*through, fade);
  runLight[runCount] = acc.xyz;
  runAlong = 0.0;
  runCount++;
  return vec4f(0.0, 0.0, 0.0, acc.w);
}
// Light of the closed runs and of what was gathered between them.
fn slabShade(last: vec4f, E: f32, Lz: f32, time: f32, doppler: f32) -> vec4f {
  var col = vec3f(0.0);
  var T = 1.0;
  let soft = select(0.0, smoothstep(0.0, 0.6, volumeDepth()), nearGas);
  // Seen from inside, the arch is squeezed as much as a later image is afar.
  // From elsewhere every ray reads alike: one that turns back lies next to one
  // that the gas stops before, and a seam ran between the two.
  let turned = rayTurned > 0.0 && rayTurned < 1e29;
  let plain = mix(select(2.2, 20.0, turned), 2.2, smoothstep(1.2, 3.6, length(camWorld())));
  let roped = burstScene && burstOn && arcState > 0 && arcLen > 0.0;
  for (var k = 0; k < runCount; k++) {
    if (roped && k == arcRun) {
      // The light gathered since the last run lies on both sides of the rope.
      col += T*arcAcc.xyz;
      let rope = ropeShade(E, Lz, doppler);
      col += (T*arcAcc.w)*rope.xyz;
      T *= rope.w;
      col -= T*arcAcc.xyz;
    }
    col += T*runLight[k];
    let run = runs[k];
    rayAlong = runEye[k].x;
    hitDelay = run.z;
    let point = vec3f(run.x, 0.0, run.y);
    rayFoot = cinemaFoot(point.xz, rayAlong);
    ringFoot = 0.0;
    if (ringShare > 0.0 && runEye[k].z < 0.99) {
      // A tenth, for the same reason as in cinemaFoot: wider ones dimmed it.
      ringFoot = min(0.1*ringShare*rayAlong*length(run.xy), 4.0);
      rayFoot = max(rayFoot, ringFoot);
    }
    var d = vec4f(0.0);
    if (soft < 1.0) { d = diskAt(point, E, Lz, time - run.z, doppler); }
    if (soft > 0.0) { d = mix(d, magmaSheet(point, E, Lz, time - run.z, doppler, select(6.0, plain, runEye[k].z > 0.99)), soft); }
    // The front of energy goes on past the volume.
    if (glowScene) { d = vec4f(d.xyz*(1.0 + 0.55*soft*flashAt(point, length(run.xy), time - run.z)), d.w); }
    if (d.w >= 0.0002) {
      let seen = exp(-d.w*mix(0.50, 1.05, clamp(d.w, 0.0, 1.0))*(run.w/0.028));
      col += (T*runEye[k].y*runEye[k].z*(1.0 - seen))*d.xyz;
      T *= seen;
    }
    if (T < 0.012) { break; }
  }
  rayFoot = 0.0;
  ringFoot = 0.0;
  if (T >= 0.012) {
    if (roped && arcRun >= runCount) {
      col += T*arcAcc.xyz;
      let rope = ropeShade(E, Lz, doppler);
      col += (T*arcAcc.w)*rope.xyz;
      T *= rope.w;
      col -= T*arcAcc.xyz;
    }
    col += T*last.xyz;
  }
  return vec4f(col, T*last.w);
}
// The closed runs as cache layers. A ray with more runs than layers joins
// neighbours until they fit, first those whose points can move unseen.
fn rcRuns(E: f32, Lz: f32, doppler: f32) {
  let din = diskIn();
  var n = runCount;
  // Of each run, with the material at its mean: optical depth, light.
  var depth: array<f32, RUNS>;
  var light: array<f32, RUNS>;
  var T = 1.0;
  for (var k = 0; k < n; k++) {
    depth[k] = rcExtinction(rcRunRadius(k, din), din)*runs[k].w/0.028;
    light[k] = T*(1.0 - exp(-depth[k])) + 1e-6;
    T *= exp(-depth[k]);
  }
  for (; n > 6; n--) {
    var at = 0;
    var least = 1e30;
    for (var k = 0; k < n-1; k++) {
      let cost = min(light[k], light[k+1])*(0.05 + distance(runs[k].xy, runs[k+1].xy));
      if (cost < least) { least = cost; at = k; }
    }
    let share = light[at+1]/(light[at] + light[at+1]);
    runs[at] = mix(runs[at], runs[at+1], share);
    runEye[at] = mix(runEye[at], runEye[at+1], share);
    depth[at] += depth[at+1];
    light[at] += light[at+1];
    for (var k = at+1; k < n-1; k++) {
      runs[k] = runs[k+1]; runEye[k] = runEye[k+1]; depth[k] = depth[k+1]; light[k] = light[k+1];
    }
  }
  for (var k = 0; k < n; k++) {
    let R = rcRunRadius(k, din);
    rcPoint[k] = runs[k].xyz;
    rcPath[k] = depth[k]/max(rcExtinction(R, din), 1e-6);
    hitDelay = runs[k].z;
    rcSrc[k] = rcPath[k]*vec3f(runEye[k].z, 1.0, gasG(R, din, E, Lz, doppler));
    rcAlong[k/3] += light[k]*vec2f(log2(clamp(runEye[k].x, 1.0, 256.0)), 1.0);
  }
  rcCount = n;
  rcSign = -1.0;
}
fn rcRunRadius(k: i32, din: f32) -> f32 {
  return clamp(diskR(vec3f(runs[k].x, 0.0, runs[k].y)), gasEdge(din) + 0.01, DISK_OUT);
}
// Adds the chord a-b, which spans [t0,t1] of the integration step.
fn slabChord(acc0: vec4f, a: vec3f, b: vec3f, t0: f32, t1: f32, fade: f32, thick: f32, meets: bool) -> vec4f {
  var acc = acc0;
  // Runs start and end on the rim, not where a step happens to come near it.
  let d = b.xz - a.xz;
  let dd = max(dot(d, d), 1e-12);
  let ad = dot(a.xz, d)/dd;
  let root = ad*ad - (dot(a.xz, a.xz) - DISK_OUT*DISK_OUT)/dd;
  let inside = select(vec2f(2.0), -ad + vec2f(-1.0, 1.0)*sqrt(max(root, 0.0)), root > 0.0);
  let stop = select(-1.0, min(inside.y, 1.0), meets);
  // One place closes the runs, for the whole of it is copied at each call.
  var due = inside.x > 0.0 || inside.y <= 0.0;
  let H = vec2f(cinemaHeightAt(a.xz), cinemaHeightAt(b.xz));
  let len = max(length(b - a), 1e-6);
  let along = min(length(b.xz - a.xz)/max(abs(b.y - a.y), 1e-4*len), 1e4);
  // Where the chord meets the strata, at 0.5 and 3 scale heights.
  let levels = vec4f(-3.0, -0.5, 0.5, 3.0);
  let fa = a.y - levels*H.x;
  let fb = b.y - levels*H.y;
  let cuts = select(vec4f(2.0), fa/(fa - fb), fa*fb < vec4f(0.0));
  let cam = camWorld();
  var s = max(inside.x, 0.0);
  if (nearGas && marched == 1.0) {
    // Before this distance the volume holds all the gas. Runs counted from the
    // end of the step that crossed it laid the material out in bricks.
    let v = b - a;
    let vv = max(dot(v, v), 1e-12);
    let av = dot(a - cam, v)/vv;
    let near = av*av - (dot(a - cam, a - cam) - VOLUME_NEAR*VOLUME_NEAR)/vv;
    var full = 0.0;
    if (near > 0.0 && -av - sqrt(near) <= 0.0) { full = -av + sqrt(near); }
    if (!allMarched) {
      let side = vec2f(sideOf(a), sideOf(b));
      full = min(full, clamp((side.x - BEHIND)/max(side.x - side.y, 1e-6), 0.0, 1.0));
    }
    s = max(s, full);
  }
  // Height at s in scale heights, and the Gaussian there: a piece ends where
  // the next one starts.
  var y0 = mix(a.y, b.y, s)/mix(H.x, H.y, s);
  var g0 = gaussianPair(y0);
  for (var i = 0; i < 13; i++) {
    let done = s >= stop || i == 12;
    let ahead = select(vec4f(1.0), cuts, cuts > vec4f(s + 1e-5));
    var e = min(stop, min(min(ahead.x, ahead.y), min(ahead.z, ahead.w)));
    let q = mix(a.y, b.y, 0.5*(s + e))/mix(H.x, H.y, 0.5*(s + e));
    let cell = i32(dot(select(vec4f(0.0), vec4f(1.0), vec4f(q) > levels), vec4f(1.0)));
    if (runCell > 0 && (due || select(cell != runCell, stop < 1.0, done))) { acc = slabFlush(acc, fade); }
    if (done) { break; }
    due = false;
    if (cell != runCell) {
      runCell = cell;
      runLeft = clamp(SLAB_RUN*distance(mix(a, b, s), cam), 0.12, 1.6);
    }
    if (cell == 0 || cell == 4) {
      runCell = -9;
      s = e;
      y0 = mix(a.y, b.y, s)/mix(H.x, H.y, s);
      g0 = gaussianPair(y0);
      continue;
    }
    let last = s + runLeft/len;
    let cut = last < e;
    e = min(e, last);
    let mid = mix(a, b, 0.5*(s + e));
    let y1 = mix(a.y, b.y, e)/mix(H.x, H.y, e);
    let g1 = gaussianPair(y1);
    let delta = y1 - y0;
    let mass = g1.x - g0.x;
    let flat = abs(delta) < 0.05;
    let mean = select(0.5*mass/delta, 0.19947114*(g0.y + g1.y), flat);
    let centre = mix(s, e, select(clamp(((g0.y - g1.y)/(1.25331414*mass) - y0)/delta, 0.0, 1.0), 0.5, flat));
    let path = mean*(2.0*thick/mix(H.x, H.y, 0.5*(s + e)))*len*(e - s);
    y0 = y1; g0 = g1;
    let far = distance(mid, cam);
    var w = path*smoothstep(0.08, 0.35, far);
    if (nearGas) { w *= 1.0 - mix(marched, marchedEnd, mix(t0, t1, 0.5*(s + e)))*volumeShare(far); }
    let point = mix(a, b, centre);
    runSum += w*vec4f(point.xz, segmentStart + mix(t0, t1, centre)*segmentDuration, 1.0);
    runAlong += w*along;
    runLeft -= (e - s)*len;
    due = cut;
    s = e;
  }
  return acc;
}
fn hitKerrDisk(col0: vec3f, T0: f32, a: vec3f, b: vec3f, da: vec3f, h: f32, E: f32, Lz: f32, time: f32, doppler: f32, fade: f32, thick: f32) -> vec4f {
  var col = col0;
  var T = T0;
  // Physique shares the piecewise-linear grey slab with Schwarzschild.
  if (cinemaLook() < 0.5) { return hitPlane(col,T,a,b,E,Lz,time,doppler,thick); }
  if (!cinemaSlabMayHit(a, b)) {
    if (runCell > 0) { return slabChord(vec4f(col, T), a, b, 0.0, 1.0, fade, thick, false); }
    return vec4f(col, T);
  }
  allMarched = min(marched, marchedEnd) == 1.0;
  if (max(marched, marchedEnd) > 0.0) {
    let cam = camWorld();
    let far = vec2f(distance(a, cam), distance(b, cam));
    if (min(far.x, far.y) < VOLUME_FAR) {
      let lit = volumeStep(col, T, a, h*da, b - a - h*da, E, Lz, time, doppler, fade);
      if ((allMarched && max(far.x, far.y) < VOLUME_NEAR) || lit.w <= 0.0) { return lit; }
      col = lit.xyz; T = lit.w;
    }
  }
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
  // steps when the crossing reaches a step end.
  let bend = b - a - h*da;
  var split = 1.0;
  if (length(b-a) > 0.6 || length(bend) > 0.02) {
    split = 0.5;
    if (a.y*b.y < 0.0) {
      let cross = stepCrossing(a.y, h*da.y, bend.y, 0.0, 1.0, a.y/(a.y - b.y));
      split = select(cross - 0.5, cross + 0.5, cross < 0.5);
    }
  }
  var lit = vec4f(col, T);
  var tail = a;
  for (var k = 0; k < 2; k++) {
    let t0 = select(split, 0.0, k == 0);
    let t1 = select(1.0, split, k == 0);
    if (t1 <= t0) { continue; }
    let to = select(a + t1*(h*da) + (t1*t1)*bend, b, t1 == 1.0);
    let top = 3.0*max(cinemaHeightAt(tail.xz), cinemaHeightAt(to.xz));
    let meets = min(tail.y, to.y) < top && max(tail.y, to.y) > -top;
    if (meets || runCell > 0) { lit = slabChord(lit, tail, to, t0, t1, fade, thick, meets); }
    tail = to;
  }
  return lit;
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
  let a = 0.5*spinOn();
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
// Zero on the critical curve, the edge of the shadow: the lowest value of the
// radial potential near the photon orbits, over r^4 E^2. Positive for the rays
// that nothing turns back. A relative change of the impact doubles in it.
fn criticalGap(a: f32, E: f32, Lz: f32, Q: f32) -> f32 {
  let l = Lz/E;
  let k = Q/(E*E) + (l - a)*(l - a);
  // Newton from above the largest root of R'(r): it only ever descends.
  var r = 2.5;
  for (var i = 0; i < 7; i++) {
    let c = r*r + a*a - a*l;
    r = clamp(r - (4.0*r*c - (2.0*r - 1.0)*k)/max(4.0*c + 8.0*r*r - 2.0*k, 0.5), 0.5, 2.5);
  }
  let c = r*r + a*a - a*l;
  return (c*c - (r*r - r + a*a)*k)/(r*r*r*r);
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
// Cinema scale heights (VOLUME_TOP in the near volume), swell included, at a
// radius of at most sqrt(r^2+a^2) on every later chord. That race uses Mino time, in which r and cos(theta) separate.
fn capturedBeforeEmission(m: ptr<function, MinoRay>, E: f32, a: f32, rp: f32, L: f32,
                          cutoff2: f32, rs: f32, slab: bool) -> bool {
  let r = 1.0/(*m).q.w;
  let u = abs((*m).q.y);
  if ((*m).d.w*r*r < 0.001*(r*r + a*a*u*u)) { return false; }
  let angular = L - a*E;
  let Q = (*m).K - angular*angular;
  if (r*r < cutoff2) { return noRadialTurn(r,rp,a,E,L,Q); }
  if (!slab || r <= rs) { return false; }
  let rho = sqrt(r*r + a*a);
  let scale = max(rho, 0.2)*mix(0.01, 0.03, clamp((min(rho, DISK_OUT) - DISK_IN)/(DISK_OUT - DISK_IN), 0.0, 1.0)) + FALL_SWELL;
  let us = (1.25*max(0.020, select(3.0, VOLUME_TOP, nearGas)*scale) + 0.01)/rs;
  if (u <= us) { return false; }
  let fall = minoFallBound(r, rs, rp, a, E, L, (*m).K);
  if (fall < 0.0) { return false; }
  let spread = 0.001*abs(Q) + 0.02;
  let away = (*m).q.y*(*m).d.y > 0.0;
  let polar = minoSlabBound(u, us, away, Q + spread, Q - spread, L, (*m).e2);
  return polar > 1.25*fall + 0.001;
}
// Eruptions of the disk (MA13): a rope of gas torn off, both feet still in the
// disk. It stands in the frame that turns with the gas, each radius at its own
// rate: the orbits shear it by themselves. Without a probe, u.probe holds its
// place, packed as in burst.rs, and its age.
struct Burst {
  age: f32,  // on the clock of the camera; negative: none
  phi: f32,  // azimuth of its middle when it started
  R: f32,
  lean: vec2f, // cosine and sine of its angle with the orbit
  side: f32,
  shape: f32,
  size: vec2f, // half length on the ground, and height
  rise: f32,
}
const BURST_LIFE = 24.0;
const BURST_WIDE = 1.34; // edge of the rope, in units of its size
var<private> burst: Burst;
var<private> burstOn: bool = false;
// Marching it inside the integration slowed every ray, as did any array. A ray
// only notes the arc it draws through the ball around the rope; as for the
// slab, ropeShade follows that arc once, when the ray is done.
var<private> arcState: i32 = 0; // 0 none yet, 1 inside, 2 done
var<private> arcLate: bool = false; // the gas of the disk comes before
var<private> arcRun: i32 = 0; // how many runs of the slab come before it,
var<private> arcAcc: vec4f = vec4f(0.0); // and the light and transmission there
var<private> arcA: vec4f; // both ends and their delays
var<private> arcB: vec4f;
var<private> arcDirA: vec3f;
var<private> arcDirB: vec3f;
var<private> arcLen: f32 = 0.0;
var<private> arcSeen: bool = false; // the rope hides or lights something
var<private> burstFine: f32 = 0.0; // the step that follows the strands
var<private> burstReach: vec3f = vec3f(0.0); // radii and height they stay within
fn burstRead(code: f32, age: f32) -> Burst {
  let bits = u32(max(code, 0.0));
  let shape = f32((bits >> 17u) & 15u);
  let lean = -0.9 + 0.12*f32((bits >> 13u) & 15u);
  // The higher the shape, the taller; the length wavers.
  let size = vec2f(0.55 + 0.035*shape + 0.14*fract(shape*0.618), 0.66 + 0.062*shape);
  return Burst(age, f32(bits & 255u)*(2.0*PI/256.0), 3.0 + 0.08*f32((bits >> 8u) & 31u), vec2f(cos(lean), sin(lean)),
    select(1.0, -1.0, ((bits >> 21u) & 1u) == 1u), shape, size, select(1.0, 3.0, ((bits >> 22u) & 1u) == 1u));
}
fn burstStart(emission: bool) {
  burstOn = burstScene && emission && !rcTrace && u.probe.x < -0.5;
  if (!burstOn) { return; }
  burst = burstRead(-1.0 - u.probe.x, u.probe.y);
  arcState = 0;
  arcLen = 0.0;
  arcSeen = false;
  let ball = burstBall(burst, BURST_LIFE);
  burstReach = vec3f(burst.R - ball, burst.R + ball, 1.9*burst.size.y);
}
// A ball around the rope, wider as it is drawn out.
fn burstBall(b: Burst, age: f32) -> f32 { return 0.30 + 1.45*max(b.size.x, b.size.y) + 0.055*clamp(age, 0.0, BURST_LIFE); }
// Whether a step from radius r, no longer than len, may meet a rope.
fn burstNear(r: f32, y0: f32, y1: f32, len: f32) -> bool {
  return r + len > burstReach.x && r - len < burstReach.y && min(abs(y0), abs(y1)) < burstReach.z;
}
fn burstTurn(phi: f32) -> f32 { return phi - 2.0*PI*floor(phi/(2.0*PI) + 0.5); }
// Along the ground, in the frame of the rope: x from foot to foot, y across.
fn burstGround(b: Burst, xz: vec2f, R: f32, turned: f32) -> vec2f {
  let along = b.R*burstTurn(azimuth(xz) - b.phi - turned);
  let out = R - b.R;
  return vec2f(along*b.lean.x + out*b.lean.y, out*b.lean.x - along*b.lean.y);
}
// Size of the rope: it springs up, then swells slowly.
fn burstSize(b: Burst, age: f32) -> vec2f {
  let up = 1.0 - exp(-age/(1.8*b.rise));
  return b.size*vec2f(0.80 + 0.20*up + 0.008*age, 0.25 + 0.75*up + 0.016*age);
}
// Light over its life: a flash, then embers.
fn burstHeat(b: Burst, age: f32) -> f32 {
  let flash = smoothstep(0.0, 1.4*b.rise, age)*exp(-max(age - 1.4*b.rise, 0.0)/3.5);
  return 0.42 + (0.95/b.rise)*flash - 0.22*smoothstep(8.0, 20.0, age);
}
// The rope at p: density, heat, and how far it is at least.
fn burstAt(b: Burst, p: vec3f, dir: vec3f, R: f32, age: f32, foot: f32) -> vec3f {
  let size = burstSize(b, age);
  let turned = gasOmega(R, 0.5*spinOn())*age;
  let g = burstGround(b, p.xz, R, turned);
  let q = vec2f(g.x/size.x, p.y*b.side/size.y);
  let rho = max(length(q), 1e-3);
  let high = max(q.y/rho, 0.0);
  let wide = mix(0.09, 0.24, high);
  // The shear draws distances together.
  let shear = 1.5*turned;
  let round = 1.0/max(length(p.xz), 0.1);
  let gap = max((rho - BURST_WIDE)*min(size.x, size.y), max(abs(g.y) - 2.0*wide, (0.50 - rho)*min(size.x, size.y)));
  let deck = VOLUME_TOP*cinemaHeightAt(p.xz);
  let low = 0.30*deck - p.y*b.side;
  if (max(gap, low) > 0.0) { return vec3f(0.0, 0.0, max(max(gap*inverseSqrt(1.0 + shear*shear), low), 0.05)); }
  // Around the axis of the rope, wound around itself.
  let ang = atan2(q.y, q.x);
  let axis = vec2f((rho - 0.90)/0.30, g.y/(1.3*wide));
  let wind = 1.5*(ang - 0.5*PI) + b.shape;
  let w = vec2f(axis.x*cos(wind) - axis.y*sin(wind), axis.x*sin(wind) + axis.y*cos(wind));
  let run = b.shape*3.7;
  let n0 = noiseD(vec3f(w*1.1 + run, ang*1.3 + 0.05*age));
  // Ridges of the noise, drawn out along the rope: strands, and finer ones.
  let n1 = noiseD(vec3f(w*2.2 + 0.7*n0.yz + run, ang*1.4 - 0.10*age));
  var strand = vec2f(1.0 - abs(2.0*n1.x - 1.0), 0.6);
  // How fast the ray crosses the strands, packed along the orbit by the shear:
  // the march follows them down to a step, and past it they melt together.
  let outward = dot(dir.xz, p.xz)*round;
  let along = b.R*round*(dot(dir.xz, vec2f(-p.z, p.x))*-round + shear*outward);
  let gx = along*b.lean.x + outward*b.lean.y;
  let gz = outward*b.lean.x - along*b.lean.y;
  let rate = length(vec2f((q.x*gx/size.x + q.y*dir.y*b.side/size.y)/(0.30*rho), gz/(1.3*wide)));
  burstFine = clamp(0.11/max(rate, 1e-3), 0.016, 0.045);
  let blur = burstFine*rate;
  let keep = (1.0 - smoothstep(0.012, 0.045, foot))*(1.0 - smoothstep(0.10, 0.24, blur));
  strand.x = mix(strand.x, 0.74, smoothstep(0.24, 0.60, blur));
  if (keep > 0.01) {
    let n2 = noiseD(vec3f(w*5.0 + 1.1*n0.yz + 0.7*n1.yz, ang*1.8 + 5.0 - 0.16*age));
    strand.y = mix(0.84, 1.0 - abs(2.0*n2.x - 1.0), keep);
  }
  let thread = 0.30*n0.x + 0.36*strand.x*strand.x + 0.34*strand.y*strand.y;
  // It wears through as it ages, from the top, where the gas runs down.
  let worn = smoothstep(6.0, BURST_LIFE, age);
  let bare = 0.30 + 0.22*worn + 0.16*worn*high;
  let edge = 1.0 - smoothstep(0.30, 1.25, length(axis));
  // Light climbs from the feet.
  let lit = smoothstep(0.0, 0.35, age/(1.5*b.rise) + 0.35 - high);
  let body = smoothstep(bare, bare + 0.26, thread + 0.16*edge - 0.12)*edge*lit;
  // The feet sink into the gas of the disk.
  let over = smoothstep(0.30*deck, 0.95*deck, p.y*b.side)*(1.0 - smoothstep(0.80*BURST_LIFE, BURST_LIFE, age));
  let core = smoothstep(0.42, 0.90, thread);
  return vec3f(body*over*(0.35 + 1.1*core), burstHeat(b, age)*(0.22 + 1.6*core), 0.0);
}
// The gas under it glows: at its feet, and in ribbons along the rope.
// Bearing and rate of the orbit come from gasTrack.
var<private> burstSpill: f32 = 0.0; // of its light on the gas around, in glowScene
fn burstGlow(track: Track, R: f32) -> f32 {
  if (glowScene) { burstSpill = 0.0; }
  let b = burst;
  let age = b.age - hitDelay;
  let out = R - b.R;
  if (age <= 0.0 || age > 0.9*BURST_LIFE || abs(out) > 2.0) { return 0.0; }
  let along = b.R*burstTurn(track.turn - b.phi - track.spin*age);
  let g = vec2f(along*b.lean.x + out*b.lean.y, out*b.lean.x - along*b.lean.y);
  if (max(abs(g.x) - b.size.x, abs(g.y)) > 1.5) { return 0.0; }
  let feet = vec2f(abs(g.x) - 0.92*burstSize(b, age).x, g.y);
  let under = g/vec2f(1.1, 0.55);
  let hot = burstHeat(b, age)*smoothstep(0.0, 0.5, age)*(1.0 - smoothstep(0.5*BURST_LIFE, 0.9*BURST_LIFE, age));
  if (glowScene) { burstSpill = 0.8*hot*exp(-dot(g, g)/0.70)*(1.0 - smoothstep(1.1, 1.5, max(abs(g.x) - b.size.x, abs(g.y)))); }
  return hot*(1.1*exp(-dot(feet, feet)/0.050) + 0.35*exp(-dot(under, under)));
}
// Notes the step c(s) = a + s da + s^2 bend through the ball around the rope.
fn arcStep(acc: vec4f, a: vec3f, da: vec3f, bend: vec3f) {
  let b = burst;
  let chord = da + bend;
  let len = length(chord);
  let mid = b.age - segmentStart - 0.5*segmentDuration;
  let turn = b.phi + gasOmega(b.R, 0.5*spinOn())*mid;
  let to = vec3f(b.R*cos(turn), 0.35*b.side, -b.R*sin(turn)) - a;
  let near = dot(to, chord)/max(len*len, 1e-9);
  let miss = to - near*chord;
  let ball = burstBall(b, mid);
  let reach = sqrt(max(ball*ball - dot(miss, miss), 0.0))/max(len, 1e-6);
  let span = clamp(vec2f(near - reach, near + reach), vec2f(0.0), vec2f(1.0));
  if (span.y <= span.x || abs(mid - 0.5*BURST_LIFE) > 0.5*BURST_LIFE + segmentDuration) {
    if (arcState == 1) { arcState = 2; }
    return;
  }
  if (arcState == 0) {
    arcState = 1;
    arcA = vec4f(a + span.x*da + span.x*span.x*bend, segmentStart + span.x*segmentDuration);
    arcDirA = normalize(da + 2.0*span.x*bend);
    // A ray that enters on the side of the rope meets it before any gas still to
    // come; one from the other side crosses the disk first.
    arcLate = arcA.y*b.side < 0.0;
    arcRun = runCount + select(0, 1, runCell > 0);
    arcAcc = acc;
  }
  arcB = vec4f(a + span.y*da + span.y*span.y*bend, segmentStart + span.y*segmentDuration);
  arcDirB = normalize(da + 2.0*span.y*bend);
  arcLen += (span.y - span.x)*len;
  if (span.y < 1.0) { arcState = 2; }
}
// The rope along the arc: its light, and what it lets through.
fn ropeShade(E: f32, Lz: f32, doppler: f32) -> vec4f {
  let b = burst;
  let cam = camWorld();
  // The first sample falls on one of a set of spheres around the camera.
  var s = 0.05*(1.0 - fract(distance(arcA.xyz, cam)/0.05));
  var was = vec4f(0.0);
  var pace = 0.0;
  var out = vec4f(0.0, 0.0, 0.0, 1.0);
  // The light of the gas where the rope stands, brighter towards the hole.
  let tone = BURST_LIGHT*gasTone(vec3f(b.R, 0.0, 0.0), E, Lz, doppler).light;
  for (var i = 0; i < 480; i++) {
    if (s >= arcLen || out.w < 0.02) { break; }
    let x = s/arcLen;
    // Hermite, through both ends along the ray.
    let p = mix(arcA.xyz, arcB.xyz, x*x*(3.0 - 2.0*x)) + arcLen*x*(1.0 - x)*((1.0 - x)*arcDirA - x*arcDirB);
    let far = distance(p, cam);
    let R = diskR(p);
    let age = b.age - mix(arcA.w, arcB.w, x);
    var here = vec4f(0.0);
    var gap = 0.0;
    burstFine = 0.0;
    if (age > 0.0 && R > diskIn()) {
      let rope = burstAt(b, p, normalize(mix(arcDirA, arcDirB, x)), R, age, far*pixAng());
      gap = rope.z;
      if (rope.x > 0.002) {
        here = vec4f(magma(rope.y)*tone*pow(b.R/R, 1.5), BURST_SIGMA*rope.x*smoothstep(0.05, 0.45, far));
      }
    }
    let tau = 0.5*(was.w + here.w)*pace;
    if (tau > 1e-5) {
      let seen = exp(-tau);
      out = vec4f(out.xyz + out.w*(1.0 - seen)*(was.xyz*was.w + here.xyz*here.w)/(was.w + here.w), out.w*seen);
    }
    // Longer steps wove a screen of dots through the strands.
    pace = max(select(0.33*burstFine, clamp(0.8*gap, 0.013, 0.60), gap > 0.0 || burstFine == 0.0), 0.0014*far);
    was = here;
    s += pace;
  }
  arcSeen = out.w < 0.99;
  return out;
}
const BURST_LIGHT = 1.6;
const BURST_SIGMA = 9.0;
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
// Looks for the planet on the way of a ray that starts near it. From inside the
// air it comes first: the rays that its clouds or its waves stop go no further.
// When the hole behind is known, from farther too.
fn planetAhead(pos: vec3f, photon: vec4f, time: f32, doppler: f32) {
  let keeps = planetScene && holding;
  var elapsed = traceElapsed0;
  if (distance(pos, probeCenter(time - elapsed))/u.probe.w >= select(1.0 + PLANET_ATMO, HOLE_NEAR, keeps)) { return; }
  let a = clamp(spinOn(), 0.0, 0.998)*0.5;
  let pt = photon.w;
  let Ln = dot(cross(pos, photon.xyz), probeNormal());
  let r = kerrBLR(pos, a);
  var ray = minoRay(pos, photon.xyz, pt, a);
  var from0 = pos;
  for (var k = 0; k < select(1, 6, keeps); k++) {
    let v = minoVel(ray.q, ray.d, ray.slip, pt, a);
    let speed = max(length(v), 0.15);
    let reach = planetReach(from0, v/speed, elapsed);
    if (reach > 1e5) { break; }
    let h = min(reach, 0.22*r)/speed;
    let st = minoTrial(&ray, from0, pt, a, h);
    segmentStart = elapsed; segmentDuration = st.delay;
    setSegment(from0, st.x, h*v);
    segEase = h*(pt - ray.slip*r/(r*r + a*a*ray.q.y*ray.q.y)) - st.delay;
    planetMeet(vec3f(0.0), 1.0, from0, st.x, pt, Ln, doppler);
    if (planetRay.met) { break; }
    from0 = st.x;
    elapsed += st.delay;
    ray.q = st.q; ray.d = st.d; ray.f = st.f; ray.slip = st.slip;
  }
}
// traceKerrSky with the planet, looked at before the ray goes on, or else once it
// is done. One place does it: no code here is longer than that of the planet, and
// a second copy doubled the time it takes to compile. Where the second look is not
// for this pipeline, it is compiled out: even unused it slowed down the first.
fn traceWorld(pos: vec3f, photon: vec4f, dither0: f32, time: f32, doppler: f32, steps: f32, jets: f32) -> vec3f {
  var col = vec3f(0.0);
  if (planetOn()) { planetAhead(pos, photon, time, doppler); }
  for (var part = 0; part < 2; part++) {
    if (planetRay.met) {
      planetLook = worldLook(planetRay, time);
      planetRay.shaded = part == 0;
    }
    if (part == 1) { break; }
    col = traceKerrSky(pos, photon, dither0, time, doppler, steps, jets, true).color;
    if (!planetScene || !planetRay.met || planetRay.shaded) { break; }
    if (holeGiven || planetBefore) {
      // 0: this ray serves for no other pixel, and the whole size traces it.
      planetRay.met = false;
      rayMet = 0.0;
      break;
    }
  }
  return col;
}
fn traceKerrSky(pos: vec3f, photon: vec4f, dither0: f32, time: f32, doppler: f32, steps: f32, jets: f32, emission: bool) -> TraceResult {
  var col = vec3f(0.0);
  var Tr = 1.0;
  var captured = false;
  let astar = clamp(spinOn(), 0.0, 0.998);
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
  // A pixel may trace several rays (bundles, wormhole legs).
  runCount = 0; runCell = -9; runSum = vec4f(0.0); runAlong = 0.0; volumeLeft = -1.0; volumeReads = 0.0; toneKept = false;
  burstStart(emission);
  let camR = length(pos);
  let thick = select(0.020, clamp(0.0030*camR, 0.018, 0.040), cinemaLook() > 0.5);
  var nHit = 0;
  let among = select(0.0, volumeDepth(), nearGas);
  var escaped = false;
  let stepBudget = min(640.0,max(96.0,steps*2.0));
  // Relative error per step. The steps that the image needs are already
  // finer near the hole: this only holds back the long ones.
  let tolerance = 0.00003*pow(130.0/max(steps,48.0),2.0);
  var nextH = max(0.25, 0.12*camR);
  let carter = kerrCarterQ(x,p,pt,a,E,Lz);
  let volume = volumeOn();
  nearGas = volume;
  marched = select(0.0, 1.0, volume); marchedEnd = marched;
  let spun = Lz - a*E;
  rayK = carter + spun*spun;
  rayTurned = select(-1e30, 1e30, kerrRadialRate(rMin, x, vel0, a) < 0.0);
  winds = select(0.0, smoothstep(-0.22, -0.06, criticalGap(a, E, Lz, carter)), volume);
  var inGas = false;
  var lastFade = 1.0;
  var attempts = 0.0; var accepted = 0.0; var invalid = false;
  var fall = vec3f(0.0); // radius, its rate and the length of the last step
  let inner = gasIn(diskIn());
  // Once inward, rho <= sqrt(r^2+a^2). Leave 6% clearance from the
  // projected disk edge for the curved Cinema hit (overshoot <= h|dx|/4).
  let cutoff2 = 0.94*0.94*(inner*inner + a*a) - a*a;
  // A body that orbits outside r = 4, where the test starts, cannot meet a
  // ray that only falls from there.
  let clearInside = !probeOn() || (!wormOn() && u.probe.y - u.probe.w > 4.2);
  let canStopInsideDisk = emission && clearInside && jets < 0.5;
  let rStop = max(sqrt(max(cutoff2, 0.0)), rp + 0.008);
  var ray = minoRay(x, p, pt, a);
  // Nothing is left to meet on the way to the sky.
  let alone = jets < 0.5 && !probeOn();
  if (!emission && kerrDoomed(rMin, x, vel0, a, E, Lz, carter, rp)) { captured = true; }
  // Nothing passes the ground, nor the thick of the clouds (traceWorld).
  if (planetRay.met && (planetRay.hit || dot(planetLook.through, SKY_LUMA) < 0.004)) { Tr = 0.0; }
  let keeps = planetScene && holding;
  if (planetScene && (holeGiven || (keeps && Tr > 0.0 && holeKnown.w < HOLE_UNKNOWN))) {
    // fsHoldHalf and fsHoldKnown have set the direction of its sky.
    let sky = Tr > 0.0 && holeKnown.w < HOLE_END;
    rayMet = select(select(0.0, 1.0, Tr <= 0.0 || holeKnown.w == HOLE_END), 2.0, sky);
    gSkyW = select(0.0, holeKnown.w*u.rot0_sky.w, sky);
    return TraceResult(select(vec3f(0.0), holeKnown.rgb, Tr > 0.0), x, p, vec4f(0.0));
  }
  var dxp = minoVel(ray.q, ray.d, ray.slip, pt, a);
  for (var i = 0; i < 640; i++) {
    if (captured || Tr < 0.012) { break; }
    if (f32(i) >= stepBudget) { break; }
    attempts = f32(i+1);
    let r = 1.0/ray.q.w;
    if (r < rp + 0.008) { captured = true; break; }
    rMin = min(rMin, r);
    let rho2 = r*r + a*a*ray.q.y*ray.q.y;
    if (r > 80.0 && dot(x,dxp) > 0.0) { escaped = true; break; }
    let speed = max(length(dxp), 0.15);
    // Outbound past the disk nothing is sampled any more: the error alone
    // sets the step.
    let leaving = r > DISK_OUT + 1.5 && dot(x,dxp) > 0.0 && jets < 0.5;
    var h = select(0.30, 0.60, leaving)*r/speed;
    // In Mino time infinity is near: a step or two lead past r = 80.
    if (leaving && alone) {
      h = max(h, rho2*min((ray.q.w - 1.0/90.0)/max(-ray.d.w, 1e-6), 0.3*inverseSqrt(ray.J + ray.K + ray.e2 + 1e-6)));
    }
    h = min(h, nextH);
    if (r < 4.0) { h = min(h,0.15*r/speed); }
    // Horizon distance is radial; azimuthal winding must not shrink this bound.
    let dr = -ray.d.w*r*r/rho2;
    // The ray turned back within the last step: the ring painted from rMin
    // showed which radii the steps happened to end at.
    if (dr > 0.0 && fall.y < 0.0) { rMin = min(rMin, fall.x - 0.5*fall.z*fall.y*fall.y/(dr - fall.y)); }
    if (i > 0 && dr*fall.y < 0.0) { rayTurned = sign(rayTurned)*elapsed; }
    fall = vec3f(r, dr, 0.0);
    if (dr < 0.0) { h = min(h,0.45*max(r-rp,0.004)/max(-dr,0.15)); }
    // The slab is sampled where it is crossed; the volume follows any step.
    if (emission && x.y*dxp.y < 0.0 && !(marched == 1.0 && distance(x, pos) < VOLUME_NEAR)) {
      let hCross = abs(x.y) / max(abs(dxp.y), 1e-5);
      if (hCross < h*1.25) { h = min(h,max(hCross*1.02,0.00001)); }
    }
    if (h < 1e-7) { invalid = true; break; }
    // The planet is met once: past it the ray goes on as if there were none.
    let seek = planetOn() && !planetRay.met;
    if (seek) { h = min(h, planetReach(x, dxp/speed, elapsed)/speed); }
    let st = minoTrial(&ray, x, pt, a, h);
    let error = st.error/tolerance;
    if (!(error < 1e30) || !all(abs(st.x)<vec3f(1e30))) { invalid = true; break; }
    nextH = h*clamp(0.85*pow(max(error,1e-6),-0.25),0.2,2.5);
    if (error > 1.0) { continue; }
    fall.z = h;
    segmentStart = elapsed; segmentDuration = st.delay; elapsed += st.delay;
    if (seek) {
      setSegment(x, st.x, h*dxp);
      segEase = h*(pt - ray.slip*r/rho2) - st.delay;
    }
    accepted += 1.0;
    let after = minoVel(st.q, st.d, st.slip, pt, a);
    let crossed = (x.y > 0.0 && st.x.y <= 0.0) || (x.y < 0.0 && st.x.y >= 0.0);
    var fade = 1.0;
    if (cinemaLook() > 0.5) {
      // Among the gas the later images burn as they do on film.
      fade = select(select(mix(0.13, 0.75, among), mix(0.28, 0.98, among), nHit == 1), 1.0, nHit == 0);
    }
    if (emission) {
      // A body in this step hides the disk behind it: clip the step curve.
      // The parabola with the mean bend: one that leaves along dxp drifts
      // through the gas on long steps, and thins it.
      let da = (st.x - x)/h - 0.5*(after - dxp);
      var end = st.x;
      var hDisk = h;
      let full = segmentDuration;
      if (seek || (probeOn() && !planetOn())) {
        let front = probeEntry(x, st.x);
        if (front < 1.0) {
          end = x + front*(h*da) + (front*front)*(st.x - x - h*da);
          hDisk = h*front;
          segmentDuration *= front;
        }
      }
      marchedEnd = marchShare(end);
      var acc = vec4f(col, Tr);
      // The ropes on the side the ray comes from, the disk, then the others.
      let ropes = burstScene && burstOn && arcState < 2 && (arcState == 1 || burstNear(r, x.y, end.y, 1.2*h*speed));
      if (ropes) { arcStep(acc, x, hDisk*da, end - x - hDisk*da); }
      acc = hitKerrDisk(acc.xyz, acc.w, x, end, da, hDisk, E, Lz, time, doppler, fade, thick);
      if (ropes && arcLate) {
        arcAcc = acc;
        arcRun = runCount + select(0, 1, runCell > 0);
        arcLate = end.y*burst.side < 0.0;
      }
      // The body hides what follows: read the gas in front of it first.
      if (hDisk < h) { acc = slabFlush(acc, fade); }
      lastFade = fade;
      segmentDuration = full;
      col = acc.xyz; Tr = acc.w;
    }
    if (emission && cinemaLook() > 0.5 && jets > 0.5 && r > rp+0.08) {
      let rho = length(st.x.xz);
      let spine = exp(-rho*rho / max(0.05 + 0.014*abs(st.x.y), 0.02));
      let along = smoothstep(0.50, 1.9, abs(st.x.y)) * exp(-0.065*abs(st.x.y));
      col += Tr * vec3f(0.38, 0.68, 1.08) * spine * along * 2.4 * h;
    }
    if (emission && (seek || (probeOn() && !planetOn()))) {
      let pr = probeHit(col, Tr, x, st.x, E, Ln, time, doppler);
      col = pr.xyz; Tr = pr.w;
    }
    // The next image is dimmed, once the ray is out of the gas: a change
    // inside it would show as an arc across the disk.
    inGas = inGas || crossed;
    marched = marchedEnd;
    if (inGas && abs(st.x.y) > select(3.0, VOLUME_TOP, volume)*cinemaHeightAt(st.x.xz)) {
inGas = false; nHit = nHit + 1; }
    x = st.x;
    ray.q = st.q; ray.d = st.d; ray.f = st.f; ray.slip = st.slip;
    dxp = after;
    if (Tr < 0.012) { break; }
    if (canStopInsideDisk && r < 4.0 &&
        capturedBeforeEmission(&ray,E,a,rp,Lz,cutoff2,rStop,plungeRace && fract(0.03125*accepted) == 0.0)) {
      captured = true; break;
    }
  }
  if (runSum.w > 0.0) {
    let acc = slabFlush(vec4f(col, Tr), lastFade);
    col = acc.xyz; Tr = acc.w;
  }
  if (runCount > 0 || (burstScene && burstOn && arcState > 0)) {
    if (rcTrace) {
      rcRuns(E, Lz, doppler);
    } else {
      let acc = slabShade(vec4f(col, Tr), E, Lz, time, doppler);
      col = acc.xyz; Tr = acc.w;
    }
  }
  // Finish the last accepted step even when the attempt budget just ran out.
  // Freeze physical termination before applying any artistic attenuation.
  let absorbed = Tr < 0.012;
  let last = dxp;
  if (accepted > 0.0) {
    p = minoMomentum(&ray, last, a);
    // Near the horizon p is huge along n: x must not have drifted from it.
    x = ray.q.xyz/ray.q.w + a*minoSide(ray.q.xyz);
  }
  let vel = normalize(last);
  let finalR = 1.0/ray.q.w;
  rMin = min(rMin, finalR);
  if (!invalid && !captured && !escaped && !absorbed) {
    if (finalR < rp + 0.008) { captured = true; }
    else if (finalR > 80.0 && dot(x,vel) > 0.0) { escaped = true; }
  }
  // A ray that leaves outwards from near the hole never came closer to it.
  if (rayTurned < -1e29) { rMin = max(rMin, 4.0); }
  // Images past the second are thinner than two pixels: trace them all.
  rayMet = select(0.0, select(2.0, 1.0, captured || absorbed), !invalid && nHit < 3);
  // From afar its strands are as thin as pixels.
  if (burstScene && arcSeen && !nearGas) { rayMet = 0.0; }
  let diskT = Tr;
  rayThrough = Tr;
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
    let ring = paintPhotonRing(pr * 1.12 * limbT, diskT);
    col += mix(ring, ring.r*vec3f(1.7, 1.5, 1.15), among);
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
fn tableApplyHit(col: vec3f, T: f32, pHit: vec3f, E: f32, Lz: f32, time: f32, doppler: f32, dir: vec3f) -> vec4f {
  let kTau = 0.040/max(abs(normalize(dir).y), 1e-4)/0.030;
  if (rcTrace) {
    rcRecord(pHit, vec3f(-1e30), vec3f(1e30), E, Lz, doppler, kTau, 1.0);
    return vec4f(col, T);
  }
  let d = diskAt(pHit, E, Lz, time-hitDelay, doppler);
  if (d.w < 0.0002) { return vec4f(col, T); }
  let tau = d.w * mix(0.55, 1.15, clamp(d.w, 0.0, 1.0)) * kTau;
  return vec4f(col + T * d.xyz * (1.0 - exp(-tau)), T * exp(-tau));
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
            let acc = tableApplyHit(col, T, (er * cos(phiOut) + ep * sin(phiOut)) / max(ui0.x, 1e-8), E, Lz, time, doppler, tableHitDir(er, ep, phiOut, ui0.x, wHit));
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
          let acc = tableApplyHit(col, T, (er * cos(phiOut) + ep * sin(phiOut)) / max(ui1.x, 1e-8), E, Lz, time, doppler, tableHitDir(er, ep, phiOut, ui1.x, wHit));
          col = acc.xyz; T = acc.w;
        }
      }
    }
  }
  rayThrough = T;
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
  if (tableOn() > 0.5 && !(emission && probeOn()) && (!emission || !schEquatorial(er, ep))) {
    return tableSchwarzschildSky(pos, photon, er, ep, s, L, time, doppler, emission);
  }
  let initialOrbitEnergy=dot(s,s)-s.x*s.x*s.x;
  var elapsed = traceElapsed0;
  var phi=0.0; var nextH=0.058; var rMin=length(pos); var Tr=1.0;
  var status=0.0; var attempts=0.0; var accepted=0.0;
  let budget=min(640.0,max(96.0,steps*2.0));
  let tolerance=2e-7*pow(130.0/max(steps,48.0),2.0);
  var col=vec3f(0.0); var point=pos;
  for (var i=0; i<640; i++) {
    if (f32(i)>=budget) { break; }
    attempts=f32(i+1);
    if (s.x >= 1.0/1.008) { status=1.0; break; }
    if (s.x <= 1.0/80.0 && s.y < 0.0) { status=2.0; break; }
    var h=min(nextH,0.16);
    if (emission && s.x>1.0/10.0 && abs(point.y)*s.x<0.20) { h=min(h,0.032); }
    if (emission && planetOn()) {
      let along=normalize((ep*cos(phi)-er*sin(phi))*s.x-(er*cos(phi)+ep*sin(phi))*s.y);
      h=min(h,planetReach(point,along,elapsed)*s.x*s.x/length(s));
    }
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
    let s0=s; let phi0=phi;
    phi+=h; s=trial.xy; accepted+=1.0;
    rMin=min(rMin,1.0/max(s.x,1e-8));
    let nextPoint=(er*cos(phi)+ep*sin(phi))/max(s.x,1e-8);
    if (emission && planetOn()) {
      let rh=er*cos(phi0)+ep*sin(phi0); let ph=-er*sin(phi0)+ep*cos(phi0);
      setSegment(point, nextPoint, (ph*s0.x-rh*s0.y)*(h/max(s0.x*s0.x,1e-8)));
    }
    if (emission) {
      // A body in this step hides the disk behind it.
      var end=nextPoint;
      let full=segmentDuration;
      var front=1.0;
      if (probeOn()) { front=probeEntry(point,nextPoint); }
      if (front<1.0) { end=mix(point,nextPoint,front); segmentDuration*=front; }
      let acc=hitPlane(col,Tr,point,end,E,Lz,time,doppler,0.020);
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
    var g = clamp(src.z/wSum, 0.02, 2.15);
    var kTau = rcPath[L];
    var e = src.x/wSum;
    let point = rcPoint[L];
    if (rcSign > 0.0 && L % 2 == 1 && rcPath[L-1] > 0.0) {
      // A back layer keeps the shift of its front layer.
      g = clamp(rcSrc[L-1].z/max(rcSrc[L-1].y, 1e-30), 0.18, 2.15);
    }
    kTau = clamp(select(0.0, kTau, kTau == kTau), 0.0, 65000.0);
    e = clamp(select(0.0, e, e == e), 0.0, 2.55);
    layers[L] = pack2x16float(vec2f(g, rcSign*kTau));
    points[L] = packTimedPosition(point.xy, point.z);
    emit[L] = e;
  }
  // The fourth bytes hold log2(rayAlong)/8 of the first and last three layers.
  let along = vec2f(rcAlong[0].x/max(rcAlong[0].y, 1e-30), rcAlong[1].x/max(rcAlong[1].y, 1e-30))/8.0;
  let emitFront = vec4f(emit[0], emit[2], emit[4], clamp(along.x, 0.0, 1.0)*2.55);
  let emitBack = vec4f(emit[1], emit[3], emit[5], clamp(along.y, 0.0, 1.0)*2.55);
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
  if (!schwarzschildOnly && u.flags.x > 0.5) { seam = dpdxFine(select(0.0, 1.0, gUvX >= 0.5)); }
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

// What the ray met, for the alpha channel (fsFill): 0 for light that needs its
// own ray in every pixel, 1 for an opaque end, 2 for the sky; 16 for the planet
// alone, 32 more for what shows through its air.
var<private> rayMet: f32 = 0.0;

fn sceneLight(inp: FSIn) -> vec3f {
  gUvX = inp.uv.x;
  let res = u.res_time_steps.xy;
  let time = u.res_time_steps.z;
  let steps = u.res_time_steps.w;
  let camPos = u.camPos_focal.xyz;
  let focal = u.camPos_focal.w;
  let skyGain = u.rot0_sky.w;
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  let lensing = select(u.rot1_physx.w, 1.0, kerrCinemaSingle);
  let doppler = u.rot2_physy.w;
  let jitter = select(u.jitter_pad.xy, vec2f(0.0), skyApart && holdStill);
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
  var vel = kerrVel(pos,photon.xyz,photon.w,0.5*spinOn());
  var E = photon.w;
  var Lz = -cross(pos,photon.xyz).y;

  // Interleaved gradient noise, drawn anew for each jittered or timed frame.
  let dither0 = fract(52.9829189*fract(dot(inp.uv*res, vec2f(0.06711056, 0.00583715)))
    + dot(jitter*res, vec2f(3.7548777, 2.5698403)) + time*7.0);
  gDither = dither0;
  let bundled = !kerrCinemaSingle && !schwarzschildOnly && u.flags.y > 0.5 && lensing >= 0.5 && !wormChart();

  // A ray that leaves the wormhole's far mouth carries on in a new pass.
  var scale = 1.0;
  for (var leg = 0; leg < 3; leg++) {
    if (home || (skyApart && holeSkip)) { break; }
    if (planetScene && shown(holeKnown.w)) {
      col = holeKnown.rgb;
      rayMet = 16.0;
      break;
    }
    var c = vec3f(0.0);
    if (lensing < 0.5) {
      var Tr = 1.0;
      if (abs(vel.y) > 1e-6) {
        let tHit = -pos.y / vel.y;
        // A body nearer than the disk hides it.
        segmentStart = traceElapsed0; segmentDuration = 120.0;
        var front = 1e30;
        if (planetOn()) { setSegment(pos, pos + normalize(vel)*120.0, normalize(vel)*120.0); }
        if (probeOn()) { front = probeEntry(pos, pos + normalize(vel)*120.0)*120.0; }
        if (tHit > 0.0 && tHit*length(vel) < front) {
          let hit = pos + vel*tHit;
          segmentDuration = distance(pos, hit);
          let acc = hitPlane(c, Tr, pos, hit - vec3f(0.0, sign(pos.y)*1e-4, 0.0), E, Lz, time, doppler, 0.0);
          c = acc.xyz; Tr = acc.w;
        }
      }
      // Straight rays: coordinate delay is the distance travelled.
      segmentStart = traceElapsed0; segmentDuration = 120.0;
      if (planetOn()) { setSegment(pos, pos + normalize(vel)*120.0, normalize(vel)*120.0); }
      let pr = probeHit(c, Tr, pos, pos + normalize(vel)*120.0, E, dot(cross(pos, photon.xyz), probeNormal()), time, doppler);
      c = pr.xyz; Tr = pr.w;
      if (Tr>0.008) { c+=background(normalize(vel),skyGain,length(pos),Tr,E); }
    } else if (kerrOn() > 0.5) {
      if (!bundled) {
        c = traceWorld(pos, photon, dither0, time, doppler, steps, jets);
      }
    } else {
      c = traceSchwarzschildSky(pos,photon,time,doppler,steps,true).color;
    }
    if (planetOn()) { c = planetApply(c, time); }
    col += scale*c;
    if (!wormNext || leg == 2) { break; }
    wormNext = false;
    scale *= wormT;
    pos = wormX;
    photon = wormK*launchAlong(wormD, pos);
    vel = kerrVel(pos,photon.xyz,photon.w,0.5*spinOn());
    E = photon.w;
    Lz = -cross(pos,photon.xyz).y;
    traceElapsed0 = wormTime;
    gSkyW = 0.0;
  }
  gSkyW *= scale;
  wormNext = false;
  traceElapsed0 = 0.0;
  if (skyApart) { return min(col, vec3f(65504.0)); }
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
          var c = traceWorld(start, pk, fract(dither0 + f32(k)*0.37), time, doppler, steps, jets);
          if (planetOn()) { c = planetApply(c, time); }
          acc += subScale*c;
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
  return min(col, vec3f(65504.0));
}
@fragment fn fs(inp: FSIn) -> @location(0) vec4f {
  let light = sceneLight(inp);
  return vec4f(light, rayMet);
}

// Around the critical curve, where rays wind for ever, the images of the disk
// pile up, each some 23 times thinner than the last. One ray per pixel breaks
// the first that is thinner than a pixel into dots. Along the curve the light
// changes slowly: fsRingTrace unrolls it into a small texture, a column for
// each direction around the hole, a row for each distance to the curve, and
// fsRing lays it over the scene. The images are evenly spaced in the logarithm
// of the distance, and so are the rows: RING_NEAR pixels from the curve, then
// ever closer by the ratio exp(-RING_LOG), and evenly spaced further out.
@group(1) @binding(6) var ringTexture: texture_2d<f32>;
const RING_LOG = 0.4;
const RING_NEAR = 1.25;
const RING_STEP = 0.5;
const RING_FIRST = -6; // stands for all that is closer to the curve
const RING_LAST = 13;
// Pixels drawn outside the curve. Further from a hole small in the picture stands
// the disk itself, which the rows, all along the curve, would smear.
fn ringReach() -> f32 { return clamp(0.093/(length(u.camPos_focal.xyz)*pixAng()), 4.0, 7.0); }
// The row before them holds the light in front of the shadow, and what comes
// through there.
const RING_ROWS = RING_LAST - RING_FIRST + 2;
fn ringRow(k: i32) -> vec2f {
  let far = select(RING_NEAR + f32(k)*RING_STEP, RING_NEAR*exp(f32(k)*RING_LOG), k < 0);
  return vec2f(far, select(RING_STEP, far*select(RING_LOG, exp(0.5*RING_LOG), k == RING_FIRST), k < 0));
}
// Directions in use: a small picture shows fewer.
fn ringColumns() -> i32 { return clamp(64*((i32(u.res_time_steps.y)*512 + 46079)/46080), 128, 512); }
struct Launch { pos: vec3f, photon: vec4f, dir: vec3f }
fn launchAt(uv: vec2f) -> Launch {
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  let pos = u.camPos_focal.xyz;
  let photon = launchPhoton(normalize(vec3f(uv, -u.camPos_focal.w)), camRot, pos, u.beta_pad.xyz);
  return Launch(pos, photon, kerrVel(pos, photon.xyz, photon.w, 0.5*spinOn()));
}
fn curveGap(uv: vec2f) -> f32 {
  let start = launchAt(uv);
  let a = 0.5*spinOn();
  let E = start.photon.w;
  let Lz = -cross(start.pos, start.photon.xyz).y;
  return criticalGap(a, E, Lz, kerrCarterQ(start.pos, start.photon.xyz, E, a, E, Lz));
}
// Distance of a pixel to the curve in pixels, positive outside the shadow, and
// the step of one pixel outwards.
fn ringSpot(uv: vec2f) -> vec3f {
  let px = 2.0/u.res_time_steps.y;
  let gap = curveGap(uv);
  let slope = vec2f(curveGap(uv + vec2f(px, 0.0)), curveGap(uv + vec2f(0.0, px))) - gap;
  let steep = max(length(slope), 1e-9);
  return vec3f(-gap/steep, -slope/steep*px);
}
// The direction of a pixel for an observer at rest beside the camera, on
// (away from the hole, south, along the spin), and back.
fn ringAxes() -> mat3x3f {
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  return transpose(staticTetrad(u.camPos_focal.xyz))*camRot;
}
fn boosted(n: vec3f, beta: vec3f) -> vec3f {
  let gamma = inverseSqrt(1.0-clamp(dot(beta,beta),0.0,0.999));
  return normalize(n + beta*(gamma*gamma/(gamma+1.0)*dot(beta,n)-gamma));
}
fn ringAngle(uv: vec2f) -> f32 {
  let n = boosted(ringAxes()*normalize(vec3f(uv, -u.camPos_focal.w)), u.beta_pad.xyz);
  return atan2(n.y, n.z);
}
fn ringPixel(angle: f32, off: f32) -> vec3f {
  let n = vec3f(-cos(off), sin(off)*sin(angle), sin(off)*cos(angle));
  let c = transpose(ringAxes())*boosted(n, -u.beta_pad.xyz);
  return vec3f(c.xy*(u.camPos_focal.w/max(-c.z, 1e-4)), -c.z);
}
fn ringSeen() -> bool { return length(u.camPos_focal.xyz) > 2.8; }
@fragment fn fsRingTrace(inp: FSIn) -> @location(0) vec4f {
  gUvX = 0.0;
  if (!ringSeen()) { return vec4f(0.0); }
  let angle = 2.0*PI*(inp.uv.x - 0.5);
  // Between the hole and the horizontal there is one crossing of the curve.
  var span = vec2f(0.0, 0.5*PI);
  let a = 0.5*spinOn();
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  let pos = u.camPos_focal.xyz;
  for (var i = 0; i < 12; i++) {
    let mid = 0.5*(span.x + span.y);
    let n = vec3f(-cos(mid), sin(mid)*sin(angle), sin(mid)*cos(angle));
    let k = launchPhoton(transpose(ringAxes())*boosted(n, -u.beta_pad.xyz), camRot, pos, u.beta_pad.xyz);
    let Lz = -cross(pos, k.xyz).y;
    if (criticalGap(a, k.w, Lz, kerrCarterQ(pos, k.xyz, k.w, a, k.w, Lz)) > 0.0) { span.x = mid; } else { span.y = mid; }
  }
  let here = ringPixel(angle, 0.5*(span.x + span.y));
  // Beside the picture or behind it: no pixel will read this column.
  let wide = u.res_time_steps.x/u.res_time_steps.y;
  if (here.z < 0.05 || abs(here.x) > wide + 0.05 || abs(here.y) > 1.05) { return vec4f(0.0); }
  var uv = here.xy;
  var spot = ringSpot(uv);
  for (var i = 0; i < 2; i++) { uv -= spot.x*spot.yz; spot = ringSpot(uv); }
  let k = i32(inp.uv.y*f32(RING_ROWS)) - 1 + RING_FIRST;
  let far = select(ringRow(k).x, -0.5, k < RING_FIRST);
  ringShare = select(min(RING_LOG, RING_STEP/far), 0.0, far < 0.0);
  let start = launchAt(uv + (far - spot.x)*spot.yz);
  let time = u.res_time_steps.z;
  let steps = u.res_time_steps.w;
  var light = vec3f(0.0);
  if (kerrOn() > 0.5) {
    let jets = select(u.beta_pad.w, 0.0, kerrCinemaSingle);
    light = traceWorld(start.pos, start.photon, 0.5, time, u.rot2_physy.w, steps, jets);
  } else {
    light = traceSchwarzschildSky(start.pos, start.photon, time, u.rot2_physy.w, steps, true).color;
  }
  if (planetOn()) { light = planetApply(light, time); }
  return vec4f(min(light, vec3f(65504.0)), select(1.0, rayThrough, far < 0.0));
}
@fragment fn fsRing(inp: FSIn) -> @location(0) vec4f {
  gUvX = inp.uv.x;
  if (!ringSeen()) { return vec4f(0.0); }
  var uv = (vec2f(inp.uv.x, 1.0-inp.uv.y)*2.0-1.0) + u.jitter_pad.xy;
  uv.x *= u.res_time_steps.x/u.res_time_steps.y;
  let start = launchAt(uv);
  if (dot(start.pos, start.dir) >= 0.0) { return vec4f(0.0); }
  // One pixel changes the gap by one or two of these: most stop here.
  if (abs(curveGap(uv)) > 30.0*length(start.pos)*pixAng()) { return vec4f(0.0); }
  let spot = ringSpot(uv);
  let at = spot.x;
  let reach = ringReach();
  if (!(at > -1.0 && at < reach)) { return vec4f(0.0); }
  let wide = ringColumns();
  let x = (ringAngle(uv - at*spot.yz)/(2.0*PI) + 0.5)*f32(wide) - 0.5;
  let left = (i32(floor(x)) + wide) % wide;
  let right = (left + 1) % wide;
  // A tent one pixel wide on each side weighs the light around the pixel.
  var light = vec4f(0.0);
  var total = 0.0;
  for (var k = RING_FIRST; k <= RING_LAST; k++) {
    let row = ringRow(k);
    let w = max(1.0 - abs(row.x - at), 0.0)*row.y;
    if (w <= 0.0) { continue; }
    let y = k - RING_FIRST + 1;
    light += w*mix(textureLoad(ringTexture, vec2i(left, y), 0), textureLoad(ringTexture, vec2i(right, y), 0), fract(x));
    total += w;
  }
  light /= max(total, 1e-6);
  // When the pixel stands in the shadow, the scene already holds the part of
  // the light that comes from there.
  let depth = 1.0 - min(abs(at), 1.0);
  let shadow = select(0.5*depth*depth, 1.0 - 0.5*depth*depth, at < 0.0);
  let front = mix(textureLoad(ringTexture, vec2i(left, 0), 0), textureLoad(ringTexture, vec2i(right, 0), 0), fract(x));
  if (at >= 0.0) { light = vec4f(mix(light.rgb, front.rgb, shadow), light.a); }
  // Behind thick gas there is no edge to see: the unrolled light, coarser than
  // the gas, would draw a line over it. An untraced column has no alpha.
  let over = smoothstep(0.05, 0.35, front.a)*smoothstep(0.0, 0.5, total)*(1.0 - smoothstep(reach - 1.5, reach, at))*select(1.0, 1.0 - shadow, at < 0.0);
  return light*over;
}

// Among the gas and by the planet most of the picture is smooth: it is traced
// at half the size first (fsHalf). Then fsFill, a small shader, draws every
// pixel whose nine nearest rays met the same things and agree, stars included,
// and closes it in the depth buffer. fs traces what is left: edges, thin
// images of the disk, the sky where it is folded.
// Its rays read the gas as finely as those of fs, though they stand two pixels
// apart: a blurred gas agreed over strands that fs draws, and left dull bricks
// among them.
struct HalfOut { @location(0) light: vec4f, @location(1) sky: vec4u }
fn octahedral(d: vec3f) -> vec2f {
  let n = d.xz/(abs(d.x) + abs(d.y) + abs(d.z));
  let away = select(vec2f(-1.0), vec2f(1.0), n >= vec2f(0.0));
  return select((1.0 - abs(n.yx))*away, n, d.y >= 0.0);
}
fn fromOctahedral(e: vec2f) -> vec3f {
  let y = 1.0 - abs(e.x) - abs(e.y);
  let away = select(vec2f(-1.0), vec2f(1.0), e >= vec2f(0.0));
  let n = select((1.0 - abs(e.yx))*away, e, y >= 0.0);
  return normalize(vec3f(n.x, y, n.y));
}
@fragment fn fsHalf(inp: FSIn) -> HalfOut {
  let light = sceneLight(inp);
  // A sky this faint is as good as hidden.
  if (gSkyW < 0.02*u.rot0_sky.w && (rayMet == 2.0 || rayMet == 34.0)) { rayMet -= 1.0; }
  return HalfOut(vec4f(light, rayMet), vec4u(bitcast<vec2u>(octahedral(gSkyDir)),
    pack2x16float(vec2f(gSkyW, gSkyShift)), pack2x16float(vec2f(gSkyLod, gSkyBlur))));
}
// Largest spread of the tone among the nine, for the gas and for the planet.
const SPREAD_GAS = 0.15;
const SPREAD_PLANET = 0.100;
// Among the waves, whose foam is all edges: finer would trace most of it twice.
const SPREAD_SEA = 0.070;
// Ice is creased all over, but softly.
const SPREAD_ICE = 0.180;
// The crests of the dunes are sharp, and so faint that they would break into steps.
const SPREAD_SAND = 0.045;
// Largest change of the lens over a step, against the step.
const SPREAD_LENS = 0.70;
// Behind gas that lets less than this through, the sky may go: where it does
// tells nothing from rays that gas stops, and a line of pixels ran along it.
// Nor where a cloud becomes opaque: its contours took a quarter of the time of
// a view over the sea.
const SKY_FAINT = 0.06;
const SPREAD_FAINT = 0.03;
fn fillTone(c: vec3f) -> f32 {
  let l = dot(c, SKY_LUMA);
  return l/(1.2 + l);
}
var<private> filled: vec3f = vec3f(0.0); // the light of fsFill without its stars
@fragment fn fsFill(inp: FSIn, @builtin(position) pos: vec4f) -> @location(0) vec4f { return fillFrom(inp, pos); }
fn fillFrom(inp: FSIn, pos: vec4f) -> vec4f {
  let size = vec2i(textureDimensions(halfLight));
  // One answer for each quad of pixels: the stars need its four rays together.
  let at = vec2i(pos.xy)/2;
  let met = textureLoad(halfLight, clamp(at, vec2i(0), size - 1), 0).w;
  if (met < 0.5) { discard; }
  // The parabolas through the three nearest rays, along x and along y, clamped
  // to the four surrounding rays so thin strands stay crisp without ringing.
  let t = clamp(inp.uv*vec2f(size) - vec2f(at) - 0.5, vec2f(-0.5), vec2f(0.5));
  let across = array<vec2f, 3>(0.5*t*(t - 1.0), 1.0 - t*t, 0.5*t*(t + 1.0));
  let near = select(vec2i(-1), vec2i(1), t > vec2f(0.0));
  var low = 1e9;
  var high = -1e9;
  var loRGB = vec3f(1e9);
  var hiRGB = vec3f(-1e9);
  var tones = array<f32, 9>();
  var mixed = false; // rays that reach the sky next to rays that do not
  var light = vec3f(0.0);
  for (var k = 0; k < 9; k++) {
    let step = vec2i(k%3 - 1, k/3 - 1);
    let c = textureLoad(halfLight, clamp(at + step, vec2i(0), size - 1), 0);
    if (c.w != met) {
      // The gas alone, or what hides the hole next to the air it shows through.
      let pair = vec2f(min(c.w, met), max(c.w, met));
      if (select(any(pair != vec2f(1.0, 2.0)), pair.x < 15.5, planetOn())) { discard; }
      mixed = true;
    }
    let v = fillTone(c.rgb);
    tones[k] = v;
    low = min(low, v);
    high = max(high, v);
    light += c.rgb*(across[k%3].x*across[k/3].y);
    if (all((step == vec2i(0)) | (step == near))) {
      loRGB = min(loRGB, c.rgb);
      hiRGB = max(hiRGB, c.rgb);
    }
  }
  light = clamp(light, loRGB, hiRGB);
  if (!(met > 15.5 && met < 31.5)) {
    // The cubic through the four nearest along x and along y.
    let f = abs(t);
    let wide = array<vec2f, 4>(-f*(f - 1.0)*(f - 2.0)/6.0, (f + 1.0)*(f - 1.0)*(f - 2.0)*0.5, -(f + 1.0)*f*(f - 2.0)*0.5, (f + 1.0)*f*(f - 1.0)/6.0);
    var sum = vec3f(0.0);
    var same = true;
    for (var k = 0; k < 16; k++) {
      let i = vec2i(k%4, k/4);
      let c = textureLoad(halfLight, clamp(at + near*(i - 1), vec2i(0), size - 1), 0);
      same = same && c.w == met;
      sum += c.rgb*(wide[i.x].x*wide[i.y].y);
    }
    if (same) { light = clamp(sum, loRGB, hiRGB); }
  }
  // What shows through the air is judged as it would be without it.
  let byPlanet = met > 15.5 && met < 31.5;
  let sea = planetOn() && distance(u.camPos_focal.xyz, probeCenter(u.res_time_steps.z)) < 1.012*u.probe.w;
  let ground = select(select(select(SPREAD_PLANET, SPREAD_SEA, sea), SPREAD_ICE, iceOn()), SPREAD_SAND, sandOn());
  // An eruption brings the far view here too: its sheet is finer than the gas.
  let gas = select(0.3*SPREAD_GAS, SPREAD_GAS, volumeOn());
  let limit = (1.0 + 1.5*thrift())*select(gas, ground, byPlanet);
  if (!(high - low <= select(3.0*limit, limit, byPlanet))) { discard; }
  if (!byPlanet) {
    let curve = max(abs(tones[3] + tones[5] - 2.0*tones[4]), abs(tones[1] + tones[7] - 2.0*tones[4]));
    let curveLimit = (1.0 + 1.5*thrift())*select(0.65*gas, 0.52*gas, planetOn());
    if (!(curve <= curveLimit)) { discard; }
  }
  gSkyW = 0.0;
  if (mixed || met == 2.0 || met == 34.0) {
    var d = array<vec3f, 9>();
    var dir = vec3f(0.0);
    var look = vec4f(0.0);
    var seen = vec2f(1e9, 0.0);
    for (var k = 0; k < 9; k++) {
      let q = textureLoad(halfSky, clamp(at + vec2i(k%3 - 1, k/3 - 1), vec2i(0), size - 1), 0);
      let w = across[k%3].x*across[k/3].y;
      let v = vec4f(unpack2x16float(q.z), unpack2x16float(q.w));
      d[k] = fromOctahedral(bitcast<vec2f>(q.xy));
      dir += d[k]*w;
      look += v*w;
      seen = vec2f(min(seen.x, v.x), max(seen.y, v.x));
    }
    let bendX = length(d[3] + d[5] - 2.0*d[4]) + length(d[0] + d[8] - d[2] - d[6])*0.25;
    let bendY = length(d[1] + d[7] - 2.0*d[4]);
    let step = min(length(d[5] - d[3]), length(d[7] - d[1]))*0.5;
    let even = seen.x > 0.0 && seen.y - seen.x < 0.25*u.rot0_sky.w;
    if (!mixed && even && max(bendX, bendY) < SPREAD_LENS*step) {
      gSkyDir = normalize(dir);
      gSkyW = look.x; gSkyShift = look.y; gSkyLod = look.z; gSkyBlur = look.w;
    } else if (!(seen.y < SKY_FAINT*u.rot0_sky.w && high - low < SPREAD_FAINT)) { discard; }
  }
  var sky = skyQuadStars(1.0);
  if (!pointStarsOn() && gSkyW > 0.0) {
    sky = skyChroma(fullSky(gSkyDir, gSkyLod, gSkyBlur), gSkyShift)*gSkyW;
  }
  filled = max(light, vec3f(0.0));
  return vec4f(filled + sky, met);
}

// From near a planet the hole is far, and the same from one picture to the next
// but for its gas, which flows along its own streaks.
// fsHole traces a quarter of the half-size rays, without the planet. fsHoldHalf
// draws the planet over them and over the other three quarters, taken from the
// last picture where they looked the same way, and hands them all on. fsHold is
// fs, for the pixels that fsFill leaves: it only traces the hole where those
// rays disagree. The stars stay exact: the camera goes around with the planet,
// so the sky behind a direction turns with it.
@fragment fn fsAhead(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let res = u.res_time_steps.xy;
  let uv = (floor(pos.xy) + 0.5)*f32(AHEAD_BLOCK)/res;
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  let n = normalize(vec3f((2.0*uv.x - 1.0)*res.x/res.y, 1.0 - 2.0*uv.y, -u.camPos_focal.w));
  holding = true;
  planetAhead(u.camPos_focal.xyz, launchPhoton(n, camRot, u.camPos_focal.xyz, u.beta_pad.xyz), u.res_time_steps.z, 0.0);
  return vec4f(select(0.0, worldAhead(planetRay), planetRay.met), 0.0, 0.0, 1.0);
}
fn readAhead(uv: vec2f) {
  aheadClear = textureLoad(heldAhead, vec2i(uv*u.res_time_steps.xy)/AHEAD_BLOCK, 0).x;
}
struct HoldOut { @location(0) light: vec4f, @location(1) sky: vec4u, @location(2) hole: vec4f }
// Which tile of each four goes anew in this picture.
fn holeTurn() -> vec2i {
  let k = i32(held.back1.w);
  return vec2i(k & 1, ((k + 1) >> 1u) & 1);
}
// Place of the ray of each block of four that is traced in this picture: the one
// that has waited longest. In a fixed order, what moves by a pixel a picture
// could go along with it and never be traced again.
fn rayTurn(block: vec2i) -> vec2i {
  let first = holeTurn();
  let size = vec2f(textureDimensions(heldLight));
  var best = first;
  var most = -1;
  for (var k = 0; k < 4; k++) {
    let place = (first + vec2i(k & 1, ((k + 1) >> 1u) & 1)) & vec2i(1);
    let spot = vec2i(floor(seenBefore((vec2f(2*block + place) + 0.5)/size)*size));
    let age = heldAge(spot);
    if (age > most) { most = age; best = place; }
  }
  return best;
}
// How many pictures ago the ray of the last one there was traced: in the lowest
// bits of its direction.
var<private> holeAge: u32 = 0u;
fn heldAge(at: vec2i) -> i32 {
  if (any(at < vec2i(0)) || any(at >= vec2i(textureDimensions(heldLight)))) { return 0; }
  return i32(textureLoad(heldSky, at, 0).x & 7u);
}
fn packSky() -> vec4u {
  let dir = bitcast<vec2u>(octahedral(gSkyDir));
  return vec4u((dir.x & ~7u) | holeAge, dir.y,
    pack2x16float(vec2f(gSkyW, gSkyShift)), pack2x16float(vec2f(gSkyLod, gSkyBlur)));
}
fn holdSky(dir: vec3f, look: vec3f) {
  gSkyDir = dir;
  gSkyShift = look.x; gSkyLod = look.y; gSkyBlur = look.z;
}
fn skyLook(q: vec4u) -> vec3f { return vec3f(unpack2x16float(q.z).y, unpack2x16float(q.w)); }
// Where the last picture saw the ray that comes here, outside it when nowhere. An
// eye farther from the hole sees the same ray closer to it, and has it turned a
// little around the hole: turnBefore, as a small turn.
var<private> turnBefore: vec3f = vec3f(0.0);
fn seenBefore(uv: vec2f) -> vec2f {
  if (held.back0.w < 0.5) { return vec2f(-1.0); }
  let wide = u.res_time_steps.x/u.res_time_steps.y;
  let axes = ringAxes();
  let s = boosted(axes*normalize(vec3f((2.0*uv.x - 1.0)*wide, 1.0 - 2.0*uv.y, -u.camPos_focal.w)), u.beta_pad.xyz);
  let r = length(u.camPos_focal.xyz);
  let far = held.drift.w/max(-s.x, 0.2);
  let closer = vec3f(-1.0, 0.0, 0.0) + s*min(s.x, -0.2);
  let n = transpose(axes)*boosted(normalize(s + far*(r - 1.5)/(r*(r - 1.0))*closer), -held.drift.xyz);
  turnBefore = held.back3.xyz + staticTetrad(u.camPos_focal.xyz)*(vec3f(0.0, s.z, -s.y)*far*inverseSqrt(r*(r - 1.0)));
  let b = vec3f(dot(held.back0.xyz, n), dot(held.back1.xyz, n), dot(held.back2.xyz, n));
  if (b.z > -1e-3) { return vec2f(-1.0); }
  return vec2f(-b.x/(b.z*wide), b.y/b.z)*0.5 + 0.5;
}
// The hole of the last picture in this direction: sets the sky too.
fn holeBefore(uv: vec2f) -> vec4f {
  let none = vec4f(0.0, 0.0, 0.0, HOLE_UNKNOWN);
  let size = vec2i(textureDimensions(heldLight));
  let spot = seenBefore(uv)*vec2f(size) - 0.5;
  let at = vec2i(floor(spot + 0.5));
  if (any(at < vec2i(0)) || any(at >= size)) { return none; }
  var light = textureLoad(heldLight, at, 0);
  if (light.w == HOLE_UNKNOWN) { return none; }
  let q = textureLoad(heldSky, at, 0);
  var dir = fromOctahedral(bitcast<vec2f>(q.xy));
  var look = skyLook(q);
  let t = spot - vec2f(at);
  if (max(abs(t.x), abs(t.y)) > 0.02 && light.w <= HOLE_END) {
    // The eye has turned: the parabolas through the three nearest rays.
    let across = array<vec2f, 3>(0.5*t*(t - 1.0), 1.0 - t*t, 0.5*t*(t + 1.0));
    var sum = vec4f(0.0);
    var sumDir = vec3f(0.0);
    var sumLook = vec3f(0.0);
    var same = true;
    // They overshoot beside a thin line, more at each turn: not past the rays around.
    var low = light.rgb;
    var high = light.rgb;
    let near = select(vec2i(-1), vec2i(1), t > vec2f(0.0));
    for (var k = 0; k < 9; k++) {
      let step = vec2i(k%3 - 1, k/3 - 1);
      let to = clamp(at + step, vec2i(0), size - 1);
      let w = across[k%3].x*across[k/3].y;
      let c = textureLoad(heldLight, to, 0);
      let matchSky = (c.w < HOLE_END) == (light.w < HOLE_END) || max(c.w%HOLE_END, light.w%HOLE_END) < HOLE_FAINT;
      same = same && c.w <= HOLE_END && matchSky;
      let s = textureLoad(heldSky, to, 0);
      sum += w*vec4f(c.rgb, c.w%HOLE_END);
      sumDir += w*fromOctahedral(bitcast<vec2f>(s.xy));
      sumLook += w*skyLook(s);
      if (all((step == vec2i(0)) | (step == near))) {
        low = min(low, c.rgb);
        high = max(high, c.rgb);
      }
    }
    if (same) {
      light = vec4f(clamp(sum.rgb, low, high), select(HOLE_END, clamp(sum.w, 0.0, 1.9), light.w < HOLE_END));
      dir = normalize(sumDir);
      look = sumLook;
    }
  }
  let turned = cross(turnBefore, dir);
  holdSky(normalize(dir + turned + 0.5*cross(turnBefore, turned)), look);
  return light;
}
@fragment fn fsHole(@builtin(position) pos: vec4f) -> HalfOut {
  let at = 2*vec2i(pos.xy) + rayTurn(vec2i(pos.xy));
  let uv = (vec2f(at) + 0.5)/vec2f(textureDimensions(heldLight));
  // What the planet hid is still hidden, most often. No return here: the stars
  // of sceneLight ask for uniform control flow, even left out.
  holeSkip = holeBefore(uv).w > HOLE_OWN;
  holdStill = true;
  let light = sceneLight(FSIn(uv));
  return HalfOut(vec4f(light, select(holeCode(rayMet, gSkyW), HOLE_UNKNOWN, holeSkip)), packSky());
}
@fragment fn fsHoldHalf(inp: FSIn, @builtin(position) pos: vec4f) -> HoldOut {
  let at = vec2i(pos.xy);
  holeKnown = holeBefore(inp.uv);
  if (shown(holeKnown.w) && !planetKept(at/8)) { holeKnown.w = HOLE_UNKNOWN; }
  if (!shown(holeKnown.w)) {
    let land = landBefore(heldLight, at/8, inp.uv);
    if (land.w > 0.0) { holeKnown = land; }
  }
  if (!shown(holeKnown.w) && held.back0.w > 0.5 && all((at & vec2i(1)) == rayTurn(at/2))) {
    holeKnown = textureLoad(freshLight, at/2, 0);
    let q = textureLoad(freshSky, at/2, 0);
    holdSky(fromOctahedral(bitcast<vec2f>(q.xy)), skyLook(q));
  } else if (holeKnown.w <= HOLE_OWN) {
    let prevUv = seenBefore(inp.uv);
    let size = vec2f(textureDimensions(heldLight));
    holeAge = u32(min(heldAge(vec2i(floor(prevUv*size))) + 1, 7));
    if (holeKnown.w <= HOLE_END && !still()) {
      let whole = keptAt(heldWhole, prevUv*vec2f(textureDimensions(heldWhole)) - 0.5);
      let same = (whole.w < HOLE_END) == (holeKnown.w < HOLE_END) || max(whole.w%HOLE_END, holeKnown.w%HOLE_END) < HOLE_FAINT;
      if (whole.w <= HOLE_END && same) {
        holeKnown = vec4f(whole.rgb, select(holeKnown.w, whole.w, whole.w < HOLE_END && holeKnown.w < HOLE_END));
      }
    }
  }
  holding = true;
  holdStill = true;
  readAhead(inp.uv);
  let light = sceneLight(inp);
  return HoldOut(vec4f(light, rayMet), packSky(), keepSeen(vec4f(light, rayMet), holeSeen));
}
fn onLand(code: f32) -> bool { return code > 5.0 && code < 6.99; }
fn landAge(code: f32) -> f32 { return floor((code - HOLE_PLANET)/HOLE_AGE); }
// What the next picture may take from a pixel of this one.
fn keepSeen(light: vec4f, hole: vec4f) -> vec4f {
  if (shown(holeKnown.w)) {
    return vec4f(light.rgb, select(HOLE_SHOWN, holeKnown.w + select(0.0, HOLE_AGE, landAge(holeKnown.w) < 14.0), onLand(holeKnown.w)));
  }
  let level = clamp(round(planetHigh/HIGH_STEP), 0.0, 15.0);
  return select(hole, vec4f(light.rgb, HOLE_PLANET + level*HOLE_LEVEL), light.w == 16.0 && !planetStruck);
}
// Whether a pixel of the planet waits for its turn: by tiles, one in four each
// time, for a graphics card shades pixels by the dozen and waits for the slowest.
fn tileWaits(tile: vec2i) -> bool { return held.back0.w > 0.5 && any((tile & vec2i(1)) != holeTurn()); }
fn planetKept(tile: vec2i) -> bool { return held.back3.w > 0.5 && tileWaits(tile); }
// What the last picture kept at this spot, between its pixels: the planet, the sky
// or neither, as the nearest one. HOLE_UNKNOWN on an edge.
fn keptAt(tex: texture_2d<f32>, near: vec2f) -> vec4f {
  let size = vec2i(textureDimensions(tex));
  let none = vec4f(0.0, 0.0, 0.0, HOLE_UNKNOWN);
  let at = floor(near + 0.5);
  let spot = select(at, near, any(abs(near - at) > vec2f(0.02)));
  let first = vec2i(floor(spot)) - 1;
  if (any(first < vec2i(0)) || any(first + 3 >= size)) { return none; }
  let mid = textureLoad(tex, vec2i(at), 0);
  let land = onLand(mid.w);
  if (!land && mid.w > HOLE_END) { return none; }
  // A cubic a little sharper than the usual one, for it is taken again and again;
  // never past the four pixels around.
  let t = spot - floor(spot);
  let across = array<vec2f, 4>(-0.5*t*(1.0 - t)*(1.0 - t), (1.5*t - 2.5)*t*t + 1.0, ((2.0 - 1.5*t)*t + 0.5)*t, -0.5*t*t*(1.0 - t));
  var sum = vec4f(0.0);
  var low = vec4f(1e9);
  var high = vec4f(-1e9);
  for (var k = 0; k < 16; k++) {
    let step = vec2i(k%4, k/4);
    let w = across[step.x].x*across[step.y].y;
    var c = textureLoad(tex, first + step, 0);
    // Gas that hides nearly all the sky is as good as gas that hides it.
    let same = (c.w < HOLE_END) == (mid.w < HOLE_END) || max(c.w%HOLE_END, mid.w%HOLE_END) < HOLE_FAINT;
    if (!select(c.w <= HOLE_END && same, onLand(c.w), land)) {
      if (abs(w) > 1e-3) { return none; }
      c = mid;
    }
    if (!land) { c.w = c.w%HOLE_END; }
    sum += w*c;
    if (all((step == vec2i(1)) | (step == vec2i(2)))) {
      low = min(low, c);
      high = max(high, c);
    }
  }
  // On the planet, the age of the oldest and the height of the nearest.
  let old = mid.w + (landAge(high.w) - landAge(mid.w))*HOLE_AGE;
  let code = select(select(HOLE_END, clamp(sum.w, 0.0, 1.9), mid.w < HOLE_END), old, land);
  return vec4f(clamp(sum.rgb, low.rgb, high.rgb), code);
}
// Where a direction of this eye points around the planet, on its own axes: the eye
// goes so fast around the hole that the two are some hundredths apart.
fn landSight(n: vec3f) -> vec3f {
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  let a = 0.5*spinOn();
  let k = launchPhoton(n, camRot, u.camPos_focal.xyz, u.beta_pad.xyz);
  let flow = kerrFlow(u.camPos_focal.xyz, k.xyz, k.w, a);
  let c = probeCenter(u.res_time_steps.z);
  let Omega = 1.0/(pow(u.probe.y, 1.5)/0.70710678118 + a);
  return normalize((flow.dx + cross(probeNormal(), c)*(Omega*flow.delayRate))*camRot);
}
// Its light where this point of the planet was in the last picture, when the eye
// moves over it. How high the point is, that picture tells, from a first guess.
// w: 0 where it is not known.
const LAND_HIGH = 0.016;
const LAND_OLD = 5.0;
fn landBefore(tex: texture_2d<f32>, tile: vec2i, uv: vec2f) -> vec4f {
  if (held.land3.w < 0.5 || held.back3.w > 0.5 || still() || !tileWaits(tile)) { return vec4f(0.0); }
  let wide = u.res_time_steps.x/u.res_time_steps.y;
  let n = normalize(vec3f((2.0*uv.x - 1.0)*wide, 1.0 - 2.0*uv.y, -u.camPos_focal.w));
  let c = held.land3.xyz;
  if (dot(n, c) < 0.0 || dot(c - dot(n, c)*n, c - dot(n, c)*n) > 1.3) { return vec4f(0.0); }
  let to = landSight(n);
  let B = dot(to, c);
  let off = dot(c - B*to, c - B*to);
  let gone = (held.land0.xyz*held.land0.w + held.land1.xyz*held.land1.w)/dot(held.land0.xyz, held.land0.xyz) + held.land2.xyz*held.land2.w;
  let size = vec2f(textureDimensions(tex));
  var spot = vec2f(0.0);
  var high = LAND_HIGH;
  for (var k = 0; k < 2; k++) {
    let inside = (1.0 + high)*(1.0 + high) - off;
    // Not on the edge, where the relief shows from the side.
    if (inside < 0.04) { return vec4f(0.0); }
    let was = normalize((B - sqrt(inside))*to + gone);
    var m = normalize(n + was - to);
    if (k == 1) { m += was - landSight(m); }
    let b = vec3f(dot(held.land0.xyz, m), dot(held.land1.xyz, m), dot(held.land2.xyz, m));
    if (b.z > -1e-3) { return vec4f(0.0); }
    spot = (vec2f(-b.x/(b.z*wide), b.y/b.z)*0.5 + 0.5)*size;
    if (any(spot < vec2f(0.0)) || any(spot >= size)) { return vec4f(0.0); }
    let code = textureLoad(tex, vec2i(spot), 0).w;
    if (!onLand(code)) { return vec4f(0.0); }
    if (k == 0) { high = fract(code/HOLE_AGE)*HOLE_AGE/HOLE_LEVEL*HIGH_STEP; }
  }
  let light = keptAt(tex, spot - 0.5);
  if (!onLand(light.w) || landAge(light.w) >= LAND_OLD) { return vec4f(0.0); }
  return light;
}
var<private> holeSky: bool = false; // holeAround or holeFaint knows the sky at least
// Through gas that hides nearly all of it, the sky of the nearest ray that sees it,
// spread as an even one: the gas ends some of the rays around, and the others early.
const HOLE_FAINT = 0.05;
fn holeFaint(at: vec2i, uv: vec2f) {
  let size = vec2i(textureDimensions(heldLight));
  var close = 9.0;
  for (var k = 0; k < 9; k++) {
    let to = clamp(at + vec2i(k%3, k/3) - 1, vec2i(0), size - 1);
    let by = (uv*vec2f(size) - vec2f(to) - 0.5)*2.0*pixAng();
    if (dot(by, by) >= close || textureLoad(heldLight, to, 0).w >= HOLE_END) { continue; }
    close = dot(by, by);
    let q = textureLoad(heldSky, to, 0);
    let dir = fromOctahedral(bitcast<vec2f>(q.xy));
    holdSky(normalize(dir + by.x*u.rot0_sky.xyz - by.y*u.rot1_physx.xyz), skyLook(q));
    holeSky = true;
  }
}
// As in fsFill, for the hole alone: known where the nine nearest rays agree.
fn holeAround(at: vec2i, uv: vec2f) {
  let size = vec2i(textureDimensions(heldLight));
  let code = textureLoad(heldLight, clamp(at, vec2i(0), size - 1), 0).w;
  // Behind the planet, or on an edge.
  if (code > HOLE_END) { return; }
  let sky = code < HOLE_END;
  let t = clamp(uv*vec2f(size) - vec2f(at) - 0.5, vec2f(-0.5), vec2f(0.5));
  let across = array<vec2f, 3>(0.5*t*(t - 1.0), 1.0 - t*t, 0.5*t*(t + 1.0));
  let near = select(vec2i(-1), vec2i(1), t > vec2f(0.0));
  var tone = vec2f(1e9, -1e9);
  var seen = vec2f(1e9, -1e9);
  var tones = array<f32, 9>();
  var loRGB = vec3f(1e9);
  var hiRGB = vec3f(-1e9);
  var light = vec4f(0.0);
  var d = array<vec3f, 9>();
  var dir = vec3f(0.0);
  var look = vec3f(0.0);
  for (var k = 0; k < 9; k++) {
    let step = vec2i(k%3 - 1, k/3 - 1);
    let to = clamp(at + step, vec2i(0), size - 1);
    let c = textureLoad(heldLight, to, 0);
    if (c.w > HOLE_END || (c.w < HOLE_END) != sky) { return; }
    let v = fillTone(c.rgb);
    tones[k] = v;
    tone = vec2f(min(tone.x, v), max(tone.y, v));
    seen = vec2f(min(seen.x, c.w), max(seen.y, c.w));
    let w = across[k%3].x*across[k/3].y;
    light += vec4f(c.rgb*w, c.w*w);
    if (all((step == vec2i(0)) | (step == near))) {
      loRGB = min(loRGB, c.rgb);
      hiRGB = max(hiRGB, c.rgb);
    }
    if (sky) {
      let q = textureLoad(heldSky, to, 0);
      d[k] = fromOctahedral(bitcast<vec2f>(q.xy));
      dir += d[k]*w;
      look += skyLook(q)*w;
    }
  }
  light = vec4f(clamp(light.rgb, loRGB, hiRGB), light.w);
  if (sky) {
    let bendX = length(d[3] + d[5] - 2.0*d[4]) + length(d[0] + d[8] - d[2] - d[6])*0.25;
    let bendY = length(d[1] + d[7] - 2.0*d[4]);
    let step = min(length(d[5] - d[3]), length(d[7] - d[1]))*0.5;
    if (seen.x <= 0.0 || max(bendX, bendY) >= SPREAD_LENS*step) { return; }
    holdSky(normalize(dir), look);
    holeSky = true;
  }
  let gas = select(0.3*SPREAD_GAS, SPREAD_GAS, volumeOn());
  let curve = max(abs(tones[3] + tones[5] - 2.0*tones[4]), abs(tones[1] + tones[7] - 2.0*tones[4]));
  if (tone.y - tone.x > (1.0 + 1.5*thrift())*gas || curve > (1.0 + 1.5*thrift())*select(0.40*gas, 0.52*gas, planetOn()) || (sky && seen.y - seen.x >= 0.25)) { return; }
  holeKnown = vec4f(max(light.rgb, vec3f(0.0)), select(HOLE_END, clamp(light.w, 0.0, 1.9), sky));
}
// Where they do not, its own pixel in the last picture, unless it is its 16x16 tile's turn.
// Not in a view at rest, whose pictures add up with their jitter.
fn holeAgain(pixel: vec2i, uv: vec2f) {
  let tile = pixel/16;
  if (still() || !tileWaits(tile)) { return; }
  let light = keptAt(heldWhole, seenBefore(uv)*vec2f(textureDimensions(heldWhole)) - 0.5);
  if (light.w > HOLE_END) { return; }
  if (light.w < HOLE_FAINT && !holeSky) { holeFaint(pixel/2, uv); }
  if (light.w < HOLE_END && !holeSky) { return; }
  holeKnown = light;
}
struct WholeOut { @location(0) light: vec4f, @location(1) hole: vec4f }
fn wholeOut(light: vec4f, kept: vec4f) -> WholeOut {
  return WholeOut(light, select(kept, vec4f(0.0, 0.0, 0.0, HOLE_UNKNOWN), still()));
}
@fragment fn fsHoldFill(inp: FSIn, @builtin(position) pos: vec4f) -> WholeOut {
  let light = fillFrom(inp, pos);
  // Through the air of the planet it is not the hole alone.
  let code = select(select(HOLE_UNKNOWN, HOLE_END, light.w == 1.0), clamp(gSkyW/u.rot0_sky.w, 0.0, 1.9), light.w == 2.0);
  return wholeOut(light, keepSeen(light, vec4f(filled, code)));
}
// What is kept for this pixel: all that it showed, or the hole behind it.
fn holeRecall(inp: FSIn, pos: vec4f) {
  let pixel = vec2i(pos.xy);
  if (planetKept(pixel/16) && !still()) {
    let size = vec2f(textureDimensions(heldWhole));
    let light = textureLoad(heldWhole, vec2i(floor(seenBefore(inp.uv)*size)), 0);
    if (shown(light.w)) { holeKnown = light; return; }
  }
  let land = landBefore(heldWhole, pixel/16, inp.uv);
  if (land.w > 0.0) { holeKnown = land; return; }
  holeAround(pixel/2, inp.uv);
  if (holeKnown.w == HOLE_UNKNOWN) { holeAgain(pixel, inp.uv); }
}
// The pixels whose hole is known come first, then the others on their own: mixed,
// the slow ones would hold up all those shaded with them. fsHoldSort marks the
// first in the depth buffer, by quads: a pixel left out of one would be traced
// all the same, for its neighbours. It draws nothing itself: a shader that
// discards is run even where the depth is closed.
@fragment fn fsHoldSort(inp: FSIn, @builtin(position) pos: vec4f) {
  holeRecall(inp, pos);
  // x: not known; y: known whole, which must go for the four.
  let row = select(vec2f(0.0), vec2f(1.0), vec2<bool>(holeKnown.w == HOLE_UNKNOWN, shown(holeKnown.w)));
  let pair = vec2f(max(row.x, abs(dpdxFine(row.x))), abs(dpdxFine(row.y)));
  let quad = vec3f(max(pair.x, abs(dpdyFine(pair.x))), max(pair.y, abs(dpdyFine(pair.y))), abs(dpdyFine(row.y)));
  if (any(quad > vec3f(0.5))) { discard; }
}
@fragment fn fsHoldKnown(inp: FSIn, @builtin(position) pos: vec4f) -> WholeOut {
  holeRecall(inp, pos);
  holding = true;
  holeWhole = true;
  readAhead(inp.uv);
  let col = sceneLight(inp);
  let light = vec4f(col, rayMet);
  return wholeOut(light, keepSeen(light, holeSeen));
}
@fragment fn fsHold(inp: FSIn) -> WholeOut {
  holding = true;
  holeWhole = true;
  readAhead(inp.uv);
  let light = sceneLight(inp);
  // From an eye that stays, all that the pixel shows can serve again.
  let kept = keepSeen(vec4f(light, rayMet), holeSeen);
  let whole = !planetStruck && held.back3.w > 0.5 && !onLand(kept.w);
  return wholeOut(vec4f(light, rayMet), select(kept, vec4f(light, HOLE_SHOWN), whole));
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
  var vel = kerrVel(pos,photon.xyz,photon.w,0.5*spinOn());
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
        let acc = hitPlane(col, Tr, pos, hit - vec3f(0.0, sign(pos.y)*1e-4, 0.0), E, Lz, time, doppler, 0.0);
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
  let along = exp2(vec2f(emitFront.w, emitBack.w)*(8.0/2.55));
  for (var k = 0; k < rcTraversals*2; k++) {
    let layer = unpack2x16float(layers[k]);
    if (layer.y == 0.0) { continue; }
    let packed = xz[k];
    let p = (vec2f(f32(packed & 4095u),f32((packed>>12u) & 4095u))/4095.0-0.5)*RC_XZ;
    let delay = f32(packed>>24u)*(MATERIAL_PERIOD/256.0);
    // Negative kTau marks the Kerr Cinema slab, sampled with the prefilter.
    rayFoot = select(0.0, cinemaFoot(p, along[k/3]), layer.y < 0.0);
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
