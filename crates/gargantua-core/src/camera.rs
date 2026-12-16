use crate::physics::{
    GEO_M, GeodesicState, RelativisticTelemetry, kerr_horizon_r, kerr_schild_beta,
};
use crate::settings::{
    BlackHolePreset, CameraMode, HALTON, ImageStyle, Metric, QualityPreset, Settings, ToneMap,
    history_weight,
};

pub const INTERSTELLAR_YAW: f64 = 0.28;
pub const INTERSTELLAR_PITCH: f64 = 0.060;
pub const INTERSTELLAR_DIST: f64 = 17.5;

const CINEMATIC_PERIOD: f64 = 48.0;
pub const FLYBY_PERIOD: f64 = 20.0;

/// Ocean planet radius (Rs), camera distance range (planet radii) and the
/// fraction of the half field between the view centre and the planet's limb.
pub const PLANET_RADIUS: f32 = 0.22;
pub const PLANET_DIST_MIN: f64 = 1.2;
pub const PLANET_DIST_MAX: f64 = 14.0;
const PLANET_AIM: f64 = 0.45;
/// Angles between the hole and the planet across which the view turns from
/// the pair to the planet alone.
const PLANET_DAY0: f64 = 1.1;
const PLANET_DAY1: f64 = 2.1;
const EARTH_RADIUS_KM: f64 = 6371.0;
const KM_PER_SOLAR_RS: f64 = 2.9532;
/// Default view: Gargantua rising behind the limb, a storm at dawn on the
/// right of the disc and the aurora over the night on its left.
const PLANET_YAW: f64 = -1.0;
const PLANET_PITCH: f64 = 0.35;
const PLANET_DIST: f64 = 1.9;
/// Where an approach to the planet starts: far out on the day side.
const PLANET_FAR: [f64; 3] = [-2.5, 0.12, 8.5];
const PLANET_GLIDE_MS: f64 = 7000.0;
const ORBIT_GLIDE_MS: f64 = 4500.0;

/// Ellis wormhole (E6, scene.wgsl): throat radius (Rs), distance of the far
/// mouth from the hole (Rs), its azimuth (behind the hole from the default
/// view) and elevation above the disk plane (rad), and the chart radius there
/// (throat radii). The camera keeps a proper distance l from the throat, out
/// to WORM_L_MAX in the other universe and to WORM_L_MIN on the hole's side;
/// it flies through in asinh(l/b), slow at the throat, to WORM_L_FLY.
pub const WORM_THROAT: f32 = 1.0;
pub const WORM_DIST: f32 = 20.0;
pub const WORM_AZIM: f32 = 2.8;
const WORM_ELEV: f64 = 0.12;
const WORM_MOUTH: f64 = 6.0;
const WORM_L_MAX: f64 = 40.0;
const WORM_L_MIN: f64 = -12.0;
const WORM_L0: f64 = 3.5;
const WORM_L_FLY: f64 = -7.0;
const WORM_FLY_MS: f64 = 9000.0;

/// The Sun (docs/roadmap/SOLEIL.md): its own scene, centred at the origin,
/// lengths in solar radii. Camera distance range from the centre, the
/// arrival view (limb across the frame, an active region on it), where the
/// approach starts, and the exposure against the hole's scene.
pub const SUN_DIST_MIN: f64 = 1.06;
pub const SUN_DIST_MAX: f64 = 12.0;
pub const SUN_RADIUS_KM: f64 = 695_700.0;
/// Sun time per second of the app at speed 1 (1 s = 1 min).
pub const SUN_TIME_SCALE: f64 = 60.0;
const SUN_YAW: f64 = 0.55;
const SUN_PITCH: f64 = -0.30;
const SUN_DIST: f64 = 1.45;
const SUN_FAR: [f64; 3] = [0.25, 0.05, 9.0];
const SUN_GLIDE_MS: f64 = 7000.0;
/// Active-region centres on the unit sphere, as SUN_REGION_C in sun.wgsl.
const SUN_REGIONS: [[f64; 3]; 10] = [
    [0.48143, 0.38942, 0.78523],
    [-0.55508, -0.29552, 0.77753],
    [0.96482, 0.21823, 0.14660],
    [-0.97761, -0.19867, 0.06933],
    [-0.14776, 0.14944, 0.97767],
    [0.76127, -0.35227, 0.54440],
    [-0.72431, 0.32557, 0.60777],
    [0.20174, -0.24192, 0.94909],
    [0.90342, -0.22495, -0.36501],
    [-0.81099, 0.29237, -0.50676],
];
/// The regions shown at each activity (Settings::sun_activity), as
/// sunRegionOn in sun.wgsl: 0 and 2 frame the arrival view.
const SUN_ACTIVE: [&[u8]; 3] = [&[0, 2], &[0, 1, 2, 3, 4, 5], &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]];
/// No flare asked for: a start long past.
const SUN_FLARE_NONE: f64 = -1.0e9;
/// Flares: one slot every SUN_FLARE_SLOT seconds of disc time, each flare
/// lasting SUN_FLARE_LIFE. Arch eruptions: one slot every SUN_LIFT_SLOT.
const SUN_FLARE_SLOT: f64 = 75.0;
const SUN_FLARE_LIFE: f64 = 50.0;
const SUN_LIFT_SLOT: f64 = 240.0;

/// Three values in [0, 1) hashed from a lattice point (lowbias32 finaliser,
/// as sunHash3 in sun.wgsl and index.html).
fn sun_hash3(x: i32, y: i32, z: i32) -> [f64; 3] {
    let mut h = (x as u32) ^ (y as u32).rotate_left(11) ^ (z as u32).rotate_left(22);
    h ^= h >> 16;
    h = h.wrapping_mul(0x7feb_352d);
    h ^= h >> 15;
    h = h.wrapping_mul(0x846c_a68b);
    h ^= h >> 16;
    [
        ((h & 0x7ff) as f64 + 0.5) / 2048.0,
        (((h >> 11) & 0x7ff) as f64 + 0.5) / 2048.0,
        ((h >> 22) as f64 + 0.5) / 1024.0,
    ]
}

fn smoothstep(e0: f64, e1: f64, x: f64) -> f64 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// What happens on the Sun at disc time t, worked out once per frame for
/// sun.wgsl (SOL6). Rows 0 and 1: the scheduled flare and the one asked
/// for (started at asked_t0 on region asked_region), as age (s), energy
/// (0: none), rise time (s), region. A slot of SUN_FLARE_SLOT seconds holds
/// one flare, starting 0 to 15 s in: 60 to 90 s apart, region and energy
/// hashed from the slot number. Under reduced motion a flare swells over 8 s,
/// held lower. Row 2: the arches' eruption, height and density factors of
/// arch 0 then arch 1: in half of the SUN_LIFT_SLOT slots one arch climbs,
/// thins and is gone by 20 s, then forms again from 40 to 75 s. The
/// scheduled flare picks among the regions of the activity (SUN_ACTIVE).
pub fn sun_events(
    t: f64,
    asked_t0: f64,
    asked_region: u8,
    reduced: bool,
    activity: u8,
) -> [[f32; 4]; 3] {
    let look = |age: f64, energy: f64, rise: f64, region: f64| -> [f32; 4] {
        let on = (0.0..SUN_FLARE_LIFE).contains(&age);
        let (energy, rise) = if reduced { (energy * 0.6, 8.0) } else { (energy, rise) };
        [age as f32, if on { energy as f32 } else { 0.0 }, rise as f32, region as f32]
    };
    let k = (t / SUN_FLARE_SLOT).floor();
    let h = sun_hash3(k as i32, 77, 5);
    let on = SUN_ACTIVE[activity.min(2) as usize];
    let slot = look(
        t - (k * SUN_FLARE_SLOT + 15.0 * h[0]),
        0.35 + 0.65 * h[2],
        1.0 + h[0],
        on[((h[1] * on.len() as f64) as usize).min(on.len() - 1)] as f64,
    );
    let asked = look(t - asked_t0, 1.0, 1.5, asked_region.min(9) as f64);
    let k = (t / SUN_LIFT_SLOT).floor();
    let h = sun_hash3(k as i32, 91, 7);
    let a = t - (k * SUN_LIFT_SLOT + 20.0 + 140.0 * h[2]);
    let arch = ((h[0] * 2.0) as usize).min(1);
    let mut lift = [1.0f32; 4];
    if h[1] <= 0.5 && (0.0..=75.0).contains(&a) {
        let (g, rho) = if a > 35.0 {
            (1.0, smoothstep(40.0, 75.0, a))
        } else {
            // Gone by 3.6 times its height: the threads are chords of the
            // axis, and would show their corners if it grew much taller.
            let g = 1.0 + 0.05 * a + 0.004 * a * a;
            (g, (1.0 - smoothstep(10.0, 20.0, a)) / g.sqrt())
        };
        lift[2 * arch] = g as f32;
        lift[2 * arch + 1] = rho as f32;
    }
    [slot, asked, lift]
}
/// Exposure against the hole's, per look: sun.wgsl's scene gains (6.0 in
/// Cinema, 2.2 in white light) put the bright features over the bloom
/// threshold, these bring the screen back down.
const SUN_EXPO_CINEMA: f64 = 0.9;
const SUN_EXPO_WHITE: f64 = 1.8;

#[derive(Clone, Copy)]
struct CinematicShot {
    at: f64,
    yaw: f64,
    pitch: f64,
    dist: f64,
}

const CINEMATIC_SHOTS: [CinematicShot; 4] = [
    CinematicShot { at: 0.0, yaw: 0.0, pitch: 0.025, dist: 17.5 },
    CinematicShot { at: 12.0, yaw: -0.2, pitch: 0.34, dist: 18.5 },
    CinematicShot { at: 26.0, yaw: -0.32, pitch: 0.18, dist: 10.0 },
    CinematicShot { at: 38.0, yaw: 0.22, pitch: 0.065, dist: 12.0 },
];

#[derive(Clone, Copy)]
struct FlybyShot {
    at: f64,
    yaw: f64,
    pitch: f64,
    dist: f64,
    aim_x: f64,
    aim_y: f64,
}

/// Three-stage 20-second grazing flyby at constant FOV:
/// wide establishing frame -> edge-on grazing lateral sweep -> gentle climb over the disk.
const FLYBY_SHOTS: [FlybyShot; 5] = [
    FlybyShot { at: 0.0, yaw: 0.00, pitch: 0.085, dist: 17.5, aim_x: 0.00, aim_y: 0.00 },
    FlybyShot { at: 6.5, yaw: -0.22, pitch: 0.052, dist: 10.6, aim_x: 0.55, aim_y: -0.10 },
    FlybyShot { at: 10.5, yaw: -0.12, pitch: 0.095, dist: 9.4, aim_x: 1.25, aim_y: -0.14 },
    FlybyShot { at: 14.2, yaw: 0.14, pitch: 0.265, dist: 10.6, aim_x: 0.65, aim_y: -0.04 },
    FlybyShot { at: 17.2, yaw: 0.10, pitch: 0.420, dist: 12.6, aim_x: 0.22, aim_y: 0.00 },
];

