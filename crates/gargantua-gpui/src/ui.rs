use gargantua_core::{
    BlackHolePreset, CameraMode, ImageStyle, Metric, QualityPreset, RENDER_VER, ToneMap, World,
};
use gpui_kit::{
    component::{Sizable, button::*, switch::Switch},
    prelude::FluentBuilder,
    *,
};

use crate::{GargantuaApp, OptionsTab, navigator};

pub struct GlassPalette {
    pub bg: Hsla,
    pub bg_strong: Hsla,
    pub chip: Hsla,
    pub border: Hsla,
    pub divider: Hsla,
    pub fg: Rgba,
    pub fg_soft: Hsla,
    pub muted: Hsla,
    accent: Hsla,
    accent_border: Hsla,
}

impl GlassPalette {
    fn liquid() -> Self {
        Self {
            bg: hsla(0.62, 0.16, 0.07, 0.68),
            bg_strong: hsla(0.62, 0.18, 0.06, 0.84),
            chip: hsla(0.0, 0.0, 1.0, 0.05),
            border: hsla(0.0, 0.0, 1.0, 0.18),
            divider: hsla(0.0, 0.0, 1.0, 0.11),
            fg: rgb(0xf4f1ea),
            fg_soft: hsla(0.11, 0.18, 0.94, 0.80),
            muted: hsla(0.11, 0.14, 0.88, 0.56),
            accent: hsla(0.095, 0.88, 0.67, 1.0),
            accent_border: hsla(0.095, 0.85, 0.65, 0.52),
        }
    }
}

/// Blocks pointer-down & scroll from bubbling down to the camera layer.
pub fn block_canvas_input(el: Div) -> Div {
    el.on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
        .on_scroll(|_, _, cx| cx.stop_propagation())
}

