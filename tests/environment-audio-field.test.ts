import test from 'node:test';
import assert from 'node:assert/strict';
import {createEnvironmentAudioField,nearestWetRiverPoint,spatialAudioSource} from '../src/scene/environment-audio-field.ts';
import type {EnvironmentAudioPose} from '../src/scene/environment-audio-field.ts';
import {makeTrees} from '../src/world/layout.ts';
import {heightAt} from '../src/world/surface.ts';
import {sampleRiverBed} from '../src/world/river-water.ts';
import {WORLD} from '../src/content/world.ts';

const trees=makeTrees(),field=createEnvironmentAudioField(trees);
const pose=(x:number,z:number):EnvironmentAudioPose=>({listener:{x,y:heightAt(x,z)+1.6,z},forward:{x:0,z:-1},space:'outdoor',time:0});

test('creek grows at the existing riverbank waypoint and stays on shared wet terrain',()=>{
  const camp=field.sample(pose(-35,2)),bank=field.sample(pose(3,48));
  assert.ok(camp.creek&&bank.creek);assert.ok(bank.creek.gain>camp.creek.gain*20);
  assert.ok(bank.creek.distance<5);assert.ok(camp.creek.distance>60);
  for(const source of [camp.creek,bank.creek]){
    assert.equal(source.point.y,WORLD.waterY);assert.ok(sampleRiverBed(source.point.x,source.point.z).depth>=.045);
  }
});

test('a camera turn reverses left and right without changing actor-to-water distance',()=>{
  const forward=field.sample(pose(3,48)),reverse=field.sample({...pose(3,48),forward:{x:0,z:1}});
  assert.ok(forward.creek&&reverse.creek);assert.ok(forward.creek.pan>.5);assert.ok(reverse.creek.pan<-.5);
  assert.equal(forward.creek.distance,reverse.creek.distance);assert.equal(forward.creek.gain,reverse.creek.gain);
});

test('distance includes elevation and orientation is normalized, bounded and finite at a source',()=>{
  const listener=pose(3,48),point={...listener.listener,x:listener.listener.x+1};
  const near=spatialAudioSource(point,listener,12,85),high=spatialAudioSource({...point,y:point.y+30},listener,12,85);
  assert.ok(near.gain>high.gain*6);assert.equal(near.pan,.92);
  assert.equal(spatialAudioSource(point,{...listener,forward:{x:0,z:-100}},12,85).pan,near.pan);
  assert.equal(spatialAudioSource(listener.listener,listener,12,85).pan,0);
  assert.equal(spatialAudioSource({...point,x:point.x+100},listener,12,85).gain,0);
});

test('cabin and tent attenuate and low-pass the same outside sources',()=>{
  const outdoor=field.sample(pose(3,48)),tent=field.sample({...pose(3,48),space:'tent'}),cabin=field.sample({...pose(3,48),space:'cabin'});
  assert.deepEqual(tent.creek,outdoor.creek);assert.deepEqual(cabin.creek,outdoor.creek);
  assert.ok(cabin.enclosureGain<tent.enclosureGain&&tent.enclosureGain<outdoor.enclosureGain);
  assert.ok(cabin.lowpass<tent.lowpass&&tent.lowpass<outdoor.lowpass);
});

test('foliage sources consume existing tree IDs and stop following felled crowns',()=>{
  const bank=field.sample(pose(49,38));assert.equal(bank.leaves.length,2);
  const selected=bank.leaves[0],tree=trees.find(tree=>tree.id===selected.id)!;assert.ok(tree);
  assert.equal(selected.point.x,tree.x);assert.equal(selected.point.z,tree.z);
  assert.ok(selected.point.y>heightAt(tree.x,tree.z));
  const felled=field.sample(pose(49,38),{[selected.id!]:{status:'stump'}});
  assert.equal(felled.leaves.length,2);assert.ok(felled.leaves.every(source=>source.id!==selected.id));
  assert.ok(field.sample(pose(49,38),{[selected.id!]:{status:'chopping'}}).leaves.some(source=>source.id===selected.id));
});

test('dry and distant points still resolve only to positive shared river depth',()=>{
  for(const [x,z] of [[-100,-100],[23,35],[17,48],[49,38],[-100,110]]){
    const source=nearestWetRiverPoint(pose(x,z).listener);assert.ok(source);
    assert.ok(sampleRiverBed(source.x,source.z).depth>=.045);
  }
});

test('a gust raises wind and foliage without moving or amplifying the creek',()=>{
  const bank=pose(49,38);
  const breeze=field.sample({...bank,wind:.2}), gust=field.sample({...bank,wind:.9});
  assert.ok(gust.windGain>breeze.windGain);
  assert.ok(gust.leaves.length>0);
  gust.leaves.forEach((source,i)=>{
    assert.equal(source.id,breeze.leaves[i].id);
    assert.ok(source.gain>breeze.leaves[i].gain);
  });
  assert.deepEqual(gust.creek,breeze.creek);
});
