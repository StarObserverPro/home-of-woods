import * as THREE from 'three';
import {EXPEDITION_RESOURCES} from '../content/expedition-resources.ts';
import type {ExpeditionWorkBatch} from '../content/expedition-work.ts';
import type {ExpeditionWorkTransfer} from './expedition-work-view.ts';
import type {ExpeditionWorkPose} from './expedition-work-pose.ts';
import type {ExpeditionWorkProp} from './expedition-work-props.ts';
import {placeWorkProp,workRamp,workYaw,workFacing,worldPoint} from './expedition-work-props.ts';
import {createTimberAlignment,createTimberSkid,createTimberTrail} from './timber-skid.ts';
import type {Resources} from './resources.ts';

/** Woodland timber has its own mesh, size and support transforms. Only the
 * pulling equipment and path model are shared with the camp. */
export function createExpeditionTimberSkid(r:Resources,root:THREE.Group,height:(x:number,z:number)=>number,
    attach?:(object:THREE.Object3D)=>void){
  const skid=createTimberSkid(r),trail=createTimberTrail(),align=createTimberAlignment();
  root.add(skid.root);attach?.(skid.root);
  const frame=new THREE.Matrix4(),support=new THREE.Matrix4(),pose=new THREE.Matrix4();
  const right=new THREE.Vector3(),left=new THREE.Vector3(),center=new THREE.Vector3();
  const axis=new THREE.Vector3(),side=new THREE.Vector3(),up=new THREE.Vector3(),size=new THREE.Vector3();
  const q=new THREE.Quaternion();
  const lPalm=new THREE.Vector3(),rPalm=new THREE.Vector3();
  let tension=0;

  function prepare(batch:ExpeditionWorkBatch,prop:ExpeditionWorkProp,player:THREE.Vector3,heading:number,
      transfer:ExpeditionWorkTransfer|null,supported:ExpeditionWorkProp|null):ExpeditionWorkPose{
    const spec=batch.wood??EXPEDITION_RESOURCES['long-timber'].woodSpec!;
    const radius=spec.thicknessMm/2000,length=spec.lengthMm/1000;
    const taking=transfer?.kind==='take'||transfer?.kind==='withdraw',progress=transfer?.progress??0;
    const dock=transfer?(taking?1-workRamp(progress,.44,.92):workRamp(progress,.06,.55)):0;
    const reach=transfer?workRamp(progress,.04,.36)*(1-workRamp(progress,.58,.95)):0;
    const weight=transfer?(taking?workRamp(progress,.035,.35):1-workRamp(progress,.55,.93)):1;
    let workingAngle=heading;
    if(supported){
      const log=supported.root.getObjectByName('wood-shape')!;
      log.updateWorldMatrix(true,false);
      center.setFromMatrixPosition(log.matrixWorld);
      axis.setFromMatrixColumn(log.matrixWorld,0).normalize();
      up.setFromMatrixColumn(log.matrixWorld,1).normalize();
      side.crossVectors(up,axis).normalize();
      support.makeBasis(side,axis,up.negate()).scale(size.set(radius,length,radius)).setPosition(center);
      workingAngle=workFacing(player,center,heading);
      if(transfer?.kind==='take'&&progress<.44)supported.root.visible=true;
    }
    const tow=trail.sample(player,taking?workingAngle+Math.PI:heading,{radius,length},height);
    if(supported)align(frame,tow,support,dock,player);else frame.copy(tow);
    const model=prop.root.getObjectByName('wood-shape')!;
    axis.setFromMatrixColumn(frame,1).normalize();
    side.setFromMatrixColumn(frame,0).normalize();
    up.crossVectors(axis,side);
    q.setFromRotationMatrix(pose.makeBasis(axis,up,side.negate()));
    placeWorkProp(prop.root,model,center.setFromMatrixPosition(frame),q);
    prop.root.visible=!transfer||(taking?progress>=.44:progress<.55);
    tension=1-workRamp(dock,.04,.66);
    const bearing=trail.bearing();
    const gap=Math.atan2(Math.sin(workingAngle-bearing),Math.cos(workingAngle-bearing));
    const facing=bearing+gap*dock;
    q.copy(workYaw(facing));
    left.set(.34,1.22,-.32).applyQuaternion(q).add(player);
    right.set(-.34,1.22,-.32).applyQuaternion(q).add(player);
    if(supported){
      const a=worldPoint(supported.grip),b=worldPoint(supported.otherGrip!);
      const swapped=side.subVectors(a,b).dot(axis.set(1,0,0).applyQuaternion(q))>0;
      left.lerp(swapped?a:b,1-tension);right.lerp(swapped?b:a,1-tension);
    }
    return {name:transfer?transfer.kind+'-wood':'drag-wood',facing,...(reach>0?{groundReach:reach}:{}),
      hands:{l:{point:left,weight},r:{point:right,weight}}};
  }
  function finish(palm:(side:'r'|'l',out:THREE.Vector3)=>THREE.Vector3|null){
    if(tension<=.02||!palm('r',rPalm)||!palm('l',lPalm))return;
    skid.update(frame,lPalm,rPalm,tension);
    const grip=skid.grip('r',side);
    return {grip,gap:grip.distanceTo(rPalm),secondaryGap:skid.grip('l',up).distanceTo(lPalm)};
  }
  function clear(active:boolean){
    tension=0;skid.root.visible=false;
    if(!active)trail.reset();
  }
  return {prepare,finish,clear};
}
