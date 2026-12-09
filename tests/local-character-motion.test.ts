import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {hasLocalCharacter,localCharacterGLTF,localCharacterModels} from './local-character-fixture.ts';
import {createJ01Player} from '../src/scene/j01-player.ts';
import {createActor} from '../src/scene/actions/actor.js';
import {createShoeSoles} from '../src/scene/character-soles.ts';
import {poseLimbAt} from '../src/scene/seated-pose.ts';
import {createCharacters} from '../src/scene/characters.ts';
import {createState} from '../src/domain/state.ts';
import {diningReadingSpot} from '../src/domain/housing.ts';
import {WORKBENCH} from '../src/content/workshop.ts';
import {travelAccess} from '../src/world/regions.ts';
import {travelHeightAt} from '../src/world/traversal.ts';
import type {CampGatherWork} from '../src/scene/camp-gather-work.ts';

const vector=()=>new THREE.Vector3();

test('actual J01 gait keeps knees forward without changing leg lengths or boot contacts', {skip:!hasLocalCharacter},async()=>{
  const {resources,models}=await localCharacterModels(),player=new THREE.Group();
  player.scale.setScalar(1.5);
  const source=models.clone('ranger'),driver=createActor(models.templates.get('ranger')!,models.animations.get('motions')!);
  driver.root.scale.setScalar(1);player.add(source,driver.root);
  const native=createJ01Player(resources,models,player,[source,driver.body])!;
  const soles=createShoeSoles(native.root,'ball');
  const legs=(['l','r'] as const).map(side=>{
    const thigh=native.root.getObjectByName('thigh_'+side) as THREE.Bone;
    const knee=native.root.getObjectByName('calf_'+side) as THREE.Bone;
    const foot=native.root.getObjectByName('foot_'+side) as THREE.Bone;
    const a=thigh.getWorldPosition(vector()),b=knee.getWorldPosition(vector()),c=foot.getWorldPosition(vector());
    return {thigh,knee,foot,lengths:[a.distanceTo(b),b.distanceTo(c)]};
  });
  const hip=native.root.getObjectByName('Pelvis')!,forward=new THREE.Vector3(0,0,1);
  try{
    for(const ground of [()=>0,(x:number,z:number)=>.25*z,(x:number,z:number)=>-.25*z,(x:number)=>.35*x]){
      for(const mode of ['walk','run'] as const){
        native.resetMotion();player.position.set(0,0,0);
        const speed=mode==='walk'?native.walkSpeed!:native.runSpeed!;
        for(let frame=0;frame<180;frame++){
          player.position.z+=speed/60;player.position.y=ground(player.position.x,player.position.z);
          native.present(source,null,false,frame/60,false,false,false,true,
            {mode,distance:speed/60,seconds:1/60,groundAt:ground,reset:frame===0});
          for(const {thigh,knee,foot,lengths} of legs){
            const a=thigh.getWorldPosition(vector()),b=knee.getWorldPosition(vector()),c=foot.getWorldPosition(vector());
            const axis=c.clone().sub(a).normalize(),bend=b.clone().sub(a);bend.addScaledVector(axis,-bend.dot(axis));
            assert.ok(bend.dot(forward)>-1e-6,`${mode} frame ${frame}: knee bent behind its hip-to-ankle axis`);
            assert.ok(Math.abs(a.distanceTo(b)-lengths[0])<1e-4&&Math.abs(b.distanceTo(c)-lengths[1])<1e-4,'IK cannot stretch a limb');
          }
          assert.ok(soles(ground).clearance.every(height=>height>=-.006),'the actual foot skin must clear the terrain');
        }
        for(let frame=0;frame<90;frame++)native.present(source,null,true,3+frame/60,false,false,false,true,
          {mode:'idle',distance:0,seconds:1/60,groundAt:ground});
        const settled=hip.getWorldPosition(vector()),feet=legs.map(({foot})=>foot.getWorldPosition(vector()));
        for(let repeat=0;repeat<20;repeat++){
          native.present(source,null,true,3+89/60,false,false,false,true,{mode:'idle',distance:0,seconds:0,groundAt:ground});
          assert.ok(hip.getWorldPosition(vector()).distanceTo(settled)<1e-8,'a repeated sample must not accumulate pelvis correction');
          legs.forEach(({foot},index)=>assert.ok(foot.getWorldPosition(vector()).distanceTo(feet[index])<1e-8));
        }
      }
    }
  }finally{native.dispose();driver.dispose();resources.dispose();}
});

