import test from 'node:test';
import assert from 'node:assert/strict';
import {createState} from '../src/domain/state.ts';
import {CAMP_VISITOR} from '../src/content/characters.ts';
import {MERCHANT_VISIT} from '../src/content/merchant.ts';
import {VISUAL_DAY_SECONDS} from '../src/content/scene-props.ts';
import {WORKBENCH} from '../src/content/workshop.ts';
import {heavyLaborAllowed} from '../src/domain/food.ts';
import {inventoryCount,inventoryTransaction} from '../src/domain/inventory.ts';
import {exchangeMerchant,merchantSnapshot} from '../src/domain/merchant.ts';
import {advanceWorkshop,beginWorkshop} from '../src/domain/workshop.ts';
import {merchantOrderSummary} from '../src/ui/merchant-order.ts';

function merchant(){const s=createState();s.time=25;s.selected=CAMP_VISITOR.id;s.player.x=CAMP_VISITOR.x;s.player.z=CAMP_VISITOR.z;return s;}
const seat=(id:string)=>({instanceId:id,definitionId:'furniture.stump-seat',blueprintId:'blueprint.stump-cozy',createdAt:0,rarityId:'common',traits:[],location:{kind:'inventory' as const}});
test('bill includes old-debt repayment before evaluating a mixed buy/sell order',()=>{
 const state=merchant();state.merchant.coins=0;state.merchant.debt=150;state.inventory.instances=[seat('one')];
 const buy={'supply.canvas':1},sell=['one'];const preview=merchantOrderSummary(merchantSnapshot(state),buy,sell);
 assert.equal(preview.repayment,125);assert.match(preview.reason,/铜币不足/);
 const before=structuredClone(state);assert.equal(exchangeMerchant(state,{buy:[{id:'supply.canvas',quantity:1}],sellIds:sell}).ok,false);assert.deepEqual(state,before);
});
test('food credit and sale repayment in the bill match the committed ledger',()=>{
 const state=merchant();state.merchant.coins=0;state.merchant.debt=125;state.inventory.instances=[seat('one')];
 const preview=merchantOrderSummary(merchantSnapshot(state),{'supply.food':1},['one']);
 assert.equal(preview.reason,'');assert.equal(preview.repayment,125);assert.equal(preview.credit,200);
 assert.equal(exchangeMerchant(state,{buy:[{id:'supply.food',quantity:1}],sellIds:['one']}).ok,true);
 assert.equal(state.merchant.coins,preview.coinsAfter);assert.equal(state.merchant.debt,preview.debtAfter);
});
test('bill rejects combined per-type demand overflow and stale instance selections',()=>{
 const state=merchant();state.inventory.instances=['one','two','three'].map(seat);const view=merchantSnapshot(state);
 assert.match(merchantOrderSummary(view,{},['one','two','three']).reason,/收购数量/);
 assert.match(merchantOrderSummary(view,{},['gone']).reason,/货单已变化/);
 assert.equal(merchantOrderSummary(view,{},['one','two']).reason,'');
});

test('the next visit restocks the bag but its old debt produces the same clear rejection in preview and checkout',()=>{
  const state=merchant();
  const food={id:'supply.food',quantity:1};
  assert.equal(exchangeMerchant(state,{buy:[{id:'supply.hardware',quantity:1},food],sellIds:[],welcome:true}).ok,true);
  assert.equal(state.merchant.coins,0);
  assert.equal(state.merchant.debt,185);
  state.time+=MERCHANT_VISIT.intervalDays*VISUAL_DAY_SECONDS;
  const view=merchantSnapshot(state);
  assert.equal(view.giftAvailable,false);
  assert.equal(view.listings.find(line=>line.id===food.id)?.remaining,1);
  const preview=merchantOrderSummary(view,{[food.id]:1},[]);
  assert.match(preview.reason,/200 铜币赊账上限/);
  const before=structuredClone(state);
  assert.deepEqual(exchangeMerchant(state,{buy:[food],sellIds:[]}),{ok:false,message:preview.reason});
  assert.deepEqual(state,before);
});

test('two branch-crafted stools can repay the first visit and fund the next ration in one order',()=>{
  const state=merchant(),firstVisitTime=state.time;
  const food={id:'supply.food',quantity:1};
  assert.equal(exchangeMerchant(state,{buy:[{id:'supply.hardware',quantity:1},food],sellIds:[],welcome:true}).ok,true);
  state.time=13*VISUAL_DAY_SECONDS;
  assert.equal(heavyLaborAllowed(state.food,state.time),false);
  assert.equal(inventoryCount(state.inventory,'wood'),0);
  // The input fixture represents two already gathered light materials.
  state.inventory=inventoryTransaction(state.inventory,[{itemId:'branch',qualityId:'ordinary',delta:2}]);
  Object.assign(state.player,WORKBENCH.stand);
  for(let i=0;i<2;i++){
    assert.match(beginWorkshop(state,'craft',[],'blueprint.stump-cozy'),/走到/);
    advanceWorkshop(state);
    const job=state.workshop.job;
    assert.ok(job?.phase==='working');
    state.time+=job.durationSeconds+.01;
    assert.match(advanceWorkshop(state)??'',/做好了/);
  }
  assert.equal(inventoryCount(state.inventory,'branch'),0);
  assert.equal(inventoryCount(state.inventory,'wood'),0);
  state.time=firstVisitTime+MERCHANT_VISIT.intervalDays*VISUAL_DAY_SECONDS;
  state.selected=CAMP_VISITOR.id;
  Object.assign(state.player,{x:CAMP_VISITOR.x+2,z:CAMP_VISITOR.z+1});
  const view=merchantSnapshot(state);
  assert.deepEqual(view.saleables.map(item=>item.price),[125,125]);
  const ids=view.saleables.map(item=>item.id);
  const one=merchantOrderSummary(view,{[food.id]:1},ids.slice(0,1));
  assert.equal(one.debtAfter,260);
  const before=structuredClone(state);
  assert.deepEqual(exchangeMerchant(state,{buy:[food],sellIds:ids.slice(0,1)}),{ok:false,message:one.reason});
  assert.deepEqual(state,before);
  const both=merchantOrderSummary(view,{[food.id]:1},ids);
  assert.equal(both.reason,'');
  assert.equal(both.repayment,185);
  assert.equal(both.credit,135);
  const committed=exchangeMerchant(state,{buy:[food],sellIds:ids});
  assert.equal(committed.ok,true);
  assert.match(committed.message,/余额 0 铜币 · 已还旧账 185 · 当前欠款 135/);
  assert.equal(state.merchant.coins,0);
  assert.equal(state.merchant.debt,135);
  assert.equal(state.merchant.sold['furniture.stump-seat'],2);
  assert.equal(state.merchant.purchased[food.id],1);
  assert.equal(inventoryCount(state.inventory,'trail-rations'),inventoryCount(before.inventory,'trail-rations')+1);
  assert.equal(merchantSnapshot(state).saleables.length,0);
});
