#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec2 uDir;
void main(){
  vec3 c = texture(uTex, vUv).rgb*0.227027;
  c += (texture(uTex, vUv+uDir*1.3846).rgb + texture(uTex, vUv-uDir*1.3846).rgb)*0.3162162;
  c += (texture(uTex, vUv+uDir*3.2308).rgb + texture(uTex, vUv-uDir*3.2308).rgb)*0.0702702;
  fragColor = vec4(c, 1.0);
}
