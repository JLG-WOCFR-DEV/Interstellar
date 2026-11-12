#!/usr/bin/env node
'use strict';
// AM8.a: measure how stars look on screen, without changing the renderer.
// Usage (GPU, one job at a time, through Portly):
//   GPU_ARGS=--use-angle=metal node tools/star-quality.js
// Optional: VERSIONS=661d857,6a91705 APIS=webgpu VIEWS=film PARTS=matrix,high
// SOURCE_DIR=<dir> VERSIONS=<label> renders a modified copy (diagnostics only).
// FORCE=1 re-renders cells already on disk; SUMMARY_ONLY=1 only aggregates.
// CPU self-test of the image analysis (no browser): node tools/star-quality.js --self-test
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict');

// ---------------------------------------------------------------------------
// Criteria fixed by the plan (AMELIORATION-2026-11, AM8.a). Do not change.
const CRITERIA=Object.freeze({
  medianRmsWidthCssPx:1.2,     // median RMS width of isolated stars, CSS px
  medianAxisRatio:1.3,         // median major/minor axis, outside the critical-curve ring
  subpixelEnergyVariation:.10, // (max-min)/mean energy of one star across sub-pixel positions
  temporalErrorRatio:1.05      // temporal error vs 2x reference, at most +5 % over the baseline version
});
// Definitions the plan leaves open, fixed before the first real render.
const DEFINITIONS=Object.freeze({
  // A star is a 3x3 local maximum of display luminance at least 24/255 above
  // the median of its 6-8 px annulus: well above 8-bit quantisation and the
  // AG2 sky grain, yet low enough to keep the faint field at default exposure.
  detectionExcessCode:24,
  // Isolated: no other peak of half that excess within 8 px, whole 8 px disc
  // inside the image and outside the disk/shadow masks, and a flat annulus
  // (linear std <= 0.25 x peak excess), so moments are not polluted by a
  // neighbour, the Milky Way band or the disk glow. 8 px holds the ~10 px
  // spots of the textured version without truncating them.
  neighbourExcessCode:12,isolationRadiusPx:8,annulusPx:[6,8],annulusFlatness:.25,
  // Moments use the background-subtracted linear light in an 11x11 window; each
  // pixel is a uniform box, so 1/12 px^2 is added to each axis variance (exact
  // for box pixels; keeps the axis ratio finite for a one-pixel star).
  windowRadiusPx:5,
  // Disk mask: stars-off render brighter than 3/255 anywhere (disk, its lensed
  // images, jets, their bloom), dilated by 6 px for bloom and the disk glow.
  diskThresholdCode:3,diskDilatePx:6,
  // Shadow mask: angle from the view axis below 1.15 x the Schwarzschild shadow
  // (8.29 deg at 17.5 Rs). It covers the photon ring and the secondary critical
  // curve (8.51 deg), with margin for the a*=0.6 Kerr offset.
  shadowFactor:1.15,
  // Axis-ratio ring: |theta-thetaE| <= 0.25 thetaE around the primary Einstein
  // ring (21.75 deg at 17.5 Rs, Schwarzschild sweep of pi). Point-lens
  // magnification diverges there; even an ideal point renderer is unresolved.
  ringHalfWidth:.25,
  // A view is judged only with at least 30 qualifying stars: below that, the
  // median moves by more than ~20 % of the spread between renders.
  minStars:30,
  // Reporting only: "edge" is the outer 20 % of the width on either side.
  edgeBand:.20,
  // Sub-pixel series: 8 single-sample frames, yaw steps that move a central
  // star by 1/8 scene pixel each; energy summed in the same 11x11 window.
  subpixelPositions:8,
  // Temporal: method of tools/starfield-stability.js with REFERENCE_DPR=2:
  // 24 frames at 0.15 rad/s, one ray, no history, the same CSS viewport at
  // doubled backing resolution as reference; measured on sky pixels outside
  // the disk and shadow masks.
  temporalFrames:24
});
const GEOMETRY=Object.freeze({thetaShadowDeg:8.288486,thetaEinsteinDeg:21.754716,distRs:17.5});

const root=path.join(__dirname,'..');
const OUT=path.resolve(process.env.OUTPUT_DIR||path.join(root,'artifacts/stars-2026-11-11'));
const VERSION_NAMES={'661d857':'661d857 (étoiles texturées)','6a91705':'HEAD 6a91705','dda4251':'main dda4251','b5cceb4':'P0 b5cceb4 (AM8.c)','014d954':'P0 014d954 (AM8.d C)'};

