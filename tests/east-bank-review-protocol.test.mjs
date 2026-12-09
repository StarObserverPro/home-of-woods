import test from 'node:test';
import assert from 'node:assert/strict';
import {createEntryMonitor, driveRuntime, routeGuard, assertInventoryDeltas} from '../tools/verification/east-bank-support.mjs';
import {FLOW_CASES, CASE_FRAMES, CASE_CHECKPOINTS, coverage, assertCoverage} from '../tools/verification/east-bank-contract.mjs';

const entry = (phase, progress, extra = {}) => ({entry: {present: true, phase, progress, ...extra}, playable: false});

test('entry evidence separates a slow first frame from countdown; artwork never extends the stall budget', () => {
  const slow = createEntryMonitor();
  slow.observe(entry('world', 20), 0);
  slow.observe(entry('frame', 98, {artwork: 'golden-ridge'}), 15000);
  slow.observe(entry('frame', 98, {artwork: 'after-rain'}), 60000);
  slow.observe(entry('countdown', 100, {value: '3 秒'}), 62000);
  slow.observe({entry: {present: false}, resumeVisible: true, playable: false}, 66000);
  slow.observe({entry: {present: false}, resumeVisible: false, playable: true}, 67000);
  const stuck = createEntryMonitor();
  stuck.observe(entry('frame', 98, {artwork: 'a'}), 0);
  stuck.observe(entry('frame', 98, {artwork: 'b'}), 89000);
  assert.throws(() => stuck.observe(entry('frame', 98, {artwork: 'c'}), 90000), /no progress/);
});

test('entry remains bounded despite real phase changes and fails explicit loader errors immediately', () => {
  const budget = createEntryMonitor();
  budget.observe(entry('world', 20), 0); budget.observe(entry('forest', 70), 80000); budget.observe(entry('frame', 98), 150000);
  assert.throws(() => budget.observe(entry('countdown', 100), 180000), /total budget/);
  assert.throws(() => createEntryMonitor().observe(entry('error', 60, {error: 'missing required model'}), 10), /missing required model/);
  const countdown = createEntryMonitor(); countdown.observe(entry('countdown', 100, {value: '3 秒'}), 0);
  assert.throws(() => countdown.observe(entry('countdown', 100, {value: '1 秒'}), 15000), /countdown/);
  const resume = createEntryMonitor(); resume.observe({entry: {present: false}, resumeVisible: true}, 0);
  assert.throws(() => resume.observe({entry: {present: false}, resumeVisible: true}, 30000), /resume/);
});

test('fixed-step completion is checked after the final step, including movement while the evening clock is stopped', async () => {
  let position = 0, calls = 0;
  const trace = {};
  await driveRuntime({name: 'evening route', secondsPerStep: 5, maxSeconds: 240, trace,
    read: async () => ({player: {x: position, z: 0, moving: position < 240}, routeNodes: position < 240 ? 1 : 0,
      gameTime: 200, worldState: {clock: {speed: 0}, route: position < 240 ? [{x: 240, z: 0}] : []}}),
    advance: async seconds => { assert.equal(seconds, 5); calls++; position += seconds; },
    complete: state => state.routeNodes === 0 && !state.player.moving, guard: routeGuard({x: 240, z: 0}),
  });
  assert.equal(calls, 48); assert.equal(trace.requestedSeconds, 240); assert.equal(trace.steps.length, 49);
  assert.equal(trace.status, 'passed'); assert.ok(trace.steps.every(step => step.gameTime === 200));
});

test('an unfinished or cancelled route cannot consume extra time or be accepted as arrival', async () => {
  let calls = 0;
  await assert.rejects(driveRuntime({name: 'stalled', maxSeconds: 4,
    read: async () => ({player: {x: 0, z: 0}, routeNodes: 1}), complete: () => false,
    advance: async () => { calls++; },
  }), /within 4/);
  assert.equal(calls, 2);
  assert.throws(() => routeGuard({x: 10, z: 0})({player: {x: 0, z: 0, moving: false}, routeNodes: 0}), /ended before/);
  let advanced = false, ready = false;
  await driveRuntime({name: 'camera handoff', maxSeconds: 2,
    read: async () => ({player: {x: 0, z: 0}, sceneSpace: {outdoorCamera: {overlook: {groundReady: ready}}}}),
    complete: () => advanced, waitForGround: async () => { ready = true; },
    advance: async () => { assert.ok(ready); advanced = true; },
  });
});

