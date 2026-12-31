// The ship (MA10): what gives the disk its scale. Appended to scene.wgsl as a
// module of its own and drawn before the scene, on a quad that just covers it, in
// a picture of its own that is then laid over the scene (blind.wgsl).
//
// After the ring ship of Interstellar: twelve modules around a hub where two
// winged shuttles and two landers are docked, four of the modules with three
// engines each. Lengths are in radii of the ring, x forward along its axis.
struct Ship {
  place: vec4f,  // centre, radius of the ring (Rs)
  ahead: vec4f,  // forward axis, turn of the ship around it
  above: vec4f,  // up axis, seconds for the beacons
  light: vec4f,  // level of its lamps, and 1 over the gas or 2 over the ocean
  lean: vec4f,   // aboard: how far the eye has moved to the console (m); 1 once
                 // the shuttle of its forward port has left (DET9)
}
@group(1) @binding(8) var<uniform> ship: Ship;
struct ShipOut {
  @builtin(position) pos: vec4f,
  // Its rays, along the ship's axes and in radii of the ring (shipEye).
  @location(0) @interpolate(flat) seat: vec3f,
  @location(1) @interpolate(flat) drift: vec3f,
  @location(2) @interpolate(flat) turnX: vec3f,
  @location(3) @interpolate(flat) turnY: vec3f,
  @location(4) @interpolate(flat) turnZ: vec3f,
  @location(5) @interpolate(flat) energy: vec4f,
  @location(6) @interpolate(flat) spin: vec4f,
  @location(7) bendSeat: vec3f,
  @location(8) bend: vec3f,
  // What lights it (shipLight), the same all over.
  @location(9) @interpolate(flat) sun: vec4f,
  @location(10) @interpolate(flat) bright: vec3f,
  @location(11) @interpolate(flat) below: vec3f,
  @location(12) @interpolate(flat) sky: vec3f,
  @location(13) @interpolate(flat) down: vec3f,
}
// Axes of the turning ship: forward, then the two that carry the modules.
fn shipAxes() -> mat3x3f {
  let right = cross(ship.ahead.xyz, ship.above.xyz);
  let c = cos(ship.ahead.w);
  let s = sin(ship.ahead.w);
  return mat3x3f(ship.ahead.xyz, c*ship.above.xyz + s*right, c*right - s*ship.above.xyz);
}
struct ShipRay { p: vec3f, d: vec3f, photon: vec2f }
fn overSea() -> bool { return ship.light.w > 1.5; }
// Same throttle cycle as Heard::of and hear(). Planetary flight is a cruise.
fn engineLoad() -> f32 {
  return select(0.5 + 0.5*sin(0.29*u.res_time_steps.z), 0.30, overSea());
}
const SHIP_FIRE = 3.0;
fn engineLight() -> f32 { return SHIP_FIRE*mix(0.22, 1.35, engineLoad()); }
// The way a ray leaves the camera; over the ocean, as seen from the ship.
fn shipLeaves(at: vec3f, photon: vec4f) -> vec3f {
  let a = 0.5*spinOn();
  if (!overSea()) { return kerrVel(at, photon.xyz, photon.w, a); }
  let flow = kerrFlow(at, photon.xyz, photon.w, a);
  let Omega = 1.0/(pow(u.probe.y, 1.5)/0.70710678118 + a);
  return flow.dx + cross(probeNormal(), ship.place.xyz)*(Omega*flow.delayRate);
}
fn shipBent() -> bool { return !overSea() && u.rot1_physx.w > 0.5; }
// The bent ray of a pixel where it passes closest to the ship. Over the ocean
// both move with the planet, and light takes its time: the ray is followed in
// the planet's frame (planetLocate), straight over so short a way.
fn shipRay(uv: vec2f) -> ShipRay {
  let start = launchAt(uv);
  let a = 0.5*spinOn();
  var s = KerrS(start.pos, start.photon.xyz);
  let E = start.photon.w;
  var v = shipLeaves(start.pos, start.photon);
  if (shipBent()) {
    let h = distance(ship.place.xyz, start.pos)/(4.0*max(length(v), 1e-6));
    for (var i = 0; i < 4; i++) { s = kerrRK4(s.x, s.p, E, a, h); }
    v = kerrVel(s.x, s.p, E, a);
  }
  let p = s.x + v*(dot(ship.place.xyz - s.x, v)/max(dot(v, v), 1e-12));
  return ShipRay(p, normalize(v), vec2f(E, -cross(start.pos, start.photon.xyz).y));
}
// How far, in camera axes, that ray passes from the ship's centre.
fn shipMiss(uv: vec2f, camRot: mat3x3f) -> vec2f {
  return (transpose(camRot)*(ship.place.xyz - shipRay(uv).p)).xy;
}
// Hull and flames fit in a sphere of this radius.
const SHIP_REACH = 1.30;
// Closer than its own ring, the camera has it all around: a plain perspective,
// as light has no room to bend, over the whole picture.
fn besideShip() -> bool { return distance(ship.place.xyz, u.camPos_focal.xyz) < 1.5*ship.place.w; }
// Where the picture shows it, from the straight line to the bent ray that meets
// it, and how far it is; nothing (0) behind the camera, or finer than a pixel.
fn shipSpot() -> vec3f {
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  let to = ship.place.xyz - u.camPos_focal.xyz;
  let far = length(to);
  let seen = transpose(camRot)*to;
  let zoom = u.camPos_focal.w;
  if (besideShip()) { return vec3f(0.0, 0.0, far); }
  if (-seen.z < 0.2*far || far < 1.2*ship.place.w || ship.place.w*zoom*u.res_time_steps.y < 1.2*far) { return vec3f(0.0); }
  var uv = seen.xy*(zoom/-seen.z);
  for (var k = 0; k < 4; k++) {
    let e = 0.004*zoom;
    let miss = shipMiss(uv, camRot);
    let x = (shipMiss(uv + vec2f(e, 0.0), camRot) - miss)/e;
    let y = (shipMiss(uv + vec2f(0.0, e), camRot) - miss)/e;
    let det = x.x*y.y - x.y*y.x;
    if (abs(det) < 1e-12) { return vec3f(0.0); }
    let step = vec2f(miss.x*y.y - miss.y*y.x, x.x*miss.y - x.y*miss.x)/det;
    uv -= step*min(1.0, 0.8*zoom/max(length(step), 1e-9));
  }
  return vec3f(uv, far);
}
// A place of the picture, as the rasteriser wants it.
fn shipPlace(uv: vec2f) -> vec4f {
  let wide = u.res_time_steps.x/u.res_time_steps.y;
  return vec4f((uv - vec2f(u.jitter_pad.x*wide, u.jitter_pad.y))/vec2f(wide, 1.0), 0.0, 1.0);
}
// The ray of a place of the screen, in pixels. Each has its own: the speed of the
// camera curves the picture, and rays drawn between the corners of the quad would
// miss by some pixels once the ship fills it. For n, its unit direction for the
// camera, a photon leaves along drift + turn n, and its E and Lz follow n in the
// same way: vsShip finds them once. What the hole adds on the way is slight, and
// is taken between the corners.
struct ShipEye { eye: vec3f, d: vec3f, photon: vec2f }
fn shipEyeOf(uv: vec2f, inp: ShipOut) -> ShipEye {
  let n = normalize(vec3f(uv, -u.camPos_focal.w));
  let d = normalize(inp.drift + n.x*inp.turnX + n.y*inp.turnY + n.z*inp.turnZ);
  return ShipEye(inp.seat, d, vec2f(dot(inp.energy, vec4f(n, 1.0)), dot(inp.spin, vec4f(n, 1.0))));
}
fn shipEye(pixel: vec2f, inp: ShipOut) -> ShipEye {
  let size = u.res_time_steps.xy;
  let uv = pixel/size*vec2f(2.0, -2.0) + vec2f(-1.0, 1.0) + u.jitter_pad.xy;
  var ray = shipEyeOf(uv*vec2f(size.x/size.y, 1.0), inp);
  ray.eye += inp.bendSeat;
  ray.d = normalize(ray.d + inp.bend);
  return ray;
}
struct ShipLeft { v: vec3f, photon: vec2f }
fn shipLaunch(n: vec3f) -> ShipLeft {
  let eye = u.camPos_focal.xyz;
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  let photon = launchPhoton(n, camRot, eye, u.beta_pad.xyz);
  return ShipLeft(shipLeaves(eye, photon)*shipAxes(), vec2f(photon.w, -cross(eye, photon.xyz).y));
}
@vertex fn vsShip(@builtin(vertex_index) i: u32) -> ShipOut { return shipCorner(i); }
fn shipCorner(i: u32) -> ShipOut {
  var out: ShipOut;
  out.pos = vec4f(2.0, 2.0, 0.0, 1.0);
  let spot = shipSpot();
  if (spot.z == 0.0) { return out; }
  var uv = spot.xy;
  let far = spot.z;
  let zoom = u.camPos_focal.w;
  let corner = vec2f(f32(i & 1u), f32(i >> 1u))*2.0 - 1.0;
  let sine = min(SHIP_REACH*ship.place.w/far, 0.95);
  let reach = sine/sqrt(1.0 - sine*sine)*zoom*(1.0 + dot(uv, uv)/(zoom*zoom)) + 4.0/u.res_time_steps.y;
  let beside = besideShip();
  let axes = shipAxes();
  let middle = shipRay(uv).d;
  uv += corner*select(vec2f(reach), 1.02*vec2f(u.res_time_steps.x/u.res_time_steps.y, 1.0), beside);
  out.seat = (u.camPos_focal.xyz - ship.place.xyz)*axes/ship.place.w;
  let x = shipLaunch(vec3f(1.0, 0.0, 0.0));
  let y = shipLaunch(vec3f(0.0, 1.0, 0.0));
  let z = shipLaunch(vec3f(0.0, 0.0, 1.0));
  let back = shipLaunch(vec3f(0.0, 0.0, -1.0));
  out.drift = 0.5*(z.v + back.v);
  out.turnX = x.v - out.drift;
  out.turnY = y.v - out.drift;
  out.turnZ = z.v - out.drift;
  let rest = 0.5*(z.photon + back.photon);
  out.energy = vec4f(x.photon.x, y.photon.x, z.photon.x, 0.0) + rest.x*vec4f(-1.0, -1.0, -1.0, 1.0);
  out.spin = vec4f(x.photon.y, y.photon.y, z.photon.y, 0.0) + rest.y*vec4f(-1.0, -1.0, -1.0, 1.0);
  if (shipBent() && !beside) {
    let ray = shipRay(uv);
    let off = ray.p - ship.place.xyz;
    out.bendSeat = (off - ray.d*dot(off + far*middle, ray.d))*axes/ship.place.w - out.seat;
    out.bend = ray.d*axes - shipEyeOf(uv, out).d;
  }
  let L = shipLight();
  out.sun = vec4f(L.sun, L.size);
  out.bright = L.bright;
  out.below = L.below;
  out.sky = L.sky;
  out.down = L.down;
  out.pos = shipPlace(uv);
  return out;
}
fn boxAt(p: vec3f, half: vec3f, round: f32) -> f32 {
  let q = abs(p) - half + round;
  return length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0) - round;
}
// A rod along x between two ends.
fn rodAt(p: vec3f, x0: f32, x1: f32, r: f32) -> f32 {
  let q = vec2f(length(p.yz) - r, abs(p.x - 0.5*(x0 + x1)) - 0.5*(x1 - x0));
  return min(max(q.x, q.y), 0.0) + length(max(q, vec2f(0.0)));
}
// The modules: twelve places around the axis, from the spoke's.
const SHIP_STEP = 0.52359878;
const POD_R = 0.815;
// How much of the fine relief shows: 1 near, 0 where a pixel would blur it.
// The cost follows, for what does not show is not computed.
var<private> shipFine: f32 = 0.0;
var<private> shipMid: f32 = 0.0;
var<private> shipClose: f32 = 0.0; // the relief of the shuttle, from beside it
// Farther than this from the ring or the hub, hullAt answers with a lower bound.
// The shadows widen it: their penumbra would take a bound for an obstacle.
var<private> shipBound: f32 = 0.06;
struct Slot { q: vec3f, k: i32 }
// Position in the frame of the nearest module: forward, outwards, around.
fn slotAt(p: vec3f) -> Slot {
  // By folding rather than by its angle: this is asked for at every step.
  let a = abs(p.yz);
  let k = select(0, 1, a.y > 0.26794919*a.x) + select(0, 1, a.y > a.x) + select(0, 1, a.y > 3.7320508*a.x);
  let c = array<f32, 4>(1.0, 0.8660254, 0.5, 0.0)[k];
  let s = array<f32, 4>(0.0, 0.5, 0.8660254, 1.0)[k];
  let half = select(k, 6 - k, p.y < 0.0);
  return Slot(vec3f(p.x, a.x*c + a.y*s - POD_R, (a.y*c - a.x*s)*select(-1.0, 1.0, (p.y < 0.0) == (p.z < 0.0))),
    select(half, 12 - half, p.z < 0.0)%12);
}
// 0 habitat, 1 landing pod, 2 engines.
fn slotKind(k: i32) -> i32 { return select(select(2, 1, k%2 == 1), 0, k%3 == 0); }
fn podHalf(kind: i32) -> vec3f {
  if (kind == 0) { return vec3f(0.155, 0.185, 0.108); }
  if (kind == 1) { return vec3f(0.135, 0.178, 0.102); }
  return vec3f(0.175, 0.172, 0.122);
}
// The three bells of an engine module, on its aft face.
fn bellOff(q: vec3f) -> f32 {
  return min(length(q.yz - vec2f(0.070, 0.0)), length(vec2f(q.y + 0.040, abs(q.z) - 0.054)));
}
fn podAt(q: vec3f, kind: i32) -> vec2f {
  let half = podHalf(kind);
  var d = boxAt(q, half, 0.006);
  if (d > 0.10) { return vec2f(d, 0.0); }
  var kindOf = 0.0;
  if (kind == 0) {
    d = max(d, 0.7071*(q.x + q.y) - 0.212);
    d = max(d, 0.7071*(abs(q.z) - q.y) - 0.186);
  } else if (kind == 1) {
    d = max(d, 0.5*abs(q.x) + 0.866*q.y - 0.180);
    d = max(d, 0.6*abs(q.x) + 0.8*abs(q.z) - 0.142);
  } else {
    d = max(d, 0.6*q.x + 0.8*abs(q.y) - 0.200);
    d = max(d, 0.6*q.x + 0.8*abs(q.z) - 0.172);
    // The aft face is a well with three glowing bowls.
    let well = boxAt(q - vec3f(-0.175, 0.012, 0.0), vec3f(0.045, 0.136, 0.108), 0.004);
    if (-well > d) { d = -well; kindOf = 4.0; }
    let off = bellOff(q);
    let bowl = length(vec2f(off, q.x + 0.186));
    let bell = max(max(off - 0.052, abs(q.x + 0.150) - 0.034), 0.050 - bowl);
    if (bell < d) { d = bell; kindOf = 3.0; }
    return vec2f(d, kindOf);
  }
  if (shipMid > 0.0) {
    // Two long panels sunk in the outer half of both faces.
    let face = abs(q.x) - half.x;
    let sunk = boxAt(vec3f(face, q.y - 0.060, q.z), vec3f(0.016*shipMid, 0.090, 0.080), 0.002);
    if (-sunk > d) { d = -sunk; kindOf = 4.0; }
    let lane = boxAt(vec3f(face + 0.012, q.y - 0.060, abs(q.z) - 0.039), vec3f(0.008, 0.084, 0.032), 0.002);
    if (lane < d) { d = lane; kindOf = 2.0; }
  }
  return vec2f(d, kindOf);
}
fn shipHash(p: vec2f, k: f32) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7)) + 74.7*k)*43758.5453); }
// Boxes of machinery on a flank, up to 0.004 high.
fn machinery(at: vec2f, k: f32) -> f32 {
  let g = at*vec2f(30.0, 22.0);
  let edge = 0.5 - abs(fract(g) - 0.5);
  let h = shipHash(floor(g), k);
  return 0.004*max(h - 0.45, 0.0)*1.8*smoothstep(0.06, 0.14, min(edge.x, edge.y));
}
// The winged shuttle docked nose out on each side of the hub: a flat wedge
// between two dark blades. q: along it from the hub, to its side, up its back.
// Its faces: back, belly, side wall, and the slope between back and wall.
fn shuttleFaces(q: vec3f) -> vec4f {
  return vec4f(0.98*q.z + 0.20*q.x - 0.082, -0.98*q.z + 0.06*q.x - 0.036,
    0.95*q.y + 0.20*q.x + 0.18*q.z - 0.132, 0.74*q.z + 0.65*q.y + 0.14*q.x - 0.112);
}
// The windows of its back, no two alike, on both sides of a rib: middle, half
// size. How far from the glass (negative inside), and the way along the frame.
const PANES = 7;
fn paneOf(at: vec2f) -> vec2f {
  var panes = array<vec4f, 7>(vec4f(0.302, 0.0, 0.021, 0.013), vec4f(0.256, 0.0, 0.014, 0.017),
    vec4f(0.300, 0.036, 0.018, 0.012), vec4f(0.251, 0.045, 0.015, 0.014), vec4f(0.344, 0.014, 0.012, 0.0085),
    vec4f(0.209, 0.025, 0.013, 0.015), vec4f(0.342, 0.0375, 0.0095, 0.0065));
  var best = vec2f(1e3, 0.0);
  for (var i = 0; i < PANES; i++) {
    let w = panes[i];
    let p = at - w.xy;
    if (max(abs(p.x) - w.z, abs(p.y) - w.w) > min(best.x, 0.020)) { continue; }
    // Narrower towards the nose; those of the sides lean with the hull.
    let lean = select(0.30, 0.0, i < 2);
    let e = abs(vec2f(p.x + 0.35*lean*p.y, p.y + lean*p.x)) - w.zw + vec2f(0.0, 0.22*p.x) + 0.0045;
    let d = max(length(max(e, vec2f(0.0))) + min(max(e.x, e.y), 0.0) - 0.0045, 0.75*(e.x + e.y) - 0.0012);
    if (d < best.x) { best = vec2f(d, select(p.x, p.y, e.x > e.y)); }
  }
  return best;
}
const FELT = 0.040; // length of a block of felt
fn shuttleAt(p: vec3f) -> vec2f {
  let q = vec3f(abs(p.x) - 0.165, abs(p.y), p.z);
  let f = shuttleFaces(q);
  // The corners of its nose are cut off.
  let nose = 0.62*q.x + 0.78*q.y - 0.2885;
  var d = max(max(max(f.x, f.y), max(f.z, f.w)), nose);
  if (shipClose > 0.0 && shipMid > 0.0 && d < 0.010 && q.x > 0.0) {
    if (d == f.x) {
      // The glass lies deep in frames that stand proud.
      let w = paneOf(q.xy).x;
      d += shipClose*(0.0038*smoothstep(-0.0030, 0.0, -w)*step(w, 0.0030) - 0.0012*(1.0 - smoothstep(0.0050, 0.0066, w)));
    } else if (d == f.w) {
      // Blocks of felt, sewn over the slope.
      let gap = abs(fract(q.x/FELT) - 0.5);
      d -= shipClose*0.0016*(1.0 - smoothstep(0.462, 0.490, gap))*smoothstep(0.0, 0.004, f.w - max(f.x, f.z));
    }
    d *= 0.80;
  }
  d = max(d, -q.x);
  var out = vec2f(d, 5.0);
  let blade = max(abs(0.94*q.y + 0.19*q.x + 0.30*q.z - 0.150) - 0.007,
    max(abs(q.z + 0.010 - 0.05*q.x) - 0.042 + 0.07*q.x, abs(q.x - 0.150) - 0.200));
  if (blade < d) { out = vec2f(blade, 4.0); }
  return out;
}
// The lander on each side of the spoke: three blocks bent around the hub.
fn landerAt(p: vec3f) -> f32 {
  let q = vec3f(p.x, abs(p.y), abs(p.z) - 0.205);
  var d = boxAt(q, vec3f(0.125, 0.080, 0.055), 0.004);
  d = max(d, 0.7071*(abs(q.x) + q.z) - 0.100);
  let w = q.yz - vec2f(0.075, 0.0);
  let bent = vec3f(q.x, 0.819*w.x - 0.574*w.y - 0.075, 0.574*w.x + 0.819*w.y);
  var e = boxAt(bent, vec3f(0.105, 0.085, 0.050), 0.004);
  e = max(e, 0.7071*(abs(bent.x) + bent.y) - 0.108);
  return min(d, e);
}
// The crown of the port on each side of the hub, where a shuttle docks: a collar
// and its twelve latches. Then the pair of floodlights over it, on the spoke.
const CROWN_X = 0.104;
const FLOOD = vec3f(0.084, 0.146, 0.0);
fn crownAt(p: vec3f, r: f32) -> f32 {
  let x = abs(p.x);
  var d = rodAt(vec3f(x, p.yz), CROWN_X, 0.124, 0.100);
  if (shipMid > 0.0 && d >= 0.045) {
    // From afar, room for the latches: a ray would jump over them.
    d -= 0.0125;
  } else if (shipMid > 0.0) {
    let turn = atan2(p.z, p.y)/SHIP_STEP;
    let near = (turn - round(turn))*SHIP_STEP;
    let latch = vec3f(x - 0.126, r*cos(near) - 0.078, r*sin(near));
    d = min(d, boxAt(latch, vec3f(0.010, 0.017, 0.0065), 0.002));
    // A groove between the collar and the plate that carries them.
    d = max(d, 0.003*shipMid - length(vec2f(x - 0.124, r - 0.056)));
  }
  return d;
}
fn floodAt(p: vec3f) -> f32 {
  let q = vec3f(abs(p.x), p.yz) - FLOOD;
  return boxAt(vec3f(0.94*q.x - 0.34*q.y, 0.34*q.x + 0.94*q.y, q.z), vec3f(0.030, 0.014, 0.030), 0.004);
}
// Distance to the hull, and what it is made of: 0 white hull, 1 tunnels and
// hub, 2 long panels, 3 bells, 4 dark carbon, 5 shuttles, 6 landers, 7 floodlights.
fn hullAt(p: vec3f) -> vec2f {
  let r = length(p.yz);
  var best = vec2f(1e3, 0.0);
  // The ring, or how far it is at least.
  let ring = max(abs(p.x) - 0.19, max(r - 1.01, 0.60 - r));
  if (ring > shipBound) {
    best.x = ring;
  } else {
    let slot = slotAt(p);
    let q = slot.q;
    let kind = slotKind(slot.k);
    best = podAt(q, kind);
    if (shipFine > 0.0 && best.y == 0.0 && best.x < 0.012 && kind != 2) {
      let half = podHalf(kind);
      let flank = abs(q.z) - half.z > abs(q.x) - half.x;
      if (flank && abs(q.y) < half.y - 0.020 && abs(q.x) < 0.6*half.x) { best.x -= shipFine*machinery(q.yx, f32(slot.k)); }
    }
    // Tunnels from module to module, with a round airlock halfway.
    var tube = length(vec2f(p.x, r - 0.770)) - 0.032;
    let knot = vec3f(q.x, q.y + POD_R - 0.7437, abs(q.z) - 0.1993);
    let ball = max(length(knot.yz) - 0.050, abs(knot.x) - 0.062);
    tube = min(tube, max(ball, length(knot) - 0.068));
    if (shipMid > 0.0) { tube = min(tube, max(length(knot.yz) - 0.036, abs(knot.x) - 0.080)); }
    if (tube < best.x) { best = vec2f(tube, 1.0); }
  }
  // The spoke: drums end to end, from the first module through the hub.
  let drum = abs(fract(p.y*6.4 + 0.2) - 0.5);
  var d = max(length(p.xz) - 0.050, abs(p.y - 0.17) - 0.47) + 0.016*smoothstep(0.40, 0.46, drum);
  if (d < best.x) { best = vec2f(d, 1.0); }
  // The hub and what is docked to it.
  let core = max(r - 0.36, abs(p.x) - 0.66);
  if (core > shipBound) { return vec2f(min(best.x, core), best.y); }
  d = min(rodAt(p, -0.090, 0.090, 0.088), rodAt(p, -0.175, 0.175, 0.046));
  d = min(d, boxAt(p, vec3f(0.040, 0.030, 0.170), 0.004));
  d = min(d, crownAt(p, r));
  if (d < best.x) { best = vec2f(d, 1.0); }
  d = landerAt(p);
  if (d < best.x) { best = vec2f(d, 6.0); }
  d = floodAt(p);
  if (d < best.x) { best = vec2f(d, 7.0); }
  var shuttle = shuttleAt(p);
  if (ship.lean.w > 0.0) { shuttle.x = max(shuttle.x, p.x); }
  if (shuttle.x < best.x) { best = shuttle; }
  return best;
}
struct ShipLight { sun: vec3f, size: f32, bright: vec3f, below: vec3f, sky: vec3f, down: vec3f }
// What lights it: the burning rim of the disk around the hole, and the deck of
// gas or the ocean underneath.
fn shipLight() -> ShipLight {
  let axes = shipAxes();
  let c = ship.place.xyz;
  let r = length(c);
  if (overSea()) {
    let centre = probeCenter(u.res_time_steps.z);
    let up = normalize(c - centre);
    let sun = normalize(-centre);
    let size = PLANET_SOURCE*inverseSqrt(dot(centre, centre) + PLANET_SOURCE*PLANET_SOURCE);
    let h = distance(c, centre)/u.probe.w - 1.0;
    let x = dot(up, sun);
    let gain = PLANET_SUN*(PLANET_LIGHT*144.0/max(dot(centre, centre), 1.0));
    let air = planetAmbient(x, size)*gain;
    return ShipLight(sun*axes, size, gain*planetSunlight(x, h, size), 0.35*air, air, -up*axes);
  }
  let side = select(-1.0, 1.0, c.y >= 0.0);
  // The arch of the disk stands above the hole: light falls from there.
  let sun = normalize(normalize(-c) + vec3f(0.0, 0.30*side, 0.0));
  let rim = gasTone(normalize(c)*(diskIn() + 0.5), 1.0, 0.0, 0.0).light;
  let deck = gasTone(c, 1.0, 0.0, 0.0).light;
  // As the film shows it: cream where the rim lights it, and a shade nearly
  // grey, for what it takes from the deck is mixed from the whole of the disk.
  let bright = rim*magma(0.95)*(13.0/max(r*r, 6.0));
  let below = deck*magma(0.55);
  let grey = dot(below, vec3f(0.30, 0.59, 0.11));
  return ShipLight(sun*axes, 0.42, mix(vec3f(dot(bright, vec3f(0.30, 0.59, 0.11))), bright, 0.45)*vec3f(1.0, 0.97, 0.90),
    0.34*mix(grey*vec3f(0.95, 0.95, 1.0), below, 0.10), grey*vec3f(0.030, 0.048, 0.064), vec3f(0.0, -side, 0.0)*axes);
}
// Light and transparency of the gas between the camera and the ship.
fn gasBefore(at: vec3f, photon: vec2f) -> vec4f {
  var out = vec4f(0.0, 0.0, 0.0, 1.0);
  if (overSea() || cinemaLook() < 0.5) { return out; }
  let cam = camWorld();
  let way = at - cam;
  let len = length(way);
  let top = VOLUME_DECK*max(cinemaHeightAt(cam.xz), cinemaHeightAt(at.xz));
  let span = slabInterval(cam.y, at.y, top);
  if (span.y <= span.x) { return out; }
  let tone = gasTone(cam + 0.7*way, photon.x, photon.y, u.rot2_physy.w);
  let deep = (span.y - span.x)*len;
  let steps = clamp(ceil(deep/0.06), 3.0, 12.0);
  let ds = deep/steps;
  for (var i = 0.0; i < steps; i += 1.0) {
    let s = mix(span.x, span.y, (i + 0.5)/steps);
    let p = cam + s*way;
    let R = diskR(p);
    let H = cinemaHeightAt(p.xz);
    if (R <= gasIn(diskIn()) || R >= DISK_OUT || abs(p.y) > VOLUME_DECK*H) { continue; }
    let far = s*len;
    let gas = gasAt(p, R, H, u.res_time_steps.z - far, far*pixAng());
    if (gas.x < 0.001) { continue; }
    let sigma = gas.x*gas.x*diskEnvelope(R, diskIn())*(VOLUME_SIGMA/H)*smoothstep(0.05, 0.45, far)*volumeShare(far);
    let seen = exp(-sigma*ds);
    out = vec4f(out.xyz + out.w*(1.0 - seen)*tone.light*magma(gas.y/gas.x), out.w*seen);
  }
  return out;
}
// Whether a wave, the ice or a dune stands between the camera and the ship.
fn waveBefore(way: vec3f) -> bool {
  let up = -probeNormal();
  let toHole = -normalize(probeCenter(u.res_time_steps.z));
  let axes = mat3x3f(toHole, up, normalize(cross(up, toHole)));
  let len = length(way);
  let d = way*axes/len;
  let eye = u.eye.xyz + (ship.place.xyz - u.camPos_focal.xyz - way)*axes/u.probe.w;
  let B = dot(eye, d);
  let o = eye - B*d;
  let far = B + len/u.probe.w;
  if (iceOn()) { return iceMarch(o, d, B, far, 0.0, true, 0.0).t < far - 1e-5; }
  if (sandOn()) { return sandMarch(o, d, B, far, 0.0, true, 0.0).t < far - 1e-5; }
  return planetWaveHit(o, d, B, far, 0.0, dot(o, o), u.res_time_steps.z, 1e-6) < far - 1e-5;
}
// What a point of the hull is made of, as physically based shading wants it.
struct Paint {
  albedo: vec3f, rough: f32,
  bump: vec3f, metal: f32,  // gradient of the fine relief
  lamp: vec3f,
}
// The volume noise at f cells per unit, value and gradient: its mips, then a
// fade, keep it from being finer than a pixel. Being solid, it never stretches.
fn grain(p: vec3f, f: f32, foot: f32) -> vec4f {
  let x = foot*f;
  let n = textureSampleLevel(noiseTex, skySamp, p*(f/16.0), clamp(log2(4.0*x), 0.0, 3.0));
  return mix(vec4f(0.5, 0.0, 0.0, 0.0), n, 1.0 - smoothstep(0.4, 1.3, x));
}
// The groove between plates of size 1, wide across: 1 at its bottom.
fn groove(g: vec2f, wide: vec2f) -> f32 {
  let e = (0.5 - abs(fract(g) - 0.5))/wide;
  return 1.0 - smoothstep(0.4, 1.0, min(e.x, e.y));
}
// Blankets sewn in rows of tiles around a drum: along it, around it (turns),
// its radius. Some tiles have a slot at their edge.
fn blanket(at: vec2f, r: f32, k: f32, foot: f32) -> vec2f {
  let show = 1.0 - smoothstep(0.003, 0.010, foot);
  let row = floor(at.x*36.0);
  let g = vec2f(at.x*36.0, at.y*floor(230.0*r) + 0.5*(row - 2.0*floor(0.5*row)));
  let h = shipHash(floor(g), k);
  let f = fract(g) - 0.5;
  let slot = step(0.62, h)*(1.0 - smoothstep(0.05, 0.10, abs(f.x - 0.36)))*(1.0 - smoothstep(0.20, 0.26, abs(f.y)));
  let tone = 1.0 + 0.16*(h - 0.5) - 0.28*groove(g, vec2f(0.07, 0.07)) - 0.75*slot;
  return vec2f(mix(0.90, tone, show), 0.4*(h - 0.5)*show);
}
// A joint this wide, this far away: finer than a pixel, it pales.
fn hairline(d: f32, wide: f32, foot: f32) -> f32 {
  let w = max(wide, 0.75*foot);
  return wide/w*(1.0 - smoothstep(0.35*w, w, d));
}
// A small lamp set in the hull, this far from its middle: finer than a pixel, it
// spreads over it and gives the same light.
fn lampDot(off: vec2f, size: f32, foot: f32) -> f32 {
  let wide = max(size, 0.7*foot);
  return size*size/(wide*wide)*exp(-dot(off, off)/(wide*wide));
}
// The same seen from a few metres (DET9), a disc.
fn lampDisc(off: vec2f, size: f32, foot: f32) -> f32 {
  let wide = max(size, 0.7*foot);
  return size*size/(wide*wide)*(1.0 - smoothstep(wide - 0.4*foot, wide + 0.4*foot, length(off)));
}
// The face of an engine module: a round hatch and its bolts between two vents.
// Around: how dark it is, and how much it is bare metal.
fn hatchAt(at: vec2f, half: vec2f, foot: f32) -> vec2f {
  let r = length(at);
  let soft = 0.0008 + 0.7*foot;
  let line = 1.0 - smoothstep(0.0012, 0.0012 + soft, abs(r - 0.058));
  let inner = 1.0 - smoothstep(0.0010, 0.0010 + soft, abs(r - 0.044));
  let a = atan2(at.y, at.x)*(8.0/(2.0*PI));
  let bolt = 1.0 - smoothstep(0.0020, 0.0020 + soft, length(vec2f(r - 0.051, (a - round(a))*(2.0*PI/8.0)*0.051)));
  let v = vec2f(abs(at.x) - 0.110, at.y);
  let slat = smoothstep(0.20, 0.34, abs(fract(v.x*120.0) - 0.5));
  let vent = (1.0 - smoothstep(0.0, soft, max(abs(v.x) - 0.017, abs(v.y) - 0.058)))*mix(0.55, slat, 1.0 - smoothstep(0.002, 0.005, foot));
  let bar = (1.0 - smoothstep(0.0010, 0.0010 + soft, abs(abs(at.y) - half.y + 0.022)));
  return vec2f(max(max(0.55*line, 0.40*inner), max(max(0.75*bolt, 0.72*vent), 0.40*bar)), 1.0 - smoothstep(0.056, 0.056 + soft, r));
}
// The end of the port its shuttle has left (DET9), r from its axis: the seal, the
// lamps between its guides, a round door with its bolts and wheel, and the cross
// the pilots aim at.
fn portPaint(at: vec2f, r: f32, foot: f32, base: Paint) -> Paint {
  var out = base;
  let soft = 0.0002 + 0.7*foot;
  let turn = atan2(at.y, at.x)/(2.0*PI);
  let round = mix(0.85, 1.12, grain(vec3f(90.0*r, 1.7, 0.4), 12.0, 90.0*foot).x);
  out.albedo = vec3f(0.60, 0.585, 0.54)*round;
  out.metal = 0.0;
  out.rough = 0.62;
  // The black seal, and a hoop of steel on each side of it.
  let seal = 1.0 - smoothstep(0.0016, 0.0016 + soft, abs(r - 0.0415));
  let hoop = 1.0 - smoothstep(0.0009, 0.0009 + soft, abs(abs(r - 0.0415) - 0.0029));
  out.albedo = mix(mix(out.albedo, vec3f(0.62, 0.61, 0.58), hoop), vec3f(0.022), seal);
  out.metal = 0.9*hoop;
  out.rough = mix(out.rough, 0.30, hoop);
  // Twelve lamps, one in three red, on a dark ring.
  let dark = 1.0 - smoothstep(0.0024, 0.0024 + soft, abs(r - 0.0345));
  out.albedo = mix(out.albedo, vec3f(0.050, 0.053, 0.060), dark);
  let n = floor(turn*12.0);
  let lamp = lampDisc(vec2f((turn*12.0 - n - 0.5)*(2.0*PI/12.0)*0.0345, r - 0.0345), 0.0011, foot);
  out.lamp += select(vec3f(0.9, 0.96, 1.0)*5.0, vec3f(1.0, 0.10, 0.05)*3.0, (i32(n) + 12)%3 == 0)*lamp;
  // The door.
  let gap = hairline(abs(r - 0.0300), 0.0007, foot);
  let step = hairline(abs(r - 0.0215), 0.0004, foot);
  let b = turn*16.0;
  let bolt = 1.0 - smoothstep(0.0008, 0.0008 + soft, length(vec2f(r - 0.0262, (b - floor(b) - 0.5)*(2.0*PI/16.0)*0.0262)));
  let cross = min(max(abs(at.x) - 0.0006, abs(at.y) - 0.0105), max(abs(at.y) - 0.0006, abs(at.x) - 0.0105));
  let disc = 1.0 - smoothstep(0.0128, 0.0128 + soft, r);
  out.albedo *= (1.0 - 0.85*gap)*(1.0 - 0.6*step)*(1.0 - 0.45*bolt);
  out.albedo = mix(out.albedo, vec3f(0.035, 0.037, 0.042), disc);
  out.albedo = mix(out.albedo, vec3f(0.80, 0.78, 0.70), disc*(1.0 - smoothstep(0.0, soft, cross)));
  out.albedo = mix(out.albedo, vec3f(0.80, 0.78, 0.70), 0.8*hairline(abs(r - 0.0112), 0.0003, foot));
  // Two handles across the door.
  let grip = max(abs(abs(at.y) - 0.0172) - 0.0008, abs(at.x) - 0.0075);
  let bar = 1.0 - smoothstep(0.0, soft, grip);
  out.albedo = mix(out.albedo, vec3f(0.85, 0.50, 0.06), bar);
  return out;
}
// The materials of the ship: chalky white paint gone dirty, sewn blankets, bare
// galvanised plate, brushed steel, ceramic, glass. What is finer than a pixel
// fades to its mean.
fn shipPaint(p: vec3f, kind: f32, foot: f32) -> Paint {
  let slot = slotAt(p);
  let q = slot.q;
  let k = f32(slot.k);
  let make = slotKind(slot.k);
  let near = 1.0 - smoothstep(0.002, 0.007, foot);
  let fine = 1.0 - smoothstep(0.004, 0.014, foot);
  // Stains, runs outwards from the hub, and the tooth of the paint.
  let stain = grain(p, 11.0, foot);
  let blot = grain(p + 3.7, 37.0, foot);
  let tooth = grain(p, 230.0, foot);
  let dirt = smoothstep(0.42, 0.95, 0.62*stain.x + 0.50*blot.x);
  var out = Paint(vec3f(0.80, 0.785, 0.74), 0.58 + 0.22*(blot.x - 0.5), 0.0035*blot.yzw + 0.030*tooth.yzw, 0.0, vec3f(0.0));
  if (kind == 0.0) {
    let half = podHalf(make);
    let flank = abs(q.z) - half.z > abs(q.x) - half.x;
    let at = select(q.yz, q.yx, flank);
    let run = grain(vec3f(6.0*q.z + k, 0.5*q.y, 6.0*q.x), 16.0, 6.0*foot).x;
    // Plates in rows of uneven lengths, larger on the engine modules.
    var g = at*select(vec2f(11.0, 7.5), vec2f(7.0, 4.6), make == 2) + 0.5;
    g.y = g.y*(0.75 + 0.6*shipHash(vec2f(floor(g.x), 5.0), k)) + shipHash(vec2f(floor(g.x), 1.0), k);
    let h = shipHash(floor(g), k + 3.0);
    out.albedo *= 1.0 + 0.13*fine*(h - 0.6);
    out.rough += 0.12*fine*(h - 0.5);
    // Dirt gathers along the seams.
    let e = 0.5 - abs(fract(g) - 0.5);
    let seam = min(e.x, e.y);
    out.albedo *= 1.0 - 0.16*fine*exp(-18.0*seam)*(0.4 + stain.x);
    out.albedo *= 1.0 - (0.35 + 0.35*h)*near/(1.0 + 220.0*foot)*(1.0 - smoothstep(0.004, 0.012 + 9.0*foot, seam));
    // Hairlines of smaller plates, only here and there.
    let small = at*vec2f(29.0, 21.0) + vec2f(0.0, 0.5*floor(at.x*29.0));
    let some = step(0.45, shipHash(floor(g), k + 5.0));
    out.albedo *= 1.0 - 0.30*some*(1.0 - smoothstep(0.0012, 0.0035, foot))*groove(small, vec2f(0.030, 0.022));
    out.albedo *= mix(vec3f(1.0), vec3f(0.60, 0.585, 0.56), 0.75*dirt);
    out.albedo *= 1.0 - 0.15*smoothstep(0.52, 0.85, run);
    // Small lamps that never blink, at the corners.
    let corner = vec2f(abs(select(q.z, q.x, flank)) - select(half.z, half.x, flank) + 0.020, abs(q.y) - half.y + 0.026);
    out.lamp = vec3f(0.86, 0.94, 1.0)*(9.0*lampDot(corner, 0.0032, foot)*select(step(q.y, 0.0), step(0.0, q.y), flank));
    if (make == 2 && (flank || q.x > 0.0)) {
      let hatch = hatchAt(vec2f(q.y, select(q.z, q.x, flank)), vec2f(half.y, select(half.z, half.x, flank)), foot);
      out.albedo = mix(out.albedo, vec3f(0.47, 0.475, 0.47)*(0.8 + 0.4*stain.x), 0.8*hatch.y)*(1.0 - hatch.x);
      out.metal = 0.5*hatch.y;
      out.rough = mix(out.rough, 0.45, hatch.y);
    }
    if (make < 2) {
      out.albedo = mix(out.albedo, vec3f(0.095, 0.125, 0.185)*(0.7 + 0.6*blot.x), smoothstep(-0.020, -0.014, q.y - half.y + 0.004));
      if (flank) {
        // A strip of fittings in greys, dark gaps between them.
        let lane = 1.0 - smoothstep(0.58, 0.61, abs(q.x)/half.x);
        let cell = q.yx*vec2f(30.0, 22.0);
        let tone = shipHash(floor(cell), k);
        let gap = groove(cell, vec2f(0.13, 0.10));
        out.albedo = mix(out.albedo, out.albedo*mix(0.62, (0.42 + 0.60*tone)*(1.0 - 0.75*gap), fine), lane*step(abs(q.y), half.y - 0.020));
      } else {
        // From afar the long panels are only painted on.
        let lane = max(abs(q.y - 0.060) - 0.084, abs(abs(q.z) - 0.039) - 0.032);
        out.albedo = mix(out.albedo, vec3f(0.085, 0.098, 0.125), 1.0 - smoothstep(-0.5*foot, 0.5*foot + 1e-4, lane));
        // Hatches and vents here and there on the bare part of the face.
        let cell = at*vec2f(42.0, 30.0);
        let w = vec2f(q.y + 0.105, abs(q.z) - 0.052);
        let vent = step(0.030, max(abs(w.x), abs(w.y)))*step(0.80, shipHash(floor(cell), k + 7.0))*step(q.y, -0.045)*step(abs(q.y), half.y - 0.025)*step(abs(q.z), half.z - 0.020);
        let f = abs(fract(cell) - 0.5);
        out.albedo *= 1.0 - 0.80*fine*vent*(1.0 - smoothstep(0.24, 0.30, max(1.8*f.x, 0.72*f.y)));
        // Four small windows near the hub side, some of them lit.
        let pane = max(abs(abs(w.x) - 0.011), abs(abs(w.y) - 0.011));
        let glass = 1.0 - smoothstep(0.007, 0.008 + foot, pane);
        out.albedo *= 1.0 - 0.95*glass;
        out.rough = mix(out.rough, 0.10, glass);
        out.lamp += vec3f(1.0, 0.78, 0.48)*(0.55*glass*step(0.55, shipHash(vec2f(sign(q.z), sign(w.x)), k)));
      }
    }
  } else if (kind == 1.0) {
    let r = length(p.yz);
    let beam = length(p.xz);
    out.albedo = vec3f(0.70, 0.685, 0.64)*mix(vec3f(1.0), vec3f(0.62, 0.60, 0.57), 0.8*dirt);
    out.rough = 0.72;
    if (r > 0.60 && beam > 0.056) {
      let knot = vec3f(q.x, q.y + POD_R - 0.7437, abs(q.z) - 0.1993);
      let hatch = length(knot.yz);
      if (length(knot) < 0.085 && abs(knot.x) > 0.055) {
        // The round door of an airlock: a bright rim, spokes over dark glass.
        let spoke = abs(fract(atan2(knot.y, knot.z)/(2.0*PI)*6.0) - 0.5)*hatch;
        let glass = (1.0 - smoothstep(0.024, 0.024 + 0.002 + foot, hatch))*smoothstep(0.0035, 0.005, spoke)*smoothstep(0.007, 0.009, hatch);
        out.albedo = mix(vec3f(0.62, 0.62, 0.60), vec3f(0.03, 0.035, 0.045), glass);
        out.metal = 0.6*(1.0 - glass);
        out.rough = mix(0.38, 0.10, glass);
      } else if (length(knot) > 0.070) {
        let sewn = blanket(vec2f(q.z + 1.0, atan2(p.x, r - 0.770)/(2.0*PI)), 0.040, k, foot);
        out.albedo *= sewn.x;
        out.rough += 0.3*sewn.y;
      }
    } else if (beam < 0.054) {
      let sewn = blanket(vec2f(p.y + 1.0, atan2(p.x, p.z)/(2.0*PI)), 0.055, 3.0, foot);
      out.albedo *= sewn.x;
      out.rough += 0.3*sewn.y;
      // Dark hoops around each drum, and between them a dark panel fore and aft.
      let along = abs(fract(p.y*6.4 + 0.2) - 0.5);
      let soft = 0.006 + 4.5*foot;
      let hoop = 1.0 - smoothstep(0.018, 0.018 + soft, abs(along - 0.345));
      let side = abs(p.z)/0.050;
      let slab = (1.0 - smoothstep(0.0, soft, along - 0.275))*(1.0 - smoothstep(0.0, 0.05 + 14.0*foot, side - 0.44));
      let slats = 1.0 - smoothstep(0.05, 0.12, abs(fract(side*3.2 + 0.5) - 0.5));
      out.albedo = mix(out.albedo, vec3f(0.060, 0.072, 0.092)*(1.0 + 1.6*near*slats), slab);
      out.rough = mix(out.rough, 0.42, slab);
      out.albedo = mix(out.albedo, vec3f(0.075, 0.076, 0.080), 0.9*hoop);
      // The necks between the drums are bare metal.
      let neck = smoothstep(0.40, 0.44, abs(fract(p.y*6.4 + 0.2) - 0.5));
      out.albedo = mix(out.albedo, vec3f(0.42, 0.42, 0.41), neck);
      out.metal = 0.8*neck;
      out.rough = mix(out.rough, 0.36, neck);
    } else if (abs(p.x) > CROWN_X - 0.002 && r > 0.050) {
      // The crown: a cream collar, a dark plate, steel latches and small lamps
      // between them, one white for two red.
      let turn = atan2(p.z, p.y)/SHIP_STEP;
      let soft = 0.0008 + 0.7*foot;
      let plate = smoothstep(0.060 - soft, 0.060, r)*(1.0 - smoothstep(0.089, 0.089 + soft, r))*step(0.1225, abs(p.x));
      let steel = step(0.1255, abs(p.x));
      let half = turn - 0.5 - round(turn - 0.5);
      let k12 = (i32(round(turn - 0.5)) + 24)%3;
      let tick = (1.0 - smoothstep(0.0012, 0.0012 + soft, abs(half)*SHIP_STEP*r))*step(0.089, r);
      out.albedo = mix(out.albedo*(1.0 - 0.7*tick), vec3f(0.050, 0.053, 0.060), plate);
      out.albedo = mix(out.albedo, vec3f(0.56, 0.55, 0.52), steel);
      out.metal = 0.85*steel;
      out.rough = mix(0.55, 0.30, steel);
      let off = vec2f(half*SHIP_STEP*r, r - 0.076);
      let dot = select(lampDot(off, 0.0030, foot), 0.6*lampDisc(off, 0.0032, foot), ship.lean.w > 0.0)*plate*(1.0 - steel);
      out.lamp = select(vec3f(1.0, 0.10, 0.05)*3.0, vec3f(0.9, 0.96, 1.0)*9.0, k12 == 0)*dot;
    } else {
      // The hub is machined metal, turned around its axis.
      let turned = grain(vec3f(p.x*9.0, 3.0*r, 0.5), 12.0, 9.0*foot);
      out.albedo = vec3f(0.50, 0.50, 0.49)*(0.75 + 0.5*turned.x);
      out.metal = 0.85;
      out.rough = 0.34 + 0.20*blot.x;
      if (ship.lean.w > 0.0 && p.x > 0.172 && r < 0.047) { out = portPaint(p.yz, r, foot, out); }
    }
  } else if (kind == 2.0) {
    // The radiators: four slabs a side, nearly black to shed their heat, in a
    // frame of bare metal.
    let g = vec2f(q.y - 0.060 + 0.084, q.z)*vec2f(23.8, 1.0);
    let h = shipHash(vec2f(floor(g.x), sign(q.z)), k + 11.0);
    let gap = 1.0 - smoothstep(0.02, 0.05, 0.5 - abs(fract(g.x) - 0.5));
    let band = 1.0 - smoothstep(0.022, 0.022 + 0.002 + foot, abs(q.z));
    let slab = vec3f(0.058, 0.070, 0.094)*(0.80 + 0.45*h);
    out.albedo = mix(slab, vec3f(0.34, 0.35, 0.36), max(band*0.55, near*gap))*(1.0 - 0.25*dirt);
    out.rough = 0.34 + 0.20*(blot.x - 0.5);
  } else if (kind == 3.0) {
    // A dark bell with turned rings; its bowl is beaten metal, white hot.
    let off = bellOff(q);
    // Fade the lathe marks to their mean before the spacing drops below two pixels.
    let ring = 0.5 + 0.5*cos(q.x*900.0)*(1.0 - smoothstep(0.5*PI, PI, 900.0*foot));
    out.albedo = vec3f(0.34, 0.36, 0.39)*(1.0 - 0.6*near*ring);
    out.metal = 0.9;
    out.rough = 0.32;
    let rim = clamp(0.5 + (0.049 - off)/max(foot, 1e-5), 0.0, 1.0);
    if (rim > 0.0) {
      let deep = 1.0 - smoothstep(0.0, 0.049, off);
      let beaten = 1.0 + 0.9*(blot.x - 0.5) + 0.8*(grain(p + 1.3, 75.0, foot).x - 0.5);
      out.lamp = rim*engineLight()*beaten*mix(vec3f(0.06, 0.28, 1.0), vec3f(0.72, 0.88, 1.0), smoothstep(0.05, 0.55, deep))*(0.35 + 9.0*deep*deep);
    }
  } else if (kind == 4.0 && length(p.yz) > 0.6) {
    // The wells of the engines and of the panels: matt black.
    out.albedo = vec3f(0.045, 0.050, 0.058)*(0.7 + 0.6*stain.x);
    out.rough = 0.62;
    // The walls take the light of the bowls.
    if (make == 2 && q.x < -0.1) {
      out.lamp = engineLight()*vec3f(0.006, 0.026, 0.065)*exp(-45.0*max(bellOff(q) - 0.05, 0.0));
    }
  } else if (kind == 4.0) {
    // The blades of the shuttles: a band of black ceramic between cream edges,
    // brushed along it by the heat, their ends in bare steel.
    let brush = grain(vec3f(p.x, 14.0*p.y, 14.0*p.z), 14.0, 14.0*foot);
    let along = abs(p.x) - 0.165;
    let high = p.z + 0.010 - 0.05*along;
    let half = 0.042 - 0.07*along;
    let tile = along/0.031 + 0.37;
    let h = shipHash(vec2f(floor(tile), sign(p.y)), 26.0);
    let black = 1.0 - smoothstep(-0.5*foot, 0.5*foot + 1e-4, abs(high + 0.10*half) - 0.52*half);
    let joint = hairline(0.031*(0.5 - abs(fract(tile) - 0.5)), 0.0006, foot);
    out.albedo = mix(vec3f(0.70, 0.655, 0.56)*mix(vec3f(1.0), vec3f(0.74, 0.71, 0.67), dirt), vec3f(0.050, 0.053, 0.060)*(0.7 + 0.5*brush.x + 0.4*fine*h), black);
    out.albedo *= (1.0 + 0.08*fine*(h - 0.5))*(1.0 - 0.60*joint);
    out.rough = mix(0.42, 0.50, black) + 0.20*(blot.x - 0.5);
    let tip = smoothstep(0.336 - foot, 0.336, along);
    out.albedo = mix(out.albedo, vec3f(0.42, 0.43, 0.44)*(0.75 + 0.45*brush.x), tip);
    out.metal = 0.9*tip;
    out.bump = 0.010*vec3f(0.0, brush.zw)*(1.0 - 0.5*black);
  } else if (kind == 5.0) {
    let a = vec3f(abs(p.x) - 0.165, abs(p.y), p.z);
    let f = shuttleFaces(a);
    let top = max(max(f.x, f.y), max(f.z, f.w));
    // Satin cream ceramic, in long tiles that follow the hull.
    let side = select(1.0, -1.0, p.y < 0.0);
    out.albedo = vec3f(0.74, 0.69, 0.585)*mix(vec3f(1.0), vec3f(0.74, 0.71, 0.67), 0.8*dirt);
    out.rough = 0.38 + 0.24*(blot.x - 0.5);
    out.bump = 0.0025*blot.yzw + 0.006*tooth.yzw;
    let lane = (select(a.y, a.z + 0.2, f.z == top) + 0.10*a.x)/0.031;
    let row = floor(lane);
    let run = a.x*9.0 + 3.7*shipHash(vec2f(row, side), 21.0);
    let h = shipHash(vec2f(floor(run), row*side), 22.0);
    out.albedo *= 1.0 + fine*0.10*(h - 0.6);
    let seam = max(hairline(0.031*(0.5 - abs(fract(lane) - 0.5)), 0.00055, foot), hairline((0.5 - abs(fract(run) - 0.5))/9.0, 0.00055, foot));
    out.albedo *= 1.0 - 0.72*seam;
    // Heat has browned it towards the nose.
    out.albedo *= mix(vec3f(1.0), vec3f(0.80, 0.70, 0.58), smoothstep(0.30, 0.46, a.x)*(0.35 + 0.65*stain.x));
    // The lip of the nose is of the same felt as the slopes.
    let lip = a.x + 0.55*max(a.y - 0.022, 0.0) - 0.418;
    if (f.y == top || (f.z == top && a.z < 0.012 - 0.03*a.x)) {
      // The belly: small black tiles, no two of the same age.
      let brick = floor(a.y/0.0115);
      let g = vec2f(a.x/0.0165 + 0.5*brick, select(a.y, a.z, f.z == top)/0.0115);
      let old = shipHash(floor(vec2f(g.x, g.y)), 23.0);
      let e = 0.5 - abs(fract(g) - 0.5);
      let gap = hairline(min(e.x*0.0165, e.y*0.0115), 0.0006, foot);
      out.albedo = vec3f(0.085, 0.088, 0.095)*(0.75 + fine*0.55*old + 0.35*stain.x)*(1.0 - 0.55*gap);
      out.rough = 0.52 + 0.12*fine*(old - 0.5);
    } else if (f.w == top || lip > 0.0) {
      // Ribbed felt, dark and dull: it takes the heat of the leading edges.
      let at = select(a.x, a.y + 0.5*FELT, lip > 0.0);
      let block = floor(at/FELT);
      let tone = shipHash(vec2f(block, side), 24.0);
      let across = select(a.x*0.9 + 0.45*(a.y - a.z), 0.95*a.y + 0.2*a.x, lip > 0.0);
      let rib = cos(across*2300.0 + 2.2*blot.x)*(1.0 - smoothstep(0.0007, 0.0014, foot));
      let ends = 0.5 - abs(fract(at/FELT) - 0.5);
      out.albedo = vec3f(0.215, 0.185, 0.165)*(0.80 + 0.45*tone + 0.40*(stain.x - 0.5))*(1.0 + 0.30*rib);
      let hem = select(abs(f.w - max(f.x, f.z))*1.5, lip, lip > 0.0);
      out.albedo *= 1.0 - 0.80*max(hairline(FELT*ends, 0.0030, foot), hairline(hem, 0.0011, foot));
      out.rough = 0.95;
      out.bump = 0.020*tooth.yzw;
    } else if (f.x == top) {
      let w = paneOf(a.xy);
      // Placards between the windows: an ochre label, lines of print, red marks.
      let tag = a.xy*vec2f(1.0, side) - vec2f(0.172, 0.052);
      let label = 1.0 - smoothstep(-0.5*foot, 0.5*foot + 1e-4, max(abs(tag.x) - 0.0042, abs(tag.y) - 0.0032));
      out.albedo = mix(out.albedo, vec3f(0.52, 0.36, 0.07), label);
      let print = vec2f(tag.x - 0.013, tag.y);
      let line = max(abs(print.x) - 0.0055, abs(print.y) - 0.0042);
      let ink = step(0.35, shipHash(floor(print/vec2f(0.0011, 0.0021)), 25.0))*step(0.35, fract(print.y/0.0021));
      out.albedo = mix(out.albedo, select(vec3f(0.10), vec3f(0.45, 0.06, 0.04), print.y > 0.0021), step(line, 0.0)*mix(0.30, 0.85*ink, near));
      // Black frames, riveted all along, and dark glass deep in them.
      let frame = 1.0 - smoothstep(0.0058 - 0.5*foot, 0.0058 + 0.5*foot + 1e-4, w.x);
      let glass = 1.0 - smoothstep(-0.5*foot, 0.5*foot + 1e-4, w.x + 0.0008);
      out.albedo = mix(out.albedo, vec3f(0.030, 0.031, 0.034)*(0.8 + 0.5*stain.x), frame);
      out.rough = mix(out.rough, 0.46, frame);
      let stud = length(vec2f((fract(w.y/0.0044) - 0.5)*0.0044, w.x - 0.0031));
      let rivet = (1.0 - smoothstep(0.0008, 0.0008 + 0.0002 + 0.7*foot, stud))*(1.0 - smoothstep(0.0011, 0.0022, foot));
      out.albedo = mix(out.albedo, vec3f(0.34, 0.33, 0.31), 0.8*rivet);
      out.metal = 0.7*rivet;
      out.albedo = mix(out.albedo, vec3f(0.010, 0.014, 0.019), glass);
      out.rough = mix(out.rough, 0.05, glass);
      out.bump *= 1.0 - max(glass, 0.7*frame);
      // Soot by the frames.
      out.albedo *= 1.0 - 0.22*(1.0 - frame)*(1.0 - smoothstep(0.0058, 0.016, w.x))*(0.4 + stain.x);
    }
  } else if (kind == 7.0) {
    // The floodlights: a dark housing, two lamps on its slanted face.
    out.albedo = vec3f(0.075, 0.078, 0.085)*(0.8 + 0.4*stain.x);
    out.rough = 0.48;
    let a = vec3f(abs(p.x), p.yz) - FLOOD;
    let face = 0.94*a.x - 0.34*a.y;
    let spot = length(vec2f(0.34*a.x + 0.94*a.y, abs(a.z) - 0.0145));
    let lit = step(0.0275, face)*(1.0 - smoothstep(0.0100, 0.0104 + foot, spot));
    out.lamp = vec3f(0.90, 0.96, 1.0)*(lit*(3.0 + 9.0*exp(-spot*spot*2.5e4)));
  } else {
    // The landers: bare galvanised plate, blotched, in large facets; close by,
    // smaller plates, their screws, louvres and a few portholes.
    let g = vec2f(p.x, abs(p.y))*vec2f(9.0, 8.0) + 0.5;
    let h = shipHash(floor(g), 9.0);
    out.albedo = vec3f(0.40, 0.43, 0.47)*(0.62 + 0.45*blot.x + 0.40*stain.x + 0.16*fine*(h - 0.5));
    out.albedo *= 1.0 - 0.45*near*groove(g, vec2f(0.022, 0.020));
    out.metal = 0.55;
    out.rough = 0.40 + 0.28*stain.x;
    out.bump = 0.004*blot.yzw + 0.020*tooth.yzw;
    let close = 1.0 - smoothstep(0.0012, 0.0030, foot);
    if (close > 0.0) {
      let c = vec2f(p.x, abs(p.y))*vec2f(27.0, 24.0) + 0.5;
      let cell = floor(c);
      let k2 = shipHash(cell + 40.0*vec2f(sign(p.z), 0.0), 27.0);
      let e = vec2f(0.5 - abs(fract(c.x) - 0.5), 0.5 - abs(fract(c.y) - 0.5))/vec2f(27.0, 24.0);
      let screw = length(e - vec2f(0.0042));
      var dark = 0.50*hairline(min(e.x, e.y), 0.0007, foot) + 0.45*hairline(screw, 0.0010, foot);
      let mid = (fract(c) - 0.5)/vec2f(27.0, 24.0);
      let slat = max(abs(mid.x) - 0.0125, abs(mid.y) - 0.0110);
      let louvre = step(0.80, k2)*step(slat, 0.0)*smoothstep(0.15, 0.35, abs(fract(mid.y*300.0) - 0.5));
      let port = length(mid) - 0.0075;
      let hole = step(k2, 0.10);
      let glass = hole*(1.0 - smoothstep(-0.5*foot, 0.5*foot, port));
      let ring = hole*hairline(abs(port - 0.0016), 0.0016, foot);
      out.albedo *= 1.0 + close*0.22*(k2 - 0.5);
      out.albedo *= 1.0 - close*clamp(max(dark, max(0.75*louvre, max(0.6*ring, 0.96*glass))), 0.0, 1.0);
      out.metal *= 1.0 - glass*close;
      out.rough = mix(out.rough, 0.07, glass*close);
      out.lamp = vec3f(1.0, 0.78, 0.48)*(0.40*glass*close*step(0.06, k2));
    }
  }
  out.rough = clamp(out.rough, 0.05, 1.0);
  return out;
}
// What the floodlights throw on the crown and on the back of the shuttle.
fn floodLight(p: vec3f, n: vec3f) -> vec3f {
  let side = select(-1.0, 1.0, p.x > 0.0);
  let to = vec3f(side*(FLOOD.x + 0.034), FLOOD.y - 0.004, 0.0) - p;
  let d2 = dot(to, to);
  let l = to*inverseSqrt(max(d2, 1e-8));
  let cone = smoothstep(0.15, 0.85, dot(l, vec3f(-0.94*side, 0.34, 0.0)));
  return vec3f(0.90, 0.96, 1.0)*(0.024*cone*max(dot(n, l), 0.0)/(d2 + 0.0012)*(1.0 - smoothstep(0.02, 0.09, d2)));
}
// What a ray has learnt of the hull around a point p of it, before its colour.
struct ShipLook { flat: vec3f, curv: f32, worn: f32, hollow: f32, open: f32 }
fn shipColour(p: vec3f, kind: f32, d: vec3f, foot: f32, L: ShipLight, look: ShipLook) -> vec3f {
  let flat = look.flat;
  let curv = look.curv;
  let hollow = look.hollow;
  let open = clamp(look.open, 0.0, 1.0);
  let wears = shipFine > 0.0 && kind != 3.0 && kind != 5.0;
  let worn = look.worn;
  var paint = shipPaint(p, kind, foot/max(0.28, abs(dot(flat, d))));
  if (wears) {
    paint.albedo = mix(paint.albedo, max(paint.albedo, vec3f(0.62, 0.61, 0.58)), 0.6*worn);
    paint.rough = mix(paint.rough, 0.42, 0.6*worn);
  }
  let n = normalize(flat - (paint.bump - flat*dot(paint.bump, flat)));
  // Curvature specular AA: widen the GGX lobe only on sub-pixel bevels and rims.
  paint.rough = sqrt(min(paint.rough*paint.rough + 0.14*curv, 1.0));
  let key = L.bright*open;
  let floor = clamp(0.5 + 0.5*dot(n, L.down), 0.0, 1.0);
  let around = mix(L.sky, L.below, floor*floor)*hollow;
  let dull = paint.albedo*(1.0 - paint.metal)*(key*sphereLight(dot(n, L.sun), L.size) + around);
  // GGX, lit by the point of the wide source nearest to the reflection, whose
  // size also widens the lobe.
  let v = -d;
  let r = reflect(d, n);
  let nv = max(dot(n, v), 0.03);
  let F0 = mix(vec3f(0.04), paint.albedo, paint.metal);
  let aim = dot(L.sun, r)*r - L.sun;
  let l = normalize(L.sun + aim*min(1.0, L.size/max(length(aim), 1e-4)));
  let h = normalize(l + v);
  let nl = max(dot(n, l), 0.0);
  let nh = max(dot(n, h), 0.0);
  let a = max(paint.rough*paint.rough, 0.01);
  let a1 = min(a + 0.5*L.size, 1.0);
  let den = nh*nh*(a*a - 1.0) + 1.0;
  let lobe = a*a/(den*den)*(a/a1)*(a/a1);
  let seen = 0.5/(nl*(nv*(1.0 - a) + a) + nv*(nl*(1.0 - a) + a));
  let fresnel = F0 + (1.0 - F0)*pow(1.0 - max(dot(v, h), 0.0), 5.0);
  // An edge turned away and finer than a pixel would sparkle against the light.
  let thin = smoothstep(0.0008, 0.0025, foot)*(1.0 - smoothstep(0.10, 0.60, -dot(flat, d)));
  let glint = key*fresnel*min(lobe*seen*nl, 6.0)*(1.0 - 0.92*thin);
  // The deck and the sky in reflection, blurred by the roughness (Karis' fit of
  // the integral of the lobe).
  let k = paint.rough*vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
  let fit = min(k.x*k.x, exp2(-9.28*nv))*k.x + k.y;
  let gloss = F0*(-1.04*fit + k.z) + 1.04*fit + k.w;
  let mirror = mix(L.sky, L.below, smoothstep(-0.15 - 0.6*paint.rough, 0.25 + 0.6*paint.rough, dot(r, L.down)))*hollow;
  // Against the light the disk, far wider than its middle, wraps the edges.
  let wrap = pow(1.0 - nv, 6.0)*smoothstep(0.25, 0.95, dot(d, L.sun))*hollow*(1.0 - 0.8*thin);
  let rim = L.bright*(0.30 + paint.albedo)*(0.55*wrap);
  var lamp = paint.lamp;
  if (length(p.yz) < 0.30 && paint.lamp.x < 1.0 && abs(p.x) > 0.080 && kind != 7.0) { lamp += paint.albedo*(1.0 - 0.6*paint.metal)*floodLight(p, n); }
  // The lamp of the shuttle that leaves it (DET9), beside the eye.
  if (ship.lean.w > 0.0) {
    let away = foot/pixAng();
    lamp += paint.albedo*(0.030*max(dot(n, v), 0.0)/(away*away + 0.02));
  }
  return dull + glint + rim + mirror*gloss + ship.light.xyz*lamp;
}
// The flames behind the twelve bells: thin cones of blue light, summed along
// the ray where it passes closest to each axis, smoothly occluded by the hull.
fn flames(o: vec3f, d: vec3f, begin: f32, stop: f32, cover: f32, foot: f32) -> vec3f {
  let power = engineLoad();
  let LONG = mix(0.26, 0.70, power);
  var sum = vec3f(0.0);
  let sine2 = dot(d.yz, d.yz);
  for (var m = 0; m < 4; m++) {
    // The engine modules stand 60 degrees to each side of the spoke and of its
    // opposite. A ray far from one misses its three flames.
    let c = select(-0.5, 0.5, m < 2);
    let s = select(-0.8660254, 0.8660254, m%2 == 0);
    let axis = POD_R*vec2f(c, s) - o.yz;
    let miss = axis.x*d.z - axis.y*d.y;
    if (miss*miss > 0.04*sine2) { continue; }
    // Nor does it come near them ahead of the bells or past their tips.
    let mouth = clamp(o.x + dot(axis, d.yz)/max(sine2, 1e-4)*d.x, -0.17 - LONG, -0.17);
    let aside = vec3f(mouth, POD_R*c, POD_R*s) - o;
    let gap = aside - dot(aside, d)*d;
    if (dot(gap, gap) > 0.06 + 1.5*foot*foot) { continue; }
    for (var j = 0; j < 3; j++) {
      let bell = array<vec2f, 3>(vec2f(0.070, 0.0), vec2f(-0.040, 0.054), vec2f(-0.040, -0.054))[j];
      let y = POD_R + bell.x;
      let at = vec2f(y*c - bell.y*s, y*s + bell.y*c);
      // Closest approach to the axis, kept along the flame.
      var t = dot(at - o.yz, d.yz)/max(sine2, 1e-4);
      let x = clamp(o.x + t*d.x, -0.17 - LONG, -0.17);
      t = dot(vec3f(x, at) - o, d);
      if (t < begin) { continue; }
      let vis = 1.0 - cover*smoothstep(stop - 0.6*foot, stop + 0.6*foot, t);
      if (vis < 1e-3) { continue; }
      let along = (-0.17 - x)/LONG;
      // A subpixel jet spreads over the pixel, conserving its transverse integral.
      let width = mix(0.020, 0.029, power) + 0.016*along;
      let wide = sqrt(width*width + 0.17*foot*foot);
      let off = o + t*d - vec3f(x, at);
      let glow = exp(-dot(off, off)/(wide*wide))*(1.0 - along)*(1.0 - along);
      let deep = width*width/(wide*sqrt(sine2 + 0.012));
      // White hot at the bell, then deep blue, with faint knots.
      // Fade the moving cells before Nyquist, including head-on views.
      let phaseFoot = 38.0*foot/(LONG*sqrt(max(sine2, 1e-6)));
      let detail = 1.0 - smoothstep(0.5*PI, PI, phaseFoot);
      let knots = 1.0 + detail*0.30*cos(38.0*along - 4.0*PI*ship.above.w + f32(3*m + j))*exp(-3.0*along);
      sum += mix(vec3f(0.50, 0.78, 1.0), vec3f(0.05, 0.24, 1.0), smoothstep(0.0, 0.22, along))*(vis*glow*deep*knots*(1.0 + 2.5*exp(-9.0*along)));
    }
  }
  return sum*ship.light.xyz*(5.0*engineLight());
}
fn beacons(o: vec3f, d: vec3f, begin: f32, stop: f32, cover: f32, foot: f32) -> vec3f {
  let t = ship.above.w;
  let blink = smoothstep(0.86, 0.94, fract(t*0.55));
  var spots = array<vec4f, 4>(vec4f(0.0, 0.0, 1.01, 1.0), vec4f(0.0, 0.0, -1.01, 1.0),
    vec4f(0.0, -1.01, 0.0, 0.7), vec4f(0.0, 1.01, 0.0, blink*3.0));
  var tints = array<vec3f, 4>(vec3f(0.25, 1.0, 0.45), vec3f(1.0, 0.16, 0.10), vec3f(1.0, 0.95, 0.85), vec3f(1.0, 0.97, 0.92));
  var sum = vec3f(0.0);
  for (var i = 0; i < 4; i++) {
    let s = dot(spots[i].xyz - o, d);
    if (s < begin) { continue; }
    let vis = 1.0 - cover*smoothstep(stop - 0.6*foot, stop + 0.6*foot, s - 0.03);
    if (vis < 1e-3) { continue; }
    let off = distance(o + s*d, spots[i].xyz);
    // As small as a lamp, but never finer than a pixel.
    let width = max(0.010, 0.75*foot);
    sum += tints[i]*(vis*spots[i].w*exp(-off*off/(width*width)));
  }
  return sum*ship.light.xyz*1.6;
}
// begin: where the camera is on the ray, from the point o where it passes closest
// to the centre. Beside the ship a pixel grows along the ray.
fn shipFoot(foot: f32, begin: f32, s: f32) -> f32 {
  return select(foot, max(s - begin, 0.01)*pixAng(), begin > -1.5);
}
struct ShipSample { body: vec3f, cover: f32, near: f32, left: bool }
// Follows a ray to the hull and gives its light there: how much of the pixel it
// covers and how far it is, with the edge it grazed on the way. Marching, normal,
// wear and shadow all ask for hullAt in the same loop: it is long, copied wherever
// it is called, and rays at different stages need not wait for each other.
// clear: how far from the eye nothing stands in its way (fsShipClear).
// once: a pixel that needs more than one ray is left out.
fn shipSample(o: vec3f, d: vec3f, whole: f32, begin: f32, clear: f32, once: bool, L: ShipLight) -> ShipSample {
  var out = ShipSample(vec3f(0.0), 0.0, 1e3, false);
  var foot = shipFoot(whole, begin, begin + 0.3);
  let b2 = dot(o, o);
  let R = 1.06;
  let tube = 1.02 + 2.0*foot;
  let across = max(dot(d.yz, d.yz), 1e-6);
  let mid = -dot(o.yz, d.yz)/across;
  let off = o.yz + mid*d.yz;
  let wide = tube*tube - dot(off, off);
  if (b2 >= R*R || wide <= 0.0) { return out; }
  shipMid = 1.0 - smoothstep(0.012, 0.022, foot);
  shipFine = 1.0 - smoothstep(0.004, 0.009, foot);
  shipClose = 1.0 - smoothstep(0.0014, 0.0023, foot);
  let savedMid = shipMid;
  let savedFine = shipFine;
  let half = min(sqrt(R*R - b2), mid + sqrt(wide/across));
  var s = max(max(-sqrt(R*R - b2), mid - sqrt(wide/across)), begin + clear);
  if (s >= half) { return out; }
  // Beside it, a ray may run along a whole blade.
  let beside = begin > -1.5;
  let tries = select(72, 190, beside);
  let pix = pixAng();
  // The nearest it came, and the edge it grazed (distance, place, material).
  var best = 1e3;
  var kind = 0.0;
  var graze = vec3f(1e3, 0.0, 0.0);
  var prev = vec3f(1e3, s, 0.0);
  var met = false;
  // -1 marching; 0 to 3 the normal, by the corners of a tetrahedron; 4 the point
  // itself; 5 the wear; 6 the hollows; from 7 the shadow.
  var stage = -1;
  var turn = 0;
  var p = vec3f(0.0);
  var tap = 0.0;
  var bent = 0.0;
  var along = 0.0;
  var end = 0.0;
  for (var k = 0; k < 2; k++) {
    var look = ShipLook(vec3f(0.0), 0.0, 0.0, 1.0, 1.0);
    if (k == 1) {
      // The edge in front of what it met.
      if (once || !(graze.x < 0.95*foot && graze.y < out.near - 1.5*foot)) { break; }
      p = o + graze.y*d;
      kind = graze.z;
      stage = 0;
      bent = 0.0;
    }
    loop {
      var at = p;
      let way = array<vec3f, 4>(vec3f(1.0, -1.0, -1.0), vec3f(-1.0, -1.0, 1.0), vec3f(-1.0, 1.0, -1.0), vec3f(1.0))[clamp(stage, 0, 3)];
      if (stage < 0) { at = o + select(s, out.near, met)*d; }
      else if (stage < 4) { at += tap*way; }
      else if (stage == 5) { at -= 0.006*look.flat; }
      else if (stage == 6) { at += 0.09*look.flat; }
      else if (stage > 6) { at += look.flat*0.012 + L.sun*along; }
      let hull = hullAt(at);
      let h = hull.x;
      if (stage < 0) {
        var ends = met;
        if (met) {
          out.near += h;
        } else {
          if (beside) { foot = max(s - begin, 0.01)*pix; }
          if (h > prev.x && prev.x < 0.95*foot && prev.x < graze.x) { graze = prev; }
          if (h < best) { best = h; out.near = s; kind = hull.y; }
          if (h < 0.08*foot + 1e-4) {
            best = 0.0;
            out.near += h;
            // One more look from there sets how far.
            met = true;
          } else {
            prev = vec3f(h, s, hull.y);
            s += max(h*0.96, 0.04*foot + 5e-5);
            turn++;
            ends = s > half || turn >= tries;
          }
        }
        if (!ends) { continue; }
        if (beside) { foot = shipFoot(whole, begin, out.near); }
        out.cover = 1.0 - smoothstep(0.05, 0.95, best/foot);
        foot = shipFoot(whole, begin, min(out.near, 2.0));
        out.left = once && (graze.x < 1.1*foot || (out.cover > 0.0 && (out.cover < 0.99 || kind == 3.0)));
        if (out.left || out.cover <= 0.0) { break; }
        p = o + out.near*d;
        // Close by, edges are looked for as finely as the pixels are.
        tap = max(select(0.0012, 0.0004, besideShip()), 0.8*foot);
        stage = 0;
      } else if (stage < 4) {
        look.flat += way*h;
        bent += h;
        if (stage == 3) { look.flat = normalize(look.flat); }
        stage++;
      } else if (stage == 4) {
        // The sum of the four estimates sub-pixel curvature (0 on planes).
        look.curv = clamp(abs(bent/tap), 0.0, 4.0);
        out.left = once && abs(bent/tap - 4.0*h/tap) > select(0.40, 0.35, beside);
        if (out.left) { break; }
        stage = select(6, 5, shipFine > 0.0 && kind != 3.0 && kind != 5.0);
      } else if (stage == 5) {
        // Paint wears off along the edges: a step inwards comes out again.
        look.worn = shipFine*(1.0 - smoothstep(0.30, 0.75, -h/0.006));
        stage = 6;
      } else if (stage == 6) {
        look.hollow = clamp(0.35 + 7.0*h, 0.0, 1.0);
        if (dot(look.flat, L.sun) <= -L.size) { break; }
        // Up to where it leaves the ship's sphere.
        let b = dot(p, L.sun);
        end = sqrt(max(b*b + 1.12 - dot(p, p), 0.0)) - b;
        along = 0.03 + foot;
        stage = 7;
      } else {
        // Its own shadow, softer with distance: the source is wide.
        look.open = min(look.open, 0.5 + 0.5*h/(0.35*L.size*along));
        if (look.open <= 0.0 || along > end || stage == 22) { break; }
        along += clamp(h, 0.025, 0.22);
        stage++;
      }
      if (stage == 6) {
        // The shadows need no small relief.
        shipFine = 0.0;
        shipMid = 0.0;
        shipBound = 0.09;
      } else if (stage > 6) { shipBound = max(0.06, 0.36*L.size*along); }
    }
    shipFine = savedFine;
    shipMid = savedMid;
    shipBound = 0.09;
    if (out.left || out.cover <= 0.0) { break; }
    let colour = shipColour(p, kind, d, foot, L, look);
    out.body = mix(out.body, colour, select(1.0, 1.0 - smoothstep(0.05, 0.95, graze.x/foot), k == 1));
  }
  out.body *= out.cover;
  return out;
}
// Most of a ray goes through empty space, which its neighbours cross too. So one
// thick ray goes first for each square of SHIP_BLOCK pixels, as wide as they are,
// until it comes near the hull: theirs start from there. 0 where there is none.
const SHIP_BLOCK = 8.0;
@group(1) @binding(12) var cleared: texture_2d<f32>;
fn shipClear(pixel: vec2f) -> f32 { return textureLoad(cleared, vec2i(pixel/SHIP_BLOCK), 0).x; }
@fragment fn fsShipClear(inp: ShipOut) -> @location(0) vec4f {
  let middle = inp.pos.xy*SHIP_BLOCK;
  let ray = shipEye(middle, inp);
  // How far apart the rays of the square are, at the eye and along the way.
  var apart = vec2f(0.0);
  for (var k = 0; k < 4; k++) {
    let corner = shipEye(middle + 0.5*SHIP_BLOCK*(vec2f(f32(k & 1), f32(k >> 1))*2.0 - 1.0), inp);
    apart = max(apart, vec2f(distance(corner.eye, ray.eye), distance(corner.d, ray.d)));
  }
  shipFine = 0.0;
  shipMid = 1e-6; // with the ribs that this alone brings
  shipClose = 0.0;
  let begin = dot(ray.eye, ray.d);
  let o = ray.eye - ray.d*begin;
  // Out of the sphere that holds the hull there is nothing to look for.
  let wide = 1.10 + apart.x + apart.y*max(1.10 - begin, 0.0);
  let half2 = wide*wide - dot(o, o);
  if (half2 <= 0.0) { return vec4f(1e6); }
  var t = max(-sqrt(half2) - begin, 0.0);
  let end = sqrt(half2) - begin;
  for (var i = 0; i < 64; i++) {
    // Small relief, left out here, stands less than this above the hull.
    let free = hullAt(ray.eye + t*ray.d).x - 0.012 - 1.05*(apart.x + apart.y*t);
    if (free < 0.002) { break; }
    t += 0.94*free;
    if (t > end) { return vec4f(1e6); }
  }
  return vec4f(t);
}
// Its light over the scene, and how far its hull is, for the air around it
// (fsAir): 0 where there is none.
struct ShipSeen { @location(0) light: vec4f, @location(1) hull: vec4f }
fn shipSeen(inp: ShipEye, at: vec3f, o: vec3f, d: vec3f, foot: f32, s: ShipSample, L: ShipLight) -> ShipSeen {
  let none = ShipSeen(vec4f(0.0), vec4f(0.0));
  let lamps = beacons(o, d, dot(inp.eye, d), s.near, s.cover, foot) + flames(o, d, dot(inp.eye, d), s.near, s.cover, foot);
  var body = s.body;
  if (s.cover <= 0.0 && max(lamps.x, max(lamps.y, lamps.z)) < 1e-3) { return none; }
  if (s.cover > 0.0 && overSea()) {
    body = mix(0.30*s.cover*L.sky, body, exp(-5.0*distance(at, u.camPos_focal.xyz)/u.probe.w));
  }
  if (overSea() && waveBefore(shipAxes()*(o - inp.eye)*ship.place.w)) { return none; }
  let gas = gasBefore(at, inp.photon);
  return ShipSeen(vec4f(min(s.cover*gas.xyz + gas.w*(body + lamps), vec3f(65504.0)), s.cover),
    vec4f(select(0.0, s.near - dot(inp.eye, d), s.cover > 0.5)));
}
fn lightOf(inp: ShipOut) -> ShipLight { return ShipLight(inp.sun.xyz, inp.sun.w, inp.bright, inp.below, inp.sky, inp.down); }
// Drawn twice. Here by the ray in the middle of each pixel, but for silhouette
// edges, sharp bevels and nozzle bells: moving, one ray would make them shimmer.
// Those are left out and marked (SHIP_LEFT), where csShipFind finds them.
@group(1) @binding(11) var walls: texture_2d<f32>; // the cockpit (cabin.wgsl), seen from aboard
const SHIP_LEFT = -1.0;
@fragment fn fsShip(inp: ShipOut) -> ShipSeen {
  let none = ShipSeen(vec4f(0.0), vec4f(0.0));
  if (ship.lean.w > 0.0 && textureLoad(walls, vec2i(inp.pos.xy), 0).w >= 1.0) { return none; }
  let ray = shipEye(inp.pos.xy, inp);
  let d = ray.d;
  // Where the ray passes closest to the centre.
  let begin = dot(ray.eye, d);
  let o = ray.eye - d*begin;
  if (dot(o, o) > SHIP_REACH*SHIP_REACH) { return none; }
  let s = shipSample(o, d, abs(begin)*pixAng(), begin, shipClear(inp.pos.xy), true, lightOf(inp));
  if (s.left) { return ShipSeen(vec4f(0.0), vec4f(SHIP_LEFT)); }
  // The same in the hole's space, or at the hull beside it.
  let deep = select(0.0, min(s.near, 2.0), begin > -1.5);
  let at = ship.place.xyz + shipAxes()*(o + deep*d)*ship.place.w;
  let foot = shipFoot(abs(begin)*pixAng(), begin, deep);
  return shipSeen(ray, at, o, d, foot, s, lightOf(inp));
}
// The pixels left out, by four rays around their middle (RGSS). They make thin
// lines, and a GPU draws by squares of four pixels: a quarter of its work was
// lost beside them, and each pixel followed its rays one after the other. They
// are listed instead (csShipFind), and computed side by side (csShipEdge). What
// vsShip finds is read from a uniform: carried by each ray, it doubled the time.
struct ShipCorner {
  seat: vec3f, drift: vec3f, turnX: vec3f, turnY: vec3f, turnZ: vec3f, energy: vec4f, spin: vec4f,
  bendSeat: vec3f, bend: vec3f, sun: vec4f, bright: vec3f, below: vec3f, sky: vec3f, down: vec3f, pos: vec4f,
}
struct ShipEdges { count: atomic<u32>, list: array<u32> }
struct ShipListed { count: u32, list: array<u32> }
@group(1) @binding(13) var<storage, read_write> edges: ShipEdges;
@group(1) @binding(14) var<storage, read_write> edgeGroups: array<atomic<u32>, 3>;
@group(1) @binding(15) var<storage, read> listed: ShipListed;
@group(1) @binding(16) var edgeLight: texture_storage_2d<rgba16float, write>;
@group(1) @binding(17) var edgeHull: texture_storage_2d<r32float, write>;
@group(1) @binding(18) var marks: texture_2d<f32>;
@group(1) @binding(19) var<storage, read_write> cornersOut: array<ShipCorner, 4>;
@group(1) @binding(20) var<uniform> corners: array<ShipCorner, 4>;
@compute @workgroup_size(4) fn csShipCorners(@builtin(local_invocation_index) i: u32) {
  let c = shipCorner(i);
  cornersOut[i] = ShipCorner(c.seat, c.drift, c.turnX, c.turnY, c.turnZ, c.energy, c.spin, c.bendSeat, c.bend, c.sun, c.bright, c.below, c.sky, c.down, c.pos);
  atomicStore(&edges.count, 0u);
  atomicStore(&edgeGroups[0], 0u);
  atomicStore(&edgeGroups[1], 1u);
  atomicStore(&edgeGroups[2], 1u);
}
@compute @workgroup_size(8, 8) fn csShipFind(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(marks)) || textureLoad(marks, id.xy, 0).x >= 0.0) { return; }
  let i = atomicAdd(&edges.count, 1u);
  edges.list[i] = id.x | (id.y << 16u);
  // No side of a dispatch goes further: past it, a second row.
  let row = i/EDGE_GROUP/EDGE_ROW;
  atomicMax(&edgeGroups[0], select(EDGE_ROW, i/EDGE_GROUP + 1u, row == 0u));
  atomicMax(&edgeGroups[1], row + 1u);
}
const EDGE_GROUP = 16u; // pixels, each with its four rays
const EDGE_ROW = 65535u;
struct ShipTap { body: vec3f, cover: f32, near: f32 }
var<workgroup> shipTaps: array<ShipTap, 64>;
// What vsShip gives a pixel: its corners are those of two triangles.
fn shipAt(pixel: vec2f) -> ShipOut {
  let a = corners[0];
  let to = pixel/u.res_time_steps.xy*vec2f(2.0, -2.0) + vec2f(-1.0, 1.0);
  let t = (to - a.pos.xy)/(corners[3].pos.xy - a.pos.xy);
  let first = t.x + t.y < 1.0;
  let w = select(vec4f(0.0, 1.0 - t.y, 1.0 - t.x, t.x + t.y - 1.0), vec4f(1.0 - t.x - t.y, t.x, t.y, 0.0), first);
  var out = ShipOut(vec4f(pixel, 0.0, 1.0), a.seat, a.drift, a.turnX, a.turnY, a.turnZ, a.energy, a.spin, vec3f(0.0), vec3f(0.0), a.sun, a.bright, a.below, a.sky, a.down);
  for (var k = 0; k < 4; k++) {
    out.bendSeat += w[k]*corners[k].bendSeat;
    out.bend += w[k]*corners[k].bend;
  }
  return out;
}
@compute @workgroup_size(64) fn csShipEdge(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) i: u32) {
  let taps = array<vec2f, 4>(vec2f(-0.375, -0.125), vec2f(0.125, -0.375), vec2f(0.375, 0.125), vec2f(-0.125, 0.375));
  let n = EDGE_GROUP*(EDGE_ROW*group.y + group.x) + i/4u;
  let some = n < listed.count;
  let at = listed.list[min(n, max(listed.count, 1u) - 1u)];
  let pixel = vec2u(at & 0xffffu, at >> 16u);
  let inp = shipAt(vec2f(pixel) + 0.5);
  if (some) {
    let tap = shipEye(inp.pos.xy + taps[i%4u], inp);
    let start = dot(tap.eye, tap.d);
    let s = shipSample(tap.eye - tap.d*start, tap.d, abs(start)*pixAng(), start, shipClear(inp.pos.xy), false, lightOf(inp));
    shipTaps[i] = ShipTap(s.body, s.cover, select(1e3, s.near, s.cover > 0.0));
  }
  workgroupBarrier();
  if (!some || i%4u != 0u) { return; }
  var sum = ShipSample(vec3f(0.0), 0.0, 1e3, false);
  for (var k = i; k < i + 4u; k++) {
    sum.body += 0.25*shipTaps[k].body;
    sum.cover += 0.25*shipTaps[k].cover;
    sum.near = min(sum.near, shipTaps[k].near);
  }
  let ray = shipEye(inp.pos.xy, inp);
  let d = ray.d;
  let begin = dot(ray.eye, d);
  let o = ray.eye - d*begin;
  var place = ship.place.xyz + shipAxes()*o*ship.place.w;
  let foot = distance(place, u.camPos_focal.xyz)*pixAng()/ship.place.w;
  let mine = shipFoot(foot, begin, min(sum.near, 2.0));
  if (begin > -1.5) { place += shipAxes()*d*(min(sum.near, 2.0)*ship.place.w); }
  let seen = shipSeen(ray, place, o, d, mine, sum, lightOf(inp));
  textureStore(edgeLight, pixel, seen.light);
  textureStore(edgeHull, pixel, seen.hull);
}

