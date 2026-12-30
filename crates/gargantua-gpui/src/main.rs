mod navigator;
mod sound;
mod ui;
mod viewport;

use std::{cell::RefCell, rc::Rc};

use gargantua_core::{
    BlackHolePreset, CameraController, CameraMode, DESTINATIONS, Destination, KEY_TURN, Metric, NO_BURST, QualityPilot,
    Settings, Shot,
};
use gpui_kit::{component::Theme, *};

use crate::{navigator::Navigator, sound::Sound, viewport::GpuViewport};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OptionsTab {
    Essential,
    Advanced,
}

pub struct GargantuaApp {
    pub settings: Settings,
    pub camera: CameraController,
    pub pilot: QualityPilot,
    pub viewport: Rc<RefCell<GpuViewport>>,
    pub focus_handle: FocusHandle,
    pub menu_open: bool,
    pub navigator: Navigator,
    pub options_tab: OptionsTab,
    pub show_perf_hud: bool,
    pub show_sci_hud: bool,
    pub show_shortcuts: bool,
    pub toast_text: Option<String>,
    toast_until_ms: f64,
    sound: Sound,
    last_pointer: Option<Point<Pixels>>,
}

impl GargantuaApp {
    fn new(cx: &mut Context<Self>) -> Self {
        let settings = Settings::interstellar();
        let viewport = Rc::new(RefCell::new(GpuViewport::new(settings.sky_res)));
        Self {
            settings,
            camera: CameraController::default(),
            pilot: QualityPilot::new(false),
            viewport,
            focus_handle: cx.focus_handle(),
            menu_open: false,
            navigator: Navigator::new(),
            options_tab: OptionsTab::Essential,
            show_perf_hud: false,
            show_sci_hud: false,
            show_shortcuts: false,
            toast_text: None,
            toast_until_ms: 0.0,
            sound: Sound::default(),
            last_pointer: None,
        }
    }

    pub fn toast(&mut self, msg: impl Into<String>, cx: &mut Context<Self>) {
        self.toast_text = Some(msg.into());
        self.toast_until_ms = self.viewport.borrow().now_ms() + 1800.0;
        cx.notify();
    }

    pub fn apply_preset(&mut self, preset: BlackHolePreset, cx: &mut Context<Self>) {
        let now_ms = self.viewport.borrow().now_ms();
        self.camera.apply_preset(preset, &mut self.settings, now_ms);
        self.viewport.borrow_mut().reset_history();
        self.toast(format!("Preset {}", preset.label()), cx);
    }

    pub fn apply_interstellar(&mut self, cx: &mut Context<Self>) {
        self.apply_preset(BlackHolePreset::Interstellar, cx);
    }

    pub fn toggle_pause(&mut self, cx: &mut Context<Self>) {
        self.settings.paused = !self.settings.paused;
        if !self.settings.paused && self.settings.speed <= 0.0 {
            self.settings.speed = 1.0;
        }
        self.camera.reset_accum();
        self.toast(if self.settings.paused { "En pause" } else { "En direct" }, cx);
    }

    pub fn toggle_sound(&mut self, cx: &mut Context<Self>) {
        self.settings.sound = !self.settings.sound;
        self.toast(if self.settings.sound { "Son activé" } else { "Son coupé" }, cx);
    }

    pub fn capture_png(&mut self, cx: &mut Context<Self>) {
        let res = self.viewport.borrow_mut().save_screenshot_png();
        match res {
            Ok(path) => self.toast(format!("Capture enregistrée : {}", path.display()), cx),
            Err(e) => self.toast(format!("Capture échouée : {e}"), cx),
        }
    }

    pub fn set_metric(&mut self, metric: Metric, cx: &mut Context<Self>) {
        let geo_pos = (self.settings.cam == CameraMode::Geodesic)
            .then(|| self.camera.geo.world_pos(self.settings.metric, self.settings.spin as f64));
        self.settings.metric = metric;
        self.camera.clamp_orbit_dist(&self.settings);
        if let Some(p) = geo_pos {
            self.camera
                .geo
                .init_from_pos(p, self.settings.metric, self.settings.spin as f64);
        }
        self.camera.reset_accum();
        cx.notify();
    }

