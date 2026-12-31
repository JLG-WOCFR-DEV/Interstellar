use crate::burst;
use crate::physics::{
    GEO_M, GeodesicState, RelativisticTelemetry, disk_spin_constants, kerr_horizon_r, kerr_schild_beta,
};
use crate::settings::{
    BlackHolePreset, CameraMode, HALTON, ImageStyle, Metric, QualityPreset, Settings, ToneMap, World,
    history_weight,
};
use crate::tour::{self, Tour};
use crate::{fall, nebula, sea};
use crate::ship::{CABIN_DIST_MAX, CABIN_DIST_MIN, CABIN_PITCH_MAX,
    self, SHIP_DIST, SHIP_DIST_MAX, SHIP_DIST_MIN, SHIP_PITCH, SHIP_SIZE, SHIP_YAW, ShipView,
};

/// What an arrow key drags, in pixels: about 6° a tap once the glide is over,
/// and a steady turn while it is held.
pub const KEY_TURN: [f64; 2] = [3.0, 2.5];

pub const INTERSTELLAR_YAW: f64 = 0.28;
pub const INTERSTELLAR_PITCH: f64 = 0.060;
pub const INTERSTELLAR_DIST: f64 = 17.5;

/// DISK_OUT and VOLUME_FAR in scene.wgsl (Rs).
const DISK_OUTER: f32 = 9.0;
const VOLUME_FAR: f32 = 7.0;
/// Share of its pace that the material loses once the camera is among it.
const GAS_SLOWNESS: f64 = 0.5;

const CINEMATIC_PERIOD: f64 = 48.0;
pub const FLYBY_PERIOD: f64 = 34.0;
/// Turns around the hole in one flyby, on top of its shots: skimming the gas
/// at 6 Rs, a whole one would blur it.
const FLYBY_TURNS: f64 = 0.4;

/// Ocean planet radius (Rs), camera distance range (planet radii) and the
/// fraction of the half field between the view centre and the planet's limb.
pub const PLANET_RADIUS: f32 = 0.22;
/// The closest skims the sea; the giant waves lift the camera (sea.rs).
pub const PLANET_DIST_MIN: f64 = 1.0 + crate::sea::SKIM;
pub const PLANET_DIST_MAX: f64 = 14.0;
const PLANET_AIM: f64 = 0.45;
/// Angles between the hole and the planet across which the view turns from
/// the pair to the planet alone.
const PLANET_DAY0: f64 = 1.1;
const PLANET_DAY1: f64 = 2.1;
/// Distances between which the view turns from the globe to the horizon, and
/// how high above the horizon it may look for the hole.
const PLANET_LOW0: f64 = 1.05;
const PLANET_LOW1: f64 = 1.42;
const PLANET_RISE: f64 = 0.16;
/// Closest the planet's camera comes to the hole (Rs).
const PLANET_HOLE_MIN: f64 = 1.6;
/// Radius of the test body (u.probe.w).
const PROBE_RADIUS: f64 = 0.3;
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
/// Height of the sea view, and the distance at which it stops following its wave.
const SEA_HEIGHT: f64 = 0.0030;
const SEA_LEAVE: f64 = 1.03;
/// The same from the cockpit.
const SEA_CABIN: f64 = 0.0034;
/// Where an approach to the ship starts.
const SHIP_FAR: [f64; 3] = [-1.2, 0.42, 1.9];
/// Where the shot of the cockpit starts: at the back, turned to the side.
const CABIN_FAR: [f64; 3] = [0.75, -0.12, 3.4];
const SHOT_GLIDE_MS: f64 = 9000.0;
/// Over the sea of clouds, Gargantua behind it.
const PLANET_CLOUDS: [f64; 3] = [1.75, 0.40, 1.032];
/// Between two cliffs of frozen clouds, Gargantua at the end of the canyon;
/// and on the glacier beneath them.
const ICE_CLIFFS: [f64; 3] = [1.568, -0.072, 1.0178];
const ICE_GROUND: [f64; 3] = [1.66, 0.10, 1.005];
/// Altitude of the ship seen from there, the width of its circle and how far
/// aside it lies (ship::over_sea); in the canyon it keeps between the walls.
const ICE_SHIP: [f64; 3] = [0.0068, 1.0, -0.002];
const ICE_SHIP_CANYON: [f64; 3] = [0.0176, 0.12, 0.0004];
/// Over a sea of dunes at dusk, before a table of rock, and the ship over them.
const SAND_DUNES: [f64; 3] = [1.62, 0.55, 1.0075];
const SAND_ROCKS: [f64; 3] = [1.52, -0.20, 1.009];
/// From the cockpit: higher, over a crest that the light catches.
const SAND_CABIN: [f64; 3] = [1.46, 0.05, 1.012];
const SAND_SHIP: [f64; 3] = [0.0068, 1.0, -0.002];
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
pub(crate) fn hash3(x: i32, y: i32, z: i32) -> [f64; 3] {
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
    let h = hash3(k as i32, 77, 5);
    let on = SUN_ACTIVE[activity.min(2) as usize];
    let slot = look(
        t - (k * SUN_FLARE_SLOT + 15.0 * h[0]),
        0.35 + 0.65 * h[2],
        1.0 + h[0],
        on[((h[1] * on.len() as f64) as usize).min(on.len() - 1)] as f64,
    );
    let asked = look(t - asked_t0, 1.0, 1.5, asked_region.min(9) as f64);
    let k = (t / SUN_LIFT_SLOT).floor();
    let h = hash3(k as i32, 91, 7);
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

/// Flyby at constant field of view: from the wide frame down into the gas of
/// the disk, along it, then a climb over the disk.
const FLYBY_SHOTS: [FlybyShot; 6] = [
    FlybyShot { at: 0.0, yaw: 0.00, pitch: 0.085, dist: 17.5, aim_x: 0.00, aim_y: 0.00 },
    FlybyShot { at: 7.0, yaw: -0.22, pitch: 0.068, dist: 11.2, aim_x: 0.60, aim_y: 0.05 },
    FlybyShot { at: 13.0, yaw: -0.16, pitch: 0.086, dist: 7.6, aim_x: 1.90, aim_y: 0.02 },
    FlybyShot { at: 18.5, yaw: 0.06, pitch: 0.118, dist: 6.1, aim_x: 2.10, aim_y: -0.05 },
    FlybyShot { at: 24.0, yaw: 0.16, pitch: 0.280, dist: 8.4, aim_x: 0.90, aim_y: -0.05 },
    FlybyShot { at: 28.0, yaw: 0.10, pitch: 0.420, dist: 12.6, aim_x: 0.22, aim_y: 0.00 },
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

pub const DESTINATIONS: [Destination; 6] = [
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
        id: "ice",
        name: "Planète de glace",
        tagline: "Nuages gelés, falaises et glaciers",
        cam: CameraMode::Planet,
    },
    Destination {
        id: "sand",
        name: "Planète de sable",
        tagline: "Mers de dunes et tables de roche",
        cam: CameraMode::Planet,
    },
    Destination {
        id: "sun",
        name: "Soleil",
        tagline: "Taches, arches et vent de plasma",
        cam: CameraMode::Sun,
    },
    Destination {
        id: "nebula",
        name: "Piliers de la Création",
        tagline: "Colonnes de poussière et étoiles naissantes",
        cam: CameraMode::Nebula,
    },
];

impl Destination {
    /// Place of the current camera; every camera around the hole is Gargantua.
    pub fn current(settings: &Settings) -> &'static Destination {
        DESTINATIONS[1..]
            .iter()
            .find(|d| d.cam == settings.cam && (d.cam != CameraMode::Planet || d.world() == settings.world))
            .unwrap_or(&DESTINATIONS[0])
    }

    /// The planets share an orbit and a camera.
    pub fn world(&self) -> World {
        match self.id {
            "ice" => World::Ice,
            "sand" => World::Sand,
            _ => World::Ocean,
        }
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

/// A view worth seeing at a place: the row of buttons under the navigator.
/// Its arm is in `CameraController::shoot`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Shot {
    pub id: &'static str,
    /// Destination it belongs to.
    pub place: &'static str,
    pub name: &'static str,
    pub hint: &'static str,
}

pub const SHOTS: [Shot; 33] = [
    Shot { id: "wide", place: "gargantua", name: "Vue large", hint: "Le trou noir et son disque en entier" },
    Shot { id: "gas", place: "gargantua", name: "Dans le gaz", hint: "Au milieu des nappes de gaz du disque" },
    Shot { id: "edge", place: "gargantua", name: "Au bord", hint: "Là où le disque plonge vers l’horizon" },
    Shot { id: "flyby", place: "gargantua", name: "Survol", hint: "Un film de 34 secondes, au ras du disque" },
    Shot { id: "fall", place: "gargantua", name: "Chute", hint: "Un film de 40 secondes : le gaz, l’anneau, puis le noir" },
    Shot { id: "burst", place: "gargantua", name: "Éruption", hint: "Une boucle de gaz arrachée au disque (E)" },
    Shot { id: "ship", place: "gargantua", name: "Vaisseau", hint: "En poursuite d’un vaisseau minuscule au-dessus du gaz" },
    Shot { id: "cabin", place: "gargantua", name: "Cockpit", hint: "À bord du vaisseau, le trou noir derrière la verrière" },
    Shot { id: "undock", place: "gargantua", name: "Détachement", hint: "La navette quitte l’anneau, puis le regard descend vers Gargantua" },
    Shot { id: "arrival", place: "planet", name: "Arrivée", hint: "La planète sous la lumière du disque" },
    Shot { id: "tour", place: "planet", name: "Survol guidé", hint: "De l’orbite à la vague, puis face au trou : 70 secondes" },
    Shot { id: "clouds", place: "planet", name: "Mer de nuages", hint: "Au sommet des nuages" },
    Shot { id: "sea", place: "planet", name: "Ras des vagues", hint: "Face à une vague géante, Gargantua à l’horizon" },
    Shot { id: "sea-cabin", place: "planet", name: "Cockpit", hint: "À bord du vaisseau au ras des vagues, l’eau sur la verrière" },
    Shot { id: "ice-arrival", place: "ice", name: "Arrivée", hint: "La planète gelée sous la lumière du disque" },
    Shot { id: "ice-tour", place: "ice", name: "Survol guidé", hint: "De l’orbite au canyon, puis face au trou : 70 secondes" },
    Shot { id: "ice-cliffs", place: "ice", name: "Falaises", hint: "Dans un canyon de nuages gelés, Gargantua au bout" },
    Shot { id: "ice-ground", place: "ice", name: "Ras de la glace", hint: "Sur le glacier, sous les nuages gelés" },
    Shot { id: "ice-cabin", place: "ice", name: "Cockpit", hint: "À bord du vaisseau dans le canyon, le givre sur la verrière" },
    Shot { id: "sand-arrival", place: "sand", name: "Arrivée", hint: "Le désert sous la lumière du disque" },
    Shot { id: "sand-tour", place: "sand", name: "Survol guidé", hint: "De l’orbite aux dunes, puis face au trou : 70 secondes" },
    Shot { id: "sand-dunes", place: "sand", name: "Ras des dunes", hint: "Une mer de sable au crépuscule, Gargantua à l’horizon" },
    Shot { id: "sand-rocks", place: "sand", name: "Tables de roche", hint: "Une butte de roche devant Gargantua" },
    Shot { id: "sand-cabin", place: "sand", name: "Cockpit", hint: "À bord du vaisseau au-dessus des dunes, le sable contre la verrière" },
    Shot { id: "globe", place: "sun", name: "Globe", hint: "Le Soleil entier et sa couronne" },
    Shot { id: "surface", place: "sun", name: "Surface", hint: "Taches et arches de près" },
    Shot { id: "flare", place: "sun", name: "Éruption", hint: "Une éruption dans la région visible (E)" },
    Shot { id: "nebula-face", place: "nebula", name: "Face", hint: "Les trois piliers devant le gaz bleu" },
    Shot { id: "nebula-tour", place: "nebula", name: "Survol guidé", hint: "Autour des piliers, dans la poussière, puis vers l’amas : 55 secondes" },
    Shot { id: "nebula-heads", place: "nebula", name: "Entre les têtes", hint: "Au ras des colonnes, dans l’ombre de l’amas" },
    Shot { id: "nebula-jet", place: "nebula", name: "Jet", hint: "Une étoile naissante souffle deux jets hors de sa colonne" },
    Shot { id: "nebula-cluster", place: "nebula", name: "Amas", hint: "Les jeunes étoiles qui sculptent les piliers" },
    Shot { id: "nebula-infrared", place: "nebula", name: "Infrarouge", hint: "La poussière devient transparente et dévoile les étoiles, d’après les images de Webb (X)" },
];

impl Shot {
    /// The view its place opens on.
    pub fn is_home(&self) -> bool {
        matches!(self.id, "wide" | "arrival" | "ice-arrival" | "sand-arrival" | "surface" | "nebula-face")
    }

    /// Not a view but a way of seeing, turned on and off from any of them.
    pub fn is_toggle(&self) -> bool {
        self.id == "nebula-infrared"
    }

    /// Whether that way of seeing is on.
    pub fn is_on(&self, settings: &Settings) -> bool {
        self.is_toggle() && settings.infrared
    }

    /// The one after `last`, or after the view the place opens on.
    pub fn after(settings: &Settings, last: Option<&'static Shot>) -> &'static Shot {
        let here: Vec<_> = Shot::here(settings).filter(|s| !s.is_toggle()).collect();
        let at = here
            .iter()
            .position(|s| last == Some(*s))
            .or_else(|| here.iter().position(|s| s.is_home()));
        here[at.map_or(0, |i| (i + 1) % here.len())]
    }

    pub fn find(id: &str) -> Option<&'static Shot> {
        SHOTS.iter().find(|s| s.id == id)
    }

    /// The shots of the place the camera is at.
    pub fn here(settings: &Settings) -> impl Iterator<Item = &'static Shot> {
        let place = Destination::current(settings).id;
        SHOTS.iter().filter(move |s| s.place == place)
    }
}

