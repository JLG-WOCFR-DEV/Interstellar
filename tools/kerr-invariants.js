'use strict';
const P=require('./physics-reference');
// Diagnostic reconstruction in f64. Differentiate the implicit BL radius
// r^4 - (|x|^2-a^2)r^2 - a^2 y^2 = 0 instead of finite-differencing theta.
// Near the polar coordinate singularity, report unavailable rather than clamp Q.
function carter(s,a){
  const {r,k,f}=P.geometry(s.x,a),v=P.add(s.p,k,-f*(-s.pt+P.dot(k,s.p)));
  const cos=s.x[1]/r,sin2=1-cos*cos;
  if(sin2<1e-10)return null;
  const dr=(r*r*P.dot(s.x,v)+a*a*s.x[1]*v[1])/(r*(2*r*r-P.dot(s.x,s.x)+a*a));
  const dc=(v[1]*r-s.x[1]*dr)/(r*r),sigma=r*r+a*a*cos*cos,Lz=-P.cross(s.x,s.p)[1];
  return sigma*sigma*dc*dc/sin2+cos*cos*(-a*a*s.pt*s.pt+Lz*Lz/sin2);
}
function diagnostics(s,seed,a){
  const q=carter(s,a),initial=carter(seed,a);
  return {carterFromState:q,carterFromSeed:initial,carterRelativeDrift:q===null||initial===null?null:Math.abs(q-initial)/Math.max(1,Math.abs(initial)),
    angularMomentumRelativeDrift:Math.abs(-P.cross(s.x,s.p)[1]-seed.Lz)/Math.max(1,Math.abs(seed.Lz))};
}
module.exports={carter,diagnostics};
