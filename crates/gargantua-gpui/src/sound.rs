//! Plays the sounds of `gargantua_core::sound` on the default output. Off, there
//! is no stream at all.

use std::sync::{
    Arc, Mutex, OnceLock,
    atomic::{AtomicBool, Ordering},
};

use anyhow::{Context as _, anyhow, bail};
use cpal::{
    FromSample, SampleFormat, SizedSample, Stream, StreamConfig,
    traits::{DeviceTrait, HostTrait, StreamTrait},
};
use gargantua_core::{
    Settings,
    sound::{Heard, Mixer, Orders, Score, bank},
};

/// Computed once, away from the interface and from the sound card.
static BANK: OnceLock<Arc<Vec<Vec<f32>>>> = OnceLock::new();
/// After the switch, the time for the sound to fade.
const FADE_MS: f64 = 250.0;

#[derive(Default)]
struct Inbox {
    orders: Option<(Orders, f64)>,
}

#[derive(Default)]
pub struct Sound {
    stream: Option<Stream>,
    inbox: Arc<Mutex<Inbox>>,
    /// The output went away: another is opened.
    lost: Arc<AtomicBool>,
    score: Score,
    last_ms: f64,
    off_ms: Option<f64>,
}

impl Sound {
    /// Once per image.
    pub fn step(&mut self, heard: Option<Heard>, settings: &Settings, now_ms: f64) -> anyhow::Result<()> {
        let dt = (now_ms - self.last_ms) / 1000.0;
        self.last_ms = now_ms;
        if !settings.sound {
            self.score = Score::default();
            if self.stream.is_some() {
                self.send(Orders::default(), 0.0);
                let since = *self.off_ms.get_or_insert(now_ms);
                if now_ms - since > FADE_MS {
                    self.stream = None;
                }
            }
            return Ok(());
        }
        self.off_ms = None;
        if self.lost.swap(false, Ordering::Relaxed) {
            self.stream = None;
        }
        if self.stream.is_none() {
            self.inbox = Arc::default();
            self.stream = Some(open(Arc::clone(&self.inbox), Arc::clone(&self.lost))?);
        }
        if let Some(heard) = heard {
            let orders = self.score.step(&heard, dt);
            self.send(orders, settings.sound_volume as f64);
        }
        Ok(())
    }

    /// Levels replace those not read yet, short sounds add up.
    fn send(&self, mut orders: Orders, volume: f64) {
        let mut inbox = self.inbox.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((waiting, _)) = inbox.orders.take() {
            orders.cues.splice(0..0, waiting.cues);
            // The sound card is not reading.
            orders.cues.truncate(16);
        }
        inbox.orders = Some((orders, volume));
    }
}

fn open(inbox: Arc<Mutex<Inbox>>, lost: Arc<AtomicBool>) -> anyhow::Result<Stream> {
    if BANK.get().is_none() {
        std::thread::spawn(|| BANK.get_or_init(|| Arc::new(bank())));
    }
    let device = cpal::default_host().default_output_device().context("aucune sortie audio")?;
    let config = device.default_output_config()?;
    let format = config.sample_format();
    let config: StreamConfig = config.into();
    let stream = match format {
        SampleFormat::F32 => stream::<f32>(&device, config, inbox, lost),
        SampleFormat::I16 => stream::<i16>(&device, config, inbox, lost),
        SampleFormat::I32 => stream::<i32>(&device, config, inbox, lost),
        SampleFormat::U16 => stream::<u16>(&device, config, inbox, lost),
        other => bail!("format {other} non pris en charge"),
    }?;
    stream.play()?;
    Ok(stream)
}

fn stream<T: SizedSample + FromSample<f32>>(
    device: &cpal::Device,
    config: StreamConfig,
    inbox: Arc<Mutex<Inbox>>,
    lost: Arc<AtomicBool>,
) -> anyhow::Result<Stream> {
    let (channels, rate) = (config.channels as usize, config.sample_rate);
    let mut mixer: Option<Mixer> = None;
    let mut quiet = 0;
    let fill = move |data: &mut [T], _: &cpal::OutputCallbackInfo| {
        if mixer.is_none() {
            mixer = BANK.get().map(|bank| Mixer::new(Arc::clone(bank), rate as f64));
        }
        let Some(mixer) = &mut mixer else { return data.fill(T::EQUILIBRIUM) };
        // The card does not wait for the interface.
        let orders = inbox.try_lock().ok().and_then(|mut inbox| inbox.orders.take());
        quiet = if orders.is_some() { 0 } else { quiet + data.len() / channels };
        if let Some((orders, volume)) = orders {
            mixer.obey(&orders, volume);
        } else if quiet > rate as usize {
            // No image for a second: the window is hidden.
            mixer.hush();
        }
        for frame in data.chunks_mut(channels) {
            let [left, right] = mixer.next();
            if channels == 1 {
                frame[0] = T::from_sample(0.5 * (left + right));
                continue;
            }
            frame.fill(T::EQUILIBRIUM);
            (frame[0], frame[1]) = (T::from_sample(left), T::from_sample(right));
        }
    };
    let failed = move |e: cpal::Error| {
        log::warn!("son : {e}");
        if matches!(e.kind(), cpal::ErrorKind::DeviceNotAvailable | cpal::ErrorKind::StreamInvalidated) {
            lost.store(true, Ordering::Relaxed);
        }
    };
    device.build_output_stream(config, fill, failed, None).map_err(|e| anyhow!("{e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Needs an output: `ALSA_CONFIG_PATH` can name one that writes a file.
    #[test]
    #[ignore = "plays two seconds on the default output"]
    fn plays_aboard() {
        let settings = Settings { sound: true, ..Settings::interstellar() };
        let heard = Heard { playing: true, aboard: true, r: Some(12.6), cinema: true, front: None, load: 0.5, air: None, nebula: None, undock: None, organ: false };
        let mut sound = Sound::default();
        for i in 0..120 {
            sound.step(Some(heard), &settings, i as f64 * 16.0).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(16));
        }
        assert!(sound.stream.is_some() && !sound.lost.load(Ordering::Relaxed));
        let off = Settings { sound: false, ..settings };
        for i in 120..160 {
            sound.step(Some(heard), &off, i as f64 * 16.0).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(16));
        }
        assert!(sound.stream.is_none());
    }
}
