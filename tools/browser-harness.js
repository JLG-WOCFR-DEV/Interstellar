'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
function revision(o){
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:20000000}).trim();
  return {application:git('rev-parse',o.baseline||'HEAD'),dirty:!o.baseline&&!!git('status','--porcelain'),
    harness:git('rev-parse','HEAD'),source:o.baseline?'commit':'working-tree'};
}
function source(o,file){return o.baseline?execFileSync('git',['show',o.baseline+':'+file],{cwd:root,encoding:'utf8',maxBuffer:20000000}):fs.readFileSync(path.join(root,file),'utf8');}
async function start(o){
  const {chromium}=require('playwright');
  const rev=revision(o);
  const files={'/':source(o,'index.html'),'/index.html':source(o,'index.html'),'/stars.js':source(o,'stars.js')};
  const server=http.createServer((req,res)=>{
    const p=new URL(req.url,'http://localhost').pathname;
    if(p==='/favicon.ico'){res.writeHead(204).end();return;}
    if(!(p in files)){res.writeHead(404).end();return;}
    res.setHeader('Content-Type',p.endsWith('.js')?'text/javascript':'text/html');res.end(files[p]);
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const args=['--no-sandbox','--enable-unsafe-webgpu',...(process.env.GPU_ARGS||'').split(' ').filter(Boolean)];
  let browser;
  try {browser=await chromium.launch({headless:process.env.HEADFUL!=='1',executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args});}
  catch(e){await new Promise(r=>server.close(r));throw e;}
  return {browser,url:'http://127.0.0.1:'+server.address().port,
    metadata:{schema:2,revision:rev,measuredAt:new Date().toISOString(),os:[os.type(),os.release(),os.arch()].join(' '),browser:browser.version(),args,
      viewport:[o.width,o.height],dpr:o.dpr,quality:o.quality,effectiveSteps:o.steps,samples:o.samples,table:o.table,fixtures:o.views},
    async close(){await browser.close();await new Promise(r=>server.close(r));}};
}
async function openApp(run,o,api,manual=true,table=o.table){
  const page=await run.browser.newPage({viewport:{width:o.width,height:o.height},deviceScaleFactor:o.dpr});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||(m.type()==='warning'&&m.text().startsWith('draw')))errors.push(m.text());});
  await page.addInitScript(manual=>{
    localStorage.clear();localStorage.setItem('gargantua_settings_v11',JSON.stringify({speed:0,cam:'orbit',hdrMode:0,skyRes:1024}));
    if(manual)window.requestAnimationFrame=()=>0;
    const orig=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(kind,...args){const c=orig.call(this,kind,...args);if(kind==='webgl2')window.testGL=c;return c;};
    if(window.GPUAdapter){const request=GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice=async function(...args){window.testAdapter=this;const d=await request.apply(this,args);window.testGPU=d;return d;};}
  },manual);
  await page.goto(run.url+'/?nointro=1&quality='+o.quality+'&api='+api+(table?'':'&table=0'));
  await page.waitForFunction(()=>document.getElementById('boot')?.classList.contains('hide'),null,{timeout:90000,polling:100});
  const hardware=await page.evaluate(()=>{
    const gl=window.testGL,info=window.testAdapter?.info;
    const ext=gl?.getExtension('WEBGL_debug_renderer_info');
    const adapter=gl?(ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)):
      [info?.vendor,info?.architecture,info?.device,info?.description].filter(Boolean).join(' / ');
    return {api:renderer.api,adapter:adapter||null,software:adapter?/swiftshader|llvmpipe|lavapipe|software/i.test(adapter):null,
      sceneSize:renderer.sceneSize,canvas:[canvas.width,canvas.height]};
  });
  assert(hardware.api.toLowerCase().includes(api),'requested API unavailable: '+hardware.api);
  assert.deepEqual(hardware.sceneSize,o.sceneSize,'fixture scene dimensions');
  page.testErrors=errors;page.testHardware=hardware;
  return page;
}
async function prepare(page,o,v){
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
async function render(page,count,capture=false){
  return page.evaluate(async({count,capture})=>{
    let rgb=null,w=canvas.width,h=canvas.height,submitMs=0,completionMs=0;
    for(let i=0;i<count;i++){
      const f=window.fixture,t=(f.index+1)*f.v.dt*1000;
      yaw=f.v.yaw+(f.v.animated?f.index*f.v.dt*.15:0);
      const start=performance.now();frame(t);const submitted=performance.now();
      if(capture&&i===count-1){
        let rgba;
        if(window.testGL){const gl=testGL,p=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,p);
          rgba=new Uint8Array(w*h*4);for(let y=0;y<h;y++)rgba.set(p.subarray((h-1-y)*w*4,(h-y)*w*4),y*w*4);
        }else{const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');ctx.drawImage(canvas,0,0);rgba=ctx.getImageData(0,0,w,h).data;}
        rgb=new Uint8Array(w*h*3);for(let p=0;p<w*h;p++)rgb.set(rgba.subarray(p*4,p*4+3),p*3);
      }
      if(window.testGL){testGL.finish();if(testGL.getError()!==testGL.NO_ERROR)throw new Error('GL draw/readback error');}
      else await window.testGPU.queue.onSubmittedWorkDone();
      submitMs+=submitted-start;completionMs+=performance.now()-start;f.index++;
    }
    let b64=null;if(rgb){let bin='';for(let i=0;i<rgb.length;i+=0x8000)bin+=String.fromCharCode(...rgb.subarray(i,i+0x8000));b64=btoa(bin);}
    return {w,h,b64,submitMs,completionMs,state:window.fixture.last};
  },{count,capture});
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
