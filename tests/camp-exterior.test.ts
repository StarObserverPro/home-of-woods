import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createState} from '../src/domain/state.ts';
import {inventoryTransaction,inventoryTypeCount} from '../src/domain/inventory.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {advanceFood,startGrilledMushrooms,startMushroomSoup,startOatFlatbread} from '../src/domain/food.ts';
import {serializeWorldSave,prepareWorldSave} from '../src/domain/world-save.ts';
import {saveDigest} from '../src/domain/save-digest.ts';
import {CAMP_VISITOR} from '../src/content/characters.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {BLUEPRINTS,CAMP_EXTERIOR_BLUEPRINTS,STARTER_BLUEPRINTS} from '../src/content/workshop.ts';
import {EXTERIOR_PROFILES,FIRE_TOP_SLOT,findUpgradeProfile,upgradeHostId} from '../src/content/upgrades.ts';
import {createCampExteriors} from '../src/scene/camp-exteriors.ts';
import {createTentExterior} from '../src/scene/tent/exterior.ts';
import {auditMeshData} from '../src/scene/cabin/geometry-quality-kit/mesh-topology-audit.js';
import {makeTrees,makeColliders} from '../src/world/layout.ts';
import {workstationColliders} from '../src/domain/furniture-placement.ts';
import {canStand} from '../src/domain/navigation.ts';
import {approachUpgrade} from '../src/domain/upgrades.ts';
import {Resources} from '../src/scene/resources.ts';
import {advanceWorkshop,cancelWorkshop,tradeSupply,workshopSnapshot} from '../src/domain/workshop.ts';
import {upgradeOptions,upgradeSnapshot,beginUpgrade,mountFireTop} from '../src/domain/upgrades.ts';

const context=createSaveContext();
function campState(){
  const state=createState();
  state.inventory=inventoryTransaction(state.inventory,[
    {itemId:'wood',qualityId:'ordinary',delta:15},
    {itemId:'branch',qualityId:'ordinary',delta:24},
    {itemId:'mushroom',qualityId:'ordinary',delta:6},
  ]);
  state.workshop.blueprints=[...new Set([...state.workshop.blueprints,...CAMP_EXTERIOR_BLUEPRINTS.map(p=>p.id)])];
  return state;
}
type State=ReturnType<typeof campState>;
function build(state:State,id:string){
  const profile=findUpgradeProfile(id)!;
  assert.ok(profile, `missing part ${id}`);
  Object.assign(state.player,profile.stand);
  const message=beginUpgrade(state,id);
  assert.match(message,/开始/, `${id} ${message}`);
  const before=state.time;
  state.time=before+4.1;
  const done=advanceWorkshop(state);
  assert.ok(done?.includes('已'), `${id} ${done}`);
  assert.ok(state.workshop.upgrades[id]?.completedPaths.length);
}
async function restore(state:State){
  const save=await serializeWorldSave(state,context,{sequence:1,savedAt:100});
  const result=await prepareWorldSave(save,context);
  assert.equal(result.decision,'restored',result.diagnostics.join('; '));
  if(!('value' in result))throw new Error('missing saved world');
  return result.value;
}

test('three permanent hosts expose independent exterior parts and unique fitting blueprints',()=>{
  const state=createState();
  const fittings=(id:string)=>EXTERIOR_PROFILES.filter(p=>p.hostId===id).map(p=>p.id);
  for(const id of ['tent','cabin',CAMP_PROPS.fire.id]){
    const expected=fittings(id);
    if(id==='cabin')expected.push('cabin');
    assert.deepEqual(upgradeOptions(state,id).map(p=>p.targetId).sort(),expected.sort());
  }
  assert.equal(new Set(EXTERIOR_PROFILES.map(p=>p.id)).size,EXTERIOR_PROFILES.length);
  assert.equal(new Set(BLUEPRINTS.map(p=>p.id)).size,BLUEPRINTS.length);
  assert.equal(EXTERIOR_PROFILES.filter(p=>p.mountSlot===FIRE_TOP_SLOT).length,3);
  for(const profile of EXTERIOR_PROFILES){
    assert.ok(['tent','cabin',CAMP_PROPS.fire.id].includes(profile.hostId!));
    assert.equal(upgradeHostId(profile.id),profile.hostId);
    assert.equal(profile.paths.length,1);
    assert.equal(profile.paths[0].blueprintId, 'blueprint.'+profile.id.replace(':','-'));
    assert.ok(BLUEPRINTS.some(p=>p.kind==='upgrade'&&p.id===profile.paths[0].blueprintId&&p.targetId===profile.id));
    assert.equal(upgradeSnapshot(state,profile.id)?.near,false);
  }
});

