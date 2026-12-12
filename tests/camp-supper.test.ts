import assert from 'node:assert/strict';
import test from 'node:test';
import {Group} from 'three';
import {supperBlockers,supperState,visitSupper} from '../tools/verification/camp-supper-state.ts';
import {createNpcSession} from '../src/app/npc-session.ts';
import {validateWorldSession} from '../src/app/session-upgrade.ts';
import {CAMP_EXIT} from '../src/content/world.ts';
import type {Point} from '../src/content/world.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {HOUSING} from '../src/content/housing.ts';
import {FIRE_TOP_SLOT,findUpgradeProfile} from '../src/content/upgrades.ts';
import {forestStoryForDay} from '../src/content/forest-stories.ts';
import {sceneAppearanceAt} from '../src/domain/scene-props.ts';
import {advanceToEveningStop,readingReason,sleepUntilSunrise} from '../src/domain/day-cycle.ts';
import {advanceFood,consumeMeal,foodSnapshot,heavyLaborAllowed,startMushroomSoup,startOatFlatbread} from '../src/domain/food.ts';
import {detachHousingItem,diningReadingSpot,mountHousingItem,postHousingNote,safeDiningReadingSpot} from '../src/domain/housing.ts';
import {readPost} from '../src/domain/camp-post.ts';
import {inventoryCount} from '../src/domain/inventory.ts';
import {lifeDayAt} from '../src/domain/local-clock.ts';
import {canStand,findPath,move} from '../src/domain/navigation.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import type {GameState} from '../src/domain/state.ts';
import {mountFireTop} from '../src/domain/upgrades.ts';
import {advanceWeather,setWeatherAutomatic} from '../src/domain/weather.ts';
import {serializeWorldSave,prepareWorldSave} from '../src/domain/world-save.ts';
import {createCampExteriors} from '../src/scene/camp-exteriors.ts';
import {createHousingPresentation} from '../src/scene/housing-presentation.ts';
import {Resources} from '../src/scene/resources.ts';
import {makeTrees} from '../src/world/layout.ts';

const trees=makeTrees(),context=createSaveContext(trees);
const fire=CAMP_PROPS.fire.id,box='review-box',bowl='review-bowl';
const blockers=(state:GameState)=>supperBlockers(state,trees)();
const post=(state:GameState)=>readPost(state.inventory.instances!.find(i=>i.instanceId===box)!)!;
const count=(state:GameState,id:string)=>inventoryCount(state.inventory,id);

function enter(state:GameState){
  validateWorldSession(state,context);
  setWeatherAutomatic(state,true);advanceWeather(state);
  assert.ok(canStand(state.player,blockers(state)));
  return state;
}
async function reload(state:GameState){
  const raw=await serializeWorldSave(state,context,{sequence:1,savedAt:1});
  const result=await prepareWorldSave(raw,context);
  assert.equal(result.decision,'restored',result.diagnostics.join(' '));
  const loaded=enter(result.value);
  assert.equal(loaded.selected,state.selected);
  assert.deepEqual(loaded.inventory.instances,state.inventory.instances);
  assert.deepEqual(loaded.food,state.food);
  assert.deepEqual(loaded.npcs,state.npcs);
  return loaded;
}
// Follow real navigation segments without a camera or real-time waits.
function walk(state:GameState,to:Point){
  const colliders=blockers(state),route=findPath(state.player,to,colliders);
  assert.ok(route.length);
  for(const point of route){
    const p=move(state.player,point.x-state.player.x,point.z-state.player.z,colliders);
    assert.ok(Math.hypot(p.x-point.x,p.z-point.z)<1e-5);
    Object.assign(state.player,p);
  }
  assert.ok(Math.hypot(to.x-state.player.x,to.z-state.player.z)<1e-5);
}
function advance(state:GameState,dt:number,session?:ReturnType<typeof createNpcSession>){
  advanceToEveningStop(state,dt);advanceWeather(state);session?.tick(dt);
  return advanceFood(state);
}
function tableScene(t:import('node:test').TestContext){
  const resources=new Resources(),cabin=new Group();
  const homes=createHousingPresentation(resources,cabin);
  const camp=createCampExteriors(resources,new Group(),cabin,new Group());
  t.after(()=>{camp.dispose();homes.dispose();resources.dispose();});
  return {camp,homes,sample(s:GameState){
    homes.update(s);
    camp.update(s.workshop,s.food.cooking,s.time,false,0,s.inventory,id=>homes.object(id));
    return camp.stats();
  }};
}

