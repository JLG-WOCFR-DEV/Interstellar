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
  if(o.sourceDir) return fs.readFileSync(path.resolve(o.sourceDir,file),'utf8');
  if(!o.baseline && process.env.DISTRIBUTION_DIR && ['index.html','stars.js','milkyway.js'].includes(file)) return fs.readFileSync(path.resolve(process.env.DISTRIBUTION_DIR,file),'utf8');
  return o.baseline?execFileSync('git',['show',o.baseline+':'+file],{cwd:root,encoding:'utf8',maxBuffer:20000000}):fs.readFileSync(path.join(root,file),'utf8');}
// Files a version may lack (milkyway.js before D7): null when absent, so the
// route answers 404 as a static server would and the fingerprint says absent.
function optionalSource(o,file){
  if(o.sourceDir) return fs.existsSync(path.resolve(o.sourceDir,file))?source(o,file):null;
  if(!o.baseline && process.env.DISTRIBUTION_DIR) return fs.existsSync(path.resolve(process.env.DISTRIBUTION_DIR,file))?source(o,file):null;
  if(o.baseline){try{execFileSync('git',['cat-file','-e',o.baseline+':'+file],{cwd:root,stdio:'ignore'});}catch(e){return null;}return source(o,file);}
  return fs.existsSync(path.join(root,file))?source(o,file):null;}