test('all three exterior work spots are reachable from the camp and keep inspection separate from installation',()=>{
  const blockers=[...makeColliders(makeTrees()),...workstationColliders()];
  for(const targetId of ['tent:ropes','cabin:windows','camp-fire:stones']){
    const state=createState(),profile=findUpgradeProfile(targetId)!;
    assert.equal(canStand(profile.stand,blockers),true,`${targetId} work spot intersects a collider`);
    const before=structuredClone(state.inventory);
    const result=approachUpgrade(state,targetId,blockers);
    assert.match(result,/走近/, `${targetId}: ${result}`);
    assert.ok(state.route.length>0,`${targetId} requires a real route`);
    assert.equal(state.selected,profile.hostId);
    assert.equal(state.workshop.job,null);
    assert.deepEqual(state.inventory,before);
  }
});

test('fire stones use existing rocks, support is prerequisite and upper socket is reversible without material costs',async()=>{
  const state=campState();
  Object.assign(state.player,findUpgradeProfile('camp-fire:hook')!.stand);
  assert.match(beginUpgrade(state,'camp-fire:hook'),/先完成.*双柱横梁锅架/);
  const initialRevision=state.inventory.revision;
  const initialInventory=structuredClone(state.inventory);
  build(state,'camp-fire:stones');
  assert.equal(state.inventory.revision,initialRevision,'stacking existing stones is material-free');
  assert.deepEqual(state.inventory,initialInventory);
  assert.deepEqual(state.workshop.upgrades['camp-fire:stones'].investments,[]);
  assert.match(beginUpgrade(state,'camp-fire:grill'),/双柱横梁锅架/);
  build(state,'camp-fire:support');
  build(state,'camp-fire:hook');
  assert.equal(state.workshop.mounted[FIRE_TOP_SLOT],'camp-fire:hook');
  const afterHook=structuredClone(state.inventory);
  assert.match(mountFireTop(state,'camp-fire:smoker'),/还没有制作/);
  assert.deepEqual(state.inventory,afterHook);
  state.inventory=inventoryTransaction(state.inventory,[{itemId:'hardware-kit',qualityId:'ordinary',delta:2}]);
  build(state,'camp-fire:grill');
  build(state,'camp-fire:smoker');
  const completed=Object.keys(state.workshop.upgrades);
  const inventory=structuredClone(state.inventory);
  assert.match(mountFireTop(state,'camp-fire:hook'),/已装上/);
  assert.equal(state.workshop.mounted[FIRE_TOP_SLOT],'camp-fire:hook');
  assert.match(mountFireTop(state,'camp-fire:grill'),/已装上/);
  assert.equal(state.workshop.mounted[FIRE_TOP_SLOT],'camp-fire:grill');
  assert.match(mountFireTop(state,null),/收起/);
  assert.equal(state.workshop.mounted[FIRE_TOP_SLOT],undefined);
  assert.deepEqual(state.inventory,inventory,'switching never repeats the crafting debit');
  assert.deepEqual(Object.keys(state.workshop.upgrades),completed,'unequipping does not destroy crafted parts');
  assert.match(mountFireTop(state,'tent:ropes'),/没有制作/);
  assert.deepEqual(state.inventory,inventory);
  mountFireTop(state,'camp-fire:smoker');
  const loaded=await restore(state);
  assert.equal(loaded.workshop.mounted[FIRE_TOP_SLOT],'camp-fire:smoker');
  assert.deepEqual(workshopSnapshot(loaded).upgradeOptions.map(p=>p.targetId),EXTERIOR_PROFILES.filter(p=>p.hostId===CAMP_PROPS.fire.id).map(p=>p.id));
  const loadedInventory=structuredClone(loaded.inventory);
  assert.match(mountFireTop(loaded,'camp-fire:grill'),/已装上/);
  assert.deepEqual(loaded.inventory,loadedInventory);
});

