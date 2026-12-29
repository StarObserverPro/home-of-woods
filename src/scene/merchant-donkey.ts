import * as THREE from 'three';
import {MERCHANT_TEAM} from '../content/characters.ts';
import {heightAt} from '../world/surface.ts';
import {draughtAt} from './caravan-route.ts';
import type {Models} from './models.ts';

const {size,stride}=MERCHANT_TEAM;
const up=new THREE.Vector3(0,1,0);
const vector=()=>new THREE.Vector3();

/** The original hoof and pastern share an IK parent. The toe has no
 * independent animation, so its sole can be sampled once in ankle space. */
function makeLeg(mesh:THREE.SkinnedMesh,end:'Front'|'Back',side:'L'|'R'){
  const rig=mesh.skeleton;
  const ankle=rig.getBoneByName('IK'+end+'Leg'+side)!;
  const shin=rig.getBoneByName(end+'LowerLeg'+side)!;
  const upper=shin.parent!;
  const tip=shin.children[0];
  const ankleSpace=rig.boneInverses[rig.bones.indexOf(ankle)];
  const {position}=mesh.geometry.attributes,sole:THREE.Vector3[]=[];
  const x=side==='L'?1:-1,front=end==='Front';
  for(let i=0;i<position.count;i++){
    if(position.getY(i)>.08||position.getX(i)*x<=0||(position.getZ(i)>0)!==front)continue;
    const p=vector().fromBufferAttribute(position,i).applyMatrix4(ankleSpace);
    if(!sole.some(q=>q.distanceToSquared(p)<1e-12))sole.push(p);
  }
  if(!sole.length)throw new Error('Missing sole for '+ankle.name);
  const rest=vector().setFromMatrixPosition(ankleSpace.clone().invert()).multiplyScalar(size);
  const neutral=ankle.quaternion.clone();
  // Mid-stance frames of this 28-frame walk. Opposite feet are half a cycle apart.
  const mid=(front?19:13)+(side==='L'?0:14);
  const target=vector(),next=vector(),direction=vector(),origin=vector(),knee=vector();
  const hip=vector(),axis=vector(),bend=vector();
  const inverse=new THREE.Matrix4();
  const correction=new THREE.Quaternion();
  const original=[ankle,upper,shin].map(bone=>({bone,p:bone.position.clone(),q:bone.quaternion.clone()}));

  function plant(out:THREE.Vector3,distance:number){
    const p=draughtAt(distance),s=Math.sin(p.yaw),c=Math.cos(p.yaw);
    return out.set(p.x+rest.x*c+rest.z*s,0,p.z-rest.x*s+rest.z*c);
  }
  function aim(bone:THREE.Object3D,point:THREE.Vector3,length:number){
    direction.copy(point).applyMatrix4(inverse.copy(bone.parent!.matrixWorld).invert()).sub(bone.position);
    bone.scale.y=direction.length()/length;
    direction.normalize().applyQuaternion(correction.copy(bone.quaternion).invert());
    bone.quaternion.multiply(correction.setFromUnitVectors(up,direction));
    bone.updateWorldMatrix(false,false);
  }
  return {
    // Remove last frame's contact correction before sampling the mixer.
    // The mixer need not rewrite a property when its sampled value is unchanged.
    restore(){
      for(const {bone,p,q} of original){
        bone.position.copy(p);bone.quaternion.copy(q);bone.scale.y=1;
      }
    },
    solve(distance:number,weight:number){
      for(const {bone,p,q} of original){p.copy(bone.position);q.copy(bone.quaternion);}
      const phase=THREE.MathUtils.euclideanModulo(distance/stride-mid/28,1);
      const swing=THREE.MathUtils.clamp((phase-.25)*2,0,1);
      const lift=weight*Math.sin(swing*Math.PI)**2;
      // Keep the stance foot in world space. During swing move it to the
      // next footprint, including the different inside and outside arcs.
      const start=distance-stride*phase;
      plant(target,start).lerp(plant(next,start+stride),THREE.MathUtils.smootherstep(swing,0,1));
      origin.setFromMatrixPosition(ankle.matrixWorld);
      target.lerp(origin,1-weight);
      // On a tight hairpin a footprint saved in world space can end up on
      // the far side of the animal. Limit the sideways reach in body space.
      target.applyMatrix4(inverse.copy(mesh.matrixWorld).invert());
      const centre=rest.x/size;
      target.x=THREE.MathUtils.clamp(target.x,centre-.16,centre+.16);
      target.applyMatrix4(mesh.matrixWorld);
      ankle.quaternion.slerp(neutral,1-lift);
      ankle.updateWorldMatrix(false,false);
      let bottom=Infinity;
      for(const point of sole){
        bottom=Math.min(bottom,direction.copy(point).applyMatrix4(ankle.matrixWorld).y-origin.y);
      }
      target.y=heightAt(target.x,target.z)-bottom+lift*(front?.16:.135);
      ankle.position.copy(target).applyMatrix4(inverse.copy(ankle.parent!.matrixWorld).invert());
      // Use the clip as the bend plane for a two-link solve. Lengthen a
      // straight leg only if its planted hoof lies beyond full extension.
      hip.setFromMatrixPosition(upper.matrixWorld);
      knee.setFromMatrixPosition(shin.matrixWorld);
      const a=hip.distanceTo(knee),b=knee.distanceTo(direction.setFromMatrixPosition(tip.matrixWorld));
      axis.subVectors(target,hip);
      const length=axis.length();
      axis.normalize();
      bend.subVectors(knee,hip);
      bend.addScaledVector(axis,-bend.dot(axis));
      const along=length>a+b?length*a/(a+b):(a*a-b*b+length*length)/(2*length);
      const depth=Math.sqrt(Math.max(0,a*a-along*along));
      // Ease through a straight knee instead of flipping the bend normal.
      knee.copy(hip).addScaledVector(axis,along).addScaledVector(bend,depth/Math.max(.07,bend.length()));
      aim(upper,knee,shin.position.y);
      aim(shin,target,tip.position.y);
    },
  };
}

