import * as THREE from 'three';
import type {InventoryStack} from '../domain/inventory.ts';
import {isCarried} from '../domain/transport-location.ts';
import {woodShape} from '../domain/woodcraft.ts';
import {woodBatchToneSeed} from '../content/wood-tones.ts';
import {createWoodPile} from './wood-piles.ts';
import type {Resources} from './resources.ts';

export const isStick=(s:InventoryStack)=>s.itemId==='branch'||s.itemId==='small-wood'||s.itemId==='scrap-fuel';
export const isHeldStick=(s:InventoryStack)=>isCarried(s)&&isStick(s);

/** One armful. The widest stock sits below the broken ends and both palms
 * support that bottom layer, even if only a single kindling piece remains. */
export function createCampHeldSticks(r:Resources){
  const root=new THREE.Group();root.name='camp-held-sticks';root.visible=false;
  let previous='',half=.2,depth=.07;
  function fit(stacks:InventoryStack[]){
    const items=stacks.filter(isHeldStick).sort((a,b)=>woodShape(b).length-woodShape(a).length);
    const key=items.map(s=>[s.itemId,s.quantity,woodShape(s).length,woodBatchToneSeed(s)].join(':')).join('/');
    if(key===previous)return;
    previous=key;root.clear();
    half=Math.min(.285,woodShape(items[0]).length*.34);
    depth=items[0].itemId==='scrap-fuel'?.065:woodShape(items[0]).radius;
    let level=-depth;
    for(const item of items){
      const layer=createWoodPile(r,item,{x:0,z:0},()=>0);
      // Undo the scattered ground yaw and seat the next material on this one.
      layer.rotation.y=item.itemId==='scrap-fuel'?-.39:.17;
      layer.position.y=level;
      level=new THREE.Box3().setFromObject(layer,true).max.y-.015;
      root.add(layer);
    }
  }
  const side=new THREE.Vector3();
  function hold(stacks:InventoryStack[],at:THREE.Vector3,facing:number,l:THREE.Vector3,r:THREE.Vector3){
    fit(stacks);
    root.visible=true;root.rotation.y=facing;root.position.copy(at);
    side.set(Math.cos(facing),0,-Math.sin(facing));
    l.copy(at).addScaledVector(side,half);r.copy(at).addScaledVector(side,-half);
    l.y-=depth;r.y-=depth;
  }
  return {root,hold};
}
