'use strict';
// Development fixtures only. Coordinates: y is the spin axis; distances in Rs.
const assert = require('node:assert/strict');
const qualities = { low:{scale:.35,steps:56}, medium:{scale:.6,steps:100}, high:{scale:.85,steps:140}, ultra:{scale:1,steps:185}, extreme:{scale:1,steps:220} };
const catalog = [
  ['schwarzschild-far','schwarzschild',17.5,.068,0],
  ['schwarzschild-near','schwarzschild',4,.6,0],
  ['kerr-far','kerr',17.5,.068,.6],
  ['kerr-near','kerr',3,.35,.6],
  ['kerr-high-spin','kerr',3,1,.998],
  ['schwarzschild-physics','schwarzschild',17.5,.35,0,'physics'],
  ['kerr-zero-physics','kerr',17.5,.35,0,'physics'],
  ['kerr-high-physics','kerr',3,1,.998,'physics'],
  ['sch-equatorial','schwarzschild',17.5,0,0],
  ['kerr-equatorial','kerr',17.5,0,.6],
  ['orbit-animation','schwarzschild',17.5,.068,0,'cinema',true],
  ['sch-far-physics','schwarzschild',17.5,.068,0,'physics'],
  ['sch-near-physics','schwarzschild',4,.6,0,'physics']
].map(([name,metric,dist,pitch,spin,style='cinema',animated=false])=>({
  name,metric,dist,pitch,spin,style,yaw:.28,fov:46,beta:[0,0,0],animated,
  time:2,dt:1/60,speed:animated?1:0,expo:1,skyGain:1.25,
  bloomOn:true,bloom:.28,ana:false,ghost:false,ca:false,vig:false,
  stars:true,jets:false,hdr:0,compare:false,bundles:false,lensing:true,doppler:true
}));
const groups = {
  benchmark:catalog.slice(0,5).map(v=>v.name),
  stats:catalog.slice(0,5).map(v=>v.name),
  table:['schwarzschild-far','schwarzschild-physics','sch-far-physics','sch-near-physics','kerr-far'],
  browser:['schwarzschild-far','kerr-far','kerr-zero-physics','kerr-high-physics','sch-equatorial','kerr-equatorial'],
  repeat:['schwarzschild-far','kerr-far','orbit-animation']
};
function integer(value, fallback, name, min=1, max=4096){
  const n=value===undefined?fallback:Number(value);
  assert(Number.isInteger(n)&&n>=min&&n<=max,`${name} must be an integer in [${min}, ${max}]`);return n;
}
function selectedAPIs(env=process.env){
  assert(!env.API || env.API === 'webgpu', 'API=' + env.API + ' unsupported: only WebGPU is maintained; the frozen V1 is in legacy/.');
  return ['webgpu'];
}
function options(group, env=process.env){
  const quality=env.QUALITY||'medium';assert(qualities[quality],'unknown QUALITY: '+quality);
  const names=env.VIEW?env.VIEW.split(','):groups[group];assert(names,'unknown fixture group');
  const views=names.map(name=>{const v=catalog.find(v=>v.name===name);assert(v,'unknown VIEW: '+name);return {...v};});
  const apis=selectedAPIs(env);
  const width=integer(env.WIDTH,640,'WIDTH'),height=integer(env.HEIGHT,360,'HEIGHT');
  const steps=integer(env.STEPS,qualities[quality].steps,'STEPS',48,300);
  const samples=integer(env.SAMPLES,24,'SAMPLES',1,256);
  assert(env.TABLE===undefined||['0','1'].includes(env.TABLE),'TABLE must be 0 or 1');
  const baseline=env.BASELINE=== '1' ? 'HEAD' : env.BASELINE;
  assert(!baseline||baseline==='HEAD'||/^[a-f0-9]{7,40}$/.test(baseline),'BASELINE must be a commit hash (or 1 for HEAD)');
  return {views,apis,quality,width,height,steps,samples,baseline,table:env.TABLE!=='0',dpr:1,
    sceneSize:[Math.max(2,Math.round(width*qualities[quality].scale)),Math.max(2,Math.round(height*qualities[quality].scale))]};
}
function camera(v, time=v.time){
  const yaw=v.yaw+(v.animated?(time-v.time)*.15:0);
  const pos=[v.dist*Math.cos(v.pitch)*Math.sin(yaw),v.dist*Math.sin(v.pitch),v.dist*Math.cos(v.pitch)*Math.cos(yaw)];
  const f=pos.map(x=>-x/v.dist),r=[Math.cos(yaw),0,-Math.sin(yaw)];
  const u=[r[1]*f[2]-r[2]*f[1],r[2]*f[0]-r[0]*f[2],r[0]*f[1]-r[1]*f[0]];
  return {pos,rot:[...r,...u,...f.map(x=>-x)]};
}
module.exports={catalog,groups,qualities,options,camera,integer,selectedAPIs};
