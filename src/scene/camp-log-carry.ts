import * as THREE from 'three';
import {atLocation,groundId} from '../domain/carrying.ts';
import {stackKey} from '../domain/inventory.ts';
import type {InventoryStack,InventoryState} from '../domain/inventory.ts';
import {isCarried} from '../domain/transport-location.ts';
import type {CarryIntent} from '../domain/carrying.ts';
import type {Point} from '../content/world.ts';
import {MOVEMENT} from '../content/world.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {woodShape} from '../domain/woodcraft.ts';
import {woodBatchToneSeed} from '../content/wood-tones.ts';
import {ramp} from './actions/motion.js';
import {createCampLog} from './camp-log-model.ts';
import {createExpeditionHandPose} from './expedition-work-pose.ts';
import type {Resources} from './resources.ts';

type Slots={ground:(id:string)=>THREE.Matrix4|null;rack:(key:string)=>THREE.Matrix4|null};
type LogMove='raise'|'lower'|'rack';
type LogTransfer={kind:LogMove;stack:InventoryStack;from:THREE.Matrix4|null;target:string|null;started:number|null;rackSide?:number};
export type CampLogGroundPose={point:THREE.Vector3;blend:number;crouch:number;stand?:Point};
const UP=new THREE.Vector3(0,1,0);
const REVERSE_END=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI);
const time={raise:1.48,lower:1.18,rack:2.65};
const campLog=(stack:InventoryStack)=>stack.itemId==='wood'&&!stack.expeditionOrigin;

/** Capture a source only from the committed camp carry command and its real inventory delta. */
export function campLogTransfer(before:InventoryState,after:InventoryState,intent:CarryIntent,player:Point,slots:Slots):LogTransfer|null{
  if(intent.kind==='method')return null;
  const moved=before.stacks.find(stack=>campLog(stack)&&
    (intent.kind==='store'?isCarried(stack)&&(!intent.key||stackKey(stack)===intent.key):stackKey(stack)===intent.key));
  if(!moved)return null;
  const key=stackKey(moved);
  if((after.stacks.find(stack=>stackKey(stack)===key)?.quantity??0)>=moved.quantity)return null;
  const destination=atLocation(moved,intent.kind==='drop'?{kind:'ground',x:player.x,z:player.z}:
    intent.kind==='store'?undefined:{kind:'carried'});
  const to=stackKey(destination);
  if((after.stacks.find(stack=>stackKey(stack)===to)?.quantity??0)<=(before.stacks.find(stack=>stackKey(stack)===to)?.quantity??0))return null;
  if(intent.kind==='drop'||intent.kind==='store'){
    return {kind:intent.kind==='drop'?'lower':'rack',stack:moved,from:null,target:intent.kind==='drop'?groundId(destination):to,
      rackSide:player.z>=CAMP_PROPS.logs.z?1:-1,started:null};
  }
  const from=intent.kind==='take'?slots.ground(groundId(moved)):slots.rack(key);
  return from?{kind:'raise',stack:moved,from,target:null,started:null}:null;
}