// The air around it (Cinema): what shows that it moves, and that the place is
// hot. A second pass over a copy of the picture: the exhaust and a thin veil of
// hot gas bend what lies behind them, and the veil glows a little. Dust and
// sparks are drawn apart, one small quad each.
@group(1) @binding(9) var hullFar: texture_2d<f32>; // ShipSeen, location 1
@group(1) @binding(10) var behind: texture_2d<f32>;
// Lengths are in radii of the ring, along axes that do not turn with it:
// forward, up, right. Speeds are per second.
fn airAxes() -> mat3x3f {
  return mat3x3f(ship.ahead.xyz, ship.above.xyz, cross(ship.ahead.xyz, ship.above.xyz));
}
// The camera as the ship sees it: a pinhole which, close to the ship, draws the
// same picture as the bent rays. Direction of a pixel: d + dx x + dy y.
struct AirEye { spot: vec3f, eye: vec3f, d: vec3f, dx: vec3f, dy: vec3f, photon: vec2f }
fn airEye() -> AirEye {
  let spot = shipSpot();
  if (spot.z == 0.0) { return AirEye(); }
  let e = 0.05*u.camPos_focal.w;
  let axes = airAxes();
  let ray = shipRay(spot.xy);
  let x = shipRay(spot.xy + vec2f(e, 0.0)).d;
  let y = shipRay(spot.xy + vec2f(0.0, e)).d;
  let eye = select(ray.p - ship.place.xyz - spot.z*ray.d, u.camPos_focal.xyz - ship.place.xyz, besideShip());
  return AirEye(spot, eye*axes/ship.place.w, ray.d*axes,
    (x/dot(x, ray.d) - ray.d)*axes/e, (y/dot(y, ray.d) - ray.d)*axes/e, ray.photon);
}
// Where that pinhole shows a point, and its depth.
fn airSeen(cam: AirEye, p: vec3f) -> vec3f {
  let q = p - cam.eye;
  let z = dot(q, cam.d);
  let miss = q/max(z, 1e-3) - cam.d;
  let xx = dot(cam.dx, cam.dx);
  let xy = dot(cam.dx, cam.dy);
  let yy = dot(cam.dy, cam.dy);
  let to = vec2f(dot(miss, cam.dx), dot(miss, cam.dy));
  return vec3f(cam.spot.xy + vec2f(to.x*yy - to.y*xy, to.y*xx - to.x*xy)/max(xx*yy - xy*xy, 1e-12), z);
}
// What the gas, a wave, the ice or a dune lets through of a point around the ship.
fn airClear(p: vec3f, photon: vec2f) -> f32 {
  let at = ship.place.xyz + airAxes()*p*ship.place.w;
  if (overSea()) { return select(1.0, 0.0, waveBefore(at - u.camPos_focal.xyz)); }
  return gasBefore(at, photon).w;
}
struct AirOut {
  @builtin(position) pos: vec4f,
  @location(0) d: vec3f,
  @location(1) clear: f32,
  @location(2) @interpolate(flat) eye: vec3f,
  @location(3) @interpolate(flat) hot: vec3f,  // glow of the veil
  @location(4) @interpolate(flat) side: vec3f, // one pixel sideways, and up, for
  @location(5) @interpolate(flat) up: vec3f,   // a ring radius of offset
}
// The veil fits in this ellipsoid, and most of the exhaust.
const AIR_AT = vec3f(-0.75, 0.0, 0.0);
const AIR_HALF = vec3f(2.05, 1.55, 1.55);
const AIR_MESH = 8u;
@vertex fn vsAir(@builtin(vertex_index) i: u32) -> AirOut {
  var out: AirOut;
  out.pos = vec4f(2.0, 2.0, 0.0, 1.0);
  let cam = airEye();
  if (cam.spot.z == 0.0) { return out; }
  let wide = u.res_time_steps.x/u.res_time_steps.y;
  let frame = vec2f(1.02*wide, 1.02);
  var low = frame;
  var high = -frame;
  for (var k = 0u; k < 8u; k++) {
    let side = vec3f(f32(k & 1u), f32((k >> 1u) & 1u), f32(k >> 2u))*2.0 - 1.0;
    let at = airSeen(cam, AIR_AT + side*AIR_HALF);
    if (at.z < 0.05) { low = -frame; high = frame; break; }
    low = min(low, at.xy);
    high = max(high, at.xy);
  }
  low = max(low, -frame);
  high = min(high, frame);
  if (low.x >= high.x || low.y >= high.y) { return out; }
  let cell = i/6u;
  let corner = array<vec2u, 6>(vec2u(0u, 0u), vec2u(1u, 0u), vec2u(0u, 1u), vec2u(0u, 1u), vec2u(1u, 0u), vec2u(1u, 1u))[i%6u];
  let uv = mix(low, high, vec2f(vec2u(cell%AIR_MESH, cell/AIR_MESH) + corner)/f32(AIR_MESH));
  let to = uv - cam.spot.xy;
  out.d = cam.d + cam.dx*to.x + cam.dy*to.y;
  out.eye = cam.eye;
  out.clear = airClear(cam.eye + out.d*(length(cam.eye)/length(out.d)), cam.photon);
  let L = shipLight();
  // The gas it runs into heats up: the colour of its embers, as bright as the
  // deck; over the ocean, vapour that the sky lights.
  out.hot = select(dot(L.below, vec3f(0.30, 0.59, 0.11))*vec3f(2.6, 0.92, 0.26) + 0.10*L.bright*vec3f(1.0, 0.62, 0.34), 0.5*L.sky + 0.02*L.bright, overSea());
  let scale = 0.5*u.res_time_steps.y/length(cam.eye);
  out.side = cam.dx*(scale/max(dot(cam.dx, cam.dx), 1e-12));
  out.up = cam.dy*(scale/max(dot(cam.dy, cam.dy), 1e-12));
  out.pos = shipPlace(uv);
  return out;
}
// How fast the gas goes by, a whole number of noise tiles in the 200 seconds
// after which the clock starts again.
const AIR_SPEED = 4.8;
fn airNoise(p: vec3f, f: f32, foot: f32) -> vec4f {
  return grain(vec3f(p.x + AIR_SPEED*ship.above.w, p.yz), f, foot);
}
@fragment fn fsAir(inp: AirOut) -> @location(0) vec4f {
  let d = normalize(inp.d);
  let at = vec2i(inp.pos.xy);
  let hull = textureLoad(hullFar, at, 0).x;
  let stop = select(hull, 1e3, hull == 0.0);
  let foot = length(inp.eye)*pixAng();
  var bend = vec3f(0.0);
  var first = 1e3;
  // The exhaust of the four engine modules, where the ray passes closest to
  // the axis of each: no steps, no bands.
  let power = engineLoad();
  let LONG = mix(1.05, 2.3, power);
  let sine2 = max(dot(d.yz, d.yz), 1e-3);
  for (var i = 0; i < 4; i++) {
    let a = ship.ahead.w + array<f32, 4>(1.0471976, 2.0943951, 4.1887902, 5.2359878)[i];
    let axis = POD_R*vec2f(cos(a), sin(a));
    let x = clamp(inp.eye.x + d.x*dot(axis - inp.eye.yz, d.yz)/sine2, -0.24 - LONG, -0.24);
    let t = dot(vec3f(x, axis) - inp.eye, d);
    if (t > stop || t < 0.1) { continue; }
    let along = (-0.24 - x)/LONG;
    let wide = 0.105 + 0.20*along;
    let p = inp.eye + t*d;
    let off = p - vec3f(x, axis);
    let much = exp(-dot(off, off)/(wide*wide))*(1.0 - along)*(1.0 - along)*(0.30 + 0.70*smoothstep(0.0, 0.20, along))*smoothstep(0.1, 0.6, t)*smoothstep(0.0, 0.3, stop - t)*(1.0 - smoothstep(-0.32, -0.19, p.x));
    if (much < 0.004) { continue; }
    bend += mix(0.20, 1.0, power)*much*(airNoise(p*vec3f(0.55, 1.0, 1.0), 9.0, foot).yzw + 0.45*airNoise(p*vec3f(0.55, 1.0, 1.0) + 3.1, 19.0, foot).yzw);
    first = min(first, t);
  }
  // The veil: a bow wave ahead of the ring, then shreds along its wake.
  var veil = 0.0;
  let o = (inp.eye - AIR_AT)/AIR_HALF;
  let v = d/AIR_HALF;
  let B = dot(o, v)/dot(v, v);
  let root = B*B - (dot(o, o) - 1.0)/dot(v, v);
  if (root > 0.0) {
    let near = max(-B - sqrt(root), 0.05);
    let far = min(-B + sqrt(root), stop);
    const STEPS = 9.0;
    let ds = (far - near)/STEPS;
    for (var i = 0.5; i < STEPS && ds > 0.0; i += 1.0) {
      let p = inp.eye + (near + i*ds)*d;
      let e = (p - AIR_AT)/AIR_HALF;
      let edge = max(1.0 - dot(e, e), 0.0);
      let r2 = dot(p.yz, p.yz);
      let front = p.x - 0.78 + 0.52*r2;
      let bow = exp(-front*front/0.050);
      let wake = (1.0 - smoothstep(-0.45, 0.05, front))*exp(0.75*min(p.x, 0.0))*exp(-3.0*(sqrt(r2) - 0.95)*(sqrt(r2) - 0.95));
      let much = edge*edge*(bow + 0.55*wake);
      if (much < 0.01) { continue; }
      let n = airNoise(p*vec3f(0.30, 1.0, 1.0), 5.0, foot);
      let m = airNoise(p*vec3f(0.22, 1.0, 1.0) + 7.7, 13.0, foot);
      veil += much*ds*smoothstep(0.42, 0.95, 0.65*n.x + 0.45*m.x);
      bend += (0.35*much*ds)*n.yzw;
      first = min(first, near + i*ds);
    }
  }
  bend *= inp.clear;
  // Among it, there is little of it before the hull.
  if (dot(inp.eye, inp.eye) < 2.25) { veil *= 0.40; }
  let size = vec2f(textureDimensions(behind));
  var shift = 0.030*vec2f(dot(bend, inp.side), -dot(bend, inp.up));
  // The hull does not spread over what lies behind it.
  let there = textureLoad(hullFar, vec2i(clamp(inp.pos.xy + shift, vec2f(0.5), size - 0.5)), 0).x;
  if (there > 0.0 && there < first + 0.3) { shift = vec2f(0.0); }
  let seen = textureSampleLevel(behind, skySamp, clamp(inp.pos.xy + shift, vec2f(0.5), size - 0.5)/size, 0.0).xyz;
  let glow = inp.clear*(1.0 - exp(-1.3*veil));
  return vec4f(min(seen*(1.0 - 0.4*glow) + inp.hot*glow, vec3f(65504.0)), 0.0);
}

