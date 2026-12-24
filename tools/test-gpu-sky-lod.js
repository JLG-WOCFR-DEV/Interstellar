#!/usr/bin/env node
'use strict';
// Solid colours identify the mip selected by the production sky resolve.
const assert = require('node:assert/strict');
const F = require('./fixtures'), H = require('./browser-harness'), P = require('./physics-reference');

const cases = [
  {name: 'magnified', dx: [.001, 0], dy: [0, .001]},
  {name: 'fractional diffuse mip', dx: [.0047, 0], dy: [0, .001]},
  {name: 'blended at the point-star limit', dx: [.006, .002], dy: [.001, .002]},
  {name: 'minified full cube', dx: [.025, 0], dy: [0, .01]},
  {name: 'half-pixel bundle footprint', dx: [.006, .002], dy: [.001, .002], scale: .5},
  {name: 'rank-one shear', dx: [.0035, 0], dy: [.0035, 0]},
  {name: 'occlusion fallback', dx: [.0047, 0], dy: [0, .001], edge: 1},
  {name: 'comparison seam fallback', dx: [.0047, 0], dy: [0, .001], edge: 2}
];
const gridSize = 256, fullSize = 1024, diffuseSize = 512;
const smooth = (lo, hi, v) => {
  const t = Math.max(0, Math.min(1, (v-lo)/(hi-lo)));
  return t*t*(3-2*t);
};
const encoded = mip => (32 + 16*mip)/255;
function reference({dx, dy, edge, scale = 1}){
  if(edge){
    // At focal length 100 the minimum 8-pixel height gives a legacy
    // footprint of 0.0025. A Kerr foot of 0.04 starts at mip 4.
    const blur = smooth(.08, 1, .04/.052);
    return [encoded(4 + 2.4*blur), 0];
  }
  const a = P.dot(dx, dx), b = P.dot(dy, dy), c = P.dot(dx, dy);
  const width = scale*Math.sqrt((a+b+Math.hypot(a-b, 2*c))/2);
  const mip = Math.log2(Math.max(1, diffuseSize*width/2));
  const ext = 2.2*gridSize/2 * Math.max(Math.abs(dx[0])+Math.abs(dy[0]), Math.abs(dx[1])+Math.abs(dy[1]));
  const keep = dx[0]*dy[1] === dx[1]*dy[0] ? 0 : 1-smooth(1.5, 2.5, ext);
  return [(1-keep)*encoded(0), keep*encoded(mip)];
}

