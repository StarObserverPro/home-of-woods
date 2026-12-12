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
const SIP_SECONDS=2.14;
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
function cupPose(elapsed:number){
  const time=Math.min(elapsed,SIP_SECONDS-elapsed);
  const pickup=smoothstep(time,.025,.58);
  const sip=smoothstep(time,.58,.99);
  const centered=smoothstep(pickup,.28,1);
  const x=lerp(-.325,0,centered);
  const y=lerp(PARK_Y,.385,smoothstep(pickup,0,.69))+.299*sip;
  const z=lerp((.060-SEAT_FRONT)/SCALE,.327,smoothstep(pickup,.14,.85))-.072*sip;
  return {x,y,z,centered,sip};
}
type RestModel=ReturnType<typeof createTrailRestModel>;
type Actor=Pick<ReturnType<typeof createCharacters>,'setReading'|'resetLocomotion'|'seatAmount'|'seated'>;
type Life=Pick<ReturnType<typeof createLifePresentation>,'poseTrailCup'>;

export function createTrailRestPresentation(r:Resources,actor:Actor,life:Life){
  const group=new THREE.Group(),hits=new InteractionRegistry();
  group.name='trail-rest-stops';
  const enamel=r.own(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.45,metalness:.11}));
  function positionCup(stop:RestModel,t:number){
    const pose=cupPose(t);
    stop.mug.position.set(pose.x*SCALE,pose.y*SCALE+SEATED_SKIN_CLEARANCE,pose.z*SCALE+SEAT_FRONT);
    stop.mug.rotation.x=-.64*pose.sip;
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
  let active:RestModel|null=null,elapsed=0,rising=false,leaving=false;
  function reset(){
    if(!active)return;
    positionCup(active,0);
    actor.setReading(false);actor.resetLocomotion();
    active=null;rising=leaving=false;elapsed=0;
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
      active=null;elapsed=0;rising=leaving=false;return;
    }
    const amount=actor.seatAmount();
    if(!rising&&amount>=1){
      const speed=leaving?3:reducedMotion?1.65:1;
      elapsed=Math.min(SIP_SECONDS,elapsed+Math.max(0,Math.min(.1,dt))*speed);
      if(leaving&&elapsed>=SIP_SECONDS)stand();
    }
    const pose=positionCup(active,elapsed);
    life.poseTrailCup(pose,amount);
  }
  function stats(camera:THREE.Camera,width:number,height:number){
    return {
      id:active?.site.id??null,phase:!active?'idle':rising?'rising':leaving?'returning':elapsed>=SIP_SECONDS?'waiting':elapsed>0?'drinking':'sitting',
      elapsed,seatAmount:actor.seatAmount(),sip:active?cupPose(elapsed).sip:0,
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
