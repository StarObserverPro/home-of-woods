/** Fixed-view tent contact/joinery review in the actual game. PNGs stay outside the checkout.
 *
 * TENT_DETAIL_TARGET=both|baseline|candidate (default: both)
 * TENT_DETAIL_{BASELINE,CANDIDATE}_{ROOT,ORIGIN,REF} configure each source.
 * TENT_DETAIL_ORIGIN / TARGET_ROOT / REF are aliases for a single candidate.
 * Without an ORIGIN, the verifier serves that checkout with Vite dev; it does not build.
 * CHROMIUM_EXECUTABLE selects the single Chromium used for all targets and the doctor.
 * TENT_DETAIL_PLATFORMS=desktop,phone and TENT_DETAIL_VIEWS select a focused rerun.
 * TENT_DETAIL_STRUCTURES=base,upgraded controls candidate previews; baseline always stays base.
 */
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
const selection = process.env.TENT_DETAIL_TARGET ?? (process.env.TENT_DETAIL_ORIGIN ? 'candidate' : 'both');
assert.ok(['both', 'baseline', 'candidate'].includes(selection), 'Unknown TENT_DETAIL_TARGET');
const out = path.resolve(process.env.TENT_DETAIL_EVIDENCE_DIR ?? '/tmp/how-tent-detail-evidence');
const views = (process.env.TENT_DETAIL_VIEWS ?? 'tentNear,tentSide,tentJoinery,tentRear,tentFar').split(',').filter(Boolean);
assert.ok(views.length > 0 && views.every(id => /^tent[A-Za-z]+$/.test(id)), 'Use tent inspection view IDs');
const platforms = (process.env.TENT_DETAIL_PLATFORMS ?? 'desktop,phone').split(',');
assert.ok(platforms.length > 0 && platforms.every(id => ['desktop', 'phone'].includes(id)), 'Unknown platform');
const candidateStructures = (process.env.TENT_DETAIL_STRUCTURES ?? 'base,upgraded').split(',').filter(Boolean);
assert.ok(candidateStructures.length > 0 && candidateStructures.every(id => ['base', 'upgraded'].includes(id)), 'Unknown candidate structure preview');
const viewports = { desktop: { width: 1100, height: 760 }, phone: { width: 390, height: 844 } };
const digest = value => createHash('sha256').update(value).digest('hex');
const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const targets = (selection === 'both' ? ['baseline', 'candidate'] : [selection]).map(name => {
  const prefix = `TENT_DETAIL_${name.toUpperCase()}_`;
  const root = path.resolve(process.env[prefix + 'ROOT'] ?? (name === 'baseline'
    ? sourceRoot.replace(/[\\/]$/, '') + '-baseline' : process.env.TENT_DETAIL_TARGET_ROOT ?? sourceRoot));
  const suppliedOrigin = process.env[prefix + 'ORIGIN'] ?? (name === 'candidate' ? process.env.TENT_DETAIL_ORIGIN : undefined);
  const expectedRef = process.env[prefix + 'REF'] ?? (name === 'candidate' ? process.env.TENT_DETAIL_REF : undefined);
  const origin = suppliedOrigin ?? `http://127.0.0.1:${name === 'baseline' ? 5348 : 5347}`;
  assert.ok(!out.startsWith(root + path.sep) && out !== root, 'Evidence must stay outside source checkouts');
  const revision = git(root, ['rev-parse', 'HEAD']);
  if (expectedRef) assert.equal(revision, git(root, ['rev-parse', expectedRef + '^{commit}']), `${name}: wrong source ref`);
  return { name, root, origin, suppliedOrigin: !!suppliedOrigin, expectedRef: expectedRef ?? null,
    sourceRevision: revision, worktreeStatus: git(root, ['status', '--porcelain']),
    trackedDiffSha256: digest(git(root, ['diff', 'HEAD', '--', 'src', 'tools/verification/tent-detail-browser.mjs'])) };
});
for (const target of targets) {
  // Include new helper modules before a local commit, not just the tracked diff.
  const files = [...new Set(git(target.root, ['ls-files', '-c', '-o', '--exclude-standard', '--', 'src', 'package.json', 'package-lock.json'])
    .split('\n').filter(Boolean))].sort();
  const hash = createHash('sha256');
  for (const filename of files) {
    hash.update(filename + '\0');
    try { hash.update(await fs.readFile(path.join(target.root, filename))); }
    catch (error) { if (error.code !== 'ENOENT') throw error; hash.update('<deleted>'); }
    hash.update('\0');
  }
  target.sourceInputsSha256 = hash.digest('hex'); target.sourceInputFileCount = files.length;
}
const report = {
  status: 'running', startedAt: new Date().toISOString(), verifierRevision: git(sourceRoot, ['rev-parse', 'HEAD']),
  verifierSha256: digest(await fs.readFile(fileURLToPath(import.meta.url))),
  inputs: { seed: 104729, sunHour: 14, tentWindTime: 0, dpr: 1, views, platforms, viewports,
    materialModes: ['final', 'clay'], candidateStructures, baselineStructure: 'base' },
  targets, frames: [], holds: [], flows: [], errors: [], warnings: [], failedRequests: [], optionalAssets: [],
  limits: [
    'The actual main game and its existing scene-inspector UI own every inspected view; no player, inventory or upgrade state is injected.',
    'Capture hold is a DEV-only contract, so these fixed views run from Vite dev even when a separate production build has passed.',
    'Inspection fixes hour and tent wind phase. The reached gameTime is recorded and is not relabelled as zero.',
    'The isolated baseline receives only the requested candidate camera bookmarks; the overlay hashes and restoration are recorded.',
    'Candidate upgraded frames use the app-owned DEV inspect query tentStructure=upgraded. This changes presentation only; world upgrade levels and inventory stay unchanged.',
    'Upgraded preview frames demonstrate installed appearance, not the gameplay construction transaction. The baseline receives no structure-preview logic or query.',
    'Software WebGL and touch viewport emulation do not establish physical mobile GPU performance. PNGs still require human review.',
    'This focused review does not run the complete tent portal journey or change its existing tests.',
  ],
};
let browser, context, page, activeTarget, phase = 'startup', server, serverLog = '', serverFailure, overlay;
const stats = () => page.evaluate(() => JSON.parse(document.querySelector('#runtime-stats').textContent).current);
const wait = (predicate, value, timeout = 120000) => page.waitForFunction(predicate, value, { timeout, polling: 100 });
async function bounded(operation, milliseconds, label) {
  let timer;
  try {
    return await Promise.race([operation, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} exceeded ${milliseconds}ms`)), milliseconds);
    })]);
  } finally { clearTimeout(timer); }
}

async function checkpoint() {
  report.phase = phase;
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  if (activeTarget) await fs.writeFile(path.join(out, activeTarget.name + '-vite.log'), serverLog);
}
async function stage(value) { phase = value; console.log('TENT_DETAIL_PHASE', value); await checkpoint(); }

async function preserveFailure(error) {
  report.status = 'failed'; report.failure ??= { phase, message: String(error.stack ?? error) };
  if (!page || report.failureCapture) return;
  report.failureCapture = { pageCrashed: !!report.flow?.crashed, pageClosed: page.isClosed() };
  report.failureState = null; report.failureBody = null;
  // A crashed renderer cannot answer DOM or screenshot requests. Keep its original error.
  if (report.failureCapture.pageCrashed || report.failureCapture.pageClosed) return;
  const snapshot = await bounded(page.evaluate(() => {
    const entry = document.querySelector('#game-entry');
    return { state: JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current ?? null,
      body: document.body?.innerText ?? null,
      entry: entry ? { phase: entry.dataset.entryPhase, text: entry.innerText,
        error: entry.querySelector('.entry-error')?.textContent?.trim() } : null };
  }), 2500, 'Failure DOM capture').catch(error => { report.failureCapture.domError = String(error); });
  if (!snapshot) return;
  report.failureState = snapshot.state; report.failureBody = snapshot.body;
  report.failureEntry ??= snapshot.entry;
  await bounded(page.screenshot({ path: path.join(out, 'failure.png'), timeout: 1500 }), 2000, 'Failure screenshot')
    .catch(error => { report.failureCapture.screenshotError = String(error); });
}

async function installBaselineCameras(target) {
  if (target.name !== 'baseline' || process.env.TENT_DETAIL_CAMERA_OVERLAY === '0') return;
  assert.notEqual(target.root, path.resolve(sourceRoot), 'The camera overlay needs an isolated baseline checkout');
  const filename = path.join(target.root, 'src/content/scene-props.ts');
  const original = await fs.readFile(filename, 'utf8');
  const candidate = await fs.readFile(path.join(sourceRoot, 'src/content/scene-props.ts'), 'utf8');
  const entries = views.map(id => {
    const match = candidate.match(new RegExp(`^\\s*${id}:\\s*\\{[^\\n]+$`, 'm'));
    assert.ok(match, `Missing single-line candidate camera bookmark: ${id}`);
    return match[0].trim();
  });
  let patched = original;
  for (const id of views) patched = patched.replace(new RegExp(`^\\s*${id}:\\s*\\{[^\\n]+\\n`, 'm'), '');
  assert.ok(patched.includes('export const VIEWS = {'), 'Baseline camera registry is unavailable');
  patched = patched.replace('export const VIEWS = {', `export const VIEWS = {\n  ${entries.join('\n  ')}\n`);
  overlay = { filename, original, patched };
  target.cameraOverlay = { path: 'src/content/scene-props.ts', originalSha256: digest(original), patchedSha256: digest(patched), entries };
  await fs.writeFile(filename, patched);
}

async function startServer(target) {
  serverLog = ''; serverFailure = undefined;
  if (!target.suppliedOrigin) {
    const url = new URL(target.origin);
    server = spawn(process.execPath, [path.join(target.root, 'node_modules/vite/bin/vite.js'),
      '--host', url.hostname, '--port', url.port, '--strictPort'], { cwd: target.root, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [server.stdout, server.stderr]) stream.on('data', data => { serverLog = (serverLog + data).slice(-80000); });
    server.on('error', error => { serverFailure = String(error); });
  }
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (serverFailure || server && server.exitCode !== null) throw Error('Vite failed: ' + (serverFailure ?? serverLog));
    try { if ((await fetch(target.origin, { signal: AbortSignal.timeout(1500) })).ok) return; } catch { /* bounded startup */ }
    await delay(200);
  }
  throw Error(`Vite did not become ready: ${target.origin}`);
}

async function stopTarget() {
  if (report.flow) report.flow.closing = true;
  if (context) await bounded(context.close(), 3000, 'Failed context cleanup')
    .catch(error => { (report.cleanupErrors ??= []).push(String(error)); });
  context = null; page = null;
  if (server) {
    const stopping = server; server = null; stopping.kill('SIGTERM');
    await Promise.race([new Promise(resolve => stopping.once('exit', resolve)), delay(2000)]);
  }
  if (overlay) {
    const current = await fs.readFile(overlay.filename, 'utf8');
    if (current === overlay.patched) {
      await fs.writeFile(overlay.filename, overlay.original);
      activeTarget.cameraOverlay.restored = true;
    } else activeTarget.cameraOverlay.restored = 'Skipped because another writer changed the isolated baseline file';
    overlay = null;
  }
  await checkpoint();
}

async function doctor() {
  const probe = await browser.newContext({ viewport: { width: 96, height: 96 }, deviceScaleFactor: 1 });
  try {
    const tab = await probe.newPage(); await tab.setContent('<canvas width="64" height="64"></canvas>');
    report.doctor = await tab.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2');
      if (!gl) return { available: false };
      gl.clearColor(.25, .5, .75, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      const pixel = new Uint8Array(4); gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return { available: true, pixel: [...pixel], error: gl.getError(), contextLost: gl.isContextLost(),
        version: gl.getParameter(gl.VERSION), renderer: gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) };
    });
    assert.equal(report.doctor.available, true); assert.equal(report.doctor.error, 0); assert.equal(report.doctor.contextLost, false);
    assert.ok(report.doctor.pixel.slice(0, 3).every((value, i) => Math.abs(value - [64, 128, 191][i]) <= 2));
    const cdp = await probe.newCDPSession(tab);
    try { report.doctor.cdpScreenshot = (await cdp.send('Page.captureScreenshot', { format: 'png' })).data.length > 100; }
    finally { await cdp.detach(); }
    assert.equal(report.doctor.cdpScreenshot, true);
  } finally { await probe.close(); }
}

function observe(target) {
  const flow = report.flow;
  const optionalLocal = url => /^\/__local-character\/(?:j01|villager-j01|villager-j01-02|villager-j02|villager-j02-02)\.glb$/.test(new URL(url, target.origin).pathname);
  page.setDefaultTimeout(45000); page.setDefaultNavigationTimeout(90000);
  page.on('pageerror', error => report.errors.push({ phase, type: 'pageerror', message: String(error) }));
  page.on('crash', () => { flow.crashed = true; report.errors.push({ phase, type: 'crash' }); });
  page.on('console', entry => {
    if (entry.type() === 'error' && optionalLocal(entry.location().url || target.origin) && /Failed to load resource.*404/.test(entry.text())) return;
    if (entry.type() === 'error' || isGraphicsFailure(entry.text())) report.errors.push({ phase, type: entry.type(), message: entry.text() });
    else if (entry.type() === 'warning') report.warnings.push({ phase, message: entry.text() });
  });
  page.on('requestfailed', request => {
    if (!flow.closing && !request.failure()?.errorText.includes('ERR_ABORTED')) report.failedRequests.push({ phase, url: request.url(), failure: request.failure() });
  });
  page.on('response', response => {
    if (!response.url().startsWith(target.origin)) return;
    if (optionalLocal(response.url()) && [204, 404].includes(response.status())) report.optionalAssets.push({ target: target.name, url: response.url(), status: response.status() });
    else if (response.status() >= 400) report.failedRequests.push({ phase, url: response.url(), status: response.status() });
  });
}

async function fresh(target, platform, material, structurePreview = 'none') {
  assert.ok(structurePreview === 'none' || target.name === 'candidate', 'Only the candidate owns the upgraded rendering preview');
  report.flow = { target: target.name, platform, material, structurePreview, viewport: viewports[platform] };
  report.flows.push(report.flow);
  await stage(`${target.name}/${platform}/${material}/${structurePreview}: actual new game`);
  context = await browser.newContext({ viewport: viewports[platform], deviceScaleFactor: 1,
    isMobile: platform === 'phone', hasTouch: platform === 'phone', reducedMotion: 'reduce' });
  page = await context.newPage(); observe(target);
  const url = new URL(target.origin);
  url.search = new URLSearchParams({ inspect: '1', hour: '14', tentMaterial: material, tentWindTime: '0' }).toString();
  if (structurePreview === 'upgraded') url.searchParams.set('tentStructure', 'upgraded');
  report.flow.url = url.toString();
  await page.goto(url.toString(), { waitUntil: 'domcontentloaded' });
  const readiness = await wait(() => {
    const entryError = document.querySelector('#game-entry[data-entry-phase="error"]');
    if (entryError) return { entryFailure: { phase: 'error', text: entryError.innerText,
      error: entryError.querySelector('.entry-error')?.textContent?.trim() || 'Game entry failed' } };
    const s = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current;
    const main = document.querySelector('main.game-shell');
    return window.__HOW_CAPTURE_HOLD__ && window.__HOW_RENDER_REVIEW__ &&
      s?.sceneSpace?.active === 'outdoor' && s.frameWork.pending === 0 && s.drawCalls > 0 && main && !main.inert;
  }, null, 150000);
  const result = await readiness.jsonValue(); await readiness.dispose();
  if (result?.entryFailure) {
    report.failureEntry = result.entryFailure;
    throw new Error(`Actual game entry failed: ${result.entryFailure.error}`);
  }
  await page.locator('details.diagnostics').evaluate(element => { element.style.display = 'none'; });
  const s = await stats();
  assert.equal(s.seed, 104729); assert.equal(s.appearance.hour, 14); assert.equal(s.shaderErrors, 0); assert.equal(s.contextLost, false);
  assert.equal(s.tentExterior?.debugMode, material, 'The real tent must use the requested material mode');
  report.flow.model = s.characters?.model;
  report.flow.initialInventorySha256 = digest(JSON.stringify(s.worldState.inventory));
  report.flow.initialUpgradesSha256 = digest(JSON.stringify(s.worldState.workshop.upgrades));
  if (structurePreview === 'upgraded') {
    assert.equal(s.tentExterior.structure?.grounded, true, 'The preview must use the real outdoor contact model');
    assert.equal(s.tentExterior.structure.reinforced, true, 'The upgraded frame must actually be selected');
    assert.equal(s.tentExterior.structure.guysFitted, true, 'The corner guys must actually be visible');
    assert.equal(s.tentExterior.structure.ropes.length, 5, 'Rear and four corner ropes must be present');
    for (const id of ['tent:ropes', 'tent:poles']) assert.equal(s.worldState.workshop.upgrades[id]?.level ?? 0, 0,
      'The visual preview must not install gameplay upgrades');
  }
  report.flow.upgradeCoverage = Object.fromEntries(['tent:ropes', 'tent:poles'].map(id => [id, {
    worldLevel: s.worldState.workshop.upgrades[id]?.level ?? 0,
    visualEnabled: structurePreview === 'upgraded' || (s.worldState.workshop.upgrades[id]?.level ?? 0) > 0,
    gameplayInstallationCovered: (s.worldState.workshop.upgrades[id]?.level ?? 0) > 0,
    reason: structurePreview === 'upgraded' ? 'DEV rendering preview; actual world upgrade level remains zero'
      : (s.worldState.workshop.upgrades[id]?.level ?? 0) > 0 ? 'Present in the actual loaded world'
        : 'Default uninstalled appearance in a fresh game',
  }]));
}

async function inspect(preset) {
  const diagnostic = page.locator('details.diagnostics');
  await diagnostic.evaluate(element => { element.style.display = ''; element.open = true; });
  await page.getByLabel('场景观察位置').selectOption(preset);
  await page.locator('.scene-inspector').getByRole('button', { name: '白昼', exact: true }).click();
  await wait(expected => {
    const s = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    return s.scenePreset === expected && s.appearance.hour === 14 && s.frameWork.pending === 0;
  }, preset);
  await diagnostic.evaluate(element => { element.style.display = 'none'; });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function capture(name, modes = { atmosphere: 'final', optics: 'final' }) {
  await stage(name);
  const hold = await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.begin());
  try {
    const value = await page.evaluate(modes => {
      window.__HOW_RENDER_REVIEW__.set(modes);
      const canvas = document.querySelector('canvas[aria-label="森林之家可玩山谷"]');
      if (!canvas) throw Error('Actual main-game canvas is missing');
      const gl = canvas.getContext('webgl2');
      if (!gl) throw Error('Actual main-game WebGL2 context is unavailable');
      const sample = document.createElement('canvas'); sample.width = sample.height = 64;
      const ctx = sample.getContext('2d'); ctx.drawImage(canvas, 0, 0, 64, 64);
      const pixels = ctx.getImageData(0, 0, 64, 64).data, colours = new Set(); let nonBlack = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 5 || pixels[i + 1] > 5 || pixels[i + 2] > 5) nonBlack++;
        colours.add((pixels[i] >> 4) * 256 + (pixels[i + 1] >> 4) * 16 + (pixels[i + 2] >> 4));
      }
      const s = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
      return { image: canvas.toDataURL('image/png'), pixels: { width: canvas.width, height: canvas.height, nonBlack, colours: colours.size },
        webgl: { error: gl.getError(), contextLost: gl.isContextLost(), version: gl.getParameter(gl.VERSION) },
        seed: s.seed, gameTime: s.gameTime, appearance: s.appearance, player: s.player, scenePreset: s.scenePreset,
        camera: s.sceneSpace.outdoorCamera, sceneSpace: s.sceneSpace.active, characters: s.characters?.model,
        tentExterior: s.tentExterior, upgrades: s.worldState.workshop.upgrades,
        inventory: s.worldState.inventory, shaderErrors: s.shaderErrors, contextLost: s.contextLost,
        drawCalls: s.drawCalls, triangles: s.triangles, gpu: s.gpu, resources: s.resources, graphicsBackend: s.graphicsBackend };
    }, modes);
    const { image, inventory, ...details } = value;
    const bytes = Buffer.from(image.split(',')[1], 'base64');
    await fs.writeFile(path.join(out, name + '.png'), bytes);
    report.frames.push({ name, target: activeTarget.name, structurePreview: report.flow.structurePreview, modes,
      viewport: page.viewportSize(), ...details,
      pngSha256: digest(bytes), pngBytes: bytes.length });
    assert.equal(value.seed, 104729); assert.equal(value.shaderErrors, 0); assert.equal(value.contextLost, false);
    assert.equal(value.webgl.error, 0); assert.equal(value.webgl.contextLost, false); assert.equal(value.sceneSpace, 'outdoor');
    assert.equal(value.tentExterior.debugMode, report.flow.material);
    assert.equal(digest(JSON.stringify(inventory)), report.flow.initialInventorySha256, 'Inspection must preserve inventory');
    assert.equal(digest(JSON.stringify(value.upgrades)), report.flow.initialUpgradesSha256, 'Inspection must preserve the actual gameplay upgrade state');
    if (report.flow.structurePreview === 'upgraded') {
      assert.equal(value.tentExterior.structure.reinforced, true); assert.equal(value.tentExterior.structure.guysFitted, true);
      assert.equal(value.tentExterior.structure.ropes.length, 5);
      for (const id of ['tent:ropes', 'tent:poles']) assert.equal(value.upgrades[id]?.level ?? 0, 0);
    }
    assert.ok(value.drawCalls > 0 && value.triangles > 0 && value.pixels.nonBlack > 1000 && value.pixels.colours > 16, 'The actual game frame must contain visible geometry');
    assert.equal(value.pixels.width, page.viewportSize().width); assert.equal(value.pixels.height, page.viewportSize().height);
    if (value.scenePreset === 'tentNear' && report.flow.material === 'final') {
      const cdp = await context.newCDPSession(page);
      try { const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true }); await fs.writeFile(path.join(out, name + '-ui.png'), Buffer.from(shot.data, 'base64')); }
      finally { await cdp.detach(); }
    }
    await checkpoint();
  } finally {
    const release = await page.evaluate(token => window.__HOW_CAPTURE_HOLD__.end(token), hold.token);
    assert.equal(release.released, true); assert.equal(release.held.world, hold.before.world);
    assert.equal(release.held.accumulator, hold.before.accumulator); assert.deepEqual(release.held.input, hold.before.input);
    assert.equal(release.held.loop.frames, hold.before.loop.frames);
    report.holds.push({ name, worldSha256: digest(hold.before.world), loopFrames: release.held.loop.frames });
  }
}

try {
  await fs.mkdir(out, { recursive: true });
  await stage('single Chromium / WebGL doctor');
  browser = await chromium.launch({ headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  report.browser = browser.version(); await doctor();
  for (const target of targets) {
    activeTarget = target;
    try {
      await installBaselineCameras(target); await startServer(target);
      const structures = target.name === 'candidate' ? candidateStructures : ['base'];
      const scenarios = platforms.flatMap(platform => structures.flatMap(structure => ['final', 'clay'].map(material =>
        ({ platform, material, structurePreview: structure === 'upgraded' ? 'upgraded' : 'none' }))));
      for (const { platform, material, structurePreview } of scenarios) {
        await fresh(target, platform, material, structurePreview);
        const materialViews = structurePreview === 'upgraded'
          ? views.filter(id => ['tentJoinery', 'tentSide', 'tentRear'].includes(id))
          : material === 'final' ? views : views.filter(id => id === 'tentJoinery' || platform === 'desktop' && id === 'tentSide');
        for (const preset of materialViews.length ? materialViews : views.slice(0, 1)) {
          await inspect(preset);
          const name = `${target.name}-${structurePreview === 'upgraded' ? 'upgraded-preview-' : ''}${platform}-${material}-${preset}`;
          await capture(name, material === 'clay' ? { atmosphere: 'off', optics: 'off' } : undefined);
          if (material === 'final' && preset === 'tentJoinery') await capture(name + '-no-post', { atmosphere: 'off', optics: 'off' });
        }
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'No horizontal overflow');
        report.flow.closing = true; await context.close(); context = null; page = null;
      }
      target.status = 'captured';
    } catch (error) {
      target.status = 'failed'; await preserveFailure(error); throw error;
    } finally { await stopTarget(); }
  }
  if (selection === 'both' && candidateStructures.includes('base')) {
    report.comparisons = report.frames.filter(frame => frame.target === 'baseline' && frame.structurePreview === 'none').map(before => {
      const suffix = before.name.slice('baseline-'.length);
      const after = report.frames.find(frame => frame.name === 'candidate-' + suffix);
      assert.ok(after, `Missing candidate comparison for ${suffix}`);
      assert.equal(after.structurePreview, 'none', 'Baseline comparison must exclude upgraded rendering previews');
      assert.deepEqual(after.viewport, before.viewport); assert.equal(after.seed, before.seed);
      assert.equal(after.appearance.hour, before.appearance.hour); assert.equal(after.scenePreset, before.scenePreset);
      const cameraValues = camera => [camera.yaw, camera.elevation, camera.zoom, camera.fov, camera.aspect, ...camera.target, ...camera.position];
      const a = cameraValues(before.camera), b = cameraValues(after.camera);
      const cameraMaximumDelta = Math.max(...a.map((value, i) => Math.abs(value - b[i])));
      assert.ok(Number.isFinite(cameraMaximumDelta) && cameraMaximumDelta < 1e-6, `Comparison camera changed for ${suffix}`);
      return { before: before.name, after: after.name, cameraMaximumDelta,
        beforePngSha256: before.pngSha256, afterPngSha256: after.pngSha256,
        drawCalls: [before.drawCalls, after.drawCalls], triangles: [before.triangles, after.triangles] };
    });
  }
  assert.deepEqual(report.errors, [], 'Browser or shader errors'); assert.deepEqual(report.failedRequests, [], 'Runtime requests failed');
  report.status = 'passed-automated';
  console.log('TENT_DETAIL_PASS', report.frames.length, 'frames; visual review still required');
} catch (error) {
  await preserveFailure(error);
  console.error('TENT_DETAIL_FAIL', phase, error); process.exitCode = 1;
} finally {
  await stopTarget().catch(error => { report.cleanupFailure = String(error); process.exitCode = 1; });
  if (browser) await bounded(browser.close(), 5000, 'Browser cleanup')
    .catch(error => { (report.cleanupErrors ??= []).push(String(error)); process.exitCode = 1; });
  report.finishedAt = new Date().toISOString(); delete report.flow;
  await fs.mkdir(out, { recursive: true }); await checkpoint();
}
