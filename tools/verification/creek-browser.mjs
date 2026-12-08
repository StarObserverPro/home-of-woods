// Actual camp renderer, fixed river cameras and explicitly sampled presentation time.
// BROWSER_PATH=/usr/bin/chromium EVIDENCE_DIR=/tmp/how-creek node tools/verification/creek-browser.mjs
import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = path.resolve(process.env.EVIDENCE_DIR ?? '/tmp/how-creek-review');
const origin = process.env.HOW_REVIEW_ORIGIN ?? 'http://127.0.0.1:5203';
const selection = process.env.REVIEW_FLOW ?? 'all';
const canvasSelector = 'canvas[aria-label="森林之家可玩山谷"]';
const digest = value => createHash('sha256').update(value).digest('hex');
assert.ok(out !== path.resolve(root) && !out.startsWith(path.resolve(root) + path.sep), 'Keep images outside the repository');
assert.ok(['all', 'desktop', 'mobile'].includes(selection), 'REVIEW_FLOW must be all, desktop or mobile');
const report = {
  status:'running', startedAt:new Date().toISOString(), origin,
  sourceRevision:process.env.SOURCE_REVISION ?? execFileSync('git', ['rev-parse', 'HEAD'], {cwd:root, encoding:'utf8'}).trim(),
  inputs:{seed:104729, hour:14, weather:'sunny', dpr:1, seconds:0, player:{x:3, z:48},
    cameras:['creekNear', 'creekBank', 'creek'], viewports:[{width:1100, height:760}, {width:390, height:844}]},
  limits:[
    'The fixture uses the normal starter-state, serialization and browser save-store paths, then loads the actual game. Its player starts at the creek waypoint; this is not evidence of walking there.',
    'Every PNG is read from the live game canvas synchronously after the existing zero-dt render, with world state, input and fixed-step remainder held.',
    'The temporal series explicitly samples river presentation at 12 fps. It checks authored continuity but is not a real-time frame-rate or high-frequency shimmer benchmark.',
    'Headless Chromium/SwiftShader and a phone viewport do not measure physical phone GPU performance. PNGs still require visual inspection.',
  ],
  flows:[], frames:[], holds:[], errors:[], warnings:[], failedRequests:[], optionalAssets:[],
};
let server, serverLog = '', serverFailure, browser, context, page, flow, phase = 'startup';
let pageFailure, rejectPageFailure;
const state = () => page.evaluate(() => JSON.parse(document.querySelector('#runtime-stats').textContent).current);
const optionalCharacter = url => /^\/__local-character\/(?:j01|villager-j01|villager-j01-02|villager-j02|villager-j02-02)\.glb$/.test(new URL(url, origin).pathname);
const wait = (predicate, argument, timeout = 120000) => page.waitForFunction(predicate, argument, {timeout, polling:100});

async function checkpoint() {
  report.phase = phase;
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  if (server) await fs.writeFile(path.join(out, 'vite.log'), serverLog);
}

async function startServer() {
  if (!process.env.HOW_REVIEW_ORIGIN) {
    const url = new URL(origin);
    server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', url.hostname, '--port', url.port, '--strictPort'],
      {cwd:root, stdio:['ignore', 'pipe', 'pipe']});
    for (const stream of [server.stdout, server.stderr]) stream.on('data', bytes => { serverLog = (serverLog + bytes).slice(-60000); });
    server.on('error', error => { serverFailure = String(error); });
  }
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (serverFailure || server && server.exitCode !== null) throw Error('Vite failed: ' + (serverFailure ?? serverLog));
    try { if ((await fetch(origin, {signal:AbortSignal.timeout(1500)})).ok) return; } catch { /* bounded readiness retry */ }
    await delay(200);
  }
  throw Error('Vite readiness timeout: ' + serverLog);
}

function checkScene(s, name) {
  assert.equal(s.seed, report.inputs.seed, name + ': fixed seed');
  assert.equal(s.gameTime, 0, name + ': world time is frozen');
  assert.equal(s.shaderErrors, 0, name + ': shaders compile');
  assert.equal(s.contextLost, false, name + ': live WebGL context');
  assert.equal(s.sceneSpace.active, 'outdoor', name + ': actual outdoor scene');
  assert.ok(s.drawCalls > 0 && s.triangles > 0, name + ': actual geometry');
  assert.equal(s.river.renderTargets, 1, name + ': one shared reflection target');
  assert.equal(s.river.disposed, false, name + ': river is live');
  assert.equal(s.river.enabled, true, name + ': scene reflection remains enabled');
  if (report.inputs.cameras.includes(s.scenePreset))
    assert.ok(s.river.reflectionPasses > 0, name + ': reflection rendered in the water view');
}