test('merchant provides real canvas and hardware, while cancel or missing materials never consumes inputs',async()=>{
  const state=campState();
  state.workshop.blueprints=[...STARTER_BLUEPRINTS,'blueprint.tent-canvas'];
  Object.assign(state.player,findUpgradeProfile('tent:canvas')!.stand);
  assert.match(beginUpgrade(state,'tent:canvas'),/帆布卷还差 1/);
  state.selected=CAMP_VISITOR.id;
  Object.assign(state.player,{x:CAMP_VISITOR.x,z:CAMP_VISITOR.z});
  const mushroomBefore=inventoryTypeCount(state.inventory,'fungus.fresh');
  assert.match(tradeSupply(state,'canvas-roll'),/换得/);
  assert.equal(inventoryTypeCount(state.inventory,'fungus.fresh'),mushroomBefore-2);
  assert.equal(inventoryTypeCount(state.inventory,'supply.canvas'),1);
  const woodsBefore=inventoryTypeCount(state.inventory,'wood.log');
  assert.match(tradeSupply(state,'hardware-kit'),/换得/);
  assert.equal(inventoryTypeCount(state.inventory,'wood.log'),woodsBefore-1);
  assert.equal(inventoryTypeCount(state.inventory,'supply.hardware'),1);
  const supplyBefore=structuredClone(state.inventory);
  Object.assign(state.player,findUpgradeProfile('tent:canvas')!.stand);
  assert.match(beginUpgrade(state,'tent:canvas'),/开始/);
  state.time+=1;
  cancelWorkshop(state);
  state.time+=7;
  assert.equal(advanceWorkshop(state),null);
  assert.deepEqual(state.inventory,supplyBefore,'cancel does not consume canvas');
  build(state,'tent:canvas');
  assert.equal(inventoryTypeCount(state.inventory,'supply.canvas'),0);
  assert.equal(state.workshop.upgrades['tent:canvas'].level,1);
  const loaded=await restore(state);
  assert.equal(upgradeSnapshot(loaded,'tent:canvas')?.status,'installed');
  assert.equal(inventoryTypeCount(loaded.inventory,'supply.canvas'),0);
});

test('cabin first repair precedes interchangeable exterior improvements; paid batches survive world save',async()=>{
  const state=campState();
  Object.assign(state.player,findUpgradeProfile('cabin:windows')!.stand);
  assert.match(beginUpgrade(state,'cabin:windows'),/木屋/);
  assert.equal(state.workshop.upgrades['cabin:windows'],undefined);
  build(state,'cabin');
  build(state,'cabin:windows');
  build(state,'cabin:entry');
  const before=structuredClone(state.workshop.upgrades);
  const loaded=await restore(state);
  assert.deepEqual(loaded.workshop.upgrades,before);
  assert.equal(loaded.workshop.upgrades['cabin:windows'].level,1);
  assert.equal(loaded.workshop.upgrades['cabin:entry'].level,1);
});

