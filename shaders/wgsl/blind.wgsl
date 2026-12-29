// What the cockpit hides is not worth a ray. It is drawn first, on its own
// (cabin.wgsl: its light, and how much it covers); it closes the depth buffer of
// the scene where nothing shows through (fsShut, fsShutHalf); then it is laid
// over the picture (fsLay).
@group(0) @binding(0) var cabin: texture_2d<f32>;
@group(0) @binding(1) var near: sampler;
// Whether four pixels, from this one on, are all behind the walls.
fn walled(at: vec2i) -> bool {
  let c = textureGather(3, cabin, near, vec2f(at + 1)/vec2f(textureDimensions(cabin)));
  return all(c >= vec4f(1.0));
}
@fragment fn fsLay(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  return textureLoad(cabin, vec2i(pos.xy), 0);
}
// By quads: the scene needs the four rays of each together (skyQuadStars).
@fragment fn fsShut(@builtin(position) pos: vec4f) {
  if (!walled(vec2i(pos.xy) & vec2i(~1))) { discard; }
}
// At half the size a ray serves the pixels of the nine quads around it (fsFill,
// holeAround). By quads of rays too: 8 x 8 pixels.
@fragment fn fsShutHalf(@builtin(position) pos: vec4f) {
  let first = 2*(vec2i(pos.xy) & vec2i(~1)) - 2;
  for (var k = 0; k < 16; k++) {
    if (!walled(first + 2*vec2i(k%4, k/4))) { discard; }
  }
}
