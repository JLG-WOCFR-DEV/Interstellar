//! Draws a filmed move offline, then encodes it on this machine (ffmpeg):
//! `npm run film -- films/survol.mp4`. See AIDE below.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::Instant;

use anyhow::{Context, Result, bail, ensure};
use gargantua_core::{Metric, StarCatalog, bake_all_sky_assets, build_schwarzschild_tables};
use gargantua_wgpu::film::{self, Film};
use gargantua_wgpu::{headless::HeadlessGpu, wgpu};

const AIDE: &str = "\
npm run film -- SORTIE [options]

SORTIE      un film .mp4 ou .mkv, ou une image .png (celle de --de)
--plan      survol (34 s), chute (40 s), ocean ou glace (70 s)     [survol]
--taille    LARGEURxHAUTEUR                                       [3840x2160]
--ips       images par seconde                                    [24]
--instants  instants ajoutés dans une image, 1 = sans flou        [16]
--obturateur ouverture de l'obturateur, en degrés                [180]
--pas       pas d'intégration par rayon                           [220]
--de, --a   début et fin, en secondes                             [tout le plan]
--spin      spin du trou noir, 0 = sans rotation                  [0.6]
--rapide    gaz tracé à demi-taille comme en direct : deux fois plus vite
--lumiere   lumière volumétrique dans l'anneau
--pellicule rendu « pellicule surexposée »
--hdr       film HDR10 (BT.2020, PQ)
--h264      H.264 8 bits, lu partout, au lieu de HEVC 10 bits
--crf       qualité de l'encodage, plus petit = meilleur          [16]

Le film s'écrit par tronçons de deux secondes dans SORTIE.parts : relancer la
même commande reprend où elle s'était arrêtée.";

struct Options {
    out: PathBuf,
    shot: &'static str,
    size: (u32, u32),
    fps: u32,
    instants: u32,
    shutter: f64,
    steps: f32,
    from: f64,
    to: f64,
    spin: f32,
    fast: bool,
    burn: bool,
    glow: bool,
    hdr: bool,
    h264: bool,
    crf: u32,
}

fn options(args: &[String]) -> Result<Options> {
    let mut o = Options {
        out: PathBuf::new(),
        shot: "flyby",
        size: (3840, 2160),
        fps: 24,
        instants: 16,
        shutter: 180.0,
        steps: 220.0,
        from: 0.0,
        to: f64::INFINITY,
        spin: film::settings().spin,
        fast: false,
        burn: false,
        glow: false,
        hdr: false,
        h264: false,
        crf: 16,
    };
    let mut args = args.iter();
    while let Some(arg) = args.next() {
        let mut value = || args.next().with_context(|| format!("{arg} attend une valeur"));
        match arg.as_str() {
            "--plan" => {
                o.shot = match value()?.as_str() {
                    "survol" => "flyby",
                    "chute" => "fall",
                    "ocean" => "tour",
                    "glace" => "ice-tour",
                    v => bail!("plan inconnu : {v} (survol, chute, ocean ou glace)"),
                }
            }
            "--taille" => {
                let (w, h) = value()?.split_once('x').context("--taille attend LARGEURxHAUTEUR")?;
                o.size = (w.parse()?, h.parse()?);
            }
            "--ips" => o.fps = value()?.parse()?,
            "--instants" => o.instants = value()?.parse()?,
            "--obturateur" => o.shutter = value()?.parse()?,
            "--pas" => o.steps = value()?.parse()?,
            "--de" => o.from = value()?.parse()?,
            "--a" => o.to = value()?.parse()?,
            "--spin" => o.spin = value()?.parse()?,
            "--crf" => o.crf = value()?.parse()?,
            "--rapide" => o.fast = true,
            "--pellicule" => o.burn = true,
            "--lumiere" => o.glow = true,
            "--hdr" => o.hdr = true,
            "--h264" => o.h264 = true,
            v if v.starts_with("--") => bail!("option inconnue : {v}\n\n{AIDE}"),
            v if o.out.as_os_str().is_empty() => o.out = v.into(),
            v => bail!("un seul fichier de sortie : {v} est en trop"),
        }
    }
    let (w, h) = o.size;
    ensure!(!o.out.as_os_str().is_empty(), "{AIDE}");
    ensure!(w >= 64 && h >= 64 && w <= 8192 && h <= 8192 && w % 2 == 0 && h % 2 == 0, "taille : paire, de 64 à 8192");
    ensure!((10..=240).contains(&o.fps) && (1..=256).contains(&o.instants), "--ips de 10 à 240, --instants de 1 à 256");
    ensure!((0.0..=360.0).contains(&o.shutter), "--obturateur de 0 à 360 degrés");
    ensure!((48.0..=300.0).contains(&o.steps), "--pas de 48 à 300");
    ensure!((0.0..=0.998).contains(&o.spin), "--spin de 0 à 0.998");
    ensure!(!(o.hdr && o.h264), "le HDR demande HEVC : retirer --h264");
    let length = film::length(o.shot).expect("a filmed move");
    o.to = o.to.min(length);
    ensure!(o.from >= 0.0 && o.from < o.to, "--de et --a : dans les {length} s du plan, dans l'ordre");
    Ok(o)
}

