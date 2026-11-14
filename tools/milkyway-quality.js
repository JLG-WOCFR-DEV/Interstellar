#!/usr/bin/env node
'use strict';
// D7 integration (13 November 2026): the NASA SVS "Milky Way background" map,
// 2048x1024, replaces the procedural band. Criteria and definitions are fixed
// here before the first render of the candidate; do not change them.
// Reference "before": P0 = 68587f1.
//
// Modes (GPU work through Portly, one job at a time, GPU_ARGS=--use-angle=metal):
//   node tools/milkyway-quality.js --file <milkyway_2020_4k.exr> [milkyway.js]
//        CPU: criteria 1 to 3 on a built file (default: the repository's).
//   Star cells (criteria 4 to 7, parity): OUTPUT_DIR=<dir> VERSIONS=68587f1 ...
//        node tools/star-quality.js; candidate and fallback copies through
//        SOURCE_DIR with VERSIONS=cand and VERSIONS=fallback.
//   DIR=<dir> node tools/milkyway-quality.js --judge     CPU, reads the cells.
//   INPUT_DIR_A=<P0 copy> INPUT_DIR_B=<candidate copy> RUNS=10 OUTPUT_DIR=<dir>
//        node tools/milkyway-quality.js --startup   GPU: cold starts (no threshold).
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');

const CRITERIA=Object.freeze({
  // 1. File fidelity: luminance of the map decoded from milkyway.js (ffmpeg)
  //    against the float 2048x1024 reference from the EXR (same orientation,
  //    box reduction and level), both smoothed 3x3: relative RMS error at most
  //    10 % for |b| > 30 deg and at most 5 % for |b| < 10 deg.
  fidelityHighLatitude:.10,fidelityPlane:.05,
  // 2. Weight of milkyway.js, bytes (800 KB read as 800 000 bytes).
  maxBytes:800000,
  // 3. Orientation: maximum of the smoothed luminance within 5 deg of the
  //    galactic centre; the Large Magellanic Cloud stands out of its
  //    neighbourhood (ratio below).
  centreMaxDistanceDeg:5,lmcContrastMin:2,
  // 4. Exact fallback: milkyway.js unavailable, film, sch and doppler (stars
  //    on, app look) identical to P0, RMSE 0, WebGL2 and WebGPU.
  fallbackRmse:0,
  // 5. Disk alone (sky off), film, sch, doppler, two APIs: RMSE 0 against P0;
  //    test-gpu-disk.js on Metal with the same values (checked by hand).
  diskRmse:0,
  // 6. Stability: temporal error on film and sch at most 1.25 x P0, two APIs.
  temporalRatioMax:1.25,
  // 7. Stars (tools/star-quality.js definitions unchanged), film, sch and
  //    doppler-e1, two APIs: median RMS width <= 1.2 CSS px, median axis ratio
  //    <= 1.3, median sub-pixel variation <= 10 %.
  widthMax:1.2,axisMax:1.3,subpixelMax:.10
  // 8. Cost: tools/large-effect-timing.js, directories A = P0 copy, B =
  //    candidate, film-yaw and physics-yaw: no "regression" verdict.
  // 9. Test suites pass (list in docs/validation/MILKYWAY-2026-11.md); the
  //    two known GPU failures keep their values.
});
const DEFINITIONS=Object.freeze({
  // Relative RMS error of a zone: sqrt(mean_w (Ld-Lr)^2) / mean_w Lr, weights
  // w = cos(declination) (texel solid angle); L = Rec. 709 luminance; galactic
  // latitude of the texel centre by galLB() of index.html. 3x3 box: the
  // longitude wraps, rows are clamped at the poles.
  luminance:[.2126,.7152,.0722],
  // Smoothed luminance for the orientation maximum: the decoded map averaged
  // on a 1 deg grid (solid-angle weighted), then a Gaussian of sigma 5 deg in
  // angle on the sphere (truncated at 3 sigma). The scale matches the bulge
  // (10-20 deg), so dust lanes and star clouds of a few degrees do not move
  // the maximum. Galactic centre: RA 266.4051, Dec -28.936175 (J2000).
  gridDeg:1,smoothSigmaDeg:5,centre:[266.4051,-28.936175],
  // LMC: centre RA 80.894, Dec -69.756; mean luminance within 4 deg against
  // the mean in the annulus 10-15 deg (solid-angle weighted).
  lmc:[80.894,-69.756],lmcDiscDeg:4,lmcAnnulusDeg:[10,15],
  // Star cells: versions and views read by --judge.
  base:'68587f1',candidate:'cand',fallback:'fallback',
  fallbackViews:['film','sch','doppler'],diskViews:['film','sch','doppler'],
  temporalViews:['film','sch'],starViews:['film','sch','doppler-e1'],apis:['webgl2','webgpu']
});

