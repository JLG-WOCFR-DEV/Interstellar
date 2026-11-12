#!/usr/bin/env node
'use strict';
// AM8.c: draw catalogue stars fainter than V 6 as points. Judges candidates
// rendered by star-quality.js into one directory, and measures the point
// atlas and the CPU sky bake of each source copy.
// Rendering (GPU, through Portly, one job at a time), into one directory:
//   OUTPUT_DIR=artifacts/stars-2026-11-11/deep SOURCE_DIR=<copy> VERSIONS=<label> node tools/star-quality.js
//   OUTPUT_DIR=artifacts/stars-2026-11-11/deep VERSIONS=661d857 VIEWS=film,sch node tools/star-quality.js
// Atlas and bake timing (CPU): SOURCES=n0=<dir>,m7=<dir>,m8=<dir> node tools/star-depth-quality.js --bake
// Judgement (CPU): DIR=artifacts/stars-2026-11-11/deep node tools/star-depth-quality.js
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const Q=require('./star-quality');

// ---------------------------------------------------------------------------
// Criteria fixed on 12 November 2026 before the first render. Do not change.
const CRITERIA=Object.freeze({
  // Mandatory (a candidate failing one is not ported):
  // 1. Temporal error (star-quality method, 2x reference) <= 1.02 x N0's,
  //    film and sch, both APIs.
  temporalVsN0:1.02,
  // 2. Median RMS width <= N0 + 0.02 px; median axis ratio <= 1.3; median
  //    sub-pixel variation <= 10 %; film and sch, both APIs.
  widthSlack:.02,axisMax:1.3,subpixelMax:.10,
  // 3. No catalogue star lost through the target magnitude (tools/stars.8.json
  //    magnitudes; the counts are checked against the file).
  catalogue:{m7:{mag:7,count:15544},m8:{mag:8,count:41411}},
  // 4. Stars-off images (disk only) identical to N0, three views, both APIs;
  //    Physique view (doppler) identical to N0.
  offRmse:0,physicsRmse:0,
  // 5. WebGL2/WebGPU RMSE of the rest image at most 1 % above N0's (film, sch).
  parityRelative:.01,
  // 6. Production atlas <= 6 MiB; CPU bake of sky and atlas, median of 9 Node
  //    runs, at most +25 % or +150 ms over N0 (the larger), same job.
  atlasMaxBytes:6291456,bakeRuns:9,bakeRelative:.25,bakeAbsoluteMs:150,
  // 7. tools/large-effect-timing.js, folders mode, A = N0, B = candidate: no
  //    "regression" verdict (an invalid campaign may be rerun once, unchanged).
  // 8. check, lint, npm test, test:sky, test:star-points, test:star-footprint,
  //    test:star-quality, test:browser and test:compare on Metal pass.
  //    (7 and 8 are recorded from their own jobs, not computed here.)
});
// Batch targets: reported pass or fail, never blocking.
const TARGETS=Object.freeze({
  temporalVs661d857:1.05,   // temporal error <= 1.05 x 661d857's
  widthCssPx:1.2,           // median RMS width, Medium matrix and the High 2000x924 film capture
  subpixelP90:'report'      // 90th percentile of the sub-pixel variation, before and after
});
// Definitions fixed before the first render.
const DEFINITIONS=Object.freeze({
  views:['film','sch'],apis:['webgl2','webgpu'],physicsView:'doppler',
  base:'n0',reference:'661d857',
  // Parity: RMSE (8-bit codes, all channels) between the WebGL2 and WebGPU rest
  // images of the same variant and view (as tools/sky-grain-quality.js).
  // Images: High 2000x924 film WebGPU; x4 crops of the left edge (star-quality
  // edgeCrop rule) and of the Milky Way right of the disk (250x125 px).
  milkyWayCrop:{x:1720,y:180,w:250,h:125},
  // Bake: one fresh same-realm factory per run (caches empty), timing
  // bakeStarPoints() + bakeSky(1024, faint layer) + bakeSky(1024) (the
  // default full sky), sources interleaved run by run.
  skyRes:1024
});
// Candidates, described before they are measured (labels of SOURCE_DIR copies).
const VARIANTS=Object.freeze({
  '661d857':'661d857 (étoiles texturées)',
  n0:'N0 — arbre de travail avant AM8.c (6a91705 sans grain)',
  'n0-cap':'Diagnostic : N0 avec une capacité de cellule suffisante (aucune entrée coupée), deepStars() gardé',
  m7:'M7 — points du catalogue jusqu\'à V 7 (+ demi-pas de codage), deepStars() retiré de l\'atlas, capacité sans coupure',
  m8:'M8 — points du catalogue jusqu\'à V 8 (+ demi-pas de codage), deepStars() retiré de l\'atlas, capacité sans coupure'
});

