/** Deterministic close-rock review in the actual main game. Images stay outside git. */
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { isGraphicsFailure } from './tent-portal-browser.mjs';

const toolRoot = fileURLToPath(new URL('../../', import.meta.url));
const root = path.resolve(process.env.ROCK_REVIEW_ROOT ?? toolRoot);
const origin = process.env.ROCK_REVIEW_ORIGIN ?? `http://127.0.0.1:${process.env.ROCK_REVIEW_PORT ?? '5196'}`;
const out = path.resolve(process.env.ROCK_EVIDENCE_DIR ?? '/tmp/how-rocks-evidence');
const suite = process.env.ROCK_REVIEW_SUITE ?? 'all';
const presets = (process.env.ROCK_REVIEW_VIEWS ?? 'rocksCamp,rocksSlope,rocksBank,rocksDetail,rocksFar').split(',');
const debugMode = process.env.ROCK_REVIEW_DEBUG ?? 'final';
const directApp = process.env.ROCK_REVIEW_DIRECT_APP === '1';
const contactReview = process.env.ROCK_REVIEW_CONTACT === '1';
const noPostView = process.env.ROCK_REVIEW_NO_POST_VIEW ?? 'rocksDetail';
const turnView = process.env.ROCK_REVIEW_TURN_VIEW ?? 'rocksCamp';
const groundView = process.env.ROCK_REVIEW_GROUND_VIEW;
const scaleView = process.env.ROCK_REVIEW_SCALE_VIEW;
const scaleSteps = Number(process.env.ROCK_REVIEW_SCALE_STEPS ?? 3);
const characterFixtureMode = process.env.ROCK_REVIEW_J01_FIXTURE ?? null;
assert.ok([null, 'local', 'published'].includes(characterFixtureMode), 'Unknown J01 fixture entry');
assert.ok(Number.isInteger(scaleSteps) && scaleSteps >= 1 && scaleSteps <= 8,
  'Scale review steps must be an integer between 1 and 8');
// Optional subject-specific bookmarks share the real scene inspector. The same
// external manifest is applied to baseline and candidate; world state is untouched.
const cameraBookmarks = process.env.ROCK_REVIEW_BOOKMARKS
  ? JSON.parse(await fs.readFile(process.env.ROCK_REVIEW_BOOKMARKS, 'utf8')) : {};
