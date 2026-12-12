import * as THREE from 'three';
import {atLocation,groundId} from '../domain/carrying.ts';
import {stackKey} from '../domain/inventory.ts';
import type {InventoryStack,InventoryState} from '../domain/inventory.ts';
import {isCarried,transportLocation} from '../domain/transport-location.ts';
import type {CarryIntent} from '../domain/carrying.ts';
import type {Point} from '../content/world.ts';
import {MOVEMENT} from '../content/world.ts';
import {LOG_DRAG,LOG_MOVE_SECONDS} from '../content/carrying.ts';
import {createTimberSkid,createTimberAlignment,createTimberTrail} from './timber-skid.ts';
import {createCampHeldSticks,isHeldStick,isStick} from './camp-held-sticks.ts';
import type {Collider} from '../world/layout.ts';
import {canTraverse} from '../world/traversal.ts';
import {heightAt} from '../world/surface.ts';
import type {TravelAccess} from '../world/regions.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {woodShape} from '../domain/woodcraft.ts';
import {woodBatchToneSeed} from '../content/wood-tones.ts';
import {ramp} from './actions/motion.js';
import {createCampLog} from './camp-log-model.ts';
import {createExpeditionHandPose} from './expedition-work-pose.ts';
import type {Resources} from './resources.ts';

type Slots={ground:(id:string)=>THREE.Matrix4|null;rack:(key:string)=>THREE.Matrix4|null};
const time={...LOG_MOVE_SECONDS,scoop:LOG_DRAG.lightHandlingSeconds};
type LogTransfer={kind:keyof typeof time;stack:InventoryStack;from:THREE.Matrix4|null;target:string|null;started:number|null;anchor:Point;rackSide?:number;armful?:boolean};
export type CampLogGroundPose={point:THREE.Vector3;blend:number;crouch:number;stand?:Point};
const campLog=(stack:InventoryStack)=>stack.itemId==='wood';
const carryingLog=(stack:InventoryStack)=>campLog(stack)&&isCarried(stack);

/** Capture a source only from the committed camp carry command and its real inventory delta. */
export function campLogTransfer(before:InventoryState,after:InventoryState,intent:CarryIntent,player:Point,slots:Slots):LogTransfer|null{
  if(intent.kind==='method')return null;
  const moved=before.stacks.find(stack=>(campLog(stack)||intent.kind==='take'&&isStick(stack))&&
    (intent.kind==='store'?isCarried(stack)&&(!intent.key||stackKey(stack)===intent.key):stackKey(stack)===intent.key));
  if(!moved)return null;
  const key=stackKey(moved),anchor={x:player.x,z:player.z};
  if((after.stacks.find(stack=>stackKey(stack)===key)?.quantity??0)>=moved.quantity)return null;
  // Use the actual admitted drop and lot, including a new weather lot when
  // the incoming piece cannot stack with drier timber on the same support.
  const targetKind=intent.kind==='drop'?'ground':intent.kind==='store'?undefined:'carried';
  const prior=new Map(before.stacks.filter(s=>s.itemId===moved.itemId).map(s=>[stackKey(s),s.quantity]));
  const destination=after.stacks.find(stack=>{
    if(stack.itemId!==moved.itemId)return false;
    const location=transportLocation(stack);
    if(location?.kind!==targetKind)return false;
    const finalKey=stackKey(stack);
    if(stack.quantity<=(prior.get(finalKey)??0))return false;
    const expected=atLocation(moved,location);
    if(!prior.has(finalKey)&&typeof stack.woodLot==='string')expected.woodLot=stack.woodLot;
    return stackKey(expected)===finalKey;
  });
  if(!destination)return null;
  if(intent.kind==='drop'||intent.kind==='store'){
    return {kind:intent.kind==='drop'?'lower':'rack',stack:moved,from:null,target:intent.kind==='drop'?groundId(destination):stackKey(destination),
      anchor,rackSide:player.z>=CAMP_PROPS.logs.z?1:-1,started:null};
  }
  if(!campLog(moved)){
    const source=transportLocation(moved);
    return source?.kind==='ground'?{kind:'scoop',stack:moved,from:null,target:null,started:null,
      armful:before.stacks.some(isHeldStick),anchor}:null;
  }
  const from=intent.kind==='take'?slots.ground(groundId(moved)):slots.rack(key);
  return from?{kind:'raise',stack:moved,from,target:null,started:null,anchor}:null;
}

