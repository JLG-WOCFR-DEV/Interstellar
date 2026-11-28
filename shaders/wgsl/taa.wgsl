// Motion reprojection: the previous output is warped through the camera
// change, assuming each ray ends on the plane through the hole facing the
// camera, then clamped to the current 3x3 neighbourhood (no ghosting where
// lensing or the sky breaks that assumption).
struct Taa {
  curPos: vec4f,  // xyz, focal
  cr0: vec4f,     // camera basis columns; cr0.w aspect, cr1.w history weight
  cr1: vec4f,
  cr2: vec4f,
  prevPos: vec4f,
  pr0: vec4f,
  pr1: vec4f,
  pr2: vec4f,
}
@group(0) @binding(0) var prevT: texture_2d<f32>;
@group(0) @binding(1) var curT: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var<uniform> t: Taa;
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  let dim = vec2i(textureDimensions(curT));
  let px = clamp(vec2i(uv*vec2f(dim)), vec2i(0), dim - 1);
  let cur = textureLoad(curT, px, 0).rgb;
  var lo = cur; var hi = cur;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = textureLoad(curT, clamp(px + vec2i(i, j), vec2i(0), dim - 1), 0).rgb;
      lo = min(lo, c); hi = max(hi, c);
    }
  }
  let aspect = t.cr0.w; let focal = t.curPos.w;
  var ndc = vec2f(uv.x, 1.0 - uv.y)*2.0 - 1.0;
  ndc.x *= aspect;
  let dir = normalize(mat3x3f(t.cr0.xyz, t.cr1.xyz, t.cr2.xyz)*normalize(vec3f(ndc, -focal)));
  let toHole = -t.curPos.xyz;
  let dist = max(length(toHole), 1e-3);
  let depth = dist/max(dot(dir, toHole/dist), 0.25);
  let q = transpose(mat3x3f(t.pr0.xyz, t.pr1.xyz, t.pr2.xyz))*(t.curPos.xyz + dir*depth - t.prevPos.xyz);
  if (q.z > -1e-3) { return vec4f(cur, 1.0); }
  var pn = q.xy/(-q.z)*focal;
  pn.x /= aspect;
  let puv = vec2f(pn.x*0.5 + 0.5, 0.5 - pn.y*0.5);
  if (any(puv < vec2f(0.0)) || any(puv > vec2f(1.0))) { return vec4f(cur, 1.0); }
  let h = clamp(textureSampleLevel(prevT, samp, puv, 0.0).rgb, lo, hi);
  return vec4f(mix(cur, h, t.cr1.w), 1.0);
}
