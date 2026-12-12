import * as T from 'three';

export interface ActionTree {
  root:T.Group;
  upper:T.Group;
  crown:T.Group;
  radius:number;
  limbY?:number;
  branchPile?:T.Object3D;
  pivot:T.Vector3;
  /** Prepare the additional geometry for the selected tree only. */
  beginCut():void;
  /** Transfer the small, persistent stump to a handle without any crown data. */
  leaveStump():ActionTree;
  update(t:number,action:string,reduced:boolean,showAnchors:boolean,work?:{notch:number;saw:number;limbs:number;strikeAge:number}):void;
  setGround(fn:(x:number,z:number)=>number):void;
  setSlope(v:number,z?:number):void;
  stats():Record<string,unknown>;
  dispose():void;
}
/** staticOnly preserves the standing exterior for batching. */
export function createTree(source:T.Object3D,kind:string,options?:{staticOnly?:boolean}):ActionTree;
