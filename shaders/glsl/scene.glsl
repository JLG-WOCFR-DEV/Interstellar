#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uRes;
uniform float uTime;
uniform float uSteps;
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform sampler2D uSky;
uniform vec2 uJitter;
uniform float uSkyGain;
uniform float uFocal;
uniform vec4 uPhys;
uniform vec4 uBeta;
uniform float uCompare;
uniform float uBundles;

const float PI = 3.14159265358979;
const float RS = 1.0;
const float DISK_IN = 3.0;
const float DISK_OUT = 9.0;
const float NT_PEAK = 0.00091671575;

float hash12(vec2 p){
  vec3 p3 = fract(vec3(p.xyx)*0.1031);
  p3 += dot(p3, p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float vnoise(vec2 x){
  vec2 i = floor(x), f = fract(x);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x),
             mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y);
}
float fbm(vec2 x){
  float v = 0.0, a = 0.55;
  mat2 m = mat2(1.6,1.2,-1.2,1.6);
  for(int i=0;i<3;i++){ v += a*vnoise(x); x = m*x; a *= 0.5; }
  return v;
}
vec3 background(vec3 dir, float rMin){
  float pole = smoothstep(0.82, 0.995, abs(dir.y));
  float lon = atan(dir.z, dir.x);
  lon = mix(lon, 0.0, pole);
  float lat = asin(clamp(dir.y, -1.0, 1.0));
  vec2 uv = vec2(lon/(2.0*PI), 0.5 - lat/PI);
  float lod = pole * 4.2;
  if(rMin < 1.65) lod = max(lod, smoothstep(1.65, 1.502, rMin)*1.55);
  vec3 cat = textureLod(uSky, uv, lod).rgb;
  cat *= 1.0 - 0.58*smoothstep(2.05, 1.505, rMin);
  return cat * uSkyGain * 1.0;
}
float diskNoise(float r, vec2 xz, float lod){
  float phi = atan(xz.y, xz.x);
  float lr = log(max(r, 1.0));
  float arm = pow(0.5 + 0.5*sin(2.0*phi + 6.4*lr - uTime*0.90), 2.4);
  float ang = phi - 0.85*lr;
  vec2 q = vec2(1.65*cos(ang), 1.65*sin(ang) + r*0.20 - uTime*0.07);
  float turb = fbm(q);
  float lanes = mix(0.80, 1.20, fbm(q*2.15 + vec2(3.7, 1.1)));
  lod = clamp(lod, 0.0, 1.0);
  arm = mix(1.0, arm, 1.0 - lod);
  lanes = mix(1.0, lanes, 1.0 - lod*0.65);
  return mix(0.48, 1.55, turb)*mix(0.55, 1.45, arm)*lanes;
}
vec3 bbColor(float t){
  vec3 c = mix(vec3(0.38, 0.04, 0.008), vec3(0.92, 0.18, 0.02), smoothstep(0.0, 0.18, t));
  c = mix(c, vec3(1.00, 0.38, 0.04), smoothstep(0.18, 0.42, t));
  c = mix(c, vec3(1.00, 0.58, 0.10), smoothstep(0.42, 0.68, t));
  c = mix(c, vec3(1.00, 0.78, 0.28), smoothstep(0.68, 1.0, t));
  return c;
}
float iscoR(float astar){
  astar = clamp(astar, 0.0, 0.998);
  float as2 = astar*astar;
  float Z1 = 1.0 + pow(max(1.0-as2, 0.0), 1.0/3.0)
           * (pow(1.0+astar, 1.0/3.0) + pow(max(1.0-astar, 0.0), 1.0/3.0));
  float Z2 = sqrt(3.0*as2 + Z1*Z1);
  float rM = 3.0 + Z2 - sqrt(max((3.0-Z1)*(3.0+Z1+2.0*Z2), 0.0));
  return rM * 0.5;
}
float rHorizon(float astar){
  float a = clamp(astar, 0.0, 0.998)*0.5;
  return 0.5 + sqrt(max(0.25 - a*a, 0.0));
}
float rPhoton(float astar){
  astar = clamp(astar, 0.0, 0.998);
  return 1.0 + cos((2.0/3.0)*acos(clamp(-astar, -1.0, 1.0)));
}
float kerrOn(){
  if(uCompare > 0.5) return (vUv.x >= 0.5) ? 1.0 : 0.0;
  return uPhys.z;
}
float coneWidth(){
  return (2.0 / max(uFocal * max(uRes.y, 8.0), 1.0)) * max(length(uCamPos), 1.0);
}
float pixAng(){
  return 2.0 / max(uFocal * max(uRes.y, 8.0), 1.0);
}
float skyFoot(vec3 D, float rMin){
  float pix = pixAng();
  float foot = pix;
  float rph = rPhoton(uPhys.w);
  float q = clamp((rMin - rph) / 0.38, 0.0, 1.0);
  foot = max(foot, mix(0.048, pix, q*q));
  return clamp(foot, 0.0, 0.06);
}
vec3 backgroundFoot(vec3 dir, float rMin, float foot){
  float pole = smoothstep(0.82, 0.995, abs(dir.y));
  float lon = atan(dir.z, dir.x);
  lon = mix(lon, 0.0, pole);
  float lat = asin(clamp(dir.y, -1.0, 1.0));
  vec2 uv = vec2(lon/(2.0*PI), 0.5 - lat/PI);
  float pix = pixAng();
  float lod = pole * 4.2;
  lod = max(lod, log2(max(foot / max(pix, 1e-6), 1.0)));
  if(rMin < 1.65) lod = max(lod, smoothstep(1.65, 1.502, rMin)*1.55);
  lod = min(lod, 8.0);
  vec3 cat = textureLod(uSky, uv, lod).rgb;
  float t = clamp(foot / 0.052, 0.0, 1.0);
  if(t > 0.08){
    vec3 meanC = textureLod(uSky, uv, min(lod + 2.4, 8.0)).rgb;
    cat = mix(cat, meanC, smoothstep(0.08, 1.0, t));
  }
  cat *= 1.0 - 0.58*smoothstep(2.05, 1.505, rMin);
  return cat * uSkyGain;
}
float diskIn(){
  return (kerrOn() > 0.5) ? iscoR(uPhys.w) : 3.0;
}
float diskR(vec3 p){
  if(kerrOn() < 0.5) return length(p.xz);
  float a = uPhys.w * 0.5;
  float a2 = a*a;
  float R2 = dot(p,p);
  float r2 = 0.5*(R2 - a2 + sqrt(max((R2-a2)*(R2-a2) + 4.0*a2*p.y*p.y, 0.0)));
  return sqrt(max(r2, 1e-8));
}
float ntFlux(float R, float rIn){
  if(R <= rIn) return 0.0;
  float Rs = 3.0 * R / max(rIn, 0.25);
  float sR = sqrt(Rs);
  float s3 = 1.73205080757;
  float s32 = 1.22474487139;
  float Q = sR - s3 + 0.5*s32*log((sR+s32)/(max(sR-s32,1e-5))*(s3-s32)/(s3+s32));
  return max(Q / ((Rs - 1.5)*Rs*Rs*sqrt(Rs)), 0.0);
}

