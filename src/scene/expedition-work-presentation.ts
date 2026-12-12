import {takeProduce,PLUCK_AT} from './forage-motion.ts';
import * as THREE from 'three';
import {EXPEDITION_RESOURCES} from '../content/expedition-resources.ts';
import {expeditionWorkStation,isExpeditionWorkItem} from '../content/expedition-work.ts';
import type {ExpeditionStoredBatch,ExpeditionWorkBatch} from '../content/expedition-work.ts';
import type {ExpeditionPoint,ExpeditionResourceSite} from '../content/forest-expedition.ts';
import {BERRY_PICK_AT,berrySourceVisual} from './expedition-berry-work.ts';
import {birchSapSourceVisual} from './expedition-produce.ts';
import {expeditionGatherVisual} from './expedition-goods.ts';
import {createExpeditionTimberSkid} from './expedition-timber-skid.ts';
import {createExpeditionGatherAction} from './expedition-gather-action.ts';
import {createExpeditionProcessing} from './expedition-processing.ts';
import {createExpeditionSapAction} from './expedition-sap-action.ts';
import {createExpeditionSapSupport} from './expedition-sap-support.ts';
import {createExpeditionSupplyStorage} from './expedition-supply-storage.ts';
import {createExpeditionWorkObject,expeditionWorkVariant,placeExpeditionGroundObject} from './expedition-work-item.ts';
import {mountWorkProp,palmRest,placeWorkProp,workFacing,workRamp,workYaw,worldPoint,worldRotation} from './expedition-work-props.ts';
import type {ExpeditionWorkProp} from './expedition-work-props.ts';
import {expeditionReachPosture} from './expedition-work-pose.ts';
import type {ExpeditionWorkPose} from './expedition-work-pose.ts';
import type {ExpeditionWorkTransfer,ExpeditionWorkView} from './expedition-work-view.ts';
import type {Resources} from './resources.ts';

const LIFT_AT=.44;
const PLACE_AT=.55;
type Source={
  site:ExpeditionResourceSite;
  berry:ReturnType<typeof berrySourceVisual>;
  goods:ReturnType<typeof expeditionGatherVisual>;
  tap:ReturnType<typeof birchSapSourceVisual>;
};

