#!/usr/bin/env node
'use strict';
// Isolate a catalogue point in the actual sky bake, without diffuse light.
// Since AG3 the bake also stamps the seeded deepStars() field; it is removed
// here so that the moments belong to the single catalogue point.
const assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const context={window:{}};
// A same-realm factory keeps the production bake fast at 4096; a VM global
// proxy makes millions of numeric operations needlessly expensive.
const code=html.slice(html.indexOf('const _f32 ='),html.indexOf('function padHalfRows('));
const factory=faintField=>Function('window','atob',code+'\nmilkyWayRgb=()=>[0,0,0];'+(faintField?'':' deepStars=()=>[];')+' return bakeSky;')(context.window,s=>Buffer.from(s,'base64').toString('binary'));
context.bakeSky=factory(false);
function half(n){const e=(n>>10)&31,m=n&1023;return e?2**(e-15)*(1+m/1024):2**(-14)*(m/1024);}
function measure(w,offset,mag,bakeSky=context.bakeSky){
  // A magnitude code of 255 (V 9) is below the stamping limit: no catalogue point.
  const lon=Math.round((.25+offset/w)*65536),m=mag===null?255:Math.round((mag+2)/11*255);
  context.window.STAR_COUNT=1;
  context.window.STARS_B64=Buffer.from([lon>>8,lon&255,128,0,m,128]).toString('base64');
  const levels=bakeSky(w),l=levels[0];let flux=0,x=0,y=0,xx=0,yy=0;
  for(let j=0;j<l.h;j++)for(let i=0;i<l.w;i++){
    const k=(j*l.w+i)*4,v=.2126*half(l.data[k])+.7152*half(l.data[k+1])+.0722*half(l.data[k+2]);
    flux+=v;x+=v*i;y+=v*j;xx+=v*i*i;yy+=v*j*j;
  }
  const sigma=Math.sqrt(Math.max(0,(xx+yy)/flux-(x*x+y*y)/(flux*flux))/2);
  return {w,offset,mag,flux,sigmaTexels:sigma,sigmaAt1024:sigma/(w/1024)};
}
const results=[];
for(const w of [2048,4096])for(const offset of [0,.5])results.push(measure(w,offset,2));
console.log(JSON.stringify({results}));
assert(results.every(r=>r.sigmaAt1024<=.30),'catalogue stars must remain compact: angular sigma <= 0.30 reference texel');
for(const w of [2048,4096]){
  const a=results.filter(r=>r.w===w);
  assert(Math.abs(a[1].flux/a[0].flux-1)<.03,'subpixel position preserves stellar energy');
}
const a=results[0],b=results[2];
assert(Math.abs((b.flux/16)/(a.flux/4)-1)<.03,'resolution preserves angular stellar energy');
// The production bake (Physics look) still stamps the faint field: it must be
// present, and adding the catalogue point to it must add the isolated energy.
const withField=factory(true),field=measure(2048,0,null,withField),both=measure(2048,0,2,withField);
console.log(JSON.stringify({faintField:{flux:field.flux,sigmaAt1024:field.sigmaAt1024},catalogueOnField:both.flux-field.flux}));
assert(field.flux>100*a.flux,'faint field is stamped in the production sky');
assert(Math.abs((both.flux-field.flux)/a.flux-1)<.03,'catalogue point adds the same energy over the faint field');
console.log(JSON.stringify({ok:'star-footprint'}));