const phonePresetOverrides = { rocksDetail: 'rocksDetailPhone', rocksBank: 'rocksBankPhone' };
assert.ok(['all', 'desktop', 'phone'].includes(suite), 'Unknown review suite');
assert.ok(out !== root && !out.startsWith(root + path.sep), 'Keep evidence outside the repository');
const digest = value => createHash('sha256').update(value).digest('hex');
const canvasSelector = 'canvas[aria-label="森林之家可玩山谷"]';
const optionalLocalCharacter = url => /^\/__local-character\/(?:j01|villager-j01|villager-j01-02|villager-j02|villager-j02-02)\.glb$/.test(new URL(url || origin, origin).pathname);
const report = {
  status: 'running', startedAt: new Date().toISOString(), root, origin, suite, debugMode, directApp,contactReview,
  sourceRevision: process.env.SOURCE_REVISION ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  sourceHead: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  workingTree: {
    status: execFileSync('git', ['status', '--short'], { cwd: root, encoding: 'utf8' }).trim(),
    trackedDiffSha256: digest(execFileSync('git', ['diff', 'HEAD', '--', 'src', 'tools/verification/rocks-review.mjs'], { cwd: root })),
  },
  inputs: { seed: 104729, gameTime: 0, hour: 14, weather: 'sunny', dpr: 1, presets,
    phonePresetOverrides, cameraBookmarks, groundView, scaleView, scaleSteps,
    viewports: [{ width: 1100, height: 760 }, { width: 390, height: 844 }] },
  limits: [
    'A deterministic starter world is written through the normal world-save serializer/store; the actual game loads it paused. No replacement scene or renderer is used.',
    'Startup warms the real entry at 160x120 before each capture uses its full declared viewport. The default-follow frame records this revision\'s unmodified follow view before any bookmark, including its actual camera pose and effective lens.',
    'Scene bookmarks, close/open inspectors and camera turns are selected through the real UI. Capture hold checks world, fixed-step remainder and inputs.',
    'The adjacent-view sequence samples paused camera turns; it cannot establish continuous temporal shimmer or physical mobile GPU performance.',
    'SwiftShader and a phone viewport provide functional WebGL evidence. CPU frame time is not GPU time.',
    characterFixtureMode
      ? 'Both revisions must load the same admitted J01 model and motion bytes through their existing entries. This is an integration comparison: #64 rig/skin changes remain, so whole-frame submission differences do not isolate forest performance.'
      : 'The public checkout can use the shipped KayKit fallback when optional private characters are absent; the actual model is recorded.',
    'Every PNG must still be inspected for composition, visible count, scale and ground contact.',
  ],
  flows: [], frames: [], holds: [], errors: [], warnings: [], failedRequests: [], optionalAssets: [],
};
let server, browser, context, page, flow, phase = 'startup', serverLog = '', serverError;
let characterAssets = [];
const characterChecks = new WeakMap();
const state = () => page.evaluate(() => JSON.parse(document.querySelector('#runtime-stats').textContent).current);
const button = name => page.getByRole('button', { name, exact: true });
const actualPreset = preset => flow.name === 'phone' ? phonePresetOverrides[preset] ?? preset : preset;
const waitState = (fn, arg, timeout = 120000) => page.waitForFunction(fn, arg, { timeout, polling: 100 });
async function checkpoint() { report.phase = phase; await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
async function step(name) { phase = name; console.log('ROCK_PHASE', name); await checkpoint(); }

async function prepareCharacterFixture() {
  if (!characterFixtureMode) return;
  // The candidate's admitted assets are shared inputs, not replacement baseline code.
  const manifest = JSON.parse(await fs.readFile(path.join(toolRoot, 'public/assets/manifest.json'), 'utf8'));
  const specs = [
    {assetId: 'how-character-j01', file: 'public/assets/characters/j01.glb',
      url: characterFixtureMode === 'local' ? '/__local-character/j01.glb' : '/assets/characters/j01.glb'},
    {assetId: 'how-character-j01-locomotion', file: 'public/assets/characters/j01-locomotion.glb',
      url: characterFixtureMode === 'local' ? '/sources/np120/j01-locomotion.glb' : '/assets/characters/j01-locomotion.glb'},
  ];
  characterAssets = await Promise.all(specs.map(async spec => {
    const asset = manifest.assets.find(asset => asset.assetId === spec.assetId);
    assert.ok(asset, spec.assetId + ': admitted manifest entry');
    assert.equal(asset.file, spec.file); assert.equal(asset.role, 'runtime'); assert.equal(asset.status, 'integrated');
    const bytes = await fs.readFile(path.join(toolRoot, spec.file));
    assert.equal(bytes.length, asset.bytes, spec.assetId + ': admitted byte length');
    assert.equal(digest(bytes), asset.sha256, spec.assetId + ': admitted SHA-256');
    return {...spec, bytes: asset.bytes, sha256: asset.sha256};
  }));
  // Routes differ between the old development entry and the published entry;
  // their canonical byte contract is identical and is checked by the pairer.
  report.inputs.characterAssets = characterAssets.map(({assetId, bytes, sha256}) => ({assetId, bytes, sha256}));
  report.characterFixture = {mode: characterFixtureMode, expectedModel: 'J01 林工',
    comparisonScope: 'Integration with identical admitted character assets; actor rig/skin implementations may differ. Whole-frame deltas are not isolated forest gains.',
    assets: characterAssets};
}

function assertCharacterFixture(s) {
  if (!characterFixtureMode) return;
  assert.equal(s.characters.model, 'J01 林工', 'The admitted worker must be visible in both revisions');
  assert.ok(s.characters.localPlayer?.stride, 'The fitted native locomotion must be active in both revisions');
}

async function checkCharacterResponse(response, asset, observed) {
  assert.equal(response.status(), 200, asset.assetId + ': actual loader response');
  const bytes = await response.body(), sha256 = digest(bytes);
  assert.equal(bytes.length, asset.bytes, asset.assetId + ': actual response byte length');
  assert.equal(sha256, asset.sha256, asset.assetId + ': actual response SHA-256');
  observed.characterFixture.responses.push({assetId: asset.assetId, url: response.url(), bytes: bytes.length, sha256});
}

async function verifyCharacterFixture(s) {
  if (!characterFixtureMode) return;
  await Promise.all(characterChecks.get(flow));
  assert.deepEqual(flow.characterFixture.errors, [], 'Character response validation must finish successfully');
  for (const asset of characterAssets) assert.ok(flow.characterFixture.responses.some(response => response.assetId === asset.assetId),
    asset.assetId + ': the real game must request the admitted asset');
  assertCharacterFixture(s);
  flow.characterFixture.model = s.characters.model;
  flow.characterFixture.nativeStride = s.characters.localPlayer.stride;
}

async function startServer() {
  if (!process.env.ROCK_REVIEW_ORIGIN) {
    const url = new URL(origin);
    server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', url.hostname, '--port', url.port, '--strictPort'],
      { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { serverLog = (serverLog + chunk).slice(-60000); });
    server.on('error', error => { serverError = String(error); });
  }
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (serverError || server && server.exitCode !== null) throw Error('Vite failed: ' + (serverError ?? serverLog));
    try { if ((await fetch(origin, { signal: AbortSignal.timeout(1500) })).ok) return; } catch { /* bounded readiness retry */ }
    await delay(200);
  }
  throw Error('Vite readiness timeout: ' + serverLog);
}

