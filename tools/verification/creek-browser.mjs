// Actual camp renderer: connected river, banks, embedded stones and sampled water.
// BROWSER_PATH=/usr/bin/chromium EVIDENCE_DIR=/tmp/how-creek node tools/verification/creek-browser.mjs
import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = path.resolve(process.env.EVIDENCE_DIR ?? '/tmp/how-creek-review');
const origin = process.env.HOW_REVIEW_ORIGIN ?? 'http://127.0.0.1:5203';
const selection = process.env.REVIEW_FLOW ?? 'all';
const canvasSelector = 'canvas[aria-label="森林之家可玩山谷"]';
const digest = value => createHash('sha256').update(value).digest('hex');
const creekTime = 30;
// Reuse the existing DEV scene inspector. These review-only bookmarks neither
// move the player nor add controls or cameras to the shipped product.
const bookmarks = {
  creekShore: {target:[7, 1.1, 48], mobileTarget:[8, 1.1, 49.5], eye:[-10, 5.5, 61],
    heightAnchor:[3, 48], zoom:.85, mobileZoom:.58, actor:true,
    review:'The real player, exposed gravel bar, embedded stones, water edge and bank toe must be visible together.'},
  creekCoverage: {target:[8, 1.35, 51.5], eye:[-6, 24, 68], zoom:.88, mobileZoom:.58, actor:false,
    review:'Inspect the connected channel and the complete dry-bar perimeter for holes, disconnected water, overlaps and triangular seams.'},
};
assert.ok(out !== path.resolve(root) && !out.startsWith(path.resolve(root) + path.sep), 'Keep images outside the repository');
assert.ok(['all', 'desktop', 'mobile'].includes(selection), 'REVIEW_FLOW must be all, desktop or mobile');
const report = {
  status:'running', visualAcceptance:'pending-human-review', startedAt:new Date().toISOString(), origin,
  sourceRevision:process.env.SOURCE_REVISION ?? execFileSync('git', ['rev-parse', 'HEAD'], {cwd:root, encoding:'utf8'}).trim(),
  inputs:{seed:104729, hour:14, weather:'sunny', dpr:1, seconds:0, creekTime,
    starterPlayer:{x:-35, z:39}, destination:{x:3, z:48},
    cameras:['creekShore', 'creekNear', 'creekBank', 'creekCoverage', 'creek'], bookmarks,
    temporal:{viewport:'desktop', frames:8, sampledFps:5},
    entryViewport:{width:160, height:120}, viewports:[{width:1100, height:760}, {width:390, height:844}]},
  limits:[
    'A reachable road fixture is serialized through the normal save store and loaded by the actual game, initially paused. The real route menu and the existing bounded simulation-step inspector move the player to the creek before a fixed-time pause.',
    'The entry warms at 160x120; navigation and every retained frame use the full declared viewport. The bounded route step tests actual navigation, not real-time walking or physical touch gestures.',
    'The player reference is measured from the loaded public character asset and its real world scale. Runtime model identity is checked before applying that reference; world units are not assumed to be metres.',
    'Every PNG is read from the live game canvas synchronously after the existing zero-dt render, with world state, input and fixed-step remainder held.',
    'Draw/readback wall time includes synchronous rendering and PNG encoding; it is not GPU frame time.',
    'The desktop temporal series explicitly samples river presentation at 5 fps for 1.4 seconds. It checks sampled water and particle states, not real-time frame rate or high-frequency shimmer.',
    'Geometry metadata, nonblack pixels and projected actor bounds cannot approve shoreline quality or prove absence of occlusion. The human-scale and coverage PNGs require visual inspection.',
    'Headless Chromium/SwiftShader and a phone viewport do not measure physical phone GPU performance. PNGs still require visual inspection.',
  ],
  flows:[], frames:[], holds:[], errors:[], warnings:[], failedRequests:[], optionalAssets:[],
};
let server, serverLog = '', serverFailure, browser, context, page, flow, phase = 'startup';
let pageFailure, rejectPageFailure;
const state = () => page.evaluate(() => JSON.parse(document.querySelector('#runtime-stats').textContent).current);
const optionalCharacter = url => /^\/__local-character\/(?:j01|villager-j01|villager-j01-02|villager-j02|villager-j02-02)\.glb$/.test(new URL(url, origin).pathname);
const wait = (predicate, argument, timeout = 120000) => page.waitForFunction(predicate, argument, {timeout, polling:100});
async function bounded(promise, milliseconds, label) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(label + ' exceeded ' + milliseconds + ' ms')), milliseconds);
    })]);
  } finally {clearTimeout(timer);}
}

