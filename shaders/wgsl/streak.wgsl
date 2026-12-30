
@group(0) @binding(0) var tex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> stage: vec4f;
// The streak that an anamorphic lens draws across what dazzles it (DET10), in a
// texture of its own: few columns, for it is long, and many rows, for it is thin.
// First (stage.x = 0) what is bright enough, averaged over each of its texels;
// then every column receives light from all the others of its row. Last, only the
// rows that outshine those above and below are kept: the disk is so wide that
// its streaks would otherwise lie over the picture as a veil.
const FAINT = 0.10;
const FULL = 0.45;
fn sanitizeHdr(v: vec3f) -> vec3f {
  let finite = (v == v) & (v >= vec3f(0.0)) & (v < vec3f(65000.0));
  return select(vec3f(0.0), v, finite);
}
@fragment fn fs(@builtin(position) pos: vec4f, @location(0) uv: vec2f) -> @location(0) vec4f {
  let size = textureDimensions(tex);
  if (stage.x < 0.5) {
    let taps = ceil(0.5*vec2f(size)*stage.yz);
    var sum = vec3f(0.0);
    var whole = 0.0;
    for (var y = 0.0; y < taps.y; y += 1.0) {
      for (var x = 0.0; x < taps.x; x += 1.0) {
        let at = uv + ((vec2f(x, y) + 0.5)/taps - 0.5)*stage.yz;
        let c = sanitizeHdr(textureSampleLevel(tex, samp, at, 0.0).rgb);
        let lum = max(c.r, max(c.g, c.b));
        // Weighed so that a lone star, however bright, draws nothing.
        sum += c/(1.0 + lum);
        whole += 1.0/(1.0 + lum);
      }
    }
    return vec4f(sum/whole, 1.0);
  }
  let row = i32(pos.y);
  if (stage.x > 1.5) {
    let here = textureLoad(tex, vec2i(pos.xy), 0).rgb;
    var over = vec3f(0.0);
    var under = vec3f(0.0);
    var whole = 0.0;
    for (var k = 3; k < 19; k++) {
      let share = 1.0 - f32(k - 3)/16.0;
      whole += share;
      over += share*textureLoad(tex, vec2i(i32(pos.x), max(row - k, 0)), 0).rgb;
      under += share*textureLoad(tex, vec2i(i32(pos.x), min(row + k, i32(size.y) - 1)), 0).rgb;
    }
    // Slight ridges draw nothing, and the strongest do not blind. Nor do those that
    // barely rise above rows as bright: it is all one glare then, not a source.
    let around = max(over, under)/whole;
    let ridge = max(here - 1.15*around, vec3f(0.0));
    let lum = max(ridge.r, max(ridge.g, ridge.b));
    let alone = smoothstep(0.10, 0.45, lum/max(max(around.r, max(around.g, around.b)), 1e-4));
    return vec4f(ridge*(alone*lum/((lum + FAINT)*(1.0 + lum/FULL))), 1.0);
  }
  var sum = vec3f(0.0);
  var whole = 0.0;
  for (var k = 0; k < i32(size.x); k++) {
    let away = abs(f32(k) + 0.5 - pos.x)*stage.y;
    let share = exp(-away/0.030) + 0.28*exp(-away/0.125);
    whole += share;
    sum += share*textureLoad(tex, vec2i(k, row), 0).rgb;
  }
  return vec4f(sum/whole, 1.0);
}
