//! Pipelines of scene.wgsl compile for seconds the first time a machine sees
//! them (the driver keeps the result afterwards). Each one is compiled when
//! asked for: at once for tests, or in the background for the hosts, which
//! keep the last image meanwhile.

use std::sync::{
    Arc, OnceLock,
    atomic::{AtomicBool, Ordering},
};

/// The two kinds, by the call of the browser that compiles them.
pub(crate) trait Pipeline: Send + Sync + 'static {
    #[cfg(target_family = "wasm")]
    const CALL: &str;
}
impl Pipeline for wgpu::RenderPipeline {
    #[cfg(target_family = "wasm")]
    const CALL: &str = "createRenderPipeline";
}
impl Pipeline for wgpu::ComputePipeline {
    #[cfg(target_family = "wasm")]
    const CALL: &str = "createComputePipeline";
}

#[cfg(not(target_family = "wasm"))]
type Make<P> = Arc<dyn Fn() -> P + Send + Sync>;
#[cfg(target_family = "wasm")]
type Make<P> = std::rc::Rc<dyn Fn() -> P>;

pub(crate) struct LazyPipeline<P: Pipeline = wgpu::RenderPipeline> {
    make: Make<P>,
    cell: Arc<OnceLock<P>>,
    asked: AtomicBool,
}

impl<P: Pipeline> LazyPipeline<P> {
    #[cfg(not(target_family = "wasm"))]
    pub fn new(make: impl Fn() -> P + Send + Sync + 'static) -> Self {
        Self { make: Arc::new(make), cell: Arc::default(), asked: AtomicBool::new(false) }
    }

    #[cfg(target_family = "wasm")]
    #[allow(clippy::arc_with_non_send_sync)]
    pub fn new(make: impl Fn() -> P + 'static) -> Self {
        Self { make: std::rc::Rc::new(make), cell: Arc::default(), asked: AtomicBool::new(false) }
    }

    /// The pipeline, compiled now if need be.
    pub fn get(&self) -> &P {
        self.cell.get_or_init(|| (self.make)())
    }

    pub fn ready(&self) -> Option<&P> {
        self.cell.get()
    }

    /// Compiles it in the background, once.
    pub fn start(&self, device: &wgpu::Device) {
        if self.asked.swap(true, Ordering::AcqRel) || self.ready().is_some() {
            return;
        }
        let (make, cell) = (self.make.clone(), Arc::clone(&self.cell));
        #[cfg(not(target_family = "wasm"))]
        {
            let _ = device;
            let spawned = std::thread::Builder::new().name("gargantua-pipeline".into()).spawn(move || {
                cell.get_or_init(|| make());
            });
            if spawned.is_err() {
                self.get();
            }
        }
        #[cfg(target_family = "wasm")]
        web::compile(device, make, cell);
    }
}

/// A pipeline of either kind, to be compiled ahead of its first use.
pub(crate) trait Warm {
    fn cold(&self) -> bool;
    fn start(&self, device: &wgpu::Device);
}
impl<P: Pipeline> Warm for LazyPipeline<P> {
    fn cold(&self) -> bool {
        self.ready().is_none()
    }
    fn start(&self, device: &wgpu::Device) {
        LazyPipeline::start(self, device);
    }
}

/// wgpu has no `createRenderPipelineAsync` (nor its like for compute), and the synchronous call stops the
/// whole GPU process of the browser while it compiles. The descriptor wgpu
/// builds goes to the asynchronous call instead, and the pipeline it resolves
/// to is what a second synchronous call returns.
#[cfg(target_family = "wasm")]
mod web {
    use std::{
        cell::RefCell,
        rc::Rc,
        sync::{Arc, OnceLock},
    };

    use js_sys::{Function, Object, Promise, Reflect};
    use wasm_bindgen::{JsCast, JsValue, closure::Closure};

    use super::Pipeline;

    /// Runs `make` with the device's synchronous call replaced by `answer`.
    fn with_call<P: Pipeline>(
        device: &Object,
        make: &dyn Fn() -> P,
        answer: impl Fn(JsValue) -> JsValue + 'static,
    ) -> Result<P, JsValue> {
        let hook = Closure::<dyn Fn(JsValue) -> JsValue>::new(answer);
        // An own property hides the method of the prototype.
        Reflect::set(device, &P::CALL.into(), hook.as_ref())?;
        let pipeline = make();
        Reflect::delete_property(device, &P::CALL.into())?;
        Ok(pipeline)
    }

    async fn compile_async<P: Pipeline>(
        device: &Object,
        make: &dyn Fn() -> P,
    ) -> Result<P, JsValue> {
        let asked: Rc<RefCell<JsValue>> = Rc::default();
        let seen = Rc::clone(&asked);
        with_call(device, make, move |descriptor| {
            seen.replace(descriptor);
            Object::new().into()
        })?;
        let call: Function = Reflect::get(device, &format!("{}Async", P::CALL).into())?.dyn_into()?;
        let promise: Promise = call.call1(device, &asked.take())?.dyn_into()?;
        let done = wasm_bindgen_futures::JsFuture::from(promise).await?;
        with_call(device, make, move |_| done.clone())
    }

    pub fn compile<P: Pipeline>(
        device: &wgpu::Device,
        make: Rc<dyn Fn() -> P>,
        cell: Arc<OnceLock<P>>,
    ) {
        let raw = device.as_webgpu().map(|d| JsValue::from(d.clone()).unchecked_into::<Object>());
        wasm_bindgen_futures::spawn_local(async move {
            let made = match &raw {
                Some(raw) => compile_async(raw, &*make).await.ok(),
                None => None,
            };
            cell.get_or_init(|| made.unwrap_or_else(|| make()));
        });
    }
}
