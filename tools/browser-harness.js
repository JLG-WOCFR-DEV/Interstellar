'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const root=path.join(__dirname,'..');
function revision(o){
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:20000000}).trim();
  return {application:git('rev-parse',o.baseline||'HEAD'),dirty:!o.baseline&&!!git('status','--porcelain'),
    harness:git('rev-parse','HEAD'),source:o.baseline?'commit':'working-tree'};
}
function source(o,file){
  if(!o.baseline && process.env.DISTRIBUTION_DIR && ['index.html','stars.js','stars-hyg.js','legacy/index.html'].includes(file)) return fs.readFileSync(path.resolve(process.env.DISTRIBUTION_DIR,file),'utf8');
  return o.baseline?execFileSync('git',['show',o.baseline+':'+file],{cwd:root,encoding:'utf8',maxBuffer:20000000}):fs.readFileSync(path.join(root,file),'utf8');}
async function start(o){
  const {chromium}=require('playwright');
  const rev=revision(o);
  const hash=text=>createHash('sha256').update(text).digest('hex');
  rev.applicationHashes=Object.fromEntries(['index.html','stars.js','shaders/wgsl/scene.wgsl'].map(f=>[f,hash(source(o,f))]));
  rev.harnessHash=hash(fs.readdirSync(__dirname).filter(f=>f.endsWith('.js')).sort().map(f=>f+'\n'+fs.readFileSync(path.join(__dirname,f),'utf8')).join('\n'));
  const files={'/diagnostic':'<!doctype html><title>Shader diagnostics</title>','/':source(o,'index.html'),'/index.html':source(o,'index.html'),'/stars.js':source(o,'stars.js')};
  if(files['/'].includes('src="stars-hyg.js"')){
    files['/stars-hyg.js']=source(o,'stars-hyg.js');
    rev.applicationHashes['stars-hyg.js']=hash(files['/stars-hyg.js']);
  }
  if(!o.baseline || o.legacyRequired){files['/legacy/']=files['/legacy/index.html']=source(o,'legacy/index.html');}
  const server=http.createServer((req,res)=>{
    const p=new URL(req.url,'http://localhost').pathname;
    if(p==='/favicon.ico'){res.writeHead(204).end();return;}
    if(!(p in files)){res.writeHead(404).end();return;}
    res.setHeader('Content-Type',p.endsWith('.js')?'text/javascript':'text/html');res.end(files[p]);
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const args=['--no-sandbox','--enable-unsafe-webgpu',...(process.env.GPU_ARGS||(!process.env.CHROMIUM_PATH||/headless[_-]shell/.test(process.env.CHROMIUM_PATH)?'--ignore-gpu-blocklist --enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan --use-angle=vulkan':'--ignore-gpu-blocklist --use-angle=gl-egl')).split(' ').filter(Boolean)];
  let browser;
  try {browser=await chromium.launch({headless:process.env.HEADFUL!=='1',executablePath:process.env.CHROMIUM_PATH||undefined,args});}
  catch(e){await new Promise(r=>server.close(r));throw e;}
  return {browser,url:'http://127.0.0.1:'+server.address().port,
    metadata:{schema:2,revision:rev,measuredAt:new Date().toISOString(),os:[os.type(),os.release(),os.arch()].join(' '),browser:browser.version(),args,
      viewport:[o.width,o.height],dpr:o.dpr,quality:o.quality,effectiveSteps:o.steps,samples:o.samples,table:o.table,fixtures:o.views},
    async close(){await browser.close();await new Promise(r=>server.close(r));}};
}
async function openApp(run,o,api,manual=true,table=o.table,context=null){
  const page=context?await context.newPage():await run.browser.newPage({viewport:{width:o.width,height:o.height},deviceScaleFactor:o.dpr});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||(m.type()==='warning'&&m.text().startsWith('draw')))errors.push(m.text());});
  await page.addInitScript(({manual,timestamps,waitForPipelines})=>{
    localStorage.clear();localStorage.setItem('gargantua_settings_v11',JSON.stringify({speed:0,cam:'orbit',hdrMode:0,skyRes:1024}));
    if(manual){
      window.fixtureRaf=window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame=()=>0;
    }
    if(waitForPipelines && window.GPUDevice){
      window.fixturePipelines=[];
      const create=GPUDevice.prototype.createRenderPipelineAsync;
      GPUDevice.prototype.createRenderPipelineAsync=function(...args){
        const pipeline=create.apply(this,args);
        window.fixturePipelines.push(pipeline);
        return pipeline;
      };
    }
    if(window.GPUAdapter){const request=GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice=async function(...args){window.testAdapter=this;if(timestamps&&this.features.has('timestamp-query')){const desc={...(args[0]||{})};desc.requiredFeatures=[...new Set([...(desc.requiredFeatures||[]),'timestamp-query'])];args=[desc];}
        const d=await request.apply(this,args);window.testGPU=d;return d;};}
  },{manual,timestamps:!!o.timestamps,waitForPipelines:!!o.waitForPipelines});
  await page.goto(run.url+'/?nointro=1&quality='+o.quality+'&api='+api+(table?'':'&table=0')+(o.pointStars===0?'&pstars=0':''));
  await page.waitForFunction(()=>document.getElementById('boot')?.classList.contains('hide'),null,{timeout:90000,polling:100});
  await waitForAssets(page);
  const hardware=await page.evaluate(()=>{
    const info=window.testAdapter?.info;
    const adapter=[info?.vendor,info?.architecture,info?.device,info?.description].filter(Boolean).join(' / ');
    return {api:renderer.api,adapter:adapter||null,software:info?.isFallbackAdapter ?? null,
      sceneSize:renderer.sceneSize,canvas:[canvas.width,canvas.height]};
  });
  assert(hardware.api.toLowerCase().includes(api),'requested API unavailable: '+hardware.api);
  assert.deepEqual(hardware.sceneSize,o.sceneSize,'fixture scene dimensions');
  page.testErrors=errors;page.testHardware=hardware;
  return page;
}
async function waitForAssets(page){
  // Older BASELINE commits load synchronously before hiding #boot and have no readiness flag.
  await page.waitForFunction(()=>renderer && (renderer.assetsReady === true ||
    (!('assetsReady' in renderer) && document.getElementById('boot')?.classList.contains('hide'))),
  null,{timeout:90000,polling:100});
  // Other scenes compile after the first image; tests step frames by hand and
  // expect every one of them to draw.
  await page.evaluate(()=>renderer.warmUp?.());
}
async function prepare(page,o,v){
  // The pipelines of this spin (warmUp prepares one side of PLUNGE_RACE_SPIN):
  // one that arrives between two compared frames changes the image.
  await page.evaluate(spin=>renderer.warmUp?.(spin),v.metric==='kerr'?v.spin:0);
  await page.evaluate(({o,v})=>{
    Object.assign(settings,v,{quality:o.quality,cam:'orbit',sky:v.skyGain,hdrMode:v.hdr});
    yaw=v.yaw;pitch=v.pitch;dist=v.dist;vyaw=vpitch=0;intro=false;autoQuality=false;_steps=o.steps;
    applySettings();resetAccum();diskTime=v.time;expoAdapt=0;introT0=0;lastFrameT=0;wasMoving=false;lastInteract=-1e9;
    window.fixture={o,v,index:0,last:null};
    if(!window.originalDraw){
      window.originalDraw=renderer.draw.bind(renderer);
      renderer.draw=state=>{
        const {o,v,index}=window.fixture;
        const n=v.animated?1:index+1,[sw,sh]=renderer.sceneSize;
        const h=HALTON[(n-2+HALTON.length)%HALTON.length];
        Object.assign(state,{steps:o.steps,expo:v.expo,beta:v.beta,
          diskTime:v.time+(v.animated?index*v.dt:0),t:v.time+(v.animated?index*v.dt:0),
          sampleCount:n,historyWeight:n===1?0:1-1/n,jx:n===1?0:(h[0]-.5)*1.25/sw,jy:n===1?0:(h[1]-.5)*1.25/sh});
        window.fixture.last={...state,camPos:Array.from(state.camPos),camRot:Array.from(state.camRot)};
        window.originalDraw(state);
      };
    }
  },{o,v});
}
// Call only within the isolated, manually stepped page. Draw + copy remain in
// the same JS task; browser presentation may otherwise discard the canvas.
async function render(page,count,capture=false,timing=false){
  return page.evaluate(async({count,capture,timing})=>{
    let rgb=null,w=canvas.width,h=canvas.height,submitMs=0,completionMs=0,gpuMs=null;
    let firstPassGpuMs=null;
    let gpuReason=timing?'Timestamp capability unavailable': 'Not requested';
    const device=window.testGPU;
    if(timing&&device?.features.has('timestamp-query')&&!window.gpuTimer){
      const q=device.createQuerySet({type:'timestamp',count:32});
      const resolve=device.createBuffer({size:256,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
      const read=device.createBuffer({size:256,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
      window.gpuTimer={q,resolve,read,count:0};
      const create=device.createCommandEncoder.bind(device);
      device.createCommandEncoder=(...args)=>{
        const encoder=create(...args),begin=encoder.beginRenderPass.bind(encoder),finish=encoder.finish.bind(encoder);
        encoder.beginRenderPass=desc=>{const t=window.gpuTimer;
          if(t.count+2>32)throw new Error('GPU timer pass capacity');
          const n=t.count;t.count+=2;
          return begin({...desc,timestampWrites:{querySet:t.q,beginningOfPassWriteIndex:n,endOfPassWriteIndex:n+1}});
        };
        encoder.finish=(...args)=>{const t=window.gpuTimer;
          encoder.resolveQuerySet(t.q,0,t.count,t.resolve,0);encoder.copyBufferToBuffer(t.resolve,0,t.read,0,t.count*8);return finish(...args);};
        return encoder;
      };
    }
    for(let i=0;i<count;i++){
      const f=window.fixture,t=(f.index+1)*f.v.dt*1000;
      yaw=f.v.yaw+(f.v.animated?f.index*f.v.dt*.15:0);
      if(window.gpuTimer)window.gpuTimer.count=0;
      const start=performance.now();frame(t);
      const submitted=performance.now();
      if(capture&&i===count-1){
        const c=document.createElement('canvas');c.width=w;c.height=h;
        const ctx=c.getContext('2d');ctx.drawImage(canvas,0,0);
        const rgba=ctx.getImageData(0,0,w,h).data;
        rgb=new Uint8Array(w*h*3);for(let p=0;p<w*h;p++)rgb.set(rgba.subarray(p*4,p*4+3),p*3);
      }
      await device.queue.onSubmittedWorkDone();
      submitMs+=submitted-start;completionMs+=performance.now()-start;f.index++;
      if(timing&&window.gpuTimer){
        const t=window.gpuTimer;await t.read.mapAsync(GPUMapMode.READ);
        const times=new BigUint64Array(t.read.getMappedRange());let ns=0n;
        for(let j=0;j<t.count;j+=2)ns+=times[j+1]-times[j];
        if(t.count>=2)firstPassGpuMs=(firstPassGpuMs||0)+Number(times[1]-times[0])/1e6;
        gpuMs=(gpuMs||0)+Number(ns)/1e6;gpuReason=null;t.read.unmap();
      }
    }
    let b64=null;if(rgb){let bin='';for(let i=0;i<rgb.length;i+=0x8000)bin+=String.fromCharCode(...rgb.subarray(i,i+0x8000));b64=btoa(bin);}
    return {w,h,b64,submitMs,completionMs,gpuMs,firstPassGpuMs,gpuReason,state:window.fixture.last};
  },{count,capture,timing});
}
function check(page){assert.deepEqual(page.testErrors,[],'browser render errors');}
function writeReport(report){if(process.env.REPORT){fs.mkdirSync(path.dirname(process.env.REPORT),{recursive:true});fs.writeFileSync(process.env.REPORT,JSON.stringify(report,null,2)+'\n');}}
function imageStats(a,b){
  assert.equal(a.length,b.length);assert(a.length>0&&a.length%3===0);
  let sum=0,max=0,hot=0,mean=0;
  for(let i=0;i<a.length;i+=3){let mag=0;for(let j=0;j<3;j++){const d=a[i+j]-b[i+j];sum+=d*d;mag=Math.max(mag,Math.abs(d));mean+=a[i+j];}max=Math.max(max,mag);if(mag>32)hot++;}
  return {rmse:Math.sqrt(sum/a.length),max,hotFrac:hot/(a.length/3),mean:mean/a.length};
}
module.exports={start,source,openApp,waitForAssets,prepare,render,check,writeReport,imageStats};
