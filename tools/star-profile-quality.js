#!/usr/bin/env node
'use strict';
// AM8.d: optical profile of the Cinema stars (brightness law, bloom halo,
// B-V tints). Measures P0 (b5cceb4), 661d857 and candidate copies; it never
// changes the renderer. Candidates are copies served by SOURCE_DIR.
// GPU modes (through Portly, one job at a time, GPU_ARGS=--use-angle=metal):
//   Rest cells:  OUTPUT_DIR=artifacts/stars-2026-11-11/profile [SOURCE_DIR=<copy>] VERSIONS=<v> node tools/star-quality.js
//   Sky maps:    node tools/star-profile-quality.js --skymap
//                (diagnostic copies of b5cceb4 that write the sky direction of
//                each pixel; WebGL2; also chooses the named-star views)
//   Extras:      VERSION=<commit|label> [SOURCE_DIR=<copy>] node tools/star-profile-quality.js --extras
//                (bloom-off renders and named-star views of one version)
// CPU judgement: [CANDIDATES=a,b,c] node tools/star-profile-quality.js
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const Q=require('./star-quality');

// ---------------------------------------------------------------------------
// Guardrails fixed on 12 November 2026, before the first render of any
// candidate. Do not change. A candidate failing one is "écarté" (shown in the
// table, not proposable). Views film and sch (Cinema), WebGL2 and WebGPU,
// measured by tools/star-quality.js with its definitions unchanged.
const GUARDRAILS=Object.freeze({
  views:['film','sch'],apis:['webgl2','webgpu'],
  // 1. Matrix cells (1280x592, Medium): median RMS width <= 1.2 CSS px;
  //    median axis ratio <= 1.3; median sub-pixel variation <= 10 %.
  widthMax:1.2,axisMax:1.3,subpixelMax:.10,
  // 2. Temporal error <= 1.02 x P0's (same view, same API).
  temporalVsP0:1.02,
  // 3. Stars-off images (disk only) of film, sch and doppler, both APIs, RMSE 0
  //    against P0; the Physique view (doppler) with stars on, RMSE 0.
  offViews:['film','sch','doppler'],physicsView:'doppler',identityRmse:0,
  // 4. WebGL2/WebGPU RMSE of the rest image (film, sch) <= 1.01 x P0's.
  parityRelative:.01,
  // 5. No mass saturation: fewer than 1 % of the isolated stars have a pixel at
  //    255/255/255 within 1 px of their peak, on bloom-off renders (so the
  //    bloom is not what clips): film and sch matrix, both APIs, and the film
  //    High 2000x924 WebGPU capture.
  clippedShareMax:.01,
  // 6. tools/large-effect-timing.js, folders mode, A = copy of P0, B =
  //    candidate: no "regression" verdict (an invalid campaign may be rerun
  //    once, unchanged). Recorded from its own job, not computed here.
});
// Descriptive measures, no threshold: brightness/magnitude slope, limiting
// magnitude, detected stars, p90/p10 energy spread, displayed tints of the ten
// named stars, share of stars reaching the bloom.

