#!/usr/bin/env node
'use strict';
// AM8.b, second trial (12 November 2026): catalogue stars as points in the
// Physique look. Criteria, definitions, energy calibration and candidates are
// fixed here before the first render of a candidate; do not change them.
//
// Modes (all GPU work through Portly, one job at a time, GPU_ARGS=--use-angle=metal):
//   node tools/star-physics-points.js --calibrate      CPU: scene energy of a baked
//        catalogue star vs an atlas point, on the current index.html (or SOURCE).
//   node tools/star-physics-points.js --study          CPU: point-profile study under
//        the Physique display chain (bilinear upscale, ACES), before any candidate render.
//   node tools/star-physics-points.js --energy-copies  writes diagnostic copies whose
//        final pass outputs the scene buffer (before bloom and tone curve) packed in 24 bits.
//   VERSIONS=p0,q1 node tools/star-physics-points.js --energy   GPU: scene-energy readout.
//   Star cells: OUTPUT_DIR=artifacts/stars-2026-11-11/physics2 [SOURCE_DIR=<copy>]
//        VERSIONS=<label|commit> VIEWS=... node tools/star-quality.js
//   Judgement:  node tools/star-physics-points.js (CPU, reads the cells)
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..');
const DIR=path.resolve(process.env.DIR||path.join(root,'artifacts/stars-2026-11-11/physics2'));

// ---------------------------------------------------------------------------
// Criteria approved by the user on 12 November 2026, written before the first
// render of a candidate. Do not change. P0 = 014d954 (HEAD at the start).
const CRITERIA=Object.freeze({
  // 1. Measurement view doppler-e1 (doppler at exposure 1), WebGL2 and WebGPU,
  //    tools/star-quality.js definitions unchanged: median RMS width <= 1.2 CSS
  //    px; median axis ratio <= 1.3; median sub-pixel variation <= 10 %; at
  //    least 30 isolated stars (and 30 outside the ring, 30 tracked).
  widthMax:1.2,axisMax:1.3,subpixelMax:.10,minStars:30,
  // 2. Stability: the candidate's temporal error on the measurement view is at
  //    most 1.05 x that of the current Cinema look (P0) on the same view, i.e.
  //    the same fixture with only the look switched to Cinema (doppler-e1-cinema),
  //    measured in the same campaign. The mean displayed star energy of both is
  //    reported so the reader can judge whether the comparison is fair.
  temporalVsCinema:1.05,
  // 3. Energy: far from the hole, in a fixed region at the image edge outside
  //    the disk, the scene energy of the sky (before the tone curve) of the
  //    candidate is within +/- 5 % of P0's (readout: DEFINITIONS.energy).
  sceneEnergyRelative:.05,
  // 4. Physique disk unchanged: stars-off images identical to P0, RMSE 0, film,
  //    sch, doppler and the measurement view, both APIs; test-gpu-disk.js with
  //    the same values as P0 (recorded from its own job).
  offRmse:0,
  // 5. Cinema unchanged: film and sch, stars on, RMSE < 0.01 vs P0, both APIs.
  cinemaRmseBelow:.01,
  // 6. WebGL2/WebGPU RMSE on the measurement view and on doppler at most 1 %
  //    above P0's.
  parityRelative:.01
  // 7. tools/large-effect-timing.js, folders mode, A = copy of P0, B = the
  //    candidate, Physique view in rotation (physics-yaw): no "regression"
  //    verdict; an invalid campaign may be rerun once unchanged (both reported).
  // 8. check, lint, npm test, test:sky, test:star-points, test:star-footprint,
  //    test:star-quality, test:star-colours, then on Metal test:browser,
  //    test:compare, test-gpu-orientation; test-gpu-physics and test-gpu-kerr
  //    give the same values as P0 (two known failures). Run on the working
  //    tree after porting. (7 and 8 come from their own jobs.)
});
const DEFINITIONS=Object.freeze({
  base:'014d954',measureView:'doppler-e1',cinemaReference:'doppler-e1-cinema',
  physicsViews:['doppler','doppler-e1'],cinemaViews:['film','sch'],offViews:['film','sch','doppler','doppler-e1'],
  reportOnly:['sch-physics'],apis:['webgl2','webgpu'],highView:'doppler',
  // Scene energy readout (criterion 3). A diagnostic copy of each version
  // (built by --energy-copies outside the repository, never served to the app)
  // replaces the final pass by a copy of the scene buffer texel at the fragment
  // (texelFetch, no upscale, no bloom, no exposure, no tone curve), Rec. 709
  // luminance packed as a 24-bit fixed-point integer in R, G, B (1/2^18 per
  // step, 64 at most). Rest image: 16 jittered samples, the same fixture as the
  // star cells. Region: scene pixels x < 20 % of the scene width (left edge),
  // full height, minus the P0 disk and shadow masks of star-quality.js (stars-off
  // render > 3/255 dilated by 6 px; angle < 1.15 x shadow), mapped from CSS to
  // scene pixels (a scene pixel is dropped when any CSS pixel it covers is masked).
  // The value packed is an 8-bit exponent and a 16-bit mantissa (relative step
  // 2^-16), not fixed point. Checks on P0 before use: the stars-off readout of
  // the region is reported (disk light only, expected near 0); doubling the sky
  // gain doubles the region energy (to 1e-3); WebGL2 and WebGPU agree (to 1e-3);
  // the displayed image predicted from three per-channel readouts (r, g, b
  // copies of P0: bilinear upscale, exposure, ACES, clamp, saturation 1.18,
  // pow 1.03, vignette, display grain as its expectation over the 8-bit
  // rounding; bloom left out) matches the real rest image in the region (mean
  // linear display luminance to 2 %). First run (job tmp_a5d41a7b) omitted the
  // grain and gave 0.915: at these levels most codes are 0-2, and rounding
  // without the grain drops light; the grain was then added, the tolerance kept. The sky energy is the
  // mean of (stars on - stars off) over the region.
  energy:{regionFraction:.20,skyGainCheck:2,view:'doppler-e1'},
  // Calibration region of the CPU check: |latitude| < 60 deg (no pole clamp).
  calibrationLatDeg:60
});

// ---------------------------------------------------------------------------
// Energy calibration (computed and checked by --calibrate on 014d954, before
// any candidate render). Per unit of compressed catalogue flux vis_c:
//  - a baked spot carries sum(texels) * texel solid angle
//      = vis_c * 0.19 * scale^2/cosLat * 2 pi^2 cosLat/(W H) = vis_c * 0.19 * 2 pi^2/(1024*512) sr;
//  - an atlas point stores 2.17 vis_c (Cinema level, AM8.d) and draws
//      p.z * 3.231 * starPixels^2 * profile, starPixels^2 = 0.0011^2 / pixel solid angle,
//    so its scene energy is 2.17 * 3.231 * 0.0011^2 * vis_c sr (gain cap not reached).
// The Physique point level is the ratio: the point then carries exactly the
// scene energy of the baked spot it replaces.
const PHYSICS_POINT_LEVEL_FORMULA=0.19*2*Math.PI**2/(1024*512)/(2.17*3.231*0.0011**2);
const PHYSICS_POINT_LEVEL=0.8432; // written in the candidates' shaders (4 digits)

