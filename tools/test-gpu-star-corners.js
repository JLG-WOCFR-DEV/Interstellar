#!/usr/bin/env node
'use strict';
// Compare the fragment shader's corner search against all stars in a sparse grid.
const assert = require('node:assert/strict');
const F = require('./fixtures'), H = require('./browser-harness'), P = require('./physics-reference');

const n = 256, tile = 8, step = 0.0033, focal = 512;
const corners = Array.from({length: 8}, (_, i) => [1, 2, 4].map(bit => i & bit ? -1 : 1));
const faces = [
  [[1,0,0],[0,0,-1],[0,1,0]], [[-1,0,0],[0,0,1],[0,1,0]],
  [[0,1,0],[1,0,0],[0,0,-1]], [[0,-1,0],[1,0,0],[0,0,1]],
  [[0,0,1],[1,0,0],[0,1,0]], [[0,0,-1],[-1,0,0],[0,1,0]]
];
function project(face, d){
  const [normal, u, v] = faces[face], w = P.dot(normal, d);
  return [P.dot(u, d)/w, P.dot(v, d)/w];
}
const stars = [];
for(const corner of corners) for(const [face, [normal, u, v]] of faces.entries()){
  if(P.dot(normal, corner) < 0) continue;
  const [s, t] = project(face, corner);
  const su = s > 0 ? 49151 : 16384, sv = t > 0 ? 42598 : 22937;
  for(let j = 0; j < 3; j++) for(let i = 0; i < 3; i++){
    const x = s > 0 ? n-1-i : i, y = t > 0 ? n-1-j : j;
    const a = 2*(x + su/65535)/n - 1, b = 2*(y + sv/65535)/n - 1;
    const direction = P.norm(P.add(P.add(normal, u, a), v, b));
    stars.push({face, x, y, subcell: (su | sv<<16) >>> 0, direction});
  }
}

function reference(corner, x, y){
  const ray = (i, j) => P.norm(P.add(corner, [i+0.5-tile/2, j+0.5-tile/2, 0], step));
  const dir = ray(x, y), left = x & ~1, top = y & ~1;
  const dx = P.add(ray(left+1, y), ray(left, y), -1);
  const dy = P.add(ray(x, top+1), ray(x, top), -1);
  const face = faces.findIndex(([normal]) => P.dot(normal, dir) === Math.max(...dir.map(Math.abs)));
  const uv = project(face, dir), px = project(face, P.add(dir, dx, 1)), py = project(face, P.add(dir, dy, 1));
  const jx = px.map((v, i) => v-uv[i]), jy = py.map((v, i) => v-uv[i]);
  const ext = 2.2*(n/2)*Math.max(...jx.map((v, i) => Math.abs(v)+Math.abs(jy[i])));
  const fade = Math.max(0, Math.min(1, (ext-1.5)/(2.5-1.5)));
  const keep = 1-fade*fade*(3-2*fade);
  const omega = Math.max(Math.hypot(...P.cross(dx, dy)), (2/(focal*tile))**2/100);
  const k2 = 0.5/0.55**2, det = jx[0]*jy[1]-jx[1]*jy[0];
  const sum = [0,0,0];
  for(const star of stars){
    if(P.dot(faces[face][0], star.direction) <= 0) continue;
    const [u,v] = project(face, star.direction).map((value, i) => value-uv[i]);
    const a = (jy[1]*u-jy[0]*v)/det, b = (jx[0]*v-jx[1]*u)/det;
    const r2 = a*a+b*b;
    if(r2 <= 2.2**2) sum[star.face>>1] += Math.exp(-k2*r2);
  }
  return sum.map(v => v*keep*k2/Math.PI*3.7649e-5/omega);
}

