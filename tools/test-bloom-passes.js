#!/usr/bin/env node
'use strict';
// Exercise the real renderer scheduling/bindings without a browser. These mocks
// do not compile WGSL or prove pixel fidelity; test:bloom covers that separately.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const shaders = require('./shaders.json');
const taps = Object.fromEntries(shaders.map(s=>[s.name,(fs.readFileSync(path.join(__dirname,'..',s.file),'utf8').match(/\btextureSample\(/g)||[]).length]));
function environment({maxTextureDimension2D = 8192, isFallbackAdapter = false, maxColorAttachmentBytesPerSample = 32,
  schwarzschildReady} = {}){
  const live = new Set(), calls = [], pipelines = [];
  function resource(w=0,h=0){
    const r = {width:w,height:h,destroy(){live.delete(r);},createView(){return {texture:r};}};
    live.add(r);return r;
  }
  const queue = {
    writeTexture({texture}, data, {bytesPerRow}){
      texture.upload = {data, bytesPerRow};
    },writeBuffer:(buffer,_offset,data)=>{buffer.data=Array.from(data);},
    submit:encoders=>{for(const enc of encoders)for(const c of enc.calls){
      if(!c.pipeline)continue; // Initial clear of the black texture.
      const entries = c.bind.entries, at=n=>entries.find(e=>e.binding === n)?.resource;
      const uniform=at(2)?.buffer;
      if(c.pipeline.label === 'scene' || c.pipeline.label?.startsWith('scene ')){
        assert.equal(c.bind.layout,c.pipeline.getBindGroupLayout(0),'bind group matches the scene pipeline layout');
      }
      calls.push({name:c.pipeline.name,label:c.pipeline.label,target:c.target,reads:entries.filter(e=>e.resource.texture).map(e=>e.resource.texture),
        offset:uniform?.data,buffer:uniform,ana:at(3)?.texture});
    }}
  };
  const device = {
    limits:{maxTextureDimension2D},
    queue,lost:new Promise(()=>{}),addEventListener(){},pushErrorScope(){},popErrorScope:async()=>null,
    createShaderModule:x=>x, async createRenderPipelineAsync(d){
      pipelines.push(d);
      if(d.fragment.constants?.schwarzschildOnly) await schwarzschildReady;
      const layouts = d.layout === 'auto' ? [{}, {}] : d.layout.bindGroupLayouts;
      return {name:d.fragment.module.code,label:d.label,getBindGroupLayout:i=>layouts[i]};
    },
    createBindGroupLayout:d=>d,createPipelineLayout:d=>d,
    createComputePipelineAsync:async()=>({getBindGroupLayout:()=>({})}),
    createSampler:()=>({}),createTexture:d=>{
      assert(d.size.every(n=>Number.isInteger(n) && n >= 1),'every GPU texture is nonempty');
      return Object.assign(resource(...d.size), {format:d.format});
    },createBuffer:()=>resource(),
    createBindGroup:d=>d,
    createCommandEncoder:()=>{
      const enc={calls:[],finish:()=>enc,
        beginComputePass:()=>({setPipeline(){},setBindGroup(){},dispatchWorkgroups(){},end(){}}),
        beginRenderPass:d=>{
        const c={target:d.colorAttachments[0].view.texture};enc.calls.push(c);
        return {setViewport(x,y,w,h){
          assert(x>=0 && y>=0 && w>0 && h>0 && x+w<=c.target.width && y+h<=c.target.height, 'viewport fits its texture');
        },setPipeline:p=>{c.pipeline=p;},setBindGroup:(_i,b)=>{c.bind=b;},draw(){},end(){}};
      }};
      return enc;
    },destroy(){}
  };
  const context = {configure(){},unconfigure(){},getCurrentTexture:()=>({createView:()=>({})})};
  const canvas = {width:640,height:360,getContext:kind=>{assert.equal(kind,'webgpu');return context;}};
  const globals = {
    console,Float32Array,Uint8Array,devicePixelRatio:1,_dprCap:1,_q:1,settings:{quality:'high'},RENDER_VER:'test',isSoftwareGPU:false,
    navigator:{gpu:{requestAdapter:async()=>({
      limits:{maxColorAttachmentBytesPerSample},info:{isFallbackAdapter},requestDevice:async()=>device
    }),getPreferredCanvasFormat:()=> 'rgba8unorm'}},
    GPUShaderStage:{FRAGMENT:2},GPUTextureUsage:{STORAGE_BINDING:8,TEXTURE_BINDING:1,COPY_DST:2,RENDER_ATTACHMENT:4},GPUBufferUsage:{UNIFORM:1,COPY_DST:2},
    hdrMode:()=>0,hdrOn:()=>false,resetAccum(){},failRendering:msg=>{throw new Error(msg);},
    diskSpinConstants:require('./scene-uniforms'), toHalf:()=>0
  };
  for(const shader of shaders)globals[shader.name]=shader.name;
  const start=html.indexOf('const BLOOM_RADII ='),end=html.indexOf('/* ---------------- UI + main',start);
  assert(start >= 0 && end > start);
  vm.runInNewContext(html.slice(start,end),globals);
  return {globals,canvas,calls,live,pipelines,device};
}
function state(extra={}){
  return {camPos:[0,0,17.5],camRot:[1,0,0,0,1,0,0,0,1],beta:[0,0,0],steps:130,diskTime:2,t:2,
    focal:1,skyGain:1,bloom:.28,bloomOn:true,ana:false,sampleCount:1,historyWeight:0,expo:.0625,jx:0,jy:0,...extra};
}
(async()=>{
  {
    const {globals,device,live} = environment();
    const assets = globals.createSceneAssets(device, 'rgba16float');
    const placeholders = [assets.deflTex, assets.apsisTex, assets.invTexGpu];
    const formats = ['rg32float', 'r32float', 'rg32float'];
    assert.deepEqual(placeholders.map(t => t.format), formats);
    const table = {width:3, height:2, data:Float32Array.from({length:24}, (_,i) => i+0.25)};
    assets.setTables({defl:table, apsis:table, inv:table});
    const tables = [assets.deflTex, assets.apsisTex, assets.invTexGpu];
    assert.deepEqual(tables.map(t => t.format), formats);
    for(const [i, tex] of tables.entries()){
      const channels = i === 1 ? 1 : 2;
      assert.equal(tex.upload.bytesPerRow, table.width*channels*4);
      assert.deepEqual(Array.from(tex.upload.data), Array.from(table.data.filter((_, n) => n%4 < channels)));
    }
    assert(placeholders.every(t => !live.has(t)));
    assets.destroy(); assert.equal(live.size, 0);
    console.log('ok    WebGPU tables: compact formats preserve channels and tight row strides');
  }
  for(const capabilities of [{maxTextureDimension2D:2048}, {isFallbackAdapter:true}]){
    const e=environment(capabilities), renderer=await e.globals.createGPURenderer(e.canvas);
    assert.equal(renderer.defaultSkyRes,1024);
    renderer.destroy();
  }
  {
    let finishCompilation;
    const schwarzschildReady = new Promise(resolve => { finishCompilation = resolve; });
    const e = environment({schwarzschildReady}), renderer = await e.globals.createGPURenderer(e.canvas);
    renderer.resize(640, 360);
    const draw = extra => {
      e.calls.length = 0;
      renderer.draw(state({bloomOn:false, ...extra}));
      return e.calls[0].label;
    };
    const labelled = label => e.pipelines.filter(p => p.label === label);
    const specializations = () => labelled('scene Schwarzschild');
    assert.equal(draw({kerr:true}), 'scene');
    assert.equal(draw({compare:true}), 'scene');
    assert.equal(specializations().length, 0, 'compile only when Schwarzschild is drawn');
    assert.equal(draw(), 'scene', 'use the general pipeline while compiling');
    assert.equal(draw(), 'scene');
    assert.equal(specializations().length, 1, 'compile the specialization once');
    finishCompilation();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(draw(), 'scene Schwarzschild');
    assert.equal(draw({kerr:true}), 'scene');
    assert.equal(draw({compare:true}), 'scene');
    assert.equal(draw({stars:true}), 'scene Schwarzschild');
    const cinema = {kerr:true, style:'cinema', lensing:true};
    assert.equal(draw(cinema), 'scene');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(draw(cinema), 'scene Kerr Cinema');
    for(const flags of [{jets:true}, {probe:true}, {bundles:true}, {style:'physics'}, {lensing:false}]){
      assert.equal(draw({...cinema, ...flags}), 'scene');
    }
    assert.equal(draw({...cinema, stars:true, doppler:true}), 'scene Kerr Cinema');
    draw({...cinema, compare:true});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(draw({...cinema, compare:true}), 'scene pair');
    for(const flags of [{jets:true}, {probe:true}, {style:'physics'}]) assert.equal(draw({...cinema, compare:true, ...flags}), 'scene');
    // Cinema has gas without spin too: Kerr's pipelines draw it.
    const still = {...cinema, kerr:false};
    assert.equal(draw(still), 'scene Kerr Cinema');
    for(const flags of [{probe:true}, {lensing:false}]) assert.equal(draw({...still, ...flags}), 'scene');
    assert.equal(draw({...still, style:'physics'}), 'scene Schwarzschild');
    for(const label of ['scene Kerr Cinema', 'ring Kerr Cinema', 'ring over']) assert.equal(labelled(label).length, 1, label + ' compiles once');
    renderer.destroy();
    console.log('ok    WebGPU Schwarzschild: lazy specialization, matching layouts and metric switching');
  }
  {
    const cinema = {kerr:true, style:'cinema', lensing:true}, general = {kerr:true, style:'physics', lensing:true};
    const e = environment(), renderer = await e.globals.createGPURenderer(e.canvas, cinema);
    const scenes = () => e.pipelines.map(p => p.label).filter(l => l?.startsWith('scene'));
    assert.deepEqual(scenes(), ['scene Kerr Cinema'], 'only the first view compiles at startup');
    renderer.resize(640, 360);
    await renderer.compileScene(cinema);
    assert(renderer.sceneReady(cinema));
    assert(!renderer.sceneReady(general), 'the others say they are not there');
    await renderer.warmUp();
    assert.deepEqual(scenes(), ['scene Kerr Cinema', 'scene', 'scene Kerr eruption', 'scene planet', 'scene ice', 'scene Sun', 'scene Sun atmosphere']);
    for(const s of [general, {sun:true}, {...cinema, planet:true, probe:true}, {...cinema, planet:true, ice:true, probe:true}]) assert(renderer.sceneReady(s));
    renderer.destroy();
    console.log('ok    WebGPU startup: the first view compiles alone, the others after it');
  }
  {
    const e=environment({maxColorAttachmentBytesPerSample:64});
    const renderer=await e.globals.createGPURenderer(e.canvas);
    await new Promise(resolve => setImmediate(resolve));
    assert(renderer.cacheInfo().ready);
    const draw = extra => renderer.draw(state({bloomOn:false, motionScale:.6, frameDelta:16, ...extra}));
    const bytes = () => renderer.cacheInfo().bytes;
    renderer.resize(1024,768);
    const sceneConstants = [];
    const write = e.device.queue.writeBuffer;
    e.device.queue.writeBuffer = (buffer, offset, data) => {
      if(data.length === 44) sceneConstants.push(Array.from(data.slice(40)));
      write(buffer, offset, data);
    };
    for(const [spin, useCache] of [[0, false], [.6, false], [.998, true], [0, true]]){
      const writes = sceneConstants.length;
      draw({kerr:true, spin, useCache});
      assert.equal(sceneConstants.length, writes+1);
      const [radius, ...roots] = sceneConstants.at(-1);
      const a = Math.min(.998, Math.fround(spin));
      assert.equal(radius, Math.fround(require('./disk-profile').iscoR(a)));
      assert(roots[0] > roots[1] && roots[1] > roots[2]);
      for(const x of roots) assert(Math.abs(x*x*x - 3*x + 2*a) < 1e-6);
    }
    draw({useCache:true});
    assert.equal(bytes(), 48*1024*1024, 'full cache at the budget');
    renderer.resize(1024,769);
    draw({useCache:true});
    assert.equal(bytes(), 1024*769*48, 'compact cache above the full-cache budget');
    renderer.resize(640,360);
    draw({useCache:true,quality:'low'});
    assert.equal(bytes(), 640*360*48, 'compact cache in low quality');
    draw({useCache:true,quality:'low',kerr:true});
    assert.equal(bytes(), 640*360*64, 'Kerr uses the full cache');
    draw({useCache:true,quality:'low',compare:true});
    assert.equal(bytes(), 640*360*64, 'comparison includes Kerr and uses the full cache');
    draw({moving:true,frameNow:0});
    draw({moving:true,frameNow:9999});
    assert.equal(bytes(), 640*360*64, 'short movement retains the cache');
    draw({moving:false,frameNow:9999});
    draw({moving:true,frameNow:10000});
    draw({moving:true,frameNow:19999});
    assert.equal(bytes(), 640*360*64, 'stationary frame resets the movement timer');
    draw({moving:true,frameNow:20000});
    assert.equal(bytes(), 0, 'release after ten seconds of continuous movement');
    assert.equal(renderer.cacheInfo().valid, false);
    const builds = renderer.cacheInfo().builds;
    draw({useCache:true,quality:'low',frameNow:20016});
    assert.equal(bytes(), 640*360*48);
    assert.equal(renderer.cacheInfo().builds, builds+1, 'rest rebuilds the released cache');
    renderer.destroy();
    assert.equal(e.live.size, 0);
    console.log('ok    WebGPU F6: cache budget, compact selection, motion retirement and rebuild');
  }
  {
    const e=environment(), renderer=await e.globals.createGPURenderer(e.canvas);
    assert.equal(renderer.defaultSkyRes,2048);
    const draw=s=>{e.calls.length=0;renderer.draw(s);return [...e.calls];};
    let resources;
    for(const [width,height] of [[640,360],[360,640],[1,1],[0,0],[0,1],[1,0]]){
      renderer.resize(width,height);
      assert.equal(e.canvas.width,Math.max(1,width));
      assert.equal(e.canvas.height,Math.max(1,height));
      if(resources !== undefined)assert.equal(e.live.size,resources,'stable resource count on resize');
      resources=e.live.size;
      for(const ana of [false,true]){
        const calls=draw(state({ana})), post=calls.filter(c=>/BRIGHT|BLOOM_|BLUR/.test(c.name));
        assert.equal(post.length,ana ? 11 : 7,'WebGPU bloom pass count');
        assert.equal(post.filter(c=>c.name.endsWith('BLOOM_DOWN')).length,3);
        assert.equal(post.filter(c=>c.name.endsWith('BLOOM_UP')).length,3);
        assert.equal(post.filter(c=>c.name.endsWith('BLUR')).length,ana ? 4 : 0);
        const [sw,sh]=renderer.sceneSize;
        const [H,Q,E,S]=[1,2,3,4].map(i=>Math.max(1,sw>>i)*Math.max(1,sh>>i));
        const samples=post.reduce((n,c)=>n+taps[c.name]*c.target.width*c.target.height,0);
        assert.equal(samples,22*H+14*Q+14*E+5*S+(ana ? 20*Q : 0),'logical texture reads per frame');
        for(const c of post){
          assert(c.target.width >= 1 && c.target.height >= 1,'nonempty target');
          assert(!c.reads.includes(c.target),'no texture attachment feedback');
          if(c.name.includes('BLOOM_'))assert(Math.abs(c.offset[0]*e.canvas.width-c.offset[1]*e.canvas.height) < 1e-5,'height-normalized isotropic radius');
        }
        const final=calls.at(-1), bloom=post.findLast(c=>c.name.endsWith('BLOOM_UP')).target;
        assert.equal(final.name,'WGSL_FINAL');
        assert.equal(final.reads[4],bloom,'ghosts use the filtered half-resolution bloom');
        if(ana)assert.equal(final.ana,post.at(-1).target,'anamorphic source bound');
        else assert.equal(final.ana.width*final.ana.height,1,'black fallback bound');
        assert.equal(new Set(post.filter(c=>c.name.includes('BLOOM_')).map(c=>c.buffer)).size,6,'independent uniforms per encoded filter pass');
        assert.equal(draw(state({ana,reuseScene:true})).length,1,'converged frame reuses post-processing');
      }
      // Reactivating/disabling ana while frozen must not reuse an absent/stale
      // streak texture. Also exercise all three cached final bind groups.
      assert.equal(draw(state({ana:false,reuseScene:true})).filter(c=>c.name.endsWith('BLUR')).length,0);
      assert.equal(draw(state({ana:true,reuseScene:true})).filter(c=>c.name.endsWith('BLUR')).length,4);
      const off=draw(state({bloomOn:false,reuseScene:true}));
      assert.equal(off.length,2,'bloom disabled skips all filter passes');
      for(const t of off.at(-1).reads.slice(1))assert.equal(t.width*t.height,1,'black bloom inputs');
    }
    for(const [width,height] of [[640,360],[0,0]]){
      renderer.resize(width,height);
      const [sw,sh]=renderer.sceneSize;
      const moving=draw(state({moving:true,motionScale:.6,bloomOn:false}));
      const reduced = sw > 1 || sh > 1;
      assert.deepEqual(moving.map(p=>p.name), reduced ?
        ['WGSL_SCENE','WGSL_UPSCALE','WGSL_FINAL'] : ['WGSL_SCENE','WGSL_FINAL']);
      assert.equal(moving[0].target.width,Math.max(1,Math.round(sw*.6)));
      assert.equal(moving[0].target.height,Math.max(1,Math.round(sh*.6)));
      const seed = moving.at(-2).target;
      if(reduced) assert.equal(moving[1].reads[0],moving[0].target,'upscale reads traced motion');
      assert.equal(moving.at(-1).reads[0],seed,'final reads the history seed directly');
      assert.equal(draw(state({reuseScene:true,bloomOn:false}))[0].reads[0],seed,'held source is the history seed');

      const resting = draw(state({frameDelta:16,bloomOn:false,sampleCount:reduced ? 1 : 2,
        historyWeight:reduced ? 0 : .5}));
      assert.deepEqual(resting.map(p=>p.name),['WGSL_SCENE','WGSL_ACCUM','WGSL_FINAL']);
      assert.equal(resting[1].reads[0],seed,'history reads the previous full-resolution image');
      assert.equal(resting[1].reads[1],resting[0].target,'history reads the current scene');
      assert(!resting[1].reads.includes(resting[1].target),'history writes to the other ping-pong target');
      const next = draw(state({frameDelta:16,bloomOn:false,sampleCount:3,historyWeight:.5}));
      assert.equal(next[1].reads[0],resting[1].target,'history reads the last blended result');
      assert.equal(next[1].target,seed,'history alternates back to the seed target');

    }
    for(const [width,height] of [[NaN, NaN], [-10, 0], [undefined, 100]]){
      renderer.resize(width, height);
      assert.equal(Number.isInteger(e.canvas.width) && e.canvas.width >= 1, true, 'non-finite resize produces valid width');
      assert.equal(Number.isInteger(e.canvas.height) && e.canvas.height >= 1, true, 'non-finite resize produces valid height');
    }
    renderer.destroy();assert.equal(e.live.size,0,'all textures and buffers released');
    renderer.resize(640, 360);
    assert.equal(e.live.size, 0, 'resize after destroy allocates no GPU resources');
    console.log('ok    WebGPU F5: pass counts, radii, bindings, frozen toggles, tiny/empty viewports, resize and disposal');
  }
  {
    const e = environment({maxTextureDimension2D: 2048});
    e.globals.devicePixelRatio = 2; e.globals._dprCap = 2; e.globals._q = 1;
    const renderer = await e.globals.createGPURenderer(e.canvas);
    renderer.resize(2560, 1440);
    assert.equal(e.canvas.width, 2048, 'oversized viewport clamps to maxTextureDimension2D');
    assert.equal(e.canvas.height, 1152, 'oversized viewport clamp preserves aspect ratio');
    assert.equal(e.globals.isSoftwareAdapter({isFallbackAdapter: true}), true);
    assert.equal(e.globals.isSoftwareAdapter({description: 'llvmpipe (LLVM 17)'}), true);
    assert.equal(e.globals.isSoftwareAdapter({description: 'Google SwiftShader'}), true);
    assert.equal(e.globals.isSoftwareAdapter({vendor: 'apple', description: 'Apple M4'}), false);
    assert.equal(e.globals.isLowPowerAdapter({vendor: 'intel', description: 'Intel(R) UHD Graphics 620'}), true);
    assert.equal(e.globals.isLowPowerAdapter({vendor: 'intel', description: 'Intel(R) Arc(TM) A770'}), false);
    assert.equal(e.globals.isLowPowerAdapter({vendor: 'apple', description: 'Apple M4'}), false);
    renderer.destroy();
    assert.equal(e.live.size, 0, 'clamped renderer releases all resources');
    console.log('ok    WebGPU resize bounds, post-destroy guard and adapter classification');
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
