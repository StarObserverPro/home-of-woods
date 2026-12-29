import {createApparelEffects} from './apparel-effects.ts';
import {travelAccess} from '../world/regions.ts';
import {travelHeightAt} from '../world/traversal.ts';
import * as THREE from 'three';
import {ramp} from './actions/motion.js';
import {canStand,findPath,move} from '../domain/navigation.ts';
import {makeColliders} from '../world/layout.ts';
import {treeTrunkRadius} from '../world/tree-dimensions.ts';
import {applyPickupTorso,createActor} from './actions/actor.js';
import { CHARACTER, CAMP_VISITOR } from '../content/characters.ts';
import {SHORT_VISITORS} from '../content/camp-visitors.ts';
import {caravanPose} from './caravan-route.ts';
import {createVisitorMotion} from './visitor-motion.ts';
import {TENT,MOVEMENT} from '../content/world.ts';
import type {Point} from '../content/world.ts';
import {TENT_PORTAL} from '../content/tent-room.ts';
import {diningReadingSpot} from '../domain/housing.ts';
import {applySeatedLegPose,SEATED_SKIN_CLEARANCE} from './seated-pose.ts';
import type {SeatContact} from './seated-pose.ts';
import {calendarAt} from '../domain/local-clock.ts';
import {FORESTRY_TIMING} from '../content/forestry.ts';
import {forestryPrompt} from '../domain/forestry.ts';
import {surveyLift,workPath,workPose} from './forestry-trim.ts';
import {fellingReach} from '../world/felling-sweep.ts';
import {createForestrySaw,createGatheringLine} from './forestry-handwork.ts';
import {WORKBENCH} from '../content/workshop.ts';
import {findUpgradeProfile} from '../content/upgrades.ts';
import type { GameState } from '../domain/state.ts';
import type { CabinPlayer } from '../domain/cabin.ts';
import type { Tree } from '../world/layout.ts';
import { heightAt } from '../world/surface.ts';
import type { Models } from './models.ts';
import type { Resources } from './resources.ts';
import { syncTwoHandedAxe } from './character-grip.ts';
import { createCharacterWardrobe } from './character-wardrobe.ts';
import { DEFAULT_WARDROBE, resolveWardrobe, wardrobeForMountedItems } from '../content/wardrobe-preview.ts';
import type { WardrobeLook } from '../content/wardrobe-preview.ts';
import { createWardrobeVisual } from './wardrobe-visual.ts';
import { createJ01Player } from './j01-player.ts';
import type {FreeHands} from './j01-hands.ts';
import {createRangerFooting} from './ranger-footing.ts';
import type {StrideSample} from './j01-stride.ts';
import type {ActionFooting} from './j01-action-feet.ts';
import {createCharacterLiveliness,type CharacterFocus} from './character-liveliness.ts';
import {isCarried} from '../domain/transport-location.ts';
import { createFootContactAnchors } from './lighting/foot-contact-anchors.ts';
import { axeHeadSamples, geometryContactTarget, contactClearance, findAxeStop, nearestAxeContact, stoppedStrokeFraction } from './axe-contact.ts';
import type { AxeTarget, AxeStop } from './axe-contact.ts';
import {campGatherPose,createCampGatherActor} from './camp-gather-action.ts';
import type {CampGatherWork} from './camp-gather-work.ts';
import {createCampLogCarry} from './camp-log-carry.ts';
import type {CampLogGroundPose} from './camp-log-carry.ts';

export type CharacterInspection = 'horizontal'|'vertical'|'wardrobe'|'fitting'|null;
type Mode='idle'|'walk'|'run'|'gather'|'horizontal'|'vertical';
export type CharacterImpact={treeId:string;point:THREE.Vector3};

