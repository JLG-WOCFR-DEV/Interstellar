use bytemuck::{Pod, Zeroable};
use gargantua_core::{
    ImageStyle, PLANET_RADIUS, RenderState, ShipView, WORM_AZIM, WORM_DIST, WORM_THROAT, World, disk_spin_constants,
};

/// Matches `struct U` in `shaders/wgsl/scene.wgsl` (12 × vec4f = 192 bytes).
#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct SceneUniform {
    pub res_time_steps: [f32; 4],
    pub cam_pos_focal: [f32; 4],
    pub rot0_sky: [f32; 4],
    pub rot1_physx: [f32; 4],
    pub rot2_physy: [f32; 4],
    pub jitter_pad: [f32; 4],
    pub beta_pad: [f32; 4],
    pub flags: [f32; 4],
    pub stars: [f32; 4],
    pub probe: [f32; 4],
    pub disk_spin: [f32; 4],
    pub eye: [f32; 4],
}

const _: () = assert!(std::mem::size_of::<SceneUniform>() == 192);

/// Matches `struct Ship` in `shaders/wgsl/ship.wgsl`.
#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct ShipUniform {
    place: [f32; 4],
    ahead: [f32; 4],
    above: [f32; 4],
    light: [f32; 4],
    lean: [f32; 4],
}

impl From<&ShipView> for ShipUniform {
    fn from(ship: &ShipView) -> Self {
        let with = |[x, y, z]: [f32; 3], w| [x, y, z, w];
        // Its lamps against the scene around: the disk burns, the ocean does not.
        let (lamps, over) = if ship.ocean { (1.2, 2.0) } else { (4.0, 1.0) };
        Self {
            place: with(ship.pos, ship.size),
            ahead: with(ship.ahead, ship.turn),
            above: with(ship.above, ship.clock),
            light: [lamps, lamps, lamps, over],
            lean: with(ship.lean, if ship.left { 1.0 } else { 0.0 }),
        }
    }
}

impl SceneUniform {
    #[allow(clippy::too_many_arguments)]
    pub fn from_state(
        state: &RenderState,
        target_w: u32,
        target_h: u32,
        table_ready: bool,
        point_sky_ready: bool,
        diff_tex_width: u32,
    ) -> Self {
        let pixel_angle = 2.0 / (state.focal * (target_h.max(8) as f32)).max(1.0);
        let min_area = pixel_angle * pixel_angle / 100.0;
        let spin = state.spin;
        Self {
            res_time_steps: [
                target_w as f32,
                target_h as f32,
                state.disk_time,
                state.steps,
            ],
            cam_pos_focal: [
                state.cam_pos[0],
                state.cam_pos[1],
                state.cam_pos[2],
                state.focal,
            ],
            rot0_sky: [
                state.cam_rot[0],
                state.cam_rot[1],
                state.cam_rot[2],
                state.sky_gain,
            ],
            rot1_physx: [
                state.cam_rot[3],
                state.cam_rot[4],
                state.cam_rot[5],
                // At the Sun, which never bends light: its activity.
                if state.sun {
                    state.sun_options[0]
                } else if state.lensing {
                    1.0
                } else {
                    0.0
                },
            ],
            rot2_physy: [
                state.cam_rot[6],
                state.cam_rot[7],
                state.cam_rot[8],
                if state.doppler { 1.0 } else { 0.0 },
            ],
            // At the Sun, no metric: its loops and its corona instead.
            jitter_pad: if state.sun {
                [state.jx, state.jy, state.sun_options[1], state.sun_options[2]]
            } else {
                [state.jx, state.jy, if state.kerr { 1.0 } else { 0.0 }, if state.nebula { state.infrared } else { spin }]
            },
            beta_pad: if state.sun {
                state.sun_events[1]
            } else {
                [
                    state.beta[0],
                    state.beta[1],
                    state.beta[2],
                    if state.jets { 1.0 } else { 0.0 },
                ]
            },
            flags: [
                if state.compare { 1.0 } else { 0.0 },
                if state.bundles { 1.0 } else { 0.0 },
                if state.style == ImageStyle::Physics { 0.0 } else { 1.0 },
                if table_ready { 1.0 } else { 0.0 },
            ],
            stars: [
                if state.stars && state.point_stars != 0 && point_sky_ready {
                    1.0
                } else {
                    0.0
                },
                diff_tex_width as f32,
                if state.point_stars == 2 { 1.0 } else { 0.0 },
                min_area,
            ],
            // Wormhole: camera side (3 the hole's space, 4/5 the chart),
            // mouth distance and azimuth, throat radius.
            probe: if state.sun {
                state.sun_events[2]
            } else if !state.probe && state.burst[0] < 0.0 {
                state.burst
            } else if state.worm != 0 {
                [state.worm as f32, WORM_DIST, WORM_AZIM, WORM_THROAT]
            } else {
                [
                    if state.planet {
                        // planetOn, iceOn and sandOn in scene.wgsl.
                        match state.world {
                            World::Ocean => 2.0,
                            World::Ice => 2.25,
                            World::Sand => 2.45,
                        }
                    } else if state.probe {
                        1.0
                    } else {
                        0.0
                    },
                    state.probe_r,
                    state.probe_inc.to_radians(),
                    // Body radius (Rs).
                    if state.planet { PLANET_RADIUS } else { 0.3 },
                ]
            },
            // At the Sun: its events (sun_events), the scheduled flare, the
            // one asked for and the arches' eruption.
            disk_spin: if state.sun { state.sun_events[0] } else { disk_spin_constants(spin) },
            eye: state.eye,
        }
    }
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct Vec4Uniform(pub [f32; 4]);
