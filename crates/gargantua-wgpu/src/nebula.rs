//! The Pillars of Creation (nebula.wgsl): their volume, carved and lit on the
//! first visit, then the two passes of a picture: the matter, and over it, at the
//! whole size even in motion, the stars.

use std::cell::OnceCell;
use std::sync::{Arc, OnceLock};

use crate::lazy::LazyPipeline;
use crate::renderer::{HDR_FORMAT, bgl_sampler, bgl_tex_3d, bgl_tex_cube, bgl_uniform};
use crate::uniforms::SceneUniform;

const WGSL_NEBULA: &str = include_str!("../../../shaders/wgsl/nebula.wgsl");
/// Texels a side of the volume and of its noise.
const SIZE: u32 = 128;
const GRAIN: u32 = 64;
/// Rounds of evaporation.
const AGES: usize = 12;
/// Over the whole sphere, the cluster's and the young ones first.
const STARS: u32 = 9000;
const NEAR_STARS: u32 = 31;
/// Those only infrared shows, after the others.
const HIDDEN_STARS: u32 = 9000;
/// What nebula.wgsl reads of the uniform of the scene.
const VIEW: usize = 96;

/// The matter, then the stars.
pub(crate) struct Nebula {
    module: Arc<OnceLock<wgpu::ShaderModule>>,
    layout: wgpu::BindGroupLayout,
    pipelines: [LazyPipeline; 2],
    views: [wgpu::Buffer; 2],
    baked: OnceCell<Baked>,
}

/// The carved volume, and what reads it.
struct Baked {
    groups: [wgpu::BindGroup; 2],
    volume: wgpu::TextureView,
    grain: wgpu::TextureView,
    clamp: wgpu::Sampler,
    repeat: wgpu::Sampler,
}

fn module_of<'a>(device: &wgpu::Device, cell: &'a OnceLock<wgpu::ShaderModule>) -> &'a wgpu::ShaderModule {
    cell.get_or_init(|| {
        device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("gargantua_nebula"),
            source: wgpu::ShaderSource::Wgsl(WGSL_NEBULA.into()),
        })
    })
}

