
@group(0) @binding(0) var tex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> u: vec4f;
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  let t = u.xy;
  let a = textureSample(tex, samp, uv+t*vec2f(-2.0,-2.0)).rgb;
  let b = textureSample(tex, samp, uv+t*vec2f( 0.0,-2.0)).rgb;
  let c = textureSample(tex, samp, uv+t*vec2f( 2.0,-2.0)).rgb;
  let d = textureSample(tex, samp, uv+t*vec2f(-1.0,-1.0)).rgb;
  let e = textureSample(tex, samp, uv+t*vec2f( 1.0,-1.0)).rgb;
  let f = textureSample(tex, samp, uv+t*vec2f(-2.0, 0.0)).rgb;
  let g = textureSample(tex, samp, uv).rgb;
  let h = textureSample(tex, samp, uv+t*vec2f( 2.0, 0.0)).rgb;
  let i = textureSample(tex, samp, uv+t*vec2f(-1.0, 1.0)).rgb;
  let j = textureSample(tex, samp, uv+t*vec2f( 1.0, 1.0)).rgb;
  let k = textureSample(tex, samp, uv+t*vec2f(-2.0, 2.0)).rgb;
  let l = textureSample(tex, samp, uv+t*vec2f( 0.0, 2.0)).rgb;
  let m = textureSample(tex, samp, uv+t*vec2f( 2.0, 2.0)).rgb;
  var col = (a+c+k+m)*0.03125 + (b+f+h+l)*0.0625 + (d+e+i+j)*0.125 + g*0.125;
  // Keep the bloom finite in half floats: unbounded fireflies made the tone map
  // NaN on Metal (Mac branch). 4096 stays far below the f16 limit (65504).
  col = clamp(col, vec3f(0.0), vec3f(4096.0));
  let lum = max(col.r, max(col.g, col.b));
  let th = 6.8;
  let kn = 4.0;
  let softness = clamp((th + kn) - lum, 0.0, 2.0*kn);
  let weight = max(lum - th, 0.0) - (softness*softness)/(4.0*kn + 1e-4);
  col *= max(weight, 0.0) / max(lum, 1e-4);
  col = clamp(col, vec3f(0.0), vec3f(4096.0));
  return vec4f(col, 1.0);
}
