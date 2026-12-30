#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const P=require('./physics-reference');
const close=(a,b,tol,label)=>assert(Math.abs(a-b)<tol,label+': '+a+' vs '+b);
for(const spin of [0,0.6,0.998]){
  for(const x of [[0,0,17],[2,0.4,1],[0.01,4,0.01]]){
    const t=P.frame(x,spin/2);
    close(P.metricDot(t.observer,t.observer,t.g),-1,1e-11,'observer proper time');
    t.basis.forEach((b,i)=>{
      close(P.metricDot(b,t.observer,t.g),0,1e-11,'spacetime orthogonality');
      t.basis.forEach((c,j)=>close(P.metricDot(b,c,t.g),i===j?1:0,1e-11,'orthonormal frame'));
    });
    for(const n of [[1,0,0],[0,0,-1],P.norm([1,2,3])]){
      for(const beta of [[0,0,0],[0.1,0.2,0.3]]){
        const ray=P.launch(x,n,spin/2,beta);
        close(P.hamiltonian(x,ray.p,ray.pt,spin/2),0,1e-11,'initial photon null constraint');
        const observer=P.mul(P.add(t.observer,t.basis.reduce((sum,b,i)=>P.add(sum,b,beta[i]),[0,0,0,0])),1/Math.sqrt(1-P.dot(beta,beta)));
        close(P.metricDot(ray.v,observer,t.g),1,1e-11,'unit observed photon energy');
      }
    }
  }
}
// Static Schwarzschild observer: b = r sin(alpha)/sqrt(1-1/r).
// This checks the Kerr-Schild launch against an independent analytic formula.
for(const r of [2,4,17]){
  const alpha=Math.asin(1.5*Math.sqrt(3)*Math.sqrt(1-1/r)/r);
  const ray=P.launch([0,0,r],[Math.sin(alpha),0,-Math.cos(alpha)],0);
  close(Math.abs(ray.Lz/ray.pt),1.5*Math.sqrt(3),1e-10,'Schwarzschild critical impact parameter');
}
// Actual integration, compared to conserved Killing invariants (not renormalized).
for(const a of [0,0.3,0.499]){
  let ray=P.launch([0,1,8],P.norm([0.4,-0.08,-1]),a);
  const initialL=ray.Lz;
  for(let i=0;i<600;i++) ray=P.step(ray,a,0.01);
  close(P.hamiltonian(ray.x,ray.p,ray.pt,a),0,1e-7,'integrated null constraint');
  close(-P.cross(ray.x,ray.p)[1],initialL,1e-7,'conserved angular momentum');
}
console.log('ok    observer tetrads, null photons, moving observer energy, Schwarzschild shadow, conserved Kerr invariants');

// The a=0 limit must reduce to the spherical Kerr-Schild geometry exactly.
for(const x of [[0,0,17],[2,0.4,1],[0.01,4,0.01]]){
  const g=P.geometry(x,0), r=Math.hypot(...x);
  close(g.r,r,1e-12,'Kerr a=0 radius');
  close(g.f,1/r,1e-12,'Kerr a=0 scalar');
  g.k.forEach((v,i)=>close(v,x[i]/r,1e-12,'Kerr a=0 principal direction'));
}