// Definitions fixed before the first render of this sub-batch.
const DEFINITIONS=Object.freeze({
  base:'b5cceb4',reference:'661d857',
  // Sky maps: a diagnostic copy of P0 whose scene pass writes the sky direction
  // of the pixel's first ray (16 bits of longitude, or of latitude, in R and G;
  // B = 1 where the ray reaches the sky), and whose final pass copies the scene
  // texture unchanged. WebGL2, quality High (scene = canvas), one ray per pixel
  // (forcedBundleSamples 1), no jitter (first sample). Medium images are read
  // with a map of the same CSS size: the direction of a CSS pixel does not
  // depend on the scene resolution.
  mapQuality:'high',
  // Catalogue star -> pixel: the pixel whose sky direction is closest, if
  // closer than 1.5 x the angular size of a central pixel.
  predictTolerancePx:1.5,
  // Identification of a detected star: catalogue stars predicted within 2 px;
  // the brightest is the star; "certain" if no other catalogue star predicted
  // within 3 px is less than 1 magnitude fainter.
  matchRadiusPx:2,certaintyRadiusPx:3,certaintyMag:1,
  // Slope: least squares of log10(displayed energy) on the catalogue V, certain
  // isolated stars outside the Einstein-ring band; also with the energy divided
  // by the lens magnification read from the map (solid angle of a pixel,
  // finite differences over +-2 px, against the pinhole solid angle).
  // Limiting magnitude: catalogue stars predicted in the frame (8 px margin),
  // outside the disk/shadow masks and the ring band, with no brighter catalogue
  // star predicted within 4 px; detected if a detected peak (24/255 rule) lies
  // within 2 px. Completeness per 0.25 mag bin; the limit is the magnitude
  // where it falls through 50 % (linear interpolation between bin centres).
  crowdRadiusPx:4,completenessBin:.25,completenessLevel:.5,
  // Bloom: displayed energy (linear) of the bloom-on minus the bloom-off render
  // within 12 px of the star, minus the median of the same difference over the
  // 14-16 px annulus; "reaches the bloom" if that excess is >= 1 % of the
  // star's own energy in the bloom-off render (star-quality window), "visible
  // halo" if >= 5 %.
  bloomRadiusPx:12,bloomAnnulusPx:[14,16],bloomReachShare:.01,bloomVisibleShare:.05,
  // Named stars, found in tools/stars.8.json by Hipparcos number, checked
  // against their known position (0.1 deg) and V (0.1 mag).
  named:[
    {name:'Sirius',hip:32349,ra:101.287,dec:-16.716,v:-1.44},
    {name:'Vega',hip:91262,ra:279.235,dec:38.784,v:0.03},
    {name:'Rigel',hip:24436,ra:78.634,dec:-8.202,v:0.18},
    {name:'Betelgeuse',hip:27989,ra:88.793,dec:7.407,v:0.45},
    {name:'Antares',hip:80763,ra:247.352,dec:-26.432,v:1.06},
    {name:'Aldebaran',hip:21421,ra:68.980,dec:16.509,v:0.87},
    {name:'Arcturus',hip:69673,ra:213.915,dec:19.182,v:-0.05},
    {name:'Capella',hip:24608,ra:79.172,dec:45.998,v:0.08},
    {name:'Spica',hip:65474,ra:201.298,dec:-11.161,v:0.98},
    {name:'Pollux',hip:37826,ra:116.329,dec:28.026,v:1.16}
  ],
  // Named-star views: the film view (Kerr a*=0.6, Cinema, dist 17.5, app
  // defaults) with yaw and pitch solved so the unlensed star falls at one of
  // these camera-plane positions (uv, y up, x scaled by the aspect), tried in
  // order; the first where the lensed image is found, outside the disk and
  // shadow masks and the ring band, is kept. Medium 1280x592 WebGPU, 16 samples.
  namedTargets:[[-1.25,.5],[1.25,.5],[-1.25,-.5],[1.25,-.5]],
  // Displayed tint: background-subtracted linear RGB summed within 3 px of the
  // local luminance maximum (searched within 3 px of the predicted pixel);
  // background = per-channel median of the 6-8 px annulus.
  tintRadiusPx:3,
  // Images: film High 2000x924 WebGPU; x4 crops of the left edge
  // (star-quality rule) and of 250x125 px centred on the brightest certain
  // isolated star of P0 outside the ring band.
  crop:{w:250,h:125}
});
// Candidates, described before they are measured (labels of SOURCE_DIR copies).
// Written on 12 November 2026 after the P0 measurements (step 1) and before
// any candidate render. Each changes only the brightness stored per catalogue
// point in bakeStarPoints() (atlas field read by resolveSky in GLSL and WGSL
// alike); profile, width, gain, bloom, exposure, tone curve, the faint layer
// and the full sky (Physique look, unresolved fallback) are untouched.
//   P0: vis = f/(1+0.16 f), f = 10^(-0.4 (max(V,-1.4) - 4.6)).
//   A : vis = f. No compression: the scene energy follows the catalogue
//       magnitude at 0.4 dex/mag; stars fainter than V 6 change by < 5 %, V 2
//       x2.75, V 0 x12; the halo of the brightest is left to the bloom.
//   B : vis = 2.17 f. A, with the whole point field raised by k = 2.17, so the
//       stars detected outside the disk/shadow masks in the Medium film view
//       move from P0's 122 towards 661d857's 270: k = 10^(0.4 dm), dm =
//       log10(270/122) / 0.410, 0.410 = dlog10 N/dV of the catalogue stars
//       predicted in that frame around P0's limiting magnitude (5.05).
//   C : vis = 2.17 f/(1+0.16 f). The same level k with P0's compression kept:
//       separates the level (P0 stars carry 0.13x / 0.23x the displayed energy
//       of 661d857 for the same stars, Medium / High) from the law.
const VARIANTS=Object.freeze({
  '661d857':'661d857 (étoiles texturées)',
  b5cceb4:'P0 b5cceb4 (AM8.c)',
  a:'A — vis = f (loi physique, sans compression)',
  b:'B — vis = 2,17 f (A, niveau relevé)',
  c:'C — vis = 2,17 f/(1+0,16 f) (niveau relevé, compression de P0 gardée)'
});
const LAWS=Object.freeze({a:'flux',b:'2.17*flux',c:'2.17*flux/(1+0.16*flux)'});

const root=path.join(__dirname,'..');
const OUT=path.resolve(process.env.OUTPUT_DIR||path.join(root,'artifacts/stars-2026-11-11/profile'));
const EXTRA=path.join(OUT,'extras');
const W0=1280,H0=592,WH=2000,HH=924;
const isCommit=v=>/^[a-f0-9]{7,40}$/.test(v);

// ---------------------------------------------------------------------------
// Catalogue and palette (CPU).
function catalogue(){
  const feats=JSON.parse(fs.readFileSync(path.join(root,'tools/stars.8.json'),'utf8')).features;
  return feats.map((f,i)=>{const [lon,lat]=f.geometry.coordinates;let bv=parseFloat(f.properties.bv);if(!Number.isFinite(bv))bv=.5;
    return {i,hip:f.id,lon:((lon%360)+360)%360,lat,mag:parseFloat(f.properties.mag),bv:Math.min(2,Math.max(-.5,bv)),bvRaw:f.properties.bv};});
}
function bvToRGBFrom(html){
  const a=html.indexOf('function bvToRGB(bv){'),b=html.indexOf('\n}\n',a);assert(a>0&&b>a,'bvToRGB in index.html');
  return Function(html.slice(a,b+2)+'\nreturn bvToRGB;')();
}
// Palette entry used by the atlas: B-V coded on 8 bits as stars.js does.
const paletteIndex=bv=>Math.round((bv+.5)/2.5*255);
function namedStars(cat){
  return DEFINITIONS.named.map(n=>{
    const s=cat.find(c=>c.hip===n.hip);if(!s)return {...n,found:false};
    const dRa=((s.lon-n.ra+540)%360)-180,ok=Math.abs(dRa)<.1&&Math.abs(s.lat-n.dec)<.1&&Math.abs(s.mag-n.v)<.1;
    return {...n,found:ok,index:s.i,lon:s.lon,lat:s.lat,mag:s.mag,bv:s.bv,bvRaw:s.bvRaw};
  });
}

