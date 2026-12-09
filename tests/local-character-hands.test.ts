import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {hasLocalCharacter,localCharacterGLTF,localCharacterModels} from './local-character-fixture.ts';
import {parseGeometryFile} from './glb-fixtures.ts';
import {createJ01Hands} from '../src/scene/j01-hands.ts';
import {createJ01Player} from '../src/scene/j01-player.ts';
import {createCharacters} from '../src/scene/characters.ts';
import {createActor} from '../src/scene/actions/actor.js';
import {buildExpeditionActor} from '../src/scene/expedition-actor.ts';
import {Resources} from '../src/scene/resources.ts';
import {createState} from '../src/domain/state.ts';
import {awardCarried} from '../src/domain/carrying.ts';
import {interactNpcVisit,tickNpcVisit} from '../src/domain/npc-visit.ts';
import {diningReadingSpot} from '../src/domain/housing.ts';
import {WORKBENCH} from '../src/content/workshop.ts';

const localOnly={skip:!hasLocalCharacter&&'Requires the fitted local worker via J01_MODEL_PATH'};
const sides=['l','r'] as const,digits=['thumb','index','middle'] as const;
const vector=()=>new THREE.Vector3(),quaternion=()=>new THREE.Quaternion(),radians=THREE.MathUtils.degToRad;
function boneMap(root:THREE.Object3D){
  const bones=new Map<string,THREE.Bone>();root.traverse(bone=>{if(bone instanceof THREE.Bone)bones.set(bone.name,bone);});return bones;
}
const handNames=(side:'l'|'r')=>['hand',...digits.flatMap(digit=>[digit+'_01',digit+'_02'])].map(name=>name+'_'+side);
const quaternionGap=(a:THREE.Quaternion,b:THREE.Quaternion)=>a.clone().normalize().angleTo(b.clone().normalize());
function inverseBindRotations(actor:THREE.Object3D){
  const skin=actor.getObjectByProperty('isSkinnedMesh',true) as THREE.SkinnedMesh;
  const world=new Map(skin.skeleton.bones.map((bone,index)=>[bone,skin.skeleton.boneInverses[index].clone().invert()]));
  return new Map(skin.skeleton.bones.map(bone=>{
    const parent=world.get(bone.parent as THREE.Bone)??bone.parent!.matrixWorld,rotation=quaternion();
    parent.clone().invert().multiply(world.get(bone)!).decompose(vector(),rotation,vector());
    return [bone.name,rotation.normalize()];
  }));
}
/** The actual palm plane and two available phalanges, independent of the fitting parameters. */
function handShape(bones:ReadonlyMap<string,THREE.Bone>,side:'l'|'r'){
  const point=(name:string)=>bones.get(name+'_'+side)!.getWorldPosition(vector());
  const hand=bones.get('hand_'+side)!,wrist=point('hand'),forearm=wrist.clone().sub(point('lowerarm')).normalize();
  const long=point('index_01').add(point('middle_01')).multiplyScalar(.5).sub(wrist).normalize();
  const radial=point('index_01').sub(point('middle_01'));
  const normal=long.clone().cross(radial).normalize().multiplyScalar(side==='l'?1:-1);
  const curl=Object.fromEntries((['index','middle'] as const).map(digit=>{
    const proximal=point(digit+'_02').sub(point(digit+'_01')).normalize();
    const distal=new THREE.Vector3(1,0,0).applyQuaternion(bones.get(digit+'_02_'+side)!.getWorldQuaternion(quaternion()));
    return [digit,[Math.atan2(proximal.dot(normal),proximal.dot(long)),Math.atan2(distal.dot(normal),distal.dot(long))]];
  })) as Record<'index'|'middle',number[]>;
  return {wristBend:forearm.angleTo(long),curl,rotation:hand.quaternion.clone()};
}
function pose(bones:ReadonlyMap<string,THREE.Bone>,names=sides.flatMap(handNames),frame?:THREE.Object3D){
  return names.map(name=>{
    const bone=bones.get(name)!,point=bone.getWorldPosition(vector());if(frame)frame.worldToLocal(point);
    return {bone,point,rotation:bone.quaternion.clone(),frame};
  });
}
function samePose(saved:ReturnType<typeof pose>,message:string,tolerance=1e-7){
  for(const {bone,point,rotation,frame} of saved){
    const current=bone.getWorldPosition(vector());if(frame)frame.worldToLocal(current);
    assert.ok(current.distanceTo(point)<tolerance,message+' (position: '+bone.name+')');
    assert.ok(quaternionGap(bone.quaternion,rotation)<1e-6,message+' (rotation: '+bone.name+')');
  }
}

