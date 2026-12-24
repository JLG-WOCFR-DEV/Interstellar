@group(0) @binding(0) var tex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> u: vec4f;
@group(0) @binding(3) var fine: texture_2d<f32>;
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
  // Eight-tap tent reconstruction; the fine level limits undersampling blur.
  let offset = u.xy;
  // Offsets are optical radii. Past half a source texel the tent has no centre
  // tap and turns a sharp source into a ring of eight dots; use the same
  // variance (4/3 offset^2) on a dense grid instead.
  let texels = offset.y*f32(textureDimensions(tex).y);
  if (texels > 0.5) {
    let g = denseGaussian(uv, 1.1547005*texels);
    return vec4f(mix(textureSampleLevel(fine, samp, uv, 0.0).rgb, g, u.z), 1.0);
  }
  var c = textureSample(tex, samp, uv + offset*vec2f(-2.0, 0.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f( 0.0,-2.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f( 2.0, 0.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f( 0.0, 2.0)).rgb;
  c += textureSample(tex, samp, uv + offset*vec2f(-1.0,-1.0)).rgb * 2.0;
  c += textureSample(tex, samp, uv + offset*vec2f( 1.0,-1.0)).rgb * 2.0;
  c += textureSample(tex, samp, uv + offset*vec2f(-1.0, 1.0)).rgb * 2.0;
  c += textureSample(tex, samp, uv + offset*vec2f( 1.0, 1.0)).rgb * 2.0;
  return vec4f(mix(textureSample(fine, samp, uv).rgb, c / 12.0, u.z), 1.0);
}
