import {woodBatchToneSeed} from '../content/wood-tones.ts';
import {woodToneGeometry} from './wood-tones.ts';
import {scrapGeometry,scrapMaterial} from './scrap-geometry.ts';
import {supportedScraps} from './camp-ground-wood.ts';
import {createCampLog} from './camp-log-model.ts';
import {travelHeightAt} from '../world/traversal.ts';
import {CLOSED_ACCESS,chunkKey,chunkDistance} from '../world/regions.ts';
import type {TravelAccess} from '../world/regions.ts';
import type {Point} from '../content/world.ts';
import {WORLD_STREAMING} from '../content/regions.ts';
import * as THREE from 'three';
import {groundStacks,groundId} from '../domain/carrying.ts';
import {isRecord} from '../domain/inventory.ts';
import {transportLocation} from '../domain/transport-location.ts';
import type {InventoryState} from '../domain/inventory.ts';
import {woodShape} from '../domain/woodcraft.ts';
import type {Resources} from './resources.ts';
import type {Models} from './models.ts';
import {InteractionRegistry} from './interaction-registry.ts';
import {isExpeditionWorkItem} from '../content/expedition-work.ts';
import {createExpeditionWorkDrop} from './expedition-work-item.ts';
/** One representative model per batch. These are static material drops, not a second physics world. */
export function createHaulPresentation(r:Resources,models:Models){
  const group=new THREE.Group(),hits=new InteractionRegistry();group.name='haul-materials';
  const placed=new Map<string,{root:THREE.Group;remove:()=>void}>();
  const scraps=r.geometry('camp-split-scrap',scrapGeometry),scrapSurface=scrapMaterial(r);
  const toLocal=new THREE.Matrix4();
  let signature='',maskedLog:string|null=null;
  return {group,hits,
    update(inventory:InventoryState,player?:Point,access:TravelAccess=CLOSED_ACCESS){
      const next=`${inventory.revision}:${player?chunkKey(player):'all'}:${access.openLinks.join(',')}`;if(signature===next)return;signature=next;
      const live=new Set<string>(),slots=new Map<string,number>();
      for(const stack of groundStacks(inventory)){
        const id=groundId(stack),p=transportLocation(stack)! as {x:number;z:number};if(player&&chunkDistance(chunkKey(p),player)>WORLD_STREAMING.detailRelease)continue;live.add(id);
        let entry=placed.get(id);
        if(!entry){
          const root=new THREE.Group();root.name=id;
          const sourceId=isRecord(stack.expeditionOrigin)&&typeof stack.expeditionOrigin.sourceId==='string'?stack.expeditionOrigin.sourceId:undefined;
          if((stack.itemId==='wood'&&!sourceId)||stack.itemId==='small-wood'){
            const shape=woodShape(stack),mesh=createCampLog(r,stack);mesh.name='camp-haul-log';
            mesh.rotation.z=Math.PI/2;
            mesh.position.y=shape.radius;root.add(mesh);
          }else if(stack.itemId==='scrap-fuel'){
            const geometry=woodToneGeometry(r,scraps,woodBatchToneSeed(stack));
            for(let i=0;i<5;i++){
              const piece=new THREE.Mesh(geometry,scrapSurface);
              piece.name='ground-split-scrap';piece.matrixAutoUpdate=false;root.add(piece);
            }
          }else if(isExpeditionWorkItem(stack.itemId)){
            root.add(createExpeditionWorkDrop(r,stack.itemId,{sourceId,wood:stack.wood?.spec??undefined}));
          }else{
            const template=models.templates.get(stack.itemId.includes('mushroom')?'mushrooms':'branches');
            if(template){const mesh=template.clone(true);root.add(mesh);const box=new THREE.Box3().setFromObject(mesh),size=box.getSize(new THREE.Vector3());
              const scale=1.1/Math.max(size.x,size.z,.01);mesh.scale.multiplyScalar(scale);mesh.position.y-=box.min.y*scale;}
          }
          root.traverse(o=>{if(o instanceof THREE.Mesh)o.castShadow=o.receiveShadow=true;});
          group.add(root);entry={root,remove:hits.register(root,id)};placed.set(id,entry);
        }
        const spot=`${p.x},${p.z}`,index=slots.get(spot)??0;slots.set(spot,index+1);
        const x=p.x+(index%3-1)*.32,z=p.z+Math.floor(index/3)*.35;
        entry.root.position.set(x,travelHeightAt(x,z,access)+.025,z);
        if(stack.itemId==='scrap-fuel'){
          const pieces=supportedScraps(scraps,{x,z},0,(gx,gz)=>travelHeightAt(gx,gz,access),stack.quantity);
          toLocal.makeTranslation(-x,-entry.root.position.y,-z);
          for(const [i,piece] of entry.root.children.entries()){
            piece.visible=i<pieces.length;
            if(piece.visible)piece.matrix.copy(toLocal).multiply(pieces[i]);
          }
        }
      }
      for(const [id,entry] of placed)if(!live.has(id)){entry.remove();group.remove(entry.root);placed.delete(id);}
    },
    point(id:string){const p=placed.get(id)?.root.position;return p?{x:p.x,z:p.z}:null;},
    logPlacement(id:string){
      const log=placed.get(id)?.root.getObjectByName('camp-haul-log');
      if(!log)return null;
      log.updateWorldMatrix(true,false);
      return log.matrixWorld.clone();
    },
    maskLog(id:string|null){
      if(maskedLog&&maskedLog!==id){const previous=placed.get(maskedLog);if(previous)previous.root.visible=true;}
      maskedLog=id;
      const active=id?placed.get(id):undefined;
      if(active)active.root.visible=false;
    },
    stats:()=>({batches:placed.size,hits:hits.size}),
    dispose(){placed.forEach(e=>e.remove());placed.clear();hits.clear();group.clear();group.removeFromParent();},
  };
}
