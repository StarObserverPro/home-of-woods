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
import {characterModels,parseGeometryFile} from './glb-fixtures.ts';
import {InteractionRegistry} from '../src/scene/interaction-registry.ts';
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

test('harnessed donkey plants two real hooves through the turn and rests on four at the stop',async()=>{
  const {resources,models}=await characterModels(),wagon=createMerchantWagon(models);
  const mesh=wagon.group.getObjectByName('merchant-donkey') as THREE.SkinnedMesh;
  const fork=wagon.group.getObjectByName('draught-pivot')!;
  const source=models.templates.get('merchant-donkey')!.getObjectByName(mesh.name) as THREE.SkinnedMesh;
  assert.notEqual(mesh.skeleton,source.skeleton);
  assert.equal(mesh.geometry,source.geometry);
  let freed=0;
  mesh.skeleton.computeBoneTexture();
  mesh.skeleton.boneTexture!.addEventListener('dispose',()=>freed++);
  const pos=mesh.geometry.attributes.position,point=new THREE.Vector3();
  const hooves=Array.from({length:4},()=>[] as number[]);
  // Select the actual hoof wall and sole by rest position, then evaluate
  // the skinned vertices. A bone or a bounding box could hide a floating shoe.
  for(let i=0;i<pos.count;i++)if(pos.getY(i)<.18){
    hooves[(pos.getX(i)>0?0:1)+(pos.getZ(i)>0?0:2)].push(i);
  }
  function sample(time:number,reduced=false){
    wagon.update(time,reduced);wagon.group.updateMatrixWorld(true);
    return hooves.map((indices,foot)=>{
      let lift=Infinity;
      const bounds=new THREE.Box3();
      for(const i of indices){
        mesh.getVertexPosition(i,point);bounds.expandByPoint(point);
        point.applyMatrix4(mesh.matrixWorld);
        lift=Math.min(lift,point.y-heightAt(point.x,point.z));
      }
      assert.ok(bounds.getCenter(point).x*(foot%2?-1:1)>0,'legs stay on their own side during the turn');
      return lift;
    });
  }
  const end=(MERCHANT_VISIT.stayDays-14/24)*VISUAL_DAY_SECONDS;
  try{
    const lifts=hooves.map(()=>0);
    let steered=false;
    for(const [start,finish] of [[0,MERCHANT_VISIT.arrivalSeconds],[end-MERCHANT_VISIT.departureSeconds,end]]){
      for(let step=0;step<(finish-start)*10;step++){
        const heights=sample(start+step/10);
        assert.ok(heights.filter(h=>Math.abs(h)<.002).length>=2);
        heights.forEach((h,i)=>{assert.ok(h>-.002&&h<.2);lifts[i]=Math.max(lifts[i],h);});
        steered||=Math.abs(fork.rotation.y)>.1;
        for(const side of ['L','R'])for(const end of ['Front','Back']){
          const leg=mesh.skeleton.getBoneByName(end+'LowerLeg'+side)!;
          const ankle=mesh.skeleton.getBoneByName('IK'+end+'Leg'+side)!;
          const tip=leg.children[0].getWorldPosition(point);
          assert.ok(tip.distanceTo(ankle.getWorldPosition(new THREE.Vector3()))<.002);
        }
      }
    }
    assert.ok(steered&&lifts.every(h=>h>.05));
    assert.ok(sample(MERCHANT_VISIT.arrivalSeconds).every(h=>Math.abs(h)<.002));
    assert.equal(fork.rotation.y,0);
    const head=mesh.skeleton.getBoneByName('Head')!,where=()=>head.getWorldPosition(new THREE.Vector3());
    const stopped=where();
    sample(MERCHANT_VISIT.arrivalSeconds+1);
    assert.ok(stopped.distanceTo(where())>.001);
    sample(3);
    const walked=where();
    sample(end-19);sample(3);
    assert.ok(walked.distanceTo(where())<1e-6);
    assert.ok(sample(3,true).every(h=>Math.abs(h)<.002));
    sample(20,true);const reduced=where();sample(21,true);
    assert.ok(reduced.distanceTo(where())<1e-6);
    wagon.update(end);assert.equal(wagon.group.visible,false);
  }finally{wagon.dispose();resources.dispose();}
  assert.equal(freed,1);
});

test('the draw shafts pass through the moving harness loops and the donkey picks the visitor',async()=>{
  const {resources,models}=await characterModels(),wagon=createMerchantWagon(models);
  const mesh=wagon.group.getObjectByName('merchant-donkey') as THREE.SkinnedMesh;
  const shafts=wagon.group.getObjectByName('draught-wood')!;
  const rims=mesh.userData.shaftRims as number[][];
  const ray=new THREE.Raycaster(),across=new THREE.Vector3(),centre=new THREE.Vector3();
  const blockers=makeColliders(makeTrees()).filter(c=>c.id!==CAMP_VISITOR.id);
  const end=(MERCHANT_VISIT.stayDays-14/24)*VISUAL_DAY_SECONDS;
  try{
    assert.equal(rims.length,2);
    for(const start of [0,end-MERCHANT_VISIT.departureSeconds]){
      const duration=start===0?MERCHANT_VISIT.arrivalSeconds:MERCHANT_VISIT.departureSeconds;
      for(let i=0;i<duration*10;i++){
        wagon.update(start+i/10);wagon.group.updateMatrixWorld(true);
        assert.ok(canStand(mesh.getWorldPosition(centre),blockers));
        for(const [a,b] of rims){
          mesh.getVertexPosition(a,centre).lerp(mesh.getVertexPosition(b,across),.5).applyMatrix4(mesh.matrixWorld);
          // Probe both sides of the real, exported wood at the loop centre.
          // This also catches a shaft baked in the wrong parent's coordinates.
          for(const sign of [-1,1]){
            across.set(sign,0,0).transformDirection(shafts.matrixWorld);
            ray.set(centre.clone().addScaledVector(across,.1),across.negate());
            const hit=ray.intersectObject(shafts,false)[0];
            assert.ok(hit&&hit.distance<.1);
          }
        }
      }
    }
    wagon.update(MERCHANT_VISIT.arrivalSeconds);wagon.group.updateMatrixWorld(true);
    const registry=new InteractionRegistry();
    registry.register(wagon.group,CAMP_VISITOR.id);
    const head=mesh.skeleton.getBoneByName('Head')!.getWorldPosition(centre);
    ray.set(head.clone().add(new THREE.Vector3(-2,0,0)),new THREE.Vector3(1,0,0));
    const hit=ray.intersectObjects(registry.objects(),true)[0];
    assert.equal(hit.object,mesh);
    assert.equal(registry.resolve(hit.object),CAMP_VISITOR.id);
  }finally{wagon.dispose();resources.dispose();}
});