test('actual free-hand cycles relax the wrists and fingers without altering the captured arm path',localOnly,async()=>{
  const gltf=await localCharacterGLTF(),root=new THREE.Group();root.rotation.y=-Math.PI/2;root.scale.setScalar(2.325);root.add(gltf.scene);
  const bones=boneMap(gltf.scene),owner=createJ01Hands(gltf.scene,bones)!,mixer=new THREE.AnimationMixer(gltf.scene);
  const modified=new Set(sides.flatMap(handNames));
  try{
    for(const mode of ['stand','walk','run'] as const){
      owner.beforeAnimation();mixer.stopAllAction();
      const clip=gltf.animations.find(clip=>clip.name===gltf.scene.userData.j01Gait.clips[mode].name)!,action=mixer.clipAction(clip).reset().play();
      const fitted=[[] as number[],[] as number[]];
      for(let frame=0;frame<=(mode==='stand'?0:120);frame++){
        owner.beforeAnimation();action.time=clip.duration*frame/120;mixer.update(0);
        const before=sides.map(side=>handShape(bones,side));
        const protectedPose=pose(bones,[...bones.keys()].filter(name=>!modified.has(name)));
        const wrists=sides.map(side=>bones.get('hand_'+side)!.getWorldPosition(vector()));
        const local=[...bones.values()].map(bone=>({bone,position:bone.position.clone(),scale:bone.scale.clone()}));
        owner.apply({l:1,r:1},mode==='run'?1:0);
        for(let index=0;index<2;index++){
          const side=sides[index],after=handShape(bones,side);
          assert.ok(bones.get('hand_'+side)!.getWorldPosition(vector()).distanceTo(wrists[index])<1e-8,'relaxation cannot move the wrist or change arm reach');
          if(mode==='stand')assert.ok(quaternionGap(after.rotation,before[index].rotation)<1e-6,'the standing wrist is already relaxed');
          else assert.ok(after.wristBend<before[index].wristBend*.8,'the visible palm/forearm kink should be substantially smaller');
          for(const digit of ['index','middle'] as const){
            assert.ok(after.curl[digit][0]>before[index].curl[digit][0]+radians(1),'the proximal finger group curls toward its own palm');
            assert.ok(after.curl[digit][1]>before[index].curl[digit][1]+radians(2),'the distal finger group follows toward its own palm');
          }
          fitted[index].push(after.wristBend);
        }
        samePose(protectedPose,'hand fitting must preserve all upstream and lower-body joints');
        for(const {bone,position,scale} of local){assert.deepEqual(bone.position.toArray(),position.toArray());assert.deepEqual(bone.scale.toArray(),scale.toArray());}
      }
      if(mode!=='stand')for(const values of fitted)assert.ok(Math.max(...values)-Math.min(...values)>radians(.5),'retain a moving wrist through the cycle');
    }
  }finally{owner.reset();mixer.stopAllAction();mixer.uncacheRoot(gltf.scene);}
});

