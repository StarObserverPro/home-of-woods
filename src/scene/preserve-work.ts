import * as THREE from 'three';
import {WORK_SHELF,preserveRecipe} from '../content/preserves.ts';
import type {PreserveJob} from '../domain/food.ts';
import {turnSapProfile} from './expedition-sap-geometry.ts';
import type {Resources} from './resources.ts';

const {smoothstep:ramp,lerp}=THREE.MathUtils;
const {top,z}=WORK_SHELF;
const point=(x:number,h:number,d:number)=>new THREE.Vector3(x,top+h,z+d);
const mouth=point(-.031,.332,.025),rest=point(-.398,0,.09);
const pick=(i:number)=>point(.30+i*.112,.09,.137-i*.078);

/** Rack-local metres. Hand and prop positions are evaluated from the same
 * saveable clock, including when inspecting an unattended sealed crock. */
export function shelfMotion(job:PreserveJob,time:number,reduced:boolean,attended:boolean){
  const p=THREE.MathUtils.clamp((time-job.startedAt)/preserveRecipe(job.kind)!.work,0,1);
  const work=ramp(p,.045,.148)*(1-ramp(p,.90,.992));
  const salt=job.kind==='salt';
  const phase=ramp(p,.15,.85)*Math.PI*10;
  const scrub=attended&&!reduced?Math.sin(phase)*work:0;
  const cap=point(.042+scrub*.137,.181+.013*scrub*scrub,.09+.026*scrub);
  const raise=ramp(p,.655,.717),carry=ramp(p,.716,.817),lower=ramp(p,.816,.892);
  const lid=rest.clone().lerp(mouth,carry);
  lid.y=top+.348*raise+.083*(raise-lower)-.016*lower;
  if(!attended)lid.copy(p>=.89?mouth:rest);
  const portions=[0,1].map(i=>{
    const t=ramp(p,.144+i*.26,.317+i*.26);
    const spot=pick(i);
    if(t>=1)return null;
    if(!attended||!t)return spot;
    const v=spot.lerp(mouth,ramp(t,.20,.72));
    v.y=top+.09+.356*ramp(t,.015,.36)-.17*ramp(t,.755,.99);
    return v;
  });
  const right=cap.clone();right.y+=.076;
  const left=point(-.259,.209,.198);
  if(!salt){
    const i=p<.317?0:1,fruit=portions[i];
    right.copy(fruit??mouth);
    right.y=Math.max(right.y,top+(right.x<.20?.339:.07))+.061;
    if(i===1){
      const back=ramp(p,.317,.401);
      right.lerp(mouth,1-back);right.y+=.068*(1-back)+.166*Math.sin(Math.PI*back);
    }
    right.lerp(point(.185,.281,.167),ramp(p,.590,.705));
    left.set(-.199,top+.265,z+.113);
    const grip=lid.clone();grip.y+=.103;
    left.lerp(grip,ramp(p,.567,.655));
    left.y+=.083*Math.sin(Math.PI*ramp(p,.567,.655));
  }
  return {right,left,weight:work,p,cap,scrub,lid,portions,salt};
}

