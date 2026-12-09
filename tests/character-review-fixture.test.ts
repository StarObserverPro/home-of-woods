import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Resources} from '../src/scene/resources.ts';
import {createFootContactAnchors} from '../src/scene/lighting/foot-contact-anchors.ts';
import {createCharacterContactShadows} from '../src/scene/lighting/character-contact-shadows.ts';
import {createReviewPlayer,ownReviewModel} from '../tools/verification/character-review-fixture.ts';
import {localCharacterGLTF} from './local-character-fixture.ts';

test('material diagnostics use independent formal J01 owners with the same fitted standing pose and starter clothes',async()=>{
  const resources=new Resources(),model=await localCharacterGLTF();ownReviewModel(resources,model.scene);
  const original=createReviewPlayer(resources,model,false),current=createReviewPlayer(resources,model,true);
  try{
    for(const actor of [original,current]){
      actor.sample(.15);const stats=actor.stats();
      assert.equal(stats.model,'J01 林工');assert.equal(stats.asset,'/assets/characters/j01.glb');
      assert.equal(stats.motion,'/assets/characters/j01-locomotion.glb');
      assert.ok(stats.localPlayer.stride);assert.equal(stats.localPlayer.nativePose,'idle');
      assert.equal(stats.localPlayer.wearingTop,true);assert.equal(stats.localPlayer.wearingLegs,true);
      assert.equal(stats.localPlayer.shirt,'shirt-indigo');
    }
    const bones=(body:THREE.Object3D)=>{const result:unknown[]=[];body.traverse(o=>{
      if(o instanceof THREE.Bone)result.push([o.name,...o.matrixWorld.elements]);
    });return result;};
    assert.notEqual(original.body,current.body);
    assert.deepEqual(bones(original.native),bones(current.native),'surface mapping does not change the sampled rig');
    const before=bones(current.native);current.sample(.15);
    assert.deepEqual(bones(current.native),before,'the isolated sample is repeatable');
    assert.ok(current.summary);assert.equal(original.summary,null);
  }finally{original.dispose();current.dispose();resources.dispose();resources.dispose();}
  assert.equal(resources.stats().extras,0);
});

test('formal J01 native gait preserves the shared shadow review planted and lifted contact thresholds',async()=>{
  const resources=new Resources(),model=await localCharacterGLTF(),actor=createReviewPlayer(resources,model);
  const surfaceAt=(x:number,z:number)=>.025*x+.012*z;
  actor.player.position.set(-1.4,surfaceAt(-1.4,5),5);
  const anchors=createFootContactAnchors(actor.native,{idPrefix:'review-player',toePrefix:'ball'});
  const contacts=createCharacterContactShadows(resources,{surfaceAt});
  try{
    assert.equal(anchors.stats().feet,2);assert.ok(anchors.stats().inspectedVertices>0);
    actor.sampleClip('stand',.01);contacts.update(anchors.update());
    assert.equal(contacts.stats().activeFeet,2,'the visible standing soles have both contacts');
    const planted=contacts.stats().feet.reduce((sum,foot)=>sum+foot.strength,0);
    let best={time:0,heightDifference:-Infinity};
    for(let i=0;i<24;i++){
      const time=actor.clipDuration('run')*i/24;actor.sampleClip('run',time);
      const heights=anchors.update().map(foot=>foot.position.y-surfaceAt(foot.position.x,foot.position.z));
      const heightDifference=Math.max(...heights)-Math.min(...heights);
      if(heightDifference>best.heightDifference)best={time,heightDifference};
    }
    assert.ok(best.heightDifference>.05,'the real fitted gait lifts a foot');
    actor.sampleClip('run',best.time);contacts.update(anchors.update());
    const lifted=contacts.stats().feet.reduce((sum,foot)=>sum+foot.strength,0);
    assert.ok(lifted<planted-.005,'the lifted foot weakens its actual contact shadow');
  }finally{contacts.dispose();actor.dispose();resources.dispose();}
});