pub fn render_overlay(
    app: &GargantuaApp,
    window: &Window,
    cx: &mut Context<GargantuaApp>,
) -> impl IntoElement {
    let s = &app.settings;
    let is_kerr = s.kerr_visual();
    let vp = app.viewport.borrow();
    let assets_ready = vp.assets_ready();
    let init_error = vp.init_error.clone();
    let (sw, sh) = vp.scene_size();
    let fps = vp.fps;
    let cache_status = vp.cache_status(s);
    let sky_ms = vp.sky_bake_ms;
    let tables_ms = vp.tables_bake_ms;
    let tables_cached = vp.tables_from_cache;
    drop(vp);

    let p = GlassPalette::liquid();

    div()
        .absolute()
        .inset_0()
        .flex()
        .flex_col()
        .justify_between()
        // Cinema 2.39:1 bars when enabled
        .when(s.cinema_bars, |this| {
            this.child(
                div()
                    .absolute()
                    .top_0()
                    .left_0()
                    .right_0()
                    .h(px(64.0))
                    .bg(rgb(0x000000)),
            )
            .child(
                div()
                    .absolute()
                    .bottom_0()
                    .left_0()
                    .right_0()
                    .h(px(64.0))
                    .bg(rgb(0x000000)),
            )
        })
        // Comparison vertical split line & floating glass labels
        .when(s.compare, |this| {
            this.child(
                div()
                    .absolute()
                    .top_0()
                    .bottom_0()
                    .left(relative(0.5))
                    .w(px(1.0))
                    .bg(hsla(0.0, 0.0, 1.0, 0.30)),
            )
            .child(
                div()
                    .absolute()
                    .top(px(64.0))
                    .left_0()
                    .right_0()
                    .flex()
                    .justify_around()
                    .child(
                        div()
                            .px(px(12.0))
                            .py(px(5.0))
                            .rounded(px(999.0))
                            .bg(p.bg)
                            .border_1()
                            .border_color(p.border)
                            .text_xs()
                            .text_color(p.fg)
                            .child("Schwarzschild (a★ = 0)"),
                    )
                    .child(
                        div()
                            .px(px(12.0))
                            .py(px(5.0))
                            .rounded(px(999.0))
                            .bg(p.bg)
                            .border_1()
                            .border_color(p.accent_border)
                            .text_xs()
                            .text_color(p.accent)
                            .child(format!("Kerr (a★ = {:.3})", s.spin)),
                    ),
            )
        })
        // Floating top bar (Fluid Simulation spatial emplacement)
        .child(
            div()
                .w_full()
                .px(px(16.0))
                .py(px(14.0))
                .flex()
                .items_center()
                .justify_between()
                // Top-left Liquid Glass brand pill (2-line title + FPS)
                .child(block_canvas_input(
                    div()
                        .px(px(14.0))
                        .py(px(7.0))
                        .rounded(px(20.0))
                        .bg(p.bg)
                        .border_1()
                        .border_color(p.border)
                        .shadow_lg()
                        .flex()
                        .items_center()
                        .gap(px(10.0))
                        .child(
                            div()
                                .w(px(8.0))
                                .h(px(8.0))
                                .rounded(px(999.0))
                                .bg(p.accent),
                        )
                        .child(
                            div()
                                .flex()
                                .flex_col()
                                .child(
                                    div()
                                        .text_sm()
                                        .font_weight(FontWeight::SEMIBOLD)
                                        .text_color(p.fg)
                                        .child("Supermassive Black Hole"),
                                )
                                .child(
                                    div()
                                        .text_xs()
                                        .text_color(p.muted)
                                        .child(if !assets_ready {
                                            format!("Rust - WebGPU · {RENDER_VER} · Cuisson…")
                                        } else {
                                            format!("Rust - WebGPU · {RENDER_VER}")
                                        }),
                                ),
                        )
                        .child(dock_divider(p.divider))
                        .child(
                            div()
                                .text_xs()
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(p.accent)
                                .child(format!("{fps:.0} FPS")),
                        ),
                ))
                // Top-right: main actions capsule + separate [Export] [?] capsule
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(8.0))
                        .child(block_canvas_input(
                            div()
                                .px(px(6.0))
                                .py(px(4.0))
                                .rounded(px(999.0))
                                .bg(p.bg)
                                .border_1()
                                .border_color(p.border)
                                .shadow_lg()
                                .flex()
                                .items_center()
                                .gap(px(5.0))
                                .child(
                                    Button::new("btn-sci")
                                        .small()
                                        .when(app.show_sci_hud, |b| b.primary())
                                        .label("Science (T)")
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.show_sci_hud = !this.show_sci_hud;
                                            cx.notify();
                                        })),
                                )
                                .child(
                                    Button::new("btn-hud")
                                        .small()
                                        .when(app.show_perf_hud, |b| b.primary())
                                        .label("HUD (H)")
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.show_perf_hud = !this.show_perf_hud;
                                            cx.notify();
                                        })),
                                )
                                .child(
                                    Button::new("btn-options")
                                        .small()
                                        .when(app.menu_open, |b| b.primary())
                                        .label(if app.menu_open { "Fermer" } else { "Options (O)" })
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.menu_open = !this.menu_open;
                                            cx.notify();
                                        })),
                                ),
                        ))
                        .child(block_canvas_input(
                            div()
                                .px(px(5.0))
                                .py(px(4.0))
                                .rounded(px(999.0))
                                .bg(p.bg)
                                .border_1()
                                .border_color(p.border)
                                .shadow_lg()
                                .flex()
                                .items_center()
                                .gap(px(4.0))
                                .child(
                                    Button::new("btn-shot")
                                        .small()
                                        .label("⇪")
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.capture_png(cx);
                                        })),
                                )
                                .child(
                                    Button::new("btn-help")
                                        .small()
                                        .when(app.show_shortcuts, |b| b.primary())
                                        .label("?")
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.show_shortcuts = !this.show_shortcuts;
                                            cx.notify();
                                        })),
                                ),
                        )),
                ),
        )
        // Error banner if GPU init failed
        .when_some(init_error, |this, err| {
            this.child(
                div()
                    .mx_auto()
                    .px(px(18.0))
                    .py(px(10.0))
                    .rounded(px(16.0))
                    .bg(hsla(0.0, 0.72, 0.35, 0.92))
                    .border_1()
                    .border_color(hsla(0.0, 0.8, 0.6, 0.6))
                    .text_sm()
                    .text_color(rgb(0xffffff))
                    .child(err),
            )
        })
        // Floating right-side Liquid Glass Options drawer
        .when(app.menu_open, |this| {
            this.child(render_options_panel(app, cx, &p, is_kerr))
        })
        // Bottom region: HUD cards (left) + Centered Floating Liquid Glass Dock + subtle hint (right)
        .child(
            div()
                .w_full()
                .px(px(16.0))
                .pb(px(16.0))
                .flex()
                .items_end()
                .justify_between()
                .gap(px(12.0))
                // Bottom-left HUD stack
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(8.0))
                        .when(app.show_sci_hud, |this| {
                            let tel = app.camera.telemetry(s).format_hud();
                            this.child(
                                div()
                                    .px(px(13.0))
                                    .py(px(9.0))
                                    .rounded(px(16.0))
                                    .bg(p.bg)
                                    .border_1()
                                    .border_color(p.accent_border)
                                    .shadow_lg()
                                    .text_xs()
                                    .text_color(p.fg)
                                    .child(tel),
                            )
                        })
                        .when(app.show_perf_hud, |this| {
                            let tbl_tag = if tables_cached { " (cache)" } else { "" };
                            let bake_str = match (tables_ms, sky_ms) {
                                (Some(tm), Some(sm)) => {
                                    format!("Tables {:.0} ms{tbl_tag} · Ciel HYG {:.0} ms", tm, sm)
                                }
                                (Some(tm), None) => {
                                    format!("Tables {:.0} ms{tbl_tag} · Ciel en cours…", tm)
                                }
                                _ => "Préparation…".into(),
                            };
                            let med_label = if app.pilot.source_gpu { "GPU       " } else { "Intervalle" };
                            let med_str = app
                                .pilot
                                .median_ms
                                .map(|m| format!("{m:.1} ms"))
                                .unwrap_or_else(|| "—".into());
                            this.child(
                                div()
                                    .px(px(13.0))
                                    .py(px(9.0))
                                    .rounded(px(16.0))
                                    .bg(p.bg)
                                    .border_1()
                                    .border_color(p.border)
                                    .shadow_lg()
                                    .text_xs()
                                    .text_color(p.fg_soft)
                                    .child(format!(
                                        "FPS         {fps:.1}\nScène       {sw} × {sh} ({:.2}×)\n{med_label}  {med_str}\nÉchant.     {}\nCache       {cache_status}\nCuisson     {bake_str}",
                                        app.pilot.scale,
                                        app.camera.sample_count
                                    )),
                            )
                        })
                        .when(
                            s.cam == CameraMode::Geodesic
                                || s.cam == CameraMode::Free
                                || s.cam == CameraMode::Wormhole
                                || s.cam == CameraMode::Planet
                                || s.cam == CameraMode::Sun
                                || s.cam == CameraMode::Nebula,
                            |this| {
                            let hud_text = match s.cam {
                                CameraMode::Geodesic => app.camera.geodesic_hud(s),
                                CameraMode::Wormhole => app.camera.worm_hud(),
                                CameraMode::Planet => app.camera.planet_hud(s),
                                CameraMode::Sun => app.camera.sun_hud(s),
                                CameraMode::Nebula => app.camera.nebula.hud(),
                                _ => app.camera.free_hud(s),
                            };
                            this.child(
                                div()
                                    .px(px(13.0))
                                    .py(px(9.0))
                                    .rounded(px(16.0))
                                    .bg(p.bg)
                                    .border_1()
                                    .border_color(p.border)
                                    .shadow_lg()
                                    .text_xs()
                                    .text_color(p.fg_soft)
                                    .child(hud_text),
                            )
                        },
                        ),
                )
                // Center: Toast pill + Floating Liquid Glass Dock
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .items_center()
                        .gap(px(8.0))
                        .when_some(app.toast_text.clone(), |this, msg| {
                            this.child(
                                div()
                                    .px(px(15.0))
                                    .py(px(6.0))
                                    .rounded(px(999.0))
                                    .bg(p.bg_strong)
                                    .border_1()
                                    .border_color(p.accent_border)
                                    .shadow_lg()
                                    .text_xs()
                                    .text_color(p.fg)
                                    .child(msg),
                            )
                        })
                        .child(block_canvas_input(
                            div()
                                .px(px(10.0))
                                .py(px(6.0))
                                .rounded(px(999.0))
                                .bg(p.bg)
                                .border_1()
                                .border_color(p.border)
                                .shadow_lg()
                                .flex()
                                .items_center()
                                .gap(px(7.0))
                                .child(
                                    div()
                                        .id("btn-pause")
                                        .px(px(14.0))
                                        .py(px(6.0))
                                        .rounded(px(999.0))
                                        .cursor_pointer()
                                        .flex()
                                        .items_center()
                                        .gap(px(8.0))
                                        .when(!s.paused, |d| {
                                            d.bg(hsla(0.39, 0.72, 0.24, 0.62))
                                                .border_1()
                                                .border_color(hsla(0.39, 0.78, 0.58, 0.75))
                                                .text_color(rgb(0xdcfce7))
                                        })
                                        .when(s.paused, |d| {
                                            d.bg(hsla(0.07, 0.82, 0.26, 0.64))
                                                .border_1()
                                                .border_dashed()
                                                .border_color(hsla(0.07, 0.92, 0.62, 0.92))
                                                .text_color(rgb(0xffedd5))
                                        })
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.toggle_pause(cx);
                                        }))
                                        .child(
                                            div()
                                                .w(px(8.0))
                                                .h(px(8.0))
                                                .rounded(px(999.0))
                                                .bg(if s.paused {
                                                    rgb(0xfb923c)
                                                } else {
                                                    rgb(0x4ade80)
                                                }),
                                        )
                                        .child(
                                            div()
                                                .text_xs()
                                                .font_weight(FontWeight::SEMIBOLD)
                                                .child(if s.paused { "Pause" } else { "Play" }),
                                        ),
                                )
                                .child(dock_divider(p.divider))
                                .child(
                                    div()
                                        .flex()
                                        .items_center()
                                        .gap(px(4.0))
                                        .child(
                                            Button::new("dock-speed-minus")
                                                .xsmall()
                                                .label("−")
                                                .on_click(cx.listener(|this, _, _, cx| {
                                                    this.settings.speed =
                                                        (this.settings.speed - 0.25).clamp(0.0, 3.0);
                                                    cx.notify();
                                                })),
                                        )
                                        .child(
                                            div()
                                                .px(px(4.0))
                                                .text_xs()
                                                .text_color(p.accent)
                                                .child(format!("{:.1}×", s.speed)),
                                        )
                                        .child(
                                            Button::new("dock-speed-plus")
                                                .xsmall()
                                                .label("+")
                                                .on_click(cx.listener(|this, _, _, cx| {
                                                    this.settings.speed =
                                                        (this.settings.speed + 0.25).clamp(0.0, 3.0);
                                                    cx.notify();
                                                })),
                                        ),
                                )
                                .child(dock_divider(p.divider))
                                .child(
                                    Button::new("btn-interstellar")
                                        .small()
                                        .label("Interstellar")
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.apply_interstellar(cx);
                                        })),
                                )
                                .child(dock_divider(p.divider))
                                .child(
                                    Button::new("dock-sch")
                                        .small()
                                        .label("Schwarzschild")
                                        .when(s.metric == Metric::Schwarzschild, |b| b.primary())
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.set_metric(Metric::Schwarzschild, cx);
                                        })),
                                )
                                .child(
                                    Button::new("dock-kerr")
                                        .small()
                                        .label("Kerr")
                                        .when(s.metric == Metric::Kerr, |b| b.primary())
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.set_metric(Metric::Kerr, cx);
                                        })),
                                )
                                .child(dock_divider(p.divider))
                                .child(
                                    Button::new("dock-reset")
                                        .small()
                                        .label("Recentrer")
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.camera.reset_interstellar();
                                            this.toast("Caméra réinitialisée", cx);
                                        })),
                                )
                                .when(s.cam == CameraMode::Ship, |this| {
                                    this.child(dock_divider(p.divider)).child(
                                        Button::new("dock-board")
                                            .small()
                                            .when(app.camera.aboard, |b| b.primary())
                                            .label(if app.camera.aboard {
                                                "Sortir (C)"
                                            } else {
                                                "Monter à bord (C)"
                                            })
                                            .on_click(cx.listener(|this, _, _, cx| {
                                                this.toggle_aboard(cx);
                                            })),
                                    )
                                })
                                .when(app.camera.can_read_console(s), |this| {
                                    this.child(dock_divider(p.divider)).child(
                                        Button::new("dock-console")
                                            .small()
                                            .when(app.camera.console(), |b| b.primary())
                                            .label(if app.camera.console() { "Revenir (P)" } else { "Pupitre (P)" })
                                            .on_click(cx.listener(|this, _, _, cx| {
                                                this.toggle_console(cx);
                                            })),
                                    )
                                }),
                        )),
                )
                // Bottom-right subtle interaction pill; the other cameras have their HUD card
                .child(div().when(s.cam == CameraMode::Orbit, |this| {
                    this.px(px(12.0))
                        .py(px(6.0))
                        .rounded(px(999.0))
                        .bg(p.bg)
                        .border_1()
                        .border_color(p.divider)
                        .text_xs()
                        .text_color(p.muted)
                        .child("Glisser : orbiter · Molette : zoom · N : destinations · ? : aide")
                })),
        )
        // The thrust in plain figures, with a shape and a word, over the dock (QA1)
        .when(app.camera.console() && app.camera.can_read_console(s), |this| {
            let (load, way) = gargantua_core::ship::thrust(app.camera.disk_time);
            let (shape, word) = match way {
                1 => ("▲", "En montée"),
                0 => ("▬", "Maintien"),
                _ => ("▼", "Décharge"),
            };
            this.child(
                div().absolute().left_0().right_0().bottom(px(72.0)).flex().justify_center().child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(9.0))
                        .px(px(18.0))
                        .py(px(8.0))
                        .rounded(px(999.0))
                        .bg(p.bg_strong)
                        .border_1()
                        .border_color(p.border)
                        .shadow_lg()
                        .text_sm()
                        .text_color(p.fg)
                        .child(div().text_color(p.fg_soft).child("Poussée"))
                        .child(div().w(px(56.0)).text_right().text_lg().font_weight(FontWeight::SEMIBOLD).child(format!("{:.0} %", 100.0 * load)))
                        .child(div().w(px(16.0)).text_color(p.accent).child(shape))
                        .child(div().w(px(76.0)).font_weight(FontWeight::SEMIBOLD).child(word)),
                ),
            )
        })
        .child(navigator::render(app, &p, window, cx))
        // Shortcuts modal (Liquid Glass dialog)
        .when(app.show_shortcuts, |this| {
            this.child(block_canvas_input(
                div()
                    .absolute()
                    .inset_0()
                    .flex()
                    .items_center()
                    .justify_center()
                    .bg(hsla(0.0, 0.0, 0.0, 0.56))
                    .child(
                        div()
                            .w(px(410.0))
                            .p(px(20.0))
                            .rounded(px(22.0))
                            .bg(p.bg_strong)
                            .border_1()
                            .border_color(p.border)
                            .shadow_lg()
                            .flex()
                            .flex_col()
                            .gap(px(12.0))
                            .child(
                                div()
                                    .flex()
                                    .justify_between()
                                    .items_center()
                                    .pb(px(8.0))
                                    .border_b_1()
                                    .border_color(p.divider)
                                    .child(
                                        div()
                                            .text_sm()
                                            .font_weight(FontWeight::SEMIBOLD)
                                            .text_color(p.fg)
                                            .child("Raccourcis clavier"),
                                    )
                                    .child(Button::new("btn-close-help").xsmall().label("✕").on_click(
                                        cx.listener(|this, _, _, cx| {
                                            this.show_shortcuts = false;
                                            cx.notify();
                                        }),
                                    )),
                            )
                            .child(
                                div()
                                    .text_xs()
                                    .text_color(p.fg_soft)
                                    .child(
                                        "1–5        Presets (Interstellar, M87*, Sgr A*, Kerr extrême, Plongée)\n\
                                         K          Basculer Schwarzschild / Kerr\n\
                                         B          Comparaison côte à côte\n\
                                         S          Capture PNG sans interface\n\
                                         T          Télémétrie relativiste (HUD scientifique)\n\
                                         R          Réinitialiser la caméra\n\
                                         F / G      Caméra libre / géodésique\n\
                                         Z Q S D    Avancer (caméra libre, Piliers de la Création)\n\
                                         P / C      Lecture / Circulariser (géodésique) · Pupitre / À bord (vaisseau)\n\
                                         N          Destinations (flèches, Entrée)\n\
                                         J          Vue suivante du lieu\n\
                                         U          Son\n\
                                         M          Planète océan / retour Gargantua\n\
                                         V          Traverser le trou de ver\n\
                                         E          Éruption du disque ou du Soleil\n\
                                         X          Infrarouge (Piliers de la Création)\n\
                                         O / H      Options / HUD performance\n\
                                         Espace     Pause / Lecture\n\
                                         Échap      Fermer les panneaux",
                                    ),
                            ),
                    ),
            ))
        })
}