async function checkpoint() {
  report.phase = phase;
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const images = report.frames.map(frame => '<figure><a href="' + escape(frame.file) + '"><img src="' + escape(frame.file) +
    '" alt="' + escape(frame.name) + '"></a><figcaption>' + escape(frame.name) + ' · ' + frame.drawCalls +
    ' draws · ' + frame.triangles + ' triangles</figcaption></figure>').join('');
  const videos = report.flows.filter(item => item.temporal?.video?.file).map(item =>
    '<p>' + escape(item.name) + ' sampled water: ' + item.temporal.sampledFps + ' fps</p><video controls loop src="' +
    escape(item.temporal.video.file) + '"></video>').join('');
  await fs.writeFile(path.join(out, 'index.html'), '<!doctype html><meta charset="utf-8"><title>River and bank review</title>' +
    '<style>body{font:16px system-ui;background:#18201c;color:#e8e4d9;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px}figure{margin:0;padding:12px;background:#28332c}img,video{width:100%;height:auto}a{color:#b6d5b3}figcaption{padding-top:8px}</style>' +
    '<h1>River, bank and stone review</h1><p>' + escape(report.status) + ' · visual acceptance: pending human review</p>' +
    '<p>Source ' + escape(report.sourceRevision) + '; manifest ' + escape(report.sourceManifest?.sha256 ?? 'pending') +
    '; seed 104729; 14:00. Measured player height: ' + escape(report.actorReference?.heightWorldUnits ?? 'pending') +
    ' world units.</p><p><a href="report.json">Inputs, route, measurements and runtime diagnostics</a></p>' + videos + '<main>' + images + '</main>');
  if (server) await fs.writeFile(path.join(out, 'vite.log'), serverLog);
}

async function sourceManifest() {
  const files = [...new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--',
    'src', 'tools/verification/creek-browser.mjs'], {cwd:root, encoding:'utf8'}).split('\0').filter(Boolean))].sort();
  const entries = await Promise.all(files.map(async file => {
    const bytes = await fs.readFile(path.join(root, file)); return {file, bytes:bytes.length, sha256:digest(bytes)};
  }));
  return {sha256:digest(JSON.stringify(entries)), files:entries,
    status:execFileSync('git', ['status', '--short', '--', 'src', 'tools/verification/creek-browser.mjs'], {cwd:root, encoding:'utf8'}).trim()};
}

async function measureActor() {
  // Same admitted asset, Idle_A pose and scale used by the main-game actor.
  globalThis.self = globalThis;
  globalThis.ProgressEvent ??= class {constructor(type, fields) {this.type = type; Object.assign(this, fields);}};
  globalThis.createImageBitmap = async () => ({width:256, height:256, close() {}});
  const assets = [];
  const load = async file => {
    const bytes = await fs.readFile(path.join(root, file)); assets.push({file, bytes:bytes.length, sha256:digest(bytes)});
    return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  };
  const player = await load('public/assets/characters/player.glb'), motions = await load('public/assets/characters/motions.glb');
  const {CHARACTER} = await import(new URL('../../src/content/characters.ts', import.meta.url));
  const idle = motions.animations.find(clip => clip.name === 'Idle_A');
  assert.ok(idle, 'The measured player must have the actual Idle_A animation');
  player.scene.scale.setScalar(CHARACTER.worldScale);
  const mixer = new THREE.AnimationMixer(player.scene); mixer.clipAction(idle).play(); mixer.setTime(.01);
  player.scene.updateMatrixWorld(true); player.scene.traverse(object => {if (object.isSkinnedMesh) object.skeleton.update();});
  const bounds = new THREE.Box3().setFromObject(player.scene, true), height = bounds.max.y - bounds.min.y;
  assert.ok(Number.isFinite(height) && height > 0, 'Measure a finite positive character height');
  return {assetId:'ranger', asset:'public/assets/characters/player.glb', runtimeModel:'KayKit R3', assets,
    pose:'Idle_A at .01 seconds', worldScale:CHARACTER.worldScale, bounds:{min:bounds.min.toArray(), max:bounds.max.toArray()},
    heightWorldUnits:height, limitation:'Geometry scale reference; final visibility and any small live idle-pose difference still need image review.'};
}

