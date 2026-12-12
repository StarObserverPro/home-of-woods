import * as THREE from 'three';
import {SHORT_VISITORS} from '../content/camp-visitors.ts';
import {NPC_VISIT} from '../content/npc-visit.ts';
import {RIDGE_NEIGHBOUR} from '../content/npcs/ridge-neighbour/profile.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {WORKBENCH} from '../content/workshop.ts';
import type {WardrobeLook} from '../content/wardrobe-preview.ts';
import type {Point} from '../content/world.ts';
import type {GameState} from '../domain/state.ts';
import {travelAccess} from '../world/regions.ts';
import {travelHeightAt} from '../world/traversal.ts';
import {createCharacterWardrobe} from './character-wardrobe.ts';
import {createGuestHands} from './neighbour-hands.ts';
import {createVisitorMotion} from './visitor-motion.ts';
import {characterMaterial} from './character-surfaces.ts';
import type {Models} from './models.ts';
import type {Resources} from './resources.ts';

type Mode='idle'|'walk'|'wave';
const LOOK:WardrobeLook={hair:'cropped',headwear:'cap',top:'canvas-vest',bottom:'patched-trousers',footwear:'boots',back:'pack'};

/** The app owns visits and movement. This adapter only samples that state and unscaled scene seconds. */
export function createNeighbourPresentation(resources:Resources,models:Models){
  const group=new THREE.Group();group.name=RIDGE_NEIGHBOUR.id;group.visible=false;
  group.scale.setScalar(SHORT_VISITORS.neighbour.scale);
  const body=models.clone(RIDGE_NEIGHBOUR.appearance.model);group.add(body);
  const motion=createVisitorMotion(group,body,models);
  const hands=createGuestHands(resources,group,body);
  const wardrobe=createCharacterWardrobe(resources,body,models);wardrobe.apply(LOOK);
  // The cropped hair used to break through the crown, and the visor hid
  // the eyes. Fit the accessories on this clone only, in its neutral pose.
  const cap=body.getObjectByName('wardrobe:headwear:cap:head')!;
  cap.traverse(object=>{
    if(object instanceof THREE.Mesh)object.material=characterMaterial(resources,'canvas',RIDGE_NEIGHBOUR.appearance.hatColour);
  });
  cap.position.y=.055;cap.rotation.z=-.045;
  cap.children[0].scale.set(1.1,1.14,1.13);
  cap.children[1].rotation.x=-.12;
  cap.children[1].position.z=.51;
  // Seat the overboots on the original sole plane, with the long axis
  // along the toes. The foot bone's Y axis is oblique even while idle.
  for(const side of ['l','r']){
    const mount=body.getObjectByName('wardrobe:footwear:boots:foot'+side)!;
    const shoe=mount.children[0],center=mount.getWorldPosition(new THREE.Vector3());
    center.y=.085*group.scale.y;center.z+=.058*group.scale.z;
    shoe.position.copy(mount.worldToLocal(center));
    shoe.quaternion.copy(mount.getWorldQuaternion(new THREE.Quaternion()).invert());
    shoe.scale.set(.94,.45,1.11);
  }
  let mode:Mode='idle',disposed=false,visitId:string|null=null;
  let previous:{position:Point;seconds:number}|null=null,walked=0,physicalSpeed=0;
  let waveStartedAt:number|null=null,waved=false,phase:string|null=null;
  function update(state:GameState,reducedMotion:boolean,seconds:number){
    if(disposed)return;
    hands.restore();
    const visit=state.npcs?.['ridge-neighbour']?.visit.active;
    group.visible=!!visit;phase=visit?.phase??null;
    if(!visit){if(visitId)motion.reset();mode='idle';visitId=null;previous=null;waveStartedAt=null;waved=false;physicalSpeed=0;return;}
    if(visitId!==visit.id){
      motion.reset();
      visitId=visit.id;previous=null;walked=0;waveStartedAt=null;waved=false;
    }
    const elapsed=previous?Math.max(0,seconds-previous.seconds):0;
    const distance=previous?Math.hypot(visit.position.x-previous.position.x,visit.position.z-previous.position.z):0;
    // Position deltas keep blocked routes from walking in place and never use calendar-speed multipliers.
    const moving=elapsed>0&&distance>.0001;
    physicalSpeed=moving?distance/elapsed:0;
    if(moving)walked+=distance;
    previous={position:{...visit.position},seconds};
    const access=travelAccess(state);
    const ground=(x:number,z:number)=>travelHeightAt(x,z,access);
    group.position.set(visit.position.x,ground(visit.position.x,visit.position.z),visit.position.z);

    const playerDistance=Math.hypot(state.player.x-visit.position.x,state.player.z-visit.position.z);
    if(!moving&&!waved&&visit.phase==='waiting'&&visit.attention!=='busy'&&playerDistance<NPC_VISIT.interactionReach*2){
      waveStartedAt=seconds;waved=true;
    }
    const waveTime=waveStartedAt===null?Infinity:Math.max(0,seconds-waveStartedAt);
    const waving=!moving&&visit.phase==='waiting'&&visit.attention!=='busy'&&waveTime<motion.waveDuration;
    let lookAt:Point|null=null;
    if(!moving){
      if(visit.phase==='talking'||(visit.phase==='waiting'&&(visit.attention==='engaged'||waving)))lookAt=state.player;
      else if(visit.phase==='activity'&&visit.activity?.started){
        if(visit.activity.abilityId==='observe-workbench')lookAt=WORKBENCH;
        if(['warm-fire','fan-fire','share-meal','wait-to-help'].includes(visit.activity.abilityId))lookAt=CAMP_PROPS.fire;
        if(visit.activity.id==='hearth:taste'&&playerDistance<NPC_VISIT.interactionReach)lookAt=state.player;
      }
    }
    const facing=lookAt?Math.atan2(lookAt.x-visit.position.x,lookAt.z-visit.position.z):visit.facing;
    mode=reducedMotion?'idle':moving?'walk':waving?'wave':'idle';
    motion.update({seconds,reduced:reducedMotion,distance:walked,walk:moving?1:0,facing,ground,
      wave:waving?waveTime:-1,lookUp:visit.activity?.id==='hearth:taste'?0:lookAt===state.player?Math.min(.25,Math.atan2(.86,playerDistance)*.7):0,
      handsFree:visit.phase!=='talking'&&visit.phase!=='activity'});
    hands.update(visit,reducedMotion);
    wardrobe.update(seconds,moving,reducedMotion);
  }
  return {
    group,update,footContacts:()=>group.visible?motion.feet.update():[],
    point:():Point|null=>!disposed&&group.visible?{x:group.position.x,z:group.position.z}:null,
    stats:()=>({npcId:RIDGE_NEIGHBOUR.id,name:RIDGE_NEIGHBOUR.name,model:RIDGE_NEIGHBOUR.appearance.model,visible:group.visible,visitId,phase,mode,held:hands.held(),physicalSpeed,motion:motion.stats(),liveliness:motion.life.stats(),wardrobe:wardrobe.stats(),disposed}),
    dispose(){
      if(disposed)return;disposed=true;
      hands.dispose();motion.dispose();wardrobe.dispose();
      group.removeFromParent();group.clear();group.visible=false;previous=null;
      // Models/Resources own the cloned skeleton and cached geometry/materials.
    },
  };
}
