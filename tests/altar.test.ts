import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {ALTAR_LAYOUT,ALTAR_SITE,ALTAR_STAND,ALTAR_YAW,LETTERS,PRAYER_SECONDS,atAltar} from '../src/content/altar.ts';
import {EXPEDITION_FRESH_FUNGI} from '../src/content/expedition-resources.ts';
import {VISUAL_DAY_SECONDS} from '../src/content/scene-props.ts';
import {WORKSHOP_RULES} from '../src/content/workshop.ts';
import {altarAppearance,offeringChoices,prayerLetter} from '../src/domain/altar.ts';
import {approachInteraction,interactionAccess} from '../src/domain/interaction-access.ts';
import {inventoryTransaction,stackKey} from '../src/domain/inventory.ts';
import {canStand,canWalkSegment,findPath} from '../src/domain/navigation.ts';
import {advanceRitual,beginRitual,cancelRitual} from '../src/domain/ritual.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {sceneAppearanceAt} from '../src/domain/scene-props.ts';
import {createStarterState} from '../src/domain/state.ts';
import {beginWorkshop,advanceWorkshop,cancelWorkshop,validateWorkshop} from '../src/domain/workshop.ts';
import {prepareWorldSave,serializeWorldSave} from '../src/domain/world-save.ts';
import {createAltarCrown} from '../src/scene/altar.ts';
import {Resources} from '../src/scene/resources.ts';
import {makeColliders,makeTrees} from '../src/world/layout.ts';
import {planStoneFoundation} from '../src/world/prop-foundation.ts';
import {heightAt} from '../src/world/surface.ts';

const plate=ALTAR_LAYOUT.basinId;
const offering={itemId:'shelf-mushroom',qualityId:'fine',transport:{kind:'carried'}};
const key=stackKey(offering);
function atPlate(){
  const s=createStarterState();Object.assign(s.player,ALTAR_STAND);s.selected=plate;
  s.inventory=inventoryTransaction(s.inventory,[
    {itemId:'mushroom',qualityId:'ordinary',delta:3},{...offering,delta:1},
  ]);
  return s;
}
async function reload(s:ReturnType<typeof atPlate>){
  const context=createSaveContext();
  const raw=await serializeWorldSave(s,context,{sequence:1,savedAt:0});
  const result=await prepareWorldSave(raw,context);
  if(result.decision!=='restored')throw Error(JSON.stringify(result.diagnostics));
  return result.value;
}

test('an idle shrine leaves the serialized forest appearance unchanged until the player arrives',()=>{
  const s=createStarterState(),forest=sceneAppearanceAt(s.time);
  const appearance=()=>JSON.parse(JSON.stringify({...forest,...altarAppearance(s)}));
  assert.deepEqual(appearance(),forest);
  s.selected=plate;assert.deepEqual(appearance(),forest);
  Object.assign(s.player,ALTAR_STAND);
  assert.equal(appearance().focused,true);
  s.selected=null;assert.deepEqual(appearance(),forest);
});

test('seed, dishes and scroll all lead from spawn to the same traversable uphill face, and back',()=>{
  const s=createStarterState(),colliders=makeColliders(makeTrees());
  const start={x:s.player.x,z:s.player.z};
  assert.ok(canStand(ALTAR_STAND,colliders));
  const base=planStoneFoundation(ALTAR_SITE.x,ALTAR_SITE.z);
  assert.ok(Math.abs(heightAt(ALTAR_STAND.x,ALTAR_STAND.z)-base.levelY)<1);
  assert.ok(Math.sin(ALTAR_YAW)*(ALTAR_STAND.x-base.x)+Math.cos(ALTAR_YAW)*(ALTAR_STAND.z-base.z)>base.radius);
  for(const id of [ALTAR_SITE.id,plate,ALTAR_LAYOUT.oracle.id]){
    s.selected=id;assert.equal(interactionAccess(s,id)?.near,false);
    approachInteraction(s,id,colliders);
    assert.deepEqual(s.route.at(-1),ALTAR_STAND);
    const route=[start,...s.route,...findPath(ALTAR_STAND,start,colliders)];
    assert.deepEqual(route.at(-1),start);
    for(let n=1;n<route.length;n++)assert.ok(canWalkSegment(route[n-1],route[n],colliders));
  }
  Object.assign(s.player,ALTAR_STAND);
  assert.ok(atAltar(s.player)&&interactionAccess(s,plate)?.near);
});

