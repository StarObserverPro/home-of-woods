import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {WORKBENCH} from '../src/content/workshop.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {findUpgradeProfile} from '../src/content/upgrades.ts';
import {FOREST_STORIES} from '../src/content/forest-stories.ts';
import {WOODCRAFT} from '../src/content/woodcraft.ts';
import {createState} from '../src/domain/state.ts';
import {diningReadingSpot} from '../src/domain/housing.ts';
import {advanceUpgrade,beginUpgrade} from '../src/domain/upgrades.ts';
import {inventoryCount,inventoryTransaction} from '../src/domain/inventory.ts';
import {learnPotFoundation} from '../src/domain/pot-foundation.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {serializeWorldSave,prepareWorldSave} from '../src/domain/world-save.ts';
import {Resources} from '../src/scene/resources.ts';
import {createRailFireflies} from '../src/scene/rail-fireflies.ts';
import {createShadowStage} from '../src/scene/shadow-stage.ts';
import {heightAt} from '../src/world/surface.ts';

test('the hearth screen needs a plan, a post and cloth and never takes the cooking slot',async()=>{
  const s=createState(),id='camp-fire:shadow-stage',plan=findUpgradeProfile(id)!;
  s.selected=WORKBENCH.id;
  Object.assign(s.player,WORKBENCH.stand);
  for(const target of ['camp-fire:support','camp-fire:hook',id]){
    assert.match(learnPotFoundation(s,findUpgradeProfile(target)!.paths[0].blueprintId),/已学会/);
  }
  Object.assign(s.player,plan.stand);s.selected=CAMP_PROPS.fire.id;
  assert.match(beginUpgrade(s,id),/双柱横梁锅架/);
  s.inventory=inventoryTransaction(s.inventory,[{itemId:'wood',qualityId:'ordinary',delta:1},{itemId:'branch',qualityId:'ordinary',delta:5}]);
  function build(target:string){
    assert.match(beginUpgrade(s,target),/开始/);
    s.time+=s.workshop.job!.durationSeconds+.1;
    assert.match(advanceUpgrade(s)!,/已做好/);
  }
  for(const target of ['camp-fire:stones','camp-fire:support','camp-fire:hook'])build(target);
  assert.match(beginUpgrade(s,id),/帆布/);
  s.inventory=inventoryTransaction(s.inventory,[{itemId:'canvas-roll',qualityId:'ordinary',delta:1}]);
  build(id);
  assert.equal(s.workshop.mounted['camp-fire:top'],'camp-fire:hook');
  assert.equal(inventoryCount(s.inventory,'canvas-roll'),0);
  assert.equal(inventoryCount(s.inventory,'branch'),0);
  const context=createSaveContext(),save=await serializeWorldSave(s,context,{sequence:1,savedAt:100});
  const loaded=await prepareWorldSave(save,context);
  assert.ok('value' in loaded,loaded.diagnostics.join(';'));
  assert.deepEqual(loaded.value.workshop.upgrades[id],s.workshop.upgrades[id]);
});