// Halving the reference step must leave a converged trajectory. This is the
// independent numerical oracle used by the optional GPU comparison harness.
for(const a of [0,0.3,0.499]){
  const seed=P.launch([0,1,8],P.norm([0.4,-0.08,-1]),a);
  const integrate=(h,n)=>{
    let ray=seed;
    for(let i=0;i<n;i++) ray=P.step(ray,a,h);
    return ray;
  };
  const coarse=integrate(0.02,300), fine=integrate(0.01,600);
  coarse.x.forEach((v,i)=>assert(Math.abs(v-fine.x[i])<1e-6,'reference position convergence'));
  coarse.p.forEach((v,i)=>assert(Math.abs(v-fine.p[i])<1e-6,'reference momentum convergence'));
}
console.log('ok    Kerr a=0 spherical limit and reference step convergence');
// Radial-potential capture must match the critical Schwarzschild shadow and
// must not crawl a high-spin plunge until the null constraint is lost.
for(const impact of [2.2,2.5,2.58,2.597,2.599,2.62,2.7,3,4,7]){
  const alpha=Math.asin(impact*Math.sqrt(1-1/17)/17);
  const ray=P.launch([0,0,17],[Math.sin(alpha),0,-Math.cos(alpha)],0);
  const expect=impact<1.5*Math.sqrt(3);
  if(impact<=2.58) assert.equal(P.doomed(ray,0),true,'Schwarzschild doomed b='+impact);
  if(impact>=2.62) assert.equal(P.doomed(ray,0),false,'Schwarzschild not doomed b='+impact);
  assert.equal(P.trace(ray,0).status,expect?1:2,'Schwarzschild trace b='+impact);
}
const circular=P.launch([0,0,1.5],[1,0,0],0);
assert.equal(P.doomed(circular,0),false,'circular photon is not doomed');
const highSpin=P.launch([0,1,8],P.norm([0.4,-0.08,-1]),0.499);
assert.equal(P.doomed(highSpin,0.499),true,'Kerr a*=0.998 case-12 is captured');
const captured=P.trace(highSpin,0.499);
assert.equal(captured.status,1,'Kerr a*=0.998 trace captures without a horizon crawl');
close(P.hamiltonian(captured.x,captured.p,captured.pt,0.499),0,1e-11,'captured Kerr reference keeps the null constraint');
console.log('ok    radial-potential capture and high-spin classification');
// Carter Q: equatorial vanishing, Schwarzschild identity, and conservation.
for(const a of [0,0.3,0.499]){
  const eq=P.launch([0,0,8],P.norm([0.4,0,-1]),a);
  close(P.carterQ(eq,a),0,2e-4,'equatorial Carter Q a='+a);
}
{
  const ray=P.launch([0,1,8],P.norm([0.4,-0.08,-1]),0);
  const L2=P.carterQ(ray,0)+ray.Lz*ray.Lz;
  const spatial=P.cross(ray.x,ray.p);
  close(L2,P.dot(spatial,spatial),2e-4,'Schwarzschild Q+Lz² = |x×p|²');
}
for(const a of [0,0.3,0.499]){
  let ray=P.launch([0,1,8],P.norm([0.4,-0.08,-1]),a);
  const Q0=P.carterQ(ray,a);
  for(let i=0;i<400;i++) ray=P.step(ray,a,0.01);
  const Q1=P.carterQ(ray,a);
  assert(Math.abs(Q1-Q0)/Math.max(1,Math.abs(Q0))<5e-3,'Carter Q drift a='+a+': '+Q0+' -> '+Q1);
  close(P.hamiltonian(ray.x,ray.p,ray.pt,a),0,1e-7,'null constraint while checking Carter a='+a);
}
console.log('ok    Carter Q equatorial, Schwarzschild identity, conservation');
// Escapes near the critical curve: halving the reference step keeps the sky direction.
for(const impact of [2.599,2.62,2.7,4]){
  const alpha=Math.asin(impact*Math.sqrt(1-1/17)/17);
  const seed=P.launch([0,0,17],[Math.sin(alpha),0,-Math.cos(alpha)],0);
  const coarse=P.trace(seed,0,1), fine=P.trace(seed,0,2);
  assert.equal(coarse.status,2,'escape b='+impact);
  assert.equal(fine.status,2,'fine escape b='+impact);
  const n=s=>P.norm(P.derivative(s,0).x);
  const angle=Math.acos(Math.min(1,P.dot(n(coarse),n(fine))));
  assert(angle<5e-4,'escape direction refinement b='+impact+': '+angle);
}
console.log('ok    near-critical Schwarzschild escape convergence');
function skyDir(s,a){ return P.norm(P.derivative(s,a).x); }
function sphericalEscape(pos,n){
  const ray=P.launch(pos,n,0), d=P.derivative(ray,0);
  const L=Math.hypot(...P.cross(ray.x,d.x));
  if(L<2e-5) return {status:P.dot(ray.x,d.x)<0?1:2,dir:P.norm(d.x)};
  const er=P.norm(ray.x), ep=P.norm(P.cross(P.cross(ray.x,d.x),ray.x));
  let u=1/P.geometry(ray.x,0).r, w=-P.dot(d.x,er)/L, phi=0;
  const h=2e-4;
  for(let i=0;i<400000;i++){
    if(u>=1/1.008) return {status:1};
    if(u<=1/80 && w<0) break;
    const deriv=(uu,ww)=>[ww,1.5*uu*uu-uu];
    const k1=deriv(u,w), k2=deriv(u+0.5*h*k1[0],w+0.5*h*k1[1]);
    const k3=deriv(u+0.5*h*k2[0],w+0.5*h*k2[1]), k4=deriv(u+h*k3[0],w+h*k3[1]);
    u+=h/6*(k1[0]+2*k2[0]+2*k3[0]+k4[0]);
    w+=h/6*(k1[1]+2*k2[1]+2*k3[1]+k4[1]);
    phi+=h;
  }
  const c=Math.cos(phi), s=Math.sin(phi);
  const rhat=[er[0]*c+ep[0]*s,er[1]*c+ep[1]*s,er[2]*c+ep[2]*s];
  const phat=[-er[0]*s+ep[0]*c,-er[1]*s+ep[1]*c,-er[2]*s+ep[2]*c];
  return {status:2,dir:P.norm([-w*rhat[0]+u*phat[0],-w*rhat[1]+u*phat[1],-w*rhat[2]+u*phat[2]])};
}
let maxSpherical=0;
for(const impact of [2.599,2.62,2.7,3,4,7]){
  const alpha=Math.asin(impact*Math.sqrt(1-1/17)/17);
  const n=[Math.sin(alpha),0,-Math.cos(alpha)];
  const kerr0=P.trace(P.launch([0,0,17],n,0),0);
  const sph=sphericalEscape([0,0,17],n);
  assert.equal(kerr0.status,2);
  assert.equal(sph.status,2);
  const ang=Math.acos(Math.min(1,P.dot(skyDir(kerr0,0),sph.dir)));
  maxSpherical=Math.max(maxSpherical,ang);
  assert(ang<0.003,'Kerr a=0 vs spherical ODE b='+impact+': '+ang);
}
const pxPerRad=270*2.35;
assert(maxSpherical*pxPerRad<2,'independent Sch sky '+maxSpherical+' rad = '+(maxSpherical*pxPerRad)+' px at 540p f=2.35');
console.log('ok    Kerr a=0 vs spherical orbit ODE, max '+maxSpherical.toExponential(2)+' rad ('+(maxSpherical*pxPerRad).toFixed(3)+' px @ 540p)');

