// The Pillars of Creation (docs/roadmap/NEBULEUSE.md), a scene of its own: the
// volume is carved and lit once (grind, seed, erode, sculpt, illuminate), then
// every picture walks through it (fsNebula) and lays the stars over (vsStar,
// fsStar). Positions in a cube from -1 to 1. A sculpted study, not measured data.
@group(0) @binding(0) var field: texture_storage_3d<rgba8unorm,write>;
@group(0) @binding(1) var density: texture_3d<f32>;
@group(0) @binding(2) var linearClamp: sampler;
@group(0) @binding(4) var grain: texture_3d<f32>;
@group(0) @binding(5) var linearRepeat: sampler;
@group(0) @binding(6) var eaten: texture_3d<f32>;
@group(0) @binding(7) var state: texture_storage_3d<rgba16float,write>;

// A cube of noise that repeats without a seam, baked once: smooth in x, folded
// like billows in y, cells in z, each over three octaves.
fn corner(c: vec3i, period: i32) -> vec3f {
  let w = vec3u(((c % period) + period) % period);
  var h = w*vec3u(1664525u) + vec3u(1013904223u + u32(period)*7919u);
  h.x += h.y*h.z; h.y += h.z*h.x; h.z += h.x*h.y;
  h ^= h >> vec3u(16u);
  h.x += h.y*h.z; h.y += h.z*h.x; h.z += h.x*h.y;
  return vec3f(h & vec3u(0xffffu))/65535.;
}
fn gradient(p: vec3f, period: i32) -> f32 {
  let a = vec3i(floor(p));
  let b = fract(p);
  let f = b*b*b*(b*(b*6.-15.)+10.);
  var sum = 0.;
  for (var i=0; i<8; i++) {
    let o = vec3i(i&1,(i>>1)&1,i>>2);
    let v = vec3f(o);
    let w = mix(1.-f,f,v);
    sum += w.x*w.y*w.z*dot(normalize(corner(a+o,period)-.5),b-v);
  }
  return sum;
}
fn cells(p: vec3f, period: i32) -> f32 {
  let a = vec3i(floor(p));
  let b = fract(p);
  var near = 1.;
  for (var i=0; i<27; i++) {
    let o = vec3i(i%3,(i/3)%3,i/9)-1;
    let d = vec3f(o)+corner(a+o,period)-b;
    near = min(near,dot(d,d));
  }
  return 1.-sqrt(near);
}
@compute @workgroup_size(4,4,4)
fn grind(@builtin(global_invocation_id) id: vec3u) {
  let p = (vec3f(id)+.5)/vec3f(textureDimensions(field));
  var n = vec3f(0.);
  var amp = .55;
  for (var i=0; i<3; i++) {
    let period = 4 << u32(i);
    let q = p*f32(period);
    let g = gradient(q,period);
    n += amp*vec3f(g, 1.-2.2*abs(g), cells(q,period));
    amp *= .5;
  }
  textureStore(field,id,vec4f(.5+.9*n.x, n.y, n.z, 1.));
}
fn grit(p: vec3f) -> vec3f { return textureSampleLevel(grain,linearRepeat,p,0.).xyz; }

const cluster = vec3f(.16,.76,-.044);
// The older light that carved the pillars stood farther off, along the same side.
const carver = vec3f(.30,2.1,-.10);

// Distance to a lean cone hanging from its head, thicker towards the bank.
fn pillar(p: vec3f, tip: vec3f, radius: f32, bend: vec2f) -> f32 {
  let h = clamp(tip.y-p.y, 0., 1.6);
  let axis = tip.xz + bend*h + .05*sin(vec2f(5.3,4.1)*h+tip.xz*9.);
  let wide = radius*(.72+.62*h);
  return length(vec3f(p.xz-axis, p.y-tip.y+h)) - wide;
}
// Centre and radius.
const knots = array<vec4f,16>(
  vec4f(-.44,.30,-.33,.050), vec4f(-.75,.17,-.40,.045), vec4f(-.40,.10,-.20,.060), vec4f(-.70,-.10,-.30,.055),
  vec4f(.085,.02,.13,.045), vec4f(-.16,-.06,.16,.050), vec4f(.16,-.24,.05,.060), vec4f(-.13,.10,.00,.030),
  vec4f(.30,-.22,.36,.045), vec4f(.53,-.24,.52,.040), vec4f(.24,-.30,.24,.050), vec4f(.62,-.34,.10,.030),
  vec4f(.70,-.12,-.15,.026), vec4f(.17,.12,-.52,.028), vec4f(-.28,-.02,.45,.026), vec4f(.77,-.30,.24,.036));
fn ball(p: vec3f, c: vec3f, r: f32) -> f32 { return length(p-c)-r; }
fn blend(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k-abs(a-b),0.)/k;
  return min(a,b)-h*h*k*.25;
}

