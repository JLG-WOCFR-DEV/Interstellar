#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const window={};
Function('window',fs.readFileSync(path.join(root,'stars.js'),'utf8'))(window);
const code=html.slice(html.indexOf('const _f32 ='),html.indexOf('function padHalfRows('));
const atob=s=>Buffer.from(s,'base64').toString('binary');
// Since AG3 the production atlas also carries the seeded deepStars() field.
// The catalogue criteria are checked on an atlas built without that field;
// the production atlas gets its own count and layout checks.
const factory=(faintField=true)=>Function('window','atob',code+(faintField?'':'\ndeepStars=()=>[];')+'\nreturn {bakeStarPoints,deepStars};')(window,atob);
const fromHalf=n=>{
  const e=(n>>>10)&31,m=n&1023;
  return (n&32768?-1:1)*(e?1+m/1024:m/1024)*2**(e?e-15:-14);
};
function layout(atlas){
  assert.equal(atlas.data.length,atlas.w*atlas.h*4);
  let cursor=512*256;
  for(let cell=0;cell<512*256;cell++){
    const offset=cell*4,count=fromHalf(atlas.data[offset+2]);
    assert(Number.isInteger(count)&&count>=0&&count<=8,'header count');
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
const catalogue=factory(false).bakeStarPoints();
assert.equal(catalogue.points,5044,'all catalogue points through magnitude 6');
assert.equal(catalogue.missingPoints,0,'no bright catalogue point is discarded');
assert(catalogue.data.byteLength<2*1024*1024,'packed atlas avoids empty point slots');
layout(catalogue);
const production=factory(),bake=production.bakeStarPoints,atlas=bake();
assert.equal(bake(),atlas,'catalogue atlas is cached');
const faint=production.deepStars().length;
assert.equal(faint,19684,'seeded AG3 faint field is unchanged');
assert.equal(atlas.points,catalogue.points+faint,'production atlas holds the catalogue and the faint field');
assert.equal(atlas.missingPoints,0,'no catalogue or faint point is discarded from its own cell');
// Exactly one header block, the occupied payload rows and the palette row.
assert.equal(atlas.h,256+Math.ceil(atlas.packedCount/512)+1,'production atlas has no empty point slots');
layout(atlas);
console.log(JSON.stringify({w:atlas.w,h:atlas.h,cataloguePoints:catalogue.points,catalogueBytes:catalogue.data.byteLength,faintPoints:faint,points:atlas.points,missing:atlas.missingPoints,crowdedCells:atlas.crowdedCells,bytes:atlas.data.byteLength}));