/** World models read authoritative progress and inventory. There is no scene settlement. */
export function createExpeditionWorkPresentation(resources:Resources,map:THREE.Group,table:THREE.Group,
    groundAt:(x:number,z:number)=>number,onAttach?:(object:THREE.Object3D)=>void) {
  const loose=new THREE.Group();loose.name='forest-work-props';map.add(loose);
  const sap=createExpeditionSapAction(resources,loose,createExpeditionSapSupport(resources,table,groundAt));
  const processing=createExpeditionProcessing(resources,table,loose,groundAt,onAttach);
  const storage=createExpeditionSupplyStorage(resources,table,groundAt,onAttach);
  const sources=new Map<string,Source>();
  const handModels=new Map<string,ExpeditionWorkProp>(),groundModels=new Map<string,ExpeditionWorkProp>();
  const heldPoint=new THREE.Vector3(),gripPoint=new THREE.Vector3();
  let timber:ReturnType<typeof createExpeditionTimberSkid>|null=null;
  function drag(batch:ExpeditionWorkBatch,player:THREE.Vector3,facing:number,
      transfer:ExpeditionWorkTransfer|null=null,source:ExpeditionWorkProp|null=null){
    timber??=createExpeditionTimberSkid(resources,loose,groundAt,onAttach);
    const pose=timber.prepare(batch,materialProp(batch,'hand'),player,facing,transfer,source);
    stage=pose.name;return pose;
  }
  let held:ExpeditionWorkProp|null=null;
  let heldName:string|null=null,stage:string|null=null;
  let gap:number|null=null,secondaryGap:number|null=null;
  let finishContact:(()=>void)|undefined;

  function materialProp(batch:ExpeditionWorkBatch,placement:'ground'|'hand') {
    const cache=placement==='hand'?handModels:groundModels;
    const key=JSON.stringify([batch.item,expeditionWorkVariant(batch),batch.wood?.lengthMm,batch.wood?.thicknessMm]);
    let prop=cache.get(key);
    if(!prop){
      prop=createExpeditionWorkObject(resources,batch,placement);
      prop.root.visible=false;loose.add(prop.root);cache.set(key,prop);onAttach?.(prop.root);
    }
    return prop;
  }
  const gather=createExpeditionGatherAction(resources,loose,batch=>materialProp(batch,'hand'));

  function addSource(site:ExpeditionResourceSite,harvest:THREE.Group) {
    const berry=berrySourceVisual(harvest),goods=expeditionGatherVisual(harvest),tap=birchSapSourceVisual(harvest);
    if(berry||goods||tap)sources.set(site.id,{site,berry,goods,tap});
    return tap?.root??null;
  }

  function sourceStand(id:string,remaining?:number):ExpeditionPoint|null {
    const source=sources.get(id);
    if(source?.tap){const stand=worldPoint(source.tap.stand);return {x:stand.x,z:stand.z};}
    if(source?.goods?.support==='ground'&&source.site.role!=='long-timber'&&remaining!==undefined){
      const stands=source.goods.stands;
      if(stands?.[stands.length-remaining])return stands[stands.length-remaining];
      const stand=source.goods.stand,grip=source.goods.target(remaining,new THREE.Vector3());
      if(grip){
        const dx=grip.x-stand.x,dz=grip.z-stand.z,distance=Math.hypot(dx,dz);
        const approach=distance>.40?1-.40/distance:0;
        return {x:stand.x+dx*approach,z:stand.z+dz*approach};
      }
    }
    return source?.goods?.stand??(source?{x:source.site.x,z:source.site.z}:null);
  }

  function recordPose(pose:ExpeditionWorkPose,prop:ExpeditionWorkProp|null,item:string|null=null) {
    stage=pose.name;held=prop;heldName=prop?item:null;
    return pose;
  }

  function pickBerry(source:NonNullable<Source['berry']>,remaining:number,player:THREE.Vector3,fallback:number,progress:number) {
    const target=source.target(remaining,new THREE.Vector3());
    if(!target)return null;
    const facing=workFacing(player,target,fallback)+.22;
    source.update(remaining,progress>=BERRY_PICK_AT);
    if(progress<BERRY_PICK_AT)return recordPose({name:'reach-serviceberry',facing,hands:{r:{point:target,weight:workRamp(progress,.06,.30)}}},null);
    const prop=materialProp({item:'serviceberry'},'hand');
    const rotation=source.orientation(remaining,new THREE.Quaternion())??workYaw(facing);
    takeProduce(player,facing,target,rotation,progress,'fruit');
    placeWorkProp(prop.root,prop.grip,target,rotation);
    prop.root.visible=true;
    return recordPose({name:'detach-serviceberry',facing,hands:{r:{point:target,weight:1}}},prop,'serviceberry');
  }

  function handlingProp(batch:ExpeditionWorkBatch) {
    return sap.propFor(batch.item)??materialProp(batch,'hand');
  }

  function groundContact(batch:ExpeditionWorkBatch,point:ExpeditionPoint) {
    const prop=materialProp(batch,'ground');
    placeExpeditionGroundObject(prop,batch,point,groundAt);
    const center=worldPoint(prop.grip);
    if(prop.otherGrip)center.lerp(worldPoint(prop.otherGrip),.5);
    return {x:center.x,y:center.y,z:center.z};
  }

  function restingGrip(prop:ExpeditionWorkProp,player:THREE.Vector3,facing:number) {
    if(!prop.otherGrip)return palmRest(player,facing);
    const half=worldPoint(prop.grip).distanceTo(worldPoint(prop.otherGrip))/2;
    return new THREE.Vector3(-half,1.10,.34).applyQuaternion(workYaw(facing)).add(player);
  }

  function transferProp(transfer:ExpeditionWorkTransfer,player:THREE.Vector3,fallback:number) {
    const {item,kind,progress,point}=transfer;
    const taking=kind==='withdraw'||kind==='take';
    const onGround=!!point;
    const station=expeditionWorkStation(item);
    const sapStation=station==='sap'||station==='sap-output';
    const prop=handlingProp(transfer);
    const grounds=point||!sapStation?materialProp(transfer,'ground'):prop;
    if(point)placeExpeditionGroundObject(grounds,transfer,point,groundAt);
    else {
      const marker=sapStation?sap.stockMarker(item):(processing.stockMarker(item,kind==='store')??storage.marker(transfer));
      if(!marker)return null;
      mountWorkProp(grounds.root,marker);
    }
    if(item==='wood')return drag(transfer,player,fallback,transfer,grounds);
    const center=worldPoint(grounds.grip);
    if(grounds.otherGrip)center.lerp(worldPoint(grounds.otherGrip),.5);
    let facing=onGround||station!=='fruit'?workFacing(player,center,fallback):Math.PI;
    if(!grounds.otherGrip&&(onGround||station==='nuts'||station==='kindling'||station==='fungi'))facing+=.28;
    const right=new THREE.Vector3(-1,0,0).applyQuaternion(workYaw(facing));
    const swapped=!!grounds.otherGrip&&worldPoint(grounds.grip).sub(worldPoint(grounds.otherGrip)).dot(right)<0;
    const floorGrip=swapped?grounds.otherGrip!:grounds.grip;
    const contactProp=swapped&&prop.otherGrip?{root:prop.root,grip:prop.otherGrip,otherGrip:prop.grip}:prop;
    const target=worldPoint(floorGrip);
    const rotation=worldRotation(floorGrip);
    const grasp=taking?workRamp(progress,LIFT_AT,.92):1-workRamp(progress,.06,PLACE_AT);
    const inHand=taking?progress>=LIFT_AT:progress<PLACE_AT;
    const contact=target.lerp(restingGrip(prop,player,facing),grasp);
    const weight=taking?workRamp(progress,.035,.35):1-workRamp(progress,PLACE_AT,.93);
    rotation.slerp(workYaw(facing+(swapped?Math.PI:0)),grasp);
    if(point&&taking&&progress<LIFT_AT)grounds.root.visible=true;
    if(inHand||contactProp.otherGrip)placeWorkProp(prop.root,contactProp.grip,contact,rotation);
    if(inHand||sapStation&&!onGround)prop.root.visible=true;
    if(onGround&&sapStation&&!inHand)prop.root.visible=false;
    const hands:ExpeditionWorkPose['hands']={r:{point:contact,weight}};
    if(contactProp.otherGrip)hands.l={point:worldPoint(contactProp.otherGrip),weight};
    const crouch=workRamp(progress,.04,.36)*(1-workRamp(progress,.58,.95));
    const posture=sapStation&&!onGround?{bend:crouch*.42}:expeditionReachPosture(contact.y-player.y,crouch);
    return recordPose({name:`${kind}-${item}`,facing,...posture,hands},inHand?contactProp:null,item);
  }

  function prepare(work:ExpeditionWorkView|undefined,life:Record<string,{remaining:number}>,player:THREE.Vector3,facing:number,
      _surface:(x:number,z:number)=>number):ExpeditionWorkPose|null {
    held=null;heldName=null;stage=null;gap=null;secondaryGap=null;finishContact=undefined;
    for(const map of [handModels,groundModels])for(const prop of map.values()){prop.root.visible=false;prop.root.scale.setScalar(1);}
    gather.reset();
    timber?.clear(!work?.action&&(work?.transfer?.item??work?.heldBatch?.item??work?.held)==='wood');
    for(const [id,source] of sources) {
      const remaining=life[id]?.remaining??0;
      const flex=source.berry?.flex??source.goods?.flex;
      if(flex)flex(work?.action?.kind==='gather'&&work.action.sourceId===id?Math.min(PLUCK_AT,work.progress??0):0);
      source.berry?.update(remaining);source.goods?.update(remaining);source.tap?.update(0,work?.time??0);
    }
    const stock=work?.stored??{},stored:readonly ExpeditionStoredBatch[]=work?.storedBatches??
      Object.entries(stock).flatMap(([item,quantity])=>isExpeditionWorkItem(item)?[{item,quantity}]:[]);
    const action=work?.action,progress=work?.progress??0,transfer=work?.transfer??null;
    const process=action?.kind==='process'?action:null;
    const boiling=process?.recipeId==='boil-sap';
    storage.update(stored,transfer);
    processing.benchStock(stock,transfer,process,stored);
    sap.benchStock(stock,work?.sapCanIssued??true,boiling);

    if(action?.kind==='gather'){
      const source=sources.get(action.sourceId),remaining=life[action.sourceId]?.remaining??0;
      if(source?.tap){
        const step=sap.source(source.tap,player,facing,progress,work?.time??0);
        finishContact=step.finish;
        return recordPose(step.pose,step.hand,progress>=.72?'sap-filled-can':'sap-can');
      }
      if(source?.berry){
        const pose=pickBerry(source.berry,remaining,player,facing,progress);
        source.berry.flex(progress);
        if(pose){
          const brace=workRamp(progress,.015,.255)*(1-workRamp(progress,.545,.71));
          pose.hands.l={point:source.berry.support(remaining),weight:brace};
          pose.lookDown=.242*workRamp(progress,0,.27)*(1-workRamp(progress,.77,1));
        }
        return pose;
      }
      if(source?.goods&&isExpeditionWorkItem(source.goods.itemId)){
        const definition=EXPEDITION_RESOURCES[source.site.role];
        const step=gather.step(source.goods,{item:source.goods.itemId,sourceId:source.site.id,wood:definition.woodSpec},
          source.site.motion??definition.motion,remaining,player,facing,progress);
        source.goods.flex?.(progress);
        if(step){finishContact=step.finish;return recordPose(step.pose,step.hand,step.heldName);}
      }
    }
    if(boiling){
      const step=sap.boil(player,facing,progress);finishContact=step.finish;
      return recordPose(step.pose,step.hand,step.pose.name==='stir-sap'?'sap-spoon':progress>=.36?'sap-can':'sap-filled-can');
    }
    if(process){
      const step=processing.process(process,progress,player,facing);
      if(step){finishContact=step.finish;return recordPose(step.pose,step.hand,step.heldName);}
    }
    if(action)return null;
    if(transfer)return transferProp(transfer,player,facing);
    const batch=work?.heldBatch??(work?.held?{item:work.held}:null);
    if(!batch)return null;
    if(batch.item==='wood')return drag(batch,player,facing);
    const prop=handlingProp(batch);
    const rest=restingGrip(prop,player,facing);
    placeWorkProp(prop.root,prop.grip,rest,workYaw(facing));
    prop.root.visible=true;
    const hands:ExpeditionWorkPose['hands']={r:{point:rest,weight:1}};
    if(prop.otherGrip)hands.l={point:worldPoint(prop.otherGrip),weight:1};
    return recordPose({name:`hold-${batch.item}`,hands},prop,batch.item);
  }

  function finish(palm:(side:'r'|'l',out:THREE.Vector3)=>THREE.Vector3|null) {
    if(held&&palm('r',heldPoint)){
      placeWorkProp(held.root,held.grip,heldPoint,worldRotation(held.root));
      gap=worldPoint(held.grip).distanceTo(heldPoint);
      if(held.otherGrip&&palm('l',heldPoint))secondaryGap=worldPoint(held.otherGrip).distanceTo(heldPoint);
    }
    const handle=timber?.finish(palm);
    if(handle){
      heldName='wood';gripPoint.copy(handle.grip);
      gap=handle.gap;secondaryGap=handle.secondaryGap;
    }
    finishContact?.();
  }
  return {addSource,sourceStand,groundContact,prepare,finish,stats:()=>({stage,held:heldName,gripGap:gap,secondaryGripGap:secondaryGap,
    grip:held?held.grip.getWorldPosition(gripPoint).toArray():heldName==='wood'?gripPoint.toArray():null})};
}
