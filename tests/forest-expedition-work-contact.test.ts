import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {EXPEDITION_SUPPLY_TABLE,EXPEDITION_WORK_ITEMS,expeditionSupplyWorkStand,expeditionWorkGroundDistance,isExpeditionWorkItem} from '../src/content/expedition-work.ts';
import type {ExpeditionWorkStock} from '../src/content/expedition-work.ts';
import type {ExpeditionMapId,ExpeditionPoint,ExpeditionResourceRole} from '../src/content/forest-expedition.ts';
import {advanceExpedition,beginExpeditionGather,beginExpeditionProcess,cancelExpeditionAction,changeExpeditionCarrying,
  claimExpeditionContainer,createForestExpedition,moveExpeditionPlayer} from '../src/domain/forest-expedition.ts';
import type {ExpeditionContext,ExpeditionResult,ForestExpeditionState} from '../src/domain/forest-expedition.ts';
import {stackKey} from '../src/domain/inventory.ts';
import {isCarried,isStored,transportLocation} from '../src/domain/transport-location.ts';
import {buildExpeditionActor} from '../src/scene/expedition-actor.ts';
import {BERRY_PICK_AT,berrySourceVisual,berryWorkItemGrip} from '../src/scene/expedition-berry-work.ts';
import {birchSapSourceVisual,populateExpeditionProduce} from '../src/scene/expedition-produce.ts';
import {createExpeditionVegetation} from '../src/scene/expedition-vegetation.ts';
import {createExpeditionWorkPresentation} from '../src/scene/expedition-work-presentation.ts';
import type {ExpeditionWorkTransfer} from '../src/scene/expedition-work-view.ts';
import {Resources} from '../src/scene/resources.ts';
import {cachedExpeditionLayout,expeditionCanStand,expeditionHeightAt,expeditionSegmentWalkable} from '../src/world/forest-expedition.ts';
import {parseGeometryFile} from './glb-fixtures.ts';
import {localCharacterGLTF} from './local-character-fixture.ts';

const world=(object:THREE.Object3D)=>object.getWorldPosition(new THREE.Vector3());
const accept=(result:ExpeditionResult)=>{assert.ok(result.ok,result.message);return result.state;};
const near=(a:THREE.Vector3,b:THREE.Vector3,limit:number,label:string)=>{
  const gap=a.distanceTo(b);
  assert.ok(Number.isFinite(gap)&&gap<=limit,`${label}: ${gap} > ${limit}`);
};