// How well the gas holds against the light before any of it is eaten: dense
// seeds for the heads, clumps in between, thin gas around.
fn hold(p: vec3f) -> f32 {
  let wide = grit(p*.31+.17).xyz-.5;
  let mid = grit(p.zxy*.83+.41);
  let q = p+.16*vec3f(wide.x,.4*wide.y,wide.z)+.05*(mid-.5);
  var d = pillar(q,vec3f(-.60,.42,-.395),.165,vec2f(.24,.05));
  d = min(d,pillar(q,vec3f(-.045,.19,.095),.140,vec2f(.14,.02)));
  d = min(d,pillar(q,vec3f(.43,-.02,.46),.110,vec2f(-.02,-.16)));
  d = min(d,pillar(q,vec3f(-.33,.08,-.29),.100,vec2f(.05,.1)));
  let bank = q.y+.70+.16*sin(q.x*4.+1.)+.42*abs(q.z)+.20*abs(q.x);
  d = blend(d,bank,.22);
  // Heads: heavier knots at the tips, off their axes.
  d = blend(d,ball(q,vec3f(-.56,.46,-.38),.185),.08);
  d = blend(d,ball(q,vec3f(-.03,.21,.09),.145),.07);
  d = blend(d,ball(q,vec3f(.43,-.01,.45),.125),.06);
  // Small dense knots strewn around: the light turns them into fingers that lean
  // on a pillar, or into globules with a tail.
  for (var i=0; i<16; i++) {
    let k = knots[i];
    d = min(d,ball(q,k.xyz,k.w)*1.25);
  }
  let clump = .62*mid.y+.38*grit(p.yzx*2.3+.77).y;
  let fibre = grit(p*vec3f(4.1,2.9,4.1)+.23).y;
  // Thin gas lingers around: only shade keeps it, as curtains and tails.
  let thin = .02-d*2.9+.75*(wide.y+.1);
  return max(-d*5.2,thin) + 1.35*(clump-.50) + .34*(fibre-.5);
}

@compute @workgroup_size(4,4,4)
fn seed(@builtin(global_invocation_id) id: vec3u) {
  let p = (vec3f(id)+.5)*2./vec3f(textureDimensions(state))-1.;
  textureStore(state,id,vec4f(0.,hold(p),0.,0.));
}

// One age of evaporation: whatever the cluster still reaches loses a layer.
// What stands in the shadow of a dense knot is kept: pillars, tails, globules.
@compute @workgroup_size(4,4,4)
fn erode(@builtin(global_invocation_id) id: vec3u) {
  let size = vec3f(textureDimensions(state));
  let uvw = (vec3f(id)+.5)/size;
  let here = textureLoad(eaten,id,0);
  let delta = .5*(carver+1.)-uvw;
  let way = min(1.,(1.-uvw.y)/delta.y); // nothing above the cube
  var od = 0.;
  var last = 0.;
  for (var i=1; i<=28; i++) {
    let f = f32(i)/28.;
    let s = f*f*way;
    let v = textureSampleLevel(eaten,linearClamp,uvw+delta*.5*(s+last),0.);
    od += clamp(v.y-v.x,0.,1.)*(s-last);
    last = s;
  }
  let light = exp(-26.*length(delta)*od);
  textureStore(state,id,vec4f(here.x+.105*light,here.y,0.,0.));
}

// The field keeps how far the gas stands above (or below) being eaten, not its
// density: a ramp stays sharp between two texels, a threshold does not.
const FLOOR = -1.3;
const SPAN = 2.2;
// Low down, the pillars wear thin in long tatters and the sky shows through.
fn opacity(p: vec3f, loose: f32) -> f32 {
  let low = 1.-smoothstep(-.36,.02,p.y);
  let whole = mix(1.,.16,loose); // the drifting filaments are thin
  if (low<=0.) { return whole; }
  let holes = .6*grit(p*vec3f(.95,.30,.95)+.37).x+.4*grit(p.zyx*vec3f(2.7,.8,2.7)+.11).x;
  return whole*mix(1.,mix(.012,1.,smoothstep(.47,.62,holes)),low);
}
fn body(left: f32) -> f32 { return smoothstep(0.,.22,left); }

