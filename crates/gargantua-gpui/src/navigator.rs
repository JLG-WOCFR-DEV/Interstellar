//! Destination menu: a pill naming where the camera is, with steps to the
//! previous and next places, over a panel of picture cards, and under it the
//! shots of the place. The web editions have the same one (web/navigator.js).

use std::sync::Arc;

use gargantua_core::{DESTINATIONS, Destination, Shot};
use gpui_kit::{
    component::{Icon, IconName},
    prelude::FluentBuilder,
    *,
};

use crate::{
    GargantuaApp,
    ui::{GlassPalette, block_canvas_input},
};

/// Width under which the pill leaves the top bar for a row of its own.
const NARROW: f32 = 1040.0;
const CARD: Size<f32> = Size {
    width: 196.0,
    height: 150.0,
};

pub struct Navigator {
    /// Card under the keyboard while the panel is open.
    pub open: Option<usize>,
    /// Shot the camera is at, until it is moved by hand.
    pub shot: Option<&'static Shot>,
    /// Shot taken last at this place.
    pub last: Option<&'static Shot>,
    pictures: Vec<Arc<Image>>,
}

impl Navigator {
    pub fn new() -> Self {
        Self {
            open: None,
            shot: None,
            last: None,
            pictures: DESTINATIONS
                .iter()
                .map(|d| Arc::new(Image::from_bytes(ImageFormat::Webp, picture(d.id).to_vec())))
                .collect(),
        }
    }

    pub fn toggle(&mut self, here: &Destination) {
        self.open = match self.open {
            Some(_) => None,
            None => Some(index(here)),
        };
    }

    /// Moves the keyboard to the next card, or the previous one, going round.
    pub fn select(&mut self, back: bool) {
        if let Some(i) = self.open {
            self.open = Some(index(DESTINATIONS[i].step(back)));
        }
    }
}

fn picture(id: &str) -> &'static [u8] {
    match id {
        "planet" => include_bytes!("../../../assets/destinations/planet.webp"),
        "ice" => include_bytes!("../../../assets/destinations/ice.webp"),
        "sand" => include_bytes!("../../../assets/destinations/sand.webp"),
        "sun" => include_bytes!("../../../assets/destinations/sun.webp"),
        "nebula" => include_bytes!("../../../assets/destinations/nebula.webp"),
        _ => include_bytes!("../../../assets/destinations/gargantua.webp"),
    }
}

fn tint(id: &str) -> Hsla {
    match id {
        "planet" => hsla(0.565, 0.94, 0.68, 1.0),
        "ice" => hsla(0.555, 0.30, 0.84, 1.0),
        "sand" => hsla(0.075, 0.62, 0.70, 1.0),
        "sun" => hsla(0.107, 1.0, 0.68, 1.0),
        "nebula" => hsla(0.514, 0.60, 0.60, 1.0),
        _ => hsla(0.095, 0.88, 0.67, 1.0),
    }
}

fn index(place: &Destination) -> usize {
    DESTINATIONS.iter().position(|d| d.id == place.id).unwrap_or(0)
}

pub fn render(
    app: &GargantuaApp,
    p: &GlassPalette,
    window: &Window,
    cx: &mut Context<GargantuaApp>,
) -> impl IntoElement {
    let here = Destination::current(&app.settings);
    let open = app.navigator.open;
    let top = if f32::from(window.viewport_size().width) < NARROW {
        72.0
    } else {
        20.0
    };

    div()
        .absolute()
        .top(px(top))
        .left_0()
        .right_0()
        .flex()
        .flex_col()
        .items_center()
        .gap(px(8.0))
        .child(block_canvas_input(
            div()
                .p(px(4.0))
                .rounded(px(999.0))
                .bg(p.bg)
                .border_1()
                .border_color(p.border)
                .shadow_lg()
                .flex()
                .items_center()
                .gap(px(2.0))
                .child(step_button("nav-prev", IconName::ChevronLeft, here.step(true), p, cx))
                .child(
                    div()
                        .id("nav-here")
                        .pl(px(3.0))
                        .pr(px(10.0))
                        .py(px(2.0))
                        .rounded(px(999.0))
                        .cursor_pointer()
                        .flex()
                        .items_center()
                        .gap(px(10.0))
                        .when(open.is_some(), |d| d.bg(p.chip))
                        .hover(|d| d.bg(p.divider))
                        .on_click(cx.listener(|this, _, _, cx| this.toggle_navigator(cx)))
                        .child(
                            img(app.navigator.pictures[index(here)].clone())
                                .size(px(32.0))
                                .rounded(px(16.0))
                                .border_1()
                                .border_color(tint(here.id))
                                .object_fit(ObjectFit::Cover),
                        )
                        .child(
                            div()
                                .min_w(px(96.0))
                                .text_sm()
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(p.fg)
                                .child(here.name),
                        )
                        .child(
                            Icon::new(if open.is_some() {
                                IconName::ChevronUp
                            } else {
                                IconName::ChevronDown
                            })
                            .size(px(16.0))
                            .text_color(p.muted),
                        ),
                )
                .child(step_button("nav-next", IconName::ChevronRight, here.step(false), p, cx)),
        ))
        .when_some(open, |this, selected| {
            let cards: Vec<_> = DESTINATIONS
                .iter()
                .enumerate()
                .map(|(i, place)| card(app, place, i == selected, place.id == here.id, p, cx))
                .collect();
            // One row, or two of half the places: cards, gaps of 10, padding and border.
            let row = |n: usize| px(n as f32 * (CARD.width + 10.0) + 14.0);
            let whole = row(DESTINATIONS.len());
            let wide = if window.viewport_size().width >= whole { whole } else { row(DESTINATIONS.len().div_ceil(2)) };
            this.child(block_canvas_input(
                div()
                    .p(px(10.0))
                    .max_w(wide)
                    .rounded(px(26.0))
                    .bg(p.bg_strong)
                    .border_1()
                    .border_color(p.border)
                    .shadow_lg()
                    .flex()
                    .flex_wrap()
                    .justify_center()
                    .gap(px(10.0))
                    .children(cards),
            ))
        })
        .when(open.is_none(), |this| {
            let shots: Vec<_> = Shot::here(&app.settings).map(|s| shot(app, s, p, cx)).collect();
            this.child(block_canvas_input(
                div().flex().flex_wrap().justify_center().gap(px(4.0)).children(shots),
            ))
        })
}

