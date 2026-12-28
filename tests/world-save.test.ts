import test from 'node:test';
import assert from 'node:assert/strict';
import { createStarterState, createState } from '../src/domain/state.ts';
import { campWithExpedition, openCampExpedition } from '../src/domain/camp-expedition.ts';
import type { GameState } from '../src/domain/state.ts';
import { createSaveContext } from '../src/domain/save-context.ts';
import { prepareWorldSave, serializeWorldSave } from '../src/domain/world-save.ts';
import { saveDigest } from '../src/domain/save-digest.ts';
import { createSaveController } from '../src/app/save-controller.ts';
import { MemorySaveStore } from './memory-save-store.ts';
import { inventoryCandidate, inventoryCount } from '../src/domain/inventory.ts';
import { createGatheringRegistry } from '../src/domain/gathering-registry.ts';
import { beginGather, synchronizeGatheringHosts } from '../src/domain/gathering.ts';
import { advancePlayerGather } from '../src/app/player-actions.ts';
import { canFellTree, startChop, advanceForestry, chopRange } from '../src/domain/forestry.ts';
import { makeTrees, makeColliders } from '../src/world/layout.ts';
import { RUNTIME_MODELS } from '../src/content/assets.ts';
import { GATHERABLES } from '../src/content/gatherables.ts';
import { FORESTRY } from '../src/content/forestry.ts';
import { canStand, canWalkSegment, move } from '../src/domain/navigation.ts';

const context = createSaveContext(), trees = makeTrees(), blockers = makeColliders(trees);
const meta = { sequence: 1, savedAt: 123.5 };
async function roundtrip(state: GameState, ctx = context) {
  const raw = await serializeWorldSave(state, ctx, meta), loaded = await prepareWorldSave(raw, ctx);
  assert.equal(loaded.decision, 'restored');
  if (loaded.decision !== 'restored' && loaded.decision !== 'migrated') throw new Error(loaded.diagnostics.join(';'));
  return loaded.value;
}
async function changed(raw: string, change: (saved: any) => void) {
  const saved = JSON.parse(raw); change(saved); const { checksum: ignored, ...core } = saved;
  return JSON.stringify({ ...core, checksum: await saveDigest(core) });
}
function nearTree() {
  const state = createState(), tree = trees.find(t=>canFellTree(t)&&t.regionId==='home-woodland')!;
  state.player.x = tree.x + chopRange(tree) - .1; state.player.z = tree.z; state.selected = tree.id;
  return { state, tree };
}

test('whole world roundtrip preserves paths, time, grades, quota and source identities', async () => {
  const state = createState(); state.time = 18.125; state.player.facing = -.8;
  state.route = [{ x: -35, z: 3 }, { x: -34, z: 3 }];
  state.inventory = inventoryCandidate(state.inventory, 'mushroom', 3, 'fine');
  state.inventory.stacks.unshift({ itemId: 'future.material', qualityId: 'future-quality', quantity: 4 });
  const loaded = await roundtrip(state);
  assert.equal(loaded.inventory.revision, 0);
  assert.deepEqual(loaded, { ...state, inventory: { ...state.inventory, revision: 0 } });
  const raw = await serializeWorldSave(loaded, context, meta);
  assert.equal((await prepareWorldSave(JSON.stringify(JSON.parse(raw), null, 2), context)).decision, 'restored');
});

test('world serialization captures before asynchronous hashing, never mixes two resource states', async () => {
  const state = createState(), encoding = serializeWorldSave(state, context, meta);
  state.inventory = inventoryCandidate(state.inventory, 'branch', 3, 'ordinary'); state.time = 50;
  const loaded = await prepareWorldSave(await encoding, context);
  assert.equal(loaded.decision, 'restored');
  if ('value' in loaded) { assert.equal(loaded.value.time, 0); assert.equal(inventoryCount(loaded.value.inventory, 'branch'), 0); }
});

