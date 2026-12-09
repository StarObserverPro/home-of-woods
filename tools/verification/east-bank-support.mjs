import assert from 'node:assert/strict';

export const ENTRY_BUDGET = Object.freeze({totalMs: 180000, stalledMs: 90000, countdownMs: 15000, resumeMs: 30000});

/** Observe the existing entry owner. Artwork rotation is deliberately not progress. */
export function createEntryMonitor(budget = ENTRY_BUDGET) {
  let phase, signature, phaseSince = 0, progressSince = 0;
  return {
    observe(snapshot, elapsedMs) {
      const next = snapshot.entry?.present ? snapshot.entry.phase || 'document' : snapshot.resumeVisible ? 'resume' : 'runtime';
      const progress = snapshot.entry?.present
        ? [next, snapshot.entry.progress, next === 'countdown' ? snapshot.entry.value : null]
        : [next, snapshot.playable, snapshot.runtime?.frameWork?.pending, snapshot.mainActive];
      const nextSignature = JSON.stringify(progress);
      if (phase !== next) { phase = next; phaseSince = elapsedMs; }
      if (signature !== nextSignature) { signature = nextSignature; progressSince = elapsedMs; }
      const timing = {phase, elapsedMs, phaseElapsedMs: elapsedMs - phaseSince, stalledMs: elapsedMs - progressSince};
      const fail = message => { const error = new Error(message); error.entryTiming = timing; throw error; };
      if (phase === 'error') fail(`Entry owner failed: ${snapshot.entry.error || snapshot.entry.label || 'unknown entry error'}`);
      if (elapsedMs >= budget.totalMs) fail(`Entry exceeded its ${budget.totalMs}ms total budget in ${phase}`);
      if (phase === 'countdown' && timing.phaseElapsedMs >= budget.countdownMs) fail('Entry countdown did not finish');
      if (phase === 'resume' && timing.phaseElapsedMs >= budget.resumeMs) fail('The normal resume UI did not release the paused game');
      if (timing.stalledMs >= budget.stalledMs) fail(`Entry made no progress in ${phase} for ${budget.stalledMs}ms`);
      return timing;
    },
  };
}

export function stepObservation(state) {
  return {wallTime: new Date().toISOString(), player: state.player, routeNodes: state.routeNodes, route: state.worldState?.route,
    gameTime: state.gameTime, clock: state.worldState?.clock, loop: state.loop,
    carrying: state.carrying && {weight: state.carrying.weight, speed: state.carrying.speed, storageNear: state.carrying.storageNear},
    groundReady: state.sceneSpace?.outdoorCamera?.overlook?.groundReady,
    navigation: state.navigation, save: state.save};
}

/** The caller advances the real runtime; this helper only budgets and records it. */
export async function driveRuntime({name, read, complete, advance, waitForGround, record = async () => {},
  guard = () => {}, secondsPerStep = 2, maxSeconds = 240, trace = {}}) {
  assert.ok(Number.isFinite(secondsPerStep) && secondsPerStep > 0 && secondsPerStep <= 5);
  assert.ok(Number.isFinite(maxSeconds) && maxSeconds > 0 && maxSeconds <= 240);
  Object.assign(trace, {name, secondsPerStep, maxSeconds, requestedSeconds: 0, steps: [], status: 'running', startedAt: new Date().toISOString()});
  try {
    for (;;) {
      let state = await read();
      trace.steps.push({requestedSeconds: trace.requestedSeconds, ...stepObservation(state)});
      await record(trace);
      // Include the observation after the final permitted step.
      if (complete(state)) { trace.status = 'passed'; return state; }
      guard(state);
      if (trace.requestedSeconds >= maxSeconds) throw new Error(`${name} did not finish within ${maxSeconds} requested simulation seconds`);
      if (state.sceneSpace?.outdoorCamera?.overlook?.groundReady === false) {
        assert.ok(waitForGround, `${name}: camera presentation is not ready`);
        await waitForGround();
        state = await read();
        assert.notEqual(state.sceneSpace?.outdoorCamera?.overlook?.groundReady, false, `${name}: camera handoff must finish before movement`);
        if (complete(state)) { trace.steps.push({requestedSeconds: trace.requestedSeconds, ...stepObservation(state)}); trace.status = 'passed'; return state; }
        guard(state);
      }
      const seconds = Math.min(secondsPerStep, maxSeconds - trace.requestedSeconds);
      trace.pendingStep = {seconds, requestedAt: new Date().toISOString()}; await record(trace);
      await advance(seconds);
      trace.requestedSeconds += seconds; trace.pendingStep = null;
    }
  } catch (error) {
    trace.status = 'failed'; trace.failure = String(error); throw error;
  } finally { trace.finishedAt = new Date().toISOString(); await record(trace); }
}

export function routeGuard(destination, allowSettling = true) {
  assert.ok(destination && Number.isFinite(destination.x) && Number.isFinite(destination.z), 'The UI must create a finite route destination');
  return state => {
    if (state.routeNodes > 0) return;
    const distance = Math.hypot(state.player.x - destination.x, state.player.z - destination.z);
    assert.ok(allowSettling && distance < .85 && state.player.moving, 'The actual route ended before reaching its requested destination');
  };
}

const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
export const stableJson = value => JSON.stringify(canonical(value));
export function itemIdentity(stack) {
  // Humidity may change while the real world runs; quantity is the measured delta.
  return Object.fromEntries(Object.entries(stack).filter(([key]) => !['quantity', 'delta', 'woodCondition'].includes(key)));
}
export function inventoryLedger(inventory) {
  const result = new Map();
  for (const stack of inventory.stacks) {
    const key = stableJson(itemIdentity(stack));
    result.set(key, (result.get(key) ?? 0) + stack.quantity);
  }
  return Object.fromEntries([...result].filter(([, count]) => count).sort(([a], [b]) => a.localeCompare(b)));
}
/** Compare the delivered world, including the tree generation that exists now. */
export function haulSaveCheckpoint(world, treeId, bridgeId) {
  return {inventory: inventoryLedger(world.inventory), instances: structuredClone(world.inventory.instances ?? []),
    bridge: structuredClone(world.workshop.upgrades[bridgeId] ?? null),
    tree: structuredClone(world.forestry.slots[treeId] ?? null)};
}
export function compareHaulSaveCheckpoint(actual, expected) {
  const missing = ['bridge', 'tree'].flatMap(field =>
    ['actual', 'expected'].filter(side => (side === 'actual' ? actual : expected)[field] == null).map(side => `${side}.${field}`));
  const differences = ['inventory', 'instances', 'bridge', 'tree']
    .filter(field => stableJson(actual[field]) !== stableJson(expected[field]))
    .map(field => ({field, expected: expected[field], actual: actual[field]}));
  return {matches: missing.length === 0 && differences.length === 0, missing, differences};
}
export function assertInventoryDeltas(before, after, deltas, label) {
  const expected = inventoryLedger(before);
  for (const {identity, delta} of deltas) {
    const key = stableJson(itemIdentity(identity));
    expected[key] = (expected[key] ?? 0) + delta;
    assert.ok(expected[key] >= 0, `${label}: expected debit has a source`);
    if (!expected[key]) delete expected[key];
  }
  assert.deepEqual(inventoryLedger(after), Object.fromEntries(Object.entries(expected).sort(([a], [b]) => a.localeCompare(b))), label);
  assert.deepEqual(after.instances ?? [], before.instances ?? [], `${label}: unrelated owned items remain unchanged`);
}
