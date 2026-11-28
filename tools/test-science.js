#!/usr/bin/env node
'use strict';
// Scenes, retrograde spin and the CPU ray probe of index.html, checked against
// the independent reference in physics-reference.js.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const P=require('./physics-reference');
const close=(a,b,tol,label)=>assert(Math.abs(a-b)<tol,label+': '+a+' vs '+b);
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const slice=(from,to)=>{const i=html.indexOf(from),j=html.indexOf(to,i);assert(i>=0&&j>i,'anchor '+from);return html.slice(i,j);};
const code=slice('const GEO_M','/* ---------------- shared frame state')+
  slice('/* Ray probe','let probeOn');
const settings={metric:'kerr',spin:0};
const app=vm.runInNewContext(code+'; ({kerrIscoRjs,kerrHorizonRjs,probeLaunch,probeFlow,traceProbe,probeDiskG})',{settings});

// Bardeen ISCO: 6M, 1M and 9M limits; retrograde spin grows the inner edge.
close(app.kerrIscoRjs(0),3,1e-12,'Schwarzschild ISCO');
assert(app.kerrIscoRjs(0.998)<0.75,'prograde ISCO near 1M');
close(app.kerrIscoRjs(-0.998),4.5,0.005,'retrograde ISCO near 9M');
for(const s of [0.2,0.6,0.9]) assert(app.kerrIscoRjs(-s)>3&&app.kerrIscoRjs(s)<3,'ISCO ordering at '+s);
close(app.kerrHorizonRjs(-0.6),app.kerrHorizonRjs(0.6),1e-15,'horizon is even in spin');

// The probe launch is the shader's tetrad: compare with the reference frame.
for(const a of [0,0.3,-0.3,0.499]){
  for(const x of [[0,0,17],[3,0.7,-2]]){
    for(const n of [[0,0,-1],P.norm([0.3,-0.2,-1])]){
      for(const beta of [[0,0,0],[0.1,-0.2,0.3]]){
        const ref=P.launch(x,n,a,beta),got=app.probeLaunch(n,x,beta,a);
        close(got.pt,ref.pt,1e-10,'probe energy');
        got.p.forEach((v,i)=>close(v,ref.p[i],1e-10,'probe momentum'));
        const flow=app.probeFlow(x,got.p,got.pt,a),d=P.derivative({x,p:ref.p,pt:ref.pt},a);
        flow.dx.forEach((v,i)=>close(v,d.x[i],1e-9,'probe velocity'));
        flow.dp.forEach((v,i)=>close(v,d.p[i],1e-9,'probe force'));
      }
    }
  }
}

// Schwarzschild shadow edge from a static observer: b_c = 3*sqrt(3)/2 Rs.
for(const [k,want] of [[0.985,'capturé'],[1.015,'échappé']]){
  const r=20,b=k*1.5*Math.sqrt(3),alpha=Math.asin(b*Math.sqrt(1-1/r)/r);
  const res=app.traceProbe([0,0,r],[Math.sin(alpha),0,-Math.cos(alpha)],[0,0,0],0);
  assert.equal(res.status,want,'shadow edge at b/bc='+k);
  close(Math.abs(res.Lz/res.E),b,1e-9,'impact parameter');
  if(want==='échappé'){
    // Periapsis: 1/b^2 = (1 - 1/r)/r^2 on the outer branch r > 1.5.
    let lo=1.5,hi=4;
    for(let i=0;i<80;i++){const m=(lo+hi)/2;if((1-1/m)/(m*m)>1/(b*b))lo=m;else hi=m;}
    close(res.rMin,lo,2e-3,'periapsis');
  }
}
// Kerr: frame dragging lets prograde photons get closer than retrograde ones.
{
  const a=0.45,r=25,b=2.6,alpha=Math.asin(b/r);
  const pro=app.traceProbe([0,0,r],[-Math.sin(alpha),0,-Math.cos(alpha)],[0,0,0],a);
  const retro=app.traceProbe([0,0,r],[Math.sin(alpha),0,-Math.cos(alpha)],[0,0,0],a);
  assert.equal(pro.status,'échappé');assert.equal(retro.status,'capturé');
  assert(Math.sign(pro.Lz)!==Math.sign(retro.Lz),'opposite angular momenta');
}
// A ray through the disk records its image order and a finite redshift.
{
  const res=app.traceProbe([0,3,16],P.norm([0,-3,-10]),[0,0,0],0.3);
  assert(res.hits.length>=1&&res.hits[0].n===0,'primary disk image');
  assert(res.hits[0].g>0.3&&res.hits[0].g<1.6,'disk redshift '+res.hits[0].g);
  const ref=P.launch([0,3,16],P.norm([0,-3,-10]),0.3);
  close(res.E,ref.pt,1e-10,'conserved energy');
}
// Keplerian g reduces to sqrt(1-1.5/R) for a face-on Schwarzschild ray (Lz=0).
close(app.probeDiskG(6,1,0,0),Math.sqrt(1-1.5/6),1e-12,'transverse gravitational redshift');

// Scenes only use known settings with valid values.
const sceneCode=slice('const SCENES','let sceneTween');
const SCENES=vm.runInNewContext(sceneCode+'; SCENES');
for(const [name,s] of Object.entries(SCENES)){
  assert(['kerr','schwarzschild'].includes(s.settings.metric),name);
  assert(['image','g','order'].includes(s.settings.view),name);
  assert(s.pose.pitch<=1.35&&s.pose.pitch>=-1.35&&s.pose.dist>=2.55&&s.pose.dist<=40,name+' pose');
}
// The Einstein-ring pose puts the Galactic Centre (RA 266.405°, Dec -28.936°) behind the hole.
{
  const {yaw,pitch}=SCENES.einstein.pose,ra=266.405*Math.PI/180,dec=-28.936*Math.PI/180;
  const gc=[Math.cos(dec)*Math.cos(ra),Math.sin(dec),Math.cos(dec)*Math.sin(ra)];
  const cam=[Math.cos(pitch)*Math.sin(yaw),Math.sin(pitch),Math.cos(pitch)*Math.cos(yaw)];
  close(P.dot(gc,cam),-1,1e-4,'galactic centre alignment');
}
// Galactic coordinates (Milky Way placement): Galactic Centre and Deneb.
{
  const G=vm.runInNewContext(slice('function galLB(','function milkyWayRgb(')+'; galLB');
  const deg=v=>((v*180/Math.PI)%360+360)%360;
  const [l0,b0]=G(266.405,-28.936);close(Math.min(deg(l0),360-deg(l0)),0,0.05,'GC l');close(b0*180/Math.PI,0,0.05,'GC b');
  const [l1,b1]=G(310.358,45.280);close(deg(l1),84.28,0.05,'Deneb l');close(b1*180/Math.PI,1.99,0.05,'Deneb b');
}
console.log('ok    galactic coordinates, retrograde ISCO, ray probe vs reference launch/flow, shadow edge, frame dragging, disk order, scenes');
