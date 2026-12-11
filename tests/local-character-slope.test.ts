import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {localCharacterModels} from './local-character-fixture.ts';
import {createJ01Player} from '../src/scene/j01-player.ts';
import {createShoeSoles} from '../src/scene/character-soles.ts';

test('J01 shares grade changes between the hips and knees, keeping the ankle close to its level gait',async()=>{
  const {resources,models}=await localCharacterModels(),player=new THREE.Group();
  player.scale.setScalar(1.5);
  const source=models.clone('ranger');
  player.add(source);
  const actor=createJ01Player(resources,models,player,[source])!;
  const soles=createShoeSoles(actor.root,'ball');
  const point=(name:string)=>actor.root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  const degrees=THREE.MathUtils.radToDeg;

  // Walk in a non-axis-aligned direction. Compare the same clip phases,
  // even when terrain adaptation shortens the distance covered per cycle.
  function cycle(mode:'walk'|'run',along:number,across:number){
    actor.resetMotion();
    player.rotation.y=.83;
    player.position.set(0,0,0);
    const forward=new THREE.Vector3(Math.sin(player.rotation.y),0,Math.cos(player.rotation.y));
    const side=new THREE.Vector3(forward.z,0,-forward.x);
    const groundAt=(x:number,z:number)=>along*(x*forward.x+z*forward.z)+across*(x*side.x+z*side.z);
    const step=(distance:number,seconds:number)=>{
      player.position.addScaledVector(forward,distance);
      player.position.y=groundAt(player.position.x,player.position.z);
      actor.present(source,null,false,1,false,false,false,true,{mode,distance,seconds,groundAt});
    };
    for(let i=0;i<12;i++)step(0,.1);
    const gait=actor.stats().stride!;
    const stride=(mode==='walk'?gait.walkStride:gait.runStride)*gait.terrainStrideScale;
    return Array.from({length:40},()=>{
      step(stride/40,0);
      const phase=actor.stats().stride!.phase;
      const gap=soles(groundAt).clearance;
      assert.ok(Math.min(...gap)>-.006,'visible boots clear the ground');
      if(mode==='walk')assert.ok(Math.min(...gap)<.012,'walking retains a support through the transfer');
      const torso=point('neck_01').sub(point('Pelvis'));
      const legs=['l','r'].map((side,index)=>{
        const hip=point('thigh_'+side),knee=point('calf_'+side),ankle=point('foot_'+side);
        const thigh=knee.clone().sub(hip),shin=ankle.clone().sub(knee);
        const age=(phase-index*.5+1)%1;
        const loaded=age>.08&&age<(mode==='walk'?.38:.23);
        if(loaded)assert.ok(gap[index]<.012,'weight-bearing sole touches the slope');
        return {loaded,bend:degrees(thigh.angleTo(shin)),swing:degrees(Math.atan2(thigh.dot(forward),-thigh.y)),
          foot:actor.root.getObjectByName('foot_'+side)!.quaternion.clone()};
      });
      return {legs,lean:degrees(Math.atan2(torso.dot(forward),torso.y)),height:point('Pelvis').y-player.position.y};
    });
  }

  try{
    for(const mode of ['walk','run'] as const){
      const flat=cycle(mode,0,0);
      const compare=(along:number,across:number)=>{
        const samples=cycle(mode,along,across);
        const mean=(values:number[])=>values.reduce((a,b)=>a+b,0)/values.length;
        const legs=[0,1].map(j=>{
          const pairs=samples.map((frame,i)=>[frame.legs[j],flat[i].legs[j]]);
          const planted=pairs.filter(([leg])=>leg.loaded);
          const ankle=pairs.map(([a,b])=>degrees(a.foot.angleTo(b.foot)));
          assert.ok(Math.max(...ankle)<23,'no ankle spike during takeoff or landing');
          return {bend:mean(planted.map(([a,b])=>a.bend-b.bend)),thigh:mean(planted.map(([a,b])=>a.swing-b.swing)),
            ankle:mean(ankle)};
        });
        return {legs,lean:mean(samples.map((a,i)=>a.lean-flat[i].lean)),rise:mean(samples.map((a,i)=>a.height-flat[i].height))};
      };
      for(const sign of [-1,1]){
        const {legs}=compare(0,.35*sign);
        const [high,low]=sign>0?legs:[legs[1],legs[0]];
        assert.ok(high.bend>low.bend+3&&high.thigh>low.thigh+1,'higher support shortens through hip and knee on either bank');
        assert.ok(legs.every(leg=>leg.ankle<10),'ankles do not copy the full bank angle');
      }
      const up=compare(.35,0),down=compare(-.35,0);
      assert.ok(up.lean>4&&up.legs.every(leg=>leg.thigh>2),'ascending brings the trunk and thighs forward');
      assert.ok(down.rise<-.015&&down.legs.every(leg=>leg.bend>6),'descending lowers the pelvis on a flexed support leg');
      compare(.32,-.32);
    }
  }finally{actor.dispose();resources.dispose();}
});
