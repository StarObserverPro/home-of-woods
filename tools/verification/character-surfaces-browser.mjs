/** Main-game material evidence, using real wardrobe controls and paused character samples. */
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { isGraphicsFailure } from './tent-portal-browser.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const origin = process.env.HOW_REVIEW_ORIGIN ?? 'http://127.0.0.1:5199';
const out = path.resolve(process.env.CHARACTER_SURFACES_EVIDENCE_DIR ?? '/tmp/how-cloth-candidate');
const executablePath = process.env.HOW_BROWSER_EXECUTABLE ?? '/tmp/chromium';
assert.ok(out !== path.resolve(root) && !out.startsWith(path.resolve(root) + path.sep), 'Evidence stays outside the repository');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const canvasSelector = 'canvas[aria-label="森林之家可玩山谷"]';
const labels = { hair: '发型', top: '上衣', bottom: '裤装', footwear: '鞋靴', headwear: '帽子', back: '背负' };
const original = { hair: 'original', top: 'original', bottom: 'original', footwear: 'original', headwear: 'none', back: 'none' };
const outfits = [
  { id: 'original', look: original },
  { id: 'field-shirt', look: { ...original, top: 'field-shirt', headwear: 'cap' } },
];
const report = {
  status: 'running', runtimeStatus: 'running', visualReview: 'pending', origin, startedAt: new Date().toISOString(),
  sourceRevision: process.env.SOURCE_REVISION ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  workingDiffSha256: hash(execFileSync('git', ['diff', '--binary', 'HEAD'], { cwd: root })),
  captureInputs: { seed: 104729, hour: 14, seconds: 0, dpr: 1, loadingViewport: { width: 550, height: 380 },
    viewports: [{ width: 1100, height: 760 }, { width: 390, height: 844 }], outfits,
    garmentMotionSample: { viewport: 'desktop', outfit: 'field-shirt', seconds: 25.5 },
    noPost: { optics: 'off' }, rearRotation: { button: '镜头右转', presses: 8 }, farZoom: { button: '缩小', presses: 3 } },
  limits: [
    'Fresh contexts enter the real main game. No model, inventory, runtime state or save is injected.',
    'Outfits are selected using WardrobeLab controls. Every PNG records its explicitly sampled paused pose; the additional garment-motion view uses 25.5 seconds and the others use 0.',
    'The capture hold checks world state, fixed-step remainder, input and frame ownership while the existing renderer draws.',
    'No-post disables the optics pass only; shared game lighting and atmosphere remain active.',
    'The published J01 and fitted locomotion are required. Both authored shirts and the real headwear control are checked on that player.',
    'Runtime checks and screenshot production do not approve material appearance. The PNGs require a separate visual review.',
    'Software WebGL and a simulated touch viewport do not establish physical mobile GPU performance.',
  ],
  flows: [], frames: [], holds: [], errors: [], warnings: [], failedRequests: [], optionalAssets: [],
};
let server, serverLog = '', serverFailure = null, browser, context, page, flow, phase = 'startup';
const button = name => page.getByRole('button', { name, exact: true });
const act = locator => flow.mobile ? locator.tap() : locator.click();
const state = () => page.evaluate(() => JSON.parse(document.querySelector('#runtime-stats').textContent).current);
const waitState = (predicate, arg = null, timeout = 90000) => page.waitForFunction(predicate, arg, { timeout, polling: 100 });
const optionalLocalCharacter = url => /^\/__local-character\/(?:j01|villager-j01|villager-j01-02|villager-j02|villager-j02-02)\.glb$/.test(new URL(url, origin).pathname);

async function checkpoint(nextPhase) {
  if (nextPhase) { phase = nextPhase; console.log('CLOTH_PHASE', phase); }
  report.phase = phase;
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  if (server) await fs.writeFile(path.join(out, 'vite.log'), serverLog);
}

