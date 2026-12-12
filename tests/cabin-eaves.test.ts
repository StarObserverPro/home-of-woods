import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CABIN_EAVES_BLUEPRINTS} from '../src/content/workshop.ts';
import {CABIN_REPAIR_STAND} from '../src/content/upgrades.ts';
import {createState} from '../src/domain/state.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {prepareWorldSave,serializeWorldSave} from '../src/domain/world-save.ts';
import {inventoryTransaction,inventoryTypeCount} from '../src/domain/inventory.ts';
import {advanceWorkshop,cancelWorkshop,validateWorkshop} from '../src/domain/workshop.ts';
import {beginUpgrade} from '../src/domain/upgrades.ts';
import {createCabinEaves} from '../src/scene/cabin/eaves.ts';
import {Resources} from '../src/scene/resources.ts';

function stock(){
  const s=createState();
  Object.assign(s.player,CABIN_REPAIR_STAND);
  s.inventory=inventoryTransaction(s.inventory,[
    {itemId:'wood',qualityId:'ordinary',delta:3},
    {itemId:'branch',qualityId:'ordinary',delta:7},
    {itemId:'hardware-kit',qualityId:'ordinary',delta:1},
  ]);
  return s;
}
function fit(s:ReturnType<typeof stock>,id:string){
  assert.match(beginUpgrade(s,id),/开始/);
  s.time+=s.workshop.job!.durationSeconds+.1;
  assert.match(advanceWorkshop(s)??'',/已/);
}

test('cabin drawings, paid work, cancellation and persisted upgrades use the existing repair ledger',async()=>{
  const s=stock(),before=structuredClone(s.inventory);
  for(const plan of CABIN_EAVES_BLUEPRINTS){
    assert.ok(s.workshop.blueprints.includes(plan.id));
    assert.match(beginUpgrade(s,plan.targetId),/先完成.*木屋/);
  }
  assert.deepEqual(s.inventory,before);
  const old={...s.workshop,blueprints:['blueprint.cabin-repair']};
  assert.deepEqual(validateWorkshop(old,0).blueprints,['blueprint.cabin-repair',...CABIN_EAVES_BLUEPRINTS.map(p=>p.id)]);
  assert.deepEqual(old.blueprints,['blueprint.cabin-repair']);
  fit(s,'cabin');
  const repaired=structuredClone(s.inventory);
  assert.match(beginUpgrade(s,'cabin:vane'),/开始/);
  cancelWorkshop(s);
  assert.deepEqual(s.inventory,repaired);
  for(const plan of CABIN_EAVES_BLUEPRINTS){
    fit(s,plan.targetId);
    const paid=structuredClone(s.inventory);
    assert.doesNotMatch(beginUpgrade(s,plan.targetId),/开始/);
    assert.deepEqual(s.inventory,paid);
  }
  for(const id of ['supply.hardware','wood.log','wood.branch'])assert.equal(inventoryTypeCount(s.inventory,id),0);
  const ctx=createSaveContext(),saved=await serializeWorldSave(s,ctx,{sequence:1,savedAt:100});
  const restored=await prepareWorldSave(saved,ctx);
  assert.equal(restored.decision,'restored',restored.diagnostics.join('; '));
  assert.ok('value' in restored);
  assert.deepEqual(restored.value.workshop.upgrades,s.workshop.upgrades);
});

test('sconce, actual wind, catchment and moss share one finite exterior, quiet modes leave hardware fitted',()=>{
  const s=stock(),r=new Resources(),cabin=new THREE.Group(),eaves=createCabinEaves(r,cabin);
  const camera=new THREE.Vector3(0,2,16);
  const weather={wetness:0,wind:0,rain:0};
  const show=(time=0,lamp=false,reduced=false)=>{
    eaves.update(s.workshop,weather,1,lamp,time,camera,reduced);
    return eaves.stats();
  };
  try{
    assert.equal(show().lamp,false);
    assert.equal(show(0,true).lamp,true);
    assert.equal(show().weathercock,false);
    assert.equal(show().catchment,false);
    assert.equal(show().grain,false);
    fit(s,'cabin');
    assert.equal(show().grain,true);
    fit(s,'cabin:rain-chain');
    fit(s,'cabin:vane');
    const saved=structuredClone(s.workshop),dry=show(),capacity=r.geometryBufferBytes();
    assert.ok(dry.catchment&&dry.weathercock&&dry.moss);
    assert.equal(dry.waterDepth,0);
    Object.assign(weather,{wetness:.8,wind:.9,rain:.8});
    const rainy=show(.53,true);
    assert.notEqual(rainy.yaw,dry.yaw);
    assert.ok(rainy.nod>0&&rainy.movingDrops>0&&rainy.waterDepth>0);
    assert.deepEqual(show(.53,true),rainy,'repeated samples use the same phase');
    const still=show(.53,true,true);
    assert.equal(still.movingDrops,0);
    assert.equal(still.nod,0);
    for(const mode of ['simple','off'] as const){
      eaves.setWhimsyMode(mode);
      assert.deepEqual(show(3,true),still);
    }
    weather.rain=0;
    eaves.setWhimsyMode('full');
    assert.ok(show().waterDepth>0);
    assert.equal(show().movingDrops,0);
    weather.wetness=.22;
    assert.ok(show().waterDepth<rainy.waterDepth);
    for(let i=0;i<40;i++){
      camera.z=15+i/3;
      weather.rain=i%2;
      const frame=show(.05*i,true);
      assert.ok(frame.triangles<=3200&&frame.draws<=10);
    }
    camera.z=59;
    assert.ok(show().weathercock&&!show().moss&&!show().catchment);
    camera.z=150;
    assert.equal(show().draws,0);
    assert.deepEqual(s.workshop,saved);
    assert.equal(r.geometryBufferBytes(),capacity);
  }finally{
    eaves.dispose();eaves.dispose();
    assert.equal(cabin.children.length,0);
    r.dispose();
  }
});