test('per-hand freedom blends continuously, respects occupied fingers and survives heading, scale and repeated samples',localOnly,async()=>{
  const gltf=await localCharacterGLTF(),root=new THREE.Group();root.scale.setScalar(2.325);root.rotation.y=-Math.PI/2;root.add(gltf.scene);
  const bones=boneMap(gltf.scene),owner=createJ01Hands(gltf.scene,bones)!,mixer=new THREE.AnimationMixer(gltf.scene);
  const clip=gltf.animations.find(clip=>clip.name===gltf.scene.userData.j01Gait.clips.walk.name)!,action=mixer.clipAction(clip).play();
  action.time=clip.duration*.37;mixer.update(0);
  const raw=pose(bones),rightNames=handNames('r'),leftNames=handNames('l');
  try{
    owner.apply({l:0,r:1},0);samePose(raw.filter(({bone})=>leftNames.includes(bone.name)),'an occupied left hand retains its authored wrist and fingers');
    const right=pose(bones,rightNames);
    owner.apply({l:.5,r:1},0);samePose(right,'changing left-hand freedom must not change the right hand');
    const halfway=pose(bones,leftNames);
    owner.apply({l:1,r:1},0);const full=pose(bones),shape=sides.map(side=>handShape(bones,side));
    for(const {bone,rotation} of halfway){
      const start=raw.find(saved=>saved.bone===bone)!.rotation,end=full.find(saved=>saved.bone===bone)!.rotation;
      const partial=quaternionGap(start,rotation),whole=quaternionGap(start,end);
      assert.ok(partial>1e-6&&partial<whole-1e-6,'half freedom must remain between occupied and relaxed poses');
    }
    for(let repeat=0;repeat<20;repeat++){owner.apply({l:1,r:1},0);samePose(full,'reapplying the same fit must not accumulate curl or wrist rotation');}
    owner.apply({l:0,r:0},0);samePose(raw,'fully occupied hands retain the original wrist and finger tracks');
    for(const [heading,scale] of [[1.2,2.325],[-2.4,1.75]]){
      root.rotation.y=heading-Math.PI/2;root.scale.setScalar(scale);owner.apply({l:1,r:1},0);
      sides.forEach((side,index)=>{
        const current=handShape(bones,side);assert.ok(Math.abs(current.wristBend-shape[index].wristBend)<2e-5);
        for(const digit of ['index','middle'] as const)current.curl[digit].forEach((angle,joint)=>assert.ok(Math.abs(angle-shape[index].curl[digit][joint])<2e-5));
      });
    }
  }finally{owner.reset();mixer.stopAllAction();mixer.uncacheRoot(gltf.scene);}
});

test('the real native adapter restores the hand layer before resampling and preserves gesture suppression',localOnly,async()=>{
  const {resources,models}=await localCharacterModels(),player=new THREE.Group();player.scale.setScalar(1.5);
  const source=models.clone('ranger'),procedural=createActor(models.templates.get('ranger')!,models.animations.get('motions')!);procedural.root.scale.setScalar(1);player.add(source,procedural.root);
  const native=createJ01Player(resources,models,player,[source,procedural.body])!,bones=boneMap(native.root);
  const sample=(time:number,seconds:number,distance:number,gestures=true,free={l:1,r:1})=>native.present(source,null,false,time,false,false,false,gestures,
    {mode:'walk',distance,seconds,groundAt:()=>0},undefined,1,free);
  try{
    for(let frame=0;frame<60;frame++)sample(frame/60,1/60,native.walkSpeed!/60);
    const frozen=pose(bones),time=59/60;
    for(let repeat=0;repeat<20;repeat++){sample(time,0,0);samePose(frozen,'a paused native gait sample must keep its fitted hand pose');}
    sample(time,0,0,false);samePose(frozen,'suppressing idle gestures is not a hand contact');
    sample(time,0,0,true,{l:0,r:1});const occupied=pose(bones,handNames('l'));
    for(let repeat=0;repeat<10;repeat++){sample(time,0,0,true,{l:0,r:1});samePose(occupied,'an occupied hand cannot retain the previous free-hand increment');}
    sample(time,0,0);samePose(frozen,'releasing the same sample restores the same free-hand pose');
  }finally{native.dispose();procedural.dispose();resources.dispose();}
});

