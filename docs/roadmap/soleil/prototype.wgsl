// Feasibility prototype for docs/roadmap/SOLEIL.md. Not part of the app.
// Photosphere, chromosphere, coronal loops, prominences, spicules and corona,
// for a Sun of radius 1. Run it with: node docs/roadmap/soleil/prototype.js
struct U { res: vec4f, cam: vec4f, r0: vec4f, r1: vec4f, r2: vec4f, opt: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var p = array<vec2f,3>(vec2f(-1.0,-1.0), vec2f(3.0,-1.0), vec2f(-1.0,3.0)); return vec4f(p[i], 0.0, 1.0);
}
override SURF = true; override CHROMO = true; override LOOPS = true; override PROM = true; override SPIC = true;
const PI = 3.14159265;
const MM = 0.0014368; // one megametre in solar radii
fn h13(q: vec3f) -> f32 { var p = fract(q*0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y)*p.z); }
fn h33(q: vec3f) -> vec3f { var p = fract(q*vec3f(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx)*p.zyx); }
fn vn(x: vec3f) -> f32 {
  let i = floor(x); var f = x - i; f = f*f*(3.0 - 2.0*f);
  return mix(mix(mix(h13(i), h13(i+vec3f(1.,0.,0.)), f.x), mix(h13(i+vec3f(0.,1.,0.)), h13(i+vec3f(1.,1.,0.)), f.x), f.y),
             mix(mix(h13(i+vec3f(0.,0.,1.)), h13(i+vec3f(1.,0.,1.)), f.x), mix(h13(i+vec3f(0.,1.,1.)), h13(i+vec3f(1.,1.,1.)), f.x), f.y), f.z);
}
fn fbm(x: vec3f, n: i32) -> f32 { var s = 0.0; var a = 0.5; var p = x; for (var i = 0; i < n; i++) { s += a*(vn(p) - 0.5); p = p.yzx*2.03 + 7.1; a *= 0.55; } return s; }