async function fresh(viewport) {
  flow = {name:viewport.width < 600 ? 'mobile' : 'desktop', viewport, status:'running'};
  report.flows.push(flow); phase = flow.name + ': fixture'; console.log('CREEK_PHASE', phase);
  context = await browser.newContext({viewport, deviceScaleFactor:1, hasTouch:viewport.width < 600});
  page = await context.newPage(); page.setDefaultTimeout(60000);
  const observed = flow;
  const rejectObservedFailure = rejectPageFailure;
  const failBrowser = message => {
    report.errors.push({flow:observed.name, phase, message});
    if (!observed.closing) rejectObservedFailure(new Error(observed.name + ': ' + message));
  };
  page.on('pageerror', error => failBrowser(String(error)));
  page.on('crash', () => failBrowser('Browser page crashed'));
  page.on('console', entry => {
    const message = entry.text(), url = entry.location().url;
    if (entry.type() === 'error' && optionalCharacter(url || origin) && /404/.test(message)) return;
    if (entry.type() === 'error' || /GL_INVALID|WebGL.*(?:error|lost)|shader.*(?:ERROR|failed)|VALIDATE_STATUS false/i.test(message))
      failBrowser(message);
    else if (entry.type() === 'warning') report.warnings.push({flow:observed.name, phase, message});
  });
  page.on('requestfailed', request => {
    if (!observed.closing && !request.failure()?.errorText.includes('ERR_ABORTED'))
      report.failedRequests.push({flow:observed.name, url:request.url(), failure:request.failure()});
  });
  page.on('response', response => {
    if (!response.url().startsWith(origin)) return;
    if (optionalCharacter(response.url()) && [204, 404].includes(response.status())) {
      report.optionalAssets.push({flow:observed.name, url:response.url(), status:response.status()}); return;
    }
    if (response.status() >= 400) report.failedRequests.push({flow:observed.name, url:response.url(), status:response.status()});
  });
  await page.route('**/__creek-fixture', route => route.fulfill({contentType:'text/html',
    body:'<!doctype html><link rel="icon" href="data:,"><title>Creek review starter fixture</title>'}));
  await page.goto(origin + '/__creek-fixture', {waitUntil:'domcontentloaded'});
  flow.fixture = await page.evaluate(async inputs => {
    const {createStarterState} = await import('/src/domain/state.ts');
    const {createWeather} = await import('/src/domain/weather.ts');
    const {createSaveContext} = await import('/src/domain/save-context.ts');
    const {serializeWorldSave} = await import('/src/domain/world-save.ts');
    const {createBrowserWorldSaveStore} = await import('/src/app/world-save-store.ts');
    const state = createStarterState(), store = createBrowserWorldSaveStore();
    state.player = {...state.player, ...inputs.player, moving:false};
    state.weather = {...createWeather(state.time), kind:inputs.weather, auto:false};
    const raw = await serializeWorldSave(state, createSaveContext(), {sequence:1, savedAt:0});
    if (!await store.compareAndSwap(await store.read(), {primary:raw, backup:raw})) throw Error('Cannot commit creek starter fixture');
    return {seed:state.seed, time:state.time, player:state.player, weather:state.weather};
  }, report.inputs);
  await page.goto(origin + '/?inspect=1&hour=14', {waitUntil:'domcontentloaded'});
  await wait(() => {
    const failed = document.querySelector('#game-entry[data-entry-phase="error"]');
    if (failed) throw Error('Game entry failed: ' + (failed.querySelector('.entry-error')?.textContent ?? failed.textContent));
    return ![...document.querySelectorAll('.loading')].some(element =>
      element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden');
  }, undefined, 180000);
  await wait(() => {
    const s = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current;
    return !!window.__HOW_CAPTURE_HOLD__ && !!window.__HOW_WATER_REVIEW__ && s?.frameWork?.pending === 0 && s.loop.mode === 'stopped';
  }, undefined, 180000);
  await page.locator('details.diagnostics').evaluate(element => { element.open = true; });
  const initial = await state(); checkScene(initial, phase);
  assert.equal(initial.appearance.hour, report.inputs.hour);
  assert.equal(initial.worldState.weather.kind, report.inputs.weather);
  assert.equal(initial.worldState.weather.auto, false);
  assert.equal((await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.read())).owners.manualPause, true);
  flow.initial = {worldSha256:digest(JSON.stringify(initial.worldState)), player:initial.player,
    river:initial.river, camera:initial.sceneSpace.outdoorCamera};
  await checkpoint();
}

