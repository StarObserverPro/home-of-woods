// Setup only: the browser serializes this state before entering the actual game.
import {createStarterState} from '../../src/domain/state.ts';
import {inventoryTransaction} from '../../src/domain/inventory.ts';
import {CREEK_BRIDGE} from '../../src/content/regions.ts';
import {findUpgradeProfile} from '../../src/content/upgrades.ts';
import {ITEM_CATALOG} from '../../src/domain/item-catalog.ts';
import {beginUpgrade} from '../../src/domain/upgrades.ts';
import {advanceWorkshop} from '../../src/domain/workshop.ts';
import {makeTrees, makeColliders} from '../../src/world/layout.ts';
import {canStand} from '../../src/domain/navigation.ts';
import {travelAccess} from '../../src/world/regions.ts';
import {createGatheringRegistry} from '../../src/domain/gathering-registry.ts';
import {RUNTIME_MODELS} from '../../src/content/assets.ts';
import {interactionRoute} from '../../src/domain/gathering.ts';
import {canFellTree, volumePoints, startChop} from '../../src/domain/forestry.ts';
import {fellingStandCandidates} from '../../src/world/tree-felling-space.ts';

export function createEastBankFixture(kind) {
  if (!['bridge', 'gather', 'felling'].includes(kind)) throw Error('Unknown east-bank fixture: ' + kind);
  const path = findUpgradeProfile(CREEK_BRIDGE.id).paths[0];
  const costs = path.materials.map(material => {
    const item = [...ITEM_CATALOG.items.values()].find(item => item.typeId === material.typeId && item.status === 'active');
    if (!item) throw Error('No active fixture material for ' + material.typeId);
    return {identity: {itemId: item.itemId, qualityId: item.defaultQualityId}, quantity: material.quantity};
  });
  const state = createStarterState(); state.clock.speed = 12;
  state.player = {...CREEK_BRIDGE.stand, facing: 0, moving: false}; state.selected = CREEK_BRIDGE.id;
  state.inventory = inventoryTransaction(state.inventory, costs.map(cost => ({...cost.identity, delta: cost.quantity})));
  const fixture = {kind, seed: state.seed, bridgeCosts: costs, bridgeLevel: path.toLevel};
  if (kind !== 'bridge') {
    beginUpgrade(state, CREEK_BRIDGE.id); state.time = path.durationSeconds; advanceWorkshop(state);
    if (state.workshop.upgrades[CREEK_BRIDGE.id]?.level !== path.toLevel) throw Error('Fixture bridge construction did not complete');
    const trees = makeTrees(), colliders = makeColliders(trees);
    if (kind === 'gather') {
      const registry = createGatheringRegistry({assetIds: RUNTIME_MODELS.map(asset => asset.assetId)});
      const source = [...registry.sources.values()].find(source => source.region === 'east-woodland' && source.definitionId === 'forage.mushroom-cluster');
      if (!source) throw Error('No eastern gathering source');
      const route = interactionRoute(state, source, registry, colliders);
      if (!route.reachable) throw Error('Eastern source unreachable');
      Object.assign(state.player, route.route.at(-1)); state.selected = source.sourceId;
      const definition = registry.definitions.get(source.definitionId);
      fixture.sourceId = source.sourceId;
      fixture.reward = {itemId: definition.itemId, qualityId: definition.qualityId, quantity: definition.yieldPerUnit};
    } else {
      const tree = trees.find(tree => tree.regionId === 'east-woodland' && canFellTree(tree) && volumePoints(tree) > 1);
      if (!tree) throw Error('No eastern tree supports partial delivery');
      state.selected = tree.id;
      const stand = fellingStandCandidates(tree, 0).find(point => {
        if (!canStand(point, colliders, undefined, travelAccess(state))) return false;
        const trial = structuredClone(state); trial.player = {...point, facing: 0, moving: false};
        return startChop(trial, tree, colliders).ok;
      });
      if (!stand) throw Error('No legal eastern felling stand');
      Object.assign(state.player, stand); fixture.treeId = tree.id;
    }
  }
  return {state, fixture};
}
