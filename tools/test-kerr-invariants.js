#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),P=require('./physics-reference'),I=require('./kerr-invariants');
let maxError=0;
for(const a of [0,.3,.499])for(const x of [[2,.4,1],[0,1,8],[1,3,4]]){
  const s=P.launch(x,P.norm([.4,-.08,-1]),a),q=I.carter(s,a),fd=P.carterQ(s,a);
  const err=Math.abs(q-fd)/Math.max(1,Math.abs(q));maxError=Math.max(maxError,err);
  assert(err<1e-4,'Q reconstruction vs independent finite difference');
  if(a===0){const L=P.cross(s.x,s.p);assert(Math.abs(q-(P.dot(L,L)-L[1]*L[1]))<1e-10,'spherical angular momentum identity');}
}
const polar=P.launch([0,4,0],P.norm([.4,-.08,-1]),.3);
assert.equal(I.carter(polar,.3),null,'polar diagnostic unavailable');
console.log('ok    reconstructed Carter invariant vs finite-difference oracle and spherical identity, max relative '+maxError.toExponential(2));