    /// Flies the wormhole camera through the throat (or switches to it).
    pub fn worm_traverse(&mut self, cx: &mut Context<Self>) {
        let now_ms = self.viewport.borrow().now_ms();
        self.camera.worm_traverse(&mut self.settings, now_ms);
        cx.notify();
    }

    /// Starts an eruption in view, of the Sun or of the disk.
    pub fn erupt(&mut self, cx: &mut Context<Self>) {
        let msg = self.camera.erupt(&self.settings);
        self.toast(msg, cx);
    }

    /// Removes the wormhole, leaving its camera for the orbit camera.
    pub fn leave_wormhole(&mut self) {
        self.settings.worm = false;
        if self.settings.cam == CameraMode::Wormhole {
            let now_ms = self.viewport.borrow().now_ms();
            self.camera
                .set_mode(&mut self.settings, CameraMode::Orbit, now_ms);
        }
    }

    /// Flies to a destination and closes the menu.
    pub fn travel(&mut self, to: &Destination, cx: &mut Context<Self>) {
        let now_ms = self.viewport.borrow().now_ms();
        self.navigator.open = None;
        (self.navigator.shot, self.navigator.last) = (None, None);
        self.camera.travel(&mut self.settings, to, now_ms, true);
        cx.notify();
    }

    /// Glides to a shot of the place.
    pub fn shoot(&mut self, shot: &'static Shot, cx: &mut Context<Self>) {
        let now_ms = self.viewport.borrow().now_ms();
        if !shot.is_toggle() {
            (self.navigator.shot, self.navigator.last) = (Some(shot), Some(shot));
        }
        self.camera.shoot(&mut self.settings, shot, now_ms, true);
        if shot.id == "burst" && !CameraController::can_burst(&self.settings) {
            self.toast(NO_BURST, cx);
        }
        cx.notify();
    }

    /// The shot after the last one taken.
    fn next_shot(&mut self, cx: &mut Context<Self>) {
        self.shoot(Shot::after(&self.settings, self.navigator.last), cx);
    }

    /// Enter or leave the tracked ship's cockpit (VA1), keeping its orbit and previous camera.
    pub fn toggle_aboard(&mut self, cx: &mut Context<Self>) {
        if self.camera.toggle_aboard(&self.settings) {
            self.toast(
                if self.camera.aboard {
                    "À bord du vaisseau"
                } else {
                    "Vue extérieure"
                },
                cx,
            );
            cx.notify();
        }
    }

    /// Lean to the console of the cockpit, or back to the same view (QA1).
    pub fn toggle_console(&mut self, cx: &mut Context<Self>) {
        if self.camera.toggle_console(&self.settings) {
            cx.notify();
        }
    }

    pub fn toggle_navigator(&mut self, cx: &mut Context<Self>) {
        self.navigator.toggle(Destination::current(&self.settings));
        cx.notify();
    }

    /// Puts the ocean planet or the frozen one in orbit, or removes it. Probe,
    /// planet and wormhole share one uniform: one at a time.
    pub fn show_planet(&mut self, show: bool, ice: bool, cx: &mut Context<Self>) {
        if show {
            self.leave_wormhole();
            self.settings.planet = true;
            self.settings.ice = ice;
            self.settings.probe = false;
        } else {
            self.leave_planet();
        }
        self.camera.reset_accum();
        cx.notify();
    }

    /// Removes the planet, leaving its camera for the orbit camera.
    pub fn leave_planet(&mut self) {
        self.settings.planet = false;
        if self.settings.cam == CameraMode::Planet {
            let now_ms = self.viewport.borrow().now_ms();
            self.camera
                .set_mode(&mut self.settings, CameraMode::Orbit, now_ms);
        }
    }