// ---------------------------------------------------------------------------
// Candidates, described before they are measured (labels of SOURCE_DIR copies
// built by tools outside the repository; patches applicable on 014d954).
const VARIANTS=Object.freeze({
  '014d954':'P0 — HEAD 014d954 : points en Cinéma seul, ciel cuit en Physique',
  q1:'Q1 — P1 rebasé sur 014d954 (ciel reporté dans les deux looks, couche « faible Physique » = Voie lactée + deepStars() sans le catalogue, ' +
     'points du catalogue par resolveSky, loi et plafond du Cinéma), éclat des points en Physique × '+PHYSICS_POINT_LEVEL+' (même énergie de scène que la tache cuite)',
  q2:'Q2 — Q1 + compensation, en Physique seulement, de l\'agrandissement bilinéaire : la contribution d\'un point à chaque pixel de scène est divisée par ' +
     'la somme des poids que ce pixel reçoit sur le canevas (C/R, ±9 % à l\'échelle 0,7, normalisée à une moyenne de 1 sur l\'image), ' +
     'pour que l\'énergie affichée d\'un point ne dépende plus de sa position sous-pixel ; largeur optique inchangée (0,72–1,10 px CSS)'
});
// Fixed from the replay study (--study, job tmp_fe4aec02) before any candidate
// render. Selection rule: among the studied configurations, the one with the
// largest smaller relative margin on criterion 1 (width and sub-pixel, the
// measurement view), after shifting each prediction by the P1 calibration
// offset (measured minus simulated: width -0.084 px, sub-pixel +4.0 points).
// Predicted (shifted): q1 0.94 px / 11.3 % (fails sub-pixel); q1+compensate
// 0.95 px / 8.8 % (margins 21 % / 12 %); sigma 0.9 + compensate 1.07 px / 7.6 %
// (11 % / 24 %); every sigma <= 0.6 fails sub-pixel. Width predictions are
// lower bounds (stars made detectable by the higher level are not modelled).
// Bicubic counterfactual (not a candidate): 0.95 px / 5.1 % before shift.
const STUDY=Object.freeze({q2:'q1+compensate',job:'tmp_fe4aec02',
  calibration:{measuredWidth:1.2466,simulatedWidth:1.3308,measuredSubpixel:.116,simulatedSubpixel:.0762},
  predicted:{q1:{width:1.027,subpixel:.0731},'q1+compensate':{width:1.036,subpixel:.0481},'sweep-0.9+compensate':{width:1.156,subpixel:.0360}}});