function actorProjection(s, width, height) {
  const view = s.sceneSpace.outdoorCamera, camera = new THREE.PerspectiveCamera(view.fov, view.aspect, .1, 2000);
  camera.position.fromArray(view.position); camera.lookAt(...view.target); camera.updateMatrixWorld(true);
  const project = y => {
    const p = new THREE.Vector3(s.player.x, y, s.player.z).project(camera);
    return {x:(p.x + 1) * width / 2, y:(1 - p.y) * height / 2,
      inFrustum:Math.abs(p.x) < .95 && Math.abs(p.y) < .95 && p.z > -1 && p.z < 1};
  };
  const feet = project(s.player.y + report.actorReference.bounds.min[1]);
  const head = project(s.player.y + report.actorReference.bounds.max[1]);
  return {feet, head, pixelHeight:Math.abs(feet.y - head.y), model:s.characters.model,
    worldHeight:report.actorReference.heightWorldUnits, measurementPose:report.actorReference.pose, actualMode:s.characters.mode};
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
  assert.ok(Math.abs(s.gameTime - flow.reviewTime) < .02, name + ': fixed world time');
  if (flow.frozenWorldSha256) assert.equal(digest(JSON.stringify(s.worldState)), flow.frozenWorldSha256, name + ': frozen world state');
  assert.equal(s.characters.model, report.actorReference.runtimeModel, name + ': actual player matches the measured asset');
  assert.equal(s.characters.localPlayer, null, name + ': no unmeasured character replacement');
  assert.equal(s.shaderErrors, 0, name + ': shaders compile');
  assert.equal(s.contextLost, false, name + ': live WebGL context');
  assert.equal(s.sceneSpace.active, 'outdoor', name + ': actual outdoor scene');
  assert.ok(s.drawCalls > 0 && s.triangles > 0, name + ': actual geometry');
  assert.equal(s.river.renderTargets, 1, name + ': one shared reflection target');
  assert.equal(s.river.disposed, false, name + ': river is live');
  assert.equal(s.river.enabled, true, name + ': scene reflection remains enabled');
  assert.ok(s.rocks?.instances > 0, name + ': actual terrain-aware rock batches are present');
  assert.ok(s.rocks.maximumLowerHullClearance <= 1e-5, name + ': all sampled stone lower hulls meet terrain');
  assert.ok(s.rocks.maximumFootprintOverrun <= 1e-5, name + ': stones fit their authoritative obstacle');
  assert.ok(s.rocks.maxInsetExposure <= .22001, name + ': traversable inset stones remain shallow');
  if (flow.currentView)
    assert.ok(s.river.reflectionPasses > 0, name + ': reflection rendered in the water view');
  const transport = s.river.rapids.foamTransport;
  assert.ok(transport.paths > 0, name + ': wet stone streamlines exist');
  assert.equal(transport.packetCapacity, transport.paths * transport.packetsPerPath);
  assert.ok(transport.packetCapacity <= transport.maxPacketCapacity && transport.maxPacketCapacity <= 72,
    name + ': bounded foam packets');
  assert.ok(transport.activePackets >= 0 && transport.activePackets <= transport.packetCapacity);
  assert.equal(transport.drawCalls, 1); assert.equal(transport.extraRenderTargets, 0);
  assert.equal(transport.perFrameBufferUploads, 0, name + ': transport only updates the shared visual-time uniform');
}