test('visual fittings are attached to the original roots, mutually exclude fire tops, and remove changed canvas on disposal',()=>{
  const r=new Resources(),tent=new THREE.Group(),cabin=new THREE.Group(),fire=new THREE.Group();
  const base=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial({color:'#eee1bc'}));
  base.name='canvas_panel';tent.add(base);
  const scene=createCampExteriors(r,tent,cabin,fire);
  for(const id of ['tent:canvas','tent:ropes','tent:poles','tent:chimes','cabin:roof','cabin:windows','cabin:entry',
    'camp-fire:stones','camp-fire:support','camp-fire:hook','camp-fire:pot','camp-fire:grill','camp-fire:smoker'])assert.ok(scene.parts.has(id),id);
  assert.ok(tent.getObjectByName('fitting-tent:ropes'));
  assert.ok(cabin.getObjectByName('fitting-cabin:windows'));
  assert.ok(fire.getObjectByName('fitting-camp-fire:grill'));
  const state=campState();
  scene.update(state.workshop);
  assert.equal(base.visible,true);
  assert.equal(scene.parts.get('camp-fire:hook')!.visible,false);
  // All three crafted parts survive, but only the active top should be in the draw tree.
  state.inventory=inventoryTransaction(state.inventory,[{itemId:'canvas-roll',qualityId:'ordinary',delta:1},{itemId:'hardware-kit',qualityId:'ordinary',delta:1}]);
  for(const id of ['tent:canvas','tent:ropes','camp-fire:stones','camp-fire:support','camp-fire:hook','camp-fire:grill'])build(state,id);
  scene.update(state.workshop);
  assert.equal(base.visible,false);
  assert.equal(scene.parts.get('tent:canvas')!.visible,true);
  assert.equal(scene.parts.get('camp-fire:grill')!.visible,true);
  assert.equal(scene.parts.get('camp-fire:hook')!.visible,false);
  assert.equal(scene.stats().installed.filter(s=>s.startsWith('camp-fire:')&&['camp-fire:hook','camp-fire:grill','camp-fire:smoker'].includes(s)).length,1);
  mountFireTop(state,null);scene.update(state.workshop);
  assert.equal(scene.parts.get('camp-fire:hook')!.visible,false);
  assert.equal(scene.parts.get('camp-fire:grill')!.visible,false);
  scene.dispose();scene.dispose();
  assert.equal(tent.getObjectByName('fitting-tent:canvas'),undefined);
  assert.equal(tent.children.filter(o=>o.name.startsWith('replaced-sage')).length,0);
  base.geometry.dispose();base.material.dispose();r.dispose();
});

test('completed tent upgrades drive one grounded structure without legacy rods or duplicate frames',()=>{
  const r=new Resources(),tent=createTentExterior(r,{groundAt:()=>0});
  const scene=createCampExteriors(r,tent.group,new THREE.Group(),new THREE.Group(),
    changed=>tent.setCanvasVariant(changed?'sage':'warm'),tent.setStructure);
  const state=campState();
  scene.update(state.workshop);
  assert.equal(tent.structure.stats().guysFitted,false);
  assert.equal(tent.structure.stats().reinforced,false);
  build(state,'tent:ropes'); build(state,'tent:poles');
  const inventory=structuredClone(state.inventory),upgrades=structuredClone(state.workshop.upgrades);
  scene.update(state.workshop); scene.update(state.workshop);
  assert.equal(tent.structure.stats().guysFitted,true);
  assert.equal(tent.structure.stats().reinforced,true);
  assert.equal(tent.group.getObjectByName('tent:base-frame')!.visible,false);
  assert.equal(tent.group.getObjectByName('tent:reinforced-frame')!.visible,true);
  assert.equal(tent.group.getObjectByName('taut-guy-line'),undefined);
  assert.equal(tent.group.getObjectByName('reinforced-side-pole'),undefined);
  assert.deepEqual(state.inventory,inventory); assert.deepEqual(state.workshop.upgrades,upgrades);
  assert.ok(scene.stats().installed.includes('tent:poles'));
  assert.ok(scene.stats().installed.includes('tent:ropes'));
  scene.dispose();r.dispose();
});