@compute @workgroup_size(4,4,4)
fn sculpt(@builtin(global_invocation_id) id: vec3u) {
  let p = (vec3f(id)+.5)*2./vec3f(textureDimensions(field))-1.;
  let gone = textureSampleLevel(eaten,linearClamp,.5*p+.5,0.).x;
  let away = p-cluster;
  let r = length(away);
  // Threads drawn out along the light, away from the cluster.
  let thread = grit(away/r*1.9+away*.22).y;
  let fine = grit(p.zxy*3.7+.31).y;
  let edge = smoothstep(.80,.99,max(max(abs(p.x),abs(p.z)),p.y));
  // Seen from below, the bank ends in tatters.
  let foot = smoothstep(.0,.13,-.84-p.y+.24*(thread-.5)+.16*(fine-.5));
  var left = hold(p)-gone+.30*(thread-.55)+.24*(fine-.5)-1.6*max(edge,foot);
  // A drift of loose filaments between the two tall heads.
  let sway = .10*(grit(p*.9+.61).xyz-.5);
  let veil = (p+sway-vec3f(-.17,.30,-.13))*vec3f(6.5,3.2,5.);
  let strand = grit(p.yzx*vec3f(1.3,3.1,3.1)+2.*sway).y;
  let around = exp(-dot(veil,veil));
  let ridge = 1.-abs(grit(p*vec3f(1.7,.55,1.7)+2.6*sway+.29).x-.5)*4.2; // sheets seen as threads
  let torn = 1.35*(ridge-.72)+.9*(strand-.5)+.7*(thread-.5)-2.1*(1.-around);
  let dust = smoothstep(-.9,.1,torn)*(1.-smoothstep(-.5,.1,left))*(1.-edge);
  // These sheets are steep: flatten the way to them, or a ray would step over one.
  let slow = select(torn,-.07+.33*(torn+.07),torn<-.07)-.75*smoothstep(.35,1.,1.-around);
  left = max(left,min(slow,.16));
  textureStore(field,id,vec4f((left-FLOOR)/SPAN, thread, dust, 0.));
}

@compute @workgroup_size(4,4,4)
fn illuminate(@builtin(global_invocation_id) id: vec3u) {
  let uvw = (vec3f(id)+.5)/vec3f(textureDimensions(field));
  let src = textureLoad(density,id,0);
  let delta = .5*(cluster+1.) - uvw;
  var od = 0.;
  var last = 0.;
  for(var i=1; i<=40; i++) {
    let f = f32(i)/40.;
    let s = f*f;
    let at = uvw+delta*.5*(s+last);
    let v = textureSampleLevel(density,linearClamp,at,0.);
    od += (body(v.x*SPAN+FLOOR)*mix(1.,.16,v.z)*mix(1.,.3,1.-smoothstep(-.36,.02,2.*at.y-1.))+.012*v.z)*(s-last);
    last = s;
  }
  // Lit gas glows a little past the edge of a shadow: a softer law than dust.
  let light = exp(-60.*length(delta)*2.*od);
  textureStore(field,id,vec4f(src.x,sqrt(light),src.yz));
}

// What scene.wgsl calls U, as far as it is needed here.
struct View { res: vec4f, eye: vec4f, right: vec4f, up: vec4f, back: vec4f, jitter: vec4f }
@group(0) @binding(3) var<uniform> camera: View;
// From visible light (0) to near infrared (1), after the pictures of Webb: a longer
// wave goes through the dust, which lets the stars behind and inside be seen. An
// interpretation: the colours stand for what no eye sees.
fn infrared() -> f32 { return camera.jitter.w; }
// What the dust still stops: a twentieth of it.
fn murk() -> f32 { return exp(-3.*infrared()); }
// Width of a pixel, one unit away.
fn pixel() -> f32 { return 2./(camera.eye.w*max(camera.res.y,8.)); }

// Where a ray enters and leaves the cube.
fn cube(ray: vec3f) -> vec2f {
  let a = (-1.-camera.eye.xyz)/ray;
  let b = (1.-camera.eye.xyz)/ray;
  let lo = min(a,b);
  let hi = max(a,b);
  return vec2f(max(0.,max(lo.x,max(lo.y,lo.z))), min(hi.x,min(hi.y,hi.z)));
}
// Seen whole, behind Gargantua, the cube shows its sides, which cut the bank
// straight: there the matter thins out before it reaches them.
var<private> frayed: bool = false;
fn matter(p: vec3f) -> vec4f {
  let v = textureSampleLevel(density,linearClamp,.5*p+.5,0.);
  if (!frayed) { return v; }
  let far = smoothstep(.55,.98,max(max(abs(p.x),abs(p.z)),-p.y));
  return vec4f(v.x-.9*far*far,v.yz,v.w*(1.-far)*(1.-far));
}
// Folds finer than the volume, as long as a pixel can show them: what they add
// to the field, and the dark lanes they draw in the lit dust.
fn relief(p: vec3f, px: f32) -> vec2f {
  let lie = p*vec3f(1.,.30,1.)+.10*(p-cluster); // drawn out down the light
  let n = grit(lie*5.1+.13);
  let m = grit(lie.zxy*15.+.3*n.x);
  let near = 1.-smoothstep(.0012,.0035,px);
  var more = .30*(n.x-.5)+.24*(n.y-.55)+.13*(m.y-.55)*near;
  var lane = smoothstep(.36,.66,.55*n.z+.45*m.z);
  let close = 1.-smoothstep(.0004,.0012,px);
  if (close>0.) {
    let c = grit(lie.yzx*43.+.4*m.x);
    more += .085*(c.y-.55)*close;
    lane *= mix(1.,.55+.9*c.z,close);
  }
  return vec2f(more,lane);
}
// Dust dims blue first, so whatever shines through it turns red.
const REDDEN = vec3f(.78,1.,1.28);
const SOLID = 95.;
const VEIL = 1.6;
const SKIN = 17.;
fn skinUpTo(left: f32) -> f32 {
  let x = left-.01;
  return sign(x)*(1.-exp(-abs(x)*SKIN))/SKIN;
}
// Half the distance to the surface at the usual slope, so it is not missed.
// Right before the eye a step covers many pixels: keep it short there.
fn stride(left: f32, thick: f32, t: f32, px: f32) -> f32 {
  let least = max(min(.0048,.0012+.009*t),.9*px);
  // Inside thin matter, past the skin, longer steps lose nothing.
  let inside = max(least,min(.009,.0007+.03*t));
  let shortest = mix(least,inside,smoothstep(.20,.32,left)*(1.-smoothstep(.1,.5,thick)));
  return clamp((-.08-left)*.07,shortest,min(.03,.0015+.05*t));
}