async function fresh(viewport) {
  flow = {name:viewport.width < 600 ? 'mobile' : 'desktop', viewport, status:'running', reviewTime:0, checks:[], cameras:[]};
  report.flows.push(flow); phase = flow.name + ': fixture'; console.log('CREEK_PHASE', phase);
  context = await browser.newContext({viewport:report.inputs.entryViewport, deviceScaleFactor:1, hasTouch:viewport.width < 600, locale:'zh-CN'});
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
    const {canStand, findPath} = await import('/src/domain/navigation.ts');
    const {makeTrees, makeColliders} = await import('/src/world/layout.ts');
    const {START} = await import('/src/content/world.ts');
    const state = createStarterState(), store = createBrowserWorldSaveStore();
    const colliders = makeColliders(makeTrees()), route = findPath(START, inputs.starterPlayer, colliders);
    if (!canStand(inputs.starterPlayer, colliders) || !route.length) throw Error('The road fixture is not legally reachable from START');
    if (!canStand(inputs.destination, colliders)) throw Error('The creek destination is not a legal standing position');
    state.player = {...state.player, ...inputs.starterPlayer, facing:.4, moving:false};
    state.weather = {...createWeather(state.time), kind:inputs.weather, auto:false};
    const raw = await serializeWorldSave(state, createSaveContext(), {sequence:1, savedAt:0});
    if (!await store.compareAndSwap(await store.read(), {primary:raw, backup:raw})) throw Error('Cannot commit creek starter fixture');
    return {seed:state.seed, time:state.time, player:state.player, weather:state.weather, legalStand:true, routeNodesFromStart:route.length};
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
    return !!window.__HOW_CAPTURE_HOLD__ && !!window.__HOW_WATER_REVIEW__ && !!window.__HOW_ADVANCE_SIMULATION__ &&
      s?.frameWork?.pending === 0 && s.loop.mode === 'stopped';
  }, undefined, 180000);
  await page.setViewportSize(viewport);
  await wait(({width, height, selector}) => {
    const c = document.querySelector(selector), s = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    return c?.width === width && c?.height === height && s.frameWork.pending === 0 && s.loop.mode === 'stopped';
  }, {...viewport, selector:canvasSelector});
  const initial = await state(); checkScene(initial, phase);
  assert.equal(initial.appearance.hour, report.inputs.hour);
  assert.equal(initial.worldState.weather.kind, report.inputs.weather);
  assert.equal(initial.worldState.weather.auto, false);
  assert.equal((await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.read())).owners.manualPause, true);
  flow.initial = {worldSha256:digest(JSON.stringify(initial.worldState)), player:initial.player,
    model:initial.characters.model, river:initial.river, camera:initial.sceneSpace.outdoorCamera};
  await navigateToCreek();
  await checkpoint();
}

async function clickButton(locator) {
  const label = await locator.evaluate(button => {
    if (!(button instanceof HTMLButtonElement)) throw Error('Expected an actual menu button');
    const rect = button.getBoundingClientRect(), style = getComputedStyle(button);
    if (!rect.width || !rect.height || style.visibility === 'hidden' || style.display === 'none')
      throw Error('The menu button is not visible');
    if (button.matches(':disabled') || button.getAttribute('aria-disabled') === 'true') throw Error('The menu button is disabled');
    const label = button.getAttribute('aria-label') || button.textContent.trim(); button.click(); return label;
  });
  console.log('CREEK_UI_ACTION', label);
}