test('a pending collection resumes its frozen result and settles once through repeated reloads', async () => {
  const registry = createGatheringRegistry({ assetIds: RUNTIME_MODELS.map(a => a.assetId), definitions: GATHERABLES.map(d => ({ ...d, durationSeconds: 2 })) });
  const ctx = createSaveContext(trees, registry), state = createState(), source = [...registry.sources.values()][0];
  state.player = { ...state.player, x: source.x - 1, z: source.z }; state.selected = source.sourceId;
  assert.ok(beginGather(state, source.sourceId, registry, blockers).ok);
  // Being one unit from a source is no longer an implicit guarantee of clear contact.
  // Complete the registered approach through real movement before timing the action.
  for(const target of [...state.route]){
    assert.equal(canWalkSegment(state.player,target,blockers),true);
    const next=move(state.player,target.x-state.player.x,target.z-state.player.z,blockers);
    assert.ok(Math.hypot(next.x-target.x,next.z-target.z)<1e-8,'the action stand is actually reachable');
    assert.equal(canStand(next,blockers),true);
    Object.assign(state.player,next);state.route.shift();
  }
  advancePlayerGather(state, registry, blockers); state.time = 1; advancePlayerGather(state, registry, blockers);
  const loaded = await roundtrip(state, ctx);
  assert.equal(loaded.gathering.action!.phase, 'performing'); assert.equal(loaded.gathering.action!.progress, .5);
  assert.equal(inventoryCount(loaded.inventory, 'branch'), 0);
  // Later catalog tuning does not change the already-started duration or reward.
  const newer = createGatheringRegistry({ assetIds: RUNTIME_MODELS.map(a => a.assetId), definitions: GATHERABLES.map(d => ({ ...d, durationSeconds: 9, yieldPerUnit: 99 })) });
  loaded.time = 2; assert.match(advancePlayerGather(loaded, newer, blockers)!, /3/);
  const again = await roundtrip(loaded, createSaveContext(trees, newer));
  assert.equal(inventoryCount(again.inventory, 'branch'), 3);
  assert.equal(again.gathering.sources[source.sourceId].remaining, 0);
  assert.equal(advancePlayerGather(again, newer, blockers), null);
  assert.equal(beginGather(again, source.sourceId, newer, blockers).ok, false);
  assert.equal(inventoryCount(again.inventory, 'branch'), 3);
});

test('approaching actions and routes resume without replenishing their resource pool', async () => {
  const state = createState(), source = [...context.registry.sources.values()][0]; state.selected = source.sourceId;
  assert.ok(beginGather(state, source.sourceId, context.registry, blockers).ok);
  assert.ok(state.route.length > 0);
  const loaded = await roundtrip(state);
  assert.deepEqual(loaded.route, state.route); assert.equal(loaded.gathering.action!.phase, 'approaching');
  assert.deepEqual(loaded.gathering.sources, state.gathering.sources);
});

test('reserved chopping, committed falling, stump and new generation restore without another wood award', async () => {
  const { state, tree } = nearTree(); assert.ok(startChop(state, tree).ok);
  state.time = FORESTRY.chopSeconds / 2;
  let loaded = await roundtrip(state); const cost = loaded.forestry.active!.cost;
  assert.equal(loaded.forestry.ledger.reserved, cost); assert.equal(inventoryCount(loaded.inventory, 'wood'), 0);
  loaded.time = FORESTRY.chopSeconds; advanceForestry(loaded, context.trees); synchronizeGatheringHosts(loaded, context.registry);
  loaded = await roundtrip(loaded);
  assert.equal(loaded.forestry.active!.phase, 'falling'); assert.equal(inventoryCount(loaded.inventory, 'wood'), cost);
  assert.equal(loaded.forestry.ledger.reserved, 0); assert.equal(loaded.forestry.ledger.used, cost);
  loaded.time += FORESTRY.fallSeconds + .01; advanceForestry(loaded, context.trees); synchronizeGatheringHosts(loaded, context.registry);
  loaded = await roundtrip(loaded); assert.equal(loaded.forestry.slots[tree.id].status, 'stump');
  loaded.time = loaded.forestry.slots[tree.id].regrowAt!; advanceForestry(loaded, context.trees); synchronizeGatheringHosts(loaded, context.registry);
  const sapling = await roundtrip(loaded);
  assert.equal(sapling.forestry.slots[tree.id].generation, 1); assert.equal(sapling.forestry.slots[tree.id].status, 'sapling');
  assert.equal(inventoryCount(sapling.inventory, 'wood'), cost);
  for (const source of context.registry.sources.values()) if (source.hostRef?.slotId === tree.id) {
    assert.equal(sapling.gathering.sources[source.sourceId].remaining, 0); assert.equal(sapling.gathering.sources[source.sourceId].hostAvailable, false);
  }
  advanceForestry(sapling, context.trees); assert.equal(inventoryCount(sapling.inventory, 'wood'), cost);
});

