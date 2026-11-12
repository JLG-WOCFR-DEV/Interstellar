#!/usr/bin/env node
'use strict';
// AM8, sky grain: judge grain variants from cells rendered by star-quality.js.
// Rendering (GPU, one job at a time, through Portly), into one directory:
//   OUTPUT_DIR=artifacts/stars-2026-11-11/grain PARTS=matrix VERSIONS=661d857,6a91705 node tools/star-quality.js
//   OUTPUT_DIR=... PARTS=matrix SOURCE_DIR=<copy> VERSIONS=<label> node tools/star-quality.js
// Judgement (CPU only): DIR=artifacts/stars-2026-11-11/grain CANDIDATES=c1,c2,c3 [CHOSEN=c2] node tools/sky-grain-quality.js
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const Q=require('./star-quality');

// ---------------------------------------------------------------------------
// Criteria fixed on 11 November 2026 before the first render. Do not change.
const CRITERIA=Object.freeze({
  // 1. Temporal error (star-quality method, 2x reference) at most 1.05 x that
  //    of HEAD without grain, film and sch, both APIs.
  temporalVsNoGrain:1.05,
  // 2. At rest, the candidate keeps at least half the fine contrast HEAD's
  //    grain adds over "no grain" (see DEFINITIONS.contrast).
  restContrastKept:.5,
  // 3. Stars do not regress against HEAD: median RMS width and axis ratio at
  //    most +0.02, sub-pixel variation at most +1 percentage point.
  widthSlack:.02,axisSlack:.02,subpixelSlack:.01,
  // 4. Nothing else moves: stars-off (sky disabled, disk only) images identical
  //    to HEAD (RMSE 0), both APIs; the Physique view identical to HEAD if the
  //    grain does not reach it (checked on "no grain" against HEAD).
  offRmse:0,physicsRmse:0,
  // 5. WebGL2/WebGPU RMSE of the rest image at most 1 % above HEAD's.
  parityRelative:.01
});
// Definitions fixed before the first render.
const DEFINITIONS=Object.freeze({
  views:['film','sch'],apis:['webgl2','webgpu'],physicsView:'doppler',
  base:'6a91705',noGrain:'nograin',
  // Fine contrast, measured on the 16-sample rest image (what a still viewer
  // sees). Region: the Milky Way band right of the disk in the 1280x592 matrix
  // views (film and sch share pitch and yaw), x 1060-1239, y 360-559, outside
  // the disk glow; pixels whose 5x5 window touches the disk or shadow mask of
  // HEAD's stars-off image are dropped (same pixels for every variant).
  // High-pass: display luminance code minus its 5x5 box mean, so structure
  // under ~5 px (the grain, single stars) passes and the 0.35 deg faint-layer
  // texels (~4 px, bilinear) mostly do not. Stars and the faint layer are the
  // same in every variant (the grain only multiplies the faint layer before
  // the points are added) and independent of the noise, so the variance the
  // grain adds is the difference of variances:
  //   C(X) = sqrt(max(0, var(hp_X) - var(hp_nograin)))
  // and criterion 2 is C(candidate) >= 0.5 x C(HEAD).
  contrast:{region:{x:1060,y:360,w:180,h:200},boxRadius:2},
  // Parity: RMSE (8-bit codes, all channels) between the WebGL2 and WebGPU rest
  // images of the same variant and view.
  // Images: x4 nearest-neighbour crop of the contrast region, film, WebGPU.
  crop:{view:'film',api:'webgpu',scale:4}
});
// Candidates, described before they are measured (labels of SOURCE_DIR copies).
const VARIANTS=Object.freeze({
  '661d857':'661d857 (étoiles texturées)',
  '6a91705':'HEAD 6a91705',
  nograin:'HEAD sans grain',
  'nograin-nodeep':'HEAD sans grain ni deepStars()',
  c1:'C1 — octave du bruit choisie pour une cellule ≥ 2 px CSS, fondu entre deux octaves à variance constante',
  c2:'C2 — comme C1, cellule ≥ 3 px CSS',
  c3:'C3 — comme C1, cellule ≥ 2 px de scène (empreinte du rayon, sans correction CSS)'
});

