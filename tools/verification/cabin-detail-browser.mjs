/** Main-game cabin detail review. Evidence stays outside the checkout. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { isGraphicsFailure } from './tent-portal-browser.mjs';

const sourceRoot = fileURLToPath(new URL('../../', import.meta.url));
const targetRoot = path.resolve(process.env.CABIN_DETAIL_TARGET_ROOT ?? sourceRoot);
const baseline = process.env.CABIN_DETAIL_BASELINE === '1';
const origin = process.env.CABIN_DETAIL_ORIGIN ?? `http://127.0.0.1:${baseline ? 5328 : 5327}`;
const out = path.resolve(process.env.CABIN_DETAIL_EVIDENCE_DIR ?? `/tmp/how-cabin-detail-${baseline ? 'baseline' : 'candidate'}`);
const viewIds = ['cabinNear', 'cabinSteps', 'cabinFoundation', 'cabinJoinery', 'cabinRoof', 'cabinFar'];
const digest = value => createHash('sha256').update(value).digest('hex');
assert.ok(out !== targetRoot && out !== path.resolve(sourceRoot) &&
  !out.startsWith(targetRoot + path.sep) && !out.startsWith(path.resolve(sourceRoot) + path.sep), 'Evidence must be outside the source checkout');
assert.ok(!baseline || targetRoot !== path.resolve(sourceRoot), 'A baseline needs its own isolated checkout');
const report = {
  status: 'running', baseline, origin, targetRoot, startedAt: new Date().toISOString(),
  sourceRevision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: targetRoot, encoding: 'utf8' }).trim(),
  verifierRevision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: sourceRoot, encoding: 'utf8' }).trim(),
  harness: 'Repository Playwright review; one Chromium process for WebGL doctor and all actual-game views',
  inputs: { seed: 104729, sunHours: [14, 18], dpr: 1, viewIds, viewports: [{ width: 1100, height: 760 }, { width: 390, height: 844 }] },
  frames: [], flows: [], holds: [], errors: [], warnings: [], failedRequests: [], optionalAssets: [],
  limits: [
    'The real new-game UI owns navigation and cabin entry. No player, inventory or save state is injected.',
    'Bounded DEV simulation steps advance the existing runtime owner after real UI navigation intents.',
    'Scene inspection fixes the sun hour and freezes the reached world. Its actual gameTime is recorded, not relabelled as zero.',
    'Reduced-motion media preference skips the portal fade; it does not teleport the outdoor route or alter walking speed.',
    'Baseline receives only the candidate inspection camera bookmarks in an isolated checkout, with the overlay hash recorded.',
    'SwiftShader and touch emulation do not establish physical mobile GPU performance. PNGs require visual review.',
  ],
};
let server, browser, context, page, phase = 'startup', serverLog = '', serverFailure;
let auditOverlay;
const stats = () => page.evaluate(() => JSON.parse(document.querySelector('#runtime-stats').textContent).current);
const wait = (predicate, value, timeout = 90000) => page.waitForFunction(predicate, value, { timeout, polling: 100 });
const button = name => page.getByRole('button', { name, exact: true });
const act = (locator, options) => report.flow.mobile ? locator.tap(options) : locator.click(options);
const optionalLocal = url => /^\/__local-character\/(?:j01|villager-j01|villager-j01-02|villager-j02|villager-j02-02)\.glb$/.test(new URL(url, origin).pathname);

async function checkpoint() {
  report.phase = phase;
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  await fs.writeFile(path.join(out, 'vite.log'), serverLog);
}
async function stage(value) { phase = value; console.log('CABIN_DETAIL_PHASE', value); await checkpoint(); }

async function installBaselineBookmarks() {
  if (!baseline) return;
  const filename = path.join(targetRoot, 'src/content/scene-props.ts');
  const original = await fs.readFile(filename, 'utf8');
  const candidate = await fs.readFile(path.join(sourceRoot, 'src/content/scene-props.ts'), 'utf8');
  const entries = viewIds.map(id => {
    const match = candidate.match(new RegExp(`^\\s*${id}:\\{[^\\n]+$`, 'm'));
    assert.ok(match, `Missing candidate camera bookmark: ${id}`);
    return match[0].trim();
  });
  let patched = original;
  for (const id of viewIds) patched = patched.replace(new RegExp(`^\\s*${id}:\\{[^\\n]+\\n`, 'm'), '');
  assert.ok(patched.includes('export const VIEWS = {'), 'Baseline has the expected existing inspection registry');
  patched = patched.replace('export const VIEWS = {', `export const VIEWS = {\n  ${entries.join('\n  ')}\n`);
  auditOverlay = { filename, original, patched };
  report.cameraOverlay = { path: 'src/content/scene-props.ts', originalSha256: digest(original), patchedSha256: digest(patched), entries };
  await fs.writeFile(filename, patched);
}

async function startServer() {
  if (!process.env.CABIN_DETAIL_ORIGIN) {
    const url = new URL(origin);
    server = spawn(process.execPath, [path.join(targetRoot, 'node_modules/vite/bin/vite.js'), '--host', url.hostname, '--port', url.port, '--strictPort'],
      { cwd: targetRoot, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [server.stdout, server.stderr]) stream.on('data', data => { serverLog = (serverLog + data).slice(-80000); });
    server.on('error', error => { serverFailure = String(error); });
  }
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (serverFailure || server && server.exitCode !== null) throw Error('Vite failed: ' + (serverFailure ?? serverLog));
    try { if ((await fetch(origin, { signal: AbortSignal.timeout(1500) })).ok) return; } catch { /* bounded readiness */ }
    await delay(200);
  }
  throw Error(`Vite did not become ready: ${origin}`);
}