const root=path.join(__dirname,'..');
const DIR=path.resolve(process.env.DIR||path.join(root,'artifacts/stars-2026-11-11/deep'));
const name=(part,view,api,version)=>`${part}-${view}-${api}-${version}`;
function cell(view,api,version,part='matrix'){
  const f=path.join(DIR,'cells',name(part,view,api,version)+'.json');
  if(!fs.existsSync(f))return null;const c=JSON.parse(fs.readFileSync(f,'utf8'));return c.status==='done'?c:null;
}
function image(view,api,version,kind='on',part='matrix'){
  const f=path.join(DIR,name(part,view,api,version)+'-'+kind+'.png');return fs.existsSync(f)?Q.readPng(f):null;
}
function rmse(a,b){assert.equal(a.length,b.length);let s=0;for(let i=0;i<a.length;i++){const d=a[i]-b[i];s+=d*d;}return Math.sqrt(s/a.length);}
function cropK(img,{x,y,w,h},k=4){const o=new Uint8Array(w*k*h*k*3);
  for(let yy=0;yy<h*k;yy++)for(let xx=0;xx<w*k;xx++){const s=((y+Math.floor(yy/k))*img.w+x+Math.floor(xx/k))*3,d=(yy*w*k+xx)*3;o[d]=img.rgb[s];o[d+1]=img.rgb[s+1];o[d+2]=img.rgb[s+2];}
  return {rgb:o,w:w*k,h:h*k};}
function row(panels,gap=8){const h=panels[0].h,W=panels.reduce((s,p)=>s+p.w,0)+gap*(panels.length-1),o=new Uint8Array(W*h*3).fill(40);
  let x0=0;for(const p of panels){assert.equal(p.h,h);for(let y=0;y<h;y++)o.set(p.rgb.subarray(y*p.w*3,(y+1)*p.w*3),(y*W+x0)*3);x0+=p.w+gap;}
  return {rgb:o,w:W,h};}
function save(file,img){const f=path.join(DIR,file+'.png');fs.writeFileSync(f,Q.png(img.rgb,img.w,img.h));return f;}

