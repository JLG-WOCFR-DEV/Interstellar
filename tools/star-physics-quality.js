#!/usr/bin/env node
'use strict';
// AM8.b: catalogue stars as points in the Physique look. Judges the cells that
// tools/star-quality.js renders into one directory (CPU only).
// Rendering (GPU, through Portly, one job at a time), into one directory:
//   OUTPUT_DIR=artifacts/stars-2026-11-11/physics VERSIONS=661d857 VIEWS=doppler-e1,doppler node tools/star-quality.js
//   OUTPUT_DIR=... VERSIONS=b5cceb4 VIEWS=film,sch,doppler,doppler-e1 HIGH_VIEWS=doppler node tools/star-quality.js
//   OUTPUT_DIR=... SOURCE_DIR=<candidate copy> VERSIONS=p1 VIEWS=... HIGH_VIEWS=doppler node tools/star-quality.js
// Judgement: DIR=artifacts/stars-2026-11-11/physics node tools/star-physics-quality.js
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const Q=require('./star-quality');

// ---------------------------------------------------------------------------
// Criteria fixed on 12 November 2026 before the first real render. Do not change.
// Reference "before": P0 = b5cceb4. All criteria are mandatory: a candidate
// failing one is not ported and the renderer stays exactly at P0.
const CRITERIA=Object.freeze({
  // 1. Physique measurement view, WebGL2 and WebGPU: median RMS width
  //    <= 1.2 CSS px; median axis ratio <= 1.3 (outside the Einstein ring);
  //    median sub-pixel variation <= 10 %; at least 30 isolated stars (and 30
  //    outside the ring, 30 tracked sub-pixel stars), else "not judged" = fail.
  widthMax:1.2,axisMax:1.3,subpixelMax:.10,minStars:30,
  // 2. Temporal error of the measurement view <= 1.05 x P0's, same view, both APIs.
  temporalVsP0:1.05,
  // 3. Stars-off images (disk only) identical to P0, RMSE 0, the three matrix
  //    views (and the measurement view), both APIs; test-gpu-disk.js passes
  //    with the same values as P0 (recorded from its own job).
  offRmse:0,
  // 4. Cinema unchanged: film and sch with stars on identical to P0, RMSE 0, both APIs.
  cinemaRmse:0,
  // 5. Far from the hole the total sky brightness is kept: mean linear display
  //    luminance of the candidate in the energy region (DEFINITIONS) within
  //    +/- 5 % of P0's, measurement view, both APIs.
  energyRelative:.05,
  // 6. WebGL2/WebGPU RMSE of the Physique rest image (doppler and measurement
  //    view) at most 1 % above P0's.
  parityRelative:.01
  // 7. tools/large-effect-timing.js, folders mode, A = copy of P0, B = the
  //    candidate, view physics-yaw: no "regression" verdict (an invalid
  //    campaign may be rerun once, unchanged; both are reported).
  // 8. check, lint, npm test, test:sky, test:star-points, test:star-footprint,
  //    test:star-quality, then on Metal test:browser, test:compare and
  //    test-gpu-orientation pass; test-gpu-physics and test-gpu-kerr give the
  //    same values as P0 (two known, classified failures).
  //    (7 and 8 are recorded from their own jobs, not computed here.)
});
// Definitions fixed before the first render.
const DEFINITIONS=Object.freeze({
  measureView:'doppler-e1',physicsViews:['doppler','doppler-e1'],cinemaViews:['film','sch'],
  offViews:['film','sch','doppler','doppler-e1'],apis:['webgl2','webgpu'],
  base:'b5cceb4',reference:'661d857',
  // Energy region: the left 20 % of the width (x 0-255 of 1280), full height,
  // minus P0's disk and shadow masks (star-quality.js definitions: stars-off
  // render > 3/255 dilated by 6 px; angle < 1.15 x the shadow). Mean of the
  // linear luminance (sRGB decoded, Rec. 709 weights) of the 16-sample rest
  // image. Far from the hole the lens only moves stars there.
  energyRegion:{x0:0,x1:256,y0:0,y1:592},
  // Parity: RMSE (8-bit codes, all channels) between the WebGL2 and WebGPU rest
  // images of the same version and view (as star-depth-quality.js).
  // Images: High 2000x924 doppler WebGPU at app defaults, P0 | candidate, and
  // x4 crops of the left edge (star-quality edgeCrop rule: 250x125 px at 10 %
  // of the height).
  highView:'doppler'
});
// The one candidate, described before it is measured (SOURCE_DIR copy label).
const VARIANTS=Object.freeze({
  '661d857':'661d857 (étoiles texturées)',
  b5cceb4:'P0 — b5cceb4 (AM8.c : points en Cinéma seul)',
  p1:'P1 — points du catalogue en Physique : même loi d\'éclat et même plafond que le Cinéma, ' +
    'échantillonnage Physique du ciel inchangé pour le fond (Voie lactée + deepStars(), sans le catalogue) et pour le repli non résolu (ciel complet)'
});

