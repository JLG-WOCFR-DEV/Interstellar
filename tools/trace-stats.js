#!/usr/bin/env node
'use strict';
// Sample the production tracers on the benchmark views and report
// attempts, rejects and unresolved rate. Same camera, FOV and step count.
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const T = require('./schwarzschild-table');
const root = path.join(__dirname, '..');
const views = [
  { name: 'schwarzschild-far', metric: 'schwarzschild', dist: 17.5, pitch: 0.068, spin: 0 },
  { name: 'schwarzschild-near', metric: 'schwarzschild', dist: 4, pitch: 0.6, spin: 0 },
  { name: 'kerr-far', metric: 'kerr', dist: 17.5, pitch: 0.068, spin: 0.6 },
  { name: 'kerr-near', metric: 'kerr', dist: 3, pitch: 0.35, spin: 0.6 },
  { name: 'kerr-high-spin', metric: 'kerr', dist: 3, pitch: 1, spin: 0.998 }
];
const W = 64, H = 36, FOV = 46, STEPS = 130, YAW = 0.28;
function packTable(src, w, h, ch){
  const out = new Float32Array(w * h * 4);
  for(let i = 0; i < w * h; i++){
    const a = src[i * ch], b = ch > 1 ? src[i * ch + 1] : 0;
    out[i * 4] = Number.isFinite(a) ? a : 0;
    out[i * 4 + 1] = Number.isFinite(b) ? b : 0;
    out[i * 4 + 3] = 1;
  }
  return { width: w, height: h, data: Array.from(out) };
}
const D = T.generateDeflection(128, 128, 3e-4);
const A = T.generateApsis(1024, 6e-5);
const U = T.generateInverseRadius(128, 64, 2e-4);
const tables = {
  defl: packTable(D.data, 128, 128, 2),
  apsis: packTable(A.data, 1024, 1, 1),
  inv: packTable(U.data, 128, 64, 2)
};
function camera(view){
  const cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
  const cy = Math.cos(YAW), sy = Math.sin(YAW);
  const pos = [view.dist * cp * sy, view.dist * sp, view.dist * cp * cy];
  const f = [-pos[0], -pos[1], -pos[2]];
  const fl = Math.hypot(...f) || 1;
  const fwd = [f[0] / fl, f[1] / fl, f[2] / fl];
  let r = [-fwd[2], 0, fwd[0]];
  const rl = Math.hypot(...r);
  r = rl < 1e-4 ? [1, 0, 0] : [r[0] / rl, r[1] / rl, r[2] / rl];
  const u = [r[1] * fwd[2] - r[2] * fwd[1], r[2] * fwd[0] - r[0] * fwd[2], r[0] * fwd[1] - r[1] * fwd[0]];
  return { pos, rot: [r[0], r[1], r[2], u[0], u[1], u[2], -fwd[0], -fwd[1], -fwd[2]] };
}
function quantile(sorted, q){
  if(!sorted.length) return 0;
  const x = (sorted.length - 1) * q, i = Math.floor(x), f = x - i;
  return sorted[i] * (1 - f) + sorted[Math.min(i + 1, sorted.length - 1)] * f;
}
function summarize(pixels){
  const names = ['unresolved', 'captured', 'escaped', 'absorbed', 'invalid'];
  const counts = [0, 0, 0, 0, 0];
  const attempts = [], rejects = [];
  let attSum = 0, rejSum = 0;
  for(let i = 0; i < pixels.length; i += 4){
    const status = Math.round(pixels[i]);
    const att = pixels[i + 1], acc = pixels[i + 2];
    if(status >= 0 && status < 5) counts[status]++;
    else counts[4]++;
    attempts.push(att);
    const rej = Math.max(0, att - acc);
    rejects.push(rej);
    attSum += att; rejSum += rej;
  }
  attempts.sort((a, b) => a - b);
  const n = attempts.length;
  const hist = {};
  names.forEach((k, i) => { hist[k] = counts[i] / n; });
  return {
    samples: n,
    status: hist,
    unresolvedRate: hist.unresolved,
    medianAttempts: quantile(attempts, 0.5),
    p95Attempts: quantile(attempts, 0.95),
    rejectRate: attSum > 0 ? rejSum / attSum : 0
  };
}