test('steam stays on the fitted pot during a cooking job, follows only world time and releases on teardown',()=>{
  const r=new Resources(),fire=new THREE.Group();
  const exterior=createCampExteriors(r,new THREE.Group(),new THREE.Group(),fire);
  const pot=exterior.parts.get('camp-fire:pot')!;
  const steam=pot.getObjectByName('cooking-pot-steam') as THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>;
  const rim=pot.getObjectByName('cooking-pot-rim')!;
  assert.equal(steam.parent,pot);
  assert.ok(steam.position.y>rim.position.y&&steam.position.y<rim.position.y+.10);
  assert.equal(steam.geometry.index!.count/3,2);
  assert.equal(steam.castShadow,false);

  const state=campState();
  state.inventory=inventoryTransaction(state.inventory,[
    {itemId:'hardware-kit',qualityId:'ordinary',delta:1},
    {itemId:'food-rice',qualityId:'ordinary',delta:1},
  ]);
  const update=(reducedMotion=false)=>{
    exterior.update(state.workshop,state.food.cooking,state.time,reducedMotion);
    return exterior.stats().cookingSteam;
  };
  assert.deepEqual(update(),{visible:false,phase:0});
  for(const id of ['camp-fire:stones','camp-fire:support','camp-fire:hook','camp-fire:pot'])build(state,id);
  assert.deepEqual(update(),{visible:false,phase:0},'the fitted but idle pot emits no steam');
  state.selected=CAMP_PROPS.fire.id;
  assert.match(startMushroomSoup(state,'food-rice'),/汤已下锅/);
  assert.deepEqual(update(),{visible:true,phase:0});
  state.time+=2.25;
  assert.deepEqual(update(),{visible:true,phase:2.25});
  assert.deepEqual(update(),{visible:true,phase:2.25},'re-rendering at a held world time keeps the same wisp');
  assert.deepEqual(update(true),{visible:true,phase:0});
  exterior.update({...state.workshop,mounted:{}},state.food.cooking,state.time);
  assert.deepEqual(exterior.stats().cookingSteam,{visible:false,phase:0},'a missing visible hook rules out a plume');
  state.time+=state.food.cooking!.durationSeconds;
  assert.match(advanceFood(state)!,/煮好了/);
  assert.deepEqual(update(),{visible:false,phase:0});

  const disposed={geometry:0,material:0};
  steam.geometry.addEventListener('dispose',()=>disposed.geometry++);
  steam.material.addEventListener('dispose',()=>disposed.material++);
  exterior.dispose();
  assert.equal(fire.getObjectByName('cooking-pot-steam'),undefined);
  assert.equal(steam.parent,null);
  r.dispose();
  r.dispose();
  assert.deepEqual(disposed,{geometry:1,material:1});
});

