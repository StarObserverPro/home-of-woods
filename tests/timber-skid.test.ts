import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {awardCarried,awardGround,changeCarrying,groundId} from '../src/domain/carrying.ts';
import {createInventory,stackKey,inventoryTransaction} from '../src/domain/inventory.ts';
import {createState} from '../src/domain/state.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {LOG_DRAG,LOG_MOVE_SECONDS} from '../src/content/carrying.ts';
import {EXPEDITION_RESOURCES} from '../src/content/expedition-resources.ts';
import {timberSides} from '../src/app/timber-approach.ts';
import {createTimberAlignment,createTimberTrail} from '../src/scene/timber-skid.ts';
import {campLogTransfer} from '../src/scene/camp-log-carry.ts';
import {createCharacters} from '../src/scene/characters.ts';
import {createExpeditionWorkPresentation} from '../src/scene/expedition-work-presentation.ts';
import {Resources} from '../src/scene/resources.ts';
import {heightAt} from '../src/world/surface.ts';
import {localCharacterModels} from './local-character-fixture.ts';

const ends=(m:THREE.Matrix4)=>[-.5,.5].map(y=>new THREE.Vector3(0,y,0).applyMatrix4(m));
const wood={itemId:'wood',qualityId:'ordinary'};

test('the leading end rides the skid and the tail follows distance over a slope and a turn',()=>{
  const sample=(steps:number)=>{
    const trail=createTimberTrail(),size={length:2.4,radius:.2},floor=(x:number,z:number)=>.14*z+.03*x;
    const start=trail.sample({x:0,z:0},0,size,floor).clone(),[rear,nose]=ends(start);
    assert.ok(Math.abs(nose.distanceTo(rear)-size.length)<1e-6);
    assert.ok(rear.y-floor(rear.x,rear.z)-size.radius<.03);
    assert.ok(nose.y-floor(nose.x,nose.z)-size.radius>.1);
    assert.deepEqual(trail.sample({x:0,z:0},Math.PI,size,floor),start,'turning in place cannot orbit the log');
    for(let i=1;i<=steps;i++)trail.sample({x:i/steps,z:0},Math.PI/2,size,floor);
    const after=trail.sample({x:1,z:0},Math.PI/2,size,floor),[a,b]=ends(after);
    assert.ok(b.x>a.x&&b.z>a.z,'the tail follows the turn instead of rotating with the player');
    assert.ok(new THREE.Vector3().subVectors(b,a).angleTo(new THREE.Vector3(1,0,0))>.25);
    trail.reset();
    assert.deepEqual(trail.sample({x:0,z:0},0,size,floor),start);
    return a;
  };
  assert.ok(sample(20).distanceTo(sample(120))<.055);
  const trail=createTimberTrail();
  const [a,b]=ends(trail.sample({x:0,z:0},0,{radius:.2,length:2.5},()=>0,(_,z)=>z>-.9));
  assert.ok(a.z>-.9&&b.z>-.9,'a blocking wall turns the first pull toward open space');
});

