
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
// punchy: Blender's AgX "Punchy" look (power 1.35, saturation 1.4) in the
// encoded domain, for the Sun in Cinema: plain AgX cannot show a saturated
// orange or deep red at any exposure.
fn agx(colorIn: vec3f, punchy: bool) -> vec3f {
  const toRec2020 = mat3x3f(
    vec3f(0.6274, 0.0691, 0.0164),
    vec3f(0.3293, 0.9195, 0.0880),
    vec3f(0.0433, 0.0113, 0.8956)
  );
  let fromRec2020 = mat3x3f(
    vec3f(1.6605, -0.1246, -0.0182),
    vec3f(-0.5876, 1.1329, -0.1006),
    vec3f(-0.0728, -0.0083, 1.1187)
  );
  const inset = mat3x3f(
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
  const inputMatrix = inset * toRec2020;
  var color = inputMatrix * colorIn;
  color = max(color, vec3f(1e-10));
  color = log2(color);
  color = clamp((color - minEv) / (maxEv - minEv), vec3f(0.0), vec3f(1.0));
  color = agxContrast(color);
  if (punchy) {
    let l = dot(color, vec3f(0.2126, 0.7152, 0.0722));
    color = vec3f(l) + 1.4*(pow(max(color, vec3f(0.0)), vec3f(1.35)) - vec3f(l));
  }
  color = outset * color;
  color = pow(max(color, vec3f(0.0)), vec3f(2.2));
  color = clamp(fromRec2020 * color, vec3f(0.0), vec3f(1.0));
  color = pow(color, vec3f(1.0/2.2));
  let peak = max(color.r, max(color.g, color.b));
  let luma = dot(color, vec3f(0.2126, 0.7152, 0.0722));
  let t = smoothstep(0.72, 1.0, peak);
  color = mix(color, vec3f(luma), t * 0.55);
  return color;
}
fn acesFilmic(xIn: vec3f) -> vec3f {
  let x = max(xIn, vec3f(0.0));
  let mapped = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  return pow(mapped, vec3f(1.0 / 2.2));
}
fn reinhardTone(xIn: vec3f) -> vec3f {
  let x = max(xIn, vec3f(0.0));
  let mapped = x / (vec3f(1.0) + x);
  return pow(clamp(mapped, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
}
fn ehtFalseColor(xIn: vec3f) -> vec3f {
  let lum = max(dot(max(xIn, vec3f(0.0)), vec3f(0.2126, 0.7152, 0.0722)), 1e-6);
  let v = clamp((log2(lum) + 10.0) / 13.0, 0.0, 1.0);
  let c0 = vec3f(0.01, 0.005, 0.02);
  let c1 = vec3f(0.42, 0.05, 0.16);
  let c2 = vec3f(0.86, 0.28, 0.06);
  let c3 = vec3f(0.99, 0.68, 0.18);
  let c4 = vec3f(1.00, 0.98, 0.88);
  var col = mix(c0, c1, smoothstep(0.0, 0.25, v));
  col = mix(col, c2, smoothstep(0.25, 0.52, v));
  col = mix(col, c3, smoothstep(0.52, 0.80, v));
  col = mix(col, c4, smoothstep(0.80, 1.00, v));
  return col;
}
fn sanitizeHdr(v: vec3f) -> vec3f {
  let finite = (v == v) & (v >= vec3f(0.0)) & (v < vec3f(65000.0));
  return select(vec3f(0.0), v, finite);
}
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  let cc = uv-0.5;
  let r2 = dot(cc,cc);
  var col = sanitizeHdr(textureSample(sceneT, samp, uv).rgb);
  if (fx.z != 0.0) {
    let off = cc*r2*0.015*fx.z;
    col.r = sanitizeHdr(textureSampleLevel(sceneT, samp, uv-off, 0.0).rgb).r;
    col.b = sanitizeHdr(textureSampleLevel(sceneT, samp, uv+off, 0.0).rgb).b;
  }
  if (u.y != 0.0) {
    let b0 = sanitizeHdr(textureSampleLevel(bloomT, samp, uv, 0.0).rgb);
    let b1 = sanitizeHdr(textureSampleLevel(wideT, samp, uv, 0.0).rgb);
    col += (b0*0.36 + b1*0.13)*u.y;
    if (fx.x != 0.0) {
      col += sanitizeHdr(textureSampleLevel(anaT, samp, uv, 0.0).rgb)*vec3f(0.40,0.56,1.00)*0.18*u.y*fx.x;
    }
  }
  var ghosts = vec3f(0.0);
  if (u.y != 0.0 && fx.y > 0.5) {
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
      g.r = textureSampleLevel(ghostT, samp, vec2f(0.5)+p*(k-d), 0.0).r;
      g.g = textureSampleLevel(ghostT, samp, gu, 0.0).g;
      g.b = textureSampleLevel(ghostT, samp, vec2f(0.5)+p*(k+d), 0.0).b;
      ghosts += g*wt[i]*fade;
    }
  }
  col += ghosts*1.15*u.y;
  // u.w = hdr + 4 tone curve + 16 punchy look.
  let look = floor((u.w + 0.5) / 16.0);
  let word = u.w - look * 16.0;
  let tm = floor((word + 0.5) / 4.0);
  let hdr = word - tm * 4.0;
  if (tm < 0.5) {
    col = agx(col*u.x, look > 0.5);
  } else if (tm < 1.5) {
    col = acesFilmic(col*u.x);
  } else if (tm < 2.5) {
    col = reinhardTone(col*u.x);
  } else {
    col = ehtFalseColor(col*u.x);
  }
  if (hdr > 1.5) {
    col = max(col, vec3f(0.0));
    let luma0 = dot(col, vec3f(0.2126, 0.7152, 0.0722));
    col = mix(vec3f(luma0), col, 1.18);
    let Y = pow(clamp(col*220.0/10000.0, vec3f(0.0), vec3f(1.0)), vec3f(0.1593017578125));
    col = pow((0.8359375 + 18.8515625*Y)/(1.0 + 18.6875*Y), vec3f(78.84375));
  } else if (hdr > 0.5) {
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
