import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {EXPEDITION_SAP_STAND} from '../content/expedition-work.ts';
import type {Resources} from './resources.ts';

/** A low, separate work surface. Every stone pier terminates at its own terrain contact. */
export function createExpeditionSapSupport(resources:Resources,table:THREE.Group,surfaceAt:(x:number,z:number)=>number) {
  const {x,z,height,deckX,deckZ,width,depth}=EXPEDITION_SAP_STAND;
  const base=table.localToWorld(new THREE.Vector3(x,0,z));
  const corners=[[-.42,-.39],[.87,-.39],[-.42,.47],[.87,.47]] as const;
  const feet=corners.map(([dx,dz])=>surfaceAt(base.x+dx,base.z+dz));
  const top=Math.max(...feet)+height;
  const root=new THREE.Group();root.name='forest-sap-stone-stand';table.add(root);
  root.position.copy(table.worldToLocal(new THREE.Vector3(base.x,top,base.z)));
  const slab=new THREE.Mesh(resources.geometry('forest-sap-stand-deck',()=>new RoundedBoxGeometry(width,.13,depth,2,.025)),
    resources.material('#827761',.92));
  slab.position.set(deckX,-.065,deckZ);slab.castShadow=slab.receiveShadow=true;root.add(slab);
  corners.forEach(([dx,dz],index)=>{
    const height=top-.126-feet[index]+.025;
    const pier=new THREE.Mesh(resources.geometry('forest-sap-stone-pier',()=>new THREE.CylinderGeometry(.151,.185,1,7)),
      resources.material(index%2?'#665f50':'#756c58',.94));
    pier.position.set(dx,-.126-height/2,dz);pier.scale.y=height;pier.castShadow=pier.receiveShadow=true;root.add(pier);
  });
  return root;
}