function observe() {
  const observed = flow;
  page.setDefaultTimeout(60000); page.setDefaultNavigationTimeout(120000);
  page.on('pageerror', error => report.errors.push({ phase, source: 'pageerror', message: String(error) }));
  page.on('crash', () => report.errors.push({ phase, source: 'crash', message: 'Page crashed' }));
  page.on('console', entry => {
    const message = entry.text(), url = entry.location().url;
    if (entry.type() === 'error' && optionalLocalCharacter(url) && /Failed to load resource.*404/.test(message)) return;
    if (entry.type() === 'error' || isGraphicsFailure(message)) report.errors.push({ phase, source: 'console', message });
    else if (entry.type() === 'warning') report.warnings.push({ phase, message });
  });
  page.on('requestfailed', request => {
    if (!observed.closing && !request.failure()?.errorText.includes('ERR_ABORTED')) report.failedRequests.push({ phase, url: request.url(), failure: request.failure() });
  });
  page.on('response', response => {
    if (!response.url().startsWith(origin)) return;
    const asset = characterAssets.find(asset => new URL(response.url()).pathname === asset.url);
    if (asset) {
      const responsePhase = phase;
      characterChecks.get(observed).push(checkCharacterResponse(response, asset, observed).catch(error => {
        observed.characterFixture.errors.push({phase: responsePhase, message: String(error)});
      }));
    }
    if (optionalLocalCharacter(response.url()) && [204, 404].includes(response.status())) { report.optionalAssets.push({ url: response.url(), status: response.status() }); return; }
    if (response.status() >= 400) report.failedRequests.push({ phase, url: response.url(), status: response.status() });
  });
}

