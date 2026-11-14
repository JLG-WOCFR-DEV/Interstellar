#!/usr/bin/env node
'use strict';
// D7: builds milkyway.js, the Milky Way background of the sky, from the NASA
// SVS "Deep Star Maps 2020" (n. 4851) layer "Milky Way background" in
// celestial coordinates (milkyway_2020_4k.exr, 4096x2048, linear half float).
// The source stays outside the repository; its path is the first argument.
//
//   node tools/build-milkyway.js <milkyway_2020_4k.exr> [--out <file>]
//        [--format webp|jpeg] [--quality <n>] [--sharp-yuv] [--chroma 420|444]
//
// Steps, all deterministic: check the SHA-256 of the source; decode it with
// ffmpeg to linear float RGB; turn it into the application's orientation;
// reduce it to 2048x1024 by 2x2 box averaging; apply the level; code it on
// 8 bits with a gamma 4 curve; compress it (cwebp or ffmpeg); write a .js file
// that holds the image in base64 and its decoding parameters, like stars.js.
// No dependency beyond ffmpeg and cwebp, both already used by the D7 study.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const root=path.join(__dirname,'..');

const SOURCE=Object.freeze({
  file:'milkyway_2020_4k.exr',bytes:36436668,
  sha256:'2eb802d6e68d170b410f766c7fec07f7518619f6b6708fdc81e9302d93e74fdb',
  width:4096,height:2048,
  page:'https://svs.gsfc.nasa.gov/4851',
  title:'NASA SVS, Deep Star Maps 2020 (n. 4851), Milky Way background in celestial coordinates',
  retrieved:'2026-11-12'
});
// Credit lines requested on the source page (read on 13 November 2026).
const CREDITS=Object.freeze([
  'NASA/Goddard Space Flight Center Scientific Visualization Studio',
  'Gaia DR2: ESA/Gaia/DPAC'
]);
// Fixed production date written in the header, so the output is byte-for-byte
// reproducible. Change it only together with a parameter.
const BUILD_DATE='2026-11-13';
const OUT_W=2048,OUT_H=1024;
// Level of the D7 trial seen by the user (12 November 2026): the map times
// this factor has the luminance of the procedural band within 10 deg of the
// galactic plane (solid-angle weighted, on a 1024x512 box reduction). It is
// a calibration choice, not a physical result; both looks use it.
const MILKY_WAY_LEVEL=3.542560683086144;
// 8-bit transfer: code = round(255 * (v/MAX)^(1/GAMMA)), v = map x level.
// MAX is the 99.99th percentile of luminance (every 37th source pixel, in the
// application's orientation) times the level; brighter values clip (0.013 %
// of the channels). Gamma 4 puts the high-latitude floor near code 72, away
// from the compression noise of the darkest codes (gamma 2.4 put it at 23).
const GAMMA=4,MAX_PERCENTILE=.9999,PERCENTILE_STRIDE=37;
const DEFAULT_ENCODING=Object.freeze({format:'webp',quality:90,sharpYuv:false,chroma:'420'});