async function startServer() {
  if (!process.env.HOW_REVIEW_ORIGIN) {
    const url = new URL(origin);
    server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', url.hostname, '--port', url.port, '--strictPort'],
      { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [server.stdout, server.stderr]) stream.on('data', bytes => { serverLog = (serverLog + bytes).slice(-60000); });
    server.on('error', error => { serverFailure = String(error); });
  }
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (serverFailure || server && server.exitCode !== null) throw Error('Vite failed: ' + (serverFailure ?? serverLog));
    try { if ((await fetch(origin, { signal: AbortSignal.timeout(1500) })).ok) return; } catch { /* bounded readiness retry */ }
    await delay(200);
  }
  throw Error('Vite readiness timeout: ' + origin + ': ' + serverLog);
}

function observePage() {
  const observedFlow = flow;
  page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(60000);
  page.on('pageerror', error => report.errors.push({ phase, source: 'pageerror', message: String(error) }));
  page.on('crash', () => report.errors.push({ phase, source: 'crash', message: 'Page crashed' }));
  page.on('console', entry => {
    const message = entry.text(), url = entry.location().url;
    if (entry.type() === 'error' && optionalLocalCharacter(url || origin) && /Failed to load resource.*404/.test(message)) return;
    if (entry.type() === 'error' || isGraphicsFailure(message)) report.errors.push({ phase, source: 'console', message });
    else if (entry.type() === 'warning') report.warnings.push({ phase, message });
  });
  page.on('requestfailed', request => {
    if (!observedFlow.closing && !request.failure()?.errorText.includes('ERR_ABORTED')) {
      report.failedRequests.push({ phase, url: request.url(), failure: request.failure() });
    }
  });
  page.on('response', response => {
    if (!response.url().startsWith(origin)) return;
    if (optionalLocalCharacter(response.url()) && [204, 404].includes(response.status())) {
      report.optionalAssets.push({ url: response.url(), status: response.status() }); return;
    }
    if (response.status() >= 400) report.failedRequests.push({ phase, url: response.url(), status: response.status() });
  });
}

async function diagnostics(visible) {
  await page.locator('details.diagnostics').evaluate((element, show) => {
    element.style.display = show ? '' : 'none';
    if (show) element.open = true;
  }, visible);
}

async function waitStopped() {
  const viewport = page.viewportSize();
  await waitState(({ selector, width, height }) => {
    const canvas = document.querySelector(selector);
    const s = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current;
    return canvas?.width === width && canvas?.height === height && s?.frameWork.pending === 0 &&
      window.__HOW_CAPTURE_HOLD__.read().loop.mode === 'stopped';
  }, { selector: canvasSelector, ...viewport });
}

function checkScene(s, label) {
  assert.equal(s.characters.model, 'J01 林工', label + ': the formal player is loaded');
  assert.ok(s.characters.localPlayer?.stride, label + ': fitted native locomotion is active');
  assert.equal(s.seed, report.captureInputs.seed, label + ': seed');
  assert.equal(s.appearance.hour, 14, label + ': fixed lighting hour');
  assert.equal(s.shaderErrors, 0, label + ': shaders compile');
  assert.equal(s.contextLost, false, label + ': context remains live');
  assert.equal(s.sceneSpace.active, 'outdoor', label + ': actual camp');
  assert.ok(s.drawCalls > 0 && s.triangles > 0, label + ': actual geometry');
}

async function cdpScreenshot() {
  const cdp = await context.newCDPSession(page);
  try {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    return Buffer.from(shot.data, 'base64');
  } finally { await cdp.detach(); }
}