async function fresh(viewport) {
  flow = { name: viewport.width < 600 ? 'phone' : 'desktop', viewport, checks: [] }; report.flows.push(flow);
  if (characterFixtureMode) flow.characterFixture = {responses: [], errors: []};
  characterChecks.set(flow, []);
  await step(flow.name + ': starter save');
  context = await browser.newContext({ viewport: { width: 160, height: 120 }, deviceScaleFactor: 1,
    hasTouch: flow.name === 'phone', isMobile: flow.name === 'phone' });
  page = await context.newPage(); observe();
  await page.route('**/__rocks-starter-fixture', route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><link rel="icon" href="data:,"><title>Rock review starter world</title>' }));
  await page.goto(origin + '/__rocks-starter-fixture', { waitUntil: 'domcontentloaded' });
  flow.fixture = await page.evaluate(async () => {
    const { createStarterState } = await import('/src/domain/state.ts');
    const { createWeather } = await import('/src/domain/weather.ts');
    const { createSaveContext } = await import('/src/domain/save-context.ts');
    const { serializeWorldSave } = await import('/src/domain/world-save.ts');
    const { createBrowserWorldSaveStore } = await import('/src/app/world-save-store.ts');
    const current = createStarterState(), store = createBrowserWorldSaveStore();
    current.weather = { ...createWeather(current.time), kind: 'sunny', auto: false };
    const raw = await serializeWorldSave(current, createSaveContext(), { sequence: 1, savedAt: 0 });
    if (!await store.compareAndSwap(await store.read(), { primary: raw, backup: raw })) throw Error('Starter save was not committed');
    return { seed: current.seed, gameTime: current.time, player: current.player };
  });
  await step(flow.name + ': load actual camp');
  if (directApp) {
    // This mounts the shipped App and runtime unchanged. It only omits the optional entry
    // presentation, whose 15-second GPU fence can time out on software WebGL runners.
    await page.route('**/__rocks-main-fixture?*', route => route.fulfill({ contentType: 'text/html', body:
      '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/src/ui/timber/theme.css"><div id="root"></div><script type="module">import {mountGame} from "/src/main.tsx";mountGame(document.querySelector("#root"),undefined);</script>' }));
    report.limits.push('This run mounts the actual main App with its existing optional entry presentation omitted. It verifies the game scene and UI, not standard startup or its GPU-fence deadline.');
  }
  await page.goto(`${origin}/${directApp ? '__rocks-main-fixture' : ''}?inspect=1&hour=14&rockDebug=${encodeURIComponent(debugMode)}`, { waitUntil: 'domcontentloaded' });
  await waitState(() => {
    if (document.querySelector('.entry-error:not([hidden])')?.textContent) return true;
    const s = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current;
    return window.__HOW_CAPTURE_HOLD__ && window.__HOW_RENDER_REVIEW__ && s?.frameWork?.pending === 0 && s.drawCalls > 0 &&
      window.__HOW_CAPTURE_HOLD__.read().loop.mode === 'stopped';
  });
  const startupFailure = await page.evaluate(() => document.querySelector('.entry-error:not([hidden])')?.textContent ?? null);
  if (startupFailure) throw Error('Actual entry failed: ' + startupFailure);
  console.log('ROCK_READY', flow.name);
  const initial = await state();
  assert.equal(initial.seed, report.inputs.seed); assert.equal(initial.gameTime, 0); assert.equal(initial.appearance.hour, 14);
  await verifyCharacterFixture(initial);
  flow.model = initial.characters.model; flow.initialWorldSha256 = digest(JSON.stringify(initial.worldState));
  // The loader remains paused; selecting a real scene bookmark borrows that same renderer.
  await page.locator('.game-entry').waitFor({state: 'hidden', timeout: 90000});
  await page.setViewportSize(viewport);
  await waitState(({width, height, selector}) => {
    const canvas = document.querySelector(selector), s = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    return canvas?.width === width && canvas?.height === height && s.frameWork.pending === 0 && window.__HOW_CAPTURE_HOLD__.read().loop.mode === 'stopped';
  }, {...viewport, selector: canvasSelector});
  const follow = await state();
  assert.equal(follow.scenePreset, null, 'Default framing precedes every scene-bookmark selection');
  assert.equal(follow.sceneSpace.outdoorCamera.owner, 'navigation');
  await capture(`${flow.name}-default-follow-${debugMode}`);
  flow.resolvedBookmarks = await page.evaluate(async ({bookmarks, phone}) => {
    const {VIEWS} = await import('/src/content/scene-props.ts');
    const {heightAt} = await import('/src/world/surface.ts');
    const resolved = {};
    for (const [name, authored] of Object.entries(bookmarks)) {
      const spec = {...authored, ...(phone ? authored.phone ?? {} : {})};
      if (!VIEWS[name]) throw Error('Unknown scene bookmark: ' + name);
      if (!Array.isArray(spec.target) || spec.target.length !== 3 || !spec.target.every(Number.isFinite))
        throw Error('Invalid target for ' + name);
      for (const field of ['yaw', 'elevation', 'distance', 'zoom'])
        if (!Number.isFinite(spec[field])) throw Error('Invalid camera ' + field + ' for ' + name);
      if (spec.distance <= 0 || spec.zoom <= 0) throw Error('Invalid camera scale for ' + name);
      const target = [...spec.target];
      if (spec.heightAnchor) {
        if (!Array.isArray(spec.heightAnchor) || spec.heightAnchor.length !== 2 || !spec.heightAnchor.every(Number.isFinite))
          throw Error('Invalid height anchor for ' + name);
        target[1] += heightAt(...spec.heightAnchor);
      }
      const camera = {target, yaw: spec.yaw, elevation: spec.elevation, distance: spec.distance, zoom: spec.zoom};
      Object.assign(VIEWS[name], camera); resolved[name] = camera;
    }
    return resolved;
  }, {bookmarks:cameraBookmarks, phone:flow.name === 'phone'});
  await page.setViewportSize({width: 550, height: 380});
  await waitState(() => window.__HOW_CAPTURE_HOLD__.read().loop.mode === 'stopped');
  const transfer = await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.begin());
  await page.locator('details.diagnostics').evaluate(element => { element.style.display = 'none'; });
  if (await button('回到山谷').isVisible()) await button('回到山谷').click();
  await page.locator('details.diagnostics').evaluate(element => { element.style.display = ''; element.open = true; });
  await page.getByLabel('场景观察位置').selectOption(actualPreset(presets[0]));
  await page.locator('details.diagnostics').evaluate(element => { element.style.display = 'none'; });
  console.log('ROCK_INSPECTOR', flow.name, presets[0]);
  const transferred = await page.evaluate(token => window.__HOW_CAPTURE_HOLD__.end(token), transfer.token);
  assert.equal(transferred.held.world, transfer.before.world, 'Loading-pause to scene-inspection handoff preserves time zero');
  await page.setViewportSize(viewport);
  await waitState(({ width, height, selector }) => {
    const c = document.querySelector(selector), s = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    return c?.width === width && c?.height === height && s.frameWork.pending === 0 && window.__HOW_CAPTURE_HOLD__.read().loop.mode === 'stopped';
  }, { ...viewport, selector: canvasSelector });
}