#[derive(Debug, Default, Clone, Copy)]
pub struct FreeKeys {
    pub forward: bool,
    pub backward: bool,
    pub left: bool,
    pub right: bool,
    pub up: bool,
    pub down: bool,
    pub fast: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct CameraFrame {
    pub cam_pos: [f32; 3],
    pub cam_rot: [f32; 9],
    pub beta: [f32; 3],
    pub cam_moved: bool,
    /// Wormhole side code for u.probe.x (0: none yet, see `worm_frame`).
    pub worm: u8,
}

/// A place the navigator leads to. Adding one takes an entry here, its arm in
/// `CameraController::travel` and its picture in assets/destinations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Destination {
    pub id: &'static str,
    pub name: &'static str,
    pub tagline: &'static str,
    pub cam: CameraMode,
}

pub const DESTINATIONS: [Destination; 4] = [
    Destination {
        id: "gargantua",
        name: "Gargantua",
        tagline: "Le trou noir et son disque",
        cam: CameraMode::Orbit,
    },
    Destination {
        id: "planet",
        name: "Planète océan",
        tagline: "Cyclones, aurores et vagues géantes",
        cam: CameraMode::Planet,
    },
    Destination {
        id: "wormhole",
        name: "Trou de ver",
        tagline: "Un passage vers un autre univers",
        cam: CameraMode::Wormhole,
    },
    Destination {
        id: "sun",
        name: "Soleil",
        tagline: "Taches, arches et vent de plasma",
        cam: CameraMode::Sun,
    },
];

impl Destination {
    /// Place of the current camera; every camera around the hole is Gargantua.
    pub fn current(settings: &Settings) -> &'static Destination {
        DESTINATIONS[1..]
            .iter()
            .find(|d| d.cam == settings.cam)
            .unwrap_or(&DESTINATIONS[0])
    }

    pub fn find(id: &str) -> Option<&'static Destination> {
        DESTINATIONS.iter().find(|d| d.id == id)
    }

    /// The next place in the list, or the previous one, going round.
    pub fn step(&self, back: bool) -> &'static Destination {
        let n = DESTINATIONS.len();
        let i = DESTINATIONS.iter().position(|d| d.id == self.id).unwrap_or(0);
        &DESTINATIONS[(i + if back { n - 1 } else { 1 }) % n]
    }
}

/// Eased move of the orbit or planet camera: yaw, pitch and distance.
#[derive(Debug, Clone, Copy)]
struct Glide {
    from: [f64; 3],
    to: [f64; 3],
    t0_ms: f64,
    ms: f64,
}

impl Glide {
    fn at(&self, now_ms: f64) -> ([f64; 3], bool) {
        let k = ((now_ms - self.t0_ms) / self.ms).clamp(0.0, 1.0);
        if k >= 1.0 {
            return (self.to, true);
        }
        let e = smootherstep(k);
        let mut p: [f64; 3] = std::array::from_fn(|i| self.from[i] + (self.to[i] - self.from[i]) * e);
        // Distances shrink by ratios, or the arrival would rush.
        p[2] = self.from[2] * (self.to[2] / self.from[2]).powf(e);
        (p, k >= 1.0)
    }
}

#[derive(Debug, Clone)]
pub struct RenderState {
    pub disk_time: f32,
    pub steps: f32,
    pub focal: f32,
    pub sky_gain: f32,
    pub cam_pos: [f32; 3],
    pub cam_rot: [f32; 9],
    pub jx: f32,
    pub jy: f32,
    pub lensing: bool,
    pub doppler: bool,
    pub kerr: bool,
    pub spin: f32,
    pub jets: bool,
    pub hdr_mode: u8,
    pub tonemap: ToneMap,
    pub compare: bool,
    pub bundles: bool,
    pub style: ImageStyle,
    pub probe: bool,
    pub planet: bool,
    /// Wormhole: 0 off, 3 camera in the hole's space, 4/5 camera in the
    /// chart on the far universe / hole side.
    pub worm: u8,
    /// The Sun's scene (cam_pos in solar radii) instead of the hole's.
    pub sun: bool,
    pub probe_r: f32,
    pub probe_inc: f32,
    pub beta: [f32; 3],
    pub stars: bool,
    pub point_stars: u8,
    pub quality: QualityPreset,
    pub sample_count: u32,
    pub use_cache: bool,
    pub reuse_scene: bool,
    pub moving: bool,
    pub motion_scale: f32,
    pub frame_delta_ms: f32,
    pub frame_now_ms: f64,
    pub history_weight: f32,
    pub bloom_on: bool,
    pub expo: f32,
    pub bloom: f32,
    pub ana: bool,
    pub ghost: bool,
    pub ca: bool,
    pub vig: bool,
    pub t: f32,
    /// At the Sun, the events of sun.wgsl at this disc time (sun_events).
    pub sun_events: [[f32; 4]; 3],
    /// At the Sun, its options: activity (0 to 2), loops and corona (0 or 1).
    pub sun_options: [f32; 3],
}

#[derive(Debug, Clone)]
pub struct CameraController {
    pub yaw: f64,
    pub pitch: f64,
    pub dist: f64,
    pub vyaw: f64,
    pub vpitch: f64,
    pub dragging: bool,
    pub last_interact_ms: f64,
    pub intro: bool,
    pub intro_t0_ms: f64,
    pub free_pos: [f64; 3],
    pub free_keys: FreeKeys,
    pub look_yaw: f64,
    pub look_pitch: f64,
    pub geo: GeodesicState,
    pub planet_yaw: f64,
    pub planet_pitch: f64,
    pub planet_dist: f64,
    pub planet_vyaw: f64,
    pub planet_vpitch: f64,
    pub planet_pos: [f64; 3],
    glide: Option<Glide>,
    pub worm_yaw: f64,
    pub worm_pitch: f64,
    pub worm_l: f64,
    pub worm_vyaw: f64,
    pub worm_vpitch: f64,
    /// Flight through the throat: asinh(l/b) from, to, and start time (ms).
    pub worm_fly: Option<(f64, f64, f64)>,
    pub worm_pos: [f64; 3],
    pub sun_yaw: f64,
    pub sun_pitch: f64,
    pub sun_dist: f64,
    pub sun_vyaw: f64,
    pub sun_vpitch: f64,
    /// Camera position in the Sun's scene (solar radii).
    pub sun_pos: [f64; 3],
    /// Flare asked for at the Sun: its start (disc time) and its region.
    pub sun_flare_t0: f64,
    pub sun_flare_region: u8,
    /// prefers-reduced-motion, set by the host: no flash on the Sun.
    pub reduced_motion: bool,
    pub cinematic_t0_ms: f64,
    pub cinematic_yaw0: f64,
    pub cinematic_pitch0: f64,
    pub cinematic_dist0: f64,
    pub flyby_t0_ms: Option<f64>,
    pub flyby_yaw0: f64,
    pub flyby_pitch0: f64,
    pub flyby_dist0: f64,
    pub visual_time: f64,
    pub disk_time: f64,
    pub sample_count: u32,
    pub was_moving: bool,
    pub expo_adapt: f64,
}

impl Default for CameraController {
    fn default() -> Self {
        Self {
            yaw: INTERSTELLAR_YAW,
            pitch: INTERSTELLAR_PITCH,
            dist: INTERSTELLAR_DIST,
            vyaw: 0.0,
            vpitch: 0.0,
            dragging: false,
            last_interact_ms: -1e9,
            intro: false,
            intro_t0_ms: 0.0,
            free_pos: [0.0, 0.0, 0.0],
            free_keys: FreeKeys::default(),
            look_yaw: 0.0,
            look_pitch: 0.0,
            geo: GeodesicState::default(),
            planet_yaw: PLANET_YAW,
            planet_pitch: PLANET_PITCH,
            planet_dist: PLANET_DIST,
            planet_vyaw: 0.0,
            planet_vpitch: 0.0,
            planet_pos: [0.0, 0.0, 12.0],
            glide: None,
            worm_yaw: 0.0,
            worm_pitch: 0.0,
            worm_l: WORM_L0,
            worm_vyaw: 0.0,
            worm_vpitch: 0.0,
            worm_fly: None,
            worm_pos: [0.0, 0.0, WORM_DIST as f64],
            sun_yaw: SUN_YAW,
            sun_pitch: SUN_PITCH,
            sun_dist: SUN_DIST,
            sun_vyaw: 0.0,
            sun_vpitch: 0.0,
            sun_pos: pos_from_orbit(SUN_YAW, SUN_PITCH, SUN_DIST),
            sun_flare_t0: SUN_FLARE_NONE,
            sun_flare_region: 0,
            reduced_motion: false,
            cinematic_t0_ms: 0.0,
            cinematic_yaw0: INTERSTELLAR_YAW,
            cinematic_pitch0: INTERSTELLAR_PITCH,
            cinematic_dist0: INTERSTELLAR_DIST,
            flyby_t0_ms: None,
            flyby_yaw0: INTERSTELLAR_YAW,
            flyby_pitch0: INTERSTELLAR_PITCH,
            flyby_dist0: INTERSTELLAR_DIST,
            visual_time: 0.0,
            disk_time: 0.0,
            sample_count: 1,
            was_moving: false,
            expo_adapt: 0.0,
        }
    }
}

impl CameraController {
    pub fn reset_accum(&mut self) {
        self.sample_count = 1;
    }

    /// Starts a flare now (disc time) on the active region nearest the
    /// middle of the view among those facing the camera, of those shown at
    /// this activity; returns it.
    pub fn sun_flare(&mut self, activity: u8) -> u8 {
        let (pos, fwd) = sun_pose(self.sun_yaw, self.sun_pitch, self.sun_dist);
        let dot3 = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        let mut best = (f64::NEG_INFINITY, 0u8);
        for &i in SUN_ACTIVE[activity.min(2) as usize] {
            let c = &SUN_REGIONS[i as usize];
            // Above the horizon of the camera when c.pos > 1.
            let up = dot3(*c, pos) - 1.0;
            let to = norm3([c[0] - pos[0], c[1] - pos[1], c[2] - pos[2]]);
            let score = if up > 0.0 { 2.0 + dot3(to, fwd) } else { up };
            if score > best.0 {
                best = (score, i);
            }
        }
        self.sun_flare_t0 = self.disk_time;
        self.sun_flare_region = best.1;
        best.1
    }

