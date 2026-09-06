#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const T=require('./thermal-color'),R=require('./radiometry-reference');
const results=[];let checks;
function close(actual,expected,tolerance=1e-11){
  assert(Number.isFinite(actual)&&Math.abs(actual-expected)<=tolerance*Math.max(1,Math.abs(expected)),actual+' vs '+expected);
  checks.push({actual,expected,tolerance});
}
function test(name,run){checks=[];run();results.push({name,checks});}
test('R2-01 zero temperature is a null source',()=>{
  assert.deepEqual(T.referenceRgb(0,1),[0,0,0]);
  assert.deepEqual(T.tableRgb(0,2),[0,0,0]);
  close(T.referenceLuminance(0,1),0);
});
test('R2-02 observed colour depends only on gθ',()=>{
  for(const g of [.25,.5,2,4])for(const theta of [.4,.8,1,1.5]){
    const a=T.referenceRgb(theta,g),b=T.referenceRgb(g*theta,1);
    a.forEach((v,i)=>close(v,b[i],1e-12));
    T.analyticRgb(theta,g).forEach((v,i)=>close(v,T.analyticRgb(g*theta,1)[i],1e-12));
  }
});
test('R2-03 no extra g3 or g4 after evaluating at gT',()=>{
  const y1=T.referenceLuminance(1,1),y2=T.referenceLuminance(1,2);
  close(y1,1,1e-6);
  assert(y2/y1<10,'visible luminance must not follow the bolometric g^4 factor');
  assert(y2/y1>4,'hotter observed spectrum must still brighten');
  const rgb=T.referenceRgb(1,2),boosted=T.referenceRgb(1,1).map(v=>v*8);
  const err=Math.max(...rgb.map((v,i)=>T.relativeError(v,boosted[i])));
  assert(err>0.2,'an extra g^3 RGB multiplier cannot match the thermal source');
});
test('R2-04 polynomial meets the frozen luminance and RGB thresholds',()=>{
  const choice=T.chooseModel();
  assert.equal(choice.chosen,'poly7-chebyshev');
  assert.equal(choice.analyticOk,true);
  assert(choice.analytic.usefulLum<=T.THRESHOLD_LUM,choice.analytic.usefulLum);
  assert(choice.analytic.usefulRgb<=T.THRESHOLD_RGB,choice.analytic.usefulRgb);
  checks.push({actual:choice.analytic.usefulLum,expected:T.THRESHOLD_LUM,tolerance:1},
    {actual:choice.analytic.usefulRgb,expected:T.THRESHOLD_RGB,tolerance:1});
});
test('R2-05 g=1 identity and finite domain',()=>{
  const rgb=T.analyticRgb(1,1);
  rgb.forEach(v=>assert(Number.isFinite(v)&&v>0));
  close(T.srgbLuminance(rgb),T.srgbLuminance(T.referenceRgb(1,1)),0.02);
  for(const scale of [T.DOMAIN_MIN,1,T.DOMAIN_MAX]){
    T.analyticRgb(scale,1).forEach(v=>assert(Number.isFinite(v)&&v>=0));
  }
});
test('R2-06 out of domain does not freeze temperature',()=>{
  const low=T.analyticRgb(1,0.04),edge=T.analyticRgb(1,T.DOMAIN_MIN),high=T.analyticRgb(1,20),hot=T.analyticRgb(1,T.DOMAIN_MAX);
  assert(T.srgbLuminance(low)<T.srgbLuminance(edge));
  assert(T.srgbLuminance(high)>T.srgbLuminance(hot));
  close(T.srgbLuminance(high)/T.srgbLuminance(hot),20/T.DOMAIN_MAX,1e-12);
});
test('R2-07 wavelength Jacobian remains the spectral g^5 identity',()=>{
  for(const g of [.5,2]){
    const lambda=500e-9,Tvis=T.T_STAR;
    close(T.planckWavelength(lambda,g*Tvis),g**5*T.planckWavelength(g*lambda,Tvis),1e-12);
  }
});
test('R2-08 disk source uses flux^1/4 and the polynomial, without g^3',()=>{
  const peak=T.diskSourceRgb(4.775,1,0,0,false);
  const shifted=T.diskSourceRgb(4.775,1,0,0,true);
  peak.forEach(v=>assert(Number.isFinite(v)&&v>=0));
  const theta=R.temperature(require('./disk-profile').pageThorneFlux(4.775,0));
  T.analyticRgb(theta,1).forEach((v,i)=>close(v,peak[i],1e-12));
  assert(T.srgbLuminance(shifted)!==T.srgbLuminance(peak)*8);
});
test('R2-09 shader polynomials match the CPU coefficients',()=>{
  const path=require('node:path');
  const root=path.join(__dirname,'..');
  const c0=T.ANALYTIC[0][0].toPrecision(12);
  for(const file of ['shaders/glsl/scene.glsl','shaders/wgsl/scene.wgsl']){
    const src=fs.readFileSync(path.join(root,file),'utf8');
    assert(src.includes('thermalRgb'),file+' missing thermalRgb');
    assert(src.includes('thermalPoly'),file+' missing thermalPoly');
    assert(src.includes(c0),file+' missing leading coefficient');
  }
});
const report={contract:'R2',scope:'CPU thermal colour; table vs analytic; no GPU images in this file.',results,choice:T.chooseModel()};
if(process.env.REPORT)fs.writeFileSync(process.env.REPORT,JSON.stringify(report,null,2)+'\n');
console.log('ok    R2: '+results.length+' cases, '+results.reduce((n,r)=>n+r.checks.length,0)+' checks (thermal RGB, no double beaming, table thresholds)');
