import {KIT_MODEL,KIT_URL} from '../content/garments.ts';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {applyCharacterSurfaces} from './character-surfaces.ts';
import type {GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {CHARACTER,LOCAL_PLAYER} from '../content/characters.ts';
import {starterWardrobeItems} from '../content/wardrobe.ts';
import {DEFAULT_WARDROBE,wardrobeForMountedItems} from '../content/wardrobe-preview.ts';
import type {InventoryState} from '../domain/inventory.ts';
import type {Resources} from './resources.ts';
import {createFootContactAnchors} from './lighting/foot-contact-anchors.ts';
import {createJ01Player} from './j01-player.ts';
import type {FreeHands} from './j01-hands.ts';
import {createRangerFooting} from './ranger-footing.ts';
import {createWardrobeVisual} from './wardrobe-visual.ts';
import {createCharacterWardrobe} from './character-wardrobe.ts';
import type {EquipmentModels} from './character-equipment.ts';
import {loadLocalCharacter} from './local-character-model.ts';
import type {GroundHeight} from './character-soles.ts';
import {createExpeditionHandPose} from './expedition-work-pose.ts';
import type {ExpeditionWorkPose} from './expedition-work-pose.ts';
import {applyPickupTorso} from './actions/actor.js';

type ExpeditionActorFrame={
  x:number;y:number;z:number;facing:number;speed:number;
  gathering:number|null;carryingWood:boolean;groundAt:GroundHeight;
  work?:ExpeditionWorkPose|null;
};
export type ExpeditionAppearance=Pick<InventoryState,'instances'>&{reducedMotion?:boolean};

function ownModel(owner:Resources,asset:GLTF){
  asset.scene.traverse(object=>{
    if(object instanceof THREE.SkinnedMesh)owner.own(object.skeleton);
    if(!(object instanceof THREE.Mesh))return;
    owner.own(object.geometry);
    for(const material of Array.isArray(object.material)?object.material:[object.material]){
      owner.own(material);
      for(const value of Object.values(material))if(value instanceof THREE.Texture)owner.own(value);
    }
    object.castShadow=true;object.receiveShadow=true;
  });
  return asset;
}

/** Use the same published player and authored motion as the camp; KayKit remains the action driver. */
export async function createExpeditionActor(owner:Resources,appearance?:ExpeditionAppearance){
  const loader = new GLTFLoader();
  const get=(url:string)=>loader.loadAsync(url).then(asset=>ownModel(owner,asset));
  const local=loadLocalCharacter(loader,LOCAL_PLAYER.model).then(asset=>asset&&ownModel(owner,asset));
  const [player,motions,mushrooms,branches,j01,fieldPack,fieldScarf,kit]=await Promise.all([
    get('/assets/characters/player.glb'),get('/assets/characters/motions.glb'),
    get('/assets/gathering/mushrooms.glb'),get('/assets/gathering/branches.glb'),local,
    get('/assets/characters/field-pack.glb'),get('/assets/characters/field-scarf.glb'),get(KIT_URL),
  ]);
  if (owner.disposed) throw new Error('林地已关闭');
  return buildExpeditionActor(owner,{player,motions,mushrooms,branches,j01,fieldPack,fieldScarf,kit},appearance);
}

export function buildExpeditionActor(owner:Resources,assets:{player:GLTF;motions:GLTF;mushrooms:GLTF;branches:GLTF;j01:GLTF|null;fieldPack:GLTF;fieldScarf:GLTF;kit?:GLTF},
    appearance?:ExpeditionAppearance){
  applyCharacterSurfaces(owner,assets.player.scene,'kaykit');
  if(assets.j01)applyCharacterSurfaces(owner,assets.j01.scene,'j01');
  const root = new THREE.Group(); root.name = 'expedition-player';
  root.scale.setScalar(CHARACTER.worldScale);
  const body = assets.player.scene; root.add(body);
  const asset=assets.j01;
  const configured=asset?.scene.userData.j01Gait?createJ01Player(owner,{
    templates:new Map<string,THREE.Group>([[LOCAL_PLAYER.model,asset.scene],...(assets.kit?[[KIT_MODEL,assets.kit.scene] as const]:[])]),animations:new Map([[LOCAL_PLAYER.model,asset.animations]]),
    clone:()=>asset.scene,
  },root,[body]):null;
  const local=configured?.walkSpeed&&configured?.runSpeed?configured:null;
  if(configured&&!local)configured.dispose();
  if(asset&&!local)throw new Error('J01 character cannot initialize its fitted locomotion');
  const walkSpeed=local?.walkSpeed??3.8,runSpeed=local?.runSpeed??6.08;
  const reducedMotion=appearance?.reducedMotion??globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false;
  const footing=local?null:createRangerFooting(root,body);
  const footAnchors=createFootContactAnchors(local?.root??body,{idPrefix:'expedition-player',toePrefix:local?'ball':'toes'});
  const equipmentTemplates=new Map([['field-pack',assets.fieldPack.scene],['field-scarf',assets.fieldScarf.scene]]);
  const equipmentModels:EquipmentModels={clone(name){
    const template=equipmentTemplates.get(name);
    if(!template)throw new Error('Missing expedition equipment: '+name);
    // These are rigid props. Their GPU resources belong to this expedition's Resources.
    return template.clone(true);
  }};
  const wardrobe=createWardrobeVisual(owner,body,equipmentModels,local?.accessoryMounts);
  const travelWardrobe=createCharacterWardrobe(owner,body,equipmentModels,local?.travelPackMount);
  const inventory={instances:appearance?.instances??starterWardrobeItems()};
  const look=wardrobeForMountedItems(DEFAULT_WARDROBE,inventory.instances);
  travelWardrobe.apply(look);
  local?.clothes(inventory,look,false);wardrobe.update(inventory,look.back==='pack',look.top);
  const hands=createExpeditionHandPose(root,local?.root??body,!!local);
  const torso={hips:body.getObjectByName('hips') as THREE.Bone,chest:body.getObjectByName('chest') as THREE.Bone,
    head:body.getObjectByName('head') as THREE.Bone};
  const torsoPose=Object.values(torso).map(bone=>({bone,point:bone.position.clone(),rotation:bone.quaternion.clone()}));
  let pickupTorsoApplied=false;
  function restorePickupTorso(){
    if(!pickupTorsoApplied)return;
    for(const {bone,point,rotation} of torsoPose){bone.position.copy(point);bone.quaternion.copy(rotation);}
    pickupTorsoApplied=false;
  }
  const mixer = new THREE.AnimationMixer(body);
  const clips = new Map(assets.motions.animations.map(clip => [clip.name, clip]));
  const actions = new Map<string, THREE.AnimationAction>();
  for (const name of ['Idle_A', 'Walking_A', 'Running_A', 'PickUp']) {
    const clip = clips.get(name);
    if (!clip) throw new Error(`缺少角色动作：${name}`);
    actions.set(name, mixer.clipAction(clip));
  }
  let mode = '', facing = 0,seconds=0,first=true,motion=0,workName:string|null=null;
  const bundle = new THREE.Group(); bundle.name = 'carried-wood-bundle';
  for (let i = 0; i < 3; i++) {
    const log = new THREE.Mesh(owner.geometry('expedition-held-branch', () => new THREE.CylinderGeometry(.07, .09, 1.6, 7)), owner.material('#8b6748', .85));
    log.rotation.z = Math.PI / 2; log.position.set(0, 1.12 + i * .12, .53 + (i % 2) * .13); bundle.add(log);
  }
  bundle.scale.setScalar(1/CHARACTER.worldScale);bundle.visible=false;root.add(bundle);
  const bundlePose:ExpeditionWorkPose={name:'carry-bundle',hands:{
    l:{point:new THREE.Vector3(),weight:1},r:{point:new THREE.Vector3(),weight:1},
  }};
  body.visible=!local;
  return {
    root, feet:footAnchors.update, footStats:footAnchors.stats,
    walkSpeed,runSpeed,
    templates:{mushrooms:assets.mushrooms.scene,branches:assets.branches.scene},
    palm:hands.palm,
    stats:()=>({model:local?'J01 林工':'KayKit R3',mode,work:workName,palmGaps:hands.stats(),local:local?.stats()??null}),
    reset(){hands.restore();footing?.restore();restorePickupTorso();mixer.stopAllAction();local?.resetMotion();mode='';workName=null;first=true;seconds=motion=0;},
    update(view:ExpeditionActorFrame,dt:number){
      const distance=first?0:Math.hypot(view.x-root.position.x,view.z-root.position.z);
      const work=view.work??null;
      const pickup=work?work.groundReach===undefined?work.bend??null:0:view.gathering;
      const gathering=pickup!==null;
      hands.restore();
      workName=work?.name??null;
      root.position.set(view.x, view.y, view.z);
      root.rotation.y=view.facing;
      const delta = Math.atan2(Math.sin(view.facing - facing), Math.cos(view.facing - facing));
      facing+=delta*(first||reducedMotion||work?.facing!==undefined?1:1-Math.exp(-14*dt));
      body.rotation.y=facing-view.facing;bundle.rotation.y=facing-view.facing;
      const moving=view.speed>.03&&!reducedMotion;
      const running=view.speed>(local?walkSpeed*1.12:4.4);
      const next=gathering?'PickUp':moving?(running?'Running_A':'Walking_A'):'Idle_A';
      footing?.restore();restorePickupTorso();
      if (next !== mode) {
        const previous = actions.get(mode), action = actions.get(next)!;
        action.reset().play();
        if(previous&&!local&&!reducedMotion)action.crossFadeFrom(previous,.16,false);
        else previous?.stop();
        mode=next;
      }
      const action = actions.get(next)!;
      if(gathering)action.time=Math.min(.999,pickup)*action.getClip().duration;
      else if(!moving)action.time=.01;
      action.timeScale=next==='Walking_A'?Math.max(.35,view.speed/3.3):next==='Running_A'?view.speed/5.6:0;
      mixer.update(dt);
      if(work?.groundReach){
        for(const {bone,point,rotation} of torsoPose){point.copy(bone.position);rotation.copy(bone.quaternion);}
        applyPickupTorso(torso,work.groundReach);pickupTorsoApplied=true;
        // The fallback clip bases its grab on the palm sticking above a dropped piece.
        // Use the actual supported contact height for the last part of the squat.
        if(!local)torso.hips.position.y-=.027*work.groundReach;
      }
      seconds+=dt;
      if(local){
        const sample=gathering?undefined:{mode:moving?(running?'run':'walk'):'idle',distance,seconds:dt,reset:first,groundAt:view.groundAt} as const;
        const freeHands:FreeHands|undefined=work?{
          l:1-THREE.MathUtils.clamp(work.hands.l?.weight??work.groundReach??0,0,1),
          r:1-THREE.MathUtils.clamp(work.hands.r?.weight??0,0,1),
        }:view.carryingWood?{l:0,r:0}:undefined;
        local.present(body,null,!gathering&&!moving,seconds,reducedMotion,false,gathering&&!work,!view.carryingWood&&!work,sample,
          gathering?{kind:'crouch',groundAt:view.groundAt,lift:0,groundReach:work?.groundReach}:undefined,1,freeHands);
      }else{
        motion=moving||gathering?1:Math.max(0,motion-dt/.16);
        footing?.place(view.groundAt,motion);
      }
      bundle.visible=view.carryingWood&&!gathering&&!work;
      if(bundle.visible&&local){
        // Legacy bundle views do not have individual work-item grip markers.
        // Support the lower log with both palms in its smoothed turn frame.
        for(const side of ['l','r'] as const){
          const point=bundlePose.hands[side]!.point;
          bundle.localToWorld(point.set(side==='l'?.30:-.30,1.06,.49));
        }
        hands.apply(bundlePose);
      }else hands.apply(work);
      first=false;
    },
    dispose(){hands.restore();wardrobe.dispose();travelWardrobe.dispose();local?.dispose();mixer.stopAllAction();mixer.uncacheRoot(body);root.removeFromParent();},
  };
}
