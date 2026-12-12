// Real east-bank UI cases with isolated contexts and durable stage evidence.
import {selectScenicRoute} from './scenic-route.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {CASE_FRAMES, casesForFlow, assertCoverage} from './east-bank-contract.mjs';
import {ENTRY_BUDGET, createEntryMonitor, driveRuntime, routeGuard, stableJson,
  itemIdentity, assertInventoryDeltas, haulSaveCheckpoint, compareHaulSaveCheckpoint} from './east-bank-support.mjs';
import {assertActorReference, measureActorReference} from './actor-reference.mjs';
import {CREEK_BRIDGE} from '../../src/content/regions.ts';
import {CARRY_ITEMS, CARRY_PROFILES} from '../../src/content/carrying.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const origin = process.env.TEST_ORIGIN ?? 'http://127.0.0.1:5187';
const out = path.resolve(process.env.EVIDENCE_DIR ?? '/tmp/how-east-evidence');
const flow = process.env.TEST_FLOW ?? 'all';
const digest = value => createHash('sha256').update(value).digest('hex');
fs.mkdirSync(out, {recursive: true});
const report = {sourceRevision: process.env.SOURCE_REVISION ?? 'working-tree', flow, origin, result: 'running',
  startedAt: new Date().toISOString(), harness: 'DEV real UI and the existing runtime fixed-step owner; no production or physical GPU performance claim',
  fixturePolicy: 'Independent cases start from declared save fixtures. After entry, only real UI and bounded runtime steps change the world. Haul and reload share the actual save and context.',
  cases: [], flows: [], frames: [], errors: [], failedRequests: [], warnings: []};
let browser, context, page, current, stageRecord;
const checkpoint = () => {
  const filename = path.join(out, 'report.json'), temporary = filename + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(report, null, 2));
  fs.renameSync(temporary, filename);
};
const stats = () => page.evaluate(() => {
  const state = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current;
  if (!state?.worldState || !state.loop) throw Error('Runtime snapshot is not available during entry');
  return state;
});
const world = async () => (await stats()).worldState;
const button = (owner, name) => owner.getByRole('button', {name, exact: true});
const act = (locator, options) => current.mobile ? locator.tap(options) : locator.click(options);
async function bounded(promise, ms, label) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), ms); })]); }
  finally { clearTimeout(timer); }
}
async function stage(name) {
  if (stageRecord && !stageRecord.finishedAt) stageRecord.finishedAt = new Date().toISOString();
  stageRecord = {name, startedAt: new Date().toISOString(), observations: []};
  current.stages.push(stageRecord); current.phase = name; report.phase = `${current.id}: ${name}`;
  checkpoint(); console.log('EAST_STAGE', report.phase);
}
function milestone(name) { current.checkpoints.push(name); report.flows.push(`${current.id}: ${name}`); checkpoint(); }

async function entrySnapshot() {
  return page.evaluate(() => {
    const screen = document.querySelector('#game-entry'), main = document.querySelector('main.game-shell');
    let state; try { state = JSON.parse(document.querySelector('#runtime-stats')?.textContent ?? '{}').current; } catch { /* No runtime during entry. */ }
    const visible = element => !!element?.getClientRects().length && getComputedStyle(element).visibility !== 'hidden';
    const resumeVisible = [...document.querySelectorAll('button')].some(element => element.textContent.trim() === '回到山谷' && visible(element));
    const entry = {present: visible(screen), phase: screen?.dataset.entryPhase, progress: screen?.querySelector('progress')?.value,
      label: screen?.querySelector('[data-entry-status]')?.textContent, value: screen?.querySelector('[data-entry-value]')?.textContent,
      error: screen?.querySelector('.entry-error:not([hidden])')?.textContent, artwork: screen?.dataset.entryArtwork};
    const hooks = typeof window.__HOW_ADVANCE_SIMULATION__ === 'function' && !!window.__HOW_CAPTURE_HOLD__ && !!window.__HOW_RENDER_REVIEW__;
    const mainActive = !!main && !main.inert;
    const playable = !entry.present && !resumeVisible && mainActive && hooks && state?.loop?.running && state.loop.mode === 'simulation' &&
      state.sceneSpace?.active === 'outdoor' && state.frameWork?.pending === 0 && state.drawCalls > 0;
    return {wallTime: new Date().toISOString(), entry, resumeVisible, mainActive, hooks, playable: !!playable,
      runtime: state?.loop ? {loop: state.loop, frameWork: state.frameWork, drawCalls: state.drawCalls, shaderErrors: state.shaderErrors,
        contextLost: state.contextLost, model: state.characters?.model, save: state.save} : null};
  });
}

