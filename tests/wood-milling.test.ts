import test from 'node:test';
import assert from 'node:assert/strict';
import {FIT_BLANKS,FIT_SAW,LOG_MILLING} from '../src/content/wood-milling.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {createInventory,inventoryCount,inventoryTransaction,stackKey,validateInventory,woodBatch} from '../src/domain/inventory.ts';
import {changeCarrying} from '../src/domain/carrying.ts';
import {craftMaterialCosts,craftMaterialDebits,craftWoodMoisture} from '../src/domain/craft-inputs.ts';
import {woodCandidates} from '../src/domain/wood-selection.ts';
import {createState} from '../src/domain/state.ts';
import {millStoredLog,woodMillingSnapshot} from '../src/domain/wood-milling.ts';
import {fresh,receipt} from '../sandbox/woodworking/src/fit-plan.ts';
import {KERF_MM} from '../sandbox/woodworking/src/machining.ts';

const log=(lengthMm=3000,thicknessMm=220)=>({
  itemId:'wood',qualityId:'ordinary',wood:woodBatch({lengthMm,thicknessMm,straightness:'straight'}),delta:1,
});
const stick=(lengthMm=1200,thicknessMm=60)=>({
  itemId:'branch',qualityId:'ordinary',wood:woodBatch({lengthMm,thicknessMm,straightness:'straight'}),delta:1,
});
const atRack=()=>{
  const s=createState([]);
  s.selected=CAMP_PROPS.logs.id;
  Object.assign(s.player,{x:CAMP_PROPS.logs.x-3.3,z:CAMP_PROPS.logs.z+1});
  return s;
};

test('camp rough-stock estimates agree with the fitted bench, short and long kitchen racks',()=>{
  const plans=[
    {...fresh('bench').plan,length:72,layout:7},
    {...fresh('rack').plan,length:106,layout:0},
    {...fresh('rack').plan,length:114,layout:4},
  ];
  assert.equal(KERF_MM,FIT_SAW.kerf);
  for(const [i,plan] of plans.entries()){
    const cuts=receipt(plan).cuts;
    const panels=cuts.filter(c=>c.role==='top'||c.role==='lower');
    const other=cuts.filter(c=>!panels.includes(c));
    const blank=FIT_BLANKS[i];
    const raw=(c:typeof cuts[number])=>c.mm+c.restMm+KERF_MM;
    assert.equal(panels.length,blank.panels);
    assert.ok(panels.every(c=>raw(c)===blank.panelLength));
    assert.equal(Math.max(...panels.map(c=>c.stockMm3/raw(c)/FIT_SAW.panelThickness)),blank.panelWidth);
    assert.equal(other.filter(c=>raw(c)===FIT_SAW.legLength).length,blank.legs);
    assert.equal(other.filter(c=>raw(c)===FIT_SAW.shortLength).length,blank.shorts);
    assert.ok(other.every(c=>c.stockMm3===raw(c)*FIT_SAW.stickWidth**2));
  }
});

test('trials only count delivered straight stock, and cannot join short sticks into legs',()=>{
  const inventory=inventoryTransaction(createInventory(),[
    log(),{...stick(500),delta:20},{...stick(),transport:{kind:'carried'},delta:6},
    {...stick(),transport:{kind:'ground',x:-24,z:-2},delta:20},
    {...stick(),wood:{...stick().wood,reserved:true},delta:6},
    {...stick(),wood:woodBatch({lengthMm:1200,thicknessMm:80,straightness:'curved'}),delta:6},
    {...stick(1220,45),delta:6},{itemId:'scrap-fuel',qualityId:'ordinary',delta:40},
  ]);
  const before=structuredClone(inventory);
  const [bench,small,large]=woodMillingSnapshot(inventory).estimates;
  assert.ok(bench.sets>0);
  assert.equal(small.missingLegs,small.legs);
  assert.equal(large.missingLegs,large.legs);
  assert.equal(large.sets,0);
  assert.deepEqual(inventory,before);
});

