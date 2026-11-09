#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uPrev;
uniform sampler2D uCur;
uniform float uW;
uniform float uClip;
vec3 toYCoCg(vec3 c){ return vec3(dot(c, vec3(0.25,0.5,0.25)), dot(c, vec3(0.5,0.0,-0.5)), dot(c, vec3(-0.25,0.5,-0.25))); }
vec3 fromYCoCg(vec3 y){ return vec3(y.x+y.y-y.z, y.x+y.z, y.x-y.y-y.z); }
// Invertible max-channel compression: one bright star does not widen the box.
vec3 squash(vec3 c){ return c/(1.0+max(c.r, max(c.g, c.b))); }
vec3 unsquash(vec3 s){ s = clamp(s, 0.0, 0.999); return s/(1.0-max(s.r, max(s.g, s.b))); }
void main(){
  vec3 prev = texture(uPrev, vUv).rgb, cur = texture(uCur, vUv).rgb;
  // Camera motion: no reprojection exists through the lensing, so the previous
  // image is clipped to the variance box of the current 3x3 neighbourhood.
  if(uClip > 0.5){
    ivec2 size = textureSize(uCur, 0), q = ivec2(gl_FragCoord.xy);
    vec3 m1 = vec3(0.0), m2 = vec3(0.0);
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
      vec3 n = toYCoCg(squash(texelFetch(uCur, clamp(q+ivec2(i,j), ivec2(0), size-1), 0).rgb));
      m1 += n; m2 += n*n;
    }
    m1 /= 9.0;
    vec3 box = 1.25*sqrt(max(m2/9.0 - m1*m1, 0.0)) + 1e-4;
    vec3 d = toYCoCg(squash(prev)) - m1, a = abs(d)/box;
    float k = max(a.x, max(a.y, a.z));
    prev = unsquash(fromYCoCg(m1 + d/max(k, 1.0)));
  }
  fragColor = vec4(prev*uW + cur*(1.0-uW), 1.0);
}