async function doctor() {
  const probe = await browser.newContext({ viewport: { width: 96, height: 96 }, deviceScaleFactor: 1 });
  try {
    const tab = await probe.newPage();
    await tab.setContent('<canvas width="64" height="64"></canvas>');
    report.doctor = await tab.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2');
      if (!gl) return { available: false };
      gl.clearColor(.25, .5, .75, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      const pixel = new Uint8Array(4); gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return { available: true, pixel: [...pixel], error: gl.getError(), contextLost: gl.isContextLost(), renderer: gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) };
    });
    assert.equal(report.doctor.available, true); assert.equal(report.doctor.error, 0); assert.equal(report.doctor.contextLost, false);
    assert.ok(report.doctor.pixel.slice(0, 3).every((value, i) => Math.abs(value - [64, 128, 191][i]) <= 2));
    const cdp = await probe.newCDPSession(tab);
    try { report.doctor.cdpScreenshot = (await cdp.send('Page.captureScreenshot', { format: 'png' })).data.length > 100; }
    finally { await cdp.detach(); }
    assert.equal(report.doctor.cdpScreenshot, true);
  } finally { await probe.close(); }
}

function observe() {
  const flow = report.flow;
  page.setDefaultTimeout(45000); page.setDefaultNavigationTimeout(90000);
  page.on('pageerror', error => report.errors.push({ phase, type: 'pageerror', message: String(error) }));
  page.on('crash', () => report.errors.push({ phase, type: 'crash' }));
  page.on('console', entry => {
    if (entry.type() === 'error' && optionalLocal(entry.location().url || origin) && /Failed to load resource.*404/.test(entry.text())) return;
    if (entry.type() === 'error' || isGraphicsFailure(entry.text())) report.errors.push({ phase, type: entry.type(), message: entry.text() });
    else if (entry.type() === 'warning') report.warnings.push({ phase, message: entry.text() });
  });
  page.on('requestfailed', request => {
    if (!flow.closing && !request.failure()?.errorText.includes('ERR_ABORTED')) report.failedRequests.push({ phase, url: request.url(), failure: request.failure() });
  });
  page.on('response', response => {
    if (!response.url().startsWith(origin)) return;
    if (optionalLocal(response.url()) && [204, 404].includes(response.status())) report.optionalAssets.push({ url: response.url(), status: response.status() });
    else if (response.status() >= 400) report.failedRequests.push({ phase, url: response.url(), status: response.status() });
  });
}

