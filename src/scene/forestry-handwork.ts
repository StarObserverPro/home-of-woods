import * as THREE from 'three';
import type {Point} from '../content/world.ts';
import {sawDepth} from './forestry-cut.ts';
import {createExpeditionHandPose} from './expedition-work-pose.ts';
import type {WorkPose} from './forestry-trim.ts';
import type {Resources} from './resources.ts';
import {poseLimbAt} from './seated-pose.ts';

const {Vector3,Quaternion}=THREE;
const position=(joint:THREE.Object3D)=>joint.getWorldPosition(new Vector3());
const rotation=(joint:THREE.Object3D)=>joint.getWorldQuaternion(new Quaternion());
function orient(joint:THREE.Bone,target:THREE.Quaternion){
  joint.quaternion.copy(rotation(joint.parent!).invert().multiply(target));
}
const handle=new Vector3(-.705,.22,0);

/** Tool coordinates in world metres: +X along the stroke, +Y away from the teeth.
 * The whole rigid frame turns onto its side for the back cut. */
function bowSaw(r:Resources){
  const saw=new THREE.Group();saw.name='forestry-bow-saw';saw.visible=false;
  function mesh(name:string,make:()=>THREE.BufferGeometry,color:string,roughness=.66){
    const part=new THREE.Mesh(r.geometry('forestry-saw-'+name,make),r.material(color,roughness));
    part.name='saw-'+name;part.castShadow=true;saw.add(part);return part;
  }
  mesh('blade',()=>{
    const strip=new THREE.Shape();strip.moveTo(-.7,.067);strip.lineTo(-.7,.019);
    for(let i=0;i<40;i++){
      strip.lineTo(-.7+.035*(i+.5),0);
      strip.lineTo(-.7+.035*(i+1),.019);
    }
    strip.lineTo(.7,.067);strip.closePath();
    return new THREE.ExtrudeGeometry(strip,{depth:.014,bevelEnabled:false}).translate(0,0,-.007);
  },'#c3ccd3',.37);
  mesh('bow',()=>{
    const rail=[[-.705,.034],[-.705,.32],[-.645,.416],[-.48,.48],[.48,.48],[.64,.411],[.705,.034]];
    const curve=new THREE.CatmullRomCurve3(rail.map(([x,y])=>new Vector3(x,y,0)));
    return new THREE.TubeGeometry(curve,32,.028,8,false);
  },'#b0492d');
  mesh('grip',()=>new THREE.CylinderGeometry(.043,.046,.225,10),'#6e3f25').position.copy(handle);
  for(const x of [-.705,.705]){
    mesh('pin',()=>new THREE.CylinderGeometry(.033,.033,.077,8).rotateX(Math.PI/2),'#d9b77f',.44).position.set(x,.043,0);
  }
  return saw;
}

/** Take the low cuts on bent legs. Preserve each ankle contact from the terrain
 * solver. The free palm braces the outside thigh and never reaches over the teeth. */