test('running hands relax back to the initial idle pose as the real locomotion settles',localOnly,async()=>{
  const {resources,models}=await localCharacterModels(),player=new THREE.Group();player.scale.setScalar(1.5);
  const source=models.clone('ranger');player.add(source);
  const native=createJ01Player(resources,models,player,[source])!,bones=boneMap(native.root);
  const handBones=sides.flatMap(handNames).map(name=>bones.get(name)!),fingerBones=handBones.filter(bone=>!bone.name.startsWith('hand_'));
  // Suppress the unrelated timed idle gestures; normal gait blending and
  // settling still run through the actual native presentation entry point.
  const sample=(mode:'idle'|'run',time:number,seconds:number,distance=0)=>native.present(source,null,mode==='idle',time,false,false,false,false,
    {mode,distance,seconds,groundAt:()=>0});
  const rotations=()=>new Map(handBones.map(bone=>[bone,bone.quaternion.clone()]));
  const sameRotations=(saved:ReturnType<typeof rotations>,message:string)=>{
    for(const [bone,rotation] of saved)assert.ok(quaternionGap(bone.quaternion,rotation)<1e-6,message+' ('+bone.name+')');
  };
  try{
    sample('idle',0,0);const idle=rotations();
    for(let frame=1;frame<=60;frame++){
      const distance=native.runSpeed!/60;player.position.z+=distance;sample('run',frame/60,1/60,distance);
    }
    const running=rotations(),curlDistance=()=>fingerBones.reduce((sum,bone)=>sum+quaternionGap(bone.quaternion,idle.get(bone)!),0);
    const runningCurl=curlDistance();assert.ok(runningCurl>radians(40),'the run profile must actually be active before testing its release');
    sample('idle',1,0);sameRotations(running,'stopping without elapsed time cannot jump to a different wrist or finger pose');
    for(let repeat=0;repeat<8;repeat++){
      sample('idle',1,0);sameRotations(running,'paused settling cannot accumulate or release the running curl');
    }
    let previous=runningCurl,intermediate=0;
    for(let frame=1;frame<=60;frame++){
      sample('idle',1+frame/60,1/60);const current=curlDistance();
      assert.ok(current<=previous+1e-6,'the fingers should progressively relax as the body settles');
      if(frame===1)assert.ok(current>runningCurl*.5,'the first elapsed frame must not snap the fingers straight to idle');
      if(current>1e-5&&current<runningCurl-1e-5)intermediate++;
      previous=current;
    }
    assert.ok(intermediate>5,'release should contain a visible gradual transition');
    assert.equal(native.stats().stride!.weight,0,'the actual gait has finished settling');
    assert.equal(native.stats().hands!.running,0,'a remembered run/walk ratio cannot keep the stopped hands in their running pose');
    sameRotations(idle,'the fully stopped wrists and fingers return to the starting idle pose');
    const stopped=pose(bones);
    for(let repeat=0;repeat<8;repeat++){sample('idle',2,0);samePose(stopped,'repeating the stopped sample must not change the relaxed hands');}
  }finally{native.dispose();resources.dispose();}
});

test('actual camp dialogue preserves free hands and work or reading contacts release without a hand jump',localOnly,async()=>{
  const {resources,models}=await localCharacterModels(),actor=createCharacters(resources,models,[],new Map(),()=>undefined),state=createState([]);
  const bones=boneMap(actor.player.getObjectByName('J01 林工')!);
  // The existing workbench adapter moves the presentation root to its work
  // stand and back. Check hand-pose continuity in that moving player frame.
  const hands=()=>pose(bones,undefined,actor.player);
  const tick=(time:number)=>{state.time=30+time;actor.update(state,false,time);actor.present(time,false,false);return actor.stats().localPlayer!;};
  const settleFree=(start:number)=>{for(let frame=1;frame<=30;frame++)tick(start+frame/30);};
  try{
    state.player={...WORKBENCH.stand,facing:Math.PI,moving:false};tick(0);
    const visit=state.npcs!['ridge-neighbour'].visit,entry={x:state.player.x+1,z:state.player.z};
    const env={time:30,dt:0,playerInCamp:true,hostFocused:false,player:state.player,entry,greeting:entry,
      planRoute:(_from:{x:number;z:number},to:{x:number;z:number})=>[{...to}]};
    tickNpcVisit(visit,env);assert.ok(visit.active);const quiet=hands();
    for(const intent of ['talk','finish-talk'] as const){
      assert.ok(interactNpcVisit(visit,intent,env).ok);tick(0);samePose(quiet,'dialogue must not straighten or twist the relaxed hands');
    }
    state.workshop.job={id:'hand-contact',kind:'craft',blueprintId:null,targetId:WORKBENCH.id,phase:'working',startedAt:30,durationSeconds:3};
    tick(0);samePose(quiet,'starting contact must begin from the previously shown fingers and wrist',2e-5);
    for(let frame=1;frame<=60;frame++){
      const local=tick(frame/30);if(frame>=27)assert.ok((local.gripGap??Infinity)<.02,'the free-hand layer must yield to both workbench contacts');
    }
    const working=hands();state.workshop.job=null;tick(2);samePose(working,'releasing work starts from the occupied pose',2e-5);settleFree(2);
    const spot=diningReadingSpot();state.player={...spot.stand,facing:spot.seat.facing,moving:false};actor.resetLocomotion();tick(10);actor.setReading(true,spot.seat);
    for(let frame=1;frame<=48;frame++){
      const local=tick(10+frame/30);if(frame>=36)assert.ok((local.gripGap??Infinity)<.02,'reading retains both actual palm contacts');
    }
    const reading=hands();actor.setReading(false);tick(11.6);samePose(reading,'putting away the book starts from the held pose',2e-5);settleFree(11.6);
    const settled=hands();for(let repeat=0;repeat<5;repeat++){tick(12.6);samePose(settled,'the returned idle fingers cannot drift');}
    state.inventory=awardCarried(state.inventory,{itemId:'wood',qualityId:'ordinary'},1);
    actor.resetLocomotion();actor.updateInCabin(state,{x:0,z:0,facing:0,moving:false},0,false,13);
    assert.deepEqual(actor.stats().localPlayer!.freeHands,{l:1,r:1},'outdoor logs cannot reserve hands when their presenter is hidden inside the cabin');
    assert.equal(actor.campLog.group.visible,false);
  }finally{actor.dispose();resources.dispose();}
});

