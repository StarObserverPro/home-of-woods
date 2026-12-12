import * as THREE from 'three';
import type {Point} from '../content/world.ts';
import {campBoard,campRoundTimber} from './camp-timber.ts';
import {woodMaterial} from './wood-grain.ts';
import type {Resources} from './resources.ts';

export type TimberSize={length:number;radius:number};
type Height=(x:number,z:number)=>number;
type Fits=(x:number,z:number,radius:number)=>boolean;
const UP=new THREE.Vector3(0,1,0);
const HITCH=1.22;
const lift=.155;
const gap=(a:number,b:number)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));

/**
 * Short skid at the leading end only. Steering follows distance walked, never
 * camera yaw, idle animation, or frame count. The tail lags the tow line.
 * Cylinders have a local Y axis, with the skid on the positive end.
 */
export function createTimberTrail(){
  const matrix=new THREE.Matrix4(),front=new THREE.Vector3(),tail=new THREE.Vector3();
  const axis=new THREE.Vector3(),side=new THREE.Vector3(),down=new THREE.Vector3(),center=new THREE.Vector3();
  const size=new THREE.Vector3();
  let x=0,z=0,bearing=0,yaw=0,ready=false;
  function reset(){ready=false;}
  function sample(player:Point,facing:number,{length,radius}:TimberSize,height:Height,fits?:Fits){
    const dx=player.x-x,dz=player.z-z,distance=Math.hypot(dx,dz);
    if(!ready||distance>length+HITCH){
      bearing=yaw=facing;ready=true;
    }else if(distance>1e-6){
      const step=Math.atan2(dx,dz),n=Math.ceil(distance/.08);
      for(let i=0;i<n;i++){
        bearing+=gap(step,bearing)*(1-Math.exp(-distance/n/.43));
        yaw+=gap(bearing,yaw)*(1-Math.exp(-distance/n/(length*.45)));
      }
    }
    x=player.x;z=player.z;
    // Test the actual short train, including the runners. In a tight bend the
    // tail tucks in first. A wall at pickup can also require a different lead.
    const clear=(lead:number,angle:number)=>{
      if(!fits)return true;
      const px=x-HITCH*Math.sin(lead),pz=z-HITCH*Math.cos(lead);
      const sx=Math.sin(angle),sz=Math.cos(angle);
      for(let i=0;i<=5;i++){
        const offset=length*i/5;
        if(!fits(px-sx*offset,pz-sz*offset,i<2?Math.max(.3,radius+.04):radius))return false;
      }
      return true;
    };
    if(fits&&!clear(bearing,yaw)){
      let found=false;
      for(let i=0;i<=12&&!found;i++)for(const sign of [1,-1]){
        const next=bearing+sign*i*Math.PI/12;
        if(clear(next,next)){yaw=bearing=next;found=true;break;}
      }
    }
    front.set(x-HITCH*Math.sin(bearing),0,z-HITCH*Math.cos(bearing));
    const sx=Math.sin(yaw),sz=Math.cos(yaw);
    side.set(sz,0,-sx);
    // Two supports carry the weight. Preserve the log's true length on a
    // slope, then clear convex breaks between the tail and the two runners.
    const floor=(p:THREE.Vector3,span:number)=>Math.max(height(p.x,p.z),
      height(p.x+side.x*span,p.z+side.z*span),height(p.x-side.x*span,p.z-side.z*span));
    front.y=floor(front,.22)+radius+lift;
    let reach=length;
    for(let i=0;i<3;i++){
      tail.set(front.x-sx*reach,0,front.z-sz*reach);
      tail.y=floor(tail,radius*.32)+radius+.008;
      reach=Math.sqrt(Math.max(length*length*.36,length*length-(front.y-tail.y)**2));
    }
    axis.subVectors(front,tail).normalize();
    down.crossVectors(side,axis).normalize();
    center.copy(front).lerp(tail,.5);
    let rise=0;
    for(let i=1;i<5;i++){
      const along=length*(i/5-.5);
      rise=Math.max(rise,height(center.x+axis.x*along,center.z+axis.z*along)+radius-center.y-axis.y*along);
    }
    center.y+=rise;
    matrix.makeBasis(side,axis,down).scale(size.set(radius,length,radius)).setPosition(center);
    return matrix;
  }
  return {sample,reset,bearing:()=>bearing};
}

/** Both timber ends are equivalent. Slide through the shortest horizontal arc
 * without interpolating the model's arbitrary bark roll into a vertical flip. */
export function createTimberAlignment(){
  const at=new THREE.Vector3(),other=new THREE.Vector3(),axis=new THREE.Vector3(),target=new THREE.Vector3();
  const side=new THREE.Vector3(),down=new THREE.Vector3(),scale=new THREE.Vector3();
  return (out:THREE.Matrix4,tow:THREE.Matrix4,support:THREE.Matrix4,amount:number,pivot?:Point)=>{
    if(amount<=0)return out.copy(tow);
    if(amount>=1)return out.copy(support);
    axis.setFromMatrixColumn(tow,1).normalize();
    target.setFromMatrixColumn(support,1).normalize();
    if(axis.dot(target)<0)target.negate();
    at.setFromMatrixPosition(tow);other.setFromMatrixPosition(support);
    if(pivot){
      // Clear the boots with the nose first. Sliding straight between the
      // two world positions would cut across the legs on a frontal delivery.
      const project=(p:THREE.Vector3,dir:THREE.Vector3)=>{
        const x=p.x-pivot.x,z=p.z-pivot.z,n=Math.hypot(dir.x,dir.z);
        return {along:(x*dir.x+z*dir.z)/n,across:(x*dir.z-z*dir.x)/n};
      };
      const a=project(at,axis),b=project(other,target);
      const along=THREE.MathUtils.lerp(a.along,b.along,THREE.MathUtils.smoothstep(amount,.08,1));
      const across=THREE.MathUtils.lerp(a.across,b.across,THREE.MathUtils.smoothstep(amount,0,.46));
      axis.lerp(target,amount).normalize();
      const n=Math.hypot(axis.x,axis.z);
      at.set(pivot.x+(axis.x*along+axis.z*across)/n,THREE.MathUtils.lerp(at.y,other.y,amount),
        pivot.z+(axis.z*along-axis.x*across)/n);
    }else{
      axis.lerp(target,amount).normalize();
      at.lerp(other,amount);
    }
    side.crossVectors(UP,axis).normalize();down.crossVectors(side,axis).normalize();
    scale.setFromMatrixScale(tow);
    return out.makeBasis(side,axis,down).scale(scale).setPosition(at);
  };
}