struct Disk { vec3 emis; float dens; };

Disk diskAt(vec3 pos, float E, float Lz){
  Disk o; o.emis = vec3(0.0); o.dens = 0.0;
  float din = diskIn();
  float R = diskR(pos);
  if(R < din || R > DISK_OUT) return o;
  float env = smoothstep(din, din+0.06, R)*pow(smoothstep(DISK_OUT, DISK_OUT*0.52, R), 1.35);
  if(env < 0.001) return o;
  float lod = 0.0;
  if(kerrOn() > 0.5){
    float close = 1.0 - clamp(length(uCamPos)/12.0, 0.0, 1.0);
    lod = clamp(coneWidth()*8.0 + close*0.35, 0.0, 0.85);
  }
  float n = diskNoise(R, pos.xz, lod);
  if(kerrOn() > 0.5){
    float close = 1.0 - clamp(length(uCamPos)/12.0, 0.0, 1.0);
    n = mix(n, 1.05, close*0.45);
  }
  float g = 1.0;
  if(uPhys.y > 0.5){
    float a = (kerrOn() > 0.5) ? uPhys.w*0.5 : 0.0;
    float sqrtM = 0.70710678118;
    float Omega = 1.0 / (pow(max(R, 0.2), 1.5)/sqrtM + a);
    float ut;
    if(a < 1e-6){
      ut = inversesqrt(max(1.0 - 1.5/R, 1e-4));
    } else {
      float r32 = pow(max(R, 0.2), 1.5);
      ut = (r32 + a*sqrtM) / sqrt(max(R*R*R - 1.5*R*R + 2.0*a*sqrtM*r32, 1e-6));
    }
    g = 1.0 / max(ut*(E - Omega*Lz), 1e-4);
    g = clamp(g, 0.18, 2.15);
  }
  float F = ntFlux(R, din);
  float temp = pow(max(F/NT_PEAK, 0.0), 0.38);
  vec3 c = bbColor(clamp(temp * mix(0.82, 1.18, clamp((g-0.7)/1.3, 0.0, 1.0)), 0.0, 1.0));
  if(g > 1.08) c = mix(c, vec3(1.00, 0.86, 0.42), smoothstep(1.08, 2.0, g)*0.35);
  if(g < 0.90) c = mix(c, vec3(0.32, 0.04, 0.008), smoothstep(0.90, 0.24, g)*0.90);
  float beam = pow(g, 3.15);
  beam = 0.22 + 1.65 * beam / (1.0 + 0.48*beam);
  float inner = exp(-pow((R - (din+0.10))/0.14, 2.0));
  o.dens = env * n * (0.32 + 0.95*temp);
  o.emis = c * beam * (0.10 + 3.4*temp) * (1.0 + 1.35*inner) * 2.7;
  return o;
}