// ---------------------------------------------------------------------------
// Image analysis (pure, tested by --self-test).
const LIN=new Float32Array(256);for(let i=0;i<256;i++){const c=i/255;LIN[i]=c<=.04045?c/12.92:((c+.055)/1.055)**2.4;}
function luminance(rgb,w,h){
  const code=new Float32Array(w*h),lin=new Float32Array(w*h);
  for(let p=0;p<w*h;p++){const r=rgb[p*3],g=rgb[p*3+1],b=rgb[p*3+2];
    code[p]=.2126*r+.7152*g+.0722*b;lin[p]=.2126*LIN[r]+.7152*LIN[g]+.0722*LIN[b];}
  return {code,lin};
}
function median(a){if(!a.length)return NaN;const s=Float64Array.from(a).sort();const m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;}
function quantile(a,q){if(!a.length)return NaN;const s=Float64Array.from(a).sort();const i=Math.min(s.length-1,Math.max(0,(s.length-1)*q)),lo=Math.floor(i),hi=Math.ceil(i);return s[lo]+(s[hi]-s[lo])*(i-lo);}
function annulus(buf,w,h,x,y,[r0,r1]){
  const out=[];for(let dy=-r1;dy<=r1;dy++)for(let dx=-r1;dx<=r1;dx++){const d=Math.hypot(dx,dy);if(d<r0||d>r1)continue;
    const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=w||yy>=h)continue;out.push(buf[yy*w+xx]);}
  return out;
}
function geometry(w,h,fovDeg=46){
  const focal=Math.min(1,w/h)/Math.tan(fovDeg*Math.PI/360),fpx=h/2*focal;
  return {cx:w/2,cy:h/2,fpx,thetaSh:GEOMETRY.thetaShadowDeg*Math.PI/180,thetaE:GEOMETRY.thetaEinsteinDeg*Math.PI/180};
}
function theta(g,x,y){return Math.atan(Math.hypot(x+.5-g.cx,y+.5-g.cy)/g.fpx);}
function masks(off,w,h,g){
  const disk=new Uint8Array(w*h),seed=new Uint8Array(w*h);
  if(off){const {code}=luminance(off,w,h);for(let p=0;p<w*h;p++)if(code[p]>DEFINITIONS.diskThresholdCode)seed[p]=1;}
  const r=DEFINITIONS.diskDilatePx;
  // Separable square-then-disc dilation is not needed: a disc test on seeds.
  const rows=new Int32Array(w*h).fill(-1);
  for(let y=0;y<h;y++){let last=-1e9;for(let x=0;x<w;x++){if(seed[y*w+x])last=x;rows[y*w+x]=x-last;}
    last=1e9;for(let x=w-1;x>=0;x--){if(seed[y*w+x])last=x;rows[y*w+x]=Math.min(rows[y*w+x],last-x);}}
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    for(let dy=-r;dy<=r&&!disk[y*w+x];dy++){const yy=y+dy;if(yy<0||yy>=h)continue;
      const dx=rows[yy*w+x];if(dx*dx+dy*dy<=r*r)disk[y*w+x]=1;}
  }
  const shadow=new Uint8Array(w*h),ring=new Uint8Array(w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const t=theta(g,x,y);
    if(t<DEFINITIONS.shadowFactor*g.thetaSh)shadow[y*w+x]=1;
    if(Math.abs(t-g.thetaE)<=DEFINITIONS.ringHalfWidth*g.thetaE)ring[y*w+x]=1;}
  return {disk,shadow,ring};
}
function peaks(code,w,h,minExcess){
  const out=[];
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const p=y*w+x,v=code[p];if(v<minExcess)continue;let max=true;
    for(let dy=-1;dy<=1&&max;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy)continue;const q=code[p+dy*w+dx];
      if(q>v||(q===v&&(dy<0||(dy===0&&dx<0)))){max=false;break;}}
    if(!max)continue;
    const bg=median(annulus(code,w,h,x,y,DEFINITIONS.annulusPx));
    if(v-bg>=minExcess)out.push({x,y,excessCode:v-bg});
  }
  return out;
}
function moments(lin,w,h,x,y){
  const R=DEFINITIONS.windowRadiusPx,ann=annulus(lin,w,h,x,y,DEFINITIONS.annulusPx),bg=median(ann);
  let s=0,sx=0,sy=0,sxx=0,syy=0,sxy=0,peak=0;
  for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++){const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=w||yy>=h)continue;
    const v=Math.max(0,lin[yy*w+xx]-bg);s+=v;sx+=v*dx;sy+=v*dy;sxx+=v*dx*dx;syy+=v*dy*dy;sxy+=v*dx*dy;peak=Math.max(peak,v);}
  if(s<=0)return null;
  const mx=sx/s,my=sy/s,cxx=sxx/s-mx*mx+1/12,cyy=syy/s-my*my+1/12,cxy=sxy/s-mx*my;
  const tr=(cxx+cyy)/2,det=Math.sqrt(Math.max(0,((cxx-cyy)/2)**2+cxy*cxy)),l1=tr+det,l2=Math.max(1e-9,tr-det);
  let mean=0;for(const a of ann)mean+=a;mean/=ann.length;let varA=0;for(const a of ann)varA+=(a-mean)**2;
  return {cx:x+mx,cy:y+my,energy:s,peakLin:peak,bgLin:bg,annulusStd:Math.sqrt(varA/ann.length),rmsWidth:Math.sqrt(tr),axisRatio:Math.sqrt(l1/l2)};
}
function analyse(rgb,w,h,off,g=geometry(w,h)){
  const {code,lin}=luminance(rgb,w,h),m=masks(off,w,h,g),D=DEFINITIONS;
  const all=peaks(code,w,h,D.neighbourExcessCode),detected=all.filter(p=>p.excessCode>=D.detectionExcessCode);
  // Spatial hash for the neighbour test.
  const cell=D.isolationRadiusPx,grid=new Map(),key=(i,j)=>i*65536+j;
  for(const p of all){const k=key(Math.floor(p.x/cell),Math.floor(p.y/cell));if(!grid.has(k))grid.set(k,[]);grid.get(k).push(p);}
  const stars=[];let rejected={masked:0,border:0,neighbour:0,background:0};
  for(const p of detected){
    const R=D.isolationRadiusPx;
    if(p.x<R||p.y<R||p.x>=w-R||p.y>=h-R){rejected.border++;continue;}
    let masked=false;for(let dy=-R;dy<=R&&!masked;dy++)for(let dx=-R;dx<=R;dx++){if(dx*dx+dy*dy>R*R)continue;const q=(p.y+dy)*w+p.x+dx;if(m.disk[q]||m.shadow[q]){masked=true;break;}}
    if(masked){rejected.masked++;continue;}
    let near=false;const gi=Math.floor(p.x/cell),gj=Math.floor(p.y/cell);
    for(let i=gi-1;i<=gi+1&&!near;i++)for(let j=gj-1;j<=gj+1&&!near;j++)for(const q of grid.get(key(i,j))||[])if(q!==p&&Math.hypot(q.x-p.x,q.y-p.y)<=R){near=true;break;}
    if(near){rejected.neighbour++;continue;}
    const mo=moments(lin,w,h,p.x,p.y);
    if(!mo||mo.annulusStd>D.annulusFlatness*mo.peakLin){rejected.background++;continue;}
    const t=theta(g,p.x,p.y);
    stars.push({x:p.x,y:p.y,excessCode:p.excessCode,thetaDeg:t*180/Math.PI,inRing:!!m.ring[p.y*w+p.x],
      edge:p.x<D.edgeBand*w||p.x>=(1-D.edgeBand)*w,...mo});
  }
  return {detected:detected.length,isolated:stars.length,rejected,stars,maskFraction:{disk:frac(m.disk),shadow:frac(m.shadow),ring:frac(m.ring)},masks:m};
}
function frac(a){let n=0;for(const v of a)n+=v;return n/a.length;}
const HIST_BINS=[24,32,48,64,96,128,192,256];
function summarise(a){
  const s=a.stars,outRing=s.filter(t=>!t.inRing),edge=s.filter(t=>t.edge),centre=s.filter(t=>!t.edge);
  const hist=HIST_BINS.slice(0,-1).map((lo,i)=>({from:lo,to:HIST_BINS[i+1],count:s.filter(t=>t.excessCode>=lo&&t.excessCode<HIST_BINS[i+1]).length}));
  const e=s.map(t=>t.energy),pk=s.map(t=>t.peakLin);
  return {detected:a.detected,isolated:a.isolated,outsideRing:outRing.length,rejected:a.rejected,maskFraction:a.maskFraction,
    medianRmsWidth:median(s.map(t=>t.rmsWidth)),p90RmsWidth:quantile(s.map(t=>t.rmsWidth),.9),
    medianAxisRatio:median(outRing.map(t=>t.axisRatio)),medianAxisRatioAll:median(s.map(t=>t.axisRatio)),
    edge:{n:edge.length,medianRmsWidth:median(edge.map(t=>t.rmsWidth)),medianAxisRatio:median(edge.filter(t=>!t.inRing).map(t=>t.axisRatio))},
    centre:{n:centre.length,medianRmsWidth:median(centre.map(t=>t.rmsWidth)),medianAxisRatio:median(centre.filter(t=>!t.inRing).map(t=>t.axisRatio))},
    peakHistogram:hist,peakCodeQuantiles:[.1,.5,.9].map(q=>quantile(s.map(t=>t.excessCode),q)),
    energySpreadP90P10:quantile(e,.9)/quantile(e,.1),peakSpreadP90P10:quantile(pk,.9)/quantile(pk,.1)};
}
// Energy of tracked stars across frames; window fixed at the frame-0 peak.
function subpixel(frames,w,h,stars){
  const lins=frames.map(f=>luminance(f,w,h).lin),R=DEFINITIONS.windowRadiusPx,rows=[];
  for(const s of stars){
    const e=lins.map(lin=>{const bg=median(annulus(lin,w,h,s.x,s.y,DEFINITIONS.annulusPx));let sum=0;
      for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++)sum+=Math.max(0,lin[(s.y+dy)*w+s.x+dx]-bg);return sum;});
    const mean=e.reduce((a,b)=>a+b,0)/e.length;if(mean>0)rows.push({x:s.x,y:s.y,variation:(Math.max(...e)-Math.min(...e))/mean});
  }
  return {tracked:rows.length,medianVariation:median(rows.map(r=>r.variation)),p90Variation:quantile(rows.map(r=>r.variation),.9)};
}
function temporalMetric(seq,ref,w,h,skip){
  let temporal=0,spatial=0,n=0,sn=0;
  for(let t=0;t<seq.length;t++)for(let p=0;p<w*h;p++){if(skip[p])continue;
    for(let c=0;c<3;c++){const i=p*3+c,e=seq[t][i]-ref[t][i];spatial+=e*e;sn++;
      if(t){const prev=seq[t-1][i]-ref[t-1][i];temporal+=(e-prev)**2;n++;}}}
  return {temporalRmse:Math.sqrt(temporal/n),spatialRmse:Math.sqrt(spatial/sn),pixels:sn/3/seq.length};
}
function reduce2(p,w,h){const a=new Float32Array(w*h*3);for(let y=0;y<h;y++)for(let x=0;x<w;x++)for(let c=0;c<3;c++){
  const i=(y*2*w*2+x*2)*3+c;a[(y*w+x)*3+c]=(p[i]+p[i+3]+p[i+w*6]+p[i+w*6+3])*.25;}return a;}

