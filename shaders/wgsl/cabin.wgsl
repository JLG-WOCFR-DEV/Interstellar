// The cockpit of the ship: what surrounds the camera aboard it. Appended to
// scene.wgsl and ship.wgsl as a module of its own and drawn over the scene,
// which shows through its windows: every ray outside is still Kerr's.
//
// Lengths are in metres, x forward, y up, z to the right, from the eye level of
// the pilots. ship.place holds the eye: where in the hole's space, and how far
// behind the glass.
struct CabinOut {
  @builtin(position) pos: vec4f,
  @location(0) d: vec3f,
  // What comes in by the windows (shipLight), the same all over.
  @location(1) @interpolate(flat) sun: vec4f,
  @location(2) @interpolate(flat) bright: vec3f,
  @location(3) @interpolate(flat) below: vec3f,
}
const GLASS_X = 1.95;
@vertex fn vsCabin(@builtin(vertex_index) i: u32) -> CabinOut {
  var out: CabinOut;
  let wide = u.res_time_steps.x/u.res_time_steps.y;
  let uv = (vec2f(f32(i & 1u), f32(i >> 1u))*2.0 - 1.0)*vec2f(wide, 1.0)*1.02;
  let camRot = mat3x3f(u.rot0_sky.xyz, u.rot1_physx.xyz, u.rot2_physy.xyz);
  out.d = (camRot*vec3f(uv, -u.camPos_focal.w))*shipAxes();
  let L = shipLight();
  out.sun = vec4f(L.sun, L.size);
  out.bright = L.bright;
  out.below = L.below;
  out.pos = shipPlace(uv);
  return out;
}
// The walls: flat panels, each the inside of a plane. The windows are holes in
// some of them, as far from every neighbouring plane: pillars of even width.
const WALL_FRONT = vec4f(0.84990, 0.52694, 0.0, 1.6692);   // windshield
const WALL_FLANK = vec4f(0.60030, 0.42021, 0.68034, 1.7430); // its two sides
const WALL_SIDE = vec4f(0.10025, 0.16040, 0.98195, 1.4600);
const WALL_ROOF = vec4f(0.11915, 0.99288, 0.0, 0.9100);
const WALL_CORNER = vec4f(0.05007, 0.72107, 0.69104, 1.3200);
const WALL_NOSE = vec4f(0.94386, -0.33035, 0.0, 2.1284);   // under the windshield
const WALL_FLOOR = vec4f(0.0, -1.0, 0.0, 1.1500);
const WALL_KEEL = vec4f(0.0, -0.70014, 0.71400, 1.4600);
const WALL_BACK = vec4f(-1.0, 0.0, 0.0, 2.3000);
const CABIN_THICK = 0.050;
fn beyond(q: vec3f, wall: vec4f) -> f32 { return dot(wall.xyz, q) - wall.w; }
struct Wall { far: f32, glass: f32 }
// How far beyond the walls (negative inside), and the distance to the edge of
// the nearest window, negative within it.
fn wallAt(p: vec3f) -> Wall {
  let q = vec3f(p.xy, abs(p.z));
  let front = beyond(q, WALL_FRONT);
  let flank = beyond(q, WALL_FLANK);
  let side = beyond(q, WALL_SIDE);
  let roof = beyond(q, WALL_ROOF);
  let corner = beyond(q, WALL_CORNER);
  let far = max(max(max(front, flank), max(side, roof)), max(max(corner, beyond(q, WALL_NOSE)), max(max(-1.15 - q.y, beyond(q, WALL_KEEL)), -2.30 - q.x)));
  // Windshield, its sides, a port on each side, two panes in the roof: each
  // runs through its own panel only.
  let sill = -0.262 - q.y;
  let a = max(max(max(flank, roof) + 0.040, sill), -0.10 - front);
  let b = max(max(max(front + 0.040, side + 0.060), max(corner + 0.050, sill + 0.25*(q.z - 0.85))), -0.10 - flank);
  let c = max(max(max(flank, corner) + 0.10, max(-0.17 - q.y, 0.10 - q.x + 0.35*q.y)), -0.10 - side);
  let e = max(max(max(front + 0.12, corner + 0.09), max(0.52 - q.x, 0.055 - q.z)), -0.10 - roof);
  return Wall(far, min(min(a, b), min(c, e)));
}
// The panel a point of the walls belongs to: 0 across the cabin, 1 the sides,
// 2 the back, 3 the floor, 4 the rest.
fn panelOf(p: vec3f) -> i32 {
  let q = vec3f(p.xy, abs(p.z));
  if (q.x < -2.28) { return 2; }
  if (q.y < -1.13) { return 3; }
  if (beyond(q, WALL_SIDE) > -0.02) { return 1; }
  return select(4, 0, max(beyond(q, WALL_FRONT), beyond(q, WALL_FLANK)) > -0.02);
}
// Where a straight way from inside meets the walls.
fn wallExit(p: vec3f, l: vec3f) -> f32 {
  var s = 1e3;
  let mirror = vec3f(1.0, 1.0, -1.0);
  for (var i = 0; i < 2; i++) {
    let q = select(p, p*mirror, i == 1);
    let d = select(l, l*mirror, i == 1);
    for (var k = 0; k < 9; k++) {
      let wall = CABIN_WALL[k];
      let speed = dot(wall.xyz, d);
      if (speed > 1e-4) { s = min(s, (wall.w - dot(wall.xyz, q))/speed); }
    }
  }
  return max(s, 0.0);
}
const CABIN_WALL = array<vec4f, 9>(WALL_FRONT, WALL_FLANK, WALL_SIDE, WALL_ROOF, WALL_CORNER, WALL_NOSE, WALL_FLOOR, WALL_KEEL, WALL_BACK);
fn turned(p: vec2f, a: f32) -> vec2f {
  let c = cos(a);
  let s = sin(a);
  return vec2f(c*p.x + s*p.y, c*p.y - s*p.x);
}
// The instrument panel: height along its leaning face, and depth into it.
fn panelAt(p: vec3f) -> vec2f {
  let q = p.xy - vec2f(1.66, -0.36);
  return vec2f(dot(q, vec2f(0.399, 0.917)), dot(q, vec2f(0.917, -0.399)));
}
// Distance to what is aboard, and what it is made of: 0 padded walls, 1 frames
// of the windows, 2 instrument panel, 3 dark metal, 4 seats, 5 pedestal,
// 6 overhead panel, 7 rubber, 8 pipes, 9 hatch.
fn cabinAt(p: vec3f) -> vec2f {
  let wall = wallAt(p);
  let q = vec3f(p.xy, abs(p.z));
  // The frames stand out of the walls.
  var best = vec2f(max(-wall.far, -wall.glass), 0.0);
  let frame = max(max(-wall.far - 0.022, -wall.glass), wall.glass - 0.042);
  if (frame < best.x || max(wall.far - 0.008, 0.044 - wall.glass) > 0.0) { best = vec2f(min(best.x, frame), 1.0); }
  // Ribs across the cabin behind the pilots.
  let rib = max(-wall.far - 0.045, abs(abs(p.x + 0.95) - 0.55) - 0.035);
  if (rib < best.x) { best = vec2f(rib, 3.0); }
  var d: f32;
  if (p.x > 0.25 && p.y < 0.0) {
    // The panel, its hood, and the pedestal between the seats.
    let at = panelAt(p);
    d = max(max(-at.y, p.y + 0.335), max(q.z - 1.32, at.x - 0.02));
    // The three bays of the instruments are a little sunk.
    let bay = max(max(abs(q.z - 0.56) - 0.40, abs(at.x + 0.18) - 0.15), at.y - 0.018);
    let mid = max(max(q.z - 0.125, abs(at.x + 0.18) - 0.15), at.y - 0.018);
    d = max(d, -min(bay, mid));
    if (d < best.x) { best = vec2f(d, 2.0); }
    d = boxAt(p - vec3f(1.78, -0.318 + 0.03*q.z*q.z, 0.0), vec3f(0.24 - 0.05*q.z*q.z, 0.020, 1.34), 0.014);
    if (d < best.x) { best = vec2f(d, 7.0); }
    let top = vec2f(dot(p.xy - vec2f(0.95, -0.66), vec2f(-0.15, 0.989)), 0.0);
    d = max(max(top.x, q.z - 0.135), max(abs(p.x - 0.96) - 0.54, -1.2 - p.y));
    if (d < best.x) { best = vec2f(d, 5.0); }
    // Two levers on it, and a grip in front of each pilot.
    let lever = p - vec3f(0.98, -0.600, 0.0);
    let arm = vec3f(turned(lever.xy, 0.35), abs(lever.z) - 0.045);
    d = min(boxAt(arm, vec3f(0.009, 0.075, 0.005), 0.003), length(vec3f(arm.x, 0.0, 0.0) + vec3f(0.0, arm.y - 0.085, max(abs(arm.z) - 0.018, 0.0))) - 0.018);
    let grip = vec3f(turned(p.xy - vec2f(1.10, -0.56), -0.30), q.z - 0.68);
    let stem = boxAt(grip - vec3f(0.0, -0.16, 0.0), vec3f(0.016, 0.16, 0.016), 0.012);
    let yoke = max(abs(length(vec2f(grip.y - 0.005, grip.z)*vec2f(1.35, 1.0)) - 0.105) - 0.015, abs(grip.x) - 0.017);
    d = min(d, min(stem, max(yoke, -grip.y - 0.055)));
    if (d < best.x) { best = vec2f(d, 7.0); }
  } else {
    best.x = min(best.x, max(0.41 - p.x, p.y + 0.28));
  }
  // The seats: a shell, cushions, a headrest on two rods.
  let s = vec3f(turned(p.xy - vec2f(0.36, -0.36), 0.16), q.z - 0.68);
  let near = boxAt(s, vec3f(0.62, 0.86, 0.32), 0.0);
  if (near < best.x) {
    if (near > 0.05) { best.x = near; } else {
      let taper = 0.225 - 0.10*smoothstep(0.10, 0.46, s.y);
      d = boxAt(s - vec3f(-0.035, 0.0, 0.0), vec3f(0.030, 0.44, taper), 0.028);
      if (d < best.x) { best = vec2f(d, 3.0); }
      let pad = boxAt(s - vec3f(0.030, 0.0, 0.0), vec3f(0.045, 0.40, 0.75*taper), 0.040);
      let wing = boxAt(vec3f(s.x - 0.075, s.y + 0.03, abs(s.z) - 0.93*taper), vec3f(0.075, 0.30, 0.026), 0.024);
      let head = boxAt(s - vec3f(0.005, 0.615, 0.0), vec3f(0.050, 0.095, 0.125), 0.045);
      let under = boxAt(s - vec3f(0.30, -0.46, 0.0), vec3f(0.30, 0.070, 0.225), 0.050);
      d = min(min(pad, wing), min(head, under));
      if (d < best.x) { best = vec2f(d, 4.0); }
      d = max(length(vec2f(s.x + 0.015, abs(s.z) - 0.055)) - 0.010, abs(s.y - 0.49) - 0.09);
      d = min(d, boxAt(vec3f(s.x - 0.20, s.y + 0.17, abs(s.z) - 0.275), vec3f(0.20, 0.022, 0.030), 0.018));
      if (d < best.x) { best = vec2f(d, 3.0); }
    }
  }
  // Overhead panel between the roof panes and the eyes.
  if (p.y > 0.3) {
    let over = vec3f(turned(p.xy - vec2f(0.12, 0.80), -0.20), p.z);
    d = boxAt(over, vec3f(0.36, 0.065, 0.30), 0.012);
    if (d < best.x) { best = vec2f(d, 6.0); }
    // Pipes along the corners of the ceiling, held by clamps.
    let tube = q.yz - vec2f(0.720, 0.955);
    d = min(length(tube) - 0.020, length(tube - vec2f(-0.050, 0.046)) - 0.014);
    d = max(d, p.x - 0.75);
    let clamp = max(boxAt(vec3f(0.0, tube - vec2f(-0.022, 0.022)), vec3f(1.0, 0.055, 0.045), 0.01), abs(fract(p.x*1.7) - 0.5)/1.7 - 0.016);
    d = min(d, max(clamp, p.x - 0.75));
    if (d < best.x) { best = vec2f(d, 8.0); }
  } else {
    best.x = min(best.x, 0.62 - p.y);
  }
  // The hatch at the back.
  if (p.x < -1.9) {
    let r = length(p.yz - vec2f(-0.10, 0.0));
    let turn = abs(fract(atan2(p.y + 0.10, p.z)/(2.0*PI)*8.0) - 0.5)/8.0*2.0*PI*r;
    d = boxAt(vec3f(r - 0.60, p.x + 2.27, 0.0), vec3f(0.045, 0.050, 1.0), 0.015);
    d = min(d, max(r - 0.56, p.x + 2.265));
    d = min(d, boxAt(vec3f(r - 0.60, p.x + 2.23, turn), vec3f(0.060, 0.035, 0.028), 0.010));
    let wheel = length(vec2f(r - 0.15, p.x + 2.17)) - 0.013;
    d = min(min(d, wheel), max(max(turn - 0.009, r - 0.15), abs(p.x + 2.17) - 0.009));
    d = min(d, max(r - 0.035, abs(p.x + 2.22) - 0.06));
    if (d < best.x) { best = vec2f(d, 9.0); }
  } else {
    best.x = min(best.x, p.x + 2.12);
  }
  return best;
}
fn cabinNormal(p: vec3f, e: f32) -> vec3f {
  let k = vec2f(1.0, -1.0);
  return normalize(k.xyy*cabinAt(p + e*k.xyy).x + k.yyx*cabinAt(p + e*k.yyx).x
    + k.yxy*cabinAt(p + e*k.yxy).x + k.xxx*cabinAt(p + e*k.xxx).x);
}
// What stands in the way of the light, roughly: seats, panel, overhead panel.
fn bulkAt(p: vec3f) -> f32 {
  let s = vec3f(turned(p.xy - vec2f(0.36, -0.36), 0.16), abs(p.z) - 0.68);
  let seat = min(boxAt(s - vec3f(0.01, 0.0, 0.0), vec3f(0.08, 0.46, 0.21), 0.05), boxAt(s - vec3f(0.005, 0.615, 0.0), vec3f(0.050, 0.095, 0.125), 0.045));
  let desk = max(max(-panelAt(p).y, p.y + 0.30), p.x - 2.1);
  return min(min(seat, desk), boxAt(vec3f(turned(p.xy - vec2f(0.12, 0.80), -0.20), p.z), vec3f(0.36, 0.065, 0.30), 0.012));
}
// How much of a wide source in that direction gets in by the windows. The cabin
// is convex: a straight way leaves it at one place, through glass or not.
fn windowLight(p: vec3f, l: vec3f, soft: f32) -> f32 {
  let end = wallExit(p, l);
  var open = clamp(0.5 - wallAt(p + (end + 0.01)*l).glass/(soft*max(end, 0.05)), 0.0, 1.0);
  if (open <= 0.0) { return 0.0; }
  var s = 0.05;
  for (var i = 0; i < 9; i++) {
    let near = bulkAt(p + s*l);
    open = min(open, 0.5 + near/(soft*s));
    if (open <= 0.0) { return 0.0; }
    s += clamp(near, 0.05, 0.60);
    if (s > end) { break; }
  }
  return open;
}
// A thin line at distance d from its axis, in the units of foot.
fn stroke(d: f32, wide: f32, foot: f32) -> f32 {
  // Overlap of the stroke and the pixel, including strokes narrower than a pixel.
  let px = max(foot, 1e-5);
  return clamp((0.5*(wide + px) - abs(d))/px, 0.0, min(wide/px, 1.0));
}
const INK_AMBER = vec3f(1.0, 0.50, 0.12);
const INK_BLUE = vec3f(0.30, 0.66, 1.0);
const INK_PALE = vec3f(0.75, 0.88, 1.0);
const INK_GREEN = vec3f(0.35, 1.0, 0.55);
// Rows of figures, as small blocks that change now and then.
fn figures(at: vec2f, cells: vec2f, t: f32, k: f32, foot: f32) -> f32 {
  let g = at*cells;
  let c = floor(g);
  let f = abs(fract(g) - 0.5);
  let on = step(0.42, shipHash(c + vec2f(0.0, 17.0*floor(t*(0.2 + shipHash(vec2f(c.y, 2.0), k)))), k))*step(c.x, 2.0 + 6.0*shipHash(vec2f(c.y, 5.0), k));
  let px = foot*cells;
  let show = 1.0 - smoothstep(0.25, 0.75, max(px.x, px.y));
  return mix(0.22, on*stroke(f.x, 0.72, px.x)*stroke(f.y, 0.60, px.y), show);
}
// What a screen shows: a from -1 to 1 up it, and as much across.
fn screen(kind: i32, a: vec2f, wide: f32, t: f32, foot: f32) -> vec3f {
  var c = vec3f(0.006, 0.010, 0.016);
  let r = length(a);
  if (kind == 0) {
    // The hole, its orbits, and the ship on its own.
    let turn = atan2(a.y*1.6, a.x);
    let tilt = length(a*vec2f(1.0, 1.6));
    c += INK_AMBER*(0.9*stroke(r - 0.17, 0.030, foot) + 0.35*exp(-9.0*max(r - 0.17, 0.0))*step(0.17, r));
    c += INK_BLUE*(0.35*stroke(tilt - 0.52, 0.012, foot) + 0.30*stroke(tilt - 1.18, 0.012, foot));
    let ship = 0.6 + 0.11*t;
    let lag = fract((ship - turn)/(2.0*PI));
    c += INK_PALE*stroke(tilt - 0.86, 0.020, foot)*(0.25 + 0.75*exp(-3.0*lag));
    let dot = a - 0.86*vec2f(cos(ship), sin(ship)/1.6);
    c += INK_PALE*(1.0 - smoothstep(0.045, 0.055 + foot, length(dot)));
    c += INK_AMBER*0.5*figures(vec2f(a.x + wide - 0.06, a.y + 0.94)*vec2f(1.0, 1.0), vec2f(9.0, 8.0), t, 3.0, foot)*step(a.x, -wide + 0.85)*step(a.y, -0.55);
  } else if (kind == 1) {
    // Attitude: horizon and ladder, rolling with the ship.
    let b = turned(a, 2.0*cross(ship.ahead.xyz, ship.above.xyz).y) - vec2f(0.0, -4.0*(ship.ahead.y + 0.045));
    c += mix(vec3f(0.050, 0.020, 0.007), vec3f(0.006, 0.022, 0.052), smoothstep(-foot, foot, b.y));
    c += INK_PALE*0.8*stroke(b.y, 0.022, foot);
    let rung = abs(fract(b.y/0.28 + 0.5) - 0.5)*0.28;
    c += INK_PALE*0.45*stroke(rung, 0.014, foot)*step(abs(b.x), 0.16 + 0.10*step(0.5, fract(b.y/0.56 + 0.25)))*step(abs(b.y), 0.80);
    c += INK_AMBER*(stroke(abs(a.y) + 0.0, 0.034, foot)*step(abs(abs(a.x) - 0.42), 0.16) + (1.0 - smoothstep(0.030, 0.050, r)));
  } else if (kind == 2) {
    // Traces that run across.
    for (var i = 0; i < 3; i++) {
      let k = f32(i);
      let x = a.x*3.0 + 0.7*t*(0.6 + 0.3*k);
      let y = 0.55 - 0.52*k + 0.13*sin(x*(1.7 + k)) + 0.07*sin(x*(4.3 + 1.7*k) + k);
      c += mix(INK_GREEN, INK_BLUE, 0.5*k)*(0.75*stroke(a.y - y, 0.026, foot) + 0.10*(1.0 - smoothstep(0.0, 0.35, y - a.y))*step(a.y, y));
    }
    let grid = min(abs(fract(a.x*2.5) - 0.5)/2.5, abs(fract(a.y*2.5) - 0.5)/2.5);
    c += INK_BLUE*0.07*stroke(grid, 0.012, foot);
  } else {
    // Columns of figures and bars.
    let left = 1.0 - smoothstep(-0.5*foot, 0.5*foot, a.x);
    c += INK_PALE*0.55*figures(vec2f(a.x + wide - 0.10, a.y + 1.0), vec2f(8.0, 6.0), t, 8.0, foot)*left;
    let row = floor((a.y + 1.0)*4.0);
    let level = 0.25 + 0.55*shipHash(vec2f(row, 3.0), 4.0) + 0.10*sin(t*(0.3 + 0.2*row) + 9.0*row);
    let width = level*(wide - 0.16);
    let bar = stroke(a.x - 0.08 - 0.5*width, width, foot)*stroke(fract((a.y + 1.0)*4.0) - 0.5, 0.52, 4.0*foot);
    c += mix(INK_GREEN, INK_AMBER, step(0.72, level))*0.42*bar;
  }
  let edge = max(abs(a.x) - wide, abs(a.y) - 1.0);
  return c*(1.0 - smoothstep(-0.06, 0.0, edge));
}
// Rows of switches and lamps on a flat panel: relief shade, and their light.
struct Keys { shade: f32, lamp: vec3f }
fn keysAt(at: vec2f, k: f32, t: f32, foot: f32) -> Keys {
  let c = floor(at);
  let f = fract(at) - 0.5;
  // In blocks of six by four, some of them blank.
  let block = floor(at/vec2f(7.0, 5.0));
  let inside = c - block*vec2f(7.0, 5.0);
  let blank = step(5.5, inside.x) + step(3.5, inside.y) + step(shipHash(block, k + 2.0), 0.14);
  if (blank > 0.0) { return Keys(1.0, vec3f(0.0)); }
  let h = shipHash(c, k);
  let show = 1.0 - smoothstep(0.10, 0.45, foot);
  let round = length(f);
  let square = max(abs(f.x) - 0.30, abs(f.y) - 0.24);
  let form = select(square, round - 0.19, h > 0.55);
  let rim = 1.0 - smoothstep(0.0, 0.10 + foot, abs(form));
  let blink = select(1.0, step(0.5, fract(t*0.7 + h*9.0)), h > 0.965);
  let lit = step(0.80, h)*(1.0 - smoothstep(-0.06, 0.02 + foot, form))*blink;
  let tint = select(select(INK_AMBER, INK_GREEN, h > 0.90), select(vec3f(1.0, 0.12, 0.06), INK_PALE, h > 0.94), h > 0.93);
  return Keys(mix(0.80, (1.0 - 0.55*rim)*select(1.0, 1.9, form < 0.0 && h < 0.35), show), tint*mix(0.045, lit, show));
}
struct Stuff { albedo: vec3f, rough: f32, metal: f32, bump: vec3f, lamp: vec3f }
// Quilted cloth: rows of pads sewn to the walls.
fn quilt(at: vec2f, foot: f32) -> vec3f {
  let f = fract(at) - 0.5;
  let e = 0.5 - abs(f);
  let show = 1.0 - smoothstep(0.05, 0.30, foot);
  let seam = smoothstep(0.0, 0.10, min(e.x, e.y));
  return vec3f(-f*(1.0 - smoothstep(0.02, 0.35, min(e.x, e.y))), mix(0.92, 0.50 + 0.50*seam, show))*vec3f(show, show, 1.0);
}
// The noise is cut askew: along its cells its squares would show on flat walls.
const ASKEW = mat3x3f(vec3f(2.0, 2.0, -1.0)/3.0, vec3f(-1.0, 2.0, 2.0)/3.0, vec3f(2.0, -1.0, 2.0)/3.0);
fn cabinStuff(p: vec3f, kind: f32, n: vec3f, foot: f32, t: f32) -> Stuff {
  let q = ASKEW*p;
  let blot = grain(q + 3.7, 6.0, foot);
  let tooth = grain(q, 60.0, foot);
  let wear = grain(q + 9.1, 19.0, foot).x;
  var out = Stuff(vec3f(0.42, 0.40, 0.36)*(0.86 + 0.28*blot.x), 0.80, 0.0, 0.012*(tooth.yzw*ASKEW), vec3f(0.0));
  let wall = wallAt(p);
  if (kind == 0.0) {
    // Pads on the walls, along the cabin and around it.
    let panel = panelOf(p);
    let back = panel == 2;
    let upright = back || panel == 1;
    let round = select(p.z, p.y, upright || panel == 0);
    let pad = quilt(vec2f(select(p.x, p.z + 0.06, back)*3.1 + 0.2, round*4.2 + 0.31), foot*4.0);
    out.albedo *= pad.z;
    out.bump += 0.55*(pad.x*select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), back) + pad.y*select(vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 0.0), upright));
    if (panel == 3) { out.albedo = vec3f(0.10, 0.10, 0.105)*(0.8 + 0.4*wear); out.rough = 0.6; }
  } else if (kind == 1.0) {
    // Painted metal worn at the edges, a black seal by the glass, bolts.
    out.albedo = vec3f(0.23, 0.235, 0.24)*(0.80 + 0.40*wear);
    out.rough = 0.42 + 0.25*blot.x;
    out.metal = 0.35;
    let along = select(p.y, p.z, abs(n.z) < 0.35 && abs(p.y + 0.27) < 0.10);
    let bolt = length(vec2f((fract(along/0.105) - 0.5)*0.105, wall.glass - 0.030));
    let show = 1.0 - smoothstep(0.002, 0.007, foot);
    out.albedo *= 1.0 + show*(0.55*(1.0 - smoothstep(0.0050, 0.0070, bolt)) - 0.75*stroke(bolt - 0.0078, 0.003, foot));
    out.albedo = mix(out.albedo, vec3f(0.014), 1.0 - smoothstep(0.012, 0.014 + foot, wall.glass));
    out.albedo = mix(out.albedo, vec3f(0.44, 0.43, 0.41), 0.7*show*smoothstep(0.036, 0.040, wall.glass)*smoothstep(0.35, 0.75, wear));
  } else if (kind == 2.0) {
    let at = panelAt(p);
    out.albedo = vec3f(0.150, 0.155, 0.162)*(0.85 + 0.3*wear);
    out.rough = 0.55;
    out.metal = 0.2;
    if (at.y > 0.004) {
      // Screens in their bays: two for each pilot, one for both.
      let up = (at.x + 0.18)/0.128;
      let side = abs(p.z);
      let right = p.z > 0.0;
      var a = vec2f(p.z/0.128, up);
      var wide = 0.86;
      var kind = 3;
      if (side > 0.14) {
        let inner = side < 0.56;
        a.x = (p.z - sign(p.z)*select(0.765, 0.355, inner))/0.128;
        wide = 1.28;
        kind = select(select(2, 3, right), select(1, 0, right), inner);
      }
      let edge = max(abs(a.x) - wide, abs(a.y) - 1.0);
      if (edge < 0.0) {
        out.lamp = 0.9*screen(kind, a, wide, t, foot/0.128);
        out.albedo = vec3f(0.012);
        out.rough = 0.12;
        out.bump = vec3f(0.0);
      }
    } else {
      let keys = keysAt(vec2f(p.z, at.x)*vec2f(30.0, 34.0), 2.0, t, foot*34.0);
      let row = step(-0.028, at.x) + step(at.x, -0.352)*step(-0.46, at.x);
      let on = row*step(abs(p.z), 1.24);
      out.albedo *= mix(1.0, keys.shade, on);
      out.lamp = 0.55*on*keys.lamp;
    }
  } else if (kind == 3.0) {
    out.albedo = vec3f(0.150, 0.152, 0.158)*(0.75 + 0.5*wear);
    // The shells of the seats: a sunk plate, screws, a pocket.
    let s = vec3f(turned(p.xy - vec2f(0.36, -0.36), 0.16), abs(p.z) - 0.68);
    if (n.x < -0.6 && p.x > -0.3) {
      let plate = max(abs(s.y - 0.02) - 0.34, abs(s.z) - 0.150);
      let screw = length(vec2f(abs(s.y - 0.02) - 0.31, abs(s.z) - 0.120));
      let pocket = max(abs(s.y + 0.17) - 0.13, abs(s.z) - 0.105);
      out.albedo *= 1.0 - 0.7*stroke(plate, 0.006, foot) - 0.6*stroke(screw - 0.008, 0.003, foot);
      out.albedo = mix(out.albedo, vec3f(0.21, 0.19, 0.155)*(0.7 + 0.6*blot.x), 1.0 - smoothstep(0.0, foot, pocket));
      out.albedo *= 1.0 - 0.6*stroke(pocket, 0.005, foot) - 0.4*stroke(s.y + 0.075, 0.006, foot)*step(pocket, 0.0);
      if (pocket < 0.0) { out.metal = 0.0; out.rough = 0.85; }
    }
    out.rough = 0.38 + 0.20*blot.x;
    out.metal = 0.5;
  } else if (kind == 4.0) {
    // Dark cloth with ribs and pale stitches.
    let s = vec3f(turned(p.xy - vec2f(0.36, -0.36), 0.16), abs(p.z) - 0.68);
    let row = fract(s.y*9.0) - 0.5;
    let show = 1.0 - smoothstep(0.01, 0.05, foot);
    out.albedo = vec3f(0.150, 0.135, 0.118)*(0.80 + 0.35*blot.x)*(1.0 - 0.45*show*smoothstep(0.36, 0.48, abs(row)));
    out.bump.y += 0.5*show*row*smoothstep(0.2, 0.5, abs(row));
    out.albedo = mix(out.albedo, vec3f(0.42, 0.36, 0.27), 0.6*stroke(abs(s.z) - 0.105, 0.005, foot)*step(0.0, 0.5 - abs(s.y)));
    out.rough = 0.85;
  } else if (kind == 5.0) {
    out.albedo = vec3f(0.115, 0.120, 0.128)*(0.8 + 0.4*wear);
    out.rough = 0.5;
    out.metal = 0.2;
    if (n.y > 0.5) {
      let keys = keysAt(vec2f(p.z*30.0 + 3.0, p.x*28.0), 5.0, t, foot*30.0);
      let on = step(abs(p.z), 0.100)*step(0.09, abs(p.x - 0.98))*step(p.x, 1.42);
      out.albedo *= mix(1.0, keys.shade, on);
      out.lamp = 0.45*on*keys.lamp;
    }
  } else if (kind == 6.0) {
    out.albedo = vec3f(0.125, 0.128, 0.135)*(0.8 + 0.4*wear);
    out.rough = 0.5;
    out.metal = 0.25;
    if (n.y < -0.4 || n.x < -0.6) {
      let along = select(p.x, p.y, n.x < -0.6);
      let keys = keysAt(vec2f(p.z, along)*32.0, 6.0, t, foot*32.0);
      let on = step(abs(p.z), 0.27);
      out.albedo *= mix(1.0, keys.shade, on);
      out.lamp = 0.45*on*keys.lamp;
    }
  } else if (kind == 7.0) {
    out.albedo = vec3f(0.030, 0.030, 0.032);
    out.rough = 0.72;
  } else if (kind == 8.0) {
    out.albedo = vec3f(0.36, 0.36, 0.35)*(0.75 + 0.5*wear);
    out.rough = 0.34;
    out.metal = 0.8;
  } else {
    out.albedo = vec3f(0.30, 0.29, 0.27)*(0.8 + 0.4*wear);
    out.rough = 0.45;
    out.metal = 0.4;
  }
  return out;
}
fn lobeOf(nh: f32, a: f32) -> f32 {
  let den = nh*nh*(a*a - 1.0) + 1.0;
  return a*a/(den*den);
}
fn cabinColour(p: vec3f, kind: f32, d: vec3f, foot: f32, inp: CabinOut) -> vec3f {
  let flat = cabinNormal(p, max(0.0012, 0.6*foot));
  // At grazing incidence a pixel spans several times its frontal width.
  let footprint = foot/max(0.28, abs(dot(flat, d)));
  let stuff = cabinStuff(p, kind, flat, footprint, ship.above.w);
  let n = normalize(flat - (stuff.bump - flat*dot(stuff.bump, flat)));
  let start = p + flat*0.012;
  let v = -d;
  let F0 = mix(vec3f(0.04), stuff.albedo, stuff.metal);
  let dull = stuff.albedo*(1.0 - stuff.metal);
  let a = max(stuff.rough*stuff.rough, 0.02);
  // How closed in it is.
  let hollow = clamp(0.25 + 3.2*cabinAt(p + 0.06*flat).x + 2.6*cabinAt(p + 0.22*flat).x, 0.0, 1.0);
  var sum = vec3f(0.0);
  // The disk is a wide band: three places of it, then the deck of gas below.
  for (var i = 0; i < 4; i++) {
    let turn = (f32(i) - 1.0)*0.42;
    var l = normalize(vec3f(inp.sun.x*cos(turn) - inp.sun.z*sin(turn), inp.sun.y - 0.05, inp.sun.z*cos(turn) + inp.sun.x*sin(turn)));
    var light = inp.bright*select(0.75, 1.10, i == 1);
    if (i == 3) { l = normalize(vec3f(0.86, -0.50, 0.0)); light = 1.6*inp.below; }
    let nl = dot(flat, l);
    if (nl <= -0.25) { continue; }
    let open = windowLight(start, l, 0.35);
    if (open <= 0.0) { continue; }
    let h = normalize(l + v);
    let shine = F0 + (1.0 - F0)*pow(1.0 - max(dot(v, h), 0.0), 5.0);
    let wide = min(a + 0.12, 1.0);
    sum += open*light*(dull*sphereLight(dot(n, l), 0.25) + shine*min(lobeOf(max(dot(n, h), 0.0), wide)*(a/wide)*(a/wide), 8.0)*max(dot(n, l), 0.0)*0.25);
  }
  // What the windows spread, what the walls send back, and the lamps aboard: a
  // cool strip over each shoulder and the glow of the screens.
  let mean = 0.42*inp.bright + 0.75*inp.below;
  let toGlass = vec3f(1.70, 0.22, clamp(p.z, -0.8, 0.8)) - p;
  let r2 = dot(toGlass, toGlass);
  let glass = clamp(0.35 + 0.65*dot(n, toGlass)*inverseSqrt(r2), 0.0, 1.0);
  sum += dull*mean*hollow*(1.10*glass/(0.35 + r2) + 0.055 + 0.20*max(-n.x, 0.0));
  for (var side = -1.0; side < 2.0; side += 2.0) {
    let to = vec3f(clamp(p.x, -1.7, -0.3), 0.60, side*0.98) - p;
    let far = dot(to, to);
    sum += dull*hollow*vec3f(0.75, 0.86, 1.0)*(CABIN_LAMP*0.060*max(0.25 + 0.75*dot(n, to)*inverseSqrt(far), 0.0)/(0.05 + far));
  }
  let desk = vec3f(1.45, -0.52, clamp(p.z, -0.8, 0.8)) - p;
  let gap = dot(desk, desk);
  sum += dull*hollow*vec3f(0.55, 0.75, 1.0)*(CABIN_LAMP*0.022*max(0.2 + 0.8*dot(n, desk)*inverseSqrt(gap), 0.0)/(0.06 + gap));
  // The windows in what shines.
  let r = reflect(d, n);
  let k = pow(1.0 - max(dot(n, v), 0.0), 5.0);
  let sees = smoothstep(0.35 + 0.4*stuff.rough, 0.95, dot(r, toGlass*inverseSqrt(r2)));
  sum += (F0 + (1.0 - F0)*k*(1.0 - stuff.rough))*mean*hollow*(0.55*sees + 0.03);
  // Cloth and worn edges against the light.
  let rim = pow(1.0 - max(dot(n, v), 0.0), 3.0)*smoothstep(0.0, 0.9, dot(d, toGlass*inverseSqrt(r2)));
  sum += (0.25 + dull)*mean*hollow*(0.42*rim);
  return sum + CABIN_LAMP*stuff.lamp;
}
// Level of the lamps and screens aboard, against the light of the disk.
const CABIN_LAMP = 3.0;
@fragment fn fsCabin(inp: CabinOut) -> ShipSeen {
  let d = normalize(inp.d);
  let eye = vec3f(GLASS_X - ship.place.w, 0.0, 0.0);
  let pix = pixAng();
  var s = 0.02;
  var hit = vec2f(1e3, 0.0);
  var near = 0.0;
  var best = 1e3;
  var out = false;
  for (var i = 0; i < 90; i++) {
    let p = eye + s*d;
    let h = cabinAt(p);
    let call = h.x/(pix*s);
    if (call < best) { best = call; near = s; hit = h; }
    if (h.x < 0.25*pix*s + 1e-4) { best = 0.0; near = s; hit = h; break; }
    s += h.x*0.94;
    if (wallAt(p).far > CABIN_THICK) { out = true; break; }
  }
  if (!out) { best = 0.0; }
  let cover = 1.0 - smoothstep(0.12, 0.85, best);
  var light = vec3f(0.0);
  if (out) {
    // Fine scratches of the glass, in circles around the light, and smudges.
    // Anchor the smudges on the pane instead of the last ray-marching step.
    let glass = wallExit(eye, d);
    let at = eye + glass*d;
    let to = d - inp.sun.xyz;
    let r = length(to);
    // Six full repeats of the 16-cell texture around the light. The seam
    // at +/- pi joins exactly. Filter angular detail near the centre too.
    let scale = 6.0*16.0/(9.0*2.0*PI);
    let radial = length(to.yz);
    let angle = atan2(to.y, select(to.z, 1.0, radial < 1e-6));
    let arc = grain(vec3f(r*34.0, angle*scale, 0.5), 9.0, pix*max(34.0, scale/max(radial, 1e-6))).x;
    let smudge = grain(at + 2.2, 5.0, pix*glass).x;
    light = (1.0 - cover)*inp.bright*(0.0045*exp(-2.6*r)*(0.4 + 1.6*smudge)*(0.5 + 1.6*smoothstep(0.55, 0.80, arc)));
  }
  if (cover > 0.0) { light += cover*cabinColour(eye + near*d, hit.y, d, pix*near, inp); }
  return ShipSeen(vec4f(min(light, vec3f(65504.0)), cover), vec4f(0.0));
}
