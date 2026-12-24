@group(0) @binding(0) var tex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> u: vec4f;
// Gaussian of standard deviation sigma (source texels). Bilinear taps on texel
// corners, two texels apart, each average a 2x2 block: the grid leaves no gap
// at any radius, unlike sparse taps once the offset exceeds a texel.
fn denseGaussian(uv: vec2f, sigma: f32) -> vec3f {
  let size = vec2f(textureDimensions(tex));
  let p = uv*size;
  let corner = round(p);
  let s2 = max(sigma*sigma - 1.0/3.0, 0.25); // the 2x2 box adds 1/3 texel^2
  // Taps reach +/- 2 sigma; the normalisation absorbs the truncated tails.
  let reach = min(i32(ceil(sqrt(s2))), 3);
  let k = -0.5/s2;
  let d0 = corner - p;
  var c = vec3f(0.0);
  var total = 0.0;
  for (var j = -reach; j <= reach; j++) {
    let dy = d0.y + 2.0*f32(j);
    let wy = exp(k*dy*dy);
    let y = (corner.y + 2.0*f32(j))/size.y;
    for (var i = -reach; i <= reach; i++) {
      let dx = d0.x + 2.0*f32(i);
      let w = wy*exp(k*dx*dx);
      c += textureSampleLevel(tex, samp, vec2f((corner.x + 2.0*f32(i))/size.x, y), 0.0).rgb*w;
      total += w;
    }
  }
  return c/total;
}
@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  // Dual Kawase: normalized, energy-preserving five-tap reduction.
  let offset = u.xy;
  // Offsets are optical radii. Past one source texel the diagonal taps sample
  // isolated points and replicate each bright star; use the same variance
  // (0.5 offset^2) on a dense grid instead.
  let texels = offset.y*f32(textureDimensions(tex).y);
  if (texels > 1.0) {
    // The alpha keeps how bright the finer level is: of the two reductions of
    // the veil, the last one then holds both.
    let finer = dot(textureSampleLevel(tex, samp, uv, 0.0).rgb, vec3f(0.30, 0.50, 0.20));
    return vec4f(denseGaussian(uv, 0.70710678*texels), finer);
  }
  var c = textureSample(tex, samp, uv).rgb * 4.0;
  c += textureSample(tex, samp, uv + offset*vec2f(-1.0,-1.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f( 1.0,-1.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f(-1.0, 1.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f( 1.0, 1.0)).rgb;
  return vec4f(c * 0.125, 1.0);
}