test('invalid structures, checksums and cross-slice contradictions protect the exact raw data', async () => {
  const original = await serializeWorldSave(createState(), context, meta), treeId = context.trees.keys().next().value!, sourceId = context.registry.sources.keys().next().value!;
  const changes: ((saved: any) => void)[] = [
    saved => { saved.schemaVersion = 2; }, saved => { saved.layoutVersion = 'future'; },
    saved => { saved.world.future = 1; }, saved => { delete saved.world.gathering; },
    saved => { saved.world.time = -1; }, saved => { saved.world.seed++; },
    saved => { saved.world.forestry.ledger.reserved = 1; }, saved => { saved.world.forestry.ledger.used = 99; },
    saved => { saved.world.forestry.slots[treeId].individualId = 'wrong:g3'; },
    saved => { saved.world.gathering.sources[sourceId].remaining = 9; },
    saved => { saved.world.gathering.sources[sourceId].hostIndividualId = 'wrong:g0'; },
    saved => { saved.world.gathering.settled['gather-1'] = true; },
    saved => { saved.world.player.x = 9999; }, saved => { saved.world.route.push({ x: 1, z: 1, future: true }); },
    saved => { saved.world.selected = 'missing-target'; }, saved => { saved.world.inventory.stacks.push({ itemId: 'branch', qualityId: 'ordinary', quantity: .5 }); },
  ];
  const unsigned = JSON.parse(original); unsigned.world.time = 4;
  for (const raw of ['{bad JSON', JSON.stringify(unsigned), ...await Promise.all(changes.map(change => changed(original, change)))]) {
    const result = await prepareWorldSave(raw, context); assert.equal(result.decision, 'protected');
    if (result.decision === 'protected') assert.equal(result.raw, raw);
    assert.equal('value' in result, false);
  }
});

test('committed and uncommitted action markers cannot be interchanged to replay rewards', async () => {
  const { state, tree } = nearTree(); startChop(state, tree);
  const chopping = await serializeWorldSave(state, context, meta);
  const invalid = await changed(chopping, saved => { saved.world.forestry.completedActions.push(saved.world.forestry.active.id); });
  assert.equal((await prepareWorldSave(invalid, context)).decision, 'protected');
  state.time = FORESTRY.chopSeconds; advanceForestry(state, context.trees); synchronizeGatheringHosts(state, context.registry);
  const falling = await serializeWorldSave(state, context, meta);
  for (const change of [
    (s: any) => { s.world.forestry.completedActions = []; },
    (s: any) => { s.world.forestry.active.phase = 'chopping'; },
    (s: any) => { s.world.forestry.nextAction = 1; },
    (s: any) => { s.world.forestry.ledger.reserved = s.world.forestry.active.cost; },
  ]) assert.equal((await prepareWorldSave(await changed(falling, change), context)).decision, 'protected');
});

test('unusable records allow a writable new world and are never rotated into its backup', async () => {
  const old = '{"schemaVersion":0,"items":[]}';
  for (const records of [{ primary: old, backup: null }, { primary: '{damaged', backup: old }]) {
    const store = new MemorySaveStore(); store.records = { ...records };
    const controller = createSaveController(store, context);
    assert.equal(await controller.load(), null); assert.equal(controller.status().canSave, true);
    assert.equal(controller.status().canRestore, false); assert.equal(store.writes, 0);
    assert.equal(await controller.exportRaw('backup'), records.backup);
    const state = createStarterState(); state.inventory = inventoryCandidate(state.inventory, 'branch', 3, 'ordinary');
    store.failWrite = true; assert.equal(await controller.saveNow(state), false);
    assert.deepEqual(store.records, records); assert.equal(await controller.exportRaw('primary'), records.primary);
    store.failWrite = false; assert.equal(await controller.saveNow(state), true);
    const first = store.records.primary; assert.ok(first); assert.equal(store.records.backup, null);
    const next = createSaveController(store, context), loaded = await next.load(); assert.ok(loaded);
    assert.equal(inventoryCount(loaded.inventory, 'branch'), 3);
    assert.equal(await next.saveNow(loaded), true); assert.equal(store.records.backup, first);
  }
});

