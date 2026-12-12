import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CAMP_VISITOR,VILLAGER_MODELS} from '../src/content/characters.ts';
import {PASSERS_BY} from '../src/content/camp-visitors.ts';
import {MERCHANT_VISIT,merchantVisitAt} from '../src/content/merchant.ts';
import {VISUAL_DAY_SECONDS} from '../src/content/scene-props.ts';
import {canStand} from '../src/domain/navigation.ts';
import {createStarterState} from '../src/domain/state.ts';
import {caravanPose} from '../src/scene/caravan-route.ts';
import {createCharacters} from '../src/scene/characters.ts';
import {createMerchantWagon} from '../src/scene/merchant-wagon.ts';
import {createVillagers} from '../src/scene/villagers.ts';
import {makeColliders,makeTrees} from '../src/world/layout.ts';
import {heightAt} from '../src/world/surface.ts';
import {parseGeometryFile} from './glb-fixtures.ts';
import {localCharacterModels} from './local-character-fixture.ts';

// Use the visible, skinned vertices. Imported bounds include hidden outfits and bind poses.
function silhouette(actor:THREE.Group){
  const all=new THREE.Box3(),head=new THREE.Box3(),torso=new THREE.Box3(),p=new THREE.Vector3();
  actor.updateMatrixWorld(true);
  const local=actor.matrixWorld.clone().invert();
  actor.traverseVisible(mesh=>{
    if(!(mesh instanceof THREE.Mesh))return;
    let attachment:THREE.Object3D|null=mesh.parent;
    while(attachment&&!(attachment instanceof THREE.Bone))attachment=attachment.parent;
    const {skinIndex,skinWeight,position}=mesh.geometry.attributes;
    const indices=mesh.geometry.index;
    for(let i=0;i<(indices?.count??position.count);i++){
      const j=indices?indices.getX(i):i;
      mesh.getVertexPosition(j,p).applyMatrix4(mesh.matrixWorld).applyMatrix4(local).multiply(actor.scale);
      all.expandByPoint(p);
      let joint=attachment?.name??'';
      if(mesh instanceof THREE.SkinnedMesh){
        let best=0;
        for(let k=1;k<4;k++)if(skinWeight.getComponent(j,k)>skinWeight.getComponent(j,best))best=k;
        joint=mesh.skeleton.bones[skinIndex.getComponent(j,best)].name;
        if(/head/i.test(joint))head.expandByPoint(p);
      }
      if(/chest|hips|spine|pelvis/i.test(joint))torso.expandByPoint(p);
    }
  });
  return {height:all.getSize(p).y,head:head.getSize(p).x,torso:torso.getSize(p).x};
}

test('the merchant keeps the original aspect ratio, a larger head and a compact body next to the published J01',async()=>{
  const {resources,models}=await localCharacterModels(),actors=createCharacters(resources,models,[],new Map());
  const state=createStarterState([]);state.time=25;
  try{
    actors.update(state,false,6);actors.present(6,false,false);
    const {x,y,z}=actors.visitor.scale;
    assert.equal(x,y);assert.equal(y,z);
    const hero=silhouette(actors.player),guest=silhouette(actors.visitor);
    assert.ok(guest.height>hero.height*.58&&guest.height<hero.height*.75);
    assert.ok(guest.head>hero.head&&guest.head<hero.head*1.5);
    assert.ok(guest.torso>0&&guest.torso<=hero.torso*1.05);
  }finally{actors.dispose();resources.dispose();}
});

test('the support sole stays planted while the other foot clears the ground',async()=>{
  const {resources,models}=await localCharacterModels(),actors=createCharacters(resources,models,[],new Map());
  const state=createStarterState([]),last=new THREE.Vector3();
  let previous=-1,lift=0,changes=0;
  try{
    for(let i=0;i<120;i++){
      state.time=3+i/60;
      actors.update(state,false,state.time);
      const feet=actors.footContacts().filter(f=>f.id.startsWith(CAMP_VISITOR.id));
      assert.equal(feet.length,2);
      const index=actors.stats().merchant.phase<.5?0:1;
      const planted=feet[index].position,swing=feet[1-index].position;
      assert.ok(Math.abs(planted.y-heightAt(planted.x,planted.z))<.01);
      if(index===previous)assert.ok(planted.distanceTo(last)<.002);
      else changes++;
      lift=Math.max(lift,swing.y-heightAt(swing.x,swing.z));
      last.copy(planted);previous=index;
    }
    assert.ok(changes>=5&&lift>.04);
  }finally{actors.dispose();resources.dispose();}
});