/** Only the current scene clock blends the admitted batch between visible supports. */
export function createCampLogCarry(r:Resources,player:THREE.Group,standardRig:THREE.Object3D,
    actionRig:THREE.Object3D,nativeRig?:THREE.Object3D){
  const group=new THREE.Group();group.name='camp-carried-log';
  const hands=createExpeditionHandPose(player,nativeRig??standardRig,!!nativeRig);
  const actionHands=nativeRig?hands:createExpeditionHandPose(player,actionRig,false);
  const rig=nativeRig??standardRig;
  const shoulder=rig.getObjectByName(nativeRig?'upperarm_r':'upperarm.r')??rig.getObjectByName('upperarmr');
  const shoulderLeft=rig.getObjectByName(nativeRig?'upperarm_l':'upperarm.l')??rig.getObjectByName('upperarml');
  const fromPosition=new THREE.Vector3(),toPosition=new THREE.Vector3(),fromRotation=new THREE.Quaternion(),toRotation=new THREE.Quaternion();
  const fromScale=new THREE.Vector3(),toScale=new THREE.Vector3();
  const startAxis=new THREE.Vector3(),endAxis=new THREE.Vector3();
  const axis=new THREE.Vector3(),right=new THREE.Vector3(),side=new THREE.Vector3(),top=new THREE.Vector3(),origin=new THREE.Vector3();
  const nearGround=new THREE.Vector3();
  const result=new THREE.Matrix4(),shoulderMatrix=new THREE.Matrix4();
  let mesh:ReturnType<typeof createCampLog>|null=null,modelKey='';
  let transfer:LogTransfer|null=null,progress=1;
  let recorded:ReturnType<typeof info>|null=null;
  function contactWeight(active:LogTransfer|null){
    if(active?.kind==='raise')return ramp(progress,.13,.40);
    if(active)return 1-ramp(progress,active.kind==='rack'?.81:.66,active.kind==='rack'?.96:.92);
    return 1;
  }
  function info(stack:InventoryStack,stage:string,grips:ReturnType<typeof hands.stats>){
    const {length,radius}=woodShape(stack);
    return {stage,progress:stage==='shoulder'?1:progress,length,radius,grips,
      position:new THREE.Vector3().setFromMatrixPosition(result).toArray(),player:player.position.toArray()};
  }
  function build(stack:InventoryStack){
    const {length,radius}=woodShape(stack),key=`${length}:${radius}:${woodBatchToneSeed(stack)}`;
    if(mesh&&key===modelKey)return mesh;
    group.clear();modelKey=key;
    mesh=createCampLog(r,stack);mesh.matrixAutoUpdate=false;group.add(mesh);
    return mesh;
  }
  function shoulderAt(stack:InventoryStack){
    const shape=woodShape(stack);
    axis.set(0,0,1).applyAxisAngle(UP,player.rotation.y-.10);
    if(shoulder&&shoulderLeft){
      shoulder.getWorldPosition(origin);shoulderLeft.getWorldPosition(side);
      right.copy(origin).sub(side).setY(0).normalize();
    }else{
      player.localToWorld(origin.set(-.23,1.18,0));
      right.set(-1,0,0).applyAxisAngle(UP,player.rotation.y);
    }
    origin.addScaledVector(UP,shape.radius*.89+.07).addScaledVector(right,.07).addScaledVector(axis,-.16);
    return shoulderMatrix.compose(origin,new THREE.Quaternion().setFromUnitVectors(UP,axis),
      new THREE.Vector3(shape.radius,shape.length,shape.radius));
  }
  function blend(start:THREE.Matrix4,end:THREE.Matrix4,t:number){
    start.decompose(fromPosition,fromRotation,fromScale);end.decompose(toPosition,toRotation,toScale);
    // Both ends of the raw cylinder are equivalent. Do not stand it on end when docking.
    if(startAxis.copy(UP).applyQuaternion(fromRotation).dot(endAxis.copy(UP).applyQuaternion(toRotation))<0)toRotation.multiply(REVERSE_END);
    fromPosition.lerp(toPosition,t);fromRotation.slerp(toRotation,t);fromScale.lerp(toScale,t);
    return result.compose(fromPosition,fromRotation,fromScale);
  }
  return {
    group,
    begin(next:LogTransfer){transfer=next;progress=0;},
    restore(){
      hands.restore();if(actionHands!==hands)actionHands.restore();
      group.visible=false;recorded=null;
    },
    advance(now:number,reduced:boolean){
      if(!transfer)return;
      transfer.started??=now;
      progress=reduced?1:Math.min(1,(now-transfer.started)/time[transfer.kind]);
      if(progress>=1)transfer=null;
    },
    maskGround:()=>transfer?.kind==='lower'?transfer.target:null,
    maskRack:()=>transfer?.kind==='rack'?transfer.target:null,
    action:()=>transfer?{id:`camp-log-${transfer.kind}-${transfer.started}`,seconds:progress*time[transfer.kind],duration:time[transfer.kind]}:null,
    handWeight(inventory:InventoryState){
      return transfer||inventory.stacks.some(stack=>campLog(stack)&&isCarried(stack))?contactWeight(transfer):0;
    },
    groundPose(slots:Slots):CampLogGroundPose|null{
      if(!transfer)return null;
      if(transfer.kind==='rack'){
        const rack=transfer.target&&slots.rack(transfer.target);
        if(!rack)return null;
        const side=transfer.rackSide??1,length=woodShape(transfer.stack).length;
        nearGround.setFromMatrixPosition(rack).z+=side*length*.5;
        const offset=nearGround.x-CAMP_PROPS.logs.x;
        const supportRadius=CAMP_PROPS.logs.radius+MOVEMENT.radius+.01;
        const approach=Math.max(length*.5+.39,Math.sqrt(Math.max(0,supportRadius**2-offset**2)));
        const stand={x:nearGround.x,z:CAMP_PROPS.logs.z+side*approach};
        return {point:nearGround,stand,blend:ramp(progress,.015,.39)*(1-ramp(progress,.84,1)),
          crouch:ramp(progress,.45,.72)*(1-ramp(progress,.86,1))*.98};
      }
      const endpoint=transfer.kind==='raise'?transfer.from:transfer.target?slots.ground(transfer.target):null;
      if(!endpoint||transfer.kind==='raise'&&endpoint.elements[13]>player.position.y+.55)return null;
      const crouch=transfer.kind==='raise'?ramp(progress,.16,.42)*(1-ramp(progress,.46,.81)):
        ramp(progress,.13,.66)*(1-ramp(progress,.74,.99));
      const blend=ramp(progress,0,.29)*(1-ramp(progress,.79,1));
      return {point:nearGround.setFromMatrixPosition(endpoint),blend,crouch};
    },
    present(inventory:InventoryState,slots:Slots,groundActive:boolean,blocked:boolean){
      if(blocked)return;
      const active=transfer,carried=inventory.stacks.find(stack=>campLog(stack)&&isCarried(stack));
      const stack=active?.stack??carried;
      if(!stack)return;
      const shoulderPose=shoulderAt(stack);
      let stage='shoulder';
      const weight=contactWeight(active);
      if(active?.kind==='raise'&&active.from){
        blend(active.from,shoulderPose,ramp(progress,.43,.86));stage='raise';
      }else if(active?.target){
        const end=active.kind==='lower'?slots.ground(active.target):slots.rack(active.target);
        if(!end)return;
        const rack=active.kind==='rack';
        blend(shoulderPose,end,rack?ramp(progress,.39,.79):ramp(progress,.12,.76));stage=active.kind;
      }else result.copy(shoulderPose);
      const model=build(stack);
      model.matrix.copy(result);group.visible=true;
      result.decompose(origin,fromRotation,fromScale);
      axis.copy(UP).applyQuaternion(fromRotation);
      top.copy(UP).addScaledVector(axis,-axis.y).normalize();
      side.crossVectors(axis,top).normalize();
      const holding=stage==='shoulder'?1:stage==='raise'?ramp(progress,.60,.84):1-ramp(progress,.42,.73);
      if(side.dot(right)<0)side.negate();
      const {radius,length:extent}=woodShape(stack);
      const rackBlend=stage==='rack'?ramp(progress,.42,.72):0;
      const approachSide=(active?.rackSide??1)*(axis.z<0?-1:1);
      const rightAlong=THREE.MathUtils.lerp(extent*THREE.MathUtils.lerp(-.11,.11,holding),approachSide*(extent*.5-.015),rackBlend);
      const leftAlong=THREE.MathUtils.lerp(extent*THREE.MathUtils.lerp(.15,.24,holding),approachSide*(extent*.5-.036),rackBlend);
      const rGrip=origin.clone().addScaledVector(axis,rightAlong)
        .addScaledVector(top,radius*THREE.MathUtils.lerp(.91,-.35,holding)).addScaledVector(side,radius*THREE.MathUtils.lerp(.41,.94,holding));
      const lGrip=origin.clone().addScaledVector(axis,leftAlong)
        .addScaledVector(top,radius*THREE.MathUtils.lerp(.96,-.52,holding)).addScaledVector(side,radius*THREE.MathUtils.lerp(-.28,-.85,holding));
      const solver=groundActive?actionHands:hands;
      solver.apply({name:stage,hands:{r:{point:rGrip,weight},l:{point:lGrip,weight}}});
      recorded=info(stack,stage,solver.stats());
    },
    stats:()=>recorded,
  };
}
