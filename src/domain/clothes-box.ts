import {canPrint,prints,type Print,boxItems,CLOTHES_BOX,collections,dyes,customizableById,garmentFinish,garments} from '../content/garments.ts';
import type {Collection,Dye} from '../content/garments.ts';
import {STARTER_WEAR} from '../content/wardrobe.ts';
import {inventoryTransaction,validateInventory,type InventoryState} from './inventory.ts';
import {itemProperties} from './item-properties.ts';
import {canonicalInstances,withItemLocation,type OwnedItem} from './owned-items.ts';

export type ClothesBoxIntent =
  | {kind:'outfit';style:Collection}
  | {kind:'take';definitionId:string}
  | {kind:'dye';instanceId:string;dye:Dye}
  | {kind:'print';instanceId:string;print:Print}
  | {kind:'trim'|'effects';instanceId:string;show:boolean};

function take(items:OwnedItem[],definitionId:string,now:number) {
  const template=boxItems.find(g=>g.definitionId===definitionId);
  const owned=items.find(i=>i.definitionId===definitionId);
  if(owned)return owned;
  if(!template)throw new Error('衣箱中没有这件衣服。');
  const entry:OwnedItem={instanceId:'box-'+definitionId,definitionId,blueprintId:CLOTHES_BOX,
    createdAt:now,rarityId:template.rarityId,traits:template.traits.map(id=>({id,value:1})),
    location:{kind:'inventory'}};
  items.push(entry);
  return entry;
}

/** A named set and the single-piece buttons consume the same finite contents.
 * Resolve each slot against a detached ledger, then validate and commit once. */
export function useClothesBox(inventory:InventoryState,intent:ClothesBoxIntent,now:number) {
  const next=inventoryTransaction(inventory,[]),items=next.instances??[];
  let message:string;
  if(intent.kind==='take'||intent.kind==='outfit'){
    const targets=intent.kind==='take'?boxItems.filter(g=>g.definitionId===intent.definitionId):
      intent.style==='starter'?STARTER_WEAR:garments.filter(g=>g.style===intent.style);
    if(!targets.length)throw new Error('衣箱中没有这件衣服。');
    for(const target of targets){
      const item=take(items,target.definitionId,now);
      const previous=items.find(i=>i.location.kind==='mounted'&&i.location.hostId==='player'&&i.location.slotId===target.slotId);
      if(item===previous)continue;
      if(item.location.kind!=='inventory')throw new Error('这件衣物不在随身衣箱里。');
      if(previous)items[items.indexOf(previous)]=withItemLocation(previous,{kind:'inventory'});
      items[items.indexOf(item)]=withItemLocation(item,{kind:'mounted',hostId:'player',slotId:target.slotId});
    }
    message='已换上'+(intent.kind==='take'?targets[0].name:collections[intent.style])+'。';
  }else{
    const item=items.find(i=>i.instanceId===intent.instanceId);
    const garment=item&&customizableById.get(item.definitionId);
    if(!item||!garment||item.location.kind!=='mounted'||item.location.hostId!=='player'||item.location.slotId!==garment.slotId)
      throw new Error('先穿上要整理的衣物。');
    const {rarityId,traits}=itemProperties(item);
    if(intent.kind==='dye'){
      if(!Object.hasOwn(dyes,intent.dye))throw new Error('没有这种染色。');
      item.dye=intent.dye;
      message=garment.name+' · '+dyes[intent.dye].name;
    }else if(intent.kind==='print'){
      if(!canPrint(garment.slot,garment.style)||!Object.hasOwn(prints,intent.print))throw new Error('这件衣物不能用这种织纹。');
      item.print=intent.print;
      message=garment.name+' · '+prints[intent.print];
    }else if(intent.kind==='trim'){
      if(!garment.attachment||!garmentFinish(rarityId).attachment)throw new Error('这件衣物没有挂件。');
      item.hideTrim=!intent.show;message=(intent.show?'戴上':'收起')+garment.attachment+'。';
    }else{
      if(!traits.length||garment.style==='starter')throw new Error('这件衣物没有花样。');
      item.quiet=!intent.show;message=intent.show?'恢复衣物特效。':'暂停衣物特效。';
    }
  }
  next.instances=canonicalInstances(items);
  validateInventory(next);
  return {inventory:next,message};
}
