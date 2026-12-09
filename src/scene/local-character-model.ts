import * as THREE from 'three';
import type {GLTF,GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {LOCAL_CHARACTER_PREFIX,LOCAL_PLAYER} from '../content/characters.ts';

/** Add the authored locomotion only to the fitted rig it was exported for. */
export async function loadJ01Locomotion(loader:GLTFLoader,model:GLTF){
  if(!model.scene.userData.fitBind)throw new Error('J01 character has no fitted rig signature');
  const motion=await loader.loadAsync(LOCAL_PLAYER.locomotionUrl);
  const {fitBind,j01Gait}=motion.scene.userData;
  if(fitBind!==model.scene.userData.fitBind)throw new Error('J01 character and locomotion rig signatures do not match');
  if(!j01Gait?.neutral||!j01Gait.support||!(j01Gait.walkSpeed>0&&j01Gait.runSpeed>0&&j01Gait.worldScale>0)){
    throw new Error('J01 locomotion is missing its fitted gait');
  }
  const clips=new Map(model.animations.map(clip=>[clip.name,clip]));
  for(const clip of motion.animations)clips.set(clip.name,clip);
  for(const mode of ['stand','walk','run']){
    const clip=clips.get(j01Gait.clips?.[mode]?.name);
    // The authored stand is a single pose; only advancing gait clips need a positive duration.
    if(!clip||(mode!=='stand'&&!(clip.duration>0)))throw new Error(`J01 locomotion is missing its ${mode} clip`);
  }
  model.animations=[...clips.values()];
  model.scene.userData.j01Gait=j01Gait;
}

/** Rejected parses have not reached the scene owner, including completions after cancellation. */
function disposeUnadmittedCharacter(model:GLTF){
  const resources=new Set<{dispose():void}>();
  model.scene.traverse(object=>{
    if(object instanceof THREE.SkinnedMesh)resources.add(object.skeleton);
    if(!(object instanceof THREE.Mesh))return;
    resources.add(object.geometry);
    for(const material of Array.isArray(object.material)?object.material:[object.material]){
      resources.add(material);
      for(const value of Object.values(material))if(value instanceof THREE.Texture)resources.add(value);
    }
  });
  resources.forEach(resource=>resource.dispose());
}

/** Camp and expedition share the published player. Local variants are an explicit development override. */
export async function loadLocalCharacter(loader:GLTFLoader,name:string,signal?:AbortSignal){
  signal?.throwIfAborted();
  async function prepare(model:GLTF){
    try{
      signal?.throwIfAborted();
      if(name===LOCAL_PLAYER.model)await loadJ01Locomotion(loader,model);
      signal?.throwIfAborted();
      return model;
    }catch(error){disposeUnadmittedCharacter(model);throw error;}
  }
  async function localOverride(){
    const response=await fetch(`${LOCAL_CHARACTER_PREFIX}${name}.glb`,{signal});
    if(response.status===204)return null;
    if(!response.ok)throw new Error(`Local character ${name}: HTTP ${response.status}`);
    return prepare(await loader.parseAsync(await response.arrayBuffer(),''));
  }
  if(name!==LOCAL_PLAYER.model)return import.meta.env?.DEV?localOverride():null;
  if(import.meta.env?.DEV&&import.meta.env?.VITE_J01_LOCAL_OVERRIDE==='1'){
    try{
      const override=await localOverride();
      if(override)return override;
    }catch(error){
      if(signal?.aborted)throw error;
      console.warn('Local J01 override unavailable; using the published worker',error);
    }
  }
  return prepare(await loader.loadAsync(LOCAL_PLAYER.url));
}