test('story cuts follow actual fire-stump reading, reset on close and stop updating when settled',()=>{
  const owner=new Resources(),fitting=new THREE.Group(),post=new THREE.Group();
  const stage=createShadowStage(owner,fitting,post),seat=diningReadingSpot().seat;
  stage.setPage('owl-watch',0,3);
  fitting.visible=false;stage.update(1,true,seat,true,false);
  assert.equal(fitting.children.length,0);
  fitting.visible=true;post.visible=false;stage.update(1,true,seat,true,false);
  assert.equal(stage.stats().active,false);
  post.visible=true;stage.update(1,true,seat,false,false);
  assert.equal(stage.frame(1000,800),null);
  stage.update(1,true,{...seat,z:seat.z+4},true,false);
  assert.equal(stage.stats().active,false);
  stage.update(.1,true,seat,true,false);
  assert.equal(stage.stats().active,true);
  const mesh=fitting.getObjectByName('shadow-play:backlit-hide') as THREE.Mesh;
  const backing=mesh.getObjectByName('shadow-play:linen-depth') as THREE.Mesh;
  assert.equal((mesh.material as THREE.Material).depthWrite,false,'cutouts must not depth-fight on oblique cameras');
  assert.ok((mesh.material as THREE.Material).depthTest);
  assert.ok((backing.material as THREE.Material).depthWrite&&!(backing.material as THREE.Material).colorWrite);
  assert.ok(backing.renderOrder>mesh.renderOrder,'smoke behind the screen stays occluded');
  const points=mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const frame=stage.frame(1000,800)!;
  assert.notEqual(frame.yaw,stage.frame(1000,800,1.9)!.yaw);
  for(const [width,height] of [[1366,768],[844,390],[390,844]]){
    const f=stage.frame(width,height)!;
    const camera=new THREE.PerspectiveCamera(40,width/height,.1,3000),target=new THREE.Vector3(f.x,f.y,f.z);
    camera.position.setFromSphericalCoords(f.distance,Math.PI/2-f.elevation,f.yaw).add(target);
    camera.lookAt(target);camera.zoom=f.zoom;
    camera.setViewOffset(width,height,f.offsetX,f.offsetY,width,height);
    camera.updateMatrixWorld();
    const root=new THREE.Vector3(CAMP_PROPS.fire.x,heightAt(CAMP_PROPS.fire.x,CAMP_PROPS.fire.z),CAMP_PROPS.fire.z);
    for(const z of [-1.72,.68])for(const y of [1.26,2.46]){
      const corner=root.clone().add(new THREE.Vector3(2.14,y,z)).project(camera);
      const u=(1+corner.x)*width/2,v=(1-corner.y)*height/2;
      assert.ok(u>0&&u<width-2*f.offsetX&&v>0&&v<height-2*f.offsetY,'the page must not obscure the stage');
    }
  }
  for(const story of FOREST_STORIES)for(let i=0;i<story.pages.length;i++){
    stage.setPage(story.id,i,story.pages.length);
    stage.update(.1,true,seat,true,false);
    assert.equal(stage.stats().story,story.id);assert.equal(stage.stats().act,i);
    for(let tick=0;tick<22;tick++)stage.update(.1,true,seat,true,false);
    const version=points.version;
    stage.update(.1,true,seat,true,false);assert.equal(points.version,version);
    assert.ok(stage.stats().triangles>0&&stage.stats().triangles<=512);
    assert.ok(points.array.every(Number.isFinite));
  }
  assert.equal(fitting.children.length,2,'all plays share one roll and one cutout batch');
  stage.setPage('owl-watch',1,3);stage.update(.01,true,seat,true,true);
  const still=points.version;
  stage.update(.1,true,seat,true,true);assert.equal(points.version,still);
  stage.setMode('off');stage.update(.1,true,seat,true,false);
  assert.equal(mesh.visible,false);assert.equal(stage.frame(1000,800),null);
  stage.setMode('simple');stage.update(.01,true,seat,true,false);
  assert.equal(mesh.visible,true);assert.equal(mesh.scale.y,1);
  stage.update(.01,false,null,true,false);
  assert.equal(stage.stats().active,false);assert.equal(stage.stats().story,null);
  owner.dispose();
});

test('rail lights share one tiny batch, respond to the visitor and stay dark in snow, rain or daylight',()=>{
  const owner=new Resources(),f=createRailFireflies(owner,1);
  const weather={rain:0,snow:0,snowfall:0,wind:.18,warmth:.59};
  f.update(WOODCRAFT,8,.8,weather);
  assert.equal(f.stats().count,12);assert.equal(f.mesh.geometry.drawRange.count,72);
  f.update(WOODCRAFT,8,.8,weather,true);
  assert.equal(f.stats().count,5);assert.equal(f.mesh.material.uniforms.motion.value,0);
  f.setWhimsyMode('simple');f.update(WOODCRAFT,8,.8,weather);
  assert.equal(f.stats().count,5);
  for(const bad of [{snow:1},{rain:1},{warmth:-.5},{wind:1}]){
    f.update(WOODCRAFT,8,.8,{...weather,...bad});assert.equal(f.stats().visible,false);
  }
  f.update({x:WOODCRAFT.x+45,z:WOODCRAFT.z},9,1,weather);assert.equal(f.stats().visible,false);
  f.update(WOODCRAFT,8,0,weather);assert.equal(f.stats().visible,false);
  f.setWhimsyMode('off');f.update(WOODCRAFT,8,.8,weather);assert.equal(f.stats().visible,false);
  owner.dispose();
});
