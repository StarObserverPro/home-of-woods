import {TRAIL_RESTS} from '../content/trail-rest.ts';
import type {TrailRest, TrailRestId} from '../content/trail-rest.ts';
import type {Point} from '../content/world.ts';
import type {GameState} from '../domain/state.ts';
import {campWithExpedition,nearCampForestTrail,openCampExpedition} from '../domain/camp-expedition.ts';
import {openTrailRest,trailCampRoute, trailDepartureReason, trailRestAccess, trailRestRoute} from '../domain/trail-rest.ts';
import type {ExpeditionTerrainPrep} from '../scene/forest-expedition-scene.ts';
import type {Collider} from '../world/layout.ts';

export type TrailChoice = 'camp' | 'forest' | 'leave';
export type TrailRestView = {
  id:TrailRestId; name:string; mapId:TrailRest['mapId'];
  phase:'nearby'|'approach'|'resting'|'ready'|'rising'|'preparing';
  campReady:boolean; forestReady:boolean; preparedSteps:number;
};
type TrailView = {
  setTrailRest(id:TrailRestId|null):void;
  trailRestReady():boolean;
  trailRestBusy():boolean;
  resetTrailRest():void;
};
type TerrainFactory = (id:TrailRest['mapId'])=>ExpeditionTerrainPrep;
type Visit = {
  rest:TrailRest;
  phase:Exclude<TrailRestView['phase'],'nearby'>;
  route?:Point[]; factory?:TerrainFactory; terrain?:ExpeditionTerrainPrep;
  elapsed:number; steps:number; cold:boolean;
  choice?:TrailChoice; pending?:AbortController;
};
type Departure =
  | {choice:'camp'; route:Point[]}
  | {choice:'forest'; id:TrailRestId; terrain?:ExpeditionTerrainPrep}
  | {choice:'leave'};

/** Transient preparations belong to one visit. No seat state, queued turn or
 * terrain reference ever enters GameState or the save. The camp loop drives
 * preparation and the scene clock is authoritative for drinking and rising. */
