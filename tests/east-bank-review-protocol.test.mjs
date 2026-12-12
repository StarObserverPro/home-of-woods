import test from 'node:test';
import assert from 'node:assert/strict';
import {createEntryMonitor, driveRuntime, routeGuard, assertInventoryDeltas,
  haulSaveCheckpoint, compareHaulSaveCheckpoint} from '../tools/verification/east-bank-support.mjs';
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

test('partial delivery saves the regenerated tree and remaining harvest together, rejecting stale generations and altered provenance', async () => {
  const {createEastBankFixture} = await import('../tools/verification/east-bank-fixture.mjs');
  const {createSaveContext} = await import('../src/domain/save-context.ts');
  const {serializeWorldSave, prepareWorldSave} = await import('../src/domain/world-save.ts');
  const {makeTrees, makeColliders} = await import('../src/world/layout.ts');
  const {startChop, advanceForestry} = await import('../src/domain/forestry.ts');
  const {approachGround, groundId, changeCarrying, carriedStacks} = await import('../src/domain/carrying.ts');
  const {canWalkSegment} = await import('../src/domain/navigation.ts');
  const {travelAccess} = await import('../src/world/regions.ts');
  const {stackKey} = await import('../src/domain/inventory.ts');
  const {pendingHarvest} = await import('../src/domain/harvest.ts');
  const {FORESTRY} = await import('../src/content/forestry.ts');
  const {CREEK_BRIDGE} = await import('../src/content/regions.ts');
  const {CAMP_PROPS} = await import('../src/content/scene-props.ts');
  const {state, fixture} = createEastBankFixture('felling'), treeId = fixture.treeId;
  const trees = makeTrees(), byId = new Map(trees.map(tree => [tree.id, tree])), blockers = makeColliders(trees);
  assert.equal(startChop(state, byId.get(treeId), blockers).ok, true);
  state.time += FORESTRY.chopSeconds + FORESTRY.fallSeconds + .01; advanceForestry(state, byId);
  const stump = structuredClone(state.forestry.slots[treeId]); assert.equal(stump.status, 'stump');
  const harvested = state.inventory.stacks.find(stack => stack.harvest?.treeId === treeId), quantity = harvested.quantity;
  assert.ok(quantity > 1);
  const light = state.inventory.stacks.filter(stack => stack.cutBatch === stump.actionId);
  assert.deepEqual(light.map(stack => stack.itemId).sort(), ['branch', 'scrap-fuel']);
  assert.ok(light.every(stack => stack.cutTree === treeId && stack.transport.kind === 'ground'));
  const before = structuredClone(state.inventory);
  changeCarrying(state, {kind: 'take', key: stackKey(harvested), quantity: 1}, blockers);
  assert.deepEqual(state.inventory, before, 'The log lies beyond the stump, out of reach from the cutting stand');
  approachGround(state, groundId(harvested), blockers);
  assert.ok(state.route.length);
  for(const point of state.route) {
    assert.ok(canWalkSegment(state.player, point, blockers, travelAccess(state)));
    Object.assign(state.player, point);
  }
  state.route = [];
  changeCarrying(state, {kind: 'take', key: stackKey(harvested), quantity: 1}, blockers);
  assert.equal(carriedStacks(state.inventory).reduce((sum, stack) => sum + stack.quantity, 0), 1);
  // The carrying player is still inside the tree's simulation radius when its due time passes.
  state.time = stump.regrowAt + .1; advanceForestry(state, byId);
  const sapling = state.forestry.slots[treeId];
  assert.equal(sapling.status, 'sapling'); assert.equal(sapling.generation, stump.generation + 1);
  assert.equal(sapling.bornAt, stump.regrowAt); assert.equal(sapling.maturesAt, sapling.bornAt + FORESTRY.saplingSeconds);
  assert.equal(pendingHarvest(state.inventory, 'east-woodland'), quantity, 'Regrowth leaves the original harvest obligation intact');
  state.player = {x: CAMP_PROPS.logs.x - 3.3, z: CAMP_PROPS.logs.z + 1, facing: 0, moving: false};
  changeCarrying(state, {kind: 'store'}, blockers);
  assert.equal(carriedStacks(state.inventory).length, 0);
  assert.equal(pendingHarvest(state.inventory, 'east-woodland'), quantity - 1);
  const remaining = state.inventory.stacks.find(stack => stack.harvest?.treeId === treeId);
  assert.deepEqual(state.inventory.stacks.filter(stack => stack.cutBatch === stump.actionId), light);
  assert.equal(remaining.harvest.batchId, stump.actionId); assert.equal(remaining.transport.kind, 'ground');
  const expected = haulSaveCheckpoint(state, treeId, CREEK_BRIDGE.id), context = createSaveContext();
  const raw = await serializeWorldSave(state, context, {sequence: 7, savedAt: 1}), saved = JSON.parse(raw);
  assert.equal(saved.sequence, 7);
  assert.notEqual(saved.world.forestry.slots[treeId].status, 'stump', 'The former fixed-stump predicate rejects this valid save');
  assert.equal(compareHaulSaveCheckpoint(haulSaveCheckpoint(saved.world, treeId, CREEK_BRIDGE.id), expected).matches, true);
  const restored = await prepareWorldSave(raw, context); assert.equal(restored.decision, 'restored');
  assert.equal(compareHaulSaveCheckpoint(haulSaveCheckpoint(restored.value, treeId, CREEK_BRIDGE.id), expected).matches, true);
  const wrongGeneration = structuredClone(restored.value);
  wrongGeneration.forestry.slots[treeId].generation = stump.generation;
  wrongGeneration.forestry.slots[treeId].individualId = stump.individualId;
  const generationDifference = compareHaulSaveCheckpoint(haulSaveCheckpoint(wrongGeneration, treeId, CREEK_BRIDGE.id), expected);
  assert.equal(generationDifference.matches, false); assert.deepEqual(generationDifference.differences.map(value => value.field), ['tree']);
  const wrongSource = structuredClone(restored.value);
  wrongSource.inventory.stacks.find(stack => stack.harvest?.treeId === treeId).harvest.regionId = 'home-woodland';
  const sourceDifference = compareHaulSaveCheckpoint(haulSaveCheckpoint(wrongSource, treeId, CREEK_BRIDGE.id), expected);
  assert.equal(sourceDifference.matches, false); assert.deepEqual(sourceDifference.differences.map(value => value.field), ['inventory']);
  for (const field of ['bridge', 'tree']) {
    const missing = structuredClone(expected); missing[field] = null;
    assert.equal(compareHaulSaveCheckpoint(missing, expected).matches, false);
    const bothMissing = compareHaulSaveCheckpoint(missing, missing);
    assert.equal(bothMissing.matches, false); assert.deepEqual(bothMissing.missing, [`actual.${field}`, `expected.${field}`]);
  }
});
