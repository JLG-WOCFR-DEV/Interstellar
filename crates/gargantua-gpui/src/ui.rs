use gargantua_core::{CameraMode, ImageStyle, Metric, QualityPreset, RENDER_VER};
use gpui_kit::{
    component::{Sizable, button::*, switch::Switch},
    prelude::FluentBuilder,
    *,
};

use crate::{GargantuaApp, OptionsTab};

pub fn render_overlay(app: &GargantuaApp, cx: &mut Context<GargantuaApp>) -> impl IntoElement {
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
    drop(vp);

    let bg_panel = hsla(0.0, 0.0, 0.05, 0.84);
    let border_col = hsla(0.0, 0.0, 1.0, 0.14);
    let muted = hsla(0.0, 0.0, 0.72, 1.0);
    let accent = hsla(0.09, 0.85, 0.62, 1.0);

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
        // Comparison vertical split line & labels
        .when(s.compare, |this| {
            this.child(
                div()
                    .absolute()
                    .top_0()
                    .bottom_0()
                    .left(relative(0.5))
                    .w(px(1.0))
                    .bg(hsla(0.0, 0.0, 1.0, 0.35)),
            )
            .child(
                div()
                    .absolute()
                    .top(px(58.0))
                    .left_0()
                    .right_0()
                    .flex()
                    .justify_around()
                    .child(
                        div()
                            .px(px(10.0))
                            .py(px(4.0))
                            .rounded(px(6.0))
                            .bg(bg_panel)
                            .border_1()
                            .border_color(border_col)
                            .text_xs()
                            .text_color(rgb(0xf4f4f5))
                            .child("Schwarzschild (a★ = 0)"),
                    )
                    .child(
                        div()
                            .px(px(10.0))
                            .py(px(4.0))
                            .rounded(px(6.0))
                            .bg(bg_panel)
                            .border_1()
                            .border_color(border_col)
                            .text_xs()
                            .text_color(accent)
                            .child(format!("Kerr (a★ = {:.3})", s.spin)),
                    ),
            )
        })
        // Top bar
        .child(
            div()
                .w_full()
                .px(px(14.0))
                .py(px(12.0))
                .flex()
                .items_center()
                .justify_between()
                .child(
                    div()
                        .px(px(12.0))
                        .py(px(6.0))
                        .rounded(px(10.0))
                        .bg(bg_panel)
                        .border_1()
                        .border_color(border_col)
                        .flex()
                        .items_center()
                        .gap(px(10.0))
                        .child(
                            div()
                                .text_sm()
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(rgb(0xfafafa))
                                .child("Gargantua"),
                        )
                        .child(
                            div()
                                .text_xs()
                                .text_color(muted)
                                .child(format!("Rust · GPUI Fast · WebGPU · {RENDER_VER}")),
                        )
                        .when(!assets_ready, |this| {
                            this.child(
                                div()
                                    .text_xs()
                                    .text_color(accent)
                                    .child("Cuisson ciel HYG & tables…"),
                            )
                        }),
                )
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(8.0))
                        .child(
                            Button::new("btn-interstellar")
                                .small()
                                .label("Interstellar")
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.apply_interstellar(cx);
                                })),
                        )
                        .child(
                            Button::new("btn-pause")
                                .small()
                                .label(if s.paused { "Lecture" } else { "Pause" })
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.toggle_pause(cx);
                                })),
                        )
                        .child(
                            Button::new("btn-hud")
                                .small()
                                .label("HUD (H)")
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.show_perf_hud = !this.show_perf_hud;
                                    cx.notify();
                                })),
                        )
                        .child(
                            Button::new("btn-options")
                                .small()
                                .primary()
                                .label(if app.menu_open { "Fermer" } else { "Options (O)" })
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.menu_open = !this.menu_open;
                                    cx.notify();
                                })),
                        ),
                ),
        )
        // Error banner if GPU init failed
        .when_some(init_error, |this, err| {
            this.child(
                div()
                    .mx_auto()
                    .px(px(16.0))
                    .py(px(10.0))
                    .rounded(px(10.0))
                    .bg(hsla(0.0, 0.72, 0.35, 0.92))
                    .border_1()
                    .border_color(hsla(0.0, 0.8, 0.6, 0.6))
                    .text_sm()
                    .text_color(rgb(0xffffff))
                    .child(err),
            )
        })
        // Options drawer (right side)
        .when(app.menu_open, |this| {
            this.child(render_options_panel(app, cx, bg_panel, border_col, muted, accent, is_kerr))
        })
        // Bottom HUDs (perf HUD + camera HUD + toast)
        .child(
            div()
                .w_full()
                .px(px(14.0))
                .py(px(12.0))
                .flex()
                .items_end()
                .justify_between()
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(8.0))
                        .when(app.show_perf_hud, |this| {
                            let bake_str = match (tables_ms, sky_ms) {
                                (Some(tm), Some(sm)) => {
                                    format!("Tables {:.0} ms · Ciel HYG {:.0} ms", tm, sm)
                                }
                                (Some(tm), None) => format!("Tables {:.0} ms · Ciel en cours…", tm),
                                _ => "Préparation…".into(),
                            };
                            let med_str = app
                                .pilot
                                .median_ms
                                .map(|m| format!("{m:.1} ms"))
                                .unwrap_or_else(|| "—".into());
                            this.child(
                                div()
                                    .px(px(12.0))
                                    .py(px(8.0))
                                    .rounded(px(10.0))
                                    .bg(bg_panel)
                                    .border_1()
                                    .border_color(border_col)
                                    .text_xs()
                                    .text_color(rgb(0xe4e4e7))
                                    .child(format!(
                                        "FPS         {fps:.1}\nScène       {sw} × {sh} ({:.2}×)\nIntervalle  {med_str}\nCache       {cache_status}\nCuisson     {bake_str}",
                                        app.pilot.scale
                                    )),
                            )
                        })
                        .when(s.cam == CameraMode::Geodesic || s.cam == CameraMode::Free, |this| {
                            let hud_text = if s.cam == CameraMode::Geodesic {
                                app.camera.geodesic_hud(s)
                            } else {
                                app.camera.free_hud(s)
                            };
                            this.child(
                                div()
                                    .px(px(12.0))
                                    .py(px(8.0))
                                    .rounded(px(10.0))
                                    .bg(bg_panel)
                                    .border_1()
                                    .border_color(border_col)
                                    .text_xs()
                                    .text_color(rgb(0xe4e4e7))
                                    .child(hud_text),
                            )
                        }),
                )
                .when_some(app.toast_text.clone(), |this, msg| {
                    this.child(
                        div()
                            .px(px(14.0))
                            .py(px(7.0))
                            .rounded(px(999.0))
                            .bg(bg_panel)
                            .border_1()
                            .border_color(accent)
                            .text_xs()
                            .text_color(rgb(0xfafafa))
                            .child(msg),
                    )
                })
                .child(
                    div()
                        .px(px(10.0))
                        .py(px(5.0))
                        .rounded(px(8.0))
                        .bg(bg_panel)
                        .border_1()
                        .border_color(border_col)
                        .text_xs()
                        .text_color(muted)
                        .child("Glisser: orbiter · Molette: zoom · K: métrique · I: Interstellar · ?: aide"),
                ),
        )
        // Shortcuts modal
        .when(app.show_shortcuts, |this| {
            this.child(
                div()
                    .absolute()
                    .inset_0()
                    .flex()
                    .items_center()
                    .justify_center()
                    .bg(hsla(0.0, 0.0, 0.0, 0.55))
                    .child(
                        div()
                            .w(px(380.0))
                            .p(px(18.0))
                            .rounded(px(12.0))
                            .bg(rgb(0x111114))
                            .border_1()
                            .border_color(border_col)
                            .flex()
                            .flex_col()
                            .gap(px(8.0))
                            .child(
                                div()
                                    .flex()
                                    .justify_between()
                                    .items_center()
                                    .child(
                                        div()
                                            .text_sm()
                                            .font_weight(FontWeight::SEMIBOLD)
                                            .text_color(rgb(0xfafafa))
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
                                    .text_color(rgb(0xd4d4d8))
                                    .child(
                                        "K          Basculer Schwarzschild / Kerr\n\
                                         B          Comparaison côte à côte\n\
                                         I          Preset Interstellar\n\
                                         R          Réinitialiser la caméra\n\
                                         F / G      Caméra libre / géodésique\n\
                                         P / C      Lecture géodésique / Circulariser\n\
                                         O          Ouvrir/fermer Options\n\
                                         H          Afficher/masquer le HUD perf\n\
                                         Espace     Pause / Lecture\n\
                                         Échap      Fermer les panneaux",
                                    ),
                            ),
                    ),
            )
        })
}