// ---------------------------------------------------------------------------
// Camera (orbit, app conventions: posFromOrbit / lookMatrixToward).
const FOCAL=1/Math.tan(23*Math.PI/180);
function basis(yaw,pitch){
  const P=[Math.cos(pitch)*Math.sin(yaw),Math.sin(pitch),Math.cos(pitch)*Math.cos(yaw)],f=P.map(x=>-x);
  const r=[Math.cos(yaw),0,-Math.sin(yaw)],u=[r[1]*f[2]-r[2]*f[1],r[2]*f[0]-r[0]*f[2],r[0]*f[1]-r[1]*f[0]];
  return {f,r,u};
}
const dirOf=(lon,lat)=>{const a=lon*Math.PI/180,b=lat*Math.PI/180;return [Math.cos(b)*Math.cos(a),Math.sin(b),Math.cos(b)*Math.sin(a)];};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function unlensedUv(S,yaw,pitch){const {f,r,u}=basis(yaw,pitch),z=dot(S,f);return z>0?[FOCAL*dot(S,r)/z,FOCAL*dot(S,u)/z]:null;}
function solveView(S,[tx,ty]){
  let best={e:Infinity};
  const ev=(yaw,pitch)=>{if(Math.abs(pitch)>1.35)return;const uv=unlensedUv(S,yaw,pitch);if(!uv)return;const e=(uv[0]-tx)**2+(uv[1]-ty)**2;if(e<best.e)best={e,yaw,pitch};};
  for(let y=-180;y<180;y+=1)for(let p=-77;p<=77;p+=1)ev(y*Math.PI/180,p*Math.PI/180);
  for(let step=.5*Math.PI/180;step>1e-6;step/=2){const b=best;for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)ev(b.yaw+i*step,b.pitch+j*step);}
  return best;
}
const uvToPixel=([x,y],w,h)=>[((x/(w/h))+1)/2*w-.5,(1-y)/2*h-.5];
const pixelToUv=(x,y,w,h)=>[((x+.5)/w*2-1)*w/h,1-(y+.5)/h*2];

// ---------------------------------------------------------------------------
// Sky maps.
function decodeMaps(lonImg,latImg){
  const n=lonImg.w*lonImg.h,lon=new Float64Array(n),lat=new Float64Array(n),valid=new Uint8Array(n);
  for(let p=0;p<n;p++){const a=lonImg.rgb,b=latImg.rgb;
    if(a[p*3+2]<128||b[p*3+2]<128)continue;valid[p]=1;
    lon[p]=(a[p*3]*256+a[p*3+1])/65536*360;lat[p]=(.5-(b[p*3]*256+b[p*3+1])/65536)*180;}
  return {w:lonImg.w,h:lonImg.h,lon,lat,valid};
}
function angDeg(lon1,lat1,lon2,lat2){
  const a=dirOf(lon1,lat1),b=dirOf(lon2,lat2);return Math.acos(Math.min(1,Math.max(-1,dot(a,b))))*180/Math.PI;
}
function hashCatalogue(cat,cell=.25){
  const grid=new Map(),key=(i,j)=>i*4096+j;
  for(const s of cat){const k=key(Math.floor((s.lat+90)/cell),Math.floor(s.lon/cell));if(!grid.has(k))grid.set(k,[]);grid.get(k).push(s);}
  const nLon=Math.round(360/cell);
  return (lon,lat,r)=>{const out=[],i0=Math.floor((lat+90)/cell),di=Math.ceil(r/cell),cl=Math.max(.02,Math.cos(Math.min(89.9,Math.abs(lat)+r)*Math.PI/180));
    const dj=Math.min(nLon,Math.ceil(r/cell/cl)+1),j0=Math.floor(lon/cell);
    for(let i=i0-di;i<=i0+di;i++)for(let j=j0-dj;j<=j0+dj;j++){const g=grid.get(key(i,((j%nLon)+nLon)%nLon));if(g)out.push(...g);}
    return out;};
}
// For every catalogue star, the pixel whose sky direction is closest.
function predict(map,cat,query){
  const pixDeg=2*Math.atan(1/FOCAL)/map.h*180/Math.PI,tol=DEFINITIONS.predictTolerancePx*pixDeg;
  const best=new Map();
  for(let y=0;y<map.h;y++)for(let x=0;x<map.w;x++){const p=y*map.w+x;if(!map.valid[p])continue;
    for(const s of query(map.lon[p],map.lat[p],tol)){const d=angDeg(map.lon[p],map.lat[p],s.lon,s.lat);if(d>tol)continue;
      const b=best.get(s.i);if(!b||d<b.d)best.set(s.i,{d,x,y});}}
  return best;
}
function magnification(map,x,y){
  const k=2,at=(xx,yy)=>{if(xx<0||yy<0||xx>=map.w||yy>=map.h)return null;const p=yy*map.w+xx;return map.valid[p]?dirOf(map.lon[p],map.lat[p]):null;};
  const a=at(x-k,y),b=at(x+k,y),c=at(x,y-k),d=at(x,y+k);if(!a||!b||!c||!d)return NaN;
  const dx=b.map((v,i)=>(v-a[i])/(2*k)),dy=d.map((v,i)=>(v-c[i])/(2*k));
  const cr=[dx[1]*dy[2]-dx[2]*dy[1],dx[2]*dy[0]-dx[0]*dy[2],dx[0]*dy[1]-dx[1]*dy[0]],omega=Math.hypot(...cr);
  const fpx=map.h/2*FOCAL,t=Math.atan(Math.hypot(x+.5-map.w/2,y+.5-map.h/2)/fpx),omega0=Math.cos(t)**3/(fpx*fpx);
  return omega>0?omega0/omega:NaN;
}

// ---------------------------------------------------------------------------
// Image helpers.
const readImg=f=>fs.existsSync(f)?Q.readPng(f):null;
function save(file,img){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,Q.png(img.rgb,img.w,img.h));return file;}
function rmse(a,b){assert.equal(a.length,b.length);let s=0;for(let i=0;i<a.length;i++){const d=a[i]-b[i];s+=d*d;}return Math.sqrt(s/a.length);}
function cropK(img,{x,y,w,h},k=4){const o=new Uint8Array(w*k*h*k*3);
  for(let yy=0;yy<h*k;yy++)for(let xx=0;xx<w*k;xx++){const s=((y+Math.floor(yy/k))*img.w+x+Math.floor(xx/k))*3,d=(yy*w*k+xx)*3;o[d]=img.rgb[s];o[d+1]=img.rgb[s+1];o[d+2]=img.rgb[s+2];}
  return {rgb:o,w:w*k,h:h*k};}