impl Nebula {
    pub fn new(device: &wgpu::Device, vs_mod: &wgpu::ShaderModule) -> Self {
        #[allow(clippy::arc_with_non_send_sync)]
        let module: Arc<OnceLock<wgpu::ShaderModule>> = Arc::default();
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("nebula_bgl"),
            entries: &[bgl_tex_3d(1), bgl_sampler(2), bgl_uniform(3), bgl_tex_3d(4), bgl_sampler(5)],
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("nebula_pl"),
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let make = |stars: bool| {
            let (device, layout, vs, module) =
                (device.clone(), pipeline_layout.clone(), vs_mod.clone(), Arc::clone(&module));
            LazyPipeline::new(move || {
                let module = module_of(&device, &module);
                let one = wgpu::BlendComponent {
                    src_factor: wgpu::BlendFactor::One,
                    dst_factor: wgpu::BlendFactor::One,
                    operation: wgpu::BlendOperation::Add,
                };
                device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                    label: Some(if stars { "nebula_stars" } else { "nebula" }),
                    layout: Some(&layout),
                    vertex: wgpu::VertexState {
                        module: if stars { module } else { &vs },
                        entry_point: Some(if stars { "vsStar" } else { "vs" }),
                        buffers: &[],
                        compilation_options: wgpu::PipelineCompilationOptions::default(),
                    },
                    fragment: Some(wgpu::FragmentState {
                        module,
                        entry_point: Some(if stars { "fsStar" } else { "fsNebula" }),
                        targets: &[Some(wgpu::ColorTargetState {
                            format: HDR_FORMAT,
                            blend: stars.then_some(wgpu::BlendState { color: one, alpha: one }),
                            write_mask: wgpu::ColorWrites::ALL,
                        })],
                        compilation_options: wgpu::PipelineCompilationOptions::default(),
                    }),
                    primitive: wgpu::PrimitiveState {
                        topology: if stars { wgpu::PrimitiveTopology::TriangleStrip } else { wgpu::PrimitiveTopology::TriangleList },
                        ..Default::default()
                    },
                    depth_stencil: None,
                    multisample: wgpu::MultisampleState::default(),
                    multiview_mask: None,
                    cache: None,
                })
            })
        };
        let pipelines = [make(false), make(true)];
        let views = ["nebula_view", "nebula_stars_view"].map(|label| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size: VIEW as u64,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        });
        Self { module, layout, pipelines, views, baked: OnceCell::new() }
    }

    pub fn pipelines(&self) -> [&LazyPipeline; 2] {
        self.pipelines.each_ref()
    }

    /// Asks for the pipelines; whether they are there.
    pub fn ready(&self, device: &wgpu::Device) -> bool {
        self.pipelines.iter().for_each(|p| p.start(device));
        self.pipelines.iter().all(|p| p.ready().is_some())
    }

    /// The matter, into `target`.
    pub fn draw_matter(
        &self,
        (device, queue): (&wgpu::Device, &wgpu::Queue),
        encoder: &mut wgpu::CommandEncoder,
        target: &wgpu::TextureView,
        view: &SceneUniform,
        ts: Option<wgpu::RenderPassTimestampWrites<'_>>,
    ) {
        let [group, _] = &self.baked.get_or_init(|| self.bake(device, queue)).groups;
        queue.write_buffer(&self.views[0], 0, &bytemuck::bytes_of(view)[..VIEW]);
        let mut pass = pass(encoder, "nebula_pass", target, wgpu::LoadOp::Clear(wgpu::Color::BLACK), ts);
        pass.set_pipeline(self.pipelines[0].get());
        pass.set_bind_group(0, group, &[]);
        pass.draw(0..3, 0..1);
    }

    /// The stars over `target`, `size` pixels large; without `sky`, those of the
    /// nebula alone.
    #[allow(clippy::too_many_arguments)]
    pub fn draw_stars(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        target: &wgpu::TextureView,
        size: [u32; 2],
        view: &SceneUniform,
        sky: bool,
        ts: Option<wgpu::RenderPassTimestampWrites<'_>>,
    ) {
        let [_, group] = &self.baked.get().expect("the matter is drawn first").groups;
        let mut view = *view;
        (view.res_time_steps[0], view.res_time_steps[1]) = (size[0] as f32, size[1] as f32);
        queue.write_buffer(&self.views[1], 0, &bytemuck::bytes_of(&view)[..VIEW]);
        let mut pass = pass(encoder, "nebula_stars", target, wgpu::LoadOp::Load, ts);
        pass.set_pipeline(self.pipelines[1].get());
        pass.set_bind_group(0, group, &[]);
        let stars = if view.jitter_pad[3] > 0.0 { STARS + HIDDEN_STARS } else { STARS };
        pass.draw(0..4, 0..if sky { stars } else { NEAR_STARS });
    }

    /// Carves the volume out of the gas, then lights it: 9 MB kept, 40 more
    /// meanwhile. One submission a step, so that the screen gets its turn.
    fn bake(&self, device: &wgpu::Device, queue: &wgpu::Queue) -> Baked {
        let module = module_of(device, &self.module);
        let texture = |label, n, format| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d { width: n, height: n, depth_or_array_layers: n },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D3,
                format,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::STORAGE_BINDING,
                view_formats: &[],
            })
        };
        let unorm = wgpu::TextureFormat::Rgba8Unorm;
        let view = |t: &wgpu::Texture| t.create_view(&wgpu::TextureViewDescriptor::default());
        let sampler = |mode| {
            device.create_sampler(&wgpu::SamplerDescriptor {
                label: Some("nebula"),
                address_mode_u: mode,
                address_mode_v: mode,
                address_mode_w: mode,
                mag_filter: wgpu::FilterMode::Linear,
                min_filter: wgpu::FilterMode::Linear,
                ..Default::default()
            })
        };
        let (clamp, repeat) = (sampler(wgpu::AddressMode::ClampToEdge), sampler(wgpu::AddressMode::Repeat));
        let grain = texture("nebula_grain", GRAIN, unorm);
        let volume = texture("nebula_volume", SIZE, unorm);
        let carved = texture("nebula_carved", SIZE, unorm);
        let ages = [0, 1].map(|_| texture("nebula_age", SIZE, wgpu::TextureFormat::Rgba16Float));
        let pipe = |entry: &str| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(entry),
                layout: None,
                module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache: None,
            })
        };
        let run = |pipeline: &wgpu::ComputePipeline, n: u32, textures: &[(u32, &wgpu::Texture)], samplers: &[(u32, &wgpu::Sampler)]| {
            let views: Vec<_> = textures.iter().map(|(i, t)| (*i, view(t))).collect();
            let mut entries: Vec<_> = views
                .iter()
                .map(|(i, v)| wgpu::BindGroupEntry { binding: *i, resource: wgpu::BindingResource::TextureView(v) })
                .collect();
            entries.extend(samplers.iter().map(|(i, s)| wgpu::BindGroupEntry { binding: *i, resource: wgpu::BindingResource::Sampler(s) }));
            let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("nebula_bake"),
                layout: &pipeline.get_bind_group_layout(0),
                entries: &entries,
            });
            let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("nebula_bake") });
            {
                let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor::default());
                pass.set_pipeline(pipeline);
                pass.set_bind_group(0, &group, &[]);
                pass.dispatch_workgroups(n / 4, n / 4, n / 4);
            }
            queue.submit(std::iter::once(encoder.finish()));
        };
        run(&pipe("grind"), GRAIN, &[(0, &grain)], &[]);
        run(&pipe("seed"), SIZE, &[(4, &grain), (7, &ages[0])], &[(5, &repeat)]);
        let erode = pipe("erode");
        for i in 0..AGES {
            run(&erode, SIZE, &[(6, &ages[i % 2]), (7, &ages[1 - i % 2])], &[(2, &clamp)]);
        }
        run(&pipe("sculpt"), SIZE, &[(0, &carved), (4, &grain), (6, &ages[AGES % 2])], &[(2, &clamp), (5, &repeat)]);
        run(&pipe("illuminate"), SIZE, &[(0, &volume), (1, &carved)], &[(2, &clamp)]);
        let (volume, grain) = (view(&volume), view(&grain));
        let groups = self.views.each_ref().map(|uniform| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("nebula_bg"),
                layout: &self.layout,
                entries: &[
                    wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&volume) },
                    wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&clamp) },
                    wgpu::BindGroupEntry { binding: 3, resource: uniform.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(&grain) },
                    wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::Sampler(&repeat) },
                ],
            })
        });
        Baked { groups, volume, grain, clamp, repeat }
    }
}