// ---------------------------------------------------------------------------
// PNG output (no dependency).
const CRC=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;CRC[n]=c>>>0;}
function crc32(buf){let c=0xffffffff;for(const b of buf)c=CRC[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function chunk(type,data){const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const td=Buffer.concat([Buffer.from(type),data]);const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(td));return Buffer.concat([len,td,crc]);}
function png(rgb,w,h){
  const raw=Buffer.alloc((w*3+1)*h);for(let y=0;y<h;y++){raw[y*(w*3+1)]=0;Buffer.from(rgb.buffer,rgb.byteOffset+y*w*3,w*3).copy(raw,y*(w*3+1)+1);}
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w,0);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}
function readPng(file){
  const b=fs.readFileSync(file);let w,h,idat=[];
  for(let o=8;o<b.length;){const len=b.readUInt32BE(o),type=b.toString('ascii',o+4,o+8),data=b.subarray(o+8,o+8+len);
    if(type==='IHDR'){w=data.readUInt32BE(0);h=data.readUInt32BE(4);}if(type==='IDAT')idat.push(data);o+=12+len;}
  const raw=zlib.inflateSync(Buffer.concat(idat)),rgb=new Uint8Array(w*h*3);
  for(let y=0;y<h;y++){assert.equal(raw[y*(w*3+1)],0,'own PNG uses filter 0');rgb.set(raw.subarray(y*(w*3+1)+1,(y+1)*(w*3+1)),y*w*3);}
  return {rgb,w,h};
}
function sideBySide(a,b,w,h,gap=8){const W=w*2+gap,o=new Uint8Array(W*h*3).fill(40);
  for(let y=0;y<h;y++){o.set(a.subarray(y*w*3,(y+1)*w*3),y*W*3);o.set(b.subarray(y*w*3,(y+1)*w*3),(y*W+w+gap)*3);}return {rgb:o,w:W,h};}
