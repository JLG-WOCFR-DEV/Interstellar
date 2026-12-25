
// The shared volume noise (scene.wgsl, noiseTex), filled once at start: value
// noise on a lattice of 16 cells that wraps, four texels a cell, its value in
// x and its gradient in yzw. One trilinear fetch replaces eight hashes. The
// mips are box averages, so a coarse one fades to the mean by itself.
@group(0) @binding(0) var noiseOut: texture_storage_3d<rgba16float, write>;
@group(0) @binding(1) var noiseIn: texture_3d<f32>;
const NOISE_CELLS = 16.0;
fn cellHash(c: vec3f) -> f32 {
  let p = c - floor(c/NOISE_CELLS)*NOISE_CELLS;
  var p3 = fract(p*0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y)*p3.z);
}
@compute @workgroup_size(4, 4, 4) fn fill(@builtin(global_invocation_id) id: vec3u) {
  let size = vec3f(textureDimensions(noiseOut));
  let p = (vec3f(id) + 0.5)*NOISE_CELLS/size;
  let i = floor(p);
  let f = p - i;
  let w = f*f*f*(f*(f*6.0 - 15.0) + 10.0);
  let dw = 30.0*f*f*(f*(f - 2.0) + 1.0);
  let a = cellHash(i);
  let b = cellHash(i + vec3f(1.0, 0.0, 0.0));
  let c = cellHash(i + vec3f(0.0, 1.0, 0.0));
  let d = cellHash(i + vec3f(1.0, 1.0, 0.0));
  let e = cellHash(i + vec3f(0.0, 0.0, 1.0));
  let g = cellHash(i + vec3f(1.0, 0.0, 1.0));
  let h = cellHash(i + vec3f(0.0, 1.0, 1.0));
  let k = cellHash(i + vec3f(1.0, 1.0, 1.0));
  let k1 = b - a; let k2 = c - a; let k3 = e - a;
  let k4 = a - b - c + d; let k5 = a - c - e + h; let k6 = a - b - e + g;
  let k7 = b + c + e + k - a - d - g - h;
  textureStore(noiseOut, id, vec4f(
    a + k1*w.x + k2*w.y + k3*w.z + k4*w.x*w.y + k5*w.y*w.z + k6*w.z*w.x + k7*w.x*w.y*w.z,
    dw*vec3f(k1 + k4*w.y + k6*w.z + k7*w.y*w.z,
             k2 + k5*w.z + k4*w.x + k7*w.z*w.x,
             k3 + k6*w.x + k5*w.y + k7*w.x*w.y)));
}
// The cells (cellTex): eight a side, a point in each. In x the distance to the
// nearest, which makes billows; in y how much further the second one is, zero
// along sharp edges, which makes plates and cracks; in z a number for the cell;
// in w billows eaten by smaller ones, near one in their hearts.
fn cellPoint(c: vec3f, side: f32) -> vec3f {
  let p = c - floor(c/side)*side;
  var q = fract(p*vec3f(0.1031, 0.1030, 0.0973) + 0.071*side);
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yxx)*q.zyx);
}
fn cellsAt(p: vec3f, side: f32) -> vec3f {
  let c = floor(p);
  var near = vec2f(9.0);
  var own = 0.0;
  for (var k = 0; k < 27; k++) {
    let at = c + vec3f(f32(k%3), f32((k/3)%3), f32(k/9)) - 1.0;
    let q = cellPoint(at, side);
    let d = distance(p, at + 0.10 + 0.80*q);
    if (d < near.x) { near = vec2f(d, near.x); own = fract(7.13*(q.x + q.y) + q.z); } else { near.y = min(near.y, d); }
  }
  return vec3f(near.x, near.y - near.x, own);
}
@compute @workgroup_size(4, 4, 4) fn cells(@builtin(global_invocation_id) id: vec3u) {
  let p = (vec3f(id) + 0.5)*8.0/vec3f(textureDimensions(noiseOut));
  let a = cellsAt(p, 8.0);
  let b = cellsAt(2.0*p + 0.37, 16.0);
  let puff = clamp(1.0 - a.x, 0.0, 1.0);
  textureStore(noiseOut, id, vec4f(a, clamp(puff - 0.30*(1.0 - puff)*min(b.x, 1.0) - 0.12*b.x, 0.0, 1.0)));
}
@compute @workgroup_size(4, 4, 4) fn halve(@builtin(global_invocation_id) id: vec3u) {
  var sum = vec4f(0.0);
  for (var k = 0u; k < 8u; k++) {
    sum += textureLoad(noiseIn, 2u*id + vec3u(k & 1u, (k >> 1u) & 1u, k >> 2u), 0);
  }
  textureStore(noiseOut, id, 0.125*sum);
}
