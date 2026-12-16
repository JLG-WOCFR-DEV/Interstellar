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

// Spots and plage at surface point n: x = umbra, y = penumbra, z = plage.
fn sunSpots(n: vec3f) -> vec3f {
  var o = vec3f(0.0);
  for (var i = 0; i < 6; i++) {
    let c = SUN_REGION_C[i];
    let d0 = (n - c.xyz)/c.w;
    let m = dot(d0, d0);
    if (m > 16.0) { continue; }
    o.z = max(o.z, exp(-m*0.35));
    let e = SUN_REGION_E[i].xyz;
    for (var k = 0; k < 2; k++) {
      // The leading spot is the larger one.
      let lead = k == 0;
      let R = c.w*select(0.23, 0.36, lead);
      let at = normalize(c.xyz + e*c.w*select(-0.9, 0.85, lead));
      let q = length(n - at)/R;
      if (q > 1.2) { continue; }
      o.x = max(o.x, 1.0 - smoothstep(0.38, 0.48, q));
      o.y = max(o.y, 1.0 - smoothstep(0.9, 1.05, q));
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

// Surface radiance at point n seen at cosine mu.
fn sunSurface(n: vec3f, mu: f32) -> vec3f {
  let sp = sunSpots(n);
  if (cinemaLook() < 0.5) {
    let T = mix(mix(SUN_TEFF, SUN_T_PENUMBRA, sp.y), SUN_T_UMBRA, sp.x);
    // Faculae: bright only towards the limb.
    let fac = 1.0 + 0.35*sp.z*(1.0 - sp.y)*(1.0 - mu)*(1.0 - mu);
    return sunBlackbody(T)*sunLimb(mu)*fac*3.0*SUN_GAIN_WHITE;
  }
  var h = 0.62 + 0.55*sp.z;
  h = mix(h, 0.30, sp.y*0.75);
  h = mix(h, 0.03, sp.x*0.9);
  h *= 0.66 + 0.34*mu + 0.55*pow(1.0 - mu, 5.0);
  return sunRamp(h)*1.35*SUN_GAIN_CINEMA;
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

@fragment fn fsSun(inp: FSIn) -> @location(0) vec4f {
  let res = u.res_time_steps.xy;
  let camPos = u.camPos_focal.xyz;
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  // Camera coordinates point upward, unlike top-left texture coordinates.
  var uv = (vec2f(inp.uv.x, 1.0 - inp.uv.y)*2.0 - 1.0) + u.jitter_pad.xy;
  uv.x *= res.x/res.y;
  let d = normalize(camRot*normalize(vec3f(uv, -u.camPos_focal.w)));

  // Closest approach of the ray to the centre, and the pixel's width there:
  // the limb is filtered analytically, also while the camera moves.
  let b = dot(camPos, d);
  let x = length(camPos - b*d);
  let foot = max(-b, 1e-3)*pixAng();
  let cover = select(0.0, clamp((1.0 - x)/foot + 0.5, 0.0, 1.0), b < 0.0);

  var col = vec3f(0.0);
  if (cover > 0.0) {
    let q = max(b*b - dot(camPos, camPos) + 1.0, 0.0);
    let n = normalize(camPos + d*(-b - sqrt(q)));
    col = sunSurface(n, max(-dot(n, d), 0.0))*cover;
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
