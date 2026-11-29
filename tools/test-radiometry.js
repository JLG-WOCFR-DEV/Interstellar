#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const R=require('./radiometry-reference'),P=require('./physics-reference');
const results=[];let checks;
function close(actual,expected,tolerance=1e-11){
  assert(Number.isFinite(actual)&&Math.abs(actual-expected)<=tolerance*Math.max(1,Math.abs(expected)),actual+' vs '+expected);
  checks.push({actual,expected,tolerance});
}
function test(name,run){checks=[];run();results.push({name,checks});}
const stationary=[0,0,0,1],past={p:[1,0,0],pt:1};
function moving(frame,beta){
  let u=frame.observer;
  frame.basis.forEach((e,i)=>{u=P.add(u,e,beta[i]);});
  return P.mul(u,1/Math.sqrt(1-P.dot(beta,beta)));
}
test('R0-01 flux and temperature scale',()=>{
  close(R.temperature(0),0);close(R.temperature(R.FLUX_REFERENCE),1);close(R.temperature(16*R.FLUX_REFERENCE),2);
  close(R.planck(1,0),0);
});
test('R0-02 g=1 spectral identity',()=>{
  const x=Math.log(2);close(R.observedSpectrum(x,1,1),x**3);
});
test('R0-03 spectral shift without double beaming',()=>{
  for(const g of [.5,2])for(const x of [.3,2,6,20]){
    const observed=R.observedSpectrum(x,1,g);
    close(observed,g**3*R.planck(x/g,1));
  }
  // A second g^3 or g^4 multiplier cannot pass this independently known value.
  close(R.observedSpectrum(2*Math.log(2),1,2),8*Math.log(2)**3);
  // Wavelength form includes the different spectral-density Jacobian.
  const wavelength=(y,theta)=>1/(y**5*Math.expm1(1/(y*theta)));
  for(const g of [.5,2])close(R.observedSpectrum(2,1,g)*4,g**5*wavelength(g*.5,1));
});
test('R0-04 bolometric integral and g^4 Jacobian',()=>{
  // Direct quadrature in observer frequency, independent of a theta^4 helper.
  for(const g of [.5,1,2]){
    const n=16384,hi=80*g,h=hi/n;let sum=0;
    for(let i=1;i<=n;i++)sum+=(i===n?1:i%2?4:2)*R.observedSpectrum(i*h,1,g);
    close(sum*h/3,Math.PI**4/15*g**4,1e-9);
  }
});
test('R0-05 static gravitational redshift',()=>{
  const emitterRadius=4,observerRadius=16;
  const photon=P.launch([0,0,observerRadius],[0,0,-1],0);
  const emitter=[0,0,0,1/Math.sqrt(1-1/emitterRadius)],observer=[0,0,0,1/Math.sqrt(1-1/observerRadius)];
  // Only the conserved p_t enters for static observers; radial p differs en route.
  close(R.energy(photon,observer),1);
  close(R.frequencyShift(photon,observer,photon,emitter),Math.sqrt(.8));
});
test('R0-06 moving observer special-relativistic limits',()=>{
  for(const [velocity,expected] of [[[.6,0,0],2],[[-.6,0,0],.5],[[0,.6,0],1.25]]){
    const u=[...velocity,1].map(x=>x/Math.sqrt(1-P.dot(velocity,velocity)));
    close(R.frequencyShift(past,u,past,stationary),expected);
  }
});
test('R0-07 launch normalization and affine-scale invariance',()=>{
  for(const a of [0,.3,.499])for(const beta of [[0,0,0],[.1,.2,.3]]){
    const x=[2,.4,3],frame=P.frame(x,a),observer=moving(frame,beta);
    const photon=P.launch(x,P.norm([.4,-.08,-1]),a,beta);
    close(P.metricDot(observer,observer,frame.g),-1);
    close(R.energy(photon,observer),1);
    close(R.energy(photon,observer),P.metricDot(photon.v,observer,frame.g));
    const scaled={p:photon.p.map(x=>x*7),pt:photon.pt*7};
    close(R.frequencyShift(scaled,observer,scaled,frame.observer),R.frequencyShift(photon,observer,photon,frame.observer));
  }
});
test('R0-08 circular gas energy from metric contraction',()=>{
  for(const spin of [0,.6,.998]){
    const a=spin/2,r=5,x=[0,0,Math.sqrt(r*r+a*a)],orbit=R.circularEmitter(r,spin);
    const emitter=[orbit.omega*x[2]*orbit.ut,0,0,orbit.ut];
    const frame=P.frame(x,a),observer=moving(frame,[.1,.2,.3]);
    const photon=P.launch(x,P.norm([.4,-.08,-1]),a,[.1,.2,.3]);
    close(P.metricDot(emitter,emitter,frame.g),-1);
    close(R.circularShift(photon.pt,photon.Lz,orbit),R.frequencyShift(photon,observer,photon,emitter));
    const scaled={p:photon.p.map(x=>x*7),pt:photon.pt*7};
    close(R.circularShift(7*photon.pt,7*photon.Lz,orbit,7),R.frequencyShift(scaled,observer,scaled,emitter));
  }
});
test('R0-09 grey transfer, partition and independent opacity',()=>{
  const tau=.7,source=R.observedSpectrum(2,1,2),whole=R.greyStep(1,0,tau,source);
  close(whole.transmission,Math.exp(-tau));close(whole.intensity,source*(1-Math.exp(-tau)));
  let split={transmission:1,intensity:0};
  for(let i=0;i<16;i++)split=R.greyStep(split.transmission,split.intensity,tau/16,source);
  close(split.transmission,whole.transmission);close(split.intensity,whole.intensity);
  close(R.greyStep(1,0,tau,R.observedSpectrum(2,1,.5)).transmission,whole.transmission);
  close(R.greyStep(.5,3,0,source).intensity,3);
  assert.throws(()=>R.observedSpectrum(1,1,0));assert.throws(()=>R.temperature(-1));
  assert.throws(()=>R.circularEmitter(1,0));assert.throws(()=>R.circularShift(0,0,{ut:1,omega:0}));
});
test('E3 sky at infinity, static and circular Schwarzschild observer at 5 Rs',()=>{
  const r=5, x=[0,0,r], frame=P.frame(x,0), lapse=Math.sqrt(1-1/r);
  const speed=1/Math.sqrt(2*(r-1)); // circular geodesic relative to the static tetrad
  for(const v of [0,speed]) for(const direction of [-1,1]){
    const beta=[0,0,v], photon=P.launch(x,[direction,0,0],0,beta);
    const g=R.frequencyShift(photon,moving(frame,beta),photon,stationary);
    close(g,1/photon.pt);
    close(g,Math.sqrt(1-v*v)/(lapse*(1-direction*v)));
    if(v===0) close(g**4,1.5625);
  }
});
const report={contract:'R0',scope:'Scalar CPU contract; production palette unchanged; not a GPU thermal validation.',results};
if(process.env.REPORT)fs.writeFileSync(process.env.REPORT,JSON.stringify(report,null,2)+'\n');
console.log('ok    R0/E3: '+results.length+' scalar cases, '+results.reduce((n,r)=>n+r.checks.length,0)+' checks (spectral/bolometric, observers, gas, grey transfer)');