function grid(panels,cols,gap=16){
  const w=panels[0].w,h=panels[0].h,rows=Math.ceil(panels.length/cols),W=cols*w+(cols-1)*gap,H=rows*h+(rows-1)*gap,o=new Uint8Array(W*H*3).fill(40);
  panels.forEach((p,i)=>{assert(p.w===w&&p.h===h);const x0=(i%cols)*(w+gap),y0=Math.floor(i/cols)*(h+gap);
    for(let y=0;y<h;y++)o.set(p.rgb.subarray(y*w*3,(y+1)*w*3),((y0+y)*W+x0)*3);});
  return {rgb:o,w:W,h:H};
}
const median=a=>{if(!a.length)return NaN;const s=Float64Array.from(a).sort();const m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;};
function ring(w,h,x,y,[r0,r1]){const out=[];for(let dy=-r1;dy<=r1;dy++)for(let dx=-r1;dx<=r1;dx++){const d=Math.hypot(dx,dy);if(d<r0||d>r1)continue;
  const xx=x+dx,yy=y+dy;if(xx>=0&&yy>=0&&xx<w&&yy<h)out.push(yy*w+xx);}return out;}
function linearRgb(img){const n=img.w*img.h,o=new Float32Array(n*3);for(let i=0;i<n*3;i++)o[i]=Q.LIN[img.rgb[i]];return o;}
const toCode=v=>{v=Math.min(1,Math.max(0,v));return Math.round(255*(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055));};
const hex=c=>'#'+c.map(v=>v.toString(16).padStart(2,'0')).join('');