test('prayer has a seasonal reply but never spends stock, advances the draw or loses a prior letter on cancel',async()=>{
  const s=atPlate(),before=structuredClone(s.inventory);
  assert.equal(new Set([0,1,2,3].map(i=>prayerLetter(i*WORKSHOP_RULES.daysPerSeason*VISUAL_DAY_SECONDS))).size,4);
  assert.ok(beginRitual(s,[],'prayer').ok);advanceRitual(s);
  s.time+=PRAYER_SECONDS*.5;
  assert.equal(altarAppearance(s).activity?.progress,.5);
  assert.equal(advanceRitual(s),null);
  s.time+=PRAYER_SECONDS*.5;
  const id=prayerLetter(s.time);
  assert.equal(advanceRitual(s),LETTERS[id].message);assert.equal(advanceRitual(s),null);
  const restored=await reload(s);
  assert.equal(altarAppearance(restored).letter,id);
  assert.ok(beginRitual(restored,[],'prayer').ok);advanceRitual(restored);
  assert.ok(cancelRitual(restored));assert.equal(altarAppearance(restored).letter,id);
  assert.equal(restored.workshop.prayerCount,0);assert.deepEqual(restored.inventory.stacks,before.stacks);
  assert.deepEqual(restored.inventory.instances,before.instances);
  for(const note of [{id:'forged',at:0},{id,at:s.time+1},{id,at:0,amount:1}]){
    assert.throws(()=>validateWorkshop({...s.workshop,altarNote:note},s.time));
  }
});

test('a carried fine fungus is remembered across a save and spent once, independently of the stored mushrooms',async()=>{
  const s=atPlate();
  assert.ok(offeringChoices(s.inventory).some(choice=>choice.key===key));
  beginWorkshop(s,'offering',[],null,key);advanceWorkshop(s);s.time+=.6;
  const restored=await reload(s);
  assert.equal(altarAppearance(restored).activity?.fungus,offering.itemId);
  assert.equal(advanceWorkshop(restored),null);
  // Save restore deliberately starts a new revision counter. Compare the full
  // transaction against the restored inventory, including its current revision.
  const expected=inventoryTransaction(restored.inventory,[{...offering,delta:-1}]);
  restored.time+=WORKSHOP_RULES.offeringSeconds;
  assert.ok(advanceWorkshop(restored));assert.equal(advanceWorkshop(restored),null);
  assert.deepEqual(restored.inventory,expected);
  assert.equal(restored.workshop.prayerCount,1);
  const answer=altarAppearance(restored);assert.equal(answer.activity?.phase,'answered');
  assert.equal(LETTERS[answer.letter!].message,restored.workshop.lastResponse);
  restored.time+=10;restored.selected=ALTAR_LAYOUT.oracle.id;
  const again=await reload(restored);
  assert.equal(altarAppearance(again).letter,answer.letter);assert.equal(altarAppearance(again).activity,undefined);
});

test('cancellation, departure and stale selections leave other stock and the reward sequence untouched',()=>{
  for(const reason of ['cancel','leave','gone']){
    const s=atPlate();beginWorkshop(s,'offering',[],null,key);advanceWorkshop(s);
    if(reason==='cancel')cancelWorkshop(s);
    if(reason==='leave')s.player.x+=2;
    if(reason==='gone')s.inventory=inventoryTransaction(s.inventory,[{...offering,delta:-1}]);
    const before=structuredClone(s.inventory);s.time+=10;advanceWorkshop(s);
    assert.deepEqual(s.inventory,before);assert.equal(s.workshop.job,null);
    assert.equal(s.workshop.altarNote,undefined);assert.equal(s.workshop.prayerCount,0);
  }
  const s=atPlate(),ground={...offering,transport:{kind:'ground',x:-10,z:40}};
  s.inventory=inventoryTransaction(s.inventory,[{...ground,delta:2}]);
  assert.ok(!offeringChoices(s.inventory).some(c=>c.key===stackKey(ground)));
  beginWorkshop(s,'offering',[],null,stackKey(ground));assert.equal(s.workshop.job,null);
});

test('3D hits match the seed, plate and letter; previews share geometry and suppress the occupied lamp',()=>{
  const r=new Resources(),crown=createAltarCrown(r),state=sceneAppearanceAt(0);
  crown.update(0,state,false);crown.group.updateMatrixWorld(true);
  for(const [x,y,id] of [[0,ALTAR_LAYOUT.seed.y,ALTAR_SITE.id],[0,1.2,plate],[ALTAR_LAYOUT.oracle.x,ALTAR_LAYOUT.oracle.y,ALTAR_LAYOUT.oracle.id]] as const){
    const ray=new THREE.Raycaster(new THREE.Vector3(x,y,6),new THREE.Vector3(0,0,-1));
    assert.equal(ray.intersectObjects(crown.hits,true)[0]?.object.userData.propId,id);
  }
  const sample=(fungus:string)=>{
    crown.update(2,{...state,preview:{fungus,original:'vessel.wooden-bowl'}},false);
    const g=(crown.slots[1].children[0].children[0] as THREE.Mesh).geometry;
    assert.ok(g.getAttribute('position').array.every(Number.isFinite));
    assert.equal(crown.slots[2].children.filter(o=>o.visible).length,1);
    assert.ok(crown.stats().triangles<6000);
    return g;
  };
  const first=sample('mushroom');
  for(const id of EXPEDITION_FRESH_FUNGI)sample(id);
  assert.equal(sample('mushroom'),first);
  let released=0;first.addEventListener('dispose',()=>released++);
  r.dispose();r.dispose();assert.equal(released,1);
});
