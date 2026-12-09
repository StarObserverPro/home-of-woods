/** Formal player for isolated material and shadow diagnostics; no alternate player model. */
import * as THREE from 'three';
import type {GLTF, GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {CHARACTER, LOCAL_PLAYER} from '../../src/content/characters.ts';
import {DEFAULT_WARDROBE, wardrobeForMountedItems} from '../../src/content/wardrobe-preview.ts';
import {createStarterState} from '../../src/domain/state.ts';
import {createJ01Player} from '../../src/scene/j01-player.ts';
import {loadJ01Locomotion} from '../../src/scene/local-character-model.ts';
import {applyCharacterSurfaces} from '../../src/scene/character-surfaces.ts';
import type {Resources} from '../../src/scene/resources.ts';

export const REVIEW_PLAYER = {model:'J01 林工', asset:LOCAL_PLAYER.url, motion:LOCAL_PLAYER.locomotionUrl};

export function ownReviewModel(resources:Resources, root:THREE.Object3D) {
  root.traverse(object => {
    if (object instanceof THREE.SkinnedMesh) resources.own(object.skeleton);
    if (!(object instanceof THREE.Mesh)) return;
    resources.own(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      resources.own(material);
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) resources.own(value);
    }
    object.castShadow=object.receiveShadow=true;
  });
}

export async function loadReviewPlayer(resources:Resources, loader:GLTFLoader) {
  const model=await loader.loadAsync(LOCAL_PLAYER.url);
  ownReviewModel(resources,model.scene);
  await loadJ01Locomotion(loader,model);
  return model;
}

export function createReviewPlayer(resources:Resources, model:GLTF, surfaces=true) {
  if (!model.scene.userData.fitBind || !model.scene.userData.j01Gait)
    throw Error('The published J01 model and matching signed locomotion are required');
  const template=clone(model.scene);
  if (!(template instanceof THREE.Group)) throw Error('The formal J01 scene must be a glTF group');
  ownReviewModel(resources,template);
  const summary=surfaces ? applyCharacterSurfaces(resources,template,'j01') : null;
  const player=new THREE.Group();player.scale.setScalar(CHARACTER.worldScale);
  const models={templates:new Map([[LOCAL_PLAYER.model,template]]),animations:new Map([[LOCAL_PLAYER.model,model.animations]]),
    clone:() => {const copy=clone(template) as THREE.Group;ownReviewModel(resources,copy);return copy;}};
  const candidate=createJ01Player(resources,models,player,[]);
  if (!candidate?.stats().stride) throw Error('The formal J01 and matching native locomotion are required');
  const owner=candidate;
  const state=createStarterState([]),look=wardrobeForMountedItems({...DEFAULT_WARDROBE},state.inventory.instances??[]);
  owner.clothes(state.inventory,look,false);
  const body=owner.root.children[0],mixer=new THREE.AnimationMixer(body);
  const clips=model.scene.userData.j01Gait.clips;
  let sampledClip:string|null=null;
  function sample(seconds=0) {
    mixer.stopAllAction();sampledClip=null;owner.resetMotion();
    owner.present(player,null,true,seconds,false,false,false,true,
      {mode:'idle',distance:0,seconds:0,reset:true,groundAt:()=>player.position.y});
    player.updateMatrixWorld(true);
  }
  // The isolated contact diagnostic samples the fitted native clip directly,
  // as a reproducible gait phase; the live-game review checks its runtime IK.
  function sampleClip(mode:'stand'|'walk'|'run',seconds:number) {
    owner.resetMotion();mixer.stopAllAction();
    const name=clips[mode].name,clip=model.animations.find(candidate=>candidate.name===name);
    if (!clip) throw Error('Missing formal J01 '+mode+' clip');
    mixer.clipAction(clip).reset().play();mixer.setTime(seconds);sampledClip=name;
    player.updateMatrixWorld(true);
  }
  return {player,body,native:owner.root,summary,look,sample,sampleClip,
    clipDuration(mode:'stand'|'walk'|'run') {return model.animations.find(clip=>clip.name===clips[mode].name)!.duration;},
    stats:()=>({...REVIEW_PLAYER,fitBind:model.scene.userData.fitBind,sampledClip,localPlayer:owner.stats()}),
    dispose() {mixer.stopAllAction();mixer.uncacheRoot(body);owner.dispose();player.removeFromParent();}};
}