// ---------------------------------------------------------------------------
// Rendering (GPU).
function filmSpec(F){return Q.views(F);}
async function session(H,F,{api,width,height,quality,version,sourceDir},jobs){
  const o=F.options('browser',{API:api,WIDTH:String(width),HEIGHT:String(height),SAMPLES:'16',QUALITY:quality,BASELINE:sourceDir?undefined:version});
  if(sourceDir)o.sourceDir=sourceDir;
  const run=await H.start(o);
  try{
    const page=await H.openApp(run,o,api);assert.equal(page.testHardware.software,false,'hardware GPU required');
    assert.deepEqual(page.testHardware.sceneSize,o.sceneSize);
    for(const j of jobs){
      await H.prepare(page,o,j.v);const r=await H.render(page,j.samples||16,true);
      assert.deepEqual([r.w,r.h],[width,height]);if(j.samples===1)assert.equal(r.state.historyWeight,0);
      save(j.file,{rgb:Buffer.from(r.b64,'base64'),w:width,h:height});console.log(JSON.stringify({saved:path.relative(root,j.file)}));
    }
    H.check(page);
  }finally{await run.close();}
}
function diagnosticCopies(){
  const dir=path.join(EXTRA,'diag-copies'),html=execFileSync('git',['show',DEFINITIONS.base+':index.html'],{cwd:root,encoding:'utf8',maxBuffer:5e7});
  const stars=execFileSync('git',['show',DEFINITIONS.base+':stars.js'],{cwd:root,encoding:'utf8',maxBuffer:5e7});
  const rep=(t,a,b)=>{assert.equal(t.split(a).length,2,'one match: '+a.slice(0,50));return t.split(a).join(b);};
  const out={};
  for(const axis of ['lon','lat']){
    let h=rep(html,'  fragColor=vec4(color.rgb+sky/count,1.0);\n}',`  {
    // AM8.d diagnostic: sky direction of the first ray, 16 bits in R and G.
    vec3 d=skyDirection[0];
    float t=${axis==='lon'?'fract(atan(d.z,d.x)/(2.0*PI))':'clamp(0.5-asin(clamp(d.y,-1.0,1.0))/PI,0.0,0.999999)'};
    float q=floor(t*65536.0), hi=floor(q/256.0), lo=q-hi*256.0;
    fragColor=skyWeight[0]>0.0 ? vec4(hi/255.0,lo/255.0,1.0,1.0) : vec4(0.0,0.0,0.0,1.0);
  }
}`);
    h=rep(h,'void main(){\n  vec2 uv = vUv;\n  vec2 cc = uv-0.5;','void main(){\n  fragColor = vec4(texelFetch(uScene, ivec2(gl_FragCoord.xy), 0).rgb, 1.0);\n  if(uLook > -1.0) return;\n  vec2 uv = vUv;\n  vec2 cc = uv-0.5;');
    const d=path.join(dir,axis);fs.mkdirSync(d,{recursive:true});fs.writeFileSync(path.join(d,'index.html'),h);fs.writeFileSync(path.join(d,'stars.js'),stars);out[axis]=d;
    // The harness hashes these sources; the served page embeds its shaders.
    for(const f of ['shaders/glsl/scene.glsl','shaders/wgsl/scene.wgsl']){fs.mkdirSync(path.dirname(path.join(d,f)),{recursive:true});
      fs.writeFileSync(path.join(d,f),execFileSync('git',['show',DEFINITIONS.base+':'+f],{cwd:root,encoding:'utf8',maxBuffer:5e7}));}
  }
  return out;
}
async function skymap(){
  const H=require('./browser-harness'),F=require('./fixtures'),V=filmSpec(F),copies=diagnosticCopies();
  fs.mkdirSync(EXTRA,{recursive:true});
  const film=V.film.v,mapV=v=>({...v,forcedBundleSamples:1,accumulationMode:'reset'});
  const cat=catalogue(),named=namedStars(cat);
  const views=[];
  for(const n of named){if(!n.found)continue;const S=dirOf(n.lon,n.lat);
    DEFINITIONS.namedTargets.forEach((t,k)=>{const s=solveView(S,t);views.push({name:n.name,k,target:t,yaw:s.yaw,pitch:s.pitch,solveError:Math.sqrt(s.e)});});}
  for(const axis of ['lon','lat']){
    for(const [part,w,h] of [['matrix',W0,H0],['high',WH,HH]])
      await session(H,F,{api:'webgl2',width:w,height:h,quality:DEFINITIONS.mapQuality,sourceDir:copies[axis]},[{v:mapV(film),samples:1,file:path.join(EXTRA,`skymap-${part}-film-${axis}.png`)}]);
    await session(H,F,{api:'webgl2',width:W0,height:H0,quality:DEFINITIONS.mapQuality,sourceDir:copies[axis]},
      views.map(n=>({v:mapV({...film,yaw:n.yaw,pitch:n.pitch}),samples:1,file:path.join(EXTRA,`named-${n.name}-${n.k}-map-${axis}.png`)})));
  }
  await session(H,F,{api:'webgpu',width:W0,height:H0,quality:'medium',version:DEFINITIONS.base},
    views.map(n=>({v:{...film,yaw:n.yaw,pitch:n.pitch,stars:false},file:path.join(EXTRA,`named-${n.name}-${n.k}-off.png`)})));
  // Choose one view per star.
  const g=Q.geometry(W0,H0,46),chosen=[];
  for(const n of named){if(!n.found)continue;let pick=null;
    for(const relaxRing of [false,true])for(const v of views.filter(x=>x.name===n.name)){if(pick)break;
      const map=decodeMaps(Q.readPng(path.join(EXTRA,`named-${n.name}-${v.k}-map-lon.png`)),Q.readPng(path.join(EXTRA,`named-${n.name}-${v.k}-map-lat.png`)));
      const p=predict(map,[cat[n.index]],hashCatalogue([cat[n.index]])).get(n.index);if(!p)continue;
      if(p.x<10||p.y<10||p.x>=W0-10||p.y>=H0-10)continue;
      const off=Q.readPng(path.join(EXTRA,`named-${n.name}-${v.k}-off.png`)),m=Q.masks(off.rgb,W0,H0,g);
      let bad=false;for(const q of ring(W0,H0,p.x,p.y,[0,8]))if(m.disk[q]||m.shadow[q])bad=true;
      if(bad||(!relaxRing&&m.ring[p.y*W0+p.x]))continue;
      pick={...v,x:p.x,y:p.y,distDeg:p.d,inRing:!!m.ring[p.y*W0+p.x],magnification:magnification(map,p.x,p.y)};}
    chosen.push(pick?{...pick,name:n.name}:{name:n.name,unmeasured:true});}
  // Convention check: decoded direction vs the unlensed camera ray at the
  // corners of the film map (lensing makes them differ by a few degrees).
  const fm=decodeMaps(Q.readPng(path.join(EXTRA,'skymap-matrix-film-lon.png')),Q.readPng(path.join(EXTRA,'skymap-matrix-film-lat.png')));
  const corners=[[20,20],[W0-21,20],[20,H0-21],[W0-21,H0-21]].map(([x,y])=>{const p=y*W0+x,{f,r,u}=basis(film.yaw,film.pitch),[a,b]=pixelToUv(x,y,W0,H0);
    const d=[0,1,2].map(i=>r[i]*a+u[i]*b+f[i]*FOCAL),n=Math.hypot(...d),lat=Math.asin(d[1]/n)*180/Math.PI,lon=((Math.atan2(d[2],d[0])*180/Math.PI)+360)%360;
    return {x,y,valid:!!fm.valid[p],deflectionDeg:fm.valid[p]?angDeg(lon,lat,fm.lon[p],fm.lat[p]):null};});
  fs.writeFileSync(path.join(EXTRA,'named-views.json'),JSON.stringify({named,views,chosen,corners},null,1)+'\n');
  console.log(JSON.stringify({chosen,corners},null,1));
}
async function extras(){
  const H=require('./browser-harness'),F=require('./fixtures'),V=filmSpec(F),version=process.env.VERSION;
  assert(version,'VERSION=<commit|label>');const sourceDir=isCommit(version)?null:path.resolve(process.env.SOURCE_DIR||'');
  assert(isCommit(version)||process.env.SOURCE_DIR,'non-commit version needs SOURCE_DIR');
  const views=JSON.parse(fs.readFileSync(path.join(EXTRA,'named-views.json'),'utf8')).chosen.filter(c=>!c.unmeasured);
  const s={version,sourceDir};
  await session(H,F,{...s,api:'webgl2',width:W0,height:H0,quality:'medium'},['film','sch'].map(view=>({v:{...V[view].v,bloomOn:false},file:path.join(EXTRA,`bloomoff-matrix-${view}-webgl2-${version}.png`)})));
  await session(H,F,{...s,api:'webgpu',width:W0,height:H0,quality:'medium'},[
    ...['film','sch'].map(view=>({v:{...V[view].v,bloomOn:false},file:path.join(EXTRA,`bloomoff-matrix-${view}-webgpu-${version}.png`)})),
    ...views.map(n=>({v:{...V.film.v,yaw:n.yaw,pitch:n.pitch},file:path.join(EXTRA,`named-${n.name}-webgpu-${version}-on.png`)}))]);
  await session(H,F,{...s,api:'webgpu',width:WH,height:HH,quality:'high'},[{v:{...V.film.v,bloomOn:false},file:path.join(EXTRA,`bloomoff-high-film-webgpu-${version}.png`)}]);
}

// ---------------------------------------------------------------------------
// Judgement (CPU).
const cellFile=(part,view,api,v)=>path.join(OUT,'cells',`${part}-${view}-${api}-${v}.json`);
function cell(part,view,api,v){const f=cellFile(part,view,api,v);if(!fs.existsSync(f))return null;const c=JSON.parse(fs.readFileSync(f,'utf8'));return c.status==='done'?c:null;}
const img=(part,view,api,v,kind='on')=>readImg(path.join(OUT,`${part}-${view}-${api}-${v}-${kind}.png`));
function fit(points){const n=points.length;if(n<3)return {n,slope:NaN};
  let sx=0,sy=0;for(const [x,y] of points){sx+=x;sy+=y;}const mx=sx/n,my=sy/n;let sxx=0,sxy=0,syy=0;
  for(const [x,y] of points){sxx+=(x-mx)**2;sxy+=(x-mx)*(y-my);syy+=(y-my)**2;}
  const slope=sxy/sxx,res=Math.sqrt(Math.max(0,(syy-slope*sxy)/(n-2)));
  return {n,slope,intercept:my-slope*mx,r:sxy/Math.sqrt(sxx*syy),slopeSE:res/Math.sqrt(sxx),meanMag:mx};}