function crop4(rgb,w,x0,y0,cw,ch,k=4){const o=new Uint8Array(cw*k*ch*k*3);
  for(let y=0;y<ch*k;y++)for(let x=0;x<cw*k;x++){const s=((y0+Math.floor(y/k))*w+x0+Math.floor(x/k))*3,d=(y*cw*k+x)*3;o[d]=rgb[s];o[d+1]=rgb[s+1];o[d+2]=rgb[s+2];}
  return {rgb:o,w:cw*k,h:ch*k};}
// Edge crop rule for the 2000x924 captures: left edge, 250x125 px from 10 % height.
function edgeCrop(w,h){return {x:0,y:Math.round(h*.10),w:250,h:125};}

// ---------------------------------------------------------------------------
// Views. Common look: app defaults (exposure 0.25 frozen, stars 1.25, bloom
// 0.28, vignette), not the fixture exposure of 1.
function views(F){
  const base={...F.catalog.find(v=>v.name==='kerr-far'),expo:.25,skyGain:1.25,bloom:.28,bloomOn:true,vig:true,time:2,animated:false};
  return {
    film:{label:'film — Kerr a*=0,6, Cinéma (préréglage film)',v:{...base,metric:'kerr',spin:.6,yaw:.28,pitch:.060,dist:17.5,style:'cinema',doppler:false}},
    sch:{label:'Schwarzschild, Cinéma (préréglage sch)',v:{...base,metric:'schwarzschild',spin:0,yaw:.28,pitch:.068,dist:17.5,style:'cinema',doppler:true}},
    doppler:{label:'Physique de côté — Kerr a*=0,6, pitch 0 (préréglage doppler)',v:{...base,metric:'kerr',spin:.6,yaw:.28,pitch:0,dist:17.5,style:'physics',doppler:true}},
    // AM8.b measurement view, fixed on 12 November 2026 before its first
    // render: the doppler view at exposure 1 (4x the app default), measurement
    // only. At 0.25 the Physique look (ACES) leaves 3 isolated stars above the
    // 24/255 detection rule; 1 is the fixture exposure of every harness image
    // and stays inside the app's range. Checked on 661d857 only.
    'doppler-e1':{label:'Physique de côté, vue de mesure — préréglage doppler, exposition 1 (×4)',v:{...base,metric:'kerr',spin:.6,yaw:.28,pitch:0,dist:17.5,style:'physics',doppler:true,expo:1}},
    // AM8.b second trial (12 November 2026), fixed before its first render:
    // the measurement view with only the look switched to Cinema (stability
    // reference), and Schwarzschild in the Physique look at the same exposure
    // (reported without threshold).
    'doppler-e1-cinema':{label:'Vue de mesure, look Cinéma — préréglage doppler, exposition 1, look basculé',v:{...base,metric:'kerr',spin:.6,yaw:.28,pitch:0,dist:17.5,style:'cinema',doppler:true,expo:1}},
    'sch-physics-e1':{label:'Schwarzschild, look Physique — préréglage sch, exposition 1',v:{...base,metric:'schwarzschild',spin:0,yaw:.28,pitch:.068,dist:17.5,style:'physics',doppler:true,expo:1}}
  };
}
const cellName=(part,version,api,view)=>`${part}-${view}-${api}-${version}`;
function savePng(name,rgb,w,h){const f=path.join(OUT,name+'.png');fs.writeFileSync(f,png(rgb,w,h));return f;}

