use crate::{ice, sand, sea};
use serde::{Deserialize, Serialize};

pub const RENDER_VER: &str = "v2.1.0-rust";
pub const DEFAULT_MOTION_SCALE: f32 = 0.60;
pub const PLUNGE_RACE_SPIN: f32 = 0.975;
pub const BLOOM_RADII: [f32; 3] = [2.9, 3.5, 6.0];
/// The two reductions of the glare over the whole field.
pub const VEIL_RADII: [f32; 2] = [45.0, 120.0];
/// Tilt of the planet's orbit on the disk plane (degrees).
pub const PLANET_TILT: f32 = 12.0;

pub const HALTON: [[f32; 2]; 8] = [
    [0.5, 0.333],
    [0.25, 0.667],
    [0.75, 0.111],
    [0.125, 0.444],
    [0.625, 0.778],
    [0.375, 0.222],
    [0.875, 0.556],
    [0.0625, 0.889],
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Metric {
    Schwarzschild,
    Kerr,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ImageStyle {
    Cinema,
    Physics,
}

/// Which planet is on the orbit: one at a time, each in the others' place.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum World {
    #[default]
    Ocean,
    Ice,
    Sand,
}

impl World {
    /// Lowest altitude of a camera over q at that time of the disk, in planet radii.
    pub fn floor(self, q: [f64; 3], time: f64) -> f64 {
        match self {
            Self::Ocean => sea::floor(q, time),
            Self::Ice => ice::floor(q),
            Self::Sand => sand::floor(q),
        }
    }

    /// Altitude over q for one who asks for `want`, over a land that does not move.
    pub fn fly(self, q: [f64; 3], want: f64) -> f64 {
        match self {
            Self::Ocean => want,
            Self::Ice => ice::fly(q, want),
            Self::Sand => sand::fly(q, want),
        }
    }

    /// Clear of everything on it, wherever.
    pub fn clear(self) -> f64 {
        match self {
            // The giant waves, for the cameras they do not lift.
            Self::Ocean => 0.0112,
            Self::Ice => ice::CLEAR,
            Self::Sand => sand::CLEAR,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToneMap {
    #[default]
    Agx,
    Aces,
    Reinhard,
    FalseColor,
}

impl ToneMap {
    pub fn id(self) -> u8 {
        match self {
            Self::Agx => 0,
            Self::Aces => 1,
            Self::Reinhard => 2,
            Self::FalseColor => 3,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Agx => "AgX",
            Self::Aces => "ACES",
            Self::Reinhard => "Reinhard",
            Self::FalseColor => "EHT / Magma",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BlackHolePreset {
    Interstellar,
    LowPower,
    M87,
    SgrA,
    KerrExtreme,
    Plunge,
}

impl BlackHolePreset {
    pub fn label(self) -> &'static str {
        match self {
            Self::Interstellar => "Interstellar",
            Self::LowPower => "PC léger (Low)",
            Self::M87 => "M87* (EHT)",
            Self::SgrA => "Sgr A*",
            Self::KerrExtreme => "Kerr extrême",
            Self::Plunge => "Plongée",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        match name.to_ascii_lowercase().as_str() {
            "interstellar" | "gargantua" => Some(Self::Interstellar),
            "low" | "lowpower" | "low_power" | "eco" | "performance" => Some(Self::LowPower),
            "m87" | "m87*" => Some(Self::M87),
            "sgra" | "sgr_a" | "sgr-a" | "sgra*" => Some(Self::SgrA),
            "kerrextreme" | "kerr_extreme" | "kerr-extreme" | "extreme" => Some(Self::KerrExtreme),
            "plunge" | "plongee" => Some(Self::Plunge),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CameraMode {
    Orbit,
    Cinematic,
    /// 34-second flyby at constant FOV, down into the gas of the disk.
    Flyby,
    /// 40-second film: through the gas and into the hole (fall.rs).
    Fall,
    Free,
    Geodesic,
    /// Co-orbits the ocean planet (shares the probe orbit).
    Planet,
    /// Looks at the Ellis wormhole's throat and flies through it.
    Wormhole,
    /// Orbits the Sun, a scene of its own (docs/roadmap/SOLEIL.md).
    Sun,
    /// Among the Pillars of Creation, a scene of its own too (nebula.rs).
    Nebula,
    /// Follows the ship over the gas of the disk (ship.rs).
    Ship,
    /// Aboard it, in the cockpit (cabin.wgsl).
    Cabin,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QualityPreset {
    Auto,
    Low,
    Medium,
    High,
    Ultra,
    Extreme,
    Custom,
}

impl QualityPreset {
    pub fn params(self) -> Option<(f32, f32, f32)> {
        // (scale, steps, dpr_cap)
        match self {
            Self::Low => Some((0.45, 56.0, 1.0)),
            Self::Medium => Some((0.60, 100.0, 1.0)),
            Self::High => Some((0.85, 140.0, 1.25)),
            Self::Ultra => Some((1.00, 185.0, 1.5)),
            Self::Extreme => Some((1.00, 220.0, 2.0)),
            Self::Auto | Self::Custom => None,
        }
    }

    /// Scale and steps of a preset, for an output of that size. Low never traces
    /// more than LOW_PIXELS: a large screen would cost a small GPU as much more.
    pub fn trace(self, width: u32, height: u32) -> Option<(f32, f32)> {
        const LOW_PIXELS: f32 = 280_000.0;
        let (scale, steps, _) = self.params()?;
        let most = (LOW_PIXELS / (width as f32 * height as f32).max(1.0)).sqrt();
        Some((if self == Self::Low { scale.min(most) } else { scale }, steps))
    }

    pub fn motion_scale_cap(self) -> f32 {
        match self {
            Self::Low => 0.75,
            Self::Medium => 0.45,
            _ => DEFAULT_MOTION_SCALE,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Auto => "Auto",
            Self::Low => "Basse (PC léger)",
            Self::Medium => "Moyenne",
            Self::High => "Haute",
            Self::Ultra => "Ultra",
            Self::Extreme => "Extrême",
            Self::Custom => "Personnalisée",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    pub quality: QualityPreset,
    pub scale: f32,
    pub steps: f32,
    pub fov: f32,
    pub sky_res: u32,
    pub expo_auto: bool,
    pub paused: bool,
    pub expo: f32,
    pub sky: f32,
    pub speed: f32,
    pub bloom: f32,
    pub bloom_on: bool,
    pub stars: bool,
    /// The Pillars of Creation behind the hole: a fiction (NEB5).
    #[serde(default)]
    pub pillars: bool,
    /// The Pillars of Creation seen in infrared: their dust lets the light through (NEB6).
    #[serde(default)]
    pub infrared: bool,
    pub point_stars: u8, // 0 = baked texture, 1 = point stars, 2 = diffuse only
    pub ana: bool,
    pub ghost: bool,
    pub ca: bool,
    pub vig: bool,
    pub cam: CameraMode,
    pub lensing: bool,
    pub doppler: bool,
    pub metric: Metric,
    pub spin: f32,
    pub jets: bool,
    pub cinema_bars: bool,
    pub compare: bool,
    pub bundles: bool,
    pub style: ImageStyle,
    pub hdr_mode: u8,
    #[serde(default)]
    pub tonemap: ToneMap,
    pub ray_cache: bool,
    pub probe: bool,
    pub probe_r: f32,
    pub probe_inc: f32,
    /// A planet on the probe orbit; exclusive with the probe.
    #[serde(default)]
    pub planet: bool,
    #[serde(default)]
    pub world: World,
    /// Ellis wormhole whose far mouth rests near the hole; exclusive with
    /// the probe and the planet.
    #[serde(default)]
    pub worm: bool,
    /// The Sun's activity (SOL8): 0 near the minimum (two regions), 1
    /// between (six), 2 at the maximum (ten, with more pores).
    #[serde(default = "sun_activity_default")]
    pub sun_activity: u8,
    /// The Sun's coronal loops and its corona; Cinema draws both.
    #[serde(default = "yes")]
    pub sun_loops: bool,
    #[serde(default = "yes")]
    pub sun_corona: bool,
    /// Around the hole in Cinema, the image as an overexposed film takes it.
    #[serde(default)]
    pub film_burn: bool,
    /// Among the gas in Cinema, clouds that burn from inside and light each other.
    #[serde(default)]
    pub gas_glow: bool,
    /// The sounds of the ship, and how loud (0 to 1).
    #[serde(default)]
    pub sound: bool,
    #[serde(default = "sound_volume_default")]
    pub sound_volume: f32,
    /// With the sound on: an organ plays over the scene.
    #[serde(default)]
    pub organ: bool,
}

fn sound_volume_default() -> f32 {
    0.6
}

fn sun_activity_default() -> u8 {
    1
}

fn yes() -> bool {
    true
}

impl Default for Settings {
    /// Matches V2's first-launch Interstellar preset.
    fn default() -> Self {
        Self::interstellar()
    }
}

impl Settings {
    pub fn interstellar() -> Self {
        Self {
            quality: QualityPreset::Auto,
            scale: 0.70,
            steps: 130.0,
            fov: 46.0,
            sky_res: 2048,
            expo_auto: true,
            paused: false,
            expo: 0.0625, // -4 EV
            sky: 1.25,
            speed: 1.0,
            bloom: 0.28,
            bloom_on: true,
            stars: true,
            pillars: false,
            infrared: false,
            point_stars: 1,
            ana: true,
            ghost: false,
            ca: false,
            vig: true,
            cam: CameraMode::Orbit,
            lensing: true,
            doppler: false,
            metric: Metric::Kerr,
            spin: 0.6,
            jets: false,
            cinema_bars: false,
            compare: false,
            bundles: false,
            style: ImageStyle::Cinema,
            hdr_mode: 0,
            tonemap: ToneMap::Agx,
            ray_cache: true,
            probe: false,
            probe_r: 12.0,
            probe_inc: 0.0,
            planet: false,
            world: World::Ocean,
            worm: false,
            sun_activity: 1,
            sun_loops: true,
            sun_corona: true,
            film_burn: false,
            gas_glow: false,
            sound: false,
            sound_volume: 0.6,
            organ: false,
        }
    }

    pub fn apply_interstellar(&mut self) {
        self.apply_preset(BlackHolePreset::Interstellar);
    }

    pub fn apply_preset(&mut self, preset: BlackHolePreset) {
        self.compare = false;
        self.lensing = true;
        self.stars = true;
        self.paused = false;
        self.planet = false;
        self.worm = false;
        self.film_burn = false;
        self.gas_glow = false;
        self.pillars = false;
        match preset {
            BlackHolePreset::Interstellar => {
                self.metric = Metric::Kerr;
                self.spin = 0.6;
                self.style = ImageStyle::Cinema;
                self.tonemap = ToneMap::Agx;
                self.doppler = false;
                self.expo = 0.0625;
                self.speed = 1.0;
                self.ana = true;
                self.ghost = false;
                self.ca = false;
                self.vig = true;
                self.jets = false;
                self.fov = 46.0;
                self.cam = CameraMode::Orbit;
            }
            BlackHolePreset::LowPower => {
                // The same view, without what costs more than it shows. The spin
                // and the bloom cost next to nothing.
                self.quality = QualityPreset::Low;
                self.ray_cache = true;
                self.gas_glow = false;
                self.ana = false;
                self.ghost = false;
                self.ca = false;
                self.jets = false;
                self.bundles = false;
                self.compare = false;
            }
            BlackHolePreset::M87 => {
                self.metric = Metric::Kerr;
                self.spin = 0.90;
                self.style = ImageStyle::Physics;
                self.tonemap = ToneMap::FalseColor;
                self.doppler = true;
                self.expo = 0.125;
                self.speed = 0.6;
                self.ana = false;
                self.ghost = false;
                self.ca = false;
                self.vig = true;
                self.jets = true;
                self.fov = 42.0;
                self.cam = CameraMode::Orbit;
            }
            BlackHolePreset::SgrA => {
                self.metric = Metric::Kerr;
                self.spin = 0.70;
                self.style = ImageStyle::Cinema;
                self.tonemap = ToneMap::Agx;
                self.doppler = true;
                self.expo = 0.075;
                self.speed = 1.75;
                self.ana = false;
                self.ghost = false;
                self.ca = false;
                self.vig = true;
                self.jets = false;
                self.fov = 48.0;
                self.cam = CameraMode::Orbit;
            }
            BlackHolePreset::KerrExtreme => {
                self.metric = Metric::Kerr;
                self.spin = 0.998;
                self.style = ImageStyle::Physics;
                self.tonemap = ToneMap::Aces;
                self.doppler = true;
                self.expo = 0.09;
                self.speed = 1.25;
                self.ana = false;
                self.ghost = false;
                self.ca = false;
                self.vig = true;
                self.jets = false;
                self.fov = 50.0;
                self.cam = CameraMode::Orbit;
            }
            BlackHolePreset::Plunge => {
                self.metric = Metric::Kerr;
                self.spin = 0.85;
                self.style = ImageStyle::Cinema;
                self.tonemap = ToneMap::Agx;
                self.doppler = true;
                self.expo = 0.0625;
                self.speed = 1.0;
                self.ana = false;
                self.ghost = false;
                self.ca = false;
                self.vig = true;
                self.jets = false;
                self.fov = 56.0;
                self.cam = CameraMode::Geodesic;
            }
        }
    }

    pub fn kerr_visual(&self) -> bool {
        self.metric == Metric::Kerr || self.compare
    }

    /// Whether Kerr's tracer draws the hole. In Cinema it always does, for it
    /// has the gas: a hole that does not turn is Kerr's of zero spin.
    pub fn kerr_rays(&self) -> bool {
        self.kerr_visual() || self.style == ImageStyle::Cinema
    }

    /// Spin of the hole; in comparison, of the one on the right.
    pub fn hole_spin(&self) -> f32 {
        if self.kerr_visual() { self.spin } else { 0.0 }
    }

    pub fn expo_ev(&self) -> f32 {
        self.expo.max(1.0 / 256.0).log2()
    }

    pub fn set_expo_ev(&mut self, ev: f32) {
        self.expo = 2.0_f32.powf(ev.clamp(-8.0, 1.0));
    }

    pub fn clamp_all(&mut self) {
        self.scale = self.scale.clamp(0.25, 1.0);
        self.steps = self.steps.clamp(48.0, 220.0);
        self.fov = self.fov.clamp(35.0, 80.0);
        self.expo = self.expo.clamp(1.0 / 256.0, 2.0);
        self.sky = self.sky.clamp(0.4, 3.5);
        self.speed = self.speed.clamp(0.0, 3.0);
        self.sound_volume = self.sound_volume.clamp(0.0, 1.0);
        self.bloom = self.bloom.clamp(0.0, 2.0);
        self.spin = self.spin.clamp(0.0, 0.998);
        self.probe_r = self.probe_r.clamp(4.0, 30.0);
        self.probe_inc = self.probe_inc.clamp(0.0, 89.0);
        self.sun_activity = self.sun_activity.min(2);
        // One body at a time: they share the probe uniform.
        if self.cam == CameraMode::Planet {
            self.worm = false;
        }
        if self.cam == CameraMode::Wormhole {
            self.planet = false;
        }
        if self.worm_visible() {
            self.probe = false;
            self.planet = false;
        }
        if self.planet || self.cam == CameraMode::Planet {
            self.probe = false;
        }
        // The Sun and the nebula have no hole, no orbiting body and no split screen.
        if self.apart() {
            self.probe = false;
            self.planet = false;
            self.worm = false;
            self.compare = false;
        }
    }

    /// The Sun replaces the hole's scene while the camera is there.
    pub fn sun_visible(&self) -> bool {
        self.cam == CameraMode::Sun
    }

    /// The Pillars of Creation replace it likewise.
    pub fn nebula_visible(&self) -> bool {
        self.cam == CameraMode::Nebula
    }

    /// A scene of its own is shown, without the hole.
    pub fn apart(&self) -> bool {
        self.sun_visible() || self.nebula_visible()
    }

    /// The wormhole shows when enabled or when the camera flies through it.
    pub fn worm_visible(&self) -> bool {
        self.worm || self.cam == CameraMode::Wormhole
    }

    /// The planet shows when enabled or when the camera rides it.
    pub fn planet_visible(&self) -> bool {
        self.planet || self.cam == CameraMode::Planet
    }

    /// Inclination (degrees) of the orbit shared by the probe and the planet:
    /// probeInclination in scene.wgsl. Kerr keeps the probe equatorial.
    pub fn orbit_inclination(&self) -> f32 {
        let set = if self.metric == Metric::Kerr { 0.0 } else { self.probe_inc };
        if self.planet_visible() { PLANET_TILT + set } else { set }
    }
}

pub fn bloom_filter_mix(height: u32, wide: bool) -> f32 {
    let h = height.max(1) as f32;
    if wide {
        1.0 / (1.0 + (260.0 / h).powi(3))
    } else {
        1.0 / (1.0 + (90.0 / h).powi(2))
    }
}

/// Weight of the previous image, not the current sample.
/// Animated emission gets a time-based 45 ms history; frozen scenes accumulate up to 256 samples.
pub fn history_weight(count: u32, dt: f32, speed: f32) -> f32 {
    if count <= 1 {
        return 0.0;
    }
    let progressive = 1.0 - 1.0 / (count.min(256) as f32);
    if speed > 0.0 {
        progressive.min((-dt * speed / 0.045).exp())
    } else {
        progressive
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::camera::CameraController;

    /// Low keeps to its size on a large screen, and the light mode to the view.
    #[test]
    fn light_mode_costs_less_and_keeps_the_view() {
        assert_eq!(QualityPreset::Low.trace(1280, 720), Some((0.45, 56.0)));
        for (w, h) in [(1920, 1080), (3840, 2160), (1170, 2532)] {
            let (scale, _) = QualityPreset::Low.trace(w, h).unwrap();
            assert!((scale * scale * (w * h) as f32 - 280_000.0).abs() < 1.0, "{w}x{h}: {scale}");
        }
        assert_eq!(QualityPreset::High.trace(3840, 2160), Some((0.85, 140.0)));
        assert_eq!(QualityPreset::Auto.trace(1280, 720), None);

        let (mut cam, mut settings) = (CameraController::default(), Settings::interstellar());
        cam.shoot(&mut settings, crate::Shot::find("sea").unwrap(), 0.0, false);
        (settings.gas_glow, settings.ghost) = (true, true);
        let was = (settings.cam, settings.metric, settings.spin, settings.bloom_on, cam.planet_yaw, cam.planet_dist);
        cam.apply_preset(BlackHolePreset::LowPower, &mut settings, 0.0);
        assert_eq!(was, (settings.cam, settings.metric, settings.spin, settings.bloom_on, cam.planet_yaw, cam.planet_dist));
        assert!(settings.quality == QualityPreset::Low && !settings.gas_glow && !settings.ghost);
        // The effort asked for stays the same at rest, whatever the metric.
        for metric in [Metric::Kerr, Metric::Schwarzschild] {
            settings.metric = metric;
            for _ in 0..12 {
                let state = cam.step(&settings, 1e6, 16.0, 576, 324, 56.0, 0.75);
                assert!(state.steps <= 82.0, "{metric:?}: {}", state.steps);
            }
        }
    }
}
