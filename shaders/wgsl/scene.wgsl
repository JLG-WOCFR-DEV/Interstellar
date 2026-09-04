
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
@group(0) @binding(2) var skySamp: sampler;
struct FSIn { @location(0) uv: vec2f }
var<private> gUvX: f32 = 0.0;

const PI = 3.14159265358979;
const RS = 1.0;
const DISK_IN = 3.0;
const DISK_OUT = 9.0;
const NT_PEAK = 0.00091671575;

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
fn background(dir: vec3f, gain: f32, rMin: f32) -> vec3f {
  let pole = smoothstep(0.82, 0.995, abs(dir.y));
  var lon = atan2(dir.z, dir.x);
  lon = mix(lon, 0.0, pole);
  let lat = asin(clamp(dir.y, -1.0, 1.0));
  let uv = vec2f(lon/(2.0*PI), 0.5 - lat/PI);
  var lod = pole * 4.2;
  if (rMin < 1.65) { lod = max(lod, smoothstep(1.65, 1.502, rMin)*1.55); }
  var cat = textureSampleLevel(skyTex, skySamp, uv, lod).rgb;
  cat *= 1.0 - 0.58*smoothstep(2.05, 1.505, rMin);
  return cat * gain * 1.0;
}
fn diskNoise(r: f32, xz: vec2f, t: f32, lod0: f32) -> f32 {
  let phi = atan2(xz.y, xz.x);
  let lr = log(max(r, 1.0));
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
  return mix(c, vec3f(1.00, 0.78, 0.28), smoothstep(0.68, 1.0, t));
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
  if (u.flags.x > 0.5) { return select(0.0, 1.0, gUvX >= 0.5); }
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
fn backgroundFoot(dir: vec3f, gain: f32, rMin: f32, foot: f32) -> vec3f {
  let pole = smoothstep(0.82, 0.995, abs(dir.y));
  var lon = atan2(dir.z, dir.x);
  lon = mix(lon, 0.0, pole);
  let lat = asin(clamp(dir.y, -1.0, 1.0));
  let uv = vec2f(lon/(2.0*PI), 0.5 - lat/PI);
  let pix = pixAng();
  var lod = pole * 4.2;
  lod = max(lod, log2(max(foot / max(pix, 1e-6), 1.0)));
  if (rMin < 1.65) { lod = max(lod, smoothstep(1.65, 1.502, rMin)*1.55); }
  lod = min(lod, 8.0);
  var cat = textureSampleLevel(skyTex, skySamp, uv, lod).rgb;
  let t = clamp(foot / 0.052, 0.0, 1.0);
  if (t > 0.08) {
    let meanC = textureSampleLevel(skyTex, skySamp, uv, min(lod + 2.4, 8.0)).rgb;
    cat = mix(cat, meanC, smoothstep(0.08, 1.0, t));
  }
  cat *= 1.0 - 0.58*smoothstep(2.05, 1.505, rMin);
  return cat * gain;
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
fn ntFlux(R: f32, rIn: f32) -> f32 {
  if (R <= rIn) { return 0.0; }
  let Rs = 3.0 * R / max(rIn, 0.25);
  let sR = sqrt(Rs);
  let s3 = 1.73205080757;
  let s32 = 1.22474487139;
  let Q = sR - s3 + 0.5*s32*log((sR+s32)/(max(sR-s32,1e-5))*(s3-s32)/(s3+s32));
  return max(Q / ((Rs - 1.5)*Rs*Rs*sqrt(Rs)), 0.0);
}
fn diskAt(pos: vec3f, E: f32, Lz: f32, time: f32, doppler: f32) -> vec4f {
  let din = diskIn();
  let R = diskR(pos);
  if (R < din || R > DISK_OUT) { return vec4f(0.0); }
  let env = smoothstep(din, din+0.06, R)*pow(smoothstep(DISK_OUT, DISK_OUT*0.52, R), 1.35);
  if (env < 0.001) { return vec4f(0.0); }
  var lod = 0.0;
  if (kerrOn() > 0.5) {
    let close = 1.0 - clamp(length(u.camPos_focal.xyz)/12.0, 0.0, 1.0);
    lod = clamp(coneWidth()*8.0 + close*0.35, 0.0, 0.85);
  }
  var n = diskNoise(R, pos.xz, time, lod);
  if (kerrOn() > 0.5) {
    let close = 1.0 - clamp(length(u.camPos_focal.xyz)/12.0, 0.0, 1.0);
    n = mix(n, 1.05, close*0.45);
  }
  var g = 1.0;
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
    g = 1.0 / max(ut*(E - Omega*Lz), 1e-4);
    g = clamp(g, 0.18, 2.15);
  }
  let F = ntFlux(R, din);
  let temp = pow(max(F/NT_PEAK, 0.0), 0.38);
  var c = bbColor(clamp(temp * mix(0.82, 1.18, clamp((g-0.7)/1.3, 0.0, 1.0)), 0.0, 1.0));
  if (g > 1.08) { c = mix(c, vec3f(1.00, 0.86, 0.42), smoothstep(1.08, 2.0, g)*0.35); }
  if (g < 0.90) { c = mix(c, vec3f(0.32, 0.04, 0.008), smoothstep(0.90, 0.24, g)*0.90); }
  var beam = pow(g, 3.15);
  beam = 0.22 + 1.65 * beam / (1.0 + 0.48*beam);
  let inner = exp(-pow((R - (din+0.10))/0.14, 2.0));
  let dens = env * n * (0.32 + 0.95*temp);
  let emis = c * beam * (0.10 + 3.4*temp) * (1.0 + 1.35*inner) * 2.7;
  return vec4f(emis, dens);
}
fn hitPlane(col: vec3f, T: f32, a: vec3f, b: vec3f, E: f32, Lz: f32, time: f32, doppler: f32, phi: f32, thick: f32) -> vec4f {
  let y0 = a.y; let y1 = b.y;
  let ymin = min(y0, y1); let ymax = max(y0, y1);
  var s = -1.0;
  if (thick < 1e-4) {
    if (y0*y1 > 0.0) { return vec4f(col, T); }
    let dy = y0 - y1;
    if (abs(dy) < 1e-7) { return vec4f(col, T); }
    s = y0 / dy;
  } else {
    if (ymax < -thick || ymin > thick) { return vec4f(col, T); }
    if (y0*y1 > 0.0) { s = 0.5; }
    else {
      let dy = y0 - y1;
      if (abs(dy) < 1e-7) { return vec4f(col, T); }
      s = y0 / dy;
    }
  }
  if (s < 0.0 || s > 1.0) { return vec4f(col, T); }
  var p = mix(a, b, s);
  p.y = 0.0;
  let d = diskAt(p, E, Lz, time, doppler);
  if (d.w < 0.0002) { return vec4f(col, T); }
  var tau = d.w * mix(0.55, 1.15, clamp(d.w, 0.0, 1.0));
  if (thick > 1e-4) {
    let dy = abs(y1-y0);
    let overlap = min(ymax, thick) - max(ymin, -thick);
    let path = length(b-a) * overlap / max(dy, 1e-5);
    tau *= clamp(path/0.030, 0.25, 1.8);
  }
  let wrap = 1.0 + 0.18*smoothstep(2.6, 4.0, phi) + 0.40*smoothstep(5.4, 6.6, phi);
  return vec4f(col + T * d.xyz * (1.0 - exp(-tau)) * wrap, T * exp(-tau));
}
fn kerrBLR(p: vec3f, a: f32) -> f32 {
  let a2 = a*a; let R2 = dot(p,p);
  return sqrt(max(0.5*(R2 - a2 + sqrt(max((R2-a2)*(R2-a2) + 4.0*a2*p.y*p.y, 0.0))), 1e-10));
}
fn kerrNull(x: vec3f, a: f32) -> vec4f {
  let a2 = a*a; let r = kerrBLR(x, a); let r2 = r*r; let ra = r2 + a2;
  let k = vec3f((r*x.x + a*x.z)/ra, x.y/max(r, 1e-8), (r*x.z - a*x.x)/ra);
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
  let k = vec3f((r*x.x + a*x.z)/ra, x.y/max(r, 1e-8), (r*x.z - a*x.x)/ra);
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
  let nx = r*x.x + a*x.z;
  let nz = r*x.z - a*x.x;
  let dkx = (dr*x.x + vec3f(r, 0.0, a))*invra - nx*(2.0*r*invra2)*dr;
  let dky = (vec3f(0.0, r, 0.0) - x.y*dr)*invr2;
  let dkz = (dr*x.z + vec3f(-a, 0.0, r))*invra - nz*(2.0*r*invra2)*dr;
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
fn kerrFixNull(x: vec3f, p: vec3f, pt: f32, a: f32) -> vec3f {
  let n = kerrNull(x, a);
  let k = n.xyz; let f = n.w;
  let plen = length(p);
  if (plen < 1e-8) { return p; }
  let nh = p / plen;
  let kn = dot(k, nh);
  let A = 1.0 - f*kn*kn;
  let B = -2.0*f*kn;
  let C = -f - pt*pt;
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
  let y0 = a.y; let y1 = b.y;
  let ymin = min(y0, y1); let ymax = max(y0, y1);
  if (ymax < -thick || ymin > thick) { return vec4f(col, T); }
  var s = -1.0;
  if (y0*y1 > 0.0) {
    s = 0.5;
  } else {
    let dy = da.y * h;
    let A = y1 - y0 - dy;
    let Blin = dy;
    let C = y0;
    if (abs(A) < 1e-7) {
      let den = y0 - y1;
      if (abs(den) < 1e-7) { return vec4f(col, T); }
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
        if (abs(den) < 1e-7) { return vec4f(col, T); }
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
  let dy = abs(y1 - y0);
  let overlap = min(ymax, thick) - max(ymin, -thick);
  var path = length(b-a) * overlap / max(dy, 1e-5);
  path = clamp(path, 0.002, 0.06);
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
fn boostCartesian(n: vec3f, v: vec3f) -> vec3f {
  let v2 = clamp(dot(v, v), 0.0, 0.999);
  if (v2 < 1e-8) { return n; }
  let gamma = inverseSqrt(1.0 - v2);
  let vd = dot(v, n);
  return normalize(n + v*(gamma*gamma/(gamma+1.0)*vd + gamma));
}
fn zamoVel(pos: vec3f) -> vec3f {
  let a = u.jitter_pad.w * 0.5;
  if (abs(a) < 1e-6) { return vec3f(0.0); }
  let r = kerrBLR(pos, a);
  let rho = length(pos.xz);
  let st2 = clamp((rho*rho)/max(r*r, 1e-8), 0.0, 1.0);
  let Delta = max(r*r - r + a*a, 1e-8);
  let ra2 = r*r + a*a;
  let A = ra2*ra2 - Delta*a*a*st2;
  let omega = (a * r) / max(A, 1e-8);
  let ePh = select(vec3f(0.0, 0.0, 1.0), vec3f(-pos.z, 0.0, pos.x)/rho, rho > 1e-4);
  return ePh * clamp(omega * rho, -0.35, 0.35);
}
fn launchVel(nCam: vec3f, camRot: mat3x3f, pos: vec3f, beta: vec3f) -> vec3f {
  var vel = normalize(camRot * nCam);
  if (dot(beta, beta) > 1e-5) {
    let tet = staticTetrad(pos);
    let er = tet[0]; let eTh = tet[1]; let ePh = tet[2];
    var nObs = normalize(vec3f(dot(vel, er), dot(vel, eTh), dot(vel, ePh)));
    let b2 = clamp(dot(beta, beta), 0.0, 0.999);
    let gamma = inverseSqrt(1.0 - b2);
    let bd = dot(beta, nObs);
    let kSs = nObs + beta*(gamma*gamma/(gamma+1.0)*bd + gamma);
    vel = normalize(er*kSs.x + eTh*kSs.y + ePh*kSs.z);
  } else if (kerrOn() > 0.5) {
    vel = boostCartesian(vel, zamoVel(pos));
  }
  return vel;
}
fn traceKerrSky(pos: vec3f, vel0: vec3f, E: f32, Lz: f32, dither0: f32, time: f32, doppler: f32, steps: f32, jets: f32) -> vec3f {
  var col = vec3f(0.0);
  var Tr = 1.0;
  var captured = false;
  let astar = clamp(u.jitter_pad.w, 0.0, 0.998);
  let a = astar * 0.5;
  let rp = rHorizon(astar);
  let rph = rPhoton(astar);
  var x = pos;
  var p = vel0;
  let pt = -1.0;
  var rMin = kerrBLR(x, a);
  let camR = length(pos);
  let phScale = clamp(camR/12.0, 0.20, 1.0);
  let thick = clamp(0.0030*camR, 0.018, 0.040);
  var nHit = 0;
  var escaped = false;
  // Keep extra precision near the hole, but let the quality preset lower the
  // far-field budget. The former 210-step floor made low/medium ineffective.
  var stepBudget = max(steps, mix(360.0, 160.0, clamp(camR/17.0, 0.0, 1.0)));
  if (camR < 9.0) { stepBudget = 380.0; }
  for (var i = 0; i < 380; i++) {
    if (f32(i) > stepBudget) { break; }
    let r = kerrBLR(x, a);
    if (r < rp + 0.010) { captured = true; break; }
    if (r > 80.0 && dot(x, p) > 0.0 && i > 6) { escaped = true; break; }
    rMin = min(rMin, r);
    let dxp = kerrVel(x, p, pt, a);
    let speed = max(length(dxp), 0.15);
    var h = clamp(0.17 * r / speed, 0.002, 0.12);
    if (r < rph*2.3 && r > rp) {
      let w = clamp((r - rp) / max(rph*1.35, 0.2), 0.0, 1.0);
      h = min(h, mix(0.0034, 0.016, w) * phScale);
    }
    let dAng = length(cross(x, dxp)) / max(dot(x,x), 0.4);
    h = min(h, 0.10 / max(dAng, 1e-5));
    if (x.y*dxp.y < 0.0) {
      let hCross = abs(x.y) / max(abs(dxp.y), 1e-5);
      if (hCross < h*1.25) { h = clamp(hCross*1.02, 0.0008, h); }
    }
    if (r < rph*2.3 && r > rp) { h *= 0.78 + 0.44 * fract(dither0 + f32(i)*0.6180339887); }
    h = clamp(h, 0.0009, 0.12);
    var st = kerrRK4(x, p, pt, a, h);
    st.p = kerrFixNull(st.x, st.p, pt, a);
    let crossed = x.y*st.x.y <= 0.0;
    let fade = select(select(0.13, 0.28, nHit == 1), 1.0, nHit == 0);
    let acc = hitKerrDisk(col, Tr, x, st.x, dxp, h, E, Lz, time, doppler, fade, thick);
    col = acc.xyz; Tr = acc.w;
    if (jets > 0.5 && r > rp+0.08) {
      let rho = length(st.x.xz);
      let spine = exp(-rho*rho / max(0.05 + 0.014*abs(st.x.y), 0.02));
      let along = smoothstep(0.50, 1.9, abs(st.x.y)) * exp(-0.065*abs(st.x.y));
      col += Tr * vec3f(0.38, 0.68, 1.08) * spine * along * 2.4 * h;
    }
    if (crossed) { nHit = nHit + 1; }
    x = st.x; p = st.p;
    if (Tr < 0.012) { break; }
  }
  if (!captured) {
    let w = max(coneWidth()*1.7, 0.005);
    let limb = 1.0 - smoothstep(rp + 0.35*w, rph + max(0.045, 3.5*w), rMin);
    Tr *= mix(1.0, 0.28, limb);
  }
  var vel = normalize(kerrVel(x, p, pt, a));
  {
    let k = mix(68.0, 110.0, clamp(length(u.camPos_focal.xyz)/14.0, 0.0, 1.0));
    let s0 = 1.0 / k;
    let s = max(s0, coneWidth()*0.45);
    let peak = (s0*s0) / max(s*s, 1e-8);
    let d = rMin - rph;
    let pr = peak * (exp(-0.5*(d*d)/(s*s)) + 0.005*exp(-(d*d)/(18.0*s*s)));
    col += Tr * vec3f(1.00, 0.68, 0.22) * pr * 1.12;
  }
  if (!captured && Tr > 0.008) {
    let D = normalize(vel);
    let rEnd = kerrBLR(x, a);
    let stuck = !escaped && rMin < rph*1.85 && rEnd < 8.0;
    let foot = select(skyFoot(D, rMin), 0.06, stuck);
    col += Tr * backgroundFoot(D, u.rot0_sky.w, rMin, foot);
  }
  return col;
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
@fragment fn fs(inp: FSIn) -> @location(0) vec4f {
  gUvX = inp.uv.x;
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

  var uv = (inp.uv*2.0-1.0) + jitter;
  uv.x *= res.x/res.y;

  var pos = camPos;
  let nCam = normalize(vec3f(uv, -focal));
  var vel = launchVel(nCam, camRot, pos, beta);
  let E = 1.0;
  let Lz = pos.z*vel.x - pos.x*vel.z;

  var col = vec3f(0.0);
  var Tr = 1.0;
  var captured = false;
  var rMin = length(pos);

  let Lvec = cross(pos, vel);
  let L = length(Lvec);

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
    if (L < 2.0e-4) {
      if (dot(pos, vel) < 0.0) { captured = true; }
      if (!captured && Tr > 0.008) { col += Tr * background(normalize(vel), skyGain, rMin); }
    } else {
      let dither0 = fract(dot(inp.uv*res + jitter*37.0, vec2f(0.06711, 0.005837)));
      if (u.flags.y > 0.5) {
        let px = 2.0 / max(res.y, 8.0);
        var acc = vec3f(0.0);
        for (var k = 0u; k < 4u; k++) {
          let ox = select(-0.25, 0.25, (k & 1u) != 0u);
          let oy = select(-0.25, 0.25, (k & 2u) != 0u);
          let vk = launchVel(normalize(vec3f(uv + vec2f(ox, oy)*px, -focal)), camRot, pos, beta);
          let Lk = pos.z*vk.x - pos.x*vk.z;
          acc += traceKerrSky(pos, vk, E, Lk, fract(dither0 + f32(k)*0.37), time, doppler, steps, jets);
        }
        col = acc * 0.25;
      } else {
        col = traceKerrSky(pos, vel, E, Lz, dither0, time, doppler, steps, jets);
      }
    }
    return vec4f(col, 1.0);
  } else if (L < 2.0e-4) {
    if (dot(pos, vel) < 0.0) { captured = true; }
  } else {
    let er0 = pos / max(length(pos), 1e-8);
    let eph0 = normalize(cross(Lvec, pos));
    var uu = 1.0 / max(length(pos), 1e-8);
    let rdot = dot(vel, er0);
    var ww = -rdot / L;
    var phi = 0.0;
    var p0 = pos;
    for (var i = 0; i < 220; i++) {
      if (f32(i) > steps) { break; }
      if (uu > 0.992) { captured = true; break; }
      let r = 1.0 / max(uu, 1e-8);
      rMin = min(rMin, r);
      if (r > 70.0 && ww < 0.0 && i > 6) { break; }
      var dphi = 0.058;
      let ps = abs(uu - 0.6666667);
      if (ps < 0.12) { dphi = mix(0.016, 0.058, clamp(ps/0.12, 0.0, 1.0)); }
      if (abs(p0.y)*uu < 0.20) { dphi = min(dphi, 0.032); }
      let nw = orbitRK4(uu, ww, dphi);
      uu = nw.x; ww = nw.y;
      phi = phi + dphi;
      if (uu <= 1e-7) { break; }
      let cosp = cos(phi); let sinp = sin(phi);
      let rhat = er0*cosp + eph0*sinp;
      pos = rhat / max(uu, 1e-8);
      if (uu > 0.992) {
        captured = true;
        let accC = hitPlane(col, Tr, p0, pos, E, Lz, time, doppler, phi, 0.020);
        col = accC.xyz; Tr = accC.w;
        break;
      }
      let acc = hitPlane(col, Tr, p0, pos, E, Lz, time, doppler, phi, 0.020);
      col = acc.xyz; Tr = acc.w;
      if (Tr < 0.012) { break; }
      p0 = pos;
    }
    let cosp = cos(phi); let sinp = sin(phi);
    let rhat = er0*cosp + eph0*sinp;
    let phat = -er0*sinp + eph0*cosp;
    let r = 1.0 / max(uu, 1e-8);
    vel = normalize(-r*r*ww*rhat + r*phat);
  }

  {
    let rph = 1.502;
    if (rMin < rph+0.04 && rMin > rph*0.985) {
      let pr = exp(-pow((rMin - rph)*110.0, 2.0));
      col += Tr * vec3f(1.00, 0.68, 0.22) * pr * 0.95;
    }
  }

  if (!captured && Tr > 0.008) {
    let bg = background(normalize(vel), skyGain, rMin);
    col += Tr*bg;
  }
  return vec4f(col, 1.0);
}
