#!/usr/bin/env node
'use strict';
/** U1.a — fixture minimale du masque noir. Un facteur par cas. Pas une batterie. */
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'docs/validation/ux/U1');
fs.mkdirSync(outDir, {recursive: true});

function sha256(file){
  return createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
}
function git(...args){
  return execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trim();
}

const FIXTURE_QUERY = [
  'nointro=1',
  'api=webgl2',
  'hdr=0',
  'metric=schwarzschild',
  'kerr=0',
  'cam=orbit',
  'style=cinema',
  'compare=0',
  'guides=0',
  'adapt=0',
  'expo=0.25',
  'bloom=1',
  'stars=1',
  'doppler=1',
  'lensing=1',
  'paused=1',
  'snap=1'
].join('&');

const tag = process.env.U1_TAG || 'default';
const gpuArgs = (process.env.GPU_ARGS || '').split(' ').filter(Boolean);
const extra = process.env.U1_CASES;
const cases = extra === 'high-1280'
  ? [{id: `${tag}-high-1280x720-dpr1`, width: 1280, height: 720, dpr: 1, quality: 'high'}]
  : extra === 'medium-1280'
    ? [{id: `${tag}-medium-1280x720-dpr1`, width: 1280, height: 720, dpr: 1, quality: 'medium'}]
    : extra === 'bloom-off-1280'
      ? [{id: `${tag}-bloomoff-1280x720-dpr1`, width: 1280, height: 720, dpr: 1, quality: 'medium', bloom: 0}]
      : extra === 'sample1-1280'
        ? [{id: `${tag}-sample1-1280x720-dpr1`, width: 1280, height: 720, dpr: 1, quality: 'medium', samples: 1}]
        : [
          {id: `${tag}-medium-1280x720-dpr1`, width: 1280, height: 720, dpr: 1, quality: 'medium'},
          {id: `${tag}-medium-640x360-dpr1`, width: 640, height: 360, dpr: 1, quality: 'medium'}
        ];



