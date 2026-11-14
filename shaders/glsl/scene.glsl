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
uniform sampler2D uStarPoints;
uniform sampler2D uFaintSky;
uniform sampler2D uDiskMaterial;
uniform sampler2D uDefl;
uniform sampler2D uApsis;
uniform sampler2D uInv;
uniform vec2 uJitter;
uniform float uSkyGain;
uniform float uFocal;
uniform vec4 uPhys;
uniform vec4 uBeta;
uniform float uStarScale;
uniform float uBundles;
uniform float uLook;
uniform float uTable;
uniform vec4 uUpscale;
bool deferSky = false;
vec3 skyDirection[4];
float skyWeight[4];
float skyClosest[4];
bool skyKerr[4];
int skyIndex = 0;

const float PI = 3.14159265358979;
const float RS = 1.0;
const float DISK_IN = 3.0;
const float DISK_OUT = 9.0;
const float NT_PEAK = 0.00091671575;
const float SCH_MU = 4.0/27.0;
const float SQRT_2_3 = 0.816496580927726;
const float SQRT_1_3 = 0.5773502691896257;

float cinemaLook(){
  return uLook;
}
float tableOn(){
  return uTable;
}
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
float pixAng();
vec3 background(sampler2D sky, vec3 dir, float rMin){
  float pole = smoothstep(0.82, 0.995, abs(dir.y));
  float lon = atan(dir.z, dir.x);
  lon = mix(lon, 0.0, pole);
  float lat = asin(clamp(dir.y, -1.0, 1.0));
  vec2 uv = vec2(lon/(2.0*PI), 0.5 - lat/PI);
  float lod = pole * 4.2;
  if(rMin < 1.65) lod = max(lod, (1.0-smoothstep(1.502, 1.65, rMin))*1.55);
  if(cinemaLook() > 0.5){
    vec2 size = vec2(textureSize(sky,0));
    float texels = pixAng()*max(size.x/(2.0*PI*max(cos(lat),0.15)),size.y/PI);
    lod = max(lod,log2(max(texels,1.0)));
  }
  vec3 cat = textureLod(sky, uv, lod).rgb;
  if(cinemaLook() > 0.5) cat *= 1.0 - 0.58*(1.0-smoothstep(1.505, 2.05, rMin));
  return cat;
}
vec4 diskField(float r, vec2 xz, float lod){
  float lr = log(max(r,1.0));
  float omega=2.7/(max(r,1.0)*sqrt(max(r,1.0)));
  float omegaRef=0.16292725; // 2.7 / 6.5^1.5
  float phase=atan(xz.y,xz.x)-fract(uTime*omegaRef/(2.0*PI))*(2.0*PI)+1.8*lr;
  // Two overlapping lifetimes bound differential shear to six seconds.
  // A phase wraps only when its contribution is zero.
  vec2 age=fract(vec2(uTime/12.0,uTime/12.0+0.5));
  vec2 angles=phase-(omega-omegaRef)*(age-0.5)*12.0;
  float weight=1.0-abs(2.0*age.x-1.0);
  float texels = clamp(lod,0.0,1.0)*float(textureSize(uDiskMaterial,0).x)/(2.0*PI*max(r,1.0));
  float level=log2(max(texels,1.0));
  vec4 field0=textureLod(uDiskMaterial,vec2(angles.x/(2.0*PI),lr/log(9.0)),level);
  vec4 field1=textureLod(uDiskMaterial,vec2(angles.y/(2.0*PI),lr/log(9.0)),level);
  float correlation=1.0-smoothstep(0.12,1.1,abs(omega-omegaRef)*6.0*4.5);
  float variance=1.0-2.0*(1.0-correlation)*weight*(1.0-weight);
  return clamp(0.5+(mix(field1,field0,weight)-0.5)/sqrt(variance),0.0,1.0);
}
float diskNoise(float r, vec2 xz, float lod){
  float phi = atan(xz.y, xz.x);
  float lr = log(max(r, 1.0));
  if(cinemaLook() > 0.5){
    vec3 field = diskField(r,xz,lod).rgb;
    return mix(0.32,1.70,smoothstep(0.20,0.80,field.r))
         * mix(0.65,1.35,field.g) * mix(0.80,1.20,field.b);
  }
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
  float blend = smoothstep(0.66, 1.0, t);
  float luminance = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // Luminance is linear; 0.95984 is the ivory luminance. Both endpoints
  // are positive, so the same normalization needs one dot and no guard.
  return mix(c, vec3(1.00, 0.96, 0.84), blend) * (luminance / mix(luminance, 0.95984, blend));
}
const float THERMAL_MIN = 0.05;
const float THERMAL_MAX = 16.0;
const float THERMAL_LOG_SPAN = 5.7683210;
float thermalPoly(float c0, float c1, float c2, float c3, float c4, float c5, float c6, float c7, float x){
  return (((((((c7*x+c6)*x+c5)*x+c4)*x+c3)*x+c2)*x+c1)*x+c0);
}
vec3 thermalRgb(float theta, float g){
  if(theta <= 0.0 || !(g > 0.0)) return vec3(0.0);
  float scale = min(g * theta, 1.0e4);
  float u = clamp(log(max(scale, 1.0e-20) / THERMAL_MIN) / THERMAL_LOG_SPAN, 0.0, 1.0);
  float x = 2.0 * u - 1.0;
  vec3 rgb = exp(vec3(
    thermalPoly(-0.379204909367, 11.3927155169, -15.3654786998, 18.1668515376, -13.2953867422, 4.07160456535, 1.16201924227, -0.875938328895, x),
    thermalPoly(-0.501142511783, 13.2280297185, -18.3349158384, 20.2476303923, -13.2353920643, 3.59007268118, 0.779714125801, -0.532925597771, x),
    thermalPoly(-0.565128093206, 16.2078214544, -22.9751082545, 27.0568038223, -31.093889349, 37.4911833396, -29.7390090474, 9.65370933705, x)
  ));
  if(scale < THERMAL_MIN) rgb *= scale / THERMAL_MIN;
  if(scale > THERMAL_MAX) rgb *= scale / THERMAL_MAX;
  return rgb;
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
vec3 backgroundFoot(sampler2D sky, vec3 dir, float rMin, float foot){
  float pole = smoothstep(0.82, 0.995, abs(dir.y));
  float lon = atan(dir.z, dir.x);
  lon = mix(lon, 0.0, pole);
  float lat = asin(clamp(dir.y, -1.0, 1.0));
  vec2 uv = vec2(lon/(2.0*PI), 0.5 - lat/PI);
  float pix = pixAng();
  float lod = pole * 4.2;
  if(cinemaLook() > 0.5){
    vec2 size = vec2(textureSize(sky,0));
    float texels = foot*max(size.x/(2.0*PI*max(cos(lat),0.15)),size.y/PI);
    lod = max(lod,log2(max(texels,1.0)));
  } else lod = max(lod,log2(max(foot/max(pix,1e-6),1.0)));
  if(rMin < 1.65) lod = max(lod, (1.0-smoothstep(1.502, 1.65, rMin))*1.55);
  lod = min(lod, 8.0);
  vec3 cat = textureLod(sky, uv, lod).rgb;
  float t = clamp(foot / 0.052, 0.0, 1.0);
  if(t > 0.08){
    vec3 meanC = textureLod(sky, uv, min(lod + 2.4, 8.0)).rgb;
    cat = mix(cat,meanC,smoothstep(0.08,1.0,t)*mix(1.0,0.35,cinemaLook()));
  }
  if(cinemaLook() > 0.5) cat *= 1.0 - 0.58*(1.0-smoothstep(1.505, 2.05, rMin));
  return cat;
}
// Sky radiance is resolved after tracing, in uniform flow (see main).
vec3 recordSky(vec3 dir, float rMin, float weight, bool kerr){
  if(deferSky){
    skyDirection[skyIndex]=dir; skyWeight[skyIndex]=weight; skyClosest[skyIndex]=rMin; skyKerr[skyIndex]=kerr;
    return vec3(0.0);
  }
  if(kerr) return weight*backgroundFoot(uSky,dir,rMin,skyFoot(dir,rMin))*uSkyGain;
  return weight*background(uSky,dir,rMin)*uSkyGain;
}
// Physique sampling of a sky texture, as before AM8.b: pole and photon-ring
// filtering, footprint widening near the ring for Kerr, no limb darkening.
vec3 physicsSky(sampler2D sky, int index){
  vec3 d=skyDirection[index];
  float rMin=skyClosest[index];
  if(skyKerr[index]) return backgroundFoot(sky,d,rMin,skyFoot(d,rMin));
  return background(sky,d,rMin);
}
// Physique (AM8.b): the final pass enlarges the scene image bilinearly. The
// canvas weights one scene pixel receives sum to C, which depends on the
// pixel's place on the canvas grid (about +/-9 % at a 0.7 scale). A point
// divides by C/R, so its displayed energy no longer depends on its sub-pixel
// position. upscale = (R: canvas px per scene px in x and y; mean of R/C in x
// and y), the means keeping the average scene energy of a point unchanged.
float upscaleColumn(float j, float R, float canvasSize){
  float k=floor((j-0.5)*R-0.5)+1.0, c=0.0;
  for(int i=0;i<16;i++){
    float d=(k+0.5)/R-0.5-j;
    if(d>=1.0) break;
    if(k>=0.0 && k<canvasSize) c+=max(0.0,1.0-abs(d));
    k+=1.0;
  }
  return c/R;
}
float upscaleCompensation(vec2 pixel){
  if(uUpscale.x<=1.0 || uUpscale.y<=1.0) return 1.0;
  vec2 j=floor(pixel);
  float cx=upscaleColumn(j.x,uUpscale.x,floor(uRes.x*uUpscale.x+0.5));
  float cy=upscaleColumn(j.y,uUpscale.y,floor(uRes.y*uUpscale.y+0.5));
  return 1.0/max(cx*cy*uUpscale.z*uUpscale.w,1e-3);
}
float starPixelIntegral(vec2 offset, float sigma){
  vec4 x=vec4(offset.x+0.5,offset.x-0.5,offset.y+0.5,offset.y-0.5)/(1.41421356*sigma);
  vec4 t=1.0/(1.0+0.3275911*abs(x));
  vec4 e=sign(x)*(1.0-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-0.284496736)*t+0.254829592)*t*exp(-x*x));
  return max(0.0,0.25*(e.x-e.y)*(e.z-e.w));
}
vec3 resolveSky(int index, vec3 dx, vec3 dy){
  vec3 d=skyDirection[index];
  float planar=max(dot(d.xz,d.xz),1e-6);
  float lon=atan(d.z,d.x), lat=asin(clamp(d.y,-1.0,1.0));
  vec2 uv=vec2(fract(lon/(2.0*PI)),clamp(0.5-lat/PI,0.0,0.999999));
  vec2 gx=vec2((d.x*dx.z-d.z*dx.x)/(2.0*PI*planar),-dx.y/(PI*sqrt(planar)));
  vec2 gy=vec2((d.x*dy.z-d.z*dy.x)/(2.0*PI*planar),-dy.y/(PI*sqrt(planar)));
  float major=max(length(gx*vec2(512.0,256.0)),length(gy*vec2(512.0,256.0)));
  float unresolved=smoothstep(0.35,1.0,major);
  float lod=log2(max(max(length(gx*vec2(textureSize(uSky,0))),length(gy*vec2(textureSize(uSky,0)))),1.0));
  bool cinema=cinemaLook()>0.5;
  // Physique keeps its own sampling of the textures: the full sky where points
  // are unresolved, and its faint layer (catalogue removed) under the points.
  vec3 coarse=vec3(0.0);
  if(unresolved>0.0){
    if(cinema) coarse=textureLod(uSky,uv,lod).rgb;
    else coarse=physicsSky(uSky,index);
  }
  vec3 cat=vec3(0.0);
  if(unresolved<1.0){
    // major is in texels of the 512-wide atlas; the faint layer is 1024 wide
    // with the procedural band and 2048 with the NASA map (D7).
    if(cinema) cat=textureLod(uFaintSky,uv,log2(max(major*(float(textureSize(uFaintSky,0).x)/512.0),1.0))).rgb;
    else cat=physicsSky(uFaintSky,index);
  }
  float determinant=gx.x*gy.y-gx.y*gy.x;
  float area=max(abs(determinant)*2.0*PI*PI*sqrt(planar),1e-12);
  float starPixels=0.0011/sqrt(area);
  // Optical width is in CSS pixels; pixel integration uses scene pixels.
  float pixelScale=max(uStarScale,0.01);
  float sigma=clamp(starPixels*0.4,0.72*pixelScale,1.10*pixelScale);
  float gain=min(5.22449*pixelScale*pixelScale,starPixels*starPixels);
  // Physique: a point carries the scene energy of the baked spot it replaces
  // (tools/star-physics-points.js --calibrate); the atlas level 2.17 is the
  // Cinema's artistic choice (AM8.d). The gain cap is the Cinema's, a
  // practical bound near the critical curve, not a physical result.
  float level=cinema?1.0:0.8432*upscaleCompensation(gl_FragCoord.xy);
  vec2 grid=uv*vec2(512.0,256.0), cell=floor(grid);
  if(unresolved<1.0 && abs(determinant)>1e-12 && textureSize(uStarPoints,0).x>1){
    vec3 header=texelFetch(uStarPoints,ivec2(cell),0).xyz;
    mat2 inverseJ=mat2(gy.y,-gx.y,-gy.x,gx.x)/determinant;
    // Bound = atlas cell capacity (bakeStarPoints slots): no entry is cut.
    for(int k=0;k<25;k++){
      if(k>=int(header.z)) break;
      int entryX=int(header.x)+k;
      vec4 p=texelFetch(uStarPoints,ivec2(entryX%512,int(header.y)+entryX/512),0);
      if(p.z>0.0){
        vec2 offset=inverseJ*((fract(grid)-p.xy)/vec2(512.0,256.0));
        if(max(abs(offset.x),abs(offset.y))>3.0*sigma+0.5) continue;
        float profile=starPixelIntegral(offset,sigma);
        vec3 tint=texelFetch(uStarPoints,ivec2(int(p.w+0.5),textureSize(uStarPoints,0).y-1),0).rgb;
        cat+=tint*(p.z*3.231*gain*profile*level);
      }
    }
  }
  cat=mix(cat,coarse,unresolved);
  // Cinema limb darkening only; Physique never darkened its sky.
  float limb=cinema?1.0-0.58*(1.0-smoothstep(1.505,2.05,skyClosest[index])):1.0;
  return cat*(skyWeight[index]*uSkyGain*limb);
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
float ptLogTerm(float x, float x0, float astar, float xi, float xj, float xk){
  if(abs(xi) < 1e-8) return 0.0;
  float den = xi * (xi - xj) * (xi - xk);
  if(abs(den) < 1e-10) return 0.0;
  float num = (x - xi) / (x0 - xi);
  if(num <= 0.0) return 0.0;
  return 3.0 * (xi - astar) * (xi - astar) / den * log(num);
}
float ntFlux(float R, float rIn){
  if(R <= rIn) return 0.0;
  float astar = (kerrOn() > 0.5) ? uPhys.w : 0.0;
  if(astar == 0.0){
    float sR = sqrt(R);
    float s3 = 1.73205080757;
    float s32 = 1.22474487139;
    float Q = sR - s3 + 0.5*s32*log((sR+s32)/(max(sR-s32,1e-5))*(s3-s32)/(s3+s32));
    return max(Q / ((R - 1.5)*R*R*sqrt(R)), 0.0);
  }
  float x = sqrt(R / 0.5), x0 = sqrt(rIn / 0.5);
  float th = acos(clamp(astar, -1.0, 1.0)) / 3.0;
  float x1 = 2.0 * cos(th - PI / 3.0);
  float x3 = -2.0 * cos(th);
  // Refine transcendental roots: WGSL backends can approximate acos/cos.
  x1 -= (x1*x1*x1 - 3.0*x1 + 2.0*astar)/(3.0*x1*x1 - 3.0);
  x3 -= (x3*x3*x3 - 3.0*x3 + 2.0*astar)/(3.0*x3*x3 - 3.0);
  float x2 = -2.0 * astar / (x1 * x3);
  float brace = x - x0 - 1.5 * astar * log(x / x0)
    - ptLogTerm(x, x0, astar, x1, x2, x3)
    - ptLogTerm(x, x0, astar, x2, x1, x3)
    - ptLogTerm(x, x0, astar, x3, x1, x2);
  // Surface flux from Page–Thorne (15n), normalized to F ~ R^-3 for Rs=1.
  return max(8.0 * brace / (x*x*x*x * (x*x*x - 3.0*x + 2.0*astar)), 0.0);
}

struct Disk { vec3 emis; float dens; };

// Close-up grain: the disk material four times finer, turning with the
// reference orbit, so a near camera does not spread one texel over many pixels.
float diskCloseDetail(float r, vec3 pos){
  float close = 1.0 - clamp(length(uCamPos)/8.0, 0.0, 1.0);
  if(close <= 0.0) return 1.0;
  float lr = log(max(r, 1.0));
  float ang = atan(pos.z, pos.x) - fract(uTime*0.16292725/(2.0*PI))*(2.0*PI) + 1.8*lr;
  vec2 uv = vec2(ang*4.0/(2.0*PI), abs(fract(lr*2.0/log(9.0))*2.0 - 1.0));
  // Mip from the pixel footprint at the hit, half a level above the texel.
  float texel = 2.0*PI*max(r, 1.0)/(4.0*float(textureSize(uDiskMaterial, 0).x));
  float foot = distance(pos, uCamPos)*pixAng();
  float grain = textureLod(uDiskMaterial, uv, log2(max(foot/texel, 1.0)) + 0.5).g;
  return mix(1.0, mix(0.55, 1.45, smoothstep(0.30, 0.70, grain)), close);
}
Disk diskAt(vec3 pos, float E, float Lz){
  Disk o; o.emis = vec3(0.0); o.dens = 0.0;
  float din = diskIn();
  float R = diskR(pos);
  if(R < din || R > DISK_OUT) return o;
  float env = smoothstep(din, din+0.06, R)*pow(1.0-smoothstep(DISK_OUT*0.52, DISK_OUT, R), 1.35);
  if(env < 0.001) return o;
  float lod = 0.0;
  if(cinemaLook() > 0.5){
    float close = 1.0 - clamp(length(uCamPos)/12.0, 0.0, 1.0);
    lod = clamp(coneWidth()*2.0 + close*0.10, 0.0, 0.85);
  }
  float g = 1.0;
  float denom = 1.0;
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
    denom = ut*(E - Omega*Lz);
    g = 1.0 / max(denom, 1e-4);
    g = clamp(g, 0.18, 2.15);
  }
  float F = ntFlux(R, din);
  float temp = pow(max(F/NT_PEAK, 0.0), 0.38);
  vec3 c;
  float beam;
  if(cinemaLook() > 0.5){
    c = bbColor(clamp(temp * mix(0.82, 1.18, clamp((g-0.7)/1.3, 0.0, 1.0)), 0.0, 1.0));
    if(g > 1.08) c = mix(c, vec3(1.00, 0.78, 0.34), smoothstep(1.08, 2.0, g)*0.35);
    if(g < 0.90) c = mix(c, vec3(0.32, 0.04, 0.008), (1.0-smoothstep(0.24, 0.90, g))*0.90);
    beam = pow(g, 3.15);
    beam = 0.22 + 1.65 * beam / (1.0 + 0.48*beam);
    float inner = exp(-pow((R - (din+0.10))/0.14, 2.0));
    // Sample after the Doppler/thermal calculations to keep the extra surface
    // value out of their live register set. Both flow phases share a texture.
    vec4 field = diskField(R,pos.xz,lod);
    float n = mix(0.32,1.70,smoothstep(0.20,0.80,field.r))
            * mix(0.65,1.35,field.g) * mix(0.80,1.20,field.b);
    float rim=(field.r-0.5)*0.80*smoothstep(5.0,8.5,R);
    float frayedEnv=smoothstep(din,din+0.06,R)*pow(1.0-smoothstep(DISK_OUT*0.52+rim,DISK_OUT,R),1.35);
    o.dens = frayedEnv * n * (0.32 + 0.95*temp);
    float surface = mix(0.22, 1.65, smoothstep(0.15, 1.20, n));
    float detail = mix(0.74,1.14,smoothstep(0.22,0.78,field.a)) * diskCloseDetail(R,pos);
    o.emis = c * beam * (0.10 + 3.4*temp) * (1.0 + 0.45*inner) * surface * detail * 1.08;
  } else {
    float n = diskNoise(R,pos.xz,lod);
    o.dens = env * n;
    float theta = pow(max(F / NT_PEAK, 0.0), 0.25);
    float gPhys = 1.0;
    if(uPhys.y > 0.5){
      if(denom <= 0.0) gPhys = 0.0;
      else gPhys = 1.0 / denom;
    }
    o.emis = thermalRgb(theta, gPhys);
  }
  return o;
}

