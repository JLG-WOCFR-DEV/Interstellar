// The cockpit of the ship: what surrounds the camera aboard it. Appended to
// scene.wgsl and ship.wgsl as a module of its own and laid over the scene, which
// shows through its windows: every ray outside is still Kerr's. Drawn first, for
// the scene leaves out what it hides (blind.wgsl).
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
  @location(4) @interpolate(flat) sky: vec3f,
  @location(5) @interpolate(flat) up: vec3f,
  @location(6) @interpolate(flat) wet: vec2f, // drops, frost (under 0, dust)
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
  out.sky = L.sky;
  out.up = -L.down;
  // Over a planet the weather settles on the glass, from the clouds down.
  if (overSea()) {
    let high = distance(ship.place.xyz, probeCenter(u.res_time_steps.z))/u.probe.w - 1.0;
    let much = 1.0 - smoothstep(PLANET_CLOUD, 2.0*PLANET_CLOUD, high);
    out.wet = much*select(select(vec2f(1.0, 0.0), vec2f(0.0, 1.0), iceOn()), vec2f(0.0, -1.0), sandOn());
  }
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
const WALL_KEEL = vec4f(0.0, -0.70014, 0.71400, 1.4600);
const CABIN_THICK = 0.050;
fn beyond(q: vec3f, wall: vec4f) -> f32 { return dot(wall.xyz, q) - wall.w; }
// own: how far beyond the nearest panel that has a window.
struct Wall { far: f32, glass: f32, own: f32 }
// Distance to a corner of radius r between two edges, u and v beyond them.
fn rounded(u: f32, v: f32, r: f32) -> f32 {
  let a = vec2f(u + r, v + r);
  return min(max(a.x, a.y), 0.0) + length(max(a, vec2f(0.0))) - r;
}
// The larger of two, their crease rounded over k: for the obtuse corners.
fn softMax(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0);
  return max(a, b) + 0.25*h*h/k;
}
// How far beyond the walls (negative inside), and the distance to the edge of
// the window of the nearest panel, negative within it.
fn wallAt(p: vec3f) -> Wall {
  let q = vec3f(p.xy, abs(p.z));
  let front = beyond(q, WALL_FRONT);
  let flank = beyond(q, WALL_FLANK);
  let side = beyond(q, WALL_SIDE);
  let roof = beyond(q, WALL_ROOF);
  let corner = beyond(q, WALL_CORNER);
  let own = max(max(front, flank), max(side, roof));
  let far = max(max(own, corner), max(beyond(q, WALL_NOSE), max(max(-1.15 - q.y, beyond(q, WALL_KEEL)), -2.30 - q.x)));
  // Within the cabin no window matters.
  if (far < -0.075) { return Wall(far, 1.0, own); }
  // Windshield, its sides, two panes in the roof, a port on each side: each is
  // cut in its own panel, as far from every panel it touches. Distances beyond
  // a neighbour are divided by the sine of their angle, to be true along the
  // glass.
  let sill = -0.262 - q.y;
  var glass: f32;
  if (own == front) {
    glass = rounded(1.467*flank + 0.090, max(1.280*roof + 0.096, 1.176*sill), 0.075);
  } else if (own == flank) {
    let top = softMax(softMax(1.679*corner + 0.105, 1.651*side + 0.112, 0.07), 1.146*roof + 0.100, 0.07);
    glass = rounded(softMax(top, 1.467*front + 0.090, 0.12), 1.070*(sill + 0.25*(q.z - 0.85)), 0.075);
  } else if (own == roof) {
    let ahead = softMax(1.280*front + 0.096, 1.146*flank + 0.100, 0.08);
    glass = rounded(softMax(ahead, 1.445*corner + 0.110, 0.07), softMax(0.52 - q.x, 0.958*(0.42 - q.z + 0.30*(q.x - 1.0)), 0.12), 0.080);
  } else {
    let ahead = softMax(1.651*flank + 0.112, 1.664*corner + 0.110, 0.10);
    glass = rounded(ahead, softMax(0.944*(0.10 - q.x + 0.35*q.y), -0.17 - q.y, 0.16), 0.085);
  }
  // It ends close to its panel, or it would show on the next one.
  return Wall(far, max(glass, -0.240 - 4.0*own), own);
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
// Where a straight way from inside meets the walls, or a sheet beyond them.
fn reach(room: f32, speed: f32) -> f32 { return select(1e3, room/speed, speed > 1e-4); }
// A pair of walls, one on each side.
fn reachPair(wall: vec4f, p: vec3f, l: vec3f, thick: f32) -> f32 {
  let room = wall.w + thick - dot(wall.xy, p.xy);
  let speed = dot(wall.xy, l.xy);
  let z = wall.z*vec2f(p.z, l.z);
  return min(reach(room - z.x, speed + z.y), reach(room + z.x, speed - z.y));
}
fn wallExit(p: vec3f, l: vec3f, thick: f32) -> f32 {
  let ahead = min(min(reach(thick - beyond(p, WALL_FRONT), dot(WALL_FRONT.xyz, l)), reach(thick - beyond(p, WALL_ROOF), dot(WALL_ROOF.xyz, l))), reach(thick - beyond(p, WALL_NOSE), dot(WALL_NOSE.xyz, l)));
  let ends = min(reach(1.15 + p.y, -l.y), reach(2.30 + p.x, -l.x));
  let sides = min(min(reachPair(WALL_FLANK, p, l, thick), reachPair(WALL_SIDE, p, l, thick)), min(reachPair(WALL_CORNER, p, l, thick), reachPair(WALL_KEEL, p, l, thick)));
  return max(min(min(ahead, ends), sides), 0.0);
}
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
// The switches of the left board, four to a row: from the axis of the nearest,
// its row and how it is set.
const ROW = 0.136;
fn switchAt(at: vec2f) -> vec4f {
  let k = clamp(floor(vec2f(at.x/0.100 + 2.0, (-0.040 - at.y)/ROW)), vec2f(0.0), vec2f(3.0));
  return vec4f(at.x - (k.x - 1.5)*0.100, at.y + 0.120 + k.y*ROW, k.y, shipHash(k, 61.0));
}
// Height of the slide that shows the thrust.
fn slideAt() -> f32 { return mix(-0.545, -0.365, clamp(engineLoad(), 0.0, 1.0)); }
// Where the seats, the pilots' screens and the hanging console are.
const SEAT = vec3f(0.36, -0.63, 0.68);
fn seatAt(p: vec3f) -> vec3f { return vec3f(turned(p.xy - SEAT.xy, 0.16), abs(p.z) - SEAT.z); }
const CONSOLE = vec3f(0.115, 0.155, 0.345);
fn consoleAt(p: vec3f) -> vec3f { return vec3f(turned(p.xy - vec2f(1.06, 0.665), 0.37), p.z); }
// Distance to what is aboard, what it is made of, and how far beyond the walls:
// 0 walls, 1 frames of the windows, 2 instrument panel, 3 dark metal, 4 seats,
// 5 pedestal, 6 hanging console, 7 rubber, 8 pipes, 9 hatch, 10 ribs, 11 switches.
fn cabinAt(p: vec3f) -> vec3f {
  let wall = wallAt(p);
  let q = vec3f(p.xy, abs(p.z));
  // Away from its panel the distance to a window is overrated. Far from the
  // walls, what stands out of them is only allowed for.
  var best = vec2f(max(-wall.far, -0.60*wall.glass), 0.0);
  if (wall.far < -0.075) { best.x -= 0.056; } else {
    // Around each window a bevelled ring stands out of a bolted flange, with
    // a ribbon of lamps at its foot; a second rebate holds the glass.
    let g = wall.glass;
    let ring = max(max(-wall.own - 0.034, 0.60*(g - 0.036)), 0.55*(0.92*(0.014 - g) - 0.39*(wall.own + 0.006)));
    let flange = max(-wall.own - 0.008, 0.60*(abs(g - 0.031) - 0.031));
    let frame = min(min(ring, flange), max(0.020 - wall.own, -0.60*(g + 0.015)));
    if (frame < best.x || max(wall.own - 0.008, min(0.062 - g, wall.own + 0.045)) > 0.0) { best = vec2f(min(best.x, frame), 1.0); }
    // Ribs across the cabin behind the pilots.
    let rib = max(-wall.far - 0.055, abs(abs(p.x + 0.95) - 0.55) - 0.032);
    if (rib < best.x) { best = vec2f(rib, 10.0); }
  }
  var d: f32;
  if (p.x > 0.25 && p.y < 0.0) {
    // The panel, its hood, and the pedestal between the seats.
    let at = panelAt(p);
    d = max(max(-at.y, p.y + 0.335), max(q.z - 1.32, at.x - 0.02));
    // The screens of each pilot are a little sunk.
    let bay = max(max(abs(q.z - 0.43) - 0.247, abs(at.x + 0.290) - 0.257), at.y - 0.018);
    d = max(d, -bay);
    if (d < best.x) { best = vec2f(d, 2.0); }
    // Before the left pilot four rows of switches, before the right one a slide.
    let board = vec3f(q.z - 0.955, at.x + 0.312, -at.y);
    let close = boxAt(board, vec3f(0.225, 0.280, 0.045), 0.0);
    if (close > 0.02) { best.x = min(best.x, close); } else {
      if (p.z < 0.0) {
        let g = switchAt(vec2f(p.z + 0.955, at.x));
        let tilt = select(-0.55, 0.55, g.w > 0.35);
        let along = clamp(dot(vec2f(g.y, board.z), vec2f(tilt, 0.835)), 0.0, 0.040);
        d = length(vec3f(g.x, g.y - tilt*along, board.z - 0.835*along)) - 0.0044 - 0.085*along;
        d = min(d, max(length(g.xy) - 0.0115, board.z - 0.007));
      } else {
        d = boxAt(vec3f(board.x + 0.030, at.x - slideAt(), board.z - 0.016), vec3f(0.026, 0.009, 0.015), 0.004);
      }
      if (d < best.x) { best = vec2f(d, 11.0); }
    }
    d = boxAt(p - vec3f(1.78, -0.318 + 0.03*q.z*q.z, 0.0), vec3f(0.24 - 0.05*q.z*q.z, 0.020, 1.34), 0.014);
    // Its rolled lip, over the panel.
    d = min(d, max(length(p.xy - vec2f(1.548 + 0.05*q.z*q.z, -0.345 + 0.03*q.z*q.z)) - 0.017, q.z - 1.30));
    if (d < best.x) { best = vec2f(d, 7.0); }
    let top = dot(p.xy - vec2f(0.95, -0.66), vec2f(-0.15, 0.989));
    d = max(max(top, q.z - 0.165), max(abs(p.x - 0.96) - 0.54, -1.2 - p.y));
    if (d < best.x) { best = vec2f(d, 5.0); }
    // Two levers on it, and a stick by the hand of each pilot.
    let lever = p - vec3f(0.98, -0.600, 0.0);
    let arm = vec3f(turned(lever.xy, 0.35), abs(lever.z) - 0.045);
    d = min(boxAt(arm, vec3f(0.009, 0.075, 0.005), 0.003), length(vec3f(arm.x, arm.y - 0.085, max(abs(arm.z) - 0.018, 0.0))) - 0.018);
    let stick = vec3f(turned(p.xy - vec2f(0.84, -0.66), -0.20), q.z - 0.43);
    d = min(d, min(boxAt(stick - vec3f(0.0, 0.03, 0.0), vec3f(0.020, 0.065, 0.017), 0.016), boxAt(stick - vec3f(0.0, -0.11, 0.0), vec3f(0.055, 0.080, 0.045), 0.012)));
    if (d < best.x) { best = vec2f(d, 7.0); }
  } else {
    best.x = min(best.x, max(0.41 - p.x, p.y + 0.28));
  }
  // The seats: a shell, cushions, a headrest on two rods.
  let s = seatAt(p);
  let near = boxAt(s, vec3f(0.62, 0.70, 0.32), 0.0);
  if (near < best.x) {
    if (near > 0.05) { best.x = near; } else {
      let taper = 0.225 - 0.07*smoothstep(0.04, 0.40, s.y);
      d = boxAt(s - vec3f(-0.035, 0.0, 0.0), vec3f(0.030, 0.38, taper), 0.028);
      if (d < best.x) { best = vec2f(d, 3.0); }
      let pad = boxAt(s - vec3f(0.030, 0.0, 0.0), vec3f(0.045, 0.34, 0.75*taper), 0.040);
      let wing = boxAt(vec3f(s.x - 0.075, s.y + 0.03, abs(s.z) - 0.93*taper), vec3f(0.075, 0.26, 0.026), 0.024);
      let head = min(boxAt(s - vec3f(0.0, 0.545, 0.0), vec3f(0.050, 0.105, 0.150), 0.046), boxAt(vec3f(s.x - 0.045, s.y - 0.535, abs(s.z) - 0.140), vec3f(0.060, 0.078, 0.026), 0.024));
      let under = boxAt(s - vec3f(0.30, -0.42, 0.0), vec3f(0.30, 0.070, 0.225), 0.050);
      d = min(min(pad, wing), min(head, under));
      if (d < best.x) { best = vec2f(d, 4.0); }
      d = max(length(vec2f(s.x + 0.015, abs(s.z) - 0.055)) - 0.010, abs(s.y - 0.42) - 0.09);
      d = min(d, boxAt(vec3f(s.x - 0.20, s.y + 0.17, abs(s.z) - 0.275), vec3f(0.20, 0.022, 0.030), 0.018));
      if (d < best.x) { best = vec2f(d, 3.0); }
    }
  }
  // The console that hangs over the windshield, between the panes of the roof.
  if (p.y > 0.3) {
    d = boxAt(consoleAt(p), CONSOLE, 0.014);
    if (d < best.x) { best = vec2f(d, 6.0); }
    // Pipes along the corners of the ceiling, held by clamps.
    let tube = q.yz - vec2f(0.720, 0.955);
    d = min(length(tube) - 0.020, length(tube - vec2f(-0.050, 0.046)) - 0.014);
    d = max(d, p.x - 0.42);
    let clamp = max(boxAt(vec3f(0.0, tube - vec2f(-0.022, 0.022)), vec3f(1.0, 0.055, 0.045), 0.01), abs(fract(p.x*1.7) - 0.5)/1.7 - 0.016);
    d = min(d, max(clamp, p.x - 0.42));
    if (d < best.x) { best = vec2f(d, 8.0); }
  } else {
    best.x = min(best.x, max(0.48 - p.y, 0.02));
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
  return vec3f(best, wall.far);
}
fn cabinNormal(p: vec3f, e: f32) -> vec3f {
  let k = vec2f(1.0, -1.0);
  return normalize(k.xyy*cabinAt(p + e*k.xyy).x + k.yyx*cabinAt(p + e*k.yyx).x
    + k.yxy*cabinAt(p + e*k.yxy).x + k.xxx*cabinAt(p + e*k.xxx).x);
}
// What stands in the way of the light, roughly: seats, panel, console.
fn bulkAt(p: vec3f) -> f32 {
  let s = seatAt(p);
  let seat = min(boxAt(s - vec3f(0.01, 0.0, 0.0), vec3f(0.08, 0.40, 0.21), 0.05), boxAt(s - vec3f(0.005, 0.545, 0.0), vec3f(0.055, 0.105, 0.155), 0.045));
  let desk = max(max(-panelAt(p).y, p.y + 0.30), p.x - 2.1);
  return min(min(seat, desk), boxAt(consoleAt(p), CONSOLE, 0.014));
}
// How much of a wide source in that direction gets in by the windows. The cabin
// is convex: a straight way leaves it at one place, through glass or not.
fn windowLight(p: vec3f, l: vec3f, soft: f32) -> f32 {
  // It leaves by the outside of the hull: the reveals of the windows catch it.
  let end = wallExit(p, l, 0.040);
  var open = clamp(0.5 - (wallAt(p + end*l).glass + 0.015)/(soft*max(end, 0.05)), 0.0, 1.0);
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
// Light of the screens and of the legends of the keys.
const INK = vec3f(0.10, 0.74, 0.72);
const INK_PALE = vec3f(0.66, 0.96, 0.92);
const INK_GREEN = vec3f(0.30, 0.95, 0.42);
const INK_KEY = vec3f(1.0, 0.84, 0.50);
const INK_AMBER = vec3f(1.0, 0.47, 0.08);
const INK_RED = vec3f(1.0, 0.09, 0.04);
// Signs of three dots by five, from the lower right dot up, a bit each.
fn glyph(c: u32) -> u32 {
  switch (c) {
    case 1u: { return 31599u; } // 0
    case 2u: { return 11415u; } // 1
    case 3u: { return 25255u; } // 2
    case 4u: { return 25230u; } // 3
    case 5u: { return 23497u; } // 4
    case 6u: { return 31118u; } // 5
    case 7u: { return 14831u; } // 6
    case 8u: { return 29330u; } // 7
    case 9u: { return 31727u; } // 8
    case 10u: { return 31694u; } // 9
    case 11u: { return 11245u; } // A
    case 12u: { return 27566u; } // B
    case 13u: { return 14627u; } // C
    case 14u: { return 27502u; } // D
    case 15u: { return 31143u; } // E
    case 16u: { return 31140u; } // F
    case 17u: { return 14699u; } // G
    case 18u: { return 23533u; } // H
    case 19u: { return 29847u; } // I
    case 20u: { return 4714u; } // J
    case 21u: { return 23469u; } // K
    case 22u: { return 18727u; } // L
    case 23u: { return 24557u; } // M
    case 24u: { return 27501u; } // N
    case 25u: { return 11114u; } // O
    case 26u: { return 27556u; } // P
    case 27u: { return 11123u; } // Q
    case 28u: { return 27565u; } // R
    case 29u: { return 14478u; } // S
    case 30u: { return 29842u; } // T
    case 31u: { return 23407u; } // U
    case 32u: { return 23402u; } // V
    case 33u: { return 23549u; } // W
    case 34u: { return 23213u; } // X
    case 35u: { return 23186u; } // Y
    case 36u: { return 29351u; } // Z
    case 37u: { return 2u; } // .
    case 38u: { return 448u; } // -
    case 39u: { return 4772u; } // /
    case 40u: { return 21157u; } // % (standalone)
    default: { return 0u; }
  }
}
// How much ink a sign leaves at a place, in dots from its lower left.
fn inked(c: u32, at: vec2f, foot: f32) -> f32 {
  if (c == 0u) { return 0.0; }
  let bits = glyph(c);
  let g = at - 0.5;
  let cell = vec2i(floor(g));
  let f = clamp((fract(g) - 0.5)/max(foot, 0.02) + 0.5, vec2f(0.0), vec2f(1.0));
  var dots = vec4f(0.0);
  for (var i = 0; i < 4; i++) {
    let k = cell + vec2i(i & 1, i >> 1u);
    if (k.x >= 0 && k.x < 3 && k.y >= 0 && k.y < 5) { dots[i] = f32((bits >> u32(2 - k.x + 3*k.y)) & 1u); }
  }
  // Too fine to be read, a word fades into a dim line.
  let line = clamp((2.6 - abs(at - vec2f(1.5, 2.5)))/max(foot, 0.02) + 0.5, vec2f(0.0), vec2f(1.0));
  let full = mix(mix(dots.x, dots.y, f.x), mix(dots.z, dots.w, f.x), f.y);
  return mix(full*(1.0 - 0.40*smoothstep(0.7, 1.4, foot)), 0.26*line.y, smoothstep(0.9, 1.8, foot));
}
// A word of six signs in base 40, and a number with its point after some of
// its digits. In dots: four across for each sign, five high.
fn word(at: vec2f, code: u32, foot: f32) -> f32 {
  if (at.x < 0.0 || at.x >= 24.0 || at.y < -1.0 || at.y > 6.0) { return 0.0; }
  let i = u32(at.x*0.25);
  var left = code;
  for (var k = i; k < 5u; k++) { left /= 40u; }
  return inked(left%40u, vec2f(at.x - 4.0*f32(i), at.y), foot);
}
fn number(at: vec2f, value: f32, digits: i32, after: i32, foot: f32) -> f32 {
  let cells = digits + select(0, 1, after > 0);
  if (at.x < 0.0 || at.x >= 4.0*f32(cells) || at.y < -1.0 || at.y > 6.0) { return 0.0; }
  let i = i32(at.x*0.25);
  let back = cells - 1 - i;
  var c = 37u;
  if (after == 0 || back != after) {
    var left = u32(max(value, 0.0) + 0.5);
    for (var k = select(back, back - 1, after > 0 && back > after); k > 0; k--) { left /= 10u; }
    c = left%10u + 1u;
  }
  return inked(c, vec2f(at.x - 4.0*f32(i), at.y), foot);
}
fn plate(a: vec2f, half: vec2f) -> f32 { return max(abs(a.x) - half.x, abs(a.y) - half.y); }
fn inside(d: f32, foot: f32) -> f32 { return clamp(0.5 - d/max(foot, 1e-5), 0.0, 1.0); }
// Words of the tables.
fn entry(k: f32) -> u32 {
  switch (i32(k)) {
    case 0: { return 1360159375u; }
    case 1: { return 2735087597u; }
    case 2: { return 1608808909u; }
    case 3: { return 2896287400u; }
    case 4: { return 2999616120u; }
    case 5: { return 1696758400u; }
    case 6: { return 3111915080u; }
    case 7: { return 1832232000u; }
    case 8: { return 2385263000u; }
    default: { return 3306535000u; }
  }
}
// Which way the thrust goes: 1 it rises, 0 it holds, -1 it falls (thrust in ship.rs).
fn engineTrend() -> f32 {
  let c = cos(0.29*u.res_time_steps.z);
  return select(step(0.35, c) - step(0.35, -c), 0.0, overSea());
}
// What a screen shows: a from -1 to 1 up it, and as much across.
fn screen(kind: i32, a: vec2f, wide: f32, t: f32, foot: f32) -> vec3f {
  let edge = plate(a, vec2f(wide, 1.0));
  // The black of such a screen is never black.
  var c = vec3f(0.006, 0.047, 0.056)*(1.0 + 0.30*a.y);
  var ink = 0.0;
  var pale = 0.0;
  let dot = 0.024;
  let fine = foot/dot;
  if (kind == 0) {
    // The ship seen from ahead: its ring of twelve modules, and the seconds aboard.
    let b = a - vec2f(0.0, 0.10);
    let r = length(b);
    let part = fract(atan2(b.x, b.y)/(2.0*PI) + 1.0/24.0)*12.0;
    let k = floor(part);
    let way = (3.0 - k)*(2.0*PI/12.0);
    let m = vec2f(b.x*cos(way) + b.y*sin(way) - 0.575, b.y*cos(way) - b.x*sin(way));
    let form = max(plate(m, vec2f(0.110, 0.108)), abs(m.x) + abs(m.y) - 0.180);
    let hot = slotKind(i32(k)) == 2;
    ink += 0.9*stroke(form, 0.013, foot) + 0.8*stroke(plate(m, vec2f(0.045, 0.030)), 0.010, foot);
    ink += 0.8*stroke(plate(m + vec2f(0.158, 0.0), vec2f(0.040, 0.026)), 0.010, foot) + 0.7*stroke(r - 0.375, 0.010, foot);
    if (hot) { c += INK_AMBER*(0.24 + 0.86*engineLoad())*inside(form, foot); }
    let arm = min(abs(b.x), abs(b.y));
    ink += 0.7*stroke(arm - 0.022, 0.009, foot)*step(r, 0.37)*step(0.10, r);
    pale += 0.8*stroke(plate(vec2f(abs(b.x) + abs(b.y), 0.0), vec2f(0.115, 1.0)), 0.012, foot);
    pale += word((a - vec2f(-wide + 0.07, 0.850))/dot, 1189400471u, fine);
    ink += number((a - vec2f(wide - 0.36, 0.850))/dot, floor(t), 3, 0, fine);
    // Its locks underneath.
    let slot = floor((a.x + wide)/(2.0*wide)*3.0);
    let x = a.x + wide - (slot + 0.5)*2.0*wide/3.0;
    let lock = plate(vec2f(x, a.y + 0.83), vec2f(0.225, 0.105));
    ink += 0.8*stroke(lock, 0.012, foot);
    if (slot == 1.0) { c += INK*0.75*inside(lock, foot); }
    pale += (1.0 - 1.4*step(0.5, slot)*step(slot, 1.5))*word(vec2f(x + 0.150, a.y + 0.875)/(0.8*dot), select(select(2999616080u, 2999616120u, slot > 0.5), 2999616160u, slot > 1.5), fine/0.8);
  } else if (kind == 1) {
    // Pages of the engines: tabs, then two frames with their tanks.
    let slot = floor((a.x + wide)/(2.0*wide)*4.0);
    let x = a.x + wide - (slot + 0.5)*0.5*wide;
    let tab = plate(vec2f(x, a.y - 0.875), vec2f(0.165, 0.070));
    ink += 0.8*stroke(tab, 0.012, foot);
    c += INK*select(0.0, 0.85, slot == 2.0)*inside(tab, foot);
    ink += 0.6*stroke(a.y - 0.875, 0.034, foot)*step(abs(x), 0.09)*select(1.0, 0.0, slot == 2.0);
    let low = a.y < -0.10;
    let b = a - vec2f(0.0, select(0.33, -0.51, low));
    let box = plate(b, vec2f(wide - 0.06, 0.385));
    ink += 0.9*stroke(box, 0.014, foot);
    let bar = plate(b - vec2f(0.0, 0.315), vec2f(wide - 0.06, 0.070));
    c += INK*0.20*inside(bar, foot);
    c += INK*0.80*inside(plate(b - vec2f(-wide + 0.13, 0.315), vec2f(0.070, 0.070)), foot);
    pale += word((b - vec2f(-wide + 0.26, 0.260))/dot, select(2421145268u, 3317023389u, low), fine);
    // The engine, or the four thrusters, in outline.
    let e = b - vec2f(-0.44, 0.060);
    let bell = select(plate(e, vec2f(0.080 + 0.40*max(-e.y, 0.0), 0.125)), plate(abs(e) - vec2f(0.100, 0.068), vec2f(0.055, 0.040)), low);
    ink += stroke(bell, 0.013, foot) + 0.7*stroke(e.y - 0.02, 0.012, foot)*inside(plate(e, vec2f(0.085, 0.13)), foot);
    pale += word((b - vec2f(-0.14, 0.095))/dot, 1770965535u, fine) + word((b - vec2f(-0.14, -0.065))/dot, 1506911615u, fine);
    let level = select(engineLoad(), 0.52 + 0.02*sin(0.17*t), low);
    let tank = plate(b - vec2f(0.0, -0.285), vec2f(wide - 0.13, 0.040));
    ink += 0.7*stroke(tank, 0.010, foot);
    let fuel = mix(INK_GREEN, INK, 0.3);
    let gauge = select(mix(INK, INK_AMBER, smoothstep(0.56, 0.82, level)), fuel, low);
    if (!low) {
      c += gauge*(0.12 + 0.65*level)*inside(bell, foot);
      // Which way the thrust goes, by a shape and a word: MONTE, TIENT, BAISSE.
      let goes = engineTrend();
      let m = b - vec2f(0.170, 0.315);
      let arrow = max(abs(m.x)*0.86 + 0.5*goes*m.y - 0.022, -goes*m.y - 0.036);
      pale += inside(select(arrow, plate(m, vec2f(0.040, 0.012)), goes == 0.0), foot);
      let says = select(select(1258223575u, 3121639600u, goes == 0.0), 2420784600u, goes > 0.0);
      pale += word((b - vec2f(0.232, 0.272))/(0.8*dot), says, fine/0.8);
      let readout = (b - vec2f(0.34, -0.222))/(0.7*dot);
      pale += number(readout, 100.0*level, 3, 0, fine/0.7);
      if (readout.x >= 13.0 && readout.x < 17.0) { pale += inked(40u, readout - vec2f(13.0, 0.0), fine/0.7); }
    }
    c += gauge*0.95*inside(max(tank, b.x + wide - 0.13 - level*2.0*(wide - 0.13)), foot);
    ink += word((b - vec2f(-wide + 0.13, -0.222))/(0.7*dot), select(2728431597u, 1608808909u, low), fine/0.7); // POUSS. / ERGOLS
  } else if (kind == 2) {
    // The orbit: the hole, the ship where it is around it, how far it is in
    // radii of the hole and how much its time drags there.
    let b = a - vec2f(0.0, 0.22);
    let r = length(b);
    let around = atan2(b.y, b.x);
    let far = kerrBLR(ship.place.xyz, 0.5*spinOn());
    let track = 0.60;
    c += INK_PALE*(0.9*stroke(r - 0.125, 0.022, foot) + 0.22*exp(-11.0*max(r - 0.125, 0.0))*step(0.125, r));
    c *= mix(1.0, step(0.125, r), 0.9);
    let there = atan2(ship.place.z, ship.place.x);
    let lag = fract((there - around)/(2.0*PI));
    ink += 0.5*stroke(r - 0.28, 0.010, foot) + 0.35*stroke(r - 0.43, 0.010, foot)*step(0.5, fract(around*9.0));
    ink += stroke(r - track, 0.016, foot)*(0.30 + 0.9*exp(-3.5*lag));
    let spot = b - track*vec2f(cos(there), sin(there));
    pale += inside(length(spot) - 0.036, foot) + 0.8*stroke(plate(spot, vec2f(0.080)), 0.012, foot);
    ink += 0.4*stroke(b.y*cos(there) - b.x*sin(there), 0.008, foot)*step(0.15, r)*step(r, track - 0.09)*step(0.0, b.x*cos(there) + b.y*sin(there));
    let R = max(2.0*far, 3.2);
    let a0 = spinOn();
    let rate = (1.0 + a0/pow(R, 1.5))/sqrt(max(1.0 - 3.0/R + 2.0*a0/pow(R, 1.5), 0.02));
    ink += 0.7*stroke(a.y + 0.530, 0.010, foot)*step(abs(a.x), wide - 0.07);
    ink += word((a - vec2f(-wide + 0.08, -0.690))/dot, 2897640960u, fine) + word((a - vec2f(-wide + 0.08, -0.880))/dot, 3111914760u, fine);
    pale += number((a - vec2f(0.06, -0.695))/(1.15*dot), 100.0*far, 4, 2, fine/1.15) + number((a - vec2f(0.06, -0.885))/(1.15*dot), 1000.0*rate, 4, 3, fine/1.15);
  } else if (kind == 3) {
    // Attitude: horizon and ladder, rolling with the ship.
    // Project the local vertical onto the pilot's up and right axes.
    var up = vec3f(0.0, 1.0, 0.0);
    if (overSea()) { up = normalize(ship.place.xyz - probeCenter(u.res_time_steps.z)); }
    let local = up*shipAxes();
    let roll = atan2(-local.z, select(local.y, 1.0, length(local.yz) < 1e-5));
    let b = turned(a - vec2f(0.0, 0.10), roll) + vec2f(0.0, 4.0*local.x);
    c = mix(INK*0.10, INK*0.32, smoothstep(-foot, foot, b.y));
    pale += 0.9*stroke(b.y, 0.020, foot);
    let rung = abs(fract(b.y/0.22 + 0.5) - 0.5)*0.22;
    ink += 0.9*stroke(rung, 0.012, foot)*step(abs(b.x), 0.15 + 0.10*step(0.5, fract(b.y/0.44 + 0.25)))*step(abs(a.y - 0.10), 0.62);
    let hud = a - vec2f(0.0, 0.10);
    c += INK_AMBER*1.1*(stroke(hud.y, 0.030, foot)*step(abs(abs(hud.x) - 0.38), 0.15) + inside(length(hud) - 0.034, foot));
    // A band of heading above, the roll in figures below.
    let foot2 = step(a.y, -0.66) + step(0.80, a.y);
    c = mix(c, INK*0.05, foot2);
    pale *= 1.0 - foot2;
    ink *= 1.0 - foot2;
    let head = atan2(ship.ahead.z, ship.ahead.x)*57.2958 + 180.0;
    let mark = abs(fract(a.x*2.5 + head*0.1) - 0.5)*0.4;
    ink += foot2*stroke(mark, 0.012, foot)*step(0.84, a.y)*step(a.y, 0.94) + 0.8*stroke(a.y - 0.80, 0.012, foot);
    ink += word((a - vec2f(-wide + 0.08, -0.880))/dot, 2933219989u, fine);
    let hundreds = abs(roll)*572.958 >= 999.5;
    pale += number((a - vec2f(select(0.16, 0.05, hundreds), -0.885))/(1.15*dot), abs(roll)*572.958, select(3, 4, hundreds), 1, fine/1.15);
  } else if (kind == 4) {
    // Two columns of words and figures, under a solid heading.
    let right = a.x > 0.0;
    let x = a.x + select(wide - 0.08, -0.08, right);
    let row = floor((0.70 - a.y)/0.235);
    if (row >= 0.0 && row < 7.0) {
      let y = 0.70 - (row + 1.0)*0.235 - a.y;
      let key = row + select(0.0, 7.0, right);
      let big = 0.030;
      let h = shipHash(vec2f(key, 3.0), 4.0);
      let lit = key == 3.0 || key == 9.0;
      let strip = plate(vec2f(x - 0.575, y + 0.095), vec2f(0.60, 0.096));
      c += INK*select(0.0, 0.60, lit)*inside(strip, foot);
      let at = vec2f(x, -y - 0.020);
      ink += word(at/big, entry(floor(10.0*fract(h*7.0 + 0.1*key))), foot/big);
      pale += number((at - vec2f(0.80, 0.0))/big, floor(1000.0*h + 9.0*sin(t*(0.2 + 0.3*h) + 9.0*key)), 3, select(0, 1, h > 0.4), foot/big);
      ink += 0.3*stroke(y + 0.005, 0.010, foot);
    }
    let bar = plate(a - vec2f(0.0, 0.855), vec2f(wide - 0.05, 0.110));
    c += INK_PALE*0.70*inside(bar, foot)*(1.0 - 0.95*word((a - vec2f(-wide + 0.12, 0.780))/0.030, 1294614402u, foot/0.030));
    ink += 0.6*stroke(a.x, 0.010, foot)*step(a.y, 0.70);
  } else {
    // Traces that run across, each in its lane.
    let lane = floor(clamp((0.72 - a.y)/0.55, 0.0, 2.0));
    let y = 0.72 - (lane + 0.5)*0.55 - a.y;
    let x = a.x*3.0 + 0.7*t*(0.6 + 0.3*lane);
    let wave = 0.11*sin(x*(1.7 + lane)) + 0.06*sin(x*(4.3 + 1.7*lane) + lane);
    let plot = step(-wide + 0.80, a.x);
    pale += 0.8*plot*stroke((y - wave)/(1.0 + 0.8*abs(cos(x*(1.7 + lane)))), 0.020, foot);
    c += INK*0.16*plot*step(wave, y);
    ink += 0.6*stroke(plate(vec2f(a.x, y), vec2f(wide - 0.05, 0.250)), 0.012, foot) + 0.5*stroke(a.x + wide - 0.80, 0.010, foot)*step(-0.9, a.y)*step(a.y, 0.70);
    ink += word(vec2f(a.x + wide - 0.10, -y - 0.05)/0.027, entry(lane + 5.0), foot/0.027);
    let bar = plate(a - vec2f(0.0, 0.855), vec2f(wide - 0.05, 0.110));
    c += INK*0.55*inside(bar, foot);
    pale += word((a - vec2f(-wide + 0.12, 0.780))/0.030, 3019366862u, foot/0.030);
  }
  c += INK*ink + INK_PALE*pale;
  return max(c, vec3f(0.0))*(1.0 - smoothstep(-0.05, 0.0, edge));
}
// The lower page of a tall display: gauges tied by their pipes, or the shuttle seen
// from above between two lists.
fn page(ship: bool, a: vec2f, wide: f32, t: f32, foot: f32) -> vec3f {
  let edge = plate(a, vec2f(wide, 1.0));
  var c = vec3f(0.012, 0.080, 0.102)*(1.0 + 0.25*a.y);
  var ink = 0.0;
  var pale = 0.0;
  let dot = 0.028;
  let fine = foot/dot;
  ink += 0.8*stroke(plate(a, vec2f(wide - 0.04, 0.95)), 0.014, foot);
  if (ship) {
    // Half of it is enough: nose, body, wings, the two bells.
    let b = vec2f(abs(a.x), a.y + 0.02);
    let nose = max(b.x - 0.115 + 0.30*max(b.y - 0.05, 0.0) , max(b.y - 0.62, -b.y - 0.42));
    let wing = max(max(b.x - 0.30 + 0.30*max(b.y + 0.35, 0.0), 0.80*b.x + 0.60*b.y - 0.10), -b.y - 0.46);
    let hull = min(nose, wing);
    c += INK*0.30*inside(hull, foot);
    pale += 0.9*stroke(hull, 0.018, foot);
    ink += stroke(plate(b - vec2f(0.0, 0.34), vec2f(0.045, 0.085)), 0.012, foot) + 0.8*stroke(b.x - 0.045, 0.010, foot)*step(b.y, 0.10)*step(-0.40, b.y);
    c += INK_AMBER*(0.25 + 0.8*engineLoad())*inside(plate(b - vec2f(0.17, -0.52), vec2f(0.050, 0.045)), foot);
    // The lists, a line from each to its place.
    let row = floor((0.70 - a.y)/0.150);
    if (row >= 0.0 && row < 8.0) {
      let y = 0.70 - (row + 0.5)*0.150 - a.y;
      let h = shipHash(vec2f(row, sign(a.x)), 71.0);
      let cell = plate(vec2f(b.x - wide + 0.235, y), vec2f(0.170, 0.052));
      ink += 0.7*stroke(cell, 0.010, foot);
      c += mix(INK, INK_PALE, 0.4)*select(0.12, 0.62, h > 0.72)*inside(cell, foot);
      pale += select(1.0, -0.5, h > 0.72)*number(vec2f(a.x - sign(a.x)*(wide - 0.235) + 0.100, 0.0455 - y)/(0.65*dot), 100.0 + 899.0*fract(7.0*h) + 3.0*sin(t*(0.2 + h) + 9.0*h), 3, 0, fine/0.65);
      let to = vec2f(0.10 + 0.018*row, 0.45 - 0.12*row);
      let start = vec2f(wide - 0.415, 0.625 - 0.150*row);
      let k = clamp((b.x - to.x)/max(start.x - to.x, 0.05), 0.0, 1.0);
      if (fract(0.5*row) < 0.25 && b.x > to.x && b.x < start.x) { ink += 0.6*stroke(a.y - mix(to.y, start.y, smoothstep(0.35, 0.65, k)), 0.010, foot); }
    }
    pale += word((a - vec2f(-wide + 0.10, 0.80))/dot, 1396978200u, fine);
    let bar = plate(a - vec2f(0.0, -0.80), vec2f(wide - 0.09, 0.075));
    c += INK_PALE*0.62*inside(bar, foot)*(1.0 - 0.9*word((a - vec2f(-wide + 0.16, -0.845))/(0.8*dot), 1186029935u, fine/0.8));
  } else {
    // Two rows of five gauges; a pair of them feeds from the same pipe.
    let low = a.y < 0.0;
    let y = a.y - select(0.40, -0.44, low);
    let slot = clamp(floor((a.x/(wide - 0.08) + 1.0)*2.5), 0.0, 4.0);
    let step5 = 0.4*(wide - 0.08);
    let x = a.x - (slot - 2.0)*step5;
    let key = vec2f(slot, select(0.0, 1.0, low));
    let h = shipHash(key, 83.0);
    let tube = plate(vec2f(x, y), vec2f(0.036, 0.200));
    ink += stroke(tube, 0.012, foot);
    let level = 0.30 + 0.60*h + 0.03*sin(0.3*t + 9.0*h);
    c += mix(INK, INK_PALE, 0.45)*0.85*inside(max(plate(vec2f(x, y), vec2f(0.022, 0.186)), y + 0.186 - 0.372*level), foot);
    let tick = abs(fract(y/0.080) - 0.5)*0.080;
    ink += 0.6*stroke(tick, 0.008, foot)*step(abs(x + 0.062), 0.014)*step(abs(y), 0.19);
    // Each its plate; one of them, solid, stands out.
    let lit = h > 0.80;
    let tag = plate(vec2f(x, y - 0.285), vec2f(0.082, 0.042));
    ink += 0.7*stroke(tag, 0.010, foot);
    c += mix(INK, INK_PALE, 0.5)*select(0.14, 0.80, lit)*inside(tag, foot);
    pale += select(1.0, -0.6, lit)*number(vec2f(x + 0.083, y - 0.2465)/(0.55*dot), 100.0*level + 100.0*slot, 3, 0, fine/0.55);
    let tied = select(slot != 2.0, slot != 0.0, low);
    // From the middle of one to the middle of the next: 0-1 and 3-4, or 1-2 and 3-4.
    let first = select(slot == 0.0 || slot == 3.0, slot == 1.0 || slot == 3.0, low);
    let ends = select(step(x, 0.0), step(0.0, x), first);
    ink += select(0.0, 0.8, tied)*stroke(y + 0.245, 0.014, foot)*ends;
    ink += 0.6*stroke(a.y + 0.045, 0.010, foot)*step(abs(a.x), wide - 0.06);
    pale += word((a - vec2f(-wide + 0.10, 0.80))/dot, 1412633160u, fine);
    ink += word((a - vec2f(wide - 0.45, 0.805))/(0.7*dot), 2570204920u, fine/0.7);
  }
  c += INK*ink + INK_PALE*pale;
  return max(c, vec3f(0.0))*(1.0 - smoothstep(-0.05, 0.0, edge));
}
// What the two boards say, painted and lit from behind: how pale, and its light.
struct Board { paint: f32, dark: f32, lamp: vec3f }
fn rowName(row: f32) -> u32 {
  return select(select(select(1176832000u, 2735087597u, row < 2.5), 3317023389u, row < 1.5), 2712489215u, row < 0.5);
}
fn switchName(k: i32) -> u32 {
  switch (k) {
    case 0: { return 1205120000u; }
    case 1: { return 1361024000u; }
    case 2: { return 1184640000u; }
    case 3: { return 1207720000u; }
    case 4: { return 1208320000u; }
    case 5: { return 1198080000u; }
    case 6: { return 1740800000u; }
    case 7: { return 1433600000u; }
    case 8: { return 1360128000u; }
    case 9: { return 2999619200u; }
    case 10: { return 2999620800u; }
    case 11: { return 2999622400u; }
    case 12: { return 2567680000u; }
    case 13: { return 1395392000u; }
    case 14: { return 3111913600u; }
    default: { return 3316784000u; }
  }
}
// Four rows of switches, each in its frame: at to the right of its middle, and up.
fn switchBoard(at: vec2f, foot: f32) -> Board {
  let g = switchAt(at);
  let y = at.y + 0.108 + g.z*ROW;
  let frame = plate(vec2f(at.x, y), vec2f(0.213, 0.0625));
  var out = Board(0.75*stroke(frame, 0.0022, foot), 0.45*inside(frame, foot), vec3f(0.0));
  let name = rowName(g.z);
  out.paint += word(vec2f(at.x + select(11.0, 5.0, g.z > 2.5)*0.0026, y - 0.0440)/0.0026, name, foot/0.0026);
  // A ring around each, its name over it, and its lamp.
  let r = length(g.xy);
  out.paint += 0.80*stroke(r - 0.0215, 0.0034, foot);
  let small = 0.0015;
  let k = i32(round(at.x/0.100 + 1.5) + 4.0*g.z);
  out.paint += word(vec2f(g.x + 0.0120, g.y - 0.0265)/small, switchName(k), foot/small);
  let on = g.w > 0.35;
  let away = length(g.xy - vec2f(0.0310, 0.0150));
  out.lamp = select(0.10*INK_KEY, 1.5*INK_AMBER, on)*(inside(away - 0.0048, foot)*min(1.0, 0.0096/foot) + 0.10*exp(-away*away/0.00012));
  return out;
}
// The radio, a slide for the thrust and a keypad.
fn radioBoard(at: vec2f, t: f32, foot: f32) -> Board {
  var out = Board(0.0, 0.50*inside(plate(at + vec2f(0.0, 0.312), vec2f(0.215, 0.275)), foot), vec3f(0.0));
  let dot = 0.0021;
  let fine = foot/dot;
  var lit = 0.0;
  if (at.y > -0.300) {
    // Two sets: five lamps, a name, a figure in its frame.
    let second = step(at.y, -0.170);
    let y = at.y + 0.055 + 0.128*second;
    let slot = clamp(round((at.x + 0.175)/0.052), 0.0, 4.0);
    let bulb = length(vec2f(at.x + 0.175 - 0.052*slot, y));
    let h = shipHash(vec2f(slot, second), 91.0);
    out.lamp += vec3f(1.0, 0.72, 0.36)*select(0.25, 1.5, h > 0.3)*(inside(bulb - 0.0052, foot)*min(1.0, 0.0104/foot) + 0.10*exp(-bulb*bulb/0.00014));
    lit += word(vec2f(at.x + 0.185, y + 0.034)/dot, select(1396672080u, 1396672120u, second > 0.5), fine);
    let glass = vec2f(at.x + 0.098, y + 0.065);
    lit += 1.3*stroke(plate(glass, vec2f(0.088, 0.020)), 0.0042, foot);
    lit += 1.1*number((glass + vec2f(0.066, 0.0090))/(1.7*dot), select(12835.0, 24310.0, second > 0.5), 5, 2, fine/1.7);
    // Its keys on the right.
    let pad = vec2f(at.x - 0.120, y + 0.042);
    let c = clamp(round(pad/vec2f(0.048, 0.034)), vec2f(-1.0), vec2f(1.0));
    let key = plate(pad - c*vec2f(0.048, 0.034), vec2f(0.0175, 0.0125));
    lit += 0.8*stroke(key, 0.0020, foot) + select(0.0, 0.55, shipHash(c, 95.0 + second) > 0.80)*inside(key, foot);
  } else {
    lit += 0.7*stroke(at.y + 0.303, 0.0018, foot)*step(abs(at.x), 0.200);
    // Left: small levers of the thrusters. Middle: the slide in its frame.
    let nubs = clamp(round(vec2f((at.x + 0.170)/0.044, (at.y + 0.450)/0.045)), vec2f(0.0, -2.0), vec2f(1.0, 2.0));
    let nub = plate(at - vec2f(-0.170 + 0.044*nubs.x, -0.450 + 0.045*nubs.y), vec2f(0.0125, 0.0035));
    lit += 0.9*inside(nub, foot)*min(1.0, 0.007/foot);
    lit += word((at - vec2f(-0.190, -0.332))/dot, 3317023389u, fine) + word((at - vec2f(-0.058, -0.332))/dot, 2728431597u, fine);
    let run = at - vec2f(-0.030, -0.455);
    let slot = plate(run, vec2f(0.0165, 0.108));
    lit += 1.3*stroke(slot, 0.0042, foot);
    let tick = abs(fract(run.y/0.020) - 0.5)*0.020;
    lit += 0.8*stroke(tick, 0.0018, foot)*step(-0.034, run.x)*step(run.x, -0.0225)*step(abs(run.y), 0.10);
    out.lamp += mix(INK, INK_AMBER, smoothstep(0.56, 0.82, engineLoad()))*0.9*inside(max(plate(run, vec2f(0.0050, 0.098)), at.y - slideAt()), foot);
    // Right: figures from 1 to 9, then a point, 0 and a dash.
    let pad = at - vec2f(0.120, -0.440);
    let k = clamp(round(vec2f(pad.x/0.048, pad.y/0.050 + 0.5)), vec2f(-1.0), vec2f(1.0, 2.0)) - vec2f(0.0, 0.5);
    let f = pad - k*vec2f(0.048, 0.050);
    lit += 0.8*stroke(plate(f, vec2f(0.0185, 0.0185)), 0.0022, foot);
    let n = i32(round(3.0*(1.5 - k.y) + k.x + 2.0));
    let c = select(u32(n) + 1u, select(select(38u, 1u, n < 12), 37u, n < 11), n > 9);
    lit += inked(c, f/(1.8*dot) + vec2f(1.5, 2.5), fine/1.8)*step(max(abs(f.x), abs(f.y)), 0.0185);
  }
  out.lamp += vec3f(0.80, 0.92, 1.0)*0.55*lit;
  return out;
}
// Square caps along the border of the tall displays: up is how far along it.
fn bezel(at: vec2f, foot: f32) -> f32 {
  let f = vec2f(at.x, (fract(at.y/0.030) - 0.5)*0.030);
  let cap = plate(f, vec2f(0.0085, 0.0115));
  let show = 1.0 - smoothstep(0.006, 0.016, foot);
  return mix(0.85, 0.35 + 1.05*inside(cap, foot) + 0.9*stroke(cap + 0.0016, 0.0016, foot)*step(0.0, f.y) - 0.5*stroke(cap, 0.0024, foot), show);
}
// Keys on a flat panel: their relief, and their legends lit from behind: pale
// dashes in columns, or solid squares of amber.
struct Keys { shade: f32, lamp: vec3f }
fn keysAt(at: vec2f, k: f32, solid: bool, t: f32, foot: vec2f) -> Keys {
  let c = floor(at);
  let f = fract(at) - 0.5;
  let bank = floor(at/vec2f(4.0, 8.0));
  let gap = c - bank*vec2f(4.0, 8.0);
  let kind = shipHash(bank, k + 2.0);
  if (gap.y > 6.5 || (gap.x > 2.5 && kind < 0.75) || kind > 0.94) { return Keys(1.0, vec3f(0.0)); }
  let h = shipHash(c, k);
  var half = vec2f(0.33, 0.12);
  if (kind > 0.62) { half = vec2f(0.20, 0.20); }
  if (solid) { half = vec2f(0.34, 0.30); }
  let px = max(foot, vec2f(0.02));
  let cover = clamp((half - abs(f))/px + 0.5, vec2f(0.0), min(2.0*half/px, vec2f(1.0)));
  // Too small to be told apart, they are worth their mean.
  let show = 1.0 - smoothstep(0.45, 1.0, max(px.x, px.y));
  let blink = select(1.0, step(0.5, fract(t*0.6 + h*9.0)), h > 0.985);
  let lit = mix(2.6*half.x*half.y, cover.x*cover.y*step(0.34, h)*blink, show);
  var tint = INK_KEY;
  if (solid) { tint = select(INK_AMBER, vec3f(1.0, 0.66, 0.16), h > 0.66); }
  if (show > 0.5) {
    tint = select(tint, INK_RED, h > 0.955);
    tint = select(tint, vec3f(0.12, 0.40, 1.0), h > 0.34 && h < 0.352);
  }
  let rim = max(abs(f.x), abs(f.y));
  let cap = mix(0.80, 1.0 - 0.6*smoothstep(0.42 - px.y, 0.46, rim), show);
  return Keys(cap, tint*lit*(0.35 + 0.65*fract(h*13.0)));
}
// Light of the ribbon of small lamps around each window.
const RIBBON = vec3f(0.62, 0.82, 1.0);
// Away from the window, along the face at p.
fn edgeOf(p: vec3f, n: vec3f) -> vec3f {
  let e = 0.002;
  let g = wallAt(p).glass;
  let to = vec3f(wallAt(p + vec3f(e, 0.0, 0.0)).glass, wallAt(p + vec3f(0.0, e, 0.0)).glass, wallAt(p + vec3f(0.0, 0.0, e)).glass) - g;
  let flat = to - n*dot(to, n);
  return flat*inverseSqrt(max(dot(flat, flat), 1e-12));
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
// Racks of equipment between the ribs: plates, vents, keys, small screens.
struct Rack { tone: f32, keys: Keys }
fn rackAt(at: vec2f, t: f32, foot: f32) -> Rack {
  let size = vec2f(0.259, 0.170);
  let g = at/size;
  let id = floor(g);
  let f = (fract(g) - 0.5)*size;
  let h = shipHash(id, 33.0);
  let edge = plate(f, 0.5*size - 0.005);
  var out = Rack(0.55 + 0.75*fract(h*17.0), Keys(1.0, vec3f(0.0)));
  let screw = length(abs(f) - 0.5*size + 0.018);
  let trim = 1.0 - 0.8*inside(-edge, foot) - 0.6*inside(screw - 0.0045, foot);
  if (h < 0.26) {
    let vent = plate(f, vec2f(0.090, 0.052));
    out.tone *= 1.0 - 0.75*inside(vent, foot)*mix(0.5, step(0.5, fract(f.y/0.013)), 1.0 - smoothstep(0.003, 0.010, foot));
  } else if (h < 0.62) {
    let on = inside(plate(f, vec2f(0.100, 0.066)), foot);
    let cell = vec2f(0.0165, 0.0125);
    let keys = keysAt(f/cell + 32.0*id, 40.0, h > 0.47, t, foot/cell);
    out.tone *= mix(1.0, 0.55*keys.shade, on);
    out.keys.lamp = on*keys.lamp;
  } else if (h < 0.80) {
    let a = f/0.066;
    if (plate(a, vec2f(1.42, 1.0)) < 0.0) {
      out.tone = 0.05;
      out.keys.lamp = 0.8*screen(select(4, 5, h > 0.71), a, 1.42, t + 40.0*h, foot/0.066);
    }
  } else {
    // A drawer: its handle, and a label.
    let grip = plate(f + vec2f(0.0, 0.030), vec2f(0.055, 0.010));
    out.tone *= 1.0 - 0.7*stroke(grip, 0.006, foot) + 1.2*inside(plate(f - vec2f(-0.060, 0.045), vec2f(0.034, 0.011)), foot);
  }
  out.tone *= trim;
  return out;
}
fn cabinStuff(p: vec3f, kind: f32, n: vec3f, foot: f32, t: f32) -> Stuff {
  let q = ASKEW*p;
  let blot = grain(q + 3.7, 6.0, foot);
  let tooth = grain(q, 60.0, foot);
  let wear = grain(q + 9.1, 19.0, foot).x;
  var out = Stuff(vec3f(0.165, 0.175, 0.190)*(0.80 + 0.40*blot.x), 0.80, 0.0, 0.012*(tooth.yzw*ASKEW), vec3f(0.0));
  let wall = wallAt(p);
  if (kind == 0.0) {
    let panel = panelOf(p);
    let back = panel == 2;
    let upright = back || panel == 1;
    let corner = panel == 4 && abs(p.z) > 0.60;
    if (panel == 3) {
      out.albedo = vec3f(0.055, 0.056, 0.060)*(0.8 + 0.4*wear);
      out.rough = 0.6;
    } else if ((panel == 1 || corner) && abs(p.x + 0.95) < 0.52) {
      let rack = rackAt(vec2f(-sign(p.z)*(p.x + 0.95), select(p.y, 1.42*p.y - 0.09, corner)), t, foot);
      out.albedo = vec3f(0.155, 0.160, 0.165)*rack.tone*(0.75 + 0.5*wear);
      out.lamp = 0.55*rack.keys.lamp;
      out.rough = 0.48;
      out.metal = 0.25;
    } else if (panel == 0 || p.x > 0.45) {
      // Painted panels between the windows, joints and a few screws.
      out.albedo = vec3f(0.085, 0.090, 0.098)*(0.80 + 0.4*wear);
      out.rough = 0.52;
      out.albedo *= 1.0 - 0.6*stroke(wall.glass - 0.076, 0.004, foot);
    } else {
      // Pads on the walls, along the cabin and around it.
      let round = select(p.z, p.y, upright);
      let pad = quilt(vec2f(select(p.x, p.z + 0.06, back)*3.1 + 0.2, round*4.2 + 0.31), foot*4.0);
      out.albedo *= pad.z*select(1.0, 0.55, back);
      out.bump += 0.55*(pad.x*select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), back) + pad.y*select(vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 0.0), upright));
    }
  } else if (kind == 1.0) {
    // A black seal by the glass, lamps at the foot of the ring, its brushed
    // metal, a painted flange.
    let g = wall.glass;
    let ring = smoothstep(0.012, 0.014 + 0.5*foot, g)*(1.0 - smoothstep(0.037, 0.039 + foot, g));
    let flange = smoothstep(0.037, 0.039 + foot, g);
    out.albedo = vec3f(0.012)*(1.0 - ring - flange) + ring*vec3f(0.66, 0.66, 0.65)*(0.66 + 0.55*wear) + flange*vec3f(0.115, 0.120, 0.128)*(0.8 + 0.4*wear);
    out.rough = mix(0.60, 0.32 + 0.20*blot.x, ring);
    out.metal = 0.45*ring;
    // From the ribbon, around the foot of the ring: a wide pixel sees it from
    // the bevel and from the reveal as well.
    let row = length(vec2f(g - 0.006, wall.own + 0.007));
    if (min(row, abs(g - 0.049) + 0.004) < 0.012 + 1.5*foot) {
      // Along the edge, and whether it bends here.
      let across = edgeOf(p, n);
      let along = cross(n, across);
      let straight = 1.0 - smoothstep(0.02, 0.10, length(edgeOf(p + 0.012*along, n) - across));
      let s = dot(p, along);
      // Lamps every 15 mm under a clear strip: a plain line in the corners, and
      // from too far to tell them apart.
      let away = (fract(s/0.015) - 0.5)*0.015;
      let blur = 0.50*foot*foot;
      let dots = 2.9*exp(-(away*away + row*row)/(0.0026*0.0026 + blur));
      let line = 0.72*exp(-row*row/(0.0030*0.0030 + blur));
      out.lamp = RIBBON*mix(line, dots, straight*(1.0 - smoothstep(0.003, 0.0075, foot)))*0.0030/sqrt(0.0030*0.0030 + blur)*(1.0 - 0.60*smoothstep(0.003, 0.009, foot));
      let bolt = length(vec2f((fract(s/0.090) - 0.5)*0.090, g - 0.049));
      out.albedo *= 1.0 + straight*(1.0 - smoothstep(0.002, 0.006, foot))*(1.3*inside(bolt - 0.0050, foot) - 0.7*stroke(bolt - 0.0072, 0.003, foot));
    }
  } else if (kind == 2.0) {
    let at = panelAt(p);
    let side = abs(p.z);
    out.albedo = vec3f(0.070, 0.073, 0.078)*(0.85 + 0.3*wear);
    out.rough = 0.55;
    out.metal = 0.15;
    // Two tall displays in front of each pilot, a page over another.
    let half = 0.135;
    let inner = side < 0.43;
    let a = vec2f(p.z - sign(p.z)*select(0.557, 0.303, inner), at.x + 0.18)/half;
    if (at.y > 0.004) {
      let wide = 0.105/half;
      out.albedo = vec3f(0.030);
      if (plate(a, vec2f(wide, 1.0)) < 0.0) {
        out.lamp = CABIN_SCREEN*screen(select(select(1, 0, inner), select(3, 2, inner), p.z > 0.0), a, wide, t, foot/half);
        out.albedo = vec3f(0.010);
        out.rough = 0.12;
        out.bump = vec3f(0.0);
      } else {
        let low = vec2f(a.x*half, at.x + 0.4285)/0.1065;
        let side = 0.105/0.1065;
        if (plate(low, vec2f(side, 1.0)) < 0.0) {
          out.lamp = 0.85*CABIN_SCREEN*page(inner, low, side, t + select(0.0, 31.0, p.z > 0.0), foot/0.1065);
          out.albedo = vec3f(0.010);
          out.rough = 0.12;
          out.bump = vec3f(0.0);
        } else {
          let gap = abs(abs(p.z) - 0.430);
          out.albedo = vec3f(0.070, 0.072, 0.076)*bezel(vec2f(gap - 0.0105, at.x), foot)*step(max(gap - 0.022, abs(at.x + 0.300) - 0.240), 0.0);
        }
      }
    } else if (abs(side - 0.955) < 0.225 && at.x > -0.60) {
      let spot = vec2f(p.z - sign(p.z)*0.955, at.x);
      var board: Board;
      if (p.z < 0.0) { board = switchBoard(spot, foot); } else { board = radioBoard(spot, t, foot); }
      out.albedo = mix(out.albedo*(1.0 - board.dark), vec3f(0.62, 0.58, 0.48), clamp(0.8*board.paint, 0.0, 1.0));
      out.lamp = board.lamp + 0.085*vec3f(1.0, 0.86, 0.62)*board.paint;
      out.metal = 0.0;
    } else {
      // Keys around them, amber lamps in the middle, and a row over it all.
      let up = at.x + 0.18;
      let cell = select(vec2f(0.0185, 0.0135), vec2f(0.0205, 0.0195), side < 0.17);
      let keys = keysAt(vec2f(p.z, up)/cell + vec2f(0.5, 0.0), 2.0, side < 0.17 && up < 0.03, t, foot/cell);
      let block = plate(vec2f(side, up), vec2f(0.133, 0.135));
      let on = inside(block, foot);
      let rim = abs(side - 0.430) - 0.2605;
      if (abs(rim) < 0.0125 && abs(at.x + 0.300) < 0.240) { out.albedo = vec3f(0.070, 0.072, 0.076)*bezel(vec2f(rim, at.x), foot); }
      if (abs(at.x + 0.5605) < 0.0125 && abs(side - 0.435) < 0.225) { out.albedo = vec3f(0.070, 0.072, 0.076)*bezel(vec2f(at.x + 0.5605, side), foot); }
      out.albedo *= mix(1.0, 0.8*keys.shade, on)*(1.0 - 0.6*stroke(block - 0.010, 0.004, foot));
      out.lamp = 1.15*on*keys.lamp;
    }
  } else if (kind == 3.0) {
    out.albedo = vec3f(0.085, 0.087, 0.092)*(0.75 + 0.5*wear);
    // The shells of the seats: a sunk plate, screws, a pocket.
    let s = seatAt(p);
    if (n.x < -0.6 && p.x > -0.3) {
      let sunk = plate(vec2f(s.y - 0.02, s.z), vec2f(0.29, 0.150));
      let screw = length(vec2f(abs(s.y - 0.02) - 0.26, abs(s.z) - 0.120));
      let pocket = plate(vec2f(s.y + 0.17, s.z), vec2f(0.13, 0.105));
      out.albedo *= 1.0 - 0.7*stroke(sunk, 0.006, foot) - 0.6*stroke(screw - 0.008, 0.003, foot);
      out.albedo = mix(out.albedo, vec3f(0.125, 0.130, 0.130)*(0.7 + 0.6*blot.x), 1.0 - smoothstep(0.0, foot, pocket));
      out.albedo *= 1.0 - 0.6*stroke(pocket, 0.005, foot) - 0.4*stroke(s.y + 0.075, 0.006, foot)*step(pocket, 0.0);
    }
    out.rough = 0.38 + 0.20*blot.x;
    out.metal = 0.4;
  } else if (kind == 4.0) {
    // Blue-grey leather, sewn in channels across; paler on the headrest.
    let s = seatAt(p);
    let head = step(0.42, s.y);
    let row = fract(s.y*mix(15.0, 21.0, head)) - 0.5;
    let show = 1.0 - smoothstep(0.008, 0.035, foot);
    out.albedo = mix(vec3f(0.115, 0.138, 0.155), vec3f(0.210, 0.245, 0.265), head)*(0.80 + 0.35*blot.x)*(1.0 - 0.60*show*smoothstep(0.38, 0.49, abs(row)));
    out.bump.y += 0.9*show*row*smoothstep(0.15, 0.5, abs(row));
    out.rough = 0.50;
  } else if (kind == 5.0) {
    // Grey boxes with latches, a counter in red, keys at the far end.
    out.albedo = vec3f(0.070, 0.073, 0.078)*(0.8 + 0.4*wear);
    out.rough = 0.48;
    out.metal = 0.25;
    if (n.y > 0.5) {
      let at = vec2f(p.z, p.x - 0.90);
      let size = vec2f(0.150, 0.165);
      let g = at/size + vec2f(0.0, 0.5);
      let id = floor(g);
      let f = (fract(g) - 0.5)*size;
      let slab = plate(f, 0.5*size - 0.006);
      if (abs(p.z) < 0.150) {
        let tone = 0.10 + 0.13*shipHash(id, 7.0);
        out.albedo = vec3f(1.0, 1.02, 1.05)*tone*(0.75 + 0.5*wear)*(1.0 - 0.85*inside(-slab, foot));
        let latch = plate(f, vec2f(0.020, 0.013));
        out.albedo *= 1.0 - 0.7*stroke(latch, 0.005, foot) - 0.5*inside(length(abs(f) - vec2f(0.055, 0.062)) - 0.004, foot);
        if (id.y == 2.0) {
          let cell = vec2f(0.0165, 0.0155);
          let keys = keysAt(f/cell + 32.0*id, 5.0, id.x < 0.0, t, foot/cell);
          let on = inside(plate(f, vec2f(0.060, 0.066)), foot);
          out.albedo *= mix(1.0, 0.5*keys.shade, on);
          out.lamp = 1.0*on*keys.lamp;
        } else if (id.y == 0.0) {
          let glass = plate(f, vec2f(0.058, 0.030));
          let big = 0.0066;
          out.albedo = mix(out.albedo, vec3f(0.015), inside(glass, foot));
          out.lamp = INK_RED*0.9*number((f + vec2f(0.052, 0.0165))/big, select(floor(t*7.0) + 4210.0, 1283.0 + floor(6.0*sin(0.2*t)), id.x < 0.0), 4, 1, foot/big);
        }
      }
    }
  } else if (kind == 6.0) {
    out.albedo = vec3f(0.062, 0.065, 0.070)*(0.8 + 0.4*wear);
    out.rough = 0.5;
    out.metal = 0.2;
    let s = consoleAt(p);
    let side = abs(s.z);
    if (s.x < -CONSOLE.x + 0.006 && side < 0.335) {
      let half = 0.062;
      let upper = s.y > 0.0;
      let a = vec2f(s.z, s.y - select(-0.070, 0.070, upper))/half;
      if (plate(a, vec2f(1.42, 1.0)) < 0.0) {
        out.lamp = CABIN_SCREEN*screen(select(5, 4, upper), a, 1.42, t, foot/half);
        out.albedo = vec3f(0.010);
        out.rough = 0.12;
        out.bump = vec3f(0.0);
      } else {
        let cell = vec2f(0.0180, 0.0140);
        let keys = keysAt(vec2f(s.z, s.y)/cell, 6.0, false, t, foot/cell);
        let block = min(plate(vec2f(side - 0.160, s.y), vec2f(0.048, 0.135)), plate(vec2f(side - 0.272, s.y), vec2f(0.048, 0.135)));
        let on = inside(block, foot);
        out.albedo *= mix(1.0, 0.8*keys.shade, on)*(1.0 - 0.6*stroke(block - 0.006, 0.003, foot));
        out.lamp = 1.15*on*keys.lamp;
      }
    } else if (s.y < -CONSOLE.y + 0.006) {
      let cell = vec2f(0.024, 0.021);
      let keys = keysAt(vec2f(s.z, s.x)/cell, 9.0, true, t, foot/cell);
      let on = inside(plate(vec2f(side - 0.20, s.x), vec2f(0.095, 0.060)), foot);
      out.albedo *= mix(1.0, keys.shade, on);
      out.lamp = 0.45*on*keys.lamp;
    }
  } else if (kind == 7.0) {
    out.albedo = vec3f(0.022, 0.022, 0.024);
    out.rough = 0.72;
    if (p.x > 1.45) {
      out.albedo = vec3f(0.046, 0.045, 0.044)*(0.75 + 0.5*wear);
      out.rough = 0.40 + 0.18*blot.x;
    }
    if (n.y > 0.7 && p.x > 1.45) {
      // The hood, in padded lengths sewn together.
      let seam = abs(fract(p.z/0.46 + 0.5) - 0.5)*0.46;
      out.albedo *= (1.0 - 0.7*stroke(seam, 0.007, foot))*(1.0 + 0.9*stroke(seam - 0.013, 0.003, foot) + 0.9*stroke(p.x - 1.58, 0.003, foot));
    }
  } else if (kind == 8.0) {
    out.albedo = vec3f(0.30, 0.30, 0.29)*(0.75 + 0.5*wear);
    out.rough = 0.34;
    out.metal = 0.8;
  } else if (kind == 9.0) {
    out.albedo = vec3f(0.17, 0.17, 0.165)*(0.8 + 0.4*wear);
    out.rough = 0.45;
    out.metal = 0.4;
    // Its name in stencil, stiffeners pressed in the door, screws around it.
    let at = vec2f(-p.z, p.y + 0.10);
    let r = length(at);
    if (r < 0.56) {
      out.albedo *= 1.0 - 0.6*stroke(r - 0.50, 0.006, foot) - 0.6*stroke(r - 0.235, 0.006, foot)
        - 0.6*step(0.235, r)*step(r, 0.50)*stroke(min(abs(at.x + at.y), abs(at.x - at.y))*0.707, 0.007, foot);
      let turn = (fract(atan2(at.y, at.x)/(2.0*PI)*24.0) - 0.5)/24.0*2.0*PI*r;
      out.albedo *= 1.0 - 0.7*inside(length(vec2f(turn, r - 0.528)) - 0.007, foot);
      out.albedo = mix(out.albedo, vec3f(0.50, 0.40, 0.16), 0.85*word((at - vec2f(-0.150, 0.325))/0.0150, 2999616120u, foot/0.0150));
    }
  } else if (kind == 11.0) {
    // Levers of the switches, and the slide.
    out.albedo = vec3f(0.62, 0.61, 0.58)*(0.8 + 0.3*wear);
    out.rough = 0.38;
    out.metal = 0.30;
  } else {
    // Pale ribs with holes to spare weight, and a bolt between two of them.
    out.albedo = vec3f(0.36, 0.36, 0.345)*(0.70 + 0.5*wear);
    out.rough = 0.45;
    let along = atan2(p.y + 0.1, abs(p.z))*8.0;
    let mid = abs(p.x + 0.95) - 0.55;
    let hole = length(vec2f((fract(along) - 0.5)/8.0, mid));
    let bolt = length(vec2f((fract(along + 0.5) - 0.5)/8.0, abs(mid) - 0.018));
    out.albedo *= 1.0 - 0.92*inside(hole - 0.016, foot) - 0.6*stroke(bolt - 0.005, 0.003, foot);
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
    var light = inp.bright*select(0.85, 1.25, i == 1);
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
  sum += dull*mean*hollow*(FILL_GLASS*glass/(0.35 + r2) + FILL_ALL + 0.10*max(-n.x, 0.0));
  for (var side = -1.0; side < 2.0; side += 2.0) {
    let to = vec3f(clamp(p.x, -1.7, -0.3), 0.60, side*0.98) - p;
    let far = dot(to, to);
    sum += dull*hollow*vec3f(0.75, 0.86, 1.0)*(CABIN_LAMP*0.011*max(0.25 + 0.75*dot(n, to)*inverseSqrt(far), 0.0)/(0.05 + far));
  }
  let desk = vec3f(1.45, -0.52, clamp(p.z, -0.8, 0.8)) - p;
  let gap = dot(desk, desk);
  sum += dull*hollow*vec3f(0.30, 0.95, 0.95)*(CABIN_LAMP*0.026*max(0.2 + 0.8*dot(n, desk)*inverseSqrt(gap), 0.0)/(0.06 + gap));
  // The ribbon of lamps grazes the ring over it, and the reveal below.
  let wall = wallAt(p);
  if (wall.own > -0.045 && wall.glass < 0.10) {
    let to = vec2f(0.006 - wall.glass, wall.own + 0.012);
    sum += (0.6*dull + 0.8*F0)*RIBBON*(CABIN_LAMP*0.000085/(0.00010 + dot(to, to)));
  }
  // The windows in what shines.
  let r = reflect(d, n);
  let k = pow(1.0 - max(dot(n, v), 0.0), 5.0);
  let sees = smoothstep(0.35 + 0.4*stuff.rough, 0.95, dot(r, toGlass*inverseSqrt(r2)));
  sum += (F0 + (1.0 - F0)*k*(1.0 - stuff.rough))*mean*hollow*(0.55*sees + 0.03);
  // The disk itself, long and low, in what faces the windows at a grazing angle.
  let band = r - inp.sun.xyz*dot(r, inp.sun.xyz);
  let spread = 0.10 + 0.5*stuff.rough*stuff.rough;
  let streak = exp(-band.y*band.y/(spread*spread) - 1.6*(1.0 - dot(r, inp.sun.xyz)));
  sum += (F0 + (1.0 - F0)*k)*inp.bright*hollow*(1.0 - stuff.rough)*(0.42*streak*step(0.0, dot(r, inp.sun.xyz)));
  // Cloth and worn edges against the light.
  let rim = pow(1.0 - max(dot(n, v), 0.0), 3.0)*smoothstep(0.0, 0.9, dot(d, toGlass*inverseSqrt(r2)));
  sum += (0.25 + dull)*mean*hollow*(0.42*rim);
  return sum + CABIN_LAMP*stuff.lamp;
}
// The panel a pane lies in: across it to the right, up along it, outwards.
fn paneAxes(p: vec3f) -> mat3x3f {
  let q = vec3f(p.xy, abs(p.z));
  var n = WALL_FRONT;
  if (beyond(q, WALL_FLANK) > beyond(q, n)) { n = WALL_FLANK; }
  if (beyond(q, WALL_SIDE) > beyond(q, n)) { n = WALL_SIDE; }
  if (beyond(q, WALL_ROOF) > beyond(q, n)) { n = WALL_ROOF; }
  if (beyond(q, WALL_CORNER) > beyond(q, n)) { n = WALL_CORNER; }
  let out = vec3f(n.xy, select(-n.z, n.z, p.z >= 0.0));
  // Up is where the wind of the flight pushes: away from the bow.
  let along = normalize(vec3f(-1.0, 0.55, 0.0) - out*dot(vec3f(-1.0, 0.55, 0.0), out));
  return mat3x3f(cross(along, out), along, out);
}
// Water on the glass at s (m): the slope of its surface in xy, and how much of
// the pixel it covers. Beads that swell and dry one by one, and drops that the
// wind drives up the pane, each with the small ones it leaves behind.
fn dropsAt(s: vec2f, foot: f32, time: f32) -> vec3f {
  var out = vec3f(0.0);
  for (var k = 0; k < 2; k++) {
    let cell = select(0.034, 0.013, k == 1);
    let g = s/cell + 17.0*f32(k);
    let id = floor(g);
    let clock = time/200.0*round(mix(14.0, 34.0, shipHash(id, 1.7 + f32(k)))) + shipHash(id, 3.1);
    let age = fract(clock);
    let turn = floor(clock)%50.0;
    let much = shipHash(id + turn, 5.3);
    if (much > 0.46*smoothstep(0.30, 0.62, grain(vec3f(s, 1.0), 4.0, foot).x + 0.12)) { continue; }
    let r = (0.13 + 0.24*shipHash(id + turn, 7.9))*smoothstep(0.0, 0.05, age)*(1.0 - smoothstep(0.55, 1.0, age));
    let at = 0.5 + 0.24*(vec2f(shipHash(id + turn, 9.2), shipHash(id + turn, 11.8)) - 0.5);
    var e = fract(g) - at;
    // Not quite round.
    e *= vec2f(1.0 + 0.25*e.y/max(r, 0.05), 0.88);
    let far = length(e);
    let cover = clamp(0.5 + (r - far)*cell/max(foot, 1e-5), 0.0, 1.0)*smoothstep(0.02, 0.06, r);
    if (cover > out.z) { out = vec3f(e/max(r, 0.02), cover); }
  }
  // Runners.
  let lane = 0.085;
  let x = s.x/lane;
  let id = floor(x);
  let own = shipHash(vec2f(id, 4.0), 2.2);
  let long = 1.6;
  let clock = time/200.0*round(mix(16.0, 40.0, own)) + shipHash(vec2f(id, 8.0), 6.1);
  let turn = floor(clock)%80.0;
  if (shipHash(vec2f(id, turn), 1.4) < 0.7) {
    let f = fract(clock);
    // It holds, then slips.
    let head = long*(f + 0.045*sin(18.0*f + 6.3*own) + 0.018*sin(47.0*f)) - 0.75;
    let bend = 0.5 + 0.16*sin(9.0*s.y + 6.3*own) + 0.06*sin(31.0*s.y + 20.0*own);
    var e = vec2f((x - id - bend)*lane, s.y - head);
    let r = 0.0070 + 0.0050*shipHash(vec2f(id, turn), 3.7);
    let drop = vec2f(e.x, e.y*select(0.62, 1.0, e.y > 0.0));
    let cover = clamp(0.5 + (r - length(drop))/max(foot, 1e-5), 0.0, 1.0);
    if (cover > out.z) { out = vec3f(drop/r, cover); }
    // Its wake: a thin film, then beads.
    let behind = -e.y;
    if (behind > 0.0 && behind < 0.55) {
      let y = s.y/0.017;
      let b = floor(y);
      let rb = 0.0042*(0.4 + 0.8*shipHash(vec2f(id, b), 2.9))*(1.0 - behind/0.55);
      let eb = vec2f(e.x + 0.004*(shipHash(vec2f(b, id), 5.9) - 0.5), (y - b - 0.5)*0.017);
      let bead = clamp(0.5 + (rb - length(eb))/max(foot, 1e-5), 0.0, 1.0);
      if (bead > out.z) { out = vec3f(eb/max(rb, 1e-4), bead); }
    }
  }
  return out;
}
// Frost on the glass at s, edge (m) from its frame: how much it covers, and how
// much it shines. Needles at sixty degrees from one another, each growing from
// the others, close together by the frame and scattered farther in.
fn frostAt(s: vec2f, edge: f32, foot: f32) -> vec2f {
  let bloom = grain(vec3f(s, 3.0), 7.0, foot).x;
  let far = edge - 0.034 - 0.46*max(bloom - 0.44, 0.0) - 0.050*(grain(vec3f(s, 9.0), 38.0, foot).x - 0.5);
  if (far > 0.10) { return vec2f(0.0); }
  var needle = 0.0;
  var shine = 0.0;
  let warp = 0.006*grain(vec3f(s, 5.0), 23.0, foot).yz;
  for (var k = 0; k < 3; k++) {
    let p = turned(s + warp, 1.0471976*f32(k) + 0.3);
    let long = grain(vec3f(p.x*0.13, p.y, 7.0*f32(k)), 210.0, foot).x;
    let thin = grain(vec3f(p.x*0.10, p.y, 5.0 + 7.0*f32(k)), 560.0, foot).x;
    needle = max(needle, smoothstep(0.50, 0.72, 0.60*long + 0.40*thin));
    shine += 0.5*thin;
  }
  let crust = 1.0 - smoothstep(-0.030, 0.040, far);
  let reach = 1.0 - smoothstep(-0.01, 0.10, far);
  return vec2f(clamp(crust*(0.62 + 0.38*needle) + reach*reach*needle*0.85, 0.0, 1.0), clamp(shine - 0.35 + 0.7*needle, 0.0, 1.0));
}
// What a drop shows: the world upside down.
fn worldSeen(l: vec3f, inp: CabinOut) -> vec3f {
  let high = dot(l, inp.up);
  let away = length(l - inp.sun.xyz);
  let sky = inp.sky*(1.6 + 1.2*exp(-6.0*max(high, 0.0))) + inp.bright*(0.020 + 0.32*exp(-9.0*away*away));
  let sea = inp.below*1.2 + inp.bright*0.03*exp(-5.0*away*away);
  return mix(sea, sky, smoothstep(-0.05, 0.06, high));
}
// What the windows spread in the cabin: most of it stays in the dark.
const FILL_GLASS = 0.55;
const FILL_ALL = 0.013;
const CABIN_SCREEN = 1.15;
// Level of the lamps and screens aboard, against the light of the disk.
const CABIN_LAMP = 3.0;
// Only the broad shapes of the panel survive in the laminated glass.
// Intersect its tilted plane once, without tracing the cabin a second time.
fn panelEcho(at: vec3f, reflected: vec3f, foot: f32) -> vec3f {
  let slope = dot(reflected.xy, vec2f(0.917, -0.399));
  if (slope <= 0.015) { return vec3f(0.0); }
  let t = (0.018 - panelAt(at).y)/slope;
  if (t <= 0.0 || t > 3.0) { return vec3f(0.0); }
  let hit = at + t*reflected;
  let p = vec2f(abs(hit.z), panelAt(hit).x + 0.18);
  let blur = 0.026 + min(0.05, foot/slope);
  let display = plate(vec2f(abs(p.x - 0.430) - 0.127, p.y), vec2f(0.105, 0.135));
  let keys = plate(p - vec2f(0.0, -0.058), vec2f(0.14, 0.043));
  return CABIN_LAMP*(0.012*INK*inside(display, blur) + 0.007*INK_AMBER*inside(keys, blur));
}
// The nose of the ship, out there under the windshield: a flat wedge like that of
// the shuttles, its corners cut off, 3.3 m long. How far inside its outline (m),
// and which way that is.
const BOW = vec4f(2.20, 3.30, 1.30, -0.365); // start, length, half width, height
const BOW_FALL = 0.022;
fn bowRim(at: vec2f) -> vec3f {
  let u = at.x - BOW.x;
  let v = abs(at.y);
  let side = 0.972*(BOW.z - 0.24*u - v);
  let cut = 0.60*(BOW.y - u) + 0.80*(0.16 - v);
  if (BOW.y - u < min(side, cut)) { return vec3f(BOW.y - u, 1.0, 0.0); }
  return select(vec3f(cut, 0.60, 0.80), vec3f(side, 0.233, 0.972), side < cut);
}
fn bowLight(eye: vec3f, d: vec3f, pix: f32, inp: CabinOut) -> vec4f {
  let fall = d.y + BOW_FALL*d.x;
  if (d.x < 0.2 || fall > -1e-3) { return vec4f(0.0); }
  let near = (eye.y - BOW.w + BOW_FALL*(eye.x - BOW.x))/-fall;
  let p = eye + near*d;
  if (p.x < BOW.x - 0.10) { return vec4f(0.0); }
  let edge = bowRim(p.xz);
  let rim = edge.x;
  let nv = max(-fall, 0.02);
  let span = pix*near*length(vec2f(edge.y/nv, edge.z));
  let cover = clamp(0.5 + rim/span, 0.0, 1.0);
  if (cover <= 0.0) { return vec4f(0.0); }
  // Round from side to side, and rolling over at the rim.
  let over = 0.25*(1.0 - smoothstep(0.0, 0.17, rim));
  let n = normalize(vec3f(BOW_FALL + over*edge.y, 1.0, 0.10*p.z + over*edge.z*sign(p.z)));
  // A pixel is long along the nose, narrow across it.
  let foot = pix*near;
  let long = foot/nv;
  let stain = grain(p, 1.1, 0.5*long);
  let blot = grain(p + 3.7, 5.0, 0.5*long);
  let dirt = smoothstep(0.42, 0.95, 0.62*stain.x + 0.50*blot.x);
  var albedo = vec3f(0.74, 0.69, 0.585)*mix(vec3f(1.0), vec3f(0.70, 0.66, 0.60), dirt);
  var rough = 0.40 + 0.20*(blot.x - 0.5);
  // Long tiles that close in on the tip, then a hem of ribbed felt in blocks.
  let fan = p.z/(BOW.z - 0.24*(p.x - BOW.x))*3.5;
  let row = floor(fan);
  let run = p.x*1.35 + 3.7*shipHash(vec2f(row, 1.0), 31.0);
  let h = shipHash(vec2f(floor(run), row), 32.0);
  let joint = max(hairline((0.5 - abs(fract(fan) - 0.5))*0.26, 0.0045, foot), hairline((0.5 - abs(fract(run) - 0.5))/1.35, 0.0060, long));
  albedo *= (1.0 + 0.14*(h - 0.6))*(1.0 - 0.72*joint);
  let soft = 0.004 + 0.4*mix(foot, long, 0.4);
  let felt = 1.0 - smoothstep(0.17 - soft, 0.17 + soft, rim);
  let tip = step(BOW.y - (p.x - BOW.x), rim + 0.02);
  let turn = mix(p.x*3.1, p.z*3.1 + 0.5, tip);
  let tone = shipHash(vec2f(floor(turn), sign(p.z)), 33.0);
  let ends = hairline((0.5 - abs(fract(turn) - 0.5))/3.1, 0.010, mix(long, foot, tip));
  let rib = cos(mix(p.x, p.z, tip)*260.0)*(1.0 - smoothstep(0.004, 0.010, mix(long, foot, tip)));
  albedo = mix(albedo, vec3f(0.215, 0.185, 0.165)*(0.75 + 0.55*tone)*(1.0 + 0.30*rib)*(1.0 - 0.7*ends), felt);
  albedo *= 1.0 - 0.6*hairline(abs(rim - 0.17), 0.008, 0.5*foot + 0.2*long);
  rough = mix(rough, 0.95, felt);
  // The disk ahead, the gas below, and both in the satin of the tiles.
  let key = inp.bright*sphereLight(dot(n, inp.sun.xyz), inp.sun.w);
  let around = mix(inp.sky, inp.below, 0.35);
  let k = 0.04 + 0.96*pow(1.0 - nv, 5.0)*(1.0 - 0.9*rough);
  // In the shade of the cabin close to the glass.
  let open = mix(0.30, 1.0, smoothstep(-0.1, 1.9, p.x - BOW.x));
  let look = reflect(d, n);
  let sheen = inp.bright*0.55*exp(-(2.0 - 2.0*dot(look, inp.sun.xyz))/(0.10 + rough*rough)) + around;
  return vec4f(cover*open*(albedo*(0.62*key + around) + k*sheen), cover);
}
@fragment fn fsCabin(inp: CabinOut) -> @location(0) vec4f {
  let d = normalize(inp.d);
  let eye = vec3f(GLASS_X - ship.place.w, 0.0, 0.0) + ship.lean.xyz;
  let pix = pixAng();
  var s = 0.02;
  var hit = vec3f(1e3, 0.0, 0.0);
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
    if (h.z > CABIN_THICK) { out = true; break; }
  }
  if (!out) { best = 0.0; }
  let cover = 1.0 - smoothstep(0.12, 0.85, best);
  var light = vec3f(0.0);
  var over = vec3f(0.0); // water, ice or dust on the glass
  var veil = 0.0;
  if (out) {
    // Fine scratches of the glass, in circles around the light, and smudges.
    // Anchor the smudges on the pane instead of the last ray-marching step.
    let glass = wallExit(eye, d, 0.0);
    let at = eye + glass*d;
    let to = d - inp.sun.xyz;
    let r = length(to);
    // Six full repeats of the 16-cell texture around the light. The seam
    // at +/- pi joins exactly. Filter angular detail near the centre too.
    let scale = 6.0*16.0/(9.0*2.0*PI);
    let radial = length(to.yz);
    let angle = atan2(to.y, select(to.z, 1.0, radial < 1e-6));
    let arc = grain(vec3f(r*34.0, angle*scale, 0.5), 9.0, pix*max(34.0, scale/max(radial, 1e-6))).x;
    let pane = paneAxes(at);
    let edge = -wallAt(at).glass;
    let foot = pix*glass/max(dot(d, pane[2]), 0.2);
    if (inp.wet.x > 0.0) {
      let s = vec2f(dot(at, pane[0]), dot(at, pane[1]));
      var drop = dropsAt(s, foot, ship.above.w);
      veil = drop.z*inp.wet.x*smoothstep(0.0, 0.004, edge);
      let slope = min(dot(drop.xy, drop.xy), 1.0);
      // Bent the other way by the round of the drop; dark along its rim.
      let l = normalize(d - (pane[0]*drop.x + pane[1]*drop.y)*(0.55 + 0.75*slope));
      let n = normalize(pane[2] - (pane[0]*drop.x + pane[1]*drop.y)*-1.1);
      let glint = pow(max(dot(n, normalize(inp.sun.xyz - d)), 0.0), 60.0);
      over = worldSeen(l, inp)*(1.0 - 0.75*slope*slope*slope) + inp.bright*0.10*glint;
    }
    if (inp.wet.y > 0.0) {
      let s = vec2f(dot(at, pane[0]), dot(at, pane[1]));
      let ice = frostAt(s, edge, foot);
      veil = 0.92*ice.x*inp.wet.y;
      let away = length(d - inp.sun.xyz);
      over = inp.sky*(1.5 + 1.1*ice.y) + inp.bright*(0.030 + 0.24*exp(-3.0*away*away))*(0.45 + 1.1*ice.y);
    }
    if (inp.wet.y < 0.0) {
      // Dust: it settles along the frame, and lies thin where the wind smears it.
      let s = vec2f(dot(at, pane[0]), dot(at, pane[1]));
      let film = grain(vec3f(s, 3.0), 7.0, foot).x;
      let fine = grain(vec3f(s.x*0.35, s.y, 5.0), 260.0, foot).x;
      let pile = 1.0 - smoothstep(0.0, 0.15, edge + 0.12*(film - 0.5));
      veil = -inp.wet.y*(0.55*pile*pile*(0.55 + 0.45*fine) + 0.11*smoothstep(0.42, 0.72, film)*(0.35 + 0.65*fine));
      let away = length(d - inp.sun.xyz);
      over = vec3f(0.84, 0.60, 0.38)*(inp.sky*1.3 + inp.bright*(0.016 + 0.15*exp(-3.0*away*away)));
    }
    veil *= 1.0 - cover;
    // Laminated glass is never clean: smears, dust by the seal. It shows
    // against the light, and next to the lamps of the frame.
    let film = grain(at + 2.2, 5.0, pix*glass);
    let wiped = smoothstep(0.10, 0.45, abs(film.y + 0.6*film.z));
    let dust = exp(-max(edge, 0.0)/0.050)*(0.5 + film.x);
    let dirt = 0.25 + 1.5*film.x*film.x + 0.7*wiped*film.x + 1.2*dust;
    light = (1.0 - cover)*inp.bright*(0.0105*exp(-2.2*r)*dirt*(0.6 + 1.2*smoothstep(0.55, 0.80, arc)));
    light += (1.0 - cover)*RIBBON*(CABIN_LAMP*0.0045*exp(-max(edge, 0.0)/0.022)*(0.4 + dirt));
    light += (1.0 - cover - veil)*smoothstep(0.0, 0.025, edge)*panelEcho(at, reflect(d, pane[2]), foot);
  }
  var nose = vec4f(0.0);
  if (out) {
    nose = (1.0 - cover - veil)*bowLight(eye, d, pix, inp);
    light += nose.xyz;
  }
  if (cover > 0.0) { light += cover*cabinColour(eye + near*d, hit.y, d, pix*near, inp); }
  return vec4f(min(light + over*veil, vec3f(65504.0)), cover + veil + nose.w);
}
