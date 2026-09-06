'use strict';
// R3: Beer quadrature of the Physique slab on a fixed Cartesian chord.
// Production hitPlane samples one midplane point per segment. Subdividing the
// same endpoints isolates that error from geodesic integration.
const D=require('./disk-profile');
const Rad=require('./radiometry-reference');
const T=require('./thermal-color');
const DISK_OUT=9,NT_PEAK=0.00091671575,PATH_REF=0.030,SLAB_THICK=0.020;
const MIX0=0.55,MIX1=1.15,DENS_MIN=0.0002;
const TARGET_REL=0.02,ABS_FLOOR=1e-3,QUAD_MIN=0.08,QUAD_DS=0.05,QUAD_EDGE_DS=0.015,QUAD_MAX=64;
function clamp(x,a,b){return Math.min(b,Math.max(a,x));}
function smoothstep(e0,e1,x){
  const t=clamp((x-e0)/Math.max(e1-e0,1e-20),0,1);
  return t*t*(3-2*t);
}
function len3(v){return Math.hypot(v[0],v[1],v[2]);}
function add(a,b){return [a[0]+b[0],a[1]+b[1],a[2]+b[2]];}
function sub(a,b){return [a[0]-b[0],a[1]-b[1],a[2]-b[2]];}
function scale(v,s){return [v[0]*s,v[1]*s,v[2]*s];}
function mix(a,b,s){return add(a,scale(sub(b,a),s));}
function fract(x){return x-Math.floor(x);}
function hash12(p){
  let x=fract(p[0]*0.1031),y=fract(p[1]*0.1031),z=fract(p[0]*0.1031);
  const d=x*(y+33.33)+y*(z+33.33)+z*(x+33.33);
  x+=d;y+=d;z+=d;
  return fract((x+y)*z);
}
function vnoise(x,y){
  const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
  const u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy);
  const n00=hash12([ix,iy]),n10=hash12([ix+1,iy]),n01=hash12([ix,iy+1]),n11=hash12([ix+1,iy+1]);
  return (n00*(1-u)+n10*u)*(1-v)+(n01*(1-u)+n11*u)*v;
}
function fbm(x,y){
  let v=0,a=0.55,px=x,py=y;
  for(let i=0;i<3;i++){
    v+=a*vnoise(px,py);
    const nx=1.6*px-1.2*py,ny=1.2*px+1.6*py;
    px=nx;py=ny;a*=0.5;
  }
  return v;
}
function diskNoise(r,xz,time=2,lod=0){
  const phi=Math.atan2(xz[1],xz[0]),lr=Math.log(Math.max(r,1));
  let arm=Math.pow(0.5+0.5*Math.sin(2*phi+6.4*lr-time*0.90),2.4);
  const ang=phi-0.85*lr;
  const qx=1.65*Math.cos(ang),qy=1.65*Math.sin(ang)+r*0.20-time*0.07;
  const turb=fbm(qx,qy);
  let lanes=0.80+0.40*fbm(qx*2.15+3.7,qy*2.15+1.1);
  lod=clamp(lod,0,1);
  arm=1+(arm-1)*(1-lod);
  lanes=1+(lanes-1)*(1-lod*0.65);
  return (0.48+1.07*turb)*(0.55+0.90*arm)*lanes;
}
function envelope(R,din){
  if(!(R>din)||R>DISK_OUT)return 0;
  return smoothstep(din,din+0.06,R)*Math.pow(1-smoothstep(DISK_OUT*0.52,DISK_OUT,R),1.35);
}
function diskAt(pos,E,Lz,opts={}){
  const spin=opts.spin||0,din=spin>0?D.iscoR(spin):3;
  const radius=Math.hypot(pos[0],pos[2]);
  const env=envelope(radius,din);
  if(env<0.001)return {emis:[0,0,0],dens:0,R:radius,env};
  const n=opts.noise===false?1:diskNoise(radius,[pos[0],pos[2]],opts.time??2,0);
  const dens=env*n;
  let g=1;
  if(opts.doppler!==false){
    try{g=Rad.circularShift(E,Lz,Rad.circularEmitter(radius,spin));}
    catch{g=0;}
  }
  const theta=Math.pow(Math.max(D.pageThorneFlux(radius,spin)/NT_PEAK,0),0.25);
  const emis=T.analyticRgb(theta,g);
  return {emis,dens,R:radius,env,n,g,theta};
}
function kappa(dens){return dens*(MIX0+(MIX1-MIX0)*clamp(dens,0,1))/PATH_REF;}
function slabInterval(y0,y1,thick){
  if(y0===y1)return Math.abs(y0)<=thick?[0,1]:[1,0];
  const t0=(-thick-y0)/(y1-y0),t1=(thick-y0)/(y1-y0);
  return [clamp(Math.min(t0,t1),0,1),clamp(Math.max(t0,t1),0,1)];
}
function hitPlane(col,trans,a,b,E,Lz,thick=SLAB_THICK,opts={}){
  const y0=a[1],y1=b[1];
  let s=-1,path=PATH_REF;
  if(thick<1e-4){
    if(!((y0>0&&y1<=0)||(y0<0&&y1>=0)))return {col,T:trans};
    s=y0/(y0-y1);
  }else{
    const span=slabInterval(y0,y1,thick);
    if(span[1]<=span[0])return {col,T:trans};
    s=0.5*(span[0]+span[1]);
    if(y0!==y1&&y0*y1<=0)s=y0/(y0-y1);
    path=len3(sub(b,a))*(span[1]-span[0]);
  }
  if(s<0||s>1)return {col,T:trans};
  const p=mix(a,b,s);p[1]=0;
  const d=diskAt(p,E,Lz,opts);
  if(d.dens<DENS_MIN)return {col,T:trans};
  const tau=kappa(d.dens)*path;
  return {
    col:add(col,scale(d.emis,trans*(1-Math.exp(-tau)))),
    T:trans*Math.exp(-tau)
  };
}
function quadCount(path,thick,r0,r1,din=3){
  if(thick<1e-4||!(path>QUAD_MIN))return 1;
  let ds=QUAD_DS;
  if(Math.min(r0,r1)<din+0.20||Math.max(r0,r1)>DISK_OUT-0.60)ds=QUAD_EDGE_DS;
  return Math.min(QUAD_MAX,Math.max(1,Math.ceil(path/ds)));
}
function hitPlaneAdaptive(col,trans,a,b,E,Lz,thick=SLAB_THICK,opts={}){
  if(thick<1e-4)return hitPlane(col,trans,a,b,E,Lz,thick,opts);
  const span=slabInterval(a[1],b[1],thick);
  if(span[1]<=span[0])return {col,T:trans};
  const path=len3(sub(b,a))*(span[1]-span[0]);
  const din=(opts.spin>0)?D.iscoR(opts.spin):3;
  const n=quadCount(path,thick,Math.hypot(a[0],a[2]),Math.hypot(b[0],b[2]),din);
  for(let i=0;i<n;i++){
    const ai=mix(a,b,span[0]+(span[1]-span[0])*i/n);
    const bi=mix(a,b,span[0]+(span[1]-span[0])*(i+1)/n);
    const r=hitPlane(col,trans,ai,bi,E,Lz,thick,opts);
    col=r.col;trans=r.T;
  }
  return {col,T:trans,n,path};
}
function integrateAdaptive(a,b,E=1,Lz=0,thick=SLAB_THICK,opts={}){
  return hitPlaneAdaptive([0,0,0],1,a,b,E,Lz,thick,opts);
}
function integrateChord(a,b,n,E=1,Lz=0,thick=SLAB_THICK,opts={}){
  let col=[0,0,0],trans=1;
  const delta=sub(b,a);
  const steps=Math.max(1,n|0);
  for(let i=0;i<steps;i++){
    const ai=add(a,scale(delta,i/steps));
    const bi=add(a,scale(delta,(i+1)/steps));
    const r=hitPlane(col,trans,ai,bi,E,Lz,thick,opts);
    col=r.col;trans=r.T;
  }
  return {col,T:trans,n:steps};
}
function tableHit(pHit,dir,E=1,Lz=0,opts={}){
  const inv=1/Math.max(len3(dir),1e-20);
  const nd=scale(dir,inv);
  const path=0.040/Math.max(Math.abs(nd[1]),1e-4);
  const a=add(pHit,scale(nd,-0.5*path)),b=add(pHit,scale(nd,0.5*path));
  return hitPlaneAdaptive([0,0,0],1,a,b,E,Lz,SLAB_THICK,opts);
}
function l1(a,b){return Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])+Math.abs(a[2]-b[2]);}
function l1rel(coarse,fine){
  const num=l1(coarse,fine),den=Math.abs(fine[0])+Math.abs(fine[1])+Math.abs(fine[2]);
  if(den<ABS_FLOOR)return {rel:null,abs:num,dark:true};
  return {rel:num/den,abs:num,dark:false};
}
function levels(a,b,opts={}){
  const E=opts.E??1,Lz=opts.Lz??0,thick=opts.thick??SLAB_THICK;
  const ns=opts.ns||[1,2,4,8,16,32,64];
  const runs=ns.map(n=>integrateChord(a,b,n,E,Lz,thick,opts));
  const finest=runs[runs.length-1];
  const finer=runs[runs.length-2];
  return {
    runs:runs.map((r,i)=>({n:r.n,col:r.col,T:r.T,vsFinest:l1rel(r.col,finest.col)})),
    finestPair:l1rel(finer.col,finest.col),
    productionVsFinest:l1rel(runs[0].col,finest.col)
  };
}

module.exports={
  DISK_OUT,NT_PEAK,PATH_REF,SLAB_THICK,TARGET_REL,ABS_FLOOR,QUAD_MIN,QUAD_DS,QUAD_EDGE_DS,QUAD_MAX,
  envelope,diskNoise,diskAt,hitPlane,hitPlaneAdaptive,integrateChord,integrateAdaptive,tableHit,quadCount,
  l1,l1rel,levels,slabInterval,kappa
};