test('1,200 mm branch misses a third short by the kerfs, a milled stick allows a long leg and a rail',()=>{
  const plan=(len:number)=>woodMillingSnapshot(inventoryTransaction(createInventory(),[log(),{...stick(len),delta:4}])).estimates;
  assert.equal(plan(1200)[1].sets,0);
  assert.equal(plan(1200)[1].missingShorts,4);
  assert.equal(plan(1220)[1].sets,1);
  assert.equal(plan(1220)[2].sets,0);
  const narrow=woodMillingSnapshot(inventoryTransaction(createInventory(),[log(3000,130),{...stick(),delta:10}]));
  assert.ok(narrow.estimates.every(e=>!e.sets));
});

test('a delivered log is consumed once, preserving the selected grade and latest moisture; stock is usable',()=>{
  const s=atRack();
  const wet={moisture:.86,snow:.1};
  s.inventory=inventoryTransaction(s.inventory,[
    {...log(),delta:2,qualityId:'fine',woodCondition:wet},
    {...log(2600,180),expeditionOrigin:{role:'long-timber',sourceId:'plot'}},
  ]);
  const {revision,choices}=woodMillingSnapshot(s.inventory);
  assert.equal(choices[0].diameter,180);
  const key=choices[1].key;
  assert.match(millStoredLog(s,key,revision,[]),/已分开放好/);
  assert.equal(s.inventory.revision,revision+1);
  assert.equal(inventoryCount(s.inventory,'wood','fine'),1);
  assert.equal(inventoryCount(s.inventory,'wood','ordinary'),1);
  assert.equal(inventoryCount(s.inventory,'branch','fine'),LOG_MILLING.pieces);
  assert.equal(inventoryCount(s.inventory,'scrap-fuel','ordinary'),LOG_MILLING.fuel);
  assert.equal(craftWoodMoisture(s,'blueprint.pinecone-doorbell'),wet.moisture);
  assert.equal(woodCandidates(s.inventory,{mode:'aggregate',useId:'campfire.fuel',amount:1,measureId:'piece'})[0].itemId,'scrap-fuel');
  const after=structuredClone(s.inventory);
  assert.match(millStoredLog(s,key,revision,[]),/重新选/);
  assert.deepEqual(s.inventory,after);
  assert.deepEqual(validateInventory(JSON.parse(JSON.stringify(s.inventory))),s.inventory.stacks);
  const debits=craftMaterialDebits(s,'blueprint.pinecone-doorbell')!;
  s.inventory=inventoryTransaction(s.inventory,debits);
  assert.equal(inventoryCount(s.inventory,'branch'),LOG_MILLING.pieces-2);
});

test('standing near a log is insufficient until it is delivered, and the rack cannot be used remotely',()=>{
  const s=atRack();
  s.inventory=inventoryTransaction(s.inventory,[{...log(),transport:{kind:'carried'},harvest:{batchId:'chop-test',regionId:'home-woodland',treeId:'test'}},
    log(2500),log(3000,140),{...log(),expeditionHarvest:{mapId:'some-map'}},
    {...log(),wood:{...log().wood,reserved:true}},{...log(),wood:woodBatch(null)}]);
  assert.equal(woodMillingSnapshot(s.inventory).choices.length,0);
  const before=structuredClone(s.inventory);
  for(const stack of before.stacks)millStoredLog(s,stackKey(stack),before.revision,[]);
  assert.deepEqual(s.inventory,before);
  changeCarrying(s,{kind:'store'},[]);
  const {choices:[{key}],revision}=woodMillingSnapshot(s.inventory);
  const blocked=[{id:'blocked',x:(s.player.x+CAMP_PROPS.logs.x)/2,z:(s.player.z+CAMP_PROPS.logs.z)/2,radius:.2}];
  assert.match(millStoredLog(s,key,revision,blocked),/原木架/);
  s.player.x-=10;
  assert.match(millStoredLog(s,key,revision,[]),/原木架/);
  assert.equal(s.inventory.revision,revision);
});