// ---------------------------------------------------------------------------
function galLBFromIndex(){
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const src=html.slice(html.indexOf('const _f32 ='),html.indexOf('function padHalfRows('));
  const ctx=vm.createContext({window:{},atob:s=>Buffer.from(s,'base64').toString('binary')});vm.runInContext(src,ctx);
  return ctx.galLB;
}
const L=(m,i)=>DEFINITIONS.luminance[0]*m[i*3]+DEFINITIONS.luminance[1]*m[i*3+1]+DEFINITIONS.luminance[2]*m[i*3+2];
function smooth3(lumMap,w,h){
  const out=new Float64Array(w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){let s=0;
    for(let dy=-1;dy<=1;dy++){const yy=Math.min(h-1,Math.max(0,y+dy));for(let dx=-1;dx<=1;dx++)s+=lumMap[yy*w+((x+dx+w)%w)];}
    out[y*w+x]=s/9;}
  return out;
}
function fidelity(decoded,reference,w,h,galLB){
  const ld=new Float64Array(w*h),lr=new Float64Array(w*h);
  for(let i=0;i<w*h;i++){ld[i]=L(decoded,i);lr[i]=L(reference,i);}
  const sd=smooth3(ld,w,h),sr=smooth3(lr,w,h);
  const zones={highLatitude:{e:0,r:0,n:0,test:b=>b>30},plane:{e:0,r:0,n:0,test:b=>b<10}};
  for(let y=0;y<h;y++){const dec=90-(y+.5)/h*180,wt=Math.cos(dec*Math.PI/180);
    for(let x=0;x<w;x++){const b=Math.abs(galLB((x+.5)/w*360,dec)[1])*180/Math.PI,i=y*w+x;
      for(const z of Object.values(zones))if(z.test(b)){z.e+=wt*(sd[i]-sr[i])**2;z.r+=wt*sr[i];z.n+=wt;}}}
  const rel=z=>Math.sqrt(z.e/z.n)/(z.r/z.n);
  return {highLatitude:rel(zones.highLatitude),plane:rel(zones.plane)};
}
const vec=(ra,dec)=>{const a=ra*Math.PI/180,d=dec*Math.PI/180;return [Math.cos(d)*Math.cos(a),Math.cos(d)*Math.sin(a),Math.sin(d)];};
const angle=(u,v)=>Math.acos(Math.max(-1,Math.min(1,u[0]*v[0]+u[1]*v[1]+u[2]*v[2])))*180/Math.PI;
function orientation(map,w,h){
  const D=DEFINITIONS,G=D.gridDeg,GW=360/G,GH=180/G,sum=new Float64Array(GW*GH),wsum=new Float64Array(GW*GH);
  for(let y=0;y<h;y++){const dec=90-(y+.5)/h*180,wt=Math.cos(dec*Math.PI/180),gy=Math.min(GH-1,Math.floor((90-dec)/G));
    for(let x=0;x<w;x++){const gx=Math.min(GW-1,Math.floor((x+.5)/w*360/G)),g=gy*GW+gx;sum[g]+=wt*L(map,y*w+x);wsum[g]+=wt;}}
  const cells=[];for(let gy=0;gy<GH;gy++)for(let gx=0;gx<GW;gx++){const g=gy*GW+gx;
    cells.push({ra:(gx+.5)*G,dec:90-(gy+.5)*G,v:sum[g]/wsum[g],w:wsum[g]});}
  for(const c of cells)c.u=vec(c.ra,c.dec);
  const s=D.smoothSigmaDeg,cut=3*s,k=1/(2*s*s);let best=null;
  for(const c of cells){let a=0,b=0;
    for(let gy=Math.max(0,Math.floor((90-c.dec-cut)/G));gy<=Math.min(GH-1,Math.floor((90-c.dec+cut)/G));gy++)
      for(let gx=0;gx<GW;gx++){const q=cells[gy*GW+gx],t=angle(c.u,q.u);if(t>cut)continue;const wt=q.w*Math.exp(-t*t*k);a+=wt*q.v;b+=wt;}
    const v=a/b;if(!best||v>best.v)best={ra:c.ra,dec:c.dec,v};}
  const centreDistance=angle(vec(best.ra,best.dec),vec(...D.centre));
  const ring=(ra,dec)=>{const u=vec(ra,dec);let da=0,dn=0,aa=0,an=0;
    for(let y=0;y<h;y++){const de=90-(y+.5)/h*180;if(Math.abs(de-dec)>D.lmcAnnulusDeg[1]+1)continue;const wt=Math.cos(de*Math.PI/180);
      for(let x=0;x<w;x++){const t=angle(u,vec((x+.5)/w*360,de));const l=L(map,y*w+x);
        if(t<=D.lmcDiscDeg){da+=wt*l;dn+=wt;}else if(t>=D.lmcAnnulusDeg[0]&&t<=D.lmcAnnulusDeg[1]){aa+=wt*l;an+=wt;}}}
    return (da/dn)/(aa/an);};
  // Reporting only: the same LMC test at the position the unflipped map would show.
  return {maximum:{ra:best.ra,dec:best.dec},centreDistanceDeg:centreDistance,lmcContrast:ring(...D.lmc),lmcContrastMirrored:ring((360-D.lmc[0]+180)%360,D.lmc[1])};
}
function fileCriteria(exr,file){
  const B=require('./build-milkyway');
  const read=B.readJs(file),jsBytes=fs.statSync(file).size;
  const reference=B.reduce(B.readSource(exr)),galLB=galLBFromIndex();
  const {width:w,height:h}=read.params;assert.equal(w,B.OUT_W);assert.equal(h,B.OUT_H);
  const f=fidelity(read.map,reference,w,h,galLB),o=orientation(read.map,w,h),C=CRITERIA;
  const verdicts={
    1:f.highLatitude<=C.fidelityHighLatitude&&f.plane<=C.fidelityPlane?'passe':'échoue',
    2:jsBytes<=C.maxBytes?'passe':'échoue',
    3:o.centreDistanceDeg<C.centreMaxDistanceDeg&&o.lmcContrast>=C.lmcContrastMin?'passe':'échoue'};
  const report={tool:'tools/milkyway-quality.js --file',file,format:read.params.format,imageBytes:read.bytes,jsBytes,fidelity:f,orientation:o,criteria:C,verdicts};
  console.log(JSON.stringify(report,(k,v)=>typeof v==='number'?+v.toPrecision(5):v));
  return report;
}

