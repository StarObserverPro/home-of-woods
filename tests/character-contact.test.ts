import { inventoryCount } from '../src/domain/inventory.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {localCharacterModels} from './local-character-fixture.ts';
import {createCharacters} from '../src/scene/characters.ts';
import {createForestryPresentation} from '../src/scene/forestry-presentation.ts';
import {makeTrees,makeColliders} from '../src/world/layout.ts';
import {createState} from '../src/domain/state.ts';
import {canFellTree,cancelChop,chopRange} from '../src/domain/forestry.ts';
import {CLOSED_ACCESS} from '../src/world/regions.ts';
import {fellingOptions,fellingStandDistance} from '../src/world/tree-felling-space.ts';
import {startPlayerChop} from '../src/app/player-actions.ts';
import {canStand} from '../src/domain/navigation.ts';
import {FORESTRY_TIMING} from '../src/content/forestry.ts';
import {CAMP_VISITOR} from '../src/content/characters.ts';

test('actual skinned character stops at real tree solids, keeps two palms on the handle, and cancels without gameplay writes',async t=>{
  const {resources,models}=await localCharacterModels(),trees=makeTrees(),forest=models.createForest(trees);
  const presenter=createForestryPresentation({models,resources,forestGroup:forest.group,trees,selections:forest.selections});
  const characters=createCharacters(resources,models,trees,forest.selections),colliders=makeColliders(trees);
  assert.equal(characters.stats().model,'J01 林工');
  assert.ok(characters.player.getObjectByName('J01 林工')?.getObjectByName('Pelvis') instanceof THREE.Bone);
  const cases=['pine','broadleaf'].flatMap(kind=>trees.filter(t=>canFellTree(t)&&t.kind===kind&&t.regionId!=='east-woodland').filter((_,i)=>i%3===0).slice(0,4));
  assert.equal(new Set(cases.map(t=>t.kind)).size,2,'test both trunk shapes');
  let checked=0,rejected=0,maxGripGap=0;const misses:string[]=[],admittedKinds=new Set<string>();
  // The approved lane can be oblique. Keep all four cardinal attempts as
  // well, including blocked lanes and the outer edge of interaction range.
  const samples=cases.flatMap(tree=>{
    const direction=fellingOptions(tree,colliders,CLOSED_ACCESS,trees)[0]?.direction;
    assert.ok(direction,tree.id);
    const angles=new Set([0,Math.PI/2,Math.PI,Math.PI*1.5,Math.atan2(-direction.x,-direction.z)]);
    return [...angles].map(angle=>({tree,angle}));
  });
  for(const {tree,angle} of samples)for(const reach of ['preferred','maximum']){
    const distance=reach==='maximum'?chopRange(tree)-.03:Math.min(chopRange(tree)-.03,fellingStandDistance(tree));
    const x=tree.x+Math.sin(angle)*distance,z=tree.z+Math.cos(angle)*distance;
    if(!canStand({x,z},colliders))continue;
    const state=createState(trees);state.player.x=x;state.player.z=z;state.selected=tree.id;
    characters.resetLocomotion();characters.update(state);characters.present(state.time,false,false);
    // Current player acceptance follows the production entry point: omitting
    // blockers used to force poses on sides where the real game rejects felling.
    const beforeStart=JSON.stringify(state),admission=startPlayerChop(state,tree,colliders);
    if(!admission.ok){
      assert.match(admission.message,/这个倒向靠近障碍或水岸|绕树或退开的路被挡住了|这个倒向没有通往料堆的路/);
      assert.equal(JSON.stringify(state),beforeStart,'rejected felling cannot change player or game state');
      rejected++;continue;
    }
    admittedKinds.add(tree.kind);const saved=JSON.stringify(state);
    for(const phase of [0,.17,.4,.58,.64,.72,.9,.999]){
      state.time=FORESTRY_TIMING.notch.start+phase*FORESTRY_TIMING.notch.seconds/FORESTRY_TIMING.notch.count;
      const readonly=JSON.stringify(state);presenter.update(state);characters.update(state);characters.present(state.time,false,false);
      const info=characters.stats();if(!info.stopFound)misses.push(tree.id+' angle '+angle+' '+reach);
      assert.ok((info.contactClearance??Infinity)>=-1e-6,'whole sampled blade is outside the limited-bite boundary');
      assert.ok((info.grip?.leftGripRadialGap??1)<1e-6,'left palm remains on the rigid handle');
      assert.ok((info.grip?.leftGripAlongHandle??1)<.5773,'left palm stays within the physical handle');
      if(phase>=.4){
        const tool=characters.player.getObjectByName('forestry-hand-axe')!,body=characters.player.getObjectByName('J01 林工')!,scale=tool.getWorldScale(new THREE.Vector3());
        const palms=['l','r'].map(side=>{const local=tool.worldToLocal(body.getObjectByName('J01-hand-contact-'+side)!.getWorldPosition(new THREE.Vector3())).multiply(scale);return {side,radial:Math.hypot(local.x,local.z),along:local.y};});
        maxGripGap=Math.max(maxGripGap,info.localPlayer?.gripGap??Infinity);
        assert.ok((info.localPlayer?.gripGap??Infinity)<.02,`visible J01 axe contact: ${JSON.stringify({tree:tree.id,angle,reach,phase,gap:info.localPlayer?.gripGap,palms})}`);
      }
      assert.equal(JSON.stringify(state),readonly,'presentation cannot consume time, points or materials');
    }
    assert.equal(characters.player.getObjectByName('forestry-hand-axe')?.visible,true);
    cancelChop(state);characters.update(state);characters.present(state.time,false,false);assert.equal(characters.player.getObjectByName('forestry-hand-axe')?.visible,false);
    assert.equal(inventoryCount(state.inventory,'wood'),0);assert.equal(state.forestry.ledger.reserved,0);assert.ok(saved.includes(tree.id));checked++;
  }
  assert.ok(checked>=8,'both species and multiple legal sides sampled');assert.deepEqual([...new Set(misses)],[],'normal forest stances must actually reach the cut');
  assert.equal(admittedKinds.size,2,'the actual game admits both sampled trunk shapes');assert.ok(rejected>0,'blocked fall directions exercise the real rejection path');
  t.diagnostic(`Published J01 felling acceptance: ${checked} admitted, ${rejected} rejected without state changes, maximum grip gap ${maxGripGap}`);
  characters.dispose();characters.dispose();presenter.dispose();resources.dispose();
});

