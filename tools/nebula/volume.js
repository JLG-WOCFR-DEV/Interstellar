'use strict';
// Positions in a cube from -1 to 1. This is a sculpted study, not measured M16 data.
const volumeShader = /* wgsl */ `
fn hash(p: vec3f) -> f32 {
    var q = fract(p * vec3f(.1031, .11369, .13787));
    q += dot(q, q.yxz + 19.19);
    return fract((q.x + q.y) * q.z);
}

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
    let edge = smoothstep(.80,.99,max(max(abs(p.x),abs(p.z)),p.y)); // not the foot
    let left = hold(p)-gone+.30*(thread-.55)+.24*(fine-.5)-1.6*edge;
    let veil = (p-vec3f(-.16,.286,-.128))*vec3f(9.,4.,6.);
    let dust = exp(-dot(veil,veil))*smoothstep(.25,.85,thread)*(1.-edge);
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
        let v = textureSampleLevel(density,linearClamp,uvw+delta*.5*(s+last),0.);
        od += (body(v.x*SPAN+FLOOR)+.006*v.z)*(s-last);
        last = s;
    }
    // Lit gas glows a little past the edge of a shadow: a softer law than dust.
    let light = exp(-60.*length(delta)*2.*od);
    textureStore(field,id,vec4f(src.x,sqrt(light),src.yz));
}

struct View { eye: vec3f, detail: f32, aim: vec3f, lens: f32, lit: f32 }
@group(0) @binding(3) var<uniform> camera: View;

@vertex fn vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    return vec4f(vec2f(f32(i&1u),f32(i>>1u))*4.-1.,0.,1.);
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
fn sky(ray: vec3f, angle: f32) -> vec3f {
    let f = cloud(ray*1.9+14.,7);
    let fog = smoothstep(-.75,1.25, f+ray.y*.25);
    // Oxygen in blue above, hydrogen and sulphur in olive and rust near the bank.
    let low = smoothstep(.10,-.55,ray.y+.22*f);
    let deep = mix(vec3f(.005,.008,.022),vec3f(.018,.012,.005),low);
    let bright = mix(vec3f(.018,.145,.215),vec3f(.170,.110,.032),low);
    // The gas shines most around the cluster that lights it.
    let lit = .42+1.15*exp(-1.6*angle*angle);
    var c = mix(deep,bright*lit,fog*fog);
    c += vec3f(.026,.007,.012)*smoothstep(-.1,.9,cloud(ray*1.7+31.,2));
    // Star cells on the sphere stay fixed when the camera rolls around the pillars.
    for(var i=0; i<2; i++) {
        let q = ray*select(144.,47.,i==1);
        let cell = floor(q);
        let seed = hash(cell);
        let shift = vec3f(hash(cell+7.),hash(cell-2.),hash(cell+31.))-.5;
        let offset = fract(q)-.5-.54*shift;
        let spot = exp(-dot(offset,offset)*select(105.,230.,i==1));
        c += smoothstep(.86,1.,seed)*spot*vec3f(2.4,1.8,1.6);
    }
    return c;
}

@fragment fn flight(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
    let eye = camera.eye;
    let front = normalize(camera.aim-eye);
    let right = normalize(cross(front,vec3f(0,1,0)));
    let up = cross(right,front);
    let uv = (pixel.xy-vec2f(640.,360.))/360.;
    let ray = normalize(front + camera.lens*(uv.x*right-uv.y*up));
    let a = (-1.-eye)/ray;
    let b = (1.-eye)/ray;
    let lo = min(a,b);
    let hi = max(a,b);
    let entry = max(0.,max(lo.x,max(lo.y,lo.z)));
    let exitT = min(hi.x,min(hi.y,hi.z));
    let toStar = cluster-eye;
    let starDepth = dot(toStar,ray);
    let angle = length(normalize(toStar)-ray);
    let glow = vec3f(.62,.86,1.)*.0009/(.0012+angle*angle)+vec3f(1.,.90,.78)*(8.*exp(-angle*angle*9000.));
    var trans = vec3f(1.);
    var color = vec3f(0.);
    var starTrans = vec3f(1.);
    var t = entry;
    var emitBefore = vec3f(0.);
    var sigmaBefore = vec3f(0.);
    var dt = 0.;
    var leftBefore = -1.;
    for (var i=0; i<420 && t<exitT; i++) {
        let p = eye+t*ray;
        let v = textureSampleLevel(density,linearClamp,.5*p+.5,0.);
        var left = v.x*SPAN+FLOOR;
        // Folds finer than the volume, as long as a pixel can show them.
        let px = t*camera.lens/360.;
        var lane = 1.;
        if (camera.detail>0. && left>-.30) {
            let away = p-cluster;
            let lie = p*vec3f(1.,.30,1.)+.10*away; // drawn out down the light
            let n = grit(lie*5.1+.13);
            let m = grit(lie.zxy*15.+.3*n.x);
            let near = 1.-smoothstep(.0012,.0035,px);
            left += .30*(n.x-.5)+.24*(n.y-.55)+.13*(m.y-.55)*near;
            lane = smoothstep(.36,.66,.55*n.z+.45*m.z);
            let close = 1.-smoothstep(.0004,.0012,px);
            if (close>0.) {
                let c = grit(lie.yzx*43.+.4*m.x);
                left += .085*(c.y-.55)*close;
                lane *= mix(1.,.55+.9*c.z,close);
            }
        }
        let d = body(left);
        let direct = v.y*v.y*camera.lit;
        let r = p-cluster;
        let reach = direct/(.16+2.1*dot(r,r));
        // The skin the light boils off: cream on the dust, green then blue outside.
        let skin = exp(-abs(left-.01)*17.);
        let halo = exp(min(left,0.)*3.1)*v.z*v.z;
        // Seen against the light, the skin is brighter than from the lit side.
        let against = .55+.75*smoothstep(-.6,.9,dot(normalize(r),-ray));
        // A fold met edge on shows a long stretch of skin, one met face on little.
        let facing = clamp((left-leftBefore)/max(dt*7.,.004),0.,1.);
        leftBefore = left;
        let limb = mix(1.55,.22,facing);
        let base = exp(-4.2*(p.y+.80))*(.25+v.z)*(1.-smoothstep(.25,.97,length(p.xz)))
            *smoothstep(-1.,-.8,p.y); // gone before the sides of the cube
        let emit = reach*(1.-d)*(against*limb*skin*vec3f(7.4,4.6,1.35)+halo*vec3f(.05,.62,.66))
            + base*(1.-d)*vec3f(.060,.033,.009);
        let sigma = (95.*d + 2.0*v.w*(.25+v.z))*vec3f(.78,1.,1.28);
        let scatter = vec3f(.016,.0062,.0040)*(.3+1.1*v.z) + reach*(.25+1.3*lane)*vec3f(.115,.040,.014)
            + .55*v.w*(1.-d)*reach*vec3f(.35,.25,.17);
        // Both ends of the step count, or its changing length would draw contours.
        let pass_ = exp(-.5*(sigma+sigmaBefore)*dt);
        color += trans*(.5*(emit+emitBefore)*dt + scatter*(1.-pass_));
        trans *= pass_;
        emitBefore = emit;
        sigmaBefore = sigma;
        if (t<starDepth) { starTrans=trans; }
        if (trans.x<.006) { break; }
        // Half the distance to the surface at the usual slope, so it is not missed.
        // Right before the eye a step covers many pixels: keep it short there.
        dt = clamp((-.04-left)*.07,max(min(.0020,.0007+.004*t),.7*px),min(.03,.0015+.05*t));
        t += dt;
    }
    color += trans*sky(ray,angle) + starTrans*glow*camera.lit;
    let film = pow(1.-exp(-2.*color),vec3f(.4545));
    return vec4f(mix(film,film*film*(3.-2.*film),.65),1.);
}
`;