/// An encoder fed with raw pictures: a film, or a single one as a PNG.
fn encoder(o: &Options, to: &Path, still: bool) -> Result<Child> {
    let mut c = Command::new("nice");
    c.args(["-n", "10", "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo"]);
    c.args(["-pix_fmt", "x2bgr10le", "-s", &format!("{}x{}", o.size.0, o.size.1), "-r", &o.fps.to_string(), "-i", "-"]);
    if still {
        c.args(["-frames:v", "1", "-pix_fmt", "rgb48be"]);
    } else {
        let (space, curve) = if o.hdr { ("bt2020", "smpte2084") } else { ("bt709", "bt709") };
        let matrix = if o.hdr { "bt2020nc" } else { "bt709" };
        let depth = if o.h264 { "yuv420p" } else { "yuv420p10le" };
        // The filter names the colours too: options alone do not reach the file.
        c.args(["-vf", &format!(
            "scale=in_range=pc:out_range=tv:out_color_matrix={space}:flags=lanczos+accurate_rnd+full_chroma_int,format={depth},\
             setparams=range=tv:color_primaries={space}:color_trc={curve}:colorspace={matrix}"
        )]);
        c.args(["-crf", &o.crf.to_string(), "-preset", "slow"]);
        if o.h264 {
            c.args(["-c:v", "libx264"]);
        } else {
            let hdr = if o.hdr { ":hdr10=1:repeat-headers=1" } else { "" };
            c.args(["-c:v", "libx265", "-tag:v", "hvc1", "-x265-params", &format!("log-level=error:open-gop=0{hdr}")]);
        }
    }
    c.arg(to).stdin(Stdio::piped());
    c.spawn().context("ffmpeg est nécessaire pour encoder")
}

