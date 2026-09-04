'use strict';
// Double-precision oracle. Deliberately uses a metric and numerical Hamiltonian
// gradient rather than copying the shader's analytic derivatives.
const dot = (a,b) => a.reduce((s,x,i) => s+x*b[i], 0);
const add = (a,b,s=1) => a.map((x,i) => x+s*b[i]);
const mul = (a,s) => a.map(x => x*s);
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const norm = a => mul(a,1/Math.hypot(...a));
function geometry(x,a){
  const R2=dot(x,x), D=R2-a*a;
  const r=Math.sqrt((D+Math.sqrt(D*D+4*a*a*x[1]*x[1]))/2);
  const k=[(r*x[0]-a*x[2])/(r*r+a*a),x[1]/r,(r*x[2]+a*x[0])/(r*r+a*a)];
  return {r,k,f:r**3/(r**4+a*a*x[1]*x[1])};
}
function metricDot(v,w,g){
  return dot(v.slice(0,3),w.slice(0,3))-v[3]*w[3]
    +g.f*(v[3]+dot(g.k,v.slice(0,3)))*(w[3]+dot(g.k,w.slice(0,3)));
}
function frame(x,a){
  const g=geometry(x,a), psi=[x[2],0,-x[0]];
  const kp=dot(g.k,psi), omega=-g.f*kp/Math.max(dot(psi,psi)+g.f*kp*kp,1e-20);
  const u=[...mul(psi,omega),1];
  const observer=mul(u,1/Math.sqrt(-metricDot(u,u,g)));
  const er=norm(x), up=Math.abs(er[1])>0.995 ? [1,0,0]:[0,1,0];
  const ep=norm(cross(up,er)), et=cross(ep,er);
  const flat=[er,et,ep], basis=[];
  for(const v of flat){
    let b=add([...v,0],observer,metricDot([...v,0],observer,g));
    for(const e of basis) b=add(b,e,-metricDot(b,e,g));
    basis.push(mul(b,1/Math.sqrt(metricDot(b,b,g))));
  }
  return {g,observer,basis,flat,omega};
}
function launch(x,worldDirection,a,beta=[0,0,0]){
  const t=frame(x,a), n=t.flat.map(e=>dot(worldDirection,e));
  const b2=dot(beta,beta), gamma=1/Math.sqrt(1-b2), bn=dot(beta,n);
  const spatial=add(n,beta,gamma*gamma/(gamma+1)*bn-gamma);
  let v=mul(t.observer,-gamma*(1-bn));
  t.basis.forEach((e,i)=>{v=add(v,e,spatial[i]);});
  const kl=v[3]+dot(t.g.k,v.slice(0,3));
  const p=add(v.slice(0,3),t.g.k,t.g.f*kl), pt=-v[3]+t.g.f*kl;
  return {x:[...x],p,pt,v,Lz:-cross(x,p)[1]};
}
function hamiltonian(x,p,pt,a){
  const {f,k}=geometry(x,a);
  return (dot(p,p)-pt*pt-f*(-pt+dot(k,p))**2)/2;
}
function derivative(s,a){
  const {f,k}=geometry(s.x,a), q=-s.pt+dot(k,s.p);
  const dx=add(s.p,k,-f*q);
  const dp=s.x.map((v,i)=>{
    const eps=2e-5*Math.max(1,Math.abs(v));
    const plus=[...s.x],minus=[...s.x]; plus[i]+=eps; minus[i]-=eps;
    return -(hamiltonian(plus,s.p,s.pt,a)-hamiltonian(minus,s.p,s.pt,a))/(2*eps);
  });
  return {x:dx,p:dp};
}
function step(s,a,h){
  const advance=(s,k,t)=>({...s,x:add(s.x,k.x,t),p:add(s.p,k.p,t)});
  const k1=derivative(s,a),k2=derivative(advance(s,k1,h/2),a);
  const k3=derivative(advance(s,k2,h/2),a),k4=derivative(advance(s,k3,h),a);
  let out={...s};
  for(const key of ['x','p']) out[key]=s[key].map((v,i)=>v+h/6*(k1[key][i]+2*k2[key][i]+2*k3[key][i]+k4[key][i]));
  return out;
}
module.exports={dot,add,mul,cross,norm,geometry,metricDot,frame,launch,hamiltonian,derivative,step};
