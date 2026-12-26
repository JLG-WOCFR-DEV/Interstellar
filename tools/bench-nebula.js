#!/usr/bin/env node
'use strict';
// NEB0 to NEB3: replay the same 30 s at 60 fps without waiting for the compositor.
// Use --quick for shader/pose checks. All measurements use 1280 x 720.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawn } = require('node:child_process');

const quick = process.argv.includes('--quick');
const out = path.resolve(__dirname,'../artifacts/nebula');
const url = pathToFileURL(path.resolve(__dirname,'nebula/index.html')).href;
const frames = quick ? 60 : 1800;
const percentile = (a,p) => a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*p)-1];

// Whole-board samples are approximate and include other applications.
function memoryMonitor() {
  const values = [];
  const monitor = spawn('nvidia-smi',['--id=0','--query-gpu=memory.used','--format=csv,noheader,nounits','-lms','50']);
  monitor.on('error',()=>{});
  monitor.stdout.setEncoding('utf8');
  monitor.stdout.on('data',data=>{
    for(const n of data.trim().split(/\s+/)) if(Number(n)>0) values.push(Number(n));
  });
  return {values,stop:()=>monitor.kill()};
}

async function start({size,detail}) {
  const start = performance.now();
  const scene = await prepareNebula(size,true);
  const {device,format,draw} = scene;
  const {queue} = device;
  const texture = device.createTexture({size:[1280,720],format,
    usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC});
  draw(texture,0,detail);
  await queue.onSubmittedWorkDone();
  const coldMs = performance.now()-start;
  const count = 60;
  const querySet = device.createQuerySet({type:'timestamp',count});
  const resolve = device.createBuffer({size:count*8,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
  const read = device.createBuffer({size:count*8,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const poses = device.createBuffer({size:1280*720*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  window.runFlight = async frames => {
    const ms = [];
    for(let i=0;i<frames;i+=count/2) {
      for(let j=0;j<count;j+=2) {
        draw(texture,(i+j/2)*30/frames,detail,{querySet,beginningOfPassWriteIndex:j,endOfPassWriteIndex:j+1});
      }
      const cmd = device.createCommandEncoder();
      cmd.resolveQuerySet(querySet,0,count,resolve,0);
      cmd.copyBufferToBuffer(resolve,0,read,0,count*8);
      queue.submit([cmd.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const timestamps = new BigUint64Array(read.getMappedRange());
      for(let j=0;j<count;j+=2) ms.push(Number(timestamps[j+1]-timestamps[j])/1e6);
      read.unmap();
    }
    return ms;
  };
  const pixelsAt = async (time,lit) => {
    draw(texture,time,detail,undefined,lit);
    const cmd = device.createCommandEncoder();
    cmd.copyTextureToBuffer({texture},{buffer:poses,bytesPerRow:5120},[1280,720]);
    queue.submit([cmd.finish()]);
    await poses.mapAsync(GPUMapMode.READ);
    const pixels = new Uint8ClampedArray(poses.getMappedRange().slice(0));
    poses.unmap();
    return pixels;
  };
  // Mean change between two pictures, on one pixel out of sixteen.
  const change = (a,b) => {
    let sum=0, n=0;
    for(let y=0;y<720;y+=4) for(let x=0;x<1280;x+=4) {
      const i=(y*1280+x)*4;
      sum+=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]); n+=3;
    }
    return sum/n;
  };
  // The largest change between two frames against the ones around it: a shape or
  // a detail that pops shows as a spike, the camera's own motion does not.
  window.steadiness = async () => {
    const steps=[];
    let last=await pixelsAt(0,1);
    for(let i=1;i<=450;i++) {
      const next=await pixelsAt(i/15,1);
      steps.push(change(last,next));
      last=next;
    }
    let spike=0, at=0;
    for(let i=2;i<steps.length-2;i++) {
      const around=Math.max((steps[i-2]+steps[i-1]+steps[i+1]+steps[i+2])/4,.2);
      if(steps[i]/around>spike) { spike=steps[i]/around; at=(i+1)/15; }
    }
    return {spike,at};
  };
  // Follow every star that crosses the picture for five seconds: how much of its
  // light gets through the dust, by the very function that draws it.
  window.followStars = async () => {
    const steps=75;
    const out = device.createBuffer({size:STARS*16,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
    const back = device.createBuffer({size:STARS*16,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    const module = device.createShaderModule({code:volumeShader+`
      @group(0) @binding(9) var<storage,read_write> through: array<vec4f>;
      @compute @workgroup_size(64) fn follow(@builtin(global_invocation_id) id: vec3u) {
        if (id.x>=arrayLength(&through)) { return; }
        let s = source(id.x);
        let f = frame();
        let z = dot(s.rel,f.front);
        let at = vec2f(dot(s.rel,f.right),dot(s.rel,f.up))/(z*camera.lens);
        let shown = z>0. && abs(at.x)<1.7 && abs(at.y)<.95;
        through[id.x] = vec4f(dimmed(normalize(s.rel),s.far),select(0.,1.,shown));
      }`});
    const pipeline = device.createComputePipeline({layout:'auto',compute:{module,entryPoint:'follow'}});
    const bound = scene.group(pipeline,[...scene.seen,[9,{buffer:out}]]);
    const most=new Float32Array(STARS), least=new Float32Array(STARS).fill(2);
    let bluer=0, reddened=0;
    for(let i=0;i<steps;i++) {
      queue.writeBuffer(scene.view,0,new Float32Array([...cameraAt(3+i/15,detail),1,0,0,0]));
      const cmd = device.createCommandEncoder();
      const pass = cmd.beginComputePass();
      pass.setPipeline(pipeline); pass.setBindGroup(0,bound);
      pass.dispatchWorkgroups(Math.ceil(STARS/64)); pass.end();
      cmd.copyBufferToBuffer(out,0,back,0,STARS*16);
      queue.submit([cmd.finish()]);
      await back.mapAsync(GPUMapMode.READ);
      const v = new Float32Array(back.getMappedRange());
      for(let s=0;s<STARS;s++) {
        const [r,g,b,shown] = v.subarray(s*4,s*4+4);
        if(!shown) continue;
        most[s]=Math.max(most[s],g); least[s]=Math.min(least[s],g);
        if(b>r+1e-6) bluer++;
        if(g>.1&&g<.8&&r>1.1*b) reddened++;
      }
      back.unmap();
    }
    out.destroy(); back.destroy();
    let hidden=0;
    for(let s=0;s<STARS;s++) if(most[s]>.9&&least[s]<.02) hidden++;
    return {hidden,reddened,bluer};
  };
  window.pose = async (time,lit=1) => {
    const pixels = await pixelsAt(time,lit);
    let sum=0, clipped=0, dark=0, rim=0;
    const warm = i => .2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2]>115 && pixels[i]>1.15*pixels[i+2]
      && pixels[i+1]>.7*pixels[i]; // cream, not the orange of the newborn stars
    for(let i=0;i<pixels.length;i+=4) {
      const l = (.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])/255;
      sum+=l;
      if(l>.98) clipped++;
      if(l<.24) dark++;
      if(warm(i)&&(warm(i+16)||warm(i-16))) rim++; // four pixels wide: not a star
    }
    const canvas = document.createElement('canvas');
    canvas.width=1280; canvas.height=720;
    canvas.getContext('2d').putImageData(new ImageData(pixels,1280,720),0,0);
    const n=1280*720;
    return {mean:sum/n,dark:dark/n,clipped:clipped/n,rim:rim/n,png:canvas.toDataURL().split(',')[1]};
  };
  window.release = () => {
    for(const object of [querySet,texture,resolve,read,poses]) object.destroy();
    scene.close();
  };
  return {coldMs,adapter:scene.info};
}

async function measure(browser,size,detail) {
  const id = size+(detail?'-fine':'-base');
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(['warning','error'].includes(m.type())) errors.push(m.text());});
  await page.goto(url+'?bench');
  const gpu = memoryMonitor();
  try {
    await new Promise(resolve=>setTimeout(resolve,300));
    const before = gpu.values.at(-1);
    const info = await page.evaluate(start,{size,detail});
    const times = await page.evaluate(n=>window.runFlight(n),frames);
    assert.ok(times.every(t=>Number.isFinite(t)&&t>0),'Invalid timestamp');
    const costs = {};
    for(const [name,from,to] of [['face',0,5],['profil',5,15],['passage',15,23],['voile',23,30]]) {
      const segment = times.slice(frames*from/30,frames*to/30);
      costs[name] = [percentile(segment,.50),percentile(segment,.95)];
    }
    const peak = gpu.values.length ? Math.max(...gpu.values) : undefined;
    const poses = [];
    for(const t of [0,10,20,26,30]) {
      const {png,...stats} = await page.evaluate(t=>window.pose(t),t);
      assert.ok(stats.mean>.04 && stats.mean<.95 && stats.clipped<.02, id+' exposure '+t);
      if(t===0) assert.ok(stats.dark>.02,id+' missing dark cores');
      poses.push({t,...stats});
      fs.writeFileSync(path.join(out,id+'-'+t+'.png'),Buffer.from(png,'base64'));
    }
    // With the cluster hidden, no direct rim may remain.
    const unlit = (await page.evaluate(()=>window.pose(0,0))).rim;
    if(detail) assert.ok(poses[0].rim>.004 && unlit<.02*poses[0].rim, id+' rim '+poses[0].rim+' unlit '+unlit);
    const stars = detail ? await page.evaluate(()=>window.followStars()) : undefined;
    if(stars) assert.ok(stars.hidden>20 && stars.reddened>50 && stars.bluer===0,id+' stars '+JSON.stringify(stars));
    const steady = quick||!detail ? undefined : await page.evaluate(()=>window.steadiness());
    if(steady) assert.ok(steady.spike<1.6,id+' jumps at '+steady.at+' s: '+steady.spike);
    await page.evaluate(()=>window.release());
    await page.close();
    await new Promise(resolve=>setTimeout(resolve,800));
    assert.deepEqual(errors,[]);
    const result = {id,...info,costs,rim:[poses[0].rim,unlit],stars,steady,boardMiB:{before,peak,after:gpu.values.at(-1)}};
    console.log(JSON.stringify(result));
    return {...result,poses,times};
  } finally { gpu.stop(); }
}

(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const browser = await chromium.launch({headless:true,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist',
    '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan','--use-angle=vulkan']});
  try {
    const results=[];
    for(const size of [128,256]) for(const detail of [false,true]) {
      results.push(await measure(browser,size,detail));
    }
    fs.writeFileSync(path.join(out,quick?'quick.json':'flight.json'),JSON.stringify({
      frames,browser:browser.version(),results},null,2));
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
