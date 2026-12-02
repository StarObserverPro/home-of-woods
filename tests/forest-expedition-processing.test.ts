import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {EXPEDITION_FRESH_FRUIT,EXPEDITION_FRESH_FUNGI,EXPEDITION_RESOURCES} from '../src/content/expedition-resources.ts';
import {EXPEDITION_SUPPLY_TABLE,expeditionSupplyWorkStand,isExpeditionWorkItem} from '../src/content/expedition-work.ts';
import type {ExpeditionWorkStation,ExpeditionWorkStock} from '../src/content/expedition-work.ts';
import {advanceExpedition,beginExpeditionProcess,createForestExpedition,moveExpeditionPlayer} from '../src/domain/forest-expedition.ts';
import {inventoryCount,inventoryTransaction,woodBatch} from '../src/domain/inventory.ts';
import type {InventoryDelta} from '../src/domain/inventory.ts';
import {createExpeditionGood} from '../src/scene/expedition-goods.ts';
import {createExpeditionProcessing,createExpeditionProcessedGood} from '../src/scene/expedition-processing.ts';
import {createBerryWorkItem} from '../src/scene/expedition-berry-work.ts';
import {Resources} from '../src/scene/resources.ts';
import {cachedExpeditionLayout,expeditionCanStand,expeditionHeightAt} from '../src/world/forest-expedition.ts';

const maps={upper:cachedExpeditionLayout('upper'),mixed:cachedExpeditionLayout('mixed'),lower:cachedExpeditionLayout('lower')};
const context={maps};
const entry=(itemId:string,delta:number):InventoryDelta=>({itemId,delta,qualityId:'ordinary'});
const v=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const world=(object:THREE.Object3D)=>object.getWorldPosition(v());
const bounds=(object:THREE.Object3D)=>{object.updateWorldMatrix(true,true);return new THREE.Box3().setFromObject(object,true);};

function workshop(station:ExpeditionWorkStation){
  const layout=maps.lower, resources=new Resources(), table=new THREE.Group(), loose=new THREE.Group();
  const groundAt=(x:number,z:number)=>expeditionHeightAt(layout.id,x,z);
  const tableZ=layout.supply.z+EXPEDITION_SUPPLY_TABLE.z;
  table.position.set(layout.supply.x,groundAt(layout.supply.x,tableZ),tableZ);
  const stand=expeditionSupplyWorkStand(layout.supply,station),player=v(stand.x,groundAt(stand.x,stand.z),stand.z);
  assert.ok(expeditionCanStand(layout,stand.x,stand.z));
  const attached:THREE.Object3D[]=[];
  const work=createExpeditionProcessing(resources,table,loose,groundAt,object=>attached.push(object));
  function begin(recipe:string,inputs:InventoryDelta[]){
    let state=createForestExpedition(context,{initialMapId:layout.id});
    state.inventory=inventoryTransaction(state.inventory,inputs);
    const moved=moveExpeditionPlayer(state,stand,context);
    assert.ok(moved.ok,moved.message);
    const result=beginExpeditionProcess(moved.state,recipe,context);
    assert.ok(result.ok,result.message);
    const action=result.state.action;
    if(action?.kind!=='process')throw new Error('missing lawful process');
    work.benchStock(stock(result.state),null,action);
    return {state:result.state,action,sample:(p:number)=>work.process(action,p,player,Math.PI)!};
  }
  function stock(state:ReturnType<typeof createForestExpedition>){
    const result:ExpeditionWorkStock={};
    for(const {itemId,quantity} of state.inventory.stacks)if(isExpeditionWorkItem(itemId))result[itemId]=(result[itemId]??0)+quantity;
    return result;
  }
  return {work,resources,table,attached,stock,begin};
}

function visiblePortions(table:THREE.Object3D,prefix:string){
  const result:THREE.Object3D[]=[];
  table.traverseVisible(object=>{
    if(object.name.startsWith(prefix))for(const part of object.children)if(part.visible)result.push(part);
  });
  return result;
}
function firstMesh(root:THREE.Object3D){
  const mesh=root.children.find(part=>part instanceof THREE.Mesh);
  assert.ok(mesh instanceof THREE.Mesh,root.name);
  return mesh as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
}

