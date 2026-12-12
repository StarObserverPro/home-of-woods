import {createNativeFabric} from './native-fabric.ts';
import {KIT_MODEL,fieldShirt} from '../content/garments.ts';
import {createFieldWardrobe} from './field-wardrobe.ts';
import {createTrailGrip} from './j01-trail-cup.ts';
import * as THREE from 'three';
import {LOCAL_PLAYER} from '../content/characters.ts';
import type {WardrobeLook} from '../content/wardrobe-preview.ts';
import type { InventoryState } from '../domain/inventory.ts';
import type { Models } from './models.ts';
import type { Resources } from './resources.ts';
import {J01_MOTION} from '../content/character-motion.ts';
import { poseHandAt,poseLimbAt } from './seated-pose.ts';
import {createCharacterLiveliness,type CharacterFocus} from './character-liveliness.ts';
import {createJ01Stride} from './j01-stride.ts';
import type {StrideSample} from './j01-stride.ts';
import {createJ01ActionFeet} from './j01-action-feet.ts';
import type {ActionFooting} from './j01-action-feet.ts';
import {repairJ01Skin} from './j01-skin-repair.ts';
import {createJ01UpperBody} from './j01-upper-body.ts';
import {createJ01Hands,createJ01Palm} from './j01-hands.ts';
import type {FreeHands} from './j01-hands.ts';

const BONE_MAP = [
  ['Pelvis','hips'], ['spine_01','spine'], ['spine_02','chest'], ['head','head'],
  ...(['l','r'] as const).flatMap(side=>[
    [`thigh_${side}`,`upperleg${side}`,`calf_${side}`,`lowerleg${side}`],
    [`calf_${side}`,`lowerleg${side}`,`foot_${side}`,`foot${side}`],
    [`foot_${side}`,`foot${side}`],
    [`upperarm_${side}`,`upperarm${side}`,`lowerarm_${side}`,`lowerarm${side}`],
    [`lowerarm_${side}`,`lowerarm${side}`,`hand_${side}`,`hand${side}`],
    [`hand_${side}`,`hand${side}`],
  ]),
] as const;

function bonesOf(root:THREE.Object3D) {
  const bones=new Map<string,THREE.Bone>();
  root.traverse(object=>{if(object instanceof THREE.Bone)bones.set(object.name.replaceAll('.',''),object);});
  return bones;
}

function accessoryMount(bone:THREE.Bone,center:THREE.Vector3,orientation:THREE.Quaternion,worldSize:THREE.Vector3){
  const mount=new THREE.Group();
  mount.position.copy(bone.worldToLocal(center));
  mount.quaternion.copy(bone.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(orientation));
  mount.scale.copy(worldSize).divide(bone.getWorldScale(new THREE.Vector3()));
  bone.add(mount);
  return mount;
}

function fitWorkGloves(resources:Resources,skin:THREE.Object3D){
  const layers:Array<{attribute:THREE.BufferAttribute;bare:Float32Array;worn:Float32Array;mask:Float32Array}>=[];
  const fabric=new THREE.Color('#a59069');
  skin.traverse(mesh=>{
    if(!(mesh instanceof THREE.SkinnedMesh))return;
    const source=mesh.geometry.getAttribute('color');
    const joints=mesh.geometry.getAttribute('skinIndex'),weights=mesh.geometry.getAttribute('skinWeight');
    if(!source||source.itemSize<3||!joints||!weights){
      // The per-actor collar/hand masks need their own geometry even on a
      // stripped proof rig without vertex colours.
      mesh.geometry=resources.own(mesh.geometry.clone());return;
    }
    const handJoints=mesh.skeleton.bones.map(bone=>/^(hand|(?:thumb|index|middle|ring|pinky)_\d+)_[lr]$/.test(bone.name));
    const bare=new Float32Array(source.count*source.itemSize),worn=new Float32Array(bare.length),mask=new Float32Array(source.count);
    for(let vertex=0;vertex<source.count;vertex++){
      let handWeight=0;
      for(let channel=0;channel<joints.itemSize;channel++){
        if(handJoints[joints.getComponent(vertex,channel)])handWeight+=weights.getComponent(vertex,channel);
      }
      // Keep fingertip deformation and the existing skin normals at the wrist edge.
      const coverage=THREE.MathUtils.smoothstep(handWeight,.25,.75);
      mask[vertex]=coverage;
      const offset=vertex*source.itemSize;
      for(let channel=0;channel<source.itemSize;channel++)bare[offset+channel]=source.getComponent(vertex,channel);
      worn[offset]=bare[offset]*THREE.MathUtils.lerp(1,fabric.r,coverage);
      worn[offset+1]=bare[offset+1]*THREE.MathUtils.lerp(1,fabric.g,coverage);
      worn[offset+2]=bare[offset+2]*THREE.MathUtils.lerp(1,fabric.b,coverage);
      if(source.itemSize===4)worn[offset+3]=bare[offset+3];
    }
    const attribute=new THREE.BufferAttribute(bare.slice(),source.itemSize);
    mesh.geometry=resources.own(mesh.geometry.clone());
    mesh.geometry.setAttribute('color',attribute);
    layers.push({attribute,bare,worn,mask});
  });
  let equipped=false,dye='';
  return (visible:boolean,color='')=>{
    if(visible===equipped&&dye===color)return;
    equipped=visible;dye=color;
    const tint=new THREE.Color(color||'#a59069');
    for(const {attribute,bare,worn,mask} of layers){
      attribute.copyArray(visible?worn:bare);
      if(visible&&color)for(let i=0;i<mask.length;i++){
        const o=i*attribute.itemSize,t=mask[i];
        if(t>0)attribute.setXYZ(i,bare[o]*(1-t+t*tint.r),bare[o+1]*(1-t+t*tint.g),bare[o+2]*(1-t+t*tint.b));
      }
      attribute.needsUpdate=true;
    }
  };
}

