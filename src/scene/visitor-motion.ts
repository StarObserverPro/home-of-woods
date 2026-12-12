import * as THREE from 'three';
import {SHORT_VISITORS} from '../content/camp-visitors.ts';
import type {GroundHeight} from './character-soles.ts';
import {createCharacterLiveliness} from './character-liveliness.ts';
import {createFootContactAnchors} from './lighting/foot-contact-anchors.ts';
import {poseLimbAt} from './seated-pose.ts';
import type {Models} from './models.ts';

const {clamp,smoothstep}=THREE.MathUtils;
const up=new THREE.Vector3(0,1,0);
const sides=['l','r'] as const;

type Motion={
  seconds:number; reduced:boolean; distance:number; walk:number;
  facing:number; wave:number; lookUp:number; handsFree:boolean; ground:GroundHeight;
};

/** The merchant and neighbour share a short-legged rig, never a live pose.
 * Create at the origin before dressing, so sole anchors sample the original skin. */
export function createVisitorMotion(frame:THREE.Group,body:THREE.Group,models:Models){
  const mixer=new THREE.AnimationMixer(body);
  const clips=models.animations.get('motions')!;
  const need=(name:string)=>{
    const clip=clips.find(c=>c.name===name);
    if(!clip)throw new Error('Missing visitor animation: '+name);
    return clip;
  };
  const wave=need('Waving'),walk=need('Walking_A');
  const feet=createFootContactAnchors(body,{idPrefix:frame.name});
  const life=createCharacterLiveliness(body,{id:frame.name,frame});
  const bone=(name:string)=>body.getObjectByName(name) as THREE.Bone;
  const head=bone('head'),hips=bone('hips');
  // Bake a standing reference on this clone. Untracked joints then stay
  // in idle, including both legs when only the greeting is active.
  mixer.clipAction(need('Idle_A')).play();mixer.setTime(.01);
  const rest: {bone:THREE.Bone;p:THREE.Vector3;q:THREE.Quaternion;s:THREE.Vector3}[]=[];
  body.traverse(b=>{if(b instanceof THREE.Bone)rest.push({bone:b,p:b.position.clone(),q:b.quaternion.clone(),s:b.scale.clone()});});
  mixer.stopAllAction();
  for(const {bone,p,q,s} of rest){bone.position.copy(p);bone.quaternion.copy(q);bone.scale.copy(s);}
  const arms=wave.tracks.filter(t=>/^(upperarm|lowerarm|wrist|hand|head)/.test(t.name));
  const greeting=mixer.clipAction(new THREE.AnimationClip('GuestGreeting',wave.duration,arms)).play();
  const walking=mixer.clipAction(walk).play();
  const stride=frame.scale.x*SHORT_VISITORS.stride;
  const legs=sides.map(side=>{
    const top=bone('upperleg'+side),knee=bone('lowerleg'+side),foot=bone('foot'+side),toe=bone('toes'+side);
    const socket=top.getWorldPosition(new THREE.Vector3()),joint=knee.getWorldPosition(new THREE.Vector3());
    const neutral=foot.getWorldPosition(new THREE.Vector3()),rotation=foot.getWorldQuaternion(new THREE.Quaternion());
    return {top,knee,foot,toe,neutral,rotation,toeRest:toe.quaternion.clone(),
      length:socket.distanceTo(joint)+joint.distanceTo(neutral),target:new THREE.Vector3(),tilt:new THREE.Quaternion()};
  });
  const tracked=[hips,head,...legs.flatMap(l=>[l.top,l.knee,l.foot,l.toe])].map(b=>({b,q:b.quaternion.clone(),p:b.position.clone()}));
  const v=new THREE.Vector3(),hip=new THREE.Vector3(),forward=new THREE.Vector3(),normal=new THREE.Vector3();
  const inv=new THREE.Quaternion(),pitch=new THREE.Quaternion(),right=new THREE.Vector3();
  let last:number|undefined,phase=0,weight=0;
  function restore(){
    life.beforeAnimation();
    for(const {b,q,p} of tracked){b.quaternion.copy(q);b.position.copy(p);}
  }
  function update(m:Motion){
    restore();
    const dt=last===undefined?Infinity:m.seconds-last;
    last=m.seconds;
    const yaw=m.facing-frame.rotation.y;
    const turn=Math.atan2(Math.sin(yaw),Math.cos(yaw));
    frame.rotation.y=m.reduced||dt<0||dt>.45?m.facing:frame.rotation.y+clamp(turn,-dt*5.4,dt*5.4);
    phase=(m.distance/stride)%1;
    weight=m.reduced?0:clamp(m.walk,0,1);
    const waving=!m.reduced&&m.wave>=0&&m.wave<wave.duration;
    greeting.setEffectiveWeight(waving?smoothstep(Math.min(m.wave,wave.duration-m.wave),0,.14):0);
    greeting.time=waving?m.wave:0;
    walking.setEffectiveWeight(weight);walking.time=phase*walk.duration;
    mixer.update(0);
    for(const {b,q,p} of tracked){q.copy(b.quaternion);p.copy(b.position);}
    // Ankle travel during support exactly cancels forward travel. The other
    // boot swings past it without changing either segment's length.
    const sin=Math.sin(frame.rotation.y),cos=Math.cos(frame.rotation.y),scale=frame.scale.x;
    forward.set(sin,0,cos);right.set(cos,0,-sin);
    hips.getWorldPosition(hip);
    let shift=0;
    for(const [i,l] of legs.entries()){
      const t=(phase+i*.5)%1,swing=Math.max(0,2*t-1);
      const step=t<.5?.25-t:-.25*Math.cos(Math.PI*swing);
      const lift=.085*scale*weight*Math.sin(Math.PI*swing)**2;
      const x=frame.position.x+l.neutral.x*cos+(l.neutral.z+step*stride*weight)*sin;
      const z=frame.position.z-l.neutral.x*sin+(l.neutral.z+step*stride*weight)*cos;
      const d=scale*.11;
      const gx=(m.ground(x+d,z)-m.ground(x-d,z))/(2*d),gz=(m.ground(x,z+d)-m.ground(x,z-d))/(2*d);
      normal.set(-gx,1,-gz).normalize();
      l.target.set(x,m.ground(x,z)+.002+lift,z).addScaledVector(normal,l.neutral.y);
      l.tilt.setFromUnitVectors(up,normal).multiply(frame.quaternion).multiply(l.rotation);
      l.top.getWorldPosition(v);
      const reach=Math.sqrt(Math.max(0,(l.length-.001)**2-(v.x-l.target.x)**2-(v.z-l.target.z)**2));
      shift=Math.min(shift,l.target.y+reach-v.y);
    }
    hip.y+=shift;
    hips.position.copy(hips.parent!.worldToLocal(hip));
    for(const l of legs){
      poseLimbAt(frame,l.top,l.knee,l.foot,l.target,forward);
      l.foot.quaternion.copy(l.foot.parent!.getWorldQuaternion(inv).invert().multiply(l.tilt));
      l.toe.quaternion.copy(l.toeRest);
    }
    if(m.lookUp>0&&!m.reduced){
      head.getWorldQuaternion(inv).invert();
      head.quaternion.multiply(pitch.setFromAxisAngle(right.applyQuaternion(inv),-m.lookUp));
    }
    life.update(m.seconds,m.reduced,weight===0&&!waving,m.handsFree&&!waving);
  }
  return {update,feet,life,waveDuration:wave.duration,
    stats:()=>({stride,phase,weight,scale:frame.scale.x,facing:frame.rotation.y}),
    reset(){restore();last=undefined;phase=weight=0;life.reset();},
    dispose(){life.dispose();mixer.stopAllAction();mixer.uncacheRoot(body);}};
}