test('camp worker hooks a real ground log, holds both ends of the drawbar, then releases to carry light stock',async t=>{
  const {models,resources}=await localCharacterModels(),actor=createCharacters(resources,models,[],new Map(),()=>undefined);
  t.after(()=>{actor.dispose();resources.dispose();});
  const state=createState([]),{campLog}=actor;
  const p=state.player; p.facing=0;
  const source={x:p.x,z:p.z-1.4};
  const fixture=new THREE.Matrix4().makeRotationZ(-Math.PI/2).scale(new THREE.Vector3(.26,2.2,.26))
    .setPosition(source.x,heightAt(source.x,source.z)+.26,source.z);
  const slots={ground:()=>fixture,rack:()=>null};
  const before=state.inventory=awardGround(createInventory(),wood,1,source);
  const take={kind:'take' as const,key:stackKey(before.stacks[0])};
  changeCarrying(state,take,[]);
  const transfer=campLogTransfer(before,state.inventory,take,p,slots);
  assert.ok(transfer);
  campLog.begin(transfer);
  const tick=(now:number,reduced=false)=>{
    campLog.advance(now,reduced);actor.update(state,reduced,now,campLog.groundPose(slots));
    actor.present(now,reduced,false);campLog.present(state.inventory,slots,actor.logGroundActive(),false);
    return campLog.stats();
  };
  assert.equal(tick(0)?.stage,'raise');
  for(let i=1;i<=10;i++){
    const at=tick(i*LOG_MOVE_SECONDS.raise/10)!;
    assert.ok(at.position[1]-heightAt(at.position[0],at.position[2])<.55,'the timber never rises to shoulder height');
  }
  const worker=actor.player.getObjectByName('J01 林工')!;
  for(let i=1;i<=30;i++){
    p.moving=true;
    if(i<=15)p.z+=.065;else{p.x+=.065;p.facing=Math.PI/2;}
    const sample=tick(LOG_MOVE_SECONDS.raise+i/30)!;
    assert.equal(sample.stage,'drag');
    const bar=campLog.group.getObjectByName('skid-hand-bar')!;
    assert.ok(campLog.group.getObjectByName('timber-skid')?.visible);
    for(const side of ['l','r'] as const){
      const palm=worker.getObjectByName('J01-hand-contact-'+side)!.getWorldPosition(new THREE.Vector3());
      const local=bar.worldToLocal(palm);
      assert.ok(Math.abs(local.y)<.49&&Math.hypot(local.x,local.z)<.007);
      assert.ok(sample.grips[side]!<.035);
    }
  }
  const carried=state.inventory,drop={kind:'drop' as const,key:stackKey(carried.stacks[0])};
  changeCarrying(state,drop,[]);
  campLog.begin(campLogTransfer(carried,state.inventory,drop,p,slots)!);
  assert.ok(campLog.maskGround());
  assert.equal(tick(4,true),null);
  assert.equal(campLog.maskGround(),null);
  assert.equal(campLog.group.visible,false);
  p.moving=false;
  const loose=state.inventory=awardGround(createInventory(),{...wood,itemId:'branch'},2,{x:p.x+1.12,z:p.z});
  const gather={kind:'take' as const,key:stackKey(loose.stacks[0]),quantity:'max' as const};
  changeCarrying(state,gather,[]);
  campLog.begin(campLogTransfer(loose,state.inventory,gather,p,slots)!);
  assert.equal(tick(5)?.stage,'scoop');
  assert.equal(campLog.action(),null,'a brief stoop does not cut the camera');
  const stoop=tick(5+.4*LOG_DRAG.lightHandlingSeconds)!;
  const raised=tick(5.01+LOG_DRAG.lightHandlingSeconds)!;
  assert.equal(raised.stage,'armful');
  assert.ok(raised.position[1]>stoop.position[1]+.5);
  state.inventory=awardCarried(state.inventory,{...wood,itemId:'scrap-fuel'},2);
  const load=structuredClone(state.inventory);
  assert.equal(tick(6)?.stage,'armful');
  assert.ok(campLog.group.getObjectByName('pole-lashing'));
  assert.ok(campLog.group.getObjectByName('ground-split-scrap'));
  assert.equal(campLog.group.getObjectByName('timber-skid')?.visible,false);
  assert.deepEqual(state.inventory,load);
});

test('the worker steps out of the unloading lane before pushing the log into its slot',async t=>{
  const {models,resources}=await localCharacterModels(),actor=createCharacters(resources,models,[],new Map(),()=>undefined);
  t.after(()=>{actor.dispose();resources.dispose();});
  const state=createState([]),{campLog}=actor,rack=CAMP_PROPS.logs;
  state.player={x:rack.x-1.15,z:rack.z+3.05,facing:Math.PI,moving:false};
  const loaded=state.inventory=awardCarried(createInventory(),wood,1);
  const slot=new THREE.Matrix4().makeRotationX(Math.PI/2).scale(new THREE.Vector3(.26,2.2,.26))
    .setPosition(rack.x,heightAt(rack.x,rack.z)+.52,rack.z);
  const slots={ground:()=>null,rack:()=>slot};
  changeCarrying(state,{kind:'store'},[]);
  const transfer=campLogTransfer(loaded,state.inventory,{kind:'store'},state.player,slots)!;
  campLog.begin(transfer);
  let previous=Math.PI;
  for(let i=0;i<40;i++){
    const time=LOG_MOVE_SECONDS.rack*i/40;
    campLog.advance(time,false);actor.update(state,false,time,campLog.groundPose(slots));
    actor.present(time,false,false);campLog.present(state.inventory,slots,actor.logGroundActive(),false);
    const log=campLog.group.children.find(node=>node instanceof THREE.Mesh)!;
    const [a,b]=ends(log.matrix),line=new THREE.Line3(a.setY(0),b.setY(0));
    const worker=actor.player.position.clone().setY(0);
    assert.ok(line.closestPointToPoint(worker,true,new THREE.Vector3()).distanceTo(worker)>.6,'clear the leg envelope');
    const turn=actor.player.rotation.y-previous;
    assert.ok(Math.abs(Math.atan2(Math.sin(turn),Math.cos(turn)))<.45,'no sudden half turns while approaching');
    previous=actor.player.rotation.y;
  }
  campLog.advance(LOG_MOVE_SECONDS.rack+.01,false);
  assert.equal(campLog.maskRack(),null);
});

