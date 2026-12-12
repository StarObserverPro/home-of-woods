import type {BufferGeometry,Color} from 'three';
export function clayFernLeaves():BufferGeometry;
export function clayFernRachis():BufferGeometry;
export function clayGrassTuft():BufferGeometry;
export function clayGrassColorAt(x:number,z:number,patch?:number):Color;
export const CLAY_SHRUB_POSTURES:readonly ['compact','upright','spreading'];
export function clayShrub(variant?:number):BufferGeometry;
export function clayShrubPostures():BufferGeometry;
export function clayShrubPostureAt(x:number,z:number):number;