const lum=(r,g,b)=>.2126*r+.7152*g+.0722*b;
function sha256File(file){return createHash('sha256').update(fs.readFileSync(file)).digest('hex');}
function checkSource(exr){
  const size=fs.statSync(exr).size,sum=sha256File(exr);
  if(size!==SOURCE.bytes||sum!==SOURCE.sha256)throw new Error(`unexpected source ${exr}: ${size} bytes, SHA-256 ${sum}`);
  return sum;
}
// Linear float RGB of the source in the application's orientation: the NASA
// map is centred on 0 h of right ascension and increases to the left; the
// application's column x (right ascension increasing to the right from 0 h)
// reads source column W/2-1-x (mod W). Rows: declination +90 at the top in both.
function readSource(exr){
  checkSource(exr);
  const SW=SOURCE.width,SH=SOURCE.height,N=SW*SH;
  const raw=execFileSync('ffmpeg',['-v','error','-i',exr,'-f','rawvideo','-pix_fmt','gbrpf32le','-'],{maxBuffer:N*12+1024});
  if(raw.length!==N*12)throw new Error('decoded size '+raw.length);
  const f=new Float32Array(raw.buffer,raw.byteOffset,N*3),G=f.subarray(0,N),B=f.subarray(N,2*N),R=f.subarray(2*N,3*N);
  const full=new Float32Array(N*3);
  for(let y=0;y<SH;y++)for(let x=0;x<SW;x++){
    const sx=((SW/2-1-x)%SW+SW)%SW,i=y*SW+sx,o=(y*SW+x)*3;
    full[o]=R[i];full[o+1]=G[i];full[o+2]=B[i];
  }
  return full;
}
// Float reference at the output size, in application sky units (level applied).
function reduce(full,w=OUT_W,h=OUT_H){
  const SW=SOURCE.width,k=SW/w,out=new Float32Array(w*h*3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)for(let c=0;c<3;c++){
    let s=0;for(let j=0;j<k;j++)for(let i=0;i<k;i++)s+=full[((y*k+j)*SW+x*k+i)*3+c];
    out[(y*w+x)*3+c]=s/(k*k)*MILKY_WAY_LEVEL;
  }
  return out;
}
function transferMax(full){
  const N=SOURCE.width*SOURCE.height,samp=[];
  for(let i=0;i<N;i+=PERCENTILE_STRIDE)samp.push(lum(full[i*3],full[i*3+1],full[i*3+2]));
  samp.sort((a,b)=>a-b);
  return samp[Math.min(samp.length-1,Math.floor(MAX_PERCENTILE*samp.length))]*MILKY_WAY_LEVEL;
}
function code8(ref,max){
  const bytes=Buffer.alloc(ref.length);let clipped=0;
  for(let i=0;i<ref.length;i++){const v=ref[i]/max;if(v>1)clipped++;bytes[i]=Math.round(255*Math.pow(Math.min(1,Math.max(0,v)),1/GAMMA));}
  return {bytes,clipped:clipped/ref.length};
}
function encode(bytes,enc,work){
  const rgb=path.join(work,'map.rgb');fs.writeFileSync(rgb,bytes);
  const ff=a=>execFileSync('ffmpeg',['-v','error','-y','-threads','1',...a]);
  const raw=['-f','rawvideo','-pix_fmt','rgb24','-s',`${OUT_W}x${OUT_H}`,'-i',rgb];
  if(enc.format==='webp'){
    const png=path.join(work,'map.png'),out=path.join(work,'map.webp');
    ff([...raw,png]);
    execFileSync('cwebp',['-quiet','-q',String(enc.quality),'-m','6',...(enc.sharpYuv?['-sharp_yuv']:[]),'-metadata','none',png,'-o',out]);
    return {mime:'image/webp',data:fs.readFileSync(out)};
  }
  if(enc.format==='jpeg'){
    const out=path.join(work,'map.jpg');
    ff([...raw,'-pix_fmt',enc.chroma==='444'?'yuvj444p':'yuvj420p','-q:v',String(enc.quality),'-frames:v','1',out]);
    return {mime:'image/jpeg',data:fs.readFileSync(out)};
  }
  throw new Error('unknown format '+enc.format);
}
function toolVersions(){
  const first=(cmd,args)=>{try{return execFileSync(cmd,args,{encoding:'utf8'}).split('\n')[0].trim();}catch(e){return 'unavailable';}};
  return {ffmpeg:first('ffmpeg',['-version']).replace(/ Copyright.*/,''),cwebp:'cwebp '+first('cwebp',['-version'])};
}
function encodingLabel(enc){return enc.format==='webp'?`WebP q${enc.quality} -m 6${enc.sharpYuv?' -sharp_yuv':''}`:`JPEG q:v ${enc.quality} ${enc.chroma==='444'?'4:4:4':'4:2:0'}`;}
function writeJs(file,image,params,versions){
  const header=[
    '// Milky Way background of the sky (D7), generated by tools/build-milkyway.js; do not edit.',
    `// Source: ${SOURCE.title}, ${SOURCE.page}`,
    `//   file ${SOURCE.file}, ${SOURCE.width}x${SOURCE.height}, linear half float, ${SOURCE.bytes} bytes,`,
    `//   SHA-256 ${SOURCE.sha256}, retrieved ${SOURCE.retrieved}.`,
    '//   The layer omits the Hipparcos and Tycho stars (down to about magnitude 11.5).',
    `// Credits: ${CREDITS.join('. ')}.`,
    '//   NASA content is generally not subject to copyright in the United States;',
    '//   its use does not imply NASA endorsement. Whether an ESA non-commercial',
    '//   licence of the Gaia data applies to this derived image is not established.',
    `// Built ${BUILD_DATE} with ${versions.ffmpeg} and ${versions.cwebp}.`,
    `// Parameters: ${params.width}x${params.height} (2x2 box of the source), equirectangular,`,
    '//   column x = right ascension (x+0.5)/width*360 deg, row y = declination 90-(y+0.5)/height*180 deg;',
    `//   level ${MILKY_WAY_LEVEL} (trial level of 12 November 2026);`,
    `//   linear value = (code/255)^${GAMMA} * ${params.max}; ${encodingLabel(params.encoding)}.`,
    ''
  ].join('\n');
  const p={format:image.mime,width:params.width,height:params.height,gamma:GAMMA,max:params.max,level:MILKY_WAY_LEVEL,sha256:createHash('sha256').update(image.data).digest('hex')};
  const text=header+'window.MILKY_WAY_PARAMS='+JSON.stringify(p)+';\n'+'window.MILKY_WAY_B64="'+image.data.toString('base64')+'";\n';
  fs.writeFileSync(file,text);
  return text;
}
// Read back a milkyway.js file: parameters, compressed bytes, and the decoded
// map in application sky units, decoded by ffmpeg (CPU, no browser).
function readJs(file){
  const window={};Function('window',fs.readFileSync(file,'utf8'))(window);
  const p=window.MILKY_WAY_PARAMS,data=Buffer.from(window.MILKY_WAY_B64,'base64');
  if(createHash('sha256').update(data).digest('hex')!==p.sha256)throw new Error('image checksum');
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'milkyway-read-')),img=path.join(work,p.format==='image/webp'?'map.webp':'map.jpg');
  try{
    fs.writeFileSync(img,data);
    const rgb=execFileSync('ffmpeg',['-v','error','-i',img,'-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:p.width*p.height*3+1024});
    if(rgb.length!==p.width*p.height*3)throw new Error('decoded size');
    const lut=new Float32Array(256);for(let i=0;i<256;i++)lut[i]=Math.pow(i/255,p.gamma)*p.max;
    const map=new Float32Array(rgb.length);for(let i=0;i<rgb.length;i++)map[i]=lut[rgb[i]];
    return {params:p,bytes:data.length,codes:rgb,map};
  }finally{fs.rmSync(work,{recursive:true,force:true});}
}
// Recompute the trial calibration from the procedural band of index.html.
function calibration(full){
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const src=html.slice(html.indexOf('const _f32 ='),html.indexOf('function padHalfRows('));
  const ctx=vm.createContext({window:{},atob:s=>Buffer.from(s,'base64').toString('binary')});vm.runInContext(src,ctx);
  const SW=SOURCE.width,W1=1024,H1=512,sp=[0,0,0],sn=[0,0,0];let n=0;
  for(let y=0;y<H1;y++){const lat=(0.5-(y+0.5)/H1)*180,w=Math.cos(lat*Math.PI/180);
    for(let x=0;x<W1;x++){const [l,b]=ctx.galLB((x+0.5)/W1*360,lat);if(Math.abs(b)*180/Math.PI>=10)continue;
      const p=ctx.milkyWayRgb(l,b);
      for(let c=0;c<3;c++){let s=0;for(let j=0;j<4;j++)for(let i=0;i<4;i++)s+=full[((y*4+j)*SW+x*4+i)*3+c];sn[c]+=w*s/16;sp[c]+=w*p[c];}
      n+=w;}}
  return lum(...sp)/lum(...sn);
}
function parseArgs(argv){
  const a={exr:null,out:path.join(root,'milkyway.js'),enc:{...DEFAULT_ENCODING}};
  for(let i=0;i<argv.length;i++){const k=argv[i];
    if(k==='--out')a.out=path.resolve(argv[++i]);
    else if(k==='--format')a.enc.format=argv[++i];
    else if(k==='--quality')a.enc.quality=+argv[++i];
    else if(k==='--sharp-yuv')a.enc.sharpYuv=true;
    else if(k==='--chroma')a.enc.chroma=argv[++i];
    else if(!a.exr)a.exr=path.resolve(k);
    else throw new Error('unexpected argument '+k);}
  if(!a.exr)throw new Error('usage: node tools/build-milkyway.js <milkyway_2020_4k.exr> [--out file] [--format webp|jpeg] [--quality n] [--sharp-yuv] [--chroma 420|444]');
  return a;
}
function main(){
  const a=parseArgs(process.argv.slice(2));
  const full=readSource(a.exr),max=transferMax(full),ref=reduce(full),{bytes,clipped}=code8(ref,max);
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'milkyway-build-'));
  let image;try{image=encode(bytes,a.enc,work);}finally{fs.rmSync(work,{recursive:true,force:true});}
  const text=writeJs(a.out,image,{width:OUT_W,height:OUT_H,max,encoding:a.enc},toolVersions());
  const level=calibration(full);
  console.log(JSON.stringify({wrote:a.out,encoding:encodingLabel(a.enc),imageBytes:image.data.length,jsBytes:Buffer.byteLength(text),
    max,clippedShare:clipped,levelConstant:MILKY_WAY_LEVEL,levelRecomputed:level,sha256:createHash('sha256').update(text).digest('hex')}));
}
if(require.main===module)main();
module.exports={SOURCE,CREDITS,MILKY_WAY_LEVEL,GAMMA,OUT_W,OUT_H,readSource,reduce,transferMax,code8,readJs,checkSource};