/// Texels a side of the sky that holds the pillars.
const FACE: u32 = 1024;
/// Where they are seen from, in their volume, then a focal length of one: a face
/// of a cube is a right angle wide.
const EYE: [f32; 4] = [0.0, 0.08, 3.2, 1.0];

/// The sky of the hole with the pillars in it, for the lens to bend: a copy of
/// its cubes and of the atlas of its stars, made when asked for.
pub(crate) struct PillarSky {
    module: Arc<OnceLock<wgpu::ShaderModule>>,
    layout: wgpu::BindGroupLayout,
    pipelines: [LazyPipeline; 3],
    pub made: Option<PillarCopy>,
}

/// Cubes without the stars and with them, then the atlas.
pub(crate) struct PillarCopy {
    pub diffuse: wgpu::TextureView,
    pub sky: wgpu::TextureView,
    pub stars: wgpu::TextureView,
}

impl PillarCopy {
    pub const SIZE: u32 = FACE;
}

impl PillarSky {
    pub fn new(device: &wgpu::Device, nebula: &Nebula) -> Self {
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("pillar_sky_bgl"),
            entries: &[bgl_tex_3d(1), bgl_sampler(2), bgl_uniform(3), bgl_tex_3d(4), bgl_sampler(5), bgl_tex_cube(8), bgl_tex_cube(11), bgl_tex_cube(12)],
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("pillar_sky_pl"),
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let pipelines = ["fsFace", "fsShrink", "fsStarry"].map(|entry| {
            let (device, layout, module) = (device.clone(), pipeline_layout.clone(), Arc::clone(&nebula.module));
            LazyPipeline::new(move || {
                let module = module_of(&device, &module);
                device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                    label: Some(entry),
                    layout: Some(&layout),
                    vertex: wgpu::VertexState {
                        module,
                        entry_point: Some("vsFace"),
                        buffers: &[],
                        compilation_options: wgpu::PipelineCompilationOptions::default(),
                    },
                    fragment: Some(wgpu::FragmentState {
                        module,
                        entry_point: Some(entry),
                        targets: &[Some(HDR_FORMAT.into())],
                        compilation_options: wgpu::PipelineCompilationOptions::default(),
                    }),
                    primitive: wgpu::PrimitiveState::default(),
                    depth_stencil: None,
                    multisample: wgpu::MultisampleState::default(),
                    multiview_mask: None,
                    cache: None,
                })
            })
        });
        Self { module: Arc::clone(&nebula.module), layout, pipelines, made: None }
    }

    /// Asks for the pipelines; whether they are there.
    pub fn ready(&self, device: &wgpu::Device) -> bool {
        self.pipelines.iter().for_each(|p| p.start(device));
        self.pipelines.iter().all(|p| p.ready().is_some())
    }

    /// Draws the pillars over `diffuse` and `sky`, the cubes without the stars and
    /// with them, and dims those of the stars of `atlas` that their dust hides.
    pub fn make(
        &mut self,
        (device, queue): (&wgpu::Device, &wgpu::Queue),
        nebula: &Nebula,
        [diffuse, sky]: [&wgpu::Texture; 2],
        atlas: &wgpu::Texture,
    ) {
        let baked = nebula.baked.get_or_init(|| nebula.bake(device, queue));
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("pillar_sky_view"),
            size: VIEW as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut view = [0.0f32; VIEW / 4];
        view[..2].fill(FACE as f32);
        view[4..8].copy_from_slice(&EYE);
        queue.write_buffer(&uniform, 0, bytemuck::cast_slice(&view));

        let cube = |face: u32, mips| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some("pillar_sky"),
                size: wgpu::Extent3d { width: face, height: face, depth_or_array_layers: 6 },
                mip_level_count: mips,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: HDR_FORMAT,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
            })
        };
        let whole = |cube: &wgpu::Texture, mip: Option<u32>| {
            cube.create_view(&wgpu::TextureViewDescriptor {
                dimension: Some(wgpu::TextureViewDimension::Cube),
                base_mip_level: mip.unwrap_or(0),
                mip_level_count: mip.map(|_| 1),
                ..Default::default()
            })
        };
        let made = [cube(FACE, FACE.ilog2() + 1), cube(sky.width(), sky.mip_level_count())];
        let (starry, starless) = (whole(sky, None), whole(diffuse, None));
        // One submission a face, so that the screen gets its turn.
        let draw = |pipeline: usize, cube: &wgpu::Texture, mip: u32, around: &wgpu::TextureView| {
            let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("pillar_sky_bg"),
                layout: &self.layout,
                entries: &[
                    wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&baked.volume) },
                    wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&baked.clamp) },
                    wgpu::BindGroupEntry { binding: 3, resource: uniform.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(&baked.grain) },
                    wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::Sampler(&baked.repeat) },
                    wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(around) },
                    wgpu::BindGroupEntry { binding: 11, resource: wgpu::BindingResource::TextureView(&starry) },
                    wgpu::BindGroupEntry { binding: 12, resource: wgpu::BindingResource::TextureView(&starless) },
                ],
            });
            for face in 0..6 {
                let target = cube.create_view(&wgpu::TextureViewDescriptor {
                    dimension: Some(wgpu::TextureViewDimension::D2),
                    base_mip_level: mip,
                    mip_level_count: Some(1),
                    base_array_layer: face,
                    array_layer_count: Some(1),
                    ..Default::default()
                });
                let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("pillar_sky") });
                {
                    let mut pass = pass(&mut encoder, "pillar_sky", &target, wgpu::LoadOp::Clear(wgpu::Color::BLACK), None);
                    pass.set_pipeline(self.pipelines[pipeline].get());
                    pass.set_bind_group(0, &group, &[]);
                    let which = face + 8 * mip;
                    pass.draw(0..3, which..which + 1);
                }
                queue.submit(std::iter::once(encoder.finish()));
            }
        };
        draw(0, &made[0], 0, &starless);
        for mip in 1..made[0].mip_level_count() {
            draw(1, &made[0], mip, &whole(&made[0], Some(mip - 1)));
        }
        let [diffuse, sky] = made.each_ref().map(|cube| whole(cube, None));
        for mip in 0..made[1].mip_level_count() {
            draw(2, &made[1], mip, &diffuse);
        }

        let stars = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("pillar_stars"),
            size: atlas.size(),
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: atlas.format(),
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let layers = |t: &wgpu::Texture| {
            t.create_view(&wgpu::TextureViewDescriptor {
                dimension: Some(wgpu::TextureViewDimension::D2Array),
                ..Default::default()
            })
        };
        let (from, to) = (layers(atlas), layers(&stars));
        let veil = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("veilStars"),
            layout: None,
            module: module_of(device, &self.module),
            entry_point: Some("veilStars"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("pillar_stars_bg"),
            layout: &veil.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&baked.volume) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&baked.clamp) },
                wgpu::BindGroupEntry { binding: 3, resource: uniform.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(&baked.grain) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::Sampler(&baked.repeat) },
                wgpu::BindGroupEntry { binding: 9, resource: wgpu::BindingResource::TextureView(&from) },
                wgpu::BindGroupEntry { binding: 10, resource: wgpu::BindingResource::TextureView(&to) },
            ],
        });
        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("pillar_stars") });
        encoder.copy_texture_to_texture(atlas.as_image_copy(), stars.as_image_copy(), atlas.size());
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor::default());
            pass.set_pipeline(&veil);
            pass.set_bind_group(0, &group, &[]);
            pass.dispatch_workgroups(atlas.width().div_ceil(8), atlas.height().div_ceil(8), 6);
        }
        queue.submit(std::iter::once(encoder.finish()));
        self.made = Some(PillarCopy { diffuse, sky, stars: to });
    }
}

fn pass<'a>(
    encoder: &'a mut wgpu::CommandEncoder,
    label: &str,
    view: &wgpu::TextureView,
    load: wgpu::LoadOp<wgpu::Color>,
    timestamp_writes: Option<wgpu::RenderPassTimestampWrites<'_>>,
) -> wgpu::RenderPass<'a> {
    encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some(label),
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view,
            depth_slice: None,
            resolve_target: None,
            ops: wgpu::Operations { load, store: wgpu::StoreOp::Store },
        })],
        depth_stencil_attachment: None,
        timestamp_writes,
        occlusion_query_set: None,
        multiview_mask: None,
    })
}
