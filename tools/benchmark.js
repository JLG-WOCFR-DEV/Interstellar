#!/usr/bin/env node
'use strict';
// End-to-end frame latency, including GPU completion, at a fixed render size.
// Optional dev dependency: Playwright. See README for the invocation.
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const views = [
  { name:'schwarzschild-far', metric:'schwarzschild', dist:17.5, pitch:0.068, spin:0 },
  { name:'schwarzschild-near', metric:'schwarzschild', dist:4, pitch:0.6, spin:0 },
  { name:'kerr-far', metric:'kerr', dist:17.5, pitch:0.068, spin:0.6 },
  { name:'kerr-near', metric:'kerr', dist:3, pitch:0.35, spin:0.6 },
  { name:'kerr-high-spin', metric:'kerr', dist:3, pitch:1, spin:0.998 }
];

(async () => {
  const baseline = process.env.BASELINE;
  if(baseline && !/^[a-f0-9]{7,40}$/.test(baseline)) throw new Error('BASELINE must be a commit hash');
  const server = http.createServer((req,res) => {
    const file = new URL(req.url,'http://localhost').pathname === '/stars.js' ? 'stars.js' : 'index.html';
    const content = baseline ? execFileSync('git',['show',baseline+':'+file],{cwd:root,maxBuffer:20000000}) : fs.readFileSync(path.join(root,file));
    res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':'text/html'); res.end(content);
  });
  await new Promise((resolve,reject) => { server.once('error',reject); server.listen(0,'127.0.0.1',resolve); });
  let browser;
  const report = { revision:baseline || 'working-tree', viewport:[640,360], quality:'medium', steps:130,
    table: process.env.TABLE !== '0',
    note:'Synchronous whole-frame wall time, warm shader, frozen scene, no vsync; not interactive FPS.', results:[] };
  try {
    browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',
      args:['--no-sandbox','--enable-unsafe-webgpu',...(process.env.GPU_ARGS || '').split(' ').filter(Boolean)]});
    report.browser = browser.version();
    for(const api of (process.env.API ? [process.env.API] : ['webgl2','webgpu'])){
      const page = await browser.newPage({viewport:{width:640,height:360}});
      const errors = [];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console',m=>{ if(m.type()==='error') errors.push(m.text()); });
      await page.addInitScript(() => {
        localStorage.clear();
        localStorage.setItem('gargantua_settings_v11',JSON.stringify({speed:0,bloomOn:true,hdrMode:0,skyRes:1024,cam:'orbit'}));
        // Only this isolated test page is stepped manually. Keep the app's actual
        // draw and post-processing code and wait for each submitted GPU frame.
        window.testRAF = window.requestAnimationFrame;
        window.requestAnimationFrame = () => 0;
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type,...args){
          const context = original.call(this,type,...args);
          if(type==='webgl2') window.testGL = context;
          return context;
        };
        if(window.GPUAdapter){
          const request = GPUAdapter.prototype.requestDevice;
          GPUAdapter.prototype.requestDevice = async function(...args){
            const device = await request.apply(this,args);
            window.testGPU = device;
            return device;
          };
        }
      });
      const tableQs = process.env.TABLE === '0' ? '&table=0' : '';
      await page.goto('http://127.0.0.1:'+server.address().port+'/?nointro=1&quality=medium&api='+api+tableQs);
      await page.waitForFunction(()=>document.getElementById('boot')?.classList.contains('hide'),null,{timeout:30000});
      for(const view of views){
        const result = await page.evaluate(async view => {
          Object.assign(settings,{metric:view.metric,spin:view.spin,speed:0,cam:'orbit',compare:false,bundles:false,jets:false});
          yaw=0.28; pitch=view.pitch; dist=view.dist; vyaw=vpitch=0; intro=false;
          autoQuality=false; _steps=130; diskTime=0; expoAdapt=0;
          const finish = async () => {
            if(window.testGL){
              const gl=window.testGL;
              gl.finish();
              const pix=new Uint8Array(4);
              gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pix);
            } else {
              await window.testGPU.queue.onSubmittedWorkDone();
            }
          };
          const draw = async () => { resetAccum(); frame(performance.now()); await finish(); };
          for(let i=0;i<8;i++) await draw();
          const times=[];
          for(let i=0;i<31;i++){ const start=performance.now(); await draw(); times.push(performance.now()-start); }
          times.sort((a,b)=>a-b);
          let hardware='';
          if(window.testGL){
            const ext=testGL.getExtension('WEBGL_debug_renderer_info');
            hardware=ext ? testGL.getParameter(ext.UNMASKED_RENDERER_WEBGL) : testGL.getParameter(testGL.RENDERER);
          } else {
            const adapter=await navigator.gpu.requestAdapter(); const info=adapter.info;
            hardware=[info?.vendor,info?.architecture,info?.device,info?.description].filter(Boolean).join(' / ');
          }
          return {api:renderer.api,hardware,sceneSize:renderer.sceneSize,medianMs:times[15],p95Ms:times[29],samples:times.length};
        },view);
        assert(result.api.toLowerCase().includes(api),'requested API unavailable');
        assert(result.medianMs>0.2,api+' '+view.name+' GPU completion was not measured');
        report.results.push({...view,...result});
        if(process.env.OUTPUT_DIR){
          fs.mkdirSync(process.env.OUTPUT_DIR,{recursive:true});
          await page.evaluate(()=>{ window.requestAnimationFrame=window.testRAF; });
          await page.screenshot({path:path.join(process.env.OUTPUT_DIR,api+'-'+view.name+'.png')});
          await page.evaluate(()=>{ window.requestAnimationFrame=()=>0; });
        }
      }
      assert.deepEqual(errors,[],'render errors');
      await page.close();
    }
    const output=JSON.stringify(report,null,2);
    if(process.env.REPORT) fs.writeFileSync(process.env.REPORT,output+'\n');
    console.log(output);
  } finally { if(browser) await browser.close(); await new Promise(resolve=>server.close(resolve)); }
})().catch(e=>{console.error(e);process.exitCode=1;});
