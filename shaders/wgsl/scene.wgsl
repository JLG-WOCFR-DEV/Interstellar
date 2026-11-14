
struct U {
  res_time_steps: vec4f,
  camPos_focal: vec4f,
  rot0_sky: vec4f,
  rot1_physx: vec4f,
  rot2_physy: vec4f,
  jitter_pad: vec4f,
  beta_pad: vec4f,
  flags: vec4f,
}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var skyTex: texture_2d<f32>;
@group(0) @binding(10) var starPoints: texture_2d<f32>;
@group(0) @binding(11) var faintSky: texture_2d<f32>;
@group(0) @binding(12) var<uniform> upscale: vec4f;
@group(0) @binding(2) var skySamp: sampler;
@group(0) @binding(3) var deflTex: texture_2d<f32>;
@group(0) @binding(4) var apsisTex: texture_2d<f32>;
@group(0) @binding(5) var invTex: texture_2d<f32>;
@group(0) @binding(7) var diskMaterial: texture_2d<f32>;
struct FSIn { @location(0) uv: vec2f }
// Only the fragment entry defers sky shading. Diagnostic/compute callers
// keep the original tracer contract, and Physics keeps its original filter.
var<private> deferSky: bool = false;
var<private> skyDirection: array<vec3f,4>;
var<private> skyWeight: array<f32,4>;
var<private> skyClosest: array<f32,4>;
var<private> skyKerr: array<bool,4>;
var<private> skyIndex: i32 = 0;
var<private> pointCompensation: f32 = 1.0;

const PI = 3.14159265358979;
const RS = 1.0;
const DISK_IN = 3.0;
const DISK_OUT = 9.0;
const NT_PEAK = 0.00091671575;
const SCH_MU = 4.0/27.0;
const SQRT_2_3 = 0.816496580927726;
const SQRT_1_3 = 0.5773502691896257;

