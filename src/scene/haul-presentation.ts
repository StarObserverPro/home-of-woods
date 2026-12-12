import * as THREE from 'three';
import {travelHeightAt} from '../world/traversal.ts';
import {CLOSED_ACCESS,chunkKey,chunkDistance} from '../world/regions.ts';
import type {TravelAccess} from '../world/regions.ts';
import type {Point} from '../content/world.ts';
import {WORLD_STREAMING} from '../content/regions.ts';
import {groundStacks,groundId} from '../domain/carrying.ts';
import {harvestBatchId} from '../domain/harvest.ts';
import {isRecord} from '../domain/inventory.ts';
import {transportLocation} from '../domain/transport-location.ts';
import type {InventoryStack,InventoryState} from '../domain/inventory.ts';
import type {Resources} from './resources.ts';
import type {Models} from './models.ts';
import {InteractionRegistry} from './interaction-registry.ts';
import {isExpeditionWorkItem} from '../content/expedition-work.ts';
import {createExpeditionWorkDrop} from './expedition-work-item.ts';
import {createWoodPile,isPileMaterial} from './wood-piles.ts';

/** One hit identity per inventory stack, even when a pile has several pieces. */
export function createHaulPresentation(r:Resources,models:Models){
  const group=new THREE.Group(),hits=new InteractionRegistry();group.name='haul-materials';
  const placed=new Map<string,{root:THREE.Group;layout:string;log?:THREE.Object3D;remove:()=>void}>();
  const pickMaterial=r.own(new THREE.MeshBasicMaterial({visible:false}));
  let signature='',maskedLog:string|null=null,previous:InventoryStack[]|undefined;

  function makeDrop(stack:InventoryStack,p:Point,height:(x:number,z:number)=>number){
    if(isPileMaterial(stack.itemId)){
      const root=createWoodPile(r,stack,p,height);
      if(stack.itemId!=='wood'||stack.quantity>1){
        // A short pole must remain tappable in grass. Bridge the crease between
        // two logs as well, so a tap on their shared centre cannot hit the soil.
        const pick=new THREE.Mesh(r.geometry('pile-pick',()=>new THREE.BoxGeometry(.86,.36,.61)),pickMaterial);
        pick.name='pile-pick';pick.position.y=.18;root.add(pick);
      }
      return root;
    }
    const root=new THREE.Group();
    const sourceId=isRecord(stack.expeditionOrigin)&&typeof stack.expeditionOrigin.sourceId==='string'?stack.expeditionOrigin.sourceId:undefined;
    if(isExpeditionWorkItem(stack.itemId)){
      root.add(createExpeditionWorkDrop(r,stack.itemId,{sourceId,wood:stack.wood?.spec??undefined}));
    }else{
      const template=models.templates.get(stack.itemId.includes('mushroom')?'mushrooms':'branches');
      if(template){
        const mesh=template.clone(true);root.add(mesh);
        const box=new THREE.Box3().setFromObject(mesh),size=box.getSize(new THREE.Vector3());
        const scale=1.1/Math.max(size.x,size.z,.01);mesh.scale.multiplyScalar(scale);mesh.position.y-=box.min.y*scale;
      }
    }
    root.position.set(p.x,height(p.x,p.z)+.025,p.z);
    root.traverse(o=>{if(o instanceof THREE.Mesh)o.castShadow=o.receiveShadow=true;});
    return root;
  }

  return {group,hits,
    update(inventory:InventoryState,player?:Point,access:TravelAccess=CLOSED_ACCESS,sortingId?:string){
      const links=access.openLinks.join(',');
      const next=`${inventory.revision}:${player?chunkKey(player):'all'}:${links}:${sortingId??''}`;
      if(signature===next&&previous===inventory.stacks)return;
      signature=next;previous=inventory.stacks;
      const live=new Set<string>(),slots=new Map<string,number>();
      const height=(x:number,z:number)=>travelHeightAt(x,z,access);
      for(const stack of groundStacks(inventory)){
        if(sortingId&&harvestBatchId(stack)===sortingId)continue;
        const id=groundId(stack),p=transportLocation(stack)! as Point;
        if(player&&chunkDistance(chunkKey(p),player)>WORLD_STREAMING.detailRelease)continue;
        live.add(id);
        const spot=`${p.x},${p.z}`,index=slots.get(spot)??0;slots.set(spot,index+1);
        const entry=placed.get(id),layout=`${stack.quantity}:${index}:${links}`;
        if(entry?.layout===layout)continue;
        entry?.remove();
        // Sorting already gives each pile a distinct point. Fan out only repeated manual drops.
        const center=index?{x:p.x+Math.trunc(index/3)*.48,z:p.z+(index%3===1?.64:index%3===2?-.64:0)}:p;
        const root=makeDrop(stack,center,height);root.name=id;
        const log=stack.itemId==='wood'?root.getObjectsByProperty('name','camp-haul-log').at(-1):undefined;
        if(log&&id===maskedLog)log.visible=false;
        group.add(root);
        const unregister=hits.register(root,id);
        placed.set(id,{root,layout,log,remove(){unregister();root.removeFromParent();}});
      }
      for(const [id,entry] of placed)if(!live.has(id)){entry.remove();placed.delete(id);}
    },
    point(id:string){const p=placed.get(id)?.root.position;return p?{x:p.x,z:p.z}:null;},
    logPlacement(id:string){
      const log=placed.get(id)?.log;
      if(!log)return null;
      log.updateWorldMatrix(true,false);
      return log.matrixWorld.clone();
    },
    maskLog(id:string|null){
      if(maskedLog===id)return;
      const prior=maskedLog?placed.get(maskedLog)?.log:undefined;
      if(prior)prior.visible=true;
      maskedLog=id;
      const active=id?placed.get(id)?.log:undefined;
      if(active)active.visible=false;
    },
    stats:()=>({batches:placed.size,hits:hits.size}),
    dispose(){placed.forEach(e=>e.remove());placed.clear();hits.clear();group.clear();group.removeFromParent();previous=undefined;},
  };
}
