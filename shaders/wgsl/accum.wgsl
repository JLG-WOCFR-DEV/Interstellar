
@group(0) @binding(0) var prevT: texture_2d<f32>;
@group(0) @binding(1) var curT: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var<uniform> w: vec4f;
fn sanitizeHdr(v: vec3f) -> vec3f {
  let finite = (v == v) & (v >= vec3f(0.0)) & (v < vec3f(65000.0));
  return select(vec3f(0.0), v, finite);
}
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  let prev = sanitizeHdr(textureSample(prevT, samp, uv).rgb);
  let cur = sanitizeHdr(textureSample(curT, samp, uv).rgb);
  let c = prev*w.x + cur*(1.0-w.x);
  return vec4f(c, 1.0);
}