test('a stale tab cannot replace even unreadable records if another writer changed either slot', async () => {
  for (const slot of ['primary', 'backup'] as const) {
    const store = new MemorySaveStore(); store.records = { primary: 'old', backup: 'older' };
    const controller = createSaveController(store, context); await controller.load();
    store.records[slot] = await serializeWorldSave(createState(), context, meta);
    const before = { ...store.records };
    assert.equal(await controller.saveNow(createState()), false); assert.equal(controller.status().state, 'conflict');
    assert.deepEqual(store.records, before); assert.equal(store.writes, 0);
    assert.ok(await controller.reload()); assert.equal(controller.status().canSave, true);
  }
});

test('the latest valid checkpoint remains writable in the forest and becomes the first backup', async () => {
  const camp = createState(), forest = campWithExpedition(camp, openCampExpedition(camp), true);
  const earlier = await serializeWorldSave(camp, context, meta);
  const latest = await serializeWorldSave(forest, context, { ...meta, sequence: 3 });
  for (const records of [{ primary: latest, backup: '{bad' }, { primary: 'old', backup: latest }, { primary: earlier, backup: latest }]) {
    const store = new MemorySaveStore(); store.records = { ...records };
    const controller = createSaveController(store, context), loaded = await controller.load();
    assert.ok(loaded?.expedition?.active); assert.equal(controller.status().canSave, true);
    assert.equal(store.writes, 0); assert.equal(await controller.exportRaw('primary'), records.primary);
    assert.equal((await controller.load())?.expedition?.active, true);
    const returned = campWithExpedition(loaded, openCampExpedition(loaded), false);
    assert.equal(await controller.saveNow(returned), true);
    assert.equal(store.records.backup, latest); assert.equal(JSON.parse(store.records.primary!).sequence, 4);
    assert.equal((await controller.reload())?.expedition?.active, false);
    assert.equal((await controller.restoreValidCopy())?.expedition?.active, true);
  }
});

test('overlapping manual saves each persist the inventory captured at the time of the request', async () => {
  const store = new MemorySaveStore(), controller = createSaveController(store, context);
  await controller.load();
  const state = createState(), requests = [1, 2, 3].map(() => {
    state.inventory = inventoryCandidate(state.inventory, 'branch', 1, 'ordinary');
    return controller.saveNow(state);
  });
  state.inventory = inventoryCandidate(state.inventory, 'branch', 1, 'ordinary');
  assert.equal(await controller.flush(), true); assert.equal(store.writes, 3);
  assert.deepEqual(await Promise.all(requests), [true, true, true]);
  assert.equal(inventoryCount((await controller.reload())!.inventory, 'branch'), 3);
  assert.equal(inventoryCount((await controller.restoreValidCopy())!.inventory, 'branch'), 2);
});

test('two writers compare both records atomically; the loser cannot overwrite the winner or its backup', async () => {
  const store = new MemorySaveStore(), a = createSaveController(store, context), b = createSaveController(store, context);
  await Promise.all([a.load(), b.load()]);
  const left = createState(), right = createState(); left.time = 3; right.time = 7;
  const results = await Promise.all([a.saveNow(left), b.saveNow(right)]); assert.equal(results.filter(Boolean).length, 1);
  const loser = results[0] ? b : a; assert.equal(loser.status().state, 'conflict');
  const before = { ...store.records }; assert.equal(await loser.saveNow(createState()), false); assert.deepEqual(store.records, before);
  assert.ok(await loser.reload()); assert.equal(loser.status().canSave, true);
});