fn dock_divider(color: Hsla) -> Div {
    div().w(px(1.0)).h(px(18.0)).bg(color)
}

fn render_options_panel(
    app: &GargantuaApp,
    cx: &mut Context<GargantuaApp>,
    p: &GlassPalette,
    is_kerr: bool,
) -> impl IntoElement {
    let s = &app.settings;
    let tab = app.options_tab;

    div()
        .id("options-drawer")
        .absolute()
        // Under the shots of the place.
        .top(px(110.0))
        .right(px(16.0))
        .w(px(330.0))
        .max_h(px(524.0))
        .overflow_y_scroll()
        .p(px(16.0))
        .rounded(px(22.0))
        .bg(p.bg_strong)
        .border_1()
        .border_color(p.border)
        .shadow_lg()
        .flex()
        .flex_col()
        .gap(px(10.0))
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
        .on_scroll(|_, _, cx| cx.stop_propagation())
        // Drawer header + pill segmented tabs
        .child(
            div()
                .flex()
                .items_center()
                .justify_between()
                .pb(px(8.0))
                .border_b_1()
                .border_color(p.divider)
                .child(
                    div()
                        .text_xs()
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(p.fg)
                        .child("PARAMÈTRES"),
                )
                .child(
                    div()
                        .p(px(3.0))
                        .rounded(px(999.0))
                        .bg(p.chip)
                        .border_1()
                        .border_color(p.divider)
                        .flex()
                        .gap(px(4.0))
                        .child(
                            Button::new("tab-essentiel")
                                .xsmall()
                                .label("Graphismes")
                                .when(tab == OptionsTab::Essential, |b| b.primary())
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.options_tab = OptionsTab::Essential;
                                    cx.notify();
                                })),
                        )
                        .child(
                            Button::new("tab-avance")
                                .xsmall()
                                .label("Scientifique")
                                .when(tab == OptionsTab::Advanced, |b| b.primary())
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.options_tab = OptionsTab::Advanced;
                                    cx.notify();
                                })),
                        ),
                ),
        )
        .when(tab == OptionsTab::Essential, |this| {
            this
                // Préréglages astrophysiques
                .child(glass_group(p).child(section_row(
                    "Préréglages",
                    p.muted,
                    div()
                        .flex()
                        .flex_wrap()
                        .gap(px(4.0))
                        .child(preset_btn(BlackHolePreset::LowPower, cx))
                        .child(preset_btn(BlackHolePreset::Interstellar, cx))
                        .child(preset_btn(BlackHolePreset::M87, cx))
                        .child(preset_btn(BlackHolePreset::SgrA, cx))
                        .child(preset_btn(BlackHolePreset::KerrExtreme, cx))
                        .child(preset_btn(BlackHolePreset::Plunge, cx)),
                )))
                // Métrique & Spin card
                .child(
                    glass_group(p)
                        .child(section_row(
                            "Métrique",
                            p.muted,
                            div()
                                .flex()
                                .gap(px(5.0))
                                .child(
                                    Button::new("m-sch")
                                        .xsmall()
                                        .label("Schwarzschild")
                                        .when(s.metric == Metric::Schwarzschild, |b| b.primary())
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.set_metric(Metric::Schwarzschild, cx);
                                        })),
                                )
                                .child(
                                    Button::new("m-kerr")
                                        .xsmall()
                                        .label("Kerr")
                                        .when(s.metric == Metric::Kerr, |b| b.primary())
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.set_metric(Metric::Kerr, cx);
                                        })),
                                ),
                        ))
                        .when(is_kerr, |this| {
                            this.child(stepper_row(
                                &format!("Spin a★ ({:.3})", s.spin),
                                "spin",
                                p.fg_soft,
                                cx.listener(|this, _, _, cx| {
                                    this.settings.spin = (this.settings.spin - 0.05).clamp(0.0, 0.998);
                                    this.camera.reset_accum();
                                    cx.notify();
                                }),
                                cx.listener(|this, _, _, cx| {
                                    this.settings.spin = (this.settings.spin + 0.05).clamp(0.0, 0.998);
                                    this.camera.reset_accum();
                                    cx.notify();
                                }),
                                Some(
                                    Button::new("spin-max")
                                        .xsmall()
                                        .label("0.998")
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.settings.spin = 0.998;
                                            this.camera.reset_accum();
                                            cx.notify();
                                        })),
                                ),
                            ))
                        }),
                )
                // Style, Tone mapping, Caméra, Qualité card
                .child(
                    glass_group(p)
                        .child(section_row(
                            "Style & Tone mapping",
                            p.muted,
                            div()
                                .flex()
                                .flex_wrap()
                                .gap(px(4.0))
                                .child(
                                    Button::new("st-cinema")
                                        .xsmall()
                                        .label("Cinéma")
                                        .when(s.style == ImageStyle::Cinema, |b| b.primary())
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.settings.style = ImageStyle::Cinema;
                                            this.camera.reset_accum();
                                            cx.notify();
                                        })),
                                )
                                .child(
                                    Button::new("st-physics")
                                        .xsmall()
                                        .label("Physique")
                                        .when(s.style == ImageStyle::Physics, |b| b.primary())
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.settings.style = ImageStyle::Physics;
                                            this.camera.reset_accum();
                                            cx.notify();
                                        })),
                                )
                                .child(tonemap_btn(ToneMap::Agx, s.tonemap, cx))
                                .child(tonemap_btn(ToneMap::Aces, s.tonemap, cx))
                                .child(tonemap_btn(ToneMap::Reinhard, s.tonemap, cx))
                                .child(tonemap_btn(ToneMap::FalseColor, s.tonemap, cx)),
                        ))
                        .child(section_row(
                            "Caméra",
                            p.muted,
                            div()
                                .flex()
                                .flex_wrap()
                                .gap(px(4.0))
                                .child(cam_btn("Orbitale", CameraMode::Orbit, s.cam, cx))
                                .child(cam_btn("Survol", CameraMode::Flyby, s.cam, cx))
                                .child(cam_btn("Chute", CameraMode::Fall, s.cam, cx))
                                .child(cam_btn("Vaisseau", CameraMode::Ship, s.cam, cx))
                                .child(cam_btn("Cockpit", CameraMode::Cabin, s.cam, cx))
                                .child(cam_btn("Cinématique", CameraMode::Cinematic, s.cam, cx))
                                .child(cam_btn("Libre", CameraMode::Free, s.cam, cx))
                                .child(cam_btn("Géodésique", CameraMode::Geodesic, s.cam, cx))
                                .child(cam_btn("Planète", CameraMode::Planet, s.cam, cx))
                                .child(cam_btn("Trou de ver", CameraMode::Wormhole, s.cam, cx))
                                .child(cam_btn("Soleil", CameraMode::Sun, s.cam, cx))
                                .child(cam_btn("Piliers de la Création", CameraMode::Nebula, s.cam, cx)),
                        ))
                        .when(s.cam == CameraMode::Ship, |this| {
                            this.child(
                                div().flex().gap(px(6.0)).child(
                                    Button::new("ship-board")
                                        .xsmall()
                                        .when(app.camera.aboard, |b| b.primary())
                                        .label(if app.camera.aboard {
                                            "Sortir du vaisseau (C)"
                                        } else {
                                            "Monter à bord (C)"
                                        })
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.toggle_aboard(cx);
                                        })),
                                ),
                            )
                        })
                        .when(s.cam == CameraMode::Wormhole, |this| {
                            this.child(
                                div().flex().gap(px(6.0)).child(
                                    Button::new("worm-go")
                                        .xsmall()
                                        .when(app.camera.worm_fly.is_some(), |b| b.primary())
                                        .label("Traverser (V)")
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.worm_traverse(cx);
                                        })),
                                ),
                            )
                        })
                        .when(s.cam == CameraMode::Sun, |this| {
                            this.child(
                                div().flex().gap(px(6.0)).child(
                                    Button::new("sun-flare")
                                        .xsmall()
                                        .label("Éruption (E)")
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.erupt(cx);
                                        })),
                                ),
                            )
                            // The Sun's options (SOL8): activity, then loops
                            // and corona, which only Cinema draws.
                            .child(section_row(
                                "Activité (régions, taches)",
                                p.muted,
                                div()
                                    .flex()
                                    .gap(px(4.0))
                                    .child(sun_activity_btn("Minimum", 0, s.sun_activity, cx))
                                    .child(sun_activity_btn("Moyenne", 1, s.sun_activity, cx))
                                    .child(sun_activity_btn("Maximum", 2, s.sun_activity, cx)),
                            ))
                            .child(toggle_row("Boucles coronales (Cinéma)", "sw-sun-loops", s.sun_loops, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                                this.settings.sun_loops = *v;
                                this.camera.reset_accum();
                                cx.notify();
                            })))
                            .child(toggle_row("Couronne (Cinéma)", "sw-sun-corona", s.sun_corona, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                                this.settings.sun_corona = *v;
                                this.camera.reset_accum();
                                cx.notify();
                            })))
                        })
                        .when(s.cam == CameraMode::Geodesic, |this| {
                            this.child(
                                div()
                                    .flex()
                                    .gap(px(6.0))
                                    .child(
                                        Button::new("geo-play")
                                            .xsmall()
                                            .when(app.camera.geo.playing, |b| b.primary())
                                            .label(if app.camera.geo.playing {
                                                "Pause géo (P)"
                                            } else {
                                                "Lecture géo (P)"
                                            })
                                            .on_click(cx.listener(|this, _, _, cx| {
                                                this.camera.geo.playing = !this.camera.geo.playing;
                                                cx.notify();
                                            })),
                                    )
                                    .child(
                                        Button::new("geo-circ")
                                            .xsmall()
                                            .label("Circulariser (C)")
                                            .on_click(cx.listener(|this, _, _, cx| {
                                                this.camera.geo.circularize(
                                                    this.settings.metric,
                                                    this.settings.spin as f64,
                                                );
                                                this.camera.reset_accum();
                                                cx.notify();
                                            })),
                                    ),
                            )
                        })
                        .child(section_row(
                            "Qualité",
                            p.muted,
                            div()
                                .flex()
                                .flex_wrap()
                                .gap(px(4.0))
                                .child(qual_btn(QualityPreset::Auto, s.quality, cx))
                                .child(qual_btn(QualityPreset::Low, s.quality, cx))
                                .child(qual_btn(QualityPreset::Medium, s.quality, cx))
                                .child(qual_btn(QualityPreset::High, s.quality, cx))
                                .child(qual_btn(QualityPreset::Ultra, s.quality, cx))
                                .child(qual_btn(QualityPreset::Extreme, s.quality, cx)),
                        )),
                )
                // Exposition & Vitesse card
                .child(
                    glass_group(p)
                        .child(stepper_row(
                            &format!("Exposition ({:+.1} EV)", s.expo_ev()),
                            "expo",
                            p.fg_soft,
                            cx.listener(|this, _, _, cx| {
                                let ev = this.settings.expo_ev() - 0.5;
                                this.settings.set_expo_ev(ev);
                                cx.notify();
                            }),
                            cx.listener(|this, _, _, cx| {
                                let ev = this.settings.expo_ev() + 0.5;
                                this.settings.set_expo_ev(ev);
                                cx.notify();
                            }),
                            None,
                        ))
                        .child(stepper_row(
                            &format!("Vitesse ({:.1}×)", s.speed),
                            "speed",
                            p.fg_soft,
                            cx.listener(|this, _, _, cx| {
                                this.settings.speed = (this.settings.speed - 0.25).clamp(0.0, 3.0);
                                cx.notify();
                            }),
                            cx.listener(|this, _, _, cx| {
                                this.settings.speed = (this.settings.speed + 0.25).clamp(0.0, 3.0);
                                cx.notify();
                            }),
                            None,
                        )),
                )
                // Toggles essentiels card
                .child(
                    glass_group(p)
                        .child(toggle_row("Effet Doppler / Beaming", "sw-doppler", s.doppler, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                            this.settings.doppler = *v;
                            this.camera.reset_accum();
                            cx.notify();
                        })))
                        .child(toggle_row("Bloom HDR", "sw-bloom", s.bloom_on, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                            this.settings.bloom_on = *v;
                            cx.notify();
                        })))
                        .child(toggle_row("Pellicule surexposée (Cinéma)", "sw-film-burn", s.film_burn, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                            this.settings.film_burn = *v;
                            cx.notify();
                        })))
                        .child(toggle_row("Lumière volumétrique (GPU puissant)", "sw-gas-glow", s.gas_glow, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                            this.settings.gas_glow = *v;
                            this.camera.reset_accum();
                            cx.notify();
                        })))
                        .child(toggle_row("Son (U)", "sw-sound", s.sound, p.fg_soft, cx.listener(|this, _: &bool, _, cx| this.toggle_sound(cx))))
                        .child(toggle_row("Orgue", "sw-organ", s.sound && s.organ, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                            // Asking for the organ turns the sound on.
                            this.settings.organ = *v;
                            this.settings.sound |= *v;
                            cx.notify();
                        })))
                        .child(stepper_row(
                            &format!("Volume ({:.0} %)", 100.0 * s.sound_volume),
                            "volume",
                            p.fg_soft,
                            cx.listener(|this, _, _, cx| {
                                this.settings.sound_volume = (this.settings.sound_volume - 0.1).max(0.0);
                                cx.notify();
                            }),
                            cx.listener(|this, _, _, cx| {
                                this.settings.sound_volume = (this.settings.sound_volume + 0.1).min(1.0);
                                cx.notify();
                            }),
                            None,
                        ))
                        .child(toggle_row("Étoiles", "sw-stars", s.stars, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                            this.settings.stars = *v;
                            this.camera.reset_accum();
                            cx.notify();
                        })))
                        .child(toggle_row("Piliers de la Création (fiction)", "sw-pillars", s.stars && s.pillars, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                            // They are part of the sky, and bring it back.
                            this.settings.pillars = *v;
                            this.settings.stars |= *v;
                            this.camera.reset_accum();
                            cx.notify();
                        })))
                        .child(toggle_row("Comparaison côte à côte", "sw-compare", s.compare, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                            this.settings.compare = *v;
                            this.camera.reset_accum();
                            cx.notify();
                        }))),
                )
        })
        .when(tab == OptionsTab::Advanced, |this| {
            this.child(
                glass_group(p)
                    .child(toggle_row("Cache de rayons GPU", "sw-raycache", s.ray_cache, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        this.settings.ray_cache = *v;
                        this.camera.reset_accum();
                        cx.notify();
                    })))
                    .child(toggle_row("Lentille gravitationnelle", "sw-lens", s.lensing, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        this.settings.lensing = *v;
                        this.camera.reset_accum();
                        cx.notify();
                    })))
                    .child(toggle_row("Étoiles ponctuelles (E1)", "sw-pstars", s.point_stars != 0, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        this.settings.point_stars = if *v { 1 } else { 0 };
                        this.camera.reset_accum();
                        cx.notify();
                    })))
                    .child(toggle_row("Sonde en orbite (E6)", "sw-probe", s.probe, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        this.settings.probe = *v;
                        if *v {
                            this.leave_wormhole();
                            this.leave_planet();
                        }
                        this.camera.reset_accum();
                        cx.notify();
                    })))
                    .child(toggle_row("Planète océan (E6)", "sw-planet", s.planet_visible() && s.world == World::Ocean, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        this.show_planet(*v, World::Ocean, cx);
                    })))
                    .child(toggle_row("Planète de glace", "sw-ice", s.planet_visible() && s.world == World::Ice, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        this.show_planet(*v, World::Ice, cx);
                    })))
                    .child(toggle_row("Planète de sable", "sw-sand", s.planet_visible() && s.world == World::Sand, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        this.show_planet(*v, World::Sand, cx);
                    })))
                    .child(toggle_row("Trou de ver (E6)", "sw-worm", s.worm_visible(), p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        if *v {
                            this.leave_planet();
                            this.settings.worm = true;
                            this.settings.probe = false;
                        } else {
                            this.leave_wormhole();
                        }
                        this.camera.reset_accum();
                        cx.notify();
                    })))
                    .when(s.probe || s.planet_visible(), |this| {
                        this.child(stepper_row(
                            &format!("Rayon d'orbite ({:.1} Rs)", s.probe_r),
                            "probe-r",
                            p.fg_soft,
                            cx.listener(|this, _, _, cx| {
                                this.settings.probe_r = (this.settings.probe_r - 1.0).clamp(4.0, 30.0);
                                this.camera.reset_accum();
                                cx.notify();
                            }),
                            cx.listener(|this, _, _, cx| {
                                this.settings.probe_r = (this.settings.probe_r + 1.0).clamp(4.0, 30.0);
                                this.camera.reset_accum();
                                cx.notify();
                            }),
                            None,
                        ))
                        .child(stepper_row(
                            &format!("Inclinaison orbite ({:.0}°)", s.orbit_inclination()),
                            "probe-inc",
                            p.fg_soft,
                            cx.listener(|this, _, _, cx| {
                                this.settings.probe_inc = (this.settings.probe_inc - 10.0).clamp(0.0, 89.0);
                                this.camera.reset_accum();
                                cx.notify();
                            }),
                            cx.listener(|this, _, _, cx| {
                                this.settings.probe_inc = (this.settings.probe_inc + 10.0).clamp(0.0, 89.0);
                                this.camera.reset_accum();
                                cx.notify();
                            }),
                            None,
                        ))
                    })
                    .when(is_kerr, |this| {
                        this.child(toggle_row("Jets relativistes", "sw-jets", s.jets, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                            this.settings.jets = *v;
                            this.camera.reset_accum();
                            cx.notify();
                        })))
                        .child(toggle_row("Faisceaux 2×2 (E7)", "sw-bundles", s.bundles, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                            this.settings.bundles = *v;
                            this.camera.reset_accum();
                            cx.notify();
                        })))
                    }),
            )
            .child(
                glass_group(p)
                    .child(toggle_row("Adaptation d'exposition", "sw-expo-auto", s.expo_auto, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        this.settings.expo_auto = *v;
                        cx.notify();
                    })))
                    .child(toggle_row("Reflet étiré (cinéma)", "sw-ana", s.ana, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        this.settings.ana = *v;
                        cx.notify();
                    })))
                    .child(toggle_row("Reflets optiques (ghosts)", "sw-ghost", s.ghost, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        this.settings.ghost = *v;
                        cx.notify();
                    })))
                    .child(toggle_row("Aberration chromatique", "sw-ca", s.ca, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        this.settings.ca = *v;
                        cx.notify();
                    })))
                    .child(toggle_row("Vignettage", "sw-vig", s.vig, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        this.settings.vig = *v;
                        cx.notify();
                    })))
                    .child(toggle_row("Format cinéma 2.39:1", "sw-bars", s.cinema_bars, p.fg_soft, cx.listener(|this, v: &bool, _, cx| {
                        this.settings.cinema_bars = *v;
                        cx.notify();
                    }))),
            )
            .child(
                glass_group(p).child(stepper_row(
                    &format!("FOV ({:.0}°)", s.fov),
                    "fov",
                    p.fg_soft,
                    cx.listener(|this, _, _, cx| {
                        this.settings.fov = (this.settings.fov - 4.0).clamp(35.0, 80.0);
                        this.camera.reset_accum();
                        cx.notify();
                    }),
                    cx.listener(|this, _, _, cx| {
                        this.settings.fov = (this.settings.fov + 4.0).clamp(35.0, 80.0);
                        this.camera.reset_accum();
                        cx.notify();
                    }),
                    None,
                )),
            )
        })
}