fn cinemaLook() -> f32 {
  return u.flags.z;
}
fn tableOn() -> f32 {
  return u.flags.w;
}
fn hash12(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.xyx)*0.1031);
  p3 += dot(p3, p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
fn vnoise(x: vec2f) -> f32 {
  let i = floor(x); var f = fract(x);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2f(1.0,0.0)), f.x),
             mix(hash12(i+vec2f(0.0,1.0)), hash12(i+vec2f(1.0,1.0)), f.x), f.y);
}
fn fbm(x0: vec2f) -> f32 {
  var v = 0.0; var a = 0.55; var x = x0;
  let m = mat2x2f(vec2f(1.6, 1.2), vec2f(-1.2, 1.6));
  for (var i = 0; i < 3; i++) { v += a*vnoise(x); x = m*x; a *= 0.5; }
  return v;
}
fn background(sky: texture_2d<f32>, dir: vec3f, gain: f32, rMin: f32) -> vec3f {
  let pole = smoothstep(0.82, 0.995, abs(dir.y));
  var lon = atan2(dir.z, dir.x);
  lon = mix(lon, 0.0, pole);
  let lat = asin(clamp(dir.y, -1.0, 1.0));
  let uv = vec2f(lon/(2.0*PI), 0.5 - lat/PI);
  var lod = pole * 4.2;
  if (rMin < 1.65) { lod = max(lod, (1.0-smoothstep(1.502, 1.65, rMin))*1.55); }
  if(cinemaLook() > 0.5){
    let size = vec2f(textureDimensions(sky,0));
    let texels = pixAng()*max(size.x/(2.0*PI*max(cos(lat),0.15)),size.y/PI);
    lod = max(lod,log2(max(texels,1.0)));
  }
  var cat = textureSampleLevel(sky, skySamp, uv, lod).rgb;
  if (cinemaLook() > 0.5) { cat *= 1.0 - 0.58*(1.0-smoothstep(1.505, 2.05, rMin)); }
  return cat * gain * 1.0;
}
fn diskField(r: f32, xz: vec2f, t: f32, lod0: f32) -> vec4f {
  let lr = log(max(r,1.0));
  let omega=2.7/(max(r,1.0)*sqrt(max(r,1.0)));
  let omegaRef=0.16292725; // 2.7 / 6.5^1.5
  let phase=atan2(xz.y,xz.x)-fract(t*omegaRef/(2.0*PI))*(2.0*PI)+1.8*lr;
  // Two overlapping lifetimes bound differential shear to six seconds.
  // A phase wraps only when its contribution is zero.
  let age=fract(vec2f(t/12.0,t/12.0+0.5));
  let angles=phase-(omega-omegaRef)*(age-0.5)*12.0;
  let weight=1.0-abs(2.0*age.x-1.0);
  let texels = clamp(lod0,0.0,1.0)*f32(textureDimensions(diskMaterial,0).x)/(2.0*PI*max(r,1.0));
  let level=log2(max(texels,1.0));
  let field0=textureSampleLevel(diskMaterial,skySamp,vec2f(angles.x/(2.0*PI),lr/log(9.0)),level);
  let field1=textureSampleLevel(diskMaterial,skySamp,vec2f(angles.y/(2.0*PI),lr/log(9.0)),level);
  let correlation=1.0-smoothstep(0.12,1.1,abs(omega-omegaRef)*6.0*4.5);
  let variance=1.0-2.0*(1.0-correlation)*weight*(1.0-weight);
  return clamp(0.5+(mix(field1,field0,weight)-0.5)/sqrt(variance),vec4f(0.0),vec4f(1.0));
}
fn diskNoise(r: f32, xz: vec2f, t: f32, lod0: f32) -> f32 {
  let phi = atan2(xz.y, xz.x);
  let lr = log(max(r, 1.0));
  if (cinemaLook() > 0.5) {
    let field = diskField(r,xz,t,lod0).rgb;
    return mix(0.32,1.70,smoothstep(0.20,0.80,field.r))
         * mix(0.65,1.35,field.g) * mix(0.80,1.20,field.b);
  }
  var arm = pow(0.5 + 0.5*sin(2.0*phi + 6.4*lr - t*0.90), 2.4);
  let ang = phi - 0.85*lr;
  let q = vec2f(1.65*cos(ang), 1.65*sin(ang) + r*0.20 - t*0.07);
  let turb = fbm(q);
  var lanes = mix(0.80, 1.20, fbm(q*2.15 + vec2f(3.7, 1.1)));
  let lod = clamp(lod0, 0.0, 1.0);
  arm = mix(1.0, arm, 1.0 - lod);
  lanes = mix(1.0, lanes, 1.0 - lod*0.65);
  return mix(0.48, 1.55, turb)*mix(0.55, 1.45, arm)*lanes;
}
fn bbColor(t: f32) -> vec3f {
  var c = mix(vec3f(0.38, 0.04, 0.008), vec3f(0.92, 0.18, 0.02), smoothstep(0.0, 0.18, t));
  c = mix(c, vec3f(1.00, 0.38, 0.04), smoothstep(0.18, 0.42, t));
  c = mix(c, vec3f(1.00, 0.58, 0.10), smoothstep(0.42, 0.68, t));
  c = mix(c, vec3f(1.00, 0.78, 0.28), smoothstep(0.68, 1.0, t));
  let blend = smoothstep(0.66, 1.0, t);
  let luminance = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  // Luminance is linear; 0.95984 is the ivory luminance. Both endpoints
  // are positive, so the same normalization needs one dot and no guard.
  return mix(c, vec3f(1.00, 0.96, 0.84), blend) * (luminance / mix(luminance, 0.95984, blend));
}
const THERMAL_MIN = 0.05;
const THERMAL_MAX = 16.0;
const THERMAL_LOG_SPAN = 5.7683210;
fn thermalPoly(c0: f32, c1: f32, c2: f32, c3: f32, c4: f32, c5: f32, c6: f32, c7: f32, x: f32) -> f32 {
  return (((((((c7*x+c6)*x+c5)*x+c4)*x+c3)*x+c2)*x+c1)*x+c0);
}
fn thermalRgb(theta: f32, g: f32) -> vec3f {
  if (theta <= 0.0 || !(g > 0.0)) { return vec3f(0.0); }
  let scale = min(g * theta, 1.0e4);
  let u = clamp(log(max(scale, 1.0e-20) / THERMAL_MIN) / THERMAL_LOG_SPAN, 0.0, 1.0);
  let x = 2.0 * u - 1.0;
  var rgb = exp(vec3f(
    thermalPoly(-0.379204909367, 11.3927155169, -15.3654786998, 18.1668515376, -13.2953867422, 4.07160456535, 1.16201924227, -0.875938328895, x),
    thermalPoly(-0.501142511783, 13.2280297185, -18.3349158384, 20.2476303923, -13.2353920643, 3.59007268118, 0.779714125801, -0.532925597771, x),
    thermalPoly(-0.565128093206, 16.2078214544, -22.9751082545, 27.0568038223, -31.093889349, 37.4911833396, -29.7390090474, 9.65370933705, x)
  ));
  if (scale < THERMAL_MIN) { rgb *= scale / THERMAL_MIN; }
  if (scale > THERMAL_MAX) { rgb *= scale / THERMAL_MAX; }
  return rgb;
}
fn iscoR(astar0: f32) -> f32 {
  let astar = clamp(astar0, 0.0, 0.998);
  let as2 = astar*astar;
  let Z1 = 1.0 + pow(max(1.0-as2, 0.0), 1.0/3.0)
         * (pow(1.0+astar, 1.0/3.0) + pow(max(1.0-astar, 0.0), 1.0/3.0));
  let Z2 = sqrt(3.0*as2 + Z1*Z1);
  let rM = 3.0 + Z2 - sqrt(max((3.0-Z1)*(3.0+Z1+2.0*Z2), 0.0));
  return rM * 0.5;
}
fn rHorizon(astar0: f32) -> f32 {
  let a = clamp(astar0, 0.0, 0.998)*0.5;
  return 0.5 + sqrt(max(0.25 - a*a, 0.0));
}
fn rPhoton(astar0: f32) -> f32 {
  let astar = clamp(astar0, 0.0, 0.998);
  return 1.0 + cos((2.0/3.0)*acos(clamp(-astar, -1.0, 1.0)));
}
fn kerrOn() -> f32 {
  return u.jitter_pad.z;
}
fn coneWidth() -> f32 {
  return (2.0 / max(u.camPos_focal.w * max(u.res_time_steps.y, 8.0), 1.0)) * max(length(u.camPos_focal.xyz), 1.0);
}
fn pixAng() -> f32 {
  return 2.0 / max(u.camPos_focal.w * max(u.res_time_steps.y, 8.0), 1.0);
}
fn skyFoot(D0: vec3f, rMin: f32) -> f32 {
  let pix = pixAng();
  var foot = pix;
  let rph = rPhoton(u.jitter_pad.w);
  let q = clamp((rMin - rph) / 0.38, 0.0, 1.0);
  foot = max(foot, mix(0.048, pix, q*q));
  return clamp(foot, 0.0, 0.06);
}
fn backgroundFoot(sky: texture_2d<f32>, dir: vec3f, gain: f32, rMin: f32, foot: f32) -> vec3f {
  let pole = smoothstep(0.82, 0.995, abs(dir.y));
  var lon = atan2(dir.z, dir.x);
  lon = mix(lon, 0.0, pole);
  let lat = asin(clamp(dir.y, -1.0, 1.0));
  let uv = vec2f(lon/(2.0*PI), 0.5 - lat/PI);
  let pix = pixAng();
  var lod = pole * 4.2;
  if(cinemaLook() > 0.5){
    let size = vec2f(textureDimensions(sky,0));
    let texels = foot*max(size.x/(2.0*PI*max(cos(lat),0.15)),size.y/PI);
    lod = max(lod,log2(max(texels,1.0)));
  } else { lod = max(lod,log2(max(foot/max(pix,1e-6),1.0))); }
  if (rMin < 1.65) { lod = max(lod, (1.0-smoothstep(1.502, 1.65, rMin))*1.55); }
  lod = min(lod, 8.0);
  var cat = textureSampleLevel(sky, skySamp, uv, lod).rgb;
  let t = clamp(foot / 0.052, 0.0, 1.0);
  if (t > 0.08) {
    let meanC = textureSampleLevel(sky, skySamp, uv, min(lod + 2.4, 8.0)).rgb;
    cat = mix(cat,meanC,smoothstep(0.08,1.0,t)*mix(1.0,0.35,cinemaLook()));
  }
  if (cinemaLook() > 0.5) { cat *= 1.0 - 0.58*(1.0-smoothstep(1.505, 2.05, rMin)); }
  return cat * gain;
}
// Sky radiance is resolved after tracing, in uniform flow (see fs).
fn recordSky(dir: vec3f, rMin: f32, weight: f32, kerr: bool) -> vec3f {
  if (deferSky) {
    skyDirection[skyIndex]=dir; skyWeight[skyIndex]=weight; skyClosest[skyIndex]=rMin; skyKerr[skyIndex]=kerr;
    return vec3f(0.0);
  }
  if (kerr) { return weight*backgroundFoot(skyTex,dir,u.rot0_sky.w,rMin,skyFoot(dir,rMin)); }
  return weight*background(skyTex,dir,u.rot0_sky.w,rMin);
}
// Physique sampling of a sky texture, as before AM8.b: pole and photon-ring
// filtering, footprint widening near the ring for Kerr, no limb darkening.
fn physicsSky(sky: texture_2d<f32>, index: i32) -> vec3f {
  let d=skyDirection[index];
  let rMin=skyClosest[index];
  if (skyKerr[index]) { return backgroundFoot(sky,d,1.0,rMin,skyFoot(d,rMin)); }
  return background(sky,d,1.0,rMin);
}
// Physique (AM8.b): the final pass enlarges the scene image bilinearly. The
// canvas weights one scene pixel receives sum to C, which depends on the
// pixel's place on the canvas grid (about +/-9 % at a 0.7 scale). A point
// divides by C/R, so its displayed energy no longer depends on its sub-pixel
// position. upscale = (R: canvas px per scene px in x and y; mean of R/C in x
// and y), the means keeping the average scene energy of a point unchanged.
fn upscaleColumn(j: f32, R: f32, canvasSize: f32) -> f32 {
  var k=floor((j-0.5)*R-0.5)+1.0;
  var c=0.0;
  for(var i=0;i<16;i++){
    let d=(k+0.5)/R-0.5-j;
    if(d>=1.0){ break; }
    if(k>=0.0 && k<canvasSize){ c+=max(0.0,1.0-abs(d)); }
    k+=1.0;
  }
  return c/R;
}
fn upscaleCompensation(pixel: vec2f) -> f32 {
  if(upscale.x<=1.0 || upscale.y<=1.0){ return 1.0; }
  let j=floor(pixel);
  let res=u.res_time_steps.xy;
  let cx=upscaleColumn(j.x,upscale.x,floor(res.x*upscale.x+0.5));
  let cy=upscaleColumn(j.y,upscale.y,floor(res.y*upscale.y+0.5));
  return 1.0/max(cx*cy*upscale.z*upscale.w,1e-3);
}
fn starPixelIntegral(offset: vec2f, sigma: f32) -> f32 {
  let x=vec4f(offset.x+0.5,offset.x-0.5,offset.y+0.5,offset.y-0.5)/(1.41421356*sigma);
  let t=1.0/(1.0+0.3275911*abs(x));
  let e=sign(x)*(1.0-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-0.284496736)*t+0.254829592)*t*exp(-x*x));
  return max(0.0,0.25*(e.x-e.y)*(e.z-e.w));
}
fn resolveSky(index: i32, dx: vec3f, dy: vec3f) -> vec3f {
  let d=skyDirection[index];
  let planar=max(dot(d.xz,d.xz),1e-6);
  let lon=atan2(d.z,d.x);
  let lat=asin(clamp(d.y,-1.0,1.0));
  let uv=vec2f(fract(lon/(2.0*PI)),clamp(0.5-lat/PI,0.0,0.999999));
  // Differentiate the spherical map analytically, so the longitude seam
  // never produces an artificial full-texture footprint.
  let gx=vec2f((d.x*dx.z-d.z*dx.x)/(2.0*PI*planar),-dx.y/(PI*sqrt(planar)));
  let gy=vec2f((d.x*dy.z-d.z*dy.x)/(2.0*PI*planar),-dy.y/(PI*sqrt(planar)));
  let major=max(length(gx*vec2f(512.0,256.0)),length(gy*vec2f(512.0,256.0)));
  let unresolved=smoothstep(0.35,1.0,major);
  let size=vec2f(textureDimensions(skyTex,0));
  let lod=log2(max(max(length(gx*size),length(gy*size)),1.0));
  let cinema=cinemaLook()>0.5;
  // Physique keeps its own sampling of the textures: the full sky where points
  // are unresolved, and its faint layer (catalogue removed) under the points.
  var coarse=vec3f(0.0);
  if(unresolved>0.0){
    if(cinema){ coarse=textureSampleLevel(skyTex,skySamp,uv,lod).rgb; }
    else { coarse=physicsSky(skyTex,index); }
  }
  var cat=vec3f(0.0);
  if(unresolved<1.0){
    // major is in texels of the 512-wide atlas; the faint layer is 1024 wide
    // with the procedural band and 2048 with the NASA map (D7).
    if(cinema){ cat=textureSampleLevel(faintSky,skySamp,uv,log2(max(major*(f32(textureDimensions(faintSky,0).x)/512.0),1.0))).rgb; }
    else { cat=physicsSky(faintSky,index); }
  }
  let determinant=gx.x*gy.y-gx.y*gy.x;
  let area=max(abs(determinant)*2.0*PI*PI*sqrt(planar),1e-12);
  let starPixels=0.0011/sqrt(area);
  // Optical width is in CSS pixels; pixel integration uses scene pixels.
  let pixelScale=max(u.flags.x,0.01);
  let sigma=clamp(starPixels*0.4,0.72*pixelScale,1.10*pixelScale);
  let gain=min(5.22449*pixelScale*pixelScale,starPixels*starPixels);
  // Physique: a point carries the scene energy of the baked spot it replaces
  // (tools/star-physics-points.js --calibrate); the atlas level 2.17 is the
  // Cinema's artistic choice (AM8.d). The gain cap is the Cinema's, a
  // practical bound near the critical curve, not a physical result.
  let level=select(0.8432*pointCompensation,1.0,cinema);
  let grid=uv*vec2f(512.0,256.0);
  let cell=floor(grid);
  if(unresolved<1.0 && abs(determinant)>1e-12 && textureDimensions(starPoints,0).x>1u){
    let header=textureLoad(starPoints,vec2i(cell),0).xyz;
    let inverseJ=mat2x2f(vec2f(gy.y,-gx.y),vec2f(-gy.x,gx.x))*(1.0/determinant);
    // Bound = atlas cell capacity (bakeStarPoints slots): no entry is cut.
    for(var k=0;k<25;k++){
      if(k>=i32(header.z)){ break; }
      let entryX=i32(header.x)+k;
      let p=textureLoad(starPoints,vec2i(entryX%512,i32(header.y)+entryX/512),0);
      if(p.z>0.0){
        let offset=inverseJ*((fract(grid)-p.xy)/vec2f(512.0,256.0));
        if(max(abs(offset.x),abs(offset.y))>3.0*sigma+0.5){ continue; }
        let profile=starPixelIntegral(offset,sigma);
        let tint=textureLoad(starPoints,vec2i(i32(p.w+0.5),i32(textureDimensions(starPoints,0).y)-1),0).rgb;
        cat+=tint*(p.z*3.231*gain*profile*level);
      }
    }
  }
  cat=mix(cat,coarse,unresolved);
  // Cinema limb darkening only; Physique never darkened its sky.
  let limb=select(1.0,1.0-0.58*(1.0-smoothstep(1.505,2.05,skyClosest[index])),cinema);
  return cat*(skyWeight[index]*u.rot0_sky.w*limb);
}
fn diskIn() -> f32 {
  if (kerrOn() > 0.5) { return iscoR(u.jitter_pad.w); }
  return 3.0;
}
fn diskR(p: vec3f) -> f32 {
  if (kerrOn() < 0.5) { return length(p.xz); }
  let a = u.jitter_pad.w * 0.5;
  let a2 = a*a;
  let R2 = dot(p,p);
  let r2 = 0.5*(R2 - a2 + sqrt(max((R2-a2)*(R2-a2) + 4.0*a2*p.y*p.y, 0.0)));
  return sqrt(max(r2, 1e-8));
}
fn ptLogTerm(x: f32, x0: f32, astar: f32, xi: f32, xj: f32, xk: f32) -> f32 {
  if (abs(xi) < 1e-8) { return 0.0; }
  let den = xi * (xi - xj) * (xi - xk);
  if (abs(den) < 1e-10) { return 0.0; }
  let num = (x - xi) / (x0 - xi);
  if (num <= 0.0) { return 0.0; }
  return 3.0 * (xi - astar) * (xi - astar) / den * log(num);
}
fn ntFlux(R: f32, rIn: f32) -> f32 {
  if (R <= rIn) { return 0.0; }
  var astar = 0.0;
  if (kerrOn() > 0.5) { astar = u.jitter_pad.w; }
  if (astar == 0.0) {
    let sR = sqrt(R);
    let s3 = 1.73205080757;
    let s32 = 1.22474487139;
    let Q = sR - s3 + 0.5*s32*log((sR+s32)/(max(sR-s32,1e-5))*(s3-s32)/(s3+s32));
    return max(Q / ((R - 1.5)*R*R*sqrt(R)), 0.0);
  }
  let x = sqrt(R / 0.5); let x0 = sqrt(rIn / 0.5);
  let th = acos(clamp(astar, -1.0, 1.0)) / 3.0;
  var x1 = 2.0 * cos(th - PI / 3.0);
  var x3 = -2.0 * cos(th);
  // Refine transcendental roots: WGSL backends can approximate acos/cos.
  x1 -= (x1*x1*x1 - 3.0*x1 + 2.0*astar)/(3.0*x1*x1 - 3.0);
  x3 -= (x3*x3*x3 - 3.0*x3 + 2.0*astar)/(3.0*x3*x3 - 3.0);
  let x2 = -2.0 * astar / (x1 * x3);
  let brace = x - x0 - 1.5 * astar * log(x / x0)
    - ptLogTerm(x, x0, astar, x1, x2, x3)
    - ptLogTerm(x, x0, astar, x2, x1, x3)
    - ptLogTerm(x, x0, astar, x3, x1, x2);
  // Surface flux from Page–Thorne (15n), normalized to F ~ R^-3 for Rs=1.
  return max(8.0 * brace / (x*x*x*x * (x*x*x - 3.0*x + 2.0*astar)), 0.0);
}
// Close-up grain: the disk material four times finer, turning with the
// reference orbit, so a near camera does not spread one texel over many pixels.
fn diskCloseDetail(r: f32, pos: vec3f, t: f32) -> f32 {
  let close = 1.0 - clamp(length(u.camPos_focal.xyz)/8.0, 0.0, 1.0);
  if (close <= 0.0) { return 1.0; }
  let lr = log(max(r, 1.0));
  let ang = atan2(pos.z, pos.x) - fract(t*0.16292725/(2.0*PI))*(2.0*PI) + 1.8*lr;
  let uv = vec2f(ang*4.0/(2.0*PI), abs(fract(lr*2.0/log(9.0))*2.0 - 1.0));
  // Mip from the pixel footprint at the hit, half a level above the texel.
  let texel = 2.0*PI*max(r, 1.0)/(4.0*f32(textureDimensions(diskMaterial, 0).x));
  let foot = distance(pos, u.camPos_focal.xyz)*pixAng();
  let grain = textureSampleLevel(diskMaterial, skySamp, uv, log2(max(foot/texel, 1.0)) + 0.5).g;
  return mix(1.0, mix(0.55, 1.45, smoothstep(0.30, 0.70, grain)), close);
}
fn diskAt(pos: vec3f, E: f32, Lz: f32, time: f32, doppler: f32) -> vec4f {
  let din = diskIn();
  let R = diskR(pos);
  if (R < din || R > DISK_OUT) { return vec4f(0.0); }
  let env = smoothstep(din, din+0.06, R)*pow(1.0-smoothstep(DISK_OUT*0.52, DISK_OUT, R), 1.35);
  if (env < 0.001) { return vec4f(0.0); }
  var lod = 0.0;
  if (cinemaLook() > 0.5) {
    let close = 1.0 - clamp(length(u.camPos_focal.xyz)/12.0, 0.0, 1.0);
    lod = clamp(coneWidth()*2.0 + close*0.10, 0.0, 0.85);
  }
  var g = 1.0;
  var denom = 1.0;
  if (doppler > 0.5) {
    var a = 0.0;
    if (kerrOn() > 0.5) { a = u.jitter_pad.w*0.5; }
    let sqrtM = 0.70710678118;
    let Omega = 1.0 / (pow(max(R, 0.2), 1.5)/sqrtM + a);
    var ut = inverseSqrt(max(1.0 - 1.5/R, 1e-4));
    if (a > 1e-6) {
      let r32 = pow(max(R, 0.2), 1.5);
      ut = (r32 + a*sqrtM) / sqrt(max(R*R*R - 1.5*R*R + 2.0*a*sqrtM*r32, 1e-6));
    }
    denom = ut*(E - Omega*Lz);
    g = 1.0 / max(denom, 1e-4);
    g = clamp(g, 0.18, 2.15);
  }
  let F = ntFlux(R, din);
  let temp = pow(max(F/NT_PEAK, 0.0), 0.38);
  var c: vec3f;
  var beam: f32;
  var dens: f32;
  var emis: vec3f;
  if (cinemaLook() > 0.5) {
    c = bbColor(clamp(temp * mix(0.82, 1.18, clamp((g-0.7)/1.3, 0.0, 1.0)), 0.0, 1.0));
    if (g > 1.08) { c = mix(c, vec3f(1.00, 0.78, 0.34), smoothstep(1.08, 2.0, g)*0.35); }
    if (g < 0.90) { c = mix(c, vec3f(0.32, 0.04, 0.008), (1.0-smoothstep(0.24, 0.90, g))*0.90); }
    beam = pow(g, 3.15);
    beam = 0.22 + 1.65 * beam / (1.0 + 0.48*beam);
    let inner = exp(-pow((R - (din+0.10))/0.14, 2.0));
    // Late sampling keeps the extra surface value out of the preceding
    // Doppler/thermal live register set. Both flow phases share a texture.
    let field = diskField(R,pos.xz,time,lod);
    let n = mix(0.32,1.70,smoothstep(0.20,0.80,field.r))
          * mix(0.65,1.35,field.g) * mix(0.80,1.20,field.b);
    let rim=(field.r-0.5)*0.80*smoothstep(5.0,8.5,R);
    let frayedEnv=smoothstep(din,din+0.06,R)*pow(1.0-smoothstep(DISK_OUT*0.52+rim,DISK_OUT,R),1.35);
    dens = frayedEnv * n * (0.32 + 0.95*temp);
    let surface = mix(0.22, 1.65, smoothstep(0.15, 1.20, n));
    let detail = mix(0.74,1.14,smoothstep(0.22,0.78,field.a)) * diskCloseDetail(R,pos,time);
    emis = c * beam * (0.10 + 3.4*temp) * (1.0 + 0.45*inner) * surface * detail * 1.08;
  } else {
    let n = diskNoise(R,pos.xz,time,lod);
    dens = env * n;
    var theta = pow(max(F / NT_PEAK, 0.0), 0.25);
    var gPhys = 1.0;
    if (doppler > 0.5) {
      if (denom <= 0.0) { gPhys = 0.0; } else { gPhys = 1.0 / denom; }
    }
    emis = thermalRgb(theta, gPhys);
  }
  return vec4f(emis, dens);
}
// Clip the segment to the slab in parameter space, including parallel rays.
fn slabInterval(y0: f32, y1: f32, thick: f32) -> vec2f {
  if (y0 == y1) { return select(vec2f(1.0, 0.0), vec2f(0.0, 1.0), abs(y0) <= thick); }
  let t0 = (-thick-y0)/(y1-y0); let t1 = (thick-y0)/(y1-y0);
  return clamp(vec2f(min(t0,t1), max(t0,t1)), vec2f(0.0), vec2f(1.0));
}
fn hitPlaneSample(col: vec3f, T: f32, a: vec3f, b: vec3f, E: f32, Lz: f32, time: f32, doppler: f32, phi: f32, thick: f32) -> vec4f {
  let y0 = a.y; let y1 = b.y;
  var s = -1.0;
  var path = 0.030;
  if (thick < 1e-4) {
    // Count a shared endpoint on arrival only, never on departure.
    if (!((y0 > 0.0 && y1 <= 0.0) || (y0 < 0.0 && y1 >= 0.0))) { return vec4f(col, T); }
    s = y0 / (y0-y1);
  } else {
    let span = slabInterval(y0, y1, thick);
    if (span.y <= span.x) { return vec4f(col, T); }
    s = 0.5*(span.x+span.y);
    if (y0 != y1 && y0*y1 <= 0.0) { s = y0/(y0-y1); }
    path = length(b-a)*(span.y-span.x);
  }
  if (s < 0.0 || s > 1.0) { return vec4f(col, T); }
  var p = mix(a, b, s);
  p.y = 0.0;
  let d = diskAt(p, E, Lz, time, doppler);
  if (d.w < 0.0002) { return vec4f(col, T); }
  var tau = d.w * mix(0.55, 1.15, clamp(d.w, 0.0, 1.0));
  tau *= path/0.030;
  var wrap = 1.0;
  if (cinemaLook() > 0.5) { wrap = 1.0 + 0.18*smoothstep(2.6, 4.0, phi) + 0.40*smoothstep(5.4, 6.6, phi); }
  return vec4f(col + T * d.xyz * (1.0 - exp(-tau)) * wrap, T * exp(-tau));
}
fn hitPlane(col: vec3f, T: f32, a: vec3f, b: vec3f, E: f32, Lz: f32, time: f32, doppler: f32, phi: f32, thick: f32) -> vec4f {
  if (thick < 1e-4) { return hitPlaneSample(col, T, a, b, E, Lz, time, doppler, phi, thick); }
  let span = slabInterval(a.y, b.y, thick);
  if (span.y <= span.x) { return vec4f(col, T); }
  let path = length(b-a)*(span.y-span.x);
  var n = 1;
  if (path > 0.08) {
    let r0 = diskR(vec3f(a.x, 0.0, a.z)); let r1 = diskR(vec3f(b.x, 0.0, b.z));
    var ds = 0.05;
    if (min(r0, r1) < diskIn() + 0.20 || max(r0, r1) > DISK_OUT - 0.60) { ds = 0.015; }
    n = i32(min(64.0, ceil(path / ds)));
  }
  var acc = vec4f(col, T);
  for (var i = 0; i < 64; i++) {
    if (i >= n) { break; }
    let nq = f32(n);
    let ai = mix(a, b, mix(span.x, span.y, f32(i)/nq));
    let bi = mix(a, b, mix(span.x, span.y, f32(i+1)/nq));
    acc = hitPlaneSample(acc.xyz, acc.w, ai, bi, E, Lz, time, doppler, phi, thick);
  }
  return acc;
}
fn kerrBLR(p: vec3f, a: f32) -> f32 {
  let a2 = a*a; let R2 = dot(p,p);
  return sqrt(max(0.5*(R2 - a2 + sqrt(max((R2-a2)*(R2-a2) + 4.0*a2*p.y*p.y, 0.0))), 1e-10));
}
fn kerrNull(x: vec3f, a: f32) -> vec4f {
  let a2 = a*a; let r = kerrBLR(x, a); let r2 = r*r; let ra = r2 + a2;
  let k = vec3f((r*x.x - a*x.z)/ra, x.y/max(r, 1e-8), (r*x.z + a*x.x)/ra);
  let f = r2*r / max(r2*r2 + a2*x.y*x.y, 1e-12);
  return vec4f(k, f);
}
struct KerrF { dx: vec3f, dp: vec3f }
fn kerrFlow(x: vec3f, p: vec3f, pt: f32, a: f32) -> KerrF {
  let a2 = a*a;
  let R2 = dot(x,x);
  let D = R2 - a2;
  let disc = max(D*D + 4.0*a2*x.y*x.y, 0.0);
  let S = sqrt(max(disc, 1e-16));
  let r2 = max(0.5*(D + S), 1e-10);
  let r = sqrt(r2);
  let ra = r2 + a2;
  let k = vec3f((r*x.x - a*x.z)/ra, x.y/max(r, 1e-8), (r*x.z + a*x.x)/ra);
  let den = max(r2*r2 + a2*x.y*x.y, 1e-12);
  let f = r2*r / den;
  let Qv = -pt + dot(k, p);
  var o: KerrF;
  o.dx = p - f*Qv*k;
  let dD = 2.0*x;
  let dS = (D*dD + vec3f(0.0, 4.0*a2*x.y, 0.0)) / max(S, 1e-8);
  let dr = (0.5*(dD + dS)) / (2.0*max(r, 1e-8));
  let dden = 4.0*r2*r*dr + vec3f(0.0, 2.0*a2*x.y, 0.0);
  let df = (3.0*r2*dr*den - r2*r*dden) / (den*den);
  let invra = 1.0 / max(ra, 1e-12);
  let invra2 = invra*invra;
  let invr2 = 1.0 / max(r2, 1e-12);
  let nx = r*x.x - a*x.z;
  let nz = r*x.z + a*x.x;
  let dkx = (dr*x.x + vec3f(r, 0.0, -a))*invra - nx*(2.0*r*invra2)*dr;
  let dky = (vec3f(0.0, r, 0.0) - x.y*dr)*invr2;
  let dkz = (dr*x.z + vec3f(a, 0.0, r))*invra - nz*(2.0*r*invra2)*dr;
  let pdk = vec3f(
    dkx.x*p.x + dky.x*p.y + dkz.x*p.z,
    dkx.y*p.x + dky.y*p.y + dkz.y*p.z,
    dkx.z*p.x + dky.z*p.y + dkz.z*p.z
  );
  o.dp = 0.5*Qv*Qv*df + f*Qv*pdk;
  return o;
}
fn kerrVel(x: vec3f, p: vec3f, pt: f32, a: f32) -> vec3f {
  return kerrFlow(x, p, pt, a).dx;
}
struct KerrS { x: vec3f, p: vec3f }
fn kerrRK4(x: vec3f, p: vec3f, pt: f32, a: f32, h: f32) -> KerrS {
  let d1 = kerrFlow(x, p, pt, a);
  let d2 = kerrFlow(x+0.5*h*d1.dx, p+0.5*h*d1.dp, pt, a);
  let d3 = kerrFlow(x+0.5*h*d2.dx, p+0.5*h*d2.dp, pt, a);
  let d4 = kerrFlow(x+h*d3.dx, p+h*d3.dp, pt, a);
  var o: KerrS;
  o.x = x + (h/6.0)*(d1.dx+2.0*d2.dx+2.0*d3.dx+d4.dx);
  o.p = p + (h/6.0)*(d1.dp+2.0*d2.dp+2.0*d3.dp+d4.dp);
  return o;
}
struct KerrTrial { x: vec3f, p: vec3f, error: f32 }
fn kerrTrial(x: vec3f, p: vec3f, pt: f32, a: f32, h: f32, k1: KerrF) -> KerrTrial {
  let k2=kerrFlow(x+h*0.2*k1.dx,p+h*0.2*k1.dp,pt,a);
  let k3=kerrFlow(x+h*(3.0/40.0*k1.dx+9.0/40.0*k2.dx),p+h*(3.0/40.0*k1.dp+9.0/40.0*k2.dp),pt,a);
  let k4=kerrFlow(x+h*(0.3*k1.dx-0.9*k2.dx+1.2*k3.dx),p+h*(0.3*k1.dp-0.9*k2.dp+1.2*k3.dp),pt,a);
  let k5=kerrFlow(x+h*(-11.0/54.0*k1.dx+2.5*k2.dx-70.0/27.0*k3.dx+35.0/27.0*k4.dx),p+h*(-11.0/54.0*k1.dp+2.5*k2.dp-70.0/27.0*k3.dp+35.0/27.0*k4.dp),pt,a);
  let k6=kerrFlow(x+h*(1631.0/55296.0*k1.dx+175.0/512.0*k2.dx+575.0/13824.0*k3.dx+44275.0/110592.0*k4.dx+253.0/4096.0*k5.dx),p+h*(1631.0/55296.0*k1.dp+175.0/512.0*k2.dp+575.0/13824.0*k3.dp+44275.0/110592.0*k4.dp+253.0/4096.0*k5.dp),pt,a);
  let xn=x+h*(37.0/378.0*k1.dx+250.0/621.0*k3.dx+125.0/594.0*k4.dx+512.0/1771.0*k6.dx);
  let pn=p+h*(37.0/378.0*k1.dp+250.0/621.0*k3.dp+125.0/594.0*k4.dp+512.0/1771.0*k6.dp);
  let ex=h*((37.0/378.0-2825.0/27648.0)*k1.dx+(250.0/621.0-18575.0/48384.0)*k3.dx+(125.0/594.0-13525.0/55296.0)*k4.dx-277.0/14336.0*k5.dx+(512.0/1771.0-0.25)*k6.dx);
  let ep=h*((37.0/378.0-2825.0/27648.0)*k1.dp+(250.0/621.0-18575.0/48384.0)*k3.dp+(125.0/594.0-13525.0/55296.0)*k4.dp-277.0/14336.0*k5.dp+(512.0/1771.0-0.25)*k6.dp);
  return KerrTrial(xn,pn,max(length(ex)/max(length(x),1.0),length(ep)/max(length(p),1.0)));
}
fn kerrFixNull(x: vec3f, p: vec3f, pt: f32, a: f32) -> vec3f {
  let n = kerrNull(x, a);
  let k = n.xyz; let f = n.w;
  let plen = length(p);
  if (plen < 1e-8) { return p; }
  let nh = p / plen;
  let kn = dot(k, nh);
  let A = 1.0 - f*kn*kn;
  let B = 2.0*f*pt*kn;
  let C = -(1.0+f)*pt*pt;
  var s = plen;
  if (abs(A) < 1e-7) {
    if (abs(B) > 1e-8) { s = -C / B; }
  } else {
    let disc = B*B - 4.0*A*C;
    if (disc >= 0.0) {
      let sq = sqrt(disc);
      let s1 = (-B - sq)/(2.0*A);
      let s2 = (-B + sq)/(2.0*A);
      let d1 = select(1e9, abs(s1 - plen), s1 > 0.0);
      let d2 = select(1e9, abs(s2 - plen), s2 > 0.0);
      s = select(s2, s1, d1 < d2);
    }
  }
  return nh * clamp(s, 0.25*plen, 4.0*plen);
}
fn hitKerrDisk(col: vec3f, T: f32, a: vec3f, b: vec3f, da: vec3f, h: f32, E: f32, Lz: f32, time: f32, doppler: f32, fade: f32, thick: f32) -> vec4f {
  // Physique shares the piecewise-linear grey slab with Schwarzschild.
  if (cinemaLook() < 0.5) { return hitPlane(col,T,a,b,E,Lz,time,doppler,0.0,thick); }
  let y0 = a.y; let y1 = b.y;
  let span = slabInterval(y0, y1, thick);
  if (span.y <= span.x) { return vec4f(col, T); }
  var s = -1.0;
  if (y0*y1 >= 0.0) {
    s = 0.5*(span.x+span.y);
  } else {
    let dy = da.y * h;
    let A = y1 - y0 - dy;
    let Blin = dy;
    let C = y0;
    if (abs(A) < 1e-7) {
      let den = y0 - y1;
      if (den == 0.0) { return vec4f(col, T); }
      s = y0 / den;
    } else {
      let disc = Blin*Blin - 4.0*A*C;
      if (disc >= 0.0) {
        let sq = sqrt(disc);
        let r1 = (-Blin - sq)/(2.0*A);
        let r2 = (-Blin + sq)/(2.0*A);
        let k1 = (r1 >= 0.0) && (r1 <= 1.0);
        let k2 = (r2 >= 0.0) && (r2 <= 1.0);
        if (k1 && k2) { s = min(r1, r2); }
        else if (k1) { s = r1; }
        else if (k2) { s = r2; }
      }
      if (s < 0.0) {
        let den = y0 - y1;
        if (den == 0.0) { return vec4f(col, T); }
        s = y0 / den;
      }
    }
  }
  if (s < 0.0 || s > 1.0) { return vec4f(col, T); }
  var hp = a + s*(h*da) + (s*s)*(b - a - h*da);
  hp.y = 0.0;
  let d = diskAt(hp, E, Lz, time, doppler);
  if (d.w < 0.0002) { return vec4f(col, T); }
  let nearFade = smoothstep(0.9, 2.8, length(hp - u.camPos_focal.xyz));
  if (nearFade < 0.02) { return vec4f(col, T); }
  let path = length(b-a)*(span.y-span.x);
  let tau = d.w * mix(0.50, 1.05, clamp(d.w, 0.0, 1.0)) * (path/0.028) * nearFade;
  return vec4f(col + T * d.xyz * (1.0 - exp(-tau)) * fade, T * exp(-tau));
}
fn staticTetrad(p: vec3f) -> mat3x3f {
  let r = length(p);
  let er = p / max(r, 1e-6);
  let up = select(vec3f(0.0,1.0,0.0), vec3f(1.0,0.0,0.0), abs(er.y) > 0.995);
  let ePh = normalize(cross(up, er));
  let eTh = cross(ePh, er);
  return mat3x3f(er, eTh, ePh);
}
// Four-vectors use xyz for space and w for time; signature (-,+,+,+).
fn metricDot(v: vec4f, w: vec4f, f: f32, k: vec3f) -> f32 {
  return dot(v.xyz,w.xyz)-v.w*w.w+f*(v.w+dot(k,v.xyz))*(w.w+dot(k,w.xyz));
}
fn launchPhoton(nCam: vec3f, camRot: mat3x3f, pos: vec3f, beta: vec3f) -> vec4f {
  let a = select(0.0, u.jitter_pad.w*0.5, kerrOn()>0.5);
  let geometry = kerrNull(pos,a); let k = geometry.xyz; let f = geometry.w;
  let psi = vec3f(pos.z,0.0,-pos.x);
  let kp = dot(k,psi);
  let omega = -f*kp/max(dot(psi,psi)+f*kp*kp,1e-12);
  var obs = vec4f(omega*psi,1.0);
  obs *= inverseSqrt(max(-metricDot(obs,obs,f,k),1e-10));
  let flat = staticTetrad(pos); let er = flat[0]; let et = flat[1]; let ep = flat[2];
  var br = vec4f(er,0.0); br += obs*metricDot(br,obs,f,k);
  br *= inverseSqrt(max(metricDot(br,br,f,k),1e-10));
  var bt = vec4f(et,0.0); bt += obs*metricDot(bt,obs,f,k);
  bt -= br*metricDot(bt,br,f,k);
  bt *= inverseSqrt(max(metricDot(bt,bt,f,k),1e-10));
  var bp = vec4f(ep,0.0); bp += obs*metricDot(bp,obs,f,k);
  bp -= br*metricDot(bp,br,f,k); bp -= bt*metricDot(bp,bt,f,k);
  bp *= inverseSqrt(max(metricDot(bp,bp,f,k),1e-10));
  let world = normalize(camRot*nCam);
  let n = vec3f(dot(world,er),dot(world,et),dot(world,ep));
  let gamma = inverseSqrt(1.0-clamp(dot(beta,beta),0.0,0.999));
  let bn = dot(beta,n);
  let b = n + beta*(gamma*gamma/(gamma+1.0)*bn-gamma);
  let v = -gamma*(1.0-bn)*obs + b.x*br + b.y*bt + b.z*bp;
  let kl = v.w + dot(k,v.xyz);
  return vec4f(v.xyz + f*kl*k, -v.w + f*kl);
}
// Carter Q in Cartesian oblate coordinates. Expanding p_theta^2 +
// Lz^2*cot(theta)^2 removes the polar division and finite-difference error.
fn kerrCarterQ(x: vec3f, p: vec3f, pt: f32, a: f32, E: f32, Lz: f32) -> f32 {
  let r = kerrBLR(x,a); let ra = sqrt(r*r+a*a); let c = x.y/r;
  let polar = (ra*c)*p.xz - (r/ra)*p.y*x.xz;
  return dot(polar,polar) - a*a*E*E*c*c;
}
// Differentiate the implicit BL radius along the spatial ray velocity.
fn kerrRadialRate(x: vec3f, dx: vec3f, a: f32) -> f32 {
  let r = kerrBLR(x,a); let r2 = r*r;
  return (r2*dot(x,dx) + a*a*x.y*dx.y) / max(r*(2.0*r2-dot(x,x)+a*a),1e-12);
}
fn kerrDoomed(r: f32, x: vec3f, dx: vec3f, a: f32, E: f32, Lz: f32, Q: f32, rp: f32) -> bool {
  if (r <= rp*1.002) { return true; }
  let dr = kerrRadialRate(x,dx,a);
  if (dr >= -1e-4) { return false; }
  let K = Q + (Lz - a*E)*(Lz - a*E);
  var minR = 1e30;
  for (var i = 1; i <= 64; i++) {
    let t = f32(i) / 65.0;
    let ri = mix(rp*1.002, r, t);
    let Pterm = E*(ri*ri + a*a) - a*Lz;
    let Delta = ri*ri - ri + a*a;
    minR = min(minR, Pterm*Pterm - Delta*K);
  }
  return minR > 0.02;
}
struct TraceResult { color: vec3f, x: vec3f, p: vec3f, stats: vec4f }
fn traceKerrSky(pos: vec3f, photon: vec4f, dither0: f32, time: f32, doppler: f32, steps: f32, jets: f32, emission: bool) -> TraceResult {
  var col = vec3f(0.0);
  var Tr = 1.0;
  var captured = false;
  let astar = clamp(u.jitter_pad.w, 0.0, 0.998);
  let a = astar * 0.5;
  let rp = rHorizon(astar);
  let rph = rPhoton(astar);
  var x = pos;
  var p = photon.xyz;
  let pt = photon.w;
  let E = pt;
  let Lz = -cross(pos,p).y;
  let vel0 = kerrVel(x, p, pt, a);
  var rMin = kerrBLR(x, a);
  let camR = length(pos);
  let thick = select(0.020, clamp(0.0030*camR, 0.018, 0.040), cinemaLook() > 0.5);
  var nHit = 0;
  var escaped = false;
  let stepBudget = min(640.0,max(96.0,steps*2.0));
  let tolerance = 0.0000002*pow(130.0/max(steps,48.0),2.0);
  var nextH = 0.25;
  var attempts = 0.0; var accepted = 0.0; var invalid = false;
  var innerStopTried = false;
  if (!emission && kerrDoomed(rMin, x, vel0, a, E, Lz, kerrCarterQ(x, p, pt, a, E, Lz), rp)) { captured = true; }
  for (var i = 0; i < 640; i++) {
    if (captured) { break; }
    if (f32(i) >= stepBudget) { break; }
    attempts = f32(i+1);
    let r = kerrBLR(x, a);
    if (r < rp + 0.008) { captured = true; break; }
    if (emission && !innerStopTried && r < min(diskIn(), rp + 0.08)) {
      innerStopTried = true;
      if (kerrDoomed(r, x, kerrVel(x, p, pt, a), a, E, Lz, kerrCarterQ(x, p, pt, a, E, Lz), rp)) { captured = true; break; }
    }
    rMin = min(rMin, r);
    let first = kerrFlow(x,p,pt,a);
    let dxp = first.dx;
    if (r > 80.0 && dot(x,dxp) > 0.0) { escaped = true; break; }
    let speed = max(length(dxp), 0.15);
    var h = min(nextH,0.22*r/speed);
    if (r < 4.0) { h = min(h,0.10*r/speed); }
    // Horizon distance is radial; azimuthal winding must not shrink this bound.
    let dr = kerrRadialRate(x,dxp,a);
    if (dr < 0.0) { h = min(h,0.45*max(r-rp,0.004)/max(-dr,0.15)); }
    if (emission && x.y*dxp.y < 0.0) {
      let hCross = abs(x.y) / max(abs(dxp.y), 1e-5);
      if (hCross < h*1.25) { h = min(h,max(hCross*1.02,0.00001)); }
    }
    if (h < 1e-7) { invalid = true; break; }
    let st = kerrTrial(x,p,pt,a,h,first);
    let error = st.error/tolerance;
    if (!(error < 1e30) || !all(abs(st.x)<vec3f(1e30)) || !all(abs(st.p)<vec3f(1e30))) { invalid = true; break; }
    nextH = h*clamp(0.85*pow(max(error,1e-6),-0.2),0.2,2.5);
    if (error > 1.0) { continue; }
    accepted += 1.0;
    let crossed = (x.y > 0.0 && st.x.y <= 0.0) || (x.y < 0.0 && st.x.y >= 0.0);
    var fade = 1.0;
    if (cinemaLook() > 0.5) { fade = select(select(0.13, 0.28, nHit == 1), 1.0, nHit == 0); }
    if (emission) {
      let acc = hitKerrDisk(col, Tr, x, st.x, dxp, h, E, Lz, time, doppler, fade, thick);
      col = acc.xyz; Tr = acc.w;
    }
    if (emission && cinemaLook() > 0.5 && jets > 0.5 && r > rp+0.08) {
      let rho = length(st.x.xz);
      let height = abs(st.x.y);
      let width = 0.075 + 0.035*height;
      let qJet = rho*rho/(width*width);
      let spine = exp(-0.5*qJet) + 0.08*exp(-0.08*qJet);
      let along = smoothstep(0.65,2.0,height)*exp(-0.15*height);
      col += Tr * vec3f(0.48,0.68,0.94) * spine * along * 1.7 * h;
    }
    if (crossed) { nHit = nHit + 1; }
    x = st.x; p = st.p;
    if (Tr < 0.012) { break; }
  }
  // Finish the last accepted step even when the attempt budget just ran out.
  // Freeze physical termination before applying any artistic attenuation.
  let absorbed = Tr < 0.012;
  let vel = normalize(kerrVel(x, p, pt, a));
  let finalR = kerrBLR(x,a);
  rMin = min(rMin, finalR);
  if (!invalid && !captured && !escaped && !absorbed) {
    if (finalR < rp + 0.008) { captured = true; }
    else if (finalR > 80.0 && dot(x,vel) > 0.0) { escaped = true; }
  }
  if (cinemaLook() > 0.5 && !captured) {
    let w = max(coneWidth()*1.7, 0.005);
    let limb = 1.0 - smoothstep(rp + 0.35*w, rph + max(0.045, 3.5*w), rMin);
    Tr *= mix(1.0, 0.28, limb);
  }
  // Captures share an endpoint near the horizon: rMin cannot locate an image
  // ring there. At high spin rph approaches rp and would paint the whole shadow.
  if (cinemaLook() > 0.5 && !invalid && !captured && (escaped || absorbed)) {
    let k = mix(68.0, 110.0, clamp(length(u.camPos_focal.xyz)/14.0, 0.0, 1.0));
    let s0 = 1.0 / k;
    let s = max(s0, coneWidth()*0.45);
    let peak = (s0*s0) / max(s*s, 1e-8);
    let d = rMin - rph;
    let pr = peak * (exp(-0.5*(d*d)/(s*s)) + 0.005*exp(-(d*d)/(18.0*s*s)));
    col += Tr * vec3f(1.00, 0.68, 0.22) * pr * 0.25;
  }
  if (escaped && Tr > 0.008) {
    let D = normalize(vel);
    col += recordSky(D,rMin,Tr,true);
  }
  // A budget-exhausted ray stays black: it is never treated as a sky sample.
  let geometry = kerrNull(x,a); let k = geometry.xyz; let f = geometry.w;
  let Q = -pt+dot(k,p);
  let H = (dot(p,p)-pt*pt-f*Q*Q)/max(dot(p,p)+pt*pt+f*Q*Q,1e-12);
  var status = 0.0;
  if (invalid) { status = 4.0; }
  else if (captured) { status = 1.0; }
  else if (escaped) { status = 2.0; }
  else if (absorbed) { status = 3.0; }
  return TraceResult(col,x,p,vec4f(status,attempts,accepted,H));
}
fn orbitDeriv(s: vec2f) -> vec2f {
  return vec2f(s.y, 1.5*s.x*s.x - s.x);
}
fn orbitRK4(u: f32, w: f32, dphi: f32) -> vec2f {
  let s = vec2f(u, w);
  let k1 = orbitDeriv(s);
  let k2 = orbitDeriv(s + 0.5*dphi*k1);
  let k3 = orbitDeriv(s + 0.5*dphi*k2);
  let k4 = orbitDeriv(s + dphi*k3);
  let ds = (dphi/6.0)*(k1 + 2.0*k2 + 2.0*k3 + k4);
  return vec2f(u, w) + ds;
}
// Cash-Karp 5(4) on the spherical orbit equation; xyz = (u,w,error).
fn orbitTrial(s: vec2f, h: f32) -> vec3f {
  let k1=orbitDeriv(s);
  let k2=orbitDeriv(s+h*0.2*k1);
  let k3=orbitDeriv(s+h*(3.0/40.0*k1+9.0/40.0*k2));
  let k4=orbitDeriv(s+h*(0.3*k1-0.9*k2+1.2*k3));
  let k5=orbitDeriv(s+h*(-11.0/54.0*k1+2.5*k2-70.0/27.0*k3+35.0/27.0*k4));
  let k6=orbitDeriv(s+h*(1631.0/55296.0*k1+175.0/512.0*k2+575.0/13824.0*k3+44275.0/110592.0*k4+253.0/4096.0*k5));
  let next=s+h*(37.0/378.0*k1+250.0/621.0*k3+125.0/594.0*k4+512.0/1771.0*k6);
  let error=h*((37.0/378.0-2825.0/27648.0)*k1+(250.0/621.0-18575.0/48384.0)*k3+(125.0/594.0-13525.0/55296.0)*k4-277.0/14336.0*k5+(512.0/1771.0-0.25)*k6);
  return vec3f(next,length(error)/max(length(s),1.0));
}

