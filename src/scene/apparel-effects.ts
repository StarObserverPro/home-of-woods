import * as THREE from 'three';
import {LOW_TIER_AFFIX_CANDIDATES} from '../content/affix-vfx-library.ts';
import {AFFIX_SWATCH_BY_ID} from '../content/affix-vfx-palette.ts';
import {garmentById,type Slot} from '../content/garments.ts';
import {apparelSignals} from '../domain/wardrobe-weather.ts';
import {itemProperties} from '../domain/item-properties.ts';
import type {weatherConditions} from '../domain/weather.ts';
import type {GameState} from '../domain/state.ts';
import type {createFieldWardrobe} from './field-wardrobe.ts';
import type {Resources} from './resources.ts';
import type {WhimsyMode} from '../content/whimsy-display.ts';
import type {CharacterFootContact} from './lighting/character-contact-shadows.ts';
import {createAffixPresentation,type AffixRecipe,type TintTarget} from './affix-presentation.ts';

const channels:Record<TintTarget,Slot>={'upper-body':'top','lower-body':'legs',headwear:'head',footwear:'feet'};
function equippedRecipes(state:GameState){
  const recipes:AffixRecipe[]=[];
  for(const item of state.inventory.instances??[]){
    const g=garmentById.get(item.definitionId);
    if(!g||item.quiet===true||item.location.kind!=='mounted'||item.location.hostId!=='player'||item.location.slotId!==g.slotId)continue;
    for(const trait of itemProperties(item).traits){
      const a=LOW_TIER_AFFIX_CANDIDATES.find(a=>a.id===trait.id);
      if(a&&g.traits.includes(a.id))recipes.push({name:a.name,trigger:a.triggerId,visual:a.visual,colors:a.colorIds.map(id=>AFFIX_SWATCH_BY_ID.get(id)!.hex)});
    }
  }
  return recipes;
}

/** Three reusable channels cover e.g. a dawn, first winter and a step together.
 * Glyphs are in world space and belong only to the outdoor scene. */
export function createApparelEffects(r:Resources,actor:THREE.Object3D,body:THREE.Object3D,feet:()=>readonly CharacterFootContact[],kit:ReturnType<typeof createFieldWardrobe>){
  const signals=apparelSignals(),root=new THREE.Group();
  root.name='衣物微光';
  const pool=Array.from({length:3},()=>createAffixPresentation(r,root));
  const points={head:'head',left:'upperarm_l',right:'upperarm_r',body:'spine_02'} as const;
  const anchors={head:new THREE.Vector3(),left:new THREE.Vector3(),right:new THREE.Vector3(),body:new THREE.Vector3(),
    forward:new THREE.Vector3(),side:new THREE.Vector3(),feet:[] as readonly CharacterFootContact[]};
  const joints=(Object.keys(points) as (keyof typeof points)[]).map(id=>({anchor:anchors[id],bone:body.getObjectByName(points[id])!}));
  const up=new THREE.Vector3(0,1,0);
  const tints:{slot:Slot;color:THREE.Color;amount:number}[]=[];
  let recipes:AffixRecipe[]=[],key='',reset=true;
  let display:WhimsyMode='full';
  let instances:GameState['inventory']['instances'];
  function clear(){for(const channel of pool)channel.clear();}
  function suspend(){reset=true;clear();kit.weather(kit.stats().wet);}
  function update(state:GameState,dt:number,fire:boolean,conditions:ReturnType<typeof weatherConditions>,reduced:boolean,perPixel:number,inspect=false){
    if(instances!==state.inventory.instances){
      instances=state.inventory.instances;
      recipes=equippedRecipes(state);
      const next=recipes.map(a=>a.name).join('/');
      if(key!==next){clear();key=next;}
    }
    // The rendered rain fades asymptotically. Trigger once at the actual end of the shower.
    const {rain}=conditions;
    const {hits,wet}=signals({time:state.time,x:state.player.x,z:state.player.z,walking:state.player.moving,rain,fire},dt,reset||inspect);
    reset=false;
    if(inspect||!actor.visible||display==='off'){if(pool.some(c=>c.active))clear();kit.weather(wet);return;}
    if(hits.length)for(const a of recipes)if(hits.includes(a.trigger))pool.find(c=>!c.active)?.play(a);
    if(!pool.some(c=>c.active)){kit.weather(wet);return;}
    for(const {anchor,bone} of joints)bone.getWorldPosition(anchor);
    anchors.forward.set(0,0,1).transformDirection(actor.matrixWorld);
    anchors.side.crossVectors(up,anchors.forward);
    anchors.feet=feet();
    tints.length=0;
    for(const channel of pool){
      const tint=channel.update(dt,anchors,display==='simple'?'quiet':'full',reduced,perPixel);
      if(tint)tints.push({...tint,amount:tint.amount*(display==='simple'||reduced?.55:1),slot:channels[tint.target]});
    }
    kit.weather(wet,tints.length?tints:undefined);
  }
  function setDisplay(mode:WhimsyMode){
    display=mode;
    if(mode==='off')suspend();
  }
  return {root,update,suspend,setDisplay,stats:()=>pool.filter(c=>c.active).map(c=>c.stats())};
}
