import * as THREE from 'three';
import {OVERLOOK} from '../content/camera.ts';

export type CameraGround=(x:number,z:number)=>number;
type Point={x:number;y:number;z:number};

/** Retract along the requested sight line; terrain never chooses a new bearing. */
export function clearCameraDistance(target:Point,position:Point,ground:CameraGround){
  const dx=position.x-target.x,dy=position.y-target.y,dz=position.z-target.z;
  const distance=Math.hypot(dx,dy,dz);
  if(distance<.001)return distance;
  const safe=(at:number)=>{
    const t=at/distance,x=target.x+dx*t,z=target.z+dz*t;
    // Near the actor the eye needs a small clearance; a distant valley view
    // keeps its former three-unit safety margin. The focus itself is not a camera.
    const margin=Math.min(3,.35+at*.06);
    return target.y+dy*t>=ground(x,z)+margin;
  };
  let previous=0;
  const steps=Math.max(1,Math.ceil(distance/1.5));
  for(let i=1;i<=steps;i++){
    const at=distance*i/steps;
    if(!safe(at)){
      let lo=previous,hi=at;
      for(let j=0;j<10;j++){const mid=(lo+hi)/2;if(safe(mid))lo=mid;else hi=mid;}
      return Math.min(distance,Math.max(.05,lo-.12));
    }
    previous=at;
  }
  return distance;
}

/** Inward correction is immediate; clearance recovery cannot pump in and out. */
export function createCameraClearance(ground:CameraGround,obstacleDistance:(target:Point,position:Point)=>number=()=>Infinity){
  const direction=new THREE.Vector3(),candidate=new THREE.Vector3();
  let fraction=1,distance:number|null=null,limited=false,recovering=false;
  return {
    update(camera:THREE.PerspectiveCamera,target:THREE.Vector3,dt:number,cut=false){
      // A focus interpolated across a hillside can briefly be under its surface.
      // Lift eye and focus together in that degenerate case, preserving the
      // displayed bearing and pitch instead of collapsing into buried ground.
      const focusLift=Math.max(0,ground(target.x,target.z)+1.5-target.y);
      if(focusLift){target.y+=focusLift;camera.position.y+=focusLift;}
      direction.copy(camera.position).sub(target);
      const wanted=direction.length(),terrainSafe=clearCameraDistance(target,camera.position,ground);
      candidate.copy(target).addScaledVector(direction,wanted>.001?terrainSafe/wanted:0);
      let safe=Math.min(terrainSafe,obstacleDistance(target,candidate));
      const step=Math.max(0,Math.min(.1,Number.isFinite(dt)?dt:0));
      // Carry an absolute safe radius across frames. Multiplying a previous
      // contraction ratio by a shortening handoff would retract the eye twice.
      // Unobstructed authored motion already has its own interpolation; only
      // recovery from a real contact receives this outward response.
      if(cut||distance===null||safe<=distance||!limited&&!recovering)distance=safe;
      else {
        // Cap outward travel below the trunk probe's six-unit window even on
        // a long frame. Solve the capped exponential exactly for stable dt.
        const response=5,rate=OVERLOOK.distanceRate,tail=rate/response;
        const linearTime=Math.max(0,(safe-distance-tail)/rate);
        if(step<=linearTime)distance+=rate*step;
        else distance=safe-Math.min(safe-distance,tail)*Math.exp(-response*(step-linearTime));
      }
      if(safe-distance<1e-5)distance=safe;
      // A terrain contraction or an outward recovery can put the actual eye
      // next to wood far from the original requested endpoint. Protect that
      // intermediate eye too, and settle when it is resting against a trunk.
      if(distance<safe-1e-5&&wanted>.001){
        candidate.copy(target).addScaledVector(direction,distance/wanted);
        const obstacleSafe=obstacleDistance(target,candidate);
        if(obstacleSafe<distance-1e-5){distance=obstacleSafe;safe=obstacleSafe;}
      }
      fraction=wanted>.001?distance/wanted:1;
      recovering=safe-distance>1e-5;
      limited=safe<wanted-1e-5||recovering;
      if(wanted>.001)camera.position.copy(target).addScaledVector(direction,distance/wanted);
    },
    reset(){fraction=1;distance=null;limited=false;recovering=false;},
    pending:()=>recovering,
    stats:()=>({distance,limited,fraction,recovering}),
  };
}
