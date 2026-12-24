//! GPU frame timing for the quality pilot (index.html `createGpuFrameTimer`).
//!
//! With `TIMESTAMP_QUERY`, every render pass of a timed frame writes a begin and
//! an end timestamp; the frame's GPU time is the sum of its passes. Three
//! readback slots rotate and a busy slot drops the sample, so rendering never
//! waits for a mapping. Natively, a device without the feature (GPUI Fast does
//! not request it) is timed from submission to its completion callback.

use std::{
    cell::Cell,
    sync::{
        Arc,
        atomic::{AtomicU8, Ordering},
    },
};

/// How the renderer measures a frame on the GPU.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GpuTimingSource {
    /// Sum of the render passes' timestamp queries.
    Timestamps,
    /// Time from submission until the GPU has finished the frame.
    Completion,
}

/// Timestamps per slot: begin and end of up to 16 passes.
const QUERIES: u32 = 32;
const SLOTS: usize = 3;

const IDLE: u8 = 0;
const MAPPING: u8 = 1;
const READY: u8 = 2;
const FAILED: u8 = 3;

struct Slot {
    first: u32,
    read: wgpu::Buffer,
    state: Arc<AtomicU8>,
    used: u32,
    tag: u64,
}

pub(crate) struct TimestampTimer {
    query_set: wgpu::QuerySet,
    resolve: wgpu::Buffer,
    slots: Vec<Slot>,
    next: usize,
    /// Slot and tag of the frame being encoded.
    active: Option<(usize, u64)>,
    used: Cell<u32>,
    /// Slot resolved by the last frame, to map once it is submitted.
    submitted: Option<usize>,
    period_ns: f64,
}

impl TimestampTimer {
    pub(crate) fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Option<Self> {
        if !device.features().contains(wgpu::Features::TIMESTAMP_QUERY) {
            return None;
        }
        let query_set = device.create_query_set(&wgpu::QuerySetDescriptor {
            label: Some("gpu_frame_timer"),
            ty: wgpu::QueryType::Timestamp,
            count: QUERIES * SLOTS as u32,
        });
        let size = u64::from(QUERIES) * 8;
        let resolve = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("gpu_frame_timer_resolve"),
            size,
            usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let slots = (0..SLOTS)
            .map(|i| Slot {
                first: i as u32 * QUERIES,
                read: device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("gpu_frame_timer_read"),
                    size,
                    usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                    mapped_at_creation: false,
                }),
                state: Arc::new(AtomicU8::new(IDLE)),
                used: 0,
                tag: 0,
            })
            .collect();
        Some(Self {
            query_set,
            resolve,
            slots,
            next: 0,
            active: None,
            used: Cell::new(0),
            submitted: None,
            period_ns: f64::from(queue.get_timestamp_period()),
        })
    }

    /// Starts timing a frame; false when its slot is still being read.
    pub(crate) fn begin(&mut self, tag: u64) -> bool {
        self.active = None;
        if self.slots[self.next].state.load(Ordering::Acquire) != IDLE {
            return false;
        }
        self.active = Some((self.next, tag));
        self.used.set(0);
        true
    }

    /// Timestamp writes for the next pass of the timed frame. Passes past the
    /// slot's capacity are left untimed.
    pub(crate) fn pass_writes(&self) -> Option<wgpu::RenderPassTimestampWrites<'_>> {
        let (slot, _) = self.active?;
        let used = self.used.get();
        if used + 2 > QUERIES {
            return None;
        }
        self.used.set(used + 2);
        let first = self.slots[slot].first + used;
        Some(wgpu::RenderPassTimestampWrites {
            query_set: &self.query_set,
            beginning_of_pass_write_index: Some(first),
            end_of_pass_write_index: Some(first + 1),
        })
    }

    /// Ends the frame: resolves its timestamps when `keep`, else drops them.
    pub(crate) fn finish(&mut self, encoder: &mut wgpu::CommandEncoder, keep: bool) {
        let Some((index, tag)) = self.active.take() else {
            return;
        };
        let used = self.used.get();
        if !keep || used == 0 {
            return;
        }
        let slot = &mut self.slots[index];
        encoder.resolve_query_set(
            &self.query_set,
            slot.first..slot.first + used,
            &self.resolve,
            0,
        );
        encoder.copy_buffer_to_buffer(&self.resolve, 0, &slot.read, 0, u64::from(used) * 8);
        slot.used = used;
        slot.tag = tag;
        slot.state.store(MAPPING, Ordering::Release);
        self.submitted = Some(index);
        self.next = (index + 1) % SLOTS;
    }

    /// Maps the slot resolved by the frame just submitted.
    pub(crate) fn after_submit(&mut self) {
        let Some(index) = self.submitted.take() else {
            return;
        };
        let slot = &self.slots[index];
        let state = Arc::clone(&slot.state);
        slot.read
            .slice(..u64::from(slot.used) * 8)
            .map_async(wgpu::MapMode::Read, move |res| {
                state.store(if res.is_ok() { READY } else { FAILED }, Ordering::Release);
            });
    }

    /// Frame times (ms) read back since the last call, with their tags.
    pub(crate) fn take(&mut self, out: &mut Vec<(f32, u64)>) {
        for slot in &self.slots {
            match slot.state.load(Ordering::Acquire) {
                READY => {
                    let range = slot.read.slice(..u64::from(slot.used) * 8).get_mapped_range();
                    let times: Vec<u64> = match range {
                        Ok(view) => view.as_chunks::<8>().0.iter().map(|b| u64::from_le_bytes(*b)).collect(),
                        Err(_) => Vec::new(),
                    };
                    slot.read.unmap();
                    let ticks: u64 = times.as_chunks::<2>().0.iter().map(|[a, b]| b.saturating_sub(*a)).sum();
                    if ticks > 0 {
                        out.push(((ticks as f64 * self.period_ns / 1e6) as f32, slot.tag));
                    }
                    slot.state.store(IDLE, Ordering::Release);
                }
                FAILED => slot.state.store(IDLE, Ordering::Release),
                _ => {}
            }
        }
    }
}