fn glass_group(p: &GlassPalette) -> Div {
    div()
        .px(px(11.0))
        .py(px(9.0))
        .rounded(px(14.0))
        .bg(p.chip)
        .border_1()
        .border_color(p.divider)
        .flex()
        .flex_col()
        .gap(px(8.0))
}

fn section_row(label: &str, muted: Hsla, content: impl IntoElement) -> Div {
    div()
        .flex()
        .flex_col()
        .gap(px(5.0))
        .child(div().text_xs().text_color(muted).child(label.to_string()))
        .child(content)
}

fn toggle_row(
    label: &str,
    id: &'static str,
    checked: bool,
    fg_soft: Hsla,
    on_click: impl Fn(&bool, &mut Window, &mut App) + 'static,
) -> Div {
    div()
        .flex()
        .items_center()
        .justify_between()
        .child(div().text_xs().text_color(fg_soft).child(label.to_string()))
        .child(Switch::new(id).checked(checked).on_click(on_click))
}

fn stepper_row(
    label: &str,
    id: &'static str,
    fg_soft: Hsla,
    on_minus: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    on_plus: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    extra: Option<Button>,
) -> Div {
    div()
        .flex()
        .items_center()
        .justify_between()
        .child(div().text_xs().text_color(fg_soft).child(label.to_string()))
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(4.0))
                .child(Button::new((id, 0usize)).xsmall().label("−").on_click(on_minus))
                .child(Button::new((id, 1usize)).xsmall().label("+").on_click(on_plus))
                .when_some(extra, |d, b| d.child(b)),
        )
}

