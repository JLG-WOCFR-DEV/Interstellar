
@group(0) @binding(0) var prevT: texture_2d<f32>;
@group(0) @binding(1) var curT: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var<uniform> w: vec4f;
fn toYCoCg(c: vec3f) -> vec3f { return vec3f(dot(c, vec3f(0.25,0.5,0.25)), dot(c, vec3f(0.5,0.0,-0.5)), dot(c, vec3f(-0.25,0.5,-0.25))); }
fn fromYCoCg(y: vec3f) -> vec3f { return vec3f(y.x+y.y-y.z, y.x+y.z, y.x-y.y-y.z); }
// Invertible max-channel compression: one bright star does not widen the box.
fn squash(c: vec3f) -> vec3f { return c/(1.0+max(c.r, max(c.g, c.b))); }
fn unsquash(v: vec3f) -> vec3f { let s = clamp(v, vec3f(0.0), vec3f(0.999)); return s/(1.0-max(s.r, max(s.g, s.b))); }
@fragment fn fs(@builtin(position) fc: vec4f, @location(0) uv: vec2f) -> @location(0) vec4f {
  var prev = textureSample(prevT, samp, uv).rgb;
  let cur = textureSample(curT, samp, uv).rgb;
  // Camera motion: no reprojection exists through the lensing, so the previous
  // image is clipped to the variance box of the current 3x3 neighbourhood.
  if(w.y > 0.5){
    let size = vec2i(textureDimensions(curT));
    let q = vec2i(fc.xy);
    var m1 = vec3f(0.0);
    var m2 = vec3f(0.0);
    for(var j=-1;j<=1;j++){ for(var i=-1;i<=1;i++){
      let n = toYCoCg(squash(textureLoad(curT, clamp(q+vec2i(i,j), vec2i(0), size-1), 0).rgb));
      m1 += n; m2 += n*n;
    } }
    m1 /= 9.0;
    let box = 1.25*sqrt(max(m2/9.0 - m1*m1, vec3f(0.0))) + 1e-4;
    let d = toYCoCg(squash(prev)) - m1;
    let a = abs(d)/box;
    let k = max(a.x, max(a.y, a.z));
    prev = unsquash(fromYCoCg(m1 + d/max(k, 1.0)));
  }
  return vec4f(prev*w.x + cur*(1.0-w.x), 1.0);
}
