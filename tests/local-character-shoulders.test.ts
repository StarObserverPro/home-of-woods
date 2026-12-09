import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {hasLocalCharacter,localCharacterGLTF,localCharacterModels} from './local-character-fixture.ts';
import {createJ01UpperBody} from '../src/scene/j01-upper-body.ts';
import {createJ01Player} from '../src/scene/j01-player.ts';
import {createCharacters} from '../src/scene/characters.ts';
import {createActor} from '../src/scene/actions/actor.js';
import {createState} from '../src/domain/state.ts';
import {diningReadingSpot} from '../src/domain/housing.ts';
import {WORKBENCH} from '../src/content/workshop.ts';
import {interactNpcVisit,tickNpcVisit} from '../src/domain/npc-visit.ts';

const localOnly={skip:!hasLocalCharacter&&'Requires the fitted local worker via J01_MODEL_PATH'};
const vector=()=>new THREE.Vector3(),quaternion=()=>new THREE.Quaternion();
const radians=THREE.MathUtils.degToRad;
const sides=['l','r'] as const;
function boneMap(root:THREE.Object3D){
  const bones=new Map<string,THREE.Bone>();root.traverse(bone=>{if(bone instanceof THREE.Bone)bones.set(bone.name,bone);});return bones;
}
function quaternionGap(a:THREE.Quaternion,b:THREE.Quaternion){return a.clone().normalize().angleTo(b.clone().normalize());}

/** Independent measurements in the chest's anatomical frame, recovered from the actual inverse bind. */
function measurements(actor:THREE.Object3D,bones:ReadonlyMap<string,THREE.Bone>){
  const skin=actor.getObjectByProperty('isSkinnedMesh',true) as THREE.SkinnedMesh;
  const inverseBind=(name:string)=>{
    const world=skin.skeleton.boneInverses[skin.skeleton.bones.indexOf(bones.get(name)!)].clone().invert();
    const rotation=quaternion();world.decompose(vector(),rotation,vector());return rotation.invert();
  };
  const chestBind=inverseBind('spine_02'),headBind=inverseBind('head');
  return ()=>{
    const chest=bones.get('spine_02')!,frame=chest.getWorldQuaternion(quaternion()).multiply(chestBind).normalize(),inverse=frame.clone().invert();
    const headUp=new THREE.Vector3(0,1,0).applyQuaternion(bones.get('head')!.getWorldQuaternion(quaternion()).multiply(headBind)).applyQuaternion(inverse);
    const arms=sides.map(side=>{
      const shoulder=bones.get('upperarm_'+side)!.getWorldPosition(vector()),elbow=bones.get('lowerarm_'+side)!.getWorldPosition(vector()),wrist=bones.get('hand_'+side)!.getWorldPosition(vector());
      const upper=elbow.clone().sub(shoulder),fore=wrist.clone().sub(elbow),local=upper.clone().applyQuaternion(inverse);
      return {abduction:Math.atan2((side==='l'?-1:1)*local.z,-local.y),flexion:Math.atan2(local.x,-local.y),
        elbow:Math.PI-upper.clone().negate().angleTo(fore),lengths:[upper.length(),fore.length()],
        wristForward:wrist.sub(shoulder).applyQuaternion(inverse).x};
    });
    return {arms,headPitch:Math.atan2(headUp.x,headUp.y)};
  };
}