test('storage failure preserves both records and read failure never becomes a writable new game', async () => {
  const store = new MemorySaveStore(), controller = createSaveController(store, context); await controller.load();
  const state = createState(); assert.equal(await controller.saveNow(state), true);
  const before = { ...store.records }; store.failWrite = true; state.time = 2;
  assert.equal(await controller.saveNow(state), false); assert.deepEqual(store.records, before); assert.equal(controller.status().state, 'failed');
  store.failWrite = false; assert.equal(await controller.saveNow(state), true); assert.equal(store.records.backup, before.primary);
  const reader = new MemorySaveStore(); reader.failRead = true; const bad = createSaveController(reader, context);
  assert.equal(await bad.load(), null); assert.equal(bad.status().canSave, false); assert.equal(await bad.saveNow(createState()), false); assert.equal(reader.writes, 0);
  reader.failRead = false; await bad.reload(); assert.equal(await bad.saveNow(createState()), true);
});

test('invalid live state cannot overwrite a valid checkpoint and backups are immutable snapshots', async () => {
  const store = new MemorySaveStore(), controller = createSaveController(store, context); await controller.load();
  const state = createState(); await controller.saveNow(state); const before = { ...store.records };
  (state as any).future = 42; assert.equal(await controller.saveNow(state), false); assert.equal(controller.status().state, 'protected'); assert.deepEqual(store.records, before);
  const restored = await controller.restoreValidCopy(); assert.ok(restored); assert.equal(Object.hasOwn(restored, 'future'), false);
});

test('sparse arrays and non-finite runtime values cannot serialize into a corrupt new checkpoint', async () => {
  for (const change of [
    (state: GameState) => { state.visited.length = 2; },
    (state: GameState) => { state.route.length = 1; },
    (state: GameState) => { state.time = Infinity; },
    (state: GameState) => { state.forestry.slots[context.trees.keys().next().value!].bornAt = NaN; },
  ]) {
    const state = createState(); change(state);
    await assert.rejects(serializeWorldSave(state, context, meta));
  }
});

test('subsequent loads return independent copies of the latest committed checkpoint, including after a new world first saves', async () => {
  const store = new MemorySaveStore(), controller = createSaveController(store, context);
  assert.equal(await controller.load(), null);
  const state = createState(); state.time = 10; state.inventory = inventoryCandidate(state.inventory, 'branch', 3, 'ordinary');
  assert.equal(await controller.saveNow(state), true);
  const first = await controller.load(); assert.ok(first); assert.equal(first.time, 10); assert.equal(inventoryCount(first.inventory, 'branch'), 3);
  first.time = 999; first.inventory = inventoryCandidate(first.inventory, 'branch', 20, 'ordinary');
  const second = await controller.load(); assert.ok(second); assert.equal(second.time, 10); assert.equal(inventoryCount(second.inventory, 'branch'), 3);
  const reloaded = await controller.reload(); assert.ok(reloaded); reloaded.time = 500;
  assert.equal((await controller.load())!.time, 10);
  state.time = 11; await controller.saveNow(state); assert.equal((await controller.load())!.time, 11);
});

test('a chosen mushroom patch survives an action save but never becomes a second balance',async()=>{
  const state=createState(),s=[...context.registry.sources.values()].find(s=>s.placement==='mushroom-circle'&&s.region!=='east-woodland')!;
  const {x,y,z}=s.patches![2];
  state.selected=s.sourceId;state.gatherPatch={sourceId:s.sourceId,index:2};
  Object.assign(state.player,{x,z});
  assert.ok(beginGather(state,s.sourceId,context.registry,blockers).ok);
  advancePlayerGather(state,context.registry,blockers);
  const a=state.gathering.action!;
  assert.equal(a.phase,'performing');assert.deepEqual(a.targetAnchor,{x,y,z});
  const loaded=await roundtrip(state);
  assert.equal(loaded.gatherPatch,undefined);
  assert.deepEqual(loaded.gathering.action!.targetAnchor,{x,y,z});
  loaded.time+=a.durationSeconds+.01;
  for(let i=0;i<2;i++)advancePlayerGather(loaded,context.registry,blockers);
  assert.equal(loaded.gathering.action!.phase,'completed');
  assert.equal(inventoryCount(loaded.inventory,a.reward.itemId),a.reward.quantity);
  assert.equal(loaded.gathering.sources[s.sourceId].remaining,0);
  loaded.gatherPatch={sourceId:s.sourceId,index:0};
  assert.equal(beginGather(loaded,s.sourceId,context.registry,blockers).ok,false);
  state.gathering.action!.targetAnchor.x+=.01;
  await assert.rejects(()=>serializeWorldSave(state,context,meta),/挂点/);
});