async function inspect(preset) {
  preset = actualPreset(preset);
  await step(flow.name + ': ' + preset);
  await page.locator('details.diagnostics').evaluate(element => { element.style.display = ''; element.open = true; });
  await page.getByLabel('场景观察位置').selectOption(preset);
  await waitState(expected => {
    const s = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    return s.scenePreset === expected && s.frameWork.pending === 0 && window.__HOW_CAPTURE_HOLD__.read().loop.mode === 'stopped';
  }, preset);
  await page.locator('details.diagnostics').evaluate(element => { element.style.display = 'none'; });
  return preset;
}

async function capture(name, modes = { atmosphere: 'final', optics: 'final' }) {
  if (groundView || contactReview) modes = {ground: 'final', ...modes};
  // A visible camera turn can queue new forest work even when its borrowed
  // scene pose updates immediately. Capture the completed paused view.
  await waitState(() => {
    const s = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current, h = s?.shadows;
    return s?.frameWork?.pending === 0 && (!s.forestView || s.forestView.ready) &&
      (!h || !h.inflight && !h.pending && !h.ready && h.committedRevision === h.revision) &&
      window.__HOW_CAPTURE_HOLD__.read().loop.mode === 'stopped';
  });
  const hold = await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.begin());
  try {
    const image = await page.evaluate(({ selector, modes }) => {
      const previousFrame = JSON.parse(document.querySelector('#runtime-stats').textContent).current.sceneSpace.outsideFrames;
      window.__HOW_RENDER_REVIEW__.set(modes);
      const canvas = document.querySelector(selector), gl = canvas.getContext('webgl2');
      const webgl = gl ? { available: true, error: gl.getError(), contextLost: gl.isContextLost() } : { available: false };
      return { png: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height, webgl, previousFrame };
    }, { selector: canvasSelector, modes });
    const bytes = Buffer.from(image.png.split(',')[1], 'base64');
    await fs.writeFile(path.join(out, name + '.png'), bytes);
    // The render and PNG readback are synchronous; the React diagnostics are
    // not. Keep the same capture hold while waiting for that rendered snapshot.
    await waitState(({previousFrame, ground}) => {
      const s = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current;
      return s?.sceneSpace?.outsideFrames > previousFrame && (!ground || s.groundSurfaces?.mode === ground);
    }, {previousFrame: image.previousFrame, ground: modes.ground}, 10000);
    const s = await state();
    if (modes.ground) assert.equal(s.groundSurfaces?.mode, modes.ground, 'The requested ground diagnostic is active');
    assert.equal(s.seed, report.inputs.seed); assert.equal(s.shaderErrors, 0); assert.equal(s.contextLost, false);
    assertCharacterFixture(s);
    assert.equal(s.gameTime, report.inputs.gameTime, 'Every visual comparison uses the same time-zero starter state');
    assert.equal(digest(JSON.stringify(s.worldState)), flow.initialWorldSha256, 'Camera and post-process inspection do not change the world');
    assert.equal(s.sceneSpace.active, 'outdoor'); assert.ok(s.drawCalls > 0 && s.triangles > 0);
    assert.equal(s.frameWork.pending, 0, 'The captured view has no unfinished preparation');
    if (s.forestView) assert.equal(s.forestView.ready, true, 'The captured current and forecast forest is ready');
    if (s.rocks) {
      assert.equal(s.rocks.debugMode, debugMode, 'The requested diagnostic changes the actual stone batches');
      assert.ok(s.rocks.instances > 59 && s.rocks.instances <= 720, 'The main scene submits the bounded new scatter');
      assert.ok(s.rocks.maximumLowerHullClearance <= 1e-5, 'Every sampled lower hull meets terrain');
      assert.ok(s.rocks.maximumFootprintOverrun <= 1e-5, 'Visible obstacles fit their collision footprint');
      assert.ok(s.rocks.maxInsetExposure <= .22001, 'Traversable inset stones remain low');
    }
    assert.equal(image.webgl.available, true); assert.equal(image.webgl.error, 0); assert.equal(image.webgl.contextLost, false);
    assert.deepEqual([image.width, image.height], [flow.viewport.width, flow.viewport.height]);
    assert.ok(bytes.length > 10000, 'Nonempty PNG; visual inspection remains required');
    report.frames.push({ name, preset: s.scenePreset, modes, viewport: flow.viewport, dpr: 1, seed: s.seed, gameTime: s.gameTime,
      worldSha256: digest(JSON.stringify(s.worldState)), camera: s.sceneSpace.outdoorCamera, model: s.characters.model,
      appearance: s.appearance, rocks: s.rocks ?? s.scenery?.rocks ?? null, drawCalls: s.drawCalls, triangles: s.triangles,
      entryWarmup: s.entryWarmup ?? null, streaming: s.streaming, understory: s.understory, forestView: s.forestView,
      groundSurfaces: s.groundSurfaces, shadows: s.shadows,
      river: s.river, optics: s.optics, frameWork: s.frameWork,
      gpu: s.gpu, resources: s.resources, frameMsP50: s.frameMsP50, frameMsP95: s.frameMsP95,
      graphicsBackend: s.graphicsBackend, shaderErrors: s.shaderErrors, webgl: image.webgl,
      pngBytes: bytes.length, pngSha256: digest(bytes) });
    console.log('ROCK_FRAME', name, JSON.stringify({ drawCalls: s.drawCalls, triangles: s.triangles, bytes: bytes.length }));
    await checkpoint(); return s;
  } finally {
    const release = await page.evaluate(token => window.__HOW_CAPTURE_HOLD__.end(token), hold.token);
    assert.equal(release.released, true); assert.equal(release.held.world, hold.before.world);
    assert.equal(release.held.accumulator, hold.before.accumulator); assert.deepEqual(release.held.input, hold.before.input);
    assert.equal(release.held.loop.frames, hold.before.loop.frames, 'No extra RAF during held capture');
    report.holds.push({ name, worldSha256: digest(hold.before.world), beforeFrames: hold.before.loop.frames, heldFrames: release.held.loop.frames });
  }
}