(async () => {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const stars = fs.readFileSync(path.join(root, 'stars.js'), 'utf8');
  const files = {'/': index, '/index.html': index, '/stars.js': stars};
  if(fs.existsSync(path.join(root, 'milkyway.js'))) files['/milkyway.js'] = fs.readFileSync(path.join(root, 'milkyway.js'), 'utf8');
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://localhost').pathname;
    if(p === '/favicon.ico'){ res.writeHead(204).end(); return; }
    if(!(p in files)){ res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', p.endsWith('.js') ? 'text/javascript' : 'text/html');
    res.end(files[p]);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({
    headless: process.env.HEADFUL !== '1',
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox', '--enable-unsafe-webgpu', ...gpuArgs]
  });
  const report = {
    lot: 'U1.a',
    tag,
    gpuArgs,
    protocol: 'fresh context, WebGL2/SDR, simple view, live RAF, screenshot + app PNG; one factor per case',
    revision: {
      application: git('rev-parse', 'HEAD'),
      dirty: !!git('status', '--porcelain'),
      indexHtml: sha256('index.html'),
      starsJs: sha256('stars.js')
    },
    browser: browser.version(),
    fixtureQueryBase: FIXTURE_QUERY,
    missingFromAuditA: [
      'CUA embedded browser (this protocol uses Playwright Chromium)',
      'exact CUA DPR',
      'stored settings present during A (this protocol clears localStorage)',
      'quality=auto (A options showed Auto; first cases pin medium)'
    ],
    cases: []
  };
  try {
    for(const spec of cases){
      const context = await browser.newContext({
        viewport: {width: spec.width, height: spec.height},
        deviceScaleFactor: spec.dpr,
        reducedMotion: 'reduce'
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => {
        if(m.type() === 'error' || (m.type() === 'warning' && m.text().startsWith('draw')))
          errors.push(m.text());
      });
      await page.addInitScript(() => { localStorage.clear(); });
      const bloom = spec.bloom === 0 ? 0 : 1;
      const needSamples = spec.samples || 8;
      const url = origin + '/?' + FIXTURE_QUERY.replace(/bloom=\d/, 'bloom=' + bloom) + '&quality=' + spec.quality;
      await page.goto(url, {waitUntil: 'domcontentloaded'});
      await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, {timeout: 90000, polling: 100});
      await page.waitForFunction((n) => typeof renderState === 'string' && renderState === 'ready' && sampleCount >= n, needSamples, {timeout: 20000, polling: 50});
      const diag = await page.evaluate(() => {
        const gl = canvas.getContext('webgl2');
        const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
        const adapter = gl ? (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : null;
        return {
          api: renderer && renderer.api,
          adapter,
          canvasCss: [canvas.clientWidth, canvas.clientHeight],
          canvasBuffer: [canvas.width, canvas.height],
          drawingBuffer: gl ? [gl.drawingBufferWidth, gl.drawingBufferHeight] : null,
          sceneSize: renderer && renderer.sceneSize,
          sampleCount,
          q: _q,
          steps: _steps,
          dprCap: _dprCap,
          devicePixelRatio,
          inner: [innerWidth, innerHeight],
          quality: settings.quality,
          scale: settings.scale,
          expo: settings.expo,
          paused: settings.paused,
          vig: settings.vig,
          bloomOn: settings.bloomOn,
          ana: settings.ana,
          ghost: settings.ghost,
          ca: settings.ca,
          style: settings.style,
          metric: settings.metric,
          cam: settings.cam,
          compare: settings.compare,
          guides: settings.guides,
          cinemaFormat: settings.cinema,
          hdrMode: settings.hdrMode,
          autoQuality,
          recoveryHidden: document.getElementById('recovery').hidden,
          barsOn: document.getElementById('bars')?.classList.contains('on') || false,
          uiOpacity: getComputedStyle(document.getElementById('ui')).opacity
        };
      });
      await page.evaluate(() => {
        window.__u1Png = null;
        saveCaptureBlob = function(blob){ window.__u1Png = blob; };
        armScreenshot();
      });
      await page.waitForFunction(() => !!window.__u1Png, null, {timeout: 8000});
      const appPngB64 = await page.evaluate(async () => {
        const buf = new Uint8Array(await window.__u1Png.arrayBuffer());
        let s = '';
        for(let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]);
        return btoa(s);
      });
      const compact = await page.evaluate(async () => {
        const bmp = await createImageBitmap(window.__u1Png);
        const c = document.createElement('canvas');
        c.width = bmp.width; c.height = bmp.height;
        const ctx = c.getContext('2d', {willReadFrequently: true});
        ctx.drawImage(bmp, 0, 0);
        const {data, width, height} = ctx.getImageData(0, 0, c.width, c.height);
        const lum = (i) => 0.2126*data[i] + 0.7152*data[i+1] + 0.0722*data[i+2];
        const region = (x0, y0, x1, y1) => {
          let sum = 0, n = 0, hot = 0, maxL = 0;
          for(let y = y0; y < y1; y++){
            for(let x = x0; x < x1; x++){
              const L = lum((y*width + x)*4);
              sum += L; n++; if(L > 40) hot++; if(L > maxL) maxL = L;
            }
          }
          return {mean: n ? sum/n : 0, hotFrac: n ? hot/n : 0, max: maxL, n};
        };
        const left = region(0, Math.floor(height*0.45), Math.floor(width*0.18), Math.ceil(height*0.55));
        const right = region(Math.ceil(width*0.82), Math.floor(height*0.45), width, Math.ceil(height*0.55));
        const center = region(Math.floor(width*0.30), Math.floor(height*0.35), Math.ceil(width*0.70), Math.ceil(height*0.65));
        const full = region(0, 0, width, height);
        const rectilinearHole = center.mean < 8 && center.hotFrac < 0.02 && Math.max(left.hotFrac, right.hotFrac) > 0.08;
        return {
          width, height, full, center, left, right, rectilinearHole,
          note: rectilinearHole
            ? 'center near-black while left/right mid-band stay hot — same class as audit A'
            : (full.mean < 4 ? 'almost entirely black' : 'no rectilinear center hole by this metric')
        };
      });
      const shotPath = path.join(outDir, spec.id + '-screenshot.png');
      const pngPath = path.join(outDir, spec.id + '-app.png');
      await page.screenshot({path: shotPath, type: 'png'});
      fs.writeFileSync(pngPath, Buffer.from(appPngB64, 'base64'));
      report.cases.push({
        ...spec,
        url: '/?' + FIXTURE_QUERY + '&quality=' + spec.quality,
        diag,
        errors,
        analysis: compact,
        files: {
          screenshot: path.relative(root, shotPath),
          appPng: path.relative(root, pngPath)
        }
      });
      await context.close();
    }
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
  const reportName = process.env.U1_REPORT
    || (extra && extra !== 'medium-pair' ? `u1a-${tag}-${extra}-report.json`
      : (tag === 'default' ? 'u1a-report.json' : `u1a-${tag}-report.json`));
  const out = path.join(outDir, reportName);
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    report: path.relative(root, out),
    cases: report.cases.map(c => ({id: c.id, hole: c.analysis.rectilinearHole, note: c.analysis.note, errors: c.errors.length}))
  }, null, 2));
})().catch(e => { console.error(e); process.exitCode = 1; });