test('actual J01 arms and legs retain a finite bend plane for collinear and root targets', {skip:!hasLocalCharacter},async()=>{
  const gltf=await localCharacterGLTF(),root=new THREE.Group();root.scale.setScalar(2.325);root.rotation.y=-Math.PI/2;root.add(gltf.scene);
  const bones=new Map<string,THREE.Bone>();root.traverse(bone=>{if(bone instanceof THREE.Bone)bones.set(bone.name,bone);});
  const saved=[...bones.values()].map(bone=>({bone,p:bone.position.clone(),q:bone.quaternion.clone()}));
  for(const names of [['thigh_l','calf_l','foot_l'],['upperarm_l','lowerarm_l','hand_l']]){
    for(const request of ['collinear','root','near','far']){
      for(const {bone,p,q} of saved){bone.position.copy(p);bone.quaternion.copy(q);}
      const [first,joint,tip]=names.map(name=>bones.get(name)!);
      const start=first.getWorldPosition(vector()),middle=joint.getWorldPosition(vector()),end=tip.getWorldPosition(vector());
      const lengths=[start.distanceTo(middle),middle.distanceTo(end)],sum=lengths[0]+lengths[1];
      const direction=end.clone().sub(start).normalize();
      const distance=request==='collinear'?sum*.65:request==='far'?sum*3:request==='near'?1e-7:0;
      const target=start.clone().addScaledVector(direction,distance);
      const expected=THREE.MathUtils.clamp(distance,Math.abs(lengths[0]-lengths[1])+1e-5,sum-1e-5);
      poseLimbAt(root,first,joint,tip,target,direction);
      const reached=tip.getWorldPosition(vector());
      assert.ok(Math.abs(reached.distanceTo(start)-expected)<2e-5,`${names[0]} ${request}: reach must respect the real limb lengths`);
      if(request==='collinear')assert.ok(reached.distanceTo(target)<2e-5,'a parallel pole must not collapse the elbow/knee');
      for(const bone of [first,joint,tip])assert.ok([...bone.position.toArray(),...bone.quaternion.toArray()].every(Number.isFinite));
      for(let repeat=0;repeat<20;repeat++)poseLimbAt(root,first,joint,tip,target,direction);
      assert.ok(tip.getWorldPosition(vector()).distanceTo(reached)<2e-5,'a stationary target must not drift');
    }
  }
});

test('the local scene adapter keeps work, pickup and sitting grounded through acquisition and exit', {skip:!hasLocalCharacter},async()=>{
  let pickupWork:CampGatherWork|undefined;
  const {resources,models}=await localCharacterModels(),actor=createCharacters(resources,models,[],new Map(),()=>pickupWork);
  const state=createState([]),native=actor.player.getObjectByName('J01 林工')!;
  const hip=native.getObjectByName('Pelvis')!,readSoles=createShoeSoles(native,'ball');
  const ground=(x:number,z:number)=>travelHeightAt(x,z,travelAccess(state));
  const tick=(time:number)=>{
    state.time=time;actor.update(state,false,time);actor.present(time,false,false);
    assert.ok(readSoles(ground).clearance.every(height=>height>-.008),'work-pose blending must not put the actual repaired boot through the floor');
    return {hip:hip.getWorldPosition(vector()),local:actor.stats().localPlayer!};
  };
  const exit=(start:number)=>{
    let final=tick(start);
    for(let frame=1;frame<=45;frame++)final=tick(start+frame/30);
    const anchor=final.hip;
    assert.equal(final.local.nativePose,'idle');
    for(let repeat=0;repeat<5;repeat++)assert.ok(tick(start+1.5).hip.distanceTo(anchor)<1e-8,'returning to stand must restore the sampled pelvis');
  };
  try{
    state.player={...WORKBENCH.stand,facing:Math.PI,moving:false};actor.resetLocomotion();tick(10);
    state.workshop.job={id:'local-rig-work',kind:'craft',blueprintId:null,targetId:WORKBENCH.id,phase:'working',startedAt:10,durationSeconds:3};
    for(let frame=0;frame<=90;frame++){
      const pose=tick(10+frame/30);
      // During acquisition/release the hands deliberately travel; only the
      // stable bracing/working interval is required to meet the prop contacts.
      if(frame>=27&&frame<=66)assert.ok((pose.local.gripGap??Infinity)<.02,'the braced hands must reach the workbench');
    }
    state.workshop.job=null;exit(13+1/30);

    state.player={x:-52.5,z:-6.5,facing:0,moving:false};actor.resetLocomotion();tick(20);
    const grip=new THREE.Vector3(state.player.x,ground(state.player.x,state.player.z+.7)+.1,state.player.z+.7);
    pickupWork={itemId:'scrap-fuel',grip,matrices:[new THREE.Matrix4().makeTranslation(grip.x,grip.y,grip.z)]};
    state.gathering.action={actionId:'local-rig-pickup',actorId:'player',sourceId:'local-rig-source',motionTag:'gather.pickup',
      targetAnchor:{x:grip.x,y:grip.y,z:grip.z},
      phase:'performing',progress:0,sourceVersion:0,startedAt:20,durationSeconds:3,
      reward:{itemId:'scrap-fuel',qualityId:'ordinary',quantity:1}};
    for(let frame=0;frame<=90;frame++){
      state.gathering.action.progress=frame/90;
      tick(20+frame/30);
      const contact=actor.stats().gatherContact;
      if(frame>=35)assert.ok(contact?.held&&(contact.dockingError??Infinity)<1e-6,'the transferred wood stays on the final, post-retarget palm');
    }
    state.gathering.action=null;exit(23+1/30);

    const spot=diningReadingSpot();state.player={...spot.stand,facing:spot.seat.facing,moving:false};actor.resetLocomotion();tick(30);
    const standing=hip.getWorldPosition(vector()),gameplayAnchor={...state.player};
    actor.setReading(true,spot.seat);
    for(let frame=1;frame<=60;frame++)tick(30+frame/30);
    assert.ok(actor.seatAmount()>.999,'the actual adapter reaches the seat');
    actor.setReading(false);exit(32+1/30);
    assert.ok(hip.getWorldPosition(vector()).distanceTo(standing)<1e-5,'standing after the seat restores the original height');
    assert.deepEqual(state.player,gameplayAnchor,'presentation never moves the gameplay anchor');
  }finally{actor.dispose();resources.dispose();}
});