test('the moving piece follows an offset drop and the new wet lot admitted by the rack',()=>{
  const state=createState([]),slots={ground:()=>null,rack:()=>null};
  state.player={x:-26.15,z:.05,facing:Math.PI,moving:false};
  const wet={...wood,woodCondition:{moisture:.91,snow:0}};
  const dry={...wood,woodCondition:{moisture:.04,snow:0}};
  const stored=inventoryTransaction(createInventory(),[{...dry,delta:1}]);
  const loaded=awardCarried(stored,wet,1);
  const source=loaded.stacks.find(s=>s.transport)!;
  const dropped=inventoryTransaction(loaded,[{...source,delta:-1},
    {...wet,transport:{kind:'ground',x:state.player.x,z:state.player.z+1},delta:1}]);
  const drop=campLogTransfer(loaded,dropped,{kind:'drop',key:stackKey(source)},state.player,slots);
  assert.equal(drop?.target,groundId(dropped.stacks.find(s=>s.transport)!));
  state.inventory=loaded;changeCarrying(state,{kind:'store'},[]);
  const wetStack=state.inventory.stacks.find(s=>s.woodLot);
  assert.ok(wetStack);
  const rack=campLogTransfer(loaded,state.inventory,{kind:'store'},state.player,slots);
  assert.equal(rack?.target,stackKey(wetStack));
});

test('woodland long timber retains the registered shape and leaves the scene on delivery',t=>{
  const r=new Resources(),map=new THREE.Group(),table=new THREE.Group();map.add(table);
  t.after(()=>r.dispose());
  const ground=()=>0,view=createExpeditionWorkPresentation(r,map,table,ground);
  const hand=(side:'l'|'r',out:THREE.Vector3)=>out.set(side==='l'?.34:-.34,1.22,-.32);
  const player=new THREE.Vector3(),work={action:null,progress:null,transfer:null,held:'wood' as const,
    stored:{},time:1,sapCanIssued:false};
  const pose=view.prepare(work,{},player,0,ground);
  assert.equal(pose?.name,'drag-wood');
  view.finish(hand);
  assert.ok(view.stats().gripGap!<.001&&view.stats().secondaryGripGap!<.001);
  const shape=map.getObjectByName('forest-work-props')!.getObjectByName('wood-shape')!;
  const size=new THREE.Box3().setFromObject(shape,true).getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.z-EXPEDITION_RESOURCES['long-timber'].woodSpec!.lengthMm/1000)<.05);
  assert.ok(shape.getWorldPosition(new THREE.Vector3()).y<.3);
  view.prepare({...work,held:null,stored:{wood:1}}, {},player,0,ground);view.finish(hand);
  assert.equal(map.getObjectByName('timber-skid')?.visible,false);
  assert.equal(view.stats().held,null);
});

test('a freed windfall can be reached from either side and clears the feet on the way to the cradle',()=>{
  const align=createTimberAlignment(),frame=new THREE.Matrix4(),worker=new THREE.Vector3(4,0,-7);
  const size={length:2.6,radius:.09};
  for(const yaw of [0,.74,1.42,-2.4]){
    for(const facing of [0,Math.PI/2,Math.PI,-Math.PI/2]){
      const sides=timberSides(yaw,facing);
      assert.ok(Math.cos(sides[0]-facing)>-1e-6);
      for(const side of sides){
        const offset=new THREE.Vector3(Math.sin(side),0,Math.cos(side));
        const support=new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeRotationZ(-Math.PI/2))
          .scale(new THREE.Vector3(size.radius,size.length,size.radius)).setPosition(worker.clone().addScaledVector(offset,.48));
        const [a,b]=ends(support);
        assert.ok(Math.abs(offset.dot(a.sub(b)))<1e-6);
        const trail=createTimberTrail().sample(worker,facing,size,()=>0);
        for(let i=0;i<=30;i++){
          align(frame,trail,support,i/30,worker);
          const [rear,nose]=ends(frame);
          const line=new THREE.Line3(rear.setY(0),nose.setY(0));
          assert.ok(line.closestPointToPoint(worker,true,new THREE.Vector3()).distanceTo(worker)>.39);
        }
      }
    }
  }
});
