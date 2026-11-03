#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uBloomWide;
uniform sampler2D uAna;
uniform sampler2D uGhost;
uniform float uTime;
uniform float uExpo;
uniform float uBloomStr;
uniform vec4 uFx;
uniform float uHdr;
uniform float uLook;
uniform float uCanvasHeight;

float hash12(vec2 p){
  vec3 p3 = fract(vec3(p.xyx)*0.1031);
  p3 += dot(p3, p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
vec3 aces(vec3 x){
  return (x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14);
}
// Catmull-Rom in five bilinear taps. Sharper than bilinear when the scene is
// traced below display resolution; the negative lobe is clipped at zero.
vec3 sceneBicubic(vec2 uv){
  vec2 size = vec2(textureSize(uScene, 0));
  vec2 p = uv*size, t1 = floor(p - 0.5) + 0.5, f = p - t1;
  vec2 w0 = f*(-0.5 + f*(1.0 - 0.5*f));
  vec2 w1 = 1.0 + f*f*(-2.5 + 1.5*f);
  vec2 w2 = f*(0.5 + f*(2.0 - 1.5*f));
  vec2 w3 = f*f*(-0.5 + 0.5*f);
  vec2 w12 = w1 + w2;
  vec2 t0 = (t1 - 1.0)/size, t3 = (t1 + 2.0)/size, t12 = (t1 + w2/w12)/size;
  vec3 c = texture(uScene, vec2(t12.x, t0.y)).rgb*(w12.x*w0.y)
         + texture(uScene, vec2(t0.x, t12.y)).rgb*(w0.x*w12.y)
         + texture(uScene, t12).rgb*(w12.x*w12.y)
         + texture(uScene, vec2(t3.x, t12.y)).rgb*(w3.x*w12.y)
         + texture(uScene, vec2(t12.x, t3.y)).rgb*(w12.x*w3.y);
  float w = w12.x*w0.y + w0.x*w12.y + w12.x*w12.y + w3.x*w12.y + w12.x*w3.y;
  return max(c/w, 0.0);
}
// AgX (Sobotka) keeps the hue of bright warm emission instead of clipping each
// channel to white. The 2.2 decode matches ACES' display convention here; the
// 1.334 gain matches ACES at middle grey.
vec3 agx(vec3 x){
  const mat3 inset = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051,
                          0.0784335999999992, 0.878468636469772, 0.0784336,
                          0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  const mat3 outset = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438,
                           -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
                           -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  vec3 v = inset*(x*1.334);
  v = clamp((log2(max(v, 1e-10)) + 12.47393)/16.5, 0.0, 1.0);
  vec3 v2 = v*v, v4 = v2*v2;
  v = 15.5*v4*v2 - 40.14*v4*v + 31.96*v4 - 6.868*v2*v + 0.4298*v2 + 0.1191*v - 0.00232;
  return pow(max(outset*v, 0.0), vec3(2.2));
}
void main(){
  vec2 uv = vUv;
  vec2 cc = uv-0.5;
  float r2 = dot(cc,cc);
  vec2 off = cc*r2*0.015*uFx.z;
  vec3 col;
  bool cinema = uLook > 0.5;
  if(cinema){
    col = sceneBicubic(uv);
    if(uFx.z > 0.0){ col.r = sceneBicubic(uv-off).r; col.b = sceneBicubic(uv+off).b; }
  } else {
    col.r = texture(uScene, uv-off).r;
    col.g = texture(uScene, uv).g;
    col.b = texture(uScene, uv+off).b;
  }
  float saturation = cinema ? 1.00 : 1.18;
  col += (texture(uBloom, uv).rgb*(cinema ? 0.32 : 0.38) + texture(uBloomWide, uv).rgb*(cinema ? 0.24 : 0.16))*uBloomStr;
  col += texture(uAna, uv).rgb*vec3(0.40,0.56,1.00)*0.18*uBloomStr*uFx.x;
  vec3 ghosts = vec3(0.0);
  if(uFx.y > 0.5){
    vec2 p = uv - vec2(0.5);
    float sc[4] = float[4](-1.05, -0.73, -0.50, -0.31);
    float ds[4] = float[4](0.010, 0.007, 0.0045, 0.0030);
    vec3 wt[4];
    wt[0] = vec3(0.090,0.078,0.082);
    wt[1] = vec3(0.075,0.068,0.074);
    wt[2] = vec3(0.055,0.052,0.060);
    wt[3] = vec3(0.038,0.036,0.043);
    for(int i=0;i<4;i++){
      float k = sc[i], d = ds[i];
      vec2 gu = vec2(0.5) + p*k;
      float fade = smoothstep(0.0, 0.22, min(min(gu.x,1.0-gu.x), min(gu.y,1.0-gu.y)));
      vec3 g;
      g.r = texture(uGhost, vec2(0.5)+p*(k-d)).r;
      g.g = texture(uGhost, gu).g;
      g.b = texture(uGhost, vec2(0.5)+p*(k+d)).b;
      ghosts += g*wt[i]*fade;
    }
  }
  col += ghosts*1.15*uBloomStr;
  col = cinema ? agx(col*uExpo) : aces(col*uExpo);
  if(uHdr > 1.5){
    col = max(col, 0.0);
    float luma0 = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma0), col, saturation);
    vec3 Y = pow(clamp(col*220.0/10000.0, 0.0, 1.0), vec3(0.1593017578125));
    col = pow((0.8359375 + 18.8515625*Y)/(1.0 + 18.6875*Y), vec3(78.84375));
  } else if(uHdr > 0.5){
    col = max(col, 0.0);
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, saturation);
  } else {
    col = clamp(col, 0.0, 1.0);
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, saturation);
    col = pow(max(col, 0.0), vec3(1.03));
  }
  col *= mix(1.0, 1.0 - 0.38*smoothstep(0.18, 0.68, r2), uFx.w);
  {
    float lumaG = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float gAmp = mix(0.0036, 0.0008, smoothstep(0.50, 1.4, lumaG));
    gAmp += 0.004*uFx.z;
    // Match WebGPU's global top-left pixel coordinates, including split views.
    vec2 grainPixel = cinema ? vec2(gl_FragCoord.x,uCanvasHeight-gl_FragCoord.y) : gl_FragCoord.xy;
    col += (hash12(grainPixel + fract(uTime)*371.0)-0.5)*gAmp;
  }
  fragColor = vec4(col, 1.0);
}