export function createShelfWork(r:Resources,frame:THREE.Group){
  const root=new THREE.Group(),saltPan=new THREE.Group(),fruitPot=new THREE.Group();
  frame.add(root);root.add(saltPan,fruitPot);root.visible=false;
  const make=(parent:THREE.Group,name:string,g:THREE.BufferGeometry,color:string)=>{
    const m=new THREE.Mesh(r.own(g),r.material(color,.78));
    m.castShadow=m.receiveShadow=true;m.name=name;parent.add(m);return m;
  };
  const basin=make(saltPan,'salt-basin',turnSapProfile([[0,0],[.222,0],[.345,.168],[.346,.191],[.321,.191],[.208,.036],[0,.036]],12),'#b06b38');
  basin.position.copy(point(0,0,0));
  const salt=make(saltPan,'coarse-salt',turnSapProfile([[.307,.145],[.24,.164],[.12,.153],[0,.158]],14),'#f6eade');
  salt.position.copy(basin.position);
  const grains=r.own(new THREE.InstancedMesh(r.own(new THREE.OctahedronGeometry(1)),r.material('#fff9ed',.8),36));
  grains.name='salt-grains';saltPan.add(grains);
  const grain=new THREE.Object3D();
  const cap=new THREE.Group();saltPan.add(cap);
  make(cap,'rubbed-cap',turnSapProfile([[0,-.028],[.098,-.021],[.102,.001],[.081,.034],[.041,.056],[0,.061]],9,.87),'#ac4b1e');
  make(cap,'rubbed-stem',turnSapProfile([[0,.048],[.034,.041],[.028,.098],[0,.1]],7),'#f0d098');
  const resting=cap.clone();resting.position.copy(point(-.122,.185,-.12));resting.rotation.z=.68;
  resting.scale.setScalar(.81);resting.children[0].name='salted-cap';resting.children[1].name='salted-stem';saltPan.add(resting);
  const crock=make(fruitPot,'fruit-crock',turnSapProfile([[0,0],[.126,0],[.154,.041],[.179,.197],[.129,.281],
    [.126,.298],[.144,.309],[.144,.332],[.104,.332],[.104,.287],[.144,.183],[.118,.052],[0,.052]],12),'#964324');
  crock.position.copy(point(mouth.x,0,.025));
  for(const h of [.177,.214]){
    const band=make(fruitPot,'glaze-band',new THREE.TorusGeometry(.177,.007,4,12).rotateX(Math.PI/2),'#f6b664');
    band.position.copy(crock.position);band.position.y+=h;
  }
  const lid=make(fruitPot,'crock-lid',turnSapProfile([[0,0],[.151,0],[.153,.021],[.056,.052],[.032,.055],[.044,.091],[.03,.105],[0,.105]],12),'#b76832');
  make(fruitPot,'fruit-dish',turnSapProfile([[0,0],[.122,0],[.167,.062],[.154,.064],[.114,.019],[0,.019]],10),'#d5975a').position.copy(point(.355,0,.107));
  const berry=r.own(new THREE.DodecahedronGeometry(.036));
  const fruit=[0,1].map(i=>{
    const group=new THREE.Group();fruitPot.add(group);
    for(let j=0;j<5;j++){
      const m=new THREE.Mesh(berry,r.material(['#b93433','#652144','#e66538'][(j+i)%3],.7));
      m.position.set(j===4?0:.043*Math.cos(j*1.57),j===4?.026:-.022,j===4?0:.043*Math.sin(j*1.57));group.add(m);
    }
    return group;
  });
  const fill=make(fruitPot,'crock-fill',new THREE.CylinderGeometry(.103,.104,.025,10),'#8a2330');
  let sealed:PreserveJob|undefined;
  return (job:PreserveJob|undefined,time:number,reduced:boolean,attended:boolean)=>{
    root.visible=!!job;
    if(!job||sealed===job)return;
    sealed=job.kind==='ferment'&&time>=job.startedAt+preserveRecipe(job.kind)!.work?job:undefined;
    const s=shelfMotion(job,time,reduced,attended);
    saltPan.visible=s.salt;fruitPot.visible=!s.salt;
    if(s.salt){
      cap.position.copy(s.cap);cap.rotation.z=-s.scrub*.33;
      for(let i=0;i<grains.count;i++){
        const angle=i*2.4,d=Math.sqrt((i+.5)/grains.count)*.278;
        const x=d*Math.cos(angle),dz=d*Math.sin(angle);
        const trail=Math.max(0,1-Math.hypot(x-s.cap.x,dz+z-s.cap.z)/.145)*s.scrub;
        grain.position.set(x+trail*.056,top+.161+Math.abs(trail)*.055,z+dz);
        grain.scale.setScalar(.009+i%4*.003);grain.rotation.y=angle;
        grain.updateMatrix();grains.setMatrixAt(i,grain.matrix);
      }
      grains.instanceMatrix.needsUpdate=true;
    }else{
      for(const [i,m] of fruit.entries()){
        const spot=s.portions[i];m.visible=!!spot;if(spot)m.position.copy(spot);
      }
      fill.position.copy(mouth);fill.position.y-=lerp(.17,.057,ramp(s.p,.315,.593));
      lid.position.copy(s.lid);
    }
  };
}
