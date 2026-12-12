import * as THREE from 'three';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {atKitchenStand,kitchenSide} from '../domain/kitchen-approach.ts';
import {cookingMethod} from '../domain/food.ts';
import type {GameState} from '../domain/state.ts';
import {heightAt} from '../world/surface.ts';
import {createExpeditionHandPose} from './expedition-work-pose.ts';
import {turnSapProfile,sweepSapTube} from './expedition-sap-geometry.ts';
import type {Resources} from './resources.ts';

const {smoothstep:ramp,lerp,clamp}=THREE.MathUtils;
const windowAt=(p:number,a:number,b:number,c:number,d:number)=>ramp(p,a,b)*(1-ramp(p,c,d));
export const GRILL_LEVEL=1.463;
const along=new THREE.Vector3(0,0,1);
export type KitchenBeat={
  id:string;side:number;dryer:boolean;tool:'spoon'|'turner'|'tongs'|'tray'|'hook';
  right:THREE.Vector3;left:THREE.Vector3;tip:THREE.Vector3;
  weight:number;assist:number;roll:number;lift:number;slide:number;stir:number;cap:number;
};

/** One analytic sample drives palm, utensil and food. No action ticks, awards or
 * duplicate timers. Hands are released while another action owns the player. */
export function kitchenBeat(state:GameState,reduced:boolean):KitchenBeat|null{
  const dryer=state.selected===CAMP_PROPS.dryer.id;
  const station=dryer?CAMP_PROPS.dryer:CAMP_PROPS.fire;
  const job=dryer?state.food.drying:state.food.cooking;
  if(!job||state.selected!==station.id||state.player.moving||state.route.length||!atKitchenStand(state.player,dryer)||
    state.workshop.job||state.forestry.active||state.gathering.action?.phase==='performing'||state.ritual?.phase==='performing')return null;
  const side=kitchenSide(state.player,dryer);
  if(side!==(job.side??1))return null;
  const age=state.time-job.startedAt;
  const p=clamp(age/(dryer?3.2:job.durationSeconds),0,1);
  if(p>=1)return null;
  const series=state.food.cooking?.series,method=cookingMethod(series);
  const mount=state.workshop.mounted['camp-fire:top'];
  if(!dryer&&(method==='pot'?(mount!=='camp-fire:hook'||!(state.workshop.upgrades['camp-fire:pot']?.level>=1)):
    mount!=='camp-fire:'+method))return null;
  const floor=heightAt(state.player.x,state.player.z)-heightAt(station.x,station.z);
  const world=(x:number,y:number,z:number)=>new THREE.Vector3(station.x+side*x,heightAt(station.x,station.z)+y,station.z+side*z);
  const id=(dryer?'dry':'cook')+'-'+job.startedAt;
  const weight=windowAt(p,.03,.16,.85,.98);
  const beat:KitchenBeat={id,side,dryer,tool:'spoon',weight,assist:0,roll:0,lift:0,slide:0,stir:0,cap:-1,
    right:world(.29,1.54+floor,1.65),left:world(-.24,1.27+floor,1.78),tip:world(.2,1.33,.36)};
  if(dryer){
    beat.tool='hook';
    beat.slide=reduced?0:windowAt(p,.15,.40,.56,.85);
    beat.right=world(.25,1.42+floor+.26*beat.slide,1.41-.16*beat.slide);
    beat.tip=world(.38,1.92+.12*(1-beat.slide),.03+.39*(1-beat.slide));
    beat.weight=weight;
    return beat;
  }
  if(method==='smoker'){
    // Slide the covered baking shelf by its wooden pull. At mid-cook the
    // shelf stays completely shut and both hands can rest.
    beat.tool='tray';
    beat.weight=windowAt(p,.02,.12,.29,.37)+windowAt(p,.67,.78,.91,.99);
    beat.slide=reduced?0:windowAt(p,.12,.185,.206,.29)+windowAt(p,.78,.84,.86,.91);
    beat.tip=beat.right=world(.15,1.39,1.52+.30*beat.slide);
    beat.left=world(-.15,1.39,1.52+.30*beat.slide);beat.assist=beat.weight;
    return beat;
  }
  if(method==='grill'){
    const caps=series==='grilled-mushrooms';
    beat.tool=caps?'tongs':'turner';
    const first=p<.51;
    const switchCap=caps?ramp(p,.46,.55):0;
    const x=.30+(caps?lerp(-.112,.112,switchCap):0),z=.44+(caps?lerp(-.045,.040,switchCap):0);
    const reach=reduced?.75:caps?windowAt(p,.17,.24,.77,.86):windowAt(p,.18,.31,.69,.85);
    let handleLift=0,tipHeight=.01;
    if(caps){
      const turn=first?ramp(p,.245,.46):ramp(p,.55,.765);
      beat.cap=first?0:1;
      beat.roll=reduced?0:Math.PI*ramp(turn,.16,.84);
      beat.lift=reduced?0:.20*windowAt(turn,0,.31,.69,1);
      // Back the tips clear between mushrooms, then settle over the next cap.
      const release=reduced?0:Math.sin(Math.PI*switchCap);
      handleLift=.53*beat.lift+.04*release;
      tipHeight=lerp(.046,.069,beat.roll/Math.PI)+beat.lift+.145*release;
    }else if(!reduced){
      // A short free flight in world seconds. The blade stops rising at
      // release and catches the other side before lowering back to the bars.
      const duration=.46;
      const flight=clamp(.5+(age-job.durationSeconds*.5)/duration,0,1);
      const blade=.135*windowAt(p,.38,.47,.53,.65);
      const support=.019*windowAt(p,.26,.30,.70,.74);
      beat.roll=Math.PI*flight;
      beat.lift=blade+support+.5*9.81*duration*duration*flight*(1-flight);
      handleLift=.73*blade;tipHeight=.010+blade;
    }
    beat.right=world(.30+.06*(x-.3),1.59+floor*.48+handleLift,1.71-.11*reach);
    beat.tip=world(x,GRILL_LEVEL+tipHeight+(1-reach)*.24,z+(1-reach)*.66);
    beat.assist=.5*weight;beat.left=world(-.30,1.35+floor,1.73);
    return beat;
  }
  const thick=series==='grain-porridge'||series==='fruit-oats'||series==='bean-stew';
  const rotations=series==='berry-brew'?1:thick?1.65:2.25;
  const plunge=reduced?1:windowAt(p,.15,.26,.74,.87);
  const angle=reduced?.4:rotations*Math.PI*2*ramp(p,.19,.82);
  const x=.08+.24*Math.cos(angle),z=.305+.14*Math.sin(angle);
  beat.stir=angle;
  beat.tip=world(x,1.276+.016*Math.sin(angle*2)+.36*(1-plunge),z+.38*(1-plunge));
  beat.right=world(.31+.11*Math.cos(angle),1.68+floor*.45+.13*(1-plunge)+.04*Math.sin(angle),1.665+.075*Math.sin(angle));
  beat.left=world(-.26,1.32+floor,1.80);
  beat.assist=weight*.78;
  return beat;
}

