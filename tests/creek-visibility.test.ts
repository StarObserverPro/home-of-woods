import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {createCreek} from '../src/scene/creek.ts';
import {creekTier} from '../src/scene/creek-visibility.ts';
import {Resources} from '../src/scene/resources.ts';
import {createTerrain} from '../src/scene/terrain.ts';
import {buildApron} from '../src/world/horizon.js';
import {heightAt} from '../src/world/surface.ts';

test('river bands retain their state across the width and footprint dead zones',()=>{
  assert.equal(creekTier(3,false,1,200),0);
  assert.equal(creekTier(0,true,0,0),1,'an uncertain grazing sliver never disappears');
  assert.equal(creekTier(1,true,.004,5),1);
  assert.equal(creekTier(2,true,.004,5),2);
  assert.equal(creekTier(2,true,.012,10),2);
  assert.equal(creekTier(3,true,.012,10),3);
  assert.equal(creekTier(3,true,.012,7),2);
  assert.equal(creekTier(2,true,.002,40),1);
  assert.equal(creekTier(0,true,.2,1),1,'a long hairline alone cannot request a mirror');
});

test('real wet polygons gate draw ranges, mirror, transported foam and instance uploads through T4',t=>{
  const resources=new Resources(),{ground,water}=createTerrain(resources);
  const apron=resources.own(buildApron(ground.geometry));
  const river=createCreek(resources,water,[],{ground:ground.geometry,apron});
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(40,1100/760,.1,1500);
  scene.add(river.group);scene.updateMatrixWorld(true);
  const viewport={width:1100,height:760};
  const waterMeshes=river.group.children.filter((o):o is THREE.Mesh=>o instanceof THREE.Mesh);
  const spray=river.group.getObjectByName('rock-shoulder-spray') as THREE.InstancedMesh;
  const foam=river.group.getObjectByName('waterline-collars-and-lee-foam') as THREE.Mesh;
  const rocks=river.group.getObjectByName('nine-existing-rapid-stones')!;
  const owned=resources.stats();
  let target:THREE.WebGLRenderTarget|null=null,renders=0,inside=false,restored=0;
  river.setReflectionHooks({before(){assert.equal(inside,false);inside=true;},after(){inside=false;restored++;}});
  const renderer={autoClear:true,xr:{enabled:true},shadowMap:{autoUpdate:true},
    state:{buffers:{depth:{setMask(){}}}},getRenderTarget:()=>target,
    setRenderTarget(next:THREE.WebGLRenderTarget|null){target=next;},
    render(actual:THREE.Scene,mirror:THREE.Camera){
      assert.equal(actual,scene);assert.ok(inside);assert.equal(target,river.reflectionTarget);
      assert.notEqual(mirror,camera);assert.ok(waterMeshes.every(m=>!m.visible));renders++;
    }};
  const aim=(eye:number[],at:number[])=>{
    camera.position.fromArray(eye);camera.lookAt(new THREE.Vector3().fromArray(at));camera.updateMatrixWorld(true);
  };
  function draw(time:number,reduce=false,reflect=true){
    river.update(time,.93,reduce,reflect,false,undefined,camera,viewport);
    let submitted=0;
    for(const m of waterMeshes)if(m.visible)for(const g of m.geometry.groups){
      submitted+=g.count/3;
      const material=(m.material as THREE.Material[])[g.materialIndex!];
      m.onBeforeRender(renderer as unknown as THREE.WebGLRenderer,scene,camera,m.geometry,material,river.group);
    }
    const stats=river.stats();
    assert.equal(stats.demand.submittedTriangles,submitted);
    assert.equal(stats.reflectionPasses,renders);assert.equal(restored,renders);assert.equal(inside,false);
    return stats;
  }
  try{
    const close=()=>aim([2,4,57],[4.6,1.35,54]);
    close();
    assert.equal(river.reflectionVisibleFrom(camera,viewport),true);
    const first=draw(30);assert.equal(renders,1);assert.ok(first.reflectionReady);
    assert.ok(first.demand.tiers!.W3>0&&first.demand.tiers!.W1>0);
    assert.ok(first.work.frame.sprayWrites>0&&first.work.frame.sprayWrites<first.rapids.emitters);
    assert.equal(first.work.frame.sprayUploadBytes,first.work.frame.sprayWrites*64);
    assert.ok(first.rapids.visibleFoamTriangles>0&&first.rapids.visibleFoamTriangles<first.rapids.foamTriangles);
    assert.ok(first.demand.submittedTriangles>0&&first.demand.submittedTriangles<first.surfaceTriangles);
    const bounds=river.reflectionBounds()!;assert.ok(bounds.minX<bounds.maxX&&bounds.minY<bounds.maxY);
    const frozen=draw(90,true);assert.equal(frozen.visualTime,30);assert.equal(frozen.work.frame.sprayWrites,0);
    assert.equal(frozen.work.frame.foamUpdates,0);assert.equal(frozen.reflectionPasses,1);
    const off=draw(31,false,false);assert.equal(off.reflectionReady,false);assert.equal(renders,1);
    assert.ok(off.work.frame.foamUpdates>0&&off.work.frame.sprayWrites>0);
    const reference=spray.instanceMatrix.array.slice(0,spray.count*16),tracked=off.rapids.foamTransport.tracked;
    aim([-35,90,80],[0,0,0]);
    const mid=draw(32);assert.ok(mid.demand.tiers!.W2>0&&mid.demand.tiers!.W3===0);
    assert.ok(mid.rapids.visibleFoamTriangles>0);assert.equal(mid.work.frame.sprayWrites,0);
    assert.equal(mid.reflectionInView,false);assert.equal(renders,1);
    aim([-35,350,500],[0,0,0]);
    const distant=draw(33);assert.ok(distant.demand.tiers!.W1>0);
    assert.equal(distant.demand.tiers!.W2+distant.demand.tiers!.W3,0);
    assert.equal(distant.work.frame.foamUpdates,0);assert.equal(distant.work.frame.sprayWrites,0);
    assert.equal(river.reflectionBounds(),undefined);assert.equal(renders,1);
    aim([-80,heightAt(-80,-56)+1.6,-56],[6,1.35,50]);
    const shoulder=draw(34);assert.ok(shoulder.demand.blockedPatches!>0);
    assert.equal(shoulder.demand.submittedTriangles,0);assert.equal(shoulder.demand.coverage,0);
    assert.equal(rocks.visible,true);assert.ok(!spray.visible&&!foam.visible);
    const sprayVersion=spray.instanceMatrix.version,foamVersion=foam.geometry.index!.version;
    aim([-35,heightAt(-35,3)+2,3],[-60,20,-80]);
    for(let i=0;i<60;i++){
      const frame=draw(35+i/60);
      assert.equal(frame.demand.submittedTriangles,0);
      assert.deepEqual(frame.work.total,shoulder.work.total);
      assert.ok(Object.values(frame.work.frame).every(n=>n===0));
    }
    assert.equal(river.stats().demand.zeroFrames,61);
    assert.equal(spray.instanceMatrix.version,sprayVersion);assert.equal(foam.geometry.index!.version,foamVersion);
    close();
    river.update(3600,.93,false,true,false,undefined,camera,viewport);
    const rebuilt=river.stats();
    assert.equal(rebuilt.reflectionReady,false,'base water is valid before the first returning mirror draw');
    assert.equal(rebuilt.visualTime,3600);assert.equal(rebuilt.work.frame.sprayWrites,spray.count);
    assert.equal(rebuilt.work.frame.foamUpdates,1);
    const back=draw(3600);assert.equal(renders,2);assert.ok(back.reflectionReady);
    assert.equal(back.demand.zeroFrames,0);assert.equal(back.work.frame.sprayWrites,0,'a second presentation at the same phase reuses the rebuilt buffer');
    river.setReview(31,'final');const sampled=draw(3600);
    assert.deepEqual(spray.instanceMatrix.array.slice(0,spray.count*16),reference);
    assert.deepEqual(sampled.rapids.foamTransport.tracked,tracked);
    river.clearReview();
    const live=draw(3601);assert.equal(live.visualTime,3601);
    assert.equal(live.work.frame.foamUpdates,1);assert.equal(live.work.frame.sprayWrites,spray.count);
    assert.deepEqual(resources.stats(),owned);
    t.diagnostic(JSON.stringify({near:first.demand.coverage,nearSpray:first.spray,W2foam:mid.rapids.visibleFoamTriangles,
      terrainPatches:shoulder.demand.blockedPatches,W0:shoulder.demand.tiers!.W0,stableFrames:60,returnPasses:back.work.frame.reflectionPasses}));
  }finally{river.dispose();resources.dispose();}
});