const root=path.join(__dirname,'..');
const DIR=path.resolve(process.env.DIR||path.join(root,'artifacts/stars-2026-11-11/grain'));
const name=(view,api,version)=>`matrix-${view}-${api}-${version}`;
function cell(view,api,version){
  const f=path.join(DIR,'cells',name(view,api,version)+'.json');
  if(!fs.existsSync(f))return null;const c=JSON.parse(fs.readFileSync(f,'utf8'));return c.status==='done'?c:null;
}
function image(view,api,version,kind='on'){
  const f=path.join(DIR,name(view,api,version)+'-'+kind+'.png');return fs.existsSync(f)?Q.readPng(f):null;
}
function rmse(a,b){assert.equal(a.length,b.length);let s=0;for(let i=0;i<a.length;i++){const d=a[i]-b[i];s+=d*d;}return Math.sqrt(s/a.length);}
function highpassVariance(img,keep){
  const {x,y,w,h}=DEFINITIONS.contrast.region,R=DEFINITIONS.contrast.boxRadius,W=img.w,rgb=img.rgb;
  const L=p=>.2126*rgb[p*3]+.7152*rgb[p*3+1]+.0722*rgb[p*3+2];
  let n=0,s=0,ss=0;
  for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++){
    if(!keep[yy*W+xx])continue;
    let m=0;for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++)m+=L((yy+dy)*W+xx+dx);
    const v=L(yy*W+xx)-m/((2*R+1)**2);n++;s+=v;ss+=v*v;
  }
  return {n,variance:ss/n-(s/n)**2};
}
function keepMask(off){
  const {x,y,w,h}=DEFINITIONS.contrast.region,R=DEFINITIONS.contrast.boxRadius;
  const m=Q.analyse(off.rgb,off.w,off.h,off.rgb,Q.geometry(off.w,off.h)).masks,keep=new Uint8Array(off.w*off.h);
  for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++){let ok=true;
    for(let dy=-R;dy<=R&&ok;dy++)for(let dx=-R;dx<=R;dx++){const q=(yy+dy)*off.w+xx+dx;if(m.disk[q]||m.shadow[q]){ok=false;break;}}
    keep[yy*off.w+xx]=ok?1:0;}
  return keep;
}
function crop(img,k){const {x,y,w,h}=DEFINITIONS.contrast.region,o=new Uint8Array(w*k*h*k*3);
  for(let yy=0;yy<h*k;yy++)for(let xx=0;xx<w*k;xx++){const s=((y+Math.floor(yy/k))*img.w+x+Math.floor(xx/k))*3,d=(yy*w*k+xx)*3;o[d]=img.rgb[s];o[d+1]=img.rgb[s+1];o[d+2]=img.rgb[s+2];}
  return {rgb:o,w:w*k,h:h*k};}
function row(panels,gap=8){const h=panels[0].h,W=panels.reduce((s,p)=>s+p.w,0)+gap*(panels.length-1),o=new Uint8Array(W*h*3).fill(40);
  let x0=0;for(const p of panels){assert.equal(p.h,h);for(let y=0;y<h;y++)o.set(p.rgb.subarray(y*p.w*3,(y+1)*p.w*3),(y*W+x0)*3);x0+=p.w+gap;}
  return {rgb:o,w:W,h};}
function save(file,img){const f=path.join(DIR,file+'.png');fs.writeFileSync(f,Q.png(img.rgb,img.w,img.h));return f;}