/** Visible tools terminate in the grip and contact rather than the wrist pivot. */
export function createKitchenActor(r:Resources,player:THREE.Group,fallback:THREE.Object3D,native?:THREE.Object3D){
  const hands=createExpeditionHandPose(player,native??fallback,!!native);
  const group=new THREE.Group();group.name='camp-kitchen-tools';group.visible=false;
  player.add(group);
  const tool=new THREE.Group();group.add(tool);
  const mesh=(id:string,g:THREE.BufferGeometry,color:string)=>{
    const m=new THREE.Mesh(r.own(g),r.own(new THREE.MeshStandardMaterial({color,roughness:.72,emissive:color,emissiveIntensity:.15})));m.name=id;m.receiveShadow=true;tool.add(m);return m;
  };
  const handle=mesh('beech-handle',new THREE.CylinderGeometry(.031,.025,1,7).rotateX(Math.PI/2),'#bb763e');
  const end=mesh('turned-grip',new THREE.CylinderGeometry(.043,.036,.27,8).rotateX(Math.PI/2),'#7a4223');
  const spoon=mesh('ladle',turnSapProfile([[0,-.045],[.078,-.025],[.10,.014],[.105,.031],[.088,.025],[.064,-.008],[0,-.015]],9,1.25),'#d89954');
  const neck=mesh('ladle-neck',sweepSapTube([[0,.012,.065],[0,.08,.095],[0,.21,.126],[0,.23,.19]],.022,0,7,6),'#c08446');
  const blade=mesh('bread-turner',new THREE.BoxGeometry(.26,.018,.36),'#b2b6ac');
  const jaws=[-1,1].map(sign=>mesh('grill-tong',sweepSapTube([[0,sign*.035,-.04],[0,sign*.046,.092],[0,sign*.028,.32],[0,0,.54]],.021,0,7,6),'#bcbbae'));
  const hook=mesh('drying-fork',sweepSapTube([[0,0,.18],[0,0,.015],[0,.05,-.025],[0,.088,0]],.018,0,6,6),'#938d78');
  const bones=native??fallback;
  const joints=[bones.getObjectByName(native?'spine_01':'spine'),bones.getObjectByName('head')].map(bone=>({bone,q:new THREE.Quaternion()}));
  const q=new THREE.Quaternion(),axis=new THREE.Vector3(),v=new THREE.Vector3(),a=new THREE.Vector3(),b=new THREE.Vector3();
  let active=false,detail:KitchenBeat|null=null;
  function restore(){
    if(active){
      hands.restore();
      for(const joint of joints)joint.bone?.quaternion.copy(joint.q);
    }
    active=false;detail=null;group.visible=false;
  }
  function present(beat:KitchenBeat){
    detail=beat;
    const {weight,tool:kind,tip}=beat;
    if(!weight)return;
    active=true;
    axis.set(1,0,0).applyQuaternion(player.getWorldQuaternion(q));
    for(const [i,joint] of joints.entries()){
      const bone=joint.bone;if(!bone?.parent)continue;
      joint.q.copy(bone.quaternion);
      const bend=(i===0?.22:.25)*weight;
      v.copy(axis).applyQuaternion(bone.parent.getWorldQuaternion(q).invert());
      bone.quaternion.premultiply(q.setFromAxisAngle(v,bend));
    }
    hands.apply({name:kind,hands:{r:{point:beat.right,weight},l:{point:beat.left,weight:beat.assist}}});
    if(kind==='tray'||weight<.01||!hands.palm('r',b))return;
    group.visible=true;
    // Convert world lengths once; player has a uniform scale.
    player.getWorldScale(v);group.scale.setScalar(1/v.x);
    group.quaternion.copy(player.getWorldQuaternion(q).invert());
    group.position.copy(player.worldToLocal(tip.clone()));
    spoon.visible=neck.visible=kind==='spoon';blade.visible=kind==='turner';hook.visible=kind==='hook';
    for(const jaw of jaws)jaw.visible=kind==='tongs';
    tool.quaternion.identity();
    a.set(0,kind==='spoon'?.23:0,kind==='spoon'?.17:kind==='tongs'?.51:kind==='turner'?.12:.13);
    a.z*=beat.side;
    b.sub(tip);v.subVectors(b,a);
    const len=v.length();v.normalize();
    handle.position.copy(a).addScaledVector(v,len*.5);handle.scale.z=len+.045;
    handle.quaternion.setFromUnitVectors(along,v);
    end.position.copy(b);end.quaternion.copy(handle.quaternion);
    for(const fixed of [neck,hook,...jaws])fixed.rotation.set(0,beat.side===1?0:Math.PI,0);
    for(const jaw of jaws)jaw.rotateZ(beat.roll);
    blade.position.set(0,0,.04*beat.side);blade.rotation.z=0;
    // Scale the pick-up/release at the palm, keeping the hand end seated.
    const appear=ramp(weight,.04,.92);
    tool.scale.setScalar(appear);tool.position.copy(b).multiplyScalar(1-appear);
  }
  return {restore,present,stats:()=>detail?{tool:detail.tool,weight:detail.weight,assist:detail.assist,gaps:active?hands.stats():{},roll:detail.roll,lift:detail.lift,slide:detail.slide}:null,
    dispose(){restore();group.removeFromParent();}};
}