// ---------------------------------------------------------------------------
function judge(){
  const S=require('./star-quality'),D=DEFINITIONS,C=CRITERIA;
  const dir=path.resolve(process.env.DIR||path.join(root,'artifacts/milkyway-2026-11-13/cells'));
  const cell=(view,api,v)=>{const f=path.join(dir,'cells',`matrix-${view}-${api}-${v}.json`);return fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):null;};
  const image=(view,api,v,kind='on')=>{const f=path.join(dir,`matrix-${view}-${api}-${v}-${kind}.png`);return fs.existsSync(f)?S.readPng(f):null;};
  const rmse=(a,b)=>{assert.equal(a.length,b.length);let s=0;for(let i=0;i<a.length;i++){const d=a[i]-b[i];s+=d*d;}return Math.sqrt(s/a.length);};
  const pair=(view,api,va,vb,kind)=>{const a=image(view,api,va,kind),b=image(view,api,vb,kind);return a&&b?rmse(a.rgb,b.rgb):null;};
  const out={4:{},5:{},6:{},7:{},parity:{}},fails=[];
  for(const api of D.apis){
    for(const view of D.fallbackViews){const r=pair(view,api,D.base,D.fallback,'on');out[4][view+'/'+api]=r;if(r===null||r>C.fallbackRmse)fails.push(`4 ${view} ${api}: ${r}`);}
    for(const view of D.diskViews){const r=pair(view,api,D.base,D.candidate,'off');out[5][view+'/'+api]=r;if(r===null||r>C.diskRmse)fails.push(`5 ${view} ${api}: ${r}`);}
    for(const view of D.temporalViews){const a=cell(view,api,D.base),b=cell(view,api,D.candidate);
      const r=a?.temporal&&b?.temporal?{p0:a.temporal.temporalRmse,cand:b.temporal.temporalRmse,ratio:b.temporal.temporalRmse/a.temporal.temporalRmse}:null;
      out[6][view+'/'+api]=r;if(!r||r.ratio>C.temporalRatioMax)fails.push(`6 ${view} ${api}: ${r&&r.ratio}`);}
    for(const view of D.starViews){
      const row=v=>{const c=cell(view,api,v);return c&&c.status==='done'?{isolated:c.rest.isolated,outsideRing:c.rest.outsideRing,width:c.rest.medianRmsWidth,axis:c.rest.medianAxisRatio,
        tracked:c.subpixel?.tracked,subpixel:c.subpixel?.medianVariation}:null;};
      const p0=row(D.base),cand=row(D.candidate);out[7][view+'/'+api]={p0,cand};
      if(!cand){fails.push(`7 ${view} ${api}: missing`);continue;}
      const n=S.DEFINITIONS.minStars;
      if(cand.isolated<n||cand.width>C.widthMax)fails.push(`7 ${view} ${api}: width ${cand.width} (${cand.isolated} isolated)`);
      if(cand.outsideRing<n||cand.axis>C.axisMax)fails.push(`7 ${view} ${api}: axis ${cand.axis} (${cand.outsideRing})`);
      if(!(cand.tracked>=n)||cand.subpixel>C.subpixelMax)fails.push(`7 ${view} ${api}: sub-pixel ${cand.subpixel} (${cand.tracked})`);
    }
  }
  for(const view of [...new Set([...D.fallbackViews,...D.starViews])])for(const v of [D.base,D.candidate,D.fallback]){
    const a=image(view,'webgl2',v),b=image(view,'webgpu',v);if(a&&b)(out.parity[view]||(out.parity[view]={}))[v]=rmse(a.rgb,b.rgb);}
  const verdicts={};for(const k of ['4','5','6','7'])verdicts[k]=fails.some(f=>f.startsWith(k+' '))?'échoue':'passe';
  const report={tool:'tools/milkyway-quality.js --judge',criteria:C,definitions:D,measures:out,fails,verdicts};
  fs.writeFileSync(path.join(dir,'milkyway-judge.json'),JSON.stringify(report,null,1)+'\n');
  console.log(JSON.stringify(report,(k,v)=>typeof v==='number'?+v.toPrecision(5):v,1));
}

