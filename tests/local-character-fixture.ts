import {existsSync} from 'node:fs';
import {relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {loadJ01Locomotion} from '../src/scene/local-character-model.ts';
import {characterModels,parseGeometryFile} from './glb-fixtures.ts';

const projectRoot=fileURLToPath(new URL('../',import.meta.url));
export const localCharacterPath=process.env.J01_MODEL_PATH??fileURLToPath(new URL('../.cache/j01-player/j01.glb',import.meta.url));
export const hasLocalCharacter=existsSync(localCharacterPath);

/** Private mesh bytes stay outside git; attach the same signed motion bundle as the dev loader. */
export async function localCharacterGLTF(){
  const gltf=await parseGeometryFile(relative(projectRoot,localCharacterPath));
  const loader=new GLTFLoader();
  loader.loadAsync=async url=>{
    if(url!=='/sources/np120/j01-locomotion.glb')throw new Error(`Unexpected local motion URL: ${url}`);
    return parseGeometryFile(url.slice(1));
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