async function camera(name) {
  phase = flow.name + ': ' + name; console.log('CREEK_PHASE', phase);
  await page.getByLabel('场景观察位置').selectOption(name, {force:true});
  await wait(name => {
    const s = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    return s.scenePreset === name && s.frameWork.pending === 0 && s.loop.mode === 'stopped';
  }, name);
}

async function held(name, callback) {
  const hold = await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.begin());
  try { return await callback(); }
  finally {
    const release = await page.evaluate(token => window.__HOW_CAPTURE_HOLD__.end(token), hold.token);
    assert.equal(release.released, true);
    assert.equal(release.held.world, hold.before.world, name + ': sampling preserves world state');
    assert.equal(release.held.accumulator, hold.before.accumulator, name + ': sampling preserves fixed-step remainder');
    assert.deepEqual(release.held.input, hold.before.input, name + ': sampling preserves input');
    assert.equal(release.held.loop.frames, hold.before.loop.frames, name + ': no second frame owner');
    report.holds.push({name, worldSha256:digest(hold.before.world), frames:release.held.loop.frames});
  }
}

async function capture(name, {seconds = 0, mode = 'final', optics = 'final'} = {}) {
  const result = await page.evaluate(({selector, seconds, mode, optics}) => {
    const previous = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    const before = previous.sceneSpace.outsideFrames;
    // The water sample already renders. Do not submit a second scene/reflector
    // pass for every frame of a series whose post settings are unchanged.
    if (previous.atmosphere.mode !== 'final' || previous.optics.mode !== optics)
      window.__HOW_RENDER_REVIEW__.set({atmosphere:'final', optics});
    window.__HOW_WATER_REVIEW__.sample({seconds, mode});
    const canvas = document.querySelector(selector), gl = canvas.getContext('webgl2');
    if (!gl || gl.isContextLost()) throw Error('Live WebGL2 required');
    // Read before yielding: the game deliberately does not preserve its drawing buffer.
    const png = canvas.toDataURL('image/png'), pixels = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let nonblack = 0; const colors = new Set();
    for (let i = 0; i < pixels.length; i += 64) {
      if (pixels[i] > 4 || pixels[i + 1] > 4 || pixels[i + 2] > 4) nonblack++;
      colors.add((pixels[i] >> 4) * 256 + (pixels[i + 1] >> 4) * 16 + (pixels[i + 2] >> 4));
    }
    return {png, before, width:canvas.width, height:canvas.height, nonblack, colorBins:colors.size,
      glError:gl.getError(), contextLost:gl.isContextLost()};
  }, {selector:canvasSelector, seconds, mode, optics});
  const bytes = Buffer.from(result.png.split(',')[1], 'base64');
  await fs.writeFile(path.join(out, name + '.png'), bytes);
  await wait(({before, seconds, mode, optics}) => {
    const s = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    return s.loop.mode === 'stopped' && s.sceneSpace.outsideFrames > before &&
      s.river.visualTime === seconds && s.river.debugMode === mode && s.optics.mode === optics;
  }, {before:result.before, seconds, mode, optics});
  const s = await state(); checkScene(s, name);
  assert.equal(result.width, flow.viewport.width); assert.equal(result.height, flow.viewport.height);
  assert.equal(result.glError, 0); assert.equal(result.contextLost, false);
  assert.ok(result.nonblack > 1000 && result.colorBins > 16, name + ': nonblack real scene');
  assert.ok(bytes.length > 10000, name + ': nonempty canvas capture');
  if (optics === 'off') assert.equal(s.optics.active, false, name + ': post effects disabled');
  const {png:_, ...image} = result;
  const frame = {name, file:name + '.png', sampled:true, requested:{seconds, mode, optics},
    seed:s.seed, gameTime:s.gameTime, player:s.player, worldSha256:digest(JSON.stringify(s.worldState)),
    viewport:flow.viewport, dpr:1, camera:s.sceneSpace.outdoorCamera, scenePreset:s.scenePreset,
    appearance:s.appearance, river:s.river, optics:s.optics, atmosphere:s.atmosphere,
    shaderErrors:s.shaderErrors, drawCalls:s.drawCalls, triangles:s.triangles, gpu:s.gpu,
    graphicsBackend:s.graphicsBackend, image, pngBytes:bytes.length, pngSha256:digest(bytes)};
  report.frames.push(frame);
  console.log('CREEK_FRAME', name, JSON.stringify({seconds, mode, drawCalls:s.drawCalls, triangles:s.triangles}));
  await checkpoint();
  return frame;
}