// ---------------------------------------------------------------------------
function sourceText(file){
  if(process.env.SOURCE)return fs.readFileSync(path.join(path.resolve(process.env.SOURCE),file),'utf8');
  return execFileSync('git',['show',(process.env.REV||DEFINITIONS.base)+':'+file],{cwd:root,encoding:'utf8',maxBuffer:5e7});
}
function bakeCode(){
  const html=sourceText('index.html'),window={};
  Function('window',sourceText('stars.js'))(window);
  const code=html.slice(html.indexOf('const _f32 ='),html.indexOf('function padHalfRows('));
  const atob=s=>Buffer.from(s,'base64').toString('binary');
  const make=deep=>Function('window','atob',code+(deep?'':'\ndeepStars=()=>[];')+'\nreturn {bakeSky,bakeStarPoints,bvToRGB,STAR_POINT_MAG};')(window,atob);
  return {html,make};
}
const fromHalf=n=>{const e=(n>>>10)&31,m=n&1023;return (n&32768?-1:1)*(e?1+m/1024:m/1024)*2**(e?e-15:-14);};
const lum=(r,g,b)=>.2126*r+.7152*g+.0722*b;
function calibrate(){
  const {html,make}=bakeCode(),withDeep=make(true),noDeep=make(false);
  // Constants read from the shader source, not assumed.
  const m=html.match(/cat\+=tint\*\(p\.z\*([0-9.]+)\*gain\*profile\)/),sp=html.match(/float starPixels=([0-9.]+)\/sqrt\(area\);/),lv=html.match(/vis:([0-9.]+)\*flux\/\(1\+0\.16\*flux\)/);
  assert(m&&sp&&lv,'point constants found in index.html');
  const K=+m[1],S=+sp[1],LEVEL=+lv[1];
  const latMax=DEFINITIONS.calibrationLatDeg*Math.PI/180;
  // Baked catalogue = full sky without deepStars() minus the faint layer (Milky Way only).
  const full=noDeep.bakeSky(1024)[0],faint=noDeep.bakeSky(1024,true)[0];
  const W=full.w,H=full.h;let baked=0;
  for(let y=0;y<H;y++){const lat=(0.5-(y+.5)/H)*Math.PI;if(Math.abs(lat)>=latMax)continue;
    const omega=(2*Math.PI/W)*(Math.PI/H)*Math.cos(lat);
    for(let x=0;x<W;x++){const o=(y*W+x)*4;baked+=omega*(lum(fromHalf(full.data[o]),fromHalf(full.data[o+1]),fromHalf(full.data[o+2]))-lum(fromHalf(faint.data[o]),fromHalf(faint.data[o+1]),fromHalf(faint.data[o+2])));}}
  // Atlas points (owned entries only), same band.
  const atlas=withDeep.bakeStarPoints(),cols=512,rows=256;let points=0,n=0;
  const pal=i=>{const o=((atlas.h-1)*atlas.w+i)*4;return lum(fromHalf(atlas.data[o]),fromHalf(atlas.data[o+1]),fromHalf(atlas.data[o+2]));};
  for(let c=0;c<cols*rows;c++){const cy=Math.floor(c/cols),lat=(0.5-(cy+.5)/rows)*Math.PI;
    const o=c*4,count=Math.round(fromHalf(atlas.data[o+2]));if(!count)continue;
    const base=fromHalf(atlas.data[o+1])*atlas.w+fromHalf(atlas.data[o]);
    for(let k=0;k<count;k++){const e=(base+k)*4,dx=fromHalf(atlas.data[e]),dy=fromHalf(atlas.data[e+1]);
      if(!(dx>=0&&dx<1&&dy>=0&&dy<1))continue; // neighbour copy
      const latP=(0.5-(cy+dy)/rows)*Math.PI;if(Math.abs(latP)>=latMax)continue;
      points+=fromHalf(atlas.data[e+2])*K*S*S*pal(Math.round(fromHalf(atlas.data[e+3])));n++;}}
  const measured=baked/points;
  const out={source:process.env.SOURCE||process.env.REV||DEFINITIONS.base,constants:{pointGain:K,starPixels:S,cinemaLevel:LEVEL},
    band:'|lat| < '+DEFINITIONS.calibrationLatDeg+' deg',points:n,bakedEnergySr:baked,pointEnergySrAtLevel1:points,
    measuredLevel:measured,formulaLevel:PHYSICS_POINT_LEVEL_FORMULA,adopted:PHYSICS_POINT_LEVEL,
    formulaVsMeasured:PHYSICS_POINT_LEVEL_FORMULA/measured-1};
  console.log(JSON.stringify(out,null,1));
  fs.mkdirSync(DIR,{recursive:true});fs.writeFileSync(path.join(DIR,'calibration.json'),JSON.stringify(out,null,1)+'\n');
  return out;
}
// ---------------------------------------------------------------------------
// Point-profile study (CPU, no candidate render). Simulates isolated catalogue
// stars through the Physique display chain of 014d954 and measures them with
// star-quality.js functions:
//  - scene: profile of resolveSky (Gaussian sigma integrated over the scene
//    pixel), energy = atlas vis x level x 3.231 x gain x sky gain x tint, gain =
//    starPixels^2 at the pixel solid angle of a pinhole camera (fov 46, lensing
//    magnification ignored), stars drawn from the atlas (whole-sky distribution);
//  - rest image: mean of 16 samples with the harness jitter (Halton, +/-0.3125
//    scene px), single unjittered samples for the 8 sub-pixel frames (1/8 scene px);
//  - final pass: bilinear upscale at canvas pixel centres, exposure, ACES,
//    clamp, saturation 1.18, pow 1.03, vignette, display grain +/-0.0018, 8 bits;
//  - background: real rest image of the first trial (P1, same faint layer as
//    Q1) inverted to linear canvas values at star-free positions outside masks.
// Calibration: the P1 configuration (level 1/2.17 of the 014d954 atlas) must
// reproduce the P1 medians measured on 12 November (width, sub-pixel) before
// the study is used to choose Q2.
const STUDY_DEFS=Object.freeze({
  view:{fovDeg:46,css:[1280,592],scene:[896,414],skyGain:1.25,starScale:414/592},
  backgrounds:{
    'doppler-e1':{expo:1,image:'artifacts/stars-2026-11-11/physics/matrix-doppler-e1-webgpu-p1-on.png',off:'artifacts/stars-2026-11-11/physics/matrix-doppler-e1-webgpu-p1-off.png',
      measuredP1:{width:[1.236,1.253],subpixel:[.116,.112]}},
    doppler:{expo:.25,image:'artifacts/stars-2026-11-11/physics/matrix-doppler-webgpu-p1-on.png',off:'artifacts/stars-2026-11-11/physics/matrix-doppler-webgpu-p1-off.png',
      measuredP1:{width:[1.263,1.270],subpixel:[.138,.125]}}
  },
  stars:Number(process.env.STUDY_STARS||12000),seed:0x414d3862,tile:33
});
function rng(seed){return ()=>{seed=(seed+0x6d2b79f5)|0;let x=Math.imul(seed^(seed>>>15),1|seed);x^=x+Math.imul(x^(x>>>7),61|x);return ((x^(x>>>14))>>>0)/4294967296;};}
function erf(v){const s=v<0?-1:1,a=Math.abs(v),t=1/(1+.3275911*a);return s*(1-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t*Math.exp(-a*a));}
const aces=x=>(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14);
function acesInv(y){let lo=0,hi=64;for(let i=0;i<60;i++){const m=(lo+hi)/2;if(aces(m)<y)lo=m;else hi=m;}return (lo+hi)/2;}
const smooth=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);};
function studyPopulation(){
  const Q=require('./star-quality'),D=STUDY_DEFS,[W,Hc]=D.view.css,[SW,SH]=D.view.scene,ps=D.view.starScale;
  const {make}=bakeCode(),{bakeStarPoints,bvToRGB}=make(true),atlas=bakeStarPoints();
  // Owned atlas entries: vis (014d954 level) and tint.
  const entries=[];
  for(let c=0;c<512*256;c++){const o=c*4,count=Math.round(fromHalf(atlas.data[o+2]));if(!count)continue;
    const base=fromHalf(atlas.data[o+1])*atlas.w+fromHalf(atlas.data[o]);
    for(let k=0;k<count;k++){const e=(base+k)*4,dx=fromHalf(atlas.data[e]),dy=fromHalf(atlas.data[e+1]);if(!(dx>=0&&dx<1&&dy>=0&&dy<1))continue;
      entries.push({vis:fromHalf(atlas.data[e+2]),tint:bvToRGB(Math.round(fromHalf(atlas.data[e+3]))/255*2.5-.5)});}}
  const focal=1/Math.tan(D.view.fovDeg*Math.PI/360),pixAng=2/(focal*SH);
  const HALTON=[[0.5,0.333],[0.25,0.667],[0.75,0.111],[0.125,0.444],[0.625,0.778],[0.375,0.222],[0.875,0.556],[0.0625,0.889]];
  const jit=[[0,0]];for(let n=2;n<=16;n++){const h=HALTON[(n-2)%8];jit.push([(h[0]-.5)*.625,(h[1]-.5)*.625]);}
  const sx=k=>(k+.5)*SW/W-.5,sy=k=>(k+.5)*SH/Hc-.5;
  const colSum=(j,n,N,s)=>{let c=0;for(let k=0;k<N;k++){const d=Math.abs(s(k)-j);if(d<1)c+=1-d;}return c;};
  const CX=new Float64Array(SW),CY=new Float64Array(SH);for(let j=0;j<SW;j++)CX[j]=colSum(j,SW,W,sx)*SW/W;for(let j=0;j<SH;j++)CY[j]=colSum(j,SH,Hc,sy)*SH/Hc;
  const T=(v,expo,vig,noise)=>{ // v: linear rgb canvas value -> 8-bit codes
    const a=v.map(c=>Math.min(1,Math.max(0,aces(c*expo))));const l=lum(...a);
    return a.map(c=>{let x=Math.pow(Math.max(0,l+(c-l)*1.18),1.03)*vig;
      x+=(noise()-.5)*(l*vig<.5?.0036:.0036-(.0028)*smooth(.5,1.4,l*vig));return Math.max(0,Math.min(255,Math.round(255*Math.min(1,Math.max(0,x)))));});};
  const results={};
  for(const [bgName,bg] of Object.entries(D.backgrounds)){
    const img=Q.readPng(path.join(root,bg.image)),off=Q.readPng(path.join(root,bg.off)),g=Q.geometry(W,Hc,D.view.fovDeg),m=Q.masks(off.rgb,W,Hc,g);
    const {code}=Q.luminance(img.rgb,W,Hc),pk=Q.peaks(code,W,Hc,Q.DEFINITIONS.neighbourExcessCode);
    const busy=new Uint8Array(W*Hc);for(const p of pk)for(let dy=-12;dy<=12;dy++)for(let dx=-12;dx<=12;dx++){const x=p.x+dx,y=p.y+dy;if(x>=0&&y>=0&&x<W&&y<Hc)busy[y*W+x]=1;}
    const R=(D.tile-1)/2,centres=[];
    for(let y=R+1;y<Hc-R-1;y+=2)for(let x=R+1;x<W-R-1;x+=2){let bad=busy[y*W+x];for(let dy=-10;dy<=10&&!bad;dy++)for(let dx=-10;dx<=10;dx++){const q=(y+dy)*W+x+dx;if(m.disk[q]||m.shadow[q]){bad=1;break;}}if(!bad)centres.push([x,y]);}
    // Linear canvas background (inverse of the display chain, per channel, no saturation).
    const vigAt=(x,y)=>{const u=(x+.5)/W-.5,v=(y+.5)/Hc-.5;return 1-.38*smooth(.18,.68,u*u+v*v);};
    const lin=new Float32Array(W*Hc*3);
    for(let y=0;y<Hc;y++)for(let x=0;x<W;x++){const vg=vigAt(x,y);for(let c=0;c<3;c++){const k=img.rgb[(y*W+x)*3+c];
      lin[(y*W+x)*3+c]=k?acesInv(Math.min(.999,Math.pow(k/255/vg,1/1.03)))/bg.expo:0;}}
    const bgLin=(x,y,c)=>lin[(y*W+x)*3+c];
    const configs=studyConfigs(ps);
    for(const cfg of configs){
      const rand=rng(D.seed),noise=rng(D.seed^0x55),widths=[],subs=[];let detected=0;
      for(let i=0;i<D.stars;i++){
        const e=entries[Math.floor(rand()*entries.length)],[cx,cy]=centres[Math.floor(rand()*centres.length)];
        const phx=rand(),phy=rand();
        const theta=Math.atan(Math.hypot(cx+.5-W/2,cy+.5-Hc/2)/(Hc/2*focal));
        const omega=(pixAng*pixAng)*Math.cos(theta)**3,gain=Math.min(5.22449*ps*ps,0.0011*0.0011/omega);
        const E=e.vis*cfg.level*3.231*gain*D.view.skyGain;
        const sigma=cfg.sigmaCss*ps;
        // Scene centre of the star: inside the scene pixel under the tile centre.
        const X0=Math.floor((cx+.5)*SW/W)+phx,Y0=Math.floor((cy+.5)*SH/Hc)+phy;
        const sceneStar=(X,Y,js)=>{const j0=Math.floor(X)-5,i0=Math.floor(Y)-5,S=new Float64Array(12*12);
          for(const [ox,oy] of js){const px=[],py=[];
            for(let a=0;a<12;a++){const j=j0+a;px.push(.5*(erf((j+1-X-ox)/(Math.SQRT2*sigma))-erf((j-X-ox)/(Math.SQRT2*sigma))));}
            for(let b=0;b<12;b++){const j=i0+b;py.push(.5*(erf((j+1-Y-oy)/(Math.SQRT2*sigma))-erf((j-Y-oy)/(Math.SQRT2*sigma))));}
            for(let b=0;b<12;b++)for(let a=0;a<12;a++){let w=px[a]*py[b];if(cfg.compensate){const jx=j0+a,jy=i0+b;if(jx>=0&&jx<SW&&jy>=0&&jy<SH)w/=CX[jx]*CY[jy];}S[b*12+a]+=w/js.length;}}
          return {S,j0,i0};};
        const tileImage=st=>{const N=D.tile,out=new Uint8Array(N*N*3);
          for(let ty=0;ty<N;ty++)for(let tx=0;tx<N;tx++){const x=cx-R+tx,y=cy-R+ty,s=sx(x)-st.j0,t=sy(y)-st.i0;
            const a=Math.floor(s),b=Math.floor(t),fa=s-a,fb=t-b;let v=0;
            const at=(aa,bb)=>aa>=0&&aa<12&&bb>=0&&bb<12?st.S[bb*12+aa]:0;
            v=(1-fa)*(1-fb)*at(a,b)+fa*(1-fb)*at(a+1,b)+(1-fa)*fb*at(a,b+1)+fa*fb*at(a+1,b+1);
            const rgb=[0,1,2].map(c=>bgLin(x,y,c)+E*e.tint[c]*v);
            out.set(T(rgb,bg.expo,vigAt(x,y),noise),(ty*N+tx)*3);}
          return out;};
        const far={cx:-1e5,cy:-1e5,fpx:1e9,thetaSh:0,thetaE:1};
        const rest=tileImage(sceneStar(X0,Y0,jit)),a=Q.analyse(rest,D.tile,D.tile,null,far);
        const s=a.stars.find(t=>Math.abs(t.x-R)<=2&&Math.abs(t.y-R)<=2);
        if(s){detected++;widths.push(s.rmsWidth);}
        if(!s)continue;
        const frames=[];for(let k=0;k<8;k++)frames.push(tileImage(sceneStar(X0+k/8,Y0,[[0,0]])));
        const a0=Q.analyse(frames[0],D.tile,D.tile,null,far),s0=a0.stars.find(t=>Math.abs(t.x-R)<=2&&Math.abs(t.y-R)<=2);
        if(s0){const sp=Q.subpixel(frames,D.tile,D.tile,[s0]);if(sp.tracked)subs.push(sp.medianVariation);}
      }
      const med=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?(s.length%2?s[s.length>>1]:(s[s.length/2-1]+s[s.length/2])/2):NaN;};
      (results[bgName]||(results[bgName]={}))[cfg.name]={detected,width:med(widths),subpixel:med(subs),tracked:subs.length,sigmaCss:cfg.sigmaCss,compensate:!!cfg.compensate,level:cfg.level};
      console.log(JSON.stringify({bg:bgName,...results[bgName][cfg.name],name:cfg.name}));
    }
  }
  fs.mkdirSync(DIR,{recursive:true});fs.writeFileSync(path.join(DIR,'study-population.json'),JSON.stringify({defs:STUDY_DEFS,results},null,1)+'\n');
  return results;
}
// Replay study (the one used to decide Q2). The population study above does
// not reproduce P1 (median width 1.09 px against 1.24 measured, sub-pixel
// 8.0 % against 11.6 %: its star-free backgrounds miss the bright, structured
// Milky Way regions where most measured stars sit). The replay keeps each star
// that P1 actually measured as isolated, in its own background:
//  - background: P1 rest image around the star, inverted to linear canvas
//    values, the star itself replaced (r <= 3.5 px) by a plane fitted on the
//    4.5-7.5 px annulus, per channel;
//  - colour: the star's own linear colour excess within 3 px, scaled to luminance 1;
//  - scene energy: fitted (bisection) so that the simulated P1 configuration
//    gives the measured peak excess; every other configuration scales it by its
//    level ratio; sub-pixel phase: star at the canvas pixel centre;
//  - the same chain as the population study; "bicubic" configurations replace
//    the bilinear upscale by the Cinema Catmull-Rom (five taps, clipped at 0)
//    as a counterfactual only (the Physique filter and tone curve stay fixed).
// Stars that new levels make detectable are not modelled (they would be
// fainter, hence measured wider): the predicted widths are lower bounds.
function studyReplay(){
  const Q=require('./star-quality'),D=STUDY_DEFS,[W,Hc]=D.view.css,[SW,SH]=D.view.scene,ps=D.view.starScale,N=D.tile,R=(N-1)/2;
  const HALTON=[[0.5,0.333],[0.25,0.667],[0.75,0.111],[0.125,0.444],[0.625,0.778],[0.375,0.222],[0.875,0.556],[0.0625,0.889]];
  const jit=[[0,0]];for(let n=2;n<=16;n++){const h=HALTON[(n-2)%8];jit.push([(h[0]-.5)*.625,(h[1]-.5)*.625]);}
  const sx=k=>(k+.5)*SW/W-.5,sy=k=>(k+.5)*SH/Hc-.5;
  const colSum=(j,Nc,s)=>{let c=0;for(let k=Math.max(0,Math.floor((j-1.5)*Nc/(Nc===W?SW:SH)));k<Nc;k++){const d=s(k)-j;if(d>=1)break;if(d>-1)c+=1-Math.abs(d);}return c;};
  const CX=new Float64Array(SW),CY=new Float64Array(SH);for(let j=0;j<SW;j++)CX[j]=colSum(j,W,sx)*SW/W;for(let j=0;j<SH;j++)CY[j]=colSum(j,Hc,sy)*SH/Hc;
  const vigAt=(x,y)=>{const u=(x+.5)/W-.5,v=(y+.5)/Hc-.5;return 1-.38*smooth(.18,.68,u*u+v*v);};
  const results={},far={cx:-1e5,cy:-1e5,fpx:1e9,thetaSh:0,thetaE:1};
  for(const [bgName,bg] of Object.entries(D.backgrounds)){
    const img=Q.readPng(path.join(root,bg.image)),cellFile=path.join(path.dirname(path.join(root,bg.image)),'cells',path.basename(bg.image).replace('-on.png','.json'));
    const real=JSON.parse(fs.readFileSync(cellFile,'utf8')).stars;
    const lin=new Float32Array(W*Hc*3);
    for(let y=0;y<Hc;y++)for(let x=0;x<W;x++){const vg=vigAt(x,y);for(let c=0;c<3;c++){const k=img.rgb[(y*W+x)*3+c];
      lin[(y*W+x)*3+c]=k?acesInv(Math.min(.999,Math.pow(k/255/vg,1/1.03)))/bg.expo:0;}}
    const stars=[];
    for(const s of real){
      if(s.x<R||s.y<R||s.x>=W-R||s.y>=Hc-R)continue;
      const tileBg=new Float64Array(N*N*3),colour=[0,0,0];
      for(let c=0;c<3;c++){let A=[[0,0,0],[0,0,0],[0,0,0]],B=[0,0,0];
        for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++){const v=lin[((s.y+dy)*W+s.x+dx)*3+c];tileBg[((dy+R)*N+dx+R)*3+c]=v;
          const d=Math.hypot(dx,dy);if(d>=4.5&&d<=7.5){const f=[1,dx,dy];for(let i=0;i<3;i++){B[i]+=f[i]*v;for(let j=0;j<3;j++)A[i][j]+=f[i]*f[j];}}}
        const sol=solve3(A,B);
        for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++)if(Math.hypot(dx,dy)<=3.5){const i=((dy+R)*N+dx+R)*3+c,plane=sol[0]+sol[1]*dx+sol[2]*dy;
          if(Math.hypot(dx,dy)<=3)colour[c]+=Math.max(0,tileBg[i]-plane);tileBg[i]=plane;}}
      const L=lum(...colour);if(!(L>0))continue;
      stars.push({s,tileBg,tint:colour.map(v=>v/L)});
    }
    const run=(st,cfg,E,X,Y,js,noise)=>{
      const sigma=cfg.sigmaCss*ps,j0=Math.floor(X)-6,i0=Math.floor(Y)-6,G=14,S=new Float64Array(G*G);
      for(const [ox,oy] of js){const px=[],py=[];
        for(let a=0;a<G;a++){const j=j0+a;px.push(.5*(erf((j+1-X-ox)/(Math.SQRT2*sigma))-erf((j-X-ox)/(Math.SQRT2*sigma))));}
        for(let b=0;b<G;b++){const j=i0+b;py.push(.5*(erf((j+1-Y-oy)/(Math.SQRT2*sigma))-erf((j-Y-oy)/(Math.SQRT2*sigma))));}
        for(let b=0;b<G;b++)for(let a=0;a<G;a++){let w=px[a]*py[b];if(cfg.compensate){const jx=j0+a,jy=i0+b;if(jx>=0&&jx<SW&&jy>=0&&jy<SH)w/=CX[jx]*CY[jy];}S[b*G+a]+=w/js.length;}}
      const at=(a,b)=>a>=0&&a<G&&b>=0&&b<G?S[b*G+a]:0;
      const bil=(s,t)=>{const a=Math.floor(s),b=Math.floor(t),fa=s-a,fb=t-b;return (1-fa)*(1-fb)*at(a,b)+fa*(1-fb)*at(a+1,b)+(1-fa)*fb*at(a,b+1)+fa*fb*at(a+1,b+1);};
      const bic=(s,t)=>{ // final.glsl sceneBicubic in texel-index coordinates
        const p=[s+.5,t+.5],t1=p.map(v=>Math.floor(v-.5)+.5),f=p.map((v,i)=>v-t1[i]);
        const w0=f.map(v=>v*(-.5+v*(1-.5*v))),w1=f.map(v=>1+v*v*(-2.5+1.5*v)),w2=f.map(v=>v*(.5+v*(2-1.5*v))),w3=f.map(v=>v*v*(-.5+.5*v));
        const w12=w1.map((v,i)=>v+w2[i]),t0=t1.map(v=>v-1),t3=t1.map(v=>v+2),t12=t1.map((v,i)=>v+w2[i]/w12[i]);
        const g=(u,v)=>bil(u-.5,v-.5);
        const c=g(t12[0],t0[1])*(w12[0]*w0[1])+g(t0[0],t12[1])*(w0[0]*w12[1])+g(t12[0],t12[1])*(w12[0]*w12[1])+g(t3[0],t12[1])*(w3[0]*w12[1])+g(t12[0],t3[1])*(w12[0]*w3[1]);
        const w=w12[0]*w0[1]+w0[0]*w12[1]+w12[0]*w12[1]+w3[0]*w12[1]+w12[0]*w3[1];return c/w;};
      const out=new Uint8Array(N*N*3);
      for(let ty=0;ty<N;ty++)for(let tx=0;tx<N;tx++){const x=st.s.x-R+tx,y=st.s.y-R+ty,ss=sx(x)-j0,tt=sy(y)-i0;
        const v=cfg.bicubic?bic(ss,tt):bil(ss,tt);
        const rgb=[0,1,2].map(c=>{const b=st.tileBg[(ty*N+tx)*3+c];return cfg.bicubic?Math.max(0,b+E*st.tint[c]*v):b+E*st.tint[c]*v;});
        const a=rgb.map(c=>Math.min(1,Math.max(0,aces(c*bg.expo)))),l=lum(...a),vg=vigAt(x,y);
        for(let c=0;c<3;c++){let q=Math.pow(Math.max(0,l+(a[c]-l)*1.18),1.03)*vg;q+=(noise()-.5)*.0036;out[(ty*N+tx)*3+c]=Math.max(0,Math.min(255,Math.round(255*Math.min(1,Math.max(0,q)))));}}
      return out;};
    const centre=st=>[(st.s.x+.5)*SW/W,(st.s.y+.5)*SH/Hc];
    const find=img=>Q.analyse(img,N,N,null,far).stars.find(t=>Math.abs(t.x-R)<=2&&Math.abs(t.y-R)<=2);
    // Fit the scene energy of each star with the P1 configuration.
    const cfgs=studyConfigs(ps),p1=cfgs.find(c=>c.name==='p1-calibration'),fitted=[];
    for(const st of stars){const [X,Y]=centre(st);let lo=1e-4,hi=1e3,ok=null;
      for(let it=0;it<40;it++){const m=Math.sqrt(lo*hi),f=find(run(st,p1,m,X,Y,jit,rng(7)));
        if(!f||f.excessCode<st.s.excessCode)lo=m;else{hi=m;ok=f;}}
      if(ok&&Math.abs(ok.excessCode-st.s.excessCode)<3)fitted.push({...st,E:hi,simWidthP1:ok.rmsWidth});}
    const med=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?(s.length%2?s[s.length>>1]:(s[s.length/2-1]+s[s.length/2])/2):NaN;};
    const res={stars:stars.length,fitted:fitted.length,calibration:{measuredWidth:med(fitted.map(f=>f.s.rmsWidth)),simulatedWidth:med(fitted.map(f=>f.simWidthP1)),
      measuredP1:bg.measuredP1},configs:{}};
    for(const cfg of cfgs.concat(bicubicConfigs(ps))){const widths=[],subs=[];let kept=0;
      for(const st of fitted){const [X,Y]=centre(st),E=st.E*cfg.level/p1.level;
        const r=find(run(st,cfg,E,X,Y,jit,rng(11)));if(!r)continue;kept++;widths.push(r.rmsWidth);
        const frames=[];const nz=rng(13);for(let k=0;k<8;k++)frames.push(run(st,cfg,E,X+k/8,Y,[[0,0]],nz));
        const s0=find(frames[0]);if(s0){const sp=Q.subpixel(frames,N,N,[s0]);if(sp.tracked)subs.push(sp.medianVariation);}}
      res.configs[cfg.name]={kept,width:med(widths),subpixel:med(subs),tracked:subs.length,sigmaCss:+cfg.sigmaCss.toFixed(4),compensate:!!cfg.compensate,bicubic:!!cfg.bicubic,level:+cfg.level.toFixed(4)};
      console.log(JSON.stringify({bg:bgName,name:cfg.name,...res.configs[cfg.name]}));}
    console.log(JSON.stringify({bg:bgName,stars:res.stars,fitted:res.fitted,calibration:res.calibration}));
    results[bgName]=res;
  }
  fs.mkdirSync(DIR,{recursive:true});fs.writeFileSync(path.join(DIR,'study.json'),JSON.stringify({defs:STUDY_DEFS,results},null,1)+'\n');
  return results;
}
function solve3(A,b){const m=A.map((r,i)=>[...r,b[i]]);for(let i=0;i<3;i++){let p=i;for(let k=i+1;k<3;k++)if(Math.abs(m[k][i])>Math.abs(m[p][i]))p=k;[m[i],m[p]]=[m[p],m[i]];
  for(let k=0;k<3;k++)if(k!==i){const f=m[k][i]/m[i][i];for(let j=i;j<4;j++)m[k][j]-=f*m[i][j];}}return m.map((r,i)=>r[3]/r[i]);}