async function navigateToCreek() {
  phase = flow.name + ': actual route to creek'; console.log('CREEK_PHASE', phase); await checkpoint();
  await page.locator('details.diagnostics').evaluate(element => {element.style.display = 'none';});
  await clickButton(page.getByRole('button', {name:'回到山谷', exact:true}));
  await clickButton(page.getByRole('button', {name:'路线', exact:true}));
  const dialog = page.getByRole('dialog', {name:'路线', exact:true});
  await clickButton(dialog.getByRole('button', {name:'风景', exact:true}));
  await wait(() => document.querySelector('[role="dialog"][aria-label="路线"] button[aria-label="风景"]')?.getAttribute('aria-pressed') === 'true');
  for (let attempt = 0; !await dialog.getByRole('button', {name:'溪谷河岸', exact:true}).count(); attempt++) {
    if (attempt >= 8) throw Error('Creek destination was not found through the real route menu');
    const previous = await dialog.locator('.wood-pager span').textContent();
    await clickButton(dialog.getByRole('button', {name:'下一页', exact:true}));
    await wait(previous => document.querySelector('[role="dialog"][aria-label="路线"] .wood-pager span')?.textContent !== previous, previous);
  }
  await clickButton(dialog.getByRole('button', {name:'溪谷河岸', exact:true}));
  await wait(() => document.querySelector('[role="dialog"][aria-label="路线"] button[aria-label="溪谷河岸"]')?.getAttribute('aria-pressed') === 'true');
  await clickButton(dialog.getByRole('button', {name:'前往', exact:true}));
  await wait(() => !document.querySelector('[role="dialog"][aria-label="路线"]'));
  flow.navigation = await bounded(page.evaluate(({destination, reviewTime}) => {
    const snapshot = () => {
      const hold = window.__HOW_CAPTURE_HOLD__.begin();
      try {return JSON.parse(hold.before.world);} finally {window.__HOW_CAPTURE_HOLD__.end(hold.token);}
    };
    let world = snapshot(), steps = 0;
    const from = {...world.player}, queuedNodes = world.route.length, samples = [];
    if (!queuedNodes) throw Error('The route UI did not create an actual creek route');
    while ((world.route.length || Math.hypot(world.player.x - destination.x, world.player.z - destination.z) > 1) && steps < 35) {
      window.__HOW_ADVANCE_SIMULATION__(2); steps++; world = snapshot();
      samples.push({time:world.time, player:{...world.player}, remainingNodes:world.route.length});
    }
    if (world.route.length || Math.hypot(world.player.x - destination.x, world.player.z - destination.z) > 1)
      throw Error('Actual navigation did not reach the creek: ' + JSON.stringify({player:world.player, route:world.route, time:world.time}));
    const arrived = {time:world.time, player:{...world.player}};
    if (world.time > reviewTime) throw Error('The creek route exceeded its fixed review-time budget');
    while (reviewTime - world.time > 1 / 120) {
      window.__HOW_ADVANCE_SIMULATION__(Math.min(5, reviewTime - world.time)); world = snapshot();
    }
    const pause = document.querySelector('button[aria-label="暂停"]');
    if (!(pause instanceof HTMLButtonElement)) throw Error('Actual game pause control is unavailable');
    pause.click();
    return {source:'Actual route menu and existing bounded simulation-step inspector', from, queuedNodes, steps, samples, arrived,
      frozen:{time:world.time, player:{...world.player}}, paused:window.__HOW_CAPTURE_HOLD__.read().owners.manualPause};
  }, {destination:report.inputs.destination, reviewTime:creekTime}), 300000, flow.name + ' actual creek navigation');
  assert.equal(flow.navigation.paused, true, 'Actual pause owner freezes the arrival');
  assert.ok(Math.abs(flow.navigation.frozen.time - creekTime) < .02);
  assert.ok(Math.hypot(flow.navigation.arrived.player.x - flow.fixture.player.x, flow.navigation.arrived.player.z - flow.fixture.player.z) > 20,
    'The actual route moves the player from the road to the creek');
  await wait(() => {
    const s = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    return s.frameWork.pending === 0 && s.loop.mode === 'stopped';
  });
  flow.reviewTime = creekTime;
  const arrived = await state();
  flow.frozenWorldSha256 = digest(JSON.stringify(arrived.worldState));
  flow.model = {runtime:arrived.characters.model, asset:report.actorReference.asset, heightWorldUnits:report.actorReference.heightWorldUnits};
  checkScene(arrived, phase);
  assert.equal(arrived.player.moving, false, 'The character is standing for the scale reference');
  // Independent final-ground sections aid review of the water/land images. A
  // section may contain more than two crossings around an emergent deposit.
  flow.shoreSections = await page.evaluate(async () => {
    const {heightAt} = await import('/src/world/surface.ts');
    const {riverX} = await import('/src/world/river.ts');
    const {WORLD} = await import('/src/content/world.ts');
    return [36, 48, 50.5, 54, 60].map(z => {
      const center = riverX(z), crossings = [];
      let previous = {x:center - 18, depth:WORLD.waterY - heightAt(center - 18, z)};
      for (let x = center - 17.75; x <= center + 18; x += .25) {
        const depth = WORLD.waterY - heightAt(x, z);
        if ((depth > 0) !== (previous.depth > 0)) {
          let left = previous.x, right = x, leftWet = previous.depth > 0;
          for (let step = 0; step < 18; step++) {
            const middle = (left + right) / 2;
            if ((WORLD.waterY - heightAt(middle, z) > 0) === leftWet) left = middle; else right = middle;
          }
          crossings.push((left + right) / 2);
        }
        previous = {x, depth};
      }
      return {z, center, waterY:WORLD.waterY, centerDepth:WORLD.waterY - heightAt(center, z),
        groundWaterCrossings:crossings, searchHalfWidth:18, bracketStep:.25};
    });
  });
  console.log('CREEK_ROUTE_READY', flow.name, JSON.stringify({steps:flow.navigation.steps, player:arrived.player, time:arrived.gameTime}));
}