async function renderCell({H,F,part,version,api,view,spec,width,height,quality,temporal,subpix}){
  // Diagnostic variants: SOURCE_DIR serves a modified copy under a version label
  // that is not a commit (never the repository's own renderer).
  const diagnostic=!/^[a-f0-9]{7,40}$/.test(version);
  assert(!diagnostic||process.env.SOURCE_DIR,'non-commit version needs SOURCE_DIR');
  const o=F.options('browser',{API:api,WIDTH:String(width),HEIGHT:String(height),SAMPLES:'16',QUALITY:quality,BASELINE:diagnostic?undefined:version});
  if(diagnostic)o.sourceDir=path.resolve(process.env.SOURCE_DIR);
  const run=await H.start(o);const name=cellName(part,version,api,view);
  const cell={part,version,api,view,label:spec.label,width,height,quality,metadata:run.metadata,status:'running'};
  try{
    const page=await H.openApp(run,o,api);cell.hardware=page.testHardware;
    assert.equal(page.testHardware.software,false,'hardware GPU required');
    // Rest images: 16 jittered samples, stars on and off.
    await H.prepare(page,o,{...spec.v,stars:false});const off=Buffer.from((await H.render(page,16,true)).b64,'base64');
    await H.prepare(page,o,spec.v);const r=await H.render(page,16,true),on=Buffer.from(r.b64,'base64');
    assert.deepEqual([r.w,r.h],[width,height],'CSS-size output at DPR 1');
    savePng(name+'-on',on,width,height);savePng(name+'-off',off,width,height);
    const g=geometry(width,height,spec.v.fov),a=analyse(on,width,height,off,g);
    cell.rest=summarise(a);cell.stars=a.stars.map(s=>({x:s.x,y:s.y,excessCode:+s.excessCode.toFixed(1),rmsWidth:+s.rmsWidth.toFixed(4),axisRatio:+s.axisRatio.toFixed(4),energy:+s.energy.toPrecision(5),thetaDeg:+s.thetaDeg.toFixed(2),inRing:s.inRing,edge:s.edge}));
    console.log(JSON.stringify({name,rest:{detected:cell.rest.detected,isolated:cell.rest.isolated,width:cell.rest.medianRmsWidth,axis:cell.rest.medianAxisRatio}}));
    if(subpix){
      // Single-sample frames, no history; yaw moves a central star by 1/8 scene px.
      const [,sh]=page.testHardware.sceneSize,focal=1/Math.tan(spec.v.fov*Math.PI/360),step=1/(DEFINITIONS.subpixelPositions*sh/2*focal);
      const frames=[];
      for(let k=0;k<DEFINITIONS.subpixelPositions;k++){
        await H.prepare(page,o,{...spec.v,yaw:spec.v.yaw+k*step,accumulationMode:'reset'});
        const f=await H.render(page,1,true);assert.equal(f.state.historyWeight,0,'no temporal history');frames.push(Buffer.from(f.b64,'base64'));
      }
      // Stars isolated in the single-sample frame 0, outside disk and shadow.
      const a0=analyse(frames[0],width,height,off,g);
      cell.subpixel={yawStep:step,isolatedFrame0:a0.isolated,...subpixel(frames,width,height,a0.stars)};
      console.log(JSON.stringify({name,subpixel:cell.subpixel}));
    }
    if(temporal){
      const T=DEFINITIONS.temporalFrames,mv={...spec.v,animated:true,speed:1,accumulationMode:'reset'};
      const skip=new Uint8Array(width*height);for(let p=0;p<skip.length;p++)skip[p]=a.masks.disk[p]||a.masks.shadow[p];
      await H.prepare(page,o,mv);const seq=[];
      for(let i=0;i<T;i++){const f=await H.render(page,1,true);assert.equal(f.state.historyWeight,0);assert.equal(f.state.bundleSamples,1);seq.push(Buffer.from(f.b64,'base64'));}
      await H.prepare(page,o,mv);
      await page.evaluate(()=>{clearTimeout(resizeTimer);Object.defineProperty(window,'devicePixelRatio',{value:2,configurable:true});_dprCap=2;resizeRenderer();});
      assert.deepEqual(await page.evaluate(()=>[canvas.width,canvas.height]),[width*2,height*2],'2x backing at unchanged CSS size');
      const ref=[];
      for(let i=0;i<T;i++){const f=await H.render(page,1,true);assert.equal(f.state.historyWeight,0);ref.push(reduce2(Buffer.from(f.b64,'base64'),width,height));}
      cell.temporal=temporalMetric(seq,ref,width,height,skip);
      console.log(JSON.stringify({name,temporal:cell.temporal}));
    }
    H.check(page);cell.status='done';
  }catch(e){cell.status='failed';cell.error=String(e&&e.stack||e);console.error(name,e);}
  finally{await run.close();}
  fs.writeFileSync(path.join(OUT,'cells',name+'.json'),JSON.stringify(cell,null,1)+'\n');
  return cell;
}