// ---------------------------------------------------------------------------
// Startup (reported without threshold): cold starts, each in a new browser,
// of instrumented copies (timers around bakeSky and at the first presented
// frame; the shipped files are not changed).
function instrument(srcDir,dstDir){
  fs.mkdirSync(dstDir,{recursive:true});
  for(const f of ['stars.js','milkyway.js','shaders/glsl/scene.glsl','shaders/wgsl/scene.wgsl']){
    const s=path.join(srcDir,f);if(!fs.existsSync(s))continue;fs.mkdirSync(path.dirname(path.join(dstDir,f)),{recursive:true});fs.copyFileSync(s,path.join(dstDir,f));}
  let html=fs.readFileSync(path.join(srcDir,'index.html'),'utf8');
  const once=(a,b)=>{assert.equal(html.split(a).length,2,'instrumentation anchor: '+a.slice(0,50));html=html.replace(a,b);};
  once('function bakeSky(skyRes, faintOnly = false, deepField = !faintOnly){',
    'function bakeSky(...args){const t0=performance.now(),r=bakeSkyTimed(...args);(window.testBakes||(window.testBakes=[])).push({res:args[0],faintOnly:!!args[1],deepField:args.length>2?!!args[2]:!args[1],start:t0,ms:performance.now()-t0});return r;}\nfunction bakeSkyTimed(skyRes, faintOnly = false, deepField = !faintOnly){');
  once('  requestAnimationFrame(frame);\n  syncCanvasDescription();',
    '  requestAnimationFrame(frame);\n  requestAnimationFrame(()=>{window.testFirstFrame=performance.now();});\n  syncCanvasDescription();');
  fs.writeFileSync(path.join(dstDir,'index.html'),html);
}
async function startup(){
  const H=require('./browser-harness'),F=require('./fixtures');
  const runs=+(process.env.RUNS||10),apis=(process.env.APIS||'webgpu,webgl2').split(','),out=path.resolve(process.env.OUTPUT_DIR);
  const variants={P0:path.resolve(process.env.INPUT_DIR_A),candidate:path.resolve(process.env.INPUT_DIR_B)};
  fs.mkdirSync(out,{recursive:true});
  const dirs={};for(const [k,d] of Object.entries(variants)){dirs[k]=path.join(out,'copies',k);instrument(d,dirs[k]);}
  const rows=[];
  for(const api of apis)for(let i=0;i<runs;i++)for(const k of (i%2?['candidate','P0']:['P0','candidate'])){
    const o={...F.options('browser',{API:api,WIDTH:'1280',HEIGHT:'592',QUALITY:'medium',SAMPLES:'1'}),sourceDir:dirs[k]};
    const run=await H.start(o);
    try{
      const page=await H.openApp(run,o,api,false);
      await page.waitForFunction(()=>window.testFirstFrame>0,null,{timeout:60000});
      const r=await page.evaluate(()=>({firstFrame:window.testFirstFrame,bakes:window.testBakes||[],milkyWay:window.milkyWayStatus||null,
        heap:performance.memory?performance.memory.usedJSHeapSize:null}));
      H.check(page);rows.push({api,variant:k,run:i,...r});
      console.log(JSON.stringify({api,variant:k,run:i,firstFrame:+r.firstFrame.toFixed(1),bakeMs:+r.bakes.reduce((s,b)=>s+b.ms,0).toFixed(1),decodeMs:r.milkyWay&&r.milkyWay.decodeMs}));
    }finally{await run.close();}
  }
  const med=a=>{const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;};
  const summary={};
  for(const api of apis)for(const k of Object.keys(variants)){const r=rows.filter(x=>x.api===api&&x.variant===k);
    summary[api+'/'+k]={runs:r.length,firstFrameMs:med(r.map(x=>x.firstFrame)),bakeTotalMs:med(r.map(x=>x.bakes.reduce((s,b)=>s+b.ms,0))),
      bakes:Object.fromEntries([...new Set(r.flatMap(x=>x.bakes.map(b=>`${b.res}${b.faintOnly?'-faint':''}${b.deepField&&b.faintOnly?'+deep':''}`)))].map(key=>[key,med(r.map(x=>x.bakes.filter(b=>`${b.res}${b.faintOnly?'-faint':''}${b.deepField&&b.faintOnly?'+deep':''}`===key).reduce((s,b)=>s+b.ms,0)))])),
      decodeMs:r[0]?.milkyWay?med(r.map(x=>x.milkyWay.decodeMs??0)):null,milkyWay:r[0]?.milkyWay?.source??null,heapBytes:med(r.map(x=>x.heap||0))};}
  fs.writeFileSync(path.join(out,'startup.json'),JSON.stringify({tool:'tools/milkyway-quality.js --startup',variants,summary,rows},null,1)+'\n');
  console.log(JSON.stringify(summary,null,1));
}

if(require.main===module){
  const a=process.argv.slice(2);
  if(a[0]==='--file'){assert(a[1],'EXR path required');fileCriteria(path.resolve(a[1]),path.resolve(a[2]||path.join(root,'milkyway.js')));}
  else if(a[0]==='--judge')judge();
  else if(a[0]==='--startup')startup().catch(e=>{console.error(e);process.exitCode=1;});
  else{console.error('usage: --file <exr> [milkyway.js] | --judge | --startup');process.exitCode=2;}
}
module.exports={CRITERIA,DEFINITIONS,fidelity,orientation,smooth3};