async function capture(name, outfit, optics = 'final', seconds = 0) {
  await checkpoint(name);
  await diagnostics(false);
  await waitStopped();
  const hold = await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.begin());
  try {
    const pixels = await page.evaluate(async ({ selector, optics, seconds }) => {
      window.__HOW_RENDER_REVIEW__.set({ optics });
      window.__HOW_CHARACTER_REVIEW__.sample({ seconds });
      const canvas = document.querySelector(selector), gl = canvas.getContext('webgl2');
      const webgl = gl ? { available: true, error: gl.getError(), contextLost: gl.isContextLost() } : { available: false };
      // Read immediately after the real renderer's zero-dt sample, before its drawing buffer can be discarded.
      const bitmap = await createImageBitmap(await (await fetch(canvas.toDataURL('image/png'))).blob());
      const probe = document.createElement('canvas'); probe.width = bitmap.width; probe.height = bitmap.height;
      const ctx = probe.getContext('2d'); ctx.drawImage(bitmap, 0, 0); bitmap.close();
      const rgba = ctx.getImageData(0, 0, probe.width, probe.height).data, bins = new Set();
      let nonblack = 0;
      for (let i = 0; i < rgba.length; i += 64) {
        if (rgba[i] > 4 || rgba[i + 1] > 4 || rgba[i + 2] > 4) nonblack++;
        bins.add((rgba[i] >> 4) * 256 + (rgba[i + 1] >> 4) * 16 + (rgba[i + 2] >> 4));
      }
      return { width: probe.width, height: probe.height, nonblackSamples: nonblack, colorBins: bins.size, webgl };
    }, { selector: canvasSelector, optics, seconds });
    const s = await state(); checkScene(s, name);
    assert.equal(s.characters.inspection, 'wardrobe');
    assert.equal(s.characters.localPlayer.nativePose, 'idle', name + ': the formal player uses its fitted standing pose');
    assert.equal(s.characters.reviewSeconds, seconds, name + ': deterministic pose');
    assert.equal(pixels.width, flow.viewport.width); assert.equal(pixels.height, flow.viewport.height);
    assert.equal(pixels.webgl.available, true); assert.equal(pixels.webgl.error, 0); assert.equal(pixels.webgl.contextLost, false);
    assert.ok(pixels.nonblackSamples > 1000 && pixels.colorBins > 16, name + ': rendered image has content');
    assert.deepEqual(s.characters.wardrobe.standard.look, outfit.actual, name + ': selected look is applied');
    assert.deepEqual(s.characters.wardrobe.action.look, outfit.actual, name + ': action rig shares appearance');
    assert.equal(s.characters.localPlayer.shirt, outfit.actual.top === 'field-shirt' ? 'shirt-canvas' : 'shirt-indigo',
      name + ': the visible formal player wears the selected shirt');
    assert.equal(s.characters.localPlayer.wearingTop, true, name + ': the selected top is visible');
    assert.equal(s.characters.localPlayer.wearingLegs, true, name + ': the formal trousers remain visible');
    assert.equal(s.characters.localPlayer.wearingHat, outfit.actual.headwear !== 'none', name + ': headwear follows its real control');
    const bytes = await cdpScreenshot();
    assert.ok(bytes.length > 10000, name + ': nonempty PNG');
    await fs.writeFile(path.join(out, name + '.png'), bytes);
    report.frames.push({ name, sampled: true, seconds, outfit, opticsRequested: optics, optics: s.optics,
      viewport: flow.viewport, dpr: 1, seed: s.seed, gameTime: s.gameTime, model: s.characters.model,
      camera: s.sceneSpace.outdoorCamera, characters: s.characters, shaderErrors: s.shaderErrors,
      drawCalls: s.drawCalls, triangles: s.triangles, resources: s.resources, graphicsBackend: s.graphicsBackend,
      pixels, pngBytes: bytes.length, pngSha256: hash(bytes), visualReview: 'pending' });
    console.log('CLOTH_FRAME', name, JSON.stringify({ model: s.characters.model, optics, seconds, bytes: bytes.length }));
    await checkpoint();
    return s;
  } finally {
    const release = await page.evaluate(token => window.__HOW_CAPTURE_HOLD__.end(token), hold.token);
    assert.equal(release.released, true);
    assert.equal(release.held.world, hold.before.world, name + ': world is unchanged during capture');
    assert.equal(release.held.accumulator, hold.before.accumulator, name + ': fixed-step remainder');
    assert.deepEqual(release.held.input, hold.before.input, name + ': input is unchanged');
    assert.equal(release.held.loop.frames, hold.before.loop.frames, name + ': no competing frame loop');
    report.holds.push({ name, worldSha256: hash(hold.before.world), frames: release.held.loop.frames });
  }
}

