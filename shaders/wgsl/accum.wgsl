
@group(0) @binding(0) var prevT: texture_2d<f32>;
@group(0) @binding(1) var curT: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var<uniform> w: vec4f;
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  let c = textureSample(prevT, samp, uv).rgb*w.x + textureSample(curT, samp, uv).rgb*(1.0-w.x);
  return vec4f(c, 1.0);
}