// Every star is a point: it knows how much dust stands between it and the eye,
// reddens as a pillar's edge comes over it, and goes out behind the pillar.
const CLUSTER = 26u;
const YOUNG = 5u;
// Those only infrared shows come after all the others: the ones still inside the
// pillars, then the rest of the far sky.
const SEEN = 9000u;
const BURIED = 90u;
// Down the middle of each pillar, from its head: two ends.
const cores = array<vec3f,6>(vec3f(-.61,.42,-.39),vec3f(-.52,-.45,-.38),vec3f(-.04,.18,.09),
  vec3f(.00,-.50,.14),vec3f(.41,-.06,.45),vec3f(.41,-.50,.41));
// Set by hand just under the carved surface: heads, shoulders and one low flank.
const young = array<vec3f,5>(vec3f(-.500,.480,-.350),vec3f(-.057,.118,.188),vec3f(-.704,.150,-.398),
  vec3f(.391,-.242,.466),vec3f(-.076,-.091,.204));
struct Star { @builtin(position) at: vec4f, @location(0) px: vec2f,
  @location(1) @interpolate(flat) light: vec3f, @location(2) @interpolate(flat) size: f32 }
fn dimmed(ray: vec3f, far: f32) -> vec3f {
  let span = cube(ray);
  var t = span.x;
  let end = min(span.y,far);
  let murky = murk();
  var od = 0.;
  for (var i=0; i<220 && t<end && od*murky<8.; i++) {
    let p = camera.eye.xyz+t*ray;
    let v = matter(p);
    var left = v.x*SPAN+FLOOR;
    let px = t*pixel();
    if (left>-.36) { left += relief(p,px).x*smoothstep(-.36,-.14,left)*(1.-.55*v.w); }
    let dt = max(.0035,stride(left,1.,t,px));
    od += (SOLID*body(left)*opacity(p,v.w)+VEIL*v.w)*min(dt,end-t);
    t += dt;
  }
  return exp(-od*murky*REDDEN);
}
struct Source { rel: vec3f, far: f32, light: vec3f }
fn source(i: u32) -> Source {
  let a = corner(vec3i(i32(i),11,5),8192);
  let b = corner(vec3i(i32(i),3,29),8192);
  var rel: vec3f;
  var far = 1e9;
  var light: vec3f;
  if (i>=SEEN) {
    let ir = infrared();
    let c = corner(vec3i(i32(i-SEEN),17,23),8192);
    let e = corner(vec3i(i32(i-SEEN),41,7),8192);
    if (i<SEEN+BURIED) {
      // Crowded at the heads, where the light presses the gas together.
      let k = 2u*(i%3u);
      let down = c.x*c.x;
      rel = mix(cores[k],cores[k+1u],down)+(e-.5)*(.13+.15*down)-camera.eye.xyz;
      far = length(rel);
      light = ir*mix(vec3f(1.,.36,.13),vec3f(1.,.72,.46),c.y)*(1.2+34.*pow(c.z,5.))*min(1.2/(.2+far*far),4.);
      return Source(rel,far,light);
    }
    let z = 2.*c.x-1.;
    let turn = 6.2831853*c.y;
    rel = vec3f(sqrt(1.-z*z)*vec2f(cos(turn),sin(turn)),z).xzy;
    let tint = mix(vec3f(1.,.52,.30),vec3f(.78,.87,1.),smoothstep(.1,.9,e.x));
    return Source(rel,far,ir*tint*min(.075/pow(1.-c.z+.0012,.80),9.));
  }
  if (i<CLUSTER) {
    // Hot blue-white stars, crowded in the middle, a few much brighter.
    let dir = normalize(a-.5);
    rel = cluster+dir*vec3f(1.,.75,1.)*(.012+.15*b.x*b.x)-camera.eye.xyz;
    far = length(rel);
    light = mix(vec3f(.62,.80,1.),vec3f(1.,.93,.84),b.y*b.y)*(1.6+40.*pow(b.z,4.))*min(1.6/(.25+far*far),4.);
    if (i==0u) { rel = cluster-camera.eye.xyz; light = vec3f(.80,.90,1.)*70.*min(1.6/(.25+far*far),3.); }
  } else if (i<CLUSTER+YOUNG) {
    rel = young[i-CLUSTER]-camera.eye.xyz;
    far = length(rel);
    light = mix(vec3f(1.,.44,.18),vec3f(1.,.62,.36),a.y)*(5.+24.*b.y)*min(1.2/(.2+far*far),4.);
  } else {
    // The far sky: many faint, few bright, most of them warm from the dust between.
    let z = 2.*a.x-1.;
    let turn = 6.2831853*a.y;
    rel = vec3f(sqrt(1.-z*z)*vec2f(cos(turn),sin(turn)),z).xzy;
    let hue = b.x;
    let tint = mix(mix(vec3f(1.,.50,.36),vec3f(1.,.80,.66),smoothstep(0.,.6,hue)),vec3f(.72,.86,1.),smoothstep(.72,.95,hue));
    light = tint*min(.055/pow(1.-b.y+.0012,.80),9.);
  }
  return Source(rel,far,light);
}
@vertex fn vsStar(@builtin(vertex_index) corner_: u32, @builtin(instance_index) i: u32) -> Star {
  var out: Star;
  out.at = vec4f(2.,2.,0.,1.);
  let star = source(i);
  let rel = star.rel;
  let light = star.light;
  let depth = -dot(rel,camera.back.xyz);
  if (depth<=1e-3) { return out; }
  let wide = camera.res.x/camera.res.y;
  let high = .5*camera.res.y;
  // In half heights.
  let spot = vec2f(dot(rel,camera.right.xyz),dot(rel,camera.up.xyz))*camera.eye.w/depth
    -camera.jitter.xy*vec2f(wide,1.);
  let bright = max(light.x,max(light.y,light.z));
  // As large on every screen, but for the smallest, where a pixel is what it is.
  let dot_ = max(high/360.,1.);
  let size = clamp(3.5+9.*sqrt(max(bright-.6,0.)),3.5,72.);
  if (abs(spot.x)>wide+size*dot_/high || abs(spot.y)>1.+size*dot_/high) { return out; }
  let seen = light*dimmed(normalize(rel),star.far);
  if (max(seen.x,seen.y)<.004) { return out; }
  let q = vec2f(f32(corner_&1u),f32(corner_>>1u))*2.-1.;
  out.px = q*size;
  out.at = vec4f((spot.x+out.px.x*dot_/high)/wide,spot.y+out.px.y*dot_/high,0.,1.);
  out.light = seen;
  out.size = size;
  return out;
}
@fragment fn fsStar(star: Star) -> @location(0) vec4f {
  let d2 = dot(star.px,star.px);
  let rim = max(0.,1.-d2/(star.size*star.size));
  // A tight core; the brightest add a glow and the four thin rays of a telescope.
  let core = exp(-d2*.62);
  let glow = .020/(1.+d2*.10);
  let q = abs(vec2f(star.px.x+star.px.y,star.px.x-star.px.y))*.7071;
  let rays = .045*(exp(-q.x*1.5-q.y*.11)+exp(-q.y*1.5-q.x*.11));
  return vec4f(star.light*(core+(glow+rays)*rim*rim)*GAIN,0.);
}

