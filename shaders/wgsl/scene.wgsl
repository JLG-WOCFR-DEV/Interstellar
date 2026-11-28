
struct U {
  res_time_steps: vec4f,
  camPos_focal: vec4f,
  rot0_sky: vec4f,
  rot1_physx: vec4f,
  rot2_physy: vec4f,
  jitter_pad: vec4f,
  beta_pad: vec4f,
  // flags.y is scene pixels per CSS pixel, positive for 2x2 bundles.
  flags: vec4f,
  // x scientific view (0 image, 1 g map, 2 image order), y hot spot,
  // z sky spectral shift, w effective exposure (view palettes only).
  fx: vec4f,
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var skyTex: texture_cube<f32>;
@group(0) @binding(2) var skySamp: sampler;
@group(0) @binding(3) var deflTex: texture_2d<f32>;
@group(0) @binding(4) var apsisTex: texture_2d<f32>;
@group(0) @binding(5) var invTex: texture_2d<f32>;
// The trace diagnostics use group 0 bindings 6 and 7 for their buffers.
@group(0) @binding(8) var diffuseSky: texture_cube<f32>;
@group(0) @binding(9) var<storage, read> starBins: array<vec4u>;
// Integer cache textures live in a separate group: fsCacheShade uses only
// the scene uniform from group 0 (auto layouts omit its unused sky/tables).
@group(1) @binding(0) var rcTex0: texture_2d<u32>;
@group(1) @binding(1) var rcTex1: texture_2d<u32>;
@group(1) @binding(2) var rcTex2: texture_2d<u32>;
@group(1) @binding(3) var rcTex3: texture_2d<u32>;
override rcTraversals: i32 = 3;
struct CacheOut {
  @location(0) q0: vec4u,
  @location(1) q1: vec4u,
  @location(2) q2: vec4u,
  @location(3) q3: vec4u,
}
// Per traversal: front/back (x,z), front/back (kTau,kEmit), front/back g.
var<private> rcTrace: bool = false;
var<private> rcPos: array<vec4f, 3>;
var<private> rcTau: array<vec4f, 3>;
var<private> rcG: array<f32, 3> = array<f32, 3>(1.0, 1.0, 1.0);
var<private> rcBackG: array<f32, 3>;
var<private> rcCount: i32 = 0;
var<private> rcEnd: vec3f = vec3f(1e30);
var<private> rcRing: f32 = 0.0;
struct FSIn { @location(0) uv: vec2f }
var<private> gUvX: f32 = 0.0;
// Scientific views: g and image order of the first opaque disk hit.
var<private> vmG: f32 = -1.0;
var<private> vmOrder: f32 = -1.0;
var<private> vmCross: f32 = 0.0;
var<private> vmSky: bool = false;
// Split Kerr tracing: pass 1 caps the attempts and defers unresolved rays.
var<private> gStepCap: f32 = 1e9;
var<private> gDeferred: bool = false;
// Resolve image sky after the geodesics, when the whole fragment quad can
// differentiate escaped directions. Diagnostics and sparse compute use the bake.
override useStarPoints: bool = false;
struct SkyRay { dirT: vec4f, closest: f32, energy: f32 }
var<private> gPointSky: bool = false;
var<private> gSky: SkyRay;
var<private> gBundleSky: array<SkyRay, 4>;

const PI = 3.14159265358979;
const RS = 1.0;
const DISK_IN = 3.0;
const DISK_OUT = 9.0;
const NT_PEAK = 0.00091671575;
const SCH_MU = 4.0/27.0;
const SQRT_2_3 = 0.816496580927726;
const SQRT_1_3 = 0.5773502691896257;

// Comparison (flags.x): 0 off, 1 Schwarzschild | Kerr, 2 Doppler off | on,
// 3 Cinema | Physique. Each half of the frame is a complete panel.
fn compareMode() -> f32 { return u.flags.x; }
fn panelB() -> bool { return gUvX >= 0.5; }
fn cinemaLook() -> f32 {
  if (compareMode() > 2.5) { return select(1.0, 0.0, panelB()); }
  return u.flags.z;
}
fn panelDoppler(doppler: f32) -> f32 {
  if (compareMode() > 1.5 && compareMode() < 2.5) { return select(0.0, 1.0, panelB()); }
  return doppler;
}
// Panel-local screen coordinates: full projection per panel in comparisons.
fn panelUv(uv0: vec2f, res: vec2f, jitter: vec2f) -> vec2f {
  var x = uv0.x; var aspect = res.x/res.y; var jx = jitter.x;
  if (compareMode() > 0.5) { x = fract(uv0.x*2.0); aspect *= 0.5; jx *= 2.0; }
  var uv = (vec2f(x, 1.0-uv0.y)*2.0-1.0) + vec2f(jx, jitter.y);
  uv.x *= aspect;
  return uv;
}
fn hotSpotOn() -> bool { return (u32(u.fx.y + 0.5) & 1u) != 0u; }
fn guidesOn() -> bool { return (u32(u.fx.y + 0.5) & 2u) != 0u; }
// Reference rings drawn where a ray crosses the equatorial plane at a given
// Boyer-Lindquist radius: they are lensed like the disk itself. Horizon (red),
// ergosphere y=0 boundary r = 2M (violet, Kerr), circular photon orbits
// (white), ISCO (gold). Order n >= 1 crossings are dimmer.
var<private> gGuide: vec3f = vec3f(0.0);
fn noteGuide(R: f32, p: vec3f, order: f32, T: f32) {
  if (!guidesOn()) { return; }
  let w = max(0.012, 1.4*coneWidth()*length(p - u.camPos_focal.xyz)/max(length(u.camPos_focal.xyz), 1.0));
  let kerr = kerrOn() > 0.5;
  let astar = select(0.0, u.jitter_pad.w, kerr);
  let dim = select(1.0, 0.45, order > 0.5) * max(T, 0.25);
  var c = vec3f(0.0);
  c = max(c, vec3f(1.0, 0.22, 0.18) * (1.0 - smoothstep(0.0, w, abs(R - rHorizon(astar)))));
  if (kerr) { c = max(c, vec3f(0.70, 0.40, 1.0) * (1.0 - smoothstep(0.0, w, abs(R - 1.0)))); }
  c = max(c, vec3f(0.9) * (1.0 - smoothstep(0.0, w, abs(R - rPhoton(astar)))));
  if (kerr) { c = max(c, vec3f(0.55) * (1.0 - smoothstep(0.0, w, abs(R - rPhoton(-astar))))); }
  c = max(c, vec3f(1.0, 0.78, 0.25) * (1.0 - smoothstep(0.0, w, abs(R - iscoR(astar)))));
  gGuide = max(gGuide, c * dim);
}
fn guideLight() -> vec3f {
  return gGuide * 0.7 / max(u.fx.w, 1e-4);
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
fn skyLimb(rMin: f32) -> f32 {
  return select(1.0, 1.0 - 0.58*(1.0-smoothstep(1.505, 2.05, rMin)), cinemaLook() > 0.5);
}
// The sky is a cubemap sampled by direction: no polar pinch, no pole blur.
fn background(dir: vec3f, gain: f32, rMin: f32) -> vec3f {
  var lod = 0.0;
  if (rMin < 1.65) { lod = (1.0-smoothstep(1.502, 1.65, rMin))*1.55; }
  return textureSampleLevel(skyTex, skySamp, dir, lod).rgb * skyLimb(rMin) * gain;
}
fn diskNoise(r: f32, xz: vec2f, t: f32, a: f32, octaves: f32) -> f32 {
  let LANE_FLOOR = select(0.14, 0.24, cinemaLook() > 0.5);
  const LANE_CREST = 1.28;
  const LANE_EDGE0 = 0.30;
  const LANE_EDGE1 = 0.70;
  const FILAMENT_MEAN = 1.25;
  const FILAMENT_CONTRAST = 2.40;
  let LANE_MEAN = 0.5*(LANE_FLOOR + LANE_CREST);
  // Periodic value noise: one octave for lanes and up to five for filaments.
  // Only point/time/scene uniforms enter this material; cached g is irrelevant.
  // Deep lanes and brighter, uneven crests retain contrast at the default -4 EV.
  if (octaves <= 0.0) { return LANE_MEAN*FILAMENT_MEAN; }
  let Omega = 1.0 / (pow(max(r, 0.2), 1.5)/0.70710678118 + a);
  let phi = atan2(xz.y, xz.x);
  let Kphi = 8.0 / (2.0*PI);
  let radial = log(max(r, 0.2)) * (10.0*Kphi);
  let cycle = fract(t/6.0);
  // Trailing log-spiral lanes: azimuth shifts with log radius.
  let spiral = 0.9*log(max(r, 0.2));
  var n = 0.0;
  var w2 = 0.0;
  for (var k=0; k<2; k++) {
    // Two sheared layers half a cycle apart; sin^2 weights vanish when a layer
    // wraps and sum to 1. The blend is renormalized by sqrt(sum w^2) below,
    // so its contrast no longer dips every 3 s.
    let phase = fract(cycle + f32(k)*0.5);
    let sw = sin(PI*phase);
    let weight = sw*sw;
    w2 += weight*weight;
    if (weight <= 0.0) { continue; }
    var q = vec2f(radial, (phi + spiral - Omega*(phase*6.0))*Kphi);
    var cells = 8.0; var lanes = LANE_MEAN; var detail = 0.0; var amplitude = 0.5;
    for (var i=0; i<6; i++) {
      if (f32(i) >= octaves) { break; }
      let cell = floor(q); var f = fract(q);
      f = f*f*(3.0-2.0*f);
      // Wrap both lattice rows, including the neighbour across phi = +/- pi.
      var rows = vec2f(cell.y, cell.y + 1.0);
      rows -= floor(rows/cells)*cells;
      var v = mix(mix(hash12(vec2f(cell.x, rows.x)), hash12(vec2f(cell.x + 1.0, rows.x)), f.x),
                  mix(hash12(vec2f(cell.x, rows.y)), hash12(vec2f(cell.x + 1.0, rows.y)), f.x), f.y);
      let fade = smoothstep(0.0, 1.0, clamp(octaves - f32(i), 0.0, 1.0));
      v = mix(0.5, v, fade);
      if (i == 0) { lanes = mix(LANE_FLOOR, LANE_CREST, smoothstep(LANE_EDGE0, LANE_EDGE1, v)); }
      else {
        let gain = select(1.0, 1.8, i >= 4);
        detail += amplitude*gain*(v - 0.5);
        amplitude *= 0.5;
      }
      q *= 2.0;
      cells *= 2.0;
    }
    n += weight * lanes * (FILAMENT_MEAN + FILAMENT_CONTRAST*detail);
  }
  // Variance-preserving blend of the deviations from the mean.
  let mean = LANE_MEAN*FILAMENT_MEAN;
  return max(mean + (n - mean)*inverseSqrt(max(w2, 0.5)), 0.0);
}
fn bbColor(t: f32) -> vec3f {
  var c = mix(vec3f(0.38, 0.04, 0.008), vec3f(0.92, 0.18, 0.02), smoothstep(0.0, 0.18, t));
  c = mix(c, vec3f(1.00, 0.38, 0.04), smoothstep(0.18, 0.42, t));
  c = mix(c, vec3f(1.00, 0.58, 0.10), smoothstep(0.42, 0.68, t));
  return mix(c, vec3f(1.00, 0.78, 0.28), smoothstep(0.68, 1.0, t));
}
// BEGIN PLANCK LUT (generated by tools/planck-lut.js)
const PLANCK_N = 256;
const PLANCK_LOG_MIN = -2.9957323;
const PLANCK_LOG_SPAN = 5.7683210;
const PLANCK_LUT = array<vec4f, 256>(
  vec4f(-66.092600, 2.5891982, 0.64205704, 0.0000000),
  vec4f(-64.679075, 2.7491848, 0.59422300, 0.0000000),
  vec4f(-63.292781, 2.9071167, 0.54700325, 0.0000000),
  vec4f(-61.933198, 3.0624294, 0.50056662, 0.0000000),
  vec4f(-60.599817, 3.2145833, 0.45507442, 0.0000000),
  vec4f(-59.292144, 3.3630677, 0.41067933, 0.0000000),
  vec4f(-58.009696, 3.5074044, 0.36752434, 0.0000000),
  vec4f(-56.752002, 3.6471503, 0.32574196, 0.0000000),
  vec4f(-55.518600, 3.7818993, 0.28545356, 0.0000000),
  vec4f(-54.309040, 3.9112842, 0.24676892, 0.0000000),
  vec4f(-53.122880, 4.0349778, 0.20978590, 0.0000000),
  vec4f(-51.959689, 4.1526930, 0.17459032, 0.0000000),
  vec4f(-50.819042, 4.2641830, 0.14125591, 0.0000000),
  vec4f(-49.700526, 4.3692414, 0.10984445, 0.0000000),
  vec4f(-48.603731, 4.4677008, 0.080405947, 0.0000000),
  vec4f(-47.528260, 4.5594321, 0.052978979, 0.0000000),
  vec4f(-46.473719, 4.6443432, 0.027591076, 0.0000000),
  vec4f(-45.439724, 4.7223774, 0.0042591889, 0.0000000),
  vec4f(-44.425897, 4.7935114, 0.0000000, 0.0000000),
  vec4f(-43.431867, 4.8577539, 0.0000000, 0.0000000),
  vec4f(-42.457269, 4.9151432, 0.0000000, 0.0000000),
  vec4f(-41.501745, 4.9657453, 0.0000000, 0.0000000),
  vec4f(-40.564942, 5.0096515, 0.0000000, 0.0000000),
  vec4f(-39.646516, 5.0469765, 0.0000000, 0.0000000),
  vec4f(-38.746125, 5.0778561, 0.0000000, 0.0000000),
  vec4f(-37.863436, 5.1024452, 0.0000000, 0.0000000),
  vec4f(-36.998120, 5.1209153, 0.0000000, 0.0000000),
  vec4f(-36.149856, 5.1334527, 0.0000000, 0.0000000),
  vec4f(-35.318326, 5.1402567, 0.0000000, 0.0000000),
  vec4f(-34.503218, 5.1415373, 0.0000000, 0.0000000),
  vec4f(-33.704227, 5.1375134, 0.0000000, 0.0000000),
  vec4f(-32.921052, 5.1284114, 0.0000000, 0.0000000),
  vec4f(-32.153397, 5.1144631, 0.0000000, 0.0000000),
  vec4f(-31.400972, 5.0959046, 0.0000000, 0.0000000),
  vec4f(-30.663492, 5.0729746, 0.0000000, 0.0000000),
  vec4f(-29.940676, 5.0459130, 0.0000000, 0.0000000),
  vec4f(-29.232249, 5.0149598, 0.0000000, 0.0000000),
  vec4f(-28.537941, 4.9803541, 0.0000000, 0.0000000),
  vec4f(-27.857486, 4.9423327, 0.0000000, 0.0000000),
  vec4f(-27.190623, 4.9011296, 0.0000000, 0.0000000),
  vec4f(-26.537097, 4.8569747, 0.0000000, 0.0000000),
  vec4f(-25.896655, 4.8100937, 0.0000000, 0.0000000),
  vec4f(-25.269050, 4.7607067, 0.0000000, 0.0000000),
  vec4f(-24.654040, 4.7090281, 0.0079271895, 0.0000000),
  vec4f(-24.051386, 4.6552661, 0.023951054, 0.0000000),
  vec4f(-23.460854, 4.5996221, 0.040530898, 0.0000000),
  vec4f(-22.882215, 4.5422904, 0.057607880, 0.0000000),
  vec4f(-22.315243, 4.4834581, 0.075125298, 0.0000000),
  vec4f(-21.759716, 4.4233046, 0.093028651, 0.0000000),
  vec4f(-21.215417, 4.3620018, 0.11126568, 0.0000000),
  vec4f(-20.682133, 4.2997135, 0.12978641, 0.0000000),
  vec4f(-20.159652, 4.2365961, 0.14854316, 0.0000000),
  vec4f(-19.647771, 4.1727976, 0.16749053, 0.0000000),
  vec4f(-19.146285, 4.1084587, 0.18658541, 0.0000000),
  vec4f(-18.654997, 4.0437119, 0.20578699, 0.0000000),
  vec4f(-18.173712, 3.9786823, 0.22505665, 0.0000000),
  vec4f(-17.702238, 3.9134875, 0.24435800, 0.0000000),
  vec4f(-17.240388, 3.8482377, 0.26365682, 0.0000000),
  vec4f(-16.787976, 3.7830358, 0.28292096, 0.0000000),
  vec4f(-16.344821, 3.7179778, 0.30212037, 0.0000000),
  vec4f(-15.910745, 3.6531531, 0.32122694, 0.0000000),
  vec4f(-15.485574, 3.5886443, 0.34021455, 0.0000000),
  vec4f(-15.069135, 3.5245279, 0.35905889, 0.0000000),
  vec4f(-14.661260, 3.4608743, 0.37773748, 0.0000000),
  vec4f(-14.261783, 3.3977481, 0.39622956, 0.0000000),
  vec4f(-13.870543, 3.3352084, 0.41451603, 0.0000000),
  vec4f(-13.487378, 3.2733089, 0.43257935, 0.0000000),
  vec4f(-13.112132, 3.2120985, 0.45040354, 0.0000000),
  vec4f(-12.744650, 3.1516211, 0.46797404, 0.0000000),
  vec4f(-12.384783, 3.0919162, 0.48527767, 0.0000000),
  vec4f(-12.032380, 3.0330190, 0.50230257, 0.0000000),
  vec4f(-11.687296, 2.9749608, 0.51903812, 0.0000000),
  vec4f(-11.349388, 2.9177689, 0.53547488, 0.0000000),
  vec4f(-11.018515, 2.8614672, 0.55160453, 0.0000000),
  vec4f(-10.694538, 2.8060763, 0.56741981, 0.0000000),
  vec4f(-10.377321, 2.7516135, 0.58291445, 0.0000000),
  vec4f(-10.066732, 2.6980934, 0.59808313, 0.0000000),
  vec4f(-9.7626393, 2.6455278, 0.61292142, 0.0000000),
  vec4f(-9.4649142, 2.5939258, 0.62742570, 0.0000000),
  vec4f(-9.1734304, 2.5432946, 0.64159317, 0.0066787356),
  vec4f(-8.8880639, 2.4936388, 0.65542175, 0.015907967),
  vec4f(-8.6086928, 2.4449612, 0.66891003, 0.025627578),
  vec4f(-8.3351977, 2.3972628, 0.68205729, 0.035842192),
  vec4f(-8.0674609, 2.3505427, 0.69486338, 0.046555441),
  vec4f(-7.8053672, 2.3047988, 0.70732871, 0.057769947),
  vec4f(-7.5488034, 2.2600272, 0.71945425, 0.069487316),
  vec4f(-7.2976581, 2.2162230, 0.73124141, 0.081708132),
  vec4f(-7.0518222, 2.1733799, 0.74269209, 0.094431956),
  vec4f(-6.8111885, 2.1314906, 0.75380860, 0.10765733),
  vec4f(-6.5756517, 2.0905470, 0.76459364, 0.12138178),
  vec4f(-6.3451084, 2.0505400, 0.77505025, 0.13560183),
  vec4f(-6.1194572, 2.0114596, 0.78518181, 0.15031303),
  vec4f(-5.8985982, 1.9732953, 0.79499202, 0.16550995),
  vec4f(-5.6824337, 1.9360360, 0.80448484, 0.18118621),
  vec4f(-5.4708676, 1.8996700, 0.81366447, 0.19733452),
  vec4f(-5.2638053, 1.8641851, 0.82253536, 0.21394668),
  vec4f(-5.0611544, 1.8295687, 0.83110216, 0.23101363),
  vec4f(-4.8628236, 1.7958080, 0.83936970, 0.24852546),
  vec4f(-4.6687237, 1.7628898, 0.84734298, 0.26647148),
  vec4f(-4.4787667, 1.7308005, 0.85502716, 0.28484020),
  vec4f(-4.2928664, 1.6995267, 0.86242753, 0.30361941),
  vec4f(-4.1109381, 1.6690545, 0.86954947, 0.32279620),
  vec4f(-3.9328985, 1.6393700, 0.87639849, 0.34235697),
  vec4f(-3.7586659, 1.6104592, 0.88298019, 0.36228754),
  vec4f(-3.5881597, 1.5823082, 0.88930021, 0.38257309),
  vec4f(-3.4213012, 1.5549028, 0.89536429, 0.40319829),
  vec4f(-3.2580126, 1.5282291, 0.90117821, 0.42414728),
  vec4f(-3.0982176, 1.5022730, 0.90674778, 0.44540373),
  vec4f(-2.9418414, 1.4770204, 0.91207885, 0.46695087),
  vec4f(-2.7888101, 1.4524576, 0.91717729, 0.48877156),
  vec4f(-2.6390514, 1.4285706, 0.92204899, 0.51084827),
  vec4f(-2.4924940, 1.4053457, 0.92669984, 0.53316319),
  vec4f(-2.3490678, 1.3827691, 0.93113574, 0.55569823),
  vec4f(-2.2087040, 1.3608274, 0.93536257, 0.57843506),
  vec4f(-2.0713349, 1.3395070, 0.93938621, 0.60135515),
  vec4f(-1.9368939, 1.3187945, 0.94321251, 0.62443983),
  vec4f(-1.8053155, 1.2986768, 0.94684730, 0.64767033),
  vec4f(-1.6765352, 1.2791407, 0.95029639, 0.67102780),
  vec4f(-1.5504899, 1.2601733, 0.95356553, 0.69449336),
  vec4f(-1.4271171, 1.2417616, 0.95666046, 0.71804815),
  vec4f(-1.3063557, 1.2238930, 0.95958686, 0.74167336),
  vec4f(-1.1881454, 1.2065548, 0.96235036, 0.76535028),
  vec4f(-1.0724270, 1.1897346, 0.96495653, 0.78906034),
  vec4f(-0.95914230, 1.1734201, 0.96741092, 0.81278515),
  vec4f(-0.84823408, 1.1575990, 0.96971896, 0.83650654),
  vec4f(-0.73964607, 1.1422594, 0.97188605, 0.86020658),
  vec4f(-0.63332297, 1.1273892, 0.97391752, 0.88386767),
  vec4f(-0.52921046, 1.1129768, 0.97581860, 0.90747251),
  vec4f(-0.42725513, 1.0990105, 0.97759447, 0.93100419),
  vec4f(-0.32740455, 1.0854788, 0.97925020, 0.95444621),
  vec4f(-0.22960721, 1.0723704, 0.98079078, 0.97778250),
  vec4f(-0.13381251, 1.0596740, 0.98222113, 1.0009975),
  vec4f(-0.039970820, 1.0473787, 0.98354603, 1.0240760),
  vec4f(0.051966614, 1.0354735, 0.98477020, 1.0470036),
  vec4f(0.14204761, 1.0239478, 0.98589823, 1.0697662),
  vec4f(0.23031909, 1.0127910, 0.98693463, 1.0923503),
  vec4f(0.31682705, 1.0019926, 0.98788378, 1.1147432),
  vec4f(0.40161661, 0.99154253, 0.98874996, 1.1369326),
  vec4f(0.48473198, 0.98143061, 0.98953732, 1.1589070),
  vec4f(0.56621648, 0.97164701, 0.99024990, 1.1806553),
  vec4f(0.64611255, 0.96218201, 0.99089164, 1.2021673),
  vec4f(0.72446174, 0.95302609, 0.99146634, 1.2234333),
  vec4f(0.80130473, 0.94416991, 0.99197767, 1.2444444),
  vec4f(0.87668134, 0.93560432, 0.99242920, 1.2651922),
  vec4f(0.95063050, 0.92732036, 0.99282437, 1.2856692),
  vec4f(1.0231903, 0.91930924, 0.99316649, 1.3058682),
  vec4f(1.0943980, 0.91156239, 0.99345875, 1.3257830),
  vec4f(1.1642900, 0.90407143, 0.99370422, 1.3454078),
  vec4f(1.2329018, 0.89682815, 0.99390585, 1.3647376),
  vec4f(1.3002682, 0.88982458, 0.99406646, 1.3837679),
  vec4f(1.3664231, 0.88305292, 0.99418876, 1.4024949),
  vec4f(1.4313996, 0.87650556, 0.99427533, 1.4209153),
  vec4f(1.4952300, 0.87017511, 0.99432865, 1.4390265),
  vec4f(1.5579458, 0.86405436, 0.99435108, 1.4568262),
  vec4f(1.6195777, 0.85813631, 0.99434486, 1.4743128),
  vec4f(1.6801558, 0.85241414, 0.99431212, 1.4914854),
  vec4f(1.7397093, 0.84688124, 0.99425490, 1.5083432),
  vec4f(1.7982665, 0.84153118, 0.99417513, 1.5248860),
  vec4f(1.8558553, 0.83635771, 0.99407462, 1.5411143),
  vec4f(1.9125026, 0.83135481, 0.99395511, 1.5570286),
  vec4f(1.9682348, 0.82651659, 0.99381822, 1.5726301),
  vec4f(2.0230774, 0.82183737, 0.99366551, 1.5879202),
  vec4f(2.0770554, 0.81731166, 0.99349841, 1.6029008),
  vec4f(2.1301931, 0.81293412, 0.99331831, 1.6175739),
  vec4f(2.1825139, 0.80869961, 0.99312647, 1.6319421),
  vec4f(2.2340410, 0.80460313, 0.99292413, 1.6460081),
  vec4f(2.2847965, 0.80063987, 0.99271239, 1.6597747),
  vec4f(2.3348022, 0.79680516, 0.99249234, 1.6732453),
  vec4f(2.3840792, 0.79309451, 0.99226495, 1.6864232),
  vec4f(2.4326480, 0.78950357, 0.99203116, 1.6993121),
  vec4f(2.4805286, 0.78602815, 0.99179184, 1.7119157),
  vec4f(2.5277402, 0.78266419, 0.99154778, 1.7242380),
  vec4f(2.5743017, 0.77940779, 0.99129974, 1.7362831),
  vec4f(2.6202314, 0.77625517, 0.99104841, 1.7480551),
  vec4f(2.6655471, 0.77320270, 0.99079444, 1.7595584),
  vec4f(2.7102660, 0.77024687, 0.99053843, 1.7707974),
  vec4f(2.7544048, 0.76738431, 0.99028092, 1.7817765),
  vec4f(2.7979798, 0.76461175, 0.99002244, 1.7925003),
  vec4f(2.8410069, 0.76192605, 0.98976346, 1.8029734),
  vec4f(2.8835012, 0.75932420, 0.98950439, 1.8132004),
  vec4f(2.9254779, 0.75680326, 0.98924565, 1.8231859),
  vec4f(2.9669512, 0.75436044, 0.98898759, 1.8329347),
  vec4f(3.0079352, 0.75199304, 0.98873056, 1.8424513),
  vec4f(3.0484436, 0.74969843, 0.98847484, 1.8517405),
  vec4f(3.0884896, 0.74747412, 0.98822072, 1.8608068),
  vec4f(3.1280859, 0.74531769, 0.98796844, 1.8696551),
  vec4f(3.1672452, 0.74322681, 0.98771824, 1.8782898),
  vec4f(3.2059794, 0.74119924, 0.98747032, 1.8867155),
  vec4f(3.2443003, 0.73923283, 0.98722485, 1.8949368),
  vec4f(3.2822193, 0.73732548, 0.98698201, 1.9029582),
  vec4f(3.3197474, 0.73547521, 0.98674194, 1.9107841),
  vec4f(3.3568954, 0.73368009, 0.98650476, 1.9184190),
  vec4f(3.3936737, 0.73193825, 0.98627059, 1.9258671),
  vec4f(3.4300925, 0.73024792, 0.98603953, 1.9331329),
  vec4f(3.4661614, 0.72860737, 0.98581166, 1.9402204),
  vec4f(3.5018901, 0.72701495, 0.98558705, 1.9471339),
  vec4f(3.5372879, 0.72546906, 0.98536578, 1.9538775),
  vec4f(3.5723636, 0.72396816, 0.98514787, 1.9604551),
  vec4f(3.6071259, 0.72251077, 0.98493338, 1.9668708),
  vec4f(3.6415835, 0.72109546, 0.98472235, 1.9731284),
  vec4f(3.6757444, 0.71972087, 0.98451478, 1.9792318),
  vec4f(3.7096167, 0.71838566, 0.98431070, 1.9851846),
  vec4f(3.7432080, 0.71708856, 0.98411012, 1.9909906),
  vec4f(3.7765260, 0.71582835, 0.98391304, 1.9966533),
  vec4f(3.8095778, 0.71460383, 0.98371945, 2.0021763),
  vec4f(3.8423707, 0.71341386, 0.98352935, 2.0075630),
  vec4f(3.8749114, 0.71225735, 0.98334272, 2.0128168),
  vec4f(3.9072066, 0.71113323, 0.98315956, 2.0179410),
  vec4f(3.9392630, 0.71004048, 0.98297982, 2.0229388),
  vec4f(3.9710866, 0.70897811, 0.98280350, 2.0278134),
  vec4f(4.0026838, 0.70794517, 0.98263056, 2.0325678),
  vec4f(4.0340604, 0.70694074, 0.98246097, 2.0372051),
  vec4f(4.0652222, 0.70596394, 0.98229469, 2.0417282),
  vec4f(4.0961748, 0.70501391, 0.98213170, 2.0461400),
  vec4f(4.1269238, 0.70408983, 0.98197195, 2.0504432),
  vec4f(4.1574743, 0.70319090, 0.98181540, 2.0546407),
  vec4f(4.1878316, 0.70231635, 0.98166201, 2.0587350),
  vec4f(4.2180006, 0.70146545, 0.98151174, 2.0627289),
  vec4f(4.2479862, 0.70063747, 0.98136455, 2.0666248),
  vec4f(4.2777932, 0.69983173, 0.98122038, 2.0704252),
  vec4f(4.3074261, 0.69904755, 0.98107920, 2.0741325),
  vec4f(4.3368894, 0.69828430, 0.98094096, 2.0777492),
  vec4f(4.3661875, 0.69754135, 0.98080561, 2.0812774),
  vec4f(4.3953245, 0.69681809, 0.98067310, 2.0847195),
  vec4f(4.4243047, 0.69611396, 0.98054339, 2.0880776),
  vec4f(4.4531319, 0.69542837, 0.98041643, 2.0913538),
  vec4f(4.4818101, 0.69476080, 0.98029217, 2.0945502),
  vec4f(4.5103431, 0.69411072, 0.98017056, 2.0976689),
  vec4f(4.5387344, 0.69347761, 0.98005156, 2.1007117),
  vec4f(4.5669878, 0.69286099, 0.97993512, 2.1036807),
  vec4f(4.5951066, 0.69226039, 0.97982118, 2.1065777),
  vec4f(4.6230943, 0.69167533, 0.97970971, 2.1094045),
  vec4f(4.6509541, 0.69110539, 0.97960066, 2.1121628),
  vec4f(4.6786892, 0.69055012, 0.97949397, 2.1148545),
  vec4f(4.7063028, 0.69000911, 0.97938961, 2.1174812),
  vec4f(4.7337979, 0.68948197, 0.97928753, 2.1200444),
  vec4f(4.7611774, 0.68896829, 0.97918768, 2.1225459),
  vec4f(4.7884443, 0.68846770, 0.97909002, 2.1249872),
  vec4f(4.8156012, 0.68797984, 0.97899451, 2.1273698),
  vec4f(4.8426509, 0.68750435, 0.97890110, 2.1296951),
  vec4f(4.8695961, 0.68704088, 0.97880974, 2.1319646),
  vec4f(4.8964394, 0.68658912, 0.97872040, 2.1341797),
  vec4f(4.9231832, 0.68614872, 0.97863304, 2.1363418),
  vec4f(4.9498300, 0.68571939, 0.97854761, 2.1384521),
  vec4f(4.9763822, 0.68530082, 0.97846407, 2.1405120),
  vec4f(5.0028421, 0.68489271, 0.97838239, 2.1425227),
  vec4f(5.0292119, 0.68449478, 0.97830252, 2.1444855),
  vec4f(5.0554939, 0.68410677, 0.97822443, 2.1464015),
  vec4f(5.0816902, 0.68372839, 0.97814807, 2.1482719),
  vec4f(5.1078028, 0.68335939, 0.97807342, 2.1500979),
  vec4f(5.1338339, 0.68299952, 0.97800043, 2.1518804),
  vec4f(5.1597853, 0.68264853, 0.97792907, 2.1536207),
  vec4f(5.1856591, 0.68230619, 0.97785931, 2.1553198),
  vec4f(5.2114570, 0.68197227, 0.97779110, 2.1569786),
  vec4f(5.2371810, 0.68164655, 0.97772442, 2.1585981),
  vec4f(5.2628327, 0.68132881, 0.97765923, 2.1601794)
);
// END PLANCK LUT
// R2: linear sRGB of B_nu(nu, s*6500 K) for s = g*theta, Y(1) = 1. Below the
// table the source is negligible (Wien); above it the in-band radiance grows
// like T (Rayleigh-Jeans). g is applied only through s: no extra g^3 or g^4.
fn planckRGB(s: f32) -> vec3f {
  if (!(s > 0.05)) { return vec3f(0.0); }
  let x = min(log(s) - PLANCK_LOG_MIN, PLANCK_LOG_SPAN) / PLANCK_LOG_SPAN * f32(PLANCK_N - 1);
  let i = min(i32(floor(x)), PLANCK_N - 2);
  let f = x - f32(i);
  let a = PLANCK_LUT[i];
  let b = PLANCK_LUT[i + 1];
  var Y = exp(mix(a.x, b.x, f));
  if (s > 16.0) { Y *= s / 16.0; }
  return Y * mix(a.yzw, b.yzw, f);
}
const PLANCK_GAIN = 7.5;
// Signed spin: a negative a* is a disk orbiting against the hole's rotation.
fn iscoR(astar0: f32) -> f32 {
  let astar = clamp(astar0, -0.998, 0.998);
  let as2 = astar*astar;
  let Z1 = 1.0 + pow(max(1.0-as2, 0.0), 1.0/3.0)
         * (pow(1.0+astar, 1.0/3.0) + pow(max(1.0-astar, 0.0), 1.0/3.0));
  let Z2 = sqrt(3.0*as2 + Z1*Z1);
  let root = sqrt(max((3.0-Z1)*(3.0+Z1+2.0*Z2), 0.0));
  let rM = select(3.0 + Z2 + root, 3.0 + Z2 - root, astar >= 0.0);
  return rM * 0.5;
}
fn rHorizon(astar0: f32) -> f32 {
  let a = clamp(astar0, -0.998, 0.998)*0.5;
  return 0.5 + sqrt(max(0.25 - a*a, 0.0));
}
fn rPhoton(astar0: f32) -> f32 {
  let astar = clamp(astar0, -0.998, 0.998);
  return 1.0 + cos((2.0/3.0)*acos(clamp(-astar, -1.0, 1.0)));
}
fn kerrOn() -> f32 {
  if (compareMode() > 0.5 && compareMode() < 1.5) { return select(0.0, 1.0, panelB()); }
  return u.jitter_pad.z;
}
fn coneWidth() -> f32 {
  return (2.0 / max(u.camPos_focal.w * max(u.res_time_steps.y, 8.0), 1.0)) * max(length(u.camPos_focal.xyz), 1.0);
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
fn backgroundFoot(dir: vec3f, gain: f32, rMin: f32, foot: f32) -> vec3f {
  let pix = pixAng();
  var lod = log2(max(foot / max(pix, 1e-6), 1.0));
  if (rMin < 1.65) { lod = max(lod, (1.0-smoothstep(1.502, 1.65, rMin))*1.55); }
  lod = min(lod, 8.0);
  var cat = textureSampleLevel(skyTex, skySamp, dir, lod).rgb;
  let t = clamp(foot / 0.052, 0.0, 1.0);
  if (t > 0.08) {
    let meanC = textureSampleLevel(skyTex, skySamp, dir, min(lod + 2.4, 8.0)).rgb;
    cat = mix(cat, meanC, smoothstep(0.08, 1.0, t));
  }
  return cat * skyLimb(rMin) * gain;
}
// A ray that escapes with conserved energy E reaches the camera with unit
// local energy, so the sky is shifted by g = 1/E (gravitational blueshift,
// aberration and headlight effect of a moving observer). Each texel is
// treated as a 5800 K body: I_obs = B_nu(nu, g T) per channel at 610, 550
// and 465 nm, normalized by B_nu(nu, T). Colour is approximate.
fn skyShift(c: vec3f, E: f32) -> vec3f {
  vmSky = true;
  if (u.fx.z < 0.5) { return c; }
  let g = clamp(1.0/max(E, 1e-3), 0.2, 5.0);
  let x = vec3f(4.067, 4.511, 5.335);
  return c * (exp(x) - 1.0) / (exp(x/g) - 1.0);
}
fn recordSky(dir: vec3f, rMin: f32, T: f32, E: f32, kerr: bool) -> vec3f {
  if (useStarPoints && gPointSky) {
    gSky = SkyRay(vec4f(dir, T), rMin, E);
    return vec3f(0.0);
  }
  if (kerr) { return T * skyShift(backgroundFoot(dir, u.rot0_sky.w, rMin, skyFoot(dir, rMin)), E); }
  return T * skyShift(background(dir, u.rot0_sky.w, rMin), E);
}
// Signed axes (s, t, denominator) in WebGPU cubemap layer order. Project the
// derivatives onto the same face even when the neighbouring ray crosses it.
fn skyFaceAxes(face: u32, d: vec3f) -> vec3f {
  switch face {
    case 0u: { return vec3f(-d.z, -d.y, d.x); }
    case 1u: { return vec3f(d.z, -d.y, -d.x); }
    case 2u: { return vec3f(d.x, d.z, d.y); }
    case 3u: { return vec3f(d.x, -d.z, -d.y); }
    case 4u: { return vec3f(d.x, -d.y, d.z); }
    default: { return vec3f(-d.x, -d.y, -d.z); }
  }
}
fn starPixelIntegral(offset: vec2f, sigma: f32) -> f32 {
  let x = (offset.xxyy + vec4f(0.5, -0.5, 0.5, -0.5))/(1.41421356*sigma);
  let t = 1.0/(1.0+0.3275911*abs(x));
  let e = sign(x)*(1.0-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-0.284496736)*t+0.254829592)*t*exp(-x*x));
  return max(0.0, 0.25*(e.x-e.y)*(e.z-e.w));
}
fn resolveStarSky(ray: SkyRay) -> vec3f {
  let d = ray.dirT.xyz;
  let dx = dpdxFine(d);
  let dy = dpdyFine(d);
  if (ray.dirT.w == 0.0) { return vec3f(0.0); }
  let kerr = kerrOn() > 0.5 && u.rot1_physx.w > 0.5;
  let foot = select(0.0, skyFoot(d, ray.closest), kerr);
  let a = abs(d);
  var face = select(5u, 4u, d.z > 0.0);
  if (a.x >= a.y && a.x >= a.z) { face = select(1u, 0u, d.x > 0.0); }
  else if (a.y >= a.z) { face = select(3u, 2u, d.y > 0.0); }
  let p = skyFaceAxes(face, d);
  let invW = 1.0/p.z;
  let st = p.xy*invW;
  let px = skyFaceAxes(face, dx);
  let py = skyFaceAxes(face, dy);
  let gx = (px.xy - st*px.z)*invW;
  let gy = (py.xy - st*py.z)*invW;
  let det = gx.x*gy.y - gx.y*gy.x;
  let area = abs(det)*p.z*p.z*p.z;
  let scale = max(abs(u.flags.y), 0.01);
  let sigma = clamp(0.00044*inverseSqrt(max(area, 1e-12)), 0.65*scale, 1.10*scale);
  let radius = 3.0*sigma + 0.5;
  let spread = abs(gx) + abs(gy);
  let reach = radius*max(spread.x, spread.y);
  let angular = max(length(dx), length(dy));
  // No reliable inverse at a trace discontinuity (shadow, opaque disk, or
  // comparison divider). Keep the conservative lensing filter there.
  let valid = angular < 0.25 && area > 1e-10;
  let resolved = select(0.0, (1.0-smoothstep(0.013, 0.022, reach)) *
    (1.0-smoothstep(0.006, 0.016, foot)), valid);
  let major = select(0.0, max(length(gx), length(gy)), valid);
  let ringLod = (1.0-smoothstep(1.502, 1.65, ray.closest))*1.55;
  var sky = vec3f(0.0);
  if (resolved < 1.0) {
    let footprint = max(major * f32(textureDimensions(skyTex).x)*0.5, foot/max(pixAng(), 1e-6));
    let lod = min(8.0, max(ringLod, log2(max(footprint, 1.0))));
    sky = textureSampleLevel(skyTex, skySamp, d, lod).rgb;
    let mist = smoothstep(0.08, 1.0, foot/0.052);
    if (mist > 0.0) {
      sky = mix(sky, textureSampleLevel(skyTex, skySamp, d, min(lod+2.4, 8.0)).rgb, mist);
    }
  }
  if (resolved > 0.0) {
    let lod = log2(max(1.0, major * f32(textureDimensions(diffuseSky).x)*0.5));
    var points = vec3f(0.0);
    let cell = vec2u(clamp((st+1.0)*64.0, vec2f(0.0), vec2f(127.0)));
    let range = starBins[(face*128u+cell.y)*128u+cell.x].xy;
    if (range.x < range.y) {
      let invJ = mat2x2f(vec2f(gy.y,-gx.y), vec2f(-gy.x,gx.x))*(1.0/det);
      for (var i = range.x; i < range.y; i++) {
        let star = starBins[i];
        let offset = invJ*(st-bitcast<vec2f>(star.xy));
        if (max(abs(offset.x), abs(offset.y)) <= radius) {
          let flux = vec3f(unpack2x16float(star.z), unpack2x16float(star.w).x);
          points += flux*starPixelIntegral(offset, sigma);
        }
      }
    }
    // Radiance is flux per angular pixel. Bound the magnification close
    // to critical curves, where the first-order footprint stops being exact.
    let gain = 1e-6/max(area, 2.316e-7/(scale*scale));
    let diffuse = textureSampleLevel(diffuseSky, skySamp, d, lod).rgb;
    sky = mix(sky, diffuse + points*gain, resolved);
  }
  return ray.dirT.w * skyShift(sky * skyLimb(ray.closest) * u.rot0_sky.w, ray.energy);
}
// Record the first disk layer that is at least 5% opaque.
fn vmNote(R: f32, E: f32, Lz: f32, w: f32) {
  if (vmG < 0.0 && w > 0.05) {
    vmG = diskG(R, E, Lz, 1.0);
    vmOrder = vmCross;
  }
}
fn gPalette(g: f32) -> vec3f {
  let t = clamp(log2(max(g, 1e-3)), -1.0, 1.0);
  let white = vec3f(0.95);
  return select(mix(white, vec3f(0.18, 0.42, 1.0), t), mix(white, vec3f(1.0, 0.16, 0.04), -t), t < 0.0);
}
fn orderPalette(n: f32) -> vec3f {
  if (n < 0.5) { return vec3f(1.0, 0.58, 0.16); }
  if (n < 1.5) { return vec3f(0.16, 0.80, 1.0); }
  return vec3f(1.0, 0.22, 0.92);
}
// False-colour views, shaded by the radiance they replace. Dividing by the
// exposure keeps the palette readable after the final pass scales it back.
fn scienceView(col: vec3f, E: f32) -> vec3f {
  let mode = u.fx.x;
  if (mode < 0.5) { return col; }
  let expo = max(u.fx.w, 1e-4);
  let L = dot(col, vec3f(0.2126, 0.7152, 0.0722));
  let shade = clamp(sqrt(L*expo*2.0), 0.18, 1.0);
  var c = vec3f(0.0);
  if (vmG >= 0.0) {
    c = select(orderPalette(vmOrder), gPalette(vmG), mode < 1.5) * shade;
  } else if (vmSky) {
    c = select(vec3f(0.010, 0.012, 0.020), gPalette(clamp(1.0/max(E, 1e-3), 0.18, 2.15))*0.035, mode < 1.5);
  }
  return c / expo;
}
fn diskIn() -> f32 {
  if (kerrOn() > 0.5) { return iscoR(u.jitter_pad.w); }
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
  let th = acos(clamp(astar, -1.0, 1.0)) / 3.0;
  var x1 = 2.0 * cos(th - PI / 3.0);
  var x3 = -2.0 * cos(th);
  // Refine transcendental roots: WGSL backends can approximate acos/cos.
  x1 -= (x1*x1*x1 - 3.0*x1 + 2.0*astar)/(3.0*x1*x1 - 3.0);
  x3 -= (x3*x3*x3 - 3.0*x3 + 2.0*astar)/(3.0*x3*x3 - 3.0);
  let x2 = -2.0 * astar / (x1 * x3);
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
    if (abs(a) > 1e-6) {
      let r32 = pow(max(R, 0.2), 1.5);
      ut = (r32 + a*sqrtM) / sqrt(max(R*R*R - 1.5*R*R + 2.0*a*sqrtM*r32, 1e-6));
    }
    g = 1.0 / max(ut*(E - Omega*Lz), 1e-4);
    // Cinema keeps its legacy range; Physique evaluates the spectrum at g*theta.
    g = select(clamp(g, 0.18, 2.15), clamp(g, 0.02, 50.0), cinemaLook() < 0.5);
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
// Optional hot spot (flare): a Gaussian blob of disk plasma carried along a
// circular orbit just outside the ISCO. It shares the disk's g, so its
// secondary images and beaming come from the same ray tracing. The orbit
// is sped up five times for display; the coordinate time delay is ignored.
fn hotSpot(pos: vec3f, R: f32, din: f32, time: f32, a: f32) -> f32 {
  if (!hotSpotOn()) { return 0.0; }
  let rs = din + 1.1;
  let dr = R - rs;
  if (abs(dr) > 1.2) { return 0.0; }
  let Omega = 1.0 / (pow(rs, 1.5)/0.70710678118 + a);
  var dphi = atan2(pos.z, pos.x) - 5.0*Omega*time;
  dphi -= 2.0*PI*round(dphi/(2.0*PI));
  let arc = dphi*rs;
  return exp(-(dr*dr)/(2.0*0.22*0.22) - (arc*arc)/(2.0*0.55*0.55));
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
  let footprint = coneWidth()*length(pos - u.camPos_focal.xyz)/max(length(u.camPos_focal.xyz), 1.0);
  let Kfreq = (10.0*8.0/(2.0*PI))/max(R, 0.2);
  let octaveLimit = select(4.0, 6.0, cinemaLook() > 0.5);
  let octaves = clamp(-log2(max(footprint*Kfreq, 1e-6)), 0.0, octaveLimit);
  var a = 0.0;
  if (kerrOn() > 0.5) { a = u.jitter_pad.w*0.5; }
  let n = diskNoise(R, pos.xz, time, a, octaves);
  let F = ntFlux(R, din);
  let temp = pow(max(F/NT_PEAK, 0.0), 0.38);
  var c: vec3f;
  var beam: f32;
  var dens: f32;
  var emis: vec3f;
  if (cinemaLook() > 0.5) {
    c = cinemaDiskColor(R, din, temp, g);
    beam = pow(g, 3.15);
    beam = 0.22 + 1.65 * beam / (1.0 + 0.48*beam);
    let inner = exp(-pow((R - (din+0.10))/0.14, 2.0));
    dens = env * n * (0.32 + 0.95*temp);
    emis = c * beam * (0.10 + 3.4*temp) * (1.0 + 1.35*inner) * 2.7;
  } else {
    // R2: theta = (F/F*)^(1/4), source B_nu(g * theta * 6500 K).
    let theta = pow(max(F / NT_PEAK, 0.0), 0.25);
    dens = env * n;
    emis = PLANCK_GAIN * planckRGB(g * theta);
  }
  let hs = hotSpot(pos, R, din, time, a);
  if (hs > 1e-3) {
    if (cinemaLook() > 0.5) { emis += vec3f(0.92, 0.95, 1.0) * beam * hs * 110.0; }
    else { emis += PLANCK_GAIN * planckRGB(1.6 * g * pow(max(F / NT_PEAK, 0.0), 0.25)) * hs * 3.0; }
    dens += hs * 2.5;
  }
  return vec4f(emis, dens);
}
fn diskAt(pos: vec3f, E: f32, Lz: f32, time: f32, doppler: f32) -> vec4f {
  let R = diskR(pos);
  if (R < diskIn() || R > DISK_OUT) { return vec4f(0.0); }
  return diskAtG(pos, diskG(R, E, Lz, doppler), time);
}
// Up to three traversals, with two layers each. Joined segments accumulate in
// the back layer, which keeps its first point (averaging can enter the ISCO).
fn rcRecord(p: vec3f, a: vec3f, b: vec3f, E: f32, Lz: f32, doppler: f32, kTau: f32, kEmit: f32) {
  let din = diskIn();
  let R = diskR(p);
  if (R < din || R > DISK_OUT || kTau == 0.0) { return; }
  if (diskEnvelope(R, din) < 0.001) { return; }
  var joined = rcCount > 0 && all(a == rcEnd);
  let cinema = cinemaLook() > 0.5;
  if (cinema && joined && rcCount < rcTraversals) {
    let i = rcCount - 1;
    // A broad Gaussian chord can cross multiple filaments. Use another
    // pair of cache samples when there is still room to resolve it.
    if (rcTau[i].z != 0.0 && distance(rcPos[i].zw, p.xz) > 0.04) { joined = false; }
  }
  rcEnd = b;
  if (!joined) { rcCount++; }
  if (!joined && rcCount <= rcTraversals) {
    rcPos[rcCount-1] = vec4f(p.xz, p.xz);
    rcTau[rcCount-1] = vec4f(kTau, kEmit, 0.0, 0.0);
    rcG[rcCount-1] = diskG(R, E, Lz, doppler);
    return;
  }
  let i = min(rcCount, rcTraversals) - 1;
  var t = rcTau[i];
  let w0 = abs(t.z); let w1 = abs(kTau); let w = w0 + w1;
  if (w0 == 0.0) {
    rcPos[i] = vec4f(rcPos[i].xy, p.xz);
    rcBackG[i] = rcG[i];
    if (cinema) { rcBackG[i] = diskG(R, E, Lz, doppler); }
  }
  t.w = (t.w*w0 + kEmit*w1)/w;
  t.z = sign(t.x)*w;
  rcTau[i] = t;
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
fn cinemaHeight(a: vec3f, b: vec3f) -> f32 {
  let R = min(length(mix(a.xz, b.xz, 0.5)), DISK_OUT);
  return max(R, 0.2) * mix(0.01, 0.03, clamp((R-DISK_IN)/(DISK_OUT-DISK_IN), 0.0, 1.0));
}
// Approximate the integral of the unit Gaussian from zero to z, divided
// by sqrt(pi/2). The clip at three scale heights omits 0.27% of the column.
fn gaussianIntegral(z: f32) -> f32 {
  let x = abs(z)*0.70710678118;
  let t = 1.0/(1.0+0.3275911*x);
  let poly = (((((1.061405429*t - 1.453152027)*t) + 1.421413741)*t - 0.284496736)*t + 0.254829592)*t;
  return sign(z)*(1.0 - poly*exp(-x*x));
}
fn cinemaPath(a: vec3f, b: vec3f, span: vec2f, height: f32, column: f32) -> f32 {
  let y0 = mix(a.y, b.y, span.x)/height;
  let y1 = mix(a.y, b.y, span.y)/height;
  let delta = y1-y0;
  var mean: f32;
  if (abs(delta) < 0.05) {
    let mid = 0.5*(y0+y1);
    mean = 0.39894228*exp(-0.5*mid*mid);
  } else {
    mean = 0.5*(gaussianIntegral(y1)-gaussianIntegral(y0))/delta;
  }
  return mean * (column/height) * length(b-a) * (span.y-span.x);
}
fn hitPlane(col: vec3f, T: f32, a: vec3f, b: vec3f, E: f32, Lz: f32, time: f32, doppler: f32, phi: f32, thick: f32) -> vec4f {
  let y0 = a.y; let y1 = b.y;
  var s: f32;
  var path = 0.030;
  if (thick < 1e-4) {
    // Count a shared endpoint on arrival only, never on departure.
    if (!((y0 > 0.0 && y1 <= 0.0) || (y0 < 0.0 && y1 >= 0.0))) { return vec4f(col, T); }
    // The sign test proves the hit is on the segment. Clamp division
    // roundoff at its endpoint, which can exceed 1.0 on Metal.
    s = clamp(y0/(y0-y1), 0.0, 1.0);
  } else {
    let span = slabInterval(y0, y1, thick);
    if (span.y <= span.x) { return vec4f(col, T); }
    s = 0.5*(span.x+span.y);
    // Roundoff at a shared plane endpoint can put the computed crossing
    // outside the segment on Metal. Keep the sample in the clipped slab.
    if (y0 != y1 && y0*y1 <= 0.0) { s = clamp(y0/(y0-y1), span.x, span.y); }
    path = length(b-a)*(span.y-span.x);
  }
  var p = mix(a, b, s);
  p.y = 0.0;
  if (rcTrace) {
    var wrap = 1.0;
    if (cinemaLook() > 0.5) { wrap = 1.0 + 0.18*smoothstep(2.6, 4.0, phi) + 0.40*smoothstep(5.4, 6.6, phi); }
    rcRecord(p, a, b, E, Lz, doppler, path/0.030, wrap);
    return vec4f(col, T);
  }
  let d = diskAt(p, E, Lz, time, doppler);
  if (d.w < 0.0002) { return vec4f(col, T); }
  var tau = d.w * mix(0.55, 1.15, clamp(d.w, 0.0, 1.0));
  tau *= path/0.030;
  if (u.fx.x > 0.5) { vmNote(diskR(p), E, Lz, 1.0 - exp(-tau)); }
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
struct KerrF { dx: vec3f, dp: vec3f }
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
  let dD = 2.0*x;
  let dS = (D*dD + vec3f(0.0, 4.0*a2*x.y, 0.0)) / max(S, 1e-8);
  let dr = (0.5*(dD + dS)) / (2.0*max(r, 1e-8));
  let dden = 4.0*r2*r*dr + vec3f(0.0, 2.0*a2*x.y, 0.0);
  let df = (3.0*r2*dr*den - r2*r*dden) / (den*den);
  let invra = 1.0 / max(ra, 1e-12);
  let invra2 = invra*invra;
  let invr2 = 1.0 / max(r2, 1e-12);
  let nx = r*x.x - a*x.z;
  let nz = r*x.z + a*x.x;
  let dkx = (dr*x.x + vec3f(r, 0.0, -a))*invra - nx*(2.0*r*invra2)*dr;
  let dky = (vec3f(0.0, r, 0.0) - x.y*dr)*invr2;
  let dkz = (dr*x.z + vec3f(a, 0.0, r))*invra - nz*(2.0*r*invra2)*dr;
  let pdk = vec3f(
    dkx.x*p.x + dky.x*p.y + dkz.x*p.z,
    dkx.y*p.x + dky.y*p.y + dkz.y*p.z,
    dkx.z*p.x + dky.z*p.y + dkz.z*p.z
  );
  o.dp = 0.5*Qv*Qv*df + f*Qv*pdk;
  return o;
}
fn kerrVel(x: vec3f, p: vec3f, pt: f32, a: f32) -> vec3f {
  return kerrFlow(x, p, pt, a).dx;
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
struct KerrTrial { x: vec3f, p: vec3f, error: f32, k7: KerrF }
// Dormand-Prince 5(4). The last stage is the flow at the new state (FSAL):
// an accepted step hands it to the next step as k1.
fn kerrStage(x: vec3f, p: vec3f, pt: f32, a: f32, h: f32, dx: vec3f, dp: vec3f) -> KerrF {
  return kerrFlow(x + h*dx, p + h*dp, pt, a);
}
fn kerrTrial(x: vec3f, p: vec3f, pt: f32, a: f32, h: f32, k1: KerrF) -> KerrTrial {
  let k2 = kerrStage(x,p,pt,a,h, 0.2*k1.dx, 0.2*k1.dp);
  let k3 = kerrStage(x,p,pt,a,h, 3.0/40.0*k1.dx + 9.0/40.0*k2.dx, 3.0/40.0*k1.dp + 9.0/40.0*k2.dp);
  let k4 = kerrStage(x,p,pt,a,h, 44.0/45.0*k1.dx - 56.0/15.0*k2.dx + 32.0/9.0*k3.dx,
    44.0/45.0*k1.dp - 56.0/15.0*k2.dp + 32.0/9.0*k3.dp);
  let k5 = kerrStage(x,p,pt,a,h,
    19372.0/6561.0*k1.dx - 25360.0/2187.0*k2.dx + 64448.0/6561.0*k3.dx - 212.0/729.0*k4.dx,
    19372.0/6561.0*k1.dp - 25360.0/2187.0*k2.dp + 64448.0/6561.0*k3.dp - 212.0/729.0*k4.dp);
  let k6 = kerrStage(x,p,pt,a,h,
    9017.0/3168.0*k1.dx - 355.0/33.0*k2.dx + 46732.0/5247.0*k3.dx + 49.0/176.0*k4.dx - 5103.0/18656.0*k5.dx,
    9017.0/3168.0*k1.dp - 355.0/33.0*k2.dp + 46732.0/5247.0*k3.dp + 49.0/176.0*k4.dp - 5103.0/18656.0*k5.dp);
  let xn = x + h*(35.0/384.0*k1.dx + 500.0/1113.0*k3.dx + 125.0/192.0*k4.dx - 2187.0/6784.0*k5.dx + 11.0/84.0*k6.dx);
  let pn = p + h*(35.0/384.0*k1.dp + 500.0/1113.0*k3.dp + 125.0/192.0*k4.dp - 2187.0/6784.0*k5.dp + 11.0/84.0*k6.dp);
  let k7 = kerrFlow(xn, pn, pt, a);
  let ex = h*(71.0/57600.0*k1.dx - 71.0/16695.0*k3.dx + 71.0/1920.0*k4.dx - 17253.0/339200.0*k5.dx + 22.0/525.0*k6.dx - 1.0/40.0*k7.dx);
  let ep = h*(71.0/57600.0*k1.dp - 71.0/16695.0*k3.dp + 71.0/1920.0*k4.dp - 17253.0/339200.0*k5.dp + 22.0/525.0*k6.dp - 1.0/40.0*k7.dp);
  return KerrTrial(xn, pn, max(length(ex)/max(length(x),1.0), length(ep)/max(length(p),1.0)), k7);
}
fn hitKerrDisk(col: vec3f, T: f32, a: vec3f, b: vec3f, da: vec3f, h: f32, E: f32, Lz: f32, time: f32, doppler: f32, fade: f32, thick: f32) -> vec4f {
  // Physique shares the piecewise-linear grey slab with Schwarzschild.
  if (cinemaLook() < 0.5) { return hitPlane(col,T,a,b,E,Lz,time,doppler,0.0,thick); }
  let y0 = a.y; let y1 = b.y;
  if (!cinemaSlabMayHit(a, b)) { return vec4f(col, T); }
  let height = cinemaHeight(a, b);
  let span = slabInterval(y0, y1, 3.0*height);
  if (span.y <= span.x) { return vec4f(col, T); }
  var s = -1.0;
  if (y0*y1 >= 0.0) {
    s = 0.5*(span.x+span.y);
  } else {
    let dy = da.y * h;
    let A = y1 - y0 - dy;
    let Blin = dy;
    let C = y0;
    if (abs(A) < 1e-7) {
      let den = y0 - y1;
      if (den == 0.0) { return vec4f(col, T); }
      s = y0 / den;
    } else {
      let disc = Blin*Blin - 4.0*A*C;
      if (disc >= 0.0) {
        let sq = sqrt(disc);
        let r1 = (-Blin - sq)/(2.0*A);
        let r2 = (-Blin + sq)/(2.0*A);
        let k1 = (r1 >= 0.0) && (r1 <= 1.0);
        let k2 = (r2 >= 0.0) && (r2 <= 1.0);
        if (k1 && k2) { s = min(r1, r2); }
        else if (k1) { s = r1; }
        else if (k2) { s = r2; }
      }
      if (s < 0.0) {
        let den = y0 - y1;
        if (den == 0.0) { return vec4f(col, T); }
        s = y0 / den;
      }
    }
  }
  if (s < 0.0 || s > 1.0) { return vec4f(col, T); }
  var hp = a + s*(h*da) + (s*s)*(b - a - h*da);
  hp.y = 0.0;
  let nearFade = smoothstep(0.9, 2.8, length(hp - u.camPos_focal.xyz));
  if (nearFade < 0.02) { return vec4f(col, T); }
  if (rcTrace) {
    let path = cinemaPath(a, b, span, height, 2.0*thick);
    rcRecord(hp, a, b, E, Lz, doppler, -((path/0.028) * nearFade), fade);
    return vec4f(col, T);
  }
  let d = diskAt(hp, E, Lz, time, doppler);
  if (d.w < 0.0002) { return vec4f(col, T); }
  let path = cinemaPath(a, b, span, height, 2.0*thick);
  let tau = d.w * mix(0.50, 1.05, clamp(d.w, 0.0, 1.0)) * (path/0.028) * nearFade;
  if (u.fx.x > 0.5) { vmNote(diskR(hp), E, Lz, 1.0 - exp(-tau)); }
  return vec4f(col + T * d.xyz * (1.0 - exp(-tau)) * fade, T * exp(-tau));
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
fn kerrRadialRate(x: vec3f, dx: vec3f, a: f32) -> f32 {
  return kerrRadialRateAt(x, dx, a, kerrBLR(x,a));
}
// Same rate for a caller that already holds r = kerrBLR(x, a).
fn kerrRadialRateAt(x: vec3f, dx: vec3f, a: f32, r: f32) -> f32 {
  let r2 = r*r;
  return (r2*dot(x,dx) + a*a*x.y*dx.y) / max(r*(2.0*r2-dot(x,x)+a*a),1e-12);
}
fn kerrDoomed(r: f32, x: vec3f, dx: vec3f, a: f32, E: f32, Lz: f32, Q: f32, rp: f32) -> bool {
  if (r <= rp*1.002) { return true; }
  let dr = kerrRadialRate(x,dx,a);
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
// Cinema jets: a collimated spine along the spin axis with a spin-driven
// helix and outgoing knots. The plasma moves at 0.85c away from the hole;
// the beaming factor 1/(1 - beta mu) brightens and blues the approaching
// jet and dims and reddens the counter-jet. Photons travel along -dx.
fn jetLight(p: vec3f, dx: vec3f, time: f32, astar: f32) -> vec3f {
  let rho = length(p.xz);
  let y = abs(p.y);
  let spine = exp(-rho*rho / max(0.05 + 0.014*y, 0.02));
  let along = smoothstep(0.50, 1.9, y) * exp(-0.065*y);
  let base = spine*along;
  if (base < 1e-4) { return vec3f(0.0); }
  let side = select(-1.0, 1.0, p.y >= 0.0);
  let ang = atan2(p.z, p.x);
  let spinRate = 0.4 + abs(astar);
  let helix = 0.62 + 0.38*sin(2.0*ang - side*sign(astar + 1e-6)*1.7*y + 3.0*spinRate*time);
  let knots = 0.70 + 0.30*sin(1.6*y - 2.4*time);
  let mu = -side*dx.y/max(length(dx), 1e-6);
  let boost = clamp(pow(1.0/(1.0 - 0.85*mu), 2.0), 0.05, 10.0);
  let tint = mix(vec3f(0.62, 0.30, 0.78), vec3f(0.55, 0.80, 1.15), smoothstep(0.3, 2.0, boost));
  return tint * base * helix * knots * boost * 2.4;
}
struct TraceResult { color: vec3f, x: vec3f, p: vec3f, stats: vec4f }
fn traceKerrSky(pos: vec3f, photon: vec4f, dither0: f32, time: f32, doppler: f32, steps: f32, jets: f32, emission: bool) -> TraceResult {
  var col = vec3f(0.0);
  var Tr = 1.0;
  var captured = false;
  let astar = clamp(u.jitter_pad.w, -0.998, 0.998);
  let a = astar * 0.5;
  let rp = rHorizon(astar);
  let rph = rPhoton(astar);
  var x = pos;
  var p = photon.xyz;
  let pt = photon.w;
  let E = pt;
  let Lz = -cross(pos,p).y;
  let vel0 = kerrVel(x, p, pt, a);
  var rMin = kerrBLR(x, a);
  let camR = length(pos);
  let thick = select(0.020, clamp(0.0030*camR, 0.018, 0.040), cinemaLook() > 0.5);
  var nHit = 0;
  var escaped = false;
  let stepBudget = min(640.0,max(96.0,steps*2.0));
  let stepLimit = min(stepBudget, gStepCap);
  // Dormand-Prince is ~3x more accurate than the former Cash-Karp at equal
  // tolerance; 2.5x keeps the former accuracy with fewer steps.
  let tolerance = 2.5*0.0000002*pow(130.0/max(steps,48.0),2.0);
  var nextH = 0.25;
  var attempts = 0.0; var accepted = 0.0; var invalid = false;
  if (!emission && kerrDoomed(rMin, x, vel0, a, E, Lz, kerrCarterQ(x, p, pt, a, E, Lz), rp)) { captured = true; }
  // FSAL: the flow at x, refreshed by each accepted step, unchanged on rejection.
  var first = kerrFlow(x, p, pt, a);
  for (var i = 0; i < 640; i++) {
    if (captured) { break; }
    if (f32(i) >= stepLimit) { break; }
    attempts = f32(i+1);
    let r = kerrBLR(x, a);
    if (r < rp + 0.008) { captured = true; break; }
    rMin = min(rMin, r);
    let dxp = first.dx;
    if (r > 80.0 && dot(x,dxp) > 0.0) { escaped = true; break; }
    let speed = max(length(dxp), 0.15);
    var h = min(nextH,0.22*r/speed);
    if (r < 4.0) { h = min(h,0.10*r/speed); }
    // Horizon distance is radial; azimuthal winding must not shrink this bound.
    let dr = kerrRadialRateAt(x,dxp,a,r);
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
    accepted += 1.0;
    let crossed = (x.y > 0.0 && st.x.y <= 0.0) || (x.y < 0.0 && st.x.y >= 0.0);
    var fade = 1.0;
    if (cinemaLook() > 0.5) { fade = select(select(0.13, 0.28, nHit == 1), 1.0, nHit == 0); }
    if (emission) {
      vmCross = f32(nHit);
      let acc = hitKerrDisk(col, Tr, x, st.x, dxp, h, E, Lz, time, doppler, fade, thick);
      col = acc.xyz; Tr = acc.w;
    }
    if (emission && cinemaLook() > 0.5 && jets > 0.5 && r > rp+0.08) {
      col += Tr * jetLight(st.x, dxp, time, astar) * h;
    }
    if (crossed) {
      if (guidesOn()) {
        let sc = x.y/(x.y - st.x.y);
        let pc = vec3f(mix(x.x, st.x.x, sc), 0.0, mix(x.z, st.x.z, sc));
        noteGuide(kerrBLR(pc, a), pc, f32(nHit), Tr);
      }
      nHit = nHit + 1;
    }
    x = st.x; p = st.p; first = st.k7;
    if (Tr < 0.012) { break; }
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
    let k = mix(68.0, 110.0, clamp(length(u.camPos_focal.xyz)/14.0, 0.0, 1.0));
    let s0 = 1.0 / k;
    let s = max(s0, coneWidth()*0.45);
    let peak = (s0*s0) / max(s*s, 1e-8);
    let d = rMin - rph;
    let pr = peak * (exp(-0.5*(d*d)/(s*s)) + 0.005*exp(-(d*d)/(18.0*s*s)));
    col += paintPhotonRing(pr * 1.12 * limbT, diskT);
  }
  if (escaped && Tr > 0.008) {
    let D = normalize(vel);
    col += recordSky(D, rMin, Tr, E, true);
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
  if (status == 0.0 && stepLimit < stepBudget && attempts >= stepLimit) { gDeferred = true; }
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
  let d = diskAt(pHit, E, Lz, time, doppler);
  if (d.w < 0.0002) { return vec4f(col, T); }
  let tau = d.w * mix(0.55, 1.15, clamp(d.w, 0.0, 1.0)) * (path/0.030);
  if (u.fx.x > 0.5) { vmNote(diskR(pHit), E, Lz, 1.0 - exp(-tau)); }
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
  let p = mix(a, b, a.y/(a.y-b.y));
  return tableApplyHit(col, T, p, E, Lz, time, doppler, phi, b-a);
}
// Schwarzschild resolves the crossings as projected columns. For nearly
// coplanar rays, approximate the foreground chord through the flared disk.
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
  let p = mix(a.xz, b.xz, mix(span.x, span.y, 0.65));
  let path = cinemaPath(a, b, span, height, 0.040) * (1.0-smoothstep(0.015, 0.055, inclination));
  return tableDiskColumn(vec3f(0), 1.0, vec3f(p.x, 0.0, p.y), E, Lz, time, doppler, 0.0, path);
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
          if (guidesOn()) { noteGuide(r, (er * cos(alpha + phi - phi0) + ep * sin(alpha + phi - phi0)) * r, 0.0, T); }
          if (r >= DISK_IN && r <= DISK_OUT) {
            let phiOut = alpha + phi - phi0;
            let wHit = sg * sqrt(max(0.0, e2 - ui0.x * ui0.x * (1.0 - ui0.x)));
            vmCross = 0.0;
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
        if (guidesOn()) { noteGuide(r, (er * cos(alpha + phi - phi1) + ep * sin(alpha + phi - phi1)) * r, 1.0, T); }
        if (r >= DISK_IN && r <= DISK_OUT) {
          let phiOut = alpha + phi - phi1;
          let wHit = -sg * sqrt(max(0.0, e2 - ui1.x * ui1.x * (1.0 - ui1.x)));
          vmCross = 1.0;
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
  if (T > 0.008) { col += recordSky(vel, rMin, T, E, false); }
  return TraceResult(col, point, p, vec4f(2.0, 0.0, 0.0, 0.0));
}

fn traceSchwarzschildSky(pos: vec3f, photon: vec4f, time: f32, doppler: f32, steps: f32, emission: bool) -> TraceResult {
  var vel=kerrVel(pos,photon.xyz,photon.w,0.0);
  let er=normalize(pos); let angular=cross(pos,vel);
  let L=length(angular); let E=photon.w; let Lz=-cross(pos,photon.xyz).y;
  if (L < 2e-5) {
    let inward=dot(pos,vel)<0.0;
    var color=vec3f(0.0);
    if (!inward) { color = recordSky(normalize(vel), length(pos), 1.0, E, false); }
    return TraceResult(color,pos,photon.xyz,vec4f(select(2.0,1.0,inward),0.0,0.0,0.0));
  }
  let ep=normalize(cross(angular,pos));
  var s=vec2f(1.0/length(pos),-dot(vel,er)/L);
  let e2Table=s.y*s.y+s.x*s.x*(1.0-s.x);
  if (tableOn() > 0.5 && (!emission || cinemaLook() > 0.5 || !schEquatorial(er, ep))) {
    return tableSchwarzschildSky(pos, photon, er, ep, s, L, time, doppler, emission);
  }
  let initialOrbitEnergy=dot(s,s)-s.x*s.x*s.x;
  var phi=0.0; var nextH=0.058; var rMin=length(pos); var Tr=1.0;
  var status=0.0; var attempts=0.0; var accepted=0.0;
  let budget=min(640.0,max(96.0,steps*2.0));
  let tolerance=2e-7*pow(130.0/max(steps,48.0),2.0);
  var col=vec3f(0.0); var point=pos; var schCross=0.0;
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
    phi+=h; s=trial.xy; accepted+=1.0;
    rMin=min(rMin,1.0/max(s.x,1e-8));
    let nextPoint=(er*cos(phi)+ep*sin(phi))/max(s.x,1e-8);
    if (emission) {
      vmCross=schCross;
      let acc=schDiskHit(col,Tr,point,nextPoint,E,Lz,time,doppler,phi);
      col=acc.xyz; Tr=acc.w;
    }
    if ((point.y>0.0 && nextPoint.y<=0.0) || (point.y<0.0 && nextPoint.y>=0.0)) {
      if (guidesOn()) {
        let pc=mix(point,nextPoint,point.y/(point.y-nextPoint.y));
        noteGuide(length(pc.xz),pc,schCross,Tr);
      }
      schCross+=1.0;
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
  if (status==2.0 && Tr>0.008) { col += recordSky(normalize(vel), rMin, Tr, E, false); }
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
// Metal can discard or misplace the built-in UNORM packs in a mixed cache
// output. Form the same bit fields explicitly before writing the attachments.
fn rcPackUnorm16(v: vec2f) -> u32 {
  let bits = vec2u(floor(vec2f(0.5) + 65535.0 * clamp(v, vec2f(0.0), vec2f(1.0))));
  return bits.x | (bits.y << 16u);
}
fn rcPackUnorm8(v: vec4f) -> u32 {
  let bits = vec4u(floor(vec4f(0.5) + 255.0 * clamp(v, vec4f(0.0), vec4f(1.0))));
  return bits.x | (bits.y << 8u) | (bits.z << 16u) | (bits.w << 24u);
}
fn rcWrite(col: vec3f) -> CacheOut {
  var layers: array<u32, 6>;
  var emitFront: vec4f;
  var emitBack: vec4f;
  for (var k = 0; k < 3; k++) {
    layers[2*k] = pack2x16float(vec2f(rcG[k], rcTau[k].x));
    layers[2*k+1] = pack2x16float(vec2f(rcBackG[k], rcTau[k].z));
    emitFront[k] = rcTau[k].y;
    emitBack[k] = rcTau[k].w;
  }
  return CacheOut(
    vec4u(pack2x16float(col.rg), pack2x16float(vec2f(col.b, rcRing)),
      rcPackUnorm16(rcPos[0].xy/RC_XZ + 0.5), rcPackUnorm16(rcPos[0].zw/RC_XZ + 0.5)),
    vec4u(rcPackUnorm16(rcPos[1].xy/RC_XZ + 0.5), rcPackUnorm16(rcPos[1].zw/RC_XZ + 0.5),
      rcPackUnorm16(rcPos[2].xy/RC_XZ + 0.5), rcPackUnorm16(rcPos[2].zw/RC_XZ + 0.5)),
    vec4u(layers[0], layers[1], layers[2], layers[3]),
    vec4u(layers[4], layers[5], rcPackUnorm8(emitFront/2.55), rcPackUnorm8(emitBack/2.55)));
}

// One primary ray (or a 2x2 bundle) for a pixel centre in [0,1]^2. In the
// split Kerr path, alpha = -1 marks a ray left unresolved by gStepCap.
fn shadeScene(pixelUv: vec2f) -> vec4f {
  gUvX = pixelUv.x;
  let res = u.res_time_steps.xy;
  let time = u.res_time_steps.z;
  let steps = u.res_time_steps.w;
  let camPos = u.camPos_focal.xyz;
  let focal = u.camPos_focal.w;
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  let lensing = u.rot1_physx.w;
  let doppler = panelDoppler(u.rot2_physy.w);
  let jitter = u.jitter_pad.xy;
  let beta = u.beta_pad.xyz;
  let jets = u.beta_pad.w;

  // Camera coordinates point upward, unlike top-left texture coordinates.
  var uv = panelUv(pixelUv, res, jitter);

  var pos = camPos;
  let nCam = normalize(vec3f(uv, -focal));
  let photon = launchPhoton(nCam, camRot, pos, beta);
  var vel = kerrVel(pos,photon.xyz,photon.w,select(0.0,u.jitter_pad.w*0.5,kerrOn()>0.5));
  let E = photon.w;
  let Lz = -cross(pos,photon.xyz).y;

  var col = vec3f(0.0);
  var Tr = 1.0;

  if (lensing < 0.5) {
    if (abs(vel.y) > 1e-6) {
      let tHit = -pos.y / vel.y;
      if (tHit > 0.0) {
        let hit = pos + vel*tHit;
        noteGuide(length(hit.xz), hit, 0.0, 1.0);
        let acc = hitPlane(col, Tr, pos, hit - vec3f(0.0, sign(pos.y)*1e-4, 0.0), E, Lz, time, doppler, 0.0, 0.0);
        col = acc.xyz; Tr = acc.w;
      }
    }
  } else if (kerrOn() > 0.5) {
    {
      let dither0 = fract(dot(pixelUv*res + jitter*37.0, vec2f(0.06711, 0.005837)));
      if (u.flags.y > 0.0) {
        let px = 2.0 / max(res.y, 8.0);
        var acc = vec3f(0.0);
        for (var k = 0u; k < 4u; k++) {
          let ox = select(-0.25, 0.25, (k & 1u) != 0u);
          let oy = select(-0.25, 0.25, (k & 2u) != 0u);
          let pk = launchPhoton(normalize(vec3f(uv + vec2f(ox, oy)*px, -focal)), camRot, pos, beta);
          acc += traceKerrSky(pos, pk, fract(dither0 + f32(k)*0.37), time, doppler, steps, jets,true).color;
          if (useStarPoints && gPointSky) {
            gBundleSky[k] = gSky;
            gSky.dirT = vec4f(0.0);
          }
        }
        col = acc * 0.25;
      } else {
        col = traceKerrSky(pos, photon, dither0, time, doppler, steps, jets,true).color;
        if (gDeferred) { return vec4f(0.0, 0.0, 0.0, -1.0); }
      }
    }
    return vec4f(scienceView(col, E) + guideLight(), 1.0);
  } else {
    return vec4f(scienceView(traceSchwarzschildSky(pos,photon,time,doppler,steps,true).color, E) + guideLight(),1.0);
  }

  if (Tr>0.008) { col += recordSky(normalize(vel), length(pos), Tr, E, false); }
  return vec4f(scienceView(col, E) + guideLight(), 1.0);
}

@fragment fn fs(inp: FSIn) -> @location(0) vec4f {
  let points = useStarPoints && u.fx.x < 0.5 && arrayLength(&starBins) > 1u;
  gPointSky = points;
  let col = shadeScene(inp.uv);
  if (!points) { return col; }
  var sky = resolveStarSky(gSky);
  if (u.flags.y > 0.0) {
    for (var k = 0u; k < 4u; k++) { sky += 0.25*resolveStarSky(gBundleSky[k]); }
  }
  return vec4f(col.rgb + sky, col.a);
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
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  let lensing = u.rot1_physx.w;
  let doppler = panelDoppler(u.rot2_physy.w);
  let jitter = u.jitter_pad.xy;
  let beta = u.beta_pad.xyz;
  let jets = u.beta_pad.w;

  // Camera coordinates point upward, unlike top-left texture coordinates.
  var uv = panelUv(inp.uv, res, jitter);

  var pos = camPos;
  let nCam = normalize(vec3f(uv, -focal));
  let photon = launchPhoton(nCam, camRot, pos, beta);
  var vel = kerrVel(pos,photon.xyz,photon.w,select(0.0,u.jitter_pad.w*0.5,kerrOn()>0.5));
  let E = photon.w;
  let Lz = -cross(pos,photon.xyz).y;

  var col = vec3f(0.0);
  var Tr = 1.0;

  if (lensing < 0.5) {
    if (abs(vel.y) > 1e-6) {
      let tHit = -pos.y / vel.y;
      if (tHit > 0.0) {
        let hit = pos + vel*tHit;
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
    return col;
  } else {
    return traceSchwarzschildSky(pos,photon,time,doppler,steps,true).color;
  }

  if (Tr>0.008) { col += recordSky(normalize(vel), length(pos), Tr, E, false); }
  return col;
}

fn rcTraceWithSky(inp: FSIn) -> CacheOut {
  let points = useStarPoints && arrayLength(&starBins) > 1u;
  gPointSky = points;
  let col = rcTraceRay(inp);
  if (!points) { return rcWrite(col); }
  return rcWrite(col + resolveStarSky(gSky));
}
@fragment fn fsCacheTrace(inp: FSIn) -> CacheOut {
  return rcTraceWithSky(inp);
}

struct CompactCacheOut {
  @location(0) q0: vec4u,
  @location(1) q1: vec4u,
  @location(2) q2: vec4u,
}
@fragment fn fsCompactCacheTrace(inp: FSIn) -> CompactCacheOut {
  let q = rcTraceWithSky(inp);
  return CompactCacheOut(q.q0, vec4u(q.q1.xy, q.q3.zw), q.q2);
}

fn rcShade(q0: vec4u, q1: vec4u, q2: vec4u, q3: vec4u) -> vec4f {
  let xz = array<u32, 6>(q0.z, q0.w, q1.x, q1.y, q1.z, q1.w);
  let layers = array<u32, 6>(q2.x, q2.y, q2.z, q2.w, q3.x, q3.y);
  let emitFront = unpack4x8unorm(q3.z)*2.55;
  let emitBack = unpack4x8unorm(q3.w)*2.55;
  var acc = vec4f(0.0, 0.0, 0.0, 1.0);
  let time = u.res_time_steps.z;
  for (var k = 0; k < rcTraversals*2; k++) {
    let layer = unpack2x16float(layers[k]);
    if (layer.y == 0.0) { continue; }
    let p = (unpack2x16unorm(xz[k]) - 0.5)*RC_XZ;
    let d = diskAtG(vec3f(p.x, 0.0, p.y), layer.x, time);
    if (d.w >= 0.0002) {
      let emit = select(emitFront[k/2], emitBack[k/2], k % 2 == 1);
      acc = rcLayer(d, layer.y, select(1.0, emit, cinemaLook() > 0.5), acc.xyz, acc.w);
    }
  }
  let terminal = unpack2x16float(q0.y);
  let sky = vec3f(unpack2x16float(q0.x), terminal.x);
  let ring = photonRingLight(terminal.y, acc.w);
  return vec4f(acc.xyz + acc.w*sky + ring, 1.0);
}

@fragment fn fsCacheShade(inp: FSIn, @builtin(position) fragPos: vec4f) -> @location(0) vec4f {
  gUvX = inp.uv.x;
  let px = vec2i(fragPos.xy);
  return rcShade(textureLoad(rcTex0, px, 0), textureLoad(rcTex1, px, 0),
    textureLoad(rcTex2, px, 0), textureLoad(rcTex3, px, 0));
}

@fragment fn fsCompactCacheShade(inp: FSIn, @builtin(position) fragPos: vec4f) -> @location(0) vec4f {
  gUvX = inp.uv.x;
  let px = vec2i(fragPos.xy);
  let q1 = textureLoad(rcTex1, px, 0);
  return rcShade(textureLoad(rcTex0, px, 0), vec4u(q1.xy, 0, 0),
    textureLoad(rcTex2, px, 0), vec4u(0, 0, q1.zw));
}

// Split Kerr tracing. Pass 1 (fsSplit) uses a short attempt budget and
// appends unresolved pixels to a work list; it also counts workgroups for an
// indirect dispatch. Pass 2 (csSplit) retraces only those pixels with the
// full budget, packed in dense workgroups, and stores them in the target.
struct SplitWork { args: array<atomic<u32>, 3>, count: atomic<u32>, items: array<u32> }
@group(2) @binding(0) var<storage, read_write> splitWork: SplitWork;
@group(2) @binding(1) var splitOut: texture_storage_2d<rgba16float, write>;
override splitCap: f32 = 120.0;
@fragment fn fsSplit(inp: FSIn, @builtin(position) fragPos: vec4f) -> @location(0) vec4f {
  gStepCap = splitCap;
  let c = shadeScene(inp.uv);
  if (c.a < 0.0) {
    let index = atomicAdd(&splitWork.count, 1u);
    if (index < arrayLength(&splitWork.items)) {
      if (index % 64u == 0u) { atomicAdd(&splitWork.args[0], 1u); }
      let px = vec2u(fragPos.xy);
      splitWork.items[index] = (px.y << 16u) | px.x;
    }
    return vec4f(0.0, 0.0, 0.0, 1.0);
  }
  return c;
}
@compute @workgroup_size(64) fn csSplit(@builtin(global_invocation_id) id: vec3u) {
  let n = min(atomicLoad(&splitWork.count), arrayLength(&splitWork.items));
  if (id.x >= n) { return; }
  let packed = splitWork.items[id.x];
  let px = vec2u(packed & 0xffffu, packed >> 16u);
  let c = shadeScene((vec2f(px) + 0.5)/u.res_time_steps.xy);
  textureStore(splitOut, vec2i(px), vec4f(c.rgb, 1.0));
}
