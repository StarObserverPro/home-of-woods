import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {localCharacterModels,localCharacterGLTF} from './local-character-fixture.ts';
import {characterModels,parseGeometryFile} from './glb-fixtures.ts';
import {createCharacterWardrobe} from '../src/scene/character-wardrobe.ts';
import {createWardrobeVisual} from '../src/scene/wardrobe-visual.ts';
import {DEFAULT_WARDROBE,resolveWardrobe,wardrobeForMountedItems,WARDROBE_CAPABILITIES} from '../src/content/wardrobe-preview.ts';
import {createCharacters} from '../src/scene/characters.ts';
import {makeTrees} from '../src/world/layout.ts';
import {createState,createStarterState} from '../src/domain/state.ts';
import {starterWardrobeItems} from '../src/content/wardrobe.ts';
import {buildExpeditionActor} from '../src/scene/expedition-actor.ts';
import {Resources} from '../src/scene/resources.ts';

test('the retained KayKit action-driver wardrobe accepts independent bone-following hair, outfits, hats and packs',async()=>{
  const {resources,models}=await characterModels();
  const first=models.clone('ranger'),other=models.clone('ranger');
  const wardrobe=createCharacterWardrobe(resources,first,models);
  const otherWardrobe=createCharacterWardrobe(resources,other,models);
  const root=first.getObjectByName('wardrobe:hair:ponytail:head')!;
  assert.ok(root instanceof THREE.Group);
  assert.ok(root.parent instanceof THREE.Bone);
  assert.equal(root.parent.name,'head');
  assert.equal(root.visible,false,'default keeps reviewed character model unchanged');
  const look=resolveWardrobe({
    hair:'ponytail',top:'work-jacket',bottom:'patched-trousers',
    footwear:'boots',headwear:'straw',back:'pack',
  });
  wardrobe.apply(look);
  for(const name of [
    'wardrobe:hair:ponytail:head',
    'wardrobe:top:work-jacket:chest',
    'wardrobe:top:work-jacket:upperarml',
    'wardrobe:top:work-jacket:lowerarmr',
    'wardrobe:bottom:patched-trousers:lowerlegr',
    'wardrobe:footwear:boots:footl',
    'wardrobe:headwear:straw:head',
    'wardrobe:back:pack:chest',
  ]){
    const object=first.getObjectByName(name);
    assert.ok(object,name);
    assert.equal(object!.visible,true,name);
  }
  const packPart=first.getObjectByName('wardrobe:back:pack:chest')!;
  const leftBow=packPart.getObjectByName('bow-left')!;
  const rightBow=packPart.getObjectByName('bow-right')!;
  assert.ok(leftBow instanceof THREE.Group&&rightBow instanceof THREE.Group);
  wardrobe.update(2,true,false);
  assert.equal(leftBow.rotation.z,0,'planned bow trait must not run by default');
  assert.equal(rightBow.rotation.z,0);
  assert.equal(other.getObjectByName('wardrobe:hair:ponytail:head')!.visible,false,
    'one actor never equips another');
  wardrobe.update(1.5,true,false);
  assert.equal(wardrobe.stats().look.hair,'ponytail');
  assert.ok(wardrobe.stats().hiddenBaseHairFaces>0,'alternate hair must conceal the original hair atlas islands');
  assert.deepEqual(otherWardrobe.stats().look,DEFAULT_WARDROBE);
  assert.equal(WARDROBE_CAPABILITIES.realClothSimulation,'unsupported');
  assert.throws(()=>resolveWardrobe({hair:'unregistered' as 'original'}),/Unknown wardrobe/);
  wardrobe.apply(DEFAULT_WARDROBE);
  assert.equal(root.visible,false);
  wardrobe.dispose();wardrobe.dispose();otherWardrobe.dispose();
  assert.equal(first.getObjectByName('wardrobe:hair:ponytail:head'),undefined);
  resources.dispose();
});

test('an actual mounted owned item overrides preview but keeps unique inventory source untouched',()=>{
  const base=resolveWardrobe({hair:'swept',headwear:'beanie',back:'none'});
  const instances=[
    {instanceId:'hat-a',definitionId:'travel.sun-hat',rarityId:'epic',
      traits:[{id:'future-shade',value:2}],location:{kind:'mounted',hostId:'player',slotId:'player:headwear'}},
    {instanceId:'pack-a',definitionId:'travel.backpack',
      location:{kind:'mounted',hostId:'player',slotId:'player:back-gear'}},
    {instanceId:'hat-b',definitionId:'travel.sun-hat',
      location:{kind:'inventory'}},
    {instanceId:'jacket-a',definitionId:'apparel.work-jacket',
      location:{kind:'mounted',hostId:'player',slotId:'player:upper-body'}},
    {instanceId:'boots-a',definitionId:'apparel.work-boots',
      location:{kind:'mounted',hostId:'player',slotId:'player:footwear'}},
  ];
  const frozen=JSON.stringify(instances);
  const seen=wardrobeForMountedItems(base,instances);
  assert.equal(seen.headwear,'straw');assert.equal(seen.back,'pack');
  assert.equal(seen.top,'work-jacket');assert.equal(seen.footwear,'boots');
  assert.equal(seen.hair,'swept');
  assert.equal(JSON.stringify(instances),frozen,'presentation does not write ownership or traits');
  assert.equal(base.headwear,'beanie');
});

