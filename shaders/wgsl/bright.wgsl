
@group(0) @binding(0) var tex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> u: vec4f;
fn sanitizeHdr(v: vec3f) -> vec3f {
  let finite = (v == v) & (v >= vec3f(0.0)) & (v < vec3f(65000.0));
  return select(vec3f(0.0), v, finite);
}
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  let t = u.xy;
  let a = sanitizeHdr(textureSample(tex, samp, uv+t*vec2f(-2.0,-2.0)).rgb);
  let b = sanitizeHdr(textureSample(tex, samp, uv+t*vec2f( 0.0,-2.0)).rgb);
  let c = sanitizeHdr(textureSample(tex, samp, uv+t*vec2f( 2.0,-2.0)).rgb);
  let d = sanitizeHdr(textureSample(tex, samp, uv+t*vec2f(-1.0,-1.0)).rgb);
  let e = sanitizeHdr(textureSample(tex, samp, uv+t*vec2f( 1.0,-1.0)).rgb);
  let f = sanitizeHdr(textureSample(tex, samp, uv+t*vec2f(-2.0, 0.0)).rgb);
  let g = sanitizeHdr(textureSample(tex, samp, uv).rgb);
  let h = sanitizeHdr(textureSample(tex, samp, uv+t*vec2f( 2.0, 0.0)).rgb);
  let i = sanitizeHdr(textureSample(tex, samp, uv+t*vec2f(-1.0, 1.0)).rgb);
  let j = sanitizeHdr(textureSample(tex, samp, uv+t*vec2f( 1.0, 1.0)).rgb);
  let k = sanitizeHdr(textureSample(tex, samp, uv+t*vec2f(-2.0, 2.0)).rgb);
  let l = sanitizeHdr(textureSample(tex, samp, uv+t*vec2f( 0.0, 2.0)).rgb);
  let m = sanitizeHdr(textureSample(tex, samp, uv+t*vec2f( 2.0, 2.0)).rgb);
  var col = (a+c+k+m)*0.03125 + (b+f+h+l)*0.0625 + (d+e+i+j)*0.125 + g*0.125;
  let lum = max(col.r, max(col.g, col.b));
  let th = 6.8;
  let kn = 4.0;
  let softness = clamp((th + kn) - lum, 0.0, 2.0*kn);
  let weight = max(lum - th, 0.0) - (softness*softness)/(4.0*kn + 1e-4);
  col *= max(weight, 0.0) / max(lum, 1e-4);
  return vec4f(sanitizeHdr(col), 1.0);
}