fn preset_btn(preset: BlackHolePreset, cx: &mut Context<GargantuaApp>) -> Button {
    Button::new(("preset", preset as usize))
        .xsmall()
        .label(preset.label())
        .on_click(cx.listener(move |this, _, _, cx| {
            this.apply_preset(preset, cx);
        }))
}

fn sun_activity_btn(label: &'static str, level: u8, current: u8, cx: &mut Context<GargantuaApp>) -> Button {
    Button::new(("sun-activity", level as usize))
        .xsmall()
        .label(label)
        .when(current == level, |b| b.primary())
        .on_click(cx.listener(move |this, _, _, cx| {
            this.settings.sun_activity = level;
            this.camera.reset_accum();
            cx.notify();
        }))
}

fn tonemap_btn(
    mode: ToneMap,
    current: ToneMap,
    cx: &mut Context<GargantuaApp>,
) -> Button {
    Button::new(("tm", mode as usize))
        .xsmall()
        .label(mode.label())
        .when(current == mode, |b| b.primary())
        .on_click(cx.listener(move |this, _, _, cx| {
            this.settings.tonemap = mode;
            cx.notify();
        }))
}

fn cam_btn(
    label: &'static str,
    mode: CameraMode,
    current: CameraMode,
    cx: &mut Context<GargantuaApp>,
) -> Button {
    Button::new(("cam", mode as usize))
        .xsmall()
        .label(label)
        .when(current == mode, |b| b.primary())
        .on_click(cx.listener(move |this, _, _, cx| {
            let now_ms = this.viewport.borrow().now_ms();
            this.camera.set_mode(&mut this.settings, mode, now_ms);
            cx.notify();
        }))
}

fn qual_btn(
    preset: QualityPreset,
    current: QualityPreset,
    cx: &mut Context<GargantuaApp>,
) -> Button {
    Button::new(("qual", preset as usize))
        .xsmall()
        .label(preset.label())
        .when(current == preset, |b| b.primary())
        .on_click(cx.listener(move |this, _, _, cx| {
            this.settings.quality = preset;
            this.pilot.reset();
            this.camera.reset_accum();
            cx.notify();
        }))
}