test('inventory deltas preserve unrelated items and regional provenance rather than only comparing totals', () => {
  const log = {itemId: 'wood', qualityId: 'ordinary', harvest: {treeId: 'east-tree', batchId: 'batch-1', regionId: 'east-woodland'}, transport: {kind: 'ground', x: 60, z: 50}};
  const carried = {...log, transport: {kind: 'carried'}};
  const before = {stacks: [{...log, quantity: 3}, {itemId: 'mushroom', qualityId: 'ordinary', quantity: 2}]};
  const after = {stacks: [{...log, quantity: 2}, {...carried, quantity: 1}, before.stacks[1]]};
  const deltas = [{identity: log, delta: -1}, {identity: carried, delta: 1}];
  assertInventoryDeltas(before, after, deltas, 'one-log pickup');
  assert.throws(() => assertInventoryDeltas(before, {stacks: after.stacks.slice(0, 2)}, deltas, 'lost other item'));
  assert.throws(() => assertInventoryDeltas(before, {stacks: after.stacks.map(stack => stack.transport?.kind === 'carried'
    ? {...stack, harvest: {...stack.harvest, regionId: 'home-woodland'}} : stack)}, deltas, 'lost provenance'));
});

test('coverage requires named restore checkpoints and independent cases, even when all expected pictures exist', () => {
  assert.deepEqual(FLOW_CASES.haul, ['haul-and-reload']); assert.equal(coverage.mobile.caseCount, 2);
  const cases = FLOW_CASES.haul.map(id => ({id, status: 'passed', checkpoints: [...CASE_CHECKPOINTS[id]], frames: CASE_FRAMES[id].map(name => ({name}))}));
  const evidence = {cases, frames: cases.flatMap(value => value.frames)};
  assertCoverage('haul', evidence);
  cases[0].checkpoints.pop();
  assert.throws(() => assertCoverage('haul', evidence), /behavioral checkpoints/);
  const mobile = {cases: [{id: 'mobile-portrait', status: 'passed', frames: CASE_FRAMES['mobile-portrait'].map(name => ({name})), checkpoints: CASE_CHECKPOINTS['mobile-portrait']}], frames: []};
  assert.throws(() => assertCoverage('mobile', mobile), /Every selected case/);
});

test('the browser fixtures are valid current saves and preserve the production bridge and felling prerequisites', async () => {
  const {createEastBankFixture} = await import('../tools/verification/east-bank-fixture.mjs');
  const {createSaveContext} = await import('../src/domain/save-context.ts');
  const {serializeWorldSave, prepareWorldSave} = await import('../src/domain/world-save.ts');
  const {beginUpgrade} = await import('../src/domain/upgrades.ts');
  const {advanceWorkshop} = await import('../src/domain/workshop.ts');
  const {makeTrees, makeColliders} = await import('../src/world/layout.ts');
  const {startChop} = await import('../src/domain/forestry.ts');
  const context = createSaveContext(), trees = makeTrees(), colliders = makeColliders(trees);
  for (const kind of ['bridge', 'gather', 'felling']) {
    const {state, fixture} = createEastBankFixture(kind);
    const restored = await prepareWorldSave(await serializeWorldSave(state, context, {sequence: 1, savedAt: 0}), context);
    assert.equal(restored.decision, 'restored', kind + ': the real current save contract accepts the fixture');
    if (kind === 'bridge') {
      const before = structuredClone(state.inventory); beginUpgrade(state, 'creek-bridge');
      state.time = state.workshop.job.startedAt + state.workshop.job.durationSeconds; advanceWorkshop(state);
      assertInventoryDeltas(before, state.inventory, fixture.bridgeCosts.map(cost => ({identity: cost.identity, delta: -cost.quantity})), 'Actual bridge debit');
    } else {
      assert.equal(state.workshop.upgrades['creek-bridge'].level, fixture.bridgeLevel);
      if (kind === 'gather') assert.ok(fixture.reward.itemId && fixture.reward.quantity > 0 && state.gathering.sources[fixture.sourceId]);
      else assert.equal(startChop(structuredClone(state), trees.find(tree => tree.id === fixture.treeId), colliders).ok, true);
    }
  }
});