async function start(o,sharedBrowser=null){
  const {chromium}=require('playwright');
  const rev=revision(o);
  const hash=text=>createHash('sha256').update(text).digest('hex');
  const milkyWay=optionalSource(o,'milkyway.js');
  rev.applicationHashes=Object.fromEntries(['index.html','stars.js','shaders/glsl/scene.glsl','shaders/wgsl/scene.wgsl'].map(f=>[f,hash(source(o,f))]));
  rev.applicationHashes['milkyway.js']=milkyWay===null?null:hash(milkyWay);
  rev.harnessHash=hash(fs.readdirSync(__dirname).filter(f=>f.endsWith('.js')).sort().map(f=>f+'\n'+fs.readFileSync(path.join(__dirname,f),'utf8')).join('\n'));
  const files={'/diagnostic':'<!doctype html><title>Shader diagnostics</title>','/':source(o,'index.html'),'/index.html':source(o,'index.html'),'/stars.js':source(o,'stars.js')};
  if(milkyWay!==null)files['/milkyway.js']=milkyWay;
  if(o.materialTiming){
    // Two clocks around the first production bake; no numerical expression or
    // shader is changed. Keep Node/VM overhead out of the browser startup cost.
    const start='  if(diskMaterialCache) return diskMaterialCache;';
    const end='  diskMaterialCache = levels;\n  return levels;';
    for(const route of ['/','/index.html']){
      assert.equal(files[route].split(start).length,2,'material timing entry');
      assert.equal(files[route].split(end).length,2,'material timing exit');
      files[route]=files[route].replace(start,start+'\n  const diskBakeStarted=performance.now();')
        .replace(end,'  window.testDiskBakeMs=performance.now()-diskBakeStarted;\n'+end);
    }
  }
  const server=http.createServer((req,res)=>{
    if(o.isolatedTiming){
      res.setHeader('Cross-Origin-Opener-Policy','same-origin');
      res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    }
    const p=new URL(req.url,'http://localhost').pathname;
    if(p==='/favicon.ico'){res.writeHead(204).end();return;}
    if(/^\/fonts\/[a-zA-Z0-9_-]+\.(?:woff2|ttf)$/.test(p)){
      const font=path.join(root,p.slice(1));
      if(fs.existsSync(font)){res.setHeader('Content-Type',p.endsWith('.ttf')?'font/ttf':'font/woff2');res.end(fs.readFileSync(font));return;}
    }
    if(!(p in files)){res.writeHead(404).end();return;}
    res.setHeader('Content-Type',p.endsWith('.js')?'text/javascript':'text/html');res.end(files[p]);
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const args=['--no-sandbox','--enable-unsafe-webgpu',...(process.env.GPU_ARGS||'').split(' ').filter(Boolean)];
  let browser;
  try {browser=sharedBrowser||await chromium.launch({headless:process.env.HEADFUL!=='1',executablePath:process.env.CHROMIUM_PATH||undefined,args});}
  catch(e){await new Promise(r=>server.close(r));throw e;}
  return {browser,url:'http://127.0.0.1:'+server.address().port,
    metadata:{schema:2,revision:rev,sourceDir:o.sourceDir||null,measuredAt:new Date().toISOString(),os:[os.type(),os.release(),os.arch()].join(' '),browser:browser.version(),args,
      viewport:[o.width,o.height],dpr:o.dpr,quality:o.quality,effectiveSteps:o.steps,samples:o.samples,table:o.table,isolatedTiming:!!o.isolatedTiming,fixtures:o.views},
    async close(){if(!sharedBrowser)await browser.close();await new Promise(r=>server.close(r));}};
}
async function openApp(run,o,api,manual=true,table=o.table,context=null){
  const page=context?await context.newPage():await run.browser.newPage({viewport:{width:o.width,height:o.height},deviceScaleFactor:o.dpr});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||(m.type()==='warning'&&/^(draw|Rendu interrompu)/.test(m.text())))errors.push(m.text());});
  await page.addInitScript(({manual,timestamps})=>{
    localStorage.clear();localStorage.setItem('gargantua_settings_v11',JSON.stringify({speed:0,cam:'orbit',hdrMode:0,skyRes:1024}));
    if(manual)window.requestAnimationFrame=()=>0;
    const orig=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(kind,...args){const c=orig.call(this,kind,...args);if(kind==='webgl2')window.testGL=c;return c;};
    if(window.GPUAdapter){const request=GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice=async function(...args){window.testAdapter=this;if(timestamps&&this.features.has('timestamp-query')){const desc={...(args[0]||{})};desc.requiredFeatures=[...new Set([...(desc.requiredFeatures||[]),'timestamp-query'])];args=[desc];}
        const d=await request.apply(this,args);window.testGPU=d;return d;};}
  },{manual,timestamps:!!o.timestamps});
  await page.goto(run.url+'/?nointro=1&quality='+o.quality+'&api='+api+(table?'':'&table=0'));
  await page.waitForFunction(()=>document.getElementById('boot')?.classList.contains('hide') ||
    (typeof renderState!=='undefined'&&renderState==='failed'),null,{timeout:90000,polling:100});
  const failure=await page.evaluate(()=>typeof renderState!=='undefined'&&renderState==='failed'?document.getElementById('boot')?.textContent:null);
  assert(!failure,'application startup failed: '+failure+' '+errors.join('\n'));
  if(manual) await page.evaluate(()=>{
    // A deterministic step is not a scheduled animation frame. Native rAF
    // tests keep the production queue guard; fixture draws bypass scheduling.
    const productionFrame = frame;
    frame = now => productionFrame(now,false);
  });
  const hardware=await page.evaluate(()=>{
    const gl=window.testGL,info=window.testAdapter?.info;
    const ext=gl?.getExtension('WEBGL_debug_renderer_info');
    const adapter=gl?(ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)):
      [info?.vendor,info?.architecture,info?.device,info?.description].filter(Boolean).join(' / ');
    let clockQuantumMs=Infinity,previous=performance.now();
    for(let i=0;i<8192;i++){const now=performance.now();if(now>previous)clockQuantumMs=Math.min(clockQuantumMs,now-previous);previous=now;}
    return {api:renderer.api,adapter:adapter||null,software:adapter?/swiftshader|llvmpipe|lavapipe|software/i.test(adapter):null,
      timing:{crossOriginIsolated,clockQuantumMs:Number.isFinite(clockQuantumMs)?clockQuantumMs:null},
      sceneSize:renderer.sceneSize,canvas:[canvas.width,canvas.height]};
  });
  assert(hardware.api.toLowerCase().includes(api),'requested API unavailable: '+hardware.api);
  assert.deepEqual(hardware.sceneSize,o.sceneSize,'fixture scene dimensions');
  page.testErrors=errors;page.testHardware=hardware;
  return page;
}
async function prepare(page,o,v){
  if(v.accumulationMode!==undefined)assert(['average','reset','production'].includes(v.accumulationMode),'fixture accumulation mode');
  if(v.forcedBundleSamples!==undefined)assert([1,2,4].includes(v.forcedBundleSamples),'fixture ray count');
  if(v.cameraYawRate!==undefined)assert(Number.isFinite(v.cameraYawRate),'fixture camera rate');
  if(v.cameraSegments!==undefined)assert(v.cameraSegments.length&&v.cameraSegments.every(s=>Number.isFinite(s.duration)&&s.duration>0&&Number.isFinite(s.yawRate)),'fixture camera segments');
  await page.evaluate(({o,v})=>{
    Object.assign(settings,v,{quality:o.quality,cam:'orbit',sky:v.skyGain,hdrMode:v.hdr});
    if(v.diskAnimated!==undefined)settings.speed=v.diskAnimated?(v.speed>0?v.speed:1):0;
    yaw=v.yaw;pitch=v.pitch;dist=v.dist;vyaw=vpitch=0;intro=false;autoQuality=false;_steps=o.steps;
    dragging=false;
    applySettings();resetAccum();diskTime=v.time;expoAdapt=0;introT0=0;lastFrameT=0;wasMoving=false;lastInteract=-1e9;
    if(typeof detailRestT !== 'undefined'){ detailRestT=-1e9;lastBundleSamples=0; }
    window.fixture={o,v,index:0,last:null};
    if(!window.originalDraw){
      window.originalDraw=renderer.draw.bind(renderer);
      renderer.draw=state=>{
        const {o,v,index}=window.fixture;
        const mode=v.accumulationMode||(v.animated?'reset':'average');
        const n=mode==='reset'?1:index+1,[sw,sh]=renderer.sceneSize;
        const h=HALTON[(n-2+HALTON.length)%HALTON.length];
        const animated=v.diskAnimated===undefined?v.animated:v.diskAnimated;
        Object.assign(state,{steps:o.steps,expo:v.expo,beta:v.beta,
          diskTime:v.time+(animated?index*v.dt:0),t:v.time+(animated?index*v.dt:0),
          leftKerr:!!v.leftKerr,rightKerr:v.rightKerr!==false,sentinel:v.sentinel||null});
        if(mode!=='production')Object.assign(state,{sampleCount:n,historyWeight:n===1?0:1-1/n,jx:n===1?0:(h[0]-.5)*1.25/sw,jy:n===1?0:(h[1]-.5)*1.25/sh});
        if(v.forcedBundleSamples!==undefined)state.bundleSamples=v.forcedBundleSamples;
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
    let rgb=null,w=canvas.width,h=canvas.height,submitMs=0,completionMs=0,gpuMs=null,gpuPassMs=null,gpuTimestampNs=null;
    let gpuReason=timing?'Timestamp capability unavailable': 'Not requested';
    const gl=window.testGL,ext=timing?gl?.getExtension('EXT_disjoint_timer_query_webgl2'):null;
    const device=window.testGPU;
    if(timing&&device?.features.has('timestamp-query')&&!window.gpuTimer){
      const q=device.createQuerySet({type:'timestamp',count:128});
      const resolve=device.createBuffer({size:1024,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
      const read=device.createBuffer({size:1024,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
      window.gpuTimer={q,resolve,read,count:0};
      const create=device.createCommandEncoder.bind(device);
      device.createCommandEncoder=(...args)=>{
        const encoder=create(...args),begin=encoder.beginRenderPass.bind(encoder),finish=encoder.finish.bind(encoder);
        encoder.beginRenderPass=desc=>{const t=window.gpuTimer;
          if(t.count+2>128)throw new Error('GPU timer pass capacity');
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
      const elapsed=f.index*f.v.dt;
      if(f.v.cameraSegments){
        let remaining=elapsed,angle=0,rate=0;
        for(const segment of f.v.cameraSegments){
          angle+=Math.min(remaining,segment.duration)*segment.yawRate;
          if(remaining<segment.duration){rate=segment.yawRate;break;}
          remaining-=segment.duration;
        }
        yaw=f.v.yaw+angle;dragging=rate!==0;
      }else{
        const rate=f.v.cameraYawRate===undefined?(f.v.animated ? .15 : 0):f.v.cameraYawRate;
        yaw=f.v.yaw+elapsed*rate;
        if(f.v.cameraYawRate!==undefined)dragging=rate!==0;
      }
      const query=ext?gl.createQuery():null;
      if(window.gpuTimer)window.gpuTimer.count=0;
      if(query)gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
      const start=performance.now();frame(t,false);
      if(query)gl.endQuery(ext.TIME_ELAPSED_EXT);
      const submitted=performance.now();
      if(capture&&i===count-1){
        let rgba;
        if(window.testGL){const gl=testGL,p=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,p);
          rgba=new Uint8Array(w*h*4);for(let y=0;y<h;y++)rgba.set(p.subarray((h-1-y)*w*4,(h-y)*w*4),y*w*4);
        }else{const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');ctx.drawImage(canvas,0,0);rgba=ctx.getImageData(0,0,w,h).data;}
        rgb=new Uint8Array(w*h*3);for(let p=0;p<w*h;p++)rgb.set(rgba.subarray(p*4,p*4+3),p*3);
      }
      if(window.testGL){testGL.finish();testGL.readPixels(0,0,1,1,testGL.RGBA,testGL.UNSIGNED_BYTE,new Uint8Array(4));if(testGL.getError()!==testGL.NO_ERROR)throw new Error('GL draw/readback error');}
      else await window.testGPU.queue.onSubmittedWorkDone();
      submitMs+=submitted-start;completionMs+=performance.now()-start;f.index++;
      if(query){
        const deadline=performance.now()+2000;
        while(!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)&&performance.now()<deadline)await new Promise(r=>setTimeout(r,2));
        if(gl.getParameter(ext.GPU_DISJOINT_EXT))gpuReason='Disjoint GPU clock';
        else if(!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE))gpuReason='Timestamp readback timeout';
        else{gpuMs=(gpuMs||0)+gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;gpuReason=null;}
        gl.deleteQuery(query);
      }else if(timing&&window.gpuTimer){
        const t=window.gpuTimer;await t.read.mapAsync(GPUMapMode.READ);
        const times=new BigUint64Array(t.read.getMappedRange());
        gpuTimestampNs=Array.from(times.subarray(0,t.count),n=>String(n));
        if(!gpuPassMs)gpuPassMs=Array(t.count/2).fill(0);
        let first=times[0],last=times[1];
        // Render-pass intervals can overlap across pipeline stages on Metal.
        // Their sum double-counts work: use the enclosing GPU interval instead.
        for(let j=0;j<t.count;j+=2){
          const duration=times[j+1]-times[j];
          if(times[j]===0n||duration<0n)throw new Error('Invalid GPU timestamps');
          if(times[j]<first)first=times[j];if(times[j+1]>last)last=times[j+1];
          gpuPassMs[j/2]+=Number(duration)/1e6;
        }
        gpuMs=(gpuMs||0)+Number(last-first)/1e6;gpuReason=null;t.read.unmap();
      }
    }
    let b64=null;if(rgb){let bin='';for(let i=0;i<rgb.length;i+=0x8000)bin+=String.fromCharCode(...rgb.subarray(i,i+0x8000));b64=btoa(bin);}
    return {w,h,b64,submitMs,completionMs,gpuMs,gpuPassMs,gpuTimestampNs,gpuReason,state:window.fixture.last};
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
module.exports={start,source,openApp,prepare,render,check,writeReport,imageStats};
