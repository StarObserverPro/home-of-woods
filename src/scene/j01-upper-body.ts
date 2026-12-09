import * as THREE from 'three';
import {J01_MOTION} from '../content/character-motion.ts';

const {clamp,lerp,degToRad}=THREE.MathUtils;
const settings=J01_MOTION.upperBody;

/** A C1 lower bound: authored poses outside the small blend band stay intact. */
function softMinimum(value:number,minimum:number,width:number){
  const overlap=Math.max(0,width-Math.abs(value-minimum));
  return Math.max(value,minimum)+overlap*overlap/(4*width);
}

/**
 * Fit free locomotion to the actual worker's chest and sleeves. This is an
 * additive pose owner, not a new rig: no translations, scales, weights, mesh
 * data or source clips change. The caller restores it before the next mixer
 * sample, and leaves work/prop contacts to their existing owners.
 */
export function createJ01UpperBody(actor:THREE.Object3D,bones:ReadonlyMap<string,THREE.Bone>){
  const chest=bones.get('spine_02'),neck=bones.get('neck_01'),head=bones.get('head');
  const skin=actor.getObjectByProperty('isSkinnedMesh',true) as THREE.SkinnedMesh|undefined;
  if(!actor.userData.j01Gait||!chest||!skin)return null;
  function inverseBindRotation(bone:THREE.Bone){
    const index=skin!.skeleton.bones.indexOf(bone);
    if(index<0)return null;
    const rotation=new THREE.Quaternion();
    skin!.skeleton.boneInverses[index].clone().invert().decompose(new THREE.Vector3(),rotation,new THREE.Vector3());
    return rotation.invert();
  }
  const chestBindInverse=inverseBindRotation(chest),headBindInverse=head?inverseBindRotation(head):null;
  if(!chestBindInverse)return null;
  const arms=(['l','r'] as const).flatMap(side=>{
    const clavicle=bones.get('clavicle_'+side),upper=bones.get('upperarm_'+side),lower=bones.get('lowerarm_'+side);
    return clavicle&&upper&&lower?[{clavicle,upper,lower,sign:side==='l'?1:-1,
      abduction:0,shoulderTurn:0}]:[];
  });
  if(arms.length!==2)return null;
  const tracked=[...arms.flatMap(arm=>[arm.clavicle,arm.upper]),...(neck?[neck]:[])]
    .map(bone=>({bone,rotation:bone.quaternion.clone()}));
  const frame=new THREE.Quaternion(),inverseFrame=new THREE.Quaternion();
  const rotation=new THREE.Quaternion(),parentInverse=new THREE.Quaternion(),delta=new THREE.Quaternion();
  const upperRotation=new THREE.Quaternion();
  const start=new THREE.Vector3(),direction=new THREE.Vector3(),wanted=new THREE.Vector3();
  const up=new THREE.Vector3(),left=new THREE.Vector3(),headUp=new THREE.Vector3();
  let applied=false,headCorrection=0;

  function beforeAnimation(){
    if(!applied)return;
    for(const saved of tracked)saved.bone.quaternion.copy(saved.rotation);
    applied=false;
  }
  function setWorldRotation(bone:THREE.Bone,world:THREE.Quaternion){
    bone.parent!.getWorldQuaternion(parentInverse).invert();
    bone.quaternion.copy(parentInverse.multiply(world)).normalize();
  }
  function apply(movementWeight:number,runWeight:number){
    // Repeated paused samples must begin from the same unmodified pose even
    // when AnimationMixer elects not to write an unchanged property again.
    beforeAnimation();
    for(const saved of tracked)saved.rotation.copy(saved.bone.quaternion);
    applied=true;headCorrection=0;
    const moving=clamp(movementWeight,0,1),running=clamp(runWeight,0,1);
    const space=degToRad(lerp(settings.armSpace.idle,
      lerp(settings.armSpace.walk,settings.armSpace.run,running),moving));
    const width=degToRad(settings.armSpace.blend);
    // In the imported bind frame +X is forward, +Y up and -Z left. Recover
    // that frame from the actual inverse bind, never from the exported pose.
    frame.copy(chest!.getWorldQuaternion(rotation)).multiply(chestBindInverse!).normalize();
    inverseFrame.copy(frame).invert();
    up.set(0,1,0).applyQuaternion(frame);
    left.set(0,0,-1).applyQuaternion(frame);
    for(const arm of arms){
      arm.upper.getWorldPosition(start);
      direction.copy(arm.lower.getWorldPosition(wanted)).sub(start).normalize();
      wanted.copy(direction).applyQuaternion(inverseFrame);
      const flexion=Math.atan2(wanted.x,-wanted.y);
      const abduction=Math.atan2(-arm.sign*wanted.z,-wanted.y);
      // The current CMU-derived clips hold both clavicles at bind. Restore
      // a bounded shoulder follow, without raising the shoulders or changing
      // the original upper-arm swing in the sagittal plane.
      arm.shoulderTurn=clamp(flexion*settings.shoulderFollow,
        -degToRad(settings.shoulderTurnLimit),degToRad(settings.shoulderTurnLimit))*moving;
      arm.upper.getWorldQuaternion(upperRotation);
      arm.clavicle.getWorldQuaternion(rotation)
        .premultiply(delta.setFromAxisAngle(up,-arm.sign*arm.shoulderTurn));
      setWorldRotation(arm.clavicle,rotation);
      // Counterrotate at the humerus so shoulder motion is not applied twice
      // to the captured arm gesture or its elbow bend.
      setWorldRotation(arm.upper,upperRotation);
      if(wanted.y<-.05){
        // Retain the captured lateral sway instead of holding both arms at
        // one A-pose angle throughout the cycle. Wider authored poses remain.
        const fitted=softMinimum(space+abduction*settings.armSpace.swayRetention,space,width);
        arm.abduction=softMinimum(abduction,fitted,width);
        wanted.z=-arm.sign*(-wanted.y)*Math.tan(arm.abduction);
        wanted.normalize().applyQuaternion(frame);
        delta.setFromUnitVectors(direction,wanted);
        rotation.copy(upperRotation).premultiply(delta);
        setWorldRotation(arm.upper,rotation);
      }else arm.abduction=abduction;
    }
    // The walking clip looks markedly upward relative to its rib cage. Retain
    // the authored head-local track and chest motion, relaxing neck extension
    // in the body frame. Running and standing keep their original head pose.
    const walking=moving*(1-running);
    if(neck&&head&&headBindInverse&&walking>0){
      rotation.copy(head.getWorldQuaternion(parentInverse)).multiply(headBindInverse);
      headUp.set(0,1,0).applyQuaternion(rotation).applyQuaternion(inverseFrame);
      const pitch=Math.atan2(headUp.x,headUp.y);
      const minimum=-degToRad(settings.walkHeadExtension);
      headCorrection=(softMinimum(pitch,minimum,degToRad(2))-pitch)*walking;
      if(headCorrection>1e-7){
        neck.getWorldQuaternion(rotation).premultiply(delta.setFromAxisAngle(left,headCorrection));
        setWorldRotation(neck,rotation);
      }
    }
  }
  return {beforeAnimation,apply,reset:beforeAnimation,
    stats:()=>({applied,headCorrection,arms:arms.map(({abduction,shoulderTurn})=>({abduction,shoulderTurn}))}),
  };
}