    fn on_key_down(&mut self, event: &KeyDownEvent, _window: &mut Window, cx: &mut Context<Self>) {
        let key = event.keystroke.key.as_str();
        let mods = event.keystroke.modifiers;
        if mods.control || mods.alt || mods.platform {
            return;
        }
        self.camera.free_keys.fast = mods.shift;

        // Among the pillars only the letters walk: the arrows turn, Space pauses.
        let walks = matches!(key, "w" | "z" | "s" | "a" | "q" | "d");
        if self.settings.cam == CameraMode::Free || self.settings.cam == CameraMode::Nebula && walks {
            match key {
                "w" | "z" | "up" => self.camera.free_keys.forward = true,
                "s" | "down" => self.camera.free_keys.backward = true,
                "a" | "q" | "left" => self.camera.free_keys.left = true,
                "d" | "right" => self.camera.free_keys.right = true,
                "space" => self.camera.free_keys.up = true,
                "c" => self.camera.free_keys.down = true,
                _ => {}
            }
            // A paused view at rest draws no frames of its own.
            cx.notify();
        }

        if event.is_held {
            return;
        }
        // The open destination menu takes the arrows and Enter.
        if let Some(i) = self.navigator.open {
            match key {
                "left" | "up" | "right" | "down" => {
                    self.navigator.select(matches!(key, "left" | "up"));
                    cx.notify();
                    return;
                }
                "enter" => return self.travel(&DESTINATIONS[i], cx),
                _ => {}
            }
        }
        let now_ms = self.viewport.borrow().now_ms();
        match key {
            "k" => {
                let next = if self.settings.metric == Metric::Kerr {
                    Metric::Schwarzschild
                } else {
                    Metric::Kerr
                };
                self.set_metric(next, cx);
                self.toast(
                    if next == Metric::Kerr {
                        "Métrique : Kerr"
                    } else {
                        "Métrique : Schwarzschild"
                    },
                    cx,
                );
            }
            "0" => self.apply_preset(BlackHolePreset::LowPower, cx),
            "i" | "1" => self.apply_preset(BlackHolePreset::Interstellar, cx),
            "2" => self.apply_preset(BlackHolePreset::M87, cx),
            "3" => self.apply_preset(BlackHolePreset::SgrA, cx),
            "4" => self.apply_preset(BlackHolePreset::KerrExtreme, cx),
            "5" => self.apply_preset(BlackHolePreset::Plunge, cx),
            "s" if !matches!(self.settings.cam, CameraMode::Free | CameraMode::Nebula) => self.capture_png(cx),
            "t" => {
                self.show_sci_hud = !self.show_sci_hud;
                cx.notify();
            }
            "r" => {
                self.camera.reset_interstellar();
                self.toast("Caméra réinitialisée", cx);
            }
            "b" => {
                self.settings.compare = !self.settings.compare;
                self.camera.reset_accum();
                self.toast(
                    if self.settings.compare {
                        "Comparaison activée"
                    } else {
                        "Comparaison désactivée"
                    },
                    cx,
                );
            }
            "f" => {
                let next = if self.settings.cam == CameraMode::Free {
                    CameraMode::Orbit
                } else {
                    CameraMode::Free
                };
                self.camera.set_mode(&mut self.settings, next, now_ms);
                cx.notify();
            }
            "g" => {
                let next = if self.settings.cam == CameraMode::Geodesic {
                    CameraMode::Orbit
                } else {
                    CameraMode::Geodesic
                };
                self.camera.set_mode(&mut self.settings, next, now_ms);
                cx.notify();
            }
            "n" => self.toggle_navigator(cx),
            "u" => self.toggle_sound(cx),
            "j" => self.next_shot(cx),
            "m" => {
                let there = self.settings.cam == CameraMode::Planet;
                let to = Destination::find(if there { "gargantua" } else { "planet" });
                self.travel(to.unwrap_or(&DESTINATIONS[0]), cx);
            }
            "v" => self.worm_traverse(cx),
            "e" => self.erupt(cx),
            "x" if self.settings.cam == CameraMode::Nebula => {
                self.shoot(Shot::find("nebula-infrared").expect("a shot of the nebula"), cx);
            }
            "p" if self.settings.cam == CameraMode::Geodesic => {
                self.camera.geo.playing = !self.camera.geo.playing;
                cx.notify();
            }
            "p" => self.toggle_console(cx),
            "c" if self.settings.cam == CameraMode::Geodesic => {
                self.camera
                    .geo
                    .circularize(self.settings.metric, self.settings.spin as f64);
                self.camera.reset_accum();
                cx.notify();
            }
            "c" if self.settings.cam == CameraMode::Ship => self.toggle_aboard(cx),
            "o" => {
                self.menu_open = !self.menu_open;
                cx.notify();
            }
            "h" => {
                self.show_perf_hud = !self.show_perf_hud;
                cx.notify();
            }
            "space" if self.settings.cam != CameraMode::Free => {
                self.toggle_pause(cx);
            }
            "?" => {
                self.show_shortcuts = !self.show_shortcuts;
                cx.notify();
            }
            "escape" => {
                // What lies over the view closes first.
                if !self.menu_open && !self.show_shortcuts && self.navigator.open.is_none() {
                    self.camera.set_console(&self.settings, false);
                }
                self.menu_open = false;
                self.show_shortcuts = false;
                self.navigator.open = None;
                cx.notify();
            }
            "left" if self.settings.cam != CameraMode::Free => {
                self.camera.on_drag(&mut self.settings, KEY_TURN[0], 0.0, now_ms);
                cx.notify();
            }
            "right" if self.settings.cam != CameraMode::Free => {
                self.camera.on_drag(&mut self.settings, -KEY_TURN[0], 0.0, now_ms);
                cx.notify();
            }
            "up" if self.settings.cam != CameraMode::Free => {
                self.camera.on_drag(&mut self.settings, 0.0, KEY_TURN[1], now_ms);
                cx.notify();
            }
            "down" if self.settings.cam != CameraMode::Free => {
                self.camera.on_drag(&mut self.settings, 0.0, -KEY_TURN[1], now_ms);
                cx.notify();
            }
            "+" | "=" => {
                self.camera.on_zoom(&mut self.settings, -120.0, now_ms);
                cx.notify();
            }
            "-" | "_" => {
                self.camera.on_zoom(&mut self.settings, 120.0, now_ms);
                cx.notify();
            }
            _ => {}
        }
    }