/** Shared outdoor rig. The crossbar is fitted to the palms after limb IK.
 * Cord slack is local to this visual and cannot affect inventory or motion. */
export function createTimberSkid(r:Resources){
  const root=new THREE.Group(),bed=new THREE.Group();
  root.name='timber-skid';bed.name='timber-skid-cradle';root.add(bed);root.visible=false;
  const plank=woodMaterial(r,'#9f7144',.78),edge=woodMaterial(r,'#bb9057',.8),hemp=r.material('#e3b975',.87);
  const mesh=(parent:THREE.Group,name:string,geometry:THREE.BufferGeometry,material:THREE.Material)=>{
    const part=new THREE.Mesh(geometry,material);part.name=name;
    part.castShadow=part.receiveShadow=true;parent.add(part);return part;
  };
  const rail=r.geometry('skid-rail',()=>campBoard([.098,.085,.61],'skid-rail'));
  const tip=r.geometry('skid-nose',()=>campBoard([.098,.085,.18],'skid-nose'));
  const brace=r.geometry('skid-brace',()=>campBoard([.68,.078,.082],'skid-brace'));
  const lash=r.geometry('skid-lash',()=>new THREE.TorusGeometry(1,.064,5,16));
  const ties:THREE.Mesh[]=[];
  for(const sign of [-1,1]){
    mesh(bed,'skid-runner',rail,plank).position.set(sign*.218,.043,0);
    const toe=mesh(bed,'skid-toe',tip,edge);
    toe.position.set(sign*.218,.078,.371);toe.rotation.x=-.46;
    mesh(bed,'skid-bearer',brace,edge).position.set(0,.115,sign*.16);
    const tie=mesh(bed,'skid-lashing',lash,hemp);
    tie.position.z=sign*.155;ties.push(tie);
  }
  const handle=mesh(root,'skid-hand-bar',r.geometry('skid-handle',()=>campRoundTimber(.039,.041,1,'skid-grip',{kind:'turned'})),edge);
  const line=r.own(new THREE.InstancedMesh(r.geometry('skid-cord',()=>new THREE.CylinderGeometry(.018,.018,1,6)),
    hemp,10));line.name='skid-bridle';line.frustumCulled=false;line.castShadow=true;root.add(line);
  const point=new THREE.Vector3(),a=new THREE.Vector3(),b=new THREE.Vector3(),segment=new THREE.Object3D();
  const axis=new THREE.Vector3(),side=new THREE.Vector3(),normal=new THREE.Vector3(),scale=new THREE.Vector3();
  const barDirection=new THREE.Vector3(),next=new THREE.Vector3();
  const rotation=new THREE.Matrix4();
  function update(frame:THREE.Matrix4,left:THREE.Vector3,right:THREE.Vector3,tension:number){
    root.visible=true;
    scale.setFromMatrixScale(frame);
    axis.setFromMatrixColumn(frame,1).normalize();
    side.setFromMatrixColumn(frame,0).normalize();
    normal.crossVectors(axis,side);
    bed.quaternion.setFromRotationMatrix(rotation.makeBasis(side,normal,axis));
    bed.position.setFromMatrixPosition(frame).addScaledVector(axis,scale.y/2-.21).addScaledVector(normal,-scale.x-lift);
    for(const tie of ties){
      tie.position.y=lift+scale.x;tie.scale.setScalar(scale.x+.005);
    }
    barDirection.subVectors(left,right);
    handle.scale.y=barDirection.length()+.18;
    handle.position.copy(left).lerp(right,.5);
    handle.quaternion.setFromUnitVectors(UP,barDirection.normalize());
    let index=0;
    const pairing=barDirection.dot(side)<0?-1:1;
    for(const sign of [-1,1]){
      a.copy(sign===1?left:right).addScaledVector(barDirection,sign*.065);
      b.set(.27*sign*pairing,.12,.2).applyQuaternion(bed.quaternion).add(bed.position);
      point.copy(a);
      for(let i=1;i<=5;i++){
        const t=i/5;
        next.copy(a).lerp(b,t);next.y-=4*t*(1-t)*(.024+.095*(1-tension));
        segment.position.copy(point).lerp(next,.5);
        segment.scale.y=point.distanceTo(next)+.005;
        segment.quaternion.setFromUnitVectors(UP,point.subVectors(next,point).normalize());
        segment.updateMatrix();line.setMatrixAt(index++,segment.matrix);point.copy(next);
      }
    }
    line.instanceMatrix.needsUpdate=true;
  }
  function grip(side:'r'|'l',out:THREE.Vector3){
    return handle.localToWorld(out.set(0,(side==='l'?1:-1)*(.5-.09/handle.scale.y),0));
  }
  return {root,update,grip};
}