fn shot(
    app: &GargantuaApp,
    shot: &'static Shot,
    p: &GlassPalette,
    cx: &mut Context<GargantuaApp>,
) -> impl IntoElement + use<> {
    let tint = tint(shot.place);
    let on = shot.is_on(&app.settings);
    let current = app.navigator.shot == Some(shot) || on;
    div()
        .id(shot.id)
        .px(px(13.0))
        .h(px(30.0))
        .rounded(px(999.0))
        .border_1()
        .border_color(if current { tint } else { hsla(0.0, 0.0, 0.0, 0.0) })
        .bg(hsla(0.64, 0.27, 0.04, 0.66))
        .cursor_pointer()
        .flex()
        .items_center()
        .text_xs()
        .font_weight(FontWeight::MEDIUM)
        .text_color(if current { tint } else { p.fg_soft })
        .hover(|d| d.bg(hsla(0.64, 0.17, 0.14, 0.72)))
        .on_click(cx.listener(move |this, _, _, cx| this.shoot(shot, cx)))
        // A way of seeing has a light, on or off.
        .when(shot.is_toggle(), |this| {
            let color = if on { tint } else { p.fg_soft };
            this.child(div().mr(px(6.0)).size(px(7.0)).rounded(px(999.0)).border_1().border_color(color).when(on, |d| d.bg(tint)))
        })
        .child(shot.name)
}

fn step_button(
    id: &'static str,
    icon: IconName,
    to: &'static Destination,
    p: &GlassPalette,
    cx: &mut Context<GargantuaApp>,
) -> impl IntoElement + use<> {
    div()
        .id(id)
        .w(px(32.0))
        .h(px(36.0))
        .rounded(px(999.0))
        .cursor_pointer()
        .flex()
        .items_center()
        .justify_center()
        .hover(|d| d.bg(p.divider))
        .on_click(cx.listener(move |this, _, _, cx| this.travel(to, cx)))
        .child(Icon::new(icon).size(px(16.0)).text_color(p.fg_soft))
}

fn card(
    app: &GargantuaApp,
    place: &'static Destination,
    selected: bool,
    current: bool,
    p: &GlassPalette,
    cx: &mut Context<GargantuaApp>,
) -> impl IntoElement + use<> {
    let tint = tint(place.id);
    let radius = px(17.0);
    let edge = if selected || current { tint } else { p.border };
    div()
        .id(place.id)
        .relative()
        .w(px(CARD.width))
        .h(px(CARD.height))
        .rounded(radius)
        .cursor_pointer()
        .on_click(cx.listener(move |this, _, _, cx| this.travel(place, cx)))
        .child(
            img(app.navigator.pictures[index(place)].clone())
                .absolute()
                .inset_0()
                .size_full()
                .rounded(radius)
                .object_fit(ObjectFit::Cover),
        )
        .child(
            div()
                .absolute()
                .inset_0()
                .p(px(14.0))
                .rounded(radius)
                .border(px(if selected { 2.0 } else { 1.0 }))
                .border_color(edge)
                .hover(move |d| d.border_color(tint))
                .bg(linear_gradient(
                    180.0,
                    linear_color_stop(hsla(0.63, 0.4, 0.03, 0.0), 0.38),
                    linear_color_stop(hsla(0.63, 0.4, 0.03, 0.86), 0.84),
                ))
                .flex()
                .flex_col()
                .justify_end()
                .gap(px(2.0))
                .child(
                    div()
                        .text_sm()
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(p.fg)
                        .child(place.name),
                )
                .child(div().text_xs().text_color(p.fg_soft).child(place.tagline)),
        )
        .when(current, |this| {
            this.child(
                div()
                    .absolute()
                    .top(px(11.0))
                    .left(px(11.0))
                    .px(px(9.0))
                    .py(px(2.0))
                    .rounded(px(999.0))
                    .bg(tint)
                    .text_xs()
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(rgb(0x0b0c11))
                    .child("Vous êtes ici"),
            )
        })
}
