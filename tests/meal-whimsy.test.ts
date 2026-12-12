import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createStarterState} from '../src/domain/state.ts';
import {consumeMeal} from '../src/domain/food.ts';
import {inventoryTransaction} from '../src/domain/inventory.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {AFTER_MEAL_WARMTH} from '../src/content/meal-whimsy.ts';
import {createLifePresentation} from '../src/scene/life-presentation.ts';
import {Resources} from '../src/scene/resources.ts';
import {createOatFlatbread} from '../src/scene/oat-flatbread.ts';
import type {WhimsyMode} from '../src/content/whimsy-display.ts';

function fixture(id:string,mode:WhimsyMode='full'){
  const state=createStarterState([]),resources=new Resources(),actor=new THREE.Group();
  actor.position.set(-34,20,12);actor.rotation.y=2.5;actor.scale.setScalar(1.5);actor.updateMatrixWorld();
  const life=createLifePresentation(resources,actor);
  life.setWhimsyMode(mode);
  state.inventory=inventoryTransaction(state.inventory,[{itemId:id,qualityId:'ordinary',delta:4}]);
  state.selected=CAMP_PROPS.fire.id;state.player.x=CAMP_PROPS.fire.x;state.player.z=CAMP_PROPS.fire.z;
  function consume(){
    const {committed}=consumeMeal(state,id);
    assert.ok(committed);assert.ok(life.presentMeal(committed.kind,committed));
    return committed;
  }
  function ticks(n:number,reduced=false){for(let i=0;i<n;i++)life.update(state,.1,reduced,false,state.player.moving?0:1);}
  return {life,resources,actor,state,consume,ticks,fx:()=>life.stats().flourishes,dispose(){life.dispose();resources.dispose();}};
}
test('first meal follows sunrise, the caps belong to finished soup and never require a pot or a special vessel',()=>{
  const {state,life,consume,ticks,fx,dispose}=fixture('forest-soup');
  state.time=485;
  const first=consume();
  const after=structuredClone(state);
  ticks(19);assert.equal(fx().caps,2);assert.ok(fx().triangles>0&&fx().triangles<600);
  life.update(state,.1,false,true);assert.equal(fx().caps,2);
  ticks(13);assert.equal(fx().triangles,0,'the bowl is clear before the separate F100 interlude');
  life.cancelMeal();assert.equal(fx().warm,false,'interrupted meal leaves no footsteps');
  assert.deepEqual(state,after);
  assert.equal(life.presentMeal('soup',first),false);
  state.time=520;
  assert.equal(consume().firstMealOfDay,false);ticks(18);assert.equal(fx().caps,0);
  ticks(19);assert.equal(fx().warm,false);
  state.time=800;
  assert.equal(consume().firstMealOfDay,true);ticks(19);assert.equal(fx().caps,2);
  life.resetPresentationHistory();assert.equal(fx().triangles,0);ticks(60);assert.equal(fx().warm,false);
  dispose();
});
test('porridge leaves warmth only at actual player contacts, with a bounded pool fixed to the ground',()=>{
  const {state,actor,life,resources,consume,ticks,fx,dispose}=fixture('grain-porridge');
  const foot=(x:number,id='player:foot:l',lift=0)=>({id,center:new THREE.Vector3(x,20,12),lift});
  consume();ticks(19);assert.equal(fx().caps,0);ticks(18);
  life.cancelMeal(); // Releases the scene camera after completion.
  assert.equal(fx().warm,true);
  life.warmFootsteps([foot(-34)]);assert.equal(fx().steps,0);
  state.player.moving=true;ticks(1);
  life.warmFootsteps([foot(-34,'visitor:foot:l'),foot(-34,'player:foot:r',.12)]);assert.equal(fx().steps,0);
  life.warmFootsteps([foot(-34)]);assert.equal(fx().steps,1);
  const cache=resources.stats();
  actor.position.x+=2;actor.updateMatrixWorld(true);ticks(2);life.warmFootsteps([foot(-34)]);actor.updateMatrixWorld(true);
  const puff=actor.getObjectByName('菌伞与脚边的暖气') as THREE.Mesh;
  const anchor=new THREE.Vector3().fromBufferAttribute(puff.geometry.getAttribute('position'),0).applyMatrix4(puff.matrixWorld);
  assert.ok(anchor.distanceTo(foot(-34).center)<.15,'a mark stays where the boot landed after the actor moves');
  for(let k=1;k<AFTER_MEAL_WARMTH.steps;k++){
    ticks(4);life.warmFootsteps([foot(-34+k,k%2?'player:foot:r':'player:foot:l')]);
    assert.equal(fx().steps,k+1);assert.ok(fx().triangles<=1200);
  }
  ticks(11);life.warmFootsteps([foot(-19)]);assert.equal(fx().warm,false);
  assert.equal(puff.visible,false);assert.deepEqual(resources.stats(),cache);
  dispose();
});
test('the oat cake opens along a seam, holds its two sides and closes without changing a cake on the grill',()=>{
  const {resources,actor,life,consume,ticks,fx,dispose}=fixture('oat-flatbread');
  const grill=createOatFlatbread(resources),held=actor.getObjectByName('meal-oat-flatbread') as THREE.Mesh;
  const base=grill.geometry;assert.equal(held.geometry,base);
  consume();ticks(28);
  assert.equal(fx().opening,1);assert.equal(grill.geometry,base);
  assert.notEqual(held.geometry,base);assert.ok(!held.morphTargetInfluences?.length);
  const sample=new THREE.Vector3(),bounds=new THREE.Box3();
  for(let i=0;i<held.geometry.getAttribute('position').count;i++)bounds.expandByPoint(held.getVertexPosition(i,sample));
  const size=bounds.getSize(sample);
  assert.ok(size.y>.14&&size.x<.47&&size.x>.38);
  ticks(7);assert.equal(fx().opening,0);assert.equal(held.geometry,base);
  life.cancelMeal();assert.equal(held.visible,false);dispose();
});
test('simple uses a single cap, reduced motion and off skip flourishes without changing consumption',()=>{
  for(const [mode,reduced,count] of [['simple',false,1],['off',false,0],['full',true,0]] as const){
    const {state,consume,ticks,fx,life,dispose}=fixture('forest-soup',mode);
    consume();ticks(19,reduced);assert.equal(fx().caps,count);life.setWhimsyMode('off');
    assert.equal(fx().triangles,0);ticks(18,reduced);assert.equal(fx().warm,false);
    assert.equal(state.food.mealsEaten,1);assert.equal(life.isMealPlaying(),false);dispose();
  }
});