function brightness(v,part,cat,query,maps){
  const w=part==='high'?WH:W0,h=part==='high'?HH:H0,on=img(part,'film','webgpu',v),off=img(part,'film','webgpu',v,'off');
  if(!on||!off)return null;
  const map=maps[part],g=Q.geometry(w,h,46),pred=maps.pred[part];
  const a=Q.analyse(on.rgb,w,h,off.rgb,g),{code}=Q.luminance(on.rgb,w,h),det=Q.peaks(code,w,h,Q.DEFINITIONS.detectionExcessCode);
  // Predicted catalogue pixels, spatial hash.
  const byPix=new Map(),key=(x,y)=>y*w+x;for(const [i,p] of pred){const k=key(p.x,p.y);if(!byPix.has(k))byPix.set(k,[]);byPix.get(k).push(cat[i]);}
  const near=(x,y,r)=>{const out=[];for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){if(dx*dx+dy*dy>r*r||x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue;const l=byPix.get(key(x+dx,y+dy));if(l)for(const s of l)out.push({s,d:Math.hypot(dx,dy)});}return out;};
  const D=DEFINITIONS,ident=(x,y)=>{const c=near(x,y,D.matchRadiusPx).sort((p,q)=>p.s.mag-q.s.mag);if(!c.length)return null;
    const best=c[0].s,others=near(x,y,D.certaintyRadiusPx).filter(o=>o.s!==best&&o.s.mag<best.mag+D.certaintyMag);return {star:best,certain:!others.length};};
  const stars=a.stars.map(s=>{const id=ident(s.x,s.y);return {...s,id};});
  const certain=stars.filter(s=>s.id&&s.id.certain&&!s.inRing);
  const pts=certain.map(s=>[s.id.star.mag,Math.log10(s.energy)]);
  const ptsMu=certain.map(s=>{const mu=magnification(map,s.x,s.y);return Number.isFinite(mu)&&mu>0?[s.id.star.mag,Math.log10(s.energy/mu)]:null;}).filter(Boolean);
  const detIds=det.map(p=>ident(p.x,p.y)).filter(x=>x&&x.certain).map(x=>x.star.mag);
  // Completeness.
  const detGrid=new Set(det.map(p=>key(p.x,p.y))),hit=(x,y)=>{for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)if(dx*dx+dy*dy<=4&&detGrid.has(key(x+dx,y+dy)))return true;return false;};
  const bins=new Map();
  for(const [i,p] of pred){const s=cat[i];if(p.x<8||p.y<8||p.x>=w-8||p.y>=h-8)continue;const q=key(p.x,p.y);
    if(a.masks.disk[q]||a.masks.shadow[q]||a.masks.ring[q])continue;
    if(near(p.x,p.y,D.crowdRadiusPx).some(o=>o.s!==s&&o.s.mag<=s.mag))continue;
    const b=Math.floor(s.mag/D.completenessBin);if(!bins.has(b))bins.set(b,{n:0,d:0});const e=bins.get(b);e.n++;if(hit(p.x,p.y))e.d++;}
  const comp=[...bins.entries()].sort((x,y)=>x[0]-y[0]).map(([b,e])=>({mag:(b+.5)*D.completenessBin,n:e.n,detected:e.d,share:e.d/e.n}));
  let limit=NaN;for(let k=comp.length-1;k>0;k--){const A=comp[k-1],B=comp[k];if(A.n>=5&&B.n>=5&&A.share>=D.completenessLevel&&B.share<D.completenessLevel){limit=A.mag+(A.share-D.completenessLevel)/(A.share-B.share)*(B.mag-A.mag);break;}}
  const c=cell(part,'film','webgpu',v);
  return {detected:det.length,isolated:a.isolated,identified:stars.filter(s=>s.id).length,certain:certain.length,
    energySpread:c?.rest?.energySpreadP90P10,fit:fit(pts),fitLensCorrected:fit(ptsMu),
    magRange:certain.length?[Math.min(...certain.map(s=>s.id.star.mag)),Math.max(...certain.map(s=>s.id.star.mag))]:null,
    detectedMagRange:detIds.length?[Math.min(...detIds),Math.max(...detIds)]:null,limitingMag:limit,completeness:comp,
    starsTable:certain.map(s=>({x:s.x,y:s.y,mag:s.id.star.mag,bv:s.id.star.bv,energy:s.energy,excessCode:s.excessCode})),
    _certain:certain};
}
function bloomShare(v,part,certain){
  const w=part==='high'?WH:W0,h=part==='high'?HH:H0,on=img(part,'film','webgpu',v),bo=readImg(path.join(EXTRA,`bloomoff-${part}-film-webgpu-${v}.png`));
  if(!on||!bo||!certain)return null;
  const lo=linearRgb(on),lb=linearRgb(bo),L=(buf,p)=>.2126*buf[p*3]+.7152*buf[p*3+1]+.0722*buf[p*3+2];
  const D=DEFINITIONS,rows=[];
  for(const s of certain){const inner=ring(w,h,s.x,s.y,[0,D.bloomRadiusPx]),ann=ring(w,h,s.x,s.y,D.bloomAnnulusPx);
    const bg=median(ann.map(p=>L(lo,p)-L(lb,p)));let ex=0;for(const p of inner)ex+=L(lo,p)-L(lb,p)-bg;
    const own=ring(w,h,s.x,s.y,Q.DEFINITIONS.annulusPx),bgo=median(own.map(p=>L(lb,p)));let e=0;
    for(let dy=-5;dy<=5;dy++)for(let dx=-5;dx<=5;dx++){const x=s.x+dx,y=s.y+dy;if(x>=0&&y>=0&&x<w&&y<h)e+=Math.max(0,L(lb,y*w+x)-bgo);}
    rows.push({mag:s.id.star.mag,ratio:e>0?ex/e:NaN});}
  const reach=rows.filter(r=>r.ratio>=D.bloomReachShare),vis=rows.filter(r=>r.ratio>=D.bloomVisibleShare);
  return {n:rows.length,reachShare:reach.length/rows.length,visibleShare:vis.length/rows.length,
    brightestReaching:reach.length?Math.max(...reach.map(r=>r.mag)):null,maxRatio:Math.max(...rows.map(r=>r.ratio)),
    top:rows.sort((a,b)=>a.mag-b.mag).slice(0,8)};
}
function clipped(v){
  const out={};
  for(const [part,view,api] of [['matrix','film','webgl2'],['matrix','film','webgpu'],['matrix','sch','webgl2'],['matrix','sch','webgpu'],['high','film','webgpu']]){
    const w=part==='high'?WH:W0,h=part==='high'?HH:H0,bo=readImg(path.join(EXTRA,`bloomoff-${part}-${view}-${api}-${v}.png`)),off=img(part,view,api,v,'off');
    if(!bo||!off)continue;const a=Q.analyse(bo.rgb,w,h,off.rgb,Q.geometry(w,h,46));let n=0;
    for(const s of a.stars){let c=false;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const p=((s.y+dy)*w+s.x+dx)*3;if(bo.rgb[p]===255&&bo.rgb[p+1]===255&&bo.rgb[p+2]===255)c=true;}if(c)n++;}
    out[`${part}/${view}/${api}`]={isolated:a.isolated,clipped:n,share:a.isolated?n/a.isolated:NaN};
  }
  return out;
}
function tints(v,named,cat,bv2rgb){
  const file=path.join(EXTRA,'named-views.json');if(!fs.existsSync(file))return null;
  const nv=JSON.parse(fs.readFileSync(file,'utf8')),D=DEFINITIONS,out=[];
  for(const n of named){const ch=nv.chosen.find(c=>c.name===n.name);const pal=bv2rgb(paletteIndex(n.bv)/255*2.5-.5);
    const row={name:n.name,found:n.found,bv:n.bv,mag:n.mag,palette:pal.map(x=>+x.toFixed(4)),paletteRB:pal[0]/Math.max(pal[2],1e-6)};
    const on=ch&&!ch.unmeasured?readImg(path.join(EXTRA,`named-${n.name}-webgpu-${v}-on.png`)):null;
    if(on){const {code}=Q.luminance(on.rgb,W0,H0);let bx=ch.x,by=ch.y;
      for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){const x=ch.x+dx,y=ch.y+dy;if(code[y*W0+x]>code[by*W0+bx])[bx,by]=[x,y];}
      const lin=linearRgb(on),ann=ring(W0,H0,bx,by,Q.DEFINITIONS.annulusPx),bg=[0,1,2].map(c=>median(ann.map(p=>lin[p*3+c])));
      const S=[0,0,0];for(const p of ring(W0,H0,bx,by,[0,D.tintRadiusPx]))for(let c=0;c<3;c++)S[c]+=Math.max(0,lin[p*3+c]-bg[c]);
      const mx=Math.max(...S),norm=S.map(x=>x/mx),pk=[0,1,2].map(c=>on.rgb[(by*W0+bx)*3+c]);
      Object.assign(row,{x:bx,y:by,offsetPx:Math.hypot(bx-ch.x,by-ch.y),peakCode:pk,displayRB:S[0]/Math.max(S[2],1e-9),displayHex:hex(norm.map(toCode)),
        displaySaturation:(mx-Math.min(...S))/mx,energy:S.reduce((a,b)=>a+b,0)/3,inRing:ch.inRing,magnification:ch.magnification});}
    else row.unmeasured=true;
    row.paletteHex=hex(pal.map(toCode));row.paletteSaturation=(Math.max(...pal)-Math.min(...pal))/Math.max(...pal);
    out.push(row);}
  return out;
}
function judge(){
  const D=DEFINITIONS,G=GUARDRAILS,cands=(process.env.CANDIDATES||'a,b,c').split(',').filter(Boolean);
  const versions=[D.reference,D.base,...cands].filter(v=>cell('matrix','film','webgpu',v)||cell('high','film','webgpu',v));
  const cat=catalogue(),named=namedStars(cat),query=hashCatalogue(cat);
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8'),bv2rgb=bvToRGBFrom(html);
  const maps={pred:{}};
  for(const part of ['matrix','high']){const a=readImg(path.join(EXTRA,`skymap-${part}-film-lon.png`)),b=readImg(path.join(EXTRA,`skymap-${part}-film-lat.png`));
    if(a&&b){maps[part]=decodeMaps(a,b);maps.pred[part]=predict(maps[part],cat,query);}}
  const desc={},guard={};
  for(const v of versions){
    const d={};
    for(const part of ['matrix','high'])if(maps[part]){const b=brightness(v,part,cat,query,maps);if(b){d[part]={...b,bloom:bloomShare(v,part,b._certain)};delete d[part]._certain;}}
    for(const view of G.views)for(const api of G.apis){const c=cell('matrix',view,api,v);if(c)d[`counts/${view}/${api}`]={detected:c.rest.detected,isolated:c.rest.isolated,energySpread:c.rest.energySpreadP90P10,peakQuantiles:c.rest.peakCodeQuantiles};}
    d.tints=tints(v,named,cat,bv2rgb);d.clipped=clipped(v);desc[v]=d;
  }
  // Guardrails for candidates.
  for(const v of cands.filter(c=>versions.includes(c))){
    const fails=[],detail={};
    for(const view of G.views)for(const api of G.apis){const c=cell('matrix',view,api,v),p=cell('matrix',view,api,D.base),k=`${view}/${api}`;
      if(!c||!p||!c.subpixel||!c.temporal){fails.push(`${k}: missing cell`);continue;}
      const r={width:c.rest.medianRmsWidth,axis:c.rest.medianAxisRatio,subpixel:c.subpixel.medianVariation,temporal:c.temporal.temporalRmse,temporalVsP0:c.temporal.temporalRmse/p.temporal.temporalRmse};detail[k]=r;
      if(!(r.width<=G.widthMax))fails.push(`1 ${k}: width ${r.width.toFixed(3)}`);
      if(!(r.axis<=G.axisMax))fails.push(`1 ${k}: axis ${r.axis.toFixed(3)}`);
      if(!(r.subpixel<=G.subpixelMax))fails.push(`1 ${k}: subpixel ${(100*r.subpixel).toFixed(1)} %`);
      if(!(r.temporalVsP0<=G.temporalVsP0))fails.push(`2 ${k}: temporal x${r.temporalVsP0.toFixed(4)} P0`);}
    for(const api of G.apis){for(const view of G.offViews){const a=img('matrix',view,api,D.base,'off'),b=img('matrix',view,api,v,'off');
        if(!a||!b){fails.push(`3 ${api} off-${view}: missing`);continue;}const e=rmse(a.rgb,b.rgb);detail[`off/${view}/${api}`]=e;if(e>G.identityRmse)fails.push(`3 ${api} off-${view}: RMSE ${e.toFixed(4)}`);}
      const a=img('matrix',G.physicsView,api,D.base),b=img('matrix',G.physicsView,api,v);
      if(!a||!b)fails.push(`3 ${api} physics: missing`);else{const e=rmse(a.rgb,b.rgb);detail[`physics/${api}`]=e;if(e>G.identityRmse)fails.push(`3 ${api} physics: RMSE ${e.toFixed(4)}`);}}
    for(const view of G.views){const pa=[img('matrix',view,'webgl2',D.base),img('matrix',view,'webgpu',D.base)],ca=[img('matrix',view,'webgl2',v),img('matrix',view,'webgpu',v)];
      if(![...pa,...ca].every(Boolean)){fails.push(`4 ${view}: missing`);continue;}
      const p=rmse(pa[0].rgb,pa[1].rgb),c=rmse(ca[0].rgb,ca[1].rgb);detail[`parity/${view}`]={p0:p,candidate:c,ratio:c/p};if(c>p*(1+G.parityRelative))fails.push(`4 ${view}: parity ${c.toFixed(4)} vs P0 ${p.toFixed(4)}`);}
    const cl=desc[v].clipped;for(const k of ['matrix/film/webgl2','matrix/film/webgpu','matrix/sch/webgl2','matrix/sch/webgpu','high/film/webgpu']){
      if(!cl[k]){fails.push(`5 ${k}: missing bloom-off render`);continue;}if(!(cl[k].share<G.clippedShareMax))fails.push(`5 ${k}: ${cl[k].clipped}/${cl[k].isolated} clipped`);}
    guard[v]={pass:!fails.length,fails,detail,note:'guardrail 6 (cost) from its own job'};
  }
  // Images.
  const images=[],panels=versions.map(v=>({v,i:img('high','film','webgpu',v)})).filter(p=>p.i);
  if(panels.length){
    for(const p of panels)images.push(save(path.join(OUT,`profile-high-film-webgpu-${p.v}.png`),p.i));
    const tag=panels.map(p=>p.v).join('_');
    images.push(save(path.join(OUT,`profile-sheet-high-film-webgpu-${tag}.png`),grid(panels.map(p=>p.i),3)));
    const edge={x:0,y:Math.round(HH*.10),...D.crop};
    images.push(save(path.join(OUT,`profile-crop4-edge-high-film-webgpu-${tag}.png`),grid(panels.map(p=>cropK(p.i,edge)),panels.length)));
    const st=desc[D.base]?.high?.starsTable||[];const b=[...st].sort((a,c)=>a.mag-c.mag)[0];
    if(b){const box={x:Math.min(WH-D.crop.w,Math.max(0,Math.round(b.x-D.crop.w/2))),y:Math.min(HH-D.crop.h,Math.max(0,Math.round(b.y-D.crop.h/2))),...D.crop};
      desc.brightCrop={star:b,box};images.push(save(path.join(OUT,`profile-crop4-bright-high-film-webgpu-${tag}.png`),grid(panels.map(p=>cropK(p.i,box)),panels.length)));}
  }
  const report={tool:'tools/star-profile-quality.js',guardrails:G,definitions:D,variants:VARIANTS,versions,named,descriptive:desc,guardrailVerdicts:guard,images,
    skymapChecks:fs.existsSync(path.join(EXTRA,'named-views.json'))?JSON.parse(fs.readFileSync(path.join(EXTRA,'named-views.json'),'utf8')).corners:null};
  fs.writeFileSync(path.join(OUT,'profile-report.json'),JSON.stringify(report,null,1)+'\n');
  const f=(x,d=3)=>x===undefined||x===null||Number.isNaN(x)?'—':Number(x).toFixed(d);
  for(const v of versions){const d=desc[v];
    for(const part of ['matrix','high'])if(d[part]){const b=d[part];
      console.log(`${v} ${part}: detected ${b.detected} isolated ${b.isolated} certain ${b.certain} | slope ${f(b.fit.slope)} ±${f(b.fit.slopeSE)} (n ${b.fit.n}, r ${f(b.fit.r,2)}) lens-corrected ${f(b.fitLensCorrected.slope)} | mag ${b.magRange?b.magRange.map(x=>x.toFixed(2)).join('–'):'—'} limit ${f(b.limitingMag,2)} | spread ${f(b.energySpread,1)} | bloom reach ${f(b.bloom?.reachShare)} visible ${f(b.bloom?.visibleShare)} faintest reaching ${f(b.bloom?.brightestReaching,2)}`);}
    if(d.tints)for(const t of d.tints)console.log(`  ${v} ${t.name} B-V ${t.bv} palette ${t.paletteHex} R/B ${f(t.paletteRB,2)} | shown ${t.displayHex||'—'} R/B ${f(t.displayRB,2)} peak ${t.peakCode||'—'} sat ${f(t.displaySaturation,2)}`);
    console.log('  clipped',JSON.stringify(d.clipped));}
  console.log(JSON.stringify({guardrailVerdicts:guard,images},null,1));
}

if(require.main===module){
  const run=fn=>fn().catch(e=>{console.error(e);process.exitCode=1;});
  if(process.argv.includes('--skymap'))run(skymap);
  else if(process.argv.includes('--extras'))run(extras);
  else judge();
}
module.exports={GUARDRAILS,DEFINITIONS,VARIANTS,LAWS,catalogue,namedStars,bvToRGBFrom,paletteIndex,solveView,unlensedUv};
