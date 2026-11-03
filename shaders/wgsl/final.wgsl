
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
// Catmull-Rom in five bilinear taps. Sharper than bilinear when the scene is
// traced below display resolution; the negative lobe is clipped at zero.
fn sceneBicubic(uv: vec2f) -> vec3f {
  let size = vec2f(textureDimensions(sceneT, 0));
  let p = uv*size; let t1 = floor(p - 0.5) + 0.5; let f = p - t1;
  let w0 = f*(-0.5 + f*(1.0 - 0.5*f));
  let w1 = 1.0 + f*f*(-2.5 + 1.5*f);
  let w2 = f*(0.5 + f*(2.0 - 1.5*f));
  let w3 = f*f*(-0.5 + 0.5*f);
  let w12 = w1 + w2;
  let t0 = (t1 - 1.0)/size; let t3 = (t1 + 2.0)/size; let t12 = (t1 + w2/w12)/size;
  let c = textureSample(sceneT, samp, vec2f(t12.x, t0.y)).rgb*(w12.x*w0.y)
        + textureSample(sceneT, samp, vec2f(t0.x, t12.y)).rgb*(w0.x*w12.y)
        + textureSample(sceneT, samp, t12).rgb*(w12.x*w12.y)
        + textureSample(sceneT, samp, vec2f(t3.x, t12.y)).rgb*(w3.x*w12.y)
        + textureSample(sceneT, samp, vec2f(t12.x, t3.y)).rgb*(w12.x*w3.y);
  let w = w12.x*w0.y + w0.x*w12.y + w12.x*w12.y + w3.x*w12.y + w12.x*w3.y;
  return max(c/w, vec3f(0.0));
}
// AgX (Sobotka) keeps the hue of bright warm emission instead of clipping each
// channel to white. The 2.2 decode matches ACES' display convention here; the
// 1.334 gain matches ACES at middle grey.
fn agx(x: vec3f) -> vec3f {
  let inset = mat3x3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051,
                      0.0784335999999992, 0.878468636469772, 0.0784336,
                      0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  let outset = mat3x3f(1.19687900512017, -0.0528968517574562, -0.0529716355144438,
                       -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
                       -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  var v = inset*(x*1.334);
  v = clamp((log2(max(v, vec3f(1e-10))) + 12.47393)/16.5, vec3f(0.0), vec3f(1.0));
  let v2 = v*v; let v4 = v2*v2;
  v = 15.5*v4*v2 - 40.14*v4*v + 31.96*v4 - 6.868*v2*v + 0.4298*v2 + 0.1191*v - 0.00232;
  return pow(max(outset*v, vec3f(0.0)), vec3f(2.2));
}
@fragment fn fs(@location(0) uv: vec2f, @builtin(position) pixel: vec4f) -> @location(0) vec4f {
  let u = post.params;
  let cinema = post.look.x > 0.5;
  let saturation = select(1.18, 1.00, cinema);
  let cc = uv-0.5;
  let r2 = dot(cc,cc);
  let off = cc*r2*0.015*fx.z;
  // Both branches sample in uniform control flow: look and fx are uniforms.
  var col = vec3f(
    textureSample(sceneT, samp, uv-off).r,
    textureSample(sceneT, samp, uv).g,
    textureSample(sceneT, samp, uv+off).b
  );
  if (cinema) {
    col = sceneBicubic(uv);
    if (fx.z > 0.0) { col.r = sceneBicubic(uv-off).r; col.b = sceneBicubic(uv+off).b; }
  }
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
  col = select(aces(col*u.x), agx(col*u.x), cinema);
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