async function camera(name) {
  phase = flow.name + ': ' + name; console.log('CREEK_PHASE', phase);
  await page.locator('details.diagnostics').evaluate(element => {element.style.display = ''; element.open = true;});
  const spec = bookmarks[name];
  let preset = name, authored;
  if (spec) {
    preset = 'understory';
    authored = await page.evaluate(async ({spec, mobile}) => {
      const {VIEWS} = await import('/src/content/scene-props.ts');
      const {heightAt} = await import('/src/world/surface.ts');
      const target = [...(mobile && spec.mobileTarget ? spec.mobileTarget : spec.target)], eye = [...spec.eye];
      if (spec.heightAnchor) {
        const y = heightAt(...spec.heightAnchor); target[1] += y; eye[1] += y;
      }
      const dx = eye[0] - target[0], dy = eye[1] - target[1], dz = eye[2] - target[2], distance = Math.hypot(dx, dy, dz);
      const value = {target, yaw:Math.atan2(dx, dz), elevation:Math.asin(dy / distance), distance,
        zoom:mobile ? spec.mobileZoom : spec.zoom};
      Object.assign(VIEWS.understory, value);
      return value;
    }, {spec, mobile:flow.name === 'mobile'});
  }
  await page.getByLabel('场景观察位置').selectOption(preset, {force:true});
  await wait(name => {
    const s = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    return s.scenePreset === name && s.frameWork.pending === 0 && s.loop.mode === 'stopped';
  }, preset);
  flow.currentView = {name, preset, authored, actor:spec?.actor ?? false, review:spec?.review};
  const s = await state();
  assert.equal(s.sceneSpace.outdoorCamera.owner, 'scene', 'The actual scene inspector owns every review camera');
  flow.cameras.push({view:flow.currentView, actual:s.sceneSpace.outdoorCamera});
  await page.locator('details.diagnostics').evaluate(element => {element.style.display = 'none';});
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

async function capture(name, {seconds = 0, mode = 'final', optics = 'final', atmosphere = 'final', persist = true} = {}) {
  const result = await bounded(page.evaluate(({selector, seconds, mode, optics, atmosphere}) => {
    const previous = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    const before = previous.sceneSpace.outsideFrames, started = performance.now();
    // The water sample already renders. Do not submit a second scene/reflector
    // pass for every frame of a series whose post settings are unchanged.
    if (previous.atmosphere.mode !== atmosphere || previous.optics.mode !== optics || previous.groundSurfaces?.mode !== 'final')
      window.__HOW_RENDER_REVIEW__.set({atmosphere, optics, ground:'final'});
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
      drawAndReadbackWallMs:performance.now() - started, glError:gl.getError(), contextLost:gl.isContextLost()};
  }, {selector:canvasSelector, seconds, mode, optics, atmosphere}), 300000, name + ' draw and readback');
  const bytes = Buffer.from(result.png.split(',')[1], 'base64');
  if (persist) await fs.writeFile(path.join(out, name + '.png'), bytes);
  await wait(({before, seconds, mode, optics, atmosphere}) => {
    const s = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    return s.loop.mode === 'stopped' && s.sceneSpace.outsideFrames > before &&
      s.river.visualTime === seconds && s.river.debugMode === mode && s.optics.mode === optics && s.atmosphere.mode === atmosphere;
  }, {before:result.before, seconds, mode, optics, atmosphere});
  const s = await state();
  const {png:_, ...image} = result;
  const frame = {name, file:persist ? name + '.png' : null, sampled:true, technicalChecksPassed:false,
    requested:{seconds, mode, optics, atmosphere}, view:flow.currentView,
    seed:s.seed, gameTime:s.gameTime, player:s.player, worldSha256:digest(JSON.stringify(s.worldState)),
    viewport:flow.viewport, dpr:1, camera:s.sceneSpace.outdoorCamera, scenePreset:s.scenePreset,
    appearance:s.appearance, river:s.river, rocks:s.rocks, groundSurfaces:s.groundSurfaces, terrain:s.terrain,
    character:s.characters, optics:s.optics, atmosphere:s.atmosphere,
    shaderErrors:s.shaderErrors, drawCalls:s.drawCalls, triangles:s.triangles, gpu:s.gpu,
    graphicsBackend:s.graphicsBackend, image, pngBytes:bytes.length, pngSha256:digest(bytes)};
  if (flow.currentView.actor) frame.actorReference = actorProjection(s, result.width, result.height);
  if (persist) report.frames.push(frame);
  checkScene(s, name);
  assert.equal(result.width, flow.viewport.width); assert.equal(result.height, flow.viewport.height);
  assert.equal(result.glError, 0); assert.equal(result.contextLost, false);
  assert.ok(result.nonblack > 1000 && result.colorBins > 16, name + ': nonblack real scene');
  assert.ok(bytes.length > 10000, name + ': nonempty canvas capture');
  if (optics === 'off') assert.equal(s.optics.active, false, name + ': post effects disabled');
  if (frame.actorReference) {
    assert.equal(s.characters.mode, 'idle', name + ': the reference character is standing');
    assert.ok(frame.actorReference.head.inFrustum && frame.actorReference.feet.inFrustum, name + ': real character head and feet are in view');
    assert.ok(frame.actorReference.pixelHeight >= 45, name + ': real character is a readable scale reference');
  }
  frame.technicalChecksPassed = true;
  console.log('CREEK_FRAME', name, JSON.stringify({seconds, mode, retained:persist, drawCalls:s.drawCalls, triangles:s.triangles,
    actorPixels:frame.actorReference?.pixelHeight}));
  await checkpoint();
  return frame;
}