async function fresh(viewport) {
  report.flow = { name: viewport.width < 600 ? 'phone' : 'desktop', mobile: viewport.width < 600, viewport, route: [] };
  report.flows.push(report.flow);
  await stage(report.flow.name + ': actual new game');
  // Keep route progression cheap on software WebGL. Captures use the final requested viewport.
  context = await browser.newContext({ viewport: report.flow.mobile ? viewport : { width: 650, height: 480 }, deviceScaleFactor: 1,
    isMobile: report.flow.mobile, hasTouch: report.flow.mobile, reducedMotion: 'reduce' });
  page = await context.newPage(); observe();
  await page.goto(origin + '/?inspect=1&hour=14&cabinSurface=beauty', { waitUntil: 'domcontentloaded' });
  await wait(() => {
    const s = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current;
    const main = document.querySelector('main.game-shell');
    return window.__HOW_CAPTURE_HOLD__ && window.__HOW_ADVANCE_SIMULATION__ && window.__HOW_RENDER_REVIEW__ &&
      s?.sceneSpace?.active === 'outdoor' && s.frameWork.pending === 0 && s.drawCalls > 0 && main && !main.inert;
  }, null, 120000);
  await page.locator('details.diagnostics').evaluate(element => { element.style.display = 'none'; });
  const s = await stats();
  assert.equal(s.seed, 104729); assert.equal(s.appearance.hour, 14); assert.equal(s.shaderErrors, 0); assert.equal(s.contextLost, false);
  assert.equal(s.characters.model, 'J01 林工'); assert.ok(s.characters.localPlayer?.stride);
  report.flow.model = s.characters?.model;
  report.flow.initialInventory = digest(JSON.stringify(s.worldState.inventory));
}

async function selectCabinTarget() {
  await act(button('路线'));
  const route = page.getByRole('dialog', { name: '路线', exact: true });
  await act(route.getByRole('button', { name: '营地', exact: true }));
  const cabin = route.getByRole('button', { name: '旧木屋', exact: true });
  if (!await cabin.isVisible()) await act(route.getByRole('button', { name: '下一页', exact: true }));
  await act(cabin); await act(route.getByRole('button', { name: '查看', exact: true }));
  await page.getByRole('dialog', { name: '当前目标', exact: true }).waitFor({ state: 'visible' });
}

async function approach() {
  await stage(report.flow.name + ': UI walk to cabin');
  await selectCabinTarget();
  await act(button('走到木屋门前'));
  let arrived = false;
  for (let index = 0; index < 24; index++) {
    const s = await stats();
    report.flow.route.push({ player: s.player, routeNodes: s.routeNodes, gameTime: s.gameTime,
      camera: s.sceneSpace.outdoorCamera, owners: await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.read().owners) });
    if (s.routeNodes === 0 && Math.hypot(s.player.x + 31.96, s.player.z + 6.62) < .85) { arrived = true; break; }
    assert.ok(s.routeNodes > 0, 'The cabin UI must produce an actual navigable route');
    if (s.sceneSpace.outdoorCamera.overlook?.groundReady === false) {
      // The existing presentation owner must finish its real camera handoff.
      // Do not consume all navigation samples while movement is deliberately gated.
      await wait(() => JSON.parse(document.querySelector('#runtime-stats').textContent).current
        .sceneSpace.outdoorCamera.overlook?.groundReady === true, null, 180000);
      continue;
    }
    await page.evaluate(() => window.__HOW_ADVANCE_SIMULATION__(1));
  }
  assert.equal(arrived, true, 'Normal navigation must reach the cabin landing');
  await button('进屋').waitFor({ state: 'visible' });
  assert.equal(digest(JSON.stringify((await stats()).worldState.inventory)), report.flow.initialInventory);
  // The normal outside-click owner would otherwise swallow the inspector's
  // time button and clear its newly selected camera bookmark.
  await act(button('关闭目标详情'));
  await page.getByRole('dialog', { name: '当前目标', exact: true }).waitFor({ state: 'hidden' });
  await page.setViewportSize(report.flow.viewport);
  await checkpoint();
}