    fn on_key_up(&mut self, event: &KeyUpEvent, _window: &mut Window, _cx: &mut Context<Self>) {
        let key = event.keystroke.key.as_str();
        self.camera.free_keys.fast = event.keystroke.modifiers.shift;
        match key {
            "w" | "z" | "up" => self.camera.free_keys.forward = false,
            "s" | "down" => self.camera.free_keys.backward = false,
            "a" | "q" | "left" => self.camera.free_keys.left = false,
            "d" | "right" => self.camera.free_keys.right = false,
            "space" => self.camera.free_keys.up = false,
            "c" => self.camera.free_keys.down = false,
            _ => {}
        }
    }

    fn needs_continuous_frames(&self) -> bool {
        let assets_ready = self.viewport.borrow().assets_ready();
        if !assets_ready || self.toast_text.is_some() || self.camera.moving() {
            return true;
        }
        if self.camera.vyaw.abs() > 2e-4 || self.camera.vpitch.abs() > 2e-4 {
            return true;
        }
        if !self.settings.paused {
            return true;
        }
        // When paused, keep accumulating up to 256 samples, then go idle to save GPU/battery.
        self.camera.sample_count < 256
    }
}

impl Render for GargantuaApp {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // Expire transient toast message
        if self.toast_text.is_some() && self.viewport.borrow().now_ms() > self.toast_until_ms {
            self.toast_text = None;
        }

        let (heard, now_ms) = {
            let viewport = self.viewport.borrow();
            (viewport.heard(&self.settings), viewport.now_ms())
        };
        if let Err(e) = self.sound.step(heard, &self.settings, now_ms) {
            self.settings.sound = false;
            self.toast(format!("Son indisponible : {e}"), cx);
        }

