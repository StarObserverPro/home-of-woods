import * as THREE from 'three';
import {J01_MOTION} from '../content/character-motion.ts';
import {poseLimbAt} from './seated-pose.ts';
import {createShoeSoles} from './character-soles.ts';

const {work,slope}=J01_MOTION;
const {clamp,smoothstep}=THREE.MathUtils;
type Side='l'|'r';
export type ActionStep={phase:number;slide:number;dx:number;dz:number};
export type ActionFooting={
  kind:'ground'|'crouch'|'cut'|'seated'|'climb'|'sweep';
  groundAt:(x:number,z:number)=>number;
  lift:number;
  trunk?:{x:number;z:number;radius:number};
  seat?:ActionStep & {rising:boolean;meal?:boolean;trail?:import('./trail-rest-presentation.ts').TrailCupPose};
  step?:ActionStep & {bench?:boolean};
  groundReach?:number;
  toolGrip?:Side|'both';
  workSeconds?:number;
  inspection?:boolean;
};

/** Solve the original J01 leg lengths to shoe contacts after the work pose/hand reach. */
export function createJ01ActionFeet(player:THREE.Group,body:THREE.Object3D,pelvis:THREE.Bone,
    bones:ReadonlyMap<string,THREE.Bone>,anchors?:Record<Side,[number,number,number][]>){
  if(!anchors)return null;
  const frameRotation=player.getWorldQuaternion(new THREE.Quaternion()).invert();
  const chains=(['l','r'] as const).map(side=>{
    const thigh=bones.get('thigh_'+side)!,knee=bones.get('calf_'+side)!,foot=bones.get('foot_'+side)!;
    return {
      side,thigh,knee,foot,
      rest:[thigh,knee,foot].map(bone=>[bone,bone.quaternion.clone()] as const),
      neutralPosition:player.worldToLocal(foot.getWorldPosition(new THREE.Vector3())),
      neutralRotation:frameRotation.clone().multiply(foot.getWorldQuaternion(new THREE.Quaternion())),
      anchors:anchors[side].map(point=>new THREE.Vector3(...point)),
      target:new THREE.Vector3(),rotation:new THREE.Quaternion(),
    };
  });
  const orientation=new THREE.Quaternion(),inverse=new THREE.Quaternion();
  const hips=new THREE.Vector3(),localHips=new THREE.Vector3(),first=new THREE.Vector3(),joint=new THREE.Vector3(),sole=new THREE.Vector3();
  const scale=new THREE.Vector3(),forward=new THREE.Vector3(),airPosition=new THREE.Vector3();
  const across=new THREE.Vector3(),tilt=new THREE.Quaternion(),chest=new THREE.Quaternion();
  const spine=bones.get('spine_01')!;
  const toe=new THREE.Vector3(),lever=new THREE.Vector3(),pivot=new THREE.Vector3();
  function grade(at:THREE.Vector3,axis:THREE.Vector3,height:ActionFooting['groundAt'],radius=.15){
    const dx=radius*axis.x,dz=radius*axis.z;
    return Math.atan((height(at.x+dx,at.z+dz)-height(at.x-dx,at.z-dz))/(2*radius));
  }
  function support(chain:typeof chains[number],height:ActionFooting['groundAt']){
    const {foot,target,rotation}=chain;
    foot.getWorldScale(scale);
    let raise=-Infinity;
    for(const anchor of chain.anchors){
      sole.copy(anchor).multiply(scale).applyQuaternion(rotation).add(target);
      raise=Math.max(raise,height(sole.x,sole.z)-sole.y);
    }
    target.y+=raise;
  }
  // Unload the heel around the actual toe. Reproject the entire sole before
  // resolving the knee, otherwise an uphill toe can sink into the ground.
  function rockForward(chain:typeof chains[number],height:ActionFooting['groundAt']){
    const {foot,knee,target,rotation}=chain;
    const shin=knee.getWorldPosition(joint).sub(target);
    const excess=Math.atan2(shin.dot(forward),shin.y)-work.shinLimit;
    if(excess<=0)return false;
    let front=-Infinity;
    foot.getWorldScale(scale);
    for(const anchor of chain.anchors){
      lever.copy(anchor).multiply(scale).applyQuaternion(rotation);
      const z=lever.dot(forward);
      if(z>front){toe.copy(lever);front=z;}
    }
    tilt.setFromAxisAngle(across,work.heelLimit*Math.tanh(excess/work.heelLimit));
    pivot.copy(toe).applyQuaternion(tilt);
    target.add(toe).sub(pivot);
    rotation.premultiply(tilt);
    support(chain,height);
    return true;
  }
  const readSoles=createShoeSoles(body,'ball');
  const beforeClearance=chains.flatMap(({thigh,knee,foot})=>[thigh,knee,foot])
    .map(bone=>({bone,q:bone.quaternion.clone()}));
  let floorAdjusted=false;
  function restoreFloor(){
    if(!floorAdjusted)return;
    for(const {bone,q} of beforeClearance)bone.quaternion.copy(q);
    floorAdjusted=false;
  }

  function braceToe(chain:typeof chains[number],trunk:NonNullable<ActionFooting['trunk']>,air:number){
    const {foot,target,rotation}=chain;
    // Slide the boot along its horizontal approach to the first contact with
    // the trunk. The two toes have different offsets from the centreline.
    foot.getWorldScale(scale);
    let gap=Infinity;
    for(const anchor of chain.anchors){
      sole.copy(anchor).multiply(scale).applyQuaternion(rotation).add(target);
      const dx=trunk.x-sole.x,dz=trunk.z-sole.z;
      const side=dx*across.x+dz*across.z;
      if(Math.abs(side)>trunk.radius)continue;
      gap=Math.min(gap,dx*forward.x+dz*forward.z-Math.sqrt(trunk.radius**2-side**2));
    }
    if(Number.isFinite(gap))target.addScaledVector(forward,clamp(gap,-.16,.24)*air);
  }

  function place(footing:ActionFooting,source:ReadonlyMap<string,THREE.Bone>){
    const seated=footing.kind==='seated',cut=footing.kind==='cut',crouch=footing.kind==='crouch';
    const air=footing.kind==='climb'?THREE.MathUtils.smoothstep(footing.lift,.02,.37):0;
    player.getWorldQuaternion(orientation);
    forward.set(0,0,1).applyQuaternion(orientation);
    pelvis.getWorldPosition(hips);
    across.set(1,0,0).applyQuaternion(orientation);
    const height=footing.groundAt;
    const bank=seated?0:clamp(grade(hips,across,height,.22),-.6,.6)*(1-air);
    if(bank){
      // Terrain can tilt the hip line, not the whole upper body or its targets.
      spine.getWorldQuaternion(chest);
      tilt.setFromAxisAngle(forward,work.pelvisBank*bank);
      pelvis.getWorldQuaternion(inverse).premultiply(tilt);
      pelvis.quaternion.copy(pelvis.parent!.getWorldQuaternion(tilt).invert().multiply(inverse));
      spine.quaternion.copy(spine.parent!.getWorldQuaternion(inverse).invert().multiply(chest));
    }
    if(crouch||cut||footing.kind==='sweep'){
      // Sit the pelvis back as the knees fold. Keep the ground target fixed.
      const depth=footing.groundReach??(1-smoothstep(hips.y-player.getWorldPosition(localHips).y,.48,1.08));
      const behind=crouch?work.crouchSetback*depth:.10*depth;
      const along=localHips.copy(hips).sub(player.getWorldPosition(first)).dot(forward);
      hips.addScaledVector(forward,Math.min(0,.19-behind-along));
    }
    let minimum=-Infinity,maximum=Infinity;
    for(const chain of chains){
      const {side,thigh,knee,foot,rest,neutralPosition,neutralRotation,target,rotation}=chain;

      for(const [bone,quaternion] of rest)bone.quaternion.copy(quaternion);
      target.copy(neutralPosition);
      const step=footing.seat??footing.step;
      const fraction=step?THREE.MathUtils.smoothstep(step.phase,side==='r'?.04:.29,side==='r'?.49:.91):1;
      if(seated){
        target.x*=THREE.MathUtils.lerp(1.08,.85,fraction);
        target.z+=THREE.MathUtils.lerp(.04,.39,fraction);
      }
      else if(cut){target.x*=1.16;target.z+=side==='l'?.10:-.08;}
      else{target.x*=crouch?1.15:1.08;target.z+=crouch?.18:.04;}
      if(cut||footing.kind==='climb'){
        // On a steep cross-slope the high foot cannot stay far behind
        // a lowered pelvis. Bring it under its knee before lifting the heel.
        const uphill=smoothstep((side==='l'?1:-1)*bank,.10,.5);
        target.x*=1-.25*uphill;
        target.z+=(cut&&side==='r'?.24:.14)*uphill;
      }
      player.localToWorld(target);
      if(step){
        target.x+=step.dx*(fraction-step.slide);
        target.z+=step.dz*(fraction-step.slide);
      }
      rotation.copy(orientation).multiply(neutralRotation);
      if(!seated){
        const pitch=slope.pitchLimit*Math.tanh(grade(target,forward,height)/slope.pitchLimit);
        const roll=slope.rollLimit*Math.tanh(grade(target,across,height)/slope.rollLimit);
        rotation.premultiply(tilt.setFromAxisAngle(across,-pitch*(1-air)-work.bracePitch*air))
          .premultiply(tilt.setFromAxisAngle(forward,roll*(1-air)));
      }
      support(chain,height);
      if(step)target.y+=.095*Math.sin(Math.PI*fraction);
      if(air>0){
        const driverFoot=source.get('foot'+side);
        if(driverFoot){
          driverFoot.getWorldPosition(airPosition);
          target.lerp(airPosition,air);
          // The driver supplies the changing foothold. Its foot rotation is
          // unconstrained by the leg IK and may flip on a straight knee.
          if(footing.trunk)braceToe(chain,footing.trunk,air);
        }
      }
      thigh.getWorldPosition(first);knee.getWorldPosition(joint);foot.getWorldPosition(sole);
      const leg=first.distanceTo(joint)+joint.distanceTo(sole);
      const horizontal=Math.hypot(first.x-target.x,first.z-target.z);
      const upper=Math.sqrt(Math.max(0,(leg-.009)**2-horizontal**2));
      maximum=Math.min(maximum,hips.y+target.y+upper-first.y);
      if(!seated){
        const support=footing.kind==='ground'?upper*.955:footing.kind==='sweep'?upper*.93:leg*(crouch?.23:.41)*(1-air);
        minimum=Math.max(minimum,hips.y+target.y+support-first.y);
      }
    }
    // A seat supports the pelvis. Short legs may hang above lower terrain;
    // pulling that supported pelvis down to reach the floor buries the skin.
    if(!seated){
      hips.y=THREE.MathUtils.clamp(hips.y,Math.min(minimum,maximum),maximum);
      pelvis.position.copy(pelvis.parent!.worldToLocal(hips));
    }
    for(const chain of chains){
      const {thigh,knee,foot,target,rotation}=chain;
      poseLimbAt(player,thigh,knee,foot,target,forward);
      if(!seated&&!footing.step&&air===0&&footing.kind!=='climb'&&rockForward(chain,height))
        poseLimbAt(player,thigh,knee,foot,target,forward);
      foot.quaternion.copy(foot.parent!.getWorldQuaternion(inverse).invert().multiply(rotation));
    }
  }
  // Blending two valid joint rotations can arc a sole through the terrain.
  function clearFloor(groundAt:ActionFooting['groundAt'],minimum=.001){
    const {clearance}=readSoles(groundAt);
    if(!clearance.some(height=>height<minimum-.004))return;
    for(const {bone,q} of beforeClearance)q.copy(bone.quaternion);
    floorAdjusted=true;
    for(const [index,{thigh,knee,foot,target,rotation}] of chains.entries()){
      const raise=minimum-clearance[index];
      if(raise<.004)continue;
      foot.getWorldPosition(target);foot.getWorldQuaternion(rotation);
      target.y+=raise;
      thigh.getWorldPosition(first);knee.getWorldPosition(joint);forward.subVectors(joint,first).normalize();
      poseLimbAt(player,thigh,knee,foot,target,forward);
      foot.quaternion.copy(foot.parent!.getWorldQuaternion(inverse).invert().multiply(rotation));
    }
  }
  return {place,clearFloor,restoreFloor};
}
