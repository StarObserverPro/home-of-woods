import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {supperState} from '../tools/verification/camp-supper-state.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {CAMP_POST} from '../src/content/camp-post.ts';
import {GRILL_SPRING,POT_LID} from '../src/content/kitchen-whimsy.ts';
import {CABIN} from '../src/content/world.ts';
import {CABIN_EXTERIOR} from '../src/content/cabin.ts';
import {WOODCRAFT} from '../src/content/woodcraft.ts';
import type {WhimsyMode} from '../src/content/whimsy-display.ts';
import {heightAt} from '../src/world/surface.ts';
import {consumeMeal,startGrainPorridge,startMushroomSoup,startOatFlatbread} from '../src/domain/food.ts';
import {diningReadingSpot,postHousingNote} from '../src/domain/housing.ts';
import {mountFireTop} from '../src/domain/upgrades.ts';
import {findUpgradeProfile} from '../src/content/upgrades.ts';
import {Resources} from '../src/scene/resources.ts';
import {createCampExteriors} from '../src/scene/camp-exteriors.ts';
import {createCabinEaves} from '../src/scene/cabin/eaves.ts';
import {createHousingPresentation} from '../src/scene/housing-presentation.ts';
import {createLifePresentation} from '../src/scene/life-presentation.ts';
import {createRailFireflies} from '../src/scene/rail-fireflies.ts';

// Upper bound for these *additions* in one colour pass, before camera
// culling. Count instances, draw ranges, material groups and double passes.
// No shadow map, reflection, GPU time or full-valley frame-rate inference.
function addedWork(roots:THREE.Object3D[]){
  let objects=0,draws=0,triangles=0;
  for(const root of roots){
    root.traverse(()=>objects++);
    for(let p=root.parent;p;p=p.parent)assert.ok(p.visible||!root.visible,'hidden host should disable its fitting');
    root.traverseVisible(node=>{
      assert.ok(!(node instanceof THREE.Light),'local effects must not add lights');
      if(!(node instanceof THREE.Mesh))return;
      const g=node.geometry,lo=g.drawRange.start;
      const hi=Math.min(g.index?.count??g.attributes.position.count,lo+g.drawRange.count);
      const instances=node instanceof THREE.InstancedMesh?node.count:1;
      const count=(material:THREE.Material,start:number,end:number)=>{
        const n=Math.min(hi,end)-Math.max(start,lo);
        if(!instances||!material.visible||n<=0)return;
        const passes=material.transparent&&material.side===THREE.DoubleSide&&!material.forceSinglePass?2:1;
        draws+=passes;triangles+=passes*instances*n/3;
      };
      if(Array.isArray(node.material)){
        for(const group of g.groups)count(node.material[group.materialIndex!],group.start,group.start+group.count);
      }else count(node.material,lo,hi);
    });
  }
  return {objects,draws,triangles};
}

