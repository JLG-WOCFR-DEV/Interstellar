#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
void main(){
  vec2 t = uTexel;
  vec3 a = texture(uTex, vUv+t*vec2(-2.,-2.)).rgb;
  vec3 b = texture(uTex, vUv+t*vec2( 0.,-2.)).rgb;
  vec3 c = texture(uTex, vUv+t*vec2( 2.,-2.)).rgb;
  vec3 d = texture(uTex, vUv+t*vec2(-1.,-1.)).rgb;
  vec3 e = texture(uTex, vUv+t*vec2( 1.,-1.)).rgb;
  vec3 f = texture(uTex, vUv+t*vec2(-2., 0.)).rgb;
  vec3 g = texture(uTex, vUv).rgb;
  vec3 h = texture(uTex, vUv+t*vec2( 2., 0.)).rgb;
  vec3 i = texture(uTex, vUv+t*vec2(-1., 1.)).rgb;
  vec3 j = texture(uTex, vUv+t*vec2( 1., 1.)).rgb;
  vec3 k = texture(uTex, vUv+t*vec2(-2., 2.)).rgb;
  vec3 l = texture(uTex, vUv+t*vec2( 0., 2.)).rgb;
  vec3 m = texture(uTex, vUv+t*vec2( 2., 2.)).rgb;
  vec3 col = (a+c+k+m)*0.03125 + (b+f+h+l)*0.0625 + (d+e+i+j)*0.125 + g*0.125;
  col = clamp(col, 0.0, 32.0);
  float lum = max(col.r, max(col.g, col.b));
  float th = 6.8, kn = 4.0;
  float softness = clamp((th + kn) - lum, 0.0, 2.0*kn);
  float weight = max(lum - th, 0.0) - (softness*softness)/(4.0*kn + 1e-4);
  col *= max(weight, 0.0) / max(lum, 1e-4);
  col = clamp(col, 0.0, 32.0);
  fragColor = vec4(col, 1.0);
}
