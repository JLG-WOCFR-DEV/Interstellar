#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uPrev;
uniform sampler2D uCur;
uniform float uW;
void main(){
  vec3 c = texture(uPrev, vUv).rgb*uW + texture(uCur, vUv).rgb*(1.0-uW);
  fragColor = vec4(c, 1.0);
}