export function createForestrySaw(r:Resources,frame:THREE.Group,body:THREE.Object3D,native:boolean){
  const saw=bowSaw(r);frame.add(saw);
  const hands=createExpeditionHandPose(frame,body,native);
  const bones=new Map<string,THREE.Bone>();
  body.traverse(b=>{if(b instanceof THREE.Bone)bones.set(b.name.replaceAll('.',''),b);});
  const hip=bones.get(native?'Pelvis':'hips')!,spine=bones.get(native?'spine_01':'spine')!,head=bones.get('head')!;
  const legs=(['l','r'] as const).map(side=>({
    side,thigh:bones.get((native?'thigh_':'upperleg')+side)!,knee:bones.get((native?'calf_':'lowerleg')+side)!,
    foot:bones.get((native?'foot_':'foot')+side)!,shoulder:bones.get((native?'upperarm_':'upperarm')+side)!,
  }));
  const saved=[hip,spine,head,...legs.flatMap(leg=>[leg.thigh,leg.knee,leg.foot])]
    .map(bone=>({bone,point:new Vector3(),q:new Quaternion()}));
  let posed=false,working:'l'|'r'='l',stage:'saw'|'buck'='saw',slide=0;
  const toothPosition=new Vector3(),grip=new Vector3();

  function restore(){
    saw.visible=false;
    if(!posed)return;
    hands.restore();
    for(const {bone,point,q} of saved){bone.position.copy(point);bone.quaternion.copy(q);}
    posed=false;
  }
  function place(work:WorkPose,dir:Point,reduced:boolean){
    const {blade,side,phase,progress}=work;
    stage=work.stance==='buck'?'buck':'saw';
    working=side>0?'l':'r';
    const across=new Vector3(dir.z*side,0,-dir.x*side);
    const out=stage==='saw'?new Vector3(-dir.x,0,-dir.z):new Vector3(0,1,0);
    const depth=sawDepth(progress);
    toothPosition.set(blade.x,blade.y,blade.z).addScaledVector(out,
      blade.radius*(stage==='saw'?.98-1.03*depth:-1.9*depth));
    slide=reduced?0:-.165*Math.cos(phase*2*Math.PI);
    const pose=new THREE.Matrix4().makeBasis(across,out,new Vector3().crossVectors(across,out))
      .setPosition(toothPosition.clone().addScaledVector(across,slide));
    frame.updateWorldMatrix(true,false);
    pose.premultiply(frame.matrixWorld.clone().invert()).decompose(saw.position,saw.quaternion,saw.scale);
    saw.visible=true;
    saw.localToWorld(grip.copy(handle));
    return toothPosition;
  }

  function present(groundAt?: (x:number,z:number)=>number){
    if(!saw.visible||posed)return;
    posed=true;
    for(const {bone,point,q} of saved){point.copy(bone.position);q.copy(bone.quaternion);}
    const actor=rotation(frame),lateral=new Vector3(1,0,0).applyQuaternion(actor);
    const pitch=(joint:THREE.Bone,angle:number)=>orient(joint,rotation(joint).premultiply(new Quaternion().setFromAxisAngle(lateral,angle)));
    const planted=legs.map(({foot,side})=>{
      const point=position(foot);
      if(stage==='buck'&&side===working){
        // Keep the leading boot outside the return stroke, including uphill toes.
        const forward=new Vector3(0,0,1).applyQuaternion(actor);
        const along=point.clone().sub(position(frame)).dot(forward);
        const y=groundAt?.(point.x,point.z);
        point.addScaledVector(forward,-.23-along);
        if(groundAt&&y!==undefined)point.y+=groundAt(point.x,point.z)-y;
      }
      return {point,q:rotation(foot)};
    });
    const drive=legs.find(leg=>leg.side===working)!,brace=legs.find(leg=>leg.side!==working)!;
    const height=position(drive.shoulder).y-grip.y;
    const low=THREE.MathUtils.smoothstep(height,.44,1.48);
    const angle=.12+.91*low+.41*slide;
    pitch(hip,angle*.62);pitch(spine,angle*.38);pitch(head,-angle*.44);
    const drop=Math.max(0,position(drive.shoulder).y-grip.y-.51);
    const shift=new Vector3(0,-drop,-.145*low+.23*slide).applyQuaternion(actor);
    hip.position.copy(hip.parent!.worldToLocal(position(hip).add(shift)));
    for(const [i,leg] of legs.entries()){
      const pole=new Vector3((leg.side==='l'?1:-1)*(leg===drive?1.35:.61),0,1).applyQuaternion(actor);
      poseLimbAt(frame,leg.thigh,leg.knee,leg.foot,planted[i].point,pole);
      orient(leg.foot,planted[i].q);
    }
    const support=position(brace.thigh).lerp(position(brace.knee),.2+.58*low)
      .add(new Vector3(brace.side==='l'?.11:-.11,.12,.07).applyQuaternion(actor));
    hands.apply({name:stage,hands:{
      [working]:{point:grip,weight:1},[brace.side]:{point:support,weight:1},
    }});
  }
  function stats(){
    if(!saw.visible)return null;
    const gaps=hands.stats();
    return {stage,working,slide,toothPosition:toothPosition.toArray(),
      gripGap:gaps[working],freeHandGap:gaps[working==='l'?'r':'l']};
  }
  return {visible:()=>saw.visible,gripHand:()=>saw.visible?working:undefined,place,present,restore,stats};
}

/** A short gathering loop links the right palm to the pole being drawn in. Its
 * moving end follows the wood, including the varying taper and ground slope. */
export function createGatheringLine(r:Resources,frame:THREE.Group,body:THREE.Object3D,native:boolean){
  const hand=body.getObjectByName(native?'J01-hand-contact-r':'handslotr')!;
  const line=new THREE.Group();line.name='forestry-gathering-line';line.visible=false;frame.add(line);
  const fibre=r.material('#e0b574',.94);
  const strand=new THREE.Mesh(r.geometry('gathering-line',()=>new THREE.CylinderGeometry(1,1,1,6)),fibre);
  const loop=new THREE.Mesh(r.geometry('gathering-loop',()=>new THREE.TorusGeometry(1,.13,5,16).rotateX(Math.PI/2)),fibre);
  line.add(strand,loop);
  const up=new Vector3(0,1,0),end=new Vector3(),start=new Vector3(),direction=new Vector3(),axis=new Vector3();
  let pole:THREE.Object3D|undefined;
  function present(){
    if(!pole)return;
    line.visible=true;
    frame.worldToLocal(hand.getWorldPosition(start));
    frame.worldToLocal(pole.getWorldPosition(end));
    const scale=frame.getWorldScale(direction).x,radius=pole.getWorldScale(direction).x/scale;
    loop.position.copy(end);loop.scale.setScalar(radius*1.09);
    loop.quaternion.copy(rotation(frame).invert().multiply(rotation(pole)));
    axis.copy(up).applyQuaternion(loop.quaternion);
    direction.subVectors(start,end);
    end.addScaledVector(direction.addScaledVector(axis,-direction.dot(axis)).normalize(),radius);
    strand.position.lerpVectors(start,end,.5);
    const length=direction.subVectors(start,end).length();
    strand.scale.set(.014/scale,length,.014/scale);
    strand.quaternion.setFromUnitVectors(up,direction.normalize());
  }
  return {
    reset(){line.visible=false;pole=undefined;},
    take(branches?:THREE.Object3D){pole=branches?.getObjectByName('ground-trimmed-pole');},
    holding:()=>!!pole,present,
  };
}
