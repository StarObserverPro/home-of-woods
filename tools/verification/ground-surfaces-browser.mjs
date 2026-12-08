/** Actual game surface review. Evidence stays outside the repository. */
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const root = path.resolve(process.env.GROUND_REVIEW_ROOT ?? fileURLToPath(new URL('../../', import.meta.url)));
const origin = process.env.GROUND_REVIEW_ORIGIN ?? 'http://127.0.0.1:5199';
const out = path.resolve(process.env.GROUND_EVIDENCE_DIR ?? '/tmp/how-ground-surfaces');
const baseline = process.env.GROUND_REVIEW_BASELINE === '1';
const selection = process.env.GROUND_REVIEW_FLOW ?? 'all';
const canvasSelector = 'canvas[aria-label="森林之家可玩山谷"]';
assert.ok(out !== root && !out.startsWith(root + path.sep), 'Keep review evidence outside the source tree');
assert.ok(['all', 'desktop', 'mobile', 'smoke'].includes(selection), 'Unknown GROUND_REVIEW_FLOW');
const digest = value => createHash('sha256').update(value).digest('hex');
// Same absolute scene-inspector cameras in both revisions. The test only
// replaces the dev inspector's mutable bookmark; no world state is moved.
const bookmarks = {
  'soil-road': { target: [-24, 22.05, 14], yaw: -.62, elevation: .40, distance: 13, zoom: 1 },
  'slope-road': { target: [-35, 13.9, 39], yaw: .55, elevation: .30, distance: 13, zoom: 1 },
  'creek-rock': { target: [45, 5.6, 22], yaw: -1.2, elevation: .12, distance: 12, zoom: 1 },
  'forest-floor': { target: [-50, 19.5, 18], yaw: -.6, elevation: .38, distance: 11, zoom: 1 },
  'mid-valley': { target: [14, 10, 40], yaw: -.65, elevation: .38, distance: 60, zoom: 1 },
  'far-valley': { target: [-5, 24, 15], yaw: -.13, elevation: .28, distance: 120, zoom: .76 },
};
const report = {
  result: 'running', startedAt: new Date().toISOString(), baseline, root, origin,
  sourceRevision: process.env.SOURCE_REVISION ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  sourceDiffSha256: digest(execFileSync('git', ['diff', '--', 'src'], { cwd: root })),
  inputs: { seed: 104729, time: 0, hour: 14, weather: 'sunny', dpr: 1, forest: { map: 'upper', seed: 734921, time: 5 }, bookmarks },
  limits: [
    'The normal returning-player save path loads a deterministic starter world, initially paused.',
    'Camp frames use the actual game scene, its existing inspector and the capture-hold owner. No isolated material demo substitutes for the game.',
    'The comparison uses identical absolute camera bookmarks. Terrain collision may lift a camera; the actual camera is recorded in every frame.',
    'Chromium software rendering and a mobile viewport establish functional and visual evidence, not physical GPU frame rate.',
    'Reported CPU wall time includes synchronous GPU readback. It is not GPU time.',
  ],
  frames: [], holds: [], flows: [], errors: [], failedRequests: [], warnings: [],
};
let server, browser, context, page, phase = 'startup', serverLog = '';
const state = () => page.evaluate(() => JSON.parse(document.querySelector('#runtime-stats').textContent).current);
async function checkpoint() {
  report.phase = phase;
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  const escape = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  await fs.writeFile(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Ground surface review</title>
<style>body{font:16px system-ui;background:#18201c;color:#e8e4d9;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px}figure{margin:0;padding:12px;background:#28332c}img{width:100%;height:auto}a{color:#b6d5b3}figcaption{padding-top:8px}</style>
<h1>Ground surfaces · ${baseline ? 'baseline' : 'candidate'} · ${escape(report.result)}</h1><p>Revision ${escape(report.sourceRevision)}; fixed seed 104729, noon lighting 14:00, paused starter world.</p>
<p><a href="report.json">Camera, shader, image and cost measurements</a></p><main>${report.frames.map(frame => `<figure><a href="${escape(frame.file)}"><img src="${escape(frame.file)}" alt="${escape(frame.name)}"></a><figcaption>${escape(frame.name)} · ${escape(frame.drawCalls ?? frame.stats?.drawCalls)} draws · ${escape(frame.triangles ?? frame.stats?.triangles)} triangles</figcaption></figure>`).join('')}</main>`);
  if (server) await fs.writeFile(path.join(out, 'vite.log'), serverLog);
}
async function stage(value) { phase = value; console.log('GROUND_PHASE', phase); await checkpoint(); }
async function startServer() {
  if (!process.env.GROUND_REVIEW_ORIGIN) {
    server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', new URL(origin).port, '--strictPort'],
      { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [server.stdout, server.stderr]) stream.on('data', bytes => { serverLog = (serverLog + bytes).slice(-60000); });
  }
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(origin, { signal: AbortSignal.timeout(1000) })).ok) return; } catch { /* bounded server startup */ }
    if (server && server.exitCode !== null) throw Error('Vite failed: ' + serverLog);
    await delay(200);
  }
  throw Error('Vite readiness timeout: ' + serverLog);
}
function observe() {
  page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(60000);
  page.on('pageerror', error => report.errors.push({ phase, source: 'pageerror', message: String(error) }));
  page.on('console', entry => {
    if (entry.type() === 'error' || /shader error|GL_INVALID/i.test(entry.text())) report.errors.push({ phase, message: entry.text() });
    else if (entry.type() === 'warning') report.warnings.push({ phase, message: entry.text() });
  });
  page.on('requestfailed', request => {
    if (!request.failure()?.errorText.includes('ERR_ABORTED')) report.failedRequests.push({ phase, url: request.url(), failure: request.failure() });
  });
  page.on('response', response => {
    if (response.url().startsWith(origin) && response.status() >= 400) report.failedRequests.push({ phase, url: response.url(), status: response.status() });
  });
}
async function fixedStarter(viewport) {
  context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: viewport.width < 600, locale: 'zh-CN' });
  page = await context.newPage(); observe();
  await page.route('**/__ground-fixture', route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><link rel="icon" href="data:,"><title>Deterministic ground review fixture</title>' }));
  await page.goto(origin + '/__ground-fixture', { waitUntil: 'domcontentloaded' });
  const fixture = await page.evaluate(async () => {
    const { createStarterState } = await import('/src/domain/state.ts');
    const { createWeather } = await import('/src/domain/weather.ts');
    const { createSaveContext } = await import('/src/domain/save-context.ts');
    const { serializeWorldSave } = await import('/src/domain/world-save.ts');
    const { createBrowserWorldSaveStore } = await import('/src/app/world-save-store.ts');
    const state = createStarterState(), store = createBrowserWorldSaveStore();
    state.weather = { ...createWeather(state.time), kind: 'sunny', auto: false };
    const raw = await serializeWorldSave(state, createSaveContext(), { sequence: 1, savedAt: 0 });
    if (!await store.compareAndSwap(await store.read(), { primary: raw, backup: raw })) throw Error('Starter fixture was not saved');
    return { seed: state.seed, time: state.time, player: state.player };
  });
  assert.equal(fixture.seed, 104729); assert.equal(fixture.time, 0);
  await page.goto(origin + '/?inspect=1&hour=14', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__HOW_CAPTURE_HOLD__ && !!window.__HOW_RENDER_REVIEW__ &&
    !!document.querySelector('#runtime-stats') && !document.querySelector('#game-entry'), undefined, { timeout: 240000, polling: 200 });
  await settled();
  const s = await state();
  assert.equal(s.seed, fixture.seed); assert.equal(s.gameTime, 0); assert.equal(s.appearance.hour, 14);
  report.flows.push({ viewport, fixture });
}
async function settled() {
  await page.waitForFunction(() => {
    const s = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current;
    return s?.frameWork?.pending === 0 && s.loop.mode === 'stopped';
  }, undefined, { timeout: 120000, polling: 200 });
}
async function bookmark(name, yawOffset = 0) {
  await page.evaluate(async camera => {
    const { VIEWS } = await import('/src/content/scene-props.ts');
    Object.assign(VIEWS.understory, camera);
    const select = document.querySelector('select[aria-label="场景观察位置"]');
    if (!select) throw Error('The real scene inspector is unavailable');
    select.value = 'understory'; select.dispatchEvent(new Event('change', { bubbles: true }));
  }, { ...bookmarks[name], yaw: bookmarks[name].yaw + yawOffset });
  await settled();
  assert.equal((await state()).sceneSpace.outdoorCamera.owner, 'scene', 'Actual scene inspector owns the camera');
}
async function capture(name, modes) {
  await stage(name);
  const hold = await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.begin());
  try {
    const result = await page.evaluate(({ modes, selector }) => {
      const previousFrame = JSON.parse(document.querySelector('#runtime-stats').textContent).current.sceneSpace.outsideFrames;
      const before = performance.now(); window.__HOW_RENDER_REVIEW__.set(modes);
      const canvas = document.querySelector(selector), gl = canvas?.getContext('webgl2');
      if (!gl || gl.isContextLost()) throw Error('Game WebGL2 context is unavailable');
      const pixels = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const histogram = new Array(32).fill(0); let opaque = 0, nonblack = 0, sum = 0, sum2 = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] === 255) opaque++;
        const y = .2126 * pixels[i] + .7152 * pixels[i + 1] + .0722 * pixels[i + 2];
        if (y > 1) nonblack++; sum += y; sum2 += y * y; histogram[Math.min(31, Math.floor(y / 8))]++;
      }
      const count = pixels.length / 4, ext = gl.getExtension('WEBGL_debug_renderer_info');
      return { png: canvas.toDataURL('image/png'), previousFrame,
        width: canvas.width, height: canvas.height, drawAndReadbackWallMs: performance.now() - before,
        glError: gl.getError(), renderer: gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
        image: { opaque, nonblack, meanLuma: sum / count, lumaStdDev: Math.sqrt(Math.max(0, sum2 / count - (sum / count) ** 2)), histogram } };
    }, { modes, selector: canvasSelector });
    // The canvas must be read in the rendering task, but React publishes the
    // diagnostics DOM asynchronously. Keep the capture hold while that exact
    // frame's telemetry commits; never confuse it with the preceding frame.
    await page.waitForFunction(expected => {
      const s = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current;
      return s?.sceneSpace?.outsideFrames > expected.previousFrame &&
        (!expected.ground || s.groundSurfaces?.mode === expected.ground);
    }, { previousFrame: result.previousFrame, ground: modes.ground }, { timeout: 10000, polling: 50 });
    result.stats = await state();
    // Preserve the exact failing image as well as passing frames for diagnosis.
    const file = name + '.png'; await fs.writeFile(path.join(out, file), Buffer.from(result.png.split(',')[1], 'base64'));
    const s = result.stats;
    const frame = { name, file, modes, validated: false, width: result.width, height: result.height, renderer: result.renderer,
      image: result.image, imageSha256: digest(result.png), drawAndReadbackWallMs: result.drawAndReadbackWallMs, worldSha256: digest(hold.before.world),
      camera: s.sceneSpace.outdoorCamera, seed: s.seed, gameTime: s.gameTime, appearance: s.appearance,
      drawCalls: s.drawCalls, triangles: s.triangles, geometries: s.gpu.geometries, textures: s.gpu.textures,
      terrain: s.terrain, ground: s.ground, surface: s.surface, groundSurfaces: s.groundSurfaces,
      understory: s.understory, atmosphere: s.atmosphere, optics: s.optics };
    report.frames.push(frame);
    assert.equal(result.glError, 0); assert.equal(s.shaderErrors, 0); assert.equal(s.contextLost, false);
    assert.ok(s.drawCalls > 0 && s.triangles > 0);
    assert.ok(result.image.opaque > result.width * result.height * .95, 'Capture must contain opaque game pixels');
    // Dry ground has zero moisture: a valid moisture diagnostic may be black.
    if (modes.ground !== 'moisture')
      assert.ok(result.image.nonblack > result.width * result.height * .05, 'Capture must contain rendered pixels');
    if (!baseline) {
      assert.ok(s.groundSurfaces?.materials > 0, 'Shared surface system must be attached to actual scene materials');
      if (modes.ground) assert.equal(s.groundSurfaces.mode, modes.ground, 'Requested ground diagnostic is active');
    }
    frame.validated = true;
    return result;
  } finally {
    const released = await page.evaluate(token => window.__HOW_CAPTURE_HOLD__.end(token), hold.token);
    assert.equal(released.released, true); assert.equal(released.held.world, hold.before.world);
    assert.equal(released.held.accumulator, hold.before.accumulator); assert.deepEqual(released.held.input, hold.before.input);
    report.holds.push({ name, worldSha256: digest(hold.before.world), unchanged: true });
    await checkpoint();
  }
}
async function forest(name) {
  await stage(name + '-enter-forest');
  await page.locator('button').filter({ hasText: /^结束场景检视$/ }).dispatchEvent('click');
  await page.locator('details.diagnostics').evaluate(element => { element.style.display = 'none'; });
  await page.getByRole('button', { name: '回到山谷', exact: true }).click();
  await page.getByRole('button', { name: '路线', exact: true }).click();
  const route = page.getByRole('dialog', { name: '路线', exact: true });
  await route.getByRole('button', { name: '风景', exact: true }).click();
  await route.getByRole('button', { name: '林地小径', exact: true }).click();
  await route.getByRole('button', { name: '进入林地', exact: true }).click();
  await page.waitForFunction(() => !!window.__forestExpedition, undefined, { timeout: 120000 });
  const host = page.locator('.camp-forest-trip');
  await host.getByRole('button', { name: '暂停', exact: true }).waitFor();
  const result = await page.evaluate(() => {
    const api = window.__forestExpedition;
    // Publish the current domain time, then use the existing bounded inspector
    // step before the real pause button. One JS task prevents a RAF between
    // the fixed time and the captured scene; the normal game owns every tick.
    api.advance(0);
    const time = api.snapshot().time;
    if (time > 5) throw Error('Forest review reached its fixed-time boundary before the camera was ready');
    api.advance(5 - time);
    const pause = [...document.querySelectorAll('.camp-forest-trip button')].find(button => button.textContent.trim() === '暂停');
    if (!pause) throw Error('Actual forest pause control is unavailable');
    pause.click();
    const frozen = api.snapshot();
    if (!frozen.paused || Math.abs(frozen.time - 5) > 1e-6) throw Error('Forest review did not freeze at five seconds');
    api.camera('near'); api.diagnostic('final');
    const canvas = document.querySelector('.camp-forest-trip canvas');
    return { png: canvas.toDataURL('image/png'), stats: api.snapshot().scene, snapshot: api.snapshot(), seed: api.layout().definition.seed };
  });
  const file = name + '-forest-near.png'; await fs.writeFile(path.join(out, file), Buffer.from(result.png.split(',')[1], 'base64'));
  assert.ok(result.stats.drawCalls > 0 && result.stats.triangles > 0);
  assert.equal(result.stats.shaderErrors, 0);
  assert.equal(result.snapshot.activeMapId, report.inputs.forest.map);
  assert.equal(result.seed, report.inputs.forest.seed);
  report.frames.push({ name: name + '-forest-near', file, forest: true, stats: result.stats,
    map: result.snapshot.activeMapId, seed: result.seed, time: result.snapshot.time, player: result.snapshot.player });
  await checkpoint();
}
async function run(name, viewport) {
  await stage(name + '-startup'); await fixedStarter(viewport);
  const views = selection === 'smoke' ? ['soil-road'] : name === 'desktop' ? Object.keys(bookmarks) : ['soil-road', 'slope-road', 'creek-rock'];
  for (const view of views) {
    await bookmark(view);
    await capture(`${name}-${view}-final`, { atmosphere: 'final', optics: 'final', ...(baseline ? {} : { ground: 'final' }) });
    if (['soil-road', 'creek-rock'].includes(view)) {
      await capture(`${name}-${view}-no-post`, { atmosphere: 'off', optics: 'off' });
      if (!baseline && name === 'desktop') {
        for (const ground of ['off', 'roughness', 'normal', 'relief', 'moisture', 'identity'])
          await capture(`${name}-${view}-${ground}`, { ground, atmosphere: 'off', optics: 'off' });
        const diagnostics = report.frames.filter(frame => frame.name.startsWith(`${name}-${view}-`) &&
          ['roughness', 'normal', 'relief'].includes(frame.modes?.ground));
        assert.equal(new Set(diagnostics.map(frame => frame.imageSha256)).size, 3, 'Distinct surface diagnostics must change actual pixels');
      }
    }
  }
  if (selection !== 'smoke' && name === 'desktop') {
    // Three frozen-time views expose swimming or scale seams while orbiting.
    // They are a deterministic camera sequence, not a real-time FPS sample.
    for (const [index, offset] of [0, .04, .08].entries()) {
      await bookmark('soil-road', offset);
      await capture(`${name}-soil-orbit-${index}`, { atmosphere: 'off', optics: 'off', ...(baseline ? {} : { ground: 'final' }) });
    }
  }
  if (selection !== 'smoke') await forest(name);
  await context.close(); context = null;
}
await fs.mkdir(out, { recursive: true });
try {
  await startServer();
  browser = await chromium.launch({ headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  if (['all', 'desktop', 'smoke'].includes(selection)) await run('desktop', { width: 1100, height: 760 });
  if (['all', 'mobile'].includes(selection)) await run('mobile', { width: 390, height: 844 });
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []);
  report.result = 'passed'; console.log('GROUND_SURFACES_PASS', out);
} catch (error) {
  report.result = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  try { report.failureState = await state(); } catch { /* record available evidence */ }
  console.error(error);
} finally {
  await checkpoint();
  if (context) await context.close().catch(() => {});
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
