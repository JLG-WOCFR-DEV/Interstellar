@group(0) @binding(0) var tex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> u: vec4f;
@group(0) @binding(3) var fine: texture_2d<f32>;
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  // Eight-tap tent reconstruction; the fine level limits undersampling blur.
  let offset = u.xy;
  var c = textureSample(tex, samp, uv + offset*vec2f(-2.0, 0.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f( 0.0,-2.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f( 2.0, 0.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f( 0.0, 2.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f(-1.0,-1.0)).rgb * 2.0;
  c += textureSample(tex, samp, uv + offset*vec2f( 1.0,-1.0)).rgb * 2.0;
  c += textureSample(tex, samp, uv + offset*vec2f(-1.0, 1.0)).rgb * 2.0;
  c += textureSample(tex, samp, uv + offset*vec2f( 1.0, 1.0)).rgb * 2.0;
  return vec4f(mix(textureSample(fine, samp, uv).rgb, c / 12.0, u.z), 1.0);
}