// Six octaves with no crease at the cell faces, unlike the volume's own noise.
fn cloud(p: vec3f, octaves: i32) -> f32 {
  var q = p;
  var n = 0.;
  var amp = 1.35;
  for(var i=0; i<octaves; i++) {
    n += amp * gradient(q,1024);
    q = q.zxy*2.08 + vec3f(3.9,1.2,9.3);
    amp *= .54;
  }
  return n;
}
// The first young star throws two thin jets: where a ray comes closest to them,
// how bright they are there.
const JET = vec3f(-.905,.302,.302);
const JET_LONG = .23;
fn jet(ray: vec3f, px: f32) -> vec4f {
  let w = camera.eye.xyz-young[0];
  let b = dot(ray,JET);
  let along = clamp((dot(JET,w)-b*dot(ray,w))/max(1.-b*b,1e-4),-JET_LONG,JET_LONG);
  let near = young[0]+along*JET;
  let t = dot(near-camera.eye.xyz,ray);
  let off = length(camera.eye.xyz+t*ray-near);
  let s = abs(along)/JET_LONG;
  // Broken into knots that drift apart and widen, then a faint bow of shocked gas.
  let n = grit(vec3f(along*3.1+.13,.37,.71)).x+.5*grit(vec3f(along*9.+.4,.11,.23)).x;
  let knots = .10+smoothstep(.70,.98,n);
  let sway = off+.0012*(n-.75);
  let beam = exp(-sway*sway/pow(.0011+.0050*s*s+.5*px,2.))*knots*exp(-2.6*s)*(1.-smoothstep(.75,1.,s))*smoothstep(.02,.10,s);
  let bow = s-.94+off*off*240.;
  let shock = exp(-bow*bow*900.)*exp(-off*off/pow(.010+.5*px,2.));
  return vec4f(beam*vec3f(1.9,.78,.66)+.16*shock*vec3f(.55,.85,.95),t);
}
fn sky(ray: vec3f, angle: f32) -> vec3f {
  let f = cloud(ray*1.9+14.,7);
  let fog = smoothstep(-.75,1.25, f+ray.y*.25);
  // Oxygen in blue above, hydrogen and sulphur in olive and rust near the bank.
  let low = 1.-smoothstep(-.55,.10,ray.y+.22*f);
  let deep = mix(vec3f(.005,.008,.022),vec3f(.018,.012,.005),low);
  let bright = mix(mix(vec3f(.018,.145,.215),vec3f(.040,.075,.190),infrared()),mix(vec3f(.170,.110,.032),vec3f(.150,.060,.030),infrared()),low);
  // The gas shines most around the cluster that lights it.
  let lit = .42+1.15*exp(-1.6*angle*angle);
  return mix(deep,bright*lit,fog*fog)
    + vec3f(.026,.007,.012)*smoothstep(-.1,.9,cloud(ray*1.7+31.,2));
}