fn render_options_panel(
    app: &GargantuaApp,
    cx: &mut Context<GargantuaApp>,
    bg_panel: Hsla,
    border_col: Hsla,
    muted: Hsla,
    accent: Hsla,
    is_kerr: bool,
) -> impl IntoElement {
    let s = &app.settings;
    let tab = app.options_tab;

    div()
        .absolute()
        .top(px(56.0))
        .right(px(14.0))
        .w(px(310.0))
        .p(px(14.0))
        .rounded(px(12.0))
        .bg(bg_panel)
        .border_1()
        .border_color(border_col)
        .flex()
        .flex_col()
        .gap(px(10.0))
        // Tabs Essentiel / Avancé
        .child(
            div()
                .flex()
                .gap(px(6.0))
                .child(
                    Button::new("tab-essentiel")
                        .xsmall()
                        .label("Essentiel")
                        .when(tab == OptionsTab::Essential, |b| b.primary())
                        .on_click(cx.listener(|this, _, _, cx| {
                            this.options_tab = OptionsTab::Essential;
                            cx.notify();
                        })),
                )
                .child(
                    Button::new("tab-avance")
                        .xsmall()
                        .label("Avancé")
                        .when(tab == OptionsTab::Advanced, |b| b.primary())
                        .on_click(cx.listener(|this, _, _, cx| {
                            this.options_tab = OptionsTab::Advanced;
                            cx.notify();
                        })),
                ),
        )
        .when(tab == OptionsTab::Essential, |this| {
            this
                // Métrique
                .child(section_row(
                    "Métrique",
                    muted,
                    div()
                        .flex()
                        .gap(px(4.0))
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
                // Spin a*
                .when(is_kerr, |this| {
                    this.child(stepper_row(
                        &format!("Spin a★ ({:.3})", s.spin),
                        "spin",
                        muted,
                        accent,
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
                })
                // Style
                .child(section_row(
                    "Style",
                    muted,
                    div()
                        .flex()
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
                        ),
                ))
                // Caméra
                .child(section_row(
                    "Caméra",
                    muted,
                    div()
                        .flex()
                        .flex_wrap()
                        .gap(px(4.0))
                        .child(cam_btn("Orbitale", CameraMode::Orbit, s.cam, cx))
                        .child(cam_btn("Cinématique", CameraMode::Cinematic, s.cam, cx))
                        .child(cam_btn("Libre", CameraMode::Free, s.cam, cx))
                        .child(cam_btn("Géodésique", CameraMode::Geodesic, s.cam, cx)),
                ))
                // Qualité
                .child(section_row(
                    "Qualité",
                    muted,
                    div()
                        .flex()
                        .flex_wrap()
                        .gap(px(4.0))
                        .child(qual_btn(QualityPreset::Auto, s.quality, cx))
                        .child(qual_btn(QualityPreset::Low, s.quality, cx))
                        .child(qual_btn(QualityPreset::Medium, s.quality, cx))
                        .child(qual_btn(QualityPreset::High, s.quality, cx))
                        .child(qual_btn(QualityPreset::Ultra, s.quality, cx)),
                ))
                // Exposition EV
                .child(stepper_row(
                    &format!("Exposition ({:+.1} EV)", s.expo_ev()),
                    "expo",
                    muted,
                    accent,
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
                // Vitesse disque
                .child(stepper_row(
                    &format!("Vitesse ({:.1}×)", s.speed),
                    "speed",
                    muted,
                    accent,
                    cx.listener(|this, _, _, cx| {
                        this.settings.speed = (this.settings.speed - 0.25).clamp(0.0, 3.0);
                        cx.notify();
                    }),
                    cx.listener(|this, _, _, cx| {
                        this.settings.speed = (this.settings.speed + 0.25).clamp(0.0, 3.0);
                        cx.notify();
                    }),
                    None,
                ))
                // Toggles essentiels
                .child(toggle_row("Effet Doppler / Beaming", "sw-doppler", s.doppler, muted, cx.listener(|this, v: &bool, _, cx| {
                    this.settings.doppler = *v;
                    this.camera.reset_accum();
                    cx.notify();
                })))
                .child(toggle_row("Bloom HDR", "sw-bloom", s.bloom_on, muted, cx.listener(|this, v: &bool, _, cx| {
                    this.settings.bloom_on = *v;
                    cx.notify();
                })))
                .child(toggle_row("Étoiles", "sw-stars", s.stars, muted, cx.listener(|this, v: &bool, _, cx| {
                    this.settings.stars = *v;
                    this.camera.reset_accum();
                    cx.notify();
                })))
                .child(toggle_row("Comparaison côte à côte", "sw-compare", s.compare, muted, cx.listener(|this, v: &bool, _, cx| {
                    this.settings.compare = *v;
                    this.camera.reset_accum();
                    cx.notify();
                })))
        })
        .when(tab == OptionsTab::Advanced, |this| {
            this.child(toggle_row("Lentille gravitationnelle", "sw-lens", s.lensing, muted, cx.listener(|this, v: &bool, _, cx| {
                this.settings.lensing = *v;
                this.camera.reset_accum();
                cx.notify();
            })))
            .child(toggle_row("Étoiles ponctuelles (E1)", "sw-pstars", s.point_stars != 0, muted, cx.listener(|this, v: &bool, _, cx| {
                this.settings.point_stars = if *v { 1 } else { 0 };
                this.camera.reset_accum();
                cx.notify();
            })))
            .child(toggle_row("Sonde en orbite (E6)", "sw-probe", s.probe, muted, cx.listener(|this, v: &bool, _, cx| {
                this.settings.probe = *v;
                this.camera.reset_accum();
                cx.notify();
            })))
            .when(is_kerr, |this| {
                this.child(toggle_row("Jets relativistes", "sw-jets", s.jets, muted, cx.listener(|this, v: &bool, _, cx| {
                    this.settings.jets = *v;
                    this.camera.reset_accum();
                    cx.notify();
                })))
                .child(toggle_row("Faisceaux 2×2 (E7)", "sw-bundles", s.bundles, muted, cx.listener(|this, v: &bool, _, cx| {
                    this.settings.bundles = *v;
                    this.camera.reset_accum();
                    cx.notify();
                })))
            })
            .child(toggle_row("Adaptation d'exposition", "sw-expo-auto", s.expo_auto, muted, cx.listener(|this, v: &bool, _, cx| {
                this.settings.expo_auto = *v;
                cx.notify();
            })))
            .child(toggle_row("Flare anamorphique", "sw-ana", s.ana, muted, cx.listener(|this, v: &bool, _, cx| {
                this.settings.ana = *v;
                cx.notify();
            })))
            .child(toggle_row("Reflets optiques (ghosts)", "sw-ghost", s.ghost, muted, cx.listener(|this, v: &bool, _, cx| {
                this.settings.ghost = *v;
                cx.notify();
            })))
            .child(toggle_row("Aberration chromatique", "sw-ca", s.ca, muted, cx.listener(|this, v: &bool, _, cx| {
                this.settings.ca = *v;
                cx.notify();
            })))
            .child(toggle_row("Vignettage", "sw-vig", s.vig, muted, cx.listener(|this, v: &bool, _, cx| {
                this.settings.vig = *v;
                cx.notify();
            })))
            .child(toggle_row("Format cinéma 2.39:1", "sw-bars", s.cinema_bars, muted, cx.listener(|this, v: &bool, _, cx| {
                this.settings.cinema_bars = *v;
                cx.notify();
            })))
            .child(stepper_row(
                &format!("FOV ({:.0}°)", s.fov),
                "fov",
                muted,
                accent,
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
            ))
        })
}

fn section_row(label: &str, muted: Hsla, content: impl IntoElement) -> Div {
    div()
        .flex()
        .flex_col()
        .gap(px(4.0))
        .child(div().text_xs().text_color(muted).child(label.to_string()))
        .child(content)
}

fn toggle_row(
    label: &str,
    id: &'static str,
    checked: bool,
    muted: Hsla,
    on_click: impl Fn(&bool, &mut Window, &mut App) + 'static,
) -> Div {
    div()
        .flex()
        .items_center()
        .justify_between()
        .child(div().text_xs().text_color(muted).child(label.to_string()))
        .child(Switch::new(id).checked(checked).on_click(on_click))
}

fn stepper_row(
    label: &str,
    id: &'static str,
    muted: Hsla,
    _accent: Hsla,
    on_minus: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    on_plus: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    extra: Option<Button>,
) -> Div {
    div()
        .flex()
        .items_center()
        .justify_between()
        .child(div().text_xs().text_color(muted).child(label.to_string()))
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
