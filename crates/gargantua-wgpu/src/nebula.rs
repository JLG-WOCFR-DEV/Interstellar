//! The Pillars of Creation (nebula.wgsl): their volume, carved and lit on the
//! first visit, then the two passes of a picture: the matter, and over it, at the
//! whole size even in motion, the stars.

use std::cell::OnceCell;
use std::sync::{Arc, OnceLock};

use crate::lazy::LazyPipeline;
use crate::renderer::{HDR_FORMAT, bgl_sampler, bgl_tex_3d, bgl_uniform};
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
/// What nebula.wgsl reads of the uniform of the scene.
const VIEW: usize = 96;

/// The matter, then the stars.
pub(crate) struct Nebula {
    module: Arc<OnceLock<wgpu::ShaderModule>>,
    layout: wgpu::BindGroupLayout,
    pipelines: [LazyPipeline; 2],
    views: [wgpu::Buffer; 2],
    baked: OnceCell<[wgpu::BindGroup; 2]>,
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
        let [group, _] = self.baked.get_or_init(|| self.bake(device, queue));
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
        let [_, group] = self.baked.get().expect("the matter is drawn first");
        let mut view = *view;
        (view.res_time_steps[0], view.res_time_steps[1]) = (size[0] as f32, size[1] as f32);
        queue.write_buffer(&self.views[1], 0, &bytemuck::bytes_of(&view)[..VIEW]);
        let mut pass = pass(encoder, "nebula_stars", target, wgpu::LoadOp::Load, ts);
        pass.set_pipeline(self.pipelines[1].get());
        pass.set_bind_group(0, group, &[]);
        pass.draw(0..4, 0..if sky { STARS } else { NEAR_STARS });
    }

    /// Carves the volume out of the gas, then lights it: 9 MB kept, 40 more
    /// meanwhile. One submission a step, so that the screen gets its turn.
    fn bake(&self, device: &wgpu::Device, queue: &wgpu::Queue) -> [wgpu::BindGroup; 2] {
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
        self.views.each_ref().map(|uniform| {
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
        })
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