async function awaitEntry(name) {
  await stage(name);
  const started = Date.now(), monitor = createEntryMonitor(); stageRecord.budget = ENTRY_BUDGET;
  let lastKey, resumed = false;
  for (;;) {
    const remaining = ENTRY_BUDGET.totalMs - (Date.now() - started);
    assert.ok(remaining > 0, name + ': total entry budget exhausted');
    const observation = await bounded(entrySnapshot(), remaining, name + ': entry observation exceeded its total budget');
    const elapsedMs = Date.now() - started;
    stageRecord.lastObservation = {elapsedMs, ...observation};
    const key = stableJson({phase: observation.entry.phase, progress: observation.entry.progress,
      countdown: observation.entry.phase === 'countdown' ? observation.entry.value : null,
      present: observation.entry.present, resume: observation.resumeVisible, playable: observation.playable});
    if (key !== lastKey) { stageRecord.observations.push(stageRecord.lastObservation); lastKey = key; }
    checkpoint(); stageRecord.timing = monitor.observe(observation, elapsedMs);
    // Restored saves are intentionally paused. Resume through their UI before waiting for the loop.
    if (!observation.entry.present && observation.resumeVisible && !resumed) {
      resumed = true; stageRecord.resumeClickedAt = elapsedMs;
      // A software-rendered first frame can delay the CDP reply even
      // after the button has disappeared. The monitor checks the actual
      // paused UI separately. Keep this action inside the entry deadline.
      await act(button(page, '回到山谷'), {timeout: Math.min(ENTRY_BUDGET.stalledMs, ENTRY_BUDGET.totalMs - elapsedMs)});
      continue;
    }
    if (observation.playable) {
      const state = await stats(); assertLiveScene(state, name);
      await page.locator('.diagnostics').evaluate(element => { element.style.display = 'none'; });
      await page.evaluate(() => document.fonts.ready);
      stageRecord.finishedAt = new Date().toISOString(); checkpoint(); return state;
    }
    await delay(250);
  }
}

