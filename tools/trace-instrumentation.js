'use strict';
// Test-only source instrumentation. No numerical expression changes unless an
// explicit diagnostic variant is requested. Fail closed when source anchors move.
const assert=require('node:assert/strict');
function once(s,from,to){assert.equal(s.split(from).length,2,'shader instrumentation anchor: '+from);return s.replace(from,to);}
function instrument(source,api,variant={}){
  assert.equal(api,'webgpu','only WebGPU instrumentation is supported');
  const entry=source.indexOf('@fragment fn fs');
  assert(entry>=0,'shader entry point');
  let s=source.slice(0,entry);
  if(variant.densityScale!==undefined){
    assert(Number.isFinite(variant.densityScale)&&variant.densityScale>=0&&variant.densityScale<=64,'densityScale must be in [0,64]');
    // Scale the material density, preserving emission and the actual transfer.
    // Production source is untouched; once() rejects a missing/ambiguous anchor.
    s=once(s,'return vec4f(emis, dens);',`return vec4f(emis, dens * ${variant.densityScale.toExponential(8)});`);
    if(s.includes('var<private> runCount')){
      // So is the near volume.
      const sigma='let scale = env*(VOLUME_SIGMA/H)*';
      s=once(s,sigma,`${sigma}${variant.densityScale.toExponential(8)}*`);
      // And the sheet that takes over from it once a ray has wound around the hole.
      const sheet='tone.thick*far.y);';
      if(s.includes('fn magmaSheet'))s=once(s,sheet,`tone.thick*far.y*${variant.densityScale.toExponential(8)});`);
    }
  }
  const globals=`var<private> dCost:vec4f=vec4f(0); var<private> dTransfer:vec4f=vec4f(-1); var<private> dDisk:vec3f=vec3f(0); var<private> dArt:vec3f=vec3f(0); var<private> dSky:vec3f=vec3f(0); var<private> dSteps:vec4f=vec4f(1e30,0,0,0);`;
  s=once(s,'struct TraceResult',globals+'\nstruct TraceResult');
  const start=s.indexOf('fn traceKerrSky'),end=s.indexOf('fn orbitDeriv',start);
  let k=s.slice(start,end);
  const limb='  if (cinemaLook() > 0.5 && !captured) {';
  k=once(k,limb,`  dDisk=col; dTransfer=vec4f(Tr,rMin,f32(nHit),nextH);\n`+limb);
  k=once(k,'if (error > 1.0) { continue; }','if (error > 1.0) { dCost.x+=1.0; continue; }');
  const disk='    if (emission) {';
  k=once(k,disk,`    dCost.z=Tr;\n`+disk);
  const jets='    if (emission && cinemaLook()';
  k=once(k,jets,`    if(Tr<dCost.z){ dCost.y+=1.0; }\n`+jets);
  const bg='  if (escaped && Tr > 0.008) {';
  k=once(k,bg,`  dArt=col-dDisk;\n`+bg);
  const ret=`return TraceResult(col,x,p,vec4f(status,attempts,accepted,H));`;
  k=once(k,ret,'dSky=col-dDisk-dArt; '+ret);
  const err=['    let error = st.error/tolerance;','    let error = st.error/select(8.0*tolerance, tolerance, strict);'].find(line=>k.includes(line));
  k=once(k,err,err+'\n    dSteps=vec4f(min(dSteps.x,h),max(dSteps.y,h),error,h);');
  if(variant.budget!==undefined){
    assert(Number.isInteger(variant.budget)&&variant.budget>=0&&variant.budget<=8192);
    k=once(k,'let stepBudget = min(640.0,max(96.0,steps*2.0));',`let stepBudget = ${variant.budget}.0;`);
    k=once(k,'i < 640',`i < ${Math.max(1,variant.budget)}`);
  }
  if(variant.fullPlunge){
    const stop=['let canStopInsideDisk = emission && !probeOn() && jets < 0.5;',
      'let canStopInsideDisk = emission && clearInside && jets < 0.5;'].find(line=>k.includes(line));
    // Never true, but unknown to the compiler: without the test it contracts
    // the arithmetic of the loop another way, and the last bits differ.
    k=once(k,stop,'let canStopInsideDisk = u.res_time_steps.x < 0.0;');
  }
  if(variant.noRace){
    k=once(k,'fract(0.03125*accepted) == 0.0)','false)');
  }
  if(variant.precision){assert(variant.precision>0&&variant.precision<=16);const now=k.includes('0.00003*pow');k=once(k,now?'0.00003*pow':'0.0000002*pow',`${((now?3e-5:2e-7)/variant.precision).toFixed(12)}*pow`);}
  if(variant.invalid){
    k=once(k,'if (h < 1e-7)','if (true)');
  }
  s=s.slice(0,start)+k+s.slice(end);
  // Separate disk and sky also on the spherical paths, which only draw
  // Physique: older revisions had an artistic ring there. The
  // direct radial special case has no transfer integration: dTransfer stays -1.
  const tableStart=s.indexOf('fn tableSchwarzschildSky');
  const schStart=s.indexOf('fn traceSchwarzschildSky',tableStart);
  let table=s.slice(tableStart,schStart),sch=s.slice(schStart);
  const ringTable='  if (cinemaLook() > 0.5 && emission && rMin';
  const cap='  if (captured)',endTable=table.includes(ringTable)?ringTable:cap;
  table=once(table,endTable,`  dDisk=col; dTransfer=vec4f(T,rMin,-1,0);\n`+endTable);
  table=once(table,cap,'  dArt=col-dDisk;\n'+cap);
  const finalTable=`return TraceResult(col, point, p, vec4f(2.0, 0.0, 0.0, 0.0));`;
  table=once(table,finalTable,'dSky=col-dDisk-dArt; '+finalTable);
  sch=once(sch,'if (error>1.0) { continue; }','if (error>1.0) { dCost.x+=1.0; continue; }');
  const ringSch='  if (cinemaLook() > 0.5 && emission && status>';
  const bgSch='  if (status==2.0 && Tr>0.008)',endSch=sch.includes(ringSch)?ringSch:bgSch;
  sch=once(sch,endSch,`  dDisk=col; dTransfer=vec4f(Tr,rMin,-1,nextH);\n`+endSch);
  sch=once(sch,bgSch,'  dArt=col-dDisk;\n'+bgSch);
  const finalSch=`return TraceResult(col,point,p,vec4f(status,attempts,accepted,drift));`;
  sch=once(sch,finalSch,'dSky=col-dDisk-dArt; '+finalSch);
  s=s.slice(0,tableStart)+table+sch;
  if(variant.delays){
    s='var<private> layerTimes: vec3f;\n'+s;
    const record='if(layerTimes.z<2.0){layerTimes[u32(layerTimes.z)]=hitDelay; layerTimes.z+=1.0;}';
    const tableHit='  let d = diskAt(pHit, E, Lz, time-hitDelay, doppler);';
    s=once(s,tableHit,'  '+record+'\n'+tableHit);
    // The integrated ray goes through the slab of hitPlane in several steps:
    // one of them crosses the plane.
    const plane='  let d = diskAt(p, E, Lz, time-hitDelay, doppler);';
    if(s.split(plane).length===2)s=s.replace(plane,'  if(y0*y1<0.0){'+record+'}\n'+plane);
    // Kerr Cinema samples the slab at density centres, which a step ending
    // just past the plane splits: record the delay where the step crosses.
    const kerrStep='  let bend = b - a - h*da;\n';
    s=once(s,kerrStep,kerrStep+'  if(a.y*b.y<0.0){let sc=stepCrossing(a.y,h*da.y,bend.y,0.0,1.0,a.y/(a.y-b.y)); var hp=a+sc*(h*da)+(sc*sc)*bend; hp.y=0.0;'+
      ' if(diskR(hp)>=diskIn() && diskR(hp)<=DISK_OUT){hitDelay=segmentStart+sc*segmentDuration; '+record+'}}\n');
  }
  return s;
}
module.exports={instrument};