function main(){
  const D=DEFINITIONS,C=CRITERIA,cands=(process.env.CANDIDATES||'c1,c2,c3').split(',').filter(Boolean);
  const baselines=['661d857',D.base,D.noGrain,'nograin-nodeep'];
  const table=[];
  for(const view of [...D.views,D.physicsView])for(const api of D.apis)for(const v of [...baselines,...cands]){
    const c=cell(view,api,v);if(!c)continue;
    const r={view,api,version:v,temporal:c.temporal?.temporalRmse,width:c.rest.medianRmsWidth,axis:c.rest.medianAxisRatio,
      subpixel:c.subpixel?.medianVariation,isolated:c.rest.isolated};
    const ng=cell(view,api,D.noGrain);if(ng&&r.temporal)r.temporalVsNoGrain=r.temporal/ng.temporal.temporalRmse;
    const old=cell(view,api,'661d857');if(old&&r.temporal)r.temporalVs661d857=r.temporal/old.temporal.temporalRmse;
    table.push(r);
  }
  // Rest contrast and parity, per variant.
  const contrast={},parity={};
  for(const view of D.views){
    for(const api of D.apis){
      const off=image(view,api,D.base,'off');if(!off)continue;const keep=keepMask(off);
      for(const v of [...baselines,...cands]){const img=image(view,api,v);if(img)(contrast[`${view}/${api}`]||(contrast[`${view}/${api}`]={}))[v]=highpassVariance(img,keep);}
    }
    for(const v of [...baselines,...cands]){const a=image(view,'webgl2',v),b=image(view,'webgpu',v);if(a&&b)(parity[view]||(parity[view]={}))[v]=rmse(a.rgb,b.rgb);}
  }
  const added=(key,v)=>{const s=contrast[key];return s&&s[v]&&s[D.noGrain]?Math.sqrt(Math.max(0,s[v].variance-s[D.noGrain].variance)):null;};
  // Identity checks against HEAD.
  const identity={};
  for(const v of [D.noGrain,...cands])for(const api of D.apis){
    const out={};
    for(const view of [...D.views,D.physicsView]){const a=image(view,api,D.base,'off'),b=image(view,api,v,'off');if(a&&b)out['off-'+view]=rmse(a.rgb,b.rgb);}
    const pa=image(D.physicsView,api,D.base),pb=image(D.physicsView,api,v);if(pa&&pb)out['physics-on']=rmse(pa.rgb,pb.rgb);
    (identity[v]||(identity[v]={}))[api]=out;
  }
  const physicsUsesGrain=D.apis.some(api=>(identity[D.noGrain]?.[api]?.['physics-on']??1)>0);
  // Verdicts.
  const verdicts={};
  for(const v of cands){
    const fails=[],detail={};
    for(const view of D.views)for(const api of D.apis){
      const k=`${view}/${api}`,r=table.find(t=>t.view===view&&t.api===api&&t.version===v),h=table.find(t=>t.view===view&&t.api===api&&t.version===D.base);
      if(!r||!h||r.temporalVsNoGrain===undefined){fails.push(k+': missing cell');continue;}
      if(r.temporalVsNoGrain>C.temporalVsNoGrain)fails.push(`1 ${k}: temporal ${r.temporalVsNoGrain.toFixed(3)} x no grain`);
      const kept=added(k,v)/added(k,D.base);detail[k]={temporalVsNoGrain:r.temporalVsNoGrain,contrastKept:kept,dWidth:r.width-h.width,dAxis:r.axis-h.axis,dSubpixel:r.subpixel-h.subpixel};
      if(!(kept>=C.restContrastKept))fails.push(`2 ${k}: contrast kept ${kept.toFixed(3)}`);
      if(!(r.width-h.width<=C.widthSlack))fails.push(`3 ${k}: width +${(r.width-h.width).toFixed(3)}`);
      if(!(r.axis-h.axis<=C.axisSlack))fails.push(`3 ${k}: axis +${(r.axis-h.axis).toFixed(3)}`);
      if(!(r.subpixel-h.subpixel<=C.subpixelSlack))fails.push(`3 ${k}: subpixel +${(100*(r.subpixel-h.subpixel)).toFixed(2)} pt`);
    }
    for(const api of D.apis){const id=identity[v]?.[api]||{};
      for(const view of [...D.views,D.physicsView]){if(id['off-'+view]===undefined)fails.push(`4 ${api}: no off-${view}`);else if(id['off-'+view]>C.offRmse)fails.push(`4 ${api} off-${view}: RMSE ${id['off-'+view].toFixed(4)}`);}
      if(!physicsUsesGrain){if(id['physics-on']===undefined)fails.push(`4 ${api}: no physics image`);else if(id['physics-on']>C.physicsRmse)fails.push(`4 ${api} physics: RMSE ${id['physics-on'].toFixed(4)}`);}
    }
    for(const view of D.views){const p=parity[view]||{};
      if(p[v]===undefined||p[D.base]===undefined)fails.push(`5 ${view}: missing parity`);
      else{detail['parity/'+view]=p[v]/p[D.base];if(p[v]>p[D.base]*(1+C.parityRelative))fails.push(`5 ${view}: parity ${p[v].toFixed(4)} vs HEAD ${p[D.base].toFixed(4)}`);}}
    verdicts[v]={pass:!fails.length,fails,detail};
  }
  // Images.
  const images=[],{view:cv,api:ca,scale:k}=D.crop,chosen=process.env.CHOSEN;
  const panel=v=>{const i=image(cv,ca,v);return i?crop(i,k):null;};
  const trio=[D.base,D.noGrain,...(chosen?[chosen]:cands)].map(panel);
  if(trio.every(Boolean))images.push(save(`grain-crop4-${cv}-${ca}-${[D.base,D.noGrain,...(chosen?[chosen]:cands)].join('_')}`,row(trio)));
  if(chosen){const a=image(cv,ca,D.base),b=image(cv,ca,chosen);if(a&&b)images.push(save(`grain-full-${cv}-${ca}-${D.base}_vs_${chosen}`,row([a,b])));}
  const f=(x,d=3)=>x===undefined||x===null||Number.isNaN(x)?'—':Number(x).toFixed(d);
  console.log('view api version | temporal (x nograin, x 661d857) | width axis subpixel isolated | added contrast');
  for(const r of table)console.log(`${r.view} ${r.api} ${r.version} | ${f(r.temporal)} (${f(r.temporalVsNoGrain)}, ${f(r.temporalVs661d857)}) | ${f(r.width)} ${f(r.axis)} ${f(r.subpixel)} ${r.isolated} | ${f(added(`${r.view}/${r.api}`,r.version))}`);
  console.log(JSON.stringify({parity,identity,physicsUsesGrain,verdicts,images},null,1));
  fs.writeFileSync(path.join(DIR,'grain-report.json'),JSON.stringify({tool:'tools/sky-grain-quality.js',criteria:C,definitions:D,variants:VARIANTS,
    table,contrast,addedContrast:Object.fromEntries(Object.keys(contrast).map(key=>[key,Object.fromEntries(Object.keys(contrast[key]).map(v=>[v,added(key,v)]))])),
    parity,identity,physicsUsesGrain,verdicts,images},null,1)+'\n');
}
if(require.main===module)main();
module.exports={CRITERIA,DEFINITIONS,VARIANTS};
