/** Actual game surface review. Evidence stays outside the repository. */
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const root = path.resolve(process.env.GROUND_REVIEW_ROOT ?? fileURLToPath(new URL('../../', import.meta.url)));
const origin = process.env.GROUND_REVIEW_ORIGIN ?? 'http://127.0.0.1:5199';
const out = path.resolve(process.env.GROUND_EVIDENCE_DIR ?? '/tmp/how-ground-surfaces');
const baseline = process.env.GROUND_REVIEW_BASELINE === '1';
const selection = process.env.GROUND_REVIEW_FLOW ?? 'all';
const skipDesktopRoad = process.env.GROUND_REVIEW_SKIP_DESKTOP_ROAD === '1';
const creekTime = 30;
const canvasSelector = 'canvas[aria-label="森林之家可玩山谷"]';
assert.ok(out !== root && !out.startsWith(root + path.sep), 'Keep review evidence outside the source tree');
assert.ok(['all', 'desktop', 'mobile', 'smoke', 'valley', 'remainder'].includes(selection), 'Unknown GROUND_REVIEW_FLOW');
const digest = value => createHash('sha256').update(value).digest('hex');
async function sourceManifest() {
  const paths = [...new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'src'], {cwd: root, encoding: 'utf8'}).split('\0').filter(Boolean))].sort();
  const files = await Promise.all(paths.map(async file => {
    try {const bytes = await fs.readFile(path.join(root, file)); return {file, bytes: bytes.length, sha256: digest(bytes)};}
    catch (error) {if (error.code === 'ENOENT') return {file, missing: true}; throw error;}
  }));
  return {sha256: digest(JSON.stringify(files)), files,
    status: execFileSync('git', ['status', '--porcelain', '--untracked-files=all', '--', 'src'], {cwd: root, encoding: 'utf8'}).trim()};
}
// Shared authored scene-inspector bookmarks in both revisions. Human-scale
// views keep the same offset above their recorded ground anchor. Replacing
// the dev inspector's bookmark does not move the player or edit world state.
const bookmarks = {
  'road-grass-human': { target: [-36.2, 1.1, 39], heightAnchor: [-35, 39], yaw: .55, elevation: .28, distance: 18, zoom: .9, mobileZoom: .70, actor: true,
    review: 'A real person, compacted road, loose shoulder and clustered grass must be visible together; color alone cannot separate the materials.' },
  'understory-semantic': { target: [-61, 1, 39], heightAnchor: [-61, 39], yaw: -.7, elevation: .32, distance: 16, zoom: .9, mobileZoom: .72,
    review: 'Roots, litter, exposed soil and grouped plants must read as different surfaces and volumes.' },
  'creek-bed-human': { target: [7, 1.1, 48], mobileTarget: [8, 1.1, 49.5], eye: [-10, 5.5, 61], heightAnchor: [3, 48], zoom: .85, mobileZoom: .58, actor: true,
    review: 'A real person, exposed gravel, embedded stones, water edge and bank toe must be legible; a blue ribbon and textured wall do not establish a creek bed.' },
  'gorge-cross': { target: [36.466667, 10, 22], eye: [86, 50, 77], zoom: .86, mobileZoom: .62,
    review: 'Both shoulders, the bank toes and the bed must be visible; inspect ledges, broken profiles and soil pockets rather than wall noise.' },
  'gorge-along': { target: [49.1, 11, 10], eye: [-8, 50, 90], zoom: .82, mobileZoom: .60,
    review: 'The oblique longitudinal view must show bank volume, changing channel width and real block silhouettes across multiple sections.' },
};
bookmarks['road-grass-diagnostic'] = {...bookmarks['road-grass-human'], actor: false,
  review: 'Revisit the same road camera after the real walk. The character remains at the creek. Normal and identity share the same held time and camera and must distinguish road, shoulder and grass structurally.'};