async function review() {
  for (const preset of presets) {
    const selected = await inspect(preset); await capture(`${flow.name}-${selected}-${debugMode}`);
    if (preset === noPostView && debugMode === 'final') {
      const before = await state(); const after = await capture(`${flow.name}-${selected}-no-post`, { atmosphere: 'off', optics: 'off' });
      assert.deepEqual(after.sceneSpace.outdoorCamera, before.sceneSpace.outdoorCamera, 'No-post uses the same camera');
      assert.deepEqual(after.player, before.player, 'No-post preserves player pose');
    }
    if (preset === groundView && debugMode === 'final') {
      const before = await state();
      for (const ground of ['normal', 'identity']) {
        const after = await capture(`${flow.name}-${selected}-ground-${ground}`, {atmosphere: 'off', optics: 'off', ground});
        assert.deepEqual(after.sceneSpace.outdoorCamera, before.sceneSpace.outdoorCamera, 'Ground diagnostic uses the same camera');
      }
    }
    if (contactReview && debugMode === 'final' && ['rocksCamp', 'rocksDetail'].includes(preset)) {
      const before = await state();
      if (preset === 'rocksCamp') await capture(`${flow.name}-${selected}-contact-on`, {atmosphere: 'off', optics: 'off', ground: 'final'});
      for (const ground of ['contact-off', 'contact']) {
        const after = await capture(`${flow.name}-${selected}-${ground}`, {atmosphere: 'off', optics: 'off', ground});
        assert.deepEqual(after.sceneSpace.outdoorCamera, before.sceneSpace.outdoorCamera);
      }
      await page.evaluate(() => {
        const hold = window.__HOW_CAPTURE_HOLD__.begin();
        try { window.__HOW_RENDER_REVIEW__.set({atmosphere: 'final', optics: 'final', ground: 'final'}); }
        finally { window.__HOW_CAPTURE_HOLD__.end(hold.token); }
      });
    }
  }
  if (debugMode === 'final' && presets.includes(turnView)) {
    await inspect(turnView);
    const before = await state();
    if (await button('镜头').getAttribute('aria-expanded') !== 'true') await button('镜头').click();
    const right = page.getByRole('button', { name: '镜头右转', exact: true });
    assert.equal(await right.count(), 1, 'Actual camera right-turn control exists');
    {
      for (let i = 1; i <= 2; i++) {
        await right.click(); await capture(`${flow.name}-${turnView}-turn-${i}`);
      }
      const after = await state();
      assert.equal(after.gameTime, before.gameTime); assert.deepEqual(after.player, before.player);
      assert.notEqual(after.sceneSpace.outdoorCamera.yaw, before.sceneSpace.outdoorCamera.yaw);
      flow.checks.push({ name: 'paused-adjacent-camera-turns', before: before.sceneSpace.outdoorCamera, after: after.sceneSpace.outdoorCamera });
    }
  }
  if (debugMode === 'final' && scaleView && presets.includes(scaleView)) {
    await inspect(scaleView);
    const before = await state();
    if (await button('镜头').getAttribute('aria-expanded') !== 'true') await button('镜头').click();
    const samples = [];
    for (const [direction, label] of [['in', '放大'], ['out', '缩小']]) {
      for (let i = 1; i <= scaleSteps; i++) {
        await button(label).click();
        const sample = await capture(`${flow.name}-${scaleView}-scale-${direction}-${i}`);
        samples.push({direction, step:i, camera:sample.sceneSpace.outdoorCamera,
          crownLod:sample.forestView?.crownLod ?? null, drawCalls:sample.drawCalls, triangles:sample.triangles});
      }
    }
    const after = await state();
    assert.equal(after.gameTime, before.gameTime); assert.deepEqual(after.player, before.player);
    assert.ok(samples.some(sample => sample.camera.zoom !== before.sceneSpace.outdoorCamera.zoom),
      'Actual zoom controls change the camera scale during the LOD review');
    let tierCrossing = null;
    if (before.forestView?.crownLod?.enabled) {
      const initialNearBatches = before.forestView.crownLod.nearBatches;
      const peakNearBatches = Math.max(...samples.filter(sample => sample.direction === 'in')
        .map(sample => sample.crownLod.nearBatches));
      const finalNearBatches = samples.at(-1).crownLod.nearBatches;
      assert.ok(peakNearBatches > initialNearBatches, 'Actual zoom-in crosses a crown detail threshold');
      assert.ok(finalNearBatches < peakNearBatches, 'Actual zoom-out crosses back to a coarse crown tier');
      tierCrossing = {initialNearBatches, peakNearBatches, finalNearBatches};
    }
    flow.checks.push({name:'paused-bidirectional-camera-scales', before:before.sceneSpace.outdoorCamera,
      after:after.sceneSpace.outdoorCamera, samples, tierCrossing,
      limit:'Discrete settled views check tier changes and retained geometry, not continuous shimmer or GPU frame time. Camera buttons clamp at their normal zoom limits; a compensated initial bookmark need not be restored to exactly the same lens.'});
  }
}