(async () => {
  const options = F.options('stats'), run = await H.start(options);
  try {
    const page = await run.browser.newPage();
    await page.goto(run.url + '/diagnostic');
    const src = H.source(options, 'shaders/wgsl/scene.wgsl');
    const builder = H.source(options, 'index.html').match(/^function buildStarAtlas\([\s\S]*?^}/m);
    if(builder) await page.addScriptTag({content: builder[0]});
    const {rgb, adapter} = await page.evaluate(async ({src, stars, n, tile, step, focal, faces}) => {
      const adapter = await navigator.gpu.requestAdapter();
      const device = await adapter.requestDevice();
      try {
        const sky = src.includes('fn skyQuadStars(footprintScale:') ? 'skyQuadStars(1.0)' : 'skyQuadStars()';
        const resolvesFullSky = src.includes('fn fullSky(');
        const code = src + `
@vertex fn cornerVs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(array<vec2f, 3>(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3))[i], 0, 1);
}
@fragment fn cornerFs(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let k = u32(p.x)/${tile}u;
  let corner = select(vec3f(1.0), vec3f(-1.0), (vec3u(k)&vec3u(1,2,4)) != vec3u(0));
  let local = p.xy - vec2f(f32(k)*${tile}.0, 0) - ${tile/2}.0;
  gSkyDir = normalize(corner + vec3f(local*${step}, 0));
  gSkyW = 1.0;
  return vec4f(${sky}, 1);
}`;
        const module = device.createShaderModule({code});
        const info = await module.getCompilationInfo();
        const errors = info.messages.filter(m => m.type === 'error');
        if(errors.length) throw new Error(errors.map(m => m.message).join('\n'));
        const pipe = await device.createRenderPipelineAsync({layout: 'auto',
          vertex: {module, entryPoint: 'cornerVs'},
          fragment: {module, entryPoint: 'cornerFs', targets: [{format: 'rgba32float'}]}});
        const cells = new Uint32Array(6*n*n*4);
        for(const {face,x,y,subcell} of stars){
          const channel = face >> 1;
          cells.set([channel === 0 ? 0x3c00 : channel === 1 ? 0x3c000000 : 0,
            channel === 2 ? 0x3c00 : 0, subcell, 0], ((face*n+y)*n+x)*4);
        }
        // Historical baselines bind the source grid directly.
        const atlas = typeof buildStarAtlas === 'function' ? buildStarAtlas({n,data:cells}, faces) : {data:cells,layers:6};
        const grid = device.createTexture({size: [n,n,atlas.layers], format: 'rgba32uint',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST});
        device.queue.writeTexture({texture:grid}, atlas.data, {bytesPerRow:n*16,rowsPerImage:n}, [n,n,atlas.layers]);
        const black = device.createTexture({size: [1,1,6], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING});
        const u = new Float32Array(44), width = 8*tile, stride = width*16;
        u[1] = tile; u[7] = focal; u[32] = 1; u[33] = 1; u[35] = (2/(focal*tile))**2/100;
        const uniform = device.createBuffer({size: u.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
        device.queue.writeBuffer(uniform, 0, u);
        const bind = device.createBindGroup({layout: pipe.getBindGroupLayout(0), entries: [
          {binding: 0, resource: {buffer: uniform}},
          ...(resolvesFullSky ? [{binding: 1, resource: black.createView({dimension: 'cube'})}] : []),
          {binding: 2, resource: device.createSampler()},
          {binding: 6, resource: black.createView({dimension: 'cube'})},
          {binding: 7, resource: grid.createView({dimension: '2d-array'})}
        ]});
        const target = device.createTexture({size: [width,tile], format: 'rgba32float',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC});
        const read = device.createBuffer({size: stride*tile, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST});
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({colorAttachments: [{view: target.createView(), loadOp: 'clear', storeOp: 'store'}]});
        pass.setPipeline(pipe); pass.setBindGroup(0, bind); pass.draw(3); pass.end();
        encoder.copyTextureToBuffer({texture: target}, {buffer: read, bytesPerRow: stride}, [width,tile,1]);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        return {rgb: Array.from(new Float32Array(read.getMappedRange())), adapter: adapter.info.vendor};
      } finally { device.destroy(); }
    }, {src, stars: stars.map(({direction, ...cell}) => cell), n, tile, step, focal, faces});
    let maxError = 0, threeFaces = 0;
    for(const [k, corner] of corners.entries()){
      let allFacesAtCorner = 0;
      for(let y = 0; y < tile; y++) for(let x = 0; x < tile; x++){
        const expected = reference(corner, x, y), offset = ((y*8+k)*tile+x)*4;
        if(expected.every(v => v > 0)) allFacesAtCorner++;
        expected.forEach((v, c) => {
          const error = Math.abs(rgb[offset+c]-v)/Math.max(1,v);
          maxError = Math.max(maxError, error);
          assert(error < 0.002, `corner ${corner} pixel (${x},${y}) channel ${c}: GPU ${rgb[offset+c]}, expected ${v}`);
        });
      }
      assert(allFacesAtCorner > 0, 'fixture exercises stars from all three faces at corner ' + corner);
      threeFaces += allFacesAtCorner;
    }
    console.log(JSON.stringify({fixture: 'point-star cube corners', adapter, corners: corners.length,
      pixels: corners.length*tile*tile, threeFaces, maxError}));
  } finally { await run.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
