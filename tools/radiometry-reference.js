'use strict';
// R0 development contract, not yet the production Physique shader.
// Dimensionless I_nu: nu*=k_B T*/h, I*=2h nu*^3/c^2. See docs/physics/RADIOMETRY.md.
const assert=require('node:assert/strict');
const D=require('./disk-profile');
const FLUX_REFERENCE=0.00091671575;
function nonnegative(x,name){assert(Number.isFinite(x)&&x>=0,name+' must be finite and nonnegative');}
function positive(x,name){assert(Number.isFinite(x)&&x>0,name+' must be finite and positive');}
function temperature(flux){nonnegative(flux,'flux');return (flux/FLUX_REFERENCE)**.25;}
function planck(frequency,theta){
  positive(frequency,'frequency');nonnegative(theta,'temperature');
  if(theta===0)return 0;
  const q=frequency/theta;
  if(q>700)return 0; // negligible Wien tail in the documented reference domain
  return frequency**3/Math.expm1(q);
}
function observedSpectrum(frequency,theta,g){
  positive(g,'frequency shift');
  // The temperature shift already includes the spectral intensity transform.
  return planck(frequency,g*theta);
}
// Covector of the past-directed photon; future-directed unit four-velocity.
// Arrays store xyz, time. The contraction is positive, without a minus sign.
function energy(photon,observer){
  const value=photon.pt*observer[3]+photon.p.reduce((sum,p,i)=>sum+p*observer[i],0);
  positive(value,'measured energy');return value;
}
function frequencyShift(photonAtObserver,observer,photonAtEmitter,emitter){
  return energy(photonAtObserver,observer)/energy(photonAtEmitter,emitter);
}
function circularEmitter(radius,spin){
  assert(Number.isFinite(spin)&&spin>=0&&spin<=.998,'spin outside prograde disk domain');
  assert(Number.isFinite(radius)&&radius>=D.iscoR(spin),'emitter must be at or outside ISCO');
  const a=spin*.5,sqrtM=Math.sqrt(.5),r32=radius**1.5;
  const omega=sqrtM/(r32+a*sqrtM);
  const ut=(r32+a*sqrtM)/Math.sqrt(radius**3-1.5*radius**2+2*a*sqrtM*r32);
  return {omega,ut};
}
function circularShift(E,Lz,orbit,observerEnergy=1){
  positive(observerEnergy,'observer energy');
  const emitterEnergy=orbit.ut*(E-orbit.omega*Lz);
  positive(emitterEnergy,'circular emitter energy');return observerEnergy/emitterEnergy;
}
function greyStep(transmission,intensity,tau,source){
  nonnegative(transmission,'transmission');assert(transmission<=1,'transmission exceeds one');
  nonnegative(intensity,'intensity');nonnegative(tau,'optical depth');nonnegative(source,'source');
  return {transmission:transmission*Math.exp(-tau),intensity:intensity+transmission*source*(-Math.expm1(-tau))};
}
module.exports={FLUX_REFERENCE,temperature,planck,observedSpectrum,energy,frequencyShift,circularEmitter,circularShift,greyStep};