test('all fruit and fungi use precisely the visible geometry and quantities of the paid inputs',()=>{
  for(const kind of ['fruit','fungi'] as const){
    const {work,resources,table,attached,stock,begin}=workshop(kind);
    const list=kind==='fruit'?EXPEDITION_FRESH_FRUIT:EXPEDITION_FRESH_FUNGI;
    const recipe=kind==='fruit'?'dry-fruit':'dry-mushrooms',output=kind==='fruit'?'dried-forest-fruit':'dried-mushroom';
    const mixes=[...list.map(item=>[entry(item,3)]),[entry(list[0],1),entry(list[1],1),entry(list.at(-1)!,1)]];
    for(const inputs of mixes){
      const {sample,state,action}=begin(recipe,inputs);
      sample(0);
      const portions=visiblePortions(table,`dry-${kind}-raw-slot-`);
      assert.equal(portions.length,3);
      const actual=action.deltas.filter(delta=>delta.delta<0).flatMap(delta=>Array.from({length:-delta.delta},()=>delta.itemId));
      for(const [i,id] of actual.entries()){
        const expected=id==='serviceberry'?createBerryWorkItem(resources,id,'ground'):createExpeditionGood(resources,id,'ground')!.root;
        assert.equal(firstMesh(portions[i]).geometry,firstMesh(expected).geometry,`${kind}:${id}`);
        assert.ok(Math.abs(bounds(portions[i]).min.y-world(portions[i].parent!).y)<.0005);
        assert.equal(firstMesh(expected).material.color.getHexString(),'ffffff');
      }
      const fresh=portions.map(root=>firstMesh(root).material.color.getHexString());
      sample(.92);
      assert.equal(visiblePortions(table,`dry-${kind}-finished-slot-`).length,0);
      for(const [i,portion] of portions.entries()){
        assert.ok(portion.scale.y<.57);
        assert.notEqual(firstMesh(portion).material.color.getHexString(),fresh[i]);
      }
      assert.equal(inventoryCount(state.inventory,output),0);
      const done=advanceExpedition(state,action.finishAt,context);
      assert.ok(done.ok,done.message);
      work.benchStock(stock(done.state),null,null);
      assert.equal(visiblePortions(table,`dry-${kind}-finished-slot-`).length,2);
      assert.equal(visiblePortions(table,`dry-${kind}-raw-slot-`).length,0);
    }
    assert.ok(attached.length>=list.length);
    resources.dispose();
  }
});

test('processed stock handoffs retain the visible portion and its rack orientation',()=>{
  const {work,resources}=workshop('fruit');
  const item='red-forest-berry',stock={[item]:3};
  work.benchStock(stock,{item,kind:'store',progress:.53});
  const seat=work.stockMarker(item,true)!;
  const facing=seat.getWorldQuaternion(new THREE.Quaternion());
  work.benchStock(stock,{item,kind:'store',progress:.56});
  assert.equal(work.stockMarker(item,true),seat);
  assert.ok(seat.children.some(child=>child.visible&&child.name===`${item}-expedition-good`));
  const seated=seat.children.find(child=>child.visible)!;
  assert.ok(seated.getWorldQuaternion(new THREE.Quaternion()).angleTo(facing)<.0001);
  work.benchStock({[item]:2},{item,kind:'withdraw',progress:.431});
  assert.equal(work.stockMarker(item,false),seated);
  work.benchStock({[item]:2},{item,kind:'withdraw',progress:.45});
  assert.equal(work.stockMarker(item,false),seated);
  assert.equal(seated.visible,false);
  resources.dispose();
});

