import * as THREE from 'three';
import {ramp} from './actions/motion.js';
import {harvestBranchTemplate} from './harvest-branches.ts';
import {scrapGeometry,scrapMaterial} from './scrap-geometry.ts';
import {createExpeditionHandPose} from './expedition-work-pose.ts';
import type {ExpeditionWorkPose} from './expedition-work-pose.ts';
import {campCap,capMaterial} from './camp-mushrooms.ts';
import {gatherGrasp} from './camp-gather-work.ts';
import type {CampGatherWork} from './camp-gather-work.ts';
import {treeTrunkRadius} from '../world/tree-dimensions.ts';
import {canStand,move} from '../domain/navigation.ts';
import type {Collider} from '../world/layout.ts';
import type {TravelAccess} from '../world/regions.ts';
import type {Point} from '../content/world.ts';
import type {GatherAction} from '../domain/gathering.ts';
import type {Resources} from './resources.ts';
import type {Models} from './models.ts';

type Ground=(x:number,z:number)=>number;
const angleTo=(from:Point,to:Point)=>Math.atan2(to.x-from.x,to.z-from.z);
const blendAngle=(a:number,b:number,t:number)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;
const up=new THREE.Vector3(0,1,0);

/** Samples the existing gather clock using the visible resource as the hand target. */
export function campGatherPose(work:CampGatherWork,action:GatherAction,standing:Point,blockers:Collider[],access:TravelAccess,height:Ground){
  const t=action.progress*action.durationSeconds,grasp=gatherGrasp(work),held=t>=grasp;
  const grip=work.grip;
  const approach=ramp(t,0,.62)*(1-ramp(t,action.durationSeconds-.64,action.durationSeconds));
  if(work.tree){
    const tree=work.tree,stand=work.stand??action.targetAnchor,radius=treeTrunkRadius(tree);
    const across=new THREE.Vector3(stand.x-tree.x,0,stand.z-tree.z).normalize();
    const mount=ramp(t,.69,1.35)*(1-ramp(t,6.65,7.19));
    const climbing=ramp(t,.86,3.88)*(1-ramp(t,4.80,7.18));
    const ground=move(standing,stand.x-standing.x,stand.z-standing.z,blockers,access);
    const x=THREE.MathUtils.lerp(THREE.MathUtils.lerp(standing.x,ground.x,approach),tree.x+across.x*(radius+.64),mount);
    const z=THREE.MathUtils.lerp(THREE.MathUtils.lerp(standing.z,ground.z,approach),tree.z+across.z*(radius+.64),mount);
    const floor=height(x,z);
    const lift=climbing*THREE.MathUtils.clamp(grip.y-floor-1.42,0,2.75);
    const reach=ramp(t,3.52,4.15)*(1-ramp(t,grasp,4.88));
    const facing=blendAngle(angleTo({x,z},tree),angleTo({x,z},grip)+.28,reach);
    const brace=ramp(t,.55,1.14)*(1-ramp(t,6.44,7.17));
    const support=new THREE.Vector3(tree.x+across.x*radius*.87,floor+lift+1.36,tree.z+across.z*radius*.87);
    const pose:ExpeditionWorkPose={name:held?'detach-branch':reach>0?'reach-low-branch':'climb-low-branch',
      hands:{r:{point:grip,weight:reach},l:{point:support,weight:brace}}};
    return {x,y:floor+lift,z,facing,lift,groundReach:undefined,held,pose};
  }
  const heading=angleTo(standing,grip);
  const reachDistance=work.fungus?.602:.52;
  const stand=[0,.43,-.43,.82,-.82].map(turn=>({x:grip.x-Math.sin(heading+turn)*reachDistance,z:grip.z-Math.cos(heading+turn)*reachDistance}))
    .find(candidate=>canStand(candidate,blockers,undefined,access))??standing;
  const position=move(standing,(stand.x-standing.x)*approach,(stand.z-standing.z)*approach,blockers,access);
  const {x,z}=position;
  if(work.fungus){
    const floor=height(x,z),facing=angleTo(position,grip)+.25;
    const crouch=ramp(t,.36,1.42)*(1-ramp(t,grasp+.29,3.64));
    const reach=ramp(t,.62,1.54)*(1-ramp(t,4.07,4.89));
    const lift=ramp(t,grasp,grasp+.58),inward=ramp(t,grasp+.32,3.81);
    const target=grip.clone();
    target.y+=.24*lift;
    const rest=new THREE.Vector3(-.24,1.23,.39).applyAxisAngle(up,facing).add(new THREE.Vector3(x,floor,z));
    target.lerp(rest,inward);
    const pose:ExpeditionWorkPose={name:held?(inward>.92?'stow-mushroom':'lift-mushroom'):'reach-mushroom',
      groundReach:crouch,hands:{r:{point:target,weight:reach}}};
    return {x,y:floor,z,facing,lift:0,groundReach:crouch,held,pose};
  }
  const crouch=ramp(t,.32,1.03)*(1-ramp(t,1.28,2.55));
  const reach=ramp(t,.30,1.08)*(1-ramp(t,grasp,2.12));
  const pose:ExpeditionWorkPose={name:held?'lift-'+work.itemId:'reach-'+work.itemId,groundReach:crouch,hands:{r:{point:grip,weight:reach}}};
  return {x,y:height(x,z),z,facing:angleTo(position,grip)+.24,lift:0,groundReach:crouch,held,pose};
}
type CampWorkPose=ReturnType<typeof campGatherPose>;