async function chooseOutfit(preset) {
  await diagnostics(true);
  await button('恢复原造型').click();
  const actual = { ...original }, skipped = [];
  for (const [slot, value] of Object.entries(preset.look)) {
    const choices = flow.options[slot];
    if (!choices?.includes(value)) {
      if (value !== original[slot]) skipped.push({ slot, requested: value, reason: 'Unavailable on the actual loaded model' });
      continue;
    }
    if (value !== original[slot]) await page.getByRole('combobox', { name: '衣装' + labels[slot], exact: true }).selectOption(value);
    actual[slot] = value;
  }
  await diagnostics(false);
  await waitStopped();
  const applied = { id: preset.id, requested: preset.look, actual, skipped };
  flow.outfits.push(applied);
  return applied;
}

async function fresh(viewport) {
  flow = { name: viewport.width < 600 ? 'mobile' : 'desktop', mobile: viewport.width < 600,
    viewport, outfits: [], skipped: [], cameraActions: [], status: 'running' };
  report.flows.push(flow); await checkpoint(flow.name + ': entry');
  context = await browser.newContext({ viewport: report.captureInputs.loadingViewport, deviceScaleFactor: 1,
    hasTouch: flow.mobile, isMobile: flow.mobile, reducedMotion: 'no-preference' });
  page = await context.newPage(); observePage();
  await page.goto(origin + '/?inspect=1&seed=104729&hour=14', { waitUntil: 'domcontentloaded' });
  await page.locator('.game-entry').waitFor({ state: 'hidden', timeout: 120000 });
  await page.locator('.loading').waitFor({ state: 'hidden', timeout: 120000 });
  await waitState(() => {
    const s = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current;
    return !!window.__HOW_CAPTURE_HOLD__ && !!window.__HOW_RENDER_REVIEW__ && !!window.__HOW_CHARACTER_REVIEW__ &&
      s?.drawCalls > 0 && s.frameWork.pending === 0 && !document.querySelector('main')?.inert;
  }, null, 120000);
  const initial = await state(); checkScene(initial, flow.name + ': entry');
  flow.model = initial.characters.model; flow.initialCamera = initial.sceneSpace.outdoorCamera;
  await diagnostics(true);
  flow.options = await page.locator('fieldset.wardrobe-lab').evaluate((element, names) => {
    const options = {};
    for (const [slot, label] of Object.entries(names)) {
      const select = element.querySelector(`select[aria-label="衣装${label}"]`);
      if (select) options[slot] = [...select.options].map(option => option.value);
    }
    return options;
  }, labels);
  for (const value of ['original', 'field-shirt']) assert.ok(flow.options.top?.includes(value), 'Both formal J01 shirts are available');
  for (const value of ['none', 'cap']) assert.ok(flow.options.headwear?.includes(value), 'The formal J01 headwear control is available');
  await button('近景看穿搭').click();
  await waitState(() => JSON.parse(document.querySelector('#runtime-stats').textContent).current.characters.inspection === 'wardrobe');
  await diagnostics(false);
  await page.setViewportSize(viewport);
  await waitStopped();
  flow.inspectionHold = await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.read());
  assert.equal(flow.inspectionHold.owners.inspectionOpen, true, 'Existing inspector pauses the game');
  assert.equal(flow.inspectionHold.loop.mode, 'stopped');
  await checkpoint();
}

async function cameraReview(outfit) {
  await checkpoint('desktop: rear and distance');
  await act(button('镜头'));
  const before = (await state()).sceneSpace.outdoorCamera;
  for (let i = 0; i < 8; i++) await act(button('镜头右转'));
  await act(button('镜头'));
  const rear = await capture('desktop-' + outfit.id + '-rear', outfit);
  assert.ok(Math.abs(rear.sceneSpace.outdoorCamera.yaw - before.yaw) > 2, 'Rear view uses camera input');
  flow.cameraActions.push({ action: 'rear', button: '镜头右转', presses: 8, before, after: rear.sceneSpace.outdoorCamera });
  await act(button('镜头'));
  for (let i = 0; i < 8; i++) await act(button('镜头左转'));
  for (let i = 0; i < 3; i++) await act(button('缩小'));
  await act(button('镜头'));
  const far = await capture('desktop-' + outfit.id + '-far', outfit);
  assert.ok(far.sceneSpace.outdoorCamera.zoom < before.zoom, 'Far view uses actual zoom input');
  flow.cameraActions.push({ action: 'far', button: '缩小', presses: 3, before, after: far.sceneSpace.outdoorCamera });
}

