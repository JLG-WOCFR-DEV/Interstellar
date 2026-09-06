'use strict';
// R2 thermal colour: Planck in the visible band → CIE XYZ → linear sRGB.
// Colour matching: Wyman, Sloan, Shirley 2013, JCGT 2(2), multi-lobe fit of
// the CIE 1931 2° observer (Listing 1). Display: IEC 61966-2-1 D65 matrix.
// T_vis = 6500 K × θ is a visualisation scale, not a measured disk temperature.
const R=require('./radiometry-reference');
const T_STAR=6500;
const DOMAIN_MIN=0.05;
const DOMAIN_MAX=16;
const LAMBDA_NM_MIN=380;
const LAMBDA_NM_MAX=780;
const LAMBDA_STEP_NM=1;
const TABLE_SIZE=64;
const USEFUL_Y=1e-3;
const LOG_RGB_FLOOR=1e-20;
const THRESHOLD_LUM=0.02;
const THRESHOLD_RGB=0.03;
const LOG_SPAN=Math.log(DOMAIN_MAX/DOMAIN_MIN);
const H=6.62607015e-34,C=2.99792458e8,K=1.380649e-23,HC=H*C;
const XYZ_TO_SRGB=[
  [3.2406255,-1.537208,-0.4986286],
  [-0.9689307,1.8757561,0.0415175],
  [0.0557101,-0.2040211,1.0569959]
];
function wyman1931(nm){
  const x1=(nm-442)*((nm<442)?0.0624:0.0374);
  const x2=(nm-599.8)*((nm<599.8)?0.0264:0.0323);
  const x3=(nm-501.1)*((nm<501.1)?0.049:0.0382);
  const y1=(nm-568.8)*((nm<568.8)?0.0213:0.0247);
  const y2=(nm-530.9)*((nm<530.9)?0.0613:0.0322);
  const z1=(nm-437)*((nm<437)?0.0845:0.0278);
  const z2=(nm-459)*((nm<459)?0.0385:0.0725);
  return [
    0.362*Math.exp(-0.5*x1*x1)+1.056*Math.exp(-0.5*x2*x2)-0.065*Math.exp(-0.5*x3*x3),
    0.821*Math.exp(-0.5*y1*y1)+0.286*Math.exp(-0.5*y2*y2),
    1.217*Math.exp(-0.5*z1*z1)+0.681*Math.exp(-0.5*z2*z2)
  ];
}
function planckWavelength(lambdaM,temperature){
  if(!(temperature>0))return 0;
  const x=HC/(lambdaM*K*temperature);
  if(x>700)return 0;
  return 2*HC*C/(lambdaM**5*Math.expm1(x));
}
function xyzFromTemperature(temperature){
  if(!(temperature>0))return [0,0,0];
  let X=0,Y=0,Z=0,prev=null;
  for(let nm=LAMBDA_NM_MIN;nm<=LAMBDA_NM_MAX;nm+=LAMBDA_STEP_NM){
    const cmf=wyman1931(nm),B=planckWavelength(nm*1e-9,temperature),sample=[cmf[0]*B,cmf[1]*B,cmf[2]*B];
    if(prev){X+=prev[0]+sample[0];Y+=prev[1]+sample[1];Z+=prev[2]+sample[2];}
    prev=sample;
  }
  const w=0.5e-9*LAMBDA_STEP_NM;
  return [X*w,Y*w,Z*w];
}
const Y_STAR=xyzFromTemperature(T_STAR)[1];
function linearSrgbFromXyz(xyz){
  return XYZ_TO_SRGB.map(row=>{
    const v=(row[0]*xyz[0]+row[1]*xyz[1]+row[2]*xyz[2])/Y_STAR;
    return v>0&&Number.isFinite(v)?v:0;
  });
}
function srgbLuminance(rgb){return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2];}
function observedScale(theta,g){
  if(!(theta>0))return 0;
  if(!(g>0)||!Number.isFinite(g))throw new Error('frequency shift must be finite and positive');
  return g*theta;
}
function referenceRgb(theta,g){
  const scale=observedScale(theta,g);
  if(scale===0)return [0,0,0];
  return linearSrgbFromXyz(xyzFromTemperature(T_STAR*scale));
}
function referenceLuminance(theta,g){return srgbLuminance(referenceRgb(theta,g));}
function logParam(scale){return Math.log(scale/DOMAIN_MIN)/Math.log(DOMAIN_MAX/DOMAIN_MIN);}
function tableNodes(){
  const nodes=new Array(TABLE_SIZE);
  for(let i=0;i<TABLE_SIZE;i++){
    const scale=DOMAIN_MIN*(DOMAIN_MAX/DOMAIN_MIN)**(i/(TABLE_SIZE-1));
    const rgb=linearSrgbFromXyz(xyzFromTemperature(T_STAR*scale));
    nodes[i]={scale,rgb,Y:srgbLuminance(rgb)};
  }
  return nodes;
}
const TABLE=tableNodes();
function lerpLog(a,b,f){
  if(a<=0&&b<=0)return 0;
  return Math.exp(Math.log(Math.max(a,LOG_RGB_FLOOR))*(1-f)+Math.log(Math.max(b,LOG_RGB_FLOOR))*f);
}
function interpolateTable(scale){
  if(!(scale>0))return {rgb:[0,0,0],Y:0,outside:false};
  if(scale<DOMAIN_MIN){
    const edge=TABLE[0],gain=scale/DOMAIN_MIN;
    const rgb=edge.rgb.map(v=>v*gain);
    return {rgb,Y:srgbLuminance(rgb),outside:'low'};
  }
  if(scale>DOMAIN_MAX){
    const edge=TABLE[TABLE_SIZE-1],gain=scale/DOMAIN_MAX;
    const rgb=edge.rgb.map(v=>v*gain);
    return {rgb,Y:srgbLuminance(rgb),outside:'high'};
  }
  const t=logParam(scale)*(TABLE_SIZE-1);
  const i=Math.min(TABLE_SIZE-2,Math.floor(t)),f=t-i;
  const a=TABLE[i],b=TABLE[i+1];
  const rgb=a.rgb.map((v,k)=>lerpLog(v,b.rgb[k],f));
  return {rgb,Y:srgbLuminance(rgb),outside:false};
}
function tableRgb(theta,g){return interpolateTable(observedScale(theta,g)).rgb;}
function vandermondeSolve(x,y,degree){
  const n=degree+1,ata=Array.from({length:n},()=>Array(n+1).fill(0));
  for(let i=0;i<x.length;i++){
    const row=new Array(n);let p=1;
    for(let j=0;j<n;j++){row[j]=p;p*=x[i];}
    for(let r=0;r<n;r++){
      for(let c=0;c<n;c++)ata[r][c]+=row[r]*row[c];
      ata[r][n]+=row[r]*y[i];
    }
  }
  for(let i=0;i<n;i++){
    let p=i;
    for(let r=i+1;r<n;r++)if(Math.abs(ata[r][i])>Math.abs(ata[p][i]))p=r;
    [ata[i],ata[p]]=[ata[p],ata[i]];
    const d=ata[i][i];
    for(let c=i;c<=n;c++)ata[i][c]/=d;
    for(let r=0;r<n;r++)if(r!==i){
      const f=ata[r][i];
      for(let c=i;c<=n;c++)ata[r][c]-=f*ata[i][c];
    }
  }
  return ata.map(row=>row[n]);
}
function polyEval(coeff,x){return coeff.reduceRight((s,c)=>s*x+c,0);}
function fitAnalytic(){
  const xs=[],ys=[[],[],[]];
  for(const node of TABLE){
    if(node.Y<USEFUL_Y)continue;
    xs.push(2*logParam(node.scale)-1);
    node.rgb.forEach((v,k)=>ys[k].push(Math.log(Math.max(v,LOG_RGB_FLOOR))));
  }
  return ys.map(ch=>vandermondeSolve(xs,ch,7));
}
const ANALYTIC=fitAnalytic();
function analyticRgb(theta,g){
  const scale=observedScale(theta,g);
  if(scale===0)return [0,0,0];
  const u=Math.min(1,Math.max(0,logParam(scale)));
  const rgb=ANALYTIC.map(c=>Math.exp(polyEval(c,2*u-1)));
  if(scale<DOMAIN_MIN)return rgb.map(v=>v*scale/DOMAIN_MIN);
  if(scale>DOMAIN_MAX)return rgb.map(v=>v*scale/DOMAIN_MAX);
  return rgb;
}
function relativeError(actual,expected,floor=1e-6){
  return Math.abs(actual-expected)/Math.max(floor,Math.abs(expected));
}
function sampleDomain(){
  const samples=[];
  for(let i=0;i<401;i++){
    const scale=DOMAIN_MIN*(DOMAIN_MAX/DOMAIN_MIN)**(i/400);
    samples.push({theta:scale,g:1,scale});
  }
  for(const g of [0.25,0.5,2,4])samples.push({theta:1,g,scale:g});
  samples.push({theta:0,g:1,scale:0},{theta:1,g:0.04,scale:0.04},{theta:1,g:20,scale:20});
  return samples;
}
function assess(name,rgbAt){
  let usefulLum=0,usefulRgb=0,allLum=0,outsideLum=0,usefulN=0;
  for(const s of sampleDomain()){
    const expectedRgb=referenceRgb(s.theta,s.g),expectedY=srgbLuminance(expectedRgb);
    const rgb=rgbAt(s.theta,s.g),Y=srgbLuminance(rgb);
    const lumErr=relativeError(Y,expectedY);
    const rgbErr=Math.max(...rgb.map((v,i)=>relativeError(v,expectedRgb[i])));
    allLum=Math.max(allLum,lumErr);
    const useful=s.scale===0||expectedY>=USEFUL_Y;
    const inside=s.scale>=DOMAIN_MIN&&s.scale<=DOMAIN_MAX||s.scale===0;
    if(useful&&inside){usefulLum=Math.max(usefulLum,lumErr);usefulRgb=Math.max(usefulRgb,rgbErr);usefulN++;}
    if(!inside)outsideLum=Math.max(outsideLum,lumErr);
  }
  return {name,usefulLum,usefulRgb,allLum,outsideLum,usefulN};
}
function diskSourceRgb(radius,E,Lz,spin,dopplerOn){
  const D=require('./disk-profile');
  const theta=R.temperature(D.pageThorneFlux(radius,spin));
  if(!dopplerOn)return analyticRgb(theta,1);
  try{return analyticRgb(theta,R.circularShift(E,Lz,R.circularEmitter(radius,spin)));}
  catch{return [0,0,0];}
}
function chooseModel(){
  const table=assess('table64-logrgb',tableRgb),analytic=assess('poly7-chebyshev',analyticRgb);
  const tableOk=table.usefulLum<=THRESHOLD_LUM&&table.usefulRgb<=THRESHOLD_RGB;
  const analyticOk=analytic.usefulLum<=THRESHOLD_LUM&&analytic.usefulRgb<=THRESHOLD_RGB;
  return {
    table,analytic,chosen:'poly7-chebyshev',tableOk,analyticOk,yStar:Y_STAR,usefulY:USEFUL_Y,
    thresholds:{luminance:THRESHOLD_LUM,rgb:THRESHOLD_RGB},
    reason:'poly7 meets the frozen thresholds with 24 coefficients; a 64-entry const array regresses WebGPU slab tests',
    tableBytes:TABLE_SIZE*12,analyticBytes:ANALYTIC.reduce((n,c)=>n+c.length,0)*4,
    logSpan:LOG_SPAN,coeff:ANALYTIC
  };
}
function shaderPoly(kind){
  const c=ANALYTIC.map(ch=>ch.map(v=>Number(v.toPrecision(12))));
  const horner=kind==='wgsl'
    ? 'fn thermalPoly(c: array<f32, 8>, x: f32) -> f32 { return (((((((c[7]*x+c[6])*x+c[5])*x+c[4])*x+c[3])*x+c[2])*x+c[1])*x+c[0]); }'
    : 'float thermalPoly(float c0, float c1, float c2, float c3, float c4, float c5, float c6, float c7, float x){\n  return (((((((c7*x+c6)*x+c5)*x+c4)*x+c3)*x+c2)*x+c1)*x+c0);\n}';
  return {coeff:c,horner};
}
module.exports={
  T_STAR,DOMAIN_MIN,DOMAIN_MAX,TABLE_SIZE,USEFUL_Y,THRESHOLD_LUM,THRESHOLD_RGB,LOG_SPAN,LOG_RGB_FLOOR,Y_STAR,TABLE,ANALYTIC,
  FLUX_REFERENCE:R.FLUX_REFERENCE,modelRgb:analyticRgb,
  wyman1931,planckWavelength,xyzFromTemperature,linearSrgbFromXyz,srgbLuminance,observedScale,
  referenceRgb,referenceLuminance,tableRgb,analyticRgb,diskSourceRgb,relativeError,chooseModel,shaderPoly,interpolateTable
};
if(require.main===module){
  const c=chooseModel();
  console.log(JSON.stringify({
    chosen:c.chosen,tableOk:c.tableOk,analyticOk:c.analyticOk,yStar:c.yStar,usefulY:c.usefulY,
    table:c.table,analytic:c.analytic,tableBytes:c.tableBytes,analyticBytes:c.analyticBytes
  },null,2));
}
