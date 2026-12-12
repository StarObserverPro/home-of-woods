import * as THREE from 'three';
import {canPrint,customizableById,dyeOf,dyes,printOf} from '../content/garments.ts';
import {STARTER_WEAR} from '../content/wardrobe.ts';
import type {InventoryState} from '../domain/inventory.ts';
import type {CharacterSurfaceKind} from '../content/character-surfaces.ts';
import type {Resources} from './resources.ts';
import {characterMaterial} from './character-surfaces.ts';
import {clothPrint} from './cloth-print.ts';

const zones=[
  ['shirt-indigo',0,'#435777',/indigo-twill · (body|panel)/],
  ['shirt-canvas',0,'#c49d6b',/raw-canvas · (body|panel)/],
  ['trousers',1,'#8e775c',/长裤/],
  ['boots',2,'#69412c',/.*/],
  ['beret',3,'#635e57',/粗呢/],
  ['starter-small-pack',4,'#ab8757',/field-pack-canvas/],
  ['starter-linen-scarf',7,'#e2cc97',/matte-warm-linen/],
] as const;

/** On the original worker the neutral yarn map can replace only the main cloth
 * panels. Restore the exact UV0 colour atlas and weave on returning to plain.
 * Never touch the eyes, hair, soles, button thread, pack trim or facial atlas. */
export function createNativeFabric(r:Resources,parts:Map<string,THREE.Object3D[]>){
  type Item=NonNullable<InventoryState['instances']>[number];
  const layers:{slot:string;apply:(item:Item|undefined)=>void}[]=[];
  for(const [part,index,base,pattern] of zones){
    const slot=STARTER_WEAR[index].slotId;
    for(const root of parts.get(part)??[])root.traverse(object=>{
      if(!(object instanceof THREE.Mesh)||!object.geometry.hasAttribute('uv1'))return;
      const adapt=(source:THREE.Material)=>{
        if(!(source instanceof THREE.MeshStandardMaterial)||!pattern.test(source.name))return source;
        const kind=source.userData.characterSurface as CharacterSurfaceKind;
        if(!['twill','canvas','cloth','wool','leather'].includes(kind))return source;
        const mat=r.own(source.clone()),neutral=characterMaterial(r,kind,0xffffff).map;
        if(!(neutral instanceof THREE.DataTexture))return source;
        let previous='';
        layers.push({slot,apply:item=>{
          const g=item&&customizableById.get(item.definitionId);
          const valid=g?.style==='starter'&&item;
          const dye=valid?dyeOf(item):'original',print=valid&&canPrint(g.slot,g.style)?printOf(item):'plain';
          const key=dye+'/'+print;if(key===previous)return;previous=key;
          const plain=dye==='original'&&print==='plain';
          const map=plain?source.map:clothPrint(r,neutral,print);
          if(mat.map?.channel!==map?.channel||!!mat.map!==!!map)mat.needsUpdate=true;
          mat.map=map;
          if(plain)mat.color.copy(source.color);
          else mat.color.set(dyes[dye].hex||base);
        }});
        return mat;
      };
      object.material=Array.isArray(object.material)?object.material.map(adapt):adapt(object.material);
    });
  }
  let previous:InventoryState['instances'],preview=false;
  return (items:InventoryState['instances'],inspection=false)=>{
    if(previous===items&&preview===inspection)return;
    previous=items;preview=inspection;
    const mounted=new Map<string,Item>();
    if(!inspection)for(const item of items??[]){
      const p=item.location;
      if(p.kind==='mounted'&&p.hostId==='player')mounted.set(p.slotId,item);
    }
    for(const {slot,apply} of layers)apply(mounted.get(slot));
  };
}