test('vertical inspector is bounded by the support top and NPC gestures leave legs fixed',async()=>{
  const {resources,models}=await localCharacterModels(),trees=makeTrees(),forest=models.createForest(trees);
  const characters=createCharacters(resources,models,trees,forest.selections),state=createState(trees);
  const before=JSON.stringify(state);characters.setInspection('vertical');characters.update(state);characters.present(state.time,false,false);
  assert.equal(characters.stats().stopFound,true);assert.ok(Math.abs(characters.stats().contactClearance!)<1e-6);
  assert.equal(JSON.stringify(state),before,'inspection is presentation only');
  characters.setInspection(null);state.player.x=CAMP_VISITOR.x+2;state.player.z=CAMP_VISITOR.z;
  const leg=characters.visitor.getObjectByName('lowerlegl')!,arm=characters.visitor.getObjectByName('upperarmr')!;
  state.time=25;characters.update(state);characters.present(state.time,false,false);const baseline=leg.quaternion.clone(),start=arm.quaternion.clone();
  let movement=0;
  for(const time of [25.1,25.5,26,26.5,27,28]){state.time=time;characters.update(state);characters.present(state.time,false,false);assert.ok(leg.quaternion.angleTo(baseline)<1e-7);movement=Math.max(movement,arm.quaternion.angleTo(start));}
  assert.ok(movement>.1);characters.dispose();resources.dispose();
});

test('published J01 instances share buffers but have independent skeletons and bone textures release once',async()=>{
  const {resources,models}=await localCharacterModels(),a=models.clone('j01'),b=models.clone('j01');
  const first=a.getObjectByProperty('isSkinnedMesh',true) as THREE.SkinnedMesh,second=b.getObjectByProperty('isSkinnedMesh',true) as THREE.SkinnedMesh;
  assert.equal(first.geometry,second.geometry);assert.equal(first.material,second.material);assert.notEqual(first.skeleton,second.skeleton);
  const other=second.skeleton.bones[3].quaternion.clone();first.skeleton.bones[3].rotation.x+=.7;assert.deepEqual(second.skeleton.bones[3].quaternion.toArray(),other.toArray());
  first.skeleton.computeBoneTexture();second.skeleton.computeBoneTexture();let freed=0;
  first.skeleton.boneTexture!.addEventListener('dispose',()=>freed++);second.skeleton.boneTexture!.addEventListener('dispose',()=>freed++);
  resources.dispose();resources.dispose();assert.equal(freed,2);
});