async function movementSmoke() {
  if (flow.name !== 'desktop' || debugMode !== 'final' || process.env.ROCK_REVIEW_MOVEMENT === '0') return;
  await step('desktop: leave inspection and walk');
  if (await button('镜头').getAttribute('aria-expanded') === 'true') await button('镜头').click();
  await page.locator('details.diagnostics').evaluate(element => { element.style.display = ''; element.open = true; });
  await button('结束场景检视').click();
  await page.locator('details.diagnostics').evaluate(element => { element.style.display = 'none'; });
  await page.setViewportSize({ width: 550, height: 380 });
  const before = await state();
  await page.keyboard.down('w');
  let moved;
  try {
    await waitState(start => {
      const s = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
      return s.scenePreset === null && s.player.moving && Math.hypot(s.player.x - start.x, s.player.z - start.z) > .05;
    }, before.player, 60000);
    moved = await state();
  } finally { await page.keyboard.up('w'); }
  await button('暂停').click();
  await waitState(() => window.__HOW_CAPTURE_HOLD__.read().loop.mode === 'stopped');
  const after = await state();
  assert.equal(after.shaderErrors, 0); assert.equal(after.contextLost, false);
  assert.ok(after.gameTime > before.gameTime, 'The normal simulation resumed');
  flow.checks.push({ name: 'normal-keyboard-movement-after-inspection', from: before.player, moving: moved.player,
    stopped: after.player, gameTimes: [before.gameTime, after.gameTime], sceneOwner: moved.sceneSpace.outdoorCamera.owner });
}

