@group(0) @binding(0) var tex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> u: vec4f;
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  // Dual Kawase: normalized, energy-preserving five-tap reduction.
  let offset = u.xy;
  var c = textureSample(tex, samp, uv).rgb * 4.0;
  c += textureSample(tex, samp, uv + offset*vec2f(-1.0,-1.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f( 1.0,-1.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f(-1.0, 1.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f( 1.0, 1.0)).rgb;
  return vec4f(c * 0.125, 1.0);
}