/// What to tell where the disk cannot erupt.
pub const NO_BURST: &str = "Éruptions : en Cinéma, sans jets ni corps en orbite";

/// Eased move of the orbit or planet camera: yaw, pitch and distance.
#[derive(Debug, Clone, Copy)]
struct Glide {
    from: [f64; 3],
    to: [f64; 3],
    t0_ms: f64,
    ms: f64,
    /// Where distances count from: 0 the centre, 1 the ground.
    ground: f64,
    /// The guided flight, instead of all that.
    tour: Option<Tour>,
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
        let from = self.from[2] - self.ground;
        p[2] = self.ground + from * ((self.to[2] - self.ground) / from).powf(e);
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
    pub world: World,
    /// Wormhole: 0 off, 3 camera in the hole's space, 4/5 camera in the
    /// chart on the far universe / hole side.
    pub worm: u8,
    /// The Sun's scene (cam_pos in solar radii) instead of the hole's.
    pub sun: bool,
    /// The Pillars of Creation (nebula.rs) instead of it.
    pub nebula: bool,
    pub probe_r: f32,
    pub probe_inc: f32,
    pub beta: [f32; 3],
    pub stars: bool,
    pub pillars: bool,
    /// How far the nebula has gone over to infrared, from 0 to 1.
    pub infrared: f32,
    pub point_stars: u8,
    pub quality: QualityPreset,
    pub sample_count: u32,
    pub use_cache: bool,
    /// Whether the hole seen from near a planet may be kept from one picture to
    /// the next. Off, a picture depends on its state alone.
    pub hold: bool,
    pub reuse_scene: bool,
    pub moving: bool,
    pub motion_scale: f32,
    pub frame_delta_ms: f32,
    pub frame_now_ms: f64,
    pub history_weight: f32,
    pub bloom_on: bool,
    /// The overexposed film (final.wgsl), around the hole only.
    pub film_burn: bool,
    /// The volumetric light of the gas (glowScene in scene.wgsl).
    pub gas_glow: bool,
    pub expo: f32,
    pub bloom: f32,
    pub ana: bool,
    pub ghost: bool,
    pub ca: bool,
    pub vig: bool,
    pub t: f32,
    /// At the Sun, the events of sun.wgsl at this disc time (sun_events).
    pub sun_events: [[f32; 4]; 3],
    /// Eruptions of the disk (burst::events), all 0 without any.
    pub burst: [f32; 4],
    /// At the Sun, its options: activity (0 to 2), loops and corona (0 or 1).
    pub sun_options: [f32; 3],
    /// The ship, where the view shows it (ship.wgsl).
    pub ship: Option<ShipView>,
    /// The ring ship that its shuttle has left, seen from there (DET9).
    pub ring_ship: Option<ShipView>,
    /// How long ago that was (s).
    pub undock: Option<f64>,
    /// Over a planet: yaw, pitch and altitude of the camera, in planet radii.
    pub over: Option<[f64; 3]>,
    /// The centre of that planet from the camera, in its radii, along the axes
    /// of the world.
    pub below: [f64; 3],
    /// The camera seen from the planet, and its place on its orbit (planet_eye).
    pub eye: [f32; 4],
}

impl RenderState {
    /// The camera is close enough for the disk to be drawn as a volume of gas
    /// (volumeOn in scene.wgsl): VOLUME_FAR from the ring of gas.
    pub fn near_disk(&self) -> bool {
        self.gas_distance() < VOLUME_FAR
    }

    /// 1 among the gas, 0 from where it is drawn as a sheet (volumeDepth in
    /// scene.wgsl).
    pub fn gas_depth(&self) -> f32 {
        let t = ((self.gas_distance() - 3.0) / (VOLUME_FAR - 3.0)).clamp(0.0, 1.0);
        1.0 - t * t * (3.0 - 2.0 * t)
    }

    fn gas_distance(&self) -> f32 {
        if self.sun || self.nebula || !self.lensing || self.style != ImageStyle::Cinema {
            return f32::INFINITY;
        }
        let [x, y, z] = self.cam_pos;
        let rho = x.hypot(z);
        let out = (rho - DISK_OUTER).max(disk_spin_constants(self.spin)[0] - rho).max(0.0);
        out.hypot(y)
    }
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
    /// Aboard it: yaw and pitch of the head, distance to the glass, and speeds.
    pub cabin: [f64; 3],
    pub cabin_v: [f64; 2],
    pub cabin_pos: [f64; 3],
    pub ship_yaw: f64,
    pub ship_pitch: f64,
    pub ship_dist: f64,
    pub ship_vyaw: f64,
    pub ship_vpitch: f64,
    /// Camera position around the ship.
    pub ship_pos: [f64; 3],
    /// Over a planet, seen from the cockpit of the ship.
    pub aboard: bool,
    /// Aboard, over the gas: whether the pilot looks at the console from close by
    /// (QA1), how far on the way there (0 to 1), and the turn of the head and the
    /// zoom there. `cabin` stays as it was, to come back to.
    console: bool,
    lean: f64,
    console_look: [f64; 3],
    /// Aboard, over the gas: seconds since the shuttle left the ring (DET9).
    undock: Option<f64>,
    /// Focal length and shape of the last picture.
    lens: [f64; 2],
    /// Yaw and pitch of the sea view, once shown: the ship circles ahead of it.
    pub ship_sea: Option<[f64; 2]>,
    /// The sea view runs before a giant wave, this many of its heights ahead.
    pub sea_ride: Option<f64>,
    /// Altitude of the camera over the ice or the sand, on its way to the one asked
    /// for: a plate of clouds between the two is crossed, not jumped.
    land_high: Option<f64>,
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
    /// The camera among the Pillars of Creation.
    pub nebula: nebula::Camera,
    /// Eruption of the disk asked for: its start (disc time) and its place.
    pub burst_asked: Option<(f64, burst::Place)>,
    /// Time its light took to the camera that asked.
    burst_way: f64,
    /// Position, axes and focal length of the last frame.
    last_view: ([f32; 3], [f32; 9], f32),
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
    /// How far the film of the fall opens the camera, 1 in every other mode.
    film_light: f64,
    pub visual_time: f64,
    pub disk_time: f64,
    /// How deep in the gas the last frame was (RenderState::gas_depth).
    among: f64,
    pub sample_count: u32,
    pub was_moving: bool,
    pub expo_adapt: f64,
    /// Clock of the last step: the pauses are measured against it.
    last_step_ms: Option<f64>,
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
            cabin: ship::CABIN_VIEW,
            cabin_v: [0.0; 2],
            cabin_pos: [0.0, 0.0, 10.0],
            ship_yaw: SHIP_YAW,
            ship_pitch: SHIP_PITCH,
            ship_dist: SHIP_DIST,
            ship_vyaw: 0.0,
            ship_vpitch: 0.0,
            ship_pos: [0.0, 0.0, 6.0],
            aboard: false,
            console: false,
            lean: 0.0,
            console_look: [0.0, 0.0, 1.0],
            undock: None,
            lens: [2.0, 16.0 / 9.0],
            ship_sea: None,
            sea_ride: None,
            land_high: None,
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
            nebula: nebula::Camera::default(),
            burst_asked: None,
            burst_way: 0.0,
            last_view: ([4.8, 1.05, 16.8], [0.96, 0.0, -0.27, 0.0, 1.0, 0.0, 0.27, 0.0, 0.96], 2.356),
            reduced_motion: false,
            cinematic_t0_ms: 0.0,
            cinematic_yaw0: INTERSTELLAR_YAW,
            cinematic_pitch0: INTERSTELLAR_PITCH,
            cinematic_dist0: INTERSTELLAR_DIST,
            flyby_t0_ms: None,
            flyby_yaw0: INTERSTELLAR_YAW,
            flyby_pitch0: INTERSTELLAR_PITCH,
            flyby_dist0: INTERSTELLAR_DIST,
            film_light: 1.0,
            visual_time: 0.0,
            disk_time: 0.0,
            among: 0.0,
            sample_count: 1,
            was_moving: false,
            expo_adapt: 0.0,
            last_step_ms: None,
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

    /// The disk erupts where it is gas, in Cinema, and in a pipeline that
    /// draws nothing else; a probe or a planet takes the place in the uniform.
    pub fn can_burst(settings: &Settings) -> bool {
        settings.lensing
            && settings.style == ImageStyle::Cinema
            && !settings.compare
            && !settings.jets
            && !settings.bundles
            && !settings.probe
            && !settings.apart()
            && !settings.planet_visible()
            && !settings.worm_visible()
    }