test('the fitted worker keeps arm room while retaining its captured swing, elbow bends and lower body',localOnly,async()=>{
  const gltf=await localCharacterGLTF(),root=new THREE.Group();root.rotation.y=-Math.PI/2;root.scale.setScalar(2.325);root.add(gltf.scene);
  const bones=boneMap(gltf.scene),read=measurements(gltf.scene,bones),owner=createJ01UpperBody(gltf.scene,bones)!;
  const mixer=new THREE.AnimationMixer(gltf.scene);
  // The admitted bind arms are already wide. A comfort adjustment must not
  // pull a deliberately wide pose inward to one fixed A-pose.
  const wide=sides.map(side=>bones.get('upperarm_'+side)!.quaternion.clone());owner.apply(0,0);
  sides.forEach((side,index)=>assert.ok(quaternionGap(bones.get('upperarm_'+side)!.quaternion,wide[index])<1e-5));owner.beforeAnimation();
  for(const mode of ['stand','walk','run'] as const){
    mixer.stopAllAction();
    const clip=gltf.animations.find(clip=>clip.name===gltf.scene.userData.j01Gait.clips[mode].name)!;
    const action=mixer.clipAction(clip).reset().play(),rawWrist=[[] as number[],[] as number[]],fittedWrist=[[] as number[],[] as number[]],lateral=[[] as number[],[] as number[]];
    for(let frame=0;frame<=(mode==='stand'?0:120);frame++){
      owner.beforeAnimation();action.time=clip.duration*frame/120;mixer.update(0);
      const before=read(),positions=[...bones.values()].map(bone=>({bone,p:bone.position.clone(),s:bone.scale.clone()}));
      const fixed=['Pelvis','spine_01','spine_02','thigh_l','thigh_r','calf_l','calf_r','foot_l','foot_r']
        .map(name=>({bone:bones.get(name)!,point:bones.get(name)!.getWorldPosition(vector()),q:bones.get(name)!.quaternion.clone()}));
      const head=bones.get('head')!.quaternion.clone(),neck=bones.get('neck_01')!.quaternion.clone();
      owner.apply(mode==='stand'?0:1,mode==='run'?1:0);
      const after=read();
      for(let side=0;side<2;side++){
        assert.ok(after.arms[side].abduction>=radians(12),'the fitted sleeve needs a visible outward upper-arm angle');
        assert.ok(Math.abs(after.arms[side].flexion-before.arms[side].flexion)<2e-5,'keep the captured front/back swing angle');
        assert.ok(Math.abs(after.arms[side].elbow-before.arms[side].elbow)<2e-5,'keep the captured elbow bend');
        after.arms[side].lengths.forEach((length,index)=>assert.ok(Math.abs(length-before.arms[side].lengths[index])<1e-5,'arm room cannot come from stretching bones'));
        rawWrist[side].push(before.arms[side].wristForward);fittedWrist[side].push(after.arms[side].wristForward);lateral[side].push(after.arms[side].abduction);
      }
      assert.ok(quaternionGap(bones.get('head')!.quaternion,head)<1e-6,'retain the captured head track rather than replacing its expression');
      if(mode==='walk')assert.ok(after.headPitch>=radians(-7.01),'walking must not retain the source clip\'s raised chin');
      else assert.ok(quaternionGap(bones.get('neck_01')!.quaternion,neck)<1e-6,'standing and running keep their original neck pose');
      for(const {bone,p,s} of positions){assert.deepEqual(bone.position.toArray(),p.toArray());assert.deepEqual(bone.scale.toArray(),s.toArray());}
      for(const {bone,point,q} of fixed){assert.ok(bone.getWorldPosition(vector()).distanceTo(point)<1e-8);assert.deepEqual(bone.quaternion.toArray(),q.toArray());}
    }
    if(mode!=='stand')for(let side=0;side<2;side++){
      const span=(values:number[])=>Math.max(...values)-Math.min(...values);
      assert.ok(span(fittedWrist[side])>span(rawWrist[side])*.90,'the hands must retain their visible front/back travel');
      assert.ok(span(lateral[side])>radians(.3),'the fitted arms still have lateral motion through the cycle');
    }
  }
  owner.reset();mixer.stopAllAction();mixer.uncacheRoot(gltf.scene);
});

test('shoulder room and walking head posture follow the body frame across heading and scale',localOnly,async()=>{
  const gltf=await localCharacterGLTF(),root=new THREE.Group();root.add(gltf.scene);
  const bones=boneMap(gltf.scene),read=measurements(gltf.scene,bones),owner=createJ01UpperBody(gltf.scene,bones)!,mixer=new THREE.AnimationMixer(gltf.scene);
  const clip=gltf.animations.find(clip=>clip.name===gltf.scene.userData.j01Gait.clips.walk.name)!,action=mixer.clipAction(clip).play();
  let reference:ReturnType<typeof read>|null=null;
  for(const [heading,scale] of [[0,2.325],[1.3,2.325],[-2.4,1.75]]){
    owner.beforeAnimation();root.rotation.y=heading-Math.PI/2;root.scale.setScalar(scale);action.time=clip.duration*.25;mixer.update(0);
    owner.apply(1,0);const current=read();
    if(reference){
      for(let side=0;side<2;side++)for(const key of ['abduction','flexion','elbow'] as const)
        assert.ok(Math.abs(current.arms[side][key]-reference.arms[side][key])<2e-5,`${key} must use the torso frame`);
      assert.ok(Math.abs(current.headPitch-reference.headPitch)<2e-5);
    }else reference=current;
  }
  owner.reset();mixer.stopAllAction();mixer.uncacheRoot(gltf.scene);
});