async function review() {
  for (const view of report.inputs.cameras) {
    await camera(view);
    await held(flow.name + '-' + view, async () => {
      const first = await capture(flow.name + '-' + view + '-final');
      if (view !== 'creekNear') return;
      const off = await capture(flow.name + '-' + view + '-no-post', {optics:'off'});
      assert.deepEqual(off.camera.position, first.camera.position, 'Post-effect comparison has the same camera');
      assert.equal(off.worldSha256, first.worldSha256);
      const repeat = await capture(flow.name + '-creekNear-frozen-repeat', {optics:'off'});
      assert.equal(repeat.pngSha256, off.pngSha256, 'Identical river time and camera must produce repeatable pixels');
      const modes = flow.name === 'desktop' ? ['normals', 'crest', 'foam', 'flow'] : ['normals', 'foam'];
      for (const mode of modes) await capture(flow.name + '-creekNear-' + mode, {mode, optics:'off'});
    });
  }
  await camera('creekBank');
  const frameCount = flow.name === 'desktop' ? 16 : 4, fps = flow.name === 'desktop' ? 12 : 3;
  await held(flow.name + '-temporal', async () => {
    const hashes = new Set();
    for (let i = 0; i < frameCount; i++) {
      const f = await capture(flow.name + '-motion-' + String(i).padStart(3, '0'), {seconds:i / fps, optics:'off'});
      hashes.add(f.pngSha256);
    }
    assert.ok(hashes.size > 1, 'River motion changes the rendered image');
    flow.temporal = {frames:frameCount, sampledFps:fps, firstSeconds:0, lastSeconds:(frameCount - 1) / fps,
      distinctImages:hashes.size, filePattern:flow.name + '-motion-%03d.png'};
  });
  // Video playback reconstructs the declared sample rate; it does not time the renderer.
  try {
    const file = flow.name + '-motion.mp4';
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps),
      '-i', path.join(out, flow.temporal.filePattern), '-frames:v', String(frameCount),
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart', path.join(out, file)],
    {timeout:20000, stdio:['ignore', 'pipe', 'pipe']});
    flow.temporal.video = {file, bytes:(await fs.stat(path.join(out, file))).size};
  } catch (error) {
    flow.temporal.video = {available:false, reason:String(error), fallback:'The complete PNG sequence remains available.'};
  }
  flow.status = 'passed';
}

await fs.mkdir(out, {recursive:true});
try {
  await startServer();
  browser = await chromium.launch({headless:true,
    ...(process.env.BROWSER_PATH ? {executablePath:process.env.BROWSER_PATH} : {}),
    args:['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  report.browser = browser.version();
  for (const viewport of report.inputs.viewports) {
    if (selection === 'desktop' && viewport.width < 600 || selection === 'mobile' && viewport.width >= 600) continue;
    // Console shader failures and page exceptions abort a pending entry/wait
    // immediately. Keep their actual diagnostic instead of a later timeout.
    pageFailure = new Promise((_, reject) => { rejectPageFailure = reject; });
    pageFailure.catch(() => {});
    await Promise.race([fresh(viewport), pageFailure]);
    await Promise.race([review(), pageFailure]);
    flow.closing = true; await context.close(); context = null; page = null;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error); report.stack = error.stack; process.exitCode = 1;
  if (flow) flow.status = 'failed';
  if (page) {
    try { report.failureState = await state(); } catch { /* preserve earlier evidence */ }
    try { await page.screenshot({path:path.join(out, 'failure.png'), timeout:10000}); } catch { /* browser may have failed */ }
  }
} finally {
  if (flow) flow.closing = true;
  await context?.close().catch(() => {}); await browser?.close().catch(() => {}); server?.kill('SIGTERM');
  report.finishedAt = new Date().toISOString(); await checkpoint();
  console.log(JSON.stringify({status:report.status, failure:report.failure, frames:report.frames.length, out}));
}