async function inspect(preset, hour = 14) {
  await stage(`${report.flow.name}: inspect ${preset} at ${hour}`);
  const diagnostic = page.locator('details.diagnostics');
  await diagnostic.evaluate(element => { element.style.display = ''; element.open = true; });
  await page.getByLabel('场景观察位置').selectOption(preset);
  await page.locator('.scene-inspector').getByRole('button', { name: hour === 18 ? '黄昏' : '白昼', exact: true }).click();
  await wait(({ preset, hour }) => {
    const s = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    return s.scenePreset === preset && s.appearance.hour === hour;
  }, { preset, hour });
  await diagnostic.evaluate(element => { element.style.display = 'none'; });
}

async function capture(name, modes = {}, expectedSpace = 'outdoor') {
  await stage(name);
  const hold = await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.begin());
  try {
    const pixels = await page.evaluate(({ modes, expectedSpace }) => {
      window.__HOW_RENDER_REVIEW__.set(modes);
      const canvases = document.querySelectorAll('.scene-host canvas');
      if (canvases.length !== 1) throw Error(`Expected one actual main-game canvas, found ${canvases.length}`);
      const canvas = canvases[0];
      const expectedLabel = expectedSpace === 'cabin' ? '木屋室内' : '森林之家可玩山谷';
      if (canvas.getAttribute('aria-label') !== expectedLabel) throw Error(`Main-game canvas label does not match ${expectedSpace}`);
      const gl = canvas.getContext('webgl2');
      if (!gl) throw Error('Actual main-game WebGL2 context is unavailable');
      const sample = document.createElement('canvas'); sample.width = sample.height = 64;
      const ctx = sample.getContext('2d'); ctx.drawImage(canvas, 0, 0, 64, 64);
      const pixels = ctx.getImageData(0, 0, 64, 64).data, colours = new Set();
      let nonBlack = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 5 || pixels[i + 1] > 5 || pixels[i + 2] > 5) nonBlack++;
        colours.add((pixels[i] >> 4) * 256 + (pixels[i + 1] >> 4) * 16 + (pixels[i + 2] >> 4));
      }
      return { image: canvas.toDataURL('image/png'), pixels: { width: canvas.width, height: canvas.height, nonBlack, colours: colours.size },
        webgl: { error: gl.getError(), contextLost: gl.isContextLost(), version: gl.getParameter(gl.VERSION) } };
    }, { modes, expectedSpace });
    // The hook publishes through React. Read the non-preserved drawing buffer
    // synchronously above, then let that publication reach the diagnostics DOM.
    // The same capture hold remains active throughout; no extra render is needed.
    if (!baseline) await wait(mode => JSON.parse(document.querySelector('#runtime-stats').textContent).current
      .cabinExterior?.surfaceMode === mode, modes.cabinSurface ?? 'beauty');
    const s = await stats();
    const value = { ...pixels,
      seed: s.seed, gameTime: s.gameTime, appearance: s.appearance, player: s.player, scenePreset: s.scenePreset,
      camera: s.sceneSpace.active === 'cabin' ? s.sceneSpace.cabin.camera : s.sceneSpace.outdoorCamera,
      cabinInterior: s.sceneSpace.active === 'cabin' ? s.sceneSpace.cabin : null,
      sceneSpace: s.sceneSpace.active, characters: s.characters?.model,
      cabinExterior: s.cabinExterior ?? null, shaderErrors: s.shaderErrors, contextLost: s.contextLost,
      drawCalls: s.drawCalls, triangles: s.triangles, gpu: s.gpu, resources: s.resources, graphicsBackend: s.graphicsBackend };
    const { image, ...details } = value;
    const bytes = Buffer.from(image.split(',')[1], 'base64');
    await fs.writeFile(path.join(out, name + '.png'), bytes);
    report.frames.push({ name, modes, viewport: page.viewportSize(), ...details, pngSha256: digest(bytes), pngBytes: bytes.length });
    assert.equal(value.seed, 104729); assert.equal(value.shaderErrors, 0); assert.equal(value.contextLost, false);
    assert.equal(s.characters.model, 'J01 林工', name + ': formal player'); assert.ok(s.characters.localPlayer?.stride);
    assert.equal(value.webgl.error, 0); assert.equal(value.webgl.contextLost, false); assert.equal(value.sceneSpace, expectedSpace);
    assert.ok(value.drawCalls > 0 && value.triangles > 0 && value.pixels.nonBlack > 1000 && value.pixels.colours > 16, 'The actual rendered scene must be nonempty');
    assert.equal(value.pixels.width, page.viewportSize().width); assert.equal(value.pixels.height, page.viewportSize().height);
    if (!baseline) {
      assert.ok(value.cabinExterior, 'Candidate must expose actual cabin detail diagnostics');
      assert.equal(value.cabinExterior.surfaceMode, modes.cabinSurface ?? 'beauty', 'Requested material diagnostic must be active');
    }
    if (name.endsWith('near')) {
      const cdp = await context.newCDPSession(page);
      try { const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true }); await fs.writeFile(path.join(out, name + '-ui.png'), Buffer.from(shot.data, 'base64')); }
      finally { await cdp.detach(); }
    }
    await checkpoint();
    return details;
  } finally {
    const release = await page.evaluate(token => window.__HOW_CAPTURE_HOLD__.end(token), hold.token);
    assert.equal(release.released, true); assert.equal(release.held.world, hold.before.world);
    assert.equal(release.held.accumulator, hold.before.accumulator); assert.deepEqual(release.held.input, hold.before.input);
    assert.equal(release.held.loop.frames, hold.before.loop.frames);
    report.holds.push({ name, worldSha256: digest(hold.before.world), loopFrames: release.held.loop.frames });
  }
}