test('the KayKit driver adapter mounts equipment on an explicitly supplied active-body fixture',async()=>{
  const {resources,models}=await characterModels();
  const driver=models.clone('ranger'),activeBody=new THREE.Group();
  driver.visible=false;
  const pack=new THREE.Group(),scarf=new THREE.Group();
  const travelPack=new THREE.Group();
  activeBody.add(pack,scarf,travelPack);
  const gloveChanges:boolean[]=[];
  const starter=createWardrobeVisual(resources,driver,models,{pack,scarf,setGloves:visible=>gloveChanges.push(visible)});
  const wardrobe=createCharacterWardrobe(resources,driver,models,travelPack);
  const inventory=createState(makeTrees()).inventory;
  inventory.instances=starterWardrobeItems();
  starter.update(inventory);
  const starterPack=pack.getObjectByName('starter-small-pack')!;
  const linenScarf=scarf.getObjectByName('starter-linen-scarf')!;
  assert.equal(starterPack.visible,true);
  assert.equal(linenScarf.visible,true);
  assert.equal(gloveChanges.at(-1),true);
  const largerPack=travelPack.getObjectByName('wardrobe:back:pack:chest')!;
  wardrobe.apply(resolveWardrobe({back:'pack'}));
  starter.update(inventory,true);
  assert.equal(largerPack.visible,true);
  assert.equal(starterPack.visible,false);
  wardrobe.apply(DEFAULT_WARDROBE);
  inventory.instances=inventory.instances.filter(item=>item.definitionId!=='apparel.starter-work-gloves');
  starter.update(inventory);
  assert.equal(largerPack.visible,false);
  assert.equal(starterPack.visible,true);
  assert.equal(gloveChanges.at(-1),false);
  starter.dispose();wardrobe.dispose();
  assert.ok(activeBody.children.every(mount=>mount.children.length===0));
  resources.dispose();
});

test('the published J01 player keeps its supported shirt and hat across regular and procedural drivers',async()=>{
  const {models,resources}=await localCharacterModels(),trees=makeTrees(),forest=models.createForest(trees);
  const characters=createCharacters(resources,models,trees,forest.selections),state=createStarterState(trees);
  characters.setWardrobe({top:'field-shirt',headwear:'cap',back:'pack'});
  characters.setInspection('wardrobe');characters.update(state);characters.present(state.time,false,false);
  const body=characters.player.getObjectByName('J01 林工')!;
  assert.ok(body.visible&&body.getObjectByName('Pelvis') instanceof THREE.Bone);
  const visiblePart=(part:string)=>{
    const parts:THREE.Object3D[]=[];body.traverse(object=>{if(object.userData.j01Part===part)parts.push(object);});
    assert.ok(parts.length>0,`the published model contains ${part}`);return parts.every(object=>object.visible);
  };
  let stats=characters.stats();
  assert.equal(stats.model,'J01 林工');assert.equal(stats.localPlayer?.shirt,'shirt-canvas');
  assert.equal(visiblePart('shirt-canvas'),true);assert.equal(visiblePart('shirt-indigo'),false);assert.equal(visiblePart('beret'),true);
  assert.equal(stats.mode,'idle');assert.equal(stats.inspection,'wardrobe');
  assert.equal(stats.wardrobe.standard.look.top,'field-shirt');
  assert.equal(stats.wardrobe.action.look.top,'field-shirt');
  assert.equal(characters.player.getObjectByName('forestry-hand-axe')!.visible,false);
  characters.setInspection(null);state.player.moving=true;state.time=.33;characters.update(state);characters.present(state.time,false,false);
  stats=characters.stats();assert.equal(stats.mode,'walk');
  assert.equal(stats.localPlayer?.shirt,'shirt-canvas');assert.equal(visiblePart('shirt-canvas'),true);
  assert.equal(stats.wardrobe.action.look.headwear,'cap');
  characters.dispose();resources.dispose();
});