// ---------------------------------------------------------------------------
function verdicts(cells){
  const D=DEFINITIONS,C=CRITERIA,rows=[];
  const byKey=new Map(cells.map(c=>[cellName(c.part,c.version,c.api,c.view),c]));
  for(const c of cells){
    const row={part:c.part,view:c.view,api:c.api,version:c.version,status:c.status,error:c.error||null};
    if(c.status==='done'){
      const r=c.rest,judge=(n,value,limit)=>n<D.minStars?'non jugée':(value<=limit?'passe':'échoue');
      Object.assign(row,{detected:r.detected,isolated:r.isolated,outsideRing:r.outsideRing,
        width:r.medianRmsWidth,widthEdge:r.edge.medianRmsWidth,axis:r.medianAxisRatio,axisEdge:r.edge.medianAxisRatio,
        peakQuantiles:r.peakCodeQuantiles,energySpread:r.energySpreadP90P10,
        widthVerdict:judge(r.isolated,r.medianRmsWidth,C.medianRmsWidthCssPx),
        axisVerdict:judge(r.outsideRing,r.medianAxisRatio,C.medianAxisRatio)});
      if(c.subpixel)Object.assign(row,{subpixelTracked:c.subpixel.tracked,subpixel:c.subpixel.medianVariation,
        subpixelVerdict:judge(c.subpixel.tracked,c.subpixel.medianVariation,C.subpixelEnergyVariation)});
      if(c.temporal){row.temporal=c.temporal.temporalRmse;
        const base=byKey.get(cellName(c.part,'661d857',c.api,c.view));
        if(c.version==='661d857')row.temporalVerdict='référence';
        else if(base?.temporal){row.temporalRatio=c.temporal.temporalRmse/base.temporal.temporalRmse;row.temporalVerdict=row.temporalRatio<=C.temporalErrorRatio?'passe':'échoue';}
        else row.temporalVerdict='non jugée';}
    }
    rows.push(row);
  }
  return rows;
}
function summary(){
  const dir=path.join(OUT,'cells');const cells=fs.existsSync(dir)?fs.readdirSync(dir).filter(f=>f.endsWith('.json')).map(f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'))):[];
  const rows=verdicts(cells);
  // Side-by-side and edge crops from saved captures.
  const images=[];
  for(const part of ['matrix','high'])for(const view of ['film','sch','doppler']){
    const a=path.join(OUT,cellName(part,'661d857','webgpu',view)+'-on.png'),b=path.join(OUT,cellName(part,'6a91705','webgpu',view)+'-on.png');
    if(!fs.existsSync(a)||!fs.existsSync(b))continue;
    const A=readPng(a),B=readPng(b);if(A.w!==B.w||A.h!==B.h)continue;
    const s=sideBySide(A.rgb,B.rgb,A.w,A.h);images.push(savePng(`compare-${part}-${view}-webgpu-661d857_vs_6a91705`,s.rgb,s.w,s.h));
    if(part==='high'){const c=edgeCrop(A.w,A.h);
      for(const [v,I] of [['661d857',A],['6a91705',B]]){const k=crop4(I.rgb,I.w,c.x,c.y,c.w,c.h);images.push(savePng(`crop4-high-${view}-webgpu-${v}`,k.rgb,k.w,k.h));}
      const ka=crop4(A.rgb,A.w,c.x,c.y,c.w,c.h),kb=crop4(B.rgb,B.w,c.x,c.y,c.w,c.h),s2=sideBySide(ka.rgb,kb.rgb,ka.w,ka.h);
      images.push(savePng(`crop4-high-${view}-webgpu-661d857_vs_6a91705`,s2.rgb,s2.w,s2.h));}
  }
  for(const part of ['high']){for(const v of ['661d857','6a91705']){const f=path.join(OUT,cellName(part,v,'webgpu','film')+'-on.png');if(fs.existsSync(f))images.push(f);}}
  const report={tool:'tools/star-quality.js',criteria:CRITERIA,definitions:DEFINITIONS,geometry:GEOMETRY,versions:VERSION_NAMES,rows,images};
  fs.writeFileSync(path.join(OUT,'report.json'),JSON.stringify(report,null,1)+'\n');
  const f=(x,d=2)=>x===undefined||x===null||Number.isNaN(x)?'—':Number(x).toFixed(d);
  console.log('part view api version | detected isolated outRing | width(edge) | axis(edge) | subpixel | temporal ratio | verdicts W/A/S/T');
  for(const r of rows)console.log(r.status!=='done'?`${r.part} ${r.view} ${r.api} ${r.version} | ${r.status}: ${String(r.error).split('\n')[0]}`:
    `${r.part} ${r.view} ${r.api} ${r.version} | ${r.detected} ${r.isolated} ${r.outsideRing} | ${f(r.width)} (${f(r.widthEdge)}) | ${f(r.axis)} (${f(r.axisEdge)}) | ${f(r.subpixel,3)} | ${f(r.temporal,4)} ${f(r.temporalRatio,3)} | ${r.widthVerdict}/${r.axisVerdict}/${r.subpixelVerdict||'—'}/${r.temporalVerdict||'—'}`);
  console.log(JSON.stringify({images}));
}

async function main(){
  const H=require('./browser-harness'),F=require('./fixtures');
  fs.mkdirSync(path.join(OUT,'cells'),{recursive:true});
  const list=(env,def)=>(process.env[env]||def).split(',').filter(Boolean);
  const versions=list('VERSIONS','661d857,6a91705,dda4251'),apis=list('APIS','webgl2,webgpu'),vs=list('VIEWS','film,sch,doppler'),parts=list('PARTS','matrix,high');
  // High 2000x924 captures: WebGPU only, film unless HIGH_VIEWS names others.
  const highViews=list('HIGH_VIEWS','film');
  const V=views(F);
  if(process.env.SUMMARY_ONLY!=='1'){
    for(const part of parts)for(const version of versions)for(const api of apis)for(const view of vs){
      if(part==='high'&&(api!=='webgpu'||!highViews.includes(view)||version==='dda4251'))continue;
      const file=path.join(OUT,'cells',cellName(part,version,api,view)+'.json');
      if(fs.existsSync(file)&&process.env.FORCE!=='1'&&JSON.parse(fs.readFileSync(file,'utf8')).status==='done')continue;
      const opts=part==='high'?{width:2000,height:924,quality:'high',temporal:false,subpix:false}:{width:1280,height:592,quality:'medium',temporal:true,subpix:true};
      await renderCell({H,F,part,version,api,view,spec:V[view],...opts});
    }
  }
  summary();
}

function selfTest(){
  // Synthetic stars in linear light, encoded to sRGB codes.
  const w=200,h=120,lin=new Float32Array(w*h).fill(.002);
  const add=(x0,y0,sx,sy,flux)=>{for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const gx=Math.exp(-((x+.5-x0)**2)/(2*sx*sx)),gy=Math.exp(-((y+.5-y0)**2)/(2*sy*sy));lin[y*w+x]+=flux*gx*gy;}};
  add(40.5,40.5,1.0,1.0,.6);   // round, sigma 1
  add(100.3,40.7,2.4,1.2,.5);  // elongated 2:1
  add(160.5,40.5,.9,.9,.5);add(166.5,42.5,.9,.9,.5); // close pair: not isolated
  add(100.5,95.5,1.0,1.0,.6);  // inside the fake disk mask
  const enc=v=>{v=Math.min(1,Math.max(0,v));return Math.round(255*(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055));};
  const rgb=new Uint8Array(w*h*3),off=new Uint8Array(w*h*3);
  for(let p=0;p<w*h;p++){const c=enc(lin[p]);rgb[p*3]=rgb[p*3+1]=rgb[p*3+2]=c;}
  for(let y=90;y<101;y++)for(let x=90;x<111;x++)off[(y*w+x)*3]=off[(y*w+x)*3+1]=off[(y*w+x)*3+2]=60;
  const g={cx:-1e4,cy:-1e4,fpx:1e9,thetaSh:0,thetaE:1}; // geometric masks out of frame
  const a=analyse(rgb,w,h,off,g);
  const at=(x,y)=>a.stars.find(s=>Math.hypot(s.x-x,s.y-y)<2);
  assert.equal(a.isolated,2,'round and elongated stars are isolated; pair and masked star are not');
  assert(at(40,40)&&Math.abs(at(40,40).rmsWidth-Math.sqrt(1+1/12))<.12,'round width ~ sigma (box pixels)');
  assert(at(40,40).axisRatio<1.1,'round axis ratio');
  const e=at(100,40);assert(e&&e.axisRatio>1.7&&e.axisRatio<2.2,'elongated axis ratio ~2: '+(e&&e.axisRatio));
  assert(a.rejected.neighbour>=2&&a.rejected.masked>=1,'pair and disk rejections');
  // Sub-pixel energy: the same star moved by quarter pixels keeps its energy.
  const frames=[0,.25,.5,.75].map(d=>{const l=new Float32Array(w*h).fill(.002);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)l[y*w+x]+=.4*Math.exp(-((x+.5-60.2-d)**2+(y+.5-60.5)**2)/2);
    const f=new Uint8Array(w*h*3);for(let p=0;p<w*h;p++)f[p*3]=f[p*3+1]=f[p*3+2]=enc(l[p]);return f;});
  const s=subpixel(frames,w,h,[{x:60,y:60}]);assert(s.tracked===1&&s.medianVariation<.05,'stable energy: '+s.medianVariation);
  // PNG round trip.
  const t=path.join(require('node:os').tmpdir(),'star-quality-selftest.png');fs.writeFileSync(t,png(rgb,w,h));
  assert.deepEqual(readPng(t).rgb,rgb,'PNG round trip');fs.unlinkSync(t);
  // Mask geometry for a 1280x592 view: Einstein ring radius in px.
  const G=geometry(1280,592);assert(Math.abs(G.fpx*Math.tan(G.thetaE)-278.3)<1,'Einstein ring ~278 px');
  console.log(JSON.stringify({ok:'star-quality self-test',stars:a.stars.map(s=>({x:s.x,y:s.y,w:+s.rmsWidth.toFixed(3),axis:+s.axisRatio.toFixed(3)})),subpixel:s}));
}

if(require.main===module){
  if(process.argv.includes('--self-test'))selfTest();
  else main().catch(e=>{console.error(e);process.exitCode=1;});
}
module.exports={CRITERIA,DEFINITIONS,analyse,summarise,subpixel,geometry,png,readPng,peaks,luminance,masks,views,LIN};