test('the caravan walks clear of the camp, trades at the original stop and turns before the calendar rolls over',()=>{
  const blockers=makeColliders(makeTrees()).filter(c=>c.id!==CAMP_VISITOR.id);
  const end=(MERCHANT_VISIT.stayDays-14/24)*VISUAL_DAY_SECONDS;
  const leave=end-MERCHANT_VISIT.departureSeconds;
  const parked=caravanPose(MERCHANT_VISIT.arrivalSeconds)!;
  assert.ok(parked.parked);assert.equal(parked.px,CAMP_VISITOR.x);assert.equal(parked.pz,CAMP_VISITOR.z);
  assert.ok(merchantVisitAt(leave-1).parked);
  assert.ok(merchantVisitAt(leave+1).departing&&!merchantVisitAt(leave+1).parked);
  for(const [start,finish] of [[0,MERCHANT_VISIT.arrivalSeconds],[leave,end]]){
    let prior=caravanPose(start)!;
    for(let i=0;i<(finish-start)*10;i++){
      const pose=caravanPose(start+i/10)!;
      assert.ok(canStand({x:pose.px,z:pose.pz},blockers)&&canStand(pose,blockers));
      assert.ok(Math.hypot(pose.px-prior.px,pose.pz-prior.pz)<.13);
      assert.ok(pose.rolled>=prior.rolled&&pose.walked>=prior.walked);
      prior=pose;
    }
  }
  assert.equal(caravanPose(end),null);
  const next=VISUAL_DAY_SECONDS*MERCHANT_VISIT.intervalDays;
  assert.equal(caravanPose(next-1),null);assert.deepEqual(caravanPose(next),caravanPose(0));
});

test('each local passer-by walks to a distinct reachable stop, looks at the camp and goes back',async()=>{
  const {resources,models}=await localCharacterModels(),state=createStarterState([]);
  const blockers=makeColliders(makeTrees()),view=createVillagers(models,()=>blockers);
  const destinations=new Set<string>();
  try{
    for(const [index,id] of VILLAGER_MODELS.entries()){
      const gltf=await parseGeometryFile('sources/np120/villagers/'+id+'.glb');
      models.templates.set(id,gltf.scene);models.animations.set(id,gltf.animations);
      const start=VISUAL_DAY_SECONDS*(index*3+1.25/24);
      const sample=(elapsed:number)=>{state.time=start+elapsed;view.update(state,false);return view.stats();};
      const arrival=sample(1);
      assert.equal(arrival.model,id);assert.ok(arrival.moving&&arrival.speed!>.9&&arrival.speed!<1.5);
      let elapsed=2;
      while(elapsed<60&&sample(elapsed).moving)elapsed++;
      const {stop,look}=PASSERS_BY[id],guest=view.group.getObjectByName(id)!;
      assert.equal(sample(elapsed+1).model,id);
      assert.ok(Math.hypot(guest.position.x-stop.x,guest.position.z-stop.z)<1e-5);
      assert.ok(Math.cos(guest.rotation.y-Math.atan2(look.x-stop.x,look.z-stop.z))>.99);
      destinations.add([stop.x,stop.z].join(','));
      assert.ok(sample(elapsed+14).moving);
      assert.equal(sample(130).model,null);assert.equal(view.footContacts().length,0);
    }
    assert.equal(destinations.size,VILLAGER_MODELS.length);
  }finally{view.dispose();resources.dispose();}
});

test('all four donkey legs link a fixed socket to a hoof on the path, including through the turn',async()=>{
  const {resources,models}=await localCharacterModels(),wagon=createMerchantWagon(resources,models.clone('merchant-wagon'));
  try{
    const belly=wagon.group.getObjectByName('donkey-body') as THREE.Mesh;
    const legs=belly.parent!.children.filter(o=>o.name==='donkey-leg') as THREE.Mesh[];
    const hooves=belly.parent!.children.filter(o=>o.name==='donkey-hoof') as THREE.Mesh[];
    assert.equal(legs.length,4);assert.equal(hooves.length,4);
    for(const mesh of [...legs,...hooves])mesh.geometry.computeBoundingBox();
    const sockets:THREE.Vector3[]=[];
    const end=(MERCHANT_VISIT.stayDays-14/24)*VISUAL_DAY_SECONDS;
    for(const start of [0,end-MERCHANT_VISIT.departureSeconds]){
      const duration=start===0?MERCHANT_VISIT.arrivalSeconds:MERCHANT_VISIT.departureSeconds;
      for(let step=0;step<duration*10;step++){
        wagon.update(start+step/10);wagon.group.updateMatrixWorld(true);
        let grounded=0;
        for(const [i,leg] of legs.entries()){
          const bounds=leg.geometry.boundingBox!;
          const top=leg.localToWorld(new THREE.Vector3(0,bounds.max.y,0));
          if(!sockets[i]){
            // The actual belly must wrap the socket both above and below.
            for(const dy of [-1,1]){
              const axis=new THREE.Vector3(0,dy,0);
              const probe=new THREE.Raycaster(top.clone().addScaledVector(axis,-2),axis,0,2);
              assert.ok(probe.intersectObject(belly,false).length>0);
            }
            sockets[i]=belly.worldToLocal(top.clone());
          }
          assert.ok(belly.worldToLocal(top).distanceTo(sockets[i])<1e-5);
          const hoof=hooves[i],bottom=leg.localToWorld(new THREE.Vector3(0,bounds.min.y,0));
          assert.ok(hoof.geometry.boundingBox!.containsPoint(hoof.worldToLocal(bottom)));
          const sole=hoof.localToWorld(new THREE.Vector3(0,hoof.geometry.boundingBox!.min.y,0));
          const lift=sole.y-heightAt(sole.x,sole.z);
          assert.ok(lift>-.001&&lift<.13);
          if(lift<.001)grounded++;
        }
        assert.ok(grounded>=2);
      }
    }
  }finally{wagon.dispose();resources.dispose();}
});