// Counterfactual only: the Cinema upscale filter under the Physique tone curve.
function bicubicConfigs(ps){const LQ=PHYSICS_POINT_LEVEL;return [{name:'cf-q1-bicubic',level:LQ,sigmaCss:.72,bicubic:true},{name:'cf-p1-bicubic',level:1/2.17,sigmaCss:.72,bicubic:true}];}
// ---------------------------------------------------------------------------
// Scene-energy readout (GPU, diagnostic copies from make-variants.js).
// ENERGY_DIR=<dir holding p0, q1, q2, p0-r, p0-g, p0-b copies>.
function decodeScene(rgb,w,h,sw,sh){const L=new Float64Array(sw*sh);
  for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){const i=(y*w+x)*3,e=rgb[i];L[y*sw+x]=e?(1+(rgb[i+1]*256+rgb[i+2])/65536)*2**(e-128):0;}return L;}
async function energyRender(){
  const H=require('./browser-harness'),F=require('./fixtures'),Q=require('./star-quality'),V=Q.views(F)[DEFINITIONS.energy.view];
  const base=path.resolve(process.env.ENERGY_DIR),versions=(process.env.VERSIONS||'p0,q1,q2').split(',').filter(Boolean);
  const outDir=path.join(DIR,'energy');fs.mkdirSync(outDir,{recursive:true});
  for(const version of versions)for(const api of DEFINITIONS.apis){
    const jobs=[{kind:'on',v:V.v},{kind:'off',v:{...V.v,stars:false}}];
    if(version==='p0')jobs.push({kind:'gain2',v:{...V.v,skyGain:V.v.skyGain*DEFINITIONS.energy.skyGainCheck}});
    const o=F.options('browser',{API:api,WIDTH:'1280',HEIGHT:'592',SAMPLES:'16',QUALITY:'medium'});o.sourceDir=path.join(base,version);
    const run=await H.start(o);
    try{const page=await H.openApp(run,o,api);assert.equal(page.testHardware.software,false,'hardware GPU required');
      for(const j of jobs){await H.prepare(page,o,j.v);const r=await H.render(page,16,true);
        const f=path.join(outDir,`${version}-${api}-${j.kind}.png`);fs.writeFileSync(f,Q.png(Buffer.from(r.b64,'base64'),r.w,r.h));
        console.log(JSON.stringify({saved:path.relative(root,f),sceneSize:page.testHardware.sceneSize}));}
      H.check(page);}finally{await run.close();}
  }
}
function energyRegion(api){
  const Q=require('./star-quality'),off=Q.readPng(path.join(DIR,`matrix-${DEFINITIONS.measureView}-${api}-${DEFINITIONS.base}-off.png`));
  const W=off.w,Hc=off.h,[sw,sh]=STUDY_DEFS.view.scene,g=Q.geometry(W,Hc),m=Q.masks(off.rgb,W,Hc,g),keep=new Uint8Array(sw*sh);
  const x1=Math.floor(DEFINITIONS.energy.regionFraction*sw);
  for(let y=0;y<sh;y++)for(let x=0;x<x1;x++){let bad=false;
    for(let cy=Math.floor(y*Hc/sh);cy<=Math.min(Hc-1,Math.ceil((y+1)*Hc/sh)-1)&&!bad;cy++)for(let cx=Math.floor(x*W/sw);cx<=Math.min(W-1,Math.ceil((x+1)*W/sw)-1);cx++){const q=cy*W+cx;if(m.disk[q]||m.shadow[q]){bad=true;break;}}
    if(!bad)keep[y*sw+x]=1;}
  return {keep,cssMask:m,W,Hc,sw,sh};
}
function energyJudge(){
  const Q=require('./star-quality'),out={};
  const read=(v,api,kind)=>{const f=path.join(DIR,'energy',`${v}-${api}-${kind}.png`);if(!fs.existsSync(f))return null;const p=Q.readPng(f),[sw,sh]=STUDY_DEFS.view.scene;return decodeScene(p.rgb,p.w,p.h,sw,sh);};
  for(const api of DEFINITIONS.apis){
    const R=energyRegion(api),mean=L=>{let s=0,n=0;for(let i=0;i<L.length;i++)if(R.keep[i]){s+=L[i];n++;}return {mean:s/n,pixels:n};};
    const a={};
    for(const v of ['p0','q1','q2']){const on=read(v,api,'on'),off=read(v,api,'off');if(!on||!off)continue;
      const mo=mean(on),mf=mean(off);a[v]={on:mo.mean,off:mf.mean,sky:mo.mean-mf.mean,pixels:mo.pixels};
      if(v==='p0'){const g2=read(v,api,'gain2');if(g2)a[v].gain2Ratio=(mean(g2).mean-mf.mean)/(mo.mean-mf.mean);}}
    for(const v of ['q1','q2'])if(a[v]&&a.p0)a[v].vsP0=a[v].sky/a.p0.sky;
    // Display check on P0: per-channel readouts through the Physique final pass.
    const ch=['r','g','b'].map(c=>{const f=path.join(DIR,'energy',`p0-${c}-${api}-on.png`);if(!fs.existsSync(f))return null;const p=Q.readPng(f),[sw,sh]=STUDY_DEFS.view.scene;return decodeScene(p.rgb,p.w,p.h,sw,sh);});
    const disp=path.join(DIR,`matrix-${DEFINITIONS.measureView}-${api}-${DEFINITIONS.base}-on.png`);
    if(ch.every(Boolean)&&fs.existsSync(disp)){
      const img=Q.readPng(disp),{W,Hc,sw,sh,cssMask}=R,expo=1;let sp=0,sr=0,n=0;
      const bil=(L,s,t)=>{s=Math.min(sw-1,Math.max(0,s));t=Math.min(sh-1,Math.max(0,t));const a=Math.min(sw-2,Math.floor(s)),b=Math.min(sh-2,Math.floor(t)),fa=s-a,fb=t-b;
        return (1-fa)*(1-fb)*L[b*sw+a]+fa*(1-fb)*L[b*sw+a+1]+(1-fa)*fb*L[(b+1)*sw+a]+fa*fb*L[(b+1)*sw+a+1];};
      const LIN=Q.LIN,x1=Math.floor(DEFINITIONS.energy.regionFraction*W);
      for(let y=0;y<Hc;y++)for(let x=0;x<x1;x++){const q=y*W+x;if(cssMask.disk[q]||cssMask.shadow[q])continue;
        const s=(x+.5)*sw/W-.5,t=(y+.5)*sh/Hc-.5,c=ch.map(L=>Math.min(1,Math.max(0,aces(bil(L,s,t)*expo))));
        const l=lum(...c),u=(x+.5)/W-.5,v=(y+.5)/Hc-.5,vg=1-.38*smooth(.18,.68,u*u+v*v);
        // Display grain (uniform, +/-0.0018 below luma 0.5) taken as its exact
        // expectation over the 8-bit rounding: at these levels most codes are
        // 0-2 and rounding without it would drop most of the light.
        const ev=c.map(k=>{const y=Math.min(1,Math.max(0,Math.pow(Math.max(0,l+(k-l)*1.18),1.03)*vg))*255,a=.0018*255;
          let e=0;for(let q=Math.max(0,Math.floor(y-a-.5));q<=Math.min(255,Math.ceil(y+a+.5));q++){const lo=Math.max(q-.5,y-a),hi=Math.min(q+.5,y+a);if(hi>lo)e+=LIN[q]*(hi-lo)/(2*a);}return e;});
        sp+=lum(...ev);sr+=lum(LIN[img.rgb[q*3]],LIN[img.rgb[q*3+1]],LIN[img.rgb[q*3+2]]);n++;}
      a.displayCheck={predicted:sp/n,real:sr/n,ratio:(sp/n)/(sr/n),pixels:n};
    }
    out[api]=a;
  }
  if(out.webgl2?.p0&&out.webgpu?.p0)out.apiAgreement=out.webgpu.p0.sky/out.webgl2.p0.sky;
  console.log(JSON.stringify(out,null,1));
  fs.writeFileSync(path.join(DIR,'energy-report.json'),JSON.stringify(out,null,1)+'\n');
  return out;
}
// ---------------------------------------------------------------------------
// Judgement (CPU): reads the star-quality cells, the energy report and the
// timing reports in DIR.
const cellName=(part,view,api,version)=>`${part}-${view}-${api}-${version}`;
function cellOf(view,api,version,part='matrix'){const f=path.join(DIR,'cells',cellName(part,view,api,version)+'.json');
  if(!fs.existsSync(f))return null;const c=JSON.parse(fs.readFileSync(f,'utf8'));return c.status==='done'?c:null;}
