import {preserveRecipe} from '../content/preserves.ts';
import {shelfMotion} from './preserve-work.ts';
import {createKitchenGrip} from './kitchen-grip.ts';
import * as THREE from 'three';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {atKitchenStand,atShelfStand,kitchenSide} from '../domain/kitchen-approach.ts';
import {cookingMethod} from '../domain/food.ts';
import type {GameState} from '../domain/state.ts';
import {heightAt} from '../world/surface.ts';
import {createExpeditionHandPose} from './expedition-work-pose.ts';
import {turnSapProfile,sweepSapTube} from './expedition-sap-geometry.ts';
import type {Resources} from './resources.ts';

const {smoothstep:ramp,lerp,clamp}=THREE.MathUtils;
const windowAt=(p:number,a:number,b:number,c:number,d:number)=>ramp(p,a,b)*(1-ramp(p,c,d));
export const GRILL_LEVEL=1.463;
export const POT_DROP=.121;
const lengths={spoon:1.248,turner:1.012,tongs:.976} as const;
export type KitchenBeat={
  id:string;side:number;dryer:boolean;tool:'spoon'|'turner'|'tongs'|'tray'|'hook'|'salt'|'crock';
  right:THREE.Vector3;left:THREE.Vector3;tip:THREE.Vector3;
  weight:number;assist:number;twist:number;pinch:number;roll:number;lift:number;slide:number;stir:number;cap:number;
};

/** One analytic sample drives palm, utensil and food. No action ticks, awards or
 * duplicate timers. Hands are released while another action owns the player. */
export function kitchenBeat(state:GameState,reduced:boolean):KitchenBeat|null{
  const dryer=state.selected===CAMP_PROPS.dryer.id;
  const station=dryer?CAMP_PROPS.dryer:CAMP_PROPS.fire;
  if(state.selected!==station.id||state.player.moving||state.route.length||
    state.workshop.job||state.forestry.active||state.gathering.action?.phase==='performing'||state.ritual?.phase==='performing')return null;
  const batch=state.food.preserving;
  if(dryer&&batch&&atShelfStand(state.player)&&state.time-batch.startedAt<(preserveRecipe(batch.kind)?.work??0)){
    const s=shelfMotion(batch,state.time,reduced,true);
    const origin=new THREE.Vector3(station.x,heightAt(station.x,station.z),station.z);
    return {id:batch.kind+'-'+batch.startedAt,side:1,dryer,tool:s.salt?'salt':'crock',
      weight:s.weight,assist:s.weight,twist:0,pinch:s.salt?.78:1-ramp(s.p,.78,.89),roll:0,lift:0,slide:0,stir:0,cap:-1,
      right:s.right.add(origin),left:s.left.add(origin),tip:s.cap.add(origin)};
  }
  const job=dryer?state.food.drying:state.food.cooking;
  if(!job||!atKitchenStand(state.player,dryer))return null;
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
  const beat:KitchenBeat={id,side,dryer,tool:'spoon',weight,assist:0,twist:0,pinch:0,roll:0,lift:0,slide:0,stir:0,cap:-1,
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
    const switchCap=caps?ramp(p,.446,.574):0;
    const x=.30+(caps?lerp(-.112,.112,switchCap):0),z=.44+(caps?lerp(-.045,.040,switchCap):0);
    const reach=reduced?1:caps?windowAt(p,.17,.24,.77,.86):windowAt(p,.18,.31,.69,.85);
    let handleLift=0,tipHeight=.01;
    if(caps){
      const turn=first?ramp(p,.245,.431):ramp(p,.586,.765);
      beat.cap=first?0:1;
      beat.roll=reduced?0:Math.PI*ramp(turn,.16,.84);
      // Open before rolling the whole tool back, above the gap between caps.
      beat.twist=reduced?0:Math.PI*(ramp(ramp(p,.245,.431),.16,.84)-ramp(p,.465,.555)+ramp(ramp(p,.586,.765),.16,.84));
      beat.pinch=reduced?.34:windowAt(p,.205,.244,.431,.455)+windowAt(p,.56,.586,.765,.793);
      beat.lift=reduced?0:.20*windowAt(turn,0,.31,.69,1);
      // Back the tips clear between mushrooms, then settle over the next cap.
      const release=reduced?0:windowAt(p,.441,.478,.541,.579);
      handleLift=.80*beat.lift+.095*release;
      tipHeight=lerp(.046,.069,beat.roll/Math.PI)+beat.lift+.198*release;
    }else if(!reduced){
      // A short free flight in world seconds. The blade stops rising at
      // release and catches the other side before lowering back to the bars.
      const duration=.46;
      const flight=clamp(.5+(age-job.durationSeconds*.5)/duration,0,1);
      const blade=.135*windowAt(p,.38,.47,.53,.65);
      const support=.019*windowAt(p,.26,.30,.70,.74);
      beat.roll=Math.PI*flight;
      beat.lift=blade+support+.5*9.81*duration*duration*flight*(1-flight);
      handleLift=blade;tipHeight=.010+blade;
    }
    const dx=caps?.275-x:0,dy=caps?.172+handleLift+.23*floor-tipHeight:.126;
    const length=caps?lengths.tongs:lengths.turner;
    const tipZ=z+.196*(1-reach),tipY=GRILL_LEVEL+tipHeight+.113*(1-reach);
    beat.tip=world(x,tipY,tipZ);
    beat.right=world(x+dx,tipY+dy,tipZ+Math.sqrt(length*length-dy*dy-dx*dx));
    beat.assist=.4*weight;beat.left=world(-.345,1.245+floor,1.76);
    return beat;
  }
  const thick=series==='salted-rice'||series==='grain-porridge'||series==='fruit-oats'||series==='bean-stew';
  const rotations=series==='berry-brew'?1:thick?1.65:2.25;
  const plunge=reduced?1:windowAt(p,.15,.26,.74,.87);
  const angle=reduced?.4:rotations*Math.PI*2*ramp(p,.19,.82);
  // Constrain the bowl to the near half of the pot, under and clear of
  // the bail. Pitch increases at the near lip. Solve grip depth, never scale.
  const x=.083+.178*Math.cos(angle),z=.218+.089*Math.sin(angle)+.144*(1-plunge);
  const y=1.283-POT_DROP+.012*Math.sin(angle*2)+.25*(1-plunge);
  const dx=.255-x+.102*Math.cos(angle),dy=.564+.055*Math.sin(angle)+.17*floor-.225*(1-plunge);
  beat.stir=angle;
  beat.tip=world(x,y,z);
  beat.right=world(x+dx,y+dy,z+Math.sqrt(lengths.spoon**2-dx*dx-dy*dy));
  beat.left=world(-.35,1.25+floor,1.77);
  beat.assist=weight*.44;
  return beat;
}

