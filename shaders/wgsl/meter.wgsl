// Exposure meter: 32x18 cells of the accumulated (pre-exposure) image. Each
// cell stores the mean log2 luminance of 4x4 taps and their peak.
@group(0) @binding(0) var tex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  let cell = vec2f(1.0/32.0, 1.0/18.0);
  let origin = uv - 0.5*cell;
  var sumLog = 0.0;
  var peak = 0.0;
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) {
      let c = textureSampleLevel(tex, samp, origin + (vec2f(f32(i), f32(j)) + 0.5)*cell*0.25, 0.0).rgb;
      let L = dot(c, vec3f(0.2126, 0.7152, 0.0722));
      sumLog += log2(max(L, 1e-4));
      peak = max(peak, L);
    }
  }
  return vec4f(sumLog/16.0, peak, 0.0, 1.0);
}
