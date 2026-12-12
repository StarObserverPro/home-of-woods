import {relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {LOCAL_PLAYER} from '../src/content/characters.ts';
import {loadJ01Locomotion} from '../src/scene/local-character-model.ts';
import {characterModels,parseGeometryFile} from './glb-fixtures.ts';

const projectRoot=fileURLToPath(new URL('../',import.meta.url));
export const localCharacterPath=fileURLToPath(new URL('../public'+LOCAL_PLAYER.url,import.meta.url));

/** Current-player acceptance always exercises the published worker and matching motion bytes. */
export async function localCharacterGLTF(){
  const gltf=await parseGeometryFile(relative(projectRoot,localCharacterPath));
  const loader=new GLTFLoader();
  loader.loadAsync=async url=>{
    if(url!==LOCAL_PLAYER.locomotionUrl)throw new Error(`Unexpected character motion URL: ${url}`);
    return parseGeometryFile('public'+url);
  };
  await loadJ01Locomotion(loader,gltf);
  return gltf;
}

export async function localCharacterModels(withKit=false){
  const fixture=await characterModels(withKit),gltf=await localCharacterGLTF();
  gltf.scene.traverse(object=>{
    if(object instanceof THREE.SkinnedMesh)fixture.resources.own(object.skeleton);
    if(object instanceof THREE.Mesh){
      fixture.resources.own(object.geometry);
      for(const material of Array.isArray(object.material)?object.material:[object.material])fixture.resources.own(material);
    }
  });
  fixture.models.templates.set('j01',gltf.scene);
  fixture.models.animations.set('j01',gltf.animations);
  return {...fixture,gltf};
}
