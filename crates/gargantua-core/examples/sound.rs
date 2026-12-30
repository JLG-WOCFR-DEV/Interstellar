//! The sounds of a visit, in a WAV file:
//! `cargo run --release -p gargantua-core --example sound -- visit.wav cabin:26 ship:4 cabin:10`
//! `organ` among the shots starts the organ, `silence` stops it.
use std::{io::Write, sync::Arc};

use gargantua_core::{
    CameraController, Settings, Shot,
    sound::{Heard, Mixer, Score, bank},
};

fn main() -> std::io::Result<()> {
    let mut args = std::env::args().skip(1);
    let path = args.next().expect("a file, then shot:seconds…");
    let (mut cam, mut settings) = (CameraController::default(), Settings::interstellar());
    let (mut score, mut mixer, mut out) = (Score::default(), Mixer::new(Arc::new(bank()), 48_000.0), Vec::<u8>::new());
    // The guided flights follow the clock.
    let mut now_ms = 0.0;
    for leg in args {
        if leg == "organ" || leg == "silence" {
            settings.organ = leg == "organ";
            continue;
        }
        let (shot, seconds) = leg.split_once(':').expect("shot:seconds");
        cam.shoot(&mut settings, Shot::find(shot).expect("a shot"), now_ms, shot.ends_with("tour"));
        settings.gas_glow = true;
        for _ in 0..(seconds.parse::<f64>().expect("seconds") * 60.0) as usize {
            now_ms += 1000.0 / 60.0;
            let state = cam.step(&settings, now_ms, 1000.0 / 60.0, 1280, 720, 120.0, 0.6);
            mixer.obey(&score.step(&Heard::of(&state, &settings), 1.0 / 60.0), settings.sound_volume as f64);
            out.extend((0..800).flat_map(|_| mixer.next()).flat_map(|x| ((x * 32767.0) as i16).to_le_bytes()));
        }
    }
    let (size, mut file) = (out.len() as u32, std::fs::File::create(path)?);
    file.write_all(b"RIFF")?;
    file.write_all(&(36 + size).to_le_bytes())?;
    file.write_all(b"WAVEfmt \x10\0\0\0\x01\0\x02\0")?;
    file.write_all(&48_000u32.to_le_bytes())?;
    file.write_all(&192_000u32.to_le_bytes())?;
    file.write_all(b"\x04\0\x10\0data")?;
    file.write_all(&size.to_le_bytes())?;
    file.write_all(&out)
}