for(const mode of ['soup','grill'] as const)test(mode+' · resume cooking, finish exactly once, and eat at the saved seat',async t=>{
  const soup=mode==='soup',dish=soup?'forest-soup':'oat-flatbread';
  const state=supperState(mode),stock=count(state,dish),oats=count(state,'food-oats');
  if(soup)startMushroomSoup(state,'food-oats');else startOatFlatbread(state);
  enter(state);
  const {sample,homes}=tableScene(t);
  const job=state.food.cooking!;
  assert.ok(job?.finishWhileStopped);
  assert.equal(advance(state,job.durationSeconds*(soup?.81:.5)),null);
  const before=sample(state);
  assert.ok(soup?before.kitchenWhimsy.cloud:before.kitchenWhimsy.flight>0);
  const loaded=await reload(state);
  assert.deepEqual(sample(loaded).kitchenWhimsy,before.kitchenWhimsy);
  assert.equal(count(loaded,'food-oats'),oats-1);
  const stand=findUpgradeProfile(fire)!.stand,other=soup?'camp-fire:grill':'camp-fire:hook';
  walk(loaded,stand);mountFireTop(loaded,other);
  assert.notEqual(loaded.workshop.mounted[FIRE_TOP_SLOT],other,'cannot replace cookware mid-recipe');
  assert.ok(advance(loaded,job.durationSeconds));
  assert.equal(loaded.time,job.startedAt+job.durationSeconds);
  assert.equal(advance(loaded,1),null);
  assert.equal(count(loaded,dish),stock+1);
  const done=sample(loaded);
  assert.equal(done.cookingSteam.visible||done.grillFood.visible||done.kitchenWhimsy.cloud,false);
  walk(loaded,diningReadingSpot().stand);
  assert.equal(safeDiningReadingSpot(loaded,blockers(loaded)).code,'ready');
  const event=consumeMeal(loaded,dish,soup?bowl:undefined).committed;
  assert.ok(event?.firstMealOfDay);
  if(soup){
    assert.equal(event.curtain?.ownerId,bowl);
    assert.ok(homes.object(event.curtain!.spoonTableId!)?.getObjectByName('prep-wooden-spoon'));
  }else assert.equal(event.curtain,null);
  const after=await reload(loaded);
  assert.equal(advance(after,1),null);
  assert.equal(count(after,dish),stock);assert.equal(after.food.mealsEaten,1);
  assert.ok(foodSnapshot(after).nextDayReady);
  walk(after,stand);mountFireTop(after,other);
  assert.equal(after.workshop.mounted[FIRE_TOP_SLOT],other);
});

test('mail · the courier continues across cooking, carrying the box, remount and reload',async t=>{
  const state=supperState('mail');
  postHousingNote(state,box,'snail:supper');state.time+=22;state.clock.speed=1;
  enter(state);
  const {homes,sample}=tableScene(t);
  sample(state);
  const snail=()=>homes.object(box)!.getObjectByName('post-snail')!;
  const pos=snail().position.clone(),due=post(state).letter!.replyAt!;
  assert.ok(due>state.time);
  postHousingNote(state,box,'open');assert.equal(post(state).last,null);
  detachHousingItem(state,box);sample(state);assert.equal(homes.object(box),null);
  walk(state,diningReadingSpot().stand);state.selected=fire;
  startMushroomSoup(state,'food-oats');
  const loaded=await reload(state);
  assert.equal(post(loaded).letter!.replyAt,due);
  assert.ok(loaded.food.cooking);
  const soup=count(loaded,'forest-soup');
  advance(loaded,Math.max(due-loaded.time,loaded.food.cooking.durationSeconds));
  assert.equal(count(loaded,'forest-soup'),soup+1);
  postHousingNote(loaded,box,'open');assert.equal(post(loaded).last,null);
  walk(loaded,HOUSING.noteBox.stand);mountHousingItem(loaded,box);loaded.selected=box;
  sample(loaded);assert.ok(snail().position.distanceTo(pos)>0);
  assert.ok(homes.object(box)!.getObjectByName('post-envelope')!.visible);
  postHousingNote(loaded,box,'open');
  const opened=await reload(loaded);sample(opened);
  assert.equal(homes.object(box)!.getObjectByName('post-envelope')!.visible,false);
  postHousingNote(opened,box,'open');postHousingNote(opened,box,'snail:home');
  assert.equal(post(opened).last?.topic,'supper');
  assert.equal(post(opened).letter,null);assert.equal(post(opened).round,1);
});