(async () => {
  const o = F.options('stats'), run = await H.start(o);
  try {
    const page = await run.browser.newPage();
    await page.goto(run.url + '/diagnostic');
    const scene = H.source(o, 'shaders/wgsl/scene.wgsl'), vs = H.source(o, 'shaders/wgsl/vs.wgsl');
    const {samples, adapter} = await page.evaluate(async ({scene, vs, cases, fullSize, diffuseSize, gridSize}) => {
      const adapter = await navigator.gpu.requestAdapter(), device = await adapter.requestDevice();
      try {
        const gradients = cases.map(({dx, dy}) => 'vec4f(' + [...dx, ...dy].join(',') + ')');
        const edges = cases.map(({edge}) => edge ?? 0);
        const scales = cases.map(({scale}) => (scale ?? 1).toFixed(1));
        const sky = scene.includes('fn skyQuadStars(footprintScale:') ? 'skyQuadStars(scale)' : 'skyQuadStars()';
        const module = device.createShaderModule({code: scene + vs + `
@fragment fn fsLod(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let k = u32(p.x)/2u;
  let local = p.xy - vec2f(f32(k)*2.0, 0.0) - 0.5;
  let j = array<vec4f, ${cases.length}>(${gradients.join(',')})[k];
  let edge = array<i32, ${cases.length}>(${edges.join(',')})[k];
  let scale = array<f32, ${cases.length}>(${scales.join(',')})[k];
  let uv = j.xy*local.x + j.zw*local.y;
  let dir = normalize(vec3f(1.0, uv.y, -uv.x));
  gUvX = select(0.25, 0.75, edge == 2 && local.x > 0.0);
  var col = vec3f(0.0);
  if (edge != 0) {
    let trans = select(1.0, 0.0, edge == 1 && local.x > 0.0);
    col = backgroundFoot(dir, 1.0, 4.0, 0.04, trans, 1.0);
  } else {
    col = background(dir, 1.0, 4.0, 1.0, 1.0);
  }
  return vec4f(col + ${sky}, 1.0);
}`});
        const pipeline = await device.createRenderPipelineAsync({layout: 'auto',
          vertex: {module, entryPoint: 'vs'}, fragment: {module, entryPoint: 'fsLod', targets: [{format: 'rgba32float'}]}});
        function cube(size, shift){
          const mips = Math.log2(size)+1;
          const texture = device.createTexture({size: [size, size, 6], mipLevelCount: mips, format: 'rgba8unorm',
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST});
          for(let level = 0; level < mips; level++){
            const w = size >> level, texel = (32+16*level) << shift;
            const pixels = new Uint32Array(6*w*w).fill(texel);
            device.queue.writeTexture({texture, mipLevel: level}, pixels, {bytesPerRow: 4*w, rowsPerImage: w}, [w,w,6]);
          }
          return texture.createView({dimension: 'cube'});
        }
        const grid = device.createTexture({size: [gridSize, gridSize, 6], format: 'rgba32uint',
          usage: GPUTextureUsage.TEXTURE_BINDING});
        const u = new Float32Array(44);
        u[1] = 2; u[7] = 100; u[28] = 1; u[32] = 1; u[33] = diffuseSize; u[35] = (2/800)**2/100;
        const buffer = device.createBuffer({size: u.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
        device.queue.writeBuffer(buffer, 0, u);
        const binding = device.createBindGroup({layout: pipeline.getBindGroupLayout(0), entries: [
          {binding: 0, resource: {buffer}}, {binding: 1, resource: cube(fullSize, 0)},
          {binding: 2, resource: device.createSampler({minFilter: 'linear', magFilter: 'linear', mipmapFilter: 'linear'})},
          {binding: 6, resource: cube(diffuseSize, 8)}, {binding: 7, resource: grid.createView({dimension: '2d-array'})}
        ]});
        const width = 2*cases.length, stride = Math.ceil(width*16/256)*256;
        const target = device.createTexture({size: [width,2], format: 'rgba32float',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC});
        const read = device.createBuffer({size: stride*2, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({colorAttachments: [{view: target.createView(), loadOp: 'clear', storeOp: 'store'}]});
        pass.setPipeline(pipeline); pass.setBindGroup(0, binding); pass.draw(3); pass.end();
        encoder.copyTextureToBuffer({texture: target}, {buffer: read, bytesPerRow: stride}, [width,2,1]);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const colors = new Float32Array(read.getMappedRange());
        return {samples: cases.map((_, i) => Array.from(colors.slice(8*i, 8*i+6))), adapter: adapter.info.vendor};
      } finally { device.destroy(); }
    }, {scene, vs, cases, fullSize, diffuseSize, gridSize});
    for(const [i, fixture] of cases.entries()){
      const expected = reference(fixture), actual = samples[i].slice(0, 2);
      expected.forEach((value, channel) => assert(Math.abs(actual[channel]-value) < 0.001,
        fixture.name + ': ' + actual + ', expected ' + expected));
      if(fixture.edge === 1) assert.deepEqual(samples[i].slice(4, 6), [0,0], 'opaque ray has no sky');
      if(fixture.edge === 2) assert.deepEqual(samples[i].slice(4, 6), actual, 'both sides of comparison seam fall back');
      console.log(JSON.stringify({name: fixture.name, adapter, actual, expected}));
    }
  } finally { await run.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