test('the actual grill supports one closed flatbread shell and shows it only for its baking job',()=>{
  const resources=new Resources(),fire=new THREE.Group();
  const exterior=createCampExteriors(resources,new THREE.Group(),new THREE.Group(),fire);
  const grill=exterior.parts.get('camp-fire:grill')!;
  const cake=grill.getObjectByName('grill-oat-flatbread') as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
  assert.equal(cake.parent,grill);
  assert.equal(cake.castShadow,false);
  const points=cake.geometry.getAttribute('position'),index=cake.geometry.index!;
  const verts=Array.from({length:points.count},(_,i)=>[points.getX(i),points.getY(i),points.getZ(i)]);
  const faces=Array.from({length:index.count/3},(_,i)=>[index.getX(i*3),index.getX(i*3+1),index.getX(i*3+2)]);
  const audit=auditMeshData({verts,faces});
  assert.equal(audit.ok,true,JSON.stringify(audit.issues));
  assert.equal(faces.length,192);
  const size=cake.geometry.boundingBox!.getSize(new THREE.Vector3());
  assert.ok(size.x>.38&&size.x<.46&&size.y>.05&&size.y<.07&&size.z>.34&&size.z<.42);

  const state=campState();
  state.inventory=inventoryTransaction(state.inventory,[
    {itemId:'hardware-kit',qualityId:'ordinary',delta:2},
    {itemId:'food-oats',qualityId:'ordinary',delta:1},
  ]);
  for(const id of ['camp-fire:stones','camp-fire:support','camp-fire:hook','camp-fire:pot','camp-fire:grill'])build(state,id);
  const update=()=>{exterior.update(state.workshop,state.food.cooking,state.time);return exterior.stats().grillFood;};
  assert.deepEqual(update(),{visible:false,doneness:0,recipe:null});
  state.selected=CAMP_PROPS.fire.id;
  assert.match(startOatFlatbread(state),/烤网/);
  assert.deepEqual(update(),{visible:true,doneness:0,recipe:'oat-flatbread'});

  fire.updateMatrixWorld(true);
  const hangers=grill.getObjectByName('grill-hangers') as THREE.Mesh<THREE.BufferGeometry>;
  assert.equal(hangers.geometry.index!.count/3,96,'four steel hangers share one mesh');
  const beam=exterior.parts.get('camp-fire:support')!.getObjectByName('cooking-crossbeam')!;
  const beamBounds=new THREE.Box3().setFromObject(beam),cakeBounds=new THREE.Box3().setFromObject(cake);
  const hangerPoints=hangers.geometry.getAttribute('position');
  const hangerVertices=Array.from({length:hangerPoints.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(hangerPoints,i).applyMatrix4(hangers.matrixWorld));
  const sideFrames=grill.children.filter(part=>part.name==='grill-frame'&&Math.abs(part.position.x)>.5);
  assert.equal(sideFrames.length,2);
  for(const frame of sideFrames){
    const frameBounds=new THREE.Box3().setFromObject(frame),side=Math.sign(frame.position.x);
    assert.ok(hangerVertices.some(point=>Math.sign(point.x)===side&&beamBounds.containsPoint(point)),'each side enters the existing crossbeam');
    for(const end of [-1,1])assert.ok(hangerVertices.some(point=>Math.sign(point.z)===end&&frameBounds.containsPoint(point)),'both suspension points enter the same side frame');
  }
  assert.ok(hangerVertices.every(point=>Math.abs(point.x)>cakeBounds.max.x+.25),'hangers stay clear of the cooking surface');
  const bars=grill.children.filter(part=>part.name==='removable-grill-bar'&&Math.abs(part.position.x-cake.position.x)<.15);
  assert.equal(bars.length,2);
  for(const bar of bars){
    const crown=new THREE.Box3().setFromObject(bar).max.y;
    const below=new THREE.Raycaster(new THREE.Vector3(bar.position.x,crown-.10,cake.position.z),new THREE.Vector3(0,1,0));
    const bottom=below.intersectObject(cake)[0];
    assert.ok(bottom&&Math.abs(bottom.point.y-crown)<.00001,'flat underside touches each actual bar crown');
  }

  const startingColor=cake.material.color.clone(),duration=state.food.cooking!.durationSeconds;
  state.time+=duration*.5;
  assert.deepEqual(update(),{visible:true,doneness:.5,recipe:'oat-flatbread'});
  assert.ok(cake.material.color.g<startingColor.g);
  assert.deepEqual(update(),{visible:true,doneness:.5,recipe:'oat-flatbread'});
  exterior.update({...state.workshop,mounted:{[FIRE_TOP_SLOT]:'camp-fire:hook'}},state.food.cooking,state.time);
  assert.deepEqual(exterior.stats().grillFood,{visible:false,doneness:0,recipe:null});
  assert.deepEqual(exterior.stats().cookingSteam,{visible:false,phase:0},'a grill job never makes the pot steam');
  state.time+=duration;
  assert.ok(advanceFood(state));
  assert.deepEqual(update(),{visible:false,doneness:0,recipe:null});
  exterior.dispose();
  assert.equal(cake.parent,null);
  resources.dispose();
});

test('one grill mesh presents two supported mushroom caps for the fresh mushroom job',()=>{
  const resources=new Resources(),fire=new THREE.Group();
  const exterior=createCampExteriors(resources,new THREE.Group(),new THREE.Group(),fire);
  const grill=exterior.parts.get('camp-fire:grill')!;
  const mushrooms=grill.getObjectByName('grill-mushroom-caps') as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
  const cake=grill.getObjectByName('grill-oat-flatbread')!;
  const points=mushrooms.geometry.getAttribute('position'),index=mushrooms.geometry.index!;
  const verts=Array.from({length:points.count},(_,i)=>[points.getX(i),points.getY(i),points.getZ(i)]);
  const faces=Array.from({length:index.count/3},(_,i)=>[index.getX(i*3),index.getX(i*3+1),index.getX(i*3+2)]);
  const audit=auditMeshData({verts,faces},{maxComponents:2});
  assert.equal(audit.ok,true,JSON.stringify(audit.issues));
  assert.equal(faces.length,240);
  assert.equal(mushrooms.castShadow,false);

  const state=campState();
  state.inventory=inventoryTransaction(state.inventory,[{itemId:'hardware-kit',qualityId:'ordinary',delta:2}]);
  for(const id of ['camp-fire:stones','camp-fire:support','camp-fire:hook','camp-fire:pot','camp-fire:grill'])build(state,id);
  state.selected=CAMP_PROPS.fire.id;
  exterior.update(state.workshop);
  assert.equal(mushrooms.visible,false);
  assert.match(startGrilledMushrooms(state),/烤网/);
  exterior.update(state.workshop,state.food.cooking,state.time);
  assert.deepEqual(exterior.stats().grillFood,{visible:true,doneness:0,recipe:'grilled-mushrooms'});
  assert.equal(cake.visible,false);

  fire.updateMatrixWorld(true);
  const bars=grill.children.filter(part=>part.name==='removable-grill-bar'&&Math.abs(part.position.x-mushrooms.position.x)<.15);
  assert.equal(bars.length,2);
  for(const bar of bars){
    const crown=new THREE.Box3().setFromObject(bar).max.y;
    const fromBelow=new THREE.Raycaster(new THREE.Vector3(bar.position.x,crown-.10,mushrooms.position.z),new THREE.Vector3(0,1,0));
    const hit=fromBelow.intersectObject(mushrooms)[0];
    assert.ok(hit&&Math.abs(hit.point.y-crown)<.00001,'a cut cap bottom directly rests on each grill bar');
  }

  const raw=mushrooms.material.color.clone(),duration=state.food.cooking!.durationSeconds;
  state.time+=duration/2;
  exterior.update(state.workshop,state.food.cooking,state.time);
  assert.deepEqual(exterior.stats().grillFood,{visible:true,doneness:.5,recipe:'grilled-mushrooms'});
  assert.ok(mushrooms.material.color.g<raw.g);
  exterior.update({...state.workshop,mounted:{[FIRE_TOP_SLOT]:'camp-fire:hook'}},state.food.cooking,state.time);
  assert.deepEqual(exterior.stats().grillFood,{visible:false,doneness:0,recipe:null});
  assert.deepEqual(exterior.stats().cookingSteam,{visible:false,phase:0});
  state.time+=duration;
  assert.ok(advanceFood(state));
  exterior.update(state.workshop,state.food.cooking,state.time);
  assert.equal(mushrooms.visible,false);
  exterior.dispose();
  assert.equal(mushrooms.parent,null);
  resources.dispose();
});

test('invalid mounted fitting data protects the save; old workshop snapshots learn basic new plans',async()=>{
  const state=campState();
  build(state,'camp-fire:stones');build(state,'camp-fire:support');build(state,'camp-fire:hook');
  const saved=JSON.parse(await serializeWorldSave(state,context,{sequence:1,savedAt:100}));
  saved.world.workshop.mounted[FIRE_TOP_SLOT]='tent:ropes';
  const {checksum,...core}=saved;void checksum;
  const wrong=JSON.stringify({...core,checksum:await saveDigest(core)});
  const protectedSave=await prepareWorldSave(wrong,context);
  assert.equal(protectedSave.decision,'protected');
  const old=JSON.parse(await serializeWorldSave(createState(),context,{sequence:2,savedAt:101}));
  delete old.world.workshop.mounted;
  old.world.workshop.blueprints=['blueprint.cabin-repair'];
  const {checksum:oldChecksum,...oldCore}=old;void oldChecksum;
  const migrated=await prepareWorldSave(JSON.stringify({...oldCore,checksum:await saveDigest(oldCore)}),context);
  assert.equal(migrated.decision,'restored');
  if(!('value' in migrated))throw Error('Legacy snapshot protected unexpectedly');
  for(const id of STARTER_BLUEPRINTS)assert.ok(migrated.value.workshop.blueprints.includes(id));
  assert.deepEqual(migrated.value.workshop.mounted,{});
});
