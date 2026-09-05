'use strict';
// Test-only source instrumentation. No numerical expression changes unless an
// explicit diagnostic variant is requested. Fail closed when source anchors move.
const assert=require('node:assert/strict');
function once(s,from,to){assert.equal(s.split(from).length,2,'shader instrumentation anchor: '+from);return s.replace(from,to);}
function instrument(source,api,variant={}){
  const wg=api==='webgpu',v3=wg?'vec3f':'vec3',v4=wg?'vec4f':'vec4',T=wg?'Tr':'T';
  let s=source.slice(0,source.indexOf(wg?'@fragment fn fs':'void main(){'));
  assert(s.length>0,'shader entry point');
  const globals=wg?`var<private> dCost:vec4f=vec4f(0); var<private> dTransfer:vec4f=vec4f(-1); var<private> dDisk:vec3f=vec3f(0); var<private> dArt:vec3f=vec3f(0); var<private> dSky:vec3f=vec3f(0); var<private> dSteps:vec4f=vec4f(1e30,0,0,0);`:
    'vec4 dCost=vec4(0); vec4 dTransfer=vec4(-1); vec3 dDisk=vec3(0),dArt=vec3(0),dSky=vec3(0); vec4 dSteps=vec4(1e30,0,0,0);';
  s=once(s,'struct TraceResult',globals+'\nstruct TraceResult');
  const start=s.indexOf(wg?'fn traceKerrSky':'TraceResult traceKerrSky'),end=s.indexOf(wg?'fn orbitDeriv':'// Cash-Karp',start);
  let k=s.slice(start,end);
  const limb=wg?'  if (cinemaLook() > 0.5 && !captured) {':'  if(cinemaLook() > 0.5 && !captured){';
  k=once(k,limb,`  dDisk=col; dTransfer=${v4}(${T},rMin,${wg?'f32':'float'}(nHit),nextH);\n`+limb);
  k=once(k,wg?'if (error > 1.0) { continue; }':'if(error > 1.0) continue;',wg?'if (error > 1.0) { dCost.x+=1.0; continue; }':'if(error > 1.0){ dCost.x+=1.0; continue; }');
  const disk=wg?'    if (emission) {':'    if(emission) hitKerrDisk';
  k=once(k,disk,`    dCost.z=${T};\n`+disk);
  const jets=wg?'    if (emission && cinemaLook()':'    if(emission && cinemaLook()';
  k=once(k,jets,`    if(${T}<dCost.z){ dCost.y+=1.0; }\n`+jets);
  const bg=wg?'  if (escaped && Tr > 0.008) {':'  if(escaped && T > 0.008){';
  k=once(k,bg,`  dArt=col-dDisk;\n`+bg);
  const ret=`return TraceResult(col,x,p,${v4}(status,attempts,accepted,H));`;
  k=once(k,ret,'dSky=col-dDisk-dArt; '+ret);
  const err=wg?'    let error = st.error/tolerance;':'    float error = kerrTrial(x,p,pt,a,h,dxp,dpp,x1,p1)/tolerance;';
  k=once(k,err,err+'\n    dSteps='+v4+'(min(dSteps.x,h),max(dSteps.y,h),error,h);');
  if(variant.budget!==undefined){
    assert(Number.isInteger(variant.budget)&&variant.budget>=0&&variant.budget<=8192);
    k=once(k,wg?'let stepBudget = min(640.0,max(96.0,steps*2.0));':'float stepBudget = min(640.0,max(96.0,uSteps*2.0));',`${wg?'let':'float'} stepBudget = ${variant.budget}.0;`);
    k=once(k,wg?'i < 640':'const int KSTEPS = 640',wg?`i < ${Math.max(1,variant.budget)}`:`const int KSTEPS = ${Math.max(1,variant.budget)}`);
  }
  if(variant.precision){assert(variant.precision>0&&variant.precision<=16);k=once(k,'0.0000002*pow',`${(2e-7/variant.precision).toFixed(12)}*pow`);}
  if(variant.invalid){
    k=once(k,wg?'if (h < 1e-7)':'if(h < 1e-7)',wg?'if (true)':'if(true)');
  }
  s=s.slice(0,start)+k+s.slice(end);
  // Separate disk, artistic ring and sky also on the spherical paths. The
  // direct radial special case has no transfer integration: dTransfer stays -1.
  const tableStart=s.indexOf(wg?'fn tableSchwarzschildSky':'TraceResult tableSchwarzschildSky');
  const schStart=s.indexOf(wg?'fn traceSchwarzschildSky':'TraceResult traceSchwarzschildSky',tableStart);
  let table=s.slice(tableStart,schStart),sch=s.slice(schStart);
  const ringTable=wg?'  if (cinemaLook() > 0.5 && emission && rMin':'  if(cinemaLook() > 0.5 && emission && rMin';
  table=once(table,ringTable,`  dDisk=col; dTransfer=${v4}(T,rMin,-1,0);\n`+ringTable);
  const cap=wg?'  if (captured)':'  if(captured)';table=once(table,cap,'  dArt=col-dDisk;\n'+cap);
  const finalTable=`return TraceResult(col, point, p, ${v4}(2.0, 0.0, 0.0, 0.0));`;
  table=once(table,finalTable,'dSky=col-dDisk-dArt; '+finalTable);
  sch=once(sch,wg?'if (error>1.0) { continue; }':'if(error>1.0) continue;',wg?'if (error>1.0) { dCost.x+=1.0; continue; }':'if(error>1.0){ dCost.x+=1.0; continue; }');
  const ringSch=wg?'  if (cinemaLook() > 0.5 && emission && status>':'  if(cinemaLook() > 0.5 && emission && status>';
  sch=once(sch,ringSch,`  dDisk=col; dTransfer=${v4}(${T},rMin,-1,nextH);\n`+ringSch);
  const bgSch=wg?'  if (status==2.0 && Tr>0.008)':'  if(status==2.0 && T>0.008)';
  sch=once(sch,bgSch,'  dArt=col-dDisk;\n'+bgSch);
  const finalSch=`return TraceResult(col,point,p,${v4}(status,attempts,accepted,drift));`;
  sch=once(sch,finalSch,'dSky=col-dDisk-dArt; '+finalSch);
  return s.slice(0,tableStart)+table+sch;
}
module.exports={instrument};
