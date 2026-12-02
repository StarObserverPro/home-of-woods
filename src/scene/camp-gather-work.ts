import type * as THREE from 'three';
import type {Tree} from '../world/layout.ts';
import type {Point} from '../content/world.ts';

export type CampWoodItem='branch'|'scrap-fuel';
export type CampGatherWork={
  matrices:THREE.Matrix4[]; grip:THREE.Vector3; itemId:CampWoodItem;
  tree?:Tree;
  stand?:Point;
};

export const CAMP_GROUND_GRASP=1.15;
export const CAMP_BRANCH_GRASP=4.28;

export function gatherWoodGrasp(work:CampGatherWork){return work.tree?CAMP_BRANCH_GRASP:CAMP_GROUND_GRASP;}
