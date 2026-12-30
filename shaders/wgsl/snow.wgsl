// Snow that flies past the camera over the frozen planet, and grains of sand over
// the desert (Cinema). Appended to
// scene.wgsl as a module of its own and laid over the finished picture, at its
// full size: a soft stroke for each flake, as long as it goes during an instant
// of the eye. No ray of the scene knows about it. Lengths are in sides of the
// box of air that goes with the camera, speeds per second.
const FLAKES = 2600u;
struct FlakeOut {
  @builtin(position) pos: vec4f,
  @location(0) at: vec2f,                     // across the stroke and along it
  @location(1) @interpolate(flat) light: vec4f,
  @location(2) @interpolate(flat) ends: f32,  // its half length, in half widths
}
// The way of a pixel near the camera, along the axes of the planet: as shipRay
// over the ocean, the ray in the frame that moves with it.
fn groundWay(uv: vec2f, axes: mat3x3f, centre: vec3f) -> vec3f {
  let a = 0.5*spinOn();
  let start = launchAt(uv);
  let flow = kerrFlow(start.pos, start.photon.xyz, start.photon.w, a);
  let Omega = 1.0/(pow(u.probe.y, 1.5)/0.70710678118 + a);
  return normalize((flow.dx + cross(probeNormal(), centre)*(Omega*flow.delayRate))*axes);
}
@vertex fn vsFlake(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> FlakeOut {
  var out: FlakeOut;
  out.pos = vec4f(2.0, 2.0, 0.0, 1.0);
  let centre = probeCenter(u.res_time_steps.z);
  let hole = -normalize(centre);
  let north = -probeNormal();
  let axes = mat3x3f(hole, north, normalize(cross(north, hole)));
  let eye = (u.camPos_focal.xyz - centre)*axes/u.probe.w;
  let high = length(eye);
  let zenith = eye/high;
  // It thins out on the way up to the frozen clouds, drifts between them, and
  // there is none over them.
  var much = mix(1.0, 0.5, smoothstep(0.004, ICE_DECK - ICE_PLATE, high - 1.0))*(1.0 - smoothstep(0.019, 0.025, high - 1.0));
  // Sand is heavier: there is less and less of it, and none over the rocks.
  let sand = sandOn();
  if (sand) { much = 0.75*(1.0 - smoothstep(0.003, 1.3*SAND_TOP, high - 1.0)); }
  let id = f32(k);
  if (id >= much*f32(FLAKES)) { return out; }
  // The camera in those axes.
  let focal = u.camPos_focal.w;
  let ahead = groundWay(vec2f(0.0), axes, centre);
  let aside = groundWay(vec2f(0.05*focal, 0.0), axes, centre);
  let right = normalize(aside - ahead*dot(aside, ahead));
  let top = cross(right, ahead);
  // The wind of the snow that runs over the ground (iceLook), in gusts. The box
  // stands on the ground, where it blows the same way everywhere: along axes
  // that turn as the camera goes, the time gone by would throw the flakes about.
  let time = u.res_time_steps.z;
  let east = normalize(cross(vec3f(0.0, 1.0, 0.0), zenith));
  let ground = mat3x3f(east, zenith, cross(east, zenith));
  let own = hash13(vec3f(id, 3.0, 7.0));
  let wind = vec3f(0.62 + 0.30*own, -0.11 - 0.10*hash13(vec3f(id, 9.0, 1.0)), 0.0)*select(1.0, 1.7, sand);
  let sway = 0.020*vec3f(sin(1.7*time + 6.3*own), sin(2.3*time + 40.0*own), cos(1.9*time + 17.0*own));
  let seed = vec3f(hash13(vec3f(id, 1.0, 4.0)), hash13(vec3f(id, 2.0, 5.0)), hash13(vec3f(id, 6.0, 8.0)));
  let p = ground*(fract(seed + fract(wind*time) + sway) - 0.5);
  let far = length(p);
  let z = dot(p, ahead);
  if (z < 0.06) { return out; }
  let q = p - ground*(select(0.012, 0.0045, sand)*wind);
  let head = focal*vec2f(dot(p, right), dot(p, top))/z;
  let tail = focal*vec2f(dot(q, right), dot(q, top))/max(dot(q, ahead), 0.02);
  let pixel = 2.0/u.res_time_steps.y;
  let size = select(0.00085, 0.00042, sand)*(0.7 + 1.5*pow(hash13(vec3f(id, 5.0, 2.0)), 3.0))*focal/z;
  // Close to the lens it is out of focus: wider, and fainter by as much.
  let blur = 0.0032*focal*max(0.12/z - 1.0, 0.0)*0.6;
  let wide = max(size + blur, 0.75*pixel);
  let way = tail - head;
  let long = length(way);
  let along = select(vec2f(1.0, 0.0), way/long, long > 1e-6);
  let corner = vec2f(f32(i & 1u), f32(i >> 1u))*2.0 - 1.0;
  let half = 0.5*long + wide;
  let uv = 0.5*(head + tail) + along*(corner.x*half) + vec2f(-along.y, along.x)*(corner.y*wide);
  // What lights it: the disk, most of all against the light, and the sky.
  let r2 = dot(centre, centre);
  let s = PLANET_SOURCE*inverseSqrt(r2 + PLANET_SOURCE*PLANET_SOURCE);
  let gain = PLANET_SUN*(PLANET_LIGHT*144.0/max(r2, 1.0));
  let facing = max(p.x/far, 0.0);
  let light = gain*(planetSunlight(zenith.x, high - 1.0, s)*select(ICE_WHITE, vec3f(0.86, 0.60, 0.37), sand)*(0.16 + 0.70*pow(facing, 4.0)) + 2.2*planetAmbient(zenith.x, s)*select(vec3f(1.0), vec3f(1.05, 0.72, 0.42), sand));
  let share = min(size/wide, 1.0)*min(size/wide, 1.0);
  // A few are clear crystals, which flash as they turn.
  let flash = select(0.0, 9.0*pow(0.5 + 0.5*sin((3.0 + 5.0*own)*time + 60.0*own), 24.0), k%6u == 0u && !sand);
  let cover = select(0.95, 0.70, sand)*share*(wide/half*0.60 + 0.40)*smoothstep(0.06, 0.14, z)*(1.0 - smoothstep(0.36, 0.50, far));
  out.light = vec4f(light*(1.0 + flash), 1.0)*cover;
  out.at = vec2f(corner.x*half/wide, corner.y);
  out.ends = half/wide;
  let aspect = u.res_time_steps.x/u.res_time_steps.y;
  out.pos = vec4f((uv - vec2f(u.jitter_pad.x*aspect, u.jitter_pad.y))/vec2f(aspect, 1.0), 0.0, 1.0);
  return out;
}
@fragment fn fsFlake(inp: FlakeOut) -> @location(0) vec4f {
  // Round at both ends, soft all around.
  let x = max(abs(inp.at.x) - (inp.ends - 1.0), 0.0);
  let r2 = x*x + inp.at.y*inp.at.y;
  let soft = max(1.0 - r2, 0.0);
  return inp.light*(soft*soft);
}