async function restoreBeauty() {
  const hold = await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.begin());
  try { await page.evaluate(() => window.__HOW_RENDER_REVIEW__.set({ cabinSurface: 'beauty', atmosphere: 'final', optics: 'final' })); }
  finally { await page.evaluate(token => window.__HOW_CAPTURE_HOLD__.end(token), hold.token); }
}

async function views() {
  const flow = report.flow.name, noPost = { atmosphere: 'off', optics: 'off' };
  await inspect('cabinNear'); await capture(`${flow}-near`, { atmosphere: 'final', optics: 'final' });
  await inspect('cabinSteps'); await capture(`${flow}-steps-no-post`, noPost);
  if (report.flow.mobile) return;
  await inspect('cabinFoundation'); await capture(`${flow}-foundation-no-post`, noPost);
  await inspect('cabinJoinery'); await capture(`${flow}-joinery-no-post`, noPost);
  await inspect('cabinRoof', 18); await capture(`${flow}-roof-grazing-no-post`, noPost);
  await inspect('cabinFar'); await capture(`${flow}-far`, { atmosphere: 'final', optics: 'final' });
  if (!baseline) {
    await inspect('cabinJoinery'); await capture(`${flow}-joinery-albedo`, { ...noPost, cabinSurface: 'albedo' });
    await inspect('cabinSteps'); await capture(`${flow}-steps-albedo`, { ...noPost, cabinSurface: 'albedo' });
    await restoreBeauty();
    await inspect('cabinNear');
    await capture(`${flow}-clay-no-post`, { ...noPost, cabinSurface: 'clay' });
    await restoreBeauty();
  }
}