fn schUApsis(e2: f32) -> f32 {
  let x = (2.0 / SCH_MU) * e2 - 1.0;
  return 1.0/3.0 + (2.0/3.0) * sin(asin(clamp(x, -1.0, 1.0)) / 3.0);
}
fn texUfromE2(e2: f32) -> f32 {
  if (e2 < SCH_MU) { return 0.5 - sqrt(-log(max(1e-12, 1.0 - e2 / SCH_MU)) / 50.0); }
  return 0.5 + sqrt(-log(max(1e-12, 1.0 - SCH_MU / max(e2, SCH_MU + 1e-12))) / 50.0);
}
fn texVfromE2U(e2: f32, uu: f32) -> f32 {
  if (e2 > SCH_MU) {
    let x = select(sqrt(max(0.0, uu - 2.0/3.0)), -sqrt(max(0.0, 2.0/3.0 - uu)), uu < 2.0/3.0);
    return (SQRT_2_3 + x) / (SQRT_2_3 + SQRT_1_3);
  }
  return 1.0 - sqrt(max(0.0, 1.0 - uu / max(schUApsis(e2), 1e-8)));
}
fn unitToTexel(x: f32, n: f32) -> f32 {
  return 0.5 / n + x * (1.0 - 1.0 / n);
}
fn sampleBilinearRg(tex: texture_2d<f32>, uv: vec2f) -> vec2f {
  let dim = vec2f(textureDimensions(tex));
  let p = uv * dim - 0.5;
  let i0f = clamp(floor(p), vec2f(0.0), max(dim - 2.0, vec2f(0.0)));
  let f = clamp(p - i0f, vec2f(0.0), vec2f(1.0));
  let i = vec2i(i0f);
  let a = textureLoad(tex, i, 0).xy;
  let b = textureLoad(tex, i + vec2i(1, 0), 0).xy;
  let c = textureLoad(tex, i + vec2i(0, 1), 0).xy;
  let d = textureLoad(tex, i + vec2i(1, 1), 0).xy;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
fn sampleDeflection(e2: f32, uu: f32) -> vec2f {
  let dim = vec2f(textureDimensions(deflTex));
  let tu = unitToTexel(texUfromE2(e2), dim.x);
  let tv = unitToTexel(texVfromE2U(e2, uu), dim.y);
  return sampleBilinearRg(deflTex, vec2f(tu, tv));
}
fn lookupApsis(e2: f32) -> f32 {
  if (e2 >= SCH_MU) { return 1e20; }
  let n = f32(textureDimensions(apsisTex).x);
  let tu = texUfromE2(e2);
  let x = clamp(tu * n - 0.5, 1.0, n - 3.0);
  let i = i32(floor(x));
  let f = x - f32(i);
  let n1 = i32(n) - 1;
  let p0 = textureLoad(apsisTex, vec2i(max(i - 1, 0), 0), 0).x;
  let p1 = textureLoad(apsisTex, vec2i(i, 0), 0).x;
  let p2 = textureLoad(apsisTex, vec2i(i + 1, 0), 0).x;
  let p3 = textureLoad(apsisTex, vec2i(min(i + 2, n1), 0), 0).x;
  return p1 + 0.5 * f * (p2 - p0 + f * (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3 + f * (3.0 * (p1 - p2) + p3 - p0)));
}
fn phiUb(e2: f32) -> f32 {
  return (1.0 + e2) / (1.0 / 3.0 + 2.0 * e2 * sqrt(e2));
}
fn texUinv(e2: f32) -> f32 {
  return 1.0 / (1.0 + 6.0 * e2);
}
fn sampleInvColumn(col: i32, phi: f32) -> vec2f {
  let dim = vec2i(textureDimensions(invTex));
  let n = f32(dim.x); let m = f32(dim.y);
  let texu = (f32(col) + 0.5) / n;
  let e2c = select((1.0 / texu - 1.0) / 6.0, 1e6, texu <= 1e-6);
  let y = clamp(clamp(phi / phiUb(e2c), 0.0, 1.0) * m - 0.5, 0.0, m - 1.0001);
  let j = i32(floor(y));
  let fv = y - f32(j);
  let a = textureLoad(invTex, vec2i(col, j), 0).xy;
  let b = textureLoad(invTex, vec2i(col, min(j + 1, dim.y - 1)), 0).xy;
  return mix(a, b, fv);
}
fn lookupInverseRadius(e2: f32, phi: f32) -> vec2f {
  let n = i32(textureDimensions(invTex).x);
  let x = clamp(texUinv(e2) * f32(n) - 0.5, 0.0, f32(n) - 1.0001);
  let i = i32(floor(x));
  let fu = x - f32(i);
  return mix(sampleInvColumn(i, phi), sampleInvColumn(min(i + 1, n - 1), phi), fu);
}
fn schMayHitDisk(s: vec2f, e2: f32, emission: bool) -> bool {
  if (!emission) { return false; }
  let uLim = 1.0 / (DISK_OUT + 0.5);
  if (s.x > uLim) { return true; }
  if (s.y > 0.0) {
    let uMax = select(1.0, schUApsis(e2), e2 < SCH_MU);
    if (uMax > uLim) { return true; }
  }
  return false;
}
fn schEquatorial(er: vec3f, ep: vec3f) -> bool {
  let nOrbit = cross(er, ep);
  return length(vec3f(nOrbit.z, 0.0, -nOrbit.x)) < 1e-3;
}
fn tableHitDir(er: vec3f, ep: vec3f, phiOut: f32, uHit: f32, wHit: f32) -> vec3f {
  let rhat = er * cos(phiOut) + ep * sin(phiOut);
  let phat = -er * sin(phiOut) + ep * cos(phiOut);
  return -wHit * rhat + uHit * phat;
}
fn tableApplyHit(col: vec3f, T: f32, pHit: vec3f, E: f32, Lz: f32, time: f32, doppler: f32, phi: f32, dir: vec3f) -> vec4f {
  let nd = normalize(dir);
  let path = 0.040 / max(abs(nd.y), 1e-4);
  return hitPlane(col, T, pHit - 0.5 * path * nd, pHit + 0.5 * path * nd, E, Lz, time, doppler, phi, 0.020);
}
fn tableSchwarzschildSky(pos: vec3f, photon: vec4f, er: vec3f, ep: vec3f, s: vec2f, L: f32, time: f32, doppler: f32, emission: bool) -> TraceResult {
  let uu = s.x; let w = s.y; let E = photon.w;
  let e2 = w * w + uu * uu * (1.0 - uu);
  let captured = (e2 >= SCH_MU && w > 0.0) || (e2 < SCH_MU && uu > 2.0 / 3.0);
  var rMin = 1.0 / max(uu, 1e-8);
  if (e2 < SCH_MU) { rMin = min(rMin, 1.0 / max(schUApsis(e2), 1e-8)); }
  var col = vec3f(0.0);
  var T = 1.0;
  let Lz = -cross(pos, photon.xyz).y;
  if (emission) {
    let velCam = L * (-w * er + uu * ep);
    let delta = acos(clamp(dot(er, normalize(velCam)), -1.0, 1.0));
    let nOrbit = cross(er, ep);
    var tvec = vec3f(nOrbit.z, 0.0, -nOrbit.x);
    let tlen = length(tvec);
    if (tlen >= 1e-3) {
      tvec = tvec / tlen;
      if (dot(tvec, ep) < 0.0) { tvec = -tvec; }
      let alpha = acos(clamp(dot(er, tvec), -1.0, 1.0));
      let look0 = sampleDeflection(e2, uu);
      let DaHit = lookupApsis(e2);
      let phiAhit = DaHit + 1.57079632679;
      var sg = sign(w);
      if (sg == 0.0) { sg = -1.0; }
      var phi = look0.y + select(delta, PI - delta, sg > 0.0) + sg * alpha;
      let phi0 = (phi % PI + PI) % PI;
      let ui0 = lookupInverseRadius(e2, phi0);
      if (phi0 < phiAhit) {
        let side = sg * (ui0.x - uu);
        if (side > 1e-3 || (side > -1e-3 && alpha < delta)) {
          let r = 1.0 / max(ui0.x, 1e-8);
          if (r >= DISK_IN && r <= DISK_OUT) {
            let phiOut = alpha + phi - phi0;
            let wHit = sg * sqrt(max(0.0, e2 - ui0.x * ui0.x * (1.0 - ui0.x)));
            let acc = tableApplyHit(col, T, (er * cos(phiOut) + ep * sin(phiOut)) / max(ui0.x, 1e-8), E, Lz, time, doppler, phiOut, tableHitDir(er, ep, phiOut, ui0.x, wHit));
            col = acc.xyz; T = acc.w;
          }
        }
      }
      phi = 2.0 * phiAhit - phi;
      let phi1 = (phi % PI + PI) % PI;
      let ui1 = lookupInverseRadius(e2, phi1);
      if (e2 < SCH_MU && sg > 0.0 && phi1 < phiAhit) {
        let r = 1.0 / max(ui1.x, 1e-8);
        if (r >= DISK_IN && r <= DISK_OUT) {
          let phiOut = alpha + phi - phi1;
          let wHit = -sg * sqrt(max(0.0, e2 - ui1.x * ui1.x * (1.0 - ui1.x)));
          let acc = tableApplyHit(col, T, (er * cos(phiOut) + ep * sin(phiOut)) / max(ui1.x, 1e-8), E, Lz, time, doppler, phiOut, tableHitDir(er, ep, phiOut, ui1.x, wHit));
          col = acc.xyz; T = acc.w;
        }
      }
    }
  }
  if (cinemaLook() > 0.5 && emission && rMin < 1.542 && rMin > 1.502 * 0.985) {
    let pr = exp(-pow((rMin - 1.502) * 110.0, 2.0));
    col += T * vec3f(1.00, 0.68, 0.22) * pr * 0.25;
  }
  if (captured) { return TraceResult(col, pos, photon.xyz, vec4f(1.0, 0.0, 0.0, 0.0)); }
  if (T < 0.012) { return TraceResult(col, pos, photon.xyz, vec4f(3.0, 0.0, 0.0, 0.0)); }
  let look = sampleDeflection(e2, uu);
  let Da = lookupApsis(e2);
  let uEsc = 1.0 / 80.0;
  let lookEsc = sampleDeflection(e2, uEsc);
  let wInEsc = sqrt(max(1e-16, e2 - uEsc * uEsc * (1.0 - uEsc)));
  let phiA = Da + 1.57079632679;
  let phiCam = look.y + atan2(uu, max(abs(w), 1e-12));
  let phiEscIn = lookEsc.y + atan2(uEsc, wInEsc);
  let phiSky = 2.0 * phiA - phiEscIn - phiCam;
  let c = cos(phiSky); let sn = sin(phiSky);
  let rhat = er * c + ep * sn;
  let phat = -er * sn + ep * c;
  let ww = -sqrt(max(0.0, e2 - uEsc * uEsc * (1.0 - uEsc)));
  let vel = normalize(-ww * rhat + uEsc * phat);
  let point = rhat * 80.0;
  let p = L * uEsc * phat + ((-L * ww - uEsc * E) / max(1.0 - uEsc, 1e-5)) * rhat;
  if (T > 0.008) { col += recordSky(vel,rMin,T,false); }
  return TraceResult(col, point, p, vec4f(2.0, 0.0, 0.0, 0.0));
}

fn traceSchwarzschildSky(pos: vec3f, photon: vec4f, time: f32, doppler: f32, steps: f32, emission: bool) -> TraceResult {
  var vel=kerrVel(pos,photon.xyz,photon.w,0.0);
  let er=normalize(pos); let angular=cross(pos,vel);
  let L=length(angular); let E=photon.w; let Lz=-cross(pos,photon.xyz).y;
  if (L < 2e-5) {
    let inward=dot(pos,vel)<0.0;
    var color=vec3f(0.0);
    if (!inward) { color=recordSky(normalize(vel),length(pos),1.0,false); }
    return TraceResult(color,pos,photon.xyz,vec4f(select(2.0,1.0,inward),0.0,0.0,0.0));
  }
  let ep=normalize(cross(angular,pos));
  var s=vec2f(1.0/length(pos),-dot(vel,er)/L);
  let e2Table=s.y*s.y+s.x*s.x*(1.0-s.x);
  if (tableOn() > 0.5 && (!emission || !schEquatorial(er, ep))) {
    return tableSchwarzschildSky(pos, photon, er, ep, s, L, time, doppler, emission);
  }
  let initialOrbitEnergy=dot(s,s)-s.x*s.x*s.x;
  var phi=0.0; var nextH=0.058; var rMin=length(pos); var Tr=1.0;
  var status=0.0; var attempts=0.0; var accepted=0.0;
  let budget=min(640.0,max(96.0,steps*2.0));
  let tolerance=2e-7*pow(130.0/max(steps,48.0),2.0);
  var col=vec3f(0.0); var point=pos;
  for (var i=0; i<640; i++) {
    if (f32(i)>=budget) { break; }
    attempts=f32(i+1);
    if (s.x >= 1.0/1.008) { status=1.0; break; }
    if (s.x <= 1.0/80.0 && s.y < 0.0) { status=2.0; break; }
    var h=min(nextH,0.16);
    if (emission && s.x>1.0/10.0 && abs(point.y)*s.x<0.20) { h=min(h,0.032); }
    var trial=orbitTrial(s,h);
    let error=trial.z/tolerance;
    if (!all(abs(trial)<vec3f(1e30))) { status=4.0; break; }
    nextH=h*clamp(0.85*pow(max(error,1e-6),-0.2),0.2,2.5);
    if (error>1.0) { continue; }
    if (trial.x<=1.0/80.0 && trial.y<0.0) {
      var escapeH=h*clamp((s.x-1.0/80.0)/max(s.x-trial.x,1e-12),0.0,1.0);
      for (var j=0; j<3; j++) {
        trial=orbitTrial(s,escapeH);
        escapeH=clamp(escapeH-(trial.x-1.0/80.0)/min(trial.y,-1e-8),0.0,h);
      }
      h=escapeH; trial=orbitTrial(s,h); status=2.0;
    }
    phi+=h; s=trial.xy; accepted+=1.0;
    rMin=min(rMin,1.0/max(s.x,1e-8));
    let nextPoint=(er*cos(phi)+ep*sin(phi))/max(s.x,1e-8);
    if (emission) {
      let acc=hitPlane(col,Tr,point,nextPoint,E,Lz,time,doppler,phi,0.020);
      col=acc.xyz; Tr=acc.w;
    }
    point=nextPoint;
    if (Tr<0.012) { status=3.0; break; }
    if (status==2.0) { break; }
  }
  let rhat=er*cos(phi)+ep*sin(phi); let phat=-er*sin(phi)+ep*cos(phi);
  vel=L*(-s.y*rhat+s.x*phat);
  let p=L*s.x*phat+((-L*s.y-s.x*E)/max(1.0-s.x,1e-5))*rhat;
  if (cinemaLook() > 0.5 && emission && status>0.0 && status<4.0) {
    let rph = 1.502;
    if (rMin<rph+0.04 && rMin>rph*0.985) {
      let pr=exp(-pow((rMin-rph)*110.0,2.0));
      col+=Tr*vec3f(1.00,0.68,0.22)*pr*0.95;
    }
  }
  if (status==2.0 && Tr>0.008) { col+=recordSky(normalize(vel),rMin,Tr,false); }
  let drift=(dot(s,s)-s.x*s.x*s.x-initialOrbitEnergy)/max(abs(initialOrbitEnergy),1e-8);
  return TraceResult(col,point,p,vec4f(status,attempts,accepted,drift));
}

fn shadePixel(inp: FSIn) -> vec4f {
  let res = u.res_time_steps.xy;
  let time = u.res_time_steps.z;
  let steps = u.res_time_steps.w;
  let camPos = u.camPos_focal.xyz;
  let focal = u.camPos_focal.w;
  let skyGain = u.rot0_sky.w;
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  let lensing = u.rot1_physx.w;
  let doppler = u.rot2_physy.w;
  let jitter = u.jitter_pad.xy;
  let beta = u.beta_pad.xyz;
  let jets = u.beta_pad.w;

  // Camera coordinates point upward, unlike top-left texture coordinates.
  var uv = (vec2f(inp.uv.x, 1.0-inp.uv.y)*2.0-1.0) + jitter;
  uv.x *= res.x/res.y;

  var pos = camPos;
  let nCam = normalize(vec3f(uv, -focal));
  let photon = launchPhoton(nCam, camRot, pos, beta);
  var vel = kerrVel(pos,photon.xyz,photon.w,select(0.0,u.jitter_pad.w*0.5,kerrOn()>0.5));
  let E = photon.w;
  let Lz = -cross(pos,photon.xyz).y;

  var col = vec3f(0.0);
  var Tr = 1.0;

  if (lensing < 0.5) {
    if (abs(vel.y) > 1e-6) {
      let tHit = -pos.y / vel.y;
      if (tHit > 0.0) {
        let hit = pos + vel*tHit;
        let acc = hitPlane(col, Tr, pos, hit - vec3f(0.0, sign(pos.y)*1e-4, 0.0), E, Lz, time, doppler, 0.0, 0.0);
        col = acc.xyz; Tr = acc.w;
      }
    }
  } else if (kerrOn() > 0.5) {
    {
      let dither0 = fract(dot(inp.uv*res + jitter*37.0, vec2f(0.06711, 0.005837)));
      if (u.flags.y > 1.5) {
        let px = 2.0 / max(res.y, 8.0);
        var acc = vec3f(0.0);
        for (var k = 0u; k < 4u; k++) {
          skyIndex=i32(k);
          if(f32(k) >= u.flags.y){ break; }
          let ox = select(-0.25, 0.25, (k & 1u) != 0u);
          let oy = select(-0.25,0.25,select((k & 2u) != 0u,k == 1u,u.flags.y < 3.0));
          let pk = launchPhoton(normalize(vec3f(uv + vec2f(ox, oy)*px, -focal)), camRot, pos, beta);
          acc += traceKerrSky(pos, pk, fract(dither0 + f32(k)*0.37), time, doppler, steps, jets,true).color;
        }
        col = acc / u.flags.y;
      } else {
        col = traceKerrSky(pos, photon, dither0, time, doppler, steps, jets,true).color;
      }
    }
    return vec4f(col, 1.0);
  } else {
    return vec4f(traceSchwarzschildSky(pos,photon,time,doppler,steps,true).color,1.0);
  }

  if (Tr>0.008) { col+=recordSky(normalize(vel),length(pos),Tr,false); }
  return vec4f(col, 1.0);
}

@fragment fn fs(inp: FSIn) -> @location(0) vec4f {
  // Both looks defer the sky: catalogue stars are points (AM8.b).
  deferSky=true;
  for(var i=0;i<4;i++){
    skyDirection[i]=vec3f(0.0,0.0,1.0);skyWeight[i]=0.0;skyClosest[i]=80.0;skyKerr[i]=false;
  }
  let color=shadePixel(inp);
  pointCompensation=upscaleCompensation(inp.uv*u.res_time_steps.xy);
  // Uniform fragment flow: every lane has finished tracing before derivatives.
  var sky=vec3f(0.0);
  for(var i=0;i<4;i++){
    let dx=dpdx(skyDirection[i]);
    let dy=dpdy(skyDirection[i]);
    if(deferSky && skyWeight[i]>0.0){ sky+=resolveSky(i,dx,dy); }
  }
  let count=select(1.0,max(1.0,u.flags.y),kerrOn()>0.5 && u.rot1_physx.w>0.5);
  return vec4f(color.rgb+sky/count,1.0);
}