test('published J01 expedition player reaches the real fruit and sap work contacts and clears interrupted props',async t=>{
  const [player,motions,fieldPack,fieldScarf]=await Promise.all([
    'public/assets/characters/player.glb','public/assets/characters/motions.glb',
    'public/assets/characters/field-pack.glb','public/assets/characters/field-scarf.glb',
  ].map(parseGeometryFile));
  const resources=new Resources(),j01=await localCharacterGLTF();
  for(const model of [player,motions,fieldPack,fieldScarf,j01])model.scene.traverse(object=>{
    if(object instanceof THREE.SkinnedMesh)resources.own(object.skeleton);
    if(object instanceof THREE.Mesh){
      resources.own(object.geometry);
      for(const material of Array.isArray(object.material)?object.material:[object.material])resources.own(material);
    }
  });
  const decoration={...motions,scene:new THREE.Group()};
  const actor=buildExpeditionActor(resources,{player,motions,mushrooms:decoration,branches:decoration,j01,fieldPack,fieldScarf},
    {instances:[],reducedMotion:false});
  const vegetationViews:ReturnType<typeof createExpeditionVegetation>[]=[];
  t.after(()=>{
    actor.dispose();
    vegetationViews.forEach(vegetation=>vegetation.dispose());
    resources.dispose();
  });
  assert.equal(actor.stats().model,'J01 林工');
  const body=actor.root.getObjectByName('J01 林工')!;
  assert.ok(body?.visible,'the published worker is the visible expedition player');
  const wrist=body.getObjectByName('hand_r'),palmBone=body.getObjectByName('J01-hand-contact-r');
  assert.ok(wrist instanceof THREE.Bone&&palmBone instanceof THREE.Object3D);

  const maps={upper:cachedExpeditionLayout('upper'),mixed:cachedExpeditionLayout('mixed'),lower:cachedExpeditionLayout('lower')};
  const context:ExpeditionContext={maps,canStand:(id,p)=>expeditionCanStand(maps[id],p.x,p.z),
    canInteract:(id,from,to)=>expeditionSegmentWalkable(maps[id],from,to,.24)};
  const go=(state:ForestExpeditionState,point:ExpeditionPoint)=>accept(moveExpeditionPlayer(state,point,context));
  function timeAt(state:ForestExpeditionState,progress:number){
    assert.ok(state.action,'sample a real authorized action');
    const {startedAt,finishAt}=state.action;
    return accept(advanceExpedition(state,startedAt+(finishAt-startedAt)*progress,context));
  }

  function mapWork(id:ExpeditionMapId) {
    const layout=maps[id],groundAt=(x:number,z:number)=>expeditionHeightAt(id,x,z);
    const map=new THREE.Group(), table=new THREE.Group(), tableZ=layout.supply.z+EXPEDITION_SUPPLY_TABLE.z;
    table.position.set(layout.supply.x,groundAt(layout.supply.x,tableZ),tableZ);
    map.add(table);
    const work=createExpeditionWorkPresentation(resources,map,table,groundAt);
    const vegetation=createExpeditionVegetation(resources,{heightAt:groundAt});
    vegetationViews.push(vegetation);
    const props=map.getObjectByName('forest-work-props');
    assert.ok(props);
    function mount(role:ExpeditionResourceRole){
      const site=layout.resourceSites.find(source=>source.role===role);
      assert.ok(site,role);
      const host=layout.trees.find(tree=>tree.id===site.hostTreeId);
      const base=new THREE.Group(),harvest=new THREE.Group();
      base.position.set(site.x+1.6,groundAt(site.x+1.6,site.z-.7),site.z-.7);
      base.add(harvest);map.add(base);
      assert.ok(populateExpeditionProduce(site,id,base,harvest,host,vegetation,resources));
      work.addSource(site,harvest);
      const stand=work.sourceStand(site.id);
      assert.ok(stand&&context.canStand?.(id,stand)&&context.canInteract?.(id,stand,site));
      return {site,stand,harvest};
    }
    function frame(state:ForestExpeditionState,transfer:ExpeditionWorkTransfer|null=null){
      const {action,inventory}=state,progress=action?(state.time-action.startedAt)/(action.finishAt-action.startedAt):null;
      const stored:ExpeditionWorkStock={};
      for(const stack of inventory.stacks)if(isStored(stack)&&isExpeditionWorkItem(stack.itemId)){
        stored[stack.itemId]=(stored[stack.itemId]??0)+stack.quantity;
      }
      const held=EXPEDITION_WORK_ITEMS.find(item=>inventory.stacks.some(stack=>stack.itemId===item&&isCarried(stack)))??null;
      const {x,z}=state.player, point=new THREE.Vector3(x,groundAt(x,z),z);
      const pose=work.prepare({action,progress,transfer,held,stored,time:state.time,sapCanIssued:state.sapCanIssued},
        state.sources,point,Math.PI,groundAt);
      actor.update({x,y:point.y,z,groundAt,speed:0,carryingWood:false,facing:pose?.facing??Math.PI,gathering:progress,work:pose},1/30);
      work.finish(actor.palm);
      const target=pose?.hands.r, palm=actor.palm('r',new THREE.Vector3());
      assert.ok(palm?.toArray().every(Number.isFinite),'finite skeletal palm');
      near(palm,world(palmBone!),1e-7,'published J01 right-hand socket');
      assert.ok(palm.distanceTo(world(wrist!))>.01,'wrist and palm contact are distinct');
      const gap=target?palm.distanceTo(target.point):null;
      if(target)assert.ok(Number.isFinite(target.weight)&&Number.isFinite(gap),`finite ${pose?.name} target`);
      return {target,gap,palm,...work.stats()};
    }
    return {layout,table,props,mount,frame,standFor:work.sourceStand,groundContact:work.groundContact};
  }
  type WorkFrame=ReturnType<ReturnType<typeof mapWork>['frame']>;
  function contact(sample:WorkFrame,label:string){
    assert.ok(sample.target&&sample.target.weight>=.995,`${label} is a fully weighted hand contact`);
    near(sample.palm,sample.target.point,.045,label);
    if(sample.held){
      assert.ok(sample.grip&&sample.gripGap!==null&&Number.isFinite(sample.gripGap));
      near(sample.palm,new THREE.Vector3().fromArray(sample.grip),.002,`${label} follows the right hand`);
    }
  }
  function storedKey(state:ForestExpeditionState,itemId:string){
    const stack=state.inventory.stacks.find(row=>row.itemId===itemId&&isStored(row));
    assert.ok(stack,`stored ${itemId}`);
    return stackKey(stack);
  }

  const scenes={mixed:mapWork('mixed'),lower:mapWork('lower')};
  for(const role of ['soil-fungus','berry','shelf-fungus'] as const){
    const scene=scenes.mixed,source=scene.mount(role),id=source.site.id;
    const initial=createForestExpedition(context,{initialMapId:'mixed'});
    for(let n=initial.sources[id].remaining;n>0;n--){
      const state=structuredClone(initial);
      state.sources[id].remaining=n;
      const stand=scene.standFor(id,n)!;
      const reaching=accept(beginExpeditionGather(go(state,stand),id,context));
      actor.reset();
      const on=scene.frame(timeAt(reaching,.55));
      contact(on,role+' reach '+n);
      const detached=timeAt(reaching,.565),off=scene.frame(detached);
      assert.ok(off.held);contact(off,role+' lift '+n);
      near(off.palm,on.palm,.024,'no jump when the crop detaches');
      assert.equal(source.harvest.children.filter(c=>c.visible).length,n-1);
      const afterCancel=scene.frame(accept(cancelExpeditionAction(detached)));
      assert.equal(afterCancel.held,null);
      assert.equal(source.harvest.children.filter(c=>c.visible).length,n);
    }
  }
  for(const id of ['mixed','lower'] as const){
    const scene=scenes[id], source=scene.mount('tree-fruit'), visual=berrySourceVisual(source.harvest);
    assert.ok(visual);
    const atTree=go(createForestExpedition(context,{initialMapId:id}),source.stand);
    for(let n=4;n>0;n--){
      const state=structuredClone(atTree);state.sources[source.site.id].remaining=n;
      const begun=accept(beginExpeditionGather(state,source.site.id,context));
      actor.reset();
      const grasp=scene.frame(timeAt(begun,.49));
      contact(grasp,id+' right hand on bunch '+n);
      const left=actor.palm('l',new THREE.Vector3());
      assert.ok(left);near(left,visual.support(n),.032,id+' left hand on fork '+n);
      scene.frame(accept(cancelExpeditionAction(begun)));
    }
    const reaching=accept(beginExpeditionGather(atTree,source.site.id,context));
    actor.reset();
    const reach=scene.frame(timeAt(reaching,BERRY_PICK_AT-.012));
    const remaining=atTree.sources[source.site.id].remaining;
    assert.equal(reach.stage,'reach-serviceberry');
    contact(reach,`${id} on the fruit stem`);
    near(reach.target!.point,visual.target(remaining,new THREE.Vector3())!,.002,'hand targets the actual stem');
    const detached=timeAt(reaching,BERRY_PICK_AT+.002);
    const handoff=scene.frame(detached);
    assert.equal(handoff.held,'serviceberry');
    contact(handoff,`${id} detached fruit`);
    assert.equal(source.harvest.children.filter(child=>child.visible).length,remaining-1);
    const afterFruitCancel=accept(cancelExpeditionAction(detached));
    const cancelled=scene.frame(afterFruitCancel);
    assert.equal(cancelled.stage,null);
    assert.equal(cancelled.held,null);
    assert.equal(source.harvest.children.filter(child=>child.visible).length,remaining);
    assert.ok(!scene.props.children.some(child=>child.name==='serviceberry-cluster'&&child.visible));

    if(id==='lower')continue;
    let state=afterFruitCancel;
    for(let i=0;i<3;i++)state=timeAt(accept(beginExpeditionGather(state,source.site.id,context)),1);
    state=go(state,expeditionSupplyWorkStand(scene.layout.supply,'fruit'));
    state=accept(changeExpeditionCarrying(state,{kind:'store'},context));
    actor.reset();
    const sieve=scene.table.getObjectByName('forest-fruit-drying-rack');
    assert.ok(sieve);
    const inputMarker=sieve.getObjectByName('dry-fruit-raw-slot-3');assert.ok(inputMarker);
    const placing=scene.frame(state,{item:'serviceberry',kind:'store',progress:.549});
    contact(placing,'placing fresh fruit in the sieve');
    assert.equal(placing.held,'serviceberry');
    assert.equal(scene.frame(state,{item:'serviceberry',kind:'store',progress:.551}).held,null);
    const input=inputMarker.getObjectByName('serviceberry-cluster') as THREE.Group;
    assert.ok(input);
    assert.ok(input.visible);
    const frontGrip=berryWorkItemGrip(input,new THREE.Vector3());
    near(placing.target!.point,frontGrip,.003,'the hand places at the actual front fruit slot');

    state=accept(changeExpeditionCarrying(state,{kind:'withdraw',key:storedKey(state,'serviceberry')},context));
    const takeFresh=scene.frame(state,{item:'serviceberry',kind:'withdraw',progress:.439});
    contact(takeFresh,'taking fruit from the sieve');
    near(takeFresh.target!.point,frontGrip,.003,'the next take uses the same fruit slot');
    assert.equal(scene.frame(state,{item:'serviceberry',kind:'withdraw',progress:.442}).held,'serviceberry');
    state=accept(changeExpeditionCarrying(state,{kind:'store'},context));
    state=timeAt(accept(beginExpeditionProcess(state,'dry-fruit',context)),1);
    state=accept(changeExpeditionCarrying(state,{kind:'withdraw',key:storedKey(state,'dried-forest-fruit')},context));
    const takeDry=scene.frame(state,{item:'dried-forest-fruit',kind:'withdraw',progress:.442});
    assert.equal(takeDry.held,'dried-forest-fruit');
    contact(takeDry,'lifting the dried fruit portion');

    const dried=state.inventory.stacks.find(stack=>stack.itemId==='dried-forest-fruit'&&isCarried(stack));
    assert.ok(dried);
    const intent={kind:'drop',key:stackKey(dried)} as const;
    const groundDistance=expeditionWorkGroundDistance('dried-forest-fruit');
    const contactOnFloor=scene.groundContact({item:'dried-forest-fruit'},state.player);
    const point={x:state.player.x-(contactOnFloor.x-state.player.x),z:state.player.z+groundDistance-(contactOnFloor.z-state.player.z)};
    const distant=changeExpeditionCarrying(state,intent,context,{...point,z:state.player.z+.57});
    assert.equal(distant.ok,false);
    assert.equal(distant.state,state);
    const blocked=changeExpeditionCarrying(state,intent,{...context,canInteract:()=>false},point);
    assert.equal(blocked.ok,false);
    assert.equal(blocked.state,state);
    state=accept(changeExpeditionCarrying(state,intent,context,point));
    const dropped=state.inventory.stacks.find(stack=>stack.itemId==='dried-forest-fruit'&&transportLocation(stack)?.kind==='ground');
    assert.ok(dropped);
    assert.deepEqual(transportLocation(dropped),{kind:'ground',...point});
    state=accept(changeExpeditionCarrying(state,{kind:'take',key:stackKey(dropped)},context));
    actor.reset();
    contact(scene.frame(state,{item:'dried-forest-fruit',kind:'take',point,progress:.439}),'reaching the stationary fruit on the ground');
  }

  const scene=scenes.lower, birch=scene.mount('sap'), tap=birchSapSourceVisual(birch.harvest);
  assert.ok(tap);
  const sapStand=expeditionSupplyWorkStand(scene.layout.supply,'sap');
  let state=go(createForestExpedition(context,{initialMapId:'lower'}),sapStand);
  state=accept(claimExpeditionContainer(state,context));
  state=go(state,birch.stand);
  const gathering=accept(beginExpeditionGather(state,birch.site.id,context));
  actor.reset();
  const hung=scene.frame(timeAt(gathering,.304));
  assert.equal(hung.stage,'birch-hook');
  assert.equal(hung.held,null);
  contact(hung,'hanging the can on the white birch');
  const handle=scene.props.getObjectByName('sap-can-bail-grip');
  assert.ok(handle);
  near(world(handle),world(tap.hook),.002,'the actual bail meets the tree hook');
  const atFlow=timeAt(gathering,.56);
  scene.frame(atFlow);
  const stream=tap.root.getObjectByName('birch-sap-filling-stream');
  assert.ok(stream?.visible);
  near(world(handle),world(tap.hook),.002,'the can stays on its support after the hand releases');
  const afterSapCancel=accept(cancelExpeditionAction(atFlow));
  const afterCancel=scene.frame(afterSapCancel);
  assert.equal(afterCancel.held,'sap-can');
  assert.equal(stream.visible,false);
  assert.ok(world(handle).distanceTo(world(tap.hook))>.05,'cancel brings the empty can off the hook');
  assert.equal(scene.props.getObjectByName('sap-can-sap')?.visible,false);
  state=timeAt(accept(beginExpeditionGather(afterSapCancel,birch.site.id,context)),1);

  const branch=scene.layout.resourceSites.find(source=>source.role==='branch');
  assert.ok(branch);
  state=timeAt(accept(beginExpeditionGather(go(state,branch),branch.id,context)),1);
  state=go(state,sapStand);
  state=accept(changeExpeditionCarrying(state,{kind:'store'},context));
  state=timeAt(accept(beginExpeditionProcess(state,'split-kindling',context)),1);
  const boiling=accept(beginExpeditionProcess(state,'boil-sap',context));
  actor.reset();
  const pour=scene.frame(timeAt(boiling,.27));
  assert.equal(pour.stage,'pour-sap');
  contact(pour,'tilting the full can into the pot');
  assert.ok(scene.table.getObjectByName('sap-stove-from-can-stream')?.visible);
  const lip=scene.props.getObjectByName('sap-can-left-pour-lip'),pourGuide=scene.table.getObjectByName('sap-stove-can-pour-lip');
  assert.ok(lip&&pourGuide);
  near(world(lip),world(pourGuide),.045,'the held can still pours above the pot');
  const stir=scene.frame(timeAt(boiling,.60));
  assert.equal(stir.stage,'stir-sap');
  assert.equal(stir.held,'sap-spoon');
  contact(stir,'holding the spoon while stirring');
  const scoop=scene.props.getObjectByName('sap-spoon-bowl-contact'),pot=scene.table.getObjectByName('sap-stove-liquid-impact');
  assert.ok(scoop&&pot);
  near(world(scoop),world(pot),.14,'the held spoon reaches the liquid');

  const valve=scene.frame(timeAt(boiling,.77));
  assert.equal(valve.stage,'open-syrup-valve');
  contact(valve,'opening the syrup valve');
  const valveGrip=scene.table.getObjectByName('sap-stove-stopcock-lever-grip');
  assert.ok(valveGrip);
  near(valve.target!.point,world(valveGrip),.002,'the hand follows the actual valve grip');
  const bottling=timeAt(boiling,.91);
  const fill=scene.frame(bottling);
  assert.equal(fill.stage,'bottle-syrup');
  contact(fill,'steadying the syrup bottle');
  const bottle=scene.props.getObjectByName('forest-syrup-bottle');
  assert.ok(bottle?.visible);
  const afterBoilCancel=accept(cancelExpeditionAction(bottling));
  const aborted=scene.frame(afterBoilCancel);
  assert.equal(aborted.held,null);
  assert.equal(aborted.stage,null);
  assert.equal(bottle.visible,false);
  assert.equal(scene.table.getObjectByName('sap-stove-to-bottle-stream')?.visible,false);

  const restarted=accept(beginExpeditionProcess(afterBoilCancel,'boil-sap',context));
  state=go(timeAt(restarted,1),expeditionSupplyWorkStand(scene.layout.supply,'sap-output'));
  scene.frame(state);
  const bottleGrip=bottle.getObjectByName('syrup-bottle-neck-grip');
  assert.ok(bottleGrip&&bottle.visible);
  const bottledAt=world(bottleGrip);
  state=accept(changeExpeditionCarrying(state,{kind:'withdraw',key:storedKey(state,'forest-syrup')},context));
  actor.reset();
  const touchBottle=scene.frame(state,{item:'forest-syrup',kind:'withdraw',progress:.439});
  contact(touchBottle,'reaching the bottle on the output stone');
  near(touchBottle.target!.point,bottledAt,.002,'bottle pickup starts at its actual neck');
  const lift=scene.frame(state,{item:'forest-syrup',kind:'withdraw',progress:.442});
  assert.equal(lift.held,'forest-syrup');
  contact(lift,'lifting the actual output bottle');
  t.diagnostic(`J01 fully weighted pour, stir, bottle pickup gaps ${[pour.gap,stir.gap,lift.gap].map(value=>value!.toFixed(5)).join(', ')}`);
});
