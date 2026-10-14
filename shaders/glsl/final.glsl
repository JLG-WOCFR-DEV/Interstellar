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

float hash12(vec2 p){
  vec3 p3 = fract(vec3(p.xyx)*0.1031);
  p3 += dot(p3, p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
// AgX minimal (Filament / Blender inset, three.js constants). The sigmoid is
// display-encoded (about gamma 2.2): linearize it for the linear Rec.2020→sRGB
// matrix, then re-encode, since this pass writes the framebuffer signal.
// The shoulder mix pulls highlights toward neutral and leaves midtones alone.
vec3 agxContrast(vec3 x){
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return 15.5 * x4 * x2
       - 40.14 * x4 * x
       + 31.96 * x4
       - 6.868 * x2 * x
       + 0.4298 * x2
       + 0.1191 * x
       - 0.00232;
}
vec3 agx(vec3 color){
  mat3 toRec2020 = mat3(
    vec3(0.6274, 0.0691, 0.0164),
    vec3(0.3293, 0.9195, 0.0880),
    vec3(0.0433, 0.0113, 0.8956)
  );
  mat3 fromRec2020 = mat3(
    vec3(1.6605, -0.1246, -0.0182),
    vec3(-0.5876, 1.1329, -0.1006),
    vec3(-0.0728, -0.0083, 1.1187)
  );
  mat3 inset = mat3(
    vec3(0.856627153315983, 0.137318972929847, 0.11189821299995),
    vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903),
    vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859)
  );
  mat3 outset = mat3(
    vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
    vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294),
    vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405)
  );
  float minEv = -12.47393;
  float maxEv = 4.026069;
  color = inset * (toRec2020 * color);
  color = max(color, vec3(1e-10));
  color = log2(color);
  color = clamp((color - minEv) / (maxEv - minEv), 0.0, 1.0);
  color = outset * agxContrast(color);
  color = pow(max(color, vec3(0.0)), vec3(2.2));
  color = clamp(fromRec2020 * color, 0.0, 1.0);
  color = pow(color, vec3(1.0/2.2));
  float peak = max(color.r, max(color.g, color.b));
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  float t = smoothstep(0.72, 1.0, peak);
  color = mix(color, vec3(luma), t * 0.55);
  return color;
}
void main(){
  vec2 uv = vUv;
  vec2 cc = uv-0.5;
  float r2 = dot(cc,cc);
  vec2 off = cc*r2*0.015*uFx.z;
  vec3 col;
  col.r = texture(uScene, uv-off).r;
  col.g = texture(uScene, uv).g;
  col.b = texture(uScene, uv+off).b;
  col += (texture(uBloom, uv).rgb*0.38 + texture(uBloomWide, uv).rgb*0.16)*uBloomStr;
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
  col = agx(col*uExpo);
  if(uHdr > 1.5){
    col = max(col, 0.0);
    float luma0 = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma0), col, 1.18);
    vec3 Y = pow(clamp(col*220.0/10000.0, 0.0, 1.0), vec3(0.1593017578125));
    col = pow((0.8359375 + 18.8515625*Y)/(1.0 + 18.6875*Y), vec3(78.84375));
  } else if(uHdr > 0.5){
    col = max(col, 0.0);
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, 1.18);
  } else {
    col = clamp(col, 0.0, 1.0);
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, 1.18);
    col = pow(max(col, 0.0), vec3(1.03));
  }
  col *= mix(1.0, 1.0 - 0.38*smoothstep(0.18, 0.68, r2), uFx.w);
  {
    float lumaG = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float gAmp = mix(0.0036, 0.0008, smoothstep(0.50, 1.4, lumaG));
    gAmp += 0.004*uFx.z;
    col += (hash12(gl_FragCoord.xy + fract(uTime)*371.0)-0.5)*gAmp;
  }
  fragColor = vec4(col, 1.0);
}