        // Request display-synced animation frames only while active or converging.
        if self.needs_continuous_frames() {
            window.request_animation_frame();
        }

        let viewport = Rc::clone(&self.viewport);
        let entity = cx.entity();

        div()
            .id("gargantua-root")
            .track_focus(&self.focus_handle)
            .size_full()
            .relative()
            .bg(rgb(0x000000))
            .on_key_down(cx.listener(Self::on_key_down))
            .on_key_up(cx.listener(Self::on_key_up))
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|this, _ev: &MouseUpEvent, _window, _cx| {
                    this.camera.dragging = false;
                    this.last_pointer = None;
                }),
            )
            .on_mouse_up_out(
                MouseButton::Left,
                cx.listener(|this, _ev: &MouseUpEvent, _window, _cx| {
                    this.camera.dragging = false;
                    this.last_pointer = None;
                }),
            )
            .on_mouse_move(cx.listener(|this, ev: &MouseMoveEvent, _window, cx| {
                if !this.camera.dragging {
                    return;
                }
                if let Some(prev) = this.last_pointer {
                    let dx = f32::from(ev.position.x - prev.x) as f64;
                    let dy = f32::from(ev.position.y - prev.y) as f64;
                    let now_ms = this.viewport.borrow().now_ms();
                    this.navigator.shot = None;
                    this.camera.on_drag(&mut this.settings, dx, dy, now_ms);
                    cx.notify();
                }
                this.last_pointer = Some(ev.position);
            }))
            // Zero-copy WebGPU black-hole canvas wrapper (receives drag start + wheel, isolated from UI panels)
            .child(
                div()
                    .id("gargantua-canvas-layer")
                    .size_full()
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(|this, ev: &MouseDownEvent, window, cx| {
                            window.focus(&this.focus_handle, cx);
                            this.navigator.open = None;
                            this.camera.dragging = true;
                            this.last_pointer = Some(ev.position);
                            this.camera.last_interact_ms = this.viewport.borrow().now_ms();
                        }),
                    )
                    .on_scroll(cx.listener(|this, ev: &ScrollEvent, _window, cx| {
                        let delta = match ev.delta {
                            ScrollDelta::Lines(p) => -(p.y as f64) * 40.0,
                            ScrollDelta::Pixels(p) => -(f32::from(p.y) as f64),
                        };
                        let now_ms = this.viewport.borrow().now_ms();
                        this.camera.on_zoom(&mut this.settings, delta, now_ms);
                        cx.notify();
                    }))
                    .child(
                        canvas(
                            move |_bounds, _window, _cx| {},
                            move |bounds, (), window, cx| {
                                entity.update(cx, |this, _cx| {
                                    viewport.borrow_mut().render_and_paint(
                                        bounds,
                                        window,
                                        &mut this.settings,
                                        &mut this.camera,
                                        &mut this.pilot,
                                    );
                                });
                            },
                        )
                        .size_full(),
                    ),
            )
            .child(ui::render_overlay(self, window, cx))
    }
}

fn main() {
    gpui_kit::application().with_assets(gpui_kit::assets::Assets).run(|cx| {
        gpui_kit::init(cx);
        Theme::change(gpui_kit::component::ThemeMode::Dark, None, cx);

        let bounds = Bounds::centered(None, size(px(1280.0), px(720.0)), cx);
        let options = WindowOptions {
            window_bounds: Some(WindowBounds::Windowed(bounds)),
            titlebar: Some(TitlebarOptions {
                title: Some("Supermassive Black Hole — Rust · WebGPU".into()),
                ..Default::default()
            }),
            ..Default::default()
        };

        let (_, view) = gpui_kit::open_window(options, cx, |window, cx| {
            let entity = cx.new(GargantuaApp::new);
            let focus = entity.read(cx).focus_handle.clone();
            window.focus(&focus, cx);
            entity
        })
        .expect("failed to open Gargantua GPUI window");
        let _ = view;
    });
}