    pub fn orbit_min_dist(settings: &Settings) -> f64 {
        if settings.cam == CameraMode::Geodesic {
            GeodesicState::geo_rmin(settings.metric, settings.spin as f64)
        } else if settings.kerr_visual() {
            2.55
        } else {
            4.0
        }
    }

    pub fn clamp_orbit_dist(&mut self, settings: &Settings) {
        self.dist = self.dist.clamp(Self::orbit_min_dist(settings), 40.0);
    }

    pub fn reset_interstellar(&mut self) {
        self.glide = None;
        self.yaw = INTERSTELLAR_YAW;
        self.pitch = INTERSTELLAR_PITCH;
        self.dist = INTERSTELLAR_DIST;
        self.vyaw = 0.0;
        self.vpitch = 0.0;
        [self.planet_yaw, self.planet_pitch, self.planet_dist] =
            [PLANET_YAW, PLANET_PITCH, PLANET_DIST];
        self.planet_vyaw = 0.0;
        self.planet_vpitch = 0.0;
        self.intro = false;
        self.reset_accum();
    }

    pub fn apply_preset(&mut self, preset: BlackHolePreset, settings: &mut Settings, now_ms: f64) {
        settings.apply_preset(preset);
        self.glide = None;
        self.vyaw = 0.0;
        self.vpitch = 0.0;
        self.intro = false;
        self.look_yaw = 0.0;
        self.look_pitch = 0.0;
        match preset {
            BlackHolePreset::Interstellar | BlackHolePreset::LowPower => {
                self.yaw = INTERSTELLAR_YAW;
                self.pitch = INTERSTELLAR_PITCH;
                self.dist = INTERSTELLAR_DIST;
            }
            BlackHolePreset::M87 => {
                // Quasi-polar view (~17° from spin axis, matching EHT inclination)
                self.yaw = 0.15;
                self.pitch = 1.24;
                self.dist = 15.0;
            }
            BlackHolePreset::SgrA => {
                self.yaw = 0.42;
                self.pitch = 0.48;
                self.dist = 14.0;
            }
            BlackHolePreset::KerrExtreme => {
                // Close equatorial view to highlight the D-shaped shadow & frame dragging
                self.yaw = 0.18;
                self.pitch = 0.08;
                self.dist = 7.2;
            }
            BlackHolePreset::Plunge => {
                self.yaw = 0.25;
                self.pitch = 0.14;
                self.dist = 10.5;
                let start_pos = pos_from_orbit(self.yaw, self.pitch, self.dist);
                self.geo
                    .init_from_pos(start_pos, settings.metric, settings.spin as f64);
                // Slightly sub-Keplerian angular momentum so the observer spirals inward
                self.geo.l *= 0.82;
                self.geo.ur = -0.14;
                self.geo.playing = true;
                self.last_interact_ms = now_ms;
            }
        }
        self.clamp_orbit_dist(settings);
        self.reset_accum();
    }

    pub fn current_pos(&self, settings: &Settings) -> [f64; 3] {
        match settings.cam {
            CameraMode::Free => self.free_pos,
            CameraMode::Geodesic => self.geo.world_pos(settings.metric, settings.spin as f64),
            CameraMode::Planet => self.planet_pos,
            CameraMode::Wormhole => self.worm_pos,
            CameraMode::Sun => self.sun_pos,
            CameraMode::Orbit | CameraMode::Cinematic | CameraMode::Flyby => {
                pos_from_orbit(self.yaw, self.pitch, self.dist)
            }
        }
    }

    pub fn telemetry(&self, settings: &Settings) -> RelativisticTelemetry {
        let pos = self.current_pos(settings);
        let beta = match settings.cam {
            CameraMode::Geodesic => {
                self.geo
                    .observer_beta(pos, settings.metric, settings.spin as f64)
            }
            CameraMode::Planet => planet_beta(settings, pos),
            _ => [0.0; 3],
        };
        RelativisticTelemetry::compute(settings, pos, beta)
    }

    pub fn set_mode(&mut self, settings: &mut Settings, mode: CameraMode, now_ms: f64) {
        if settings.cam == CameraMode::Geodesic && mode != CameraMode::Geodesic {
            let p = self.geo.world_pos(settings.metric, settings.spin as f64);
            self.set_from_pos(p);
        } else if settings.cam == CameraMode::Free
            && matches!(mode, CameraMode::Cinematic | CameraMode::Flyby)
        {
            self.set_from_pos(self.free_pos);
        } else if settings.cam == CameraMode::Planet && mode != CameraMode::Planet {
            self.set_from_pos(self.planet_pos);
        } else if settings.cam == CameraMode::Wormhole && mode != CameraMode::Wormhole {
            self.set_from_pos(self.worm_pos);
        }
        // Leaving the Sun returns to the last orbit: its positions are in
        // solar radii, not in the hole's units.
        settings.cam = mode;
        self.glide = None;
        match mode {
            CameraMode::Free => {
                self.free_pos = pos_from_orbit(self.yaw, self.pitch, self.dist);
            }
            CameraMode::Geodesic => {
                let p = pos_from_orbit(self.yaw, self.pitch, self.dist);
                self.geo.init_from_pos(p, settings.metric, settings.spin as f64);
                self.look_yaw = 0.0;
                self.look_pitch = 0.0;
                self.geo.playing = false;
            }
            CameraMode::Cinematic => {
                self.intro = false;
                self.vyaw = 0.0;
                self.vpitch = 0.0;
                self.cinematic_t0_ms = now_ms;
                self.cinematic_yaw0 = self.yaw;
                self.cinematic_pitch0 = self.pitch;
                self.cinematic_dist0 = self.dist;
            }
            CameraMode::Flyby => {
                self.intro = false;
                self.vyaw = 0.0;
                self.vpitch = 0.0;
                self.flyby_t0_ms = (now_ms > 0.0).then_some(now_ms);
                self.flyby_yaw0 = self.yaw;
                self.flyby_pitch0 = self.pitch;
                self.flyby_dist0 = self.dist;
            }
            CameraMode::Planet => {
                settings.planet = true;
                settings.probe = false;
                settings.worm = false;
                self.intro = false;
                self.planet_vyaw = 0.0;
                self.planet_vpitch = 0.0;
            }
            CameraMode::Wormhole => {
                settings.worm = true;
                settings.probe = false;
                settings.planet = false;
                self.intro = false;
                self.worm_vyaw = 0.0;
                self.worm_vpitch = 0.0;
                self.worm_fly = None;
            }
            CameraMode::Sun => {
                settings.probe = false;
                settings.planet = false;
                settings.worm = false;
                settings.compare = false;
                self.intro = false;
                self.sun_vyaw = 0.0;
                self.sun_vpitch = 0.0;
            }
            CameraMode::Orbit => {}
        }
        self.reset_accum();
    }

    /// Goes to a destination, alone or (`glide`) with a camera move: an
    /// approach to the planet from its day side, or back up to the usual view
    /// of Gargantua.
    pub fn travel(&mut self, settings: &mut Settings, to: &Destination, now_ms: f64, glide: bool) {
        self.set_mode(settings, to.cam, now_ms);
        self.vyaw = 0.0;
        self.vpitch = 0.0;
        match to.cam {
            CameraMode::Planet => {
                let view = [PLANET_YAW, PLANET_PITCH, PLANET_DIST];
                [self.planet_yaw, self.planet_pitch, self.planet_dist] = view;
                if glide {
                    self.glide = Some(Glide {
                        from: PLANET_FAR,
                        to: view,
                        t0_ms: now_ms,
                        ms: PLANET_GLIDE_MS,
                    });
                }
            }
            CameraMode::Wormhole => {}
            CameraMode::Sun => {
                let view = [SUN_YAW, SUN_PITCH, SUN_DIST];
                [self.sun_yaw, self.sun_pitch, self.sun_dist] = view;
                if glide {
                    self.glide = Some(Glide {
                        from: SUN_FAR,
                        to: view,
                        t0_ms: now_ms,
                        ms: SUN_GLIDE_MS,
                    });
                }
            }
            _ => {
                settings.planet = false;
                settings.worm = false;
                self.intro = false;
                self.clamp_orbit_dist(settings);
                let view = [self.yaw + 0.5, INTERSTELLAR_PITCH, INTERSTELLAR_DIST];
                if glide {
                    self.glide = Some(Glide {
                        from: [self.yaw, self.pitch, self.dist],
                        to: view,
                        t0_ms: now_ms,
                        ms: ORBIT_GLIDE_MS,
                    });
                } else {
                    [self.yaw, self.pitch, self.dist] = view;
                }
            }
        }
        self.reset_accum();
    }

    /// The camera moves on its own or under the pointer.
    pub fn moving(&self) -> bool {
        self.dragging || self.intro || self.glide.is_some()
    }

    fn step_glide(&mut self, settings: &Settings, now_ms: f64) {
        let Some(glide) = self.glide else { return };
        let (p, done) = glide.at(now_ms);
        match settings.cam {
            CameraMode::Planet => [self.planet_yaw, self.planet_pitch, self.planet_dist] = p,
            CameraMode::Sun => [self.sun_yaw, self.sun_pitch, self.sun_dist] = p,
            CameraMode::Orbit => [self.yaw, self.pitch, self.dist] = p,
            _ => {}
        }
        if done {
            self.glide = None;
        }
    }

    pub fn set_from_pos(&mut self, p: [f64; 3]) {
        self.dist = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt();
        self.pitch = (p[1] / self.dist.max(1e-6)).clamp(-1.0, 1.0).asin();
        self.yaw = p[0].atan2(p[2]);
    }

    pub fn on_drag(&mut self, settings: &mut Settings, dx: f64, dy: f64, now_ms: f64) {
        if matches!(settings.cam, CameraMode::Cinematic | CameraMode::Flyby) {
            self.set_mode(settings, CameraMode::Orbit, now_ms);
        }
        self.intro = false;
        self.glide = None;
        self.last_interact_ms = now_ms;
        if settings.cam == CameraMode::Geodesic {
            self.look_yaw = (self.look_yaw + dx * 0.0055).clamp(-3.0, 3.0);
            self.look_pitch = (self.look_pitch - dy * 0.0055).clamp(-1.2, 1.2);
        } else if settings.cam == CameraMode::Planet {
            self.planet_vyaw = -dx * 0.006;
            self.planet_vpitch = dy * 0.006;
            self.planet_yaw += self.planet_vyaw;
            self.planet_pitch = (self.planet_pitch + self.planet_vpitch).clamp(-1.35, 1.35);
        } else if settings.cam == CameraMode::Sun {
            // Slower near the surface, where a degree sweeps the whole view.
            let k = 0.006 * ((self.sun_dist - 1.0) / 1.5 + 0.12).clamp(0.12, 1.0);
            self.sun_vyaw = -dx * k;
            self.sun_vpitch = dy * k;
            self.sun_yaw += self.sun_vyaw;
            self.sun_pitch = (self.sun_pitch + self.sun_vpitch).clamp(-1.35, 1.35);
        } else if settings.cam == CameraMode::Wormhole {
            self.worm_vyaw = -dx * 0.006;
            self.worm_vpitch = dy * 0.006;
            self.worm_yaw += self.worm_vyaw;
            self.worm_pitch = (self.worm_pitch + self.worm_vpitch).clamp(-1.2, 1.2);
        } else {
            self.vyaw = -dx * 0.006;
            self.vpitch = dy * 0.006;
            self.yaw += self.vyaw;
            self.pitch = (self.pitch + self.vpitch).clamp(-1.35, 1.35);
        }
        self.reset_accum();
    }

