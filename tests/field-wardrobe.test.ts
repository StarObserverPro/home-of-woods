import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {boxItems,garments,styleIds,slotIds,canPrint,garmentFinish} from '../src/content/garments.ts';
import {LOW_TIER_AFFIX_CANDIDATES} from '../src/content/affix-vfx-library.ts';
import {createStarterState} from '../src/domain/state.ts';
import {wardrobeSnapshot,changeWardrobe} from '../src/domain/wardrobe.ts';
import {serializeInventory,prepareInventoryPersistence} from '../src/domain/inventory-persistence.ts';
import {weatherConditions} from '../src/domain/weather.ts';
import {createWeatherPresentation} from '../src/scene/weather-presentation.ts';
import {apparelSignals} from '../src/domain/wardrobe-weather.ts';
import {clockBoundary} from '../src/domain/affix-clock.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {WORLD} from '../src/content/world.ts';
import {riverX} from '../src/world/river.ts';
import {createCharacters} from '../src/scene/characters.ts';
import {localCharacterModels} from './local-character-fixture.ts';

test('all four sets use the same eight slots and never issue duplicate clothes',()=>{
  const starter=createStarterState([]).inventory,original=structuredClone(starter);
  let inventory=starter;
  for(const style of [...styleIds,'starter',...styleIds] as const){
    const next=changeWardrobe(inventory,{kind:'outfit',style},117).inventory;
    assert.equal(next.revision,inventory.revision+1);
    const worn=wardrobeSnapshot(next).slots;
    assert.equal(worn.filter(v=>v.equipped).length,8);
    for(const s of worn)assert.ok(s.equipped!.definitionId.startsWith('apparel.'+style+'-'));
    inventory=next;
  }
  assert.deepEqual(starter,original);
  assert.equal(new Set(inventory.instances!.map(i=>i.definitionId)).size,32);
  assert.equal(inventory.instances!.length,32);
  for(const entry of boxItems)inventory=changeWardrobe(inventory,{kind:'take',definitionId:entry.definitionId}).inventory;
  assert.equal(inventory.instances!.length,33);
  assert.equal(wardrobeSnapshot(inventory).slots[0].equipped?.name,'田野衬衣');
  assert.equal(garments.filter(g=>canPrint(g.slot,g.style)).length,16);
  assert.equal(new Set(garments.flatMap(g=>g.traits)).size,12);
  assert.ok(garments.flatMap(g=>g.traits).every(id=>LOW_TIER_AFFIX_CANDIDATES.some(a=>a.id===id)));
});
test('finish, dye, weave, attachments and quiet choice belong to the saved piece',()=>{
  const state=createStarterState([]);
  const a=changeWardrobe(state.inventory,{kind:'outfit',style:'trail'}).inventory;
  const instanceId=wardrobeSnapshot(a).slots[0].equipped!.instanceId;
  let b=changeWardrobe(a,{kind:'dye',instanceId,dye:'berry'}).inventory;
  b=changeWardrobe(b,{kind:'print',instanceId,print:'check'}).inventory;
  b=changeWardrobe(b,{kind:'trim',instanceId,show:false}).inventory;
  b=changeWardrobe(b,{kind:'effects',instanceId,show:false}).inventory;
  assert.equal(wardrobeSnapshot(a).slots[0].equipped!.dye,'original');
  b=changeWardrobe(b,{kind:'take',definitionId:'apparel.yard-top'}).inventory;
  assert.throws(()=>changeWardrobe(b,{kind:'dye',instanceId,dye:'ash'}));
  assert.throws(()=>changeWardrobe(b,{kind:'print',instanceId:'box-apparel.trail-feet',print:'pin'}));
  assert.throws(()=>changeWardrobe(b,{kind:'take',definitionId:'apparel.invalid'}));
  const loaded=prepareInventoryPersistence(serializeInventory(b));
  assert.equal(loaded.decision,'restored');
  if(loaded.decision!=='restored')return;
  const back=changeWardrobe(loaded.value,{kind:'equip',slotId:'player:top',instanceId}).inventory;
  const item=wardrobeSnapshot(back).slots[0].equipped!;
  assert.deepEqual([item.dye,item.print,item.hideTrim,item.quiet,item.rarityId,item.traits.length],['berry','check',true,true,'legendary',2]);
  assert.equal(garmentFinish('uncommon').attachment,false);
  assert.equal(garmentFinish('common').upgrade,false);
  assert.ok(garmentFinish('epic').trim!==garmentFinish('legendary').trim);
});
test('real camp transitions ignore spawn, repeated inside samples, a dark hearth and tiny bank reversals',()=>{
  const emit=apparelSignals(),s={time:0,x:-5,z:0,walking:false,rain:0,fire:false};
  const get=(patch:Partial<typeof s>={},dt=1)=>{Object.assign(s,patch);return emit({...s},dt);};
  assert.deepEqual(get().hits,[]);
  assert.deepEqual(get({walking:true}).hits,['player.walk-start']);
  get({walking:false});assert.deepEqual(get({walking:true}).hits,[]);
  const fire=CAMP_PROPS.fire;
  assert.deepEqual(get({x:fire.x,z:fire.z}).hits,[]);
  get({x:fire.x+6,fire:true});assert.deepEqual(get({x:fire.x+3}).hits,['place.campfire']);
  const edge=riverX(0)-WORLD.riverHalfWidth;
  assert.deepEqual(get({x:edge-2,z:0}).hits,['place.riverside']);
  get({x:edge-2.6});assert.deepEqual(get({x:edge-2}).hits,[]);
  const wet=get({rain:1},6).wet;assert.ok(wet>.9);
  const dry=get({rain:0});assert.ok(dry.wet<wet);assert.deepEqual(dry.hits,['weather.rain-stops']);
  assert.deepEqual(get().hits,[]);
  for(const id of ['time.dawn','time.midnight','time.dusk','season.first-winter'] as const){
    const t=clockBoundary(id,0,true)!,sample=apparelSignals();
    assert.equal(sample({...s,time:t-.01},0).hits.length,0);
    assert.ok(sample({...s,time:t+.01},.02).hits.includes(id));
    assert.equal(sample({...s,time:t+1},.02).hits.length,0);
  }
});
test('published skeleton carries fitted straps, gloves, finishes and a reversible weather tint',async()=>{
  const {models,resources}=await localCharacterModels(true);
  const actor=createCharacters(resources,models,[],new Map(),()=>undefined);
  try{
    const state=createStarterState([]);
    const change=(intent:Parameters<typeof changeWardrobe>[1])=>{
      state.inventory=changeWardrobe(state.inventory,intent).inventory;
      actor.update(state,false,state.time);actor.present(state.time,false,false);
      return actor.stats().localPlayer!.outfit!;
    };
    const rack=actor.player.getObjectByName('J01 · 衣箱')!;
    assert.ok(rack);
    for(const style of styleIds){
      const current=change({kind:'outfit',style});
      assert.equal(current.layers.filter(l=>l.includes('/base/')).length,8);
      assert.deepEqual(current.worn,Object.fromEntries(slotIds.map(slot=>[slot,style])));
      assert.ok(current.layers.includes('back/'+style+'/straps/'+style));
    }
    const mixed=change({kind:'take',definitionId:'apparel.town-back'});
    assert.ok(mixed.layers.includes('back/town/straps/trail'));
    assert.ok(!mixed.layers.includes('back/trail/straps/trail'));
    const hidden=change({kind:'trim',instanceId:'box-apparel.town-back',show:false});
    assert.ok(!hidden.layers.some(l=>l.startsWith('back/town/attachment/')));
    const top=rack.children.find(p=>p.visible&&p.userData.kitSlot==='top'&&p.userData.kitLayer==='base')!;
    const panel=top.children.find(p=>p instanceof THREE.SkinnedMesh&&p.material.name.startsWith('Dye.')) as THREE.SkinnedMesh;
    assert.equal(panel.skeleton.bones.length,50);assert.equal(panel.geometry.userData.garmentFold,'top');
    const mat=panel.material as THREE.MeshStandardMaterial;
    const initial=mat.color.clone(),normal=mat.normalMap,rough=mat.roughnessMap;
    assert.ok(normal&&rough);
    change({kind:'print',instanceId:'box-apparel.trail-top',print:'chevron'});
    assert.equal(mat.map?.userData.print,'chevron');
    assert.equal(mat.normalMap,normal);assert.equal(mat.roughnessMap,rough);
    const fx=actor.apparel!;
    const sky=createWeatherPresentation(resources,new THREE.Scene(),new Map());
    let end=1;
    while(end<100000 && !(weatherConditions({...state,time:end-1}).rain>0 && weatherConditions({...state,time:end}).rain===0))end++;
    assert.ok(end<100000,'a naturally ending shower is available');
    state.time=end-1;
    const rain=weatherConditions(state);
    sky.setWeather(rain,0);
    fx.update(state,8,false,rain,false,.01);
    assert.ok(mat.color.r<initial.r);
    state.time=end;
    const dry=weatherConditions(state);
    sky.setWeather(dry,.45);
    assert.equal(dry.rain,0);
    assert.ok(sky.profile.rain>0,'the visible rain is still fading');
    fx.update(state,.45,false,dry,false,.01);
    sky.dispose();
    assert.equal(fx.stats()[0].name,'雨后薄荷');
    fx.setDisplay('off');assert.equal(fx.stats().length,0);
    fx.update(state,3,false,rain,false,.01);fx.update(state,.45,false,dry,false,.01);
    assert.equal(fx.stats().length,0);
    fx.setDisplay('full');
    change({kind:'effects',instanceId:'box-apparel.trail-top',show:false});
    fx.update(state,100,false,dry,false,.01);
    assert.equal(fx.stats().length,0);assert.ok(initial.equals(mat.color));
    change({kind:'outfit',style:'starter'});
    assert.deepEqual(rack.children.filter(p=>p.visible).map(p=>p.userData.kitSlot),['waist']);
  }finally{actor.dispose();resources.dispose();}
});
