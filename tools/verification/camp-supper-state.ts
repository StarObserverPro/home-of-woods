/** In-memory review save only. Entry and ordinary new games never import this file. */
import {makeTrees,makeColliders} from '../../src/world/layout.ts';
import {createNpcSession} from '../../src/app/npc-session.ts';
import {forestryColliders} from '../../src/domain/forestry.ts';
import {WOODCRAFT} from '../../src/content/woodcraft.ts';
import {workstationColliders,furnitureColliders} from '../../src/domain/furniture-placement.ts';
import {diningReadingSpot,seatingColliders} from '../../src/domain/housing.ts';
import {createStarterState} from '../../src/domain/state.ts';
import {inventoryTransaction} from '../../src/domain/inventory.ts';
import {findUpgradeProfile,FIRE_TOP_SLOT} from '../../src/content/upgrades.ts';
import {HOUSING} from '../../src/content/housing.ts';
import {CAMP_PROPS} from '../../src/content/scene-props.ts';
import {advanceToEveningStop} from '../../src/domain/day-cycle.ts';
import {trailRestColliders} from '../../src/domain/trail-rest.ts';
import {advanceWeather,createWeather} from '../../src/domain/weather.ts';
import type {GameState} from '../../src/domain/state.ts';
import {ITEMS} from '../../src/content/items.ts';
import {MEAL_CURTAIN_TRAIT_ID,WOODEN_BOWL_ID} from '../../src/content/meal-vessels.ts';
import {canonicalInstances} from '../../src/domain/owned-items.ts';

export function supperState(at:'soup'|'grill'|'mail'|'story'='soup'){
  const state=createStarterState();
  state.time=at==='mail'?64:270;
  state.clock.speed=0;
  state.weather={...createWeather(state.time,state.seed),auto:false};
  const gear=['cabin','cabin:roof','cabin:entry','cabin:windows','cabin:vane','cabin:rain-chain',
    'tent:ropes','tent:canvas','tent:chimes','camp-fire:stones','camp-fire:support','camp-fire:hook',
    'camp-fire:pot','camp-fire:pot-lid','camp-fire:grill','camp-fire:grill-spring','camp-fire:shadow-stage'];
  for(const id of gear){
    const path=findUpgradeProfile(id)!.paths[0];
    if(!state.workshop.blueprints.includes(path.blueprintId))state.workshop.blueprints.push(path.blueprintId);
    state.workshop.upgrades[id]={level:path.toLevel,completedPaths:[path.id],updatedAt:0,
      investments:path.materials.map(m=>({itemId:ITEMS.find(item=>item.typeId===m.typeId)!.itemId,qualityId:'ordinary',quantity:m.quantity}))};
  }
  state.workshop.mounted[FIRE_TOP_SLOT]=at==='grill'?'camp-fire:grill':'camp-fire:hook';
  state.inventory=inventoryTransaction(state.inventory,['food-rice','food-oats','food-beans','mushroom','branch',
    'forest-soup','grain-porridge','oat-flatbread','food-black-bread'].map(itemId=>({itemId,qualityId:'ordinary',delta:6})));
  const base={createdAt:0,rarityId:'common',traits:[]};
  state.inventory.instances=canonicalInstances([...(state.inventory.instances??[]),
    {...base,instanceId:'review-box',definitionId:HOUSING.noteBox.definitionId,blueprintId:'blueprint.note-box',
      location:{kind:'mounted',hostId:HOUSING.noteBox.hostId,slotId:HOUSING.noteBox.slotId},traits:[{id:'housing.snail-post',value:1}]},
    {...base,instanceId:'review-bowl',definitionId:WOODEN_BOWL_ID,blueprintId:'blueprint.wooden-bowl',
      location:{kind:'inventory'},traits:[{id:MEAL_CURTAIN_TRAIT_ID,value:1}]},
    {...base,instanceId:'review-table',definitionId:'furniture.prep-side-table',blueprintId:'blueprint.prep-side-table',
      location:{kind:'world',x:-38.1,z:13.7,rotation:.22}},
  ]);
  state.player={...(at==='mail'?HOUSING.noteBox.stand:diningReadingSpot().stand),facing:Math.PI,moving:false};
  state.selected=at==='mail'?'review-box':CAMP_PROPS.fire.id;
  return state;
}

/** The review camp has no dryer. Include the same trail logs and placed furniture as the player sees. */
export function supperBlockers(state:GameState,trees=makeTrees(state.seed)){
  const base=makeColliders(trees),byId=new Map(trees.map(tree=>[tree.id,tree])),trail=trailRestColliders();
  return ()=>[
    {id:WOODCRAFT.id,x:WOODCRAFT.x,z:WOODCRAFT.z,halfX:WOODCRAFT.halfX+.2,halfZ:WOODCRAFT.halfZ+.2},
    ...forestryColliders(base,byId,state.forestry,state.time),
    ...workstationColliders(),...furnitureColliders(state),...seatingColliders(),...trail,
  ];
}

/** Advance a real guest through an invitation before handing the controls to the reviewer. */
export function visitSupper(){
  const state=supperState('soup');
  state.time=123;state.weather!.updatedAt=state.time;
  state.clock.speed=1;state.selected=null;
  const session=createNpcSession(state,supperBlockers(state),()=>{});
  const visitor=()=>state.npcs!['ridge-neighbour'].visit.active;
  function advance(until:()=>boolean){
    for(let i=0;i<260&&!until();i++){
      advanceToEveningStop(state,.25);advanceWeather(state);session.tick(.25);
    }
    if(!until())throw Error('The supper guest did not arrive');
  }
  advance(()=>visitor()?.phase==='waiting');
  const {x,z}=visitor()!.position;
  state.player={x:x-1.5,z,moving:false,facing:Math.PI/2};
  if(!session.command('activity','neighbour:meal').ok)throw Error('The invitation was declined');
  advance(()=>!!visitor()?.activity?.started);
  state.player={...diningReadingSpot().stand,facing:Math.PI,moving:false};
  state.selected='ridge-neighbour';
  return state;
}
