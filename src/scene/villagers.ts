import * as THREE from 'three';
import {CHARACTER,VILLAGER_MODELS} from '../content/characters.ts';
import {PASSERS_BY} from '../content/camp-visitors.ts';
import {NPC_VISIT} from '../content/npc-visit.ts';
import {HOME} from '../content/world.ts';
import {canStand,findPath} from '../domain/navigation.ts';
import {scheduledVillager,villagePose,villageRoute,VILLAGE_STAY_SECONDS} from '../domain/village-visit.ts';
import type { GameState } from '../domain/state.ts';
import type { Collider } from '../world/layout.ts';
import {travelAccess} from '../world/regions.ts';
import {travelHeightAt} from '../world/traversal.ts';
import {createFootContactAnchors} from './lighting/foot-contact-anchors.ts';
import {createCharacterLiveliness} from './character-liveliness.ts';
import type { Models } from './models.ts';

const CAMP_STOPS=VILLAGER_MODELS.map(id=>PASSERS_BY[id].stop);
const turn=(a:number,b:number,t:number)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*THREE.MathUtils.smoothstep(t,0,.7);

export function createVillagers(models:Models,colliders:()=>Collider[]){
  const group=new THREE.Group();
  group.name='passing-villagers';
  const createEntry=(id:typeof VILLAGER_MODELS[number])=>{
    const template=models.templates.get(id),clip=models.animations.get(id)?.[0];
    if(!template||!clip)return null;
    const walk=Number(template.userData.np120WalkDuration);
    const idle=Number(template.userData.np120IdleTime);
    const profile=PASSERS_BY[id],scale=profile.scale*CHARACTER.worldScale;
    const stride=Number(template.userData.np120Stride)*scale;
    if(!(walk>0&&stride>0&&idle>=walk&&idle<clip.duration))return null;
    const pivot=new THREE.Group(),actor=models.clone(id);
    pivot.name=id;
    pivot.scale.setScalar(scale);
    actor.rotation.y=-Math.PI/2;
    pivot.add(actor);
    const liveliness=createCharacterLiveliness(actor,{id,frame:pivot});
    const feet=createFootContactAnchors(pivot,{idPrefix:id,toePrefix:'ball'});
    const mixer=new THREE.AnimationMixer(actor);
    const action=mixer.clipAction(clip).play();
    // One clip holds both the stride and the standing key. Share its
    // tracks and blend to the standing pose before turning at the stop.
    const rest=mixer.clipAction(new THREE.AnimationClip('Rest',clip.duration,clip.tracks)).play();
    rest.time=idle;
    pivot.visible=false;
    group.add(pivot);
    return {id,pivot,actor,mixer,action,rest,feet,walk,stride,profile,speed:stride/walk*profile.pace,liveliness};
  };
  // Future local visitor skins may arrive after entry. Instantiate only the
  // scheduled visitor; hidden candidates need neither mixers nor skeletons.
  type Entry=NonNullable<ReturnType<typeof createEntry>>;
  const roster=new Map<string,Entry>();
  let active:Entry|null=null;
  let day=0,moving=false;
  let path:ReturnType<typeof villageRoute>|null=null;
  const hide=()=>{if(active){active.liveliness.reset();active.pivot.visible=false;}active=null;moving=false;};
  return {
    group,
    update(state:GameState,reducedMotion:boolean,seconds=state.time){
      const visit=scheduledVillager(state.time);
      if(!visit||Math.hypot(state.player.x-HOME.x,state.player.z-HOME.z)>40){hide();return;}
      let next=roster.get(visit.model);
      if(!next){
        const created=createEntry(visit.model);
        if(created){roster.set(visit.model,created);next=created;}
      }
      if(!next){hide();return;}
      const access=travelAccess(state),blockers=colliders();
      if(day!==visit.day){
        day=visit.day;
        path=null;
        for(const stop of [next.profile.stop,...CAMP_STOPS.filter(p=>p!==next.profile.stop)]){
          if(!canStand(stop,blockers,undefined,access))continue;
          const points=findPath(NPC_VISIT.entry,stop,blockers,access);
          if(points.length){path=villageRoute([NPC_VISIT.entry,...points]);break;}
        }
      }
      if(!path){hide();return;}
      const pose=villagePose(path,visit.elapsed,next.speed);
      if(!pose||!canStand(pose,blockers,undefined,access)){hide();return;}
      if(active&&active!==next)hide();
      active=next;
      moving=pose.moving;
      next.liveliness.beforeAnimation();
      next.pivot.visible=true;
      next.pivot.position.set(pose.x,travelHeightAt(pose.x,pose.z,access),pose.z);
      const atStop=visit.elapsed-path.length/next.speed;
      const look=next.profile.look;
      const interest=Math.atan2(look.x-pose.x,look.z-pose.z);
      next.pivot.rotation.y=moving?pose.facing:reducedMotion?interest:
        turn(turn(pose.facing,interest,atStop),pose.facing+Math.PI,atStop-VILLAGE_STAY_SECONDS+.7);
      const weight=moving&&!reducedMotion?THREE.MathUtils.smoothstep(Math.abs(path.length-pose.walked),0,.2):0;
      next.action.setEffectiveWeight(weight);next.rest.setEffectiveWeight(1-weight);
      next.action.time=(pose.walked/next.stride%1)*next.walk;
      next.mixer.update(0);
      next.liveliness.update(seconds,reducedMotion,!moving);
    },
    footContacts:()=>active?.feet.update()??[],
    stats:()=>({available:VILLAGER_MODELS.filter(id=>models.templates.has(id)&&models.animations.get(id)?.length),instantiated:roster.size,
      model:active?.id??null,moving,speed:moving?active?.speed:0,scale:active?.pivot.scale.x??null,position:active?.pivot.position.toArray()??null,liveliness:active?.liveliness.stats()??null}),
    dispose(){
      hide();
      for(const entry of roster.values()){
        entry.liveliness.dispose();
        entry.mixer.stopAllAction();entry.mixer.uncacheRoot(entry.actor);
      }
      roster.clear();
      group.removeFromParent();group.clear();
    },
  };
}
