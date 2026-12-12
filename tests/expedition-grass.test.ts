import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createExpeditionLayout,expeditionHeightAt,expeditionPathDistance} from '../src/world/forest-expedition.ts';
import {NEARBY_GRASS} from '../src/content/forest-detail.ts';
import {planExpeditionGrass} from '../src/scene/forest-expedition-scene.ts';
import {createNearbyGrass} from '../src/scene/nearby-grass.ts';
import {Resources} from '../src/scene/resources.ts';

test('each woodland grows deterministic rooted grass colonies clear of trails and resources',()=>{
  for(const id of ['upper','mixed','lower'] as const){
    const layout=createExpeditionLayout(id),grass=planExpeditionGrass(layout);
    assert.ok(grass.length>150&&grass.length<=768,`${id}: bounded visible grass budget`);
    assert.deepEqual(planExpeditionGrass(layout),grass,`${id}: stable world coordinates`);
    assert.ok(new Set(grass.map(p=>`${Math.floor(p.x/24)}:${Math.floor(p.z/24)}`)).size>=4,`${id}: distributed spatial cells`);
    assert.ok(grass.filter(p=>Math.hypot(p.x-layout.spawn.x,p.z-layout.spawn.z)<8).length>=24,`${id}: the entry has nearby grass`);
    for(const p of grass){
      assert.ok(Math.abs(p.y-expeditionHeightAt(id,p.x,p.z))<1e-8);
      assert.ok(expeditionPathDistance(layout,p.x,p.z)>=3.2);
      assert.ok(layout.resourceSites.every(s=>Math.hypot(s.x-p.x,s.z-p.z)>=2.5));
    }
  }
});

test('woodland grass loads only near the player and camera movement cannot relocate residency',()=>{
  const layout=createExpeditionLayout('mixed'),seeds=planExpeditionGrass(layout),owner=new Resources();
  let planted=0;
  try{
    const grass=createNearbyGrass(owner,seeds,(p,transform,color)=>{
      planted++;transform.position.set(p.x,p.y,p.z);transform.rotation.set(0,p.angle,0);
      transform.scale.set(p.scale,p.heightScale,p.scale);color.setRGB(.8,.9,.7);
    },'expedition-sunlit-grass');
    assert.equal(planted,0,'map setup keeps only cheap candidate records');
    const camera=new THREE.PerspectiveCamera(45,1,.1,500);
    camera.position.set(layout.spawn.x,layout.spawn.y+5,layout.spawn.z+10);
    camera.lookAt(layout.spawn.x,layout.spawn.y,layout.spawn.z);camera.updateMatrixWorld();
    grass.update(layout.spawn,camera,0);
    const first=grass.stats();assert.ok(first.resident>0&&first.resident<=NEARBY_GRASS.maxTufts);
    assert.equal(planted,first.loads);assert.ok(planted<seeds.length,'only nearby candidates receive transforms');
    camera.position.set(-150,100,-150);camera.lookAt(0,0,0);camera.updateMatrixWorld();
    grass.update(layout.spawn,camera,0);
    assert.equal(grass.stats().resident,first.resident,'inspection camera cannot move the grass neighbourhood');
    assert.equal(grass.stats().loads,first.loads);
    const far=seeds.find(p=>Math.hypot(p.x-layout.spawn.x,p.z-layout.spawn.z)>NEARBY_GRASS.release*2)!;
    assert.ok(far);grass.update(far,camera,0);
    assert.ok(grass.stats().releases>0,'moving the player releases the old neighbourhood');
    assert.ok(grass.stats().loads>first.loads,'moving the player plants the new neighbourhood');
    assert.ok(grass.stats().resident<=NEARBY_GRASS.maxTufts);
  }finally{owner.dispose();}
});
