import * as THREE from 'three';
import {MOUNTAINS} from '../content/environment.ts';
import {buildMountainGeometry,mountainMaterial} from './mountain-geometry.js';
import type {Resources} from './resources.ts';

/** One set of landmarks in world north. Only the local light/air treatment
 * changes on an expedition. No map owns another renderer's buffers. */
export function addMountainRange(root:THREE.Object3D,owner:Resources,material:THREE.Material,ridges?:THREE.BufferGeometry[]){
  for(const [i,spec] of MOUNTAINS.entries()){
    const geometry=owner.geometry(`valley-mountain-${spec.id}-r3`,()=>ridges?.[i]??buildMountainGeometry(spec));
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name=spec.id;mesh.renderOrder=-5;root.add(mesh);
  }
}

export function expeditionMountainRange(owner:Resources,ridges?:THREE.BufferGeometry[]){
  const air={value:new THREE.Color()},group=new THREE.Group();
  group.name='forest-distant-snowline';
  const material=owner.own(mountainMaterial(air));
  addMountainRange(group,owner,material,ridges);
  return {group,air:air.value,source:ridges?'prebaked':'generated'};
}