#[cfg(not(target_family = "wasm"))]
pub(crate) use completion::CompletionTimer;

#[cfg(not(target_family = "wasm"))]
mod completion {
    use std::{
        sync::{
            Arc,
            atomic::{AtomicBool, Ordering},
            mpsc::{self, Receiver, Sender, SyncSender},
        },
        time::{Duration, Instant},
    };

    /// Times frames from submission to completion. The GPU's completion
    /// callback stamps the time; a thread polls the device without blocking so
    /// the callback runs promptly. (A blocking wait would hold wgpu's resource
    /// lock and stall the host's `present` until the frame is done.) A frame
    /// submitted while the previous one is still running is not timed.
    pub(crate) struct CompletionTimer {
        /// None once the timer is dropped, which ends the thread.
        wake: Option<SyncSender<()>>,
        thread: Option<std::thread::JoinHandle<()>>,
        sender: Sender<(f32, u64)>,
        done: Receiver<(f32, u64)>,
        busy: Arc<AtomicBool>,
        /// Tag of the frame being encoded.
        active: Option<u64>,
    }

    impl CompletionTimer {
        pub(crate) fn new(device: &Arc<wgpu::Device>) -> Option<Self> {
            let (wake, woken) = mpsc::sync_channel::<()>(1);
            let (sender, done) = mpsc::channel();
            let busy = Arc::new(AtomicBool::new(false));
            let device = Arc::clone(device);
            let pending = Arc::clone(&busy);
            let thread = std::thread::Builder::new()
                .name("gargantua-gpu-timer".into())
                .spawn(move || {
                    while woken.recv().is_ok() {
                        let start = Instant::now();
                        while pending.load(Ordering::Acquire)
                            && start.elapsed() < Duration::from_secs(1)
                        {
                            if device.poll(wgpu::PollType::Poll).is_err() {
                                break;
                            }
                            std::thread::sleep(Duration::from_micros(200));
                        }
                    }
                })
                .ok()?;
            Some(Self {
                wake: Some(wake),
                thread: Some(thread),
                sender,
                done,
                busy,
                active: None,
            })
        }

        pub(crate) fn begin(&mut self, tag: u64) {
            self.active = Some(tag);
        }

        /// Ends the frame; returns its tag when it should be timed.
        pub(crate) fn finish(&mut self, keep: bool) -> Option<u64> {
            self.active.take().filter(|_| keep)
        }

        /// Times the frame just submitted, started at `start`.
        pub(crate) fn submitted(&self, queue: &wgpu::Queue, start: Instant, tag: u64) {
            if self.busy.swap(true, Ordering::AcqRel) {
                return;
            }
            let sender = self.sender.clone();
            let busy = Arc::clone(&self.busy);
            queue.on_submitted_work_done(move || {
                let ms = start.elapsed().as_secs_f64() * 1000.0;
                let _ = sender.send((ms as f32, tag));
                busy.store(false, Ordering::Release);
            });
            if let Some(wake) = &self.wake {
                let _ = wake.try_send(());
            }
        }

        pub(crate) fn take(&mut self, out: &mut Vec<(f32, u64)>) {
            out.extend(self.done.try_iter());
        }
    }

    /// Waits for the thread: were it the last to hold the device, it would
    /// release it while the process, and the driver with it, shuts down.
    impl Drop for CompletionTimer {
        fn drop(&mut self) {
            self.wake = None;
            self.busy.store(false, Ordering::Release);
            if let Some(thread) = self.thread.take() {
                let _ = thread.join();
            }
        }
    }
}
