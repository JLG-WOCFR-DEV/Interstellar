'use strict';
// K2: one proof family, two stop rules. CPU geodesic only — not a textured
// radiative oracle. A later disk/jet hit after the rule fires is a counter-example.
const P=require('./physics-reference');
const D=require('./disk-profile');
const F=require('./fixtures');
const {seedFor}=require('./kerr-diagnose');
const cases=require('./fixtures/kerr-diagnostic.json').cases;
const DISK_OUT=9,JET_Y=0.50,JET_MARGIN=0.08;
const TARGET_DISK_HITS=0,TARGET_JET_HITS=0;
function horizon(a){return 0.5+Math.sqrt(Math.max(0,0.25-a*a));}
function diskHit(r0,y0,r1,y1,din){
  if(!((y0>0&&y1<=0)||(y0<0&&y1>=0)))return false;
  const s=y0/(y0-y1),r=r0+(r1-r0)*s;
  return r>=din&&r<=DISK_OUT;
}
function jetSample(r,y,rp){return r>rp+JET_MARGIN&&Math.abs(y)>JET_Y;}
function variantA(doomed,r,din){return doomed&&r<din;}
function variantB(doomed,r,din,rp){return doomed&&r<Math.min(din,rp+JET_MARGIN);}
function survey(seed,spin,refinement=1){
  const a=spin/2,din=D.iscoR(spin),rp=horizon(a),surface=rp+0.025;
  let ray=seed,steps=0,crossings=0;
  const first={A:null,B:null,doomedOutside:null};
  let afterA={disk:0,jet:0,steps:0},afterB={disk:0,jet:0,steps:0};
  let firedA=false,firedB=false;
  for(;steps<80000;steps++){
    const r=P.geometry(ray.x,a).r,d=P.derivative(ray,a);
    const doom=P.doomed(ray,a);
    if(doom&&r>=din&&first.doomedOutside===null)first.doomedOutside={steps,r,y:ray.x[1]};
    if(!firedA&&variantA(doom,r,din)){firedA=true;first.A={steps,r,y:ray.x[1]};}
    if(!firedB&&variantB(doom,r,din,rp)){firedB=true;first.B={steps,r,y:ray.x[1]};}
    if(r<=surface)return {reason:'pre-horizon',steps,r,crossings,first,afterA,afterB,firedA,firedB,din,rp};
    if(r>=80&&P.dot(ray.x,d.x)>0)return {reason:'escaped',steps,r,crossings,first,afterA,afterB,firedA,firedB,din,rp};
    const h=Math.min(0.06,0.005*r/Math.max(Math.hypot(...d.x),0.15))/refinement;
    const out=P.step(ray,a,h);
    const r1=P.geometry(out.x,a).r;
    if(diskHit(r,ray.x[1],r1,out.x[1],din)){
      crossings++;
      if(firedA)afterA.disk++;
      if(firedB)afterB.disk++;
    }
    if(jetSample(r1,out.x[1],rp)){
      if(firedA)afterA.jet++;
      if(firedB)afterB.jet++;
    }
    if(firedA)afterA.steps++;
    if(firedB)afterB.steps++;
    ray=out;
  }
  return {reason:'budget',steps,r:P.geometry(ray.x,a).r,crossings,first,afterA,afterB,firedA,firedB,din,rp};
}
function report(){
  const rows=cases.map(c=>{
    const v=F.catalog.find(x=>x.name===c.view),seed=seedFor(c);
    const s=survey(seed,v.spin);
    return {name:c.name,view:c.view,spin:v.spin,...s};
  });
  return {
    family:'radial-potential doomed and inside inner disk edge',
    variantA:'doomed && r < ISCO',
    variantB:'doomed && r < min(ISCO, r_horizon+0.08)',
    thresholds:{remainingDiskHits:TARGET_DISK_HITS,remainingJetHits:TARGET_JET_HITS},
    rows
  };
}
module.exports={DISK_OUT,JET_Y,JET_MARGIN,TARGET_DISK_HITS,TARGET_JET_HITS,variantA,variantB,survey,report,diskHit,jetSample};
if(require.main===module)console.log(JSON.stringify(report(),null,2));
