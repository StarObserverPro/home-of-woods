import * as THREE from 'three';
import {poseLimbAt} from './seated-pose.ts';
import {J01_MOTION} from '../content/character-motion.ts';

type Kind='stand'|'walk'|'run';
type Side='l'|'r';
type Point=[number,number,number];
type Terrain=(x:number,z:number)=>number;
type Gait={
  clips:Record<Kind,{name:string;stride:number;stance:number;contacts?:Record<Side,[number,number]>}>;
  worldScale:number;
  walkSpeed:number;runSpeed:number;
  support:Record<Side,Point[]>;
  neutral:Record<Side,Point>;
};

export type StrideSample={
  mode:'idle'|'walk'|'run';
  distance:number;
  backward?:boolean;
  /** Absolute progress of a scheduled final step, including the turn to face work. */
  plant?:number;
  seconds:number;
  reset?:boolean;
  groundAt?:Terrain;
};

const {clamp,lerp,smoothstep:ease}=THREE.MathUtils;
const sides=['l','r'] as const;
const slope=J01_MOTION.slope;
const footClearance=.0015;

export function createJ01Stride(actor:THREE.Object3D,root:THREE.Group,player:THREE.Group,
  mixer:THREE.AnimationMixer,clips:THREE.AnimationClip[],bones:ReadonlyMap<string,THREE.Bone>){
  const gait=actor.userData.j01Gait as Gait|undefined;
  if(!gait?.neutral||gait.walkSpeed<=0||gait.worldScale<=0)return null;
  const {clips:profiles,worldScale,walkSpeed,runSpeed}=gait;
  const stand=clips.find(clip=>clip.name===profiles.stand.name);
  const walk=clips.find(clip=>clip.name===profiles.walk.name);
  const run=clips.find(clip=>clip.name===profiles.run.name);
  if(!stand||!walk?.duration||!run?.duration)return null;
  const walkDuration=walk.duration,runDuration=run.duration;
  const standAction=mixer.clipAction(stand).setLoop(THREE.LoopOnce,1);
  const walkAction=mixer.clipAction(walk);
  const runAction=mixer.clipAction(run);
  const actions=[standAction,walkAction,runAction];
  const initialYaw=root.rotation.y;
  const hips=bones.get('Pelvis')!,spine=bones.get('spine_01')!;
  const legs=sides.map(side=>({
    thigh:bones.get('thigh_'+side)!,knee:bones.get('calf_'+side)!,foot:bones.get('foot_'+side)!,
    sole:gait.support[side].map(p=>new THREE.Vector3(...p)),neutral:new THREE.Vector3(...gait.neutral[side]),
    last:new THREE.Vector3(),lastClearance:0,planted:false,lastRotation:new THREE.Quaternion(),
    wanted:new THREE.Vector3(),raw:new THREE.Vector3(),pole:new THREE.Vector3(),scale:new THREE.Vector3(),
    standing:new THREE.Vector3(),stanceOffset:new THREE.Vector3(),
    rotation:new THREE.Quaternion(),
    start:new THREE.Vector3(),length:0,groundShift:0,load:0,contact:0,air:0,lift:0,socketRise:0,bendLimited:false,
  }));
  const poseBase=[hips,spine,...legs.flatMap(({thigh,knee,foot})=>[thigh,knee,foot])]
    .map(bone=>({bone,position:bone.position.clone(),rotation:bone.quaternion.clone()}));
  const point=new THREE.Vector3(),joint=new THREE.Vector3(),axis=new THREE.Vector3(),hip=new THREE.Vector3();
  const sideways=new THREE.Vector3(),forward=new THREE.Vector3(),travel=new THREE.Vector3();
  const pitch=new THREE.Quaternion(),tilt=new THREE.Quaternion(),rotation=new THREE.Quaternion(),chestBeforeTilt=new THREE.Quaternion();
  let onSlope=false;
  let phase=.13,amount=0,runAmount=0,heading=0,active=false;
  let wasMoving=false,poseAdjusted=false,speed=0,strideScale=1;
  let settle:{support:number;elapsed:number;duration:number;amount:number;phase:number;advance:number;hipY:number}|null=null;

  function restoreSample(){
    if(!poseAdjusted)return;
    // AnimationMixer may skip writing a repeated sample. Undo both IK and
    // follow-through before feeding it the next animation sample.
    for(const {bone,position,rotation} of poseBase){
      bone.position.copy(position);
      bone.quaternion.copy(rotation);
    }
    poseAdjusted=false;
  }

  function saveSample(){
    for(const saved of poseBase){
      saved.position.copy(saved.bone.position);
      saved.rotation.copy(saved.bone.quaternion);
    }
    poseAdjusted=true;
  }

  function limitKneePole(pole:THREE.Vector3,direction:THREE.Vector3){
    forward.copy(travel);
    forward.addScaledVector(direction,-forward.dot(direction));
    if(forward.lengthSq()<1e-10)return false;
    forward.normalize();
    pole.addScaledVector(direction,-pole.dot(direction));
    if(pole.lengthSq()<1e-10){pole.copy(forward);return true;}
    pole.normalize();
    const dot=pole.dot(forward),minimum=J01_MOTION.kneeForwardDot;
    if(dot>=minimum)return false;
    // A few captured terminal-extension frames reverse the bend plane on this
    // short rig. Terrain IK must not magnify that tiny reversal into a back bend.
    point.copy(pole).addScaledVector(forward,-dot);
    if(point.lengthSq()<1e-10)pole.copy(forward);
    else pole.copy(forward).multiplyScalar(minimum)
      .addScaledVector(point.normalize(),Math.sqrt(1-minimum*minimum));
    return true;
  }

  function reset(){
    restoreSample();
    for(const action of actions)action.stop();
    root.rotation.y=initialYaw;
    onSlope=false;
    active=false;
    phase=.13;
    amount=0;
    runAmount=0;
    speed=0;
    strideScale=1;
    wasMoving=false;
    settle=null;
  }

  function startSettle(){
    const [a,b]=legs;
    // A downhill shoe can be lower in world Y while still in its swing.
    // Pick stance first and compare the gap to ground under each boot.
    const support=a.planted!==b.planted?Number(b.planted):Number(a.lastClearance>b.lastClearance);
    const duration=lerp(.35,.42,runAmount);
    const stride=lerp(profiles.walk.stride,profiles.run.stride,runAmount)*worldScale*strideScale;
    settle={support,elapsed:0,duration,amount,phase,advance:Math.min(.14,speed*.063/stride),hipY:hips.getWorldPosition(hip).y};
  }

  function soleSpan(leg:typeof legs[number],position:THREE.Vector3,q:THREE.Quaternion,terrain?:Terrain){
    let clearance=Infinity;
    for(const anchor of leg.sole){
      point.copy(anchor).multiply(leg.scale).applyQuaternion(q).add(position);
      clearance=Math.min(clearance,point.y-(terrain?terrain(point.x,point.z):player.position.y));
    }
    return clearance;
  }

  function gradeAt({x,z}:THREE.Vector3,axis:THREE.Vector3,probe:number,terrain:Terrain){
    const dx=axis.x*probe,dz=axis.z*probe;
    return Math.atan((terrain(x+dx,z+dz)-terrain(x-dx,z-dz))/(2*probe));
  }

  function groundTilt(position:THREE.Vector3,terrain:Terrain,weight:number){
    const along=gradeAt(position,travel,.12,terrain),across=gradeAt(position,sideways,.12,terrain);
    onSlope||=Math.abs(along)+Math.abs(across)>.001;
    // A heel strike or toe-off already rotates the boot. Blend in terrain
    // alignment during support and leave the unloaded foot free to swing.
    const toeUp=slope.pitchLimit*Math.tanh(along/slope.pitchLimit)*weight;
    const roll=slope.rollLimit*Math.tanh(across/slope.rollLimit)*weight;
    return tilt.setFromAxisAngle(travel,roll).multiply(pitch.setFromAxisAngle(sideways,-toeUp));
  }

  function standingTargets(terrain?:Terrain){
    const [left,right]=legs;
    for(const leg of legs){
      actor.localToWorld(leg.standing.copy(leg.neutral));
      leg.stanceOffset.set(0,0,0);
    }
    if(!terrain)return;
    const a=left.standing,b=right.standing;
    const level=ease(Math.abs(terrain(a.x,a.z)-terrain(b.x,b.z)),.038,.18);
    if(level===0)return;
    // On a cross-slope a wide stance overflexes the uphill knee. Stagger the
    // boots as they move closer across the grade, preserving room for each toe.
    point.copy(a).sub(b);
    const narrower=(.112-point.dot(sideways))*.5*level;
    const stagger=(.335-point.dot(travel))*.5*level;
    left.stanceOffset.copy(sideways).multiplyScalar(narrower).addScaledVector(travel,stagger);
    right.stanceOffset.copy(left.stanceOffset).negate();
    a.add(left.stanceOffset);
    b.add(right.stanceOffset);
  }

  function placeFeet(terrain:Terrain|undefined,runBlend:number){
    const progress=settle?settle.elapsed/settle.duration:0;
    const tracking=ease(amount,0,1)*(settle?1-ease(progress,0,.44):1);
    const forwardLean=settle?Math.sin(Math.PI*ease(progress,0,1))*lerp(.046,.076,runBlend)*settle.amount:0;
    travel.set(Math.sin(heading),0,Math.cos(heading));
    sideways.set(travel.z,0,-travel.x);
    const along=terrain?gradeAt(player.position,travel,.30,terrain):0;
    const across=terrain?gradeAt(player.position,sideways,.19,terrain):0;
    const incline=clamp(along,-.56,.56),bank=clamp(across,-.56,.56);
    const grade=Math.hypot(incline,bank);
    onSlope=grade>.001;
    if(settle||amount<1)standingTargets(terrain);
    let changed=forwardLean>.0001||onSlope,weightedShift=0,totalLoad=0,commonRise=Infinity;
    for(const [index,leg] of legs.entries()){
      const {thigh,knee,foot,raw,wanted,pole,start}=leg;
      foot.getWorldPosition(raw);
      foot.getWorldQuaternion(leg.rotation);
      foot.getWorldScale(leg.scale);
      thigh.getWorldPosition(start);
      knee.getWorldPosition(joint);
      leg.length=start.distanceTo(joint)+joint.distanceTo(raw)-.00002;
      axis.copy(raw).sub(start).normalize();
      pole.copy(joint).sub(start);
      pole.addScaledVector(axis,-pole.dot(axis));
      if(pole.lengthSq()<1e-8)pole.copy(travel);
      leg.bendLimited=limitKneePole(pole,axis);
      wanted.copy(raw);
      const authoredLift=Math.max(0,soleSpan(leg,raw,leg.rotation));
      leg.lift=authoredLift;
      const side=sides[index];
      const w=profiles.walk.contacts?.[side]??[index*.5,profiles.walk.stance];
      const r=profiles.run.contacts?.[side]??[index*.5,profiles.run.stance];
      const origin=lerp(w[0],r[0],runBlend),duration=lerp(w[1],r[1],runBlend);
      const age=(phase-origin+1.18)%1-.18;
      leg.contact=ease(age,-.055,.085)*(1-ease(age,duration-.15,duration+.025));
      // Use gait timing for toe-off and landing. A swinging toe can skim
      // the ground again without becoming a second support.
      leg.air=1-ease(age,-.17,.005)*(1-ease(age,duration-.13,duration+.055));
      let lift=authoredLift;
      if(settle){
        const primary=index===settle.support;
        const step=primary?ease(progress,.60,1):ease(progress,.06,.64);
        wanted.x=lerp(leg.last.x,leg.standing.x,step);
        wanted.z=lerp(leg.last.z,leg.standing.z,step);
        const distance=Math.hypot(leg.last.x-leg.standing.x,leg.last.z-leg.standing.z);
        const arc=(primary?clamp(distance*.19,0,.065):clamp(distance*.22,0,.105))*Math.sin(Math.PI*step)**2;
        lift=Math.max(0,leg.lastClearance)*(1-ease(progress,0,primary?.29:.58))+arc;
      }else{
        if(amount<1)wanted.addScaledVector(leg.stanceOffset,1-tracking);
        const reach=(wanted.x-player.position.x)*travel.x+(wanted.z-player.position.z)*travel.z;
        wanted.addScaledVector(travel,(strideScale-1)*reach*tracking);
      }
      if(terrain){
        const loaded=lerp(1,leg.contact,tracking);
        leg.rotation.premultiply(groundTilt(wanted,terrain,loaded*(1-ease(lift,.012,.14))));
      }
      if(settle)leg.rotation.slerp(leg.lastRotation,1-ease(progress,0,.48));
      const difference=soleSpan(leg,wanted,leg.rotation,terrain);
      wanted.y+=lift+footClearance-difference;
      leg.load=1-.82*ease(lift,.014,.14);
      leg.groundShift=terrain?terrain(wanted.x,wanted.z)-player.position.y:0;
      onSlope||=Math.abs(leg.groundShift)>.001;
      commonRise=Math.min(commonRise,wanted.y-raw.y-leg.groundShift);
      weightedShift+=leg.groundShift*leg.load;
      totalLoad+=leg.load;
      changed||=wanted.distanceToSquared(raw)>1e-7;
      changed||=foot.getWorldQuaternion(rotation).angleTo(leg.rotation)>.001;
      changed||=leg.bendLimited;
    }
    // A level surface already has the captured support and swing baked into the clip.
    // Keep terminal extension and both flight intervals intact in steady locomotion.
    if(!onSlope && !settle && amount>=1 && legs.every(leg=>Math.abs(leg.groundShift)<.0001 &&
      Math.abs(soleSpan(leg,leg.raw,leg.foot.getWorldQuaternion(rotation),terrain)-soleSpan(leg,leg.raw,rotation))<.0001)){
      if(legs.some(leg=>leg.bendLimited)){
        saveSample();
        for(const {thigh,knee,foot,raw,pole,rotation:footRotation,bendLimited} of legs){
          if(!bendLimited)continue;
          poseLimbAt(player,thigh,knee,foot,raw,pole);
          foot.quaternion.copy(foot.parent!.getWorldQuaternion(rotation).invert().multiply(footRotation));
        }
      }
      return;
    }
    if(!changed)return;
    saveSample();

    hips.getWorldPosition(hip);
    const base=hip.y;
    // Roll only part of the way up the bank. The remaining difference
    // between the two support heights belongs to the two legs. The spine
    // counterbalances the roll and leans into an ascent independently.
    const roll=bank*slope.pelvisRollShare;
    const lean=incline*(incline>0?slope.uphillLean:slope.downhillLean)*lerp(.32,1,tracking);
    if(roll||lean){
      spine.getWorldQuaternion(chestBeforeTilt);
      tilt.setFromAxisAngle(travel,roll).multiply(pitch.setFromAxisAngle(sideways,incline*slope.pelvisPitchShare));
      hips.getWorldQuaternion(rotation).premultiply(tilt);
      hips.quaternion.copy(hips.parent!.getWorldQuaternion(tilt).invert().multiply(rotation));
      tilt.setFromAxisAngle(travel,roll*slope.chestRollShare).multiply(pitch.setFromAxisAngle(sideways,lean));
      chestBeforeTilt.premultiply(tilt);
      spine.quaternion.copy(spine.parent!.getWorldQuaternion(tilt).invert().multiply(chestBeforeTilt));
    }
    let supportShift=0,supportLoad=0;
    for(const leg of legs){
      const y=leg.start.y;
      leg.thigh.getWorldPosition(leg.start);
      leg.socketRise=leg.start.y-y;
      supportShift+=leg.contact*(leg.wanted.y-leg.raw.y-leg.socketRise);
      supportLoad+=leg.contact;
    }
    // The front edge of a wide boot lifts both ankles when facing uphill.
    // Carry this common offset into the standing pose instead of squatting.
    const standShift=.48*weightedShift/totalLoad+Math.max(0,commonRise)*ease(grade,0,.22);
    // Following the full rise of a loaded boot cancels almost all knee
    // flexion. Keep the pelvis near the grade under the body, even as
    // support changes sides. Constrain its final height by both leg lengths.
    const length=(legs[0].length+legs[1].length)*.5;
    const drop=length*Math.max(0,-incline)*slope.descentDrop;
    const travelShift=slope.supportFollow*supportShift/Math.max(1,supportLoad)-drop;
    const vertical=lerp(standShift,travelShift,tracking);
    for(const leg of legs){
      // Follow the loaded boot with the pelvis. The unloaded boot clears the
      // surface under it and is free to follow the body over lower ground.
      const swing=Math.max(leg.wanted.y-Math.max(0,leg.lift-.055),leg.raw.y+vertical+leg.socketRise);
      if(!settle)leg.wanted.y=lerp(leg.wanted.y,swing,tracking*leg.air);
    }
    const shift=forwardLean-length*Math.abs(incline)*slope.hipSetback*tracking;
    const forwardX=shift*travel.x,forwardZ=shift*travel.z;
    let weightX=0,weightZ=0;
    if(settle){
      const supportingFoot=legs[settle.support].wanted;
      const weight=.16*Math.sin(Math.PI*ease(progress,0,.75));
      weightX=clamp(supportingFoot.x-hip.x,-.32,.32)*weight;
      weightZ=clamp(supportingFoot.z-hip.z,-.32,.32)*weight;
    }
    let maxHip=Infinity;
    for(const leg of legs){
      const horizontal=Math.hypot(leg.start.x+forwardX+weightX-leg.wanted.x,
        leg.start.z+forwardZ+weightZ-leg.wanted.z);
      // Do not lock the knee exactly straight when the lower boot is at full reach.
      const reserve=lerp(.004,.009,lerp(1,leg.contact,tracking))*ease(grade,0,.28);
      const reach=Math.sqrt(Math.max(0,(leg.length*(1-reserve))**2-horizontal**2));
      maxHip=Math.min(maxHip,base+leg.wanted.y+reach-leg.start.y);
    }
    hip.x+=forwardX+weightX;
    hip.z+=forwardZ+weightZ;
    const hipY=clamp(Math.min(base+vertical,maxHip),base-.165,base+lerp(.083,.20,tracking));
    hip.y=settle?lerp(settle.hipY,hipY,ease(progress,0,.29)):hipY;
    hips.position.copy(hips.parent!.worldToLocal(hip));
    for(const leg of legs){
      const {thigh,knee,foot,wanted,pole,rotation:footRotation}=leg;
      axis.copy(wanted).sub(thigh.getWorldPosition(joint)).normalize();
      // Near full extension the recorded bend plane is ill-conditioned.
      // Bias it forward before compressing the leg on a grade.
      pole.lerp(travel,.66*ease(grade,0,.32));
      leg.bendLimited=limitKneePole(pole,axis)||leg.bendLimited;
      poseLimbAt(player,thigh,knee,foot,wanted,pole);
      // Also constrain ankle motion relative to the solved shin. A world
      // tilt limit alone cannot catch the shin folding under the body.
      if(onSlope){
        foot.getWorldQuaternion(rotation);
        const angle=rotation.angleTo(footRotation);
        if(angle>slope.ankleLimit){
          const gap=soleSpan(leg,wanted,footRotation,terrain);
          const weight=settle?ease(progress,0,.48):1;
          footRotation.slerp(rotation,(1-slope.ankleLimit/angle)*weight);
          wanted.y+=gap-soleSpan(leg,wanted,footRotation,terrain);
          poseLimbAt(player,thigh,knee,foot,wanted,pole);
        }
      }
      foot.quaternion.copy(foot.parent!.getWorldQuaternion(rotation).invert().multiply(footRotation));
    }
    if(settle){
      const recoil=lerp(.024,.046,runBlend)*Math.sin(Math.PI*ease(progress,.45,1));
      tilt.setFromAxisAngle(sideways,forwardLean*1.55-recoil);
      spine.getWorldQuaternion(rotation).premultiply(tilt);
      spine.quaternion.copy(spine.parent!.getWorldQuaternion(tilt).invert().multiply(rotation));
    }
  }

  function present(sample:StrideSample,snap:boolean){
    if(sample.reset&&active)reset();
    const facing=player.rotation.y;
    if(!active){
      for(const action of actions)action.reset().play();
      heading=facing;
      active=true;
    }
    const moving=sample.mode!=='idle'&&!snap;
    const seconds=clamp(sample.seconds,0,.1);
    if(moving||snap)settle=null;
    else if(wasMoving&&amount>.14)startSettle();
    restoreSample();
    wasMoving=moving;
    if(moving){
      amount=Math.min(1,amount+seconds/.22);
      const goal=sample.mode==='run'?1:0;
      runAmount=clamp(runAmount+clamp(goal-runAmount,-seconds/.21,seconds/.21),0,1);
      const probe=.30,dx=Math.sin(facing)*probe,dz=Math.cos(facing)*probe,{x,z}=player.position;
      const grade=sample.groundAt?(sample.groundAt(x+dx,z+dz)-sample.groundAt(x-dx,z-dz))/(2*probe):0;
      const goalStride=1-lerp(.38,.23,runAmount)*ease(Math.abs(grade),.12,.72);
      strideScale=lerp(strideScale,goalStride,1-Math.exp(-12*seconds));
      const stride=lerp(profiles.walk.stride,profiles.run.stride,ease(runAmount,0,1))*strideScale;
      const step=sample.distance/(stride*worldScale);
      phase=sample.backward?THREE.MathUtils.euclideanModulo(phase-step,1):(phase+step)%1;
      if(seconds>0)speed=lerp(speed,Math.min(sample.distance/seconds,runSpeed),1-Math.exp(-14*seconds));
    }else if(settle){
      settle.elapsed=sample.plant===undefined?Math.min(settle.duration,settle.elapsed+seconds):settle.duration*sample.plant;
      amount=settle.amount*(1-settle.elapsed/settle.duration);
      phase=(settle.phase+settle.advance*ease(settle.elapsed,0,settle.duration*.66))%1;
    }else{
      amount=0;
      speed=0;
      phase=(phase>=.5?.5:0)+.13;
    }
    const delta=Math.atan2(Math.sin(facing-heading),Math.cos(facing-heading));
    heading+=snap||Math.abs(delta)<.001?delta:delta*Math.max(1-Math.exp(-14*seconds),ease(sample.plant??0,0,1));
    root.rotation.y=initialYaw+Math.atan2(Math.sin(heading-facing),Math.cos(heading-facing));
    const blend=ease(amount,0,1),runBlend=ease(runAmount,0,1);
    standAction.setEffectiveWeight(1-blend);
    walkAction.setEffectiveWeight(blend*(1-runBlend));
    runAction.setEffectiveWeight(blend*runBlend);
    standAction.time=0;
    walkAction.time=phase*walkDuration;
    runAction.time=phase*runDuration;
    mixer.update(0);
    onSlope=false;
    if(sample.groundAt||settle)placeFeet(sample.groundAt,runBlend);
    if(moving){
      const stance=lerp(profiles.walk.stance,profiles.run.stance,runBlend);
      for(const [index,leg] of legs.entries()){
        leg.foot.getWorldPosition(leg.last);
        leg.foot.getWorldQuaternion(leg.lastRotation);
        leg.foot.getWorldScale(leg.scale);
        leg.lastClearance=soleSpan(leg,leg.last,leg.lastRotation,sample.groundAt);
        const contact=(runBlend>=.5?profiles.run:profiles.walk).contacts?.[sides[index]];
        leg.planted=(phase-(contact?.[0]??index*.5)+1)%1<(contact?.[1]??stance)&&leg.lastClearance<.095;
      }
    }
    if(settle&&settle.elapsed>=settle.duration)settle=null;
  }

  return {present,reset,walkSpeed,runSpeed,get onSlope(){return onSlope;},get inMotion(){return amount>0||settle!==null;},stats:()=>({
    phase,weight:ease(amount,0,1),runWeight:ease(runAmount,0,1),terrainStrideScale:strideScale,
    walkStride:profiles.walk.stride*worldScale,runStride:profiles.run.stride*worldScale,
    kneeCorrections:legs.filter(leg=>leg.bendLimited).length,
    settling:settle?{seconds:settle.elapsed,support:sides[settle.support]}:null,
  })};
}
