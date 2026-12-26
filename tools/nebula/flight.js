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
  const [sculpt, illuminate, flight] = await Promise.all([
    compute('sculpt'),compute('illuminate'),
    device.createRenderPipelineAsync({
      layout:'auto',vertex:{module,entryPoint:'vertex'},
      fragment:{module,entryPoint:'flight',targets:[{format}]},
    }),
  ]);
  const texture = () => device.createTexture({
    dimension:'3d',size:[size,size,size],format,
    usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING,
  });
  const temp = texture(), volume = texture();
  const sampler = device.createSampler({minFilter:'linear',magFilter:'linear'});
  const view = device.createBuffer({size:32,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const group = (pipeline, bindings) => device.createBindGroup({
    layout:pipeline.getBindGroupLayout(0), entries:bindings.map(([binding,resource])=>({binding,resource})),
  });
  const encoder = device.createCommandEncoder();
  for (const [pipeline,bindings] of [
    [sculpt,[[0,temp.createView()]]],
    [illuminate,[[0,volume.createView()],[1,temp.createView()],[2,sampler]]],
  ]) {
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,group(pipeline,bindings));
    pass.dispatchWorkgroups(size/4,size/4,size/4);
    pass.end();
  }
  queue.submit([encoder.finish()]);
  await queue.onSubmittedWorkDone();
  temp.destroy();
  const scene = group(flight,[[1,volume.createView()],[2,sampler],[3,{buffer:view}]]);
  function draw(target, time, detail, timestampWrites) {
    queue.writeBuffer(view,0,cameraAt(time,detail));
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
    close(){ volume.destroy(); view.destroy(); device.destroy(); }};
}
