'use strict';
// CPU experiment: Cash-Karp with the independent numerical Hamiltonian gradient.
// The existing small-step RK4 oracle remains unchanged in physics-reference.js.
const P=require('./physics-reference'),I=require('./kerr-invariants');
const weights=[37/378,0,250/621,125/594,0,512/1771];
const errors=[37/378-2825/27648,0,250/621-18575/48384,125/594-13525/55296,-277/14336,512/1771-.25];
const stages=[[.2],[3/40,9/40],[.3,-.9,1.2],[-11/54,2.5,-70/27,35/27],[1631/55296,175/512,575/13824,44275/110592,253/4096]];
function radialRate(x,v,a){const r=P.geometry(x,a).r,r2=r*r;return (r2*P.dot(x,v)+a*a*x[1]*v[1])/(r*(2*r2-P.dot(x,x)+a*a));}
function trial(s,a,h,first){
  const k=[first];
  const combination=(coeff,key)=>[0,1,2].map(i=>coeff.reduce((n,c,j)=>n+c*k[j][key][i],0));
  for(const c of stages)k.push(P.derivative({...s,x:P.add(s.x,combination(c,'x'),h),p:P.add(s.p,combination(c,'p'),h)},a));
  const x=P.add(s.x,combination(weights,'x'),h),p=P.add(s.p,combination(weights,'p'),h);
  const errorX=h*Math.hypot(...combination(errors,'x'))/Math.max(Math.hypot(...s.x),1);
  const errorP=h*Math.hypot(...combination(errors,'p'))/Math.max(Math.hypot(...s.p),1);
  return {state:{...s,x,p},errorX,errorP};
}
function trace(seed,a,{policy='radial',budget=4096,tolerance=2e-7}={}){
  const rp=.5+Math.sqrt(.25-a*a),counts={adaptive:0,spatial:0,near:0,horizon:0,equator:0};
  let s=seed,next=.25,attempts=0,accepted=0,rejected=0,positionDominant=0,status=0;
  let lastErrorX=0,lastErrorP=0;
  for(let i=0;i<budget;i++){
    const r=P.geometry(s.x,a).r,d=P.derivative(s,a);
    if(r<rp+.008){status=1;break;}
    if(r>80&&P.dot(s.x,d.x)>0){status=2;break;}
    const speed=Math.max(Math.hypot(...d.x),.15),dr=radialRate(s.x,d.x,a);
    let h=next,limiter='adaptive';
    const limit=(x,label)=>{if(x<h){h=x;limiter=label;}};
    limit(.22*r/speed,'spatial');if(r<4)limit(.1*r/speed,'near');
    if(policy==='legacy'){
      if(P.dot(s.x,d.x)<0)limit(.45*Math.max(r-rp,.004)/speed,'horizon');
    }else if(dr<0)limit(.45*Math.max(r-rp,.004)/Math.max(-dr,.15),'horizon');
    if(s.x[1]*d.x[1]<0){const crossing=Math.abs(s.x[1])/Math.max(Math.abs(d.x[1]),1e-5);if(crossing<h*1.25)limit(Math.max(crossing*1.02,1e-5),'equator');}
    attempts++;counts[limiter]++;
    if(h<1e-7){status=4;break;}
    const t=trial(s,a,h,d),error=Math.max(t.errorX,t.errorP)/tolerance;
    lastErrorX=t.errorX;lastErrorP=t.errorP;if(t.errorX>t.errorP)positionDominant++;
    next=h*Math.max(.2,Math.min(2.5,.85*Math.max(error,1e-6)**(-.2)));
    if(error>1){rejected++;continue;}
    s=t.state;accepted++;
    if(!s.x.concat(s.p).every(Number.isFinite)){status=4;break;}
  }
  const r=P.geometry(s.x,a).r;
  if(status===0){if(r<rp+.008)status=1;else if(r>80&&P.dot(s.x,P.derivative(s,a).x)>0)status=2;}
  return {policy,status,attempts,accepted,rejected,counts,positionDominant,lastErrorX,lastErrorP,radius:r,
    ...I.diagnostics(s,seed,a),state:s};
}
module.exports={radialRate,trial,trace};