void hitPlane(inout vec3 col, inout float T, vec3 a, vec3 b, float E, float Lz, float phi, float thick){
  float y0 = a.y, y1 = b.y;
  float ymin = min(y0, y1), ymax = max(y0, y1);
  float s = -1.0;
  if(thick < 1e-4){
    if(y0*y1 > 0.0) return;
    float dy = y0 - y1;
    if(abs(dy) < 1e-7) return;
    s = y0 / dy;
  } else {
    if(ymax < -thick || ymin > thick) return;
    if(y0*y1 > 0.0) s = 0.5;
    else {
      float dy = y0 - y1;
      if(abs(dy) < 1e-7) return;
      s = y0 / dy;
    }
  }
  if(s < 0.0 || s > 1.0) return;
  vec3 p = mix(a, b, s);
  p.y = 0.0;
  Disk d = diskAt(p, E, Lz);
  if(d.dens < 0.0002) return;
  float tau = d.dens * mix(0.55, 1.15, clamp(d.dens, 0.0, 1.0));
  if(thick > 1e-4){
    float dy = abs(y1-y0);
    float overlap = min(ymax, thick) - max(ymin, -thick);
    float path = length(b-a) * overlap / max(dy, 1e-5);
    tau *= clamp(path/0.030, 0.25, 1.8);
  }
  float wrap = 1.0 + 0.18*smoothstep(2.6, 4.0, phi) + 0.40*smoothstep(5.4, 6.6, phi);
  col += T * d.emis * (1.0 - exp(-tau)) * wrap;
  T *= exp(-tau);
}
float kerrBLR(vec3 p, float a){
  float a2 = a*a, R2 = dot(p,p);
  return sqrt(max(0.5*(R2 - a2 + sqrt(max((R2-a2)*(R2-a2) + 4.0*a2*p.y*p.y, 0.0))), 1e-10));
}
void kerrNull(vec3 x, float a, out float f, out vec3 k){
  float a2 = a*a, r = kerrBLR(x, a), r2 = r*r, ra = r2 + a2;
  k = vec3((r*x.x + a*x.z)/ra, x.y/max(r, 1e-8), (r*x.z - a*x.x)/ra);
  f = r2*(r)/(max(r2*r2 + a2*x.y*x.y, 1e-12));
}
void kerrFlow(vec3 x, vec3 p, float pt, float a, out vec3 dx, out vec3 dp){
  float a2 = a*a;
  float R2 = dot(x,x);
  float D = R2 - a2;
  float disc = max(D*D + 4.0*a2*x.y*x.y, 0.0);
  float S = sqrt(max(disc, 1e-16));
  float r2 = max(0.5*(D + S), 1e-10);
  float r = sqrt(r2);
  float ra = r2 + a2;
  vec3 k = vec3((r*x.x + a*x.z)/ra, x.y/max(r, 1e-8), (r*x.z - a*x.x)/ra);
  float den = max(r2*r2 + a2*x.y*x.y, 1e-12);
  float f = r2*r / den;
  float Qv = -pt + dot(k, p);
  dx = p - f*Qv*k;
  vec3 dD = 2.0*x;
  vec3 dS = (D*dD + vec3(0.0, 4.0*a2*x.y, 0.0)) / max(S, 1e-8);
  vec3 dr = (0.5*(dD + dS)) / (2.0*max(r, 1e-8));
  vec3 dden = 4.0*r2*r*dr + vec3(0.0, 2.0*a2*x.y, 0.0);
  vec3 df = (3.0*r2*dr*den - r2*r*dden) / (den*den);
  float invra = 1.0 / max(ra, 1e-12);
  float invra2 = invra*invra;
  float invr2 = 1.0 / max(r2, 1e-12);
  float nx = r*x.x + a*x.z;
  float nz = r*x.z - a*x.x;
  vec3 dkx = (dr*x.x + vec3(r, 0.0, a))*invra - nx*(2.0*r*invra2)*dr;
  vec3 dky = (vec3(0.0, r, 0.0) - x.y*dr)*invr2;
  vec3 dkz = (dr*x.z + vec3(-a, 0.0, r))*invra - nz*(2.0*r*invra2)*dr;
  vec3 pdk = vec3(
    dkx.x*p.x + dky.x*p.y + dkz.x*p.z,
    dkx.y*p.x + dky.y*p.y + dkz.y*p.z,
    dkx.z*p.x + dky.z*p.y + dkz.z*p.z
  );
  dp = 0.5*Qv*Qv*df + f*Qv*pdk;
}
vec3 kerrVel(vec3 x, vec3 p, float pt, float a){
  vec3 dx, dp;
  kerrFlow(x, p, pt, a, dx, dp);
  return dx;
}
void kerrRK4(inout vec3 x, inout vec3 p, float pt, float a, float h){
  vec3 d1x,d1p,d2x,d2p,d3x,d3p,d4x,d4p;
  kerrFlow(x, p, pt, a, d1x, d1p);
  kerrFlow(x+0.5*h*d1x, p+0.5*h*d1p, pt, a, d2x, d2p);
  kerrFlow(x+0.5*h*d2x, p+0.5*h*d2p, pt, a, d3x, d3p);
  kerrFlow(x+h*d3x, p+h*d3p, pt, a, d4x, d4p);
  x += (h/6.0)*(d1x+2.0*d2x+2.0*d3x+d4x);
  p += (h/6.0)*(d1p+2.0*d2p+2.0*d3p+d4p);
}
void kerrFixNull(vec3 x, inout vec3 p, float pt, float a){
  float f; vec3 k; kerrNull(x, a, f, k);
  float plen = length(p);
  if(plen < 1e-8) return;
  vec3 nh = p / plen;
  float kn = dot(k, nh);
  float A = 1.0 - f*kn*kn;
  float B = -2.0*f*kn;
  float C = -f - pt*pt;
  float s = plen;
  if(abs(A) < 1e-7){
    if(abs(B) > 1e-8) s = -C / B;
  } else {
    float disc = B*B - 4.0*A*C;
    if(disc >= 0.0){
      float sq = sqrt(disc);
      float s1 = (-B - sq)/(2.0*A);
      float s2 = (-B + sq)/(2.0*A);
      float d1 = s1 > 0.0 ? abs(s1 - plen) : 1e9;
      float d2 = s2 > 0.0 ? abs(s2 - plen) : 1e9;
      s = d1 < d2 ? s1 : s2;
    }
  }
  p = nh * clamp(s, 0.25*plen, 4.0*plen);
}
void hitKerrDisk(inout vec3 col, inout float T, vec3 a, vec3 b, vec3 da, float h, float E, float Lz, float fade, float thick){
  float y0 = a.y, y1 = b.y;
  float ymin = min(y0, y1), ymax = max(y0, y1);
  if(ymax < -thick || ymin > thick) return;
  float s = -1.0;
  if(y0*y1 > 0.0){
    s = 0.5;
  } else {
    float dy = da.y * h;
    float A = y1 - y0 - dy;
    float Blin = dy;
    float C = y0;
    if(abs(A) < 1e-7){
      float den = y0 - y1;
      if(abs(den) < 1e-7) return;
      s = y0 / den;
    } else {
      float disc = Blin*Blin - 4.0*A*C;
      if(disc >= 0.0){
        float sq = sqrt(disc);
        float r1 = (-Blin - sq)/(2.0*A);
        float r2 = (-Blin + sq)/(2.0*A);
        bool k1 = r1 >= 0.0 && r1 <= 1.0;
        bool k2 = r2 >= 0.0 && r2 <= 1.0;
        if(k1 && k2) s = min(r1, r2);
        else if(k1) s = r1;
        else if(k2) s = r2;
      }
      if(s < 0.0){
        float den = y0 - y1;
        if(abs(den) < 1e-7) return;
        s = y0 / den;
      }
    }
  }
  if(s < 0.0 || s > 1.0) return;
  vec3 hp = a + s*(h*da) + (s*s)*(b - a - h*da);
  hp.y = 0.0;
  Disk d = diskAt(hp, E, Lz);
  if(d.dens < 0.0002) return;
  float nearFade = smoothstep(0.9, 2.8, length(hp - uCamPos));
  if(nearFade < 0.02) return;
  float dy = abs(y1 - y0);
  float overlap = min(ymax, thick) - max(ymin, -thick);
  float path = length(b-a) * overlap / max(dy, 1e-5);
  path = clamp(path, 0.002, 0.06);
  float tau = d.dens * mix(0.50, 1.05, clamp(d.dens, 0.0, 1.0)) * (path/0.028) * nearFade;
  col += T * d.emis * (1.0 - exp(-tau)) * fade;
  T *= exp(-tau);
}