// The scene is as bright as the hole's, for the bloom to take the same part of it:
// NEBULA_EXPO in camera.rs brings the picture back.
const GAIN = 4.;
@fragment fn fsNebula(@builtin(position) at: vec4f) -> @location(0) vec4f {
  var uv = vec2f(2.,-2.)*at.xy/camera.res.xy+vec2f(-1.,1.)+camera.jitter.xy;
  uv.x *= camera.res.x/camera.res.y;
  let ray = normalize(uv.x*camera.right.xyz+uv.y*camera.up.xyz-camera.eye.w*camera.back.xyz);
  return vec4f(min(seen(ray)*GAIN,vec3f(65504.)),1.);
}
// All the light that comes along a ray, but for the stars.
fn seen(ray: vec3f) -> vec3f {
  let eye = camera.eye.xyz;
  let ir = infrared();
  let murky = murk();
  let span = cube(ray);
  let toStar = cluster-eye;
  let starDepth = dot(toStar,ray);
  let angle = length(normalize(toStar)-ray);
  let glow = vec3f(.50,.80,1.)*.0011/(.0030+angle*angle);
  var trans = vec3f(1.);
  var color = vec3f(0.);
  var starTrans = vec3f(1.);
  let beam = jet(ray,length(young[0]-eye)*pixel());
  var beamTrans = vec3f(1.);
  var t = span.x;
  var emitBefore = vec3f(0.);
  var sigmaBefore = vec3f(0.);
  var dt = 0.;
  var leftBefore = -1.3;
  var solidBefore = 0.;
  for (var i=0; i<420 && t<span.y; i++) {
    let p = eye+t*ray;
    let v = matter(p);
    var left = v.x*SPAN+FLOOR;
    let px = t*pixel();
    var lane = 1.;
    if (left>-.36) {
      let more = relief(p,px);
      left += more.x*smoothstep(-.36,-.14,left)*(1.-.55*v.w);
      lane = more.y;
    }
    let d = body(left);
    var thick = 1.;
    if (d>0.) { thick = opacity(p,v.w); }
    let direct = v.y*v.y;
    let r = p-cluster;
    let reach = direct/(.16+2.1*dot(r,r));
    // The skin the light boils off: cream on the dust, green then blue outside.
    // Summed exactly over the step, as if the field were straight between its two
    // ends: a step may then be longer than the skin without drawing contours.
    let rise = left-leftBefore;
    var skin = exp(-abs(left-.01)*SKIN);
    if (abs(rise)>.002) { skin = (skinUpTo(left)-skinUpTo(leftBefore))/rise; }
    skin *= mix(.35,1.,thick);
    let halo = exp(min(left,0.)*3.1)*v.z*v.z;
    // Seen against the light, the skin is brighter than from the lit side.
    let toward = dot(normalize(r),-ray);
    let against = .55+.75*smoothstep(-.6,.9,toward);
    // A fold met edge on shows a long stretch of skin, one met face on little.
    let facing = smoothstep(0.,1.,rise/max(dt*7.,.004));
    leftBefore = left;
    let limb = mix(1.55,.22,facing);
    let base = exp(-4.2*(p.y+.80))*(.25+v.z)*(1.-smoothstep(.25,.97,length(p.xz)))
      *smoothstep(-1.,-.8,p.y); // gone before the sides of the cube
    let shine = reach*(1.-.5*(d+solidBefore))*against*limb*skin*mix(vec3f(7.4,4.6,1.35),vec3f(7.4,2.7,.85),ir);
    solidBefore = d;
    let emit = reach*(1.-d)*halo*mix(vec3f(.05,.62,.66),vec3f(.12,.17,.42),ir)
      + base*(1.-d*thick)*mix(vec3f(.150,.088,.026),vec3f(.130,.050,.024),ir);
    let veil = VEIL*v.w*murky;
    let solid = SOLID*d*thick*murky;
    let sigma = (solid+veil)*REDDEN;
    // A star still wrapped in the dust warms it from inside.
    var warm = 0.;
    for (var k=0; k<5 && d>0.; k++) {
      let c = p-young[k];
      warm += 1./(1.+dot(c,c)*2600.);
    }
    let dust = vec3f(.016,.0062,.0040)*(.3+1.1*v.z) + reach*(.25+1.3*lane)*vec3f(.115,.040,.014)
      + warm*warm*vec3f(.95,.26,.07);
    // Filaments: dark against the light, a warm edge where it filters through.
    let drift = vec3f(.012,.006,.005)+reach*(.10+.55*smoothstep(.2,1.,toward))*vec3f(.24,.13,.065);
    var scatter = (dust*solid+drift*veil)/max(solid+veil,1e-4);
    scatter = mix(scatter,scatter*vec3f(2.9,2.2,2.0),ir);
    // Both ends of the step count, or its changing length would draw contours.
    let pass_ = exp(-.5*(sigma+sigmaBefore)*dt);
    color += trans*((shine+.5*(emit+emitBefore))*dt + scatter*(1.-pass_));
    trans *= pass_;
    emitBefore = emit;
    sigmaBefore = sigma;
    if (t<starDepth) { starTrans=trans; }
    if (t<beam.w) { beamTrans=trans; }
    if (trans.x<.015) { break; }
    dt = stride(left,thick,t,px);
    t += dt;
  }
  color += trans*sky(ray,angle) + starTrans*glow + select(vec3f(0.),beamTrans*beam.xyz,beam.w>0.);
  return color;
}

