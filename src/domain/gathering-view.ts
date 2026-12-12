import {travelAccess} from '../world/regions.ts';
import {carryAdditionReason} from './carrying.ts';
import { inventoryTypeCount } from './inventory.ts';
import type { GatheringHost, GatherActionView } from './gathering.ts';
import { gatheringBusy, gatheringReason, canInteract, hostResourceReason,gatheringWorkPoint,gatherAtPatch } from './gathering.ts';
import type { GatheringRegistry } from './gathering-registry.ts';
import type { Collider } from '../world/layout.ts';
export type GatheringTargetView = {
  id: string; title: string; tag: string; detail: string; status: string; distance: number;
  reward: string; reason: string; actions: { id: 'gather' | 'cancel-gather'; label: string; enabled: boolean }[];
};
export type GatheringSnapshot = {
  inventory: { typeId: string; name: string; icon: string; quantity: number }[];
  action: GatherActionView | null; selectedTarget: GatheringTargetView | null;
};
export function gatheringSnapshot(host: GatheringHost, registry: GatheringRegistry, blockers: Collider[]): GatheringSnapshot {
  const s = host.selected ? registry.sources.get(host.selected) : undefined;
  let selectedTarget: GatheringTargetView | null = null;
  if (s) {
    const d = registry.definitions.get(s.definitionId)!, life = host.gathering.sources[s.sourceId];
    const point=gatheringWorkPoint(gatherAtPatch(s,host));
    const distance = Math.hypot(host.player.x - point.x, host.player.z - point.z), reason = gatheringReason(host, s);
    const busyHere = gatheringBusy(host.gathering) && host.gathering.action?.sourceId === s.sourceId;
    const near = distance <= d.range && canInteract(host.player, point, blockers,travelAccess(host));
    const collect=d.motionTag==='gather.pickup'?'捡起':d.motionTag==='gather.pluck'?'采蘑菇':'采集';
    const capacityReason=near&&!busyHere?carryAdditionReason(host.inventory,{itemId:d.itemId,qualityId:d.qualityId},d.yieldPerUnit):'';
    selectedTarget = { id: s.sourceId, title: s.displayName ?? d.name, tag: s.hostLabel ? `${s.hostLabel} · 林间物产` : '林间物产', detail: s.placement === 'mushroom-circle' ? `沿着${s.hostLabel}长了一圈。选一簇采下，整圈共收 ${d.yieldPerUnit} 份。` : d.description,
      status: hostResourceReason(host,s) ? '宿主暂不提供物产' : life.remaining > 0 ? '可以采集' : '已经采空', distance, reward: `${d.yieldPerUnit} 份${registry.items.get(d.itemId)!.name}`,
      reason: hostResourceReason(host,s) || (life.remaining === 0 ? '暂时没有可采的物产，继续去林间走走吧。' : reason||capacityReason),
      actions: busyHere ? [{ id: 'cancel-gather', label: '取消采集', enabled: true }] : [{ id: 'gather', label: near ? collect : '走近'+collect, enabled: !reason&&!capacityReason }],
    };
  }
  const a = host.gathering.action;
  return {
    inventory: [...registry.catalog.types.values()].filter(type => type.resourceLine !== 'structure-wood' && [...registry.items.values()].some(item => item.typeId === type.typeId && item.status === 'active')).map(type => ({ typeId: type.typeId, name: type.name, icon: [...registry.items.values()].find(item => item.typeId === type.typeId)!.icon, quantity: inventoryTypeCount(host.inventory, type.typeId, registry.catalog) })),
    action: a ? { actionId: a.actionId, actorId: a.actorId, sourceId: a.sourceId, motionTag: a.motionTag, targetAnchor: { ...a.targetAnchor }, phase: a.phase, progress: a.progress } : null,
    selectedTarget,
  };
}
