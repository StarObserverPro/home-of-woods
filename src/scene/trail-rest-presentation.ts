import * as THREE from 'three';
import {CHARACTER} from '../content/characters.ts';
import {TRAIL_RESTS} from '../content/trail-rest.ts';
import type {TrailRestId} from '../content/trail-rest.ts';
import type {createCharacters} from './characters.ts';
import {InteractionRegistry} from './interaction-registry.ts';
import type {createLifePresentation} from './life-presentation.ts';
import type {Resources} from './resources.ts';
import {SEATED_SKIN_CLEARANCE} from './seated-pose.ts';
import {createTrailRestModel,MUG_HALF_HEIGHT,SEAT_FRONT} from './trail-rest-model.ts';

const {lerp,smoothstep}=THREE.MathUtils;
const SIP_SECONDS=2.84;
const SCALE=CHARACTER.worldScale;
const MUG_SCALE=.9;
const PARK_Y=MUG_HALF_HEIGHT*MUG_SCALE-SEATED_SKIN_CLEARANCE/SCALE;

/** Camera clearance keeps the eye looking at least 1.5 units above ground.
 * Shift the film window to keep boots and log above the route controls.
 * The two ends of the log take extra horizontal room on a portrait phone. */
export function trailRestFraming(facing:number,width:number,height:number,mobile:boolean){
  return {
    yaw:facing-.57,elevation:.19,
    distance:mobile?Math.max(6.5,2.95*height/Math.max(1,width)):5.95+Math.max(0,585-height)*.007,
    offsetX:mobile?-.05*height:0,
    offsetY:THREE.MathUtils.clamp(155-.04*height,.125*height,.32*height),
  };
}

/** All positions are in player space. Lift clear of the slab before swinging
 * the mug over the knees. The return follows the same arc, including cancel. */
export type TrailCupPose=ReturnType<typeof cupPose>;
function cupPose(elapsed:number,waiting=0){
  const time=Math.min(elapsed,SIP_SECONDS-elapsed);
  const reach=smoothstep(time,.015,.395);
  const lift=smoothstep(time,.407,.895);
  const centered=smoothstep(time,.54,.943);
  const support=smoothstep(time,.68,.958);
  const sip=smoothstep(time,.955,1.342);
  const x=lerp(-.267,0,centered);
  const y=lerp(PARK_Y,.384,smoothstep(time,.404,.812))+.300*sip;
  const z=lerp((.074-SEAT_FRONT)/SCALE,.327,smoothstep(time,.46,.909))-.072*sip;
  const wait=smoothstep(waiting,0,.84);
  const t=waiting%19;
  const glance=(at:number,length:number)=>smoothstep(t,at,at+.79)*(1-smoothstep(t,at+length,at+length+1.18));
  const look=.31*glance(1.22,1.57)-.21*glance(8.43,2.22)+.19*glance(15.64,.93);
  const breathe=wait*(.82*Math.sin(waiting*1.63)+.18*Math.sin(waiting*2.82));
  const shift=glance(3.89,2.50)-.66*glance(12.46,2.31);
  return {x,y,z,centered,lift,reach,support,sip,tilt:.64*sip,wait,look,breathe,shift};
}
type RestModel=ReturnType<typeof createTrailRestModel>;
type Actor=Pick<ReturnType<typeof createCharacters>,'setReading'|'setTrailPose'|'resetLocomotion'|'seatAmount'|'seated'>;
type Life=Pick<ReturnType<typeof createLifePresentation>,'poseTrailCup'>;

export function createTrailRestPresentation(r:Resources,actor:Actor,life:Life){
  const group=new THREE.Group(),hits=new InteractionRegistry();
  group.name='trail-rest-stops';
  const enamel=r.own(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.45,metalness:.11}));
  function positionCup(stop:RestModel,t:number,waiting=0){
    const pose=cupPose(t,waiting);
    stop.mug.position.set(pose.x*SCALE,pose.y*SCALE+SEATED_SKIN_CLEARANCE,pose.z*SCALE+SEAT_FRONT);
    stop.mug.rotation.x=-pose.tilt;
    return pose;
  }
  const stops=TRAIL_RESTS.map(site=>{
    const model=createTrailRestModel(r,site,enamel);
    model.mug.scale.setScalar(SCALE*MUG_SCALE);
    positionCup(model,0);
    hits.register(model.root,model.root.name);
    group.add(model.root);
    return model;
  });
  let active:RestModel|null=null,elapsed=0,waiting=0,rising=false,leaving=false;
  function reset(){
    if(!active)return;
    positionCup(active,0);
    actor.setReading(false);actor.resetLocomotion();
    active=null;rising=leaving=false;elapsed=waiting=0;actor.setTrailPose(undefined);
  }
  function stand(){
    rising=true;actor.setReading(false);
  }
  function set(id:TrailRestId|null){
    if(id===null){
      if(!active||leaving)return;
      leaving=true;
      if(elapsed<=0||elapsed>=SIP_SECONDS)stand();
      else elapsed=Math.max(elapsed,SIP_SECONDS-elapsed);
      return;
    }
    if(id===active?.site.id&&!leaving)return;
    reset();
    active=stops.find(stop=>stop.site.id===id)!;
    actor.setReading(true,active.contact);
  }
  function update(dt:number,reducedMotion:boolean){
    if(!active)return;
    if(rising&&!actor.seated()){
      active=null;elapsed=waiting=0;rising=leaving=false;actor.setTrailPose(undefined);return;
    }
    const amount=actor.seatAmount();
    if(!rising&&amount>=1){
      if(reducedMotion)waiting=0;
      else if(elapsed>=SIP_SECONDS)waiting+=Math.max(0,Math.min(.1,dt));
      const speed=leaving?3:reducedMotion?1.65:1;
      elapsed=Math.min(SIP_SECONDS,elapsed+Math.max(0,Math.min(.1,dt))*speed);
      if(leaving&&elapsed>=SIP_SECONDS)stand();
    }
    const pose=positionCup(active,elapsed,waiting);
    actor.setTrailPose(pose);
    life.poseTrailCup(pose,amount);
  }
  function stats(camera:THREE.Camera,width:number,height:number){
    return {
      id:active?.site.id??null,phase:!active?'idle':rising?'rising':leaving?'returning':elapsed>=SIP_SECONDS?'waiting':elapsed>0?'drinking':'sitting',
      elapsed,waiting,seatAmount:actor.seatAmount(),sip:active?cupPose(elapsed).sip:0,
      stops:stops.map(({site,root,mug})=>{
        const p=root.localToWorld(new THREE.Vector3(.12,-.07,.19)).project(camera);
        return {id:site.id,hit:root.name,seat:root.position.toArray(),mug:mug.getWorldPosition(new THREE.Vector3()).toArray(),
          screen:{x:(1+p.x)*width/2,y:(1-p.y)*height/2,visible:Math.abs(p.x)<1&&Math.abs(p.y)<1&&Math.abs(p.z)<1}};
      }),
    };
  }
  return {
    group,hits,set,reset,update,stats,
    busy:()=>active!==null,ready:()=>!!active&&!leaving&&elapsed>=SIP_SECONDS,
    current:()=>active?.site??null,
    point:(hit:string)=>stops.find(stop=>stop.root.name===hit)?.site.seat,
    dispose(){reset();hits.clear();group.removeFromParent();group.clear();},
  };
}