test('general-purpose branch recipes leave straight fitting stock intact when curved branches suffice',()=>{
  const s=atRack();
  s.inventory=inventoryTransaction(s.inventory,[
    {...stick(),delta:3,woodCondition:{moisture:.8,snow:0}},
    {...stick(),wood:woodBatch({lengthMm:1400,thicknessMm:80,straightness:'curved'}),delta:2,woodCondition:{moisture:.2,snow:0}},
  ]);
  const before=structuredClone(s.inventory);
  const debits=craftMaterialDebits(s,'blueprint.pinecone-doorbell')!;
  assert.equal(debits[0].wood?.spec?.straightness,'curved');
  assert.equal(craftWoodMoisture(s,'blueprint.pinecone-doorbell'),.2);
  assert.deepEqual(s.inventory,before);
});

test('flexible stool recipes keep structural logs when delivered branches are available',()=>{
  const s=atRack();
  s.inventory=inventoryTransaction(s.inventory,[
    {...log(),expeditionOrigin:{mapId:'upper',role:'long-timber',sourceId:'plot'},woodCondition:{moisture:.84,snow:0}},
    {...stick(600),qualityId:'fine'},
    {...stick(500),transport:{kind:'ground',x:-24,z:-2}},
    {...stick(400),wood:{...stick(400).wood,reserved:true}},
    {...stick(300),cutBatch:'pending',transport:{kind:'carried'}},
    {...stick(),transport:{kind:'carried'},woodCondition:{moisture:.18,snow:0}},
  ]);
  for(const id of ['blueprint.stump-cozy','blueprint.stump-sturdy']){
    assert.equal(craftMaterialCosts(s,id)[0].available,3);
    assert.equal(craftWoodMoisture(s,id),.18);
    const after=inventoryTransaction(s.inventory,craftMaterialDebits(s,id)!);
    assert.equal(inventoryCount(after,'wood'),1);
    assert.equal(inventoryCount(after,'branch','fine'),1);
    assert.ok(!after.stacks.some(stack=>stack.wood?.spec?.lengthMm===1200));
  }
  assert.equal(craftMaterialDebits(s,'blueprint.guest-bench'),null);
});

test('guided assembly weighs only selected logs and branches by the quantity actually consumed',()=>{
  const s=atRack();
  s.inventory=inventoryTransaction(s.inventory,[
    {...log(),delta:3,woodCondition:{moisture:.75,snow:0}},
    {...log(2600),qualityId:'fine',woodCondition:{moisture:1,snow:0}},
    {...stick(),delta:3,woodCondition:{moisture:0,snow:0}},
  ]);
  const id='blueprint.bench-guided';
  assert.equal(craftWoodMoisture(s,id),.5);
  const after=inventoryTransaction(s.inventory,craftMaterialDebits(s,id)!);
  assert.equal(inventoryCount(after,'wood','ordinary'),1);
  assert.equal(inventoryCount(after,'wood','fine'),1);
  assert.equal(inventoryCount(after,'branch'),2);
});

test('the preview accounts for both gained stick stock and the loss of potential boards, even for the last log',()=>{
  for(const logs of [1,2,4]){
    const s=atRack();
    s.inventory=inventoryTransaction(s.inventory,[{...log(),delta:logs},{...stick(),delta:3}]);
    const {choices,estimates,revision}=woodMillingSnapshot(s.inventory);
    const before=structuredClone(s.inventory);
    const projected=estimates.map(p=>p.after[0]);
    assert.deepEqual(s.inventory,before);
    millStoredLog(s,choices[0].key,revision,[]);
    assert.deepEqual(projected,woodMillingSnapshot(s.inventory).estimates.map(p=>p.sets));
    if(logs===1)assert.ok(projected.every(n=>n===0));
    else assert.ok(projected[0]>estimates[0].sets);
  }
});