test('the relaxed running hand skin retains room beside the actual blue shirt at the observed close passes',localOnly,async()=>{
  const {models,resources}=await localCharacterModels(),player=new THREE.Group();player.scale.setScalar(1.5);
  const driver=models.clone('ranger');player.add(driver);
  const native=createJ01Player(resources,models,player,[driver])!,actor=native.root.children[0];
  const skins:THREE.SkinnedMesh[]=[];actor.traverse(object=>{if(object instanceof THREE.SkinnedMesh)skins.push(object);});
  function part(object:THREE.Object3D){
    for(let node:THREE.Object3D|null=object;node&&node!==actor;node=node.parent)if(node.userData.j01Part)return node.userData.j01Part;
    return null;
  }
  const face=skins.find(mesh=>part(mesh)==='face')!,shirts=skins.filter(mesh=>part(mesh)==='shirt-indigo');
  assert.ok(face&&shirts.length,'measure the real hand skin and blue garment primitives');
  const bind=new Map(face.skeleton.bones.map((bone,index)=>[bone.name,face.skeleton.boneInverses[index].clone().invert()]));
  const positions=face.geometry.getAttribute('position'),joints=face.geometry.getAttribute('skinIndex'),weights=face.geometry.getAttribute('skinWeight');
  const handVertices=Object.fromEntries(sides.map(side=>{
    const wrist=new THREE.Vector3().setFromMatrixPosition(bind.get('hand_'+side)!);
    const long=new THREE.Vector3().setFromMatrixPosition(bind.get('middle_01_'+side)!).sub(wrist).normalize(),indices:number[]=[];
    for(let index=0;index<positions.count;index++){
      let handWeight=0;
      for(let channel=0;channel<4;channel++){
        const name=face.skeleton.bones[joints.getComponent(index,channel)].name;
        if(name.endsWith('_'+side)&&/^(hand|thumb|index|middle)/.test(name))handWeight+=weights.getComponent(index,channel);
      }
      const along=new THREE.Vector3().fromBufferAttribute(positions,index).applyMatrix4(face.bindMatrix).sub(wrist).dot(long);
      // Exclude the continuous wrist/cuff seam; retain the actual palm,
      // thumb and finger skin, including duplicated UV-edge vertices.
      if(handWeight>.95&&along>.025)indices.push(index);
    }
    assert.ok(indices.length>100,'the check needs the hand surface, not just a joint or contact marker');
    return [side,indices];
  })) as Record<'l'|'r',number[]>;
  const toActor=new THREE.Matrix4(),closest=vector(),normal=vector(),delta=vector();
  const vertex=(mesh:THREE.SkinnedMesh,index:number)=>mesh.getVertexPosition(index,vector()).applyMatrix4(mesh.matrixWorld).applyMatrix4(toActor);
  try{
    for(let step=0;step<4;step++)native.present(driver,null,false,0,false,false,false,true,{mode:'run',distance:0,seconds:.1,groundAt:()=>0,reset:step===0});
    for(const [side,phase] of [['r',.375],['r',.40625],['l',.875]] as const){
      const stride=native.stats().stride!,distance=((phase-stride.phase+1)%1)*stride.runStride;
      native.present(driver,null,false,0,false,false,false,true,{mode:'run',distance,seconds:1/60,groundAt:()=>0});
      assert.ok(Math.abs(native.stats().stride!.phase-phase)<1e-6,'sample the actual running contact phase');
      actor.updateWorldMatrix(true,true);toActor.copy(actor.matrixWorld).invert();
      const triangles=shirts.flatMap(mesh=>{
        const points=Array.from({length:mesh.geometry.getAttribute('position').count},(_,index)=>vertex(mesh,index));
        const index=mesh.geometry.index,count=index?.count??points.length,items:Array<{triangle:THREE.Triangle;box:THREE.Box3}>=[];
        for(let offset=0;offset<count;offset+=3){
          const a=points[index?.getX(offset)??offset],b=points[index?.getX(offset+1)??offset+1],c=points[index?.getX(offset+2)??offset+2];
          const triangle=new THREE.Triangle(a,b,c);
          if(triangle.getArea()>1e-12)items.push({triangle,box:new THREE.Box3().setFromPoints([a,b,c])});
        }
        return items;
      });
      let clearance=Infinity;
      for(const index of handVertices[side]){
        const point=vertex(face,index);let nearest=Infinity,signed=0;
        for(const {triangle,box} of triangles){
          if(box.distanceToPoint(point)>nearest)continue;
          triangle.closestPointToPoint(point,closest);const distance=closest.distanceTo(point);
          if(distance<nearest){nearest=distance;signed=delta.copy(point).sub(closest).dot(triangle.getNormal(normal));}
        }
        clearance=Math.min(clearance,nearest);
        assert.ok(!(nearest<.01&&signed<-.0005),`${side} phase ${phase}: hand skin crossed the nearby shirt surface`);
      }
      // Actor-local coordinates are the original fitted model's metres.
      // The former right-thumb regression approached to 0.15 mm here.
      assert.ok(clearance>=.004,`${side} phase ${phase}: retain 4 mm of actual hand/shirt room, got ${clearance*1000} mm`);
    }
  }finally{native.dispose();resources.dispose();}
});

