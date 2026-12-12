import * as THREE from 'three';

const clamp=(value:number)=>Math.max(0,Math.min(1,value));
const viewShift=(camera:THREE.PerspectiveCamera)=>camera.view?.enabled
  ? {x:camera.view.offsetX/camera.view.fullWidth,y:camera.view.offsetY/camera.view.fullHeight}
  : {x:0,y:0};

/** One explicit interpolation when gameplay camera ownership changes. */
export function createCameraHandoff(duration=.65){
  const start=new THREE.PerspectiveCamera(),startTarget=new THREE.Vector3(),forward=new THREE.Vector3(),goalQuaternion=new THREE.Quaternion();
  let owner:string|null=null,elapsed=duration,focusDistance=1;
  let shift={x:0,y:0};
  return {
    begin(nextOwner:string,camera:THREE.PerspectiveCamera,target:THREE.Vector3,cut=false,rebase=false){
      if(nextOwner===owner&&!rebase)return false;
      const first=owner===null;
      owner=nextOwner;
      start.copy(camera);shift=viewShift(camera);
      focusDistance=camera.position.distanceTo(target);
      startTarget.copy(target);
      elapsed=first||cut?duration:0;
      return true;
    },
    apply(camera:THREE.PerspectiveCamera,target:THREE.Vector3,dt:number,orbitSubject=false,shotAge?:number){
      if(elapsed>=duration)return;
      const pace=orbitSubject?.65:1,step=Math.max(0,Number.isFinite(dt)?dt:0);
      // A timed shot accepts the full presentation step, even when paused.
      // Active work additionally catches up to the current beat after a skip.
      elapsed=shotAge===undefined?elapsed+Math.min(.1,step)*pace:Math.max(elapsed+step*pace,shotAge*pace);
      elapsed=Math.min(duration,elapsed);
      const t=clamp(elapsed/duration),weight=t*t*(3-2*t);
      if(t===1)return;
      const goalShift=viewShift(camera),distance=camera.position.distanceTo(target);
      goalQuaternion.copy(camera.quaternion);
      camera.quaternion.slerpQuaternions(start.quaternion,goalQuaternion,weight);
      camera.zoom=Math.exp(THREE.MathUtils.lerp(Math.log(start.zoom),Math.log(camera.zoom),weight));
      camera.fov=THREE.MathUtils.lerp(start.fov,camera.fov,weight);
      const offsetX=THREE.MathUtils.lerp(shift.x,goalShift.x,weight);
      const offsetY=THREE.MathUtils.lerp(shift.y,goalShift.y,weight);
      if(Math.abs(offsetX)+Math.abs(offsetY)>1e-8){
        const aspect=camera.aspect;
        camera.setViewOffset(aspect,1,offsetX*aspect,offsetY,aspect,1);
      }else camera.clearViewOffset();
      // Keep the reported focus on the displayed optical axis. A second target
      // smoother here would make both framing and movement frame-rate dependent.
      camera.getWorldDirection(forward);
      const radius=THREE.MathUtils.lerp(focusDistance,distance,weight);
      if(orbitSubject){
        // A walk-up can end facing away from the seat camera. Travel around
        // the actor instead of cutting through the actor on a straight chord.
        target.lerpVectors(startTarget,target,weight);
        camera.position.copy(target).addScaledVector(forward,-radius);
        camera.lookAt(target);
      }else{
        camera.position.lerpVectors(start.position,camera.position,weight);
        target.copy(camera.position).addScaledVector(forward,radius);
      }
      camera.updateProjectionMatrix();
    },
    pending:()=>elapsed<duration,
    stats:()=>({owner,active:elapsed<duration,progress:clamp(elapsed/duration)}),
  };
}