void staticTetrad(vec3 p, out vec3 er, out vec3 eTh, out vec3 ePh){
  float r = length(p);
  er = p / max(r, 1e-6);
  vec3 up = abs(er.y) > 0.995 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  ePh = normalize(cross(up, er));
  eTh = cross(ePh, er);
}

vec2 orbitDeriv(vec2 s){
  return vec2(s.y, 1.5*s.x*s.x - s.x);
}
void orbitRK4(inout float u, inout float w, float dphi){
  vec2 s = vec2(u, w);
  vec2 k1 = orbitDeriv(s);
  vec2 k2 = orbitDeriv(s + 0.5*dphi*k1);
  vec2 k3 = orbitDeriv(s + 0.5*dphi*k2);
  vec2 k4 = orbitDeriv(s + dphi*k3);
  vec2 ds = (dphi/6.0)*(k1 + 2.0*k2 + 2.0*k3 + k4);
  u += ds.x;
  w += ds.y;
}

vec3 boostCartesian(vec3 n, vec3 v){
  float v2 = clamp(dot(v, v), 0.0, 0.999);
  if(v2 < 1e-8) return n;
  float gamma = inversesqrt(1.0 - v2);
  float vd = dot(v, n);
  return normalize(n + v*(gamma*gamma/(gamma+1.0)*vd + gamma));
}
vec3 zamoVel(vec3 pos){
  float a = uPhys.w * 0.5;
  if(abs(a) < 1e-6) return vec3(0.0);
  float r = kerrBLR(pos, a);
  float rho = length(pos.xz);
  float st2 = clamp((rho*rho)/max(r*r, 1e-8), 0.0, 1.0);
  float Delta = max(r*r - r + a*a, 1e-8);
  float ra2 = r*r + a*a;
  float A = ra2*ra2 - Delta*a*a*st2;
  float omega = (a * r) / max(A, 1e-8);
  vec3 ePh = rho > 1e-4 ? vec3(-pos.z, 0.0, pos.x)/rho : vec3(0.0, 0.0, 1.0);
  return ePh * clamp(omega * rho, -0.35, 0.35);
}
vec3 launchVel(vec3 nCam){
  vec3 vel = normalize(uCamRot * nCam);
  if(dot(uBeta.xyz, uBeta.xyz) > 1e-5){
    vec3 er, eTh, ePh;
    staticTetrad(uCamPos, er, eTh, ePh);
    vec3 nObs = normalize(vec3(dot(vel, er), dot(vel, eTh), dot(vel, ePh)));
    float b2 = clamp(dot(uBeta.xyz, uBeta.xyz), 0.0, 0.999);
    float gamma = inversesqrt(1.0 - b2);
    float bd = dot(uBeta.xyz, nObs);
    vec3 kSs = nObs + uBeta.xyz*(gamma*gamma/(gamma+1.0)*bd + gamma);
    vel = normalize(er*kSs.x + eTh*kSs.y + ePh*kSs.z);
  } else if(kerrOn() > 0.5){
    vel = boostCartesian(vel, zamoVel(uCamPos));
  }
  return vel;
}

