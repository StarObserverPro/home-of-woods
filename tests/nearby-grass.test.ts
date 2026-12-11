import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createNearbyGrass} from '../src/scene/nearby-grass.ts';
import {Resources} from '../src/scene/resources.ts';
import {NEARBY_GRASS as G,NEAR_DETAIL as D} from '../src/content/forest-detail.ts';

test('only walking loads distant grass, and high views release all roots and shadows',t=>{
  const r=new Resources();t.after(()=>r.dispose());
  const seeds=[{x:0,z:0},{x:G.load-.1,z:0},{x:70,z:-2}];
  const planted:number[]=[];
  const grass=createNearbyGrass(r,seeds,(p,o,c)=>{
    planted.push(p.x);o.position.set(p.x,0,p.z);c.setRGB(.7,p.x/80+.1,.3);
  },'test-plot');
  const camera=new THREE.PerspectiveCamera(60,1,.1,1500);
  const player={x:0,z:0};
  function look(x:number){camera.position.set(x,2,2*G.load);camera.lookAt(x,0,0);camera.updateMatrixWorld();}
  const draw=()=>grass.update(player,camera,760);
  look(0);assert.equal(grass.mesh.count,0);assert.equal(planted.length,0);
  assert.equal(draw(),2);assert.deepEqual(planted,[0,G.load-.1]);
  const initial=grass.mesh.instanceMatrix.array.slice(0,32),writes=grass.stats().writes;
  look(70);assert.equal(draw(),0);assert.equal(grass.stats().resident,2);
  assert.equal(planted.length,2,'a detached camera cannot create a patch under itself');
  look(0);for(let frame=0;frame<60;frame++)draw();
  assert.equal(grass.stats().writes,writes);
  camera.position.set(0,3,45);camera.lookAt(0,0,0);assert.equal(draw(),0,'distant camera facing the player drops local detail');
  look(0);assert.equal(draw(),2);assert.equal(grass.stats().writes,writes);
  player.x=-(G.release-G.load)/2;assert.equal(draw(),1,'a cached root outside the draw distance cannot render');
  assert.equal(grass.stats().resident,2);
  player.x=0;assert.equal(draw(),2);assert.equal(planted.length,2,'returning through the margin reuses the seated roots');
  player.x=G.load-G.release-1;assert.equal(draw(),1);assert.equal(grass.stats().resident,1);
  player.x=70;look(70);assert.equal(draw(),1);assert.equal(grass.stats().resident,1);
  assert.equal(grass.mesh.instanceMatrix.array[12],70);
  camera.position.set(70,132,179);camera.lookAt(70,0,0);camera.updateMatrixWorld();
  assert.equal(draw(),0);assert.equal(grass.stats().resident,0);assert.equal(grass.mesh.visible,false);
  player.x=0;look(0);assert.equal(draw(),2);assert.deepEqual(grass.mesh.instanceMatrix.array.slice(0,32),initial);
});

test('the frustum selects whole rooted tufts and keeps each matrix and tint paired through turns',t=>{
  const owner=new Resources();t.after(()=>owner.dispose());
  const seeds=[{x:0,z:4},{x:0,z:-4},{x:3,z:-4},{x:1.2,z:-4},{x:0,z:-D.draw-1}];
  let planted=0;
  const grass=createNearbyGrass(owner,seeds,(p,o,c)=>{
    planted++;o.position.set(p.x,0,p.z);o.scale.setScalar(p.x===1.2?1.7:1);
    c.setRGB(p.z>0?.4:.8,p.x*.2,.3);
  },'frustum');
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,50);
  camera.position.set(0,.3,0);
  const player={x:0,z:0},draw=()=>grass.update(player,camera,0);
  const mesh=grass.mesh;
  const row=(i:number)=>[mesh.instanceMatrix.getComponent(i,12),mesh.instanceMatrix.getComponent(i,14),
    ...Array.from(mesh.instanceColor!.array.slice(i*3,i*3+2))].map(n=>Number(n.toFixed(3)));
  assert.equal(draw(),2,'a tuft just outside the frame remains visible if its blades intersect');
  assert.equal(grass.stats().resident,4);
  assert.deepEqual([row(0),row(1)],[[0,-4,.8,0],[1.2,-4,.8,.24]]);
  const snapshot=grass.stats().writes;
  player.x=.01;draw();assert.equal(grass.stats().writes,snapshot,'walking with unchanged coverage requires no matrix upload');
  camera.lookAt(0,.3,1);assert.equal(draw(),1);assert.deepEqual(row(0),[0,4,.4,0]);
  camera.lookAt(-1,.3,0);assert.equal(draw(),0);assert.equal(mesh.visible,false);
  camera.lookAt(0,.3,-1);assert.equal(draw(),2);assert.deepEqual([row(0),row(1)],[[0,-4,.8,0],[1.2,-4,.8,.24]]);
  assert.equal(planted,4,'turning only changes submission, never the sampled ground');
  assert.ok(!mesh.castShadow&&mesh.receiveShadow);
});

test('a crowded clearing only allocates its bounded nearest set',t=>{
  const r=new Resources();t.after(()=>r.dispose());
  const seeds=Array.from({length:G.maxTufts*2},(_,i)=>({x:G.load*i/(G.maxTufts*2),z:0})).reverse();
  let calls=0;
  const grass=createNearbyGrass(r,seeds,(p,o,c)=>{calls++;o.position.set(p.x,0,p.z);c.set(0xffffff);},'dense');
  grass.update({x:0,z:0});assert.equal(grass.mesh.count,G.maxTufts);assert.equal(calls,G.maxTufts);
  for(let i=0;i<grass.mesh.count;i++)assert.ok(grass.mesh.instanceMatrix.array[i*16+12]<=G.load/2);
  grass.update({x:500,z:0});assert.equal(grass.stats().resident,0);
  assert.equal(grass.stats().loads,grass.stats().releases);
});
