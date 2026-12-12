import * as THREE from 'three';
import {EXPEDITION_RESOURCES} from '../content/expedition-resources.ts';
import type {ExpeditionPoint} from '../content/forest-expedition.ts';
import {expeditionGoodShape,woodGoodShape} from './expedition-goods-shapes.ts';
import {woodCoordinates,woodMaterial} from './wood-grain.ts';
import type {GoodShape,TimberDimensions} from './expedition-goods-shapes.ts';
import type {Resources} from './resources.ts';

export type ExpeditionGood = {root:THREE.Group;grip:THREE.Object3D;otherGrip?:THREE.Object3D;toolContact?:THREE.Object3D};
type Placement = 'hand'|'ground';
type GatherDetails = {stands?:ExpeditionPoint[];flex?:(progress:number)=>void;itemId:string;variant?:string;support:'ground'|'wood';stand:ExpeditionPoint};
export type ExpeditionGatherVisual = GatherDetails & {
  scale(remaining:number):number;
  target(remaining:number,out:THREE.Vector3):THREE.Vector3|null;
  toolTarget?(remaining:number,out:THREE.Vector3):THREE.Vector3|null;
  orientation(remaining:number,out:THREE.Quaternion):THREE.Quaternion|null;
  update(remaining:number,detached?:boolean):void;
};

const sourceLooks:Readonly<Record<string,string>>={
  cones:'spruce-cone','ridge-cones':'pine-cone','maple-seeds':'maple-samara','regrowth-seeds':'aspen-catkin',
  'birch-seeds':'birch-catkin','hazel-seed':'hazel-seed',
  hazels:'hazel',hazelnuts:'hazel','beech-nuts':'beech',
  amber:'spruce','ravine-resin':'hemlock','ridge-resin':'pine',
  'high-branch':'straight','dry-branch':'straight','birch-branch':'straight','ash-branch':'straight',
  'crooked-branch':'curved','edge-branch':'curved','bent-wood':'curved',
  'windfall-timber':'spruce','ridge-timber':'fir','shoulder-timber':'birch','bank-timber':'elm',
};
const varietiesBySource=new WeakMap<THREE.Object3D,ExpeditionGatherVisual>();

/** IDs come from the registered source and stay the same through hauling and processing. */
export function expeditionGoodVariantForSource(sourceId:string):string|undefined {
  return sourceLooks[sourceId.slice(sourceId.lastIndexOf('.')+1)];
}

function makeGood(resources:Resources,key:string,itemId:string,placement:Placement,shape:GoodShape):ExpeditionGood {
  const root=new THREE.Group();
  root.name=itemId+'-expedition-good';
  const wooden=itemId==='wood'||itemId==='branch';
  const geometry=resources.geometry('forest-good:'+key,()=>{
    const g=shape.geometry();
    return wooden?woodCoordinates(g,'board','x',key,'bark'):g;
  });
  const material=wooden?woodMaterial(resources,'#ffffff',.82,true):resources.material('#ffffff',itemId==='tree-resin'?.48:.81);
  if(!wooden){material.vertexColors=true;material.flatShading=true;}
  const model=new THREE.Mesh(geometry,material);
  model.name=itemId+'-shape';
  model.castShadow=model.receiveShadow=true;
  root.add(model);
  if(placement==='ground'){
    model.rotation.z=shape.restingTilt??0;
    const bounds=new THREE.Box3().setFromObject(model,true);
    model.position.y=-bounds.min.y;
  }else model.position.set(-shape.grip[0],-shape.grip[1],-shape.grip[2]);
  const grip=new THREE.Object3D();
  grip.name='expedition-good-grip';grip.position.set(...shape.grip);model.add(grip);
  let otherGrip:THREE.Object3D|undefined;
  if(shape.otherGrip){
    otherGrip=new THREE.Object3D();
    otherGrip.name='expedition-good-other-grip';otherGrip.position.set(...shape.otherGrip);model.add(otherGrip);
  }
  let toolContact:THREE.Object3D|undefined;
  if(shape.toolContact){
    toolContact=new THREE.Object3D();
    toolContact.name='expedition-good-tool-contact';toolContact.position.set(...shape.toolContact);model.add(toolContact);
  }
  return {root,grip,otherGrip,toolContact};
}

export function createExpeditionTimber(resources:Resources,placement:Placement,spec:TimberDimensions,variant?:string) {
  const shape=woodGoodShape(spec,variant,true);
  return makeGood(resources,`wood:${spec.lengthMm}:${spec.thicknessMm}:${variant??''}`,'wood',placement,shape);
}

/** The same mesh is used under the hand, on the ground, and on a worktop. */
export function createExpeditionGood(resources:Resources,itemId:string,placement:Placement,variant?:string):ExpeditionGood|null {
  if(itemId==='wood')return createExpeditionTimber(resources,placement,EXPEDITION_RESOURCES['long-timber'].woodSpec!,variant);
  if(itemId==='branch'){
    const role=variant==='curved'?'curved-branch':'branch';
    const shape=woodGoodShape(EXPEDITION_RESOURCES[role].woodSpec!,variant);
    return makeGood(resources,role,itemId,placement,shape);
  }
  const shape=expeditionGoodShape(itemId,variant);
  return shape&&makeGood(resources,`${itemId}:${variant??''}`,itemId,placement,shape);
}

export function registerExpeditionGatherVisual(harvest:THREE.Group,parts:readonly ExpeditionGood[],details:GatherDetails){
  const slot=(remaining:number)=>parts.length-Math.trunc(remaining);
  varietiesBySource.set(harvest,{...details,
    scale:remaining=>parts[slot(remaining)]?.root.scale.x??1,
    target:(remaining,out)=>parts[slot(remaining)]?.grip.getWorldPosition(out)??null,
    toolTarget:(remaining,out)=>parts[slot(remaining)]?.toolContact?.getWorldPosition(out)??null,
    orientation:(remaining,out)=>parts[slot(remaining)]?.grip.getWorldQuaternion(out)??null,
    update(remaining,detached=false){
      const first=slot(remaining)+(detached?1:0);
      parts.forEach((part,index)=>part.root.visible=index>=first);
    },
  });
}

export function expeditionGatherVisual(harvest:THREE.Object3D){
  return varietiesBySource.get(harvest);
}