test('story · reopen the firelit reader, turn pages, then sleep without receiving a meal',async t=>{
  const state=await reload(enter(supperState('story')));
  const {camp,sample}=tableScene(t);sample(state);
  const access=safeDiningReadingSpot(state,blockers(state));
  assert.equal(access.code,'ready');assert.equal(readingReason(state),'');
  const story=forestStoryForDay(state.seed,lifeDayAt(state.time),0);
  const burning=sceneAppearanceAt(state.time).fire;
  for(let i=0;i<story.pages.length;i++){
    camp.night.setPage(story.id,i,story.pages.length);
    camp.night.update(.08,true,access.spot!.seat,burning,false);
    const view=camp.night.stats();
    assert.equal(view.story,story.id);assert.ok(view.active&&view.triangles>0);
  }
  assert.equal(camp.night.stats().act,2);
  camp.night.update(0,false,null,burning,false);
  assert.equal(camp.night.stats().active,false);
  walk(state,CAMP_EXIT);sleepUntilSunrise(state,blockers(state));
  const waking=await reload(state);
  assert.equal(waking.dayCycle.nightsSlept,1);
  assert.equal(heavyLaborAllowed(waking.food,waking.time),false);
  assert.equal(waking.food.mealsEaten,0);
});

test('guest · resume an invitation, cook together, serve once and finish the same tale after reload',async()=>{
  let state=await reload(enter(visitSupper()));
  const guest=()=>createNpcSession(state,supperBlockers(state,trees),()=>{});
  let session=guest();
  assert.ok(session.snapshot().near&&session.snapshot().hearth?.atFire);
  assert.ok(session.command('activity',session.snapshot().hearth!.help!.id).ok);
  state=await reload(state);session=guest();
  state.selected=fire;startMushroomSoup(state,'food-oats');
  const normal=state.food.cooking!.durationSeconds;
  advance(state,.25,session);
  const helped=state.food.cooking!.durationSeconds;
  assert.ok(helped<normal);
  state=await reload(state);session=guest();
  advance(state,helped,session);
  state.selected='ridge-neighbour';
  const meal=session.snapshot().hearth!.servings.find(s=>s.label==='菌菇燕麦汤')!;
  const stock=count(state,'forest-soup');
  assert.ok(session.command('activity',meal.id).ok);
  advance(state,.4,session);state=await reload(state);session=guest();
  advance(state,5,session);
  assert.equal(session.command('activity',meal.id).ok,false);
  assert.equal(count(state,'forest-soup'),stock-1);
  assert.equal(state.food.mealsEaten,0);
  assert.ok(session.command('activity',session.snapshot().hearth!.story[0].id).ok);
  const first=session.snapshot();
  assert.equal(first.hearth!.story.length,2);
  state=await reload(state);session=guest();
  assert.equal(session.snapshot().line,first.line);
  assert.ok(session.command('activity',first.hearth!.story[1].id).ok);
  assert.equal(session.command('activity',first.hearth!.story[0].id).ok,false);
  const memories=state.npcs!['ridge-neighbour'].memory.memories;
  for(const topic of ['fan-fire','share-meal','hearth-tale'])assert.equal(memories.filter(m=>m.topic===topic).length,1);
  assert.ok(session.command('goodbye').ok);
  assert.equal(session.sleepReason(),'');
});
