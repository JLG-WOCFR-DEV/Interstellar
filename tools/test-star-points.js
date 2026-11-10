#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const window={};
Function('window',fs.readFileSync(path.join(root,'stars.js'),'utf8'))(window);
const bake=Function('window','atob',html.slice(html.indexOf('const _f32 ='),html.indexOf('function padHalfRows('))+'\nreturn bakeStarPoints;')(window,s=>Buffer.from(s,'base64').toString('binary'));
const atlas=bake();
assert.equal(bake(),atlas,'catalogue atlas is cached');
assert.equal(atlas.points,5044,'all catalogue points through magnitude 6');
assert.equal(atlas.missingPoints,0,'no bright catalogue point is discarded');
assert.equal(atlas.data.length,atlas.w*atlas.h*4);
assert(atlas.data.byteLength<2*1024*1024,'packed atlas avoids empty point slots');
const fromHalf=n=>{
  const e=(n>>>10)&31,m=n&1023;
  return (n&32768?-1:1)*(e?1+m/1024:m/1024)*2**(e?e-15:-14);
};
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
console.log(JSON.stringify({w:atlas.w,h:atlas.h,points:atlas.points,missing:atlas.missingPoints,crowdedCells:atlas.crowdedCells,bytes:atlas.data.byteLength}));