test('shared supper effects fit one bounded set of meshes through repeated cooking, reading and meal switches',t=>{
  const r=new Resources(),cabin=new THREE.Group(),fire=new THREE.Group(),tent=new THREE.Group(),actor=new THREE.Group();
  cabin.position.set(CABIN.x,heightAt(CABIN.x,CABIN.z),CABIN.z);cabin.scale.setScalar(CABIN_EXTERIOR.scale);
  const hearth=CAMP_PROPS.fire;
  fire.position.set(hearth.x,heightAt(hearth.x,hearth.z),hearth.z);
  const views=createCampExteriors(r,tent,cabin,fire),stage=views.night,eaves=createCabinEaves(r,cabin);
  const housing=createHousingPresentation(r,cabin),life=createLifePresentation(r,actor);
  const rail=createRailFireflies(r,heightAt(WOODCRAFT.x,WOODCRAFT.z));
  const camera=fire.position.clone().add(new THREE.Vector3(3,5,-4));
  const weather={wetness:.6,rain:.2,snowfall:0,snow:0,wind:.63,warmth:.6};
  // A letter leaves the cabin, then the player returns to the fire. Fork
  // three legitimate jobs so no sample needs two cooking slots or two seats.
  const home=supperState('mail'),seat=diningReadingSpot();
  home.time=270;
  assert.match(postHousingNote(home,'review-box','snail:supper'),/出发/);
  home.time+=CAMP_POST.snailSeconds*.5;home.selected=hearth.id;
  Object.assign(home.player,seat.stand);
  const soup=structuredClone(home),book=structuredClone(home),grill=structuredClone(home);
  startMushroomSoup(soup,'food-oats');startGrainPorridge(book,'food-oats');
  Object.assign(grill.player,findUpgradeProfile(hearth.id)!.stand);
  mountFireTop(grill,'camp-fire:grill');startOatFlatbread(grill);
  Object.assign(grill.player,seat.stand);
  for(const [state,p] of [[soup,.81],[book,.21],[grill,.5]] as const){
    assert.ok(state.food.cooking);state.time+=state.food.cooking.durationSeconds*p;
  }
  const event=consumeMeal(soup,'forest-soup','review-bowl').committed;
  assert.ok(event);
  const snapshots=[soup,book,grill],before=structuredClone(snapshots);
  function sample(s:typeof home,mode:WhimsyMode,reduced=false){
    const reading=s===book;
    for(const item of [views,eaves,housing,life,rail])item.setWhimsyMode(mode);
    stage.setMode(mode);life.resetPresentationHistory();life.setReading(reading);
    if(reading)stage.setPage('mushroom-letter',0,3);
    if(s===soup)assert.ok(life.presentMeal(event!.kind,event));
    housing.update(s,.1,reduced,1);
    views.update(s.workshop,s.food.cooking,s.time,reduced,weather.rain,s.inventory,housing.object);
    eaves.update(s.workshop,weather,1,true,.53,camera,reduced);
    rail.update(s.player,.53,1,weather,reduced);
    for(let i=0;i<19;i++){
      life.update(s,.1,reduced);
      stage.update(.1,reading,reading?seat.seat:null,true,reduced);
    }
    const kitchen=views.stats().kitchenWhimsy;
    if(mode==='full'&&!reduced){
      assert.ok(eaves.stats().movingDrops>0&&rail.stats().visible);
      assert.ok(housing.object('review-box')?.getObjectByName('post-envelope')?.visible);
      if(s===soup)assert.ok(kitchen.cloud&&life.stats().flourishes.caps>0);
      if(reading)assert.ok(stage.stats().active&&kitchen.conducting&&kitchen.rain);
      if(s===grill)assert.ok(kitchen.flight>0);
    }
    // Base table, cooking pot, book, bowl and actor already belong to the
    // game. The spoon and original cake move in place without extra draws.
    const added=[eaves.group,housing.mountedGroup,rail.mesh,views.parts.get(POT_LID)!,
      views.parts.get(GRILL_SPRING)!,views.parts.get('camp-fire:shadow-stage')!,
      actor.getObjectByName('菌伞与脚边的暖气')!];
    const work=addedWork(added);
    assert.ok(work.objects<=48&&work.draws<=24&&work.triangles<=8192,JSON.stringify(work));
    return work;
  }
  function retained(){
    let nodes=0;
    for(const root of [tent,cabin,fire,actor,housing.group,rail.mesh])root.traverse(()=>nodes++);
    return {nodes,...r.stats(),geometryBytes:r.geometryBufferBytes()};
  }
  try{
    // First serving allocates the steam pool, first page allocates the
    // screen. Only compare like-for-like after both lazy paths have run.
    sample(soup,'full');sample(book,'full');
    const warm=snapshots.map(s=>sample(s,'full'));
    const base=retained();
    t.diagnostic(JSON.stringify({soup:warm[0],reading:warm[1],grill:warm[2],fixture:base}));
    for(let round=0;round<12;round++){
      for(const [i,state] of snapshots.entries()){
        const quiet=sample(state,round%2?'off':'simple',round%3===0);
        assert.ok(quiet.draws<=warm[i].draws&&quiet.triangles<=warm[i].triangles);
        assert.deepEqual(sample(state,'full'),warm[i]);
      }
      assert.deepEqual(retained(),base,'cycling effects must not grow the scene or resource caches');
    }
    assert.deepEqual(snapshots,before,'resampling must not spend meals, deliver mail or advance cooking');
  }finally{
    views.dispose();eaves.dispose();life.dispose();housing.dispose();r.dispose();
    assert.equal(r.geometryBufferBytes(),0);
  }
});
