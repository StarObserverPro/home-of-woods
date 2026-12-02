import * as T from 'three';
export function applyPickupTorso(bones:{hips:T.Bone;chest:T.Bone;head:T.Bone},bend:number):void;
export function createActor(model:T.Object3D,motions:T.AnimationClip[]):{root:T.Group;body:T.Object3D;bones:Record<string,T.Bone>;axe:T.Group;update(action:string,t:number,options?:{radius?:number;slope?:number;crossSlope?:number;duration?:number;surface?:T.Vector3}):void;dispose():void};