// Behind Gargantua: the pillars drawn once into a copy of its sky, which the
// lens then bends like any other. Nothing in the sky of the galaxy is there: it
// is a fiction. The eye is camera.eye, camera.res the size of a face.
@group(0) @binding(8) var around: texture_cube<f32>;
@group(0) @binding(9) var starsIn: texture_2d_array<u32>;
@group(0) @binding(10) var starsOut: texture_storage_2d_array<rgba32uint,write>;
@group(0) @binding(11) var starry: texture_cube<f32>;
@group(0) @binding(12) var starless: texture_cube<f32>;
// Where a direction of the sky points among the pillars: they stand beside the
// hole as the first view shows it, a little over the disk. None of their edges may
// fall right behind it: the lens would draw that edge as a hard circle.
const TURN = vec2f(.06,-.06); // to the right and up, in radians
fn among(d: vec3f) -> vec3f {
  let c = cos(TURN);
  let s = sin(TURN);
  let e = vec3f(c.x*d.x+s.x*d.z,d.y,c.x*d.z-s.x*d.x);
  return vec3f(e.x,c.y*e.y-s.y*e.z,c.y*e.z+s.y*e.y);
}
// Direction of a point of a face, y up, as scene.wgsl reads them.
fn faceRay(face: u32, p: vec2f) -> vec3f {
  switch (face) {
    case 0u: { return vec3f(1.,p.y,-p.x); }
    case 1u: { return vec3f(-1.,p.y,p.x); }
    case 2u: { return vec3f(p.x,1.,-p.y); }
    case 3u: { return vec3f(p.x,-1.,p.y); }
    case 4u: { return vec3f(p.x,p.y,1.); }
    default: { return vec3f(-p.x,p.y,-1.); }
  }
}
// How much of the sky is theirs: its edge is torn like a cloud. It closes sooner
// below, over the foot of the bank, which the volume cuts straight.
fn window(ray: vec3f) -> f32 {
  let off = acos(clamp(-ray.z,-1.,1.))*(1.+.85*smoothstep(.10,.40,-ray.y));
  if (off>1.) { return 0.; }
  return 1.-smoothstep(.30,.74,off+.16*cloud(ray*2.6+5.,4));
}
struct Face { @builtin(position) at: vec4f, @location(0) p: vec2f, @location(1) @interpolate(flat) face: u32, @location(2) @interpolate(flat) mip: f32 }
@vertex fn vsFace(@builtin(vertex_index) i: u32, @builtin(instance_index) which: u32) -> Face {
  let p = vec2f(f32((i<<1u)&2u),f32(i&2u))*2.-1.;
  return Face(vec4f(p,0.,1.),p,which&7u,f32(which>>3u));
}
// Against the disk: in their own view the eye is used to the dark.
const SHINE = 11.;
@fragment fn fsFace(in: Face) -> @location(0) vec4f {
  let to = normalize(faceRay(in.face,in.p));
  let back = textureSampleLevel(around,linearClamp,to,0.);
  let ray = among(to);
  let part = window(ray);
  if (part<=0.) { return back; }
  frayed = true;
  var light = seen(ray);
  for (var i=0u; i<CLUSTER+YOUNG; i++) {
    let star = source(i);
    let there = normalize(star.rel);
    let off = length(there-ray)/pixel();
    if (off<8.) { light += star.light*dimmed(there,star.far)*(exp(-off*off*.62)+.020/(1.+off*off*.10)*(1.-off/8.)); }
  }
  let rgb = mix(back.rgb,light*SHINE,part);
  // The fourth is what the Doppler shift needs: luminance by temperature.
  return vec4f(rgb,mix(back.a,.65*dot(light*SHINE,vec3f(.2126,.7152,.0722)),part));
}
// A smaller face from the one before: each point falls between four of them.
@fragment fn fsShrink(in: Face) -> @location(0) vec4f {
  return textureSampleLevel(around,linearClamp,faceRay(in.face,in.p),0.);
}
// Where the lens squeezes the sky, scene.wgsl reads the cube that holds the stars
// too: each of its mips again, with the pillars in, and those stars behind dust.
@fragment fn fsStarry(in: Face) -> @location(0) vec4f {
  let to = normalize(faceRay(in.face,in.p));
  let back = textureSampleLevel(starry,linearClamp,to,in.mip);
  let ray = among(to);
  let part = window(ray);
  if (part<=0.) { return back; }
  frayed = true;
  let size = vec3f(f32(textureDimensions(starry).x),f32(textureDimensions(starless).x),f32(textureDimensions(around).x));
  let lod = max(vec2f(0.),in.mip+log2(size.yz/size.x));
  let stars = max(back-textureSampleLevel(starless,linearClamp,to,lod.x),vec4f(0.));
  let left = mix(vec3f(1.),dimmed(ray,1e9),part);
  return textureSampleLevel(around,linearClamp,to,lod.y)+stars*vec4f(left,left.y);
}
// The stars of the galaxy go out behind the dust. Their atlas (skyQuadStars in
// scene.wgsl) lists for each cell the stars that may show there; those of all
// the cells that know a star write the same.
fn starRecord(address: u32) -> vec4u {
  return textureLoad(starsIn,vec2i(vec2u(address,address>>8u)&vec2u(255u)),address>>16u,0);
}
@compute @workgroup_size(8,8)
fn veilStars(@builtin(global_invocation_id) id: vec3u) {
  frayed = true;
  var entry = textureLoad(starsIn,id.xy,id.z,0);
  let count = max(entry.w>>24u,entry.z>>24u);
  var tail = entry.w&0x00ffffffu;
  for (var i=0u; i<count; i++) {
    if (i>0u) { entry = starRecord(tail); tail++; }
    let ray = among(normalize(faceRay(id.z,bitcast<vec2f>(entry.xy))));
    let part = window(ray);
    if (part<=0.) { continue; }
    let left = mix(vec3f(1.),dimmed(ray,1e9),part);
    let address = entry.z&0x000fffffu;
    let rest = bitcast<vec4f>(starRecord(address));
    let thermal = bitcast<vec4f>(starRecord(address+1u));
    // What the Doppler shift starts from (pointStarChroma): as red, and as dim.
    let luma = vec3f(.2126,.7152,.0722);
    let dim = dot(rest.rgb*left,luma)/max(dot(rest.rgb,luma),1e-30);
    let at = vec2u(address,address+1u);
    textureStore(starsOut,vec2u(at.x,at.x>>8u)&vec2u(255u),at.x>>16u,bitcast<vec4u>(vec4f(rest.rgb*left,rest.w)));
    textureStore(starsOut,vec2u(at.y,at.y>>8u)&vec2u(255u),at.y>>16u,bitcast<vec4u>(vec4f(thermal.rgb*left,thermal.w*dim)));
  }
}