fn vn3(x: vec3f) -> vec3f { // vector value noise, 0..1
  let i = floor(x); var f = x - i; f = f*f*(3.0 - 2.0*f);
  return mix(mix(mix(h33(i), h33(i+vec3f(1.,0.,0.)), f.x), mix(h33(i+vec3f(0.,1.,0.)), h33(i+vec3f(1.,1.,0.)), f.x), f.y),
             mix(mix(h33(i+vec3f(0.,0.,1.)), h33(i+vec3f(1.,0.,1.)), f.x), mix(h33(i+vec3f(0.,1.,1.)), h33(i+vec3f(1.,1.,1.)), f.x), f.y), f.z);
}
// Convection cells as a pulsing power diagram over the 8 nearest seeds: x = border distance, y = id, z = distance to the seed.
fn cells(x: vec3f, t: f32) -> vec3f {
  let i = floor(x - 0.5); let f = x - i; var a = 9.0; var b = 9.0; var id = 0.0; var c = 9.0;
  for (var k = 0; k < 8; k++) {
    let g = vec3f(f32(k & 1), f32((k >> 1) & 1), f32(k >> 2)); let h = h33(i + g);
    let d = g + 0.5 + 0.75*(h - 0.5) - f; let q = dot(d, d);
    let r = q - 0.30*(0.5 + 0.5*sin(t*(0.7 + 0.6*h.y) + 6.2832*h.z)); // weight pulses: cells grow, shrink and vanish
    if (r < a) { b = a; a = r; id = h.x; c = q; } else if (r < b) { b = r; }
  }
  return vec3f(b - a, id, c);
}
struct AR { c: vec3f, s: f32, e: vec3f, k: f32 }
fn region(i: i32) -> AR {
  var lat = 0.28; var lon = 0.35; var s = 0.075; var tilt = 0.12;
  switch (i) { case 0: {} case 1: { lat = -0.30; lon = -0.62; s = 0.055; tilt = -0.15; }
    case 2: { lat = 0.22; lon = 1.45; s = 0.085; tilt = 0.1; } default: { lat = -0.2; lon = -1.52; s = 0.07; tilt = -0.2; } }
  var r: AR; r.c = vec3f(cos(lat)*sin(lon), sin(lat), cos(lat)*cos(lon)); r.s = s; r.k = f32(i);
  let east = normalize(cross(vec3f(0.,1.,0.), r.c)); r.e = normalize(east*cos(tilt) - cross(r.c, east)*sin(tilt)); return r;
}
// Horizontal magnetic field: two poles per region over a random quiet field.
fn field(n: vec3f, w: vec3f) -> vec4f {
  var b = (w - 0.5)*1.1; var near = 0.0;
  for (var i = 0; i < 4; i++) { let r = region(i);
    for (var k = -1.0; k < 2.0; k += 2.0) { let d = (n - normalize(r.c + r.e*k*0.9*r.s))/r.s; let q = dot(d, d) + 0.05; b += k*d/(q*sqrt(q))*0.9; near += exp(-q*0.35); } }
  return vec4f(b - n*dot(n, b), near);
}
// Spots: x = umbra, y = penumbra, z = filament pattern, w = plage.
fn spots(n: vec3f, foot: f32) -> vec4f {
  var o = vec4f(0.0);
  for (var i = 0; i < 4; i++) {
    let r = region(i); let d0 = (n - r.c)/r.s; let m = dot(d0, d0); if (m > 14.0) { continue; }
    let up = cross(r.c, r.e); let nz = fbm(n*48.0 + r.k, 4);
    let pl = exp(-m*0.30)*smoothstep(-0.16, 0.26, nz + 0.20*exp(-m*0.5)); o.w = max(o.w, pl);
    for (var k = 0; k < 5; k++) {
      let h = h33(vec3f(f32(k), r.k, 5.0)); var R = r.s*0.34; var pos = r.e*0.95;
      if (k == 1) { R = r.s*0.23; pos = -r.e*0.9; } else if (k > 1) { R = r.s*(0.05 + 0.07*h.x); pos = r.e*(h.y*2.4 - 1.2) + up*(h.z - 0.5)*0.9; }
      let d = n - normalize(r.c + pos*r.s); let l = length(d); if (l > 1.5*R) { continue; }
      let dir = vec2f(dot(d, r.e), dot(d, up))/max(l, 1e-6); let q = l/R;
      let lump = vn(vec3f(dir*1.3, r.k + f32(k)*3.0)) - 0.5; let e = q*(1.0 + 0.35*lump);
      let pore = select(1.0, 0.25, k > 1); let fin = vn(vec3f(dir*11.0, e*1.6 - u.opt.x*0.03 + f32(k))); let hair = vn(vec3f(dir*31.0, e*3.0 - u.opt.x*0.05));
      let f = 0.5*fin + 0.5*hair; let inner = select(0.45, 0.8, k > 1);
      let um = 1.0 - smoothstep(inner - 0.09, inner + 0.07, e + 0.34*pore*(f - 0.5));
      let pe = 1.0 - smoothstep(0.80, 1.08, e + 0.62*pore*(f - 0.5));
      if (pe > o.y) { o.y = pe; o.z = mix(f, 0.62, smoothstep(0.75, 1.0, e)*0.5); } o.x = max(o.x, um);
    }
  }
  return o;
}
fn black(T: f32) -> vec3f { let x = vec3f(23586.5, 26159.6, 31277.8); return (exp(x/5772.0) - 1.0)/(exp(x/T) - 1.0); }
fn limb(mu: f32) -> vec3f { // Neckel, at 610, 550, 460 nm
  let m = clamp(mu, 0.0, 1.0);
  return vec3f(0.31730,0.26980,0.17532) + m*(vec3f(1.32563,1.34024,1.31728) + m*(vec3f(-1.74390,-1.64288,-1.28199)
    + m*(vec3f(2.21967,2.08224,1.59126) + m*(vec3f(-1.56969,-1.47354,-1.13000) + m*vec3f(0.45099,0.42412,0.32812)))));
}
fn ramp(x: f32) -> vec3f { // H-alpha / 304 A look
  let a = mix(vec3f(0.030, 0.0015, 0.0002), vec3f(0.42, 0.045, 0.004), smoothstep(0.0, 0.35, x));
  let b = mix(a, vec3f(1.05, 0.26, 0.030), smoothstep(0.25, 0.75, x)); return mix(b, vec3f(2.3, 1.35, 0.50), smoothstep(0.75, 1.6, x));
}
fn surface(n: vec3f, v: vec3f, dist: f32) -> vec3f {
  let t = u.opt.x; let mu = max(-dot(n, v), 0.0); let foot = dist*u.opt.y/sqrt(max(mu, 0.04));
  let sp = spots(n, foot); let w = vn3(n*21.0);
  var I = 1.0; let gs = 1.5*MM; let see = 1.0 - smoothstep(0.30, 1.0, foot/gs);
  if (see > 0.0) {
    let x = n/gs*0.66; let q = x + 0.60*(vn3(x*1.5) - 0.5) + 0.22*(vn3(x*4.1) - 0.5); let g = cells(q, t*0.5);
    let lane = 1.0 - smoothstep(0.0, 0.30, g.x); let mott = vn(x*5.3 + g.y*9.0);
    I = mix(1.0, (0.96 + 0.20*g.y + 0.20*(mott - 0.5) - 0.10*g.z)*(1.0 - 0.52*lane) + 0.10, see);
  }
  if (!CHROMO || u.opt.z < 0.5) {
    let umb = 0.016 + 0.05*pow(vn(n/gs*2.1), 4.0); let pen = mix(0.34, 0.95, smoothstep(0.30, 0.72, sp.z));
    let fac = sp.w*0.55*pow(1.0 - mu, 2.0)*step(sp.y, 0.5);
    let T = mix(5772.0, 5350.0, sp.y) - 1250.0*sp.x; let c = black(T)/black(T).x;
    let k = mix(mix(I, pen, sp.y), umb, sp.x); return c*limb(mu)*k*(1.0 + fac)*3.0;
  }
  // Chromosphere: noise smeared along the horizontal field (short line-integral convolution) gives fibrils.
  let B = field(n, w); let dir = B.xyz/max(length(B.xyz), 1e-4); var s = 0.0; var f = 0.0;
  let fr = 175.0; let ff = 560.0; let org = clamp(B.w*1.4, 0.0, 1.0); let fine = 1.0 - smoothstep(0.3, 1.1, foot*ff);
  for (var k = -3; k <= 3; k++) { let c = dir*f32(k); let g = 1.0 - abs(f32(k))*0.22; s += g*vn((n + c*0.8/fr)*fr + vec3f(0., t*0.04, 0.)); if (fine > 0.0) { f += g*vn((n + c*0.9/ff)*ff - dir*t*0.2); } }
  s = mix(0.72*(fbm(n*130.0 + 2.0*w, 3)*1.5 + 0.5*(s/4.36 - 0.5)), s/4.36 - 0.5, 0.30 + 0.70*org); f = (f/4.36 - 0.5)*fine;
  let net = cells(n/(30.0*MM)*0.75 + 1.1*(w - 0.5), t*0.01); let web = exp(-net.x*net.x/0.03);
  let large = fbm(n*4.5 + 3.0, 3);
  var h = 0.60 + 1.15*s + 1.0*f + 0.20*web*(0.7 + 2.0*s) + 0.55*large + 0.80*sp.w*(0.75 + 1.6*s + 1.2*f);
  h = mix(h, 0.30 + 0.75*(sp.z - 0.5), sp.y*0.75); h = mix(h, 0.03, sp.x*0.9);
  h *= 0.66 + 0.34*mu + 0.55*pow(1.0 - mu, 5.0); return ramp(max(h, 0.0))*1.35*(0.92 + 0.08*I);
}
// Closest approach of the ray to the segment a-b, in the plane across the ray: x = param, y = squared distance.
fn seg(a: vec3f, b: vec3f) -> vec2f { let e = b - a; let s = clamp(-dot(a, e)/max(dot(e, e), 1e-12), 0.0, 1.0); let m = a + e*s; return vec2f(s, dot(m, m)); }
// Coronal loops: every thread is a dipole field line, hit analytically. No marching, no noise, filtered by the pixel size.
fn loops(o: vec3f, d: vec3f, far: f32, r: AR) -> vec3f {
  let c0 = r.c*(1.0 - 0.50*r.s); let up0 = r.c; let side0 = cross(up0, r.e); var sum = vec3f(0.0); let t = u.opt.x;
  for (var k = 0; k < 72; k++) {
    let g = h33(vec3f(f32(k/6), r.k, 1.0)); let h = h33(vec3f(f32(k), r.k, 2.0)); let z = h33(vec3f(f32(k), r.k, 3.0));
    let L = r.s*(1.15 + 3.3*pow(g.x, 1.7) + (h.x - 0.5)*(0.30 + 0.9*g.x)); let phi = (g.y - 0.5)*2.1 + (h.y - 0.5)*0.42;
    let skew = (g.z - 0.5)*0.7 + (h.z - 0.5)*0.16; let ax = normalize(r.e + side0*skew); let sd = cross(up0, ax);
    let nrm = up0*cos(phi) + sd*sin(phi);
    let mid = c0 + nrm*L*0.5 - o; let mm = mid - d*dot(mid, d); if (dot(mm, mm) > 0.36*L*L) { continue; }
    var best = vec2f(0.0, 1e9); var prev = vec3f(0.0);
    for (var j = 0; j <= 10; j++) { let th = 0.42 + 2.30*f32(j)/10.0; let s = sin(th); let p = c0 + L*s*s*(ax*cos(th) + nrm*s) - o; let m = p - d*dot(p, d);
      if (j > 0) { let q = seg(prev, m); if (q.y < best.y) { best = vec2f(0.42 + 0.23*(f32(j) - 1.0 + q.x), q.y); } } prev = m; }
    var th = best.x; var s = sin(th); var c = cos(th); let T = L*(ax*(2.0*s*c*c - s*s*s) + nrm*3.0*s*s*c); var p = c0 + L*s*s*(ax*c + nrm*s) - o;
    let Tp = T - d*dot(T, d); let m = p - d*dot(p, d); let dt = clamp(-dot(m, Tp)/max(dot(Tp, Tp), 1e-9), -0.15, 0.15); let e = m + Tp*dt; th += dt;
    let depth = dot(p, d); if (depth < 0.0 || depth > far + 0.002) { continue; }
    let wide = r.s*(0.005 + 0.016*z.x*z.x); let foot = depth*u.opt.y; let W2 = wide*wide + foot*foot*0.5; let x2 = dot(e, e)/W2; if (x2 > 90.0) { continue; }
    let hgt = length(p + o) - 1.0; let along = 1.0/max(length(Tp)/max(length(T), 1e-9), 0.5);
    let beads = 0.55 + 0.9*vn(vec3f(th*9.0 - t*0.35*(h.z + 0.4), f32(k)*3.1, t*0.05)); let life = 0.35 + 0.65*(0.5 + 0.5*sin(t*(0.05 + 0.1*z.y) + 6.28*z.z));
    let E = (exp(-x2)*wide/sqrt(W2) + 0.07*exp(-x2/22.0))*along*beads*life*smoothstep(-0.002, 0.004, hgt)*(0.22 + 0.95*exp(-hgt/(0.75*r.s)));
    sum += E*mix(vec3f(1.35, 0.42, 0.085), vec3f(1.0, 0.70, 0.38), smoothstep(1.3*r.s, 3.6*r.s, L));
  }
  return sum;
}
// Flux rope prominence: threads wound round an arched axis. Returns optical depth and a brightness-weighted depth.
fn rope(o: vec3f, d: vec3f, far: f32, c: vec3f, e: vec3f, W: f32, H: f32, n: i32) -> vec2f {
  let side = cross(c, e); let mid = c*(1.0 + H*0.45) - o; let mm = mid - d*dot(mid, d); let Rb = W*1.15 + H*0.2; if (dot(mm, mm) > Rb*Rb) { return vec2f(0.0); }
  var tau = 0.0; var lum = 0.0; let t = u.opt.x; let foot = dot(mid, d)*u.opt.y;
  for (var k = 0; k < n; k++) {
    let h = h33(vec3f(f32(k), 8.0, W*100.0)); let z = h33(vec3f(f32(k), 9.0, W*100.0)); let tw = 5.0 + 3.0*h.x; let ph = 6.2832*h.y; let rad = H*(0.05 + 0.26*sqrt(h.z));
    var best = vec2f(0.0, 1e9); var prev = vec3f(0.0); var dep = 0.0; var hg = 0.0;
    for (var j = 0; j <= 18; j++) { let s = f32(j)/18.0; let x = 2.0*s - 1.0; let a = tw*s + ph + t*0.03; let env = rad*(0.35 + 0.9*(1.0 - x*x));
      let y = H*(1.0 - pow(abs(x), 2.2))*(0.92 + 0.10*sin(4.0*x + 1.0)) + env*sin(a) + H*0.05*sin(17.0*s + z.y*6.0) - 0.010; let lat = W*(x*(0.78 + 0.22*(1.0 - x*x)*1.6)) + env*0.5*cos(a*1.3);
      let dir = c + (e*lat + side*(env*cos(a) + 0.12*W*sin(3.0*x + z.x)))/1.0; let p = normalize(dir)*(1.0 + y) - o; let m = p - d*dot(p, d);
      if (j > 0) { let q = seg(prev, m); if (q.y < best.y) { best = vec2f((f32(j) - 1.0 + q.x)/18.0, q.y); dep = dot(p, d); hg = y; } } prev = m; }
    if (dep > far + 0.004 || hg < -0.004) { continue; }
    let wide = H*(0.005 + 0.018*z.y*z.y); let W2 = wide*wide + foot*foot*0.5; let x2 = best.y/W2; if (x2 > 9.0) { continue; }
    let g = exp(-x2)*wide/sqrt(W2)*(0.06 + 2.2*pow(vn(vec3f(best.x*22.0 - t*0.12*(z.z - 0.3), f32(k)*2.7, t*0.04)), 2.6)); tau += g; lum += g*(0.6 + 0.9*z.x);
  }
  return vec2f(tau, lum/max(tau, 1e-4));
}
// Hedgerow prominence: a thin curtain marched only inside its own box.
fn hedge(o: vec3f, d: vec3f, far: f32, j: f32, c: vec3f, e: vec3f, W: f32, H: f32) -> f32 {
  let side = cross(c, e); let q = o - c; let lo = vec3f(dot(q, e), dot(q, c), dot(q, side)); let ld = vec3f(dot(d, e), dot(d, c), dot(d, side)); let D = 0.022;
  let a0 = (vec3f(-W, -0.03, -D) - lo)/ld; let a1 = (vec3f(W, H*1.15, D) - lo)/ld; let mn = min(a0, a1); let mx = max(a0, a1);
  let a = max(max(mn.x, max(mn.y, mn.z)), 0.0); let b = min(min(mx.x, min(mx.y, mx.z)), far); if (b <= a) { return 0.0; }
  let t = u.opt.x; let st = (b - a)/20.0; var tau = 0.0;
  for (var k = 0; k < 20; k++) {
    let p = o + d*(a + (f32(k) + j)*st); let x = dot(p - c, e); let h = length(p) - 1.0; let k1 = x/W; if (h < 0.0) { continue; }
    let w = vn3(vec3f(x*40.0, h*34.0 - t*0.03, t*0.03)) - 0.5; let z = dot(p - c, side) - 0.010*sin(x*34.0) - 0.008*w.z;
    let top = H*(0.40 + 0.55*vn(vec3f(x*22.0, 4.0, t*0.015)))*sqrt(max(1.0 - k1*k1*k1*k1, 0.0));
    let arc = smoothstep(-0.25, 0.25, h/H - 0.34*abs(sin(x*46.0 + 2.0*w.x)) + 0.10); // arcades open at the foot
    let y = vec3f(x*210.0 + 5.0*w.x, h*30.0 + 3.0*w.y + t*0.15, z*90.0); let s = 0.6*vn(y) + 0.4*vn(y*2.3);
    tau += pow(s, 3.0)*9.0*arc*(1.0 - smoothstep(0.72*top, top, h + 0.010*w.y))*exp(-z*z/(0.006*0.006))*st;
  }
  return tau*120.0;
}
fn spicules(o: vec3f, d: vec3f) -> vec3f {
  let tc = -dot(o, d); if (tc <= 0.0) { return vec3f(0.0); } let p = o + d*tc; let h = (length(p) - 1.0)/MM; if (h < 0.0 || h > 15.0) { return vec3f(0.0); }
  let n = normalize(p); let t = u.opt.x; let ta = cross(n, d); var s = 0.0;
  for (var k = 0; k < 5; k++) { // jets at several depths along the line of sight
    let lean = (vn(n*60.0 + f32(k)*5.0) - 0.5)*1.5; let n1 = normalize(n + ta*lean*h*MM + d*(f32(k) - 2.0)*0.02);
    let q = n1/(MM*0.55); let g = vn(vec3f(q + f32(k)*17.0)); let life = vn(vec3f(q*0.23 + vec3f(0.0, t*0.10, f32(k)*3.0)));
    let top = 2.0 + 13.0*g*life; s += smoothstep(0.46 + 0.02*h, 0.80, g)*(1.0 - smoothstep(0.30*top, top, h));
  }
  return vec3f(1.15, 0.22, 0.030)*(s*0.55 + 1.6*exp(-h/1.6));
}
fn corona(o: vec3f, d: vec3f, b: f32) -> vec3f {
  let q = o - b*d; let x = max(length(q), 1.0); let n = q/x; let K = 0.0532*pow(x, -2.5) + 1.425*pow(x, -7.0) + 2.565*pow(x, -17.0);
  let a = n + 0.25*(vn3(n*2.3 + log(x)) - 0.5); let belt = exp(-pow((n.y + 0.10*sin(3.0*n.x + 2.0*n.z))*2.3, 2.0));
  let ray = 0.35 + 1.2*belt*pow(vn(normalize(a)*5.0 + 2.0), 1.6) + 0.55*pow(vn(normalize(a)*26.0), 2.0)*smoothstep(1.0, 1.5, x);
  return vec3f(1.0, 0.66, 0.42)*pow(K/4.05, 0.62)*0.85*ray; // compressed: the real one drops a million times
}
@fragment fn fs(@builtin(position) fp: vec4f) -> @location(0) vec4f {
  let res = u.res.xy; let uv = vec2f(fp.x*2.0/res.x - 1.0, 1.0 - fp.y*2.0/res.y)*vec2f(res.x/res.y, 1.0) + vec2f(u.r0.w, u.r1.w);
  let o = u.cam.xyz; let d = normalize(mat3x3f(u.r0.xyz, u.r1.xyz, u.r2.xyz)*normalize(vec3f(uv, -u.cam.w))); let j = fract(52.9829189*fract(0.06711056*fp.x + 0.00583715*fp.y) + u.res.z*0.618034);
  let b = dot(o, d); let q = b*b - dot(o, o) + 1.0; let hit = q > 0.0 && b < 0.0; var far = 1e3; var col = vec3f(0.0); let ha = u.opt.z;
  if (hit) { far = -b - sqrt(q); if (SURF) { col = surface(normalize(o + d*far), d, far); } }
  else { col = corona(o, d, b)*mix(0.02, 1.0, ha); if (SPIC) { col += spicules(o, d)*ha; } }
  if (PROM && ha > 0.0) {
    let c0 = normalize(vec3f(0.80, 0.585, -0.02)); let e0 = normalize(cross(c0, vec3f(0.10, 0.12, 1.0))); let p0 = rope(o, d, far, c0, e0, 0.16, 0.15, 64);
    let c1 = normalize(vec3f(-0.84, 0.50, 0.10)); let e1 = normalize(cross(c1, vec3f(-0.1, 0.2, 1.0))); let h1 = hedge(o, d, far, j, c1, e1, 0.17, 0.085);
    let c2 = normalize(vec3f(-0.25, 0.42, 0.85)); let e2 = normalize(cross(c2, vec3f(0.45, 1.0, 0.0))); let h2 = hedge(o, d, far, j, c2, e2, 0.22, 0.05);
    let tau = vec3f(p0.x*0.95, h1, h2); let a = 1.0 - exp(-tau); let on = select(1.0, 0.0, hit);
    let A = 1.0 - (1.0 - a.x)*(1.0 - a.y)*(1.0 - a.z); let glow = a.x*(0.55 + 0.55*p0.y) + a.y + a.z;
    col = mix(col, col*(1.0 - A*mix(0.72, 0.65, on)), ha) + ha*mix(vec3f(0.06, 0.006, 0.001), mix(vec3f(0.95, 0.11, 0.010), vec3f(1.75, 0.55, 0.095), A*A), on)*glow;
  }
  if (LOOPS && u.opt.w > 0.0) { for (var i = 0; i < 4; i++) { let r = region(i); let c = o - r.c*(1.0 + 1.3*r.s); let m = c - d*dot(c, d); if (dot(m, m) < 12.0*r.s*r.s) { col += loops(o, d, far, r)*u.opt.w; } } }
  col *= u.res.w; return vec4f(col, 1.0);
}