test('nut press hinges on the bench and exposes one cracked shell pair per fixed action portion',()=>{
  const {work,resources,table,stock,begin}=workshop('nuts');
  const {sample,state,action}=begin('prepare-nuts',[
    {...entry('forest-nut',1),expeditionOrigin:{mapId:'lower',sourceId:'expedition.lower.beech-nuts',role:'nut'}},
    {...entry('forest-nut',2),expeditionOrigin:{mapId:'lower',sourceId:'expedition.lower.hazelnuts',role:'nut'}},
  ]);
  sample(.062);
  const bench=table.getObjectByName('forest-nut-workbench')!,grip=bench.getObjectByName('nut-press-palm-contact')!;
  const deck=bounds(bench.getObjectByName('nut-bench-worktop')!);
  for(const leg of bench.children.filter(item=>item.name.startsWith('nut-bench-foot-'))){
    const point=world(leg),span=bounds(leg);
    assert.ok(Math.abs(span.min.y-expeditionHeightAt('lower',point.x,point.z))<.001);
    assert.ok(Math.abs(span.max.y-deck.min.y)<.004);
  }
  const rest=world(grip);
  sample(.062+.238*.49);
  const activeNut=bench.children.find(item=>item.name==='forest-nut-expedition-good'&&item.visible&&item.position.y>.08)!;
  assert.ok(activeNut);
  assert.ok(Math.abs(world(bench.getObjectByName('nut-press-jaw-contact')!).y-bounds(activeNut).max.y)<.003);
  const pressed=sample(.062+.238*.52);
  assert.equal(pressed.pose.name,'crack-forest-nut');
  assert.ok(world(grip).y<rest.y-.12);
  assert.ok(pressed.pose.hands.r!.point.distanceTo(world(grip))<.0001);
  assert.ok(bounds(bench.getObjectByName('nut-press-real-handgrip')!).containsPoint(world(grip)));
  sample(.93);
  assert.equal(bench.children.filter(object=>object.visible&&object.name.startsWith('nut-shell-')).length,6);
  assert.equal(bench.children.filter(object=>object.visible&&object.name.startsWith('nut-kernel-')).length,3);
  assert.equal(visiblePortions(table,'nut-rations-slot-').length,0);
  const done=advanceExpedition(state,action.finishAt,context);
  assert.ok(done.ok,done.message);
  work.benchStock(stock(done.state),null,null);
  assert.equal(visiblePortions(table,'nut-rations-slot-').length,2);
  assert.equal(bench.children.filter(object=>object.visible&&object.name.startsWith('nut-shell-')).length,0);
  resources.dispose();
});

test('both axe strokes stop on real branch geometry and the three pieces land on the same block',()=>{
  const {work,resources,table,stock,begin}=workshop('kindling');
  for(const role of ['branch','curved-branch'] as const){
    const {sample,state,action}=begin('split-kindling',[{...entry('branch',1),wood:woodBatch(EXPEDITION_RESOURCES[role].woodSpec!)}]);
    const block=table.getObjectByName('forest-kindling-splitting-block')!;
    const stump=bounds(block.getObjectByName('kindling-wood-grain-anvil')!),tableTop=world(block);
    assert.ok(Math.abs(stump.max.y-tableTop.y)<.001);
    assert.ok(stump.min.y<expeditionHeightAt('lower',tableTop.x,tableTop.z));
    assert.ok(stump.max.y-stump.min.y<.7);
    for(const [index,p] of [.405,.673].entries()){
      const step=sample(p);
      assert.ok(step.hand);
      const edge=step.hand.root.getObjectByName('kindling-hatchet-edge-impact')!;
      const cut=block.getObjectByName(`kindling-edge-stop-${index+1}`)!;
      const position=world(cut);
      assert.ok(world(edge).distanceTo(position)<.0001);
      const branch=block.children.find(item=>item.visible&&item.name==='branch-expedition-good')!;
      const ray=new THREE.Raycaster(position.clone().add(v(0,.3,0)),v(0,-1,0));
      branch.updateWorldMatrix(true,true);
      assert.ok(ray.intersectObject(branch,true)[0]?.point.distanceTo(position)<.001,'axe edge must meet actual bark');
      assert.ok(step.pose.hands.r!.point.distanceTo(world(step.hand.grip))<.0001);
    }
    sample(.98);
    const pieces=block.children.filter(item=>item.visible&&item.name==='scrap-fuel');
    assert.equal(pieces.length,3);
    for(const piece of pieces){
      assert.ok(Math.abs(bounds(piece).min.y-world(block).y)<.0001);
      assert.equal(firstMesh(piece).geometry,firstMesh(createExpeditionProcessedGood(resources,'scrap-fuel').root).geometry);
    }
    assert.equal(inventoryCount(state.inventory,'scrap-fuel'),0);
    const done=advanceExpedition(state,action.finishAt,context);
    assert.ok(done.ok,done.message);
    work.benchStock(stock(done.state),null,null);
    assert.equal(block.children.filter(item=>item.visible&&item.name==='scrap-fuel').length,3);
  }
  resources.dispose();
});
