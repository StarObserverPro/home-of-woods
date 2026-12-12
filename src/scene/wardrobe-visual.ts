import {createNativeFabric} from './native-fabric.ts';
import {dyeOf,dyes} from '../content/garments.ts';
import * as THREE from 'three';
import {STARTER_WEAR} from '../content/wardrobe.ts';
import type {InventoryState} from '../domain/inventory.ts';
import type {Resources} from './resources.ts';
import {createFieldPack,createFieldScarf,setFieldPackLayer,setFieldScarfLayer} from './character-equipment.ts';
import type {EquipmentModels} from './character-equipment.ts';
import type {WardrobeLook} from '../content/wardrobe-preview.ts';
import type {CharacterSurfaceKind} from '../content/character-surfaces.ts';
import {characterMaterial,prepareCharacterSurfaceGeometry} from './character-surfaces.ts';

type AccessoryMounts={pack:THREE.Object3D;scarf:THREE.Object3D;setGloves:(visible:boolean,dye?:string)=>void};

/** Lightweight starter accessories with the same inventory rules on both character rigs.
 * Shared geometries and materials remain owned by Resources.
 */
export function createWardrobeVisual(resources:Resources,body:THREE.Object3D,models:EquipmentModels,mounts?:AccessoryMounts){
  const roots:THREE.Group[]=[];
  const at=(boneName:string,mount?:THREE.Object3D)=>{
    const parent=mount??body.getObjectByName(boneName);
    if(!parent||(!mount&&!(parent instanceof THREE.Bone)))throw new Error('Wardrobe missing character bone: '+boneName);
    const root=new THREE.Group();root.name='wardrobe-on-'+boneName;
    parent.add(root);roots.push(root);return root;
  };
  const head=at('head'),back=at('chest',mounts?.pack);
  const appearance=new Map<string,THREE.Object3D>();
  const mesh=(key:string,geometry:()=>THREE.BufferGeometry,color:string,kind:CharacterSurfaceKind='canvas')=>{
    const shape=prepareCharacterSurfaceGeometry(resources,resources.geometry('wardrobe-'+key,geometry),kind);
    const item=new THREE.Mesh(shape,characterMaterial(resources,kind,color));
    item.castShadow=true;item.receiveShadow=true;return item;
  };
  const hat=new THREE.Group();hat.name='starter-soft-cap';
  const crown=mesh('cap-crown',()=>new THREE.CylinderGeometry(.22,.235,.135,8),'#6b7951');crown.position.y=.26;
  const visor=mesh('cap-visor',()=>new THREE.BoxGeometry(.34,.025,.19),'#65754e');visor.position.set(0,.19,.16);
  hat.add(crown,visor);head.add(hat);appearance.set('player:head',hat);

  const backpack=createFieldPack(resources,models,{variant:'starter',localMount:!!mounts});
  backpack.name='starter-small-pack';
  back.add(backpack);appearance.set('player:back',backpack);

  const gloves=mounts?[]:['handslotl','handslotr'].map(bone=>{
    const mitten=mesh('gloves',()=>new THREE.BoxGeometry(.105,.10,.145),'#a59069');
    mitten.position.y=-.025;at(bone).add(mitten);return mitten;
  });
  const scarf=createFieldScarf(resources,models,{localMount:!!mounts});scarf.name='starter-linen-scarf';
  const neck=mounts?at('chest',mounts.scarf):back;
  neck.add(scarf);appearance.set('player:neck',scarf);

  const nativeFabric=mounts?createNativeFabric(resources,new Map([[backpack.name,[backpack]],[scarf.name,[scarf]]])):null;
  // Starter visuals are keyed by the equipped item definition, not by the occupied slot alone.
  let previous:string|null=null,disposed=false,backWorn=false,backStowed=false;
  function update(inventory:Pick<InventoryState,'instances'>,replaceStarterPack=false,top:WardrobeLook['top']='original'){
    if(disposed)return;
    nativeFabric?.(inventory.instances);
    const worn=new Map<string,string>();
    let gloveDye='';
    for(const item of inventory.instances??[]){
      if(item.location.kind==='mounted'&&item.location.hostId==='player'){
        worn.set(item.location.slotId,item.definitionId);
        if(item.location.slotId==='player:hands')gloveDye=dyes[dyeOf(item)].hex;
      }
    }
    if(replaceStarterPack)worn.delete('player:back');
    const signature=top+'|'+gloveDye+'|'+[...worn.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([slot,id])=>slot+':'+id).join('|');
    if(signature===previous)return;previous=signature;
    setFieldPackLayer(resources,backpack,top);
    setFieldScarfLayer(resources,scarf,top);
    for(const item of STARTER_WEAR){
      const visible=worn.get(item.slotId)===item.definitionId;
      if(item.slotId==='player:hands'){
        mounts?.setGloves(visible,gloveDye);
        for(const glove of gloves)glove.visible=visible;
      }else {
        const model=appearance.get(item.slotId);
        if(item.slotId==='player:back')backWorn=visible;
        if(model)model.visible=item.slotId==='player:back'?visible&&!backStowed:visible;
      }
    }
  }
  return {update,setBackpackStowed(value:boolean){if(disposed)return;backStowed=value;backpack.visible=backWorn&&!backStowed;},dispose(){
    if(disposed)return;disposed=true;
    for(const root of roots){root.removeFromParent();root.clear();}
    roots.length=0;
    appearance.clear();
  }};
}