fn close(mut child: Child) -> Result<()> {
    drop(child.stdin.take());
    ensure!(child.wait()?.success(), "ffmpeg a échoué");
    Ok(())
}

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() {
        println!("{AIDE}");
        return Ok(());
    }
    let o = options(&args)?;
    let still = o.out.extension().is_some_and(|e| e == "png");
    if let Some(dir) = o.out.parent() {
        std::fs::create_dir_all(dir)?;
    }

    let mut settings = film::settings();
    settings.film_burn = o.burn;
    settings.gas_glow = o.glow;
    settings.hdr_mode = if o.hdr { 2 } else { 0 };
    settings.spin = o.spin;
    if o.spin == 0.0 {
        settings.metric = Metric::Schwarzschild;
    }
    let sky_res = settings.sky_res.max(o.size.1);
    // The gas is as old as in the reference pictures of the tests.
    let mut film = Film::new(settings, o.shot, 37.0, o.size)
        .with_shutter(o.fps as f64, o.shutter / 360.0, o.instants)
        .with_steps(o.steps);

    let first = (o.from * o.fps as f64).round() as u32;
    let end = if still { first + 1 } else { ((o.to * o.fps as f64).round() as u32).max(first + 1) };
    let per_part = 2 * o.fps;
    let count = (end - first).div_ceil(per_part);

    // Parts drawn by the same command and the same build are kept.
    let parts = PathBuf::from(format!("{}.parts", o.out.display()));
    let part = |k: u32| parts.join(format!("{k:03}.mp4"));
    if !still {
        let exe = std::env::current_exe()?;
        let build = std::fs::metadata(exe)?.modified()?.duration_since(std::time::UNIX_EPOCH)?.as_secs();
        let made_by = format!("{args:?} {build}");
        let note = parts.join("commande.txt");
        if std::fs::read_to_string(&note).ok().as_ref() != Some(&made_by) {
            for k in 0.. {
                if std::fs::remove_file(part(k)).is_err() {
                    break;
                }
            }
            std::fs::create_dir_all(&parts)?;
            std::fs::write(&note, made_by)?;
        }
    }

    let mut gpu = HeadlessGpu::new(o.size.0, o.size.1)?.with_format(wgpu::TextureFormat::Rgb10a2Unorm);
    // Half-size gas leaves a weave that shows on a large screen.
    gpu.renderer.set_two_scales(o.fast);
    gpu.renderer.upload_tables(&build_schwarzschild_tables());
    gpu.renderer.upload_sky_assets(&bake_all_sky_assets(sky_res, &StarCatalog::embedded_hyg()));
    println!("{} : {} images de {}x{}, {} instants, sur {}", o.out.display(), end - first, o.size.0, o.size.1, o.instants, gpu.adapter_info.name);

    for _ in 0..first {
        film.next_picture();
    }
    if still {
        let mut enc = encoder(&o, &o.out, true)?;
        let picture = gpu.expose(&film.next_picture())?;
        enc.stdin.as_mut().unwrap().write_all(&picture)?;
        return close(enc);
    }
    let (start, mut drawn) = (Instant::now(), 0);
    for k in 0..count {
        let pictures = per_part.min(end - first - k * per_part);
        if part(k).exists() {
            (0..pictures).for_each(|_| drop(film.next_picture()));
            println!("tronçon {}/{count} déjà fait", k + 1);
            continue;
        }
        let draft = parts.join("brouillon.mp4");
        let mut enc = encoder(&o, &draft, false)?;
        for _ in 0..pictures {
            let picture = gpu.expose(&film.next_picture())?;
            enc.stdin.as_mut().unwrap().write_all(&picture).context("ffmpeg s'est arrêté")?;
            drawn += 1;
        }
        close(enc)?;
        std::fs::rename(&draft, part(k))?;
        let each = start.elapsed().as_secs_f64() / drawn as f64;
        let left = (k + 1..count).filter(|&k| !part(k).exists()).count() as f64 * per_part as f64 * each;
        println!("tronçon {}/{count} : {each:.2} s par image, encore {:.0} min environ", k + 1, (left / 60.0).ceil());
    }

    let list = parts.join("liste.txt");
    std::fs::write(&list, (0..count).map(|k| format!("file '{k:03}.mp4'\n")).collect::<String>())?;
    let mut join = Command::new("ffmpeg");
    join.args(["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-i"]).arg(&list).args(["-c", "copy"]);
    if !o.h264 {
        join.args(["-tag:v", "hvc1"]);
    }
    ensure!(join.args(["-movflags", "+faststart"]).arg(&o.out).status()?.success(), "ffmpeg n'a pas pu coller les tronçons");
    (0..count).map(part).chain([list, parts.join("commande.txt")]).try_for_each(std::fs::remove_file)?;
    // Whatever else is in there is not ours.
    let _ = std::fs::remove_dir(&parts);
    println!("Fini en {:.0} min : {}", start.elapsed().as_secs_f64() / 60.0, o.out.display());
    Ok(())
}