    pub fn on_zoom(&mut self, settings: &mut Settings, delta: f64, now_ms: f64) {
        if matches!(settings.cam, CameraMode::Cinematic | CameraMode::Flyby) {
            self.set_mode(settings, CameraMode::Orbit, now_ms);
        }
        self.intro = false;
        self.glide = None;
        self.last_interact_ms = now_ms;
        let factor = (1.0 + delta * 0.0012).clamp(0.7, 1.4);
        if settings.cam == CameraMode::Geodesic {
            self.geo.r = (self.geo.r * factor).clamp(Self::orbit_min_dist(settings), 40.0);
            self.geo.circularize(settings.metric, settings.spin as f64);
        } else if settings.cam == CameraMode::Planet {
            self.planet_dist = (self.planet_dist * factor).clamp(PLANET_DIST_MIN, PLANET_DIST_MAX);
        } else if settings.cam == CameraMode::Sun {
            // Altitude scales, so the last stretch to the surface slows down.
            self.sun_dist = 1.0
                + ((self.sun_dist - 1.0) * factor).clamp(SUN_DIST_MIN - 1.0, SUN_DIST_MAX - 1.0);
        } else if settings.cam == CameraMode::Wormhole {
            self.worm_move(factor.ln());
        } else {
            self.dist = (self.dist * factor).clamp(Self::orbit_min_dist(settings), 40.0);
        }
        self.reset_accum();
    }

    /// Moves the wormhole camera by `du` in asinh(l/b), ending any flight.
    pub fn worm_move(&mut self, du: f64) {
        self.worm_fly = None;
        let b = WORM_THROAT as f64;
        let u = ((self.worm_l / b).asinh() + du)
            .clamp((WORM_L_MIN / b).asinh(), (WORM_L_MAX / b).asinh());
        self.worm_l = b * u.sinh();
    }

    /// Flies through the throat: from the other universe to WORM_L_FLY, or back.
    pub fn worm_traverse(&mut self, settings: &mut Settings, now_ms: f64) {
        if settings.cam != CameraMode::Wormhole {
            self.set_mode(settings, CameraMode::Wormhole, now_ms);
            return;
        }
        let b = WORM_THROAT as f64;
        let to = if self.worm_l > 0.0 {
            WORM_L_FLY
        } else {
            WORM_L0
        };
        self.worm_fly = Some(((self.worm_l / b).asinh(), (to / b).asinh(), now_ms));
        self.reset_accum();
    }

    pub fn step(
        &mut self,
        settings: &Settings,
        now_ms: f64,
        delta_ms: f64,
        scene_w: u32,
        scene_h: u32,
        eff_steps_base: f32,
        motion_scale: f32,
    ) -> RenderState {
        let dt_f = if settings.paused {
            0.0
        } else {
            (delta_ms / 1000.0).min(0.1)
        };
        if settings.paused {
            self.cinematic_t0_ms += delta_ms;
            if let Some(t0) = self.flyby_t0_ms.as_mut() {
                *t0 += delta_ms;
            }
            self.intro_t0_ms += delta_ms;
        }
        self.visual_time += dt_f;
        self.disk_time += dt_f * (settings.speed as f64);

        let gliding = self.glide.is_some();
        self.step_glide(settings, now_ms);
        let cam = self.advance_camera(settings, now_ms, dt_f);
        let moving = self.dragging
            || gliding
            || (self.vyaw.abs() + self.vpitch.abs()) > 1e-5
            || (self.planet_vyaw.abs() + self.planet_vpitch.abs()) > 1e-5
            || (self.worm_vyaw.abs() + self.worm_vpitch.abs()) > 1e-5
            || (self.sun_vyaw.abs() + self.sun_vpitch.abs()) > 1e-5
            || (now_ms - self.last_interact_ms) < 250.0
            || cam.cam_moved
            || (!settings.paused && self.intro)
            || (!settings.paused && settings.cam == CameraMode::Geodesic && self.geo.playing);

        let (mut jx, mut jy) = (0.0_f32, 0.0_f32);
        if moving {
            self.reset_accum();
        } else {
            if self.was_moving {
                self.reset_accum();
            }
            if self.sample_count > 1 {
                let h = HALTON[((self.sample_count - 2) as usize) % HALTON.len()];
                jx = (h[0] - 0.5) * 1.25 / (scene_w.max(2) as f32);
                jy = (h[1] - 0.5) * 1.25 / (scene_h.max(2) as f32);
            }
        }
        self.was_moving = moving;

        // A camera in the wormhole's chart has no position in the hole's
        // space: expose for the far mouth.
        let expo_pos = if settings.cam == CameraMode::Wormhole {
            self.worm_pos.map(|x| x as f32)
        } else {
            cam.cam_pos
        };
        let expo = self.update_exposure(settings, expo_pos, dt_f);
        let mut cam = cam;
        if settings.worm_visible() && cam.worm == 0 {
            cam = worm_chart_frame(cam);
        }
        let sun = settings.sun_visible();
        let cache_mode = !sun
            && !moving
            && !settings.paused
            && settings.speed > 0.0
            && settings.ray_cache;
        let reuse_scene =
            !moving && self.sample_count > 257 && (settings.paused || settings.speed == 0.0);

        let extra = if cache_mode || self.sample_count > 8 {
            48.0
        } else if self.sample_count > 3 {
            16.0
        } else {
            0.0
        };
        let kerr_extra = if cache_mode || self.sample_count > 8 {
            24.0
        } else if self.sample_count > 3 {
            8.0
        } else {
            0.0
        };
        // At the Sun the steps only set its detail (sunDetail in sun.wgsl):
        // no bonus at rest, or the detail would change whenever the camera
        // stops, and a weak GPU would slow down at rest.
        let eff_steps = if sun {
            eff_steps_base
        } else if settings.kerr_visual() {
            (eff_steps_base + kerr_extra).min(300.0)
        } else {
            (eff_steps_base + extra).min(220.0)
        };
        let focal = 1.0 / (settings.fov * std::f32::consts::PI / 360.0).tan();

        let state = RenderState {
            disk_time: self.disk_time as f32,
            steps: eff_steps,
            focal,
            sky_gain: settings.sky,
            cam_pos: cam.cam_pos,
            cam_rot: cam.cam_rot,
            jx,
            jy,
            lensing: settings.lensing && !sun,
            doppler: settings.doppler,
            kerr: settings.metric == Metric::Kerr,
            spin: settings.spin,
            jets: settings.kerr_visual() && settings.jets,
            hdr_mode: settings.hdr_mode,
            tonemap: settings.tonemap,
            compare: settings.compare && !sun,
            bundles: settings.kerr_visual() && settings.bundles,
            style: settings.style,
            probe: settings.probe || settings.planet_visible() || settings.worm_visible(),
            planet: settings.planet_visible(),
            worm: if settings.worm_visible() { cam.worm } else { 0 },
            sun,
            probe_r: settings.probe_r,
            probe_inc: settings.orbit_inclination(),
            beta: cam.beta,
            stars: settings.stars,
            point_stars: settings.point_stars,
            quality: settings.quality,
            sample_count: self.sample_count,
            use_cache: cache_mode,
            reuse_scene,
            moving,
            motion_scale,
            frame_delta_ms: delta_ms as f32,
            frame_now_ms: now_ms,
            history_weight: history_weight(
                self.sample_count,
                dt_f as f32,
                if settings.paused { 0.0 } else { settings.speed },
            ),
            bloom_on: settings.bloom_on,
            expo,
            bloom: settings.bloom,
            ana: settings.ana,
            ghost: settings.ghost,
            ca: settings.ca,
            vig: settings.vig,
            t: self.visual_time as f32,
            sun_events: sun_events(
                self.disk_time,
                self.sun_flare_t0,
                self.sun_flare_region,
                self.reduced_motion,
                settings.sun_activity,
            ),
            sun_options: [
                settings.sun_activity.min(2) as f32,
                if settings.sun_loops { 1.0 } else { 0.0 },
                if settings.sun_corona { 1.0 } else { 0.0 },
            ],
        };
        self.sample_count = self.sample_count.saturating_add(1);
        state
    }

    pub fn geodesic_hud(&self, settings: &Settings) -> String {
        let isco = GeodesicState::geo_isco(settings.metric, settings.spin as f64);
        let st = if self.geo.captured {
            "CAPTURE"
        } else if self.geo.r < isco {
            "INSTABLE (r < ISCO)"
        } else {
            "STABLE"
        };
        let met = if settings.metric == Metric::Kerr {
            format!("KERR a*={:.3}", settings.spin)
        } else {
            "SCHWARZSCHILD".to_string()
        };
        format!(
            "GEO  {met}\nr    {:.3} Rs   tau {:.2}   ISCO {:.2}\nE    {:.4}    L {:.4}\nur   {:.4}    {st}\n{}  C circulariser  G quitter",
            self.geo.r,
            self.geo.tau,
            isco,
            self.geo.en,
            self.geo.l,
            self.geo.ur,
            if self.geo.playing { "P pause" } else { "P lecture" },
        )
    }