// Dust that flies past, and sparks torn from the gas: a stroke each, as long as
// it goes during an instant of the eye.
const DUST = 600u;
struct DustOut {
  @builtin(position) pos: vec4f,
  @location(0) at: vec2f,
  @location(1) @interpolate(flat) light: vec3f,
  @location(2) @interpolate(flat) far: f32,
}
@vertex fn vsDust(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> DustOut {
  var out: DustOut;
  out.pos = vec4f(2.0, 2.0, 0.0, 1.0);
  let cam = airEye();
  if (cam.spot.z == 0.0) { return out; }
  const SPAN = 9.0;
  let id = f32(k);
  let spark = k%6u == 0u && !overSea();
  // It crosses the box a whole number of times in the 200 seconds.
  let turns = round(200.0/SPAN*AIR_SPEED*(1.0 + 0.6*shipHash(vec2f(id, 1.0), 0.3)));
  let run = shipHash(vec2f(id, 2.0), 0.3) + ship.above.w*turns/200.0;
  let lap = floor(run)%turns;
  let x = 3.6 - SPAN*fract(run);
  let speed = SPAN*turns/200.0;
  let r = 2.5*sqrt(shipHash(vec2f(id, lap), 0.7));
  let a = 2.0*PI*shipHash(vec2f(id, lap), 1.1);
  var p = vec3f(x, r*cos(a), r*sin(a));
  // It parts before the bow.
  let part = 0.10*exp(-2.0*(r - 0.8)*(r - 0.8))*(1.0 - smoothstep(-0.4, 1.6, x));
  p += vec3f(0.0, cos(a), sin(a))*part*sign(r - 0.8);
  let flutter = select(0.0, 0.05, spark);
  p.y += flutter*sin(5.0*x + id);
  p.z += flutter*cos(4.0*x + 1.7*id);
  let head = airSeen(cam, p);
  let tail = airSeen(cam, p + vec3f(speed*select(0.022, 0.036, spark), 0.0, 0.0));
  if (min(head.z, tail.z) < 0.15) { return out; }
  let pixel = 2.0/u.res_time_steps.y;
  let grown = select(0.0045, 0.0060, spark)*(0.45 + 1.1*pow(shipHash(vec2f(id, 3.0), 0.3), 3.0));
  let width = grown/(head.z*length(cam.dx));
  let wide = max(width, 0.8*pixel);
  let way = tail.xy - head.xy;
  let long = length(way);
  let along = select(vec2f(1.0, 0.0), way/long, long > 1e-6);
  let corner = vec2f(f32(i & 1u), f32(i >> 1u))*2.0 - 1.0;
  let uv = 0.5*(head.xy + tail.xy) + along*(corner.x*(0.5*long + wide)) + vec2f(-along.y, along.x)*(corner.y*wide);
  let L = shipLight();
  // Dust shines most against the light.
  let sight = normalize(p - cam.eye);
  let facing = dot(sight, (shipAxes()*L.sun)*airAxes());
  let tint = select(vec3f(1.0, 0.70, 0.40), vec3f(1.0), overSea());
  let lit = tint*L.bright*(0.05 + 0.55*pow(max(facing, 0.0), 6.0)) + 0.10*(L.below + L.sky);
  let heat = 0.35 + 0.65*shipHash(vec2f(id, lap), 2.3);
  let burn = ship.light.xyz*mix(vec3f(1.0, 0.26, 0.05), vec3f(1.0, 0.62, 0.24), heat)*(2.6*heat);
  let ends = (1.0 - smoothstep(2.2, 3.6, x))*smoothstep(-5.4, -2.6, x)*smoothstep(0.6, 2.4, head.z);
  // Finer than a pixel, or stretched, it is fainter by as much.
  out.light = select(lit, burn, spark)*(ends*min(width/wide, 1.0)*min(1.0, 5.0*wide/(long + wide) + 0.25));
  out.light *= airClear(p, cam.photon);
  out.far = distance(p, cam.eye);
  out.at = vec2f(corner.x, corner.y);
  out.pos = shipPlace(uv);
  return out;
}
@fragment fn fsDust(inp: DustOut) -> @location(0) vec4f {
  let hull = textureLoad(hullFar, vec2i(inp.pos.xy), 0).x;
  if (hull > 0.0 && hull < inp.far) { return vec4f(0.0); }
  let across = max(1.0 - inp.at.y*inp.at.y, 0.0);
  let along = max(1.0 - inp.at.x*inp.at.x, 0.0);
  return vec4f(inp.light*(across*across*along), 0.0);
}