(async()=>{
  const server = http.createServer((req, res) => res.end('<!doctype html><title>trace stats</title>'));
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  let browser;
  const tableOn = process.env.TABLE !== '0';
  const report = { views: views.map(v => v.name), grid: [W, H], steps: STEPS, fov: FOV, table: tableOn, results: [] };
  try {
    browser = await chromium.launch({
      headless: true, executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
      args: ['--no-sandbox', '--enable-unsafe-webgpu', ...(process.env.GPU_ARGS || '').split(' ').filter(Boolean)]
    });
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port);
    const api = process.env.API || 'webgl2';
    assert.equal(api, 'webgl2', 'trace-stats measures the WebGL2 production path');
    const src = fs.readFileSync(path.join(root, 'shaders/glsl/scene.glsl'), 'utf8');
    const cams = views.map(camera);
    const pixels = await page.evaluate(async({ src, views, cams, tables, tableOn, W, H, STEPS, FOV }) => {
      const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
      const gl = canvas.getContext('webgl2');
      if(!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('float WebGL2 unavailable');
      const compile = (type, code) => {
        const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s);
        if(!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, '#version 300 es\nout vec2 vUv; void main(){ vec2 q=vec2((gl_VertexID<<1)&2,gl_VertexID&2);vUv=q;gl_Position=vec4(q*2.-1.,0.,1.);}'));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, src.slice(0, src.indexOf('void main(){')) + `
void main(){
  vec2 uv = (vUv*2.0-1.0);
  uv.x *= uRes.x/uRes.y;
  vec4 photon = launchPhoton(normalize(vec3(uv, -uFocal)));
  TraceResult ray;
  if(kerrOn() > 0.5) ray = traceKerrSky(uCamPos, photon, 0.0, true);
  else ray = traceSchwarzschildSky(uCamPos, photon, true);
  fragColor = ray.stats;
}`));
      gl.linkProgram(p); if(!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      gl.useProgram(p);
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, W, H, 0, gl.RGBA, gl.FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('float framebuffer');
      const loc = name => gl.getUniformLocation(p, name);
      const bindDummy = (unit, locName, data, w, h) => {
        const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if(loc(locName)) gl.uniform1i(loc(locName), unit);
      };
      const sky = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sky);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.uniform1i(loc('uSky'), 0);
      bindDummy(1, 'uDefl', new Float32Array(tables.defl.data), tables.defl.width, tables.defl.height);
      bindDummy(2, 'uApsis', new Float32Array(tables.apsis.data), tables.apsis.width, tables.apsis.height);
      bindDummy(3, 'uInv', new Float32Array(tables.inv.data), tables.inv.width, tables.inv.height);
      gl.uniform1f(loc('uSkyGain'), 1);
      gl.uniform2f(loc('uRes'), 640, 360);
      gl.uniform1f(loc('uFocal'), 1 / Math.tan(FOV * Math.PI / 360));
      gl.uniform1f(loc('uSteps'), STEPS);
      gl.uniform1f(loc('uLook'), 1);
      if(loc('uTable')) gl.uniform1f(loc('uTable'), tableOn ? 1 : 0);
      gl.uniform4fv(loc('uBeta'), [0, 0, 0, 0]);
      gl.viewport(0, 0, W, H);
      const out = [];
      for(let i = 0; i < views.length; i++){
        const v = views[i], c = cams[i];
        gl.uniform3fv(loc('uCamPos'), c.pos);
        gl.uniformMatrix3fv(loc('uCamRot'), false, c.rot);
        gl.uniform4f(loc('uPhys'), 1, 1, v.metric === 'kerr' ? 1 : 0, v.spin);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const pix = new Float32Array(W * H * 4);
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, pix);
        out.push(Array.from(pix));
      }
      if(gl.getError() !== gl.NO_ERROR) throw new Error('WebGL stats readback');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return out;
    }, { src, views, cams, tables, tableOn, W, H, STEPS, FOV });
    pixels.forEach((pix, i) => {
      const stats = summarize(pix);
      const row = { name: views[i].name, metric: views[i].metric, spin: views[i].spin, ...stats };
      report.results.push(row);
      assert.equal(stats.status.invalid, 0, views[i].name + ' invalid rays');
      if(views[i].metric === 'schwarzschild')
        assert.equal(stats.unresolvedRate, 0, views[i].name + ' Sch unresolved');
      else if(views[i].name === 'kerr-far')
        assert(stats.unresolvedRate < 0.01, views[i].name + ' unresolved rate ' + stats.unresolvedRate);
      else if(views[i].name === 'kerr-near')
        assert(stats.unresolvedRate < 0.05, views[i].name + ' unresolved rate ' + stats.unresolvedRate);
      else
        assert(stats.unresolvedRate < 0.75, views[i].name + ' unresolved rate ' + stats.unresolvedRate);
      console.log(JSON.stringify(row));
    });
    if(process.env.REPORT) fs.writeFileSync(process.env.REPORT, JSON.stringify(report, null, 2) + '\n');
  } finally {
    if(browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
