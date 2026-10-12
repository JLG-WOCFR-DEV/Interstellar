#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const F = require('./fixtures');
const H = require('./browser-harness');
const L = require('./view-link');

(async () => {
  const o = F.options('browser');
  o.samples = 1;
  o.width = 1280; o.height = 720;
  o.sceneSize = [
    Math.max(2, Math.round(o.width * F.qualities[o.quality].scale)),
    Math.max(2, Math.round(o.height * F.qualities[o.quality].scale))
  ];
  const run = await H.start(o);
  try {
    const api = o.apis[0];
    const context = await run.browser.newContext({
      viewport: { width: o.width, height: o.height }, deviceScaleFactor: o.dpr
    });
    const page = await H.openApp(run, o, api, true, o.table, context);
    const q = '&quality=' + o.quality + '&api=' + api + (o.table ? '' : '&table=0');
    await page.goto(run.url + '/?nointro=1&preset=pair' + q);
    await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    const pair = await page.evaluate(() => {
      const href = viewUrl().toString();
      const u = new URL(href);
      settings.paused = true;
      const frozen = viewUrl();
      return {
        compare: settings.compare,
        spin: settings.spin,
        style: settings.style,
        metric: settings.metric,
        expo: settings.expo,
        href,
        hasCompare: u.searchParams.get('compare'),
        v: u.searchParams.get('v'),
        snap: frozen.searchParams.get('snap'),
        cam: frozen.searchParams.get('cam'),
        file: captureFilename(),
        fallback: typeof showLinkFallback === 'function',
        select: document.getElementById('oPreset')?.value
      };
    });
    assert.equal(pair.compare, true);
    assert.equal(pair.spin, 0);
    assert.equal(pair.style, 'physics');
    assert.equal(pair.metric, 'kerr');
    assert.equal(pair.hasCompare, '1');
    assert.equal(pair.v, '1');
    assert.equal(pair.snap, '1');
    assert.equal(pair.cam, 'orbit');
    assert.equal(pair.select, 'pair');
    assert.equal(pair.file, L.captureFilename({ compare: true, spin: 0, style: 'physics', paused: true }));
    assert.equal(pair.fallback, true);

    await page.goto(run.url + '/?nointro=1&kerr=1&yaw=0.28' + q);
    await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    const legacy = await page.evaluate(() => ({
      compare: settings.compare,
      style: settings.style,
      snap: new URL(viewUrl()).searchParams.get('snap'),
      cam: settings.cam
    }));
    assert.equal(legacy.compare, false, 'legacy kerr+yaw does not force compare');
    assert.equal(legacy.style, 'cinema');

    // Film must restore from selection, storage and URL without changing API
    // or quality. In particular preset defaults must not re-enable Doppler.
    await page.click('#gear');
    await page.evaluate(()=>{settings.stars=false;settings.bloomOn=false;settings.jets=true;});
    await page.selectOption('#oPreset','film');
    const film = await page.evaluate(()=>({metric:settings.metric,spin:settings.spin,style:settings.style,doppler:settings.doppler,
      stars:settings.stars,bloom:settings.bloomOn,jets:settings.jets,compare:settings.compare,quality:settings.quality,
      yaw,pitch,dist,fov:settings.fov,api:renderer.api,stored:readStoredSettings(),href:viewUrl().toString(),file:captureFilename()}));
    assert.equal(film.metric,'kerr');assert.equal(film.spin,.6);assert.equal(film.doppler,false);
    assert.equal(film.style,'cinema');assert.equal(film.stars,true);assert.equal(film.bloom,true);
    assert.equal(film.jets,false);assert.equal(film.compare,false);assert.equal(film.quality,o.quality);
    assert.equal(film.yaw,.28);assert.equal(film.pitch,.060);assert.equal(film.dist,17.5);assert.equal(film.fov,46);
    assert(film.api.toLowerCase().includes(api));assert.equal(film.stored.doppler,false);
    assert.equal(film.file,L.captureFilename({metric:'kerr',spin:.6}));
    const storedPage=await context.newPage();await storedPage.addInitScript(()=>{window.requestAnimationFrame=()=>0;});
    await storedPage.goto(run.url+'/?nointro=1'+q);
    await storedPage.waitForFunction(()=>document.getElementById('boot')?.classList.contains('hide'),null,{timeout:90000,polling:100});
    assert.equal(await storedPage.evaluate(()=>settings.doppler),false,'Film survives storage reload');await storedPage.close();
    for(const href of [film.href,run.url+'/?nointro=1&preset=film'+q]){
      await page.goto(href);
      await page.waitForFunction(()=>document.getElementById('boot')?.classList.contains('hide'),null,{timeout:90000,polling:100});
      assert.equal(await page.evaluate(()=>settings.doppler),false,'Film survives encoded and bare preset URLs');
      assert.equal(await page.evaluate(()=>settings.spin),.6);
    }

    await page.goto(run.url + '/?nointro=1&preset=tour' + q);
    await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    const tour = await page.evaluate(() => {
      const u = new URL(viewUrl());
      return { cam: settings.cam, snap: u.searchParams.get('snap'), hrefCam: u.searchParams.get('cam') };
    });
    assert.equal(tour.cam, 'cinematic');
    assert.equal(tour.hrefCam, 'cinematic');
    assert.equal(tour.snap, null, 'live tour is not a frozen instant');

    await page.goto(run.url + '/?nointro=1&metric=kerr' + q);
    await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    await page.click('#gear');
    await page.locator('#advPhys summary').click();
    await page.selectOption('#oMetric', 'schwarzschild');
    const fromKerr = await page.evaluate(() => {
      const u = new URL(viewUrl());
      return {
        settings: settings.metric,
        kerr: u.searchParams.get('kerr'),
        metric: u.searchParams.get('metric'),
        href: u.pathname + u.search
      };
    });
    assert.equal(fromKerr.settings, 'schwarzschild');
    assert.equal(fromKerr.kerr, '0');
    assert.equal(fromKerr.metric, 'schwarzschild');
    await page.goto(run.url + fromKerr.href);
    await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    assert.equal(await page.evaluate(() => settings.metric), 'schwarzschild', 'copied schwarzschild link survives a fresh load');

    await page.goto(run.url + '/?nointro=1&metric=schwarzschild&kerr=0' + q);
    await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    await page.click('#gear');
    await page.locator('#advPhys summary').click();
    await page.selectOption('#oMetric', 'kerr');
    const fromSch = await page.evaluate(() => {
      const u = new URL(viewUrl());
      return { settings: settings.metric, kerr: u.searchParams.get('kerr'), metric: u.searchParams.get('metric'), href: u.pathname + u.search };
    });
    assert.equal(fromSch.settings, 'kerr');
    assert.equal(fromSch.kerr, '1');
    assert.equal(fromSch.metric, 'kerr');
    await page.goto(run.url + fromSch.href);
    await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    assert.equal(await page.evaluate(() => settings.metric), 'kerr', 'copied kerr link survives a fresh load');

    await page.goto(run.url + '/?nointro=1&metric=schwarzschild&kerr=0&cam=geodesic&dist=2' + q);
    await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    await page.click('#gear');
    await page.locator('#advCam summary').click();
    await page.selectOption('#oCam', 'orbit');
    const schOrbit = await page.evaluate(() => {
      dist = 2;
      clampOrbitDist();
      return { cam: settings.cam, dist, min: orbitDistMin() };
    });
    assert.equal(schOrbit.cam, 'orbit');
    assert.equal(schOrbit.min, 4);
    assert.ok(schOrbit.dist >= 4, 'Schwarzschild orbit clamps to 4 Rs after leaving a geodesic URL, got ' + schOrbit.dist);

    await page.goto(run.url + '/?nointro=1&metric=kerr&kerr=1&cam=geodesic&dist=2&spin=0.6' + q);
    await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('hide'), null, { timeout: 90000, polling: 100 });
    await page.click('#gear');
    await page.locator('#advCam summary').click();
    await page.selectOption('#oCam', 'orbit');
    const kerrOrbit = await page.evaluate(() => {
      dist = 2;
      clampOrbitDist();
      return { cam: settings.cam, dist, min: orbitDistMin() };
    });
    assert.equal(kerrOrbit.cam, 'orbit');
    assert.equal(kerrOrbit.min, 2.55);
    assert.ok(kerrOrbit.dist >= 2.55 - 1e-6, 'Kerr orbit keeps its 2.55 Rs bound, got ' + kerrOrbit.dist);

    H.check(page);
    await context.close();
    console.log(JSON.stringify({ ok: 'C5 view link app', file: pair.file, presets: ['pair', 'film', 'tour'], filmStorageAndUrl:true, metricRoundtrip: true }));
  } finally { await run.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
