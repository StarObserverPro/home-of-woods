import * as THREE from 'three';
import {createExpeditionDryingSieve} from './expedition-berry-work.ts';
import {createExpeditionGood} from './expedition-goods.ts';
import {createExpeditionProcessedGood, createGroundBerryPortion} from './expedition-processed-goods.ts';
import {DRYING_INPUTS, portionBatches} from './expedition-processing-materials.ts';
import type {DryingSpecies,ProcessingBatch} from './expedition-processing-materials.ts';
import {sapAnchor} from './expedition-sap-geometry.ts';
import {workFacing,workRamp,worldPoint} from './expedition-work-props.ts';
import type {ExpeditionWorkProp} from './expedition-work-props.ts';
import type {ExpeditionWorkPose} from './expedition-work-pose.ts';
import type {Resources} from './resources.ts';

type DryableProp = ExpeditionWorkProp & {tint(amount: number):void};

function createDryable(resources:Resources,item:DryingSpecies,tint:THREE.Color):DryableProp {
  const prop=item==='serviceberry'?createGroundBerryPortion(resources,item):createExpeditionGood(resources,item,'ground')!;
  const surfaces:{material:THREE.MeshStandardMaterial; colour:THREE.Color}[]=[];
  const copies=new Map<THREE.Material,THREE.Material>();
  function painted(source:THREE.Material) {
    if(!(source instanceof THREE.MeshStandardMaterial))return source;
    const previous=copies.get(source);
    if(previous)return previous;
    const material=resources.own(source.clone());
    copies.set(source,material);surfaces.push({material,colour:source.color.clone()});
    return material;
  }
  prop.root.traverse(object=>{
    if(object instanceof THREE.Mesh)object.material=Array.isArray(object.material)?object.material.map(painted):painted(object.material);
  });
  const dye=new THREE.Color();
  return {...prop,tint(amount){
    dye.setRGB(1,1,1).lerp(tint,amount);
    for(const {material,colour} of surfaces)material.color.copy(colour).multiply(dye);
  }};
}

/** One actual supported portion per input, independently staged and dried. */
export function createExpeditionDryingAction(resources:Resources,kind:'fruit'|'fungi',onAttach?:(object:THREE.Object3D)=>void) {
  const {root,sieve,floor}=createExpeditionDryingSieve(resources);
  root.name=`forest-${kind}-drying-rack`;
  sieve.scale.z=1.13;
  const items:readonly string[]=DRYING_INPUTS[kind];
  const output=kind==='fruit'?'dried-forest-fruit':'dried-mushroom';
  const tone=new THREE.Color(kind==='fruit'?'#b18369':'#ba9466');
  const freshSlots=[-.242,0,.242].map((x,index)=>({
    marker:sapAnchor(root,`dry-${kind}-raw-slot-${index+1}`,[x,floor,.131]),
    appearances:new Map<string,DryableProp>(),
    current:null as DryableProp|null,
    itemId:'',
  }));
  freshSlots.forEach(({marker},index)=>{marker.rotation.y=(index-1)*.19;});
  const drySlots=[-.194,.194].map((x,index)=>{
    const marker=sapAnchor(root,`dry-${kind}-finished-slot-${index+1}`,[x,floor,.120]);
    const portion=createExpeditionProcessedGood(resources,output);
    marker.add(portion.root);
    return {marker,portion};
  });
  let stockCount=0,rawCount=0;

  function showInputs(batches:readonly ProcessingBatch[],progress:number|null){
    const parts=portionBatches(batches.filter(batch=>items.includes(batch.itemId)),freshSlots.length);
    rawCount=parts.length;
    for(const [index,slot] of freshSlots.entries()){
      const item=parts[index]?.itemId;
      if(slot.current)slot.current.root.visible=false;
      slot.current=null;slot.itemId=item??'';
      if(!item)continue;
      let prop=slot.appearances.get(item);
      if(!prop){
        prop=createDryable(resources,item as DryingSpecies,tone);slot.appearances.set(item,prop);
        slot.marker.add(prop.root);onAttach?.(prop.root);
      }
      slot.current=prop;prop.root.visible=true;
      const p=progress??0,start=.045+index*.095;
      const spread=workRamp(p,start+.035,start+.095);
      const dry=workRamp(p,.31,1);
      prop.root.position.set((index-1)*.019*spread,.014*Math.sin(Math.PI*spread),-.122*spread);
      prop.root.rotation.y=spread*(index%2?-.42:.33);
      prop.root.scale.set(1-dry*.24,1-dry*(kind==='fruit'?.52:.63),1-dry*.23);
      prop.tint(dry);
    }
  }

  function stock(batches:readonly ProcessingBatch[],finished:number,preferInput=false){
    stockCount=Math.min(drySlots.length,finished);
    const raw=preferInput||stockCount===0;
    showInputs(raw?batches:[],null);
    for(const [index,slot] of drySlots.entries())slot.portion.root.visible=!raw&&index<stockCount;
  }

  function process(batches:readonly ProcessingBatch[],p:number,player:THREE.Vector3,fallback:number):ExpeditionWorkPose {
    showInputs(batches,p);
    for(const {portion} of drySlots)portion.root.visible=false;
    const index=Math.min(freshSlots.length-1,Math.max(0,Math.floor((p-.045)/.095)));
    const start=.045+index*.095;
    const prop=freshSlots[index].current;
    const point=worldPoint(prop?.grip??freshSlots[index].marker);
    const weight=prop?workRamp(p,start,start+.024)*(1-workRamp(p,start+.073,start+.095)):0;
    return {name:kind==='fruit'?'spread-forest-fruit':'spread-forest-fungi',
      facing:workFacing(player,point,fallback)+.30,bend:.12,hands:{r:{point,weight}}};
  }

  function stockMarker(item:string,storing:boolean){
    if(item===output){
      const slot=drySlots[Math.max(0,Math.min(storing?stockCount:stockCount-1,drySlots.length-1))];
      return storing?slot.marker:slot.portion.root;
    }
    const existing=freshSlots.filter(slot=>slot.itemId===item).at(-1);
    if(!storing&&existing?.current)return existing.current.root;
    return freshSlots[Math.min(rawCount,freshSlots.length-1)].marker;
  }
  stock([],0);
  return {root,stock,process,stockMarker};
}