test('the actual forest adapter leaves the other hand relaxed throughout a weighted one-hand contact',localOnly,async()=>{
  const [player,motions,j01]=await Promise.all([parseGeometryFile('public/assets/characters/player.glb'),parseGeometryFile('public/assets/characters/motions.glb'),localCharacterGLTF()]);
  const resources=new Resources(),decoration={...motions,scene:new THREE.Group()};
  const [fieldPack,fieldScarf]=await Promise.all([parseGeometryFile('public/assets/characters/field-pack.glb'),parseGeometryFile('public/assets/characters/field-scarf.glb')]);
  const actor=buildExpeditionActor(resources,{player,motions,j01,mushrooms:decoration,branches:decoration,fieldPack,fieldScarf});
  const native=actor.root.getObjectByName('J01 林工')!,bones=boneMap(native),bind=inverseBindRotations(native);
  const frame={x:0,y:0,z:0,facing:0,speed:0,gathering:null,carryingWood:false,groundAt:()=>0};
  try{
    actor.update(frame,1/60);const left=pose(bones,handNames('l'));
    const point=actor.palm('r',vector())!.add(new THREE.Vector3(0,.12,.09));
    const finger=bones.get('index_01_r')!,neutral=bind.get('index_01_r')!;
    let previous=quaternionGap(finger.quaternion,neutral);
    for(const weight of [0,.25,.5,.75,1]){
      actor.update({...frame,work:{name:'single-hand-contact',hands:{r:{point,weight}}}},0);
      samePose(left,'the unoccupied forest hand retains its relaxed pose');
      const curl=quaternionGap(finger.quaternion,neutral);
      assert.ok(curl<=previous+1e-6,'contact acquisition progressively returns the occupied finger to its authored pose');previous=curl;
    }
    assert.ok(previous<1e-6,'a full contact owns the complete right finger chain');
    assert.ok(actor.palm('r',vector())!.distanceTo(point)<.008,'the actual right palm reaches its contact');
    for(const weight of [.75,.5,.25,0])actor.update({...frame,work:{name:'single-hand-contact',hands:{r:{point,weight}}}},0);
    const released=pose(bones);actor.update(frame,0);samePose(released,'ending a zero-weight contact must not add a second hand adjustment');
    actor.update({...frame,carryingWood:true},0);
    for(const side of sides)for(const digit of digits)for(const joint of ['01','02']){
      const name=digit+'_'+joint+'_'+side;assert.ok(quaternionGap(bones.get(name)!.quaternion,bind.get(name)!)<1e-6,'carried wood reserves both finger chains');
    }
  }finally{actor.dispose();resources.dispose();}
});