/** One scene adapter; samples the app's game time and never schedules frames or settles actions. */
export function createCharacters(r:Resources,models:Models,trees:Tree[],selections:Map<string,THREE.Object3D>,
    gatherWork:(id:string,anchor?:{x:number;z:number})=>CampGatherWork|undefined){
  const blockers=makeColliders(trees);
  const player=new THREE.Group(),visitor=new THREE.Group();player.name='player';visitor.name=CAMP_VISITOR.id;
  player.scale.setScalar(CHARACTER.worldScale);visitor.scale.setScalar(SHORT_VISITORS.merchant.scale);
  visitor.visible=false;
  const body=models.clone('ranger'),npc=models.clone('visitor'),tool=models.clone('axe');
  tool.name='forestry-hand-axe';tool.visible=false;player.add(body,tool);visitor.add(npc);
  const walkingFeet=createFootContactAnchors(body,{idPrefix:'player'});
  const merchant=createVisitorMotion(visitor,npc,models);
  const clips=new Map((models.animations.get('motions')??[]).map(c=>[c.name,c]));
  const need=(name:string)=>{const clip=clips.get(name);if(!clip)throw new Error(`Missing character animation: ${name}`);return clip;};
  const mixer=new THREE.AnimationMixer(body);
  const sourceClips={idle:need('Idle_A'),walk:need('Walking_A'),run:need('Running_A'),gather:need('PickUp'),horizontal:need('Melee_2H_Attack_Slice'),vertical:need('Melee_2H_Attack_Chop')};
  const actions=Object.fromEntries(Object.entries(sourceClips).map(([key,c])=>[key,mixer.clipAction(c)])) as Record<Mode,THREE.AnimationAction>;
  let mode:Mode='idle',disposed=false,inspection:CharacterInspection=null,cutKey='',stop:AxeStop|null=null;
  let reviewSeconds:number|null=null;
  let lastContact=Infinity,planMs=0,grip:ReturnType<typeof syncTwoHandedAxe>|null=null,impact:CharacterImpact|null=null;
  const procedural=createActor(models.templates.get('ranger')!,models.animations.get('motions')!);procedural.root.scale.setScalar(1);player.add(procedural.root);procedural.root.visible=false;
  const gatheringTorso={hips:procedural.bones.hips,chest:procedural.bones.chest,head:procedural.bones.head};
  const localPlayer=createJ01Player(r,models,player,[body,procedural.body]);
  const saw=createForestrySaw(r,player,localPlayer?.root??body,!!localPlayer);
  const gatheringLine=createGatheringLine(r,player,localPlayer?.root??procedural.body,!!localPlayer);
  const campGather=createCampGatherActor(r,models,player,procedural.body,localPlayer?.root);
  const campLog=createCampLogCarry(r,player,body,procedural.body,localPlayer?.root,blockers);
  const rangerFooting=localPlayer?null:createRangerFooting(player,body);
  const playerLiveliness=createCharacterLiveliness(body,{id:'player',frame:player});
  const localFeet=localPlayer&&createFootContactAnchors(localPlayer.root,{idPrefix:'player',toePrefix:'ball'});
  const apparel=localPlayer?.wardrobe&&localFeet?createApparelEffects(r,player,localPlayer.root,localFeet.update,localPlayer.wardrobe):null;
  actions.idle.play();mixer.update(0);
  const actionFeet=createFootContactAnchors(procedural.body,{idPrefix:'player:action'});
  const standardClothes=createCharacterWardrobe(r,body,models,localPlayer?.travelPackMount);
  const actionClothes=createCharacterWardrobe(r,procedural.body,models);
  const clothing=createWardrobeVisual(r,body,models,localPlayer?.accessoryMounts);
  const actionClothing=createWardrobeVisual(r,procedural.body,models);
  let previewLook:WardrobeLook={...DEFAULT_WARDROBE},lastLookKey='';
  function updateWardrobe(state:GameState,reducedMotion:boolean,moving:boolean){
    const next=wardrobeForMountedItems(previewLook,state.inventory.instances??[]);
    const key=JSON.stringify(next);
    if(key!==lastLookKey){standardClothes.apply(next);actionClothes.apply(next);lastLookKey=key;}
    clothing.update(state.inventory,next.back==='pack',next.top);
    actionClothing.update(state.inventory,next.back==='pack',next.top);
    localPlayer?.clothes(state.inventory,next,inspection==='wardrobe');
    standardClothes.update(state.time,moving,reducedMotion);
    actionClothes.update(state.time,moving,reducedMotion);
  }
  // Seating clearance is a presentation rule: the equipped pack is stowed
  // while sitting/rising, without changing inventory or the selected wardrobe.
  function setPackStowed(value:boolean){
    localPlayer?.wardrobe?.stow(value);
    standardClothes.setBackpackStowed(value);actionClothes.setBackpackStowed(value);
    clothing.setBackpackStowed(value);actionClothing.setBackpackStowed(value);
  }
  const seatBones=new Map<string,THREE.Bone>();body.traverse(o=>{if(o instanceof THREE.Bone)seatBones.set(o.name.replaceAll('.',''),o);});
  const readingPoseBase=new Map<THREE.Bone,{p:THREE.Vector3;q:THREE.Quaternion}>();
  const bodyY=body.position.y;
  let reading=false,playerHandsBusy=false,playerTalking=false;
  let handInventory:GameState['inventory']|null=null,logHandsBlocked=false;
  let lastMoveSample:{x:number;z:number;time:number}|null=null;
  let movementTime=0,locomotionSpeed=0;
  let localWalkTime:number|null=null;
  let strideSample:StrideSample={mode:'idle',distance:0,seconds:0};
  let readingSeat:SeatContact|null=null;
  let seatPhase=0,seatWeight=0;
  let seatStep:ActionFooting['seat'];
  let trailPose:import('./trail-rest-presentation.ts').TrailCupPose|undefined;
  let workStep:ActionFooting['step'];
  let felling:{id:string;path:ReturnType<typeof workPath>;walked:number}|null=null;
  const rangerStopSeconds=.18;
  let rangerStoppedAt:number|null=null;
  let climbLift:number|null=null,groundCrouch=false;
  let campWork:{id:string;work:CampGatherWork;t:number;sample:ReturnType<typeof campGatherPose>}|null=null;
  let logGroundReach:number|undefined;
  let logWalk:{from:Point;to:Point;points:{point:Point;distance:number}[];length:number;last:Point}|null=null;
  function logPosition(from:Point,to:Point,fraction:number,access:ReturnType<typeof travelAccess>){
    if(!logWalk||logWalk.from.x!==from.x||logWalk.from.z!==from.z||logWalk.to.x!==to.x||logWalk.to.z!==to.z){
      const direct=move(from,to.x-from.x,to.z-from.z,blockers,access);
      const path=Math.hypot(direct.x-to.x,direct.z-to.z)<.02?[to]:findPath(from,to,blockers,access);
      let length=0,prior=from;
      const points=(path.length?path:[direct]).map(point=>{
        length+=Math.hypot(point.x-prior.x,point.z-prior.z);prior=point;
        return {point,distance:length};
      });
      logWalk={from:{x:from.x,z:from.z},to,points,length,last:from};
    }
    const travelled=logWalk.length*fraction;
    let previous={point:logWalk.from,distance:0};
    for(const step of logWalk.points){
      if(step.distance>=travelled){
        const portion=step.distance>previous.distance?(travelled-previous.distance)/(step.distance-previous.distance):0;
        return {x:THREE.MathUtils.lerp(previous.point.x,step.point.x,portion),z:THREE.MathUtils.lerp(previous.point.z,step.point.z,portion)};
      }
      previous=step;
    }
    return previous.point;
  }
  const blade=axeHeadSamples(tool),byId=new Map(trees.map(t=>[t.id,t]));
  // Only the axe contact inspector needs the sample solids. The live wardrobe
  // uses the same pose driver, without a sample trunk or chopping block.
  function inspectionSolids(){
    const inspectionProps=new THREE.Group();inspectionProps.name='character-inspection-solids';inspectionProps.visible=false;player.add(inspectionProps);
    const trunk=new THREE.Mesh(r.geometry('character-inspect-trunk',()=>new THREE.CylinderGeometry(.17,.17,.78,12)),r.material('#92745a',.9));
    trunk.position.set(0,.39,.87);trunk.castShadow=true;inspectionProps.add(trunk);
    const stump=new THREE.Mesh(r.geometry('character-inspect-support',()=>new THREE.CylinderGeometry(.29,.29,.35,12)),r.material('#b38c5d',.85));
    stump.position.set(0,.175,.85);stump.castShadow=true;inspectionProps.add(stump);
    const block=new THREE.Mesh(r.geometry('character-inspect-block',()=>new THREE.CylinderGeometry(.14,.16,.37,10)),r.material('#c8a774',.9));
    block.position.set(0,.54,.85);block.castShadow=true;inspectionProps.add(block);
    return {group:inspectionProps,trunk,stump,block};
  }
  let solids:ReturnType<typeof inspectionSolids>|undefined;
  function setMode(next:Mode,stopTime?:number){
    if(mode===next&&(!strideSample.reset||rangerStoppedAt===null))return;
    const action=actions[next];
    if(rangerFooting&&stopTime!==undefined&&next==='idle'&&(mode==='walk'||mode==='run')){
      const previous=actions[mode];
      previous.paused=true;
      action.reset().play().crossFadeFrom(previous,rangerStopSeconds,false).paused=true;
      rangerStoppedAt=stopTime;
    }else{
      mixer.stopAllAction();action.reset().play();rangerStoppedAt=null;
    }
    mode=next;
  }
  function sampleBasePose(ambientTime:number){
    mixer.update(rangerStoppedAt===null?0:strideSample.seconds);
    if(rangerStoppedAt!==null&&ambientTime>=rangerStoppedAt+rangerStopSeconds)rangerStoppedAt=null;
  }
  let cutHeight:number|null=null,workSeconds:number|undefined,focus:CharacterFocus|undefined;
  const chest=body.getObjectByName('chest')!,chestOrigin=chest.position.clone(),chestRest=chest.quaternion.clone();
  let chestAdjusted=false;
  function restoreChest(){
    if(!chestAdjusted)return;
    chest.position.copy(chestOrigin);chest.quaternion.copy(chestRest);chestAdjusted=false;
  }
  function sample(fraction:number){
    restoreChest();
    actions[mode].time=sourceClips[mode].duration*fraction;mixer.update(0);
    const handleScale=cutHeight!==null&&mode==='horizontal'?.63:undefined;
    grip=syncTwoHandedAxe(player,body,tool,handleScale);
    if(cutHeight!==null){
      chestAdjusted=true;chestOrigin.copy(chest.position);chestRest.copy(chest.quaternion);
      const correction=new THREE.Vector3();
      if(mode==='horizontal'){
        // Tilt the authored shoulder swing around the exported bit. A low cut on
        // a cross slope keeps the butt in reach instead of dropping both wrists
        // to stump height. The shortened grip clears the back of the trunk.
        const edge=blade.head.localToWorld(new THREE.Vector3(.43,.7,0));
        correction.set(0,0,-.11).applyQuaternion(player.quaternion);
        correction.y=cutHeight-edge.y-.033;
        const pitch=THREE.MathUtils.clamp((.82-(cutHeight-player.position.y))*.93,-.3,.57);
        const axis=edge.clone().sub(tool.getWorldPosition(new THREE.Vector3()));
        const tilt=new THREE.Quaternion().setFromAxisAngle(axis.set(axis.z,0,-axis.x).normalize(),pitch);
        const hinge=chest.getWorldPosition(new THREE.Vector3()).sub(edge);
        correction.add(hinge.clone().applyQuaternion(tilt).sub(hinge));
        const rotation=chest.getWorldQuaternion(new THREE.Quaternion()).premultiply(tilt);
        chest.quaternion.copy(chest.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(rotation));
      }else{
        correction.y=cutHeight-player.position.y-.47;
      }
      const origin=chest.getWorldPosition(new THREE.Vector3()).add(correction);
      chest.position.copy(chest.parent!.worldToLocal(origin));
      grip=syncTwoHandedAxe(player,body,tool,handleScale);
    }
  }
  function cut(kind:'horizontal'|'vertical',target:AxeTarget,phase:number,key:string,reducedMotion:boolean,centre?:Point){
    setMode(kind);tool.visible=true;
    const start=kind==='horizontal'?CHARACTER.horizontalWindup:CHARACTER.verticalWindup;
    if(cutKey!==key||!stop){
      const before=performance.now();
      stop=findAxeStop(sample,blade,target,start,CHARACTER.strokeEnd);
      if(stop.found&&centre&&cutHeight!==null)stop.point=nearestAxeContact(blade,new THREE.Vector3(centre.x,cutHeight,centre.z));
      planMs=performance.now()-before;cutKey=key;
    }
    const desired=stoppedStrokeFraction(reducedMotion?CHARACTER.strikePhase:phase,start,stop.fraction);
    sample(desired);let actual=contactClearance(blade,target);
    // Small trunk recoil can change the solid after the original plan: tighten the whole pose.
    if(actual.clearance< -1e-7){
      const tightened=findAxeStop(sample,blade,target,start,desired);
      if(tightened.found){
        stop=tightened;sample(tightened.fraction);actual=contactClearance(blade,target);
        if(centre&&cutHeight!==null)stop.point=nearestAxeContact(blade,new THREE.Vector3(centre.x,cutHeight,centre.z));
      }
    }
    lastContact=actual.clearance;
  }
  function sampleLocomotion(pose:CabinPlayer,ambientTime:number){
    const distance=lastMoveSample?Math.hypot(pose.x-lastMoveSample.x,pose.z-lastMoveSample.z):0;
    const sampleSeconds=lastMoveSample?Math.max(0,ambientTime-lastMoveSample.time):0;
    const walkSpeed=localPlayer?.walkSpeed??MOVEMENT.speed;
    const runSpeed=localPlayer?.runSpeed??walkSpeed*MOVEMENT.runMultiplier;
    const moveSpeed=sampleSeconds>0&&pose.moving?Math.min(runSpeed,distance/sampleSeconds):0;
    strideSample={mode:'idle',distance:Math.min(distance,runSpeed*(sampleSeconds+MOVEMENT.fixedStep)),seconds:sampleSeconds,reset:lastMoveSample===null};
    lastMoveSample={x:pose.x,z:pose.z,time:ambientTime};
    locomotionSpeed=pose.moving?THREE.MathUtils.lerp(locomotionSpeed,moveSpeed,Math.min(1,sampleSeconds*14)):0;
    const running=locomotionSpeed>walkSpeed*1.12;
    movementTime+=distance*(running?1.15/(MOVEMENT.speed*MOVEMENT.runMultiplier):1.6/MOVEMENT.speed);
    return running;
  }
  function updatePlayerBase(state:GameState,pose:CabinPlayer,height:number,reducedMotion:boolean){
    saw.restore();gatheringLine.reset();
    playerLiveliness.beforeAnimation();
    rangerFooting?.restore();
    localWalkTime=null;climbLift=null;groundCrouch=false;workStep=undefined;campWork=null;
    campGather.restore();campLog.restore();logGroundReach=undefined;
    for(const [bone,base] of readingPoseBase){bone.position.copy(base.p);bone.quaternion.copy(base.q);}readingPoseBase.clear();
    player.position.set(pose.x,height,pose.z);player.rotation.y=pose.facing;
    body.position.y=bodyY;
    updateWardrobe(state,reducedMotion,pose.moving);
    playerHandsBusy=state.inventory.stacks.some(stack=>stack.quantity>0&&isCarried(stack));
    playerTalking=state.npcs?.['ridge-neighbour']?.visit.active?.phase==='talking';
    handInventory=state.inventory;
    logHandsBlocked=!!state.forestry.active||state.gathering.action?.phase==='performing'||state.workshop.job?.phase==='working'||state.ritual?.phase==='performing';
    impact=null;body.visible=true;cutHeight=null;workSeconds=undefined;focus=undefined;restoreChest();procedural.root.visible=false;
  }
  function update(state:GameState,reducedMotion=false,ambientTime=state.time,logGround:CampLogGroundPose|null=null){
    if(disposed)return;
    if(!logGround?.stand)logWalk=null;
    const job=state.forestry.active;
    if(!job||inspection)felling=null;
    else if(felling?.id!==job.id){
      const path=workPath(byId.get(job.treeId)!,state.forestry.slots[job.treeId],state.player,blockers,travelAccess(state),job.side);
      felling={id:job.id,path,walked:0};
    }
    const running=sampleLocomotion(state.player,ambientTime);
    const access=travelAccess(state);
    strideSample.groundAt=(x,z)=>travelHeightAt(x,z,access);
    updatePlayerBase(state,state.player,travelHeightAt(state.player.x,state.player.z,travelAccess(state)),reducedMotion);
    if(!logHandsBlocked&&!reading&&!inspection){
      campLog.guide(state.inventory,state.player,strideSample.groundAt,access);
      player.rotation.y=campLog.heading(state.player.facing);
    }
    const visit=caravanPose(state.time);
    if(!visit&&visitor.visible)merchant.reset();
    visitor.visible=!!visit;
    if(visit){
      const {px,pz}=visit;
      visitor.position.set(px,heightAt(px,pz),pz);
      const dx=state.player.x-px,dz=state.player.z-pz,distance=Math.hypot(dx,dz);
      const near=visit.parked&&distance<CAMP_VISITOR.waveRange;
      const attending=near&&(distance<5||state.selected===CAMP_VISITOR.id);
      const face=attending&&distance>.05?Math.atan2(dx,dz):.96;
      merchant.update({seconds:ambientTime,reduced:reducedMotion,distance:visit.walked,walk:visit.weight,
        facing:visit.parked?face:visit.facing,ground:heightAt,
        wave:near?ambientTime%CAMP_VISITOR.waveInterval:-1,
        lookUp:attending?Math.min(.24,Math.atan2(.84,distance)*.7):0,
        handsFree:visit.parked&&state.selected!==CAMP_VISITOR.id});
    }
    if(solids)solids.group.visible=false;
    if(inspection==='wardrobe'||inspection==='fitting'){
      cutKey='';stop=null;grip=null;lastContact=Infinity;tool.visible=false;
      setMode('idle');actions.idle.time=0;mixer.update(0);
    }else if(!import.meta.env?.PROD&&inspection){
      // The contact tests also call this inspector directly under Node, outside Vite.
      const {group,trunk,stump,block}=solids??=inspectionSolids();
      group.visible=true;
      trunk.visible=inspection==='horizontal';stump.visible=block.visible=inspection==='vertical';player.updateMatrixWorld(true);
      let target:AxeTarget;
      if(inspection==='horizontal')target=geometryContactTarget(trunk.geometry,trunk.matrixWorld);
      else{
        const top=stump.localToWorld(new THREE.Vector3(0,.175,0));
        target={kind:'support',x:top.x,z:top.z,y:top.y,radius:.29*CHARACTER.worldScale};
      }
      cut(inspection,target,CHARACTER.strikePhase,'inspection-'+inspection,reducedMotion);
    }else if(job&&felling?.path){
      const prompt=forestryPrompt(state);
      const elapsed=prompt?FORESTRY_TIMING[prompt].start:state.time-job.startedAt;
      const work=workPose(felling.path,elapsed,state.player.facing);
      const stance=prompt?'wait':work.stance;
      player.position.set(work.x,travelHeightAt(work.x,work.z,access),work.z);
      player.rotation.y=work.facing;
      if(stance==='notch'||stance==='limb'||stance==='saw'||stance==='buck')
        workSeconds=work.progress*FORESTRY_TIMING[stance].seconds;
      if(stance==='survey'){
        const tree=byId.get(job.treeId)!;
        focus={height:heightAt(tree.x,tree.z)+fellingReach(tree)*.85,distance:Math.hypot(tree.x-work.x,tree.z-work.z),
          weight:surveyLift(work.progress),lean:true};
      }else if(prompt||work.lookDown||stance==='notch'||stance==='saw'){
        // The last step and the wait share one target. Release the gaze as
        // the arms take over, including when resuming a paused cut from disk.
        const weight=prompt?1:work.lookDown??1-ramp(workSeconds??0,0,.16);
        if(weight>0)focus={height:work.blade.y,distance:Math.hypot(work.blade.x-work.x,work.blade.z-work.z),weight};
      }
      if(stance==='notch'||stance==='limb'){
        if(stance==='notch'){
          const tree=byId.get(job.treeId)!;
          cutHeight=work.blade.y;
          cut('horizontal',models.trunkContact(tree,selections.get(tree.id)!),work.phase,job.id,reducedMotion,tree);
        }else{
          const parts=selections.get(job.treeId)?.userData.actionTree;
          cutHeight=Math.max(parts?.limbY??work.blade.y,player.position.y+.15);
          cut('vertical',{...work.blade,y:cutHeight},work.phase,job.id+'-limb',reducedMotion);
        }
        if(stop?.found&&stop.point)impact={treeId:job.treeId,point:stop.point.clone()};
      }else{
        cutKey='';stop=null;lastContact=Infinity;grip=null;tool.visible=false;
        strideSample.distance=Math.abs(work.walked-felling.walked);
        // Begin braking on the last step, while the approach clock is still
        // running. A cue can pause indefinitely, even on a skipped frame.
        // J01 takes about .35 s to plant both feet. KayKit crossfades in .18 s.
        const stopAt=localPlayer ? .81 : .90;
        const planting=work.lookDown!==undefined&&work.progress>=stopAt;
        if(planting)strideSample.plant=ramp(work.progress,stopAt,.98);
        if(prompt)strideSample.reset=true;
        if(work.moving&&!planting&&!reducedMotion){
          // Keep watching the tree while backing out along the diagonal.
          strideSample.backward=stance==='retreat';
          movementTime+=(strideSample.backward?-1:1)*strideSample.distance*1.6/MOVEMENT.speed;
          setMode('walk');actions.walk.time=THREE.MathUtils.euclideanModulo(movementTime,sourceClips.walk.duration);
          localWalkTime=actions.walk.time;
        }else{
          setMode('idle',planting&&!reducedMotion?ambientTime:undefined);actions.idle.time=.01;
        }
        sampleBasePose(ambientTime);
        if(stance==='saw'||stance==='buck'){
          const point=saw.place(work,state.forestry.slots[job.treeId].fallDirection,reducedMotion);
          impact={treeId:job.treeId,point:point.clone()};
        }else if(stance==='gather'){
          const phase=reducedMotion?.5:work.phase;
          if(phase>.18&&phase<.91)gatheringLine.take(selections.get(job.treeId)?.userData.actionTree?.branchPile);
          procedural.update('pickup',phase*2.55);
          procedural.root.position.set(0,0,0);procedural.root.rotation.set(0,0,0);
          body.visible=false;procedural.root.visible=true;groundCrouch=true;
        }
      }
      felling.walked=work.walked;
    }else{
      cutKey='';stop=null;lastContact=Infinity;grip=null;tool.visible=false;
      const gather=state.gathering.action;
      const secondsFromDawn=state.dayCycle.wokeAt===null?Infinity:state.time-state.dayCycle.wokeAt;
      // The saved wake position is already beyond the canvas and its raised
      // groundsheet. Any visible step must stay on that exterior path.
      const wakeDuration=.92;
      const waking=!reading&&!reducedMotion&&secondsFromDawn>=0&&secondsFromDawn<wakeDuration&&
        !state.workshop.job&&!gather&&Math.hypot(state.player.x-TENT.x,state.player.z-TENT.z)<9;
      const {outward}=TENT_PORTAL;
      const approach=waking?move(state.player,-.68*outward.x,-.68*outward.z,blockers,access):null;
      const wakeDistance=approach?Math.hypot(approach.x-state.player.x,approach.z-state.player.z):0;
      const emerging=wakeDistance>.025;
      const next:Mode=gather?.phase==='performing'?'gather':(state.player.moving||emerging)&&!reducedMotion?(running?'run':'walk'):'idle';
      setMode(next,reducedMotion||strideSample.reset?undefined:ambientTime);
      const clip=sourceClips[mode];
      const animationTime=mode==='walk'||mode==='run'?emerging?ambientTime*1.6:movementTime:ambientTime;
      if(mode==='walk')localWalkTime=animationTime;
      actions[mode].time=mode==='gather'?Math.min(.999,gather!.progress)*clip.duration:reducedMotion||mode==='idle'?.01:animationTime%clip.duration;
      sampleBasePose(ambientTime);
      if(approach&&emerging){
        const t=ramp(secondsFromDawn,0,wakeDuration);
        const wx=THREE.MathUtils.lerp(approach.x,state.player.x,t),wz=THREE.MathUtils.lerp(approach.z,state.player.z,t);
        player.position.set(wx,travelHeightAt(wx,wz,access),wz);
        const previous=ramp(secondsFromDawn-strideSample.seconds,0,wakeDuration);
        strideSample.distance+=(t-previous)*wakeDistance;
      }
      // A local, render-only sitting pose; the world player remains at the camp interaction point.
      if(reading||seatPhase>0){
        const goal=reading?1:0;
        seatPhase=reducedMotion||strideSample.reset?goal:THREE.MathUtils.clamp(
          seatPhase+(reading?1:-1)*strideSample.seconds/(reading?1.12:.88),0,1);
        seatWeight=ramp(seatPhase,.17,1);
        const slide=ramp(seatPhase,.02,.91);
        for(const bone of seatBones.values())readingPoseBase.set(bone,{p:bone.position.clone(),q:bone.quaternion.clone()});
        const seat=readingSeat??diningReadingSpot().seat;
        const surfaceY=seat.surfaceY??heightAt(seat.x,seat.z)+(seat.height??0);
        const dx=seat.x-state.player.x,dz=seat.z-state.player.z;
        seatStep={phase:seatPhase,slide,dx,dz,rising:!reading};
        const px=state.player.x+dx*slide,pz=state.player.z+dz*slide;
        const floor=travelHeightAt(px,pz,access),seatFloor=travelHeightAt(seat.x,seat.z,access);
        player.position.set(px,floor+(surfaceY+SEATED_SKIN_CLEARANCE-seatFloor)*seatWeight,pz);
        const yaw=seat.facing-state.player.facing;
        player.rotation.y=state.player.facing+Math.atan2(Math.sin(yaw),Math.cos(yaw))*slide;
        body.position.y=bodyY-.19*seatWeight;
        const turn=(id:string,axis:'x'|'y'|'z',angle:number)=>{const bone=seatBones.get(id);if(bone)bone.rotation[axis]+=angle;};
        const hips=seatBones.get('hips');if(hips)hips.position.y-=.12*seatWeight;
        for(const side of ['l','r']){
          turn('upperarm'+side,'x',-.42);turn('lowerarm'+side,'x',-.39);
        }
        applySeatedLegPose(player,seatBones);
        turn('head','x',.10);
        turn('chest','x',.19*Math.sin(Math.PI*seatWeight));
        if(seatWeight<1)for(const [bone,base] of readingPoseBase)bone.quaternion.slerp(base.q,1-seatWeight);
        if(seatPhase===0){readingSeat=null;seatStep=undefined;}
      }
      if(state.workshop.job?.phase==='working'){
        const job=state.workshop.job,elapsed=state.time-job.startedAt!;
        if(job.kind==='offering')procedural.update('offer',4.8*elapsed/job.durationSeconds);
        else{
          const target=job.kind==='upgrade'?findUpgradeProfile(job.targetId??''):null;
          let surface:THREE.Vector3|undefined;
          if(job.kind==='craft'||target?.id===WORKBENCH.id||target?.hostId===WORKBENCH.id){
            const edge=Math.min(.65,job.durationSeconds*.28);
            const approach=ramp(elapsed,0,edge)*(1-ramp(elapsed,job.durationSeconds-edge,job.durationSeconds));
            workStep={bench:true,phase:approach,slide:approach,dx:WORKBENCH.x-state.player.x,dz:WORKBENCH.z+1.16-state.player.z};
            const px=THREE.MathUtils.lerp(state.player.x,WORKBENCH.x,approach);
            const pz=THREE.MathUtils.lerp(state.player.z,WORKBENCH.z+1.16,approach);
            player.position.set(px,travelHeightAt(px,pz,access),pz);
            surface=player.worldToLocal(new THREE.Vector3(WORKBENCH.x,heightAt(WORKBENCH.x,WORKBENCH.z)+1.19,WORKBENCH.z+.51));
          }
          procedural.update(job.kind,elapsed,{duration:job.durationSeconds,surface});
        }
        procedural.root.position.set(0,0,0);procedural.root.rotation.set(0,0,0);
        body.visible=false;procedural.root.visible=true;
      }else if(state.ritual?.phase==='performing'){
        procedural.update('pray',state.time-state.ritual.startedAt!);procedural.root.position.set(0,0,0);procedural.root.rotation.set(0,0,0);body.visible=false;procedural.root.visible=true;
      }
      if(gather?.phase==='performing'){
        const action=gather.motionTag==='gather.climb'?'climb':gather.motionTag==='gather.pluck'?'gather':'pickup';
        const t=gather.progress*gather.durationSeconds;
        const work=gatherWork(gather.sourceId,gather.targetAnchor);
        if(work){
          const sample=campGatherPose(work,gather,state.player,blockers,access,strideSample.groundAt!);
          campWork={id:gather.sourceId,work,t,sample};
          player.position.set(sample.x,sample.y-sample.lift,sample.z);player.rotation.y=sample.facing;
          procedural.update(work.tree?'climb':'pickup',work.tree?t:localPlayer?0:t,{radius:work.tree?treeTrunkRadius(work.tree):.3});
          if(work.tree)climbLift=sample.lift;
          else{
            groundCrouch=true;
            if(localPlayer&&sample.groundReach)applyPickupTorso(gatheringTorso,sample.groundReach);
          }
          procedural.root.position.set(0,sample.lift/CHARACTER.worldScale,0);
        }else{
          const approach=ramp(t,0,.65)*(1-ramp(t,gather.durationSeconds-.65,gather.durationSeconds));
          const x=gather.targetAnchor.x-Math.sin(player.rotation.y)*1.05,z=gather.targetAnchor.z-Math.cos(player.rotation.y)*1.05;
          const px=THREE.MathUtils.lerp(state.player.x,x,approach),pz=THREE.MathUtils.lerp(state.player.z,z,approach);
          if(canStand({x:px,z:pz},blockers,undefined,access))player.position.set(px,travelHeightAt(px,pz,access),pz);
          procedural.update(action,t,{radius:.3});groundCrouch=true;
          procedural.root.position.set(0,0,0);
        }
        procedural.root.rotation.set(0,0,0);
        body.visible=false;procedural.root.visible=true;
      }
    }
    if(logGround&&!job&&!state.player.moving&&!procedural.root.visible&&!tool.visible&&!reading){
      const point=logGround.point,heading=Math.atan2(point.x-state.player.x,point.z-state.player.z);
      const stop=logGround.stand??{x:point.x-Math.sin(heading)*.66,z:point.z-Math.cos(heading)*.66};
      const standing=logGround.stand?logPosition(state.player,stop,logGround.blend,access):
        move(state.player,(stop.x-state.player.x)*logGround.blend,(stop.z-state.player.z)*logGround.blend,blockers,access);
      player.position.set(standing.x,travelHeightAt(standing.x,standing.z,access),standing.z);
      // Turn toward the fixed working side. The approach path can cross
      // the axis of the log and would otherwise flip the turn by half a circle.
      const workAngle=logGround.stand?Math.atan2(point.x-stop.x,point.z-stop.z):heading;
      player.rotation.y+=Math.atan2(Math.sin(workAngle-player.rotation.y),Math.cos(workAngle-player.rotation.y))*logGround.blend;
      if(logWalk&&logGround.crouch<.01){
        const distance=Math.hypot(standing.x-logWalk.last.x,standing.z-logWalk.last.z);
        if(distance>.002){
          strideSample.distance=distance;movementTime+=distance*1.6/MOVEMENT.speed;
          setMode('walk');actions.walk.time=movementTime%sourceClips.walk.duration;sampleBasePose(ambientTime);
          localWalkTime=movementTime;
        }
      }else{
        procedural.update('pickup',0);applyPickupTorso(gatheringTorso,logGround.crouch);
        procedural.root.position.set(0,0,0);procedural.root.rotation.set(0,0,0);
        body.visible=false;procedural.root.visible=true;groundCrouch=true;logGroundReach=logGround.crouch;
      }
      if(logWalk)logWalk.last=standing;
    }
    setPackStowed(!inspection&&!procedural.root.visible&&!tool.visible&&(reading||seatPhase>0));
  }
  function presentAt(ambientTime:number,reducedMotion:boolean,holding:boolean){
    const action=procedural.root.visible;
    const seated=seatPhase>0&&!action&&!tool.visible;
    const sweeping=holding&&!reading&&!seated;
    const special=action||seated||sweeping||tool.visible||saw.visible();
    const idle=!special&&mode==='idle';
    if(!localPlayer){
      if(!special&&inspection!=='wardrobe'&&inspection!=='fitting'&&strideSample.groundAt&&(mode==='idle'||mode==='walk'||mode==='run')){
        const lift=rangerStoppedAt===null?0:1-ramp(ambientTime,rangerStoppedAt,rangerStoppedAt+rangerStopSeconds);
        rangerFooting?.place(strideSample.groundAt,mode==='idle'?lift:1);
      }
      playerLiveliness.update(ambientTime,reducedMotion,idle,!playerHandsBusy&&!playerTalking,focus);
      saw.present(strideSample.groundAt);gatheringLine.present();
      if(campWork)campGather.present(campWork.id,campWork.work,campWork.t,campWork.sample);
      return;
    }
    const stride:StrideSample|undefined=!special&&(mode==='idle'||mode==='walk'||mode==='run')?{...strideSample,mode}:undefined;
    if(stride&&(inspection==='wardrobe'||inspection==='fitting')){stride.seconds=0;stride.reset=true;stride.groundAt=undefined;}
    const footing:ActionFooting|undefined=special&&strideSample.groundAt?{
      kind:seated?'seated':climbLift!==null?'climb':tool.visible||saw.visible()?'cut':sweeping?'sweep':groundCrouch?'crouch':'ground',
      groundAt:strideSample.groundAt,lift:climbLift??0,step:workStep,
      workSeconds,toolGrip:tool.visible&&!inspection?'both':gatheringLine.holding()?'r':saw.gripHand(),
      seat:seated&&seatStep?{...seatStep,meal:holding,trail:trailPose}:undefined,
      groundReach:campWork?.sample.groundReach??logGroundReach,inspection:inspection!==null,
      trunk:campWork?.work.tree?{x:campWork.work.tree.x,z:campWork.work.tree.z,radius:treeTrunkRadius(campWork.work.tree)}:undefined,
    }:undefined;
    let freeHands:FreeHands|undefined;
    if(campWork){
      const {pose,held}=campWork.sample;
      const left=pose.hands.l?.weight??pose.groundReach??0;
      const right=held?1:pose.hands.r?.weight??0;
      freeHands={l:1-THREE.MathUtils.clamp(left,0,1),r:1-THREE.MathUtils.clamp(right,0,1)};
    }else if(handInventory&&!holding&&!reading&&!logHandsBlocked&&inspection===null){
      const weight=campLog.handWeight(handInventory);
      if(weight>0||campLog.action())freeHands={l:1-weight,r:1-weight};
    }
    localPlayer.present(action?procedural.body:body,special?null:localWalkTime,idle,
      ambientTime,reducedMotion,seated,special&&!saw.visible(),!playerHandsBusy&&!playerTalking,stride,footing,seatWeight,freeHands,focus);
    // During the first few frames the palms are still reaching for the shaft.
    if(tool.visible&&workSeconds!==undefined&&workSeconds<.16&&(localPlayer.gripGap()??0)>.02)tool.visible=false;
    saw.present(strideSample.groundAt);gatheringLine.present();
    if(campWork)campGather.present(campWork.id,campWork.work,campWork.t,campWork.sample);
    body.visible=false;procedural.root.visible=false;
  }
  function present(ambientTime:number,reducedMotion:boolean,holding:boolean){
    if(reviewSeconds!==null){
      // A paused inspection samples the same adapter from its idle origin;
      // this does not advance either the game clock or the scene clock.
      presentAt(0,reducedMotion,holding);
      presentAt(reviewSeconds,reducedMotion,holding);
    }else presentAt(ambientTime,reducedMotion,holding);
  }
  return {
    player,visitor,update,present,campLog,apparel,logGroundActive:()=>logGroundReach!==undefined,
    walkSpeed:localPlayer?.walkSpeed??MOVEMENT.speed,runSpeed:localPlayer?.runSpeed??MOVEMENT.speed*MOVEMENT.runMultiplier,
    sampleIdle(seconds:number){
      if(disposed||inspection!=='wardrobe'||!Number.isFinite(seconds)||seconds<0||seconds>60)
        throw Error('Character sample requires wardrobe inspection and 0..60 seconds');
      reviewSeconds=seconds;
    },
    resetLocomotion(){
      campLog.reset();lastMoveSample=null;movementTime=locomotionSpeed=0;
      saw.restore();gatheringLine.reset();felling=null;seatPhase=seatWeight=0;seatStep=undefined;trailPose=undefined;setPackStowed(false);
      if(rangerStoppedAt!==null){mixer.stopAllAction();actions[mode].reset().play();rangerStoppedAt=null;}
      localPlayer?.resetMotion();
    },
    updateInCabin(state:GameState,pose:CabinPlayer,height:number,reducedMotion:boolean,ambientTime:number){
      const running=sampleLocomotion(pose,ambientTime);
      strideSample.groundAt=()=>height;
      updatePlayerBase(state,pose,height,reducedMotion);
      logHandsBlocked=true; // Outdoor log presenter is not active inside rooms.
      setPackStowed(false);
      if(solids)solids.group.visible=false;
      tool.visible=false;
      setMode(pose.moving&&!reducedMotion?(running?'run':'walk'):'idle',reducedMotion||strideSample.reset?undefined:ambientTime);
      const time=mode==='idle'?ambientTime:movementTime;
      actions[mode].time=reducedMotion||mode==='idle'?.01:time%sourceClips[mode].duration;
      sampleBasePose(ambientTime);
      if(mode==='walk')localWalkTime=time;
      present(ambientTime,reducedMotion,false);
    },
    seatAmount:()=>seatWeight,seated:()=>seatPhase>0,
    setTrailPose(pose:typeof trailPose){trailPose=pose;},
    setReading(value:boolean,seat?:SeatContact){reading=value;if(value)readingSeat=seat??diningReadingSpot().seat;},
    setInspection(value:CharacterInspection){inspection=value;reviewSeconds=null;cutKey='';stop=null;},
    setWardrobe(value:Partial<WardrobeLook>){previewLook=resolveWardrobe(value,previewLook);lastLookKey='';},
    getInspection:()=>inspection,
    getImpact:()=>impact,
    gatherClimbView(){
      if(!campWork?.work.tree)return null;
      const {tree}=campWork.work,{x,z,lift}=campWork.sample;
      return {facing:Math.atan2(tree.x-x,tree.z-z),lift};
    },
    // Read after life/broom/housing finish posing; alternate rigs never cast duplicate contacts.
    footContacts:()=>[
      ...(player.visible?(localFeet?localFeet.update():procedural.root.visible?actionFeet.update():body.visible?walkingFeet.update():[]):[]),
      ...(visitor.visible?merchant.feet.update():[]),
    ],
    stats:()=>({apparel:apparel?.stats()??[],model:localPlayer?'J01 林工':'KayKit R3',mode:saw.visible()?'saw':mode,forestryWork:saw.stats(),inspection,reviewSeconds,merchant:merchant.stats(),localPlayer:localPlayer?.stats()??null,gatherContact:campGather.stats(),logCarry:campLog.stats(),liveliness:{player:localPlayer?.stats().liveliness??playerLiveliness.stats(),visitor:merchant.life.stats()},footAnchors:{walking:walkingFeet.stats(),action:actionFeet.stats(),visitor:merchant.feet.stats(),local:localFeet?.stats()??null},wardrobe:{standard:standardClothes.stats(),action:actionClothes.stats()},stopFound:stop?.found??null,stopFraction:stop?.fraction??null,contactClearance:Number.isFinite(lastContact)?lastContact:null,grip,planMs,disposed}),
    dispose(){
      if(disposed)return;disposed=true;
      playerLiveliness.dispose();merchant.dispose();
      mixer.stopAllAction();mixer.uncacheRoot(body);
      standardClothes.dispose();actionClothes.dispose();
      clothing.dispose();actionClothing.dispose();
      procedural.dispose();
      apparel?.root.removeFromParent();
      localPlayer?.dispose();
      player.removeFromParent();visitor.removeFromParent();player.clear();visitor.clear();byId.clear();
      // Shared geometry, textures/materials and each cloned skeleton belong to Resources.
    },
  };
}