function imageOf(view,api,version,kind='on',part='matrix'){const Q=require('./star-quality'),f=path.join(DIR,cellName(part,view,api,version)+'-'+kind+'.png');return fs.existsSync(f)?Q.readPng(f):null;}
function rmse(a,b){assert.equal(a.length,b.length);let s=0;for(let i=0;i<a.length;i++){const d=a[i]-b[i];s+=d*d;}return Math.sqrt(s/a.length);}
function timingVerdict(name){const f=path.join(DIR,name,'report.json');if(!fs.existsSync(f))return null;const r=JSON.parse(fs.readFileSync(f,'utf8'));
  return {status:r.status,campaigns:(r.campaigns||[]).map(c=>({api:c.api,view:c.view,status:c.status,reason:c.reason||null,aa:c.aa&&{verdict:c.aa.verdict,ratio:c.aa.ratio,lower:c.aa.lower,upper:c.aa.upper},
    ab:c.ab&&{verdict:c.ab.verdict,ratio:c.ab.ratio,lower:c.ab.lower,upper:c.ab.upper},load:c.load?.loadAverage1m}))};}
function judge(){
  const Q=require('./star-quality'),D=DEFINITIONS,C=CRITERIA,cands=(process.env.CANDIDATES||'q1,q2').split(',').filter(Boolean),all=[D.base,...cands];
  const views=[D.measureView,D.cinemaReference,'doppler','film','sch','sch-physics-e1'],table=[];
  const meanEnergy=c=>{const e=c.stars.map(s=>s.energy);return e.length?e.reduce((a,b)=>a+b,0)/e.length:NaN;};
  for(const view of views)for(const api of D.apis)for(const v of all){const c=cellOf(view,api,v);if(!c)continue;
    table.push({view,api,version:v,detected:c.rest.detected,isolated:c.rest.isolated,outsideRing:c.rest.outsideRing,width:c.rest.medianRmsWidth,widthEdge:c.rest.edge.medianRmsWidth,
      axis:c.rest.medianAxisRatio,subpixel:c.subpixel?.medianVariation,subpixelP90:c.subpixel?.p90Variation,tracked:c.subpixel?.tracked,temporal:c.temporal?.temporalRmse,
      meanStarEnergy:meanEnergy(c),peakQuantiles:c.rest.peakCodeQuantiles});}
  const row=(view,api,v)=>table.find(t=>t.view===view&&t.api===api&&t.version===v);
  const parity={};for(const view of views)for(const v of all){const a=imageOf(view,'webgl2',v),b=imageOf(view,'webgpu',v);if(a&&b)(parity[view]||(parity[view]={}))[v]=rmse(a.rgb,b.rgb);}
  const identity={};for(const v of cands)for(const api of D.apis){const o={};
    for(const view of D.offViews){const a=imageOf(view,api,D.base,'off'),b=imageOf(view,api,v,'off');if(a&&b)o['off-'+view]=rmse(a.rgb,b.rgb);}
    for(const view of [...D.cinemaViews,...D.physicsViews,'sch-physics-e1']){const a=imageOf(view,api,D.base),b=imageOf(view,api,v);if(a&&b)o['on-'+view]=rmse(a.rgb,b.rgb);}
    (identity[v]||(identity[v]={}))[api]=o;}
  const energy=fs.existsSync(path.join(DIR,'energy-report.json'))?JSON.parse(fs.readFileSync(path.join(DIR,'energy-report.json'),'utf8')):null;
  const verdicts={};
  for(const v of cands){const fails=[],detail={};
    for(const api of D.apis){const k=`${D.measureView}/${api}`,r=row(D.measureView,api,v),ref=row(D.cinemaReference,api,D.base);
      if(!r){fails.push(`1 ${k}: missing cell`);continue;}
      detail['1/'+api]={isolated:r.isolated,outsideRing:r.outsideRing,tracked:r.tracked,width:r.width,axis:r.axis,subpixel:r.subpixel};
      if(!(r.isolated>=C.minStars&&r.outsideRing>=C.minStars&&r.tracked>=C.minStars))fails.push(`1 ${k}: not judged`);
      if(!(r.width<=C.widthMax))fails.push(`1 ${k}: width ${r.width.toFixed(3)}`);
      if(!(r.axis<=C.axisMax))fails.push(`1 ${k}: axis ${r.axis.toFixed(3)}`);
      if(!(r.subpixel<=C.subpixelMax))fails.push(`1 ${k}: sub-pixel ${(100*r.subpixel).toFixed(1)} %`);
      if(!ref)fails.push(`2 ${api}: missing Cinema reference`);
      else{const x=r.temporal/ref.temporal;detail['2/'+api]={candidate:r.temporal,cinema:ref.temporal,ratio:x,candidateStarEnergy:r.meanStarEnergy,cinemaStarEnergy:ref.meanStarEnergy,
        p0Physique:row(D.measureView,api,D.base)?.temporal};if(!(x<=C.temporalVsCinema))fails.push(`2 ${api}: temporal ${x.toFixed(3)} x Cinema`);}
      const e=energy?.[api]?.[v];if(!e)fails.push(`3 ${api}: missing energy`);else{detail['3/'+api]=e.vsP0;if(!(Math.abs(e.vsP0-1)<=C.sceneEnergyRelative))fails.push(`3 ${api}: scene energy x ${e.vsP0.toFixed(4)}`);}
      const id=identity[v]?.[api]||{};
      for(const view of D.offViews){const x=id['off-'+view];if(x===undefined)fails.push(`4 ${api}: no off-${view}`);else if(x>C.offRmse)fails.push(`4 ${api} off-${view}: RMSE ${x.toFixed(4)}`);}
      for(const view of D.cinemaViews){const x=id['on-'+view];if(x===undefined)fails.push(`5 ${api}: no ${view}`);else{detail[`5/${api}/${view}`]=x;if(!(x<C.cinemaRmseBelow))fails.push(`5 ${api} ${view}: RMSE ${x.toFixed(4)}`);}}
    }
    for(const view of D.physicsViews){const p=parity[view]||{};if(p[v]===undefined||p[D.base]===undefined){fails.push(`6 ${view}: missing parity`);continue;}
      detail['6/'+view]=p[v]/p[D.base];if(p[v]>p[D.base]*(1+C.parityRelative))fails.push(`6 ${view}: parity ${p[v].toFixed(4)} vs P0 ${p[D.base].toFixed(4)}`);}
    const t=[timingVerdict('timing-'+v),timingVerdict('timing-'+v+'-rerun')].filter(Boolean);detail['7']=t;
    const last=t[t.length-1];
    if(!last)fails.push('7: no timing campaign');
    else for(const c of last.campaigns){if(c.ab?.verdict==='regression')fails.push(`7 ${c.api}: regression`);if(c.status!=='valid'&&!c.ab)fails.push(`7 ${c.api}: invalid campaign (${c.reason})`);}
    verdicts[v]={pass:!fails.length,fails,detail};}
  // Images: High doppler WebGPU at app defaults and x4 crops of the left edge.
  const images=[],chosen=(process.env.CHOSEN||'').split(',').filter(Boolean),panelsOf=list=>list.map(v=>imageOf(D.highView,'webgpu',v,'on','high'));
  const show=chosen.length?[D.base,...chosen]:[D.base,...cands],panels=panelsOf(show);
  const row2=(ps,gap=8)=>{const h=ps[0].h,W=ps.reduce((s,p)=>s+p.w,0)+gap*(ps.length-1),o=new Uint8Array(W*h*3).fill(40);let x0=0;for(const p of ps){for(let y=0;y<h;y++)o.set(p.rgb.subarray(y*p.w*3,(y+1)*p.w*3),(y*W+x0)*3);x0+=p.w+gap;}return {rgb:o,w:W,h};};
  const crop=(img,{x,y,w,h},k=4)=>{const o=new Uint8Array(w*k*h*k*3);for(let yy=0;yy<h*k;yy++)for(let xx=0;xx<w*k;xx++){const s=((y+Math.floor(yy/k))*img.w+x+Math.floor(xx/k))*3,d=(yy*w*k+xx)*3;o[d]=img.rgb[s];o[d+1]=img.rgb[s+1];o[d+2]=img.rgb[s+2];}return {rgb:o,w:w*k,h:h*k};};
  if(panels.every(Boolean)){const tag=show.join('_');
    const f1=path.join(DIR,`physics2-high-${D.highView}-webgpu-${tag}.png`);fs.writeFileSync(f1,Q.png(...Object.values(row2(panels))));images.push(f1);
    const edge={x:0,y:Math.round(panels[0].h*.10),w:250,h:125};
    const f2=path.join(DIR,`physics2-crop4-edge-high-${D.highView}-webgpu-${tag}.png`);fs.writeFileSync(f2,Q.png(...Object.values(row2(panels.map(p=>crop(p,edge))))));images.push(f2);}
  const high={};for(const v of all){const c=cellOf(D.highView,'webgpu',v,'high');if(c)high[v]={detected:c.rest.detected,isolated:c.rest.isolated,width:c.rest.medianRmsWidth,axis:c.rest.medianAxisRatio,widthEdge:c.rest.edge.medianRmsWidth};}
  const f=(x,d=3)=>x===undefined||x===null||Number.isNaN(x)?'—':Number(x).toFixed(d);
  console.log('view api version | detected isolated outRing tracked | width axis subpixel (p90) | temporal | mean star energy');
  for(const r of table)console.log(`${r.view} ${r.api} ${r.version} | ${r.detected} ${r.isolated} ${r.outsideRing} ${r.tracked} | ${f(r.width)} ${f(r.axis)} ${f(r.subpixel)} (${f(r.subpixelP90)}) | ${f(r.temporal,4)} | ${f(r.meanStarEnergy,4)}`);
  const report={tool:'tools/star-physics-points.js',criteria:C,definitions:D,variants:VARIANTS,study:STUDY,level:PHYSICS_POINT_LEVEL,table,parity,identity,energy,high,verdicts,images};
  console.log(JSON.stringify({parity,identity,energy,high,verdicts,images},null,1));
  fs.writeFileSync(path.join(DIR,'physics2-report.json'),JSON.stringify(report,null,1)+'\n');
  return report;
}
// Study configurations, all written before the study ran. sigmaCss is the
// optical width floor (0.72 CSS px in 014d954, where every unmagnified star of
// these views sits). "tent" removes the variance the bilinear tent adds (1/6
// scene px^2) from the scene-pixel Gaussian; "compensate" divides each scene
// pixel's point contribution by the column sums of the bilinear upscale
// (normalised to mean 1), so the canvas sum of a point no longer depends on its
// sub-pixel position.
function studyConfigs(ps){
  const L1=1/2.17,LQ=PHYSICS_POINT_LEVEL,tent=Math.sqrt(Math.max(0,(0.72*ps)**2-1/6))/ps;
  const out=[{name:'p1-calibration',level:L1,sigmaCss:.72},{name:'q1',level:LQ,sigmaCss:.72},
    {name:'q1+compensate',level:LQ,sigmaCss:.72,compensate:true},
    {name:'q1+tent',level:LQ,sigmaCss:tent},{name:'q1+tent+compensate',level:LQ,sigmaCss:tent,compensate:true}];
  for(const s of [.4,.5,.6,.9,1.1])out.push({name:'sweep-'+s,level:LQ,sigmaCss:s},{name:'sweep-'+s+'+compensate',level:LQ,sigmaCss:s,compensate:true});
  return out;
}

if(require.main===module){
  if(process.argv.includes('--calibrate'))calibrate();
  else if(process.argv.includes('--study-population'))studyPopulation();
  else if(process.argv.includes('--energy'))energyRender().catch(e=>{console.error(e);process.exitCode=1;});
  else if(process.argv.includes('--energy-judge'))energyJudge();
  else if(process.argv.includes('--study'))studyReplay();
  else judge();
}
module.exports={CRITERIA,DEFINITIONS,VARIANTS,STUDY,PHYSICS_POINT_LEVEL};
