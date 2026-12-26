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
const STARS = 9000; // over the whole sphere, the cluster's first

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
  const screen = (vertex, fragment, texFormat, blend, topology='triangle-list') => device.createRenderPipelineAsync({
    layout:'auto',vertex:{module,entryPoint:vertex},primitive:{topology},
    fragment:{module,entryPoint:fragment,targets:[{format:texFormat,blend}]},
  });
  const add = {srcFactor:'one',dstFactor:'one'};
  const [grind, seed, erode, sculpt, illuminate, flight, stars, develop] = await Promise.all([
    ...['grind','seed','erode','sculpt','illuminate'].map(compute),
    screen('vertex','flight','rgba16float'),
    screen('starVertex','starLight','rgba16float',{color:add,alpha:add},'triangle-strip'),
    screen('vertex','develop',format),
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
  const seen = [[1,volume.createView()],[2,sampler],[3,{buffer:view}],...noise];
  const scene = group(flight,seen), sky = group(stars,seen);
  const light = device.createTexture({size:[1280,720],format:'rgba16float',
    usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});
  const film = group(develop,[[8,light.createView()]]);
  function draw(target, time, detail, timestampWrites, lit=1) {
    queue.writeBuffer(view,0,new Float32Array([...cameraAt(time,detail),lit,0,0,0]));
    const cmd = device.createCommandEncoder();
    const {querySet, beginningOfPassWriteIndex:from, endOfPassWriteIndex:to} = timestampWrites || {};
    const pass = (view, writes) => cmd.beginRenderPass({
      colorAttachments:[{view,loadOp:'clear',storeOp:'store'}],timestampWrites:querySet && {querySet,...writes},
    });
    const matter = pass(light.createView(),{beginningOfPassWriteIndex:from});
    matter.setPipeline(flight);
    matter.setBindGroup(0,scene);
    matter.draw(3);
    matter.setPipeline(stars);
    matter.setBindGroup(0,sky);
    matter.draw(4,STARS);
    matter.end();
    const print = pass(target.createView(),{endOfPassWriteIndex:to});
    print.setPipeline(develop);
    print.setBindGroup(0,film);
    print.draw(3);
    print.end();
    queue.submit([cmd.finish()]);
  }
  return {device,format,draw,group,seen,view,info:[adapter.info.vendor,adapter.info.architecture,adapter.info.description].join(' ').trim(),
    close(){ volume.destroy(); light.destroy(); grain.destroy(); view.destroy(); device.destroy(); }};
}