// Clip the segment to the slab in parameter space, including parallel rays.
vec2 slabInterval(float y0, float y1, float thick){
  if(y0 == y1) return abs(y0) <= thick ? vec2(0.0, 1.0) : vec2(1.0, 0.0);
  float t0 = (-thick-y0)/(y1-y0), t1 = (thick-y0)/(y1-y0);
  return clamp(vec2(min(t0,t1), max(t0,t1)), 0.0, 1.0);
}
void hitPlaneSample(inout vec3 col, inout float T, vec3 a, vec3 b, float E, float Lz, float phi, float thick){
  float y0 = a.y, y1 = b.y;
  float s = -1.0;
  float path = 0.030;
  if(thick < 1e-4){
    // Count a shared endpoint on arrival only, never on departure.
    if(!((y0 > 0.0 && y1 <= 0.0) || (y0 < 0.0 && y1 >= 0.0))) return;
    s = y0 / (y0-y1);
  } else {
    vec2 span = slabInterval(y0, y1, thick);
    if(span.y <= span.x) return;
    s = 0.5*(span.x+span.y);
    if(y0 != y1 && y0*y1 <= 0.0) s = y0/(y0-y1);
    path = length(b-a)*(span.y-span.x);
  }
  if(s < 0.0 || s > 1.0) return;
  vec3 p = mix(a, b, s);
  p.y = 0.0;
  Disk d = diskAt(p, E, Lz);
  if(d.dens < 0.0002) return;
  float tau = d.dens * mix(0.55, 1.15, clamp(d.dens, 0.0, 1.0));
  tau *= path/0.030;
  float wrap = 1.0;
  if(cinemaLook() > 0.5) wrap = 1.0 + 0.18*smoothstep(2.6, 4.0, phi) + 0.40*smoothstep(5.4, 6.6, phi);
  col += T * d.emis * (1.0 - exp(-tau)) * wrap;
  T *= exp(-tau);
}
void hitPlane(inout vec3 col, inout float T, vec3 a, vec3 b, float E, float Lz, float phi, float thick){
  if(thick < 1e-4){ hitPlaneSample(col,T,a,b,E,Lz,phi,thick); return; }
  vec2 span = slabInterval(a.y, b.y, thick);
  if(span.y <= span.x) return;
  float path = length(b-a)*(span.y-span.x);
  int n = 1;
  if(path > 0.08){
    float r0 = diskR(vec3(a.x, 0.0, a.z)), r1 = diskR(vec3(b.x, 0.0, b.z));
    float ds = 0.05;
    if(min(r0, r1) < diskIn() + 0.20 || max(r0, r1) > DISK_OUT - 0.60) ds = 0.015;
    n = int(min(64.0, ceil(path / ds)));
  }
  for(int i=0;i<64;i++){
    if(i >= n) break;
    float fn = float(n);
    vec3 ai = mix(a, b, mix(span.x, span.y, float(i)/fn));
    vec3 bi = mix(a, b, mix(span.x, span.y, float(i+1)/fn));
    hitPlaneSample(col,T,ai,bi,E,Lz,phi,thick);
  }
}
float kerrBLR(vec3 p, float a){
  float a2 = a*a, R2 = dot(p,p);
  return sqrt(max(0.5*(R2 - a2 + sqrt(max((R2-a2)*(R2-a2) + 4.0*a2*p.y*p.y, 0.0))), 1e-10));
}
void kerrNull(vec3 x, float a, out float f, out vec3 k){
  float a2 = a*a, r = kerrBLR(x, a), r2 = r*r, ra = r2 + a2;
  k = vec3((r*x.x - a*x.z)/ra, x.y/max(r, 1e-8), (r*x.z + a*x.x)/ra);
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
  vec3 k = vec3((r*x.x - a*x.z)/ra, x.y/max(r, 1e-8), (r*x.z + a*x.x)/ra);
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
  float nx = r*x.x - a*x.z;
  float nz = r*x.z + a*x.x;
  vec3 dkx = (dr*x.x + vec3(r, 0.0, -a))*invra - nx*(2.0*r*invra2)*dr;
  vec3 dky = (vec3(0.0, r, 0.0) - x.y*dr)*invr2;
  vec3 dkz = (dr*x.z + vec3(a, 0.0, r))*invra - nz*(2.0*r*invra2)*dr;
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
// Embedded Cash-Karp 5(4), with no projection that could alter Lz.
float kerrTrial(vec3 x, vec3 p, float pt, float a, float h, vec3 k1x, vec3 k1p, out vec3 xn, out vec3 pn){
  vec3 k2x,k2p,k3x,k3p,k4x,k4p,k5x,k5p,k6x,k6p;
  kerrFlow(x+h*0.2*k1x,p+h*0.2*k1p,pt,a,k2x,k2p);
  kerrFlow(x+h*(3.0/40.0*k1x+9.0/40.0*k2x),p+h*(3.0/40.0*k1p+9.0/40.0*k2p),pt,a,k3x,k3p);
  kerrFlow(x+h*(0.3*k1x-0.9*k2x+1.2*k3x),p+h*(0.3*k1p-0.9*k2p+1.2*k3p),pt,a,k4x,k4p);
  kerrFlow(x+h*(-11.0/54.0*k1x+2.5*k2x-70.0/27.0*k3x+35.0/27.0*k4x),p+h*(-11.0/54.0*k1p+2.5*k2p-70.0/27.0*k3p+35.0/27.0*k4p),pt,a,k5x,k5p);
  kerrFlow(x+h*(1631.0/55296.0*k1x+175.0/512.0*k2x+575.0/13824.0*k3x+44275.0/110592.0*k4x+253.0/4096.0*k5x),p+h*(1631.0/55296.0*k1p+175.0/512.0*k2p+575.0/13824.0*k3p+44275.0/110592.0*k4p+253.0/4096.0*k5p),pt,a,k6x,k6p);
  xn = x+h*(37.0/378.0*k1x+250.0/621.0*k3x+125.0/594.0*k4x+512.0/1771.0*k6x);
  pn = p+h*(37.0/378.0*k1p+250.0/621.0*k3p+125.0/594.0*k4p+512.0/1771.0*k6p);
  vec3 ex = h*((37.0/378.0-2825.0/27648.0)*k1x+(250.0/621.0-18575.0/48384.0)*k3x+(125.0/594.0-13525.0/55296.0)*k4x-277.0/14336.0*k5x+(512.0/1771.0-0.25)*k6x);
  vec3 ep = h*((37.0/378.0-2825.0/27648.0)*k1p+(250.0/621.0-18575.0/48384.0)*k3p+(125.0/594.0-13525.0/55296.0)*k4p-277.0/14336.0*k5p+(512.0/1771.0-0.25)*k6p);
  return max(length(ex)/max(length(x),1.0),length(ep)/max(length(p),1.0));
}
void kerrFixNull(vec3 x, inout vec3 p, float pt, float a){
  float f; vec3 k; kerrNull(x, a, f, k);
  float plen = length(p);
  if(plen < 1e-8) return;
  vec3 nh = p / plen;
  float kn = dot(k, nh);
  float A = 1.0 - f*kn*kn;
  float B = 2.0*f*pt*kn;
  float C = -(1.0+f)*pt*pt;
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
  // Physique shares the piecewise-linear grey slab with Schwarzschild.
  if(cinemaLook() < 0.5){ hitPlane(col,T,a,b,E,Lz,0.0,thick); return; }
  float y0 = a.y, y1 = b.y;
  vec2 span = slabInterval(y0, y1, thick);
  if(span.y <= span.x) return;
  float s = -1.0;
  if(y0*y1 >= 0.0){
    s = 0.5*(span.x+span.y);
  } else {
    float dy = da.y * h;
    float A = y1 - y0 - dy;
    float Blin = dy;
    float C = y0;
    if(abs(A) < 1e-7){
      float den = y0 - y1;
      if(den == 0.0) return;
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
        if(den == 0.0) return;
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
  float path = length(b-a)*(span.y-span.x);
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

// Four-vectors use xyz for space and w for time; signature (-,+,+,+).
float metricDot(vec4 v, vec4 w, float f, vec3 k){
  return dot(v.xyz,w.xyz)-v.w*w.w+f*(v.w+dot(k,v.xyz))*(w.w+dot(k,w.xyz));
}
vec4 launchPhoton(vec3 nCam){
  float a = kerrOn() > 0.5 ? uPhys.w*0.5 : 0.0;
  float f; vec3 k; kerrNull(uCamPos, a, f, k);
  vec3 psi = vec3(uCamPos.z, 0.0, -uCamPos.x);
  float kp = dot(k,psi);
  float omega = -f*kp/max(dot(psi,psi)+f*kp*kp,1e-12);
  vec4 obs = vec4(omega*psi,1.0);
  obs *= inversesqrt(max(-metricDot(obs,obs,f,k),1e-10));
  vec3 er, et, ep; staticTetrad(uCamPos, er, et, ep);
  vec4 br = vec4(er,0.0); br += obs*metricDot(br,obs,f,k);
  br *= inversesqrt(max(metricDot(br,br,f,k),1e-10));
  vec4 bt = vec4(et,0.0); bt += obs*metricDot(bt,obs,f,k);
  bt -= br*metricDot(bt,br,f,k);
  bt *= inversesqrt(max(metricDot(bt,bt,f,k),1e-10));
  vec4 bp = vec4(ep,0.0); bp += obs*metricDot(bp,obs,f,k);
  bp -= br*metricDot(bp,br,f,k); bp -= bt*metricDot(bp,bt,f,k);
  bp *= inversesqrt(max(metricDot(bp,bp,f,k),1e-10));
  vec3 world = normalize(uCamRot*nCam);
  vec3 n = vec3(dot(world,er),dot(world,et),dot(world,ep));
  float gamma = inversesqrt(1.0-clamp(dot(uBeta.xyz,uBeta.xyz),0.0,0.999));
  float bn = dot(uBeta.xyz,n);
  vec3 b = n + uBeta.xyz*(gamma*gamma/(gamma+1.0)*bn-gamma);
  // Past-directed photon, unit energy measured by the moving camera.
  vec4 v = -gamma*(1.0-bn)*obs + b.x*br + b.y*bt + b.z*bp;
  float kl = v.w + dot(k,v.xyz);
  return vec4(v.xyz + f*kl*k, -v.w + f*kl);
}

// Carter Q in Cartesian oblate coordinates. Expanding p_theta^2 +
// Lz^2*cot(theta)^2 removes the polar division and finite-difference error.
float kerrCarterQ(vec3 x, vec3 p, float pt, float a, float E, float Lz){
  float r = kerrBLR(x, a), ra = sqrt(r*r + a*a), c = x.y/r;
  vec2 polar = (ra*c)*p.xz - (r/ra)*p.y*x.xz;
  return dot(polar,polar) - a*a*E*E*c*c;
}
// Differentiate the implicit BL radius along the spatial ray velocity.
float kerrRadialRate(vec3 x, vec3 dx, float a){
  float r = kerrBLR(x,a), r2 = r*r;
  return (r2*dot(x,dx) + a*a*x.y*dx.y) / max(r*(2.0*r2-dot(x,x)+a*a),1e-12);
}
bool kerrDoomed(float r, vec3 x, vec3 dx, float a, float E, float Lz, float Q, float rp){
  if(r <= rp*1.002) return true;
  float dr = kerrRadialRate(x,dx,a);
  if(dr >= -1e-4) return false;
  float K = Q + (Lz - a*E)*(Lz - a*E);
  float minR = 1e30;
  for(int i=1;i<=64;i++){
    float t = float(i) / 65.0;
    float ri = mix(rp*1.002, r, t);
    float Pterm = E*(ri*ri + a*a) - a*Lz;
    float Delta = ri*ri - ri + a*a;
    minR = min(minR, Pterm*Pterm - Delta*K);
  }
  return minR > 0.02;
}

struct TraceResult { vec3 color; vec3 x; vec3 p; vec4 stats; };
TraceResult traceKerrSky(vec3 pos, vec4 photon, float dither0, bool emission){
  vec3 col = vec3(0.0);
  float T = 1.0;
  bool captured = false;
  float astar = clamp(uPhys.w, 0.0, 0.998);
  float a = astar * 0.5;
  float rp = rHorizon(astar);
  float rph = rPhoton(astar);
  vec3 x = pos;
  vec3 p = photon.xyz;
  float pt = photon.w;
  float E = pt;
  float Lz = -cross(pos,p).y;
  vec3 vel = kerrVel(pos,p,pt,a);
  float rMin = kerrBLR(x, a);
  float camR = length(pos);
  float thick = cinemaLook() > 0.5 ? clamp(0.0030*camR, 0.018, 0.040) : 0.020;
  int nHit = 0;
  bool escaped = false;
  const int KSTEPS = 640;
  float stepBudget = min(640.0,max(96.0,uSteps*2.0));
  float tolerance = 0.0000002*pow(130.0/max(uSteps,48.0),2.0);
  float nextH = 0.25;
  float attempts = 0.0, accepted = 0.0;
  bool invalid = false;
  bool innerStopTried = false;
  // Sky-only traces do not need the plunge: the radial potential already
  // decides capture. Keep integrating when emission is on, for the disk.
  if(!emission && kerrDoomed(rMin, x, vel, a, E, Lz, kerrCarterQ(x, p, pt, a, E, Lz), rp)) captured = true;
  for(int i=0;i<KSTEPS;i++){
    if(captured) break;
    if(float(i) >= stepBudget) break;
    attempts = float(i+1);
    float r = kerrBLR(x, a);
    if(r < rp + 0.008){ captured = true; break; }
    if(emission && !innerStopTried && r < min(diskIn(), rp + 0.08)){
      innerStopTried = true;
      if(kerrDoomed(r, x, kerrVel(x, p, pt, a), a, E, Lz, kerrCarterQ(x, p, pt, a, E, Lz), rp)){ captured = true; break; }
    }
    rMin = min(rMin, r);
    vec3 dxp,dpp; kerrFlow(x,p,pt,a,dxp,dpp);
    if(r > 80.0 && dot(x,dxp) > 0.0){ escaped = true; break; }
    float speed = max(length(dxp), 0.15);
    float h = min(nextH,0.22*r/speed);
    if(r < 4.0) h = min(h,0.10*r/speed);
    // Horizon distance is radial; azimuthal winding must not shrink this bound.
    float dr = kerrRadialRate(x,dxp,a);
    if(dr < 0.0) h = min(h,0.45*max(r-rp,0.004)/max(-dr,0.15));
    if(emission && x.y*dxp.y < 0.0){
      float hCross = abs(x.y) / max(abs(dxp.y), 1e-5);
      if(hCross < h*1.25) h = min(h,max(hCross*1.02,0.00001));
    }
    if(h < 1e-7){ invalid = true; break; }
    vec3 x1,p1;
    float error = kerrTrial(x,p,pt,a,h,dxp,dpp,x1,p1)/tolerance;
    if(!(error < 1e30) || any(isnan(x1)) || any(isinf(x1)) || any(isnan(p1)) || any(isinf(p1))){ invalid = true; break; }
    nextH = h*clamp(0.85*pow(max(error,1e-6),-0.2),0.2,2.5);
    if(error > 1.0) continue;
    accepted += 1.0;
    bool crossed = (x.y > 0.0 && x1.y <= 0.0) || (x.y < 0.0 && x1.y >= 0.0);
    float fade = 1.0;
    if(cinemaLook() > 0.5) fade = (nHit == 0) ? 1.0 : (nHit == 1 ? 0.28 : 0.13);
    if(emission) hitKerrDisk(col, T, x, x1, dxp, h, E, Lz, fade, thick);
    if(emission && cinemaLook() > 0.5 && uBeta.w > 0.5 && r > rp+0.08){
      float rho = length(x1.xz);
      float height = abs(x1.y);
      float width = 0.075 + 0.035*height;
      float qJet = rho*rho/(width*width);
      float spine = exp(-0.5*qJet) + 0.08*exp(-0.08*qJet);
      float along = smoothstep(0.65,2.0,height)*exp(-0.15*height);
      col += T * vec3(0.48,0.68,0.94) * spine * along * 1.7 * h;
    }
    if(crossed) nHit += 1;
    x = x1; p = p1;
    if(T < 0.012) break;
  }
  // Finish the last accepted step even when the attempt budget just ran out.
  // Freeze physical termination before applying any artistic attenuation.
  bool absorbed = T < 0.012;
  vel = normalize(kerrVel(x, p, pt, a));
  float finalR = kerrBLR(x,a);
  rMin = min(rMin, finalR);
  if(!invalid && !captured && !escaped && !absorbed){
    if(finalR < rp + 0.008) captured = true;
    else if(finalR > 80.0 && dot(x,vel) > 0.0) escaped = true;
  }
  if(cinemaLook() > 0.5 && !captured){
    float w = max(coneWidth()*1.7, 0.005);
    float limb = 1.0 - smoothstep(rp + 0.35*w, rph + max(0.045, 3.5*w), rMin);
    T *= mix(1.0, 0.28, limb);
  }
  // Captures share an endpoint near the horizon: rMin cannot locate an image
  // ring there. At high spin rph approaches rp and would paint the whole shadow.
  if(cinemaLook() > 0.5 && !invalid && !captured && (escaped || absorbed)){
    float k = mix(68.0, 110.0, clamp(length(uCamPos)/14.0, 0.0, 1.0));
    float s0 = 1.0 / k;
    float s = max(s0, coneWidth()*0.45);
    float peak = (s0*s0) / max(s*s, 1e-8);
    float d = rMin - rph;
    float pr = peak * (exp(-0.5*(d*d)/(s*s)) + 0.005*exp(-(d*d)/(18.0*s*s)));
    col += T * vec3(1.00, 0.68, 0.22) * pr * 0.25;
  }
  if(escaped && T > 0.008){
    vec3 D = normalize(vel);
    col += recordSky(D,rMin,T,true);
  }
  // A budget-exhausted ray stays black: it is never treated as a sky sample.
  float f; vec3 k; kerrNull(x,a,f,k);
  float Q = -pt+dot(k,p);
  float H = (dot(p,p)-pt*pt-f*Q*Q)/max(dot(p,p)+pt*pt+f*Q*Q,1e-12);
  float status = invalid ? 4.0 : (captured ? 1.0 : (escaped ? 2.0 : (absorbed ? 3.0 : 0.0)));
  return TraceResult(col,x,p,vec4(status,attempts,accepted,H));
}

// Cash-Karp 5(4) on the spherical orbit equation; xyz = (u,w,error).
vec3 orbitTrial(vec2 s, float h){
  vec2 k1=orbitDeriv(s);
  vec2 k2=orbitDeriv(s+h*0.2*k1);
  vec2 k3=orbitDeriv(s+h*(3.0/40.0*k1+9.0/40.0*k2));
  vec2 k4=orbitDeriv(s+h*(0.3*k1-0.9*k2+1.2*k3));
  vec2 k5=orbitDeriv(s+h*(-11.0/54.0*k1+2.5*k2-70.0/27.0*k3+35.0/27.0*k4));
  vec2 k6=orbitDeriv(s+h*(1631.0/55296.0*k1+175.0/512.0*k2+575.0/13824.0*k3+44275.0/110592.0*k4+253.0/4096.0*k5));
  vec2 next=s+h*(37.0/378.0*k1+250.0/621.0*k3+125.0/594.0*k4+512.0/1771.0*k6);
  vec2 error=h*((37.0/378.0-2825.0/27648.0)*k1+(250.0/621.0-18575.0/48384.0)*k3+(125.0/594.0-13525.0/55296.0)*k4-277.0/14336.0*k5+(512.0/1771.0-0.25)*k6);
  return vec3(next,length(error)/max(length(s),1.0));
}

float schUApsis(float e2){
  float x = (2.0 / SCH_MU) * e2 - 1.0;
  return 1.0/3.0 + (2.0/3.0) * sin(asin(clamp(x, -1.0, 1.0)) / 3.0);
}
float texUfromE2(float e2){
  if(e2 < SCH_MU) return 0.5 - sqrt(-log(max(1e-12, 1.0 - e2 / SCH_MU)) / 50.0);
  return 0.5 + sqrt(-log(max(1e-12, 1.0 - SCH_MU / max(e2, SCH_MU + 1e-12))) / 50.0);
}
float texVfromE2U(float e2, float uu){
  if(e2 > SCH_MU){
    float x = uu < 2.0/3.0 ? -sqrt(max(0.0, 2.0/3.0 - uu)) : sqrt(max(0.0, uu - 2.0/3.0));
    return (SQRT_2_3 + x) / (SQRT_2_3 + SQRT_1_3);
  }
  return 1.0 - sqrt(max(0.0, 1.0 - uu / max(schUApsis(e2), 1e-8)));
}
float unitToTexel(float x, float n){
  return 0.5 / n + x * (1.0 - 1.0 / n);
}
vec2 sampleBilinearRg(sampler2D tex, vec2 uv){
  vec2 dim = vec2(textureSize(tex, 0));
  vec2 p = uv * dim - 0.5;
  vec2 i0f = clamp(floor(p), vec2(0.0), max(dim - 2.0, vec2(0.0)));
  vec2 f = clamp(p - i0f, vec2(0.0), vec2(1.0));
  ivec2 i = ivec2(i0f);
  vec2 a = texelFetch(tex, i, 0).xy;
  vec2 b = texelFetch(tex, i + ivec2(1, 0), 0).xy;
  vec2 c = texelFetch(tex, i + ivec2(0, 1), 0).xy;
  vec2 d = texelFetch(tex, i + ivec2(1, 1), 0).xy;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
vec2 sampleDeflection(float e2, float uu){
  vec2 dim = vec2(textureSize(uDefl, 0));
  float tu = unitToTexel(texUfromE2(e2), dim.x);
  float tv = unitToTexel(texVfromE2U(e2, uu), dim.y);
  return sampleBilinearRg(uDefl, vec2(tu, tv));
}
float lookupApsis(float e2){
  if(e2 >= SCH_MU) return 1e20;
  float n = float(textureSize(uApsis, 0).x);
  float tu = texUfromE2(e2);
  float x = clamp(tu * n - 0.5, 1.0, n - 3.0);
  int i = int(floor(x));
  float f = x - float(i);
  float p0 = texelFetch(uApsis, ivec2(max(i - 1, 0), 0), 0).x;
  float p1 = texelFetch(uApsis, ivec2(i, 0), 0).x;
  float p2 = texelFetch(uApsis, ivec2(i + 1, 0), 0).x;
  float p3 = texelFetch(uApsis, ivec2(min(i + 2, int(n) - 1), 0), 0).x;
  return p1 + 0.5 * f * (p2 - p0 + f * (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3 + f * (3.0 * (p1 - p2) + p3 - p0)));
}
float phiUb(float e2){
  return (1.0 + e2) / (1.0 / 3.0 + 2.0 * e2 * sqrt(e2));
}
float texUinv(float e2){
  return 1.0 / (1.0 + 6.0 * e2);
}
vec2 sampleInvColumn(int col, float phi){
  ivec2 dim = textureSize(uInv, 0);
  float n = float(dim.x), m = float(dim.y);
  float texu = (float(col) + 0.5) / n;
  float e2c = texu > 1e-6 ? (1.0 / texu - 1.0) / 6.0 : 1e6;
  float y = clamp(clamp(phi / phiUb(e2c), 0.0, 1.0) * m - 0.5, 0.0, m - 1.0001);
  int j = int(floor(y));
  float fv = y - float(j);
  vec2 a = texelFetch(uInv, ivec2(col, j), 0).xy;
  vec2 b = texelFetch(uInv, ivec2(col, min(j + 1, dim.y - 1)), 0).xy;
  return mix(a, b, fv);
}
vec2 lookupInverseRadius(float e2, float phi){
  int n = textureSize(uInv, 0).x;
  float x = clamp(texUinv(e2) * float(n) - 0.5, 0.0, float(n) - 1.0001);
  int i = int(floor(x));
  float fu = x - float(i);
  return mix(sampleInvColumn(i, phi), sampleInvColumn(min(i + 1, n - 1), phi), fu);
}
bool schMayHitDisk(vec2 s, float e2, bool emission){
  if(!emission) return false;
  float uLim = 1.0 / (DISK_OUT + 0.5);
  if(s.x > uLim) return true;
  if(s.y > 0.0){
    float uMax = e2 < SCH_MU ? schUApsis(e2) : 1.0;
    if(uMax > uLim) return true;
  }
  return false;
}
bool schEquatorial(vec3 er, vec3 ep){
  vec3 nOrbit = cross(er, ep);
  return length(vec3(nOrbit.z, 0.0, -nOrbit.x)) < 1e-3;
}
vec3 tableHitDir(vec3 er, vec3 ep, float phiOut, float uHit, float wHit){
  vec3 rhat = er * cos(phiOut) + ep * sin(phiOut);
  vec3 phat = -er * sin(phiOut) + ep * cos(phiOut);
  return -wHit * rhat + uHit * phat;
}
void tableApplyHit(inout vec3 col, inout float T, vec3 pHit, float E, float Lz, float phi, vec3 dir){
  vec3 nd = normalize(dir);
  float path = 0.040 / max(abs(nd.y), 1e-4);
  hitPlane(col, T, pHit - 0.5 * path * nd, pHit + 0.5 * path * nd, E, Lz, phi, 0.020);
}
TraceResult tableSchwarzschildSky(vec3 pos, vec4 photon, vec3 er, vec3 ep, vec2 s, float L, bool emission){
  float uu = s.x, w = s.y, E = photon.w;
  float e2 = w * w + uu * uu * (1.0 - uu);
  bool captured = (e2 >= SCH_MU && w > 0.0) || (e2 < SCH_MU && uu > 2.0 / 3.0);
  float rMin = 1.0 / max(uu, 1e-8);
  if(e2 < SCH_MU) rMin = min(rMin, 1.0 / max(schUApsis(e2), 1e-8));
  vec3 col = vec3(0.0);
  float T = 1.0;
  float Lz = -cross(pos, photon.xyz).y;
  if(emission){
    vec3 velCam = L * (-w * er + uu * ep);
    float delta = acos(clamp(dot(er, normalize(velCam)), -1.0, 1.0));
    vec3 nOrbit = cross(er, ep);
    vec3 tvec = vec3(nOrbit.z, 0.0, -nOrbit.x);
    float tlen = length(tvec);
    if(tlen >= 1e-3){
      tvec /= tlen;
      if(dot(tvec, ep) < 0.0) tvec = -tvec;
      float alpha = acos(clamp(dot(er, tvec), -1.0, 1.0));
      vec2 look0 = sampleDeflection(e2, uu);
      float DaHit = lookupApsis(e2);
      float phiAhit = DaHit + 1.57079632679;
      float sg = sign(w);
      if(sg == 0.0) sg = -1.0;
      float phi = look0.y + (sg > 0.0 ? PI - delta : delta) + sg * alpha;
      float phi0 = mod(mod(phi, PI) + PI, PI);
      vec2 ui0 = lookupInverseRadius(e2, phi0);
      if(phi0 < phiAhit){
        float side = sg * (ui0.x - uu);
        if(side > 1e-3 || (side > -1e-3 && alpha < delta)){
          float r = 1.0 / max(ui0.x, 1e-8);
          if(r >= DISK_IN && r <= DISK_OUT){
            float phiOut = alpha + phi - phi0;
            float wHit = sg * sqrt(max(0.0, e2 - ui0.x * ui0.x * (1.0 - ui0.x)));
            tableApplyHit(col, T, (er * cos(phiOut) + ep * sin(phiOut)) / max(ui0.x, 1e-8), E, Lz, phiOut, tableHitDir(er, ep, phiOut, ui0.x, wHit));
          }
        }
      }
      phi = 2.0 * phiAhit - phi;
      float phi1 = mod(mod(phi, PI) + PI, PI);
      vec2 ui1 = lookupInverseRadius(e2, phi1);
      if(e2 < SCH_MU && sg > 0.0 && phi1 < phiAhit){
        float r = 1.0 / max(ui1.x, 1e-8);
        if(r >= DISK_IN && r <= DISK_OUT){
          float phiOut = alpha + phi - phi1;
          float wHit = -sg * sqrt(max(0.0, e2 - ui1.x * ui1.x * (1.0 - ui1.x)));
          tableApplyHit(col, T, (er * cos(phiOut) + ep * sin(phiOut)) / max(ui1.x, 1e-8), E, Lz, phiOut, tableHitDir(er, ep, phiOut, ui1.x, wHit));
        }
      }
    }
  }
  if(cinemaLook() > 0.5 && emission && rMin < 1.542 && rMin > 1.502 * 0.985){
    float pr = exp(-pow((rMin - 1.502) * 110.0, 2.0));
    col += T * vec3(1.00, 0.68, 0.22) * pr * 0.25;
  }
  if(captured) return TraceResult(col, pos, photon.xyz, vec4(1.0, 0.0, 0.0, 0.0));
  if(T < 0.012) return TraceResult(col, pos, photon.xyz, vec4(3.0, 0.0, 0.0, 0.0));
  vec2 look = sampleDeflection(e2, uu);
  float Da = lookupApsis(e2);
  float uEsc = 1.0 / 80.0;
  vec2 lookEsc = sampleDeflection(e2, uEsc);
  float wInEsc = sqrt(max(1e-16, e2 - uEsc * uEsc * (1.0 - uEsc)));
  float phiA = Da + 1.57079632679;
  float phiCam = look.y + atan(uu, max(abs(w), 1e-12));
  float phiEscIn = lookEsc.y + atan(uEsc, wInEsc);
  float phiSky = 2.0 * phiA - phiEscIn - phiCam;
  float c = cos(phiSky), sn = sin(phiSky);
  vec3 rhat = er * c + ep * sn;
  vec3 phat = -er * sn + ep * c;
  float ww = -sqrt(max(0.0, e2 - uEsc * uEsc * (1.0 - uEsc)));
  vec3 vel = normalize(-ww * rhat + uEsc * phat);
  vec3 point = rhat * 80.0;
  vec3 p = L * uEsc * phat + ((-L * ww - uEsc * E) / max(1.0 - uEsc, 1e-5)) * rhat;
  if(T > 0.008) col += recordSky(vel,rMin,T,false);
  return TraceResult(col, point, p, vec4(2.0, 0.0, 0.0, 0.0));
}

TraceResult traceSchwarzschildSky(vec3 pos, vec4 photon, bool emission){
  vec3 vel=kerrVel(pos,photon.xyz,photon.w,0.0);
  vec3 er=normalize(pos), angular=cross(pos,vel);
  float L=length(angular), E=photon.w, Lz=-cross(pos,photon.xyz).y;
  if(L < 2e-5){
    bool inward=dot(pos,vel)<0.0;
    return TraceResult(inward ? vec3(0.0) : recordSky(normalize(vel),length(pos),1.0,false),pos,photon.xyz,vec4(inward ? 1.0 : 2.0,0.0,0.0,0.0));
  }
  vec3 ep=normalize(cross(angular,pos));
  vec2 s=vec2(1.0/length(pos),-dot(vel,er)/L);
  float e2Table=s.y*s.y+s.x*s.x*(1.0-s.x);
  if(tableOn() > 0.5 && (!emission || !schEquatorial(er, ep))){
    return tableSchwarzschildSky(pos, photon, er, ep, s, L, emission);
  }
  float initialOrbitEnergy=dot(s,s)-s.x*s.x*s.x;
  float phi=0.0, nextH=0.058, rMin=length(pos), T=1.0;
  float status=0.0, attempts=0.0, accepted=0.0;
  float budget=min(640.0,max(96.0,uSteps*2.0));
  float tolerance=2e-7*pow(130.0/max(uSteps,48.0),2.0);
  vec3 col=vec3(0.0), point=pos;
  for(int i=0;i<640;i++){
    if(float(i)>=budget) break;
    attempts=float(i+1);
    if(s.x >= 1.0/1.008){ status=1.0; break; }
    if(s.x <= 1.0/80.0 && s.y < 0.0){ status=2.0; break; }
    float h=min(nextH,0.16);
    // Resolve the emitting layer with short segments, not the whole orbit.
    if(emission && s.x>1.0/10.0 && abs(point.y)*s.x<0.20) h=min(h,0.032);
    vec3 trial=orbitTrial(s,h);
    float error=trial.z/tolerance;
    if(any(isnan(trial)) || any(isinf(trial))){ status=4.0; break; }
    nextH=h*clamp(0.85*pow(max(error,1e-6),-0.2),0.2,2.5);
    if(error>1.0) continue;
    // Land on the escape sphere. An overshoot of u=0 changes the sky angle.
    if(trial.x<=1.0/80.0 && trial.y<0.0){
      float escapeH=h*clamp((s.x-1.0/80.0)/max(s.x-trial.x,1e-12),0.0,1.0);
      for(int j=0;j<3;j++){
        trial=orbitTrial(s,escapeH);
        escapeH=clamp(escapeH-(trial.x-1.0/80.0)/min(trial.y,-1e-8),0.0,h);
      }
      h=escapeH; trial=orbitTrial(s,h); status=2.0;
    }
    phi+=h; s=trial.xy; accepted+=1.0;
    rMin=min(rMin,1.0/max(s.x,1e-8));
    vec3 nextPoint=(er*cos(phi)+ep*sin(phi))/max(s.x,1e-8);
    if(emission) hitPlane(col,T,point,nextPoint,E,Lz,phi,0.020);
    point=nextPoint;
    if(T<0.012){ status=3.0; break; }
    if(status==2.0) break;
  }
  vec3 rhat=er*cos(phi)+ep*sin(phi), phat=-er*sin(phi)+ep*cos(phi);
  vel=L*(-s.y*rhat+s.x*phat);
  vec3 p=L*s.x*phat+((-L*s.y-s.x*E)/max(1.0-s.x,1e-5))*rhat;
  if(cinemaLook() > 0.5 && emission && status>0.0 && status<4.0){
    float rph = 1.502;
    if(rMin<rph+0.04 && rMin>rph*0.985){
      float pr=exp(-pow((rMin-rph)*110.0,2.0));
      col+=T*vec3(1.00,0.68,0.22)*pr*0.95;
    }
  }
  if(status==2.0 && T>0.008) col+=recordSky(normalize(vel),rMin,T,false);
  float drift=(dot(s,s)-s.x*s.x*s.x-initialOrbitEnergy)/max(abs(initialOrbitEnergy),1e-8);
  return TraceResult(col,point,p,vec4(status,attempts,accepted,drift));
}

vec4 shadePixel(){
  vec2 uv = (vUv*2.0-1.0) + uJitter;
  uv.x *= uRes.x/uRes.y;

  vec3 pos = uCamPos;
  vec3 nCam = normalize(vec3(uv, -uFocal));
  vec4 photon = launchPhoton(nCam);
  vec3 vel = kerrVel(pos,photon.xyz,photon.w,kerrOn()>0.5 ? uPhys.w*0.5 : 0.0);
  float E = photon.w;
  float Lz = -cross(pos,photon.xyz).y;

  vec3 col = vec3(0.0);
  float T = 1.0;

  if(uPhys.x < 0.5){
    if(abs(vel.y) > 1e-6){
      float tHit = -pos.y / vel.y;
      if(tHit > 0.0){
        vec3 hit = pos + vel*tHit;
        hitPlane(col, T, pos, hit - vec3(0.0, sign(pos.y)*1e-4, 0.0), E, Lz, 0.0, 0.0);
      }
    }
  } else if(kerrOn() > 0.5){
    {
      float dither0 = fract(dot(vUv*uRes + uJitter*37.0, vec2(0.06711, 0.005837)));
      if(uBundles > 1.5){
        float px = 2.0 / max(uRes.y, 8.0);
        vec3 acc = vec3(0.0);
        for(int k=0;k<4;k++){
          if(float(k) >= uBundles) break;
          skyIndex=k;
          vec2 o = vec2((k==1||k==3) ? 0.25 : -0.25, (uBundles < 3.0 ? k==1 : k>=2) ? 0.25 : -0.25);
          vec4 pk = launchPhoton(normalize(vec3(uv + o*px, -uFocal)));
          acc += traceKerrSky(pos, pk, fract(dither0 + float(k)*0.37),true).color;
        }
        col = acc / uBundles;
      } else {
        col = traceKerrSky(pos, photon, dither0,true).color;
      }
    }
    return vec4(col, 1.0);
  } else {
    return vec4(traceSchwarzschildSky(pos,photon,true).color,1.0);
  }

  if(T>0.008) col+=recordSky(normalize(vel),length(pos),T,false);
  return vec4(col, 1.0);
}
void main(){
  // Both looks defer the sky: catalogue stars are points (AM8.b).
  deferSky=true;
  for(int i=0;i<4;i++){
    skyDirection[i]=vec3(0.0,0.0,1.0);skyWeight[i]=0.0;skyClosest[i]=80.0;skyKerr[i]=false;
  }
  vec4 color=shadePixel();
  vec3 sky=vec3(0.0);
  // Derivatives execute in uniform fragment flow, after all ray branches.
  for(int i=0;i<4;i++){
    vec3 dx=dFdx(skyDirection[i]),dy=dFdy(skyDirection[i]);
    if(deferSky && skyWeight[i]>0.0) sky+=resolveSky(i,dx,dy);
  }
  float count=(kerrOn()>0.5 && uPhys.x>0.5)?max(1.0,uBundles):1.0;
  fragColor=vec4(color.rgb+sky/count,1.0);
}
