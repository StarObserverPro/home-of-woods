import {takeProduce,PLUCK_AT} from './forage-motion.ts';
import * as THREE from 'three';
import type {ExpeditionWorkBatch} from '../content/expedition-work.ts';
import type {ExpeditionGatherMotion} from '../content/expedition-resources.ts';
import type {ExpeditionGatherVisual} from './expedition-goods.ts';
import {expeditionReachPosture} from './expedition-work-pose.ts';
import type {ExpeditionWorkPose} from './expedition-work-pose.ts';
import {palmRest,placeWorkProp,workFacing,workRamp,workYaw,worldPoint} from './expedition-work-props.ts';
import type {ExpeditionWorkProp} from './expedition-work-props.ts';
import type {Resources} from './resources.ts';

export const EXPEDITION_DETACH_AT=PLUCK_AT;
type GatherStep={pose:ExpeditionWorkPose;hand:ExpeditionWorkProp|null;heldName:string|null;finish?:()=>void};

function tool(resources:Resources,kind:'resin-scraper'|'timber-lever') {
  const lever=kind==='timber-lever',length=lever?.72:.23;
  const root=new THREE.Group();root.name=kind;
  const shaft=new THREE.Mesh(resources.geometry(`${kind}-shaft`,()=>new THREE.CylinderGeometry(lever?.044:.025,lever?.037:.024,length,7)),
    resources.material(lever?'#755335':'#9b713e',.86));
  shaft.name=`${kind}-handgrip`;shaft.position.y=length/2-.09;root.add(shaft);
  const tip=new THREE.Object3D();tip.name=`${kind}-contact`;tip.position.y=length-.09;root.add(tip);
  const end=new THREE.Mesh(resources.geometry(`${kind}-edge`,()=>new THREE.BoxGeometry(lever?.078:.095,.069,lever?.048:.024)),
    resources.material(lever?'#8b6d46':'#838d80',.54));
  end.position.y=tip.position.y-.033;root.add(end);
  root.traverse(object=>{if(object instanceof THREE.Mesh)object.castShadow=object.receiveShadow=true;});
  return {root,grip:root,tip};
}

/** Content chooses an action. The source's rendered part supplies the only contact target. */
export function createExpeditionGatherAction(resources:Resources,loose:THREE.Group,handProp:(batch:ExpeditionWorkBatch)=>ExpeditionWorkProp) {
  const scraper=tool(resources,'resin-scraper'),lever=tool(resources,'timber-lever');
  loose.add(scraper.root,lever.root);
  const axis=new THREE.Vector3(0,1,0);
  function reset(){scraper.root.visible=lever.root.visible=false;}
  reset();

  function step(source:ExpeditionGatherVisual,batch:ExpeditionWorkBatch,motion:ExpeditionGatherMotion,remaining:number,
    player:THREE.Vector3,fallback:number,progress:number):GatherStep|null {
    const point=source.target(remaining,new THREE.Vector3());
    if(!point)return null;
    const facing=workFacing(player,point,fallback)+.29;
    const crouch=workRamp(progress,.035,.33)*(1-workRamp(progress,.61,.95));
    const posture=expeditionReachPosture(point.y-player.y,crouch);
    const rest=palmRest(player,facing);
    if(motion==='free-timber'||(motion==='scrape'&&progress<EXPEDITION_DETACH_AT)){
      const cutting=motion==='scrape',implement=cutting?scraper:lever;
      const working=workRamp(progress,.105,.31)*(1-workRamp(progress,cutting?.46:.74,cutting?.55:.96));
      const edge=source.toolTarget?.(remaining,new THREE.Vector3())??point.clone();
      const direction=edge.clone().sub(player);
      direction.y=cutting?-.28:-.91+.18*Math.sin(progress*19)*working;
      const rotation=new THREE.Quaternion().setFromUnitVectors(axis,direction.normalize());
      if(cutting)edge.y+=Math.sin(progress*38)*.026*working;
      placeWorkProp(implement.root,implement.tip,edge,rotation);
      const hand=worldPoint(implement.grip).lerp(rest,1-working);
      placeWorkProp(implement.root,implement.grip,hand,rotation);
      implement.root.visible=working>.025;
      return {pose:{name:cutting?'scrape-resin':'lever-timber',facing,...expeditionReachPosture(hand.y-player.y,working),
        hands:{r:{point:hand,weight:workRamp(progress,.04,.14)*(cutting?1:1-workRamp(progress,.95,1))}}},
        hand:implement.root.visible?implement:null,heldName:implement.root.name};
    }
    const detached=progress>=EXPEDITION_DETACH_AT;
    source.update(remaining,detached);
    if(!detached){
      return {pose:{name:`${motion}-${batch.item}`,facing,...posture,hands:{r:{point,weight:workRamp(progress,.06,.35)}}},hand:null,heldName:null};
    }
    const receive=workRamp(progress,EXPEDITION_DETACH_AT,.94);
    const prop=handProp(batch);
    const rotation=source.orientation(remaining,new THREE.Quaternion())??workYaw(facing);
    if(motion==='pluck'){
      const kind=source.support==='ground'?'soil':source.flex?'fruit':'fan';
      const inward=takeProduce(player,facing,point,rotation,progress,kind);
      prop.root.scale.setScalar(THREE.MathUtils.lerp(source.scale(remaining),1,inward));
    }else{
      rotation.slerp(workYaw(facing),receive);
      point.lerp(rest,receive);
    }
    placeWorkProp(prop.root,prop.grip,point,rotation);prop.root.visible=true;
    return {pose:{name:`take-harvest-${batch.item}`,facing,...posture,
      hands:{r:{point,weight:1}}},hand:prop,heldName:batch.item};
  }
  return {reset,step};
}