await fs.mkdir(out, { recursive: true });
try {
  await startServer();
  browser = await chromium.launch({ executablePath, headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  report.browser = browser.version();
  for (const viewport of report.captureInputs.viewports) {
    await fresh(viewport);
    const available = outfits.filter(preset => {
      const supported = flow.options.top?.includes(preset.look.top);
      if (!supported) flow.skipped.push({ outfit: preset.id, reason: 'This top is unavailable on ' + flow.model });
      return supported;
    });
    assert.ok(available.length > 0, 'The actual wardrobe exposes at least the original outfit');
    // Inspect the fitted canvas shirt first, then its authored indigo counterpart.
    const selected = flow.mobile ? [available[0], available.at(-1)].filter((preset, i, list) => list.indexOf(preset) === i)
      : [available.at(-1), ...available.slice(0, -1)];
    let last;
    for (const preset of selected) {
      last = await chooseOutfit(preset);
      await capture(flow.name + '-' + preset.id + '-near', last);
    }
    if (!flow.mobile) {
      last = await chooseOutfit(available.at(-1));
      await capture('desktop-' + last.id + '-adjust', last, 'final', 25.5);
    }
    await capture(flow.name + '-' + last.id + '-no-post', last, 'off');
    if (!flow.mobile) await cameraReview(last);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'No horizontal overflow after hiding diagnostics');
    flow.status = 'runtime-passed'; flow.closing = true;
    await context.close(); context = null; page = null;
    await checkpoint();
  }
  assert.deepEqual(report.errors, [], 'No browser/shader errors');
  assert.deepEqual(report.failedRequests, [], 'No failed required resources');
  assert.ok(report.frames.length >= 7 && report.frames.length <= 11, 'Bounded evidence set including one garment-motion sample');
  report.runtimeStatus = 'passed'; report.status = 'captured';
} catch (error) {
  report.status = 'failed'; report.runtimeStatus = 'failed'; report.failure = String(error); report.stack = error.stack; process.exitCode = 1;
  if (page) {
    try { report.failureState = await state(); } catch { /* preserve the available evidence */ }
    try { await fs.writeFile(path.join(out, 'failure.png'), await cdpScreenshot()); } catch { /* browser itself may have failed */ }
  }
} finally {
  if (flow) flow.closing = true;
  await context?.close().catch(() => {}); await browser?.close().catch(() => {});
  server?.kill('SIGTERM');
  report.finishedAt = new Date().toISOString();
  await checkpoint();
  const items = report.frames.map(frame => `<figure><img src="${frame.name}.png" alt="${frame.name}"><figcaption>${frame.name} · ${frame.model} · sampled ${frame.seconds} s · optics ${frame.opticsRequested}</figcaption></figure>`).join('');
  await fs.writeFile(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Character surfaces review</title><style>body{font:16px system-ui;background:#e7e5dc;color:#222;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:20px}figure{margin:0}img{width:100%;height:auto}figcaption{padding:8px 0}</style><h1>Character surfaces — runtime ${report.runtimeStatus}</h1><p>Visual review: ${report.visualReview}. Actual main game, paused inspection. Software WebGL; touch viewport simulation.</p><main>${items}</main>`);
  console.log(JSON.stringify({ status: report.status, runtimeStatus: report.runtimeStatus, visualReview: report.visualReview, out,
    frames: report.frames.length, failure: report.failure, flows: report.flows.map(({ name, status, model }) => ({ name, status, model })) }));
}