test('the published J01 player replaces its one visible starter pack without moving inventory',async()=>{
  const {models,resources}=await localCharacterModels(),trees=makeTrees();
  const characters=createCharacters(resources,models,trees,new Map()),state=createStarterState(trees);
  const inventory=JSON.stringify(state.inventory);
  const body=characters.player.getObjectByName('J01 林工')!;
  assert.ok(body.visible&&body.getObjectByName('Pelvis') instanceof THREE.Bone);
  const packs=(name:string)=>{
    const result:THREE.Object3D[]=[];
    body.traverse(object=>{if(object.name===name)result.push(object);});
    return result;
  };
  try{
    characters.update(state);characters.present(state.time,false,false);
    const starter=packs('starter-small-pack'),travel=packs('wardrobe:back:pack:chest');
    assert.equal(starter.length,1,'one starter pack belongs to the visible J01 body');
    assert.equal(travel.length,1,'one travel pack uses the same visible J01 owner');
    assert.ok(starter.every(pack=>pack.visible));assert.ok(travel.every(pack=>!pack.visible));
    characters.setWardrobe({back:'pack'});characters.update(state);characters.present(state.time,false,false);
    assert.ok(starter.every(pack=>!pack.visible),'selecting a travel pack hides each starter pack');
    assert.ok(travel.every(pack=>pack.visible));
    characters.player.updateMatrixWorld(true);
    for(const pack of travel){
      const center=characters.player.worldToLocal(new THREE.Box3().setFromObject(pack).getCenter(new THREE.Vector3()));
      assert.ok(center.z<0,'the pack body remains behind J01 in the gameplay forward frame');
    }
    characters.setWardrobe({back:'none'});characters.update(state);characters.present(state.time,false,false);
    assert.ok(starter.every(pack=>pack.visible),'leaving the preview restores the equipped starter pack');
    assert.ok(travel.every(pack=>!pack.visible));
    assert.equal(JSON.stringify(state.inventory),inventory,'appearance never changes owned items');
  }finally{characters.dispose();resources.dispose();}
});

test('forest entry keeps the published J01 equipment and replaces the starter pack with the owned travel pack',async()=>{
  for(const travelling of [false,true]){
    const [player,motions,fieldPack,fieldScarf]=await Promise.all([
      'player','motions','field-pack','field-scarf',
    ].map(name=>parseGeometryFile('public/assets/characters/'+name+'.glb')));
    const resources=new Resources(),j01=await localCharacterGLTF();
    for(const model of [player,motions,fieldPack,fieldScarf,j01])model.scene.traverse(object=>{
      if(object instanceof THREE.SkinnedMesh)resources.own(object.skeleton);
      if(object instanceof THREE.Mesh){
        resources.own(object.geometry);
        for(const material of Array.isArray(object.material)?object.material:[object.material])resources.own(material);
      }
    });
    const instances=starterWardrobeItems();
    if(travelling)instances.push({instanceId:'trail-pack',definitionId:'travel.backpack',blueprintId:'blueprint.travel-pack',
      createdAt:0,rarityId:'common',traits:[],location:{kind:'mounted',hostId:'player',slotId:'player:back-gear'}});
    const before=JSON.stringify(instances),decoration={...motions,scene:new THREE.Group()};
    const actor=buildExpeditionActor(resources,{player,motions,fieldPack,fieldScarf,mushrooms:decoration,branches:decoration,j01},
      {instances,reducedMotion:false});
    const body=actor.root.getObjectByName('J01 林工')!;
    const starter=body.getObjectByName('starter-small-pack')!,travel=body.getObjectByName('wardrobe:back:pack:chest')!;
    const scarf=body.getObjectByName('starter-linen-scarf')!;
    try{
      assert.equal(actor.stats().model,'J01 林工');
      assert.ok(body.visible&&starter&&travel&&scarf,'all equipment is present on the visible published J01');
      assert.equal(starter.visible,!travelling);assert.equal(travel.visible,travelling);assert.equal(scarf.visible,true);
      const parent=(travelling?travel:starter).parent!;
      const localPosition=(travelling?travel:starter).position.clone();
      for(const time of [0,.15,.3,.45]){
        actor.update({x:time*actor.walkSpeed,y:0,z:0,facing:.2,speed:actor.walkSpeed,gathering:null,carryingWood:false,groundAt:()=>0},.15);
        assert.equal((travelling?travel:starter).parent,parent,'walking keeps equipment on the same animated anchor');
        assert.deepEqual((travelling?travel:starter).position.toArray(),localPosition.toArray());
      }
      assert.equal(JSON.stringify(instances),before,'entering the forest preserves equipment ownership');
    }finally{actor.dispose();resources.dispose();}
    assert.equal(starter.parent,null,'disposing the forest detaches its equipment root');
    assert.equal(travel.parent,null);
  }
});
