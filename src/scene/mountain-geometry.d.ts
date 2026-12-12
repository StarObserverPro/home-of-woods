import type {BufferGeometry,MeshStandardMaterial,Color} from 'three';
import type {MountainDefinition} from '../content/environment.ts';

export type MountainSurface={positions:Float32Array;faces:Uint32Array};
export function massHeight(spec:MountainDefinition,nx:number,nz:number):number;
export function mountainLayout(spec:MountainDefinition):{vertices:number;faces:number};
export function buildMountainSurface(spec:MountainDefinition):MountainSurface;
export function mountainFromSurface(spec:MountainDefinition,surface:MountainSurface):BufferGeometry;
export function buildMountainGeometry(spec:MountainDefinition):BufferGeometry;
export function mountainMaterial(air:{value:Color}):MeshStandardMaterial;
