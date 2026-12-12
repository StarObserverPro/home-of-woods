import {CAMP_PROPS} from '../content/scene-props.ts';
import {WORLD} from '../content/world.ts';
import type {AffixTriggerId} from '../content/affix-vfx-library.ts';
import {riverX} from '../world/river.ts';
import {clockBoundary} from './affix-clock.ts';
import {weatherSheltered} from './weather.ts';
type Sample={time:number;x:number;z:number;walking:boolean;rain:number;fire:boolean};
const clockEvents=['time.dawn','time.dusk','time.midnight','season.first-winter'] as const;

/** Ambient transitions only. Never replay an elapsed night or a load into a
 * location. The leave radius is wider, so shuffling at the bank stays quiet. */
export function apparelSignals(){
  let before:Sample|undefined,nearFire=false,nearWater=false;
  let wet=0,cooldown=0;
  const hits:AffixTriggerId[]=[];
  return (next:Sample,seconds:number,reset=false)=>{
    const {x,z,time,rain,walking,fire}=next;
    hits.length=0;
    const hearth=CAMP_PROPS.fire;
    const water=Math.abs(x-riverX(z))<=WORLD.riverHalfWidth+(nearWater?3.6:2.4);
    const warm=Math.hypot(x-hearth.x,z-hearth.z)<=(nearFire?5.4:4.2);
    const dt=Math.max(0,seconds);
    const target=rain>0&&!weatherSheltered(next)?Math.min(1,rain):0;
    wet+=(target-wet)*(1-Math.exp(-dt*(target>wet?.55:warm&&fire?.42:.09)));
    if(Math.abs(target-wet)<.001)wet=target;
    cooldown=Math.max(0,cooldown-dt);
    if(!reset&&before&&time>=before.time){
      if(time>before.time)for(const id of clockEvents){
        const boundary=clockBoundary(id,time,false);
        if(boundary!==null&&boundary>before.time)hits.push(id);
      }
      if(before.rain>0&&rain===0)hits.push('weather.rain-stops');
      if(water&&!nearWater)hits.push('place.riverside');
      if(fire&&warm&&!nearFire)hits.push('place.campfire');
      if(!before.walking&&walking&&cooldown===0){hits.push('player.walk-start');cooldown=4;}
    }
    nearWater=water;nearFire=warm;before=next;
    return {hits,wet};
  };
}
