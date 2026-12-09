import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {localCharacterGLTF} from './local-character-fixture.ts';
import {createFootContactAnchors} from '../src/scene/lighting/foot-contact-anchors.ts';
import {SHADOW_PROFILES} from '../src/content/shadows.ts';
import {CHARACTER,LOCAL_PLAYER} from '../src/content/characters.ts';
import {Resources} from '../src/scene/resources.ts';
import {createReviewPlayer,ownReviewModel} from '../tools/verification/character-review-fixture.ts';

async function formalPlayers(count=1){
  const resources=new Resources(),model=await localCharacterGLTF();ownReviewModel(resources,model.scene);
  const actors=Array.from({length:count},()=>createReviewPlayer(resources,model));
  for(const actor of actors){
    const stats=actor.stats();
    assert.equal(stats.model,'J01 林工');assert.equal(stats.asset,LOCAL_PLAYER.url);
    assert.equal(stats.motion,LOCAL_PLAYER.locomotionUrl);assert.ok(stats.localPlayer.stride);
    assert.equal(actor.player.scale.x,CHARACTER.worldScale,'the production owner supplies the world scale');
  }
  return {actors,walkClip:model.scene.userData.j01Gait.clips.walk.name,
    dispose(){for(const actor of actors)actor.dispose();resources.dispose();}};
}

test('formal J01 skin supplies two distinct sole anchors and follows its matching walk animation',async()=>{
  const fixture=await formalPlayers(),[actor]=fixture.actors;
  try{
    const anchors=createFootContactAnchors(actor.native,{idPrefix:'walking-player',toePrefix:'ball'}),feet=anchors.update();
    assert.equal(feet.length,2);assert.ok(anchors.stats().inspectedVertices>10);
    assert.ok(feet[0].position.distanceTo(feet[1].position)>.15,'each foot has its own ground support');
    assert.ok(feet.every(foot=>Number.isFinite(foot.scale)&&foot.scale!>0));
    assert.ok(feet.every(foot=>2*SHADOW_PROFILES.character.radiusZ*foot.scale!<1),'measured contacts are foot-sized');
    const samples:number[][]=[];
    for(const time of [0,.2,.4,.6,.8]){
      actor.sampleClip('walk',time);samples.push(anchors.update().flatMap(foot=>foot.position.toArray()));
      assert.equal(actor.stats().sampledClip,fixture.walkClip,'the fitted motion metadata selects the formal walk clip');
    }
    assert.ok(samples.some(sample=>sample.some((value,index)=>Math.abs(value-samples[0][index])>.04)), 'contact positions use animated feet, not a centre disc');
    assert.equal(anchors.update(),feet,'per-frame output reuses the bounded arrays');
  }finally{fixture.dispose();}
});

test('sole anchors keep their geometry-based offset under parent motion and scale, and rigs remain independent',async()=>{
  const fixture=await formalPlayers(2),[first,second]=fixture.actors,parent=new THREE.Group();
  parent.add(first.player);
  try{
    const a=createFootContactAnchors(first.native,{toePrefix:'ball'}),b=createFootContactAnchors(second.native,{toePrefix:'ball'});
    assert.equal(a.stats().feet,2);assert.equal(b.stats().feet,2);
    const initial=a.update().map(foot=>({position:foot.position.clone(),scale:foot.scale!}));
    const untouched=b.update().map(foot=>foot.position.toArray());
    parent.position.set(12,5,-7);parent.rotation.y=Math.PI/2;parent.scale.setScalar(2);parent.updateWorldMatrix(true,true);
    for(const [index,foot] of a.update().entries()){
      const expected=initial[index].position.clone().applyMatrix4(parent.matrixWorld);
      assert.ok(foot.position.distanceTo(expected)<1e-6,'sole offset follows its skeleton through the complete world transform');
      assert.ok(Math.abs(foot.scale!-initial[index].scale*2)<1e-6);
    }
    assert.deepEqual(b.update().map(foot=>foot.position.toArray()),untouched);
  }finally{fixture.dispose();}
});

test('a missing foot skin produces no invented ground contact',()=>{
  const root=new THREE.Group(),bone=new THREE.Bone();bone.name='foot.l';root.add(bone);
  const anchors=createFootContactAnchors(root);
  assert.deepEqual(anchors.update(),[]);assert.equal(anchors.stats().feet,0);
});

test('a real skin measured under a translated and scaled parent agrees before and after its first render update',async()=>{
  const fixture=await formalPlayers(3),[source,first,second]=fixture.actors;
  try{
    const baseline=createFootContactAnchors(source.native,{toePrefix:'ball'}).update().map(foot=>({position:foot.position.clone(),scale:foot.scale!}));
    const parent=new THREE.Group(),renderedParent=new THREE.Group();
    for(const root of [parent,renderedParent]){root.position.set(12,4,-8);root.scale.setScalar(1.5);}
    parent.add(first.player);renderedParent.add(second.player);
    // Three's renderer calls updateMatrixWorld, whose SkinnedMesh override also
    // changes attached-skin bindings. A first-frame measurement must agree with it.
    renderedParent.updateMatrixWorld(true);
    const beforeRender=createFootContactAnchors(first.native,{toePrefix:'ball'}),afterRender=createFootContactAnchors(second.native,{toePrefix:'ball'});
    const a=beforeRender.update(),b=afterRender.update();
    assert.equal(a.length,2);assert.equal(b.length,2);
    for(let i=0;i<a.length;i++){
      assert.ok(a[i].position.distanceTo(b[i].position)<1e-7,'initial render timing cannot move the sole');
      assert.ok(a[i].position.distanceTo(baseline[i].position.clone().applyMatrix4(parent.matrixWorld))<1e-6,'parent translation and scale enter once');
      assert.ok(Math.abs(a[i].scale!-baseline[i].scale*1.5)<1e-6,'foot size scales once');
      assert.ok(Math.abs(a[i].scale!-b[i].scale!)<1e-7);
    }
    parent.position.set(-5,7,19);parent.rotation.y=.7;parent.scale.setScalar(.8);
    const moved=beforeRender.update();
    for(let i=0;i<moved.length;i++){
      assert.ok(moved[i].position.distanceTo(baseline[i].position.clone().applyMatrix4(parent.matrixWorld))<1e-6,'final parent pose is visible to the same-frame contacts');
      assert.ok(Math.abs(moved[i].scale!-baseline[i].scale*.8)<1e-6);
    }
  }finally{fixture.dispose();}
});
