
@group(0) @binding(0) var sceneT: texture_2d<f32>;
@group(0) @binding(1) var bloomT: texture_2d<f32>;
@group(0) @binding(2) var wideT: texture_2d<f32>;
@group(0) @binding(3) var anaT: texture_2d<f32>;
@group(0) @binding(4) var ghostT: texture_2d<f32>;
@group(0) @binding(5) var samp: sampler;
@group(0) @binding(6) var<uniform> u: vec4f;
@group(0) @binding(7) var<uniform> fx: vec4f;
fn hash12(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.xyx)*0.1031);
  p3 += dot(p3, p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
// AgX minimal (Filament / Blender inset, three.js constants). The sigmoid is
// display-encoded (about gamma 2.2): linearize it for the linear Rec.2020→sRGB
// matrix, then re-encode, since this pass writes the framebuffer signal.
// The shoulder mix pulls highlights toward neutral and leaves midtones alone.
fn agxContrast(x: vec3f) -> vec3f {
  let x2 = x * x;
  let x4 = x2 * x2;
  return 15.5 * x4 * x2
       - 40.14 * x4 * x
       + 31.96 * x4
       - 6.868 * x2 * x
       + 0.4298 * x2
       + 0.1191 * x
       - 0.00232;
}
fn agx(colorIn: vec3f) -> vec3f {
  let toRec2020 = mat3x3f(
    vec3f(0.6274, 0.0691, 0.0164),
    vec3f(0.3293, 0.9195, 0.0880),
    vec3f(0.0433, 0.0113, 0.8956)
  );
  let fromRec2020 = mat3x3f(
    vec3f(1.6605, -0.1246, -0.0182),
    vec3f(-0.5876, 1.1329, -0.1006),
    vec3f(-0.0728, -0.0083, 1.1187)
  );
  let inset = mat3x3f(
    vec3f(0.856627153315983, 0.137318972929847, 0.11189821299995),
    vec3f(0.0951212405381588, 0.761241990602591, 0.0767994186031903),
    vec3f(0.0482516061458583, 0.101439036467562, 0.811302368396859)
  );
  let outset = mat3x3f(
    vec3f(1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
    vec3f(-0.11060664309660323, 1.157823702216272, -0.11060664309660294),
    vec3f(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405)
  );
  let minEv = -12.47393;
  let maxEv = 4.026069;
  var color = inset * (toRec2020 * colorIn);
  color = max(color, vec3f(1e-10));
  color = log2(color);
  color = clamp((color - minEv) / (maxEv - minEv), vec3f(0.0), vec3f(1.0));
  color = outset * agxContrast(color);
  color = pow(max(color, vec3f(0.0)), vec3f(2.2));
  color = clamp(fromRec2020 * color, vec3f(0.0), vec3f(1.0));
  color = pow(color, vec3f(1.0/2.2));
  let peak = max(color.r, max(color.g, color.b));
  let luma = dot(color, vec3f(0.2126, 0.7152, 0.0722));
  let t = smoothstep(0.72, 1.0, peak);
  color = mix(color, vec3f(luma), t * 0.55);
  return color;
}
// Catmull-Rom in five bilinear taps (from the Mac branch, AG6): sharper than
// bilinear when the scene is traced below display resolution. The negative
// lobe is clipped at zero; at scale 1 it returns the texel.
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
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  let cc = uv-0.5;
  let r2 = dot(cc,cc);
  let off = cc*r2*0.015*fx.z;
  // fx is uniform: both branches keep textureSample in uniform control flow.
  var col = sceneBicubic(uv);
  if (fx.z > 0.0) { col.r = sceneBicubic(uv-off).r; col.b = sceneBicubic(uv+off).b; }
  col += (textureSample(bloomT, samp, uv).rgb*0.38 + textureSample(wideT, samp, uv).rgb*0.16)*u.y;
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
  col = agx(col*u.x);
  if (u.w > 1.5) {
    col = max(col, vec3f(0.0));
    let luma0 = dot(col, vec3f(0.2126, 0.7152, 0.0722));
    col = mix(vec3f(luma0), col, 1.18);
    let Y = pow(clamp(col*220.0/10000.0, vec3f(0.0), vec3f(1.0)), vec3f(0.1593017578125));
    col = pow((0.8359375 + 18.8515625*Y)/(1.0 + 18.6875*Y), vec3f(78.84375));
  } else if (u.w > 0.5) {
    col = max(col, vec3f(0.0));
    let luma = dot(col, vec3f(0.2126, 0.7152, 0.0722));
    col = mix(vec3f(luma), col, 1.18);
  } else {
    col = clamp(col, vec3f(0.0), vec3f(1.0));
    let luma = dot(col, vec3f(0.2126, 0.7152, 0.0722));
    col = mix(vec3f(luma), col, 1.18);
    col = pow(max(col, vec3f(0.0)), vec3f(1.03));
  }
  col *= mix(1.0, 1.0 - 0.38*smoothstep(0.18, 0.68, r2), fx.w);
  {
    let lumaG = dot(col, vec3f(0.2126, 0.7152, 0.0722));
    var gAmp = mix(0.0036, 0.0008, smoothstep(0.50, 1.4, lumaG));
    gAmp += 0.004*fx.z;
    col += (hash12(uv*vec2f(1920.0,1080.0) + fract(u.z)*371.0)-0.5)*gAmp;
  }
  return vec4f(col, 1.0);
}
