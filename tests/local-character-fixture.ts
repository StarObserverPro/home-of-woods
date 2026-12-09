import {relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {LOCAL_PLAYER} from '../src/content/characters.ts';
import {loadJ01Locomotion} from '../src/scene/local-character-model.ts';
import {characterModels,parseGeometryFile} from './glb-fixtures.ts';

const projectRoot=fileURLToPath(new URL('../',import.meta.url));
export const localCharacterPath=process.env.J01_MODEL_PATH??fileURLToPath(new URL('../public'+LOCAL_PLAYER.url,import.meta.url));

/** Exercise the published worker and motion bytes; J01_MODEL_PATH remains available for candidate exports. */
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

export async function localCharacterModels(){
  const fixture=await characterModels(),gltf=await localCharacterGLTF();
  fixture.models.templates.set('j01',gltf.scene);
  fixture.models.animations.set('j01',gltf.animations);
  return {...fixture,gltf};
}