await fs.mkdir(out, { recursive: true });
try {
  await prepareCharacterFixture();
  await startServer();
  browser = await chromium.launch({ headless: true,
    ...(process.env.HOW_BROWSER_EXECUTABLE ? { executablePath: process.env.HOW_BROWSER_EXECUTABLE } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  report.browser = browser.version();
  const viewports = report.inputs.viewports.filter(v => suite === 'all' || (suite === 'desktop') === (v.width > 600));
  for (const viewport of viewports) {
    await fresh(viewport); await review(); await movementSmoke();
    if (process.env.HOW_REVIEW_ENVIRONMENT_AUDIO === '1') {
      await step(flow.name + ': environment audio');
      const {reviewEnvironmentAudio} = await import('./environment-audio-browser.mjs');
      flow.environmentAudio = await reviewEnvironmentAudio({page, context, out, name:flow.name, viewport});
    }
    if (characterFixtureMode) await verifyCharacterFixture(await state());
    assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []);
    flow.status = 'passed'; flow.closing = true; await context.close(); context = null; page = null;
  }
  report.status = 'passed-automated';
} catch (error) {
  report.status = 'failed'; report.failure = String(error); report.stack = error.stack; process.exitCode = 1;
  if (page) {
    try { report.failureState = await state(); } catch { /* preserve earlier evidence */ }
    try { await page.screenshot({ path: path.join(out, 'failure.png'), timeout: 10000 }); } catch { /* browser failure */ }
  }
} finally {
  if (flow) flow.closing = true;
  await context?.close().catch(() => {}); await browser?.close().catch(() => {}); server?.kill('SIGTERM');
  report.finishedAt = new Date().toISOString(); await checkpoint();
  await fs.writeFile(path.join(out, 'vite.log'), serverLog);
  console.log(JSON.stringify({ status: report.status, failure: report.failure, out, frames: report.frames.length }));
}