    /// Time dilation on the orbit, and the scale implied by an Earth-sized planet.
    pub fn planet_hud(&self, settings: &Settings) -> String {
        let r = settings.probe_r as f64;
        let a = planet_spin_a(settings);
        let sqrt_m = GEO_M.sqrt();
        let r32 = r.powf(1.5);
        // Coordinate time per proper time on the circular orbit (u^t in diskG).
        let ut = (r32 + a * sqrt_m)
            / (r * r * r - 1.5 * r * r + 2.0 * a * sqrt_m * r32)
                .max(1e-9)
                .sqrt();
        let rs_km = EARTH_RADIUS_KM / PLANET_RADIUS as f64;
        let period_s = std::f64::consts::TAU / planet_omega(r, a) * rs_km / 299_792.458;
        let c = planet_center(settings, self.disk_time);
        let b = planet_beta(settings, c);
        let v = ((b[0] * b[0] + b[1] * b[1] + b[2] * b[2]) as f64).sqrt();
        let isco = GeodesicState::geo_isco(settings.metric, settings.spin as f64);
        let unstable = if r < isco {
            "  (sous l'ISCO : instable)"
        } else {
            ""
        };
        format!(
            "PLANÈTE  r {r:.1} Rs   ISCO {isco:.2}{unstable}\n1 h sur la planète = {} au loin\nTaille de la Terre ⇒ trou noir de {} M☉ (Rs {} km)\nOrbite en {period_s:.0} s à {v:.2} c   glisser : tourner, molette : distance",
            fmt_hours(ut),
            group_thousands((rs_km / KM_PER_SOLAR_RS).round()),
            group_thousands(rs_km.round()),
        )
    }

    /// Distance, altitude, the kind of picture and the time scale.
    pub fn sun_hud(&self, settings: &Settings) -> String {
        let d = self.sun_dist;
        let alt = group_thousands(((d - 1.0) * SUN_RADIUS_KM).round());
        let look = if settings.style == ImageStyle::Cinema {
            "Hα · couleurs d'instrument"
        } else {
            "lumière blanche"
        };
        let time = if settings.paused || settings.speed <= 0.0 {
            "temps arrêté".to_string()
        } else {
            format!("1 s = {:.0} s solaires", SUN_TIME_SCALE * settings.speed as f64)
        };
        format!(
            "SOLEIL  {d:.2} R☉ du centre, altitude {alt} km\nRegard : {look}   {time}\nglisser : tourner, molette : distance, E : éruption"
        )
    }

    /// Side of the throat, distance to it and to the hole.
    pub fn worm_hud(&self) -> String {
        let l = self.worm_l;
        let l_mouth = worm_l_mouth();
        let side = if l > 0.0 {
            "autre univers"
        } else if l > -l_mouth {
            "embouchure, côté Gargantua"
        } else {
            "univers de Gargantua"
        };
        let p = self.worm_pos;
        let to_hole = if l > 0.0 {
            String::new()
        } else {
            format!(
                "   au trou noir {:.1} Rs",
                (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt()
            )
        };
        format!(
            "TROU DE VER D'ELLIS  gorge {WORM_THROAT} Rs, embouchure à {WORM_DIST} Rs du trou noir\nCôté : {side}\nDistance à la gorge {:.2} Rs{to_hole}\nglisser : tourner, molette : avancer, V : traverser",
            l.abs()
        )
    }

    pub fn free_hud(&self, settings: &Settings) -> String {
        let p = self.free_pos;
        let d = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt();
        let rh = if settings.metric == Metric::Kerr {
            format!("{:.2}", kerr_horizon_r(settings.spin as f64))
        } else {
            "1".to_string()
        };
        format!(
            "POS  x {:.2}  y {:.2}  z {:.2}  Rs\n|d|  {d:.3} Rs (horizon {rh}, ISCO {:.2})\nZQSD/WASD  Espace/C  Maj rapide  F quitter",
            p[0],
            p[1],
            p[2],
            GeodesicState::geo_isco(settings.metric, settings.spin as f64),
        )
    }

    fn step_inertia(&mut self, paused: bool) {
        if paused || self.dragging {
            return;
        }
        if self.vyaw.abs() < 2e-4 && self.vpitch.abs() < 2e-4 {
            self.vyaw = 0.0;
            self.vpitch = 0.0;
        }
        self.yaw += self.vyaw;
        self.pitch = (self.pitch + self.vpitch).clamp(-1.35, 1.35);
        self.vyaw *= 0.85;
        self.vpitch *= 0.85;
    }

    fn advance_camera(&mut self, settings: &Settings, now_ms: f64, dt: f64) -> CameraFrame {
        match settings.cam {
            CameraMode::Wormhole => {
                if !settings.paused && !self.dragging {
                    if self.worm_vyaw.abs() < 2e-4 && self.worm_vpitch.abs() < 2e-4 {
                        self.worm_vyaw = 0.0;
                        self.worm_vpitch = 0.0;
                    }
                    self.worm_yaw += self.worm_vyaw;
                    self.worm_pitch = (self.worm_pitch + self.worm_vpitch).clamp(-1.2, 1.2);
                    self.worm_vyaw *= 0.85;
                    self.worm_vpitch *= 0.85;
                }
                let flying = self.worm_fly.is_some();
                if let Some((from, to, t0)) = self.worm_fly {
                    let t = ((now_ms - t0) / WORM_FLY_MS).clamp(0.0, 1.0);
                    let s = t * t * (3.0 - 2.0 * t);
                    self.worm_l = WORM_THROAT as f64 * (from + (to - from) * s).sinh();
                    if t >= 1.0 {
                        self.worm_fly = None;
                    }
                }
                let (frame, pos) = worm_pose(self.worm_yaw, self.worm_pitch, self.worm_l);
                self.worm_pos = pos;
                CameraFrame {
                    cam_moved: flying,
                    ..frame
                }
            }
            CameraMode::Sun => {
                if !settings.paused && !self.dragging {
                    if self.sun_vyaw.abs() < 2e-4 && self.sun_vpitch.abs() < 2e-4 {
                        self.sun_vyaw = 0.0;
                        self.sun_vpitch = 0.0;
                    }
                    self.sun_yaw += self.sun_vyaw;
                    self.sun_pitch = (self.sun_pitch + self.sun_vpitch).clamp(-1.35, 1.35);
                    self.sun_vyaw *= 0.85;
                    self.sun_vpitch *= 0.85;
                }
                let (pos, fwd) = sun_pose(self.sun_yaw, self.sun_pitch, self.sun_dist);
                self.sun_pos = pos;
                CameraFrame {
                    cam_pos: [pos[0] as f32, pos[1] as f32, pos[2] as f32],
                    cam_rot: look_matrix_toward(fwd),
                    beta: [0.0; 3],
                    cam_moved: false,
                    worm: 0,
                }
            }
            CameraMode::Planet => {
                if !settings.paused && !self.dragging {
                    if self.planet_vyaw.abs() < 2e-4 && self.planet_vpitch.abs() < 2e-4 {
                        self.planet_vyaw = 0.0;
                        self.planet_vpitch = 0.0;
                    }
                    self.planet_yaw += self.planet_vyaw;
                    self.planet_pitch = (self.planet_pitch + self.planet_vpitch).clamp(-1.35, 1.35);
                    self.planet_vyaw *= 0.85;
                    self.planet_vpitch *= 0.85;
                }
                let (pos, fwd) = planet_pose(
                    settings,
                    self.disk_time,
                    self.planet_yaw,
                    self.planet_pitch,
                    self.planet_dist,
                );
                self.planet_pos = pos;
                CameraFrame {
                    cam_pos: [pos[0] as f32, pos[1] as f32, pos[2] as f32],
                    cam_rot: look_matrix_toward(fwd),
                    beta: planet_beta(settings, pos),
                    cam_moved: !settings.paused,
                    worm: 0,
                }
            }
            CameraMode::Geodesic => {
                let cam_moved = !settings.paused && self.geo.playing && !self.geo.captured;
                if cam_moved {
                    let dtau = dt * 18.0 * (settings.speed as f64).max(0.15);
                    if settings.metric == Metric::Kerr {
                        self.geo.step_kerr(dtau, settings.spin as f64);
                    } else {
                        self.geo.step_schwarzschild(dtau);
                    }
                }
                let p = self.geo.world_pos(settings.metric, settings.spin as f64);
                let bl = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt().max(1.0);
                let base = [-p[0] / bl, -p[1] / bl, -p[2] / bl];
                let fwd = apply_look_offset(base, self.look_yaw, self.look_pitch);
                let beta = self.geo.observer_beta(p, settings.metric, settings.spin as f64);
                CameraFrame {
                    cam_pos: [p[0] as f32, p[1] as f32, p[2] as f32],
                    cam_rot: look_matrix_toward(fwd),
                    beta,
                    cam_moved,
                    worm: 0,
                }
            }
            CameraMode::Free => {
                self.step_inertia(settings.paused);
                let mut pos = self.free_pos;
                let mut cam_moved = false;
                let speed = if self.free_keys.fast { 12.0 } else { 3.0 } * dt;
                let (sp, cp) = self.pitch.sin_cos();
                let (sy, cy) = self.yaw.sin_cos();
                let fw = [-cp * sy, -sp, -cp * cy];
                let rl = fw[2].hypot(fw[0]).max(1e-6);
                let rt = [-fw[2] / rl, 0.0, fw[0] / rl];
                if self.free_keys.forward {
                    for i in 0..3 {
                        pos[i] += fw[i] * speed;
                    }
                    cam_moved = true;
                }
                if self.free_keys.backward {
                    for i in 0..3 {
                        pos[i] -= fw[i] * speed;
                    }
                    cam_moved = true;
                }
                if self.free_keys.right {
                    pos[0] += rt[0] * speed;
                    pos[2] += rt[2] * speed;
                    cam_moved = true;
                }
                if self.free_keys.left {
                    pos[0] -= rt[0] * speed;
                    pos[2] -= rt[2] * speed;
                    cam_moved = true;
                }
                if self.free_keys.up {
                    pos[1] += speed;
                    cam_moved = true;
                }
                if self.free_keys.down {
                    pos[1] -= speed;
                    cam_moved = true;
                }
                let d_keep = (pos[0] * pos[0] + pos[1] * pos[1] + pos[2] * pos[2]).sqrt();
                let r_keep = if settings.metric == Metric::Kerr {
                    2.2
                } else {
                    1.65
                };
                if d_keep > 1e-6 && d_keep < r_keep {
                    let s = r_keep / d_keep;
                    pos[0] *= s;
                    pos[1] *= s;
                    pos[2] *= s;
                }
                if settings.metric == Metric::Kerr {
                    let rho = pos[0].hypot(pos[2]);
                    if rho < 9.2 && pos[1].abs() < 0.12 {
                        pos[1] = if pos[1] >= 0.0 { 0.12 } else { -0.12 };
                    }
                }
                self.free_pos = pos;
                CameraFrame {
                    cam_pos: [pos[0] as f32, pos[1] as f32, pos[2] as f32],
                    cam_rot: look_matrix_toward(fw),
                    beta: [0.0; 3],
                    cam_moved,
                    worm: 0,
                }
            }
            CameraMode::Cinematic => {
                let min_dist = Self::orbit_min_dist(settings);
                let elapsed = (now_ms - self.cinematic_t0_ms).max(0.0);
                let period_ms = CINEMATIC_PERIOD * 1000.0;
                let phase = (elapsed % period_ms) / 1000.0;
                let idx = CINEMATIC_SHOTS
                    .iter()
                    .rposition(|s| phase >= s.at)
                    .unwrap_or(0);
                let from = CINEMATIC_SHOTS[idx];
                let to = CINEMATIC_SHOTS[(idx + 1) % CINEMATIC_SHOTS.len()];
                let end = if to.at > 0.0 { to.at } else { CINEMATIC_PERIOD };
                let mix = smootherstep((phase - from.at) / (end - from.at));
                let blend = smootherstep((elapsed / 3000.0).min(1.0));
                self.yaw = self.cinematic_yaw0
                    + (elapsed / period_ms * std::f64::consts::TAU
                        + from.yaw
                        + (to.yaw - from.yaw) * mix)
                        * blend;
                self.pitch = self.cinematic_pitch0
                    + (from.pitch + (to.pitch - from.pitch) * mix - self.cinematic_pitch0) * blend;
                self.dist = (self.cinematic_dist0
                    + (from.dist + (to.dist - from.dist) * mix - self.cinematic_dist0) * blend)
                    .clamp(min_dist, 40.0);
                orbit_pose(self.yaw, self.pitch, self.dist, !settings.paused)
            }
            CameraMode::Flyby => {
                let min_dist = Self::orbit_min_dist(settings);
                let t0 = *self.flyby_t0_ms.get_or_insert(now_ms);
                let elapsed = (now_ms - t0).max(0.0);
                let (yaw, pitch, dist, aim_x, aim_y) = flyby_sample(
                    self.flyby_yaw0,
                    self.flyby_pitch0,
                    self.flyby_dist0,
                    elapsed,
                    min_dist,
                );
                self.yaw = yaw;
                self.pitch = pitch;
                self.dist = dist;
                flyby_pose(yaw, pitch, dist, aim_x, aim_y, !settings.paused)
            }
            CameraMode::Orbit => {
                self.step_inertia(settings.paused);
                if self.intro {
                    let k = ((now_ms - self.intro_t0_ms) / 9000.0).clamp(0.0, 1.0);
                    let e = k * k * (3.0 - 2.0 * k);
                    self.dist = 28.0 - (28.0 - 17.5) * e;
                    if k >= 1.0 {
                        self.intro = false;
                    }
                }
                self.dist = self.dist.clamp(Self::orbit_min_dist(settings), 40.0);
                orbit_pose(self.yaw, self.pitch, self.dist, false)
            }
        }
    }

    fn update_exposure(&mut self, settings: &Settings, cam_pos: [f32; 3], dt: f64) -> f32 {
        if settings.sun_visible() {
            let look = if settings.style == ImageStyle::Cinema { SUN_EXPO_CINEMA } else { SUN_EXPO_WHITE };
            return (settings.expo as f64 * look) as f32;
        }
        let cam_r = ((cam_pos[0] as f64).powi(2)
            + (cam_pos[1] as f64).powi(2)
            + (cam_pos[2] as f64).powi(2))
        .sqrt()
        .max(1e-6);
        let edge = 1.0 - (self.pitch.abs() / 1.3).min(1.0);
        let close = ((11.0 - cam_r) / 8.0).clamp(0.0, 1.0);
        let fill = close * edge * ((settings.fov as f64) / 46.0).clamp(0.7, 1.15);
        let rate = if fill > self.expo_adapt { 1.8 } else { 0.85 };
        self.expo_adapt += (fill - self.expo_adapt) * (1.0 - (-rate * dt).exp());
        self.expo_adapt = self.expo_adapt.clamp(0.0, 0.65);
        let factor = if settings.expo_auto && !settings.compare {
            2.0_f64.powf(-0.5 * self.expo_adapt)
        } else {
            1.0
        };
        (settings.expo as f64 * factor) as f32
    }
}

// The ocean planet shares the probe orbit: probeCenter in scene.wgsl.
const PLANET_PHASE: f64 = 0.6;

fn planet_spin_a(settings: &Settings) -> f64 {
    if settings.metric == Metric::Kerr {
        settings.spin as f64 * GEO_M
    } else {
        0.0
    }
}

fn planet_inclination(settings: &Settings) -> f64 {
    (settings.orbit_inclination() as f64).to_radians()
}

fn planet_omega(r: f64, a: f64) -> f64 {
    1.0 / (r.powf(1.5) / GEO_M.sqrt() + a)
}

fn planet_normal(settings: &Settings) -> [f64; 3] {
    let i = planet_inclination(settings);
    [0.0, -i.cos(), i.sin()]
}

pub fn planet_center(settings: &Settings, t: f64) -> [f64; 3] {
    let r = settings.probe_r as f64;
    let a = planet_spin_a(settings);
    let i = planet_inclination(settings);
    let ph = planet_omega(r, a) * t + PLANET_PHASE;
    let rho = (r * r + a * a).sqrt();
    [
        rho * ph.cos(),
        rho * i.sin() * ph.sin(),
        rho * i.cos() * ph.sin(),
    ]
}

fn norm3(v: [f64; 3]) -> [f64; 3] {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1e-12);
    [v[0] / l, v[1] / l, v[2] / l]
}

fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

/// Camera turning around the planet (yaw from the side facing away from the
/// hole, pitch towards the orbit normal) and co-rotating with it. It looks at
/// the hole, turned towards the planet just enough to bring its nearest limb
/// PLANET_AIM of the half field from the centre.
fn planet_pose(
    settings: &Settings,
    t: f64,
    yaw: f64,
    pitch: f64,
    dist: f64,
) -> ([f64; 3], [f64; 3]) {
    let c = planet_center(settings, t);
    let to_hole = norm3([-c[0], -c[1], -c[2]]);
    let n = planet_normal(settings);
    let up = [-n[0], -n[1], -n[2]];
    let side = norm3(cross3(up, to_hole));
    let (sp, cp) = pitch.sin_cos();
    let (sy, cy) = yaw.sin_cos();
    let k = PLANET_RADIUS as f64 * dist;
    let pos: [f64; 3] = std::array::from_fn(|j| {
        c[j] + k * (-to_hole[j] * cp * cy + side[j] * cp * sy + up[j] * sp)
    });
    let to_h = norm3([-pos[0], -pos[1], -pos[2]]);
    let to_p = norm3([c[0] - pos[0], c[1] - pos[1], c[2] - pos[2]]);
    let sep = (to_h[0] * to_p[0] + to_h[1] * to_p[1] + to_h[2] * to_p[2])
        .clamp(-1.0, 1.0)
        .acos();
    let half = (settings.fov as f64).to_radians() * 0.5;
    let framed = (sep - (1.0 / dist).min(1.0).asin() - PLANET_AIM * half).max(0.0);
    // On the day side the hole leaves the view anyway: centre the planet.
    let day = ((sep - PLANET_DAY0) / (PLANET_DAY1 - PLANET_DAY0)).clamp(0.0, 1.0);
    let turn = framed + (sep - framed) * day * day * (3.0 - 2.0 * day);
    let k_sin = sep.sin();
    let fwd = if turn <= 0.0 || k_sin < 1e-5 {
        to_h
    } else {
        let wa = (sep - turn).sin() / k_sin;
        let wb = turn.sin() / k_sin;
        norm3(std::array::from_fn(|j| wa * to_h[j] + wb * to_p[j]))
    };
    (pos, fwd)
}

/// Camera around the Sun: position, and a view that looks at the centre from
/// afar and rises towards the horizon close in, so the limb crosses the frame.
fn sun_pose(yaw: f64, pitch: f64, dist: f64) -> ([f64; 3], [f64; 3]) {
    let pos = pos_from_orbit(yaw, pitch, dist);
    let base = norm3([-pos[0], -pos[1], -pos[2]]);
    let up = norm3([-base[0] * base[1], 1.0 - base[1] * base[1], -base[2] * base[1]]);
    let k = ((dist - 1.4) / 1.6).clamp(0.0, 1.0);
    let a = 0.85 * (1.0 / dist).min(1.0).asin() * (1.0 - k * k * (3.0 - 2.0 * k));
    let (sa, ca) = a.sin_cos();
    (pos, norm3(std::array::from_fn(|j| base[j] * ca + up[j] * sa)))
}

/// Rigid rotation at the planet's angular velocity, in Kerr-Schild coordinates.
fn planet_beta(settings: &Settings, pos: [f64; 3]) -> [f32; 3] {
    let a = planet_spin_a(settings);
    let om = planet_omega(settings.probe_r as f64, a);
    let v = cross3(planet_normal(settings), pos);
    kerr_schild_beta(pos, [v[0] * om, v[1] * om, v[2] * om, 1.0], a)
}

// Wormhole geometry: wormAxis, wormFlip and the chart in scene.wgsl.
fn worm_axis() -> [f64; 3] {
    let (sa, ca) = (WORM_AZIM as f64).sin_cos();
    let (se, ce) = WORM_ELEV.sin_cos();
    [sa * ce, se, ca * ce]
}

/// Reflection through the plane normal to the axis.
fn worm_flip(v: [f64; 3]) -> [f64; 3] {
    let a = worm_axis();
    let d = 2.0 * (v[0] * a[0] + v[1] * a[1] + v[2] * a[2]);
    [v[0] - d * a[0], v[1] - d * a[1], v[2] - d * a[2]]
}

fn worm_l_mouth() -> f64 {
    WORM_THROAT as f64 * (WORM_MOUTH * WORM_MOUTH - 1.0).sqrt()
}

/// Direction of the camera from the throat: yaw about the disk normal, pitch
/// towards it, from the axis that leads, through the throat, to the hole.
fn worm_dir(yaw: f64, pitch: f64) -> [f64; 3] {
    let a = worm_axis();
    let (sa, ca) = (WORM_AZIM as f64).sin_cos();
    let (se, ce) = WORM_ELEV.sin_cos();
    let x = [ca, 0.0, -sa];
    let y = [-se * sa, ce, -se * ca];
    let (sp, cp) = pitch.sin_cos();
    let (sy, cy) = yaw.sin_cos();
    std::array::from_fn(|j| cp * (cy * a[j] + sy * x[j]) + sp * y[j])
}

