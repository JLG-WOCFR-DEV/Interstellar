
@group(0) @binding(0) var sceneT: texture_2d<f32>;
@group(0) @binding(1) var bloomT: texture_2d<f32>;
@group(0) @binding(2) var wideT: texture_2d<f32>;
@group(0) @binding(3) var anaT: texture_2d<f32>;
@group(0) @binding(4) var ghostT: texture_2d<f32>;
@group(0) @binding(5) var samp: sampler;
@group(0) @binding(6) var<uniform> u: vec4f;
@group(0) @binding(7) var<uniform> fx: vec4f;
@group(0) @binding(8) var veilT: texture_2d<f32>;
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
fn agx(colorIn: vec3f, punchy: bool, film: f32) -> vec3f {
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
  color = mix(color, vec3f(luma), t * mix(0.55, 0.10, film));
  // On film the bright gas is gold, and the hottest burns out to a yellow cream.
  let gold = mix(vec3f(1.065, 1.035, 0.955), vec3f(1.035, 1.045, 1.06), smoothstep(0.80, 0.95, luma));
  color *= mix(vec3f(1.0), gold, film*smoothstep(0.55, 0.95, peak));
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
// An overexposed film. Its layers fill up one after the other, red first: the
// thin gas stays orange, the edge of the bright one turns red, its heart burns
// out to a yellow cream. The haze of the lens lies over all, cold as the base.
fn burntFilm(xIn: vec3f, haze: f32) -> vec3f {
  let x = max(xIn, vec3f(0.0));
  let lead = (x.r - x.b)/max(max(x.r, x.b), 1e-4);
  let warm = max(lead, 0.0);
  let soft = mix(x, vec3f(dot(x, vec3f(0.40, 0.45, 0.15))), 0.16);
  var c = (1.0 - exp(-soft*mix(vec3f(2.6, 2.9, 3.4), vec3f(4.2, 2.9, 2.6), smoothstep(-0.3, 0.3, lead))))*mix(vec3f(1.0), vec3f(1.0, 0.965, 0.62), warm);
  // A toe keeps the shadows deep under the haze.
  c *= c/(c + 0.012);
  let fog = vec3f(0.0045, 0.0072, 0.0115) + (1.0 - exp(-haze))*vec3f(0.125, 0.160, 0.225);
  c = fog + (1.0 - fog)*c;
  return pow(c, vec3f(1.0/2.2));
}
// The Pillars of Creation: a film with deep shadows and clean colours.
fn pillarFilm(x: vec3f) -> vec3f {
  let film = pow(1.0 - exp(-2.0*max(x, vec3f(0.0))), vec3f(1.0/2.2));
  return mix(film, film*film*(3.0 - 2.0*film), 0.65);
}
fn sound(v: vec4f) -> vec4f { return vec4f(sanitizeHdr(v.rgb), sanitizeHdr(v.aaa).r); }
// A bloom level through a cubic B-spline: a plain bilinear read shows its
// coarse grid once the glow is pushed this far.
fn splined(level: texture_2d<f32>, uv: vec2f) -> vec4f {
  let size = vec2f(textureDimensions(level));
  let at = uv*size - 0.5;
  let f = fract(at);
  let i = at - f + 0.5;
  let g = 1.0 - f;
  let w0 = g*g*g/6.0;
  let w1 = 2.0/3.0 - 0.5*f*f*(2.0 - f);
  let w3 = f*f*f/6.0;
  let w2 = 1.0 - w0 - w1 - w3;
  let lo = w0 + w1;
  let hi = w2 + w3;
  let p = (i - 1.0 + w1/lo)/size;
  let q = (i + 1.0 + w3/hi)/size;
  return lo.x*lo.y*sound(textureSampleLevel(level, samp, p, 0.0))
    + hi.x*lo.y*sound(textureSampleLevel(level, samp, vec2f(q.x, p.y), 0.0))
    + lo.x*hi.y*sound(textureSampleLevel(level, samp, vec2f(p.x, q.y), 0.0))
    + hi.x*hi.y*sound(textureSampleLevel(level, samp, q, 0.0));
}
// Its glow, warm and close around the gas: a spiral of taps moved by up to
// half a texel, which leaves a grain instead of a grid.
fn burntHalo(uv: vec2f, wide: vec3f) -> vec3f {
  let texel = 1.0/vec2f(textureDimensions(wideT));
  let seed = uv*vec2f(1973.0, 1409.0);
  let at = uv + texel*(fract(sin(vec2f(dot(seed, vec2f(12.9898, 78.233)), dot(seed, vec2f(39.346, 11.135))))*43758.547) - 0.5);
  var halo = 2.0*wide;
  for (var k = 0; k < 8; k++) {
    let turn = f32(k)*2.3999632;
    let r = 0.027*sqrt((f32(k) + 0.5)/8.0);
    halo += sanitizeHdr(textureSampleLevel(wideT, samp, at + r*vec2f(0.5625*cos(turn), sin(turn)), 0.0).rgb);
  }
  return halo*vec3f(1.0, 0.50, 0.44)*0.070;
}
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  let cc = uv-0.5;
  let r2 = dot(cc,cc);
  // u.w = hdr + 4 tone curve + 16 punchy look + 32 film, in hundredths, 200
  // more on an overexposed film.
  let stock = floor((u.w + 0.5)/32.0)*0.01;
  let burn = stock > 1.5;
  let film = select(stock, stock - 2.0, burn);
  var col = sanitizeHdr(textureSample(sceneT, samp, uv).rgb);
  if (fx.z != 0.0) {
    let off = cc*r2*0.015*fx.z;
    col.r = sanitizeHdr(textureSampleLevel(sceneT, samp, uv-off, 0.0).rgb).r;
    col.b = sanitizeHdr(textureSampleLevel(sceneT, samp, uv+off, 0.0).rgb).b;
  }
  if (burn) {
    // Far views open up (below): the pale stars less than the gas.
    let pale = 1.0 - smoothstep(0.1, 0.5, (col.r - col.b)/max(max(col.r, col.b), 1e-4));
    col *= mix(1.0, 0.35, pale*(1.0 - film));
  }
  var haze = 0.0;
  if (u.y != 0.0) {
    var b0: vec3f;
    var b1: vec3f;
    if (burn) {
      b0 = splined(bloomT, uv).rgb;
      b1 = splined(wideT, uv).rgb;
    } else {
      b0 = sanitizeHdr(textureSampleLevel(bloomT, samp, uv, 0.0).rgb);
      b1 = sanitizeHdr(textureSampleLevel(wideT, samp, uv, 0.0).rgb);
    }
    col += (b0*0.36 + b1*0.13)*u.y;
    if (film > 0.0 && !burn) {
      // Halation around the burnt gas, and the haze a lens spreads over all.
      let veil = sanitizeHdr(textureSampleLevel(veilT, samp, uv, 0.0).rgb);
      let all = sanitizeHdr(textureSampleLevel(veilT, samp, vec2f(0.25, 0.70), 0.0).rgb
        + textureSampleLevel(veilT, samp, vec2f(0.75, 0.70), 0.0).rgb
        + textureSampleLevel(veilT, samp, vec2f(0.50, 0.30), 0.0).rgb);
      // The wide bloom has the grain of its small texture: smooth it here.
      var halo = 2.0*b1;
      for (var k = 0; k < 6; k++) {
        let turn = f32(k)*1.0471976;
        halo += textureSampleLevel(wideT, samp, uv + 0.016*vec2f(0.5625*cos(turn), sin(turn)), 0.0).rgb;
      }
      let haze = 0.75*veil + 0.055*all;
      col += film*u.y*(sanitizeHdr(halo)*vec3f(1.0, 0.64, 0.34)*0.085 + mix(haze, vec3f(dot(haze, vec3f(0.3333))), 0.85)*vec3f(0.96, 0.94, 1.06)*0.24);
    }
    if (burn) {
      // Far, a pale and wide glow too: the veil's alpha (bloom-down.wgsl).
      let veil = splined(veilT, uv);
      let pale = (1.0 - film)*veil.a*vec3f(0.80, 0.76, 0.86)*0.20;
      col += (burntHalo(uv, b1) + pale)*u.y*mix(4.0, 1.0, film);
      haze = dot(veil.rgb, vec3f(0.30, 0.50, 0.20))*u.y;
    }
    if (fx.x != 0.0) {
      // Over the dark sky only: blue light on the orange gas would stain it purple.
      let lit = max(col.r, max(col.g, col.b))*u.x/0.004;
      col += dot(splined(anaT, uv).rgb, vec3f(0.3333))*vec3f(0.22, 0.50, 1.00)*16.0*u.y*fx.x/(1.0 + lit*lit);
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
  let word = (u.w + 0.5) % 16.0 - 0.5;
  let punchy = fract((u.w + 0.5)/32.0) >= 0.5;
  let tm = floor((word + 0.5) / 4.0);
  let hdr = word - tm * 4.0;
  let shone = dot(col, vec3f(0.2126, 0.7152, 0.0722))*u.x;
  if (burn && tm < 2.5) {
    // Far views are shot darker than those among the gas: open up.
    let open = u.x*mix(4.6, 1.0, film);
    col = burntFilm(col*open, mix(9.0, 2.2, film)*haze*open);
  } else if (fx.y < -0.5 && tm < 0.5) {
    col = pillarFilm(col*u.x);
  } else if (tm < 0.5) {
    col = agx(col*u.x, punchy, film);
  } else if (tm < 1.5) {
    col = acesFilmic(col*u.x);
  } else if (tm < 2.5) {
    col = reinhardTone(col*u.x);
  } else {
    col = ehtFalseColor(col*u.x);
  }
  // On an HDR screen what the curve squeezed under white goes above it again,
  // up to three times as bright.
  if (tm < 2.5) { col *= 1.0 + select(0.0, 0.65, hdr > 0.5)*smoothstep(0.35, 4.5, shone); }
  if (hdr > 1.5) {
    col = max(col, vec3f(0.0));
    let luma0 = dot(col, vec3f(0.2126, 0.7152, 0.0722));
    col = max(mix(vec3f(luma0), col, 1.18), vec3f(0.0));
    // PQ codes linear light in BT.2020 primaries, with white at 203 nits.
    col = mat3x3f(vec3f(0.6274, 0.0691, 0.0164), vec3f(0.3293, 0.9195, 0.0880),
      vec3f(0.0433, 0.0113, 0.8956))*pow(col, vec3f(2.2));
    let Y = pow(clamp(col*203.0/10000.0, vec3f(0.0), vec3f(1.0)), vec3f(0.1593017578125));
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
  // Saturation and grain come after the curve: without HDR, white stays white.
  if (hdr < 0.5) { col = clamp(col, vec3f(0.0), vec3f(1.0)); }
  return vec4f(col, 1.0);
}