const report = {
  result: 'running', visualAcceptance: 'pending-human-review', startedAt: new Date().toISOString(), baseline, root, origin,
  originRun: path.basename(out), selection, skipDesktopRoad,
  sourceRevision: process.env.SOURCE_REVISION ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  trackedSourceDiffSha256: digest(execFileSync('git', ['diff', '--', 'src'], { cwd: root })),
  inputs: { seed: 104729, time: 0, hour: 14, weather: 'sunny', dpr: 1, creek: {time: creekTime, landmark: [3, 48]}, forest: { map: 'upper', seed: 734921, time: 5 }, bookmarks },
  limits: [
    'The normal returning-player save path loads a deterministic starter world, initially paused.',
    'Camp frames use the actual game scene, its existing inspector and the capture-hold owner. No isolated material demo substitutes for the game.',
    'The comparison uses shared world-space bookmarks. Human-scale views anchor height to the actual ground; terrain collision may also lift a camera. The authored and actual cameras are recorded in every frame.',
    'Chromium software rendering and a mobile viewport establish functional and visual evidence, not physical GPU frame rate.',
    'Visible, enabled native menu buttons run their actual click handlers. This checks menu and navigation logic, not touch gestures or a physical phone.',
    'Reported wall time includes synchronous rendering, GPU readback and PNG encoding. It is not GPU time and does not isolate shader compilation.',
    'Nonblack pixels, distinct debug images and roughness variance validate instrumentation only. They do not establish material or landform semantics.',
    'The previous surface-only visual acceptance was withdrawn; semantic views require a new human review.',
  ],
  frames: [], holds: [], flows: [], errors: [], failedRequests: [], warnings: [],
};
let server, browser, context, page, phase = 'startup', serverLog = '';
let currentBookmark;
let rejectStartup;
let rejectRenderer;
const rendererFailure = new Promise((_, reject) => { rejectRenderer = reject; });
// Console events may arrive before the first awaited flow. Attach a handler now
// and race each real game flow below so shader failures stop every review stage.
rendererFailure.catch(() => {});
async function bounded(promise, milliseconds, label) {
  let timer;
  try {return await Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error(label + ' exceeded ' + milliseconds + ' ms')), milliseconds);
  })]);} finally {clearTimeout(timer);}
}
const state = () => page.evaluate(() => JSON.parse(document.querySelector('#runtime-stats').textContent).current);
async function checkpoint() {
  report.phase = phase;
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  const escape = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  await fs.writeFile(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Ground surface review</title>
<style>body{font:16px system-ui;background:#18201c;color:#e8e4d9;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px}figure{margin:0;padding:12px;background:#28332c}img{width:100%;height:auto}a{color:#b6d5b3}figcaption{padding-top:8px}</style>
<h1>Ground surfaces · ${baseline ? 'baseline' : 'candidate'} · ${escape(report.result)}</h1><p>Visual acceptance: human review pending. Technical pass does not establish terrain or material semantics.</p><p>HEAD ${escape(report.sourceRevision)}${report.sourceManifest?.status ? ' with uncommitted source changes' : ''}; source manifest ${escape(report.sourceManifest?.sha256 ?? 'pending')}; seed 104729; 14:00 review lighting.</p>
<p><a href="report.json">Camera, shader, image and cost measurements</a></p><main>${report.frames.map(frame => `<figure><a href="${escape(frame.file)}"><img src="${escape(frame.file)}" alt="${escape(frame.name)}"></a><figcaption>${escape(frame.name)} · ${escape(frame.drawCalls ?? frame.stats?.drawCalls)} draws · ${escape(frame.triangles ?? frame.stats?.triangles)} triangles</figcaption></figure>`).join('')}</main>`);
  if (server) await fs.writeFile(path.join(out, 'vite.log'), serverLog);
}
async function stage(value) { phase = value; console.log('GROUND_PHASE', phase); await checkpoint(); }
async function clickButton(locator) {
  const label = await locator.evaluate(button => {
    if (!(button instanceof HTMLButtonElement)) throw Error('Expected an actual UI button');
    const rect = button.getBoundingClientRect(), style = getComputedStyle(button);
    if (!rect.width || !rect.height || style.visibility === 'hidden' || style.display === 'none') throw Error('UI button is not visible');
    if (button.matches(':disabled') || button.getAttribute('aria-disabled') === 'true') throw Error('UI button is disabled');
    const label = button.getAttribute('aria-label') || button.textContent.trim();
    button.click(); return label;
  });
  console.log('GROUND_UI_ACTION', label);
}
async function chooseRoute(name) {
  await clickButton(page.getByRole('button', {name: '路线', exact: true}));
  const dialog = page.getByRole('dialog', {name: '路线', exact: true});
  await clickButton(dialog.getByRole('button', {name: '风景', exact: true}));
  await page.waitForFunction(() => document.querySelector('[role="dialog"][aria-label="路线"] button[aria-label="风景"]')?.getAttribute('aria-pressed') === 'true', undefined, {polling: 50, timeout: 90000});
  // The real item browser shows four entries per page on a phone. Creek is
  // on its second page; page through the visible UI rather than hidden data.
  for (let attempt = 0; !await dialog.getByRole('button', {name, exact: true}).count(); attempt++) {
    if (attempt >= 8) throw Error('Requested route was not found in the actual paged UI: ' + name);
    const previous = await dialog.locator('.wood-pager span').textContent();
    await clickButton(dialog.getByRole('button', {name: '下一页', exact: true}));
    await page.waitForFunction(previous => document.querySelector('[role="dialog"][aria-label="路线"] .wood-pager span')?.textContent !== previous,
      previous, {polling: 50, timeout: 90000});
  }
  await clickButton(dialog.getByRole('button', {name, exact: true}));
  await page.waitForFunction(name => {
    const buttons = [...document.querySelectorAll('[role="dialog"][aria-label="路线"] button')];
    return ['风景', name].every(label => buttons.some(button => button.getAttribute('aria-label') === label && button.getAttribute('aria-pressed') === 'true'));
  }, name, {polling: 50, timeout: 90000});
  return dialog;
}
async function measureActor() {
  // Read the admitted model and its real scale. Image pixels are irrelevant to geometry bounds.
  globalThis.self = globalThis;
  globalThis.ProgressEvent ??= class { constructor(type, fields) { this.type = type; Object.assign(this, fields); } };
  globalThis.createImageBitmap = async () => ({width: 256, height: 256, close() {}});
  const assets = [];
  const load = async file => {const bytes = await fs.readFile(path.join(root, file)); assets.push({file, bytes: bytes.length, sha256: digest(bytes)}); return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');};
  const player = await load('public/assets/characters/player.glb'), motions = await load('public/assets/characters/motions.glb');
  const { CHARACTER } = await import(new URL('src/content/characters.ts', 'file://' + root + '/'));
  player.scene.scale.setScalar(CHARACTER.worldScale);
  const mixer = new THREE.AnimationMixer(player.scene); mixer.clipAction(motions.animations.find(clip => clip.name === 'Idle_A')).play(); mixer.setTime(.01);
  player.scene.updateMatrixWorld(true); player.scene.traverse(object => {if (object.isSkinnedMesh) object.skeleton.update();});
  const bounds = new THREE.Box3().setFromObject(player.scene, true);
  return {asset: 'public/assets/characters/player.glb', assets, pose: 'Idle_A at .01 seconds', worldScale: CHARACTER.worldScale,
    bounds: {min: bounds.min.toArray(), max: bounds.max.toArray()}, heightWorldUnits: bounds.max.y - bounds.min.y,
    limitation: 'The body is a world-unit reference, not an assumed 1.8-metre person. Final visibility still needs image review.'};
}
function actorProjection(s, width, height) {
  const view = s.sceneSpace.outdoorCamera, camera = new THREE.PerspectiveCamera(view.fov, view.aspect, .1, 2000);
  camera.position.fromArray(view.position); camera.lookAt(...view.target); camera.updateMatrixWorld(true);
  const project = y => {const p = new THREE.Vector3(s.player.x, y, s.player.z).project(camera); return {x: (p.x + 1) * width / 2, y: (1 - p.y) * height / 2, inFrustum: Math.abs(p.x) < .95 && Math.abs(p.y) < .95 && p.z > -1 && p.z < 1};};
  const feet = project(s.player.y), head = project(s.player.y + report.actorReference.heightWorldUnits);
  return {feet, head, pixelHeight: Math.abs(feet.y - head.y), model: s.characters?.model, worldHeight: report.actorReference.heightWorldUnits};
}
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
  page.setDefaultTimeout(90000); page.setDefaultNavigationTimeout(60000);
  page.on('pageerror', error => {report.errors.push({ phase, source: 'pageerror', message: String(error) }); console.error('GROUND_PAGE_ERROR', phase, String(error)); rejectStartup?.(error); rejectRenderer(error);});
  page.on('console', entry => {
    if (entry.type() === 'error' || /shader error|GL_INVALID/i.test(entry.text())) {report.errors.push({ phase, message: entry.text() }); console.error('GROUND_RENDER_ERROR', phase, entry.text().slice(0, 4000)); const error = new Error(entry.text()); rejectStartup?.(error); rejectRenderer(error);}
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
    const { canStand, findPath } = await import('/src/domain/navigation.ts');
    const { makeTrees, makeColliders } = await import('/src/world/layout.ts');
    const { START } = await import('/src/content/world.ts');
    const state = createStarterState(), store = createBrowserWorldSaveStore();
    const stand = {x: -35, z: 39}, colliders = makeColliders(makeTrees());
    if (!canStand(stand, colliders)) throw Error('The road review stand is not legal');
    const route = findPath(START, stand, colliders);
    if (!route.length) throw Error('The road review stand is not reachable from the real starter position');
    state.player = {...stand, facing: .4, moving: false};
    state.weather = { ...createWeather(state.time), kind: 'sunny', auto: false };
    const raw = await serializeWorldSave(state, createSaveContext(), { sequence: 1, savedAt: 0 });
    if (!await store.compareAndSwap(await store.read(), { primary: raw, backup: raw })) throw Error('Starter fixture was not saved');
    return { seed: state.seed, time: state.time, player: state.player, legalStand: true, routeNodesFromStart: route.length };
  });
  assert.equal(fixture.seed, 104729); assert.equal(fixture.time, 0);
  console.log('GROUND_FIXTURE_SAVED', JSON.stringify(fixture));
  await page.goto(origin + '/?inspect=1&hour=14', { waitUntil: 'domcontentloaded' });
  console.log('GROUND_GAME_DOCUMENT_READY');
  let observing = false;
  const startupObserver = setInterval(async () => {
    if (observing) return; observing = true;
    try {
      report.startupObservation = await page.evaluate(() => ({body: document.body.innerText.slice(-2200),
        ready: !!window.__HOW_CAPTURE_HOLD__, stats: !!document.querySelector('#runtime-stats'), canvases: [...document.querySelectorAll('canvas')].map(c => ({width: c.width, height: c.height}))}));
      console.log('GROUND_STARTUP_OBSERVATION', JSON.stringify(report.startupObservation));
      await page.screenshot({path: path.join(out, 'startup-current.png'), timeout: 10000}); await checkpoint();
    } catch (error) {console.log('GROUND_STARTUP_OBSERVER_PENDING', String(error).slice(0, 180));}
    finally {observing = false;}
  }, 20000);
  try {
    const rendererFailure = new Promise((_, reject) => {rejectStartup = reject; if (report.errors.length) reject(Error(report.errors[0].message));});
    await Promise.race([rendererFailure, page.waitForFunction(() => !!window.__HOW_CAPTURE_HOLD__ && !!window.__HOW_RENDER_REVIEW__ &&
      !!document.querySelector('#runtime-stats') && !document.querySelector('#game-entry'), undefined, { timeout: 240000, polling: 200 })]);
    console.log('GROUND_GAME_RENDERER_READY');
  } finally {rejectStartup = undefined; clearInterval(startupObserver);}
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
  const camera = await page.evaluate(async ({spec, yawOffset, mobile}) => {
    const { VIEWS } = await import('/src/content/scene-props.ts');
    const { heightAt } = await import('/src/world/surface.ts');
    const target = [...(mobile && spec.mobileTarget ? spec.mobileTarget : spec.target)], eye = spec.eye && [...spec.eye];
    if (spec.heightAnchor) {
      const height = heightAt(...spec.heightAnchor); target[1] += height;
      if (eye) eye[1] += height;
    }
    const dx = eye ? eye[0] - target[0] : 0, dy = eye ? eye[1] - target[1] : 0, dz = eye ? eye[2] - target[2] : 0;
    const distance = eye ? Math.hypot(dx, dy, dz) : spec.distance;
    const camera = {target, yaw: (eye ? Math.atan2(dx, dz) : spec.yaw) + yawOffset,
      elevation: eye ? Math.asin(dy / distance) : spec.elevation, distance, zoom: mobile ? spec.mobileZoom ?? spec.zoom : spec.zoom};
    Object.assign(VIEWS.understory, camera);
    const select = document.querySelector('select[aria-label="场景观察位置"]');
    if (!select) throw Error('The real scene inspector is unavailable');
    select.value = 'understory'; select.dispatchEvent(new Event('change', { bubbles: true }));
    return camera;
  }, { spec: bookmarks[name], yawOffset, mobile: page.viewportSize().width < 600 });
  currentBookmark = {name, camera, actor: !!bookmarks[name].actor, review: bookmarks[name].review};
  await settled();
  assert.equal((await state()).sceneSpace.outdoorCamera.owner, 'scene', 'Actual scene inspector owns the camera');
}
async function capture(name, modes) {
  await stage(name);
  const hold = await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.begin());
  try {
    const result = await bounded(page.evaluate(({ modes, selector }) => {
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
    }, { modes, selector: canvasSelector }), 300000, name + ' synchronous render/readback');
    // Save the pixels immediately, including a frame whose telemetry may fail.
    const file = name + '.png', pngBytes = Buffer.from(result.png.split(',')[1], 'base64'); await fs.writeFile(path.join(out, file), pngBytes);
    console.log('GROUND_FRAME_IMAGE', path.join(out, file));
    // The canvas must be read in the rendering task, but React publishes the
    // diagnostics DOM asynchronously. Keep the capture hold while that exact
    // frame's telemetry commits; never confuse it with the preceding frame.
    await page.waitForFunction(expected => {
      const s = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current;
      return s?.sceneSpace?.outsideFrames > expected.previousFrame &&
        (!expected.ground || s.groundSurfaces?.mode === expected.ground);
    }, { previousFrame: result.previousFrame, ground: modes.ground }, { timeout: 10000, polling: 50 });
    result.stats = await state();
    const s = result.stats;
    const frame = { name, file, originRun: report.originRun, modes, technicalChecksPassed: false, view: currentBookmark, width: result.width, height: result.height, renderer: result.renderer,
      image: result.image, imageSha256: digest(pngBytes), drawAndReadbackWallMs: result.drawAndReadbackWallMs, worldSha256: digest(hold.before.world),
      camera: s.sceneSpace.outdoorCamera, player: s.player, character: s.characters, seed: s.seed, gameTime: s.gameTime, appearance: s.appearance,
      drawCalls: s.drawCalls, triangles: s.triangles, geometries: s.gpu.geometries, textures: s.gpu.textures,
      terrain: s.terrain, ground: s.ground, surface: s.surface, groundSurfaces: s.groundSurfaces,
      understory: s.understory, shadows: s.shadows, occlusion: s.occlusion, atmosphere: s.atmosphere, optics: s.optics };
    report.frames.push(frame);
    if (currentBookmark?.actor) {
      frame.actorReference = actorProjection(s, result.width, result.height);
      assert.ok(frame.actorReference.head.inFrustum && frame.actorReference.feet.inFrustum, 'The real character must fit within the semantic view');
      assert.ok(frame.actorReference.pixelHeight >= 45, 'The real character must be large enough to act as a scale reference');
    }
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
    frame.technicalChecksPassed = true;
    return result;
  } finally {
    const released = await bounded(page.evaluate(token => window.__HOW_CAPTURE_HOLD__.end(token), hold.token), 10000, name + ' capture release');
    assert.equal(released.released, true); assert.equal(released.held.world, hold.before.world);
    assert.equal(released.held.accumulator, hold.before.accumulator); assert.deepEqual(released.held.input, hold.before.input);
    report.holds.push({ name, worldSha256: digest(hold.before.world), unchanged: true });
    await checkpoint();
  }
}
async function navigateToCreek() {
  await stage('actual-road-to-creek-navigation');
  // Both viewport flows end their road inspection in final mode. The real
  // inspector exit owns the next presentation; do not add a redundant draw.
  const before = await state();
  if (before.sceneSpace.outdoorCamera.owner === 'scene') await page.locator('button').filter({hasText: /^结束场景检视$/}).dispatchEvent('click');
  await page.locator('details.diagnostics').evaluate(element => {element.style.display = 'none';});
  await clickButton(page.getByRole('button', {name: '回到山谷', exact: true}));
  const route = await chooseRoute('溪谷河岸');
  await clickButton(route.getByRole('button', {name: '前往', exact: true}));
  await page.waitForFunction(() => !document.querySelector('[role="dialog"][aria-label="路线"]'), undefined, {polling: 50, timeout: 90000});
  const journey = await page.evaluate(reviewTime => {
    const snapshot = () => {const hold = window.__HOW_CAPTURE_HOLD__.begin(); try {return JSON.parse(hold.before.world);} finally {window.__HOW_CAPTURE_HOLD__.end(hold.token);}};
    let world = snapshot(), steps = 0;
    while ((world.route.length || Math.hypot(world.player.x - 3, world.player.z - 48) > 1) && steps < 35) {
      window.__HOW_ADVANCE_SIMULATION__(2); steps++; world = snapshot();
    }
    if (world.route.length || Math.hypot(world.player.x - 3, world.player.z - 48) > 1) throw Error('Actual navigation did not reach the creek');
    const arrived = {time: world.time, player: world.player};
    if (world.time > reviewTime) throw Error('The route exceeded its fixed review-time budget');
    while (reviewTime - world.time > 1 / 120) {window.__HOW_ADVANCE_SIMULATION__(Math.min(5, reviewTime - world.time)); world = snapshot();}
    const pause = document.querySelector('button[aria-label="暂停"]');
    if (!pause) throw Error('Actual game pause control unavailable');
    pause.click();
    return {steps, arrived, frozen: {time: world.time, player: world.player}, paused: window.__HOW_CAPTURE_HOLD__.read().owners.manualPause};
  }, creekTime);
  assert.equal(journey.paused, true); assert.ok(Math.abs(journey.frozen.time - creekTime) < .02);
  report.flows.push({type: 'actual-road-to-creek-navigation', from: before.player, ...journey});
  await settled();
}
async function forest(name) {
  await stage(name + '-enter-forest');
  await page.locator('button').filter({ hasText: /^结束场景检视$/ }).dispatchEvent('click');
  await page.locator('details.diagnostics').evaluate(element => { element.style.display = 'none'; });
  await clickButton(page.getByRole('button', { name: '回到山谷', exact: true }));
  let route = await chooseRoute('林地小径');
  await clickButton(route.getByRole('button', {name: '走到小径', exact: true}));
  await page.waitForFunction(() => !document.querySelector('[role="dialog"][aria-label="路线"]'), undefined, {polling: 50, timeout: 90000});
  const journey = await page.evaluate(async () => {
    const {CAMP_FOREST_TRAIL} = await import('/src/content/forest-expedition.ts');
    const snapshot = () => {const h = window.__HOW_CAPTURE_HOLD__.begin(); try {return JSON.parse(h.before.world);} finally {window.__HOW_CAPTURE_HOLD__.end(h.token);}};
    let world = snapshot(), steps = 0;
    while ((world.route.length || Math.hypot(world.player.x - CAMP_FOREST_TRAIL.point.x, world.player.z - CAMP_FOREST_TRAIL.point.z) > 1) && steps < 45) {
      window.__HOW_ADVANCE_SIMULATION__(2); steps++; world = snapshot();
    }
    if (world.route.length || Math.hypot(world.player.x - CAMP_FOREST_TRAIL.point.x, world.player.z - CAMP_FOREST_TRAIL.point.z) > 1) throw Error('Actual navigation did not reach the forest entry');
    return {steps, time: world.time, player: world.player};
  });
  report.flows.push({type: 'actual-creek-to-forest-entry-navigation', ...journey});
  route = await chooseRoute('林地小径');
  await clickButton(route.getByRole('button', { name: '进入林地', exact: true }));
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
    return { png: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height,
      stats: api.snapshot().scene, snapshot: api.snapshot(), seed: api.layout().definition.seed };
  });
  const file = name + '-forest-near.png', bytes = Buffer.from(result.png.split(',')[1], 'base64');
  await fs.writeFile(path.join(out, file), bytes);
  console.log('GROUND_FRAME_IMAGE', path.join(out, file));
  assert.ok(result.stats.drawCalls > 0 && result.stats.triangles > 0);
  assert.equal(result.stats.shaderErrors, 0);
  assert.equal(result.snapshot.activeMapId, report.inputs.forest.map);
  assert.equal(result.seed, report.inputs.forest.seed);
  report.frames.push({ name: name + '-forest-near', file, originRun: report.originRun, forest: true, technicalChecksPassed: true,
    width: result.width, height: result.height, imageSha256: digest(bytes), stats: result.stats,
    map: result.snapshot.activeMapId, seed: result.seed, time: result.snapshot.time, player: result.snapshot.player });
  await checkpoint();
}
async function run(name, viewport) {
  await stage(name + '-startup'); await fixedStarter(viewport);
  const finalView = async view => {
    await bookmark(view);
    await capture(`${name}-${view}-final`, { atmosphere: 'final', optics: 'final', ...(baseline ? {} : { ground: 'final' }) });
  };
  // Resolve the high-risk visual questions first; diagnostics must not delay
  // seeing the human-scale bed and the long, oblique valley silhouette.
  if (selection === 'valley') report.flows.push({type: 'focused-valley-review', entry: 'legal road save followed by actual route UI'});
  else if (name === 'desktop' && skipDesktopRoad) report.flows.push({type: 'retained-road-frame-in-prior-report', sourceManifestSha256: report.sourceManifest.sha256});
  else await finalView('road-grass-human');
  await navigateToCreek();
  if (selection !== 'remainder' || name !== 'desktop') await finalView('creek-bed-human');
  else report.flows.push({type: 'desktop-valley-frames-retained-in-separate-run', sourceManifestSha256: report.sourceManifest.sha256});
  if (name === 'desktop') {
    if (selection !== 'remainder') await finalView('gorge-along');
    if (!['smoke', 'valley'].includes(selection)) {
      await finalView('gorge-cross');
      await finalView('understory-semantic');
      if (!baseline) {
        await bookmark('road-grass-diagnostic');
        for (const ground of ['normal', 'identity'])
          await capture(`${name}-road-grass-diagnostic-${ground}`, {ground, atmosphere: 'off', optics: 'off'});
      }
    }
  }
  if (name === 'mobile') await forest(name);
  await context.close(); context = null;
}
await fs.mkdir(out, { recursive: true });
try {
  report.sourceManifest = await sourceManifest();
  report.actorReference = await measureActor();
  await startServer();
  browser = await chromium.launch({ headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  if (['all', 'desktop', 'smoke', 'valley', 'remainder'].includes(selection)) await Promise.race([rendererFailure,
    run('desktop', ['smoke', 'valley'].includes(selection) ? {width: 880, height: 608} : {width: 1100, height: 760})]);
  if (['all', 'mobile', 'remainder'].includes(selection)) await Promise.race([rendererFailure, run('mobile', { width: 390, height: 844 })]);
  const after = await sourceManifest(); report.sourceStableDuringRun = after.sha256 === report.sourceManifest.sha256;
  assert.ok(report.sourceStableDuringRun, 'Source files changed while the browser review was running');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []);
  report.result = 'technical-checks-passed'; console.log('GROUND_SEMANTICS_TECHNICAL_PASS', out, 'visual review remains pending');
} catch (error) {
  report.result = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  try { report.failureState = await bounded(state(), 2000, 'Failure-state snapshot'); } catch { /* record available evidence */ }
  console.error(error);
} finally {
  if (report.sourceManifest && report.sourceStableDuringRun === undefined) {
    try {
      const after = await sourceManifest(); report.sourceManifestAfterSha256 = after.sha256;
      report.sourceStableDuringRun = after.sha256 === report.sourceManifest.sha256;
    } catch (error) {report.sourceCheckFailure = String(error);}
  }
  await checkpoint();
  if (context) await context.close().catch(() => {});
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