    /// An eruption in view: of the Sun, or of the disk. Returns what to tell.
    pub fn erupt(&mut self, settings: &Settings) -> &'static str {
        let (pos, rot, focal) = self.last_view;
        if settings.cam == CameraMode::Sun {
            self.sun_flare(settings.sun_activity);
        } else if !Self::can_burst(settings) {
            return NO_BURST;
        } else if self.burst_asked.is_some_and(|(t0, _)| (0.0..burst::AGAIN).contains(&(self.disk_time - t0 - self.burst_way))) {
            return "Éruption en cours";
        } else {
            self.disk_burst(settings, pos, rot, focal, 0.0);
            self.reset_accum();
        }
        if settings.paused { "Éruption — temps arrêté" } else { "Éruption" }
    }

    /// Tears a loop off the disk before this camera; it shows in `wait` seconds
    /// of disc time.
    fn disk_burst(&mut self, settings: &Settings, pos: [f32; 3], rot: [f32; 9], focal: f32, wait: f64) {
        let (way, place) = burst::place(pos, rot, focal, 0.5 * settings.hole_spin() as f64);
        self.burst_asked = Some((self.disk_time + wait - way, place));
        self.burst_way = way;
    }

    pub fn orbit_min_dist(settings: &Settings) -> f64 {
        if settings.cam == CameraMode::Geodesic {
            GeodesicState::geo_rmin(settings.metric, settings.spin as f64)
        } else if settings.kerr_rays() {
            2.55
        } else {
            4.0
        }
    }

    /// Stays where it is: a pose given from outside wins over a move under way.
    pub fn stop_glide(&mut self) {
        self.glide = None;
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
        if preset == BlackHolePreset::LowPower {
            self.reset_accum();
            return;
        }
        self.glide = None;
        self.vyaw = 0.0;
        self.vpitch = 0.0;
        self.intro = false;
        self.look_yaw = 0.0;
        self.look_pitch = 0.0;
        match preset {
            BlackHolePreset::LowPower => {}
            BlackHolePreset::Interstellar => {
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
                self.geo.plunge(settings.metric, settings.spin as f64);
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
            CameraMode::Nebula => self.nebula.view.eye(),
            CameraMode::Ship => self.ship_pos,
            CameraMode::Cabin => self.cabin_pos,
            CameraMode::Orbit | CameraMode::Cinematic | CameraMode::Flyby | CameraMode::Fall => {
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
        (self.aboard, self.console, self.undock) = (false, false, None);
        if settings.cam == CameraMode::Geodesic && mode != CameraMode::Geodesic {
            let p = self.geo.world_pos(settings.metric, settings.spin as f64);
            self.set_from_pos(p);
        } else if settings.cam == CameraMode::Free
            && matches!(mode, CameraMode::Cinematic | CameraMode::Flyby | CameraMode::Fall)
        {
            self.set_from_pos(self.free_pos);
        } else if settings.cam == CameraMode::Planet && mode != CameraMode::Planet {
            self.set_from_pos(self.planet_pos);
        } else if settings.cam == CameraMode::Wormhole && mode != CameraMode::Wormhole {
            self.set_from_pos(self.worm_pos);
        } else if settings.cam == CameraMode::Ship && mode != CameraMode::Ship {
            self.set_from_pos(self.ship_pos);
        } else if settings.cam == CameraMode::Cabin && mode != CameraMode::Cabin {
            self.set_from_pos(self.cabin_pos);
        }
        // Leaving the Sun or the nebula returns to the last orbit: their
        // positions are not in the hole's units.
        settings.cam = mode;
        self.glide = None;
        self.nebula.stop();
        self.sea_ride = None;
        self.land_high = None;
        self.vyaw = 0.0;
        self.vpitch = 0.0;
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
            CameraMode::Flyby | CameraMode::Fall => {
                // Only Kerr's tracer follows it that far down.
                if mode == CameraMode::Fall && !settings.kerr_rays() {
                    settings.metric = Metric::Kerr;
                }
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
            CameraMode::Nebula => {
                (settings.probe, settings.planet, settings.worm, settings.compare) = (false, false, false, false);
                self.intro = false;
            }
            CameraMode::Ship | CameraMode::Cabin => {
                settings.planet = false;
                settings.worm = false;
                settings.compare = false;
                self.intro = false;
                (self.ship_vyaw, self.ship_vpitch, self.cabin_v) = (0.0, 0.0, [0.0; 2]);
            }
            CameraMode::Orbit => {}
        }
        self.reset_accum();
    }

    /// Moves to a shot, at once or in a glide (which films skip).
    pub fn shoot(&mut self, settings: &mut Settings, shot: &Shot, now_ms: f64, glide: bool) {
        let place = Destination::find(shot.place).expect("a shot of a known place");
        self.console = false;
        match shot.id {
            "flyby" => return self.set_mode(settings, CameraMode::Flyby, now_ms),
            "fall" => return self.set_mode(settings, CameraMode::Fall, now_ms),
            "flare" => {
                if settings.cam != CameraMode::Sun {
                    self.travel(settings, place, now_ms, false);
                }
                self.sun_flare(settings.sun_activity);
                return;
            }
            "nebula-infrared" => {
                if settings.cam != CameraMode::Nebula {
                    self.travel(settings, place, now_ms, false);
                }
                settings.infrared = !settings.infrared;
                if !glide {
                    self.nebula.tune(settings.infrared, f64::INFINITY);
                }
                self.reset_accum();
                return;
            }
            _ => {}
        }
        let cam = match shot.id {
            "ship" => CameraMode::Ship,
            "cabin" | "undock" => CameraMode::Cabin,
            _ => place.cam,
        };
        let other_planet = cam == CameraMode::Planet && settings.world != place.world();
        if settings.cam != cam || other_planet {
            settings.world = place.world();
            self.set_mode(settings, cam, now_ms);
            if cam == CameraMode::Ship {
                [self.ship_yaw, self.ship_pitch, self.ship_dist] = SHIP_FAR;
            }
            if cam == CameraMode::Cabin {
                self.cabin = CABIN_FAR;
            }
        }
        if cam == CameraMode::Nebula {
            if shot.id == "nebula-tour" {
                self.nebula.fly(now_ms, glide);
            } else {
                self.nebula.go(nebula::shot(shot.id), now_ms, glide);
            }
            self.reset_accum();
            return;
        }
        self.undock = None;
        if shot.id == "undock" {
            (self.glide, self.cabin, self.cabin_v, self.intro) = (None, ship::CABIN_VIEW, [0.0; 2], false);
            self.set_undock(Some(if glide { 0.0 } else { ship::UNDOCK_STILL }));
            return;
        }
        if matches!(shot.id, "tour" | "ice-tour" | "sand-tour") {
            let tour = match settings.world {
                World::Ocean => Tour::ocean(self.disk_time, settings.speed as f64),
                World::Ice => Tour::ice(ICE_CLIFFS),
                World::Sand => Tour::sand(SAND_DUNES, SAND_ROCKS),
            };
            (self.sea_ride, self.aboard, self.ship_sea) = (None, false, Some(tour.low()));
            (self.planet_vyaw, self.planet_vpitch) = (0.0, 0.0);
            let (start, _) = tour.at(if glide { 0.0 } else { tour::LENGTH }, self.disk_time);
            [self.planet_yaw, self.planet_pitch, self.planet_dist] = start;
            (self.glide, self.land_high) = (None, None);
            if glide {
                let ms = 1000.0 * tour::LENGTH;
                self.glide = Some(Glide { from: start, to: start, t0_ms: now_ms, ms, ground: 1.0, tour: Some(tour) });
            }
            self.reset_accum();
            return;
        }
        let ms = if glide { SHOT_GLIDE_MS } else { 0.0 };
        let (to, ground) = match shot.id {
            "wide" => ([self.yaw, INTERSTELLAR_PITCH, INTERSTELLAR_DIST], 0.0),
            "gas" => ([self.yaw, 0.09, 7.5], 0.0),
            "edge" => ([self.yaw, 0.12, 4.6], 0.0),
            "burst" => ([self.yaw, 0.07, 9.5], 0.0),
            "ship" => ([SHIP_YAW, SHIP_PITCH, SHIP_DIST], 0.0),
            "cabin" => (ship::CABIN_VIEW, 0.0),
            "clouds" => (PLANET_CLOUDS, 1.0),
            "sea" | "sea-cabin" => {
                let (yaw, pitch) = sea::view(self.disk_time + ms / 1000.0 * settings.speed as f64);
                self.ship_sea = Some([yaw, pitch]);
                let high = if shot.id == "sea" { SEA_HEIGHT } else { SEA_CABIN };
                ([yaw, pitch, 1.0 + high], 1.0)
            }
            "ice-cliffs" | "ice-ground" | "ice-cabin" => {
                let view = if shot.id == "ice-ground" { ICE_GROUND } else { ICE_CLIFFS };
                self.ship_sea = Some([view[0], view[1]]);
                (view, 1.0)
            }
            "sand-dunes" | "sand-rocks" | "sand-cabin" => {
                let view = match shot.id {
                    "sand-rocks" => SAND_ROCKS,
                    "sand-cabin" => SAND_CABIN,
                    _ => SAND_DUNES,
                };
                self.ship_sea = Some([view[0], view[1]]);
                (view, 1.0)
            }
            "globe" => ([SUN_YAW, 0.05, 4.2], 1.0),
            "surface" => ([SUN_YAW, SUN_PITCH, SUN_DIST], 1.0),
            _ => ([PLANET_YAW, PLANET_PITCH, PLANET_DIST], 1.0),
        };
        self.sea_ride = matches!(shot.id, "sea" | "sea-cabin").then_some(sea::AHEAD);
        self.aboard = matches!(shot.id, "sea-cabin" | "ice-cabin" | "sand-cabin");
        if shot.id == "burst" && Self::can_burst(settings) {
            let view = orbit_pose(to[0], to[1], to[2], false);
            let focal = 1.0 / (settings.fov * std::f32::consts::PI / 360.0).tan();
            // It rises as the camera comes to rest.
            let wait = 0.65 * ms / 1000.0 * settings.speed as f64;
            self.disk_burst(settings, view.cam_pos, view.cam_rot, focal, wait);
        }
        if !glide {
            self.land_high = None;
        }
        self.intro = false;
        let view = match cam {
            CameraMode::Ship => {
                (self.ship_vyaw, self.ship_vpitch) = (0.0, 0.0);
                [&mut self.ship_yaw, &mut self.ship_pitch, &mut self.ship_dist]
            }
            CameraMode::Cabin => {
                self.cabin_v = [0.0; 2];
                self.cabin.each_mut()
            }
            CameraMode::Planet => {
                (self.planet_vyaw, self.planet_vpitch) = (0.0, 0.0);
                [&mut self.planet_yaw, &mut self.planet_pitch, &mut self.planet_dist]
            }
            CameraMode::Sun => {
                (self.sun_vyaw, self.sun_vpitch) = (0.0, 0.0);
                [&mut self.sun_yaw, &mut self.sun_pitch, &mut self.sun_dist]
            }
            _ => {
                (self.vyaw, self.vpitch) = (0.0, 0.0);
                [&mut self.yaw, &mut self.pitch, &mut self.dist]
            }
        };
        if glide {
            let from = [*view[0], *view[1], *view[2]];
            // The short way round.
            let turn = std::f64::consts::TAU;
            let yaw = to[0] + ((from[0] - to[0]) / turn).round() * turn;
            self.glide = Some(Glide { from, to: [yaw, to[1], to[2]], t0_ms: now_ms, ms, ground, tour: None });
        } else {
            for (v, to) in view.into_iter().zip(to) {
                *v = to;
            }
            self.glide = None;
        }
        self.reset_accum();
    }

    /// Goes to a destination, alone or (`glide`) with a camera move: an
    /// approach to the planet from its day side, or back up to the usual view
    /// of Gargantua.
    pub fn travel(&mut self, settings: &mut Settings, to: &Destination, now_ms: f64, glide: bool) {
        settings.world = to.world();
        (self.ship_sea, self.aboard) = (None, false);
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
                        ground: 1.0,
                        tour: None,
                    });
                }
            }
            CameraMode::Wormhole => {}
            CameraMode::Nebula => self.nebula.arrive(now_ms, glide),
            CameraMode::Sun => {
                let view = [SUN_YAW, SUN_PITCH, SUN_DIST];
                [self.sun_yaw, self.sun_pitch, self.sun_dist] = view;
                if glide {
                    self.glide = Some(Glide {
                        from: SUN_FAR,
                        to: view,
                        t0_ms: now_ms,
                        ms: SUN_GLIDE_MS,
                        ground: 0.0,
                        tour: None,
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
                        ground: 0.0,
                        tour: None,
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
        self.dragging || self.intro || self.glide.is_some() || self.nebula.gliding()
    }

    /// Board the tracked ship (`CameraMode::Ship`), keeping its exact orbit,
    /// heading, thrust load and the previous exterior chase camera, or return outside.
    pub fn set_aboard(&mut self, settings: &Settings, on: bool) -> bool {
        if settings.cam != CameraMode::Ship || self.aboard == on {
            return false;
        }
        self.aboard = on;
        self.glide = None;
        (self.ship_vyaw, self.ship_vpitch) = (0.0, 0.0);
        self.cabin_v = [0.0; 2];
        if on {
            self.cabin = ship::CABIN_VIEW;
        }
        self.reset_accum();
        true
    }

    pub fn toggle_aboard(&mut self, settings: &Settings) -> bool {
        self.set_aboard(settings, !self.aboard)
    }

    /// Seconds since the shuttle left the ring ship, while it can be seen.
    pub fn undock(&self) -> Option<f64> {
        self.undock
    }

    pub fn set_undock(&mut self, t: Option<f64>) {
        self.undock = t.filter(|t| (0.0..ship::UNDOCK_LENGTH).contains(t));
        self.reset_accum();
    }

    /// Whether there is a console to read: in the cockpit over the gas.
    pub fn can_read_console(&self, settings: &Settings) -> bool {
        settings.cam == CameraMode::Cabin || settings.cam == CameraMode::Ship && self.aboard
    }

    /// Whether the console is seen from close by, or about to be.
    pub fn console(&self) -> bool {
        self.console
    }

    /// Leans to the console, or back to where the pilot was looking.
    pub fn set_console(&mut self, settings: &Settings, on: bool) -> bool {
        if self.console == on || !self.can_read_console(settings) {
            return false;
        }
        self.console = on;
        if on {
            // The head stops there; a glide goes on, to where it comes back.
            self.cabin_v = [0.0; 2];
            if self.lean == 0.0 {
                self.console_look = [0.0, 0.0, 1.0];
            }
        }
        self.reset_accum();
        true
    }

    pub fn toggle_console(&mut self, settings: &Settings) -> bool {
        self.set_console(settings, !self.console)
    }

    /// Goes on leaning, at once under prefers-reduced-motion. Away from the
    /// cockpit nothing is left of it.
    fn step_lean(&mut self, settings: &Settings, dt: f64) {
        if !self.can_read_console(settings) {
            (self.console, self.lean) = (false, 0.0);
            return;
        }
        let by = if self.reduced_motion { 1.0 } else { dt / ship::CONSOLE_TIME };
        self.lean = (self.lean + if self.console { by } else { -by }).clamp(0.0, 1.0);
    }

    fn leaned(&self) -> ([f64; 2], [f64; 3]) {
        let ([yaw, pitch], eye) = ship::lean(self.cabin, self.lean, self.console_look, self.lens[0], self.lens[1]);
        let Some(t) = self.undock else { return ([yaw, pitch], eye) };
        let (up, seat) = ship::undock_seat(t, self.cabin[2]);
        let away = 1.0 - self.lean * self.lean * (3.0 - 2.0 * self.lean);
        ([yaw, pitch + away * up], std::array::from_fn(|i| eye[i] + away * seat[i]))
    }

    /// Leftover speed of the camera in use; the others' never decays.
    fn coasting(&self, settings: &Settings) -> f64 {
        let (yaw, pitch) = match settings.cam {
            CameraMode::Planet => (self.planet_vyaw, self.planet_vpitch),
            CameraMode::Wormhole => (self.worm_vyaw, self.worm_vpitch),
            CameraMode::Sun => (self.sun_vyaw, self.sun_vpitch),
            CameraMode::Nebula => self.nebula.v.into(),
            CameraMode::Ship if self.aboard => self.cabin_v.into(),
            CameraMode::Ship => (self.ship_vyaw, self.ship_vpitch),
            CameraMode::Cabin => self.cabin_v.into(),
            CameraMode::Orbit | CameraMode::Free => (self.vyaw, self.vpitch),
            CameraMode::Geodesic | CameraMode::Cinematic | CameraMode::Flyby | CameraMode::Fall => (0.0, 0.0),
        };
        yaw.abs() + pitch.abs()
    }

    fn step_glide(&mut self, settings: &Settings, now_ms: f64) {
        let Some(glide) = self.glide else { return };
        let (p, done) = match glide.tour {
            Some(tour) => tour.at((now_ms - glide.t0_ms) / 1000.0, self.disk_time),
            None => glide.at(now_ms),
        };
        match settings.cam {
            CameraMode::Planet => [self.planet_yaw, self.planet_pitch, self.planet_dist] = p,
            CameraMode::Sun => [self.sun_yaw, self.sun_pitch, self.sun_dist] = p,
            CameraMode::Ship if self.aboard => self.cabin = p,
            CameraMode::Ship => [self.ship_yaw, self.ship_pitch, self.ship_dist] = p,
            CameraMode::Cabin => self.cabin = p,
            CameraMode::Orbit => [self.yaw, self.pitch, self.dist] = p,
            _ => {}
        }
        if done {
            self.glide = None;
        }
    }

    /// Keeps the sea view running before its wave, until the hole is about to
    /// set: then the wave catches it, lifts it and goes on.
    fn step_sea(&mut self, dt: f64) {
        let Some(ahead) = self.sea_ride else { return };
        if self.glide.is_some() {
            return;
        }
        let w = sea::swell(sea::place(self.planet_yaw, self.planet_pitch), self.disk_time);
        let x = w.s / w.high.max(1e-5);
        if self.planet_yaw.rem_euclid(std::f64::consts::TAU) < sea::VIEW_END
            || self.planet_dist > SEA_LEAVE
            || !(0.5..20.0).contains(&x)
        {
            self.sea_ride = None;
        } else if self.dragging || self.planet_vyaw.abs() + self.planet_vpitch.abs() > 1e-5 {
            self.sea_ride = Some(x);
        } else {
            // It gains on the view, then loses ground.
            let goal = ahead + 0.5 * (0.09 * self.disk_time).sin();
            self.planet_yaw += (w.s - goal * w.high) * (1.0 - (-1.2 * dt).exp());
            self.ship_sea = Some([self.planet_yaw, self.planet_pitch]);
        }
    }

    pub fn set_from_pos(&mut self, p: [f64; 3]) {
        self.dist = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt();
        self.pitch = (p[1] / self.dist.max(1e-6)).clamp(-1.0, 1.0).asin();
        self.yaw = p[0].atan2(p[2]);
    }

    pub fn on_drag(&mut self, settings: &mut Settings, dx: f64, dy: f64, now_ms: f64) {
        if matches!(settings.cam, CameraMode::Cinematic | CameraMode::Flyby | CameraMode::Fall) {
            self.set_mode(settings, CameraMode::Orbit, now_ms);
        }
        self.intro = false;
        self.glide = None;
        self.last_interact_ms = now_ms;
        if settings.cam == CameraMode::Geodesic {
            self.look_yaw = (self.look_yaw + dx * 0.0055).clamp(-3.0, 3.0);
            self.look_pitch = (self.look_pitch - dy * 0.0055).clamp(-1.2, 1.2);
        } else if settings.cam == CameraMode::Planet {
            // Slower near the ground, where a degree sweeps the whole view.
            let k = 0.006 * ((self.planet_dist - 1.0) * 1.6).clamp(0.012, 1.0);
            self.planet_vyaw = -dx * k;
            self.planet_vpitch = dy * k;
            self.planet_yaw += self.planet_vyaw;
            self.planet_pitch = (self.planet_pitch + self.planet_vpitch).clamp(-1.35, 1.35);
        } else if settings.cam == CameraMode::Sun {
            // Slower near the surface, where a degree sweeps the whole view.
            let k = 0.006 * ((self.sun_dist - 1.0) / 1.5 + 0.12).clamp(0.12, 1.0);
            self.sun_vyaw = -dx * k;
            self.sun_vpitch = dy * k;
            self.sun_yaw += self.sun_vyaw;
            self.sun_pitch = (self.sun_pitch + self.sun_vpitch).clamp(-1.35, 1.35);
        } else if settings.cam == CameraMode::Nebula {
            self.nebula.drag(dx, dy);
        } else if settings.cam == CameraMode::Ship && !self.aboard {
            self.ship_vyaw = -dx * 0.006;
            self.ship_vpitch = dy * 0.006;
            self.ship_yaw += self.ship_vyaw;
            self.ship_pitch = (self.ship_pitch + self.ship_vpitch).clamp(-1.35, 1.35);
        } else if settings.cam == CameraMode::Cabin || settings.cam == CameraMode::Ship && self.aboard {
            if self.console {
                let [yaw, pitch, _] = &mut self.console_look;
                *yaw = (*yaw - dx * 0.0015).clamp(-ship::CONSOLE_TURN, ship::CONSOLE_TURN);
                *pitch = (*pitch + dy * 0.0015).clamp(-ship::CONSOLE_TURN, ship::CONSOLE_TURN);
                self.reset_accum();
                return;
            }
            // The head turns: what is seen follows the hand.
            self.cabin_v = [-dx * 0.003, dy * 0.003];
            self.cabin[0] += self.cabin_v[0];
            self.cabin[1] = (self.cabin[1] + self.cabin_v[1]).clamp(-CABIN_PITCH_MAX, CABIN_PITCH_MAX);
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
        if matches!(settings.cam, CameraMode::Cinematic | CameraMode::Flyby | CameraMode::Fall) {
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
            // Altitude scales: the descent slows down towards the ground.
            self.planet_dist = 1.0
                + ((self.planet_dist - 1.0) * factor)
                    .clamp(PLANET_DIST_MIN - 1.0, PLANET_DIST_MAX - 1.0);
        } else if settings.cam == CameraMode::Sun {
            // Altitude scales, so the last stretch to the surface slows down.
            self.sun_dist = 1.0
                + ((self.sun_dist - 1.0) * factor).clamp(SUN_DIST_MIN - 1.0, SUN_DIST_MAX - 1.0);
        } else if settings.cam == CameraMode::Nebula {
            self.nebula.zoom(factor);
        } else if settings.cam == CameraMode::Ship && !self.aboard {
            self.ship_dist = (self.ship_dist * factor).clamp(SHIP_DIST_MIN, SHIP_DIST_MAX);
        } else if settings.cam == CameraMode::Cabin || settings.cam == CameraMode::Ship && self.aboard {
            if self.console {
                let [near, far] = ship::CONSOLE_ZOOM;
                self.console_look[2] = (self.console_look[2] * factor).clamp(near, far);
            } else {
                self.cabin[2] = (self.cabin[2] * factor).clamp(CABIN_DIST_MIN, CABIN_DIST_MAX);
            }
        } else if settings.cam == CameraMode::Wormhole {
            self.worm_move(factor.ln());
        } else if settings.cam == CameraMode::Free {
            // Along the view, as the keys go.
            let s = -delta * 0.01;
            let (sp, cp) = self.pitch.sin_cos();
            let (sy, cy) = self.yaw.sin_cos();
            for (x, f) in self.free_pos.iter_mut().zip([-cp * sy, -sp, -cp * cy]) {
                *x += f * s;
            }
        } else {
            self.dist = (self.dist * factor).clamp(Self::orbit_min_dist(settings), 40.0);
        }
        self.reset_accum();
    }

    /// Pushes a camera of the hole's space out of the body in orbit.
    fn keep_clear(&self, settings: &Settings, pos: &mut [f32; 3]) {
        let planet = settings.planet_visible();
        if !(planet || settings.probe)
            || matches!(settings.cam, CameraMode::Planet | CameraMode::Wormhole | CameraMode::Sun | CameraMode::Nebula)
        {
            return;
        }
        let keep = if planet {
            PLANET_RADIUS as f64 * (1.0 + settings.world.clear())
        } else {
            PROBE_RADIUS * 1.02
        };
        let c = if planet {
            planet_center(settings, self.disk_time)
        } else {
            body_center(settings, self.disk_time, 0.0)
        };
        let d: [f64; 3] = std::array::from_fn(|j| pos[j] as f64 - c[j]);
        let far = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
        if far < keep {
            let out = if far > 1e-6 { d.map(|x| x / far) } else { [0.0, 1.0, 0.0] };
            *pos = std::array::from_fn(|j| (c[j] + out[j] * keep) as f32);
        }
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
        self.undock = self.undock.map(|t| t + dt_f).filter(|&t| t < ship::UNDOCK_LENGTH && settings.cam == CameraMode::Cabin);
        // Filmed moves hold still while paused, and take up where they were
        // after a gap (hidden tab, sleeping window): hosts cap delta_ms, so
        // the gap is read from the clock.
        let gap = self.last_step_ms.map_or(delta_ms, |t| (now_ms - t).max(0.0));
        self.last_step_ms = Some(now_ms);
        let lost = (gap - 250.0).max(0.0);
        let held = if settings.paused { gap } else { lost };
        if held > 0.0 {
            self.cinematic_t0_ms += held;
            if let Some(t0) = self.flyby_t0_ms.as_mut() {
                *t0 += held;
            }
            self.intro_t0_ms += held;
        }
        if let Some(glide) = self.glide.as_mut() {
            glide.t0_ms += if glide.tour.is_some() { held } else { lost };
        }
        self.nebula.wait(if self.nebula.flies() { held } else { lost });
        if lost > 0.0 {
            if let Some(fly) = self.worm_fly.as_mut() {
                fly.2 += lost;
            }
        }
        self.visual_time += dt_f;
        // Among the gas time drags, as it does this deep: at the pace of the
        // wide view the banks would boil past the camera.
        self.disk_time += dt_f * settings.speed as f64 * (1.0 - GAS_SLOWNESS * self.among);

        // A guided flight waits while paused.
        let gliding = self.glide.is_some_and(|g| !(settings.paused && g.tour.is_some()));
        self.step_glide(settings, now_ms);
        let mut focal = 1.0 / (settings.fov * std::f32::consts::PI / 360.0).tan();
        self.lens = [focal as f64, scene_w.max(1) as f64 / scene_h.max(1) as f64];
        // The pilot leans while paused too.
        let lean = self.lean;
        self.step_lean(settings, (delta_ms / 1000.0).clamp(0.0, 0.1));
        // A way of seeing, not the time of the scene: it fades while paused too.
        if settings.nebula_visible() && self.nebula.tune(settings.infrared, (delta_ms / 1000.0).clamp(0.0, 0.1)) {
            self.reset_accum();
        }
        let cam = self.advance_camera(settings, now_ms, dt_f);
        let moving = self.dragging
            || self.lean != lean
            || (!settings.paused && self.undock.is_some())
            || gliding
            || self.coasting(settings) > 1e-5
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
        self.keep_clear(settings, &mut cam.cam_pos);
        if settings.worm_visible() && cam.worm == 0 {
            cam = worm_chart_frame(cam);
        }
        let (sun, apart) = (settings.sun_visible(), settings.apart());
        let cache_mode = !apart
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
        // At the Sun and the nebula the steps only set the detail (sunDetail in sun.wgsl):
        // no bonus at rest, or the detail would change whenever the camera
        // stops, and a weak GPU would slow down at rest.
        let eff_steps = if apart {
            eff_steps_base
        } else if settings.kerr_rays() {
            (eff_steps_base + kerr_extra).min(300.0)
        } else {
            // Little effort stays little at rest (thrift in scene.wgsl).
            (eff_steps_base + if eff_steps_base <= 58.0 { kerr_extra } else { extra }).min(220.0)
        };
        if settings.nebula_visible() {
            focal /= self.nebula.view.field as f32;
        }

        let state = RenderState {
            disk_time: self.disk_time as f32,
            steps: eff_steps,
            focal,
            sky_gain: settings.sky,
            cam_pos: cam.cam_pos,
            cam_rot: cam.cam_rot,
            jx,
            jy,
            lensing: settings.lensing && !apart,
            doppler: settings.doppler,
            kerr: settings.metric == Metric::Kerr,
            spin: settings.hole_spin(),
            jets: settings.kerr_visual() && settings.jets,
            hdr_mode: settings.hdr_mode,
            tonemap: settings.tonemap,
            compare: settings.compare && !apart,
            bundles: settings.kerr_visual() && settings.bundles,
            style: settings.style,
            probe: settings.probe || settings.planet_visible() || settings.worm_visible(),
            planet: settings.planet_visible(),
            world: settings.world,
            worm: if settings.worm_visible() { cam.worm } else { 0 },
            sun,
            nebula: settings.nebula_visible(),
            probe_r: settings.probe_r,
            probe_inc: settings.orbit_inclination(),
            beta: cam.beta,
            stars: settings.stars,
            pillars: settings.pillars && settings.stars && !settings.nebula_visible() && !settings.sun_visible() && !settings.worm_visible(),
            infrared: if settings.nebula_visible() { self.nebula.infrared() } else { 0.0 },
            point_stars: settings.point_stars,
            quality: settings.quality,
            sample_count: self.sample_count,
            use_cache: cache_mode,
            hold: settings.ray_cache,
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
            film_burn: settings.film_burn
                && settings.style == ImageStyle::Cinema
                && !matches!(settings.cam, CameraMode::Planet | CameraMode::Sun | CameraMode::Nebula),
            gas_glow: settings.gas_glow && settings.style == ImageStyle::Cinema,
            expo,
            bloom: settings.bloom,
            // Around the hole only: elsewhere lit clouds and ice would draw it too. Nor
            // aboard, where it would lie over the dark seats.
            ana: settings.ana
                && settings.style == ImageStyle::Cinema
                && !settings.planet_visible()
                && !settings.sun_visible()
                && !settings.nebula_visible()
                && !settings.worm_visible()
                && !self.can_read_console(settings),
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
            ship: self.ship(settings, now_ms, &cam),
            ring_ship: self.ring_ship(settings),
            undock: self.undock,
            over: (settings.cam == CameraMode::Planet).then(|| {
                let c = planet_center(settings, self.disk_time);
                let from: f64 = (0..3).map(|i| (self.planet_pos[i] - c[i]).powi(2)).sum();
                [self.planet_yaw, self.planet_pitch, from.sqrt() / PLANET_RADIUS as f64 - 1.0]
            }),
            below: if settings.cam == CameraMode::Planet {
                let c = planet_center(settings, self.disk_time);
                std::array::from_fn(|i| (c[i] - self.planet_pos[i]) / PLANET_RADIUS as f64)
            } else {
                [0.0; 3]
            },
            eye: planet_eye(
                settings,
                if settings.cam == CameraMode::Planet { self.planet_pos } else { cam.cam_pos.map(f64::from) },
                self.disk_time,
            ),
            burst: if Self::can_burst(settings) {
                let far = cam.cam_pos.iter().map(|x| (*x as f64).powi(2)).sum::<f64>().sqrt();
                burst::events(self.disk_time, self.burst_asked, far, self.reduced_motion)
            } else {
                [0.0; 4]
            },
        };
        self.last_view = (state.cam_pos, state.cam_rot, focal);
        self.sample_count = self.sample_count.saturating_add(1);
        self.among = if state.planet { 0.0 } else { state.gas_depth() as f64 };
        state
    }

    /// The ring ship its shuttle has left, from the cockpit of that one.
    fn ring_ship(&self, settings: &Settings) -> Option<ShipView> {
        let t = self.undock?;
        if settings.cam != CameraMode::Cabin || settings.compare || settings.worm_visible() || !settings.lensing {
            return None;
        }
        let eye = self.leaned().1;
        let from = [ship::GLASS_X - self.cabin[2] + eye[0], eye[1], eye[2]];
        let pose = ship::undocked(ship::cabin(planet_spin_a(settings), self.disk_time), t, from);
        Some(ShipView { left: true, ..ship::view(pose, SHIP_SIZE, self.visual_time, false) })
    }

    /// The ship, in the views that show it.
    fn ship(&self, settings: &Settings, now_ms: f64, frame: &CameraFrame) -> Option<ShipView> {
        if settings.compare || settings.worm_visible() || !settings.lensing {
            return None;
        }
        let (pose, size, ocean) = match settings.cam {
            CameraMode::Ship if self.aboard => {
                let pose = ship::over_gas(planet_spin_a(settings), self.disk_time);
                let view = ship::view(pose, self.cabin[2], self.visual_time, false);
                return Some(ShipView { turn: 0.0, inside: true, lean: self.leaned().1.map(|x| x as f32), ..view });
            }
            CameraMode::Ship => {
                (ship::over_gas(planet_spin_a(settings), self.disk_time), SHIP_SIZE, false)
            }
            CameraMode::Cabin => {
                let pose = ship::cabin(planet_spin_a(settings), self.disk_time);
                let view = ship::view(pose, self.cabin[2], self.visual_time, false);
                return Some(ShipView { turn: 0.0, inside: true, lean: self.leaned().1.map(|x| x as f32), ..view });
            }
            CameraMode::Flyby => {
                let elapsed = now_ms - self.flyby_t0_ms?;
                // The first turn of the film starts where the camera was.
                let phase = (elapsed.max(0.0) / 1000.0) % FLYBY_PERIOD;
                (ship::in_flyby(phase, self.yaw, self.pitch, self.dist)?, SHIP_SIZE, false)
            }
            // The camera is the pilot.
            CameraMode::Planet if self.aboard => {
                let axis = |i: usize, sign: f32| [0, 1, 2].map(|j| f64::from(sign * frame.cam_rot[3 * i + j]));
                let pose = [frame.cam_pos.map(f64::from), axis(2, -1.0), axis(1, 1.0)];
                let view = ship::view(pose, ship::CABIN_VIEW[2], self.visual_time, true);
                return Some(ShipView { turn: 0.0, inside: true, ..view });
            }
            CameraMode::Planet => {
                let c = planet_center(settings, self.disk_time);
                let to_hole = norm3([-c[0], -c[1], -c[2]]);
                let up = planet_normal(settings).map(|x| -x);
                let side = norm3(cross3(up, to_hole));
                let frame = [to_hole, side, up];
                let view = self.ship_sea?;
                let way = match settings.world {
                    World::Ocean => None,
                    World::Ice if view[0] == ICE_CLIFFS[0] => Some(ICE_SHIP_CANYON),
                    World::Ice => Some(ICE_SHIP),
                    World::Sand => Some(SAND_SHIP),
                };
                (ship::over_sea(c, frame, view, self.disk_time, way.map(|way| (settings.world, way))), ship::sea_size(), true)
            }
            _ => return None,
        };
        Some(ship::view(pose, size, self.visual_time, ocean))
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
            "feu et couronne"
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

    /// Lets the camera in use coast after a drag. Paused, it stops at once:
    /// nothing would slow it down and the picture would never converge.
    fn step_inertia(&mut self, settings: &Settings) {
        if self.dragging {
            return;
        }
        let (yaw, pitch, vyaw, vpitch, limit) = match settings.cam {
            CameraMode::Planet => (
                &mut self.planet_yaw,
                &mut self.planet_pitch,
                &mut self.planet_vyaw,
                &mut self.planet_vpitch,
                1.35,
            ),
            CameraMode::Wormhole => (
                &mut self.worm_yaw,
                &mut self.worm_pitch,
                &mut self.worm_vyaw,
                &mut self.worm_vpitch,
                1.2,
            ),
            CameraMode::Sun => (
                &mut self.sun_yaw,
                &mut self.sun_pitch,
                &mut self.sun_vyaw,
                &mut self.sun_vpitch,
                1.35,
            ),
            CameraMode::Ship if self.aboard => {
                let ([yaw, pitch, _], [vyaw, vpitch]) = (&mut self.cabin, &mut self.cabin_v);
                (yaw, pitch, vyaw, vpitch, CABIN_PITCH_MAX)
            }
            CameraMode::Ship => (
                &mut self.ship_yaw,
                &mut self.ship_pitch,
                &mut self.ship_vyaw,
                &mut self.ship_vpitch,
                1.35,
            ),
            CameraMode::Cabin => {
                let ([yaw, pitch, _], [vyaw, vpitch]) = (&mut self.cabin, &mut self.cabin_v);
                (yaw, pitch, vyaw, vpitch, CABIN_PITCH_MAX)
            }
            _ => (&mut self.yaw, &mut self.pitch, &mut self.vyaw, &mut self.vpitch, 1.35),
        };
        if settings.paused || (vyaw.abs() < 2e-4 && vpitch.abs() < 2e-4) {
            *vyaw = 0.0;
            *vpitch = 0.0;
        }
        *yaw += *vyaw;
        *pitch = (*pitch + *vpitch).clamp(-limit, limit);
        *vyaw *= 0.85;
        *vpitch *= 0.85;
    }

    fn advance_camera(&mut self, settings: &Settings, now_ms: f64, dt: f64) -> CameraFrame {
        self.film_light = 1.0;
        match settings.cam {
            CameraMode::Wormhole => {
                self.step_inertia(settings);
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
                self.step_inertia(settings);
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
            CameraMode::Nebula => {
                let cam_moved = self.nebula.step(now_ms, dt, &self.free_keys, self.dragging, settings.paused);
                let (cam_pos, cam_rot) = self.nebula.frame();
                CameraFrame { cam_pos, cam_rot, beta: [0.0; 3], cam_moved, worm: 0 }
            }
            CameraMode::Ship if self.aboard => {
                self.step_inertia(settings);
                let pose = ship::over_gas(planet_spin_a(settings), self.disk_time);
                self.ship_pos = pose[0];
                let ([yaw, pitch], _) = self.leaned();
                let [ahead, above] = ship::head(pose, yaw, pitch);
                let right = cross3(ahead, above);
                let mut rot = [0.0; 9];
                for j in 0..3 {
                    (rot[j], rot[3 + j], rot[6 + j]) = (right[j] as f32, above[j] as f32, -ahead[j] as f32);
                }
                CameraFrame {
                    cam_pos: pose[0].map(|x| x as f32),
                    cam_rot: rot,
                    beta: [0.0; 3],
                    cam_moved: !settings.paused && settings.speed > 0.0,
                    worm: 0,
                }
            }
            CameraMode::Ship => {
                self.step_inertia(settings);
                let pose = ship::over_gas(planet_spin_a(settings), self.disk_time);
                let [pos, at] = ship::chase(pose, self.ship_yaw, self.ship_pitch, self.ship_dist);
                self.ship_pos = pos;
                let to: [f64; 3] = std::array::from_fn(|j| at[j] - pos[j]);
                // It flies a little low in the frame, the hole's light above.
                let lift = 0.10 * self.ship_dist;
                CameraFrame {
                    cam_pos: pos.map(|x| x as f32),
                    cam_rot: look_matrix_toward(norm3([to[0], to[1] + lift, to[2]])),
                    beta: [0.0; 3],
                    cam_moved: !settings.paused && settings.speed > 0.0,
                    worm: 0,
                }
            }
            CameraMode::Cabin => {
                self.step_inertia(settings);
                let pose = ship::cabin(planet_spin_a(settings), self.disk_time);
                self.cabin_pos = pose[0];
                let ([yaw, pitch], _) = self.leaned();
                let [ahead, above] = ship::head(pose, yaw, pitch);
                let right = cross3(ahead, above);
                let mut rot = [0.0; 9];
                for j in 0..3 {
                    (rot[j], rot[3 + j], rot[6 + j]) = (right[j] as f32, above[j] as f32, -ahead[j] as f32);
                }
                CameraFrame {
                    cam_pos: pose[0].map(|x| x as f32),
                    cam_rot: rot,
                    beta: [0.0; 3],
                    cam_moved: !settings.paused && settings.speed > 0.0,
                    worm: 0,
                }
            }
            CameraMode::Planet => {
                self.step_inertia(settings);
                let world = settings.world;
                if world == World::Ocean {
                    self.step_sea(dt);
                }
                let over = sea::place(self.planet_yaw, self.planet_pitch);
                let dist = 1.0
                    + if world != World::Ocean {
                        let goal = world.fly(over, self.planet_dist - 1.0);
                        let high = self.land_high.map_or(goal, |h| {
                            let next = goal + (h - goal) * (-3.5 * dt).exp();
                            if (next - goal).abs() < 2e-6 { goal } else { next.max(world.floor(over, 0.0)) }
                        });
                        self.land_high = Some(high);
                        high
                    } else {
                        (self.planet_dist - 1.0).max(sea::floor(over, self.disk_time))
                    };
                let (pos, fwd, up) = planet_pose(
                    settings,
                    self.disk_time,
                    self.planet_yaw,
                    self.planet_pitch,
                    dist,
                );
                self.planet_pos = pos;
                let [fwd, up] = if self.aboard { ship::sway(fwd, up, self.disk_time) } else { [fwd, up] };
                CameraFrame {
                    cam_pos: [pos[0] as f32, pos[1] as f32, pos[2] as f32],
                    cam_rot: look_matrix_up(fwd, up),
                    beta: planet_beta(settings, pos),
                    cam_moved: !settings.paused,
                    worm: 0,
                }
            }
            CameraMode::Geodesic => {
                self.geo.follow(settings.metric, settings.spin as f64);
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
                self.step_inertia(settings);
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
                // The thin sheet of the disk is not to be stood in; the gas
                // of Cinema is.
                if settings.metric == Metric::Kerr && settings.style != ImageStyle::Cinema {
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
            CameraMode::Fall => {
                let t0 = *self.flyby_t0_ms.get_or_insert(now_ms);
                let start = [self.flyby_yaw0, self.flyby_pitch0, self.flyby_dist0];
                let frame = fall::film(start, (now_ms - t0) / 1000.0, settings.metric, settings.spin as f64);
                [self.yaw, self.pitch, self.dist] = frame.orbit;
                self.film_light = frame.light;
                CameraFrame {
                    cam_pos: frame.pos.map(|x| x as f32),
                    cam_rot: frame.rot,
                    beta: frame.beta,
                    cam_moved: !settings.paused,
                    worm: 0,
                }
            }
            CameraMode::Orbit => {
                self.step_inertia(settings);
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
        if settings.nebula_visible() {
            return (settings.expo as f64 * nebula::EXPO) as f32;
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
        (settings.expo as f64 * factor * self.film_light) as f32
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
    body_center(settings, t, PLANET_PHASE)
}

/// The camera seen from the planet, on its axes (x towards the hole, y along the
/// normal of its orbit), in its radii; then where it, or the probe, is on its orbit.
/// In double precision: rounded far from the hole, the ground shook under the camera.
pub fn planet_eye(settings: &Settings, pos: [f64; 3], t: f64) -> [f32; 4] {
    let planet = settings.planet_visible();
    let phase = if planet { PLANET_PHASE } else { 0.0 };
    let angle = (planet_omega(settings.probe_r as f64, planet_spin_a(settings)) * t + phase) % std::f64::consts::TAU;
    if !planet {
        return [0.0, 0.0, 0.0, angle as f32];
    }
    let c = planet_center(settings, t);
    let r = (c[0] * c[0] + c[1] * c[1] + c[2] * c[2]).sqrt();
    let (hole, up) = (c.map(|x| -x / r), planet_normal(settings).map(|x| -x));
    let from: [f64; 3] = std::array::from_fn(|i| (pos[i] - c[i]) / PLANET_RADIUS as f64);
    let along = |axis: [f64; 3]| (from[0] * axis[0] + from[1] * axis[1] + from[2] * axis[2]) as f32;
    [along(hole), along(up), along(cross3(up, hole)), angle as f32]
}

/// Centre of the orbiting body (probeCenter in scene.wgsl).
fn body_center(settings: &Settings, t: f64, phase: f64) -> [f64; 3] {
    let r = settings.probe_r as f64;
    let a = planet_spin_a(settings);
    let i = planet_inclination(settings);
    let ph = planet_omega(r, a) * t + phase;
    let rho = (r * r + a * a).sqrt();
    [
        rho * ph.cos(),
        rho * i.sin() * ph.sin(),
        rho * i.cos() * ph.sin(),
    ]
}

pub(crate) fn norm3(v: [f64; 3]) -> [f64; 3] {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1e-12);
    [v[0] / l, v[1] / l, v[2] / l]
}

pub(crate) fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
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
) -> ([f64; 3], [f64; 3], [f64; 3]) {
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
    // Far from a planet close to the hole, stay out of the horizon.
    let far = (pos[0] * pos[0] + pos[1] * pos[1] + pos[2] * pos[2]).sqrt();
    let keep = PLANET_HOLE_MIN / far.max(1e-6);
    let pos = if keep > 1.0 { pos.map(|x| x * keep) } else { pos };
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
    // Low down, stand upright and look at the horizon under the hole.
    let k = ((dist - PLANET_LOW0) / (PLANET_LOW1 - PLANET_LOW0)).clamp(0.0, 1.0);
    let low = 1.0 - k * k * (3.0 - 2.0 * k);
    if low <= 0.0 {
        return (pos, fwd, [0.0, 1.0, 0.0]);
    }
    let zenith: [f64; 3] = std::array::from_fn(|j| -to_p[j]);
    let rise = zenith[0] * to_h[0] + zenith[1] * to_h[1] + zenith[2] * to_h[2];
    let nz = n[0] * zenith[0] + n[1] * zenith[1] + n[2] * zenith[2];
    // With the hole overhead or underfoot, the orbit normal gives a bearing.
    let level = norm3(std::array::from_fn(|j| {
        to_h[j] - rise * zenith[j] + 0.12 * (n[j] - nz * zenith[j])
    }));
    let dip = (1.0 / dist).min(1.0).acos();
    let (sr, cr) = rise
        .clamp(-1.0, 1.0)
        .asin()
        .clamp(-dip - 0.06, PLANET_RISE - dip)
        .sin_cos();
    let ahead: [f64; 3] = std::array::from_fn(|j| level[j] * cr + zenith[j] * sr);
    (
        pos,
        norm3(std::array::from_fn(|j| fwd[j] * (1.0 - low) + ahead[j] * low)),
        norm3(std::array::from_fn(|j| {
            zenith[j] * low + if j == 1 { 1.0 - low } else { 0.0 }
        })),
    )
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

pub(crate) fn smootherstep(k: f64) -> f64 {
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
        + (elapsed / period_ms * std::f64::consts::TAU * FLYBY_TURNS
            + from.yaw
            + (to.yaw - from.yaw) * mix)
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

/// The same with the image upright along `up`.
fn look_matrix_up(f: [f64; 3], up: [f64; 3]) -> [f32; 9] {
    let side = cross3(f, up);
    if side[0].hypot(side[1]).hypot(side[2]) < 1e-4 {
        return look_matrix_toward(f);
    }
    let r = norm3(side);
    let u = cross3(r, f);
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

    /// The overexposed film is asked for, and stays around the hole in Cinema.
    #[test]
    fn a_still_camera_stays_where_it_is_over_the_planet() {
        let mut settings = Settings::interstellar();
        settings.cam = CameraMode::Planet;
        let mut first = None;
        for time in [0.0, 37.0, 3600.0, 36000.0, 36000.0 + 1.0 / 60.0] {
            let mut cam = CameraController::default();
            (cam.planet_yaw, cam.planet_pitch, cam.planet_dist) = (1.66, 0.10, 1.005);
            cam.disk_time = time;
            let state = cam.step(&settings, 0.0, 0.0, 64, 36, 120.0, 0.6);
            let [x, y, z, _] = state.eye;
            assert!(((x * x + y * y + z * z).sqrt() - 1.005).abs() < 1e-6, "{time}: {:?}", state.eye);
            // A pixel of the ground is some 1e-5 of the radius.
            let was = *first.get_or_insert([x, y, z]);
            assert!([x, y, z].iter().zip(was).all(|(a, b)| (a - b).abs() < 3e-7), "{time}: {:?} {was:?}", state.eye);
        }
    }

    #[test]
    fn overexposed_film_around_the_hole_only() {
        let burn = |set: &dyn Fn(&mut Settings)| {
            let mut settings = Settings::interstellar();
            settings.film_burn = true;
            set(&mut settings);
            CameraController::default().step(&settings, 0.0, 16.0, 320, 180, 120.0, 0.6).film_burn
        };
        assert!(burn(&|_| {}));
        assert!(burn(&|s| s.cam = CameraMode::Ship));
        assert!(!burn(&|s| s.film_burn = false));
        assert!(!burn(&|s| s.style = ImageStyle::Physics));
        assert!(!burn(&|s| s.cam = CameraMode::Planet));
        assert!(!burn(&|s| s.cam = CameraMode::Sun));
        assert!(!burn(&|s| s.apply_interstellar()), "the film's preset is the default image");
        // Settings saved before it existed.
        let mut old = serde_json::to_value(Settings::interstellar()).unwrap();
        old.as_object_mut().unwrap().remove("film_burn");
        assert!(!serde_json::from_value::<Settings>(old).unwrap().film_burn);
    }

    /// The volumetric light is off unless asked for, and only Cinema has it.
    #[test]
    fn volumetric_light_only_on_demand() {
        let glow = |set: &dyn Fn(&mut Settings)| {
            let mut settings = Settings::interstellar();
            set(&mut settings);
            CameraController::default().step(&settings, 0.0, 16.0, 320, 180, 120.0, 0.6).gas_glow
        };
        assert!(!glow(&|_| {}));
        assert!(glow(&|s| s.gas_glow = true));
        assert!(!glow(&|s| (s.gas_glow, s.style) = (true, ImageStyle::Physics)));
        assert!(!glow(&|s| { s.gas_glow = true; s.apply_interstellar(); }));
        let mut old = serde_json::to_value(Settings::interstellar()).unwrap();
        old.as_object_mut().unwrap().remove("gas_glow");
        assert!(!serde_json::from_value::<Settings>(old).unwrap().gas_glow);
    }

    /// NEB5: the pillars are in the sky of the hole when asked for, not in that of
    /// the other places, and the film scene is without them.
    #[test]
    fn pillars_only_on_demand() {
        let pillars = |set: &dyn Fn(&mut Settings)| {
            let mut settings = Settings::interstellar();
            set(&mut settings);
            CameraController::default().step(&settings, 0.0, 16.0, 320, 180, 120.0, 0.6).pillars
        };
        assert!(!pillars(&|_| {}));
        assert!(pillars(&|s| s.pillars = true));
        assert!(pillars(&|s| (s.pillars, s.planet, s.cam) = (true, true, CameraMode::Planet)));
        assert!(!pillars(&|s| (s.pillars, s.stars) = (true, false)));
        for cam in [CameraMode::Sun, CameraMode::Nebula, CameraMode::Wormhole] {
            assert!(!pillars(&|s| (s.pillars, s.worm, s.cam) = (true, cam == CameraMode::Wormhole, cam)));
        }
        assert!(!pillars(&|s| { s.pillars = true; s.apply_interstellar(); }));
        let mut old = serde_json::to_value(Settings::interstellar()).unwrap();
        old.as_object_mut().unwrap().remove("pillars");
        assert!(!serde_json::from_value::<Settings>(old).unwrap().pillars);
    }

    /// DET10: the lens streak shows around the hole in the Cinema look, and can be
    /// turned off.
    #[test]
    fn streak_only_around_the_hole() {
        let streak = |set: &dyn Fn(&mut Settings)| {
            let mut settings = Settings::interstellar();
            set(&mut settings);
            CameraController::default().step(&settings, 0.0, 16.0, 320, 180, 120.0, 0.6).ana
        };
        assert!(streak(&|_| {}));
        assert!(!streak(&|s| s.ana = false));
        assert!(!streak(&|s| s.style = ImageStyle::Physics));
        assert!(!streak(&|s| (s.planet, s.cam) = (true, CameraMode::Planet)));
        assert!(streak(&|s| s.cam = CameraMode::Ship) && !streak(&|s| s.cam = CameraMode::Cabin));
        for cam in [CameraMode::Sun, CameraMode::Nebula, CameraMode::Wormhole] {
            assert!(!streak(&|s| (s.worm, s.cam) = (cam == CameraMode::Wormhole, cam)));
        }
    }

    /// SOL6: a flare asked for at the Sun starts at the disc time, on a
    /// region facing the camera, and rides in the render state; the disc
    /// time holds still in pause and follows the speed.
    #[test]
    fn sun_flare_asked_for() {
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        cam.travel(&mut settings, Destination::find("sun").unwrap(), 0.0, false);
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
        cam.travel(&mut settings, Destination::find("sun").unwrap(), 0.0, false);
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
        cam.travel(&mut settings, Destination::find("sun").unwrap(), 0.0, false);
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

    /// The ring slides away without a jump, ends as a point, and holds still while
    /// paused; leaving the shot, or turning the head, leaves the cockpit as it was.
    #[test]
    fn the_shuttle_leaves_the_ring() {
        let undock = Shot::find("undock").unwrap();
        let (mut cam, mut settings) = (CameraController::default(), Settings::interstellar());
        cam.shoot(&mut settings, undock, 0.0, true);
        let len = |v: [f64; 3]| v.iter().map(|x| x * x).sum::<f64>().sqrt();
        // The ring in the axes of the eye, in its radii, and the way the eye looks.
        let seen = |state: &RenderState| {
            let (ship, ring) = (state.ship.unwrap(), state.ring_ship.unwrap());
            assert!(ship.inside && ring.left && !ring.inside);
            let d: [f64; 3] = std::array::from_fn(|j| (ring.pos[j] - ship.pos[j]) as f64 / SHIP_SIZE);
            let r = state.cam_rot.map(f64::from);
            std::array::from_fn::<_, 3, _>(|i| (0..3).map(|j| d[j] * r[3 * i + j]).sum::<f64>())
        };
        let mut last: Option<[f64; 3]> = None;
        let mut frames = 0;
        loop {
            let state = cam.step(&settings, 0.0, 1000.0 / 60.0, 1280, 720, 120.0, 0.6);
            if state.ring_ship.is_none() {
                break;
            }
            let at = seen(&state);
            if let Some(was) = last {
                let turned = len(std::array::from_fn(|i| at[i] / len(at) - was[i] / len(was)));
                assert!(turned < 0.012, "{frames}: the ring jumps by {turned}");
                assert!(len(at) < len(was) * 1.05 + 0.002, "{frames}: {was:?} {at:?}");
            }
            assert!(state.moving);
            last = Some(at);
            frames += 1;
        }
        assert_eq!(frames, (ship::UNDOCK_LENGTH * 60.0) as i32 - 1);
        // Less than a pixel and a half across the ring, and the head is back.
        assert!(len(last.unwrap()) > 600.0, "{last:?}");
        assert!(cam.undock().is_none() && cam.leaned() == ([0.0, 0.0], [0.0; 3]));
        // Still while paused; at once where the head is back under reduced motion.
        cam.shoot(&mut settings, undock, 0.0, false);
        settings.paused = true;
        let mut still = || cam.step(&settings, 1e6, 1000.0 / 60.0, 1280, 720, 120.0, 0.6).ring_ship;
        assert!(still().is_some() && still() == still());
        assert_eq!(cam.undock(), Some(ship::UNDOCK_STILL));
        for shot in ["cabin", "ship", "wide", "sea"] {
            cam.shoot(&mut settings, undock, 0.0, true);
            cam.shoot(&mut settings, Shot::find(shot).unwrap(), 0.0, true);
            assert!(cam.undock().is_none(), "{shot}");
        }
    }

    /// Every shot is reached from every other, at once and in a glide.
    #[test]
    fn next_shot_leaves_the_opening_view() {
        let mut settings = Settings::interstellar();
        let next = |settings: &Settings, last: Option<&str>| {
            Shot::after(settings, last.and_then(Shot::find)).id
        };
        assert_eq!(next(&settings, None), "gas");
        assert_eq!(next(&settings, Some("gas")), "edge");
        assert_eq!(next(&settings, Some("flyby")), "fall");
        assert_eq!(next(&settings, Some("fall")), "burst");
        assert_eq!(next(&settings, Some("ship")), "cabin");
        assert_eq!(next(&settings, Some("cabin")), "undock");
        assert_eq!(next(&settings, Some("undock")), "wide");
        settings.cam = CameraMode::Sun;
        assert_eq!(next(&settings, None), "flare");
        assert_eq!(next(&settings, Some("gas")), "flare");
        settings.cam = CameraMode::Nebula;
        assert_eq!(next(&settings, Some("nebula-cluster")), "nebula-face");
    }

    /// NEB6: infrared fades in without moving the camera, at once with reduced
    /// motion or when a page opens on it, and only at the nebula.
    #[test]
    fn infrared_fades_in_place() {
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        let toggle = Shot::find("nebula-infrared").unwrap();
        assert!(toggle.is_toggle() && SHOTS.iter().filter(|s| s.is_toggle()).count() == 1);
        cam.travel(&mut settings, Destination::find("nebula").unwrap(), 0.0, false);
        let mut now = 0.0;
        let mut step = |cam: &mut CameraController, settings: &Settings| {
            now += 50.0;
            cam.step(settings, now, 50.0, 320, 180, 120.0, 0.6)
        };
        let before = step(&mut cam, &settings);
        cam.shoot(&mut settings, toggle, 0.0, true);
        assert!(toggle.is_on(&settings) && before.infrared == 0.0);
        settings.paused = true; // a way of seeing, not the time of the scene
        let mut was = 0.0;
        for _ in 0..60 {
            let state = step(&mut cam, &settings);
            assert!(state.infrared >= was && state.infrared - was < 0.06);
            assert!(state.cam_pos == before.cam_pos && state.cam_rot == before.cam_rot && !state.moving);
            was = state.infrared;
        }
        assert_eq!(was, 1.0);
        cam.shoot(&mut settings, toggle, 0.0, false);
        assert_eq!(step(&mut cam, &settings).infrared, 0.0);
        settings.infrared = true;
        assert_eq!(step(&mut CameraController::default(), &settings).infrared, 1.0);
        settings.cam = CameraMode::Orbit;
        assert_eq!(step(&mut CameraController::default(), &settings).infrared, 0.0);
    }

    #[test]
    fn the_gas_needs_no_spin() {
        let mut settings = Settings::interstellar();
        settings.metric = Metric::Schwarzschild;
        assert!(settings.kerr_rays() && settings.hole_spin() == 0.0);
        assert!(CameraController::can_burst(&settings));
        assert_eq!(CameraController::orbit_min_dist(&settings), 2.55);
        let mut cam = CameraController::default();
        cam.shoot(&mut settings, Shot::find("edge").unwrap(), 0.0, false);
        let state = cam.step(&settings, 16.0, 16.0, 64, 36, 120.0, 0.6);
        assert!(state.gas_depth() == 1.0 && state.spin == 0.0 && !state.kerr);
        cam.set_mode(&mut settings, CameraMode::Fall, 16.0);
        assert!(settings.metric == Metric::Schwarzschild);
        // Physique has no gas there, and its tables stay outside.
        settings.style = ImageStyle::Physics;
        assert!(!settings.kerr_rays() && !CameraController::can_burst(&settings));
        assert_eq!(CameraController::orbit_min_dist(&settings), 4.0);
        cam.set_mode(&mut settings, CameraMode::Fall, 32.0);
        assert!(settings.metric == Metric::Kerr);
    }

    #[test]
    fn shots_are_reached() {
        let mut settings = Settings::interstellar();
        let mut cam = CameraController::default();
        let mut now = 1000.0;
        for glide in [false, true] {
            for a in &SHOTS {
                for b in &SHOTS {
                    cam.shoot(&mut settings, a, now, false);
                    let metric = if glide { Metric::Kerr } else { Metric::Schwarzschild };
                    settings.metric = metric;
                    cam.shoot(&mut settings, b, now, glide);
                    assert_eq!(Destination::current(&settings).id, b.place);
                    assert!(Shot::here(&settings).any(|s| s == b));
                    assert!(settings.metric == metric, "the shot keeps the hole");
                    let long = if b.id.ends_with("tour") { tour::LENGTH } else { 10.0 };
                    for _ in 0..if glide { (long / 0.016) as usize + 20 } else { 2 } {
                        now += 16.0;
                        let state = cam.step(&settings, now, 16.0, 64, 36, 120.0, 0.6);
                        assert!(state.cam_pos.iter().all(|x| x.is_finite()));
                    }
                    assert!(cam.glide.is_none(), "{} to {}", a.id, b.id);
                }
            }
        }
        cam.shoot(&mut settings, Shot::find("edge").unwrap(), now, false);
        assert_eq!(cam.dist, 4.6);
    }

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
            assert_eq!(settings.planet_visible(), to.cam == CameraMode::Planet);
            assert!(!settings.worm_visible());
            assert_eq!(settings.sun_visible(), to.id == "sun");
            assert_eq!(settings.nebula_visible(), to.id == "nebula");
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
            assert!(!cam.moving());
            if to.cam == CameraMode::Planet {
                assert_eq!(cam.planet_dist, PLANET_DIST);
            }
            if to.id == "sun" {
                assert_eq!(cam.sun_dist, SUN_DIST);
                assert!(last.sun && !last.probe && !last.use_cache && !last.compare);
            } else {
                assert!(!last.sun);
            }
            if to.id == "nebula" {
                assert_eq!(cam.nebula.view, nebula::HOME);
                assert!(last.nebula && !last.lensing && !last.probe && !last.use_cache && !last.compare);
            } else {
                assert!(!last.nebula);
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

    /// The flyby stays continuous across its loop seam, skims the gas at its
    /// closest and off-centers the shadow there.
    #[test]
    fn flyby_is_continuous_and_off_centers_close() {
        let (y0, p0, d0) = (INTERSTELLAR_YAW, INTERSTELLAR_PITCH, INTERSTELLAR_DIST);
        let (_, p_close, d_close, ax_close, ay_close) = flyby_sample(y0, p0, d0, 18_500.0, 2.55);
        assert!((6.0..6.4).contains(&d_close));
        // A few scale heights above the disk, not in it.
        let height = d_close * p_close.sin();
        assert!((0.4..0.8).contains(&height), "{height}");
        assert!(ax_close > 1.5);
        let f_close = flyby_pose(0.0, p_close, d_close, ax_close, ay_close, true);
        assert!((det(f_close.cam_rot) - 1.0).abs() < 1e-5);
        let ms = FLYBY_PERIOD * 1000.0;
        let a = flyby_sample(y0, p0, d0, ms - 1.0, 2.55);
        let b = flyby_sample(y0, p0, d0, ms + 1.0, 2.55);
        assert!((a.0 - b.0).abs() < 1e-3);
        assert!((a.1 - b.1).abs() < 1e-3);
        assert!((a.2 - b.2).abs() < 5e-2);
        assert!((a.3 - b.3).abs() < 1e-2);
    }

    /// Small deterministic generator for the property tests below.
    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> f64 {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (self.0 >> 33) as f64 / (1u64 << 31) as f64
        }
        fn range(&mut self, a: f64, b: f64) -> f64 {
            a + (b - a) * self.next()
        }
        fn pick(&mut self, n: usize) -> usize {
            ((self.next() * n as f64) as usize).min(n - 1)
        }
    }

    const MODES: [CameraMode; 11] = [
        CameraMode::Orbit,
        CameraMode::Free,
        CameraMode::Geodesic,
        CameraMode::Cinematic,
        CameraMode::Flyby,
        CameraMode::Fall,
        CameraMode::Planet,
        CameraMode::Wormhole,
        CameraMode::Sun,
        CameraMode::Nebula,
        CameraMode::Ship,
    ];

    fn random_input(rng: &mut Rng, cam: &mut CameraController, s: &mut Settings, now: f64) -> String {
        match rng.pick(14) {
            0 | 1 => {
                let mode = MODES[rng.pick(MODES.len())];
                cam.set_mode(s, mode, now);
                format!("mode {mode:?}")
            }
            2 | 3 => {
                cam.dragging = true;
                let (dx, dy) = (rng.range(-300.0, 300.0), rng.range(-300.0, 300.0));
                cam.on_drag(s, dx, dy, now);
                cam.dragging = false;
                format!("drag {dx:.0} {dy:.0}")
            }
            4 | 5 => {
                let d = rng.range(-900.0, 900.0);
                cam.on_zoom(s, d, now);
                format!("wheel {d:.0}")
            }
            6 => {
                s.metric = if s.metric == Metric::Kerr { Metric::Schwarzschild } else { Metric::Kerr };
                format!("{:?}", s.metric)
            }
            7 => {
                s.spin = rng.range(0.0, 0.998) as f32;
                format!("spin {:.3}", s.spin)
            }
            8 => {
                s.probe_r = rng.range(4.0, 30.0) as f32;
                format!("probe_r {:.1}", s.probe_r)
            }
            9 => {
                s.paused = !s.paused;
                format!("paused {}", s.paused)
            }
            10 => {
                let to = &DESTINATIONS[rng.pick(DESTINATIONS.len())];
                let glide = rng.next() < 0.5;
                cam.travel(s, to, now, glide);
                format!("travel {}", to.id)
            }
            11 => {
                let shot = &SHOTS[rng.pick(SHOTS.len())];
                let glide = rng.next() < 0.5;
                cam.shoot(s, shot, now, glide);
                format!("shot {}", shot.id)
            }
            12 => {
                s.probe = !s.probe;
                s.planet = !s.probe && rng.next() < 0.5;
                format!("probe {} planet {}", s.probe, s.planet)
            }
            _ => {
                cam.free_keys.forward = rng.next() < 0.5;
                cam.free_keys.down = rng.next() < 0.3;
                cam.free_keys.fast = rng.next() < 0.5;
                cam.geo.playing = rng.next() < 0.7;
                "keys".into()
            }
        }
    }

    /// Whatever the inputs, the camera is somewhere light can reach it from:
    /// a finite position out of the horizon and of the orbiting body, an
    /// upright rotation, a speed under that of light.
    #[test]
    fn any_input_keeps_the_camera_valid() {
        for seed in 0..300 {
            let mut rng = Rng(seed * 7919 + 1);
            let mut cam = CameraController::default();
            let mut s = Settings::interstellar();
            let mut now = 0.0;
            let mut log = Vec::new();
            for _ in 0..60 {
                log.push(random_input(&mut rng, &mut cam, &mut s, now));
                for _ in 0..rng.pick(12) + 1 {
                    now += rng.range(1.0, 60.0);
                    let state = cam.step(&s, now, 16.0, 64, 36, 120.0, 0.6);
                    let p = state.cam_pos.map(|x| x as f64);
                    let r = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt();
                    let at = || format!("seed {seed} at {p:?} in {:?} after {log:?}", s.cam);
                    assert!(r.is_finite(), "{}", at());
                    assert!((det(state.cam_rot) - 1.0).abs() < 1e-4, "{}", at());
                    let b = state.beta.iter().map(|x| x * x).sum::<f32>().sqrt();
                    assert!(b < 1.0, "beta {b} {}", at());
                    if state.sun || state.nebula || state.worm != 0 {
                        continue;
                    }
                    let kerr = s.metric == Metric::Kerr;
                    let (a, rh) = if kerr {
                        (s.spin as f64 * 0.5, kerr_horizon_r(s.spin as f64))
                    } else {
                        (0.0, 1.0)
                    };
                    assert!(crate::physics::kerr_blr(p, a) > rh, "horizon {}", at());
                    let tel = cam.telemetry(&s);
                    assert!(tel.dtau_dt > 0.0 && tel.dtau_dt <= 1.0, "{} {}", tel.dtau_dt, at());
                    if state.planet {
                        let c = planet_center(&s, cam.disk_time);
                        let d: f64 = (0..3).map(|j| (p[j] - c[j]).powi(2)).sum::<f64>().sqrt();
                        // Over the water, or clear of any wave.
                        let low = if s.cam == CameraMode::Planet {
                            s.world.floor(sea::place(cam.planet_yaw, cam.planet_pitch), cam.disk_time) - 5e-5
                        } else {
                            [0.009, 0.026, 0.010][s.world as usize]
                        };
                        assert!(d > PLANET_RADIUS as f64 * (1.0 + low), "in the planet {}", at());
                    }
                }
            }
        }
    }

    /// The sea view runs before its wave, then the wave catches it: the camera
    /// and the ship pass over the crest, without a jump, at any speed of time.
    #[test]
    fn the_wave_catches_the_sea_view() {
        let height = |p: [f32; 3], c: [f64; 3]| {
            let d: f64 = (0..3).map(|j| (p[j] as f64 - c[j]).powi(2)).sum::<f64>().sqrt();
            d / PLANET_RADIUS as f64 - 1.0
        };
        for (start, speed) in [(0.0, 1.0), (37.0, 1.0), (90.0, 3.0), (150.0, 0.5)] {
            let mut cam = CameraController::default();
            let mut s = Settings::interstellar();
            s.speed = speed;
            cam.disk_time = start;
            cam.shoot(&mut s, Shot::find("sea").unwrap(), 0.0, false);
            let (mut last, mut met, mut ridden) = (None::<(f64, f64)>, false, 0);
            for i in 0..(420.0 / speed) as usize * 60 {
                let state = cam.step(&s, i as f64 * 16.667, 16.667, 64, 36, 120.0, 0.6);
                let centre = planet_center(&s, cam.disk_time);
                let h = height(state.cam_pos, centre);
                let w = sea::swell(sea::place(cam.planet_yaw, cam.planet_pitch), cam.disk_time);
                let x = w.s / w.high.max(1e-5);
                if cam.sea_ride.is_some() {
                    ridden += 1;
                    assert!((2.9..5.2).contains(&x), "{start} {speed} {i}: {x}");
                } else if (-0.5..1.35).contains(&x) {
                    met = true;
                    assert!(h > 1.1 * w.high, "{start} {speed} {i}: {h} {w:?}");
                }
                let ship = height(state.ship.expect("the ship").pos, centre);
                assert!((0.0040..0.013).contains(&ship), "{start} {speed} {i}: {ship}");
                if let Some((h0, s0)) = last {
                    let jump = f64::max((h - h0).abs(), (ship - s0).abs());
                    assert!(jump < 2.5e-4, "{start} {speed} {i}: {jump}");
                }
                last = Some((h, ship));
            }
            assert!(met && ridden > 600, "{start} {speed}: {met} {ridden}");
        }
    }

    /// Down to the canyon, under the clouds, and back up; or among the dunes: the
    /// camera stays out of the land and never jumps, even through a plate; the ship
    /// flies ahead of it.
    #[test]
    fn the_land_is_flown_without_a_jump() {
        let trips = [
            (World::Ice, "ice", ["ice-cliffs", "ice-ground", "ice-arrival", "ice-ground", "ice-cliffs"]),
            (World::Sand, "sand", ["sand-rocks", "sand-dunes", "sand-arrival", "sand-dunes", "sand-rocks"]),
        ];
        for (world, place, shots) in trips {
            let mut cam = CameraController::default();
            let mut s = Settings::interstellar();
            cam.travel(&mut s, Destination::find(place).unwrap(), 0.0, false);
            assert_eq!(Destination::current(&s).id, place);
            let mut now = 0.0;
            for id in shots {
                cam.shoot(&mut s, Shot::find(id).unwrap(), now, true);
                let mut last = None::<f64>;
                for i in 0..60 * 14 {
                    now += 1000.0 / 60.0;
                    let state = cam.step(&s, now, 1000.0 / 60.0, 64, 36, 120.0, 0.6);
                    assert!(state.planet && state.world == world);
                    let c = planet_center(&s, cam.disk_time);
                    let over = |p: [f32; 3]| (0..3).map(|j| (p[j] as f64 - c[j]).powi(2)).sum::<f64>().sqrt() / PLANET_RADIUS as f64 - 1.0;
                    let high = over(state.cam_pos);
                    assert!(high > world.floor(sea::place(cam.planet_yaw, cam.planet_pitch), 0.0) - 5e-5, "{id} {i}: {high}");
                    if let Some(h) = last {
                        assert!((high - h).abs() < 1e-3 + 0.03 * h, "{id} {i}: {h} {high}");
                    }
                    last = Some(high);
                    let ship = over(state.ship.expect("the ship").pos);
                    assert!((0.0010..0.027).contains(&ship), "{id} {i}: {ship}");
                }
                if !Shot::find(id).unwrap().is_home() {
                    assert!((last.unwrap() - (cam.planet_dist - 1.0)).abs() < 1e-3, "{id}: {last:?}");
                }
            }
            // Back over the ocean, and the land is gone.
            cam.shoot(&mut s, Shot::find("sea").unwrap(), now, false);
            assert!(cam.step(&s, now, 16.0, 64, 36, 120.0, 0.6).world == World::Ocean && s.planet_visible());
        }
    }

    /// The cockpit over each planet: the camera sits in the ship, leans with it
    /// without a jump, and any other shot or trip leaves it.
    #[test]
    fn the_cockpit_flies_over_the_planets() {
        let dot3 = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        let axes = |r: [f32; 9]| [2, 1].map(|i| [0, 1, 2].map(|j| r[3 * i + j] as f64));
        for (id, place) in [("sea-cabin", "planet"), ("ice-cabin", "ice"), ("sand-cabin", "sand")] {
            let mut cam = CameraController::default();
            let mut s = Settings::interstellar();
            cam.shoot(&mut s, Shot::find(id).unwrap(), 0.0, false);
            assert_eq!(Destination::current(&s).id, place);
            let (mut last, mut lean) = (None::<[[f64; 3]; 2]>, 0.0f64);
            for i in 0..60 * 40 {
                let state = cam.step(&s, i as f64 * 16.667, 16.667, 64, 36, 120.0, 0.6);
                let ship = state.ship.expect("the ship");
                assert!(ship.inside && ship.ocean && ship.pos == state.cam_pos, "{id} {i}");
                let now = axes(state.cam_rot);
                for j in 0..3 {
                    assert!((ship.ahead[j] as f64 + now[0][j]).abs() < 1e-5 && (ship.above[j] as f64 - now[1][j]).abs() < 1e-5);
                }
                if let Some(was) = last {
                    let turn = (0..2).map(|k| dot3(was[k], now[k]).clamp(-1.0, 1.0).acos()).fold(0.0, f64::max);
                    assert!(turn < 2.5e-3, "{id} {i}: {turn}");
                }
                last = Some(now);
                let c = planet_center(&s, cam.disk_time);
                let up = norm3(std::array::from_fn(|j| state.cam_pos[j] as f64 - c[j]));
                let right = cross3(now[1], now[0]);
                lean = lean.max(dot3(right, up).abs());
            }
            assert!((0.02..0.07).contains(&lean), "{id}: {lean}");
            // Out of the seat, whichever way.
            for leave in 0..3 {
                cam.shoot(&mut s, Shot::find(id).unwrap(), 0.0, false);
                assert!(cam.aboard);
                match leave {
                    0 => cam.shoot(&mut s, Shot::find("sea").unwrap(), 0.0, false),
                    1 => cam.travel(&mut s, Destination::find("ice").unwrap(), 0.0, false),
                    _ => cam.set_mode(&mut s, CameraMode::Orbit, 0.0),
                }
                let state = cam.step(&s, 0.0, 16.0, 64, 36, 120.0, 0.6);
                assert!(!cam.aboard && !state.ship.is_some_and(|ship| ship.inside), "{id} {leave}");
            }
        }
    }

    /// Paused and left alone, every camera comes to rest and the picture
    /// converges, whatever was moving before in another mode.
    #[test]
    fn a_paused_camera_comes_to_rest() {
        for seed in 0..200 {
            let mut rng = Rng(seed * 104_729 + 3);
            let mut cam = CameraController::default();
            let mut s = Settings::interstellar();
            let mut now = 0.0;
            let mut log = Vec::new();
            for _ in 0..20 {
                log.push(random_input(&mut rng, &mut cam, &mut s, now));
                now += 16.0;
                cam.step(&s, now, 16.0, 64, 36, 120.0, 0.6);
            }
            cam.free_keys = FreeKeys::default();
            s.paused = true;
            let mut state = None;
            for _ in 0..900 {
                now += 16.0;
                state = Some(cam.step(&s, now, 16.0, 64, 36, 120.0, 0.6));
            }
            let state = state.unwrap();
            assert!(!state.moving && state.sample_count > 8, "seed {seed} {:?} {log:?}", s.cam);
        }
    }

    /// A hidden tab does not make a filmed move jump, paused or not.
    #[test]
    fn a_gap_does_not_move_the_film() {
        for mode in [CameraMode::Cinematic, CameraMode::Flyby, CameraMode::Fall] {
            for paused in [false, true] {
                let mut cam = CameraController::default();
                let mut s = Settings::interstellar();
                cam.set_mode(&mut s, mode, 0.0);
                let mut now = 0.0;
                for _ in 0..300 {
                    now += 16.0;
                    cam.step(&s, now, 16.0, 64, 36, 120.0, 0.6);
                }
                s.paused = paused;
                now += 16.0;
                let a = cam.step(&s, now, 16.0, 64, 36, 120.0, 0.6).cam_pos;
                now += 90_000.0;
                let b = cam.step(&s, now, 100.0, 64, 36, 120.0, 0.6).cam_pos;
                let jump = (0..3).map(|j| (a[j] - b[j]).powi(2)).sum::<f32>().sqrt();
                assert!(jump < if paused { 1e-3 } else { 1.2 }, "{mode:?} {paused} {jump}");
            }
        }
    }

    /// The plunge falls in, at any spin, after going around the hole.
    #[test]
    fn plunge_reaches_the_horizon() {
        for k in 0..12 {
            for metric in [Metric::Kerr, Metric::Schwarzschild] {
                let spin = 0.998 * k as f64 / 11.0;
                let mut geo = GeodesicState::default();
                geo.init_from_pos(pos_from_orbit(0.25, 0.14, 10.5), metric, spin);
                geo.plunge(metric, spin);
                let mut steps = 0;
                while !geo.captured && steps < 40_000 {
                    if metric == Metric::Kerr {
                        geo.step_kerr(0.05, spin);
                    } else {
                        geo.step_schwarzschild(0.05);
                    }
                    steps += 1;
                }
                assert!(geo.captured, "{metric:?} spin {spin}: r {}", geo.r);
                assert!(geo.phi.abs() > 3.0, "{metric:?} spin {spin}: {} rad", geo.phi);
            }
        }
    }
}