/// The camera looks at the throat from proper distance l (l > 0: the other
/// universe). Past the far mouth it is in the hole's space at
/// mouth + r S n, its frame mapped by v -> S (v - 2 (v . n) n). Also returns
/// that position for any l.
fn worm_pose(yaw: f64, pitch: f64, l: f64) -> (CameraFrame, [f64; 3]) {
    let b = WORM_THROAT as f64;
    let n = worm_dir(yaw, pitch);
    let r = b.hypot(l);
    let chart_rot = look_matrix_toward([-n[0], -n[1], -n[2]]);
    let a = worm_axis();
    let sn = worm_flip(n);
    let d = WORM_DIST as f64;
    let pos: [f64; 3] = std::array::from_fn(|j| d * a[j] + r * sn[j]);
    let frame = if l > -worm_l_mouth() {
        CameraFrame {
            cam_pos: n.map(|x| (x * r) as f32),
            cam_rot: chart_rot,
            beta: [0.0; 3],
            cam_moved: false,
            worm: if l >= 0.0 { 4 } else { 5 },
        }
    } else {
        let mut rot = [0.0_f32; 9];
        for c in 0..3 {
            let v = worm_flip(std::array::from_fn(|j| chart_rot[3 * c + j] as f64));
            let k = if c == 2 { -1.0 } else { 1.0 };
            for j in 0..3 {
                rot[3 * c + j] = (k * v[j]) as f32;
            }
        }
        CameraFrame {
            cam_pos: pos.map(|x| x as f32),
            cam_rot: rot,
            beta: [0.0; 3],
            cam_moved: false,
            worm: 3,
        }
    };
    (frame, pos)
}

/// A camera in the hole's space moves to the chart (side 5) inside the mouth
/// sphere: position r n, its vectors w = S v - 2 (S v . n) n. Elsewhere it
/// stays (side 3).
fn worm_chart_frame(frame: CameraFrame) -> CameraFrame {
    let b = WORM_THROAT as f64;
    let a = worm_axis();
    let d: [f64; 3] = std::array::from_fn(|j| frame.cam_pos[j] as f64 - WORM_DIST as f64 * a[j]);
    let dist = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
    if dist >= b * WORM_MOUTH {
        return CameraFrame { worm: 3, ..frame };
    }
    let r = dist.max(b * 1.0001);
    let n = worm_flip(d.map(|x| x / dist.max(1e-6)));
    let mut rot = [0.0_f32; 9];
    for c in 0..3 {
        let sv = worm_flip(std::array::from_fn(|j| frame.cam_rot[3 * c + j] as f64));
        let k = 2.0 * (sv[0] * n[0] + sv[1] * n[1] + sv[2] * n[2]);
        for j in 0..3 {
            rot[3 * c + j] = (sv[j] - k * n[j]) as f32;
        }
    }
    CameraFrame {
        cam_pos: n.map(|x| (x * r) as f32),
        cam_rot: rot,
        beta: frame.beta,
        cam_moved: frame.cam_moved,
        worm: 5,
    }
}

fn fmt_hours(h: f64) -> String {
    let m = (h * 60.0).round() as i64;
    if m < 60 * 48 {
        return format!("{} h {:02}", m / 60, m % 60);
    }
    let d = h / 24.0;
    if d < 730.0 {
        format!("{} jours", d.round())
    } else {
        format!("{:.1} ans", d / 365.25)
    }
}

fn group_thousands(x: f64) -> String {
    let digits = format!("{}", x.max(0.0) as u64);
    let mut out = String::new();
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push('\u{202f}');
        }
        out.push(ch);
    }
    out
}

fn smootherstep(k: f64) -> f64 {
    k * k * k * (k * (6.0 * k - 15.0) + 10.0)
}

pub fn pos_from_orbit(yaw: f64, pitch: f64, dist: f64) -> [f64; 3] {
    let (sp, cp) = pitch.sin_cos();
    let (sy, cy) = yaw.sin_cos();
    [dist * cp * sy, dist * sp, dist * cp * cy]
}

fn flyby_sample(
    yaw0: f64,
    pitch0: f64,
    dist0: f64,
    elapsed_ms: f64,
    min_dist: f64,
) -> (f64, f64, f64, f64, f64) {
    let elapsed = elapsed_ms.max(0.0);
    let period_ms = FLYBY_PERIOD * 1000.0;
    let phase = (elapsed % period_ms) / 1000.0;
    let idx = FLYBY_SHOTS
        .iter()
        .rposition(|s| phase >= s.at)
        .unwrap_or(0);
    let from = FLYBY_SHOTS[idx];
    let to = FLYBY_SHOTS[(idx + 1) % FLYBY_SHOTS.len()];
    let end = if to.at > 0.0 { to.at } else { FLYBY_PERIOD };
    let mix = smootherstep((phase - from.at) / (end - from.at));
    let blend = smootherstep((elapsed / 1500.0).min(1.0));
    let yaw = yaw0
        + (elapsed / period_ms * std::f64::consts::TAU + from.yaw + (to.yaw - from.yaw) * mix)
            * blend;
    let pitch = pitch0 + (from.pitch + (to.pitch - from.pitch) * mix - pitch0) * blend;
    let dist = (dist0 + (from.dist + (to.dist - from.dist) * mix - dist0) * blend)
        .clamp(min_dist, 40.0);
    let aim_x = (from.aim_x + (to.aim_x - from.aim_x) * mix) * blend;
    let aim_y = (from.aim_y + (to.aim_y - from.aim_y) * mix) * blend;
    (yaw, pitch, dist, aim_x, aim_y)
}

fn flyby_pose(
    yaw: f64,
    pitch: f64,
    dist: f64,
    aim_x: f64,
    aim_y: f64,
    cam_moved: bool,
) -> CameraFrame {
    let p = pos_from_orbit(yaw, pitch, dist);
    let to_o = norm3([-p[0], -p[1], -p[2]]);
    let rx = -to_o[2];
    let rz = to_o[0];
    let rl = rx.hypot(rz);
    let right = if rl < 1e-4 {
        [1.0, 0.0, 0.0]
    } else {
        [rx / rl, 0.0, rz / rl]
    };
    let target = [right[0] * aim_x, aim_y, right[2] * aim_x];
    let fwd = norm3([target[0] - p[0], target[1] - p[1], target[2] - p[2]]);
    CameraFrame {
        cam_pos: [p[0] as f32, p[1] as f32, p[2] as f32],
        cam_rot: look_matrix_toward(fwd),
        beta: [0.0; 3],
        cam_moved,
        worm: 0,
    }
}

fn orbit_pose(yaw: f64, pitch: f64, dist: f64, cam_moved: bool) -> CameraFrame {
    let p = pos_from_orbit(yaw, pitch, dist);
    let fl = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt().max(1.0);
    let fwd = [-p[0] / fl, -p[1] / fl, -p[2] / fl];
    CameraFrame {
        cam_pos: [p[0] as f32, p[1] as f32, p[2] as f32],
        cam_rot: look_matrix_toward(fwd),
        beta: [0.0; 3],
        cam_moved,
        worm: 0,
    }
}

pub fn look_matrix_toward(f: [f64; 3]) -> [f32; 9] {
    let rx = -f[2];
    let rz = f[0];
    let rl = rx.hypot(rz);
    let r = if rl < 1e-4 {
        [1.0, 0.0, 0.0]
    } else {
        [rx / rl, 0.0, rz / rl]
    };
    let u = [
        r[1] * f[2] - r[2] * f[1],
        r[2] * f[0] - r[0] * f[2],
        r[0] * f[1] - r[1] * f[0],
    ];
    [
        r[0] as f32, r[1] as f32, r[2] as f32,
        u[0] as f32, u[1] as f32, u[2] as f32,
        -f[0] as f32, -f[1] as f32, -f[2] as f32,
    ]
}

fn apply_look_offset(base_fwd: [f64; 3], yaw_off: f64, pitch_off: f64) -> [f64; 3] {
    let (sp, cp) = pitch_off.sin_cos();
    let (sy, cy) = yaw_off.sin_cos();
    let rx = -base_fwd[2];
    let rz = base_fwd[0];
    let rl = rx.hypot(rz).max(1e-6);
    let r = [rx / rl, 0.0, rz / rl];
    let u = [
        r[1] * base_fwd[2] - r[2] * base_fwd[1],
        r[2] * base_fwd[0] - r[0] * base_fwd[2],
        r[0] * base_fwd[1] - r[1] * base_fwd[0],
    ];
    let f = [
        base_fwd[0] * cp * cy + r[0] * cp * sy + u[0] * sp,
        base_fwd[1] * cp * cy + r[1] * cp * sy + u[1] * sp,
        base_fwd[2] * cp * cy + r[2] * cp * sy + u[2] * sp,
    ];
    let fl = (f[0] * f[0] + f[1] * f[1] + f[2] * f[2]).sqrt().max(1.0);
    [f[0] / fl, f[1] / fl, f[2] / fl]
}

#[cfg(test)]
mod tests {
    use super::*;

    /// SOL6: a flare asked for at the Sun starts at the disc time, on a
    /// region facing the camera, and rides in the render state; the disc
    /// time holds still in pause and follows the speed.
    #[test]
    fn sun_flare_asked_for() {
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        cam.travel(&mut settings, &DESTINATIONS[3], 0.0, false);
        let s = cam.step(&settings, 0.0, 16.0, 320, 180, 120.0, 0.6);
        assert_eq!(s.sun_events[1][1], 0.0, "no flare asked for");
        let mut now = 16.0;
        for _ in 0..30 {
            cam.step(&settings, now, 16.0, 320, 180, 120.0, 0.6);
            now += 16.0;
        }
        let i = cam.sun_flare(1) as usize;
        let t0 = cam.disk_time;
        let (pos, _) = sun_pose(cam.sun_yaw, cam.sun_pitch, cam.sun_dist);
        let c = SUN_REGIONS[i];
        assert!(c[0] * pos[0] + c[1] * pos[1] + c[2] * pos[2] > 1.0, "region {i} faces the camera");
        // Region 0 lies on the horizon of the arrival view.
        assert_eq!(i, 0);
        cam.reduced_motion = true;
        settings.paused = true;
        let s = cam.step(&settings, now, 16.0, 320, 180, 120.0, 0.6);
        // Age 0, energy held to 0.6 and a rise of 8 s under reduced motion.
        assert_eq!(s.sun_events[1], [0.0, 0.6, 8.0, i as f32]);
        assert_eq!(cam.disk_time, t0, "pause holds the flare");
        settings.paused = false;
        settings.speed = 2.0;
        cam.step(&settings, now + 16.0, 16.0, 320, 180, 120.0, 0.6);
        assert!((cam.disk_time - t0 - 0.032).abs() < 1e-9, "speed 2: {}", cam.disk_time - t0);
    }