/** All three utensils use rigid, metre-scale geometry measured from the food.
 * Only the spring hinge moves relative to the tongs. */
export function createKitchenActor(r:Resources,player:THREE.Group,fallback:THREE.Object3D,native?:THREE.Object3D){
  const hands=createExpeditionHandPose(player,native??fallback,!!native);
  const right=createKitchenGrip(player,native,'r'),left=createKitchenGrip(player,native,'l');
  const group=new THREE.Group();group.name='camp-kitchen-tools';group.visible=false;
  player.add(group);
  const tools={spoon:new THREE.Group(),turner:new THREE.Group(),tongs:new THREE.Group(),hook:new THREE.Group()};
  const mesh=(parent:THREE.Group,id:string,g:THREE.BufferGeometry,color:string)=>{
    const m=new THREE.Mesh(r.own(g),r.material(color,.67));m.name=id;m.receiveShadow=true;parent.add(m);return m;
  };
  for(const [name,root] of Object.entries(tools)){root.name='kitchen-'+name;group.add(root);}
  const {spoon,turner,tongs,hook}=tools;
  const wood='#cf8946',iron='#969d99';
  // A dished oval and a gently swept shoulder are carved from the same blank.
  const bowl=turnSapProfile([[0,-.047],[.062,-.039],[.108,-.011],[.116,.018],[.102,.019],[.092,0],[.062,-.019],[0,-.027]],12,1.46);
  mesh(spoon,'ladle',bowl.rotateX(.445),wood);
  mesh(spoon,'beech-handle',sweepSapTube([[0,-.036,.096],[0,-.039,.15],[0,-.002,.238],[0,.032,.421],
    [0,.016,.682],[0,0,1.025],[0,0,1.34]],.027,0,18,8),wood);
  const grip=(parent:THREE.Group,at:number)=>{
    const g=turnSapProfile([[0,-.15],[.029,-.14],[.035,.063],[.037,.091],[.032,.105],[0,.114]],9);
    mesh(parent,'turned-grip',g.rotateX(Math.PI/2),'#925330').position.z=at;
  };
  grip(spoon,lengths.spoon);
  const blade=mesh(turner,'bread-turner',new THREE.BoxGeometry(.26,.018,.36),iron);
  blade.rotation.x=Math.asin(.126/lengths.turner);
  mesh(turner,'spatula-tang',sweepSapTube([[0,-.017,.129],[0,-.021,.177],[0,-.008,.26],[0,0,.55]],.018,0,10,6),iron);
  mesh(turner,'spatula-handle',new THREE.CylinderGeometry(.031,.025,.57,8).rotateX(Math.PI/2),wood).position.z=.79;
  grip(turner,lengths.turner);
  const jaws=[-1,1].map(sign=>{
    const arm=new THREE.Group();arm.position.z=1.076;tongs.add(arm);
    mesh(arm,'spring-arm',sweepSapTube([[sign*.091,0,-1.09],[sign*.099,0,-.98],[sign*.053,0,-.53],
      [sign*.023,0,-.11],[sign*.024,0,0]],.012,0,12,6),iron);
    const pad=mesh(arm,'scalloped-jaw',new THREE.DodecahedronGeometry(1),'#babdb2');
    pad.scale.set(.013,.037,.074);pad.position.set(sign*.093,0,-1.067);
    const scale=mesh(arm,'tong-scale',new THREE.CylinderGeometry(.019,.021,.227,7).rotateX(Math.PI/2),'#a66032');
    scale.position.set(sign*.028,0,-.12);scale.scale.y=1.19;
    return {arm,sign};
  });
  mesh(tongs,'spring-loop',new THREE.TorusGeometry(.025,.011,5,10).rotateX(Math.PI/2),iron).position.z=1.076;
  mesh(hook,'drying-fork',sweepSapTube([[0,0,.18],[0,0,.015],[0,.05,-.025],[0,.088,0]],.018,0,6,6),iron);
  const pole=mesh(hook,'hanging-pole',new THREE.CylinderGeometry(.03,.022,1,8).rotateX(Math.PI/2),wood);
  const bones=native??fallback;
  const joints=[bones.getObjectByName(native?'spine_01':'spine'),bones.getObjectByName('head')].map(bone=>({bone,q:new THREE.Quaternion()}));
  const q=new THREE.Quaternion(),axis=new THREE.Vector3(),v=new THREE.Vector3(),a=new THREE.Vector3(),b=new THREE.Vector3();
  const m=new THREE.Matrix4(),up=new THREE.Vector3(0,1,0);
  let active=false,detail:KitchenBeat|null=null,gaps:Partial<Record<'r'|'l',number>>={};
  function restore(){
    if(active){
      left?.restore();right?.restore();hands.restore();
      for(const joint of joints)joint.bone?.quaternion.copy(joint.q);
    }
    active=false;detail=null;group.visible=false;
  }
  function present(beat:KitchenBeat){
    detail=beat;
    const {weight,tool:kind,tip}=beat;
    if(!weight)return;
    const bare=kind==='salt'||kind==='crock',oriented=kind!=='hook'&&kind!=='tray';
    active=true;
    axis.set(1,0,0).applyQuaternion(player.getWorldQuaternion(q));
    for(const [i,joint] of joints.entries()){
      const bone=joint.bone;if(!bone?.parent)continue;
      joint.q.copy(bone.quaternion);
      const bend=(i===0?(bare?.27:kind==='spoon'?.238:.205):.25)*weight;
      v.copy(axis).applyQuaternion(bone.parent.getWorldQuaternion(q).invert());
      bone.quaternion.premultiply(q.setFromAxisAngle(v,bend));
    }
    hands.apply({name:kind,hands:{r:{point:beat.right,weight:oriented&&right?0:weight},
      l:{point:beat.left,weight:bare&&left?0:beat.assist}}});
    gaps=hands.stats();
    if(oriented&&right){
      b.copy(right.solve(beat));gaps.r=b.distanceTo(beat.right);
      if(bare&&left)gaps.l=left.solve(beat).distanceTo(beat.left);
    }else if(!hands.palm('r',b))return;
    if(bare||kind==='tray'||weight<.82)return;
    group.visible=true;
    for(const [name,root] of Object.entries(tools))root.visible=name===kind;
    const tool=tools[kind];
    player.getWorldScale(v);group.scale.setScalar(1/v.x);
    group.quaternion.copy(player.getWorldQuaternion(q).invert());
    axis.subVectors(beat.right,tip).normalize();
    const length=kind==='hook'?beat.right.distanceTo(tip):lengths[kind];
    if(kind==='hook'){
      pole.position.z=(length+.19)*.5;pole.scale.z=length-.05;
    }
    // Keep the handle planted in the moving palm through pickup and release.
    axis.y-=.50*(1-weight);axis.normalize();
    a.crossVectors(up,axis).normalize();v.crossVectors(axis,a);
    tool.quaternion.setFromRotationMatrix(m.makeBasis(a,v,axis));
    if(kind==='tongs'){
      tool.rotateZ(beat.twist);
      for(const {arm,sign} of jaws)arm.rotation.y=-sign*(1-beat.pinch)*.046;
    }
    group.position.copy(player.worldToLocal(b.addScaledVector(axis,-length)));
  }
  return {restore,present,stats:()=>detail?{tool:detail.tool,weight:detail.weight,assist:detail.assist,gaps:active?gaps:{},
    roll:detail.roll,twist:detail.twist,lift:detail.lift,slide:detail.slide}:null,
    dispose(){restore();group.removeFromParent();}};
}