const root=path.join(__dirname,'..');
const DIR=path.resolve(process.env.DIR||path.join(root,'artifacts/stars-2026-11-11/physics'));
const name=(part,view,api,version)=>`${part}-${view}-${api}-${version}`;
function cell(view,api,version,part='matrix'){
  const f=path.join(DIR,'cells',name(part,view,api,version)+'.json');
  if(!fs.existsSync(f))return null;const c=JSON.parse(fs.readFileSync(f,'utf8'));return c.status==='done'?c:null;
}
function image(view,api,version,kind='on',part='matrix'){
  const f=path.join(DIR,name(part,view,api,version)+'-'+kind+'.png');return fs.existsSync(f)?Q.readPng(f):null;
}
function rmse(a,b){assert.equal(a.length,b.length);let s=0;for(let i=0;i<a.length;i++){const d=a[i]-b[i];s+=d*d;}return Math.sqrt(s/a.length);}
const LIN=new Float64Array(256);for(let i=0;i<256;i++){const c=i/255;LIN[i]=c<=.04045?c/12.92:((c+.055)/1.055)**2.4;}
// Mean linear luminance in the energy region, outside the P0 masks.
function regionEnergy(img,mask){
  const {x0,x1,y0,y1}=DEFINITIONS.energyRegion;let s=0,n=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const p=y*img.w+x;if(mask[p])continue;
    s+=.2126*LIN[img.rgb[p*3]]+.7152*LIN[img.rgb[p*3+1]]+.0722*LIN[img.rgb[p*3+2]];n++;}
  return {mean:s/n,pixels:n};
}
function cropK(img,{x,y,w,h},k=4){const o=new Uint8Array(w*k*h*k*3);
  for(let yy=0;yy<h*k;yy++)for(let xx=0;xx<w*k;xx++){const s=((y+Math.floor(yy/k))*img.w+x+Math.floor(xx/k))*3,d=(yy*w*k+xx)*3;o[d]=img.rgb[s];o[d+1]=img.rgb[s+1];o[d+2]=img.rgb[s+2];}
  return {rgb:o,w:w*k,h:h*k};}
function row(panels,gap=8){const h=panels[0].h,W=panels.reduce((s,p)=>s+p.w,0)+gap*(panels.length-1),o=new Uint8Array(W*h*3).fill(40);
  let x0=0;for(const p of panels){assert.equal(p.h,h);for(let y=0;y<h;y++)o.set(p.rgb.subarray(y*p.w*3,(y+1)*p.w*3),(y*W+x0)*3);x0+=p.w+gap;}
  return {rgb:o,w:W,h};}
function save(file,img){const f=path.join(DIR,file+'.png');fs.writeFileSync(f,Q.png(img.rgb,img.w,img.h));return f;}