function faceBlink(resources:Resources,face:THREE.Object3D,atlas:THREE.Object3D) {
  const sample=atlas.getObjectByProperty('isMesh',true) as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>|undefined;
  const closed=sample?.material.map;
  const channels:Array<{values:number[];index:number}>=[];
  const materials:Array<{material:THREE.MeshStandardMaterial;open:THREE.Texture;closed:THREE.Texture}>=[];
  face.traverse(object=>{
    if(!(object instanceof THREE.Mesh))return;
    const index=object.morphTargetDictionary?.blink;
    if(index!==undefined&&object.morphTargetInfluences)channels.push({values:object.morphTargetInfluences,index});
    if(!closed||!(object.material instanceof THREE.MeshStandardMaterial)||!object.material.map)return;
    const material=resources.own(object.material.clone());
    materials.push({material,open:object.material.map,closed});
    object.material=material;
  });
  atlas.visible=false;
  const kind=materials.length?(channels.length?'atlas+morph':'atlas'):(channels.length?'morph':'none');
  return {kind,apply(amount:number){
    for(const {material,open,closed} of materials)material.map=amount>=.5?closed:open;
    for(const {values,index} of channels)values[index]=amount;
  }} as const;
}

/** Native J01 walk and shared, scene-only retargeting for existing game actions. */
export function createJ01Player(resources:Resources,models:Pick<Models,'templates'|'animations'|'clone'>,player:THREE.Group,drivers:THREE.Object3D[]){
  const clips=models.animations.get(LOCAL_PLAYER.model)??[];
  const walk=clips[0];
  if(!walk||!models.templates.has(LOCAL_PLAYER.model))return null;
  const actor=models.clone(LOCAL_PLAYER.model);
  const root=new THREE.Group();
  root.name='J01 林工';
  root.rotation.y=-Math.PI/2; // Exported +X forward, gameplay +Z forward.
  root.scale.setScalar(1.55); // The same standing height as the existing action and camera rig.
  root.add(actor);
  player.add(root);
  root.updateWorldMatrix(true,true);
  for(const driver of drivers)driver.updateWorldMatrix(true,true);
  const bones=bonesOf(actor);
  const parts=new Map<string,THREE.Object3D[]>();
  actor.traverse(object=>{
    const key=object.userData.j01Part;
    if(typeof key!=='string')return;
    if(!parts.has(key))parts.set(key,[]);
    parts.get(key)!.push(object);
  });
  const face=parts.get('face')?.[0],atlas=parts.get('blink-atlas')?.[0],pelvis=bones.get('Pelvis');
  const chest=bones.get('spine_02');
  if(!face||!atlas||!pelvis||!chest||!parts.has('shirt-indigo')||!parts.has('trousers')){
    root.removeFromParent();
    console.warn('Local J01 player has an incomplete export');
    return null;
  }
  const skinRepair=repairJ01Skin(resources,actor);
  const nativeFabric=createNativeFabric(resources,parts);
  const kit=models.templates.get(KIT_MODEL);
  const wardrobe=kit&&face instanceof THREE.SkinnedMesh?createFieldWardrobe(resources,actor,kit,face):null;
  const hipBone=pelvis;
  // Cache the actual hip surface once; clothing selection still controls which
  // samples are visible. A bone pivot is not the seated contact of the worker.
  const seatSkin:Array<{mesh:THREE.SkinnedMesh;indices:number[]}>=[];
  actor.traverse(object=>{
    if(!(object instanceof THREE.SkinnedMesh))return;
    const joints=object.geometry.getAttribute('skinIndex'),weights=object.geometry.getAttribute('skinWeight');
    if(!joints||!weights)return;
    const geometry:THREE.BufferGeometry=object.geometry,index=geometry.getIndex(),count=index?.count??joints.count;
    const start=Math.max(0,geometry.drawRange.start),end=Math.min(count,start+geometry.drawRange.count);
    const material=object.material;
    const ranges=Array.isArray(material)?geometry.groups.filter(group=>material[group.materialIndex??0]?.visible!==false):[{start:0,count}];
    const drawn=new Set<number>();
    for(const range of ranges)for(let offset=Math.max(start,range.start);offset<Math.min(end,range.start+range.count);offset++)drawn.add(index?index.getX(offset):offset);
    const indices:number[]=[];
    for(const vertex of drawn){
      let strongest=0;
      for(let axis=1;axis<weights.itemSize;axis++)if(weights.getComponent(vertex,axis)>weights.getComponent(vertex,strongest))strongest=axis;
      if(object.skeleton.bones[joints.getComponent(vertex,strongest)]===hipBone)indices.push(vertex);
    }
    if(indices.length)seatSkin.push({mesh:object,indices});
  });
  const seatPoint=new THREE.Vector3(),seatHip=new THREE.Vector3();
  let seatSampledVertices=0,seatVisibleVertices=0;
  let seatContact:{visibleVertices:number;sampledVertices:number;passes:number;amount:number}|null=null;
  function seatSkinSurface(track=true){
    root.updateWorldMatrix(true,true);root.updateMatrixWorld(true);
    let bottom=Infinity,samples=0;
    for(const {mesh,indices} of seatSkin){
      let visible=true;
      for(let node:THREE.Object3D|null=mesh;node&&node!==root;node=node.parent)visible&&=node.visible;
      if(!visible||(Array.isArray(mesh.material)?mesh.material.every(material=>!material.visible):!mesh.material.visible))continue;
      for(const vertex of indices){bottom=Math.min(bottom,mesh.getVertexPosition(vertex,seatPoint).applyMatrix4(mesh.matrixWorld).y);samples++;}
    }
    if(track){seatSampledVertices+=samples;seatVisibleVertices=samples;}
    return {bottom,samples};
  }
  function alignSeatSkin(amount:number){
    if(amount<=0)return;
    const {bottom}=seatSkinSurface();
    if(!Number.isFinite(bottom))return;
    // The scene's existing seat owner places this root at surface + clearance.
    const delta=(player.getWorldPosition(seatPoint).y-bottom)*amount;
    hipBone.getWorldPosition(seatHip);seatHip.y+=delta;
    hipBone.position.copy(hipBone.parent!.worldToLocal(seatHip));
  }
  function seatContactStats(){
    if(!seatContact)return null;
    // The final, post-blend residual is a requested diagnostic, not a third
    // full skin traversal on every normal presentation frame.
    const {bottom,samples}=seatSkinSurface(false);
    return {...seatContact,diagnosticVertices:samples,residual:bottom-player.getWorldPosition(seatPoint).y};
  }
  const walkDuration=Number(actor.userData.j01WalkDuration)||walk.duration;
  const idleTime=Number(actor.userData.j01IdleTime);
  const blink=faceBlink(resources,face,atlas);
  const liveliness=createCharacterLiveliness(actor,{id:'player',frame:player,blink,assistClavicle:!!actor.userData.j01Gait});
  const calibrations=new Map(drivers.map(driver=>{
    const source=bonesOf(driver),hips=source.get('hips')!;
    const hipOrigin=player.worldToLocal(hips.getWorldPosition(new THREE.Vector3()));
    const links=BONE_MAP.flatMap(([to,from,toChild,fromChild])=>{
      const target=bones.get(to),origin=source.get(from);
      if(!target||!origin)return [];
      const end=toChild?bones.get(toChild):null,sourceEnd=fromChild?source.get(fromChild):null;
      const align=new THREE.Quaternion();
      if(end&&sourceEnd){
        const targetAxis=end.getWorldPosition(new THREE.Vector3()).sub(target.getWorldPosition(new THREE.Vector3())).normalize();
        const sourceAxis=sourceEnd.getWorldPosition(new THREE.Vector3()).sub(origin.getWorldPosition(new THREE.Vector3())).normalize();
        align.setFromUnitVectors(targetAxis,sourceAxis);
      }
      const offset=origin.getWorldQuaternion(new THREE.Quaternion()).invert()
        .multiply(align).multiply(target.getWorldQuaternion(new THREE.Quaternion()));
      return [{target,origin,offset}];
    });
    return [driver,{source,hips,hipOrigin,links}] as const;
  }));
  const contactBones=new Map<string,THREE.Bone>();
  for(const side of ['l','r'] as const){
    for(const id of ['upperarm','lowerarm','hand'])contactBones.set(id+side,bones.get(`${id}_${side}`)!);
    const hand=bones.get(`hand_${side}`)!,middle=bones.get(`middle_01_${side}`)!;
    const slot=new THREE.Bone();
    slot.name='J01-hand-contact-'+side;
    slot.position.copy(hand.worldToLocal(middle.getWorldPosition(new THREE.Vector3()))).multiplyScalar(.85);
    hand.add(slot);
    contactBones.set('handslot'+side,slot);
  }
  const palms={l:createJ01Palm(player,contactBones,'l'),r:createJ01Palm(player,contactBones,'r')};
  const playerSize=player.getWorldScale(new THREE.Vector3());
  const facing=player.getWorldQuaternion(new THREE.Quaternion());
  const turnBack=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI);
  const chestCenter=player.worldToLocal(chest.getWorldPosition(new THREE.Vector3()));
  // The existing rigid props have different proportions from the J01 clothing.
  // Fit their reference frames in the player's bind pose and let the native bones carry them.
  function chestMount(offset:THREE.Vector3,size:THREE.Vector3,rotation=facing){
    return accessoryMount(chest!,player.localToWorld(chestCenter.clone().add(offset)),rotation,size.multiply(playerSize));
  }
  const accessoryMounts={
    pack:chestMount(new THREE.Vector3(0,.07,-.02),new THREE.Vector3(.82,.74,.76)),
    scarf:chestMount(new THREE.Vector3(0,.055,-.013),new THREE.Vector3(.63,.70,.70)),
    setGloves:fitWorkGloves(resources,face),
  };
  const travelPackMount=chestMount(new THREE.Vector3(0,.13,-.024),new THREE.Vector3(.64,.69,.67),facing.clone().multiply(turnBack));
  const pose=[...bones.values()].map(bone=>({bone,position:bone.position.clone(),quaternion:bone.quaternion.clone(),scale:bone.scale.clone()}));
  type TransitionPose={bone:THREE.Bone;position:THREE.Vector3;rotation:THREE.Quaternion;samplePosition:THREE.Vector3;sampleRotation:THREE.Quaternion};
  let previousKind='',transition:{start:number;seconds:number;root:THREE.Quaternion;sampleRoot:THREE.Quaternion;applied:boolean;joints:TransitionPose[]}|null=null;
  const hipNeutral=player.worldToLocal(pelvis.getWorldPosition(new THREE.Vector3()));
  const mixer=new THREE.AnimationMixer(actor);
  const walking=mixer.clipAction(walk);
  const stride=createJ01Stride(actor,root,player,mixer,clips,bones);
  const upperBody=createJ01UpperBody(actor,bones);
  const handPose=createJ01Hands(actor,bones);
  const trailGrip=createTrailGrip(player,bones,contactBones);
  const actionFeet=createJ01ActionFeet(player,actor,pelvis,bones,actor.userData.j01Gait?.support);
  const p=new THREE.Vector3(),q=new THREE.Quaternion(),inverse=new THREE.Quaternion();
  let nativePose:'idle'|'walk'|'run'|null=null,shirt='shirt-indigo',wearingTop=false,wearingLegs=false,wearingHat=false;
  let gripGap:number|null=null;
  let availableHands:FreeHands={l:0,r:0};
  const show=(part:string,visible:boolean)=>parts.get(part)?.forEach(object=>{object.visible=visible;});

  function clothes(inventory:Pick<InventoryState,'instances'>,look:WardrobeLook,inspection:boolean){
    const worn=inventory.instances??[];
    const equipped=(id:string)=>worn.some(item=>item.location.kind==='mounted'&&item.location.hostId==='player'&&item.location.slotId===id);
    nativeFabric(inventory.instances,inspection);
    const custom=wardrobe?.apply(inventory,inspection);
    const showTop=inspection||equipped('player:top');
    const showLegs=inspection||equipped('player:legs');
    wearingTop=showTop;wearingLegs=showLegs;
    shirt=custom?.has('top')?'kit-'+custom.get('top')!.style:
      look.top==='field-shirt'||(!inspection&&worn.some(i=>i.definitionId===fieldShirt.definitionId&&i.location.kind==='mounted'&&i.location.hostId==='player'&&i.location.slotId==='player:top'))?'shirt-canvas':'shirt-indigo';
    show('shirt-indigo',showTop&&shirt==='shirt-indigo');
    show('shirt-canvas',showTop&&shirt==='shirt-canvas');
    show('trousers',showLegs&&!custom?.has('legs'));
    show('boots',!custom?.has('feet'));
    show('under-top',!showTop);
    show('under-legs',!showLegs);
    const hat=parts.has('beret')&&(look.headwear!=='none'||(!inspection&&equipped('player:head')));
    const fittedHat=custom?.has('head')??false;
    wearingHat=hat||fittedHat;
    show('beret',hat&&!fittedHat);show('hair-tucked',hat&&!fittedHat);show('hair',!wearingHat);
  }

  const lateralAxis=new THREE.Vector3(),lateralOrigin=new THREE.Vector3(),bend=new THREE.Quaternion();
  function pitchJoint(bone:THREE.Bone,angle:number){
    bend.setFromAxisAngle(lateralAxis,angle);
    bone.getWorldQuaternion(q).premultiply(bend);
    bone.quaternion.copy(bone.parent!.getWorldQuaternion(inverse).invert().multiply(q));
  }
  function transferWeight(footing:ActionFooting){
    lateralAxis.set(1,0,0).applyQuaternion(player.getWorldQuaternion(q));
    const spine=bones.get('spine_01')!;
    if(footing.seat){
      // Move the chest over the feet before extending the knees. A single
      // reversible phase keeps the same pose when standing up is interrupted.
      const phase=footing.seat.phase;
      const transfer=THREE.MathUtils.smoothstep(phase,.08,.64)*(1-THREE.MathUtils.smoothstep(phase,.64,1));
      pitchJoint(spine,J01_MOTION.work.seatLean*transfer);
    }else if(footing.kind==='crouch'){
      const depth=footing.groundReach;
      if(depth){
        const lowered=hipBone.getWorldPosition(p);lowered.y-=.44*depth;
        hipBone.position.copy(hipBone.parent!.worldToLocal(lowered));
      }
      // The driver already folds its chest. Move part of that rotation to
      // the hip hinge instead of folding the neck and backpack a second time.
      const amount=depth??1-THREE.MathUtils.smoothstep(hipBone.getWorldPosition(p).y-player.getWorldPosition(lateralOrigin).y,.62,1.10);
      const hinge=(depth===undefined?.38:.68)*amount;
      pitchJoint(hipBone,hinge);
      pitchJoint(spine,hinge*.45);
      pitchJoint(bones.get('spine_02')!,-hinge*1.26);
      pitchJoint(bones.get('neck_01')!,-hinge*(depth===undefined?1.52:.88));
    }
  }
  function hold(source:Map<string,THREE.Bone>,seated:boolean,footing:ActionFooting|undefined,seatAmount:number){
    const directed=seated||footing?.kind==='sweep'||footing?.kind==='cut';
    const targets=(['l','r'] as const).map(side=>{
      const shoulder=contactBones.get('upperarm'+side)!.getWorldPosition(new THREE.Vector3());
      const slot=contactBones.get('handslot'+side)!;
      const grip=source.get('handslot'+side)!.getWorldPosition(new THREE.Vector3());
      if(!directed)return {side,shoulder,slot,grip,goal:grip,reach:palms[side].reach-J01_MOTION.work.armReserve};
      // The book, bowl and handles prescribe the wrist direction. Measure
      // reach to the wrist itself for both torso compensation and arm IK.
      const elbow=contactBones.get('lowerarm'+side)!.getWorldPosition(new THREE.Vector3());
      const wrist=contactBones.get('hand'+side)!.getWorldPosition(new THREE.Vector3());
      const length=wrist.distanceTo(slot.getWorldPosition(p));
      const goal=source.get('hand'+side)!.getWorldPosition(new THREE.Vector3()).sub(grip).setLength(length).add(grip);
      return {side,shoulder,slot,grip,goal,reach:shoulder.distanceTo(elbow)+elbow.distanceTo(wrist)-J01_MOTION.work.armReserve};
    });
    // Early in a step the work surface is still outside arm's reach.
    // Engage torso compensation only as the second foot takes the load.
    const brace=footing?.step?.bench?THREE.MathUtils.smoothstep(footing.step.phase,.60,1):1;
    if(!seated&&footing?.groundReach===undefined){
      const shift=new THREE.Vector3(),delta=new THREE.Vector3();
      for(let pass=0;pass<2;pass++)for(const {goal,shoulder,reach} of targets){
        delta.copy(goal).sub(shoulder).sub(shift);
        const excess=delta.length()-reach;
        if(excess>0)shift.addScaledVector(delta.normalize(),excess);
      }
      shift.clampLength(0,.48).multiplyScalar(brace);
      if(shift.lengthSq()>1e-8){
        const feet=footing&&actionFeet?[]: (['l','r'] as const).map(side=>{
          const foot=bones.get('foot_'+side)!;
          return {side,foot,at:foot.getWorldPosition(new THREE.Vector3()),rotation:foot.getWorldQuaternion(new THREE.Quaternion())};
        });
        const moved=hipBone.getWorldPosition(p).add(shift);
        hipBone.position.copy(hipBone.parent!.worldToLocal(moved));
        const forward=new THREE.Vector3(0,0,1).applyQuaternion(player.getWorldQuaternion(q));
        for(const {side,foot,at,rotation} of feet){
          poseLimbAt(player,bones.get('thigh_'+side)!,bones.get('calf_'+side)!,foot,at,forward);
          foot.quaternion.copy(foot.parent!.getWorldQuaternion(inverse).invert().multiply(rotation));
        }
      }
    }
    if(footing)actionFeet?.place(footing,source);
    if(seated&&footing?.seat){
      // Keep the actual garment on its seat while solving the original leg
      // lengths. Re-evaluate once because thigh weights also affect this skin.
      for(let pass=0;pass<2;pass++){
        alignSeatSkin(THREE.MathUtils.smoothstep(seatAmount,.75,1));
        actionFeet?.place(footing,source);
      }
    }
    if(seated&&footing?.seat?.trail){
      trailGrip(footing.seat.trail,seatAmount);
      return;
    }
    if(footing&&footing.groundReach===undefined&&(footing.kind==='crouch'||footing.kind==='ground'||footing.kind==='sweep'||footing.kind==='cut')){
      const spine=bones.get('spine_01')!;
      const cutting=footing.kind==='cut';
      const origin=spine.getWorldPosition(new THREE.Vector3()),shoulder=new THREE.Vector3(),toward=new THREE.Vector3(),axis=new THREE.Vector3();
      const reachCost=()=>targets.reduce((total,{side,goal,reach})=>total+
        Math.max(0,contactBones.get('upperarm'+side)!.getWorldPosition(p).distanceTo(goal)-reach)**2,0);
      for(let pass=0;pass<(cutting?12:6);pass++){
        const before=reachCost();
        if(before<.003**2||brace===0)break;
        // Sum both shoulder torques. A fixed pitch axis can overshoot and
        // switch abruptly between two solutions while closing the distance.
        axis.set(0,0,0);
        for(const {side,goal,reach} of targets){
          contactBones.get('upperarm'+side)!.getWorldPosition(shoulder);
          toward.subVectors(goal,shoulder);
          const excess=Math.max(0,toward.length()-reach);
          axis.addScaledVector(shoulder.sub(origin).cross(toward.normalize()),excess);
        }
        if(axis.lengthSq()<1e-10)break;
        const angle=Math.min(.10,axis.length()*2.6)*brace;
        const saved=spine.quaternion.clone();
        const tilt=new THREE.Quaternion().setFromAxisAngle(axis.normalize(),angle);
        spine.getWorldQuaternion(q).premultiply(tilt);
        spine.quaternion.copy(spine.parent!.getWorldQuaternion(inverse).invert().multiply(q));
        if(reachCost()>=before){spine.quaternion.copy(saved);break;}
      }
    }
    for(const {side,slot,grip,goal,reach} of targets){
      const contact=grip.clone();
      // While approaching a seat or bench let the arms reach progressively
      // from the shoulders. The prop only owns the hands at contact.
      const engage=seated?THREE.MathUtils.smoothstep(seatAmount,.36,.84):brace;
      if(engage<1){
        const shoulder=contactBones.get('upperarm'+side)!.getWorldPosition(p);
        contact.set(side==='l'?.16:-.16,-.57,.21).applyQuaternion(player.getWorldQuaternion(q))
          .add(shoulder).lerp(grip,engage);
      }
      if(directed){
        const wrist=goal.clone().sub(grip).add(contact);
        // While the prop is still hidden, keep some bend instead of locking
        // the elbow to a target below the moving seat.
        if(seated&&engage<1){
          const shoulder=contactBones.get('upperarm'+side)!.getWorldPosition(p);
          const delta=wrist.clone().sub(shoulder);
          const limit=reach-.08*(1-engage);
          if(delta.length()>limit){
            const adjustment=delta.clone().setLength(limit).sub(delta).multiplyScalar(1-THREE.MathUtils.smoothstep(seatAmount,.68,.84));
            wrist.add(adjustment);contact.add(adjustment);
          }
        }
        poseHandAt(player,contactBones,side,player.worldToLocal(wrist),player.worldToLocal(contact));
      }else palms[side].solve(contact);
      gripGap=Math.max(gripGap??0,slot.getWorldPosition(p).distanceTo(grip));
    }
  }

  function present(driver:THREE.Object3D,walkTime:number|null,idle:boolean,time:number,reducedMotion:boolean,
      seated:boolean,pinHands:boolean,handsFree=true,sample?:StrideSample,footing?:ActionFooting,seatAmount=1,freeHands?:FreeHands,focus?:CharacterFocus){
    liveliness.beforeAnimation();seatSampledVertices=seatVisibleVertices=0;seatContact=null;
    const native=!!(stride&&sample)||walkTime!==null||idle&&Number.isFinite(idleTime);
    const free=native&&!pinHands?1:0;
    availableHands=freeHands?{l:THREE.MathUtils.clamp(freeHands.l,0,1),r:THREE.MathUtils.clamp(freeHands.r,0,1)}:{l:free,r:free};
    // Release a meal grip only after its visible prop (including a bowl
    // flourish) is gone, even if the character remains seated.
    const kind=native?'locomotion':footing?.seat?.rising?'rising':footing?.seat?.meal?'meal':footing?.kind??'action';
    const previousBlend=transition;
    if(kind!==previousKind||sample?.reset){
      const immediate=footing?.inspection||sample?.reset;
      transition=previousKind&&!immediate&&!reducedMotion?{
        start:time,seconds:kind==='locomotion'?.32:kind==='cut'?.16:.25,root:root.quaternion.clone(),sampleRoot:new THREE.Quaternion(),applied:false,
        joints:pose.map(({bone})=>({bone,position:bone.position.clone(),rotation:bone.quaternion.clone(),samplePosition:new THREE.Vector3(),sampleRotation:new THREE.Quaternion()})),
      }:null;
      previousKind=kind;
    }
    actionFeet?.restoreFloor();
    if(previousBlend?.applied){
      root.quaternion.copy(previousBlend.sampleRoot);
      for(const {bone,samplePosition,sampleRotation} of previousBlend.joints){
        bone.position.copy(samplePosition);bone.quaternion.copy(sampleRotation);
      }
      previousBlend.applied=false;
    }
    handPose?.beforeAnimation();
    upperBody?.beforeAnimation();
    gripGap=null;
    if(stride&&sample){
      stride.present(sample,reducedMotion);
      nativePose=sample.mode;
    }else if(walkTime!==null||(idle&&Number.isFinite(idleTime))){
      stride?.reset();
      if(!nativePose)walking.reset().play();
      nativePose=idle?'idle':'walk';
      walking.time=idle?idleTime:(walkTime??0)%walkDuration;
      mixer.update(0);
    }else{
      stride?.reset();
      if(nativePose){walking.stop();nativePose=null;}
      for(const saved of pose){
        saved.bone.position.copy(saved.position);saved.bone.quaternion.copy(saved.quaternion);saved.bone.scale.copy(saved.scale);
      }
      const {source,hips,hipOrigin,links}=calibrations.get(driver)!;
      const hip=player.worldToLocal(hips.getWorldPosition(p));
      const sit=seated?seatAmount:0;
      hip.addScaledVector(hipNeutral,1-sit).addScaledVector(hipOrigin,sit-1);
      hip.y+=.07*sit;
      hipBone.parent!.worldToLocal(player.localToWorld(hip));
      hipBone.position.copy(hip);
      for(const {target,origin,offset} of links){
        origin.getWorldQuaternion(q).multiply(offset);
        target.quaternion.copy(target.parent!.getWorldQuaternion(inverse).invert().multiply(q));
      }
      if(footing)transferWeight(footing);
      if(pinHands)hold(source,seated,footing,seatAmount);
      else if(footing)actionFeet?.place(footing,source);
    }
    // handsFree also suppresses idle gestures during conversation. It must
    // not switch the body's fitted locomotion posture on and off.
    const locomotion=stride&&sample?stride.stats():null;
    if(locomotion&&!pinHands){
      const {weight,runWeight}=locomotion;
      upperBody?.apply(weight,runWeight);
    }
    // runWeight remembers the last walk/run ratio even after settling. Match
    // the mixer's actual running contribution so stopped hands relax too.
    handPose?.apply(availableHands,locomotion?locomotion.weight*locomotion.runWeight:0,footing?.seat?.trail,footing?.toolGrip);
    if(transition){
      // A save or a long frame can enter a cut already at impact. Use the
      // time since the stance began, independent of when it was first drawn.
      const elapsed=footing?.workSeconds??time-transition.start;
      const weight=THREE.MathUtils.smoothstep(elapsed,0,transition.seconds);
      if(reducedMotion||weight===1||time<transition.start)transition=null;
      else{
        transition.applied=true;transition.sampleRoot.copy(root.quaternion);
        root.quaternion.slerp(transition.root,1-weight);
        for(const {bone,position,rotation,samplePosition,sampleRotation} of transition.joints){
          samplePosition.copy(bone.position);sampleRotation.copy(bone.quaternion);
          bone.quaternion.slerp(rotation,1-weight);bone.position.lerp(position,1-weight);
        }
        // During acquisition the palms are still travelling to their contacts.
        if(gripGap!==null){
          const source=calibrations.get(driver)!.source;
          gripGap=Math.max(...(['l','r'] as const).map(side=>contactBones.get('handslot'+side)!.getWorldPosition(p)
            .distanceTo(source.get('handslot'+side)!.getWorldPosition(new THREE.Vector3()))));
        }
      }
    }
    const floor=footing?.groundAt??sample?.groundAt;
    if(floor&&(!sample||sample.mode!=='idle'||stride?.inMotion||stride?.onSlope||transition))actionFeet?.clearFloor(floor,seated?.03:.001);
    liveliness.update(time,reducedMotion,idle&&!seated&&!pinHands,handsFree&&!pinHands,focus);
    root.updateWorldMatrix(true,true);
    if(seated&&footing?.seat){
      seatContact={visibleVertices:seatVisibleVertices,sampledVertices:seatSampledVertices,passes:2,amount:seatAmount};
    }
  }
  function resetMotion(){
    liveliness.beforeAnimation();
    handPose?.reset();
    upperBody?.reset();
    actionFeet?.restoreFloor();
    stride?.reset();walking.stop();
    previousKind='';transition=null;nativePose=null;availableHands={l:0,r:0};
    root.rotation.set(0,-Math.PI/2,0);
  }
  return {root,wardrobe,clothes,present,resetMotion,accessoryMounts,travelPackMount,gripGap:()=>gripGap,handContact:(side:'l'|'r',at:THREE.Vector3)=>contactBones.get('handslot'+side)!.getWorldPosition(at),walkSpeed:stride?.walkSpeed,runSpeed:stride?.runSpeed,stats:()=>({outfit:wardrobe?.stats(),nativeWalk:nativePose==='walk',nativePose,stride:stride?.stats()??null,upperBody:upperBody?.stats()??null,hands:handPose?.stats()??null,freeHands:{...availableHands},shirt,wearingTop,wearingLegs,wearingHat,gripGap,seatContact:seatContactStats(),liveliness:liveliness.stats(),skinRepair:skinRepair.stats()}),dispose(){
    liveliness.dispose();
    handPose?.reset();
    upperBody?.reset();
    wardrobe?.dispose();skinRepair.dispose();
    mixer.stopAllAction();mixer.uncacheRoot(actor);root.removeFromParent();
  }};
}
