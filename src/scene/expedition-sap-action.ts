import * as THREE from 'three';
import {createSapCan,createSapSpoon,createSapStove,createSyrupBottle,sapBoilPresentation,sapCollectionPresentation} from './expedition-sap-work.ts';
import type {birchSapSourceVisual} from './expedition-produce.ts';
import type {ExpeditionWorkPose} from './expedition-work-pose.ts';
import type {ExpeditionWorkStock} from '../content/expedition-work.ts';
import {mountWorkProp,palmRest,placeWorkProp,workFacing,workRamp,worldPoint,worldRotation} from './expedition-work-props.ts';
import type {ExpeditionWorkProp} from './expedition-work-props.ts';
import type {Resources} from './resources.ts';

type SapSource=NonNullable<ReturnType<typeof birchSapSourceVisual>>;
const MOUNT=.30, REMOVE=.76;

function rightHandFacing(player:THREE.Vector3,point:THREE.Vector3,fallback:number) {
  return workFacing(player,point,fallback)+.30;
}

/** The can mesh follows the hook, the actual hand and the table throughout one work frame. */
export function createExpeditionSapAction(resources:Resources,loose:THREE.Group,support:THREE.Group) {
  const can=createSapCan(resources), bottle=createSyrupBottle(resources), spoon=createSapSpoon(resources);
  const stove=createSapStove(resources);
  support.add(stove.root);
  loose.add(can.root,bottle.root,spoon.root);

  function benchStock(stock:ExpeditionWorkStock,issued:boolean,boiling:boolean) {
    const full=(stock['sap-filled-can']??0)>0;
    can.root.visible=full||!issued||(stock['sap-can']??0)>0;
    if(can.root.visible&&!boiling){
      can.setFill(full?1:0);
      mountWorkProp(can.root,full?stove.canRest:stove.emptyCanOutput);
    }
    bottle.root.visible=(stock['forest-syrup']??0)>0;
    if(bottle.root.visible){
      bottle.setFill(1);bottle.setCorked(true);
      mountWorkProp(bottle.root,stove.syrupOutput);
    }
    spoon.root.visible=true; mountWorkProp(spoon.root,stove.spoonRest);
    if(!boiling)stove.update(null);
  }

  function source(tap:SapSource,player:THREE.Vector3,fallback:number,progress:number,time:number) {
    const hook=worldPoint(tap.hook), facing=workFacing(player,hook,fallback);
    const rest=palmRest(player,facing), rotation=worldRotation(tap.canPosition);
    const onHook=progress>=MOUNT&&progress<REMOVE;
    const toCatch=workRamp(progress,.035,MOUNT);
    const away=workRamp(progress,REMOVE,.97);
    can.root.visible=true;
    const {fill,stream}=sapCollectionPresentation(progress);
    can.setFill(fill);
    if(onHook)mountWorkProp(can.root,tap.canPosition);
    else placeWorkProp(can.root,can.grip,rest.clone().lerp(hook,toCatch*(1-away)),rotation);
    const holding=onHook?1-workRamp(progress,.36,.46)+workRamp(progress,.64,.735):1;
    const pose:ExpeditionWorkPose={name:onHook?(stream>0?'catch-sap':'birch-hook'):'carry-sap-can',facing,
      hands:{r:{point:worldPoint(can.grip),weight:holding}}};
    return {pose,hand:onHook?null:can,finish:()=>tap.update(stream,time,worldPoint(can.liquidTarget))};
  }

  function boil(player:THREE.Vector3,fallback:number,progress:number) {
    can.root.visible=true;
    const tiltFraction=workRamp(progress,.115,.22)*(1-workRamp(progress,.36,.485));
    const tilt=1.02*tiltFraction;
    const rotation=worldRotation(stove.canRest);
    mountWorkProp(can.root,progress<.37?stove.canRest:stove.emptyCanOutput);
    const parkedGrip=worldPoint(can.grip);
    const tilted=rotation.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),tilt));
    if(tiltFraction>0){
      placeWorkProp(can.root,can.pourLip,worldPoint(stove.pour),tilted);
      const tiltedGrip=worldPoint(can.grip);
      parkedGrip.lerp(tiltedGrip,tiltFraction);
      parkedGrip.y+=.19*Math.sin(Math.PI*tiltFraction);
      placeWorkProp(can.root,can.grip,parkedGrip,tilted);
    }
    const {poured,bottled}=sapBoilPresentation(progress);
    can.setFill(1-poured,tilt);
    bottle.root.visible=bottle.root.visible||progress>=.73;
    if(progress>=.73){
      mountWorkProp(bottle.root,stove.syrupOutput);
      bottle.setFill(bottled);bottle.setCorked(progress>=.955);
    }
    stove.update(progress,undefined,progress>=.73?worldPoint(bottle.inlet):undefined);
    if(progress<.495){
      const point=worldPoint(can.grip),facing=rightHandFacing(player,point,fallback);
      return {pose:{name:tiltFraction>.9?'pour-sap':'set-sap-can',facing,bend:.42*workRamp(progress,0,.08)*(1-tiltFraction),hands:{r:{point,
        weight:workRamp(progress,.01,.105)*(1-workRamp(progress,.475,.495))}}} satisfies ExpeditionWorkPose,
        hand:tiltFraction>0?can:null,finish:progress>=.205&&progress<=.37?()=>stove.refreshPour(progress,worldPoint(can.pourLip)):undefined};
    }
    if(progress<.726){
      const start=worldPoint(spoon.bowl), pot=worldPoint(stove.pot);
      const facing=rightHandFacing(player,worldPoint(spoon.grip).lerp(pot,workRamp(progress,.52,.56)*(1-workRamp(progress,.674,.715))),fallback);
      const mix=workRamp(progress,.51,.555)*(1-workRamp(progress,.674,.714));
      const angle=progress*71;
      pot.x+=Math.cos(angle)*.085;pot.z+=Math.sin(angle)*.085;
      const settledRotation=worldRotation(spoon.root);
      const targetRotation=settledRotation.clone();
      if(mix>0){
        const shaft=worldPoint(spoon.grip).sub(start).normalize();
        const approach=palmRest(player,facing).sub(pot);approach.y=Math.max(approach.y,.15);
        targetRotation.premultiply(new THREE.Quaternion().setFromUnitVectors(shaft,approach.normalize()));
      }
      placeWorkProp(spoon.root,spoon.bowl,start.lerp(pot,mix),settledRotation.slerp(targetRotation,mix));
      return {pose:{name:'stir-sap',facing,bend:.42,hands:{r:{point:worldPoint(spoon.grip),
        weight:workRamp(progress,.495,.53)*(1-workRamp(progress,.709,.725))}}} satisfies ExpeditionWorkPose,hand:mix>0?spoon:null};
    }
    const valve=progress<.84;
    const point=worldPoint(valve?stove.leverGrip:bottle.grip);
    const weight=valve?workRamp(progress,.70,.737)*(1-workRamp(progress,.78,.83)):
      workRamp(progress,.85,.905)*(1-workRamp(progress,.961,1));
    const bend=.44*(1-workRamp(progress,.96,1));
    return {pose:{name:valve?'open-syrup-valve':'bottle-syrup',facing:workFacing(player,point,fallback)+.05,bend,
      hands:{r:{point,weight}}} satisfies ExpeditionWorkPose,hand:null};
  }

  function propFor(item:string):ExpeditionWorkProp|null {
    if(item==='sap-can'||item==='sap-filled-can'){
      can.setFill(item==='sap-filled-can'?1:0); return can;
    }
    if(item==='forest-syrup'){
      bottle.setFill(1); bottle.setCorked(true); return bottle;
    }
    return null;
  }
  function stockMarker(item:string) {
    if(item==='forest-syrup')return stove.syrupOutput;
    return item==='sap-filled-can'?stove.canRest:stove.emptyCanOutput;
  }
  return {source,boil,benchStock,propFor,stockMarker};
}
