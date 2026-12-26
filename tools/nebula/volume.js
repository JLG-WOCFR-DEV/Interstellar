'use strict';
// Positions in a cube from -1 to 1. This is a sculpted study, not measured M16 data.
const volumeShader = /* wgsl */ `
fn hash(p: vec3f) -> f32 {
    var q = fract(p * vec3f(.1031, .11369, .13787));
    q += dot(q, q.yxz + 19.19);
    return fract((q.x + q.y) * q.z);
}

fn noise(p: vec3f) -> f32 {
    let a = floor(p);
    let b = fract(p);
    let f = b*b*(3.-2.*b);
    let x = vec3f(1,0,0);
    let y = x.zxy;
    let z = x.yzx;
    let lo = mix(mix(hash(a), hash(a+x), f.x), mix(hash(a+y), hash(a+x+y), f.x), f.y);
    let hi = mix(mix(hash(a+z), hash(a+x+z), f.x), mix(hash(a+y+z), hash(a+1.), f.x), f.y);
    return mix(lo,hi,f.z) - .5;
}

fn cloud(p: vec3f) -> f32 {
    var q = p;
    var n = 0.;
    var amp = 1.;
    for(var i=0; i<6; i++) {
        n += amp * noise(q);
        q = q.zxy*2.08 + vec3f(3.9,1.2,9.3);
        amp *= .56;
    }
    return n;
}

// Taper the trunk, sweep back from the tip and let it merge into the bank.
fn pillar(p: vec3f, tip: vec3f, radius: f32, bend: vec2f) -> f32 {
    let h = clamp(tip.y-p.y, 0., 1.45);
    let axis = tip.xz + bend*h + .038*sin(vec2f(9.,6.)*h);
    let trunk = length(vec3f(p.xz-axis, p.y-tip.y+h)) - radius*(.77+.47*h*h);
    let cap = length((p-tip)*vec3f(.94,1.,1.24)) - radius;
    return min(trunk,cap);
}

@group(0) @binding(0) var field: texture_storage_3d<rgba8unorm,write>;
@group(0) @binding(1) var density: texture_3d<f32>;
@group(0) @binding(2) var linearClamp: sampler;

@compute @workgroup_size(4,4,4)
fn sculpt(@builtin(global_invocation_id) id: vec3u) {
    let p = (vec3f(id)+.5)*2./vec3f(textureDimensions(field))-1.;
    let billow = cloud(p*5.2+32.);
    let lace = cloud(p*vec3f(22.,11.,22.)+16.);
    let q = p + .105*vec3f(billow, noise(p*6.), noise(p*8.));
    let left = pillar(q,vec3f(-.599,.464,-.395),.144,vec2f(.28,.02));
    let mid = pillar(q,vec3f(-.045,.205,.095),.124,vec2f(.32,.08));
    let right = pillar(q,vec3f(.415,-.025,.5),.116,vec2f(.24,-.2));
    let spur = pillar(q,vec3f(-.453,.352,-.35),.059,vec2f(-.15,.016));
    let bank = min(spur,q.y+.655+.13*sin(q.x*6.)+.34*abs(q.z));
    let rough = .091*billow + .076*lace;
    let core = min(bank,min(left,min(mid,right)));
    let d = core + clamp(rough,-.105,.044);
    let edge = 1.-smoothstep(.80,.995,max(max(abs(p.x),abs(p.z)),abs(p.y)));
    let veil = (p-vec3f(-.16,.286,-.128))*vec3f(14.,5.,8.);
    let dust = .19*exp(-dot(veil,veil))*max(0.,1.+billow+lace);
    let body = smoothstep(-.029,.056,-d)*(.74+.45*lace);
    let mist = .019*exp(-13.*max(d,0.))*max(0.,.47+billow+1.6*lace);
    textureStore(field,id,vec4f(sqrt(edge*(body+dust+mist)), .5+billow, .5+lace, 0.));
}

const cluster = vec3f(.16,.76,-.044);
const extinction = 56.;

@compute @workgroup_size(4,4,4)
fn illuminate(@builtin(global_invocation_id) id: vec3u) {
    let uvw = (vec3f(id)+.5)/vec3f(textureDimensions(field));
    let src = textureLoad(density,id,0);
    let delta = .5*(cluster+1.) - uvw;
    let step = delta/40.;
    var od = 0.;
    if (src.x > 0.) {
        for(var i=0; i<40; i++) {
            let v = textureSampleLevel(density,linearClamp,uvw+step*(f32(i)+.5),0.).x;
            od += v*v;
        }
    }
    // The path is in texture coordinates (half world units). Store sqrt(T).
    let light = exp(-extinction * length(step)*od);
    textureStore(field,id,vec4f(src.x,light,src.yz));
}

struct View { eye: vec3f, detail: f32, aim: vec3f, lens: f32 }
@group(0) @binding(3) var<uniform> camera: View;

@vertex fn vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    return vec4f(vec2f(f32(i&1u),f32(i>>1u))*4.-1.,0.,1.);
}

fn sky(ray: vec3f) -> vec3f {
    let f = cloud(ray*3.+14.) + .33*cloud(ray*16.);
    let fog = smoothstep(-.95,1., f+ray.y*.54);
    var c = mix(vec3f(.004,.012,.034),vec3f(.105,.392,.61),fog*fog*fog);
    // Star cells on the sphere stay fixed when the camera rolls around the pillars.
    for(var i=0; i<2; i++) {
        let q = ray*select(144.,47.,i==1);
        let cell = floor(q);
        let seed = hash(cell);
        let shift = vec3f(hash(cell+7.),hash(cell-2.),hash(cell+31.))-.5;
        let offset = fract(q)-.5-.54*shift;
        let spot = exp(-dot(offset,offset)*select(105.,230.,i==1));
        c += smoothstep(.78,1.,seed)*spot*vec3f(2.4,2.1,1.8);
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
    let glow = vec3f(1.,.88,.69)*(.0014/(.001+angle*angle)+8.*exp(-angle*angle*7500.));
    var trans = 1.;
    var color = vec3f(0.);
    let dt = .0085;
    var t = entry + dt*.5;
    var starTrans = 1.;
    for (; t<exitT && trans>.003; t+=dt) {
        let p = eye+t*ray;
        var v = textureSampleLevel(density,linearClamp,.5*p+.5,0.);
        if (v.x<.012) { continue; }
        var fine = 0.;
        if (camera.detail>0. && t<1.55) {
            let fade = 1.-smoothstep(.2,1.55,t);
            let f = noise(p*vec3f(55.,31.,55.)+7.5);
            let g = noise(p.zxy*115.+f);
            fine = fade*(f+.6*g);
            let samplePos = p + fade*.019*vec3f(f,g,-f);
            v = textureSampleLevel(density,linearClamp,.5*samplePos+.5,0.);
        }
        let d = v.x*v.x*max(.1,1.+1.45*fine);
        let alpha = 1.-exp(-extinction*d*dt);
        let direct = v.y*v.y;
        let warm = mix(vec3f(.47,.102,.017),vec3f(3.1,2.1,1.09),direct*direct);
        let dust = vec3f(.006,.003,.002) + vec3f(.043,.013,.005)*v.z*v.z + warm*direct*(.12+1.92*v.w*v.w)*max(.18,1.+fine);
        color += trans*alpha*dust;
        trans *= 1.-alpha;
        if (t<starDepth) { starTrans=trans; }
    }
    color += trans*sky(ray) + starTrans*glow;
    let film = 1.-exp(-1.55*color);
    return vec4f(pow(film,vec3f(.48)),1.);
}
`;