// ---------------------------------------------------------------------------
// Atlas and bake (CPU).
const fromHalf=n=>{const e=(n>>>10)&31,m=n&1023;return (n&32768?-1:1)*(e?1+m/1024:m/1024)*2**(e?e-15:-14);};
function factory(dir){
  const html=fs.readFileSync(path.join(dir,'index.html'),'utf8'),window={};
  Function('window',fs.readFileSync(path.join(dir,'stars.js'),'utf8'))(window);
  const code=html.slice(html.indexOf('const _f32 ='),html.indexOf('function padHalfRows('));
  return Function('window','atob',code+'\nreturn {bakeStarPoints,bakeSky};')(window,s=>Buffer.from(s,'base64').toString('binary'));
}
// Every catalogue star of tools/stars.8.json through `mag` must have an entry
// at its own position in its own cell of the atlas (stars.js keeps the file
// order: build-stars.js skips no star of this catalogue).
function catalogueCoverage(atlas,mag){
  const feats=JSON.parse(fs.readFileSync(path.join(root,'tools/stars.8.json'),'utf8')).features;
  const window={};Function('window',fs.readFileSync(path.join(root,'stars.js'),'utf8'))(window);
  const bin=Buffer.from(window.STARS_B64,'base64');assert.equal(bin.length/6,feats.length,'stars.js holds every catalogue star');
  let through=0,lost=0;
  for(let i=0;i<feats.length;i++){
    if(!(parseFloat(feats[i].properties.mag)<=mag))continue;through++;
    const o=i*6,x=((bin[o]<<8)|bin[o+1])/65536*512,y=(1-((bin[o+2]<<8)|bin[o+3])/65536)*256;
    const cx=Math.floor(x),cy=Math.min(255,Math.floor(y)),c=cy*512+cx,count=fromHalf(atlas.data[c*4+2]);
    let found=false;
    if(count){const base=fromHalf(atlas.data[c*4+1])*512+fromHalf(atlas.data[c*4]);
      for(let k=0;k<count&&!found;k++){const e=(base+k)*4;
        if(Math.abs(fromHalf(atlas.data[e])-(x-cx))<2e-3&&Math.abs(fromHalf(atlas.data[e+1])-(y-cy))<2e-3)found=true;}}
    if(!found)lost++;
  }
  return {through,lost};
}
function atlasStats(atlas){
  let maxCount=0;for(let c=0;c<512*256;c++)maxCount=Math.max(maxCount,fromHalf(atlas.data[c*4+2]));
  return {points:atlas.points,crowdedCells:atlas.crowdedCells,missingPoints:atlas.missingPoints,
    packedCount:atlas.packedCount,maxCellCount:maxCount,w:atlas.w,h:atlas.h,bytes:atlas.data.byteLength};
}
function bake(){
  const sources=(process.env.SOURCES||'').split(',').filter(Boolean).map(s=>{const [label,dir]=s.split('=');return {label,dir:path.resolve(dir)};});
  assert(sources.length,'SOURCES=label=dir,...');
  const out={atlas:{},coverage:{},bakeMs:{}};
  for(const s of sources){
    const f=factory(s.dir),atlas=f.bakeStarPoints();out.atlas[s.label]=atlasStats(atlas);
    out.coverage[s.label]=Object.fromEntries(Object.entries(CRITERIA.catalogue).map(([k,v])=>[k,catalogueCoverage(atlas,v.mag)]));
    console.log(JSON.stringify({label:s.label,atlas:out.atlas[s.label],coverage:out.coverage[s.label]}));
    out.bakeMs[s.label]=[];
  }
  for(let r=0;r<CRITERIA.bakeRuns;r++)for(const s of (r%2?[...sources].reverse():sources)){
    const f=factory(s.dir),t0=process.hrtime.bigint();
    const atlas=f.bakeStarPoints();f.bakeSky(DEFINITIONS.skyRes,atlas.points>0);f.bakeSky(DEFINITIONS.skyRes);
    out.bakeMs[s.label].push(Number(process.hrtime.bigint()-t0)/1e6);
  }
  const med=a=>{const s=[...a].sort((x,y)=>x-y);return s[s.length>>1];};
  out.bakeSummary=Object.fromEntries(Object.entries(out.bakeMs).map(([k,a])=>[k,{median:med(a),min:Math.min(...a),max:Math.max(...a)}]));
  console.log(JSON.stringify({bakeSummary:out.bakeSummary,bakeMs:out.bakeMs}));
  fs.mkdirSync(DIR,{recursive:true});
  fs.writeFileSync(path.join(DIR,process.env.BAKE_FILE||'bake-report.json'),JSON.stringify({tool:'tools/star-depth-quality.js --bake',criteria:CRITERIA,definitions:DEFINITIONS,sources,measuredAt:new Date().toISOString(),...out},null,1)+'\n');
}