const kerrGrid=[
  {name:'prograde far',spin:0.6,x:[0,0,17],n:[0.35,0,-1],beta:[0,0,0]},
  {name:'retrograde far',spin:0.6,x:[0,0,17],n:[-0.35,0,-1],beta:[0,0,0]},
  {name:'prograde high-spin',spin:0.998,x:[0,0,17],n:[0.22,0,-1],beta:[0,0,0]},
  {name:'retrograde high-spin',spin:0.998,x:[0,0,17],n:[-0.22,0,-1],beta:[0,0,0]},
  {name:'inclined moving',spin:0.6,x:[0,1,8],n:[0.4,-0.08,-1],beta:[0.1,0.2,0.3]},
  {name:'case-12 capture',spin:0.998,x:[0,1,8],n:[0.4,-0.08,-1],beta:[0,0,0]},
  {name:'near-horizon out',spin:0.998,x:[0,0.05,1.2],n:[0.1,0.05,1],beta:[0,0,0]},
  {name:'polar observer',spin:0.6,x:[0,12,0.05],n:[0.4,-0.5,0.2],beta:[0,0,0]},
  {name:'near observer',spin:0.6,x:[0,0.2,2],n:[0.3,0.1,1],beta:[0,0,0]},
  {name:'quasi-polar far',spin:0.998,x:[0,12,0.05],n:[0.8,-0.1,0.2],beta:[0,0,0]}
];
let maxKerrAng=0;
for(const c of kerrGrid){
  const a=c.spin/2, n=P.norm(c.n), seed=P.launch(c.x,n,a,c.beta);
  const coarse=P.trace(seed,a,1), fine=P.trace(seed,a,2);
  assert.equal(coarse.status,fine.status,c.name+' status coarse='+coarse.status+' fine='+fine.status);
  assert.notEqual(coarse.status,0,c.name+' must resolve');
  if(c.name==='case-12 capture') assert.equal(coarse.status,1,c.name);
  if(coarse.status===2){
    const ang=Math.acos(Math.min(1,P.dot(skyDir(coarse,a),skyDir(fine,a))));
    maxKerrAng=Math.max(maxKerrAng,ang);
    assert(ang<5e-4,c.name+' Kerr trace refinement: '+ang);
    close(P.hamiltonian(coarse.x,coarse.p,coarse.pt,a),0,1e-8,c.name+' null constraint');
  }
}
console.log('ok    Kerr full-trace refinement (prograde/retrograde, polar, near-horizon), max '+maxKerrAng.toExponential(2)+' rad');
// The actual timelike camera must project to the same observer frame as photons.
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const cameraCode=html.slice(html.indexOf('const GEO_M'),html.indexOf('/* ---------------- shared frame state'));
const settings={metric:'kerr',spin:0};
const camera=vm.runInNewContext(cameraCode+'; ({geo,geoInitFromPos,geoWorldPos,geoBetaAndUt,kerrObserverBeta})',{settings});
for(const spin of [0,0.6,0.998]){
  settings.spin=spin;camera.geoInitFromPos([6,0,0]);
  const pos=camera.geoWorldPos(),actual=Array.from(camera.geoBetaAndUt(pos).beta);
  assert(actual.every(Number.isFinite));
  assert(P.dot(actual,actual)<1,'timelike orbital velocity');
  if(spin===0)close(actual[2],1/Math.sqrt(2*(6-1)),1e-10,'Schwarzschild circular observer speed');
  for(const beta of [[0,0,0],[0.2,0.1,0.4]]){
    const t=P.frame(pos,spin/2),v=P.mul(P.add(t.observer,t.basis.reduce((sum,b,i)=>P.add(sum,b,beta[i]),[0,0,0,0])),1/Math.sqrt(1-P.dot(beta,beta)));
    const got=camera.kerrObserverBeta(pos,v,spin/2);
    got.forEach((x,i)=>close(x,beta[i],1e-10,'actual camera observer projection'));
  }
}
console.log('ok    application geodesic camera and physical observer velocity');
// The giant waves the camera and the ship ride: sea.rs holds the same numbers.
const seaCode='const PLANET_DIST_MIN = 1.0024;'+html.slice(html.indexOf('const WAVE_GAP = 2'),html.indexOf('let seaRide'));
const sea=vm.runInNewContext(seaCode+'; ({seaView,seaSwell,seaPlace,seaFloor,iceLand,iceFly,sandFloor,sandFly,seaTour,iceTour,sandTour,tourAt})');
for(const [t,yaw,pitch,s,high,low] of [
  [0.0, 1.807576, -0.09, 0.011673, 0.0086085, 0.0099853],
  [37.0, 1.765255, -0.09, 0.008737, 0.0086085, 0.0099858],
  [150.0, 1.623321, -0.09, 0.012561, 0.0083992, 0.0094678],
  [400.0, 1.628537, -0.18, 0.010161, 0.0079255, 0.0091936],
]){
  const view=sea.seaView(t),q=sea.seaPlace(view.yaw+0.02,view.pitch),w=sea.seaSwell(q,t);
  close(view.yaw,yaw,2e-6,'yaw of the sea view');close(view.pitch,pitch,1e-9,'pitch of the sea view');
  close(w.s,s,2e-6,'distance of the crest');close(w.high,high,2e-7,'height of the crest');
  close(sea.seaFloor(q,t),low,2e-7,'altitude over the wave');
}
console.log('ok    giant waves as gargantua-core knows them');
// The land and the frozen clouds of the ice planet: ice.rs holds the same numbers.
for(const [yaw,pitch,want,land,high] of [
  [1.568, -0.072, 0.0178, 0.00111017, 0.01780000],
  [1.66, 0.1, 0.005, 0.00429707, 0.00500000],
  [1.66, 0.1, 0.0178, 0.00429707, 0.02439634],
  [1.72, -0.21, 0.012, 0.00205751, 0.01200000],
  [1.6, 0.25, 0.001, 0.00087411, 0.00157411],
  [-0.4, 0.6, 0.02, 0.00042525, 0.02490025],
]){
  const q=sea.seaPlace(yaw,pitch);
  close(sea.iceLand(q),land,2e-8,'height of the ice');close(sea.iceFly(q,want),high,2e-8,'altitude over the ice');
}
console.log('ok    ice planet as gargantua-core knows it');
// The land of the desert: sand.rs holds the same numbers.
for(const [yaw,pitch,low] of [
  [1.62, 0.55, 0.00375],
  [1.9, 0.1, 0.00316463],
  [2.0, 0.3, 0.00370703],
  [-0.4, 0.6, 0.00375],
  [0.3, 1.3, 0.00271908],
  [2.05, 0.22, 0.00330977],
  [-1.0, 0.3, 0.00518777],
]) close(sea.sandFloor(sea.seaPlace(yaw,pitch)),low,2e-8,'altitude over the sand');
console.log('ok    desert planet as gargantua-core knows it');
// The guided flight over each: tour.rs holds the same places.
for(const [tour,samples] of [
  [sea.seaTour(37,1),[
    [4.0, -1.636784, 0.223992, 2.849995],
    [21.0, 0.883053, 0.247383, 1.166882],
    [37.5, 1.768190, -0.083621, 1.016395],
    [50.0, 1.712179, -0.120000, 1.003250],
    [66.0, 1.528498, -0.072918, 1.049091],
  ]],
  [sea.iceTour({yaw:1.568,pitch:-0.072,dist:1.0178}),[
    [4.0, -1.636784, 0.230892, 2.849995],
    [21.0, 0.896786, 0.229098, 1.165634],
    [37.5, 1.685602, 0.019248, 1.018136],
    [50.0, 1.596112, -0.056464, 1.009112],
    [66.0, 1.547934, -0.077830, 1.037657],
  ]],
  [sea.sandTour({yaw:1.62,pitch:0.55,dist:1.0075},{yaw:1.52,pitch:-0.20,dist:1.009}),[
    [4.0, -1.636784, 0.223992, 2.849995],
    [21.0, 0.954282, 0.433226, 1.166882],
    [37.5, 1.701435, 0.573553, 1.011430],
    [50.0, 1.594666, 0.263556, 1.016920],
    [66.0, 1.488182, -0.190000, 1.021213],
  ]],
])for(const [t,yaw,pitch,dist] of samples){
  const at=sea.tourAt(tour,t,37+t);
  close(at.yaw,yaw,3e-6,'yaw of the guided flight');close(at.pitch,pitch,3e-6,'pitch of the guided flight');close(at.dist,dist,3e-6,'distance of the guided flight');
}
console.log('ok    guided flights as gargantua-core knows them');
// The film of the fall: fall.rs holds the same frames.
const cut=(from,to)=>{const i=html.indexOf(from);assert(i>0,from);return html.slice(i,html.indexOf(to,i));};
// The camera among the Pillars of Creation: nebula.rs holds the same tables and flight.
const nebula=vm.runInNewContext([
  html.slice(html.indexOf('const NEBULA_EXPO'),html.indexOf('const nebulaCam')),
  html.slice(html.indexOf('function posFromOrbit'),html.indexOf('function setCamFromPos')).replace('y = yaw, p = pitch, distance = dist','y, p, distance'),
  html.slice(html.indexOf('// How far a point is from the matter of the pillars'),html.indexOf('// The views of the menu (SHOTS); of the flight')),
  "const vNorm=v=>{const l=Math.hypot(...v)||1;return v.map(x=>x/l);},vDot=(v,w)=>v[0]*w[0]+v[1]*w[1]+v[2]*w[2];",
  '({nebulaFlight,nebulaEye,nebulaMatter,NEBULA_FLIGHT,NEBULA_PILLARS,NEBULA_CLEAR,NEBULA_AIM,NEBULA_VIEW})'
].join('\n'));
const nebulaRs=fs.readFileSync(path.join(__dirname,'../crates/gargantua-core/src/nebula.rs'),'utf8');
const tableRs=name=>nebulaRs.match(new RegExp('const '+name+': [^=]*= ([^;]*);'))[1].replace(/LENGTH/g,'55').match(/-?[\d.]+/g).map(Number);
assert.deepEqual(Array.from(nebula.NEBULA_FLIGHT.flat()),tableRs('FLIGHT'),'keys of the flight');
assert.deepEqual(Array.from(nebula.NEBULA_PILLARS.flat(2)),tableRs('PILLARS'),'matter of the pillars');
assert.deepEqual(Array.from(nebula.NEBULA_AIM.flat()),tableRs('AIM'),'how far the point goes');
const {aim,yaw:homeYaw,pitch:homePitch,dist:homeDist,field}=nebula.NEBULA_VIEW;
assert.deepEqual([...aim,homeYaw,homePitch,homeDist,field],tableRs('HOME'),'where the place opens');
const flown=tableRs('SAMPLES');
for(let i=0;i<flown.length;i+=6){
  const [t,x,y,z,yaw,pitch]=flown.slice(i),view=nebula.nebulaFlight(t),eye=nebula.nebulaEye(view);
  [x,y,z].forEach((want,j)=>close(eye[j],want,2e-6,'eye of the flight at '+t));
  close(view.yaw,yaw,2e-6,'yaw of the flight at '+t);close(view.pitch,pitch,2e-6,'pitch of the flight at '+t);
}
// An eye asked into a pillar comes out of it.
const pushed=nebula.nebulaEye({aim:[0,0,0],yaw:0,pitch:0,dist:0.16,field:1});
assert(nebula.nebulaMatter(pushed)[0]>nebula.NEBULA_CLEAR-0.01,'the eye stays out of the pillars');
console.log('ok    flight among the Pillars of Creation as gargantua-core knows it');
const fallFilm=vm.runInNewContext([
  cameraCode,cut('const FALL_PERIOD','// How far that film'),cut('const filmEase','function stepFlybyCamera'),
  cut('function lookMatrixToward','// The same with the image'),cut('function posFromOrbit','function setCamFromPos'),
  cut('const vNorm','\n'),cut('const vCross','\n'),cut('const vDot','\n'),'fallFilm'
].join('\n'),{settings,yaw:0,pitch:0,dist:0});
for(const [spin,t,want] of [
  [0.6, 1.7, [0.410834, 0.091642, 16.897111, -0.396463, -0.091701, -0.913460, 0.000000, 0.000000, 0.000000, 1.000000]],
  [0.6, 23.4, [2.005050, 0.081007, 2.758875, -0.864978, 0.052194, -0.499088, -0.003915, 0.000003, 0.124879, 1.000000]],
  [0.6, 34.0, [4.214400, 0.080208, 1.246603, -0.398414, 0.085039, 0.913255, -0.312214, -0.009342, 0.686623, 2.600000]],
  [0.95, 38.9, [5.841019, 0.075805, 0.833192, 0.948355, -0.010954, -0.317020, -0.644675, -0.005467, 0.509394, 1.742012]],
  [0.0, 71.0, [3.400000, 0.080000, 1.650000, -0.888012, 0.064991, 0.455205, -0.260950, -0.013131, 0.699179, 2.398080]],
]){
  settings.spin=spin;
  const f=fallFilm({yaw:0.4,pitch:0.1,dist:17.5},t);
  [f.yaw,f.pitch,f.dist,-f.rot[6],-f.rot[7],-f.rot[8],...f.beta,f.light].forEach((x,j)=>close(x,want[j],2e-6,'frame '+t+' of the fall, '+j));
}
console.log('ok    film of the fall as gargantua-core knows it');
