import type * as THREE from 'three';
import type {ExpeditionId, ExpeditionResourceSite, ExpeditionTree} from '../content/forest-expedition.ts';
import {mountBerrySource} from './expedition-berry-work.ts';
import {mountExpeditionGoods} from './expedition-goods-sources.ts';
import {BIRCH_SAP_MOUNT_HEIGHT, createBirchSapWork} from './expedition-sap-work.ts';
import type {BirchSapWork} from './expedition-sap-work.ts';
import type {createExpeditionVegetation} from './expedition-vegetation.ts';
import {V} from './expedition-vegetation-geometry.ts';
import type {Resources} from './resources.ts';

export {expeditionGatherVisual} from './expedition-goods.ts';

type Vegetation = ReturnType<typeof createExpeditionVegetation>;
const birchSapFixtures = new WeakMap<THREE.Group, BirchSapWork>();

export function birchSapSourceVisual(harvest: THREE.Group) {
  return birchSapFixtures.get(harvest);
}

/** Decorate exactly one registered source. Meshes inherit the shared outdoor lighting. */
export function populateExpeditionProduce(site: ExpeditionResourceSite, mapId: ExpeditionId, base: THREE.Group, harvest: THREE.Group,
  host: ExpeditionTree | undefined, vegetation: Vegetation, resources: Resources) {
  if (site.role === 'tree-fruit') return !!host && mountBerrySource(base,harvest,site,host,vegetation,resources);
  if (site.role === 'sap') {
    if (!host) return false;
    const approach = V(site.x, site.y, site.z);
    const surface = vegetation.trunkSurface(host, approach, BIRCH_SAP_MOUNT_HEIGHT);
    if (!surface) return false;
    const outward = V(site.x - host.x, 0, site.z - host.z).normalize();
    const fixture = createBirchSapWork(resources, harvest.worldToLocal(surface), outward);
    harvest.add(fixture.root);
    birchSapFixtures.set(harvest, fixture);
    return true;
  }
  return mountExpeditionGoods(site,mapId,base,harvest,host,vegetation,resources);
}