function assertLiveScene(state, label) {
  assertActorReference(state.characters, report.actorReference, label);
  assert.equal(state.shaderErrors, 0, label + ': shader errors');
  assert.equal(state.contextLost, false, label + ': context');
  assert.ok(state.drawCalls > 0 && state.triangles > 0, label + ': actual rendered scene');
  for (const asset of report.actorReference.assets.slice(0, 2)) {
    const url = '/' + asset.file.replace(/^public\//, '');
    assert.ok(current.assets.some(response => response.navigationGeneration === current.navigationGeneration &&
      response.path === url && response.status >= 200 && response.status < 400),
      label + ': formal asset response ' + url);
  }
}

async function seedFixture(kind) {
  if (kind === 'camp') return {kind};
  await stage('fixture');
  await page.route('**/__east-fixture', route => route.fulfill({body: '<!doctype html><title>East bank fixture</title>', contentType: 'text/html'}));
  await page.goto(origin + '/__east-fixture', {waitUntil: 'domcontentloaded'});
  return page.evaluate(async kind => {
    const {createEastBankFixture} = await import('/tools/verification/east-bank-fixture.mjs');
    const {createSaveContext} = await import('/src/domain/save-context.ts');
    const {serializeWorldSave} = await import('/src/domain/world-save.ts');
    const {createBrowserWorldSaveStore} = await import('/src/app/world-save-store.ts');
    const {state, fixture} = createEastBankFixture(kind);
    const raw = await serializeWorldSave(state, createSaveContext(), {sequence: 1, savedAt: 0});
    const store = createBrowserWorldSaveStore();
    if (!await store.compareAndSwap(await store.read(), {primary: raw, backup: raw})) throw Error('Fixture save was not committed');
    fixture.saveChecksum = JSON.parse(raw).checksum; return fixture;
  }, kind);
}

async function fresh(kind) {
  current.fixture = await seedFixture(kind); checkpoint(); await stage('navigate');
  current.navigationGeneration++;
  await page.goto(origin + '/?inspect=1', {waitUntil: 'domcontentloaded'});
  return awaitEntry('cold-entry');
}

async function drive(name, complete, options = {}) {
  await stage(name); const trace = {}; current.drives.push(trace); let presentationMs = 0;
  return driveRuntime({name, read: stats, complete, trace, ...options, record: async () => checkpoint(),
    advance: seconds => page.evaluate(seconds => window.__HOW_ADVANCE_SIMULATION__(seconds), seconds),
    waitForGround: async () => {
      const started = Date.now(), remaining = 90000 - presentationMs;
      assert.ok(remaining > 0, name + ': presentation wait budget exhausted');
      try { await page.waitForFunction(() => JSON.parse(document.querySelector('#runtime-stats').textContent).current
        .sceneSpace.outdoorCamera.overlook?.groundReady !== false, null, {timeout: remaining}); }
      finally { presentationMs += Date.now() - started; trace.presentationWaitMs = presentationMs; checkpoint(); }
    },
  });
}

async function shot(name) {
  assert.ok(CASE_FRAMES[current.id].includes(name), 'Capture belongs to its case');
  await stage('capture:' + name);
  const hold = await page.evaluate(() => window.__HOW_CAPTURE_HOLD__.begin());
  let cdp;
  try {
    const webgl = await page.evaluate(() => {
      window.__HOW_RENDER_REVIEW__.set({});
      const canvases = document.querySelectorAll('.scene-host canvas');
      if (canvases.length !== 1) throw Error('Expected one main-game canvas');
      const gl = canvases[0].getContext('webgl2');
      if (!gl) throw Error('Main-game WebGL2 is unavailable');
      return {error: gl.getError(), contextLost: gl.isContextLost(), width: canvases[0].width, height: canvases[0].height};
    });
    await page.waitForFunction(world => {
      const state = JSON.parse(document.querySelector('#runtime-stats').textContent).current;
      return state.loop.running === false && JSON.stringify(state.worldState) === world;
    }, hold.before.world);
    const state = await stats(); assertLiveScene(state, name);
    assert.equal(webgl.error, 0); assert.equal(webgl.contextLost, false);
    cdp = await context.newCDPSession(page);
    const capture = await cdp.send('Page.captureScreenshot', {format: 'png', fromSurface: true});
    const bytes = Buffer.from(capture.data, 'base64'); fs.writeFileSync(path.join(out, name + '.png'), bytes);
    const frame = {name, caseId: current.id, viewport: page.viewportSize(), dpr: 1, wallTime: new Date().toISOString(),
      seed: state.seed, time: state.gameTime, clock: state.worldState.clock, player: state.player,
      character: state.characters, assets: structuredClone(current.assets), renderer: state.graphicsBackend,
      camera: state.sceneSpace.outdoorCamera, drawCalls: state.drawCalls, triangles: state.triangles, gpu: state.gpu,
      streaming: state.streaming, shaderErrors: state.shaderErrors, contextLost: state.contextLost, webgl,
      worldSha256: digest(hold.before.world), pngSha256: digest(bytes), pngBytes: bytes.length};
    current.frames.push(frame); report.frames.push(frame); checkpoint();
  } finally {
    if (cdp) await cdp.detach();
    const release = await page.evaluate(token => window.__HOW_CAPTURE_HOLD__.end(token), hold.token);
    assert.equal(release.released, true); assert.equal(release.held.world, hold.before.world);
    assert.equal(release.held.accumulator, hold.before.accumulator); assert.deepEqual(release.held.input, hold.before.input);
    assert.equal(release.held.loop.frames, hold.before.loop.frames);
    current.holds.push({name, worldSha256: digest(hold.before.world), frames: release.held.loop.frames}); checkpoint();
  }
}

const onBridge = state => {
  const span = CREEK_BRIDGE.east.x - CREEK_BRIDGE.west.x;
  return state.player.x > CREEK_BRIDGE.west.x + span / 3 && state.player.x < CREEK_BRIDGE.east.x - span / 3 &&
    Math.abs(state.player.z - CREEK_BRIDGE.west.z) < CREEK_BRIDGE.width / 2;
};
function destinationOf(state) {
  const destination = state.worldState.route.at(-1); routeGuard(destination); return destination;
}
const atDestination = (state, destination) => state.routeNodes === 0 && !state.player.moving &&
  Math.hypot(state.player.x - destination.x, state.player.z - destination.z) < .85;

async function buildBridge(beforeName, afterName) {
  const before = await world();
  assert.equal(before.workshop.upgrades[CREEK_BRIDGE.id], undefined);
  await shot(beforeName); await stage('build-bridge-ui'); await act(button(page, '修建木桥'));
  const after = await drive('bridge-construction', state => state.worldState.workshop.upgrades[CREEK_BRIDGE.id]?.level === current.fixture.bridgeLevel);
  assertInventoryDeltas(before.inventory, after.worldState.inventory,
    current.fixture.bridgeCosts.map(cost => ({identity: cost.identity, delta: -cost.quantity})), 'Bridge construction debits exactly its admitted materials');
  await shot(afterName); milestone('construction');
}

async function bridgeCrossing() {
  await fresh('bridge'); await buildBridge('desktop-bridge-unbuilt', 'desktop-bridge-built');
  await stage('east-route-ui');
  await act(button(page, '关闭目标详情')); await act(button(page, '路线'));
  const routes = page.locator('.route-sheet');
  await selectScenicRoute(routes, '溪流东岸林');
  const destination = destinationOf(await stats());
  await drive('cross-bridge-midpoint', onBridge, {guard: routeGuard(destination, false)});
  await shot('desktop-on-bridge');
  const arrived = await drive('east-bank-arrival', state => atDestination(state, destination), {guard: routeGuard(destination)});
  assert.ok(arrived.player.x > CREEK_BRIDGE.east.x); assert.ok(arrived.worldState.visited.includes('east-bank'));
  await shot('desktop-east-bank'); milestone('crossing');
}

async function gather() {
  await fresh('gather'); const before = await world();
  await stage('gather-ui'); await act(button(page, '采蘑菇'));
  const state = await drive('gather-action', state => state.gathering.action?.phase === 'completed');
  const reward = current.fixture.reward;
  assertInventoryDeltas(before.inventory, state.worldState.inventory,
    [{identity: {...itemIdentity(reward), transport: {kind: 'carried'}}, delta: reward.quantity}], 'Gathering awards the source item exactly once');
  assert.equal(state.carrying.items.find(item => item.itemId === reward.itemId)?.quantity, reward.quantity);
  assert.equal(state.worldState.gathering.sources[current.fixture.sourceId].remaining, before.gathering.sources[current.fixture.sourceId].remaining - 1);
  await shot('desktop-east-gathered'); milestone('gathering');
}

async function waitForSaved(expected, treeId) {
  await stage('save-settle'); const started = Date.now();
  current.saveExpected = expected; checkpoint();
  assert.ok(expected.bridge && expected.tree, 'The delivered checkpoint must contain its bridge and tree');
  // Read the actual store; never write a replacement save after gameplay.
  const reader = await page.evaluateHandle(async () => {
    const {createBrowserWorldSaveStore} = await import('/src/app/world-save-store.ts');
    const store = createBrowserWorldSaveStore(); return () => store.read();
  });
  try {
    let lastKey;
    while (Date.now() - started < 90000) {
      const state = await stats(), observation = {elapsedMs: Date.now() - started, save: state.save};
      stageRecord.lastObservation = observation; checkpoint();
      assert.ok(!['protected', 'conflict', 'failed'].includes(state.save.state), `The real save owner failed: ${stableJson(state.save)}`);
      if (state.save.state === 'saved') {
        const records = await reader.evaluate(read => read()), saved = records.primary && JSON.parse(records.primary);
        observation.stored = saved ? {checksum: saved.checksum, sequence: saved.sequence, savedAt: saved.savedAt,
          worldTime: saved.world.time, checkpoint: haulSaveCheckpoint(saved.world, treeId, CREEK_BRIDGE.id)} : null;
        if (saved) observation.comparison = compareHaulSaveCheckpoint(observation.stored.checkpoint, expected);
      }
      const key = stableJson({save: observation.save, stored: observation.stored, comparison: observation.comparison});
      if (key !== lastKey) { stageRecord.observations.push(observation); lastKey = key; }
      checkpoint();
      if (observation.comparison) {
        assert.deepEqual(observation.comparison.missing, [], 'The persisted checkpoint is missing its bridge or tree');
        if (observation.comparison.matches) {
          current.saved = observation.stored;
          milestone('save-committed'); return;
        }
      }
      await delay(250);
    }
    throw Error('The real save did not match the delivered inventory, bridge and tree lifecycle within 90000ms; see save-settle checkpoint differences');
  } finally { await reader.dispose(); }
}

async function haul() {
  await fresh('felling'); const treeId = current.fixture.treeId;
  await stage('felling-ui'); await act(button(page, '砍树'));
  for(const [prompt,label] of [['notch','落斧'],['saw','下锯']]){
    await drive('felling-'+prompt, state => state.forestry.active?.prompt===prompt);
    await act(button(page,label));
  }
  const felled = await drive('felling-action', state => !state.worldState.forestry.active && state.worldState.forestry.slots[treeId]?.status === 'stump');
  const harvest = felled.worldState.inventory.stacks.filter(stack => stack.harvest?.treeId === treeId);
  assert.ok(harvest.length > 0 && harvest.every(stack => stack.harvest.regionId === 'east-woodland'));
  const yieldCount = harvest.reduce((sum, stack) => sum + stack.quantity, 0); assert.ok(yieldCount > 1);
  const batchId = felled.worldState.forestry.slots[treeId].actionId;
  const piles = felled.carrying.ground.filter(item => item.batchId === batchId);
  assert.deepEqual(piles.map(item => item.itemId).sort(), ['branch', 'scrap-fuel', 'wood'], 'The felled tree has three separate outputs');
  const sites = felled.worldState.inventory.stacks.filter(stack => stack.harvest?.batchId === batchId || stack.cutBatch === batchId);
  assert.equal(new Set(sites.map(stack => stableJson(stack.transport))).size, 3, 'Each pile has its own site');
  const ground = piles.find(item => item.itemId === 'wood' && harvest.some(stack => stableJson(itemIdentity(stack)) === item.key));
  assert.ok(ground && !ground.near, 'The roundwood landed beyond the stump');
  const picked = harvest.find(stack => stableJson(itemIdentity(stack)) === ground.key);
  await stage('approach-log-ui');
  const target = page.locator('.target-card');
  await act(button(target, '原木'));
  const approached = await drive('approach-log', state => state.routeNodes === 0 && !state.player.moving &&
    state.carrying.ground.some(item => item.key === ground.key && item.near), {maxSeconds: 24});
  assert.equal(approached.worldState.selected, ground.id);
  assertInventoryDeltas(felled.worldState.inventory, approached.worldState.inventory, [], 'Approaching the log moves no stock');
  await stage('pickup-ui');
  const beforePickup = await world(); await act(button(target, '牵拖一根'));
  const carryingState = await stats(), carriedIdentity = {...itemIdentity(picked), transport: {kind: 'carried'}};
  assertInventoryDeltas(beforePickup.inventory, carryingState.worldState.inventory,
    [{identity: picked, delta: -1}, {identity: carriedIdentity, delta: 1}], 'Pickup transfers exactly one log from the eastern batch');
  assert.equal(carryingState.carrying.items.find(item => item.itemId === picked.itemId)?.quantity, 1);
  const profile = CARRY_PROFILES[carryingState.carrying.method];
  assert.equal(carryingState.carrying.weight, profile.tare + CARRY_ITEMS[picked.itemId].weight);
  assert.ok(carryingState.carrying.speed < felled.carrying.speed, 'The actual load slows movement');
  assert.equal(carryingState.carrying.visual, 'drag-log');
  await shot('desktop-east-carrying');
  await stage('home-route-ui'); await page.setViewportSize({width: 640, height: 480});
  await act(button(target, '去原木架')); const destination = destinationOf(await stats());
  await drive('haul-bridge-midpoint', onBridge, {guard: routeGuard(destination, false)}); await shot('desktop-hauling-over-bridge');
  // tick() integrates all fixed movement substeps and then renders once. Only
  // this already-photographed final stretch batches 5s, still at most 240s total.
  await drive('haul-storage-arrival', state => state.carrying.storageNear && atDestination(state, destination),
    {guard: routeGuard(destination), secondsPerStep: 5, maxSeconds: 240});
  await page.setViewportSize(current.viewport);
  await stage('delivery-ui');
  const beforeDelivery = await world(); await act(button(target, '全部存入'));
  const after = await world(), storedIdentity = {...itemIdentity(picked)};
  delete storedIdentity.transport; delete storedIdentity.harvest; delete storedIdentity.expeditionHarvest;
  assertInventoryDeltas(beforeDelivery.inventory, after.inventory,
    [{identity: carriedIdentity, delta: -1}, {identity: storedIdentity, delta: 1}], 'Delivery stores exactly one log and clears only its harvest obligation');
  assert.equal(after.inventory.stacks.filter(stack => stack.harvest?.treeId === treeId).reduce((sum, stack) => sum + stack.quantity, 0), yieldCount - 1);
  assert.equal((await stats()).carrying.items.length, 0);
  const expectedCheckpoint = haulSaveCheckpoint(after, treeId, CREEK_BRIDGE.id);
  await shot('desktop-home-partial-delivery'); milestone('partial-delivery');
  await waitForSaved(expectedCheckpoint, treeId);
  await stage('reload-navigation'); current.navigationGeneration++;
  await page.reload({waitUntil: 'domcontentloaded'});
  const restored = await awaitEntry('reload-entry'); await stage('restore-assert');
  const actualCheckpoint = haulSaveCheckpoint(restored.worldState, treeId, CREEK_BRIDGE.id);
  current.restored = {checkpoint: actualCheckpoint, comparison: compareHaulSaveCheckpoint(actualCheckpoint, expectedCheckpoint)}; checkpoint();
  assert.deepEqual(current.restored.comparison.missing, [], 'The restored checkpoint contains its bridge and tree');
  assert.deepEqual(actualCheckpoint, expectedCheckpoint, 'Refresh restores the delivered inventory, complete bridge and current tree generation');
  milestone('reload-restored');
}

async function mobileBridge() {
  await fresh('bridge'); await stage('touch-target');
  const target = button(page, '修建木桥'), bounds = await target.boundingBox(), viewport = page.viewportSize();
  assert.ok(bounds && bounds.width >= 44 && bounds.height >= 44 && bounds.x >= 0 && bounds.y >= 0 &&
    bounds.x + bounds.width <= viewport.width && bounds.y + bounds.height <= viewport.height, 'The complete 44×44 touch target is inside the viewport');
  assert.ok(await target.isEnabled()); assert.ok(await page.evaluate(() => navigator.maxTouchPoints > 0), 'Both mobile orientations use touch input');
  current.touchTarget = bounds;
  await buildBridge(`mobile-${viewport.width}-bridge-unbuilt`, `mobile-${viewport.width}-bridge-built`); milestone('touch-construction');
}

const optionalLocal = url => /^\/__local-character\/villager-j0[12](?:-02)?\.glb$/.test(new URL(url || origin, origin).pathname);
function observePage() {
  const value = current;
  const event = details => ({caseId: value.id, phase: value.phase, wallTime: new Date().toISOString(), ...details});
  page.on('pageerror', error => { const item = event({type: 'pageerror', message: String(error)}); value.errors.push(item); report.errors.push(item); checkpoint(); });
  page.on('crash', () => { const item = event({type: 'crash'}); value.errors.push(item); report.errors.push(item); checkpoint(); });
  page.on('console', message => {
    if (message.type() === 'error' && optionalLocal(message.location().url) && /404/.test(message.text())) return;
    if (message.type() === 'error' || /shader error|VALIDATE_STATUS.*false|THREE\.WebGLProgram.*error|GL_INVALID/i.test(message.text())) {
      const item = event({type: message.type(), message: message.text()}); value.errors.push(item); report.errors.push(item); checkpoint();
    } else if (message.type() === 'warning') report.warnings.push(event({message: message.text()}));
  });
  page.on('requestfailed', request => {
    if (value.closing || request.failure()?.errorText.includes('ERR_ABORTED')) return;
    const item = event({url: request.url(), failure: request.failure()}); value.failedRequests.push(item); report.failedRequests.push(item); checkpoint();
  });
  page.on('response', response => {
    if (!response.url().startsWith(origin)) return;
    const assetPath = new URL(response.url()).pathname;
    if (assetPath.startsWith('/assets/characters/')) value.assets.push({path: assetPath, status: response.status(),
      navigationGeneration: value.navigationGeneration, wallTime: new Date().toISOString()});
    if (response.status() >= 400 && !optionalLocal(response.url())) {
      const item = event({url: response.url(), status: response.status()}); value.failedRequests.push(item); report.failedRequests.push(item); checkpoint();
    }
  });
}

async function runCase(id) {
  const mobile = id.startsWith('mobile-'), viewport = id === 'mobile-portrait' ? {width: 390, height: 844}
    : id === 'mobile-landscape' ? {width: 844, height: 390} : {width: 1280, height: 800};
  current = {id, status: 'running', mobile, viewport, navigationGeneration: 0, startedAt: new Date().toISOString(), stages: [], drives: [],
    frames: [], checkpoints: [], holds: [], assets: [], errors: [], failedRequests: []};
  stageRecord = null; report.cases.push(current); checkpoint();
  try {
    context = await browser.newContext({viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile});
    page = await context.newPage(); page.setDefaultTimeout(60000); page.setDefaultNavigationTimeout(90000); observePage();
    if (id === 'bridge-crossing') await bridgeCrossing();
    else if (id === 'east-gathering') await gather();
    else if (id === 'haul-and-reload') await haul();
    else if (mobile) await mobileBridge();
    else { await fresh('camp'); await shot('expanded-camp'); milestone('camp-entry'); }
    assert.deepEqual(current.errors, []); assert.deepEqual(current.failedRequests, []);
    current.status = 'passed'; console.log('EAST_CASE_PASS', id);
  } catch (error) {
    current.status = 'failed'; current.failure = {message: String(error), stack: error.stack, phase: current.phase,
      wallTime: new Date().toISOString(), entryTiming: error.entryTiming}; checkpoint();
    if (page) {
      current.failure.atError = await bounded(entrySnapshot(), 5000, 'Error observation timed out').catch(error => ({unavailable: String(error)})); checkpoint();
      current.failure.state = await bounded(stats(), 5000, 'Runtime unavailable at failure').catch(error => ({unavailable: String(error)})); checkpoint();
      let cdp;
      try {
        cdp = await context.newCDPSession(page);
        const capture = await bounded(cdp.send('Page.captureScreenshot', {format: 'png', fromSurface: true}), 12000, 'Failure screenshot timed out');
        const bytes = Buffer.from(capture.data, 'base64'), name = `${id}-failure.png`;
        fs.writeFileSync(path.join(out, name), bytes); current.failure.screenshot = {name, pngSha256: digest(bytes), wallTime: new Date().toISOString()};
      } catch (error) { current.failure.screenshotError = String(error); }
      finally { if (cdp) await cdp.detach().catch(() => {}); }
      current.failure.atScreenshot = await bounded(entrySnapshot(), 5000, 'Screenshot observation timed out').catch(error => ({unavailable: String(error)}));
    }
    console.error('EAST_CASE_FAIL', id, error); checkpoint();
  } finally {
    current.closing = true;
    if (context) await context.close().catch(error => { current.status = 'failed'; current.cleanupError = String(error); });
    current.finishedAt = new Date().toISOString(); if (stageRecord) stageRecord.finishedAt ??= current.finishedAt;
    context = page = null; checkpoint();
  }
}

try {
  const selected = casesForFlow(flow); report.selectedCases = selected; checkpoint();
  report.phase = 'formal-player-reference'; checkpoint();
  report.actorReference = await measureActorReference(root); report.phase = 'connect-browser'; checkpoint();
  const {chromium} = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
  browser = await chromium.connectOverCDP(process.env.CHROME_CDP_URL ?? 'http://127.0.0.1:9333'); report.browser = browser.version(); checkpoint();
  for (const id of selected) await runCase(id);
  assertCoverage(flow, report); assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); report.result = 'passed';
} catch (error) {
  report.result = 'failed'; report.failure = String(error); report.stack = error.stack; process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(error => { report.result = 'failed'; report.cleanupError = String(error); process.exitCode = 1; });
  report.finishedAt = new Date().toISOString(); checkpoint();
  console.log('EAST_REPORT', JSON.stringify({result: report.result, cases: report.cases.map(value => ({id: value.id, status: value.status, phase: value.phase}))}));
}
