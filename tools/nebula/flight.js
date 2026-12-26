'use strict';
// Time, eye, aim and tangent of half the vertical field of view.
const keys = [
  [0,   0,.08,2.29,      0,.013,0,         .394],
  [5,   1.53,.20,1.52,   0,.056,0,         .406],
  [10,  1.86,.24,0,      0,.1,0,           .433],
  [15,  .87,.29,-.16,   -.13,.25,-.11,    .51],
  [20,  .228,.304,-.14, -.29,.38,-.11,    .6],
  [23,  -.033,.287,-.12,-.40,.44,-.13,     .64],
  [26,  -.16,.286,-.128,-.20,.487,.27,    .65],
  [28,  -.202,.132,.029, .061,.461,.212,   .67],
  [30,  -.23,-.074,.243, -.015,.35,.094,   .69],
];

function cameraAt(time, detail) {
  const end = keys.findIndex(k => k[0] >= time);
  const i = end < 0 ? keys.length-2 : Math.max(0, end-1);
  const a = keys[Math.max(0,i-1)], b = keys[i], c = keys[i+1], d = keys[Math.min(i+2,keys.length-1)];
  const dt = c[0]-b[0], t = Math.min(1,Math.max(0,(time-b[0])/dt));
  const values = b.map((v,j) => {
    const m = dt*(c[j]-a[j])/(c[0]-a[0]);
    const n = dt*(d[j]-v)/(d[0]-b[0]);
    return v + (c[j]-v)*t*t*(3-2*t) + t*(1-t)*((1-t)*m-t*n);
  });
  values.splice(0,1);
  values.splice(3,0,Number(detail));
  return new Float32Array(values);
}

const AGES = 12; // rounds of evaporation

async function prepareNebula(size, timing=false) {
  const adapter = await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});
  if (!adapter) throw new Error('WebGPU indisponible');
  if (timing && (adapter.info.isFallbackAdapter || !adapter.features.has('timestamp-query'))) {
    throw new Error('Mesures impossibles sans GPU matériel et timestamp-query');
  }
  const device = await adapter.requestDevice({requiredFeatures:timing ? ['timestamp-query'] : []});
  const queue = device.queue;
  const module = device.createShaderModule({code:volumeShader});
  const compute = entryPoint => device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}});
  const format = 'rgba8unorm';
  const [grind, seed, erode, sculpt, illuminate, flight] = await Promise.all([
    ...['grind','seed','erode','sculpt','illuminate'].map(compute),
    device.createRenderPipelineAsync({
      layout:'auto',vertex:{module,entryPoint:'vertex'},
      fragment:{module,entryPoint:'flight',targets:[{format}]},
    }),
  ]);
  const texture = (n, texFormat=format) => device.createTexture({
    dimension:'3d',size:[n,n,n],format:texFormat,
    usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING,
  });
  const grain = texture(64), temp = texture(size), volume = texture(size);
  const ages = [texture(128,'rgba16float'),texture(128,'rgba16float')];
  const sampler = device.createSampler({minFilter:'linear',magFilter:'linear'});
  const repeat = device.createSampler({minFilter:'linear',magFilter:'linear',
    addressModeU:'repeat',addressModeV:'repeat',addressModeW:'repeat'});
  const view = device.createBuffer({size:48,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const group = (pipeline, bindings) => device.createBindGroup({
    layout:pipeline.getBindGroupLayout(0), entries:bindings.map(([binding,resource])=>({binding,resource})),
  });
  const run = (pipeline, n, bindings) => {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,group(pipeline,bindings));
    pass.dispatchWorkgroups(n/4,n/4,n/4);
    pass.end();
    queue.submit([encoder.finish()]);
  };
  const noise = [[4,grain.createView()],[5,repeat]];
  run(grind,64,[[0,grain.createView()]]);
  run(seed,128,[...noise,[7,ages[0].createView()]]);
  for (let i=0; i<AGES; i++) {
    run(erode,128,[[2,sampler],[6,ages[i%2].createView()],[7,ages[1-i%2].createView()]]);
  }
  run(sculpt,size,[...noise,[0,temp.createView()],[2,sampler],[6,ages[AGES%2].createView()]]);
  run(illuminate,size,[[0,volume.createView()],[1,temp.createView()],[2,sampler]]);
  await queue.onSubmittedWorkDone();
  for (const t of [temp,...ages]) t.destroy();
  const scene = group(flight,[[1,volume.createView()],[2,sampler],[3,{buffer:view}],...noise]);
  function draw(target, time, detail, timestampWrites, lit=1) {
    queue.writeBuffer(view,0,new Float32Array([...cameraAt(time,detail),lit,0,0,0]));
    const cmd = device.createCommandEncoder();
    const pass = cmd.beginRenderPass({
      colorAttachments:[{view:target.createView(),loadOp:'clear',storeOp:'store'}],timestampWrites,
    });
    pass.setPipeline(flight);
    pass.setBindGroup(0,scene);
    pass.draw(3);
    pass.end();
    queue.submit([cmd.finish()]);
  }
  return {device,format,draw,info:[adapter.info.vendor,adapter.info.architecture,adapter.info.description].join(' ').trim(),
    close(){ volume.destroy(); grain.destroy(); view.destroy(); device.destroy(); }};
}
