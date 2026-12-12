import * as THREE from 'three';
import {poseLimbAt} from './seated-pose.ts';
import type {KitchenBeat} from './hearth-action.ts';

/** The contact slots lie inside the palms. Kitchen grips sit outside them,
 * between the thumb and the curled fingers. J01 local X runs along the hand,
 * Y into the grip. Solve the wrist from the grip, then share axial roll with
 * the forearm, leaving the upper arm free to bend at the elbow. */
export function createKitchenGrip(player:THREE.Group,body:THREE.Object3D|undefined,side:'r'|'l'){
  const bone=(id:string)=>body?.getObjectByName(id+'_'+side) as THREE.Bone|undefined;
  const upper=bone('upperarm'),lower=bone('lowerarm'),wrist=bone('hand');
  if(!upper||!lower||!wrist)return;
  const right=side==='r',sign=right?1:-1;
  const fingers=['index','middle','thumb'].flatMap(name=>['01','02'].flatMap((joint,j)=>{
    const node=bone(name+'_'+joint);
    if(!node)return [];
    const palm=new THREE.Vector3(0,1,0).applyQuaternion(wrist.getWorldQuaternion(new THREE.Quaternion()))
      .applyQuaternion(node.getWorldQuaternion(new THREE.Quaternion()).invert());
    return [{node,axis:new THREE.Vector3(1,0,0).cross(palm).normalize(),thumb:name==='thumb',j}];
  }));
  const tracked=[upper,lower,wrist,...fingers.map(f=>f.node)].map(node=>({node,rest:node.quaternion.clone(),before:new THREE.Quaternion()}));
  const x=new THREE.Vector3(),y=new THREE.Vector3(),z=new THREE.Vector3(),up=new THREE.Vector3(),elbow=new THREE.Vector3();
  const pole=new THREE.Vector3(),goal=new THREE.Vector3(),delta=new THREE.Vector3(),contact=new THREE.Vector3();
  const world=new THREE.Quaternion(),q=new THREE.Quaternion(),m=new THREE.Matrix4(),turn=new THREE.Quaternion();
  const shaft=new THREE.Vector3(),thumbAim=new THREE.Vector3(),curl=new THREE.Quaternion(),from=new THREE.Vector3();
  let active=false;
  function restore(){
    if(active)for(const {node,before} of tracked)node.quaternion.copy(before);
    active=false;
  }
  function solve(beat:KitchenBeat){
    active=true;
    for(const {node,before,rest} of tracked){before.copy(node.quaternion);node.quaternion.copy(rest);}
    const {tool,weight,side:s}=beat;
    const bare=tool==='salt'||tool==='crock',tongs=tool==='tongs';
    const target=right?beat.right:beat.left;
    shaft.subVectors(beat.tip,target).normalize();
    const roll=tongs?beat.twist-1.445:bare?sign*.24:tool==='spoon'?.31:.28;
    pole.set(sign*s*(bare?.47:.68),-.86,.24*s);
    // A relaxed forearm follows the arc. In two short passes, aim from the
    // solved elbow instead of forcing the hand parallel to the utensil.
    x.set(-sign*s*.28,bare?-.26:.27,-s).normalize();
    for(let i=0;i<3;i++){
      up.set(0,-1,0).applyAxisAngle(x,-roll);
      z.crossVectors(x,up).normalize();y.crossVectors(z,x);
      world.setFromRotationMatrix(m.makeBasis(x,y,z));
      delta.set(bare?.138:.12,bare?.046:.057,sign*.018).applyQuaternion(world);
      goal.copy(target).sub(delta);
      poseLimbAt(player,upper!,lower!,wrist!,goal,pole);
      if(i<2){
        lower!.getWorldPosition(elbow);
        x.subVectors(goal,elbow).normalize();
        x.y=THREE.MathUtils.clamp(x.y,bare?-.72:-.18,bare?.43:.66);
        x.z=s*Math.min(-.42,x.z*s);x.normalize();
        if(tongs)x.lerp(shaft,.37).normalize();
      }
    }
    lower!.getWorldPosition(elbow);
    const fore=wrist!.getWorldPosition(up).sub(elbow).normalize();
    // Project the desired world-space correction onto the actual elbow-to-wrist
    // axis. Rolling around the shaft instead twists the cuff against the hand.
    turn.copy(world).multiply(wrist!.getWorldQuaternion(q).invert());
    const axial=turn.x*fore.x+turn.y*fore.y+turn.z*fore.z;
    const angle=2*Math.atan2(axial,turn.w);
    const twist=Math.atan2(Math.sin(angle),Math.cos(angle));
    const parent=lower!.parent!.getWorldQuaternion(q).invert();
    turn.setFromAxisAngle(fore,THREE.MathUtils.clamp(.78*twist,-1.44,1.44));
    lower!.quaternion.copy(parent.multiply(turn).multiply(lower!.getWorldQuaternion(worldFromElbow)));
    wrist!.quaternion.copy(lower!.getWorldQuaternion(q).invert().multiply(world));
    const force=bare?(right?.52*beat.pinch:.38):tongs?.67+.24*beat.pinch:.84;
    for(const {node,axis,thumb,j} of fingers){
      if(thumb&&!bare){
        // Oppose the fingers. Bring the thumb pad up under the wood, using
        // the fitted joint's own +X direction and a bounded correction.
        thumbAim.copy(target).addScaledVector(shaft,.027);
        if(tongs){
          from.set(-s,0,0).applyAxisAngle(shaft,-beat.twist);
          thumbAim.addScaledVector(from,.044);
        }else thumbAim.add(from.set(-s*.019,-.045,0));
        from.copy(thumbAim).sub(node.getWorldPosition(goal)).normalize()
          .applyQuaternion(node.getWorldQuaternion(q).invert());
        turn.setFromUnitVectors(x.set(1,0,0),from);
        curl.identity().rotateTowards(turn,j===0?.21:.46);
        node.quaternion.multiply(curl);
      }else node.quaternion.multiply(q.setFromAxisAngle(axis,force*(thumb?.49:j===0?.91:1.28)));
    }
    if(weight<1)for(const {node,before} of tracked)node.quaternion.slerp(before,1-weight);
    contact.set(bare?.138:.12,bare?.046:.057,sign*.018).applyQuaternion(wrist!.getWorldQuaternion(q))
      .add(wrist!.getWorldPosition(goal));
    return contact;
  }
  const worldFromElbow=new THREE.Quaternion();
  return {solve,restore};
}