    /// At the Sun the step budget is its detail: it does not grow at rest,
    /// as the black hole's does once the image starts to converge.
    #[test]
    fn sun_steps_hold_at_rest() {
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        let rest = |cam: &mut CameraController, settings: &Settings| {
            let mut s = cam.step(settings, 0.0, 16.0, 320, 180, 100.0, 0.6);
            // Past the 7 s arrival, then still.
            for k in 1..700 {
                s = cam.step(settings, k as f64 * 16.0, 16.0, 320, 180, 100.0, 0.6);
            }
            assert!(!s.moving);
            s.steps
        };
        cam.travel(&mut settings, &DESTINATIONS[3], 0.0, false);
        assert_eq!(rest(&mut cam, &settings), 100.0, "the Sun keeps its detail");
        cam.travel(&mut settings, &DESTINATIONS[0], 0.0, false);
        assert!(rest(&mut cam, &settings) > 100.0, "the hole converges at rest");
    }

    /// The schedule of sun_events, pinned: the GPU test sun_flares and the
    /// JS mirror rely on it. Slot 11 holds a flare on region 0 from
    /// t = 839.93, energy 0.79; slot 0 of the eruptions lifts arch 0 from
    /// t = 155.01. Nothing at t = 1000 but slot 13's flare on region 3.
    #[test]
    fn sun_events_schedule() {
        let e = sun_events(843.5, -1.0e9, 0, false, 1);
        assert!((e[0][0] - 3.57).abs() < 0.01 && (e[0][1] - 0.79).abs() < 0.01, "{:?}", e[0]);
        assert_eq!(e[0][3], 0.0);
        assert_eq!(e[1][1], 0.0);
        assert_eq!(e[2], [1.0; 4]);
        let e = sun_events(839.5, -1.0e9, 0, false, 1);
        assert_eq!(e[0][1], 0.0, "not yet");
        let e = sun_events(160.01, 150.0, 4, false, 1);
        assert!((e[2][0] - 1.35).abs() < 1e-3 && e[2][1] > 0.8 && e[2][2..] == [1.0, 1.0], "{:?}", e[2]);
        assert_eq!(e[1], [10.01, 1.0, 1.5, 4.0]);
        // The same as sunEvents in index.html gives.
        let e = sun_events(1000.0, -1.0e9, 0, false, 1);
        let js = [23.2605, 0.8391, 1.116, 3.0];
        assert!(e[0].iter().zip(js).all(|(a, b)| (a - b).abs() < 1e-3), "{:?}", e[0]);
        assert_eq!(e[2], [1.0; 4]);
        let e = sun_events(999.25, 999.0, 2, true, 1);
        let js = [[22.5105, 0.5035, 8.0, 3.0], [0.25, 0.6, 8.0, 2.0]];
        assert!((0..2).all(|r| e[r].iter().zip(js[r]).all(|(a, b)| (a - b).abs() < 1e-3)), "{:?}", e);
        let e = sun_events(176.01, -1.0e9, 0, false, 1);
        assert!((e[2][0] - 3.8141).abs() < 1e-3 && e[2][1] == 0.0, "{:?}", e[2]);
        // Gone by 20 s, formed again by 75 s.
        assert_eq!(sun_events(155.01 + 21.0, -1.0e9, 0, false, 1)[2][1], 0.0);
        assert_eq!(sun_events(155.01 + 75.0, -1.0e9, 0, false, 1)[2][..2], [1.0, 1.0]);
    }

    /// SOL8: the activity sets which regions flare, scheduled or asked for;
    /// the default (1) keeps the six regions and the pinned schedule.
    #[test]
    fn sun_activity_regions() {
        let region = |t: f64, a: u8| sun_events(t, -1.0e9, 0, false, a)[0][3] as u8;
        let mut seen = [[false; 10]; 3];
        for k in 0..400 {
            let t = k as f64 * SUN_FLARE_SLOT + 30.0;
            for a in 0..3u8 {
                seen[a as usize][region(t, a) as usize] = true;
            }
        }
        assert_eq!(seen[0], [true, false, true, false, false, false, false, false, false, false]);
        assert!(seen[1][..6].iter().all(|&v| v) && !seen[1][6..].iter().any(|&v| v));
        assert!(seen[2].iter().all(|&v| v));
        let mut settings = Settings::interstellar();
        settings.sun_activity = 0;
        let mut cam = CameraController::default();
        cam.travel(&mut settings, &DESTINATIONS[3], 0.0, false);
        let s = cam.step(&settings, 0.0, 16.0, 320, 180, 120.0, 0.6);
        assert_eq!(s.sun_options, [0.0, 1.0, 1.0]);
        // Region 0 frames the arrival at every activity.
        for a in 0..3 {
            assert_eq!(cam.sun_flare(a), 0);
        }
        // Turned to region 4, which shows only from the default up: near the
        // minimum the flare goes to a region the activity keeps.
        let c = SUN_REGIONS[4];
        cam.sun_yaw = c[0].atan2(c[2]);
        cam.sun_pitch = c[1].asin();
        assert_eq!(cam.sun_flare(1), 4);
        assert!([0, 2].contains(&cam.sun_flare(0)));
    }

    fn det(m: [f32; 9]) -> f64 {
        let c = |i: usize| m[i] as f64;
        c(0) * (c(4) * c(8) - c(5) * c(7)) - c(3) * (c(1) * c(8) - c(2) * c(7))
            + c(6) * (c(1) * c(5) - c(2) * c(4))
    }

    /// Past the far mouth the camera frame stays a proper rotation, and a
    /// hole-space camera just inside the mouth sphere maps back to the chart
    /// pose the wormhole camera has there.
    #[test]
    fn wormhole_frames_agree_at_the_mouth() {
        let l_mouth = worm_l_mouth();
        for &(yaw, pitch) in &[(0.0, 0.0), (0.7, -0.3), (-1.9, 0.9)] {
            let (outside, _) = worm_pose(yaw, pitch, -l_mouth - 1e-3);
            assert_eq!(outside.worm, 3);
            assert!((det(outside.cam_rot) - 1.0).abs() < 1e-5);
            let (inside, _) = worm_pose(yaw, pitch, -l_mouth + 1e-3);
            assert_eq!(inside.worm, 5);
            let mapped = worm_chart_frame(CameraFrame {
                cam_pos: outside.cam_pos,
                cam_rot: outside.cam_rot,
                beta: [0.0; 3],
                cam_moved: false,
                worm: 0,
            });
            // Just outside the sphere: stays in the hole's space.
            assert_eq!(mapped.worm, 3);
            // Nudge it inside by moving along the camera's back axis.
            let back = [outside.cam_rot[6], outside.cam_rot[7], outside.cam_rot[8]];
            let pos = std::array::from_fn(|j| outside.cam_pos[j] + 2e-3 * back[j]);
            let mapped = worm_chart_frame(CameraFrame {
                cam_pos: pos,
                cam_rot: outside.cam_rot,
                beta: [0.0; 3],
                cam_moved: false,
                worm: 0,
            });
            assert_eq!(mapped.worm, 5);
            for j in 0..3 {
                assert!((mapped.cam_pos[j] - inside.cam_pos[j]).abs() < 1e-2);
            }
            for j in 0..9 {
                assert!((mapped.cam_rot[j] - inside.cam_rot[j]).abs() < 1e-3);
            }
        }
    }

    /// Along the axis, the far side looks straight at the hole.
    #[test]
    fn travel_reaches_every_destination() {
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        let mut here = Destination::current(&settings);
        assert_eq!(here.id, "gargantua");
        for _ in 0..2 * DESTINATIONS.len() {
            let to = here.step(false);
            assert_eq!(to.step(true).id, here.id);
            cam.travel(&mut settings, to, 1000.0, true);
            assert_eq!(Destination::current(&settings).id, to.id);
            assert_eq!(settings.planet_visible(), to.id == "planet");
            assert_eq!(settings.worm_visible(), to.id == "wormhole");
            assert_eq!(settings.sun_visible(), to.id == "sun");
            // The glide starts where it should, moves evenly and stops.
            let mut last = cam.step(&settings, 1000.0, 16.0, 64, 36, 120.0, 0.6);
            for i in 1..500 {
                let next = cam.step(&settings, 1000.0 + 16.0 * i as f64, 16.0, 64, 36, 120.0, 0.6);
                let jump: f32 = (0..3)
                    .map(|k| (next.cam_pos[k] - last.cam_pos[k]).powi(2))
                    .sum::<f32>()
                    .sqrt();
                assert!(jump < 0.15, "{}: {jump} Rs in one frame", to.id);
                last = next;
            }
            assert!(cam.glide.is_none());
            if to.id == "planet" {
                assert_eq!(cam.planet_dist, PLANET_DIST);
            }
            if to.id == "sun" {
                assert_eq!(cam.sun_dist, SUN_DIST);
                assert!(last.sun && !last.probe && !last.use_cache && !last.compare);
            } else {
                assert!(!last.sun);
            }
            here = to;
        }
        // Grabbing the view ends the move.
        cam.travel(&mut settings, &DESTINATIONS[1], 0.0, true);
        cam.on_drag(&mut settings, 4.0, 0.0, 16.0);
        assert!(cam.glide.is_none());
    }

    #[test]
    fn wormhole_axis_leads_to_the_hole() {
        let (frame, pos) = worm_pose(0.0, 0.0, WORM_L_FLY - 5.0);
        assert_eq!(frame.worm, 3);
        let fwd = [-frame.cam_rot[6], -frame.cam_rot[7], -frame.cam_rot[8]];
        let r = (pos[0] * pos[0] + pos[1] * pos[1] + pos[2] * pos[2]).sqrt();
        for j in 0..3 {
            assert!((fwd[j] as f64 + pos[j] / r).abs() < 1e-5);
        }
    }

    /// The 20-second grazing flyby stays continuous across its loop seam,
    /// clears Schwarzschild's minimum orbit distance, and off-centers the
    /// shadow smoothly at closest approach.
    #[test]
    fn flyby_is_continuous_and_off_centers_close() {
        let (y0, p0, d0) = (INTERSTELLAR_YAW, INTERSTELLAR_PITCH, INTERSTELLAR_DIST);
        let (_, p_close, d_close, ax_close, ay_close) = flyby_sample(y0, p0, d0, 10_500.0, 4.0);
        assert!(d_close >= 9.0 && d_close <= 9.8);
        assert!(p_close > 0.07 && p_close < 0.13);
        assert!(ax_close > 0.9 && ay_close < -0.10);
        let f_close = flyby_pose(0.0, p_close, d_close, ax_close, ay_close, true);
        assert!((det(f_close.cam_rot) - 1.0).abs() < 1e-5);
        // Loop continuity at 20s -> 40s (full period after entry blend).
        let a = flyby_sample(y0, p0, d0, 20_000.0 - 1.0, 4.0);
        let b = flyby_sample(y0, p0, d0, 20_000.0 + 1.0, 4.0);
        assert!((a.1 - b.1).abs() < 1e-3);
        assert!((a.2 - b.2).abs() < 5e-2);
        assert!((a.3 - b.3).abs() < 1e-2);
    }
}