/** One reusable set of actual visible pieces, docked to the admitted right palm on transfer. */
export function createCampGatherActor(r:Resources,models:Models,player:THREE.Group,fallback:THREE.Object3D,native:THREE.Object3D|undefined){
  const hands=createExpeditionHandPose(player,native??fallback,!!native);
  const branch=harvestBranchTemplate(r,models),scrapGroup=new THREE.Group();
  branch.name='held-harvested-branch';
  scrapGroup.name='held-gathered-scraps';
  const geometry=r.geometry('camp-split-scrap',scrapGeometry),material=scrapMaterial(r);
  for(let i=0;i<5;i++)scrapGroup.add(new THREE.Mesh(geometry,material));
  const cap=new THREE.Mesh(campCap(r,'conifer-mushroom'),capMaterial(r));
  cap.name='held-mushroom-cluster';
  for(const object of [branch,scrapGroup,cap]){
    object.matrixAutoUpdate=false;object.visible=false;player.add(object);
    object.traverse(o=>{if(o instanceof THREE.Mesh)o.castShadow=o.receiveShadow=true;});
  }
  const initial=new THREE.Matrix4(),inverse=new THREE.Matrix4(),carrier=new THREE.Matrix4();
  const palm=new THREE.Vector3(),shift=new THREE.Vector3(),origin=new THREE.Vector3();
  const orientation=new THREE.Quaternion(),size=new THREE.Vector3(),rest=new THREE.Quaternion();
  let details:{sourceId:string;stage:string;held:boolean;target:number[];palmError:number|null;leftError:number|null;dockingError:number|null}|null=null;
  return {
    restore(){hands.restore();branch.visible=scrapGroup.visible=cap.visible=false;details=null;},
    present(sourceId:string,work:CampGatherWork,t:number,sample:CampWorkPose){
      const {pose,held}=sample;
      hands.apply(pose);
      const misses=hands.stats();
      let dockingError:number|null=null;
      if(held&&hands.palm('r',palm)){
        if(work.fungus)cap.geometry=campCap(r,work.fungus);
        const group=work.fungus?cap:work.itemId==='branch'?branch:scrapGroup;
        const grasp=gatherGrasp(work);
        const gather=work.tree?ramp(t,grasp,grasp+.68):ramp(t,grasp,grasp+.62);
        const base=work.matrices[0];
        base.decompose(origin,orientation,size);
        rest.setFromAxisAngle(up,player.rotation.y+.65);
        if(work.itemId==='scrap-fuel')rest.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),Math.PI/2+.3));
        shift.copy(work.grip).sub(origin).applyQuaternion(orientation.clone().invert());
        orientation.slerp(rest,gather);
        if(work.fungus)orientation.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),-.19*gather));
        origin.copy(palm).sub(shift.applyQuaternion(orientation));
        carrier.compose(origin,orientation,size);
        inverse.copy(player.matrixWorld).invert();
        group.matrix.copy(inverse.multiply(carrier));group.visible=true;
        if(group===scrapGroup){
          initial.copy(base).invert();
          for(const [i,child] of group.children.entries()){
            child.visible=i<work.matrices.length;child.matrixAutoUpdate=false;
            if(child.visible)child.matrix.copy(initial).multiply(work.matrices[i]);
          }
        }
        group.updateMatrixWorld(true);
        dockingError=origin.clone().add(shift).distanceTo(palm);
      }
      details={sourceId,stage:pose.name,held,target:(pose.hands.r?.point??work.grip).toArray(),palmError:misses.r??null,leftError:misses.l??null,dockingError};
    },
    stats:()=>details,
  };
}