async function portal() {
  await stage(report.flow.name + ': actual cabin entry, exit and reuse');
  await page.locator('details.diagnostics').evaluate(element => { element.style.display = ''; element.open = true; });
  await button('结束场景检视').click();
  await page.locator('details.diagnostics').evaluate(element => { element.style.display = 'none'; });
  const outside = await stats();
  const spaces = [];
  for (let visit = 0; visit < 2; visit++) {
    const visitLabel = visit === 0 ? 'first' : 'second';
    await stage(`${report.flow.name}: cabin ${visitLabel} entry`);
    // Entering and leaving the room both clear the outdoor target selection.
    // Use the same accessible route UI on desktop and touch before each visit.
    await selectCabinTarget();
    // Software WebGL may finish its cold indoor shader compile after the
    // ordinary action budget. Send one real input and wait for its completion.
    await act(button('进屋'), { timeout: 180000 });
    await wait(() => JSON.parse(document.querySelector('#runtime-stats').textContent).current.sceneSpace.active === 'cabin');
    const inside = await stats();
    assert.equal(await page.locator('.scene-host canvas').count(), 1); assert.ok(inside.cabinVisit);
    assert.equal(inside.shaderErrors, 0); assert.equal(inside.contextLost, false);
    assert.equal(inside.cabinVisit.player.facing, Math.PI);
    spaces.push({ visit, space: 'cabin', resources: inside.sceneSpace.cabin.resources, player: inside.cabinVisit.player, gpu: inside.gpu });
    if (visit === 0 && !report.flow.mobile) await capture('desktop-inside', {}, 'cabin');
    await stage(`${report.flow.name}: cabin ${visitLabel} exit`);
    await act(button('出门'));
    await wait(() => JSON.parse(document.querySelector('#runtime-stats').textContent).current.sceneSpace.active === 'outdoor');
    const returned = await stats();
    assert.equal(returned.cabinVisit, null); assert.ok(Math.hypot(returned.player.x + 31.96, returned.player.z + 6.62) < 1e-5);
    assert.equal(returned.player.facing, 0); assert.deepEqual(returned.worldState.inventory, outside.worldState.inventory);
    spaces.push({ visit, space: 'outdoor', player: returned.player, gpu: returned.gpu, cabinExterior: returned.cabinExterior ?? null });
  }
  assert.deepEqual(spaces[0].resources, spaces[2].resources, 'Second cabin entry must reuse the same owned resources');
  report.flow.portal = { passed: true, spaces };
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'No horizontal page overflow');
  await checkpoint();
}

try {
  await fs.mkdir(out, { recursive: true });
  await installBaselineBookmarks(); await startServer();
  await stage('Chromium / actual WebGL environment');
  browser = await chromium.launch({ headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  report.browser = browser.version(); await doctor();
  for (const viewport of report.inputs.viewports) {
    await fresh(viewport); await approach(); await views(); await portal();
    report.flow.closing = true; await context.close(); context = null; page = null;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []);
  report.status = 'passed-automated'; console.log('CABIN_DETAIL_PASS', report.sourceRevision, report.frames.length);
} catch (error) {
  report.status = 'failed'; report.failure = { phase, message: String(error.stack ?? error) };
  if (page) {
    report.failureState = await stats().catch(() => null);
    report.failureBody = await page.locator('body').innerText().catch(() => null);
    await page.screenshot({ path: path.join(out, 'failure.png'), timeout: 10000 }).catch(() => {});
  }
  console.error('CABIN_DETAIL_FAIL', phase, error); process.exitCode = 1;
} finally {
  if (report.flow) report.flow.closing = true;
  await context?.close().catch(() => {}); await browser?.close().catch(() => {}); server?.kill('SIGTERM');
  if (auditOverlay) {
    const current = await fs.readFile(auditOverlay.filename, 'utf8');
    if (current === auditOverlay.patched) await fs.writeFile(auditOverlay.filename, auditOverlay.original);
    else report.overlayRestore = 'Not restored because another writer changed the isolated baseline file';
  }
  report.finishedAt = new Date().toISOString(); delete report.flow;
  await fs.mkdir(out, { recursive: true }); await checkpoint();
}