test('the native owner restores repeated samples without treating gesture suppression as a new body pose',localOnly,async()=>{
  const {resources,models}=await localCharacterModels(),player=new THREE.Group();player.scale.setScalar(1.5);
  const source=models.clone('ranger'),procedural=createActor(models.templates.get('ranger')!,models.animations.get('motions')!);procedural.root.scale.setScalar(1);player.add(source,procedural.root);
  const native=createJ01Player(resources,models,player,[source,procedural.body])!,bones=boneMap(native.root);
  const sample=(time:number,seconds:number,distance:number,free=true)=>native.present(source,null,false,time,false,false,false,free,
    {mode:'walk',distance,seconds,groundAt:()=>0});
  try{
    for(let frame=0;frame<60;frame++)sample(frame/60,1/60,native.walkSpeed!/60);
    const time=59/60;
    const frozen=[...bones.values()].map(bone=>({bone,p:bone.getWorldPosition(vector()),q:bone.quaternion.clone()}));
    for(let repeat=0;repeat<20;repeat++){
      sample(time,0,0);
      for(const {bone,p,q} of frozen){assert.ok(bone.getWorldPosition(vector()).distanceTo(p)<1e-7);assert.ok(quaternionGap(bone.quaternion,q)<1e-6);}
    }
    sample(time,0,0,false);
    for(const {bone,p,q} of frozen){
      assert.ok(bone.getWorldPosition(vector()).distanceTo(p)<1e-7,'turning off idle hand gestures must not snap the relaxed arms or neck');
      assert.ok(quaternionGap(bone.quaternion,q)<1e-6);
    }
    sample(time,0,0,true);
    for(const {bone,p,q} of frozen){assert.ok(bone.getWorldPosition(vector()).distanceTo(p)<1e-7);assert.ok(quaternionGap(bone.quaternion,q)<1e-6);}
    native.resetMotion();
    const stand=()=>native.present(source,null,true,0,true,false,false,true,{mode:'idle',distance:0,seconds:0,groundAt:()=>0,reset:true});
    stand();const resetPose=[...bones.values()].map(bone=>({bone,p:bone.getWorldPosition(vector()),q:bone.quaternion.clone()}));
    for(let repeat=0;repeat<5;repeat++){
      native.resetMotion();stand();
      for(const {bone,p,q} of resetPose){assert.ok(bone.getWorldPosition(vector()).distanceTo(p)<1e-7);assert.ok(quaternionGap(bone.quaternion,q)<1e-6);}
    }
  }finally{native.dispose();procedural.dispose();resources.dispose();}
});

test('the scene restores relaxed arms after seated and two-hand work contacts',localOnly,async()=>{
  const {resources,models}=await localCharacterModels(),actor=createCharacters(resources,models,[],new Map(),()=>undefined),state=createState([]);
  const native=actor.player.getObjectByName('J01 林工')!,bones=boneMap(native),read=measurements(native,bones);
  const tick=(time:number)=>{state.time=30+time;actor.update(state,false,time);actor.present(time,false,false);return actor.stats().localPlayer!;};
  const recover=(time:number)=>{
    for(let frame=0;frame<=45;frame++)tick(time+frame/30);
    assert.equal(actor.stats().localPlayer!.nativePose,'idle');
    assert.ok(read().arms.every(arm=>arm.abduction>radians(12)),'releasing contact must restore free arm room');
    const pose=[...bones.values()].map(bone=>({bone,p:bone.getWorldPosition(vector()),q:bone.quaternion.clone()}));
    for(let repeat=0;repeat<5;repeat++){
      tick(time+1.5);
      for(const {bone,p,q} of pose){assert.ok(bone.getWorldPosition(vector()).distanceTo(p)<1e-7);assert.ok(quaternionGap(bone.quaternion,q)<1e-6);}
    }
  };
  try{
    state.player={...WORKBENCH.stand,facing:Math.PI,moving:false};tick(0);
    const visit=state.npcs!['ridge-neighbour'].visit,entry={x:state.player.x+1,z:state.player.z};
    const env={time:30,dt:0,playerInCamp:true,hostFocused:false,player:state.player,entry,greeting:entry,
      planRoute:(_from:{x:number;z:number},to:{x:number;z:number})=>[{...to}]};
    tickNpcVisit(visit,env);assert.ok(visit.active);
    const beforeTalking=[...bones.values()].map(bone=>({bone,p:bone.getWorldPosition(vector()),q:bone.quaternion.clone()}));
    for(const intent of ['talk','finish-talk'] as const){
      assert.equal(interactNpcVisit(visit,intent,env).ok,true);tick(0);
      for(const {bone,p,q} of beforeTalking){
        assert.ok(bone.getWorldPosition(vector()).distanceTo(p)<1e-7,'entering/leaving actual neighbour dialogue must not withdraw the body fit');
        assert.ok(quaternionGap(bone.quaternion,q)<1e-6);
      }
    }
    state.workshop.job={id:'shoulder-contact',kind:'craft',blueprintId:null,targetId:WORKBENCH.id,phase:'working',startedAt:30,durationSeconds:3};
    for(let frame=1;frame<=60;frame++){
      const local=tick(frame/30);
      if(frame>=27)assert.ok((local.gripGap??Infinity)<.02,'relaxed locomotion must not pull the palms away from the workbench');
    }
    state.workshop.job=null;recover(2+1/30);
    const spot=diningReadingSpot();state.player={...spot.stand,facing:spot.seat.facing,moving:false};actor.resetLocomotion();tick(10);
    actor.setReading(true,spot.seat);
    for(let frame=1;frame<=48;frame++){
      const local=tick(10+frame/30);
      if(frame>=36)assert.ok((local.gripGap??Infinity)<.02,'the seated hands retain their contacts');
    }
    actor.setReading(false);recover(11.6+1/30);
  }finally{actor.dispose();resources.dispose();}
});
