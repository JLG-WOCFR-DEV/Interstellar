#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const window={};
Function('window',fs.readFileSync(path.join(root,'stars.js'),'utf8'))(window);
const code=html.slice(html.indexOf('const _f32 ='),html.indexOf('function padHalfRows('));
const atob=s=>Buffer.from(s,'base64').toString('binary');
// Since AM8.c the atlas draws the catalogue through V 8 and no longer carries
// the seeded deepStars() field, which only the full sky bake still stamps.
// A factory without that field must give the same atlas.
const factory=(faintField=true)=>Function('window','atob',code+(faintField?'':'\ndeepStars=()=>[];')+'\nreturn {bakeStarPoints,deepStars};')(window,atob);
const fromHalf=n=>{
  const e=(n>>>10)&31,m=n&1023;
  return (n&32768?-1:1)*(e?1+m/1024:m/1024)*2**(e?e-15:-14);
};
// Cell capacity: the bake and both shader loops must agree.
const slots=+/const columns=512, rows=256, slots=(\d+), w=columns;/.exec(code)[1];
assert.equal((html.match(new RegExp(`for\\(int k=0;k<${slots};k\\+\\+\\)`,'g'))||[]).length,1,'GLSL loop bound = atlas cell capacity');
assert.equal((html.match(new RegExp(`for\\(var k=0;k<${slots};k\\+\\+\\)`,'g'))||[]).length,1,'WGSL loop bound = atlas cell capacity');
for(const f of ['shaders/glsl/scene.glsl','shaders/wgsl/scene.wgsl'])
  assert(fs.readFileSync(path.join(root,f),'utf8').includes(`k<${slots};k++`),f+' loop bound = atlas cell capacity');
function layout(atlas){
  assert.equal(atlas.data.length,atlas.w*atlas.h*4);
  let cursor=512*256;
  for(let cell=0;cell<512*256;cell++){
    const offset=cell*4,count=fromHalf(atlas.data[offset+2]);
    assert(Number.isInteger(count)&&count>=0&&count<=slots,'header count');
    if(!count)continue;
    const x=fromHalf(atlas.data[offset]),y=fromHalf(atlas.data[offset+1]);
    assert(Number.isInteger(x)&&Number.isInteger(y),'exact half-float address');
    assert.equal(y*512+x,cursor,'contiguous packed cell payload');
    for(let k=0;k<count;k++)assert(fromHalf(atlas.data[(cursor+k)*4+2])>0,'occupied entry has positive intensity');
    cursor+=count;
  }
  assert.equal(cursor-512*256,atlas.packedCount,'all payloads reachable');
  assert(cursor<=(atlas.h-1)*512,'palette follows point payloads');
}
// Every star of tools/stars.8.json through a magnitude has an entry at its own
// position in its own cell (stars.js keeps the order of the file).
const features=JSON.parse(fs.readFileSync(path.join(__dirname,'stars.8.json'),'utf8')).features;
const bin=Buffer.from(window.STARS_B64,'base64');
assert.equal(bin.length/6,features.length,'stars.js holds every catalogue star in file order');
function coverage(atlas,mag){
  let through=0,lost=0;
  for(let i=0;i<features.length;i++){
    if(!(parseFloat(features[i].properties.mag)<=mag))continue;through++;
    const o=i*6,x=((bin[o]<<8)|bin[o+1])/65536*512,y=(1-((bin[o+2]<<8)|bin[o+3])/65536)*256;
    const cx=Math.floor(x),cy=Math.min(255,Math.floor(y)),c=cy*512+cx,count=fromHalf(atlas.data[c*4+2]);
    const base=count?fromHalf(atlas.data[c*4+1])*512+fromHalf(atlas.data[c*4]):0;let found=false;
    for(let k=0;k<count&&!found;k++){const e=(base+k)*4;
      found=Math.abs(fromHalf(atlas.data[e])-(x-cx))<2e-3&&Math.abs(fromHalf(atlas.data[e+1])-(y-cy))<2e-3;}
    if(!found)lost++;
  }
  return {through,lost};
}
const production=factory(),bake=production.bakeStarPoints,atlas=bake();
assert.equal(bake(),atlas,'catalogue atlas is cached');
assert.equal(atlas.points,41411,'all catalogue points through magnitude 8');
const bright=coverage(atlas,6),deep=coverage(atlas,8);
assert.deepEqual(bright,{through:5044,lost:0},'every catalogue star through magnitude 6 is a point');
assert.deepEqual(deep,{through:41411,lost:0},'every catalogue star through magnitude 8 is a point');
assert.equal(atlas.missingPoints,0,'no catalogue point is discarded from its own cell');
assert.equal(atlas.crowdedCells,0,'no cell entry is cut, neighbour copies included');
assert(atlas.data.byteLength<=6*1024*1024,'production atlas within 6 MiB');
// Exactly one header block, the occupied payload rows and the palette row.
assert.equal(atlas.h,256+Math.ceil(atlas.packedCount/512)+1,'production atlas has no empty point slots');
layout(atlas);
const faint=production.deepStars().length;
assert.equal(faint,19684,'seeded AG3 faint field is unchanged (full sky bake only)');
const without=factory(false).bakeStarPoints();
assert.deepEqual(Buffer.from(without.data.buffer),Buffer.from(atlas.data.buffer),'deepStars() is not drawn as points');
console.log(JSON.stringify({w:atlas.w,h:atlas.h,slots,points:atlas.points,coverage:{v6:bright,v8:deep},faintPoints:0,missing:atlas.missingPoints,crowdedCells:atlas.crowdedCells,bytes:atlas.data.byteLength}));
