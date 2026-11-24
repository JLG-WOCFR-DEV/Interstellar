// Separable Catmull–Rom with the two positive middle taps combined by the
// bilinear sampler. Three lookups per axis give the full 4×4 reconstruction.
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var linearClamp: sampler;
struct FSIn { @location(0) uv: vec2f }

@fragment fn fs(inp: FSIn) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  let xy = inp.uv * size - 0.5;
  let center = floor(xy) + 0.5;
  let f = fract(xy);
  let w0 = f * (-0.5 + f * (1.0 - 0.5*f));
  let w1 = 1.0 + f*f * (-2.5 + 1.5*f);
  let w2 = f * (0.5 + f * (2.0 - 1.5*f));
  let w3 = f*f * (-0.5 + 0.5*f);
  let w12 = w1 + w2;
  let taps = array<vec2f, 3>(center - 1.0, center + w2/w12, center + 2.0);
  let weights = array<vec2f, 3>(w0, w12, w3);
  var color = vec3f(0.0);
  for (var y = 0; y < 3; y++) {
    for (var x = 0; x < 3; x++) {
      let uv = vec2f(taps[x].x, taps[y].y) / size;
      color += textureSampleLevel(source, linearClamp, uv, 0.0).rgb * weights[x].x * weights[y].y;
    }
  }
  return vec4f(max(color, vec3f(0.0)), 1.0);
}