export function createTrailRestSession(
  state:GameState, colliders:()=>Collider[], view:TrailView,
  loadTerrain:(id:TrailRest['mapId'],signal:AbortSignal)=>Promise<TerrainFactory>,
) {
  let visit:Visit|undefined;
  function nearby() {
    return TRAIL_RESTS.find(({stand})=>Math.hypot(stand.x-state.player.x,stand.z-state.player.z)<=2.5);
  }
  function snapshot():TrailRestView|null {
    const rest=visit?.rest??nearby();
    if(!rest)return null;
    const {id,name,mapId}=rest;
    return {id,name,mapId,phase:visit?.phase??'nearby',campReady:!!visit?.route?.length,
      forestReady:!!visit?.terrain?.ready,preparedSteps:visit?.steps??0};
  }
  function locked(){return !!visit&&visit.phase!=='approach';}
  function cancelApproach(){if(visit?.phase==='approach')visit=undefined;}
  function request(id:TrailRestId) {
    const reason=trailDepartureReason(state);
    if(locked()||reason)return reason||'正在歇脚。';
    const {rest}=trailRestAccess(state,id);
    const route=trailRestRoute(state,id,colliders());
    if(!route.length)return '暂时走不到歇脚处。';
    visit={rest,phase:'approach',elapsed:0,steps:0,cold:false};
    state.selected=null;
    state.route=route;
    return '';
  }
  function releaseTerrain(v:Visit) {
    v.pending?.abort();v.pending=undefined;
    v.factory=undefined;
    v.terrain?.dispose();
    v.terrain=undefined;
  }
  function choose(choice:TrailChoice) {
    const v=visit;
    if(!v||v.phase==='approach'||v.phase==='rising')return false;
    if(choice!=='leave'&&(v.phase!=='ready'||(choice==='camp'&&!v.route?.length)))return false;
    if(v.phase!=='preparing')view.setTrailRest(null);
    v.phase='rising';
    v.choice=choice;
    if(choice!=='camp')v.route=undefined;
    if(choice!=='forest')releaseTerrain(v);
    return true;
  }
  function needsTerrain(v:Visit){
    return (!v.choice||v.choice==='forest')&&!v.cold&&!v.terrain?.ready;
  }
  function prepareTerrain(v:Visit,dt:number) {
    if(!v.factory){
      // No work is scheduled off-loop. A missing module may still retry via
      // the normal forest loading screen, which also offers a return path.
      v.elapsed+=Math.min(.1,dt);
      if(v.elapsed>12){v.cold=true;releaseTerrain(v);}
      return;
    }
    try {
      const deadline=performance.now()+2;
      if(!v.terrain){
        v.terrain=v.factory(v.rest.mapId);
        v.pending=undefined; // the candidate now owns both outstanding requests
      }
      for(let i=0;i<12;i++){
        v.steps++;
        if(v.terrain.step()||performance.now()>=deadline)break;
      }
    } catch {
      v.cold=true;
      releaseTerrain(v);
    }
  }
  function advance(dt:number):Departure|undefined {
    const v=visit;
    if(!v)return;
    if(v.phase==='approach'){
      const goal=state.route.at(-1);
      if(state.selected||goal&&Math.hypot(goal.x-v.rest.stand.x,goal.z-v.rest.stand.z)>.01){
        cancelApproach();
        return;
      }
      if(goal)return;
      if(!trailRestAccess(state,v.rest.id).available){cancelApproach();return;}
      state.player.moving=false;
      v.phase='resting';
      view.setTrailRest(v.rest.id);
      // Resolution never starts work itself. Hidden, paused and superseded
      // visits cannot build a map in a completion handler.
      v.pending=new AbortController();
      void loadTerrain(v.rest.mapId,v.pending.signal).then(factory=>{
        if(visit===v&&needsTerrain(v))v.factory=factory;
      },()=>{if(visit===v){v.cold=true;releaseTerrain(v);}});
      return;
    }
    // Prepare on the same frame budget while drinking, deciding, rising or
    // waiting on a slow device. Choosing home cancels this work immediately.
    if(!v.choice&&!v.route)v.route=trailCampRoute(state,v.rest.id,colliders());
    else if(needsTerrain(v))prepareTerrain(v,dt);
    if(!v.choice){
      if(view.trailRestReady())v.phase='ready';
      return;
    }
    if(view.trailRestBusy())return;
    if(needsTerrain(v)){v.phase='preparing';return;}
    visit=undefined;
    if(v.choice==='camp'&&v.route)return {choice:'camp',route:v.route};
    if(v.choice==='forest')return {choice:'forest',id:v.rest.id,terrain:v.terrain};
    return {choice:'leave'};
  }
  function reset() {
    if(visit){visit.route=undefined;releaseTerrain(visit);}
    visit=undefined;
    view.resetTrailRest();
  }
  return {advance,request,choose,reset,cancelApproach,locked,snapshot,nearby,phase:()=>visit?.phase};
}

/** Both entrances checkpoint before switching the live state. A failed save
 * releases the private plot. Failure to reuse a cache after a successful save
 * still leaves a valid trip that can open via the normal cold path. */
export async function commitForestDeparture(
  state:GameState, save:(candidate:GameState)=>Promise<boolean>, id?:TrailRestId,
  terrain?:ExpeditionTerrainPrep,
):Promise<{ok:true;terrain?:ExpeditionTerrainPrep}|{ok:false;reason:string}> {
  try {
    const reason=trailDepartureReason(state);
    if(reason)return {ok:false,reason};
    if(!id&&!nearCampForestTrail(state.player))return {ok:false,reason:'先走到林地小径。'};
    const trip=id?openTrailRest(state,id):openCampExpedition(state);
    const candidate=campWithExpedition(state,trip,true);
    if(!await save(candidate))return {ok:false,reason:'林地行程没能保存，先留在原地。'};
    Object.assign(state,candidate);
    if(terrain?.ready&&terrain.id===trip.activeMapId){
      try{terrain.activate();}catch{return {ok:true};}
      const prepared=terrain;
      terrain=undefined;
      return {ok:true,terrain:prepared};
    }
    return {ok:true};
  } catch {return {ok:false,reason:'林地暂时打不开，先留在原地。'};}
  finally {terrain?.dispose();}
}
