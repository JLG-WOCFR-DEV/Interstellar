#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const P=require('./physics-reference');
const close=(a,b,tol,label)=>assert(Math.abs(a-b)<tol,label+': '+a+' vs '+b);
for(const spin of [0,0.6,0.998]){
  for(const x of [[0,0,17],[2,0.4,1],[0.01,4,0.01]]){
    const t=P.frame(x,spin/2);
    close(P.metricDot(t.observer,t.observer,t.g),-1,1e-11,'observer proper time');
    t.basis.forEach((b,i)=>{
      close(P.metricDot(b,t.observer,t.g),0,1e-11,'spacetime orthogonality');
      t.basis.forEach((c,j)=>close(P.metricDot(b,c,t.g),i===j?1:0,1e-11,'orthonormal frame'));
    });
    for(const n of [[1,0,0],[0,0,-1],P.norm([1,2,3])]){
      for(const beta of [[0,0,0],[0.1,0.2,0.3]]){
        const ray=P.launch(x,n,spin/2,beta);
        close(P.hamiltonian(x,ray.p,ray.pt,spin/2),0,1e-11,'initial photon null constraint');
        const observer=P.mul(P.add(t.observer,t.basis.reduce((sum,b,i)=>P.add(sum,b,beta[i]),[0,0,0,0])),1/Math.sqrt(1-P.dot(beta,beta)));
        close(P.metricDot(ray.v,observer,t.g),1,1e-11,'unit observed photon energy');
      }
    }
  }
}
// Static Schwarzschild observer: b = r sin(alpha)/sqrt(1-1/r).
// This checks the Kerr-Schild launch against an independent analytic formula.
for(const r of [2,4,17]){
  const alpha=Math.asin(1.5*Math.sqrt(3)*Math.sqrt(1-1/r)/r);
  const ray=P.launch([0,0,r],[Math.sin(alpha),0,-Math.cos(alpha)],0);
  close(Math.abs(ray.Lz/ray.pt),1.5*Math.sqrt(3),1e-10,'Schwarzschild critical impact parameter');
}
// Actual integration, compared to conserved Killing invariants (not renormalized).
for(const a of [0,0.3,0.499]){
  let ray=P.launch([0,1,8],P.norm([0.4,-0.08,-1]),a);
  const initialL=ray.Lz;
  for(let i=0;i<600;i++) ray=P.step(ray,a,0.01);
  close(P.hamiltonian(ray.x,ray.p,ray.pt,a),0,1e-7,'integrated null constraint');
  close(-P.cross(ray.x,ray.p)[1],initialL,1e-7,'conserved angular momentum');
}
console.log('ok    observer tetrads, null photons, moving observer energy, Schwarzschild shadow, conserved Kerr invariants');

// The a=0 limit must reduce to the spherical Kerr-Schild geometry exactly.
for(const x of [[0,0,17],[2,0.4,1],[0.01,4,0.01]]){
  const g=P.geometry(x,0), r=Math.hypot(...x);
  close(g.r,r,1e-12,'Kerr a=0 radius');
  close(g.f,1/r,1e-12,'Kerr a=0 scalar');
  g.k.forEach((v,i)=>close(v,x[i]/r,1e-12,'Kerr a=0 principal direction'));
}

// Halving the reference step must leave a converged trajectory. This is the
// independent numerical oracle used by the optional GPU comparison harness.
for(const a of [0,0.3,0.499]){
  const seed=P.launch([0,1,8],P.norm([0.4,-0.08,-1]),a);
  const integrate=(h,n)=>{
    let ray=seed;
    for(let i=0;i<n;i++) ray=P.step(ray,a,h);
    return ray;
  };
  const coarse=integrate(0.02,300), fine=integrate(0.01,600);
  coarse.x.forEach((v,i)=>assert(Math.abs(v-fine.x[i])<1e-6,'reference position convergence'));
  coarse.p.forEach((v,i)=>assert(Math.abs(v-fine.p[i])<1e-6,'reference momentum convergence'));
}
console.log('ok    Kerr a=0 spherical limit and reference step convergence');
// The actual timelike camera must project to the same observer frame as photons.
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const cameraCode=html.slice(html.indexOf('const GEO_M'),html.indexOf('/* ---------------- shared frame state'));
const settings={metric:'kerr',spin:0};
const camera=vm.runInNewContext(cameraCode+'; ({geo,geoInitFromPos,geoWorldPos,geoBetaAndUt,geoStep,kerrObserverBeta})',{settings});
for(const spin of [0,0.6,0.998]){
  settings.spin=spin;camera.geoInitFromPos([6,0,0]);
  const pos=camera.geoWorldPos(),actual=Array.from(camera.geoBetaAndUt(pos).beta);
  assert(actual.every(Number.isFinite));
  assert(P.dot(actual,actual)<1,'timelike orbital velocity');
  if(spin===0)close(actual[2],1/Math.sqrt(2*(6-1)),1e-10,'Schwarzschild circular observer speed');
  for(const beta of [[0,0,0],[0.2,0.1,0.4]]){
    const t=P.frame(pos,spin/2),v=P.mul(P.add(t.observer,t.basis.reduce((sum,b,i)=>P.add(sum,b,beta[i]),[0,0,0,0])),1/Math.sqrt(1-P.dot(beta,beta)));
    const got=camera.kerrObserverBeta(pos,v,spin/2);
    got.forEach((x,i)=>close(x,beta[i],1e-10,'actual camera observer projection'));
  }
}
console.log('ok    application geodesic camera and physical observer velocity');
