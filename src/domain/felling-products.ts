import { FORESTRY } from '../content/forestry.ts';
import { WEATHER_RULES } from '../content/weather.ts';
import type { Point } from '../content/world.ts';
import type { Tree, Collider } from '../world/layout.ts';
import { regionAt } from '../world/regions.ts';
import type { TravelAccess } from '../world/regions.ts';
import type { ChopAction } from './forestry.ts';
import { inventoryTransaction, woodBatch } from './inventory.ts';
import type { InventoryState } from './inventory.ts';
import { canWalkSegment, findPath } from './navigation.ts';

/** Straight upper limbs are separate from the low branches available on a standing tree. */
export function crownYield(tree:Tree, logs:number) {
  return logs>1 ? FORESTRY.crown.large :
    tree.kind==='broadleaf' ? FORESTRY.crown.spreading : FORESTRY.crown.small;
}

function pileSites(tree:Tree, direction:Point) {
  const point=(distance:number)=>({
    x:tree.x + direction.x*distance, z:tree.z + direction.z*distance,
  });
  const offsets=FORESTRY.pileOffsets;
  return {logs:point(offsets.logs), branches:point(offsets.branches), scraps:point(offsets.scraps)};
}

/** Check the actual route around the stump and along the cleared fall corridor before reserving. */
export function pilesReachable(tree:Tree, stand:Point, direction:Point, blockers:Collider[], access:TravelAccess) {
  const sites=pileSites(tree,direction);
  return canWalkSegment(sites.logs,sites.branches,blockers,access)
    && canWalkSegment(sites.branches,sites.scraps,blockers,access)
    && findPath(stand,sites.logs,blockers,access).length>0;
}

/** The log debt, two optional by-products and their wetness enter the same inventory revision. */
export function fellInventory(inventory:InventoryState, tree:Tree, action:ChopAction, direction:Point) {
  const sites=pileSites(tree,direction), crown=crownYield(tree,action.yield);
  const ground=(point:Point)=>({kind:'ground', ...point});
  const woodCondition={moisture:WEATHER_RULES.freshMoisture, snow:0};
  const harvest={batchId:action.id, treeId:tree.id, regionId:tree.regionId??regionAt(tree.x,tree.z)??'home-woodland'};
  const trimmings={cutBatch:action.id, cutTree:tree.id, qualityId:action.reward.qualityId, woodCondition};
  return inventoryTransaction(inventory,[
    {...action.reward, harvest, woodCondition, transport:ground(sites.logs), delta:action.yield},
    {...trimmings, itemId:'branch', wood:woodBatch({...FORESTRY.limb}), transport:ground(sites.branches), delta:crown.branches},
    {...trimmings, itemId:'scrap-fuel', transport:ground(sites.scraps), delta:crown.scraps},
  ]);
}