vec3 traceKerrSky(vec3 pos, vec3 vel, float E, float Lz, float dither0){
  vec3 col = vec3(0.0);
  float T = 1.0;
  bool captured = false;
  float astar = clamp(uPhys.w, 0.0, 0.998);
  float a = astar * 0.5;
  float rp = rHorizon(astar);
  float rph = rPhoton(astar);
  vec3 x = pos;
  vec3 p = vel;
  float pt = -1.0;
  float rMin = kerrBLR(x, a);
  float camR = length(pos);
  float phScale = clamp(camR/12.0, 0.20, 1.0);
  float thick = clamp(0.0030*camR, 0.018, 0.040);
  int nHit = 0;
  bool escaped = false;
  const int KSTEPS = 380;
  // Keep extra precision near the hole, but let the quality preset lower the
  // far-field budget. The former 210-step floor made low/medium ineffective.
  float stepBudget = max(uSteps, mix(360.0, 160.0, clamp(camR/17.0, 0.0, 1.0)));
  if(camR < 9.0) stepBudget = 380.0;
  for(int i=0;i<KSTEPS;i++){
    if(float(i) > stepBudget) break;
    float r = kerrBLR(x, a);
    if(r < rp + 0.010){ captured = true; break; }
    if(r > 80.0 && dot(x, p) > 0.0 && i > 6){ escaped = true; break; }
    rMin = min(rMin, r);
    vec3 dxp = kerrVel(x, p, pt, a);
    float speed = max(length(dxp), 0.15);
    float h = clamp(0.17 * r / speed, 0.002, 0.12);
    if(r < rph*2.3 && r > rp){
      float w = clamp((r - rp) / max(rph*1.35, 0.2), 0.0, 1.0);
      h = min(h, mix(0.0034, 0.016, w) * phScale);
    }
    float dAng = length(cross(x, dxp)) / max(dot(x,x), 0.4);
    h = min(h, 0.10 / max(dAng, 1e-5));
    if(x.y*dxp.y < 0.0){
      float hCross = abs(x.y) / max(abs(dxp.y), 1e-5);
      if(hCross < h*1.25) h = clamp(hCross*1.02, 0.0008, h);
    }
    if(r < rph*2.3 && r > rp) h *= 0.78 + 0.44 * fract(dither0 + float(i)*0.6180339887);
    h = clamp(h, 0.0009, 0.12);
    vec3 x1 = x, p1 = p;
    kerrRK4(x1, p1, pt, a, h);
    if(!(x1.x==x1.x)) break;
    kerrFixNull(x1, p1, pt, a);
    bool crossed = x.y*x1.y <= 0.0;
    float fade = (nHit == 0) ? 1.0 : (nHit == 1 ? 0.28 : 0.13);
    hitKerrDisk(col, T, x, x1, dxp, h, E, Lz, fade, thick);
    if(uBeta.w > 0.5 && r > rp+0.08){
      float rho = length(x1.xz);
      float spine = exp(-rho*rho / max(0.05 + 0.014*abs(x1.y), 0.02));
      float along = smoothstep(0.50, 1.9, abs(x1.y)) * exp(-0.065*abs(x1.y));
      col += T * vec3(0.38, 0.68, 1.08) * spine * along * 2.4 * h;
    }
    if(crossed) nHit += 1;
    x = x1; p = p1;
    if(T < 0.012) break;
  }
  if(!captured){
    float w = max(coneWidth()*1.7, 0.005);
    float limb = 1.0 - smoothstep(rp + 0.35*w, rph + max(0.045, 3.5*w), rMin);
    T *= mix(1.0, 0.28, limb);
  }
  vel = normalize(kerrVel(x, p, pt, a));
  {
    float k = mix(68.0, 110.0, clamp(length(uCamPos)/14.0, 0.0, 1.0));
    float s0 = 1.0 / k;
    float s = max(s0, coneWidth()*0.45);
    float peak = (s0*s0) / max(s*s, 1e-8);
    float d = rMin - rph;
    float pr = peak * (exp(-0.5*(d*d)/(s*s)) + 0.005*exp(-(d*d)/(18.0*s*s)));
    col += T * vec3(1.00, 0.68, 0.22) * pr * 1.12;
  }
  if(!captured && T > 0.008){
    vec3 D = normalize(vel);
    float rEnd = kerrBLR(x, a);
    bool stuck = !escaped && rMin < rph*1.85 && rEnd < 8.0;
    float foot = stuck ? 0.06 : skyFoot(D, rMin);
    col += T * backgroundFoot(D, rMin, foot);
  }
  return col;
}