// ---------------------------------------------------------------------------
function judge(){
  const D=DEFINITIONS,C=CRITERIA,T=TARGETS,cands=(process.env.CANDIDATES||'m7,m8').split(',').filter(Boolean);
  const all=[D.reference,D.base,'n0-cap',...cands],table=[];
  for(const view of [...D.views,D.physicsView])for(const api of D.apis)for(const v of all){
    const c=cell(view,api,v);if(!c)continue;
    const r={view,api,version:v,temporal:c.temporal?.temporalRmse,width:c.rest.medianRmsWidth,axis:c.rest.medianAxisRatio,
      subpixel:c.subpixel?.medianVariation,subpixelP90:c.subpixel?.p90Variation,subpixelTracked:c.subpixel?.tracked,detected:c.rest.detected,isolated:c.rest.isolated};
    const n0=cell(view,api,D.base);if(n0&&r.temporal)r.temporalVsN0=r.temporal/n0.temporal.temporalRmse;
    const old=cell(view,api,D.reference);if(old&&r.temporal)r.temporalVs661d857=r.temporal/old.temporal.temporalRmse;
    table.push(r);
  }
  const high={};for(const v of all){const c=cell('film','webgpu',v,'high');if(c)high[v]={detected:c.rest.detected,isolated:c.rest.isolated,width:c.rest.medianRmsWidth,axis:c.rest.medianAxisRatio,widthEdge:c.rest.edge.medianRmsWidth};}
  const parity={};
  for(const view of [...D.views,D.physicsView])for(const v of all){const a=image(view,'webgl2',v),b=image(view,'webgpu',v);if(a&&b)(parity[view]||(parity[view]={}))[v]=rmse(a.rgb,b.rgb);}
  const identity={};
  for(const v of ['n0-cap',...cands])for(const api of D.apis){
    const out={};
    for(const view of [...D.views,D.physicsView]){const a=image(view,api,D.base,'off'),b=image(view,api,v,'off');if(a&&b)out['off-'+view]=rmse(a.rgb,b.rgb);}
    const pa=image(D.physicsView,api,D.base),pb=image(D.physicsView,api,v);if(pa&&pb)out['physics-on']=rmse(pa.rgb,pb.rgb);
    (identity[v]||(identity[v]={}))[api]=out;
  }
  const bakeFile=path.join(DIR,'bake-report.json'),bakeReport=fs.existsSync(bakeFile)?JSON.parse(fs.readFileSync(bakeFile,'utf8')):null;
  const verdicts={};
  for(const v of cands){
    const fails=[],detail={};
    for(const view of D.views)for(const api of D.apis){
      const k=`${view}/${api}`,r=table.find(t=>t.view===view&&t.api===api&&t.version===v),h=table.find(t=>t.view===view&&t.api===api&&t.version===D.base);
      if(!r||!h||r.temporalVsN0===undefined){fails.push(k+': missing cell');continue;}
      detail[k]={temporalVsN0:r.temporalVsN0,dWidth:r.width-h.width,axis:r.axis,subpixel:r.subpixel};
      if(r.temporalVsN0>C.temporalVsN0)fails.push(`1 ${k}: temporal ${r.temporalVsN0.toFixed(3)} x N0`);
      if(!(r.width-h.width<=C.widthSlack))fails.push(`2 ${k}: width +${(r.width-h.width).toFixed(3)}`);
      if(!(r.axis<=C.axisMax))fails.push(`2 ${k}: axis ${r.axis.toFixed(3)}`);
      if(!(r.subpixel<=C.subpixelMax))fails.push(`2 ${k}: subpixel ${(100*r.subpixel).toFixed(1)} %`);
    }
    const cov=bakeReport?.coverage?.[v]?.[v];
    if(!cov)fails.push('3: no coverage');else{detail.coverage=cov;
      if(cov.through!==C.catalogue[v].count)fails.push(`3: ${cov.through} catalogue stars through V ${C.catalogue[v].mag}, expected ${C.catalogue[v].count}`);
      if(cov.lost)fails.push(`3: ${cov.lost} catalogue stars lost`);}
    for(const api of D.apis){const id=identity[v]?.[api]||{};
      for(const view of [...D.views,D.physicsView]){if(id['off-'+view]===undefined)fails.push(`4 ${api}: no off-${view}`);else if(id['off-'+view]>C.offRmse)fails.push(`4 ${api} off-${view}: RMSE ${id['off-'+view].toFixed(4)}`);}
      if(id['physics-on']===undefined)fails.push(`4 ${api}: no physics image`);else if(id['physics-on']>C.physicsRmse)fails.push(`4 ${api} physics: RMSE ${id['physics-on'].toFixed(4)}`);
    }
    for(const view of D.views){const p=parity[view]||{};
      if(p[v]===undefined||p[D.base]===undefined)fails.push(`5 ${view}: missing parity`);
      else{detail['parity/'+view]=p[v]/p[D.base];if(p[v]>p[D.base]*(1+C.parityRelative))fails.push(`5 ${view}: parity ${p[v].toFixed(4)} vs N0 ${p[D.base].toFixed(4)}`);}}
    const at=bakeReport?.atlas?.[v],bk=bakeReport?.bakeSummary;
    if(!at||!bk?.[v]||!bk?.[D.base])fails.push('6: no bake report');else{
      detail.atlas=at;detail.bake={candidate:bk[v].median,n0:bk[D.base].median};
      if(at.bytes>C.atlasMaxBytes)fails.push(`6: atlas ${at.bytes} bytes`);
      const limit=bk[D.base].median+Math.max(C.bakeRelative*bk[D.base].median,C.bakeAbsoluteMs);detail.bake.limit=limit;
      if(bk[v].median>limit)fails.push(`6: bake ${bk[v].median.toFixed(0)} ms > ${limit.toFixed(0)} ms`);}
    const targets={temporalVs661d857:{},width:{},subpixelP90:{}};
    for(const view of D.views)for(const api of D.apis){const r=table.find(t=>t.view===view&&t.api===api&&t.version===v);if(!r)continue;
      targets.temporalVs661d857[`${view}/${api}`]=r.temporalVs661d857;targets.width[`${view}/${api}`]=r.width;targets.subpixelP90[`${view}/${api}`]=r.subpixelP90;}
    targets.width['high/film/webgpu']=high[v]?.width;
    targets.pass={temporal:Object.values(targets.temporalVs661d857).every(x=>x<=T.temporalVs661d857),
      width:Object.values(targets.width).every(x=>x<=T.widthCssPx)};
    verdicts[v]={pass:!fails.length,fails,detail,targets};
  }
  // Images: High film WebGPU, 661d857 | N0 | chosen, and x4 crops.
  const images=[],chosen=process.env.CHOSEN;
  if(chosen){
    const trio=[D.reference,D.base,chosen].map(v=>image('film','webgpu',v,'on','high'));
    if(trio.every(Boolean)){
      images.push(save(`deep-high-film-webgpu-${[D.reference,D.base,chosen].join('_')}`,row(trio)));
      const edge=(({x,y,w,h})=>({x,y,w,h}))(Object.assign({x:0,y:Math.round(trio[0].h*.10),w:250,h:125}));
      images.push(save(`deep-crop4-edge-high-film-webgpu-${[D.reference,D.base,chosen].join('_')}`,row(trio.map(i=>cropK(i,edge)))));
      images.push(save(`deep-crop4-milkyway-high-film-webgpu-${[D.reference,D.base,chosen].join('_')}`,row(trio.map(i=>cropK(i,D.milkyWayCrop)))));
    }
  }
  const f=(x,d=3)=>x===undefined||x===null||Number.isNaN(x)?'—':Number(x).toFixed(d);
  console.log('view api version | temporal (x N0, x 661d857) | width axis subpixel (p90) | detected isolated');
  for(const r of table)console.log(`${r.view} ${r.api} ${r.version} | ${f(r.temporal)} (${f(r.temporalVsN0)}, ${f(r.temporalVs661d857)}) | ${f(r.width)} ${f(r.axis)} ${f(r.subpixel)} (${f(r.subpixelP90)}) | ${r.detected} ${r.isolated}`);
  console.log(JSON.stringify({high,parity,identity,verdicts,images},null,1));
  fs.writeFileSync(path.join(DIR,'deep-report.json'),JSON.stringify({tool:'tools/star-depth-quality.js',criteria:C,targets:T,definitions:D,variants:VARIANTS,
    table,high,parity,identity,bake:bakeReport&&{atlas:bakeReport.atlas,coverage:bakeReport.coverage,bakeSummary:bakeReport.bakeSummary},verdicts,images},null,1)+'\n');
}
if(require.main===module){if(process.argv.includes('--bake'))bake();else judge();}
module.exports={CRITERIA,TARGETS,DEFINITIONS,VARIANTS};