export function createDraughtDonkey(models:Models){
  const id='merchant-donkey';
  const group=models.clone(id),clips=models.animations.get(id)!;
  const mesh=group.getObjectByName(id) as THREE.SkinnedMesh;
  const rims=mesh.userData.shaftRims as [number,number][];
  const point=vector();
  const legs=(['Front','Back'] as const).flatMap(end=>
    (['L','R'] as const).map(side=>makeLeg(mesh,end,side)));
  const mixer=new THREE.AnimationMixer(group);
  const action=(name:string)=>mixer.clipAction(THREE.AnimationClip.findByName(clips,name)!).play();
  const idle=action('idle'),walk=action('walk');
  group.scale.setScalar(size);
  return {
    group,
    ringCentre(out:THREE.Vector3){
      out.set(0,0,0);
      for(const [a,b] of rims){
        out.add(mesh.getVertexPosition(a,point)).add(mesh.getVertexPosition(b,point));
      }
      return out.multiplyScalar(.25).applyMatrix4(mesh.matrixWorld);
    },
    update(time:number,distance:number,weight:number,reduced:boolean){
      const amount=reduced?0:THREE.MathUtils.smoothstep(weight,0,1);
      for(const leg of legs)leg.restore();
      idle.time=reduced?0:time%idle.getClip().duration;
      walk.time=(distance/stride%1)*walk.getClip().duration;
      idle.setEffectiveWeight(1-amount);
      walk.setEffectiveWeight(amount);
      mixer.update(0);
      // SkinnedMesh refreshes its inverse bind transform in updateMatrixWorld.
      // Do it before reading the rings, including the first frame after a seek.
      group.updateWorldMatrix(true,false);
      group.updateMatrixWorld(true);
      for(const leg of legs)leg.solve(distance,amount);
    },
    dispose(){mixer.stopAllAction();mixer.uncacheRoot(group);},
  };
}