async function review() {
  for (const view of report.inputs.cameras) {
    await camera(view);
    await held(flow.name + '-' + view, async () => {
      const first = await capture(flow.name + '-' + view + '-final');
      if (view === 'creekShore') {
        const off = await capture(flow.name + '-' + view + '-no-post', {atmosphere:'off', optics:'off'});
        for (const key of ['position', 'target', 'fov', 'aspect'])
          assert.deepEqual(off.camera[key], first.camera[key], 'Post-effect comparison has the same camera ' + key);
        assert.equal(off.worldSha256, first.worldSha256);
        const repeat = await capture(flow.name + '-creekShore-frozen-repeat', {atmosphere:'off', optics:'off', persist:false});
        assert.equal(repeat.pngSha256, off.pngSha256, 'Identical river time and camera must produce repeatable pixels');
        flow.checks.push({name:'frozen-repeat', sourceFrame:off.file, firstSha256:off.pngSha256, repeatedSha256:repeat.pngSha256,
          worldSha256:repeat.worldSha256, retainedDuplicateImage:false});
      }
      if (view === 'creekNear' && flow.name === 'desktop')
        await capture(flow.name + '-' + view + '-normals', {mode:'normals', atmosphere:'off', optics:'off'});
      if (view === 'creekCoverage')
        await capture(flow.name + '-' + view + '-foam', {mode:'foam', atmosphere:'off', optics:'off'});
    });
  }
  // One bounded desktop sequence is enough to inspect this integration's water
  // and spray phases; both viewports retain the same static bank/coverage views.
  if (flow.name !== report.inputs.temporal.viewport) {
    flow.temporal = {sampled:false, source:'The desktop flow retains the fixed-camera temporal sequence.'};
    flow.status = 'passed'; await checkpoint(); return;
  }
  await camera('creekBank');
  const {frames:frameCount, sampledFps:fps} = report.inputs.temporal;
  await held(flow.name + '-temporal', async () => {
    const hashes = new Set(), transportSamples = [];
    for (let i = 0; i < frameCount; i++) {
      const f = await capture(flow.name + '-motion-' + String(i).padStart(3, '0'), {seconds:i / fps, atmosphere:'off', optics:'off'});
      hashes.add(f.pngSha256);
      transportSamples.push({seconds:f.requested.seconds, ...f.river.rapids.foamTransport});
    }
    assert.ok(hashes.size > 1, 'River motion changes the rendered image');
    const packet = sample => sample.tracked.find(item => item.rock === 4 && item.side === -1);
    const start = packet(transportSamples[0]), end = packet(transportSamples.at(-1));
    assert.ok(start && end, 'The visible middle rapid has a tracked shoulder packet');
    assert.ok(end.age > start.age && end.z > start.z + .2, 'The same packet advances downstream over the sampled interval');
    assert.ok(end.opacity < start.opacity, 'The tracked packet decays as it leaves the stone');
    flow.temporal = {frames:frameCount, sampledFps:fps, firstSeconds:0, lastSeconds:(frameCount - 1) / fps,
      distinctImages:hashes.size, filePattern:flow.name + '-motion-%03d.png', transportSamples,
      trackedShoulder:{start,end},
      limit:'Tracked coordinates are analytic phase diagnostics; retained PNGs still require checking that the material visibly follows this transport.'};
    flow.foamLateSamples = [];
    for (const seconds of [3.8, 5.2]) {
      const frame = await capture(flow.name + '-foam-later-' + String(seconds).replace('.', '-'),
        {seconds, atmosphere:'off', optics:'off'});
      flow.foamLateSamples.push({file:frame.file, seconds, transport:frame.river.rapids.foamTransport});
    }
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
  await checkpoint();
}

await fs.mkdir(out, {recursive:true});
try {
  report.sourceManifest = await sourceManifest();
  report.actorReference = await measureActor();
  console.log('CREEK_ACTOR_REFERENCE', JSON.stringify(report.actorReference));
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
  const after = await sourceManifest();
  report.sourceManifestAfterSha256 = after.sha256;
  report.sourceStableDuringRun = after.sha256 === report.sourceManifest.sha256;
  assert.equal(report.sourceStableDuringRun, true, 'Source files must remain unchanged during the review');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error); report.stack = error.stack; process.exitCode = 1;
  if (flow) flow.status = 'failed';
  if (page) {
    try { report.failureState = await bounded(state(), 2000, 'Failure-state snapshot'); } catch { /* preserve earlier evidence */ }
    try { await page.screenshot({path:path.join(out, 'failure.png'), timeout:10000}); } catch { /* browser may have failed */ }
  }
} finally {
  if (flow) flow.closing = true;
  await context?.close().catch(() => {}); await browser?.close().catch(() => {}); server?.kill('SIGTERM');
  if (report.sourceManifest && report.sourceStableDuringRun === undefined) {
    try {
      const after = await sourceManifest(); report.sourceManifestAfterSha256 = after.sha256;
      report.sourceStableDuringRun = after.sha256 === report.sourceManifest.sha256;
    } catch (error) {report.sourceCheckFailure = String(error);}
  }
  report.finishedAt = new Date().toISOString(); await checkpoint();
  console.log(JSON.stringify({status:report.status, failure:report.failure, frames:report.frames.length, out,
    errors:report.errors.length, failedRequests:report.failedRequests.length, warningCount:report.warnings.length,
    warningMessages:[...new Set(report.warnings.map(item => item.message))], actorHeight:report.actorReference?.heightWorldUnits}));
}