/** Only the current scene clock blends the admitted batch between visible supports. */
export function createCampLogCarry(r:Resources,player:THREE.Group,standardRig:THREE.Object3D,
    actionRig:THREE.Object3D,nativeRig?:THREE.Object3D,blockers:Collider[]=[]){
  const group=new THREE.Group();group.name='camp-carried-log';
  const hands=createExpeditionHandPose(player,nativeRig??standardRig,!!nativeRig);
  const actionHands=nativeRig?hands:createExpeditionHandPose(player,actionRig,false);
  const rig=nativeRig??standardRig;
  const shoulder=rig.getObjectByName(nativeRig?'upperarm_r':'upperarm.r')??rig.getObjectByName('upperarmr');
  const shoulderLeft=rig.getObjectByName(nativeRig?'upperarm_l':'upperarm.l')??rig.getObjectByName('upperarml');
  const torso=rig.getObjectByName(nativeRig?'spine_01':'spine');
  const spineRest=new THREE.Quaternion(),rotation=new THREE.Quaternion(),turn=new THREE.Quaternion();
  const axis=new THREE.Vector3(),right=new THREE.Vector3(),origin=new THREE.Vector3(),side=new THREE.Vector3();
  const nearGround=new THREE.Vector3(),lGrip=new THREE.Vector3(),rGrip=new THREE.Vector3(),grasp=new THREE.Vector3();
  const barLeft=new THREE.Vector3(),barRight=new THREE.Vector3();
  const result=new THREE.Matrix4(),tow=new THREE.Matrix4();
  const trail=createTimberTrail(),align=createTimberAlignment();
  let skid:ReturnType<typeof createTimberSkid>|null=null,sticks:ReturnType<typeof createCampHeldSticks>|null=null;
  let mesh:ReturnType<typeof createCampLog>|null=null,modelKey='';
  let transfer:LogTransfer|null=null,progress=1,leaning=false,guided=false,moving=false;
  let recorded:ReturnType<typeof info>|null=null;
  let nearby:Collider[]=[],cx=Infinity,cz=Infinity;
  function contactWeight(active:LogTransfer|null){
    if(active?.kind==='scoop')return active.armful?1:ramp(progress,.02,.36);
    if(active?.kind==='raise')return ramp(progress,.13,.40);
    if(active)return 1-ramp(progress,active.kind==='rack'?.60:.66,active.kind==='rack'?.75:.92);
    return 1;
  }
  function info(stack:InventoryStack,stage:string,grips:ReturnType<typeof hands.stats>){
    const {length,radius}=woodShape(stack);
    return {stage,progress:transfer?progress:1,length,radius,grips,
      position:origin.toArray(),player:player.position.toArray()};
  }
  function build(stack:InventoryStack){
    const {length,radius}=woodShape(stack),key=`${length}:${radius}:${woodBatchToneSeed(stack)}`;
    if(mesh&&key===modelKey)return mesh;
    mesh?.removeFromParent();modelKey=key;
    mesh=createCampLog(r,stack);mesh.matrixAutoUpdate=false;group.add(mesh);
    return mesh;
  }
  // Apply effort above the pelvis, preserving both solved sole contacts.
  function pull(amount:number){
    right.set(1,0,0).applyQuaternion(player.quaternion);
    if(torso?.parent&&amount>0){
      leaning=true;spineRest.copy(torso.quaternion);
      torso.parent.getWorldQuaternion(rotation).invert();
      turn.setFromAxisAngle(axis.copy(right).applyQuaternion(rotation),amount*(moving?.215:.087));
      torso.quaternion.premultiply(turn);
    }
    if(shoulder&&shoulderLeft){
      shoulder.getWorldPosition(grasp);grasp.lerp(shoulderLeft.getWorldPosition(side),.5);
    }else grasp.copy(player.position).y+=1.74;
  }
  function reset(){trail.reset();guided=false;transfer=null;progress=1;}
  return {
    group,reset,
    begin(next:LogTransfer){
      if(next.kind==='raise')trail.reset();
      transfer=next;progress=0;
    },
    // Use the gameplay position, never the temporary crouch and unloading steps.
    guide(inventory:InventoryState,point:Point&{facing:number;moving:boolean},
        height:(x:number,z:number)=>number,access:TravelAccess){
      const stack=transfer?.stack??inventory.stacks.find(carryingLog);
      if(!stack||!campLog(stack)){trail.reset();return;}
      moving=point.moving;
      if(Math.abs(point.x-cx)>2||Math.abs(point.z-cz)>2){
        cx=point.x;cz=point.z;
        nearby=blockers.filter(c=>Math.abs(c.x-cx)<7+('radius'in c?c.radius:c.halfX)&&
          Math.abs(c.z-cz)<7+('radius'in c?c.radius:c.halfZ));
      }
      const fits=(x:number,z:number,radius:number)=>!nearby.some(c=>'radius'in c?
        (x-c.x)**2+(z-c.z)**2<(c.radius+radius)**2:
        Math.abs(x-c.x)<c.halfX+radius&&Math.abs(z-c.z)<c.halfZ+radius)&&canTraverse(x,z,access,radius);
      const source=transfer?.from?.elements;
      const facing=source?Math.atan2(point.x-source[12],point.z-source[14]):point.facing;
      tow.copy(trail.sample(point,facing,woodShape(stack),height,fits));guided=true;
    },
    heading(facing:number){
      if(!guided)return facing;
      const angle=trail.bearing(),d=Math.atan2(Math.sin(facing-angle),Math.cos(facing-angle));
      const lead=angle+THREE.MathUtils.clamp(d,-.85,.85)*(moving?1:0);
      const amount=transfer?.kind==='raise'?ramp(progress,.41,.95):transfer?1-ramp(progress,.015,.45):1;
      return facing+Math.atan2(Math.sin(lead-facing),Math.cos(lead-facing))*amount;
    },
    restore(){
      hands.restore();if(actionHands!==hands)actionHands.restore();
      if(leaning&&torso)torso.quaternion.copy(spineRest);
      if(mesh)mesh.visible=false;
      if(skid)skid.root.visible=false;
      if(sticks)sticks.root.visible=false;
      group.visible=leaning=guided=false;recorded=null;
    },
    advance(now:number,reduced:boolean){
      if(!transfer)return;
      transfer.started??=now;
      progress=reduced?1:Math.min(1,(now-transfer.started)/time[transfer.kind]);
      if(progress>=1)transfer=null;
    },
    maskGround:()=>transfer?.kind==='lower'?transfer.target:null,
    maskRack:()=>transfer?.kind==='rack'?transfer.target:null,
    action:()=>transfer&&transfer.kind!=='scoop'?{id:`camp-log-${transfer.kind}-${transfer.started}`,seconds:progress*time[transfer.kind],duration:time[transfer.kind]}:null,
    handWeight(inventory:InventoryState){
      return transfer||inventory.stacks.some(stack=>carryingLog(stack)||isHeldStick(stack))?contactWeight(transfer):0;
    },
    groundPose(slots:Slots):CampLogGroundPose|null{
      if(!transfer)return null;
      if(transfer.kind==='scoop'){
        const p=transportLocation(transfer.stack);
        if(p?.kind!=='ground')return null;
        // Keep the short stoop close to the player's feet even when a pile
        // was reached from the outer edge of the interaction radius.
        const {x,z}=transfer.anchor;
        nearGround.set(p.x-x,0,p.z-z).clampLength(.66,1.01);
        nearGround.x+=x;nearGround.z+=z;
        const blend=ramp(progress,0,.36)*(1-ramp(progress,.49,1));
        return {point:nearGround,blend,crouch:blend*.91};
      }
      if(transfer.kind==='rack'){
        const rack=transfer.target&&slots.rack(transfer.target);
        if(!rack)return null;
        const side=transfer.rackSide??1,length=woodShape(transfer.stack).length;
        // Clear a lane beside the approaching log. Follow the near end with
        // the hands, releasing once its weight is on the two rack sleepers.
        nearGround.setFromMatrixPosition(rack);
        const clearance=.68+woodShape(transfer.stack).radius;
        const x=nearGround.x+(nearGround.x>=CAMP_PROPS.logs.x?clearance:-clearance);
        const supportRadius=CAMP_PROPS.logs.radius+MOVEMENT.radius+.01;
        const approach=Math.max(2.25,Math.sqrt(Math.max(0,supportRadius**2-(x-CAMP_PROPS.logs.x)**2)));
        const stand={x,z:CAMP_PROPS.logs.z+side*approach};
        nearGround.z+=side*THREE.MathUtils.lerp(approach+.45,length*.5,ramp(progress,.47,.8));
        return {point:nearGround,stand,blend:ramp(progress,.015,.35)*(1-ramp(progress,.76,1)),
          crouch:ramp(progress,.31,.52)*(1-ramp(progress,.63,.83))*.96};
      }
      const endpoint=transfer.kind==='raise'?transfer.from:transfer.target?slots.ground(transfer.target):null;
      if(!endpoint||transfer.kind==='raise'&&endpoint.elements[13]>player.position.y+.55)return null;
      const crouch=transfer.kind==='raise'?ramp(progress,.16,.42)*(1-ramp(progress,.46,.81)):
        ramp(progress,.13,.66)*(1-ramp(progress,.74,.99));
      const blend=ramp(progress,0,.29)*(1-ramp(progress,transfer.kind==='raise'?.51:.79,1));
      // Aim at the nearest accessible patch of bark. An end-on approach
      // must not put the worker's feet inside a long horizontal stem.
      nearGround.setFromMatrixPosition(endpoint);
      axis.setFromMatrixColumn(endpoint,1).setY(0);
      const extent=axis.length()/2;axis.normalize();
      const {x,z}=transfer.anchor;
      const along=(x-nearGround.x)*axis.x+(z-nearGround.z)*axis.z;
      nearGround.addScaledVector(axis,THREE.MathUtils.clamp(along,-extent+.045,extent-.045));
      const gap=(z-nearGround.z)*axis.x-(x-nearGround.x)*axis.z;
      if(Math.abs(gap)<.58&&Math.abs(along)<extent+.45){
        const direction=gap<0?-.65:.65;
        const stand={x:nearGround.x-direction*axis.z,z:nearGround.z+direction*axis.x};
        return {point:nearGround,stand,blend,crouch};
      }
      return {point:nearGround,blend,crouch};
    },
    present(inventory:InventoryState,slots:Slots,groundActive:boolean,blocked:boolean){
      if(blocked)return;
      const active=transfer,stack=active?.stack??inventory.stacks.find(carryingLog);
      const solver=groundActive?actionHands:hands;
      if(!stack||active?.kind==='scoop'){
        const carried=inventory.stacks.find(isHeldStick);if(!carried)return;
        if(!sticks){sticks=createCampHeldSticks(r);group.add(sticks.root);}
        pull(0);
        axis.set(Math.sin(player.rotation.y),0,Math.cos(player.rotation.y));
        origin.copy(grasp).addScaledVector(axis,.44);origin.y-=.315;
        const stage=active?.kind??'armful',weight=contactWeight(active);
        if(active&&groundActive){
          // Once a bundle is in the hands, dip it briefly to add the next layer.
          const bend=(active.armful?ramp(progress,0,.36):1)*(1-ramp(progress,.4,.83));
          nearGround.copy(player.position).addScaledVector(axis,.67);nearGround.y+=.13;
          origin.lerp(nearGround,bend);
        }
        sticks.hold(inventory.stacks,origin,player.rotation.y,lGrip,rGrip);
        solver.apply({name:stage,hands:{r:{point:rGrip,weight},l:{point:lGrip,weight}}});
        group.visible=true;recorded=info(carried,stage,solver.stats());return;
      }
      const {radius,length}=woodShape(stack);
      if(!guided)tow.copy(trail.sample(player.position,player.rotation.y,{radius,length},heightAt));
      const stage=active?.kind??'drag';
      const support=active?.from??(active?.target?(active.kind==='rack'?slots.rack(active.target):slots.ground(active.target)):null);
      if(active&&!support)return;
      const dock=stage==='raise'?1-ramp(progress,.40,.88):stage==='rack'?ramp(progress,.22,.76):
        stage==='lower'?ramp(progress,.12,.70):0;
      if(support)align(result,tow,support,dock);else result.copy(tow);
      if(stage==='rack'&&support){
        // Turn the leading end into the lane before sliding the piece forward.
        result.elements[12]=THREE.MathUtils.lerp(tow.elements[12],support.elements[12],ramp(progress,.07,.38));
      }
      const model=build(stack);
      model.matrix.copy(result);model.matrixWorldNeedsUpdate=true;model.visible=group.visible=true;
      const weight=contactWeight(active),tension=1-ramp(dock,.04,.66);
      pull(tension);
      // Both palms find the bar behind the hips; the rope ends then use the
      // solved palms so the cord remains attached through the stride cycle.
      axis.set(Math.sin(player.rotation.y),0,Math.cos(player.rotation.y));
      const turnThrough=stage==='raise'?1-ramp(progress,.67,.89):0;
      grasp.addScaledVector(axis,-.425+.81*turnThrough);
      grasp.y-=.52;
      barLeft.copy(grasp).addScaledVector(right,.34);
      barRight.copy(grasp).addScaledVector(right,-.34);
      origin.setFromMatrixPosition(result);
      axis.setFromMatrixColumn(result,1).normalize();
      const offset=THREE.MathUtils.clamp(side.subVectors(player.position,origin).dot(axis),-.46*length,.46*length);
      grasp.copy(origin).addScaledVector(axis,offset);
      side.subVectors(player.position,grasp).setY(0).normalize();
      grasp.addScaledVector(side,radius*.45);grasp.y+=radius*.84;
      lGrip.copy(grasp).addScaledVector(right,.135).lerp(barLeft,tension);
      rGrip.copy(grasp).addScaledVector(right,-.135).lerp(barRight,tension);
      solver.apply({name:stage,hands:{r:{point:rGrip,weight},l:{point:lGrip,weight}}});
      if(tension>.02){
        if(!skid){skid=createTimberSkid(r);group.add(skid.root);}
        solver.palm('l',lGrip);solver.palm('r',rGrip);
        skid.update(result,lGrip,rGrip,moving?1:.18);
      }
      recorded=info(stack,stage,solver.stats());
    },
    stats:()=>recorded,
  };
}
