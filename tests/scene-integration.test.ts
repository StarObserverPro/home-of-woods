import {TREE_SLOT_CORRECTIONS} from '../src/content/tree-slot-corrections.ts';
import {createState} from '../src/domain/state.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fixedSlots from '../src/content/fixed-tree-slots.json' with {type:'json'};
import * as THREE from 'three';
import {makeTrees} from '../src/world/layout.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {prepareWorldSave,serializeWorldSave} from '../src/domain/world-save.ts';
import {sceneAppearanceAt} from '../src/domain/scene-props.ts';
import {createCampProps} from '../src/scene/camp-props.ts';
import {Resources} from '../src/scene/resources.ts';
import {createInventory} from '../src/domain/inventory.ts';
import {CAMP_PROPS,VISUAL_DAY_SECONDS} from '../src/content/scene-props.ts';
import {ALTAR_LAYOUT} from '../src/content/altar.ts';
import {buildClosedTerrain} from '../src/world/closed-terrain.ts';
import {heightAt} from '../src/world/surface.ts';

test('the current authored tree roster and corrections survive reconstruction and whole-world save',async()=>{
  // The retired R5 before-trees capture belongs to verify:evidence, not live fixtures.
  const current=makeTrees(),byId=new Map(current.map(tree=>[tree.id,tree]));
  assert.equal(byId.size,current.length,'each current tree has one stable slot');
  for(const id of fixedSlots)assert.ok(byId.has(id),`authored tree slot ${id} remains registered`);
  for(const [id,position] of Object.entries(TREE_SLOT_CORRECTIONS)){
    const tree=byId.get(id);assert.ok(tree,`corrected slot ${id} exists`);
    assert.deepEqual({x:tree.x,z:tree.z},position);
  }
  assert.deepEqual(makeTrees(),current,'reconstruction does not redraw positions, species or identities');
  const context=createSaveContext(current), state=createState(current);
  const loaded=await prepareWorldSave(await serializeWorldSave(state,context,{sequence:1,savedAt:1}),context);
  assert.equal(loaded.decision,'restored');if(loaded.decision!=='restored')throw Error('current state failed');
  assert.deepEqual(loaded.value.forestry,state.forestry,'restoring preserves every tree generation, quota and lifecycle state');
  for(const selected of [...Object.values(CAMP_PROPS).map(p=>p.id),ALTAR_LAYOUT.oracle.id]){
    loaded.value.selected=selected;assert.equal((await prepareWorldSave(await serializeWorldSave(loaded.value,context,{sequence:2,savedAt:1}),context)).decision,'restored');
  }
});
test('day hearth shows real charcoal heads and ash; night restores light and fire without changing game inventory',()=>{
  const r=new Resources(),camp=createCampProps(r),inventory=createInventory(),before=JSON.stringify(inventory);
  const day=sceneAppearanceAt(0),night=sceneAppearanceAt(VISUAL_DAY_SECONDS*9/24);
  assert.equal(day.fire,false);assert.equal(night.fire,true);
  const heads=camp.group.getObjectByName('blackened-charcoal-heads') as THREE.Mesh,ash=camp.group.getObjectByName('cold-ash-on-log-ends')!;
  assert.ok(heads.geometry.getAttribute('position').count>=100);
  camp.update(0,day,inventory,0,false);assert.equal(camp.stats().hearth,'charcoal');assert.equal(ash.visible,true);
  const light=camp.group.children.flatMap(g=>g.children).find(o=>o instanceof THREE.PointLight&&o.color.getHexString()==='ff9a42') as THREE.PointLight;
  assert.equal(light.intensity,0);camp.update(1,night,inventory,1,false);assert.equal(camp.stats().hearth,'burning');assert.equal(ash.visible,false);assert.ok(light.intensity>0);
  assert.equal(JSON.stringify(inventory),before);camp.dispose();r.dispose();
});
test('the current terrain has valid upward surface triangles and agrees inside faces with the shared ground',()=>{
  const geometry=buildClosedTerrain(),p=geometry.getAttribute('position'),ix=geometry.index!;
  assert.ok(Number.isInteger(geometry.userData.topTriangles)&&geometry.userData.topTriangles>0);
  assert.ok(geometry.userData.topTriangles*3<=ix.count);
  assert.ok(Array.from(p.array).every(Number.isFinite));
  let samples=0;for(let i=0;i<geometry.userData.topTriangles*3;i+=3){const ids=[ix.getX(i),ix.getX(i+1),ix.getX(i+2)];
    assert.ok(ids.every(id=>Number.isInteger(id)&&id>=0&&id<p.count));
    const [a,b,c]=ids;
    const upward=(p.getZ(b)-p.getZ(a))*(p.getX(c)-p.getX(a))-(p.getX(b)-p.getX(a))*(p.getZ(c)-p.getZ(a));
    assert.ok(upward>0,'surface faces have nonzero area and face upward');
    const x=ids.reduce((v,id)=>v+p.getX(id),0)/3,z=ids.reduce((v,id)=>v+p.getZ(id),0)/3,y=ids.reduce((v,id)=>v+p.getY(id),0)/3;
    if(Math.abs(x)>88||Math.abs(z)>88)continue;assert.ok(Math.abs(heightAt(x,z)-y)<.00015,`inside visible face ${x},${z}`);samples++;
  }assert.ok(samples>10000);geometry.dispose();
});
