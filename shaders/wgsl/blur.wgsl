
@group(0) @binding(0) var tex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> dir: vec4f;
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  var c = textureSample(tex, samp, uv).rgb*0.227027;
  c += (textureSample(tex, samp, uv+dir.xy*1.3846).rgb + textureSample(tex, samp, uv-dir.xy*1.3846).rgb)*0.3162162;
  c += (textureSample(tex, samp, uv+dir.xy*3.2308).rgb + textureSample(tex, samp, uv-dir.xy*3.2308).rgb)*0.0702702;
  return vec4f(c, 1.0);
}
