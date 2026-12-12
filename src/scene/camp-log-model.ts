import * as THREE from 'three';
import {WOOD_TONES,woodBatchToneSeed} from '../content/wood-tones.ts';
import {woodShape} from '../domain/woodcraft.ts';
import type {InventoryStack} from '../domain/inventory.ts';
import type {Resources} from './resources.ts';
import {woodMaterial} from './wood-grain.ts';
import {campRoundTimber} from './camp-timber.ts';
import {woodToneGeometry} from './wood-tones.ts';

/** The same bounded dimensions, grain and end caps on the ground and in the player's hands. */
export function createCampLog(r:Resources,stack:InventoryStack){
  const shape=woodShape(stack),tone=WOOD_TONES.neutral;
  const cylinder=r.geometry('haul-log',()=>campRoundTimber(1,1,1,'camp-log'));
  const mesh=new THREE.Mesh(woodToneGeometry(r,cylinder,woodBatchToneSeed(stack)),
    [woodMaterial(r,tone.bark,.7),woodMaterial(r,tone.end,.72),woodMaterial(r,tone.end,.72)]);
  mesh.scale.set(shape.radius,shape.length,shape.radius);
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}
