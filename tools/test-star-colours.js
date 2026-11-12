#!/usr/bin/env node
'use strict';
// AM8.d: B-V tints of ten known stars, CPU only (no browser). Describes the
// current palette of the star-point atlas; it does not tune it. Bounds were
// fixed on b5cceb4 on 12 November 2026.
//   node tools/test-star-colours.js
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const P=require('./star-profile-quality');
const root=path.join(__dirname,'..');

// Bounds fixed on the palette of b5cceb4 (measured: palette saturation
// 0.0137-0.5588; named stars 0.163-0.520; least saturated entry at B-V 0.46).
const BOUNDS=Object.freeze({paletteSaturationMax:.56,paletteSaturationMin:.01,
  namedSaturation:[.15,.53],neutralBv:[.3,.6],
  // Hot stars (B-V < 0.1) bluer than white, cool giants (B-V > 1.2) clearly red.
  blueRbMax:.8,redRbMin:1.45,
  // B-V steps closer than this may share a palette entry.
  orderStep:.02});

const fromHalf=n=>{const e=(n>>>10)&31,m=n&1023;return (n&32768?-1:1)*(e?1+m/1024:m/1024)*2**(e?e-15:-14);};
function factory(){
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8'),window={};
  Function('window',fs.readFileSync(path.join(root,'stars.js'),'utf8'))(window);
  const code=html.slice(html.indexOf('const _f32 ='),html.indexOf('function padHalfRows('));
  return {html,window,...Function('window','atob',code+'\nreturn {bakeStarPoints,bvToRGB};')(window,s=>Buffer.from(s,'base64').toString('binary'))};
}
const sat=c=>(Math.max(...c)-Math.min(...c))/Math.max(...c);
const results=[];
function test(name,fn){try{fn();results.push(['ok',name]);}catch(e){results.push(['FAIL',name+': '+e.message]);}}

const F=factory(),atlas=F.bakeStarPoints(),bin=Buffer.from(F.window.STARS_B64,'base64');
const palette=i=>{const o=((atlas.h-1)*atlas.w+i)*4;return [0,1,2].map(c=>fromHalf(atlas.data[o+c]));};
const named=P.namedStars(P.catalogue());

test('ten named stars found with certainty (Hipparcos number, position 0.1 deg, V 0.1)',()=>{
  const missing=named.filter(n=>!n.found).map(n=>n.name);assert.deepEqual(missing,[]);assert.equal(named.length,10);
});
test('atlas palette row equals bvToRGB of each 8-bit B-V code (half precision)',()=>{
  for(let i=0;i<256;i++){const a=palette(i),b=F.bvToRGB(i/255*2.5-.5);for(let c=0;c<3;c++)assert(Math.abs(a[c]-b[c])<=2e-3,`entry ${i} channel ${c}: ${a[c]} vs ${b[c]}`);}
});
test('each named star points at the palette entry of its catalogue B-V',()=>{
  for(const n of named){const code=bin[n.index*6+5];assert.equal(code,P.paletteIndex(n.bv),n.name);
    // Its atlas entry carries that code (own cell, matching sub-cell position).
    const x=((bin[n.index*6]<<8)|bin[n.index*6+1])/65536*512,y=(1-((bin[n.index*6+2]<<8)|bin[n.index*6+3])/65536)*256;
    const c=Math.min(255,Math.floor(y))*512+Math.floor(x),count=fromHalf(atlas.data[c*4+2]),base=fromHalf(atlas.data[c*4+1])*512+fromHalf(atlas.data[c*4]);
    let found=false;for(let k=0;k<count;k++){const e=(base+k)*4;
      if(Math.abs(fromHalf(atlas.data[e])-(x-Math.floor(x)))<2e-3&&Math.abs(fromHalf(atlas.data[e+1])-(y-Math.floor(y)))<2e-3){found=true;assert.equal(Math.round(fromHalf(atlas.data[e+3])),code,n.name+' tint code');}}
    assert(found,n.name+' atlas entry');}
});
test('palette tint follows the B-V order (red/blue ratio)',()=>{
  const s=named.map(n=>({...n,rgb:palette(P.paletteIndex(n.bv))})).sort((a,b)=>a.bv-b.bv);
  for(let i=1;i<s.length;i++){const a=s[i-1],b=s[i],ra=a.rgb[0]/a.rgb[2],rb=b.rgb[0]/b.rgb[2];
    assert(rb>=ra,`${b.name} (B-V ${b.bv}) R/B ${rb.toFixed(3)} below ${a.name} (${a.bv}) ${ra.toFixed(3)}`);
    if(b.bv-a.bv>=BOUNDS.orderStep)assert(rb>ra,`${b.name} not redder than ${a.name}`);}
  assert.equal(s[0].name,'Spica');assert.equal(s[s.length-1].name,'Antares');
  for(const n of s){const rb=n.rgb[0]/n.rgb[2];
    if(n.bv<.1)assert(rb<BOUNDS.blueRbMax,`${n.name} R/B ${rb.toFixed(3)}`);
    if(n.bv>1.2)assert(rb>BOUNDS.redRbMin,`${n.name} R/B ${rb.toFixed(3)}`);}
});
test('palette saturation stays within the bounds fixed on b5cceb4',()=>{
  let mx=0,mn=1,neutral=0;
  for(let i=0;i<256;i++){const v=sat(palette(i));if(v<mn){mn=v;neutral=i/255*2.5-.5;}mx=Math.max(mx,v);}
  assert(mx<=BOUNDS.paletteSaturationMax,`max ${mx}`);assert(mn>=BOUNDS.paletteSaturationMin,`min ${mn}`);
  assert(neutral>=BOUNDS.neutralBv[0]&&neutral<=BOUNDS.neutralBv[1],`neutral entry at B-V ${neutral}`);
  for(const n of named){const v=sat(palette(P.paletteIndex(n.bv)));assert(v>=BOUNDS.namedSaturation[0]&&v<=BOUNDS.namedSaturation[1],`${n.name} saturation ${v.toFixed(3)}`);}
});

for(const [s,m] of results)console.log((s==='ok'?'ok    ':'FAIL  ')+m);
const table=named.map(n=>{const c=palette(P.paletteIndex(n.bv));return {name:n.name,bv:n.bv,V:n.mag,rgb:c.map(x=>+x.toFixed(3)),rb:+(c[0]/c[2]).toFixed(3),saturation:+sat(c).toFixed(3)};});
console.log(JSON.stringify(table));
process.exitCode=results.some(r=>r[0]!=='ok')?1:0;