function judge(){
  const D=DEFINITIONS,C=CRITERIA,cands=(process.env.CANDIDATES||'p1').split(',').filter(Boolean);
  const all=[D.reference,D.base,...cands],table=[];
  for(const view of [...D.cinemaViews,...D.physicsViews])for(const api of D.apis)for(const v of all){
    const c=cell(view,api,v);if(!c)continue;
    const r={view,api,version:v,temporal:c.temporal?.temporalRmse,width:c.rest.medianRmsWidth,widthEdge:c.rest.edge.medianRmsWidth,axis:c.rest.medianAxisRatio,
      subpixel:c.subpixel?.medianVariation,subpixelP90:c.subpixel?.p90Variation,subpixelTracked:c.subpixel?.tracked,
      detected:c.rest.detected,isolated:c.rest.isolated,outsideRing:c.rest.outsideRing,peakQuantiles:c.rest.peakCodeQuantiles};
    const p0=cell(view,api,D.base);if(p0&&r.temporal)r.temporalVsP0=r.temporal/p0.temporal.temporalRmse;
    const old=cell(view,api,D.reference);if(old&&r.temporal)r.temporalVs661d857=r.temporal/old.temporal.temporalRmse;
    table.push(r);
  }
  // Energy region, with P0's masks (disk and shadow) for every version.
  const energy={};
  for(const view of D.physicsViews)for(const api of D.apis){
    const off=image(view,api,D.base,'off');if(!off)continue;
    const g=Q.geometry(off.w,off.h),probe=Q.analyse(off.rgb,off.w,off.h,off.rgb,g).masks,mask=new Uint8Array(off.w*off.h);
    for(let p=0;p<mask.length;p++)mask[p]=probe.disk[p]||probe.shadow[p];
    for(const v of all){const on=image(view,api,v);if(on)((energy[view]||(energy[view]={}))[api]||(energy[view][api]={}))[v]=regionEnergy(on,mask);}
  }
  const parity={};
  for(const view of [...D.cinemaViews,...D.physicsViews])for(const v of all){const a=image(view,'webgl2',v),b=image(view,'webgpu',v);if(a&&b)(parity[view]||(parity[view]={}))[v]=rmse(a.rgb,b.rgb);}
  const identity={};
  for(const v of cands)for(const api of D.apis){
    const out={};
    for(const view of D.offViews){const a=image(view,api,D.base,'off'),b=image(view,api,v,'off');if(a&&b)out['off-'+view]=rmse(a.rgb,b.rgb);}
    for(const view of D.cinemaViews){const a=image(view,api,D.base),b=image(view,api,v);if(a&&b)out['on-'+view]=rmse(a.rgb,b.rgb);}
    for(const view of D.physicsViews){const a=image(view,api,D.base),b=image(view,api,v);if(a&&b)out['on-'+view]=rmse(a.rgb,b.rgb);}
    (identity[v]||(identity[v]={}))[api]=out;
  }
  const verdicts={};
  for(const v of cands){
    const fails=[],detail={};
    for(const api of D.apis){
      const k=`${D.measureView}/${api}`,r=table.find(t=>t.view===D.measureView&&t.api===api&&t.version===v),h=table.find(t=>t.view===D.measureView&&t.api===api&&t.version===D.base);
      if(!r){fails.push(`1 ${k}: missing cell`);continue;}
      detail[k]={isolated:r.isolated,outsideRing:r.outsideRing,subpixelTracked:r.subpixelTracked,width:r.width,axis:r.axis,subpixel:r.subpixel,temporalVsP0:r.temporalVsP0};
      if(!(r.isolated>=C.minStars&&r.outsideRing>=C.minStars&&r.subpixelTracked>=C.minStars))fails.push(`1 ${k}: not judged (${r.isolated} isolated, ${r.outsideRing} outside the ring, ${r.subpixelTracked} tracked)`);
      if(!(r.width<=C.widthMax))fails.push(`1 ${k}: width ${Number(r.width).toFixed(3)}`);
      if(!(r.axis<=C.axisMax))fails.push(`1 ${k}: axis ${Number(r.axis).toFixed(3)}`);
      if(!(r.subpixel<=C.subpixelMax))fails.push(`1 ${k}: subpixel ${(100*r.subpixel).toFixed(1)} %`);
      if(!h||r.temporalVsP0===undefined)fails.push(`2 ${k}: missing temporal`);
      else if(!(r.temporalVsP0<=C.temporalVsP0))fails.push(`2 ${k}: temporal ${r.temporalVsP0.toFixed(3)} x P0`);
      const id=identity[v]?.[api]||{};
      for(const view of D.offViews){const x=id['off-'+view];if(x===undefined)fails.push(`3 ${api}: no off-${view}`);else if(x>C.offRmse)fails.push(`3 ${api} off-${view}: RMSE ${x.toFixed(4)}`);}
      for(const view of D.cinemaViews){const x=id['on-'+view];if(x===undefined)fails.push(`4 ${api}: no ${view}`);else if(x>C.cinemaRmse)fails.push(`4 ${api} ${view}: RMSE ${x.toFixed(4)}`);}
      const e=energy[D.measureView]?.[api];
      if(!e?.[v]||!e?.[D.base])fails.push(`5 ${api}: missing energy`);
      else{const ratio=e[v].mean/e[D.base].mean;detail['energy/'+api]=ratio;if(Math.abs(ratio-1)>C.energyRelative)fails.push(`5 ${api}: energy x ${ratio.toFixed(4)}`);}
    }
    for(const view of D.physicsViews){const p=parity[view]||{};
      if(p[v]===undefined||p[D.base]===undefined)fails.push(`6 ${view}: missing parity`);
      else{detail['parity/'+view]=p[v]/p[D.base];if(p[v]>p[D.base]*(1+C.parityRelative))fails.push(`6 ${view}: parity ${p[v].toFixed(4)} vs P0 ${p[D.base].toFixed(4)}`);}}
    verdicts[v]={pass:!fails.length,fails,detail};
  }
  // Images: High doppler WebGPU at app defaults, P0 | chosen, and x4 left-edge crops.
  const images=[],chosen=process.env.CHOSEN||cands[0];
  const pair=[D.base,chosen].map(v=>image(D.highView,'webgpu',v,'on','high'));
  if(pair.every(Boolean)){
    images.push(save(`physics-high-${D.highView}-webgpu-${D.base}_${chosen}`,row(pair)));
    const edge={x:0,y:Math.round(pair[0].h*.10),w:250,h:125};
    images.push(save(`physics-crop4-edge-high-${D.highView}-webgpu-${D.base}_${chosen}`,row(pair.map(i=>cropK(i,edge)))));
  }
  const high={};for(const v of all){const c=cell(D.highView,'webgpu',v,'high');if(c)high[v]={detected:c.rest.detected,isolated:c.rest.isolated,width:c.rest.medianRmsWidth,axis:c.rest.medianAxisRatio,widthEdge:c.rest.edge.medianRmsWidth};}
  const f=(x,d=3)=>x===undefined||x===null||Number.isNaN(x)?'—':Number(x).toFixed(d);
  console.log('view api version | temporal (x P0, x 661d857) | width axis subpixel (p90) | detected isolated outRing tracked');
  for(const r of table)console.log(`${r.view} ${r.api} ${r.version} | ${f(r.temporal)} (${f(r.temporalVsP0)}, ${f(r.temporalVs661d857)}) | ${f(r.width)} ${f(r.axis)} ${f(r.subpixel)} (${f(r.subpixelP90)}) | ${r.detected} ${r.isolated} ${r.outsideRing} ${r.subpixelTracked}`);
  console.log(JSON.stringify({energy,parity,identity,high,verdicts,images},null,1));
  fs.writeFileSync(path.join(DIR,'physics-report.json'),JSON.stringify({tool:'tools/star-physics-quality.js',criteria:C,definitions:D,variants:VARIANTS,
    table,energy,parity,identity,high,verdicts,images},null,1)+'\n');
}
if(require.main===module)judge();
module.exports={CRITERIA,DEFINITIONS,VARIANTS};