void main(){
  vec2 uv = (vUv*2.0-1.0) + uJitter;
  uv.x *= uRes.x/uRes.y;

  vec3 pos = uCamPos;
  vec3 nCam = normalize(vec3(uv, -uFocal));
  vec3 vel = launchVel(nCam);
  float E = 1.0;
  float Lz = pos.z*vel.x - pos.x*vel.z;

  vec3 col = vec3(0.0);
  float T = 1.0;
  bool captured = false;
  float rMin = length(pos);

  vec3 Lvec = cross(pos, vel);
  float L = length(Lvec);

  if(uPhys.x < 0.5){
    if(abs(vel.y) > 1e-6){
      float tHit = -pos.y / vel.y;
      if(tHit > 0.0){
        vec3 hit = pos + vel*tHit;
        hitPlane(col, T, pos, hit - vec3(0.0, sign(pos.y)*1e-4, 0.0), E, Lz, 0.0, 0.0);
      }
    }
  } else if(kerrOn() > 0.5){
    if(L < 2.0e-4){
      if(dot(pos, vel) < 0.0) captured = true;
      if(!captured && T > 0.008) col += T * background(normalize(vel), rMin);
    } else {
      float dither0 = fract(dot(vUv*uRes + uJitter*37.0, vec2(0.06711, 0.005837)));
      if(uBundles > 0.5){
        float px = 2.0 / max(uRes.y, 8.0);
        vec3 acc = vec3(0.0);
        for(int k=0;k<4;k++){
          vec2 o = vec2((k==1||k==3) ? 0.25 : -0.25, (k>=2) ? 0.25 : -0.25);
          vec3 vk = launchVel(normalize(vec3(uv + o*px, -uFocal)));
          float Lk = pos.z*vk.x - pos.x*vk.z;
          acc += traceKerrSky(pos, vk, E, Lk, fract(dither0 + float(k)*0.37));
        }
        col = acc * 0.25;
      } else {
        col = traceKerrSky(pos, vel, E, Lz, dither0);
      }
    }
    fragColor = vec4(col, 1.0);
    return;
  } else if(L < 2.0e-4){
    if(dot(pos, vel) < 0.0) captured = true;
  } else {
    vec3 er0 = pos / max(length(pos), 1e-8);
    vec3 eph0 = normalize(cross(Lvec, pos));
    float u = 1.0 / max(length(pos), 1e-8);
    float rdot = dot(vel, er0);
    float w = -rdot / L;
    float phi = 0.0;
    vec3 p0 = pos;
    const int STEPS = 220;
    for(int i=0;i<STEPS;i++){
      if(float(i) > uSteps) break;
      if(u > 0.992){ captured = true; break; }
      float r = 1.0 / max(u, 1e-8);
      rMin = min(rMin, r);
      if(r > 70.0 && w < 0.0 && i > 6) break;
      float dphi = 0.058;
      float ps = abs(u - 0.6666667);
      if(ps < 0.12) dphi = mix(0.016, 0.058, clamp(ps/0.12, 0.0, 1.0));
      if(abs(p0.y)*u < 0.20) dphi = min(dphi, 0.032);
      orbitRK4(u, w, dphi);
      phi += dphi;
      if(!(u == u) || !(w == w) || u <= 1e-7) break;
      if(u > 0.992){
        captured = true;
        float cosp = cos(phi), sinp = sin(phi);
        vec3 rhat = er0*cosp + eph0*sinp;
        pos = rhat / max(u, 1e-8);
        hitPlane(col, T, p0, pos, E, Lz, phi, 0.020);
        break;
      }
      float cosp = cos(phi), sinp = sin(phi);
      vec3 rhat = er0*cosp + eph0*sinp;
      pos = rhat / max(u, 1e-8);
      hitPlane(col, T, p0, pos, E, Lz, phi, 0.020);
      if(T < 0.012) break;
      p0 = pos;
    }
    {
      float cosp = cos(phi), sinp = sin(phi);
      vec3 rhat = er0*cosp + eph0*sinp;
      vec3 phat = -er0*sinp + eph0*cosp;
      float r = 1.0 / max(u, 1e-8);
      vel = normalize(-r*r*w*rhat + r*phat);
    }
  }

  {
    float rph = 1.502;
    if(rMin < rph+0.04 && rMin > rph*0.985){
      float pr = exp(-pow((rMin - rph)*110.0, 2.0));
      col += T * vec3(1.00, 0.68, 0.22) * pr * 0.95;
    }
  }

  if(!captured && T > 0.008){
    vec3 bg = background(normalize(vel), rMin);
    col += T*bg;
  }
  fragColor = vec4(col, 1.0);
}
