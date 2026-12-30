// What the ship or its cockpit hides is not worth a ray. Either is drawn first, on
// its own (ship.wgsl, cabin.wgsl: its light, and how much it covers); it closes the
// depth buffer of the scene where nothing shows through (fsShut, fsShutHalf); then
// it is laid over the picture (fsLay).
@group(0) @binding(0) var front: texture_2d<f32>;
@group(0) @binding(1) var near: sampler;
// Whether four pixels, from this one on, are all hidden.
fn walled(at: vec2i) -> bool {
  let c = textureGather(3, front, near, vec2f(at + 1)/vec2f(textureDimensions(front)));
  return all(c >= vec4f(1.0));
}
@fragment fn fsLay(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  return textureLoad(front, vec2i(pos.xy), 0);
}
// By quads: the scene needs the four rays of each together (skyQuadStars).
@fragment fn fsShut(@builtin(position) pos: vec4f) {
  if (!walled(vec2i(pos.xy) & vec2i(~1))) { discard; }
}
// At half the size a ray serves the pixels of the 25 quads around it (fillFrom
// reads two rays away). By quads of rays too: 12 x 12 pixels.
@fragment fn fsShutHalf(@builtin(position) pos: vec4f) {
  let first = 2*(vec2i(pos.xy) & vec2i(~1)) - 4;
  for (var k = 0; k < 36; k++) {
    if (!walled(first + 2*vec2i(k%6, k/6))) { discard; }
  }
}
