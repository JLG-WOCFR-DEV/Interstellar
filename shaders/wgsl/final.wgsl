
@group(0) @binding(0) var sceneT: texture_2d<f32>;
@group(0) @binding(1) var bloomT: texture_2d<f32>;
@group(0) @binding(2) var wideT: texture_2d<f32>;
@group(0) @binding(3) var anaT: texture_2d<f32>;
@group(0) @binding(4) var ghostT: texture_2d<f32>;
@group(0) @binding(5) var samp: sampler;
struct FinalUniforms { params: vec4f, look: vec4f }
@group(0) @binding(6) var<uniform> post: FinalUniforms;
@group(0) @binding(7) var<uniform> fx: vec4f;
fn hash12(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.xyx)*0.1031);
  p3 += dot(p3, p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
fn aces(x: vec3f) -> vec3f {
  return (x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14);
}
@fragment fn fs(@location(0) uv: vec2f, @builtin(position) pixel: vec4f) -> @location(0) vec4f {
  let u = post.params;
  let cinema = post.look.x > 0.5;
  let saturation = select(1.18, 1.00, cinema);
  let cc = uv-0.5;
  let r2 = dot(cc,cc);
  let off = cc*r2*0.015*fx.z;
  var col = vec3f(
    textureSample(sceneT, samp, uv-off).r,
    textureSample(sceneT, samp, uv).g,
    textureSample(sceneT, samp, uv+off).b
  );
  col += (textureSample(bloomT, samp, uv).rgb*select(0.38,0.32,cinema) + textureSample(wideT, samp, uv).rgb*select(0.16,0.24,cinema))*u.y;
  col += textureSample(anaT, samp, uv).rgb*vec3f(0.40,0.56,1.00)*0.18*u.y*fx.x;
  var ghosts = vec3f(0.0);
  if (fx.y > 0.5) {
    let p = uv - vec2f(0.5);
    let sc = array<f32,4>(-1.05, -0.73, -0.50, -0.31);
    let ds = array<f32,4>(0.010, 0.007, 0.0045, 0.0030);
    let wt = array<vec3f,4>(
      vec3f(0.090,0.078,0.082),
      vec3f(0.075,0.068,0.074),
      vec3f(0.055,0.052,0.060),
      vec3f(0.038,0.036,0.043)
    );
    for (var i = 0; i < 4; i++) {
      let k = sc[i]; let d = ds[i];
      let gu = vec2f(0.5) + p*k;
      let fade = smoothstep(0.0, 0.22, min(min(gu.x,1.0-gu.x), min(gu.y,1.0-gu.y)));
      var g = vec3f(0.0);
      g.r = textureSample(ghostT, samp, vec2f(0.5)+p*(k-d)).r;
      g.g = textureSample(ghostT, samp, gu).g;
      g.b = textureSample(ghostT, samp, vec2f(0.5)+p*(k+d)).b;
      ghosts += g*wt[i]*fade;
    }
  }
  col += ghosts*1.15*u.y;
  col = aces(col*u.x);
  if (u.w > 1.5) {
    col = max(col, vec3f(0.0));
    let luma0 = dot(col, vec3f(0.2126, 0.7152, 0.0722));
    col = mix(vec3f(luma0), col, saturation);
    let Y = pow(clamp(col*220.0/10000.0, vec3f(0.0), vec3f(1.0)), vec3f(0.1593017578125));
    col = pow((0.8359375 + 18.8515625*Y)/(1.0 + 18.6875*Y), vec3f(78.84375));
  } else if (u.w > 0.5) {
    col = max(col, vec3f(0.0));
    let luma = dot(col, vec3f(0.2126, 0.7152, 0.0722));
    col = mix(vec3f(luma), col, saturation);
  } else {
    col = clamp(col, vec3f(0.0), vec3f(1.0));
    let luma = dot(col, vec3f(0.2126, 0.7152, 0.0722));
    col = mix(vec3f(luma), col, saturation);
    col = pow(max(col, vec3f(0.0)), vec3f(1.03));
  }
  col *= mix(1.0, 1.0 - 0.38*smoothstep(0.18, 0.68, r2), fx.w);
  {
    let lumaG = dot(col, vec3f(0.2126, 0.7152, 0.0722));
    var gAmp = mix(0.0036, 0.0008, smoothstep(0.50, 1.4, lumaG));
    gAmp += 0.004*fx.z;
    let grainPixel = select(uv*vec2f(1920.0,1080.0),pixel.xy,cinema);
    col += (hash12(grainPixel + fract(u.z)*371.0)-0.5)*gAmp;
  }
  return vec4f(col, 1.0);
}
