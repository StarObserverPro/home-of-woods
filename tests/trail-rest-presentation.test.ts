import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {localCharacterModels} from './local-character-fixture.ts';
import {posedMeshes,penetrationReport} from './seated-geometry.ts';
import {TRAIL_REST_LOG as LOG,TRAIL_RESTS} from '../src/content/trail-rest.ts';
import {createStarterState} from '../src/domain/state.ts';
import {createCameraHandoff} from '../src/scene/camera-handoff.ts';
import {createCharacters} from '../src/scene/characters.ts';
import {createLifePresentation} from '../src/scene/life-presentation.ts';
import {createTrailRestPresentation,trailRestFraming} from '../src/scene/trail-rest-presentation.ts';
import {heightAt} from '../src/world/surface.ts';

test('the seat handoff can turn a full half turn without crossing through the player',()=>{
  const handoff=createCameraHandoff(),eye=new THREE.PerspectiveCamera(40,1,.1,100),focus=new THREE.Vector3();
  const from=new THREE.Vector3(4,1.6,2),to=new THREE.Vector3(4,.9,1);
  eye.position.copy(from).add(new THREE.Vector3(0,0,-11));eye.lookAt(from);
  handoff.begin('navigation',eye,from);
  handoff.begin('action:trail-rest',eye,from);
  for(let i=0;i<=65;i++){
    focus.copy(to);eye.position.copy(to).add(new THREE.Vector3(0,0,5));eye.lookAt(focus);
    handoff.apply(eye,focus,i===0?0:1/60,true);
    assert.ok(eye.position.distanceTo(focus)>=4.999);
    assert.ok(eye.getWorldDirection(new THREE.Vector3()).dot(focus.clone().sub(eye.position).normalize())>.9999);
  }
  assert.equal(handoff.pending(),false);
  assert.ok(focus.distanceTo(to)<.001);
});

test('both trail logs are pickable and the actual seated J01 brings the same mug to the lips and sets it back',async t=>{
  const {resources,models}=await localCharacterModels();
  const actors=createCharacters(resources,models,[],new Map(),()=>undefined),life=createLifePresentation(resources,actors.player);
  const rest=createTrailRestPresentation(resources,actors,life),state=createStarterState([]);
  t.after(()=>{rest.dispose();life.dispose();actors.dispose();resources.dispose();});
  const camera=new THREE.PerspectiveCamera(40,1.4,.1,500),ray=new THREE.Raycaster();
  const body=actors.player.getObjectByName('J01 林工')!;
  let time=0;
  function frame(dt:number,reduced=false){
    time+=dt;
    life.restorePose();actors.update(state,reduced,time);
    life.update(state,dt,reduced,false,actors.seatAmount());
    rest.update(dt,reduced);
    actors.present(time,reduced,rest.busy());
    actors.player.updateMatrixWorld(true);rest.group.updateMatrixWorld(true);
    return rest.stats(camera,1080,760);
  }
  const bone=(name:string)=>body.getObjectByName(name)!;
  const at=(name:string)=>bone(name).getWorldPosition(new THREE.Vector3());
  const headRotation=()=>bone('head').getWorldQuaternion(new THREE.Quaternion());
  for(const site of TRAIL_RESTS){
    const hit='trail-rest.'+site.id,log=rest.group.getObjectByName(hit)!;
    const cup=log.getObjectByName('trail-rest-mug') as THREE.Mesh;
    state.player={...site.stand,facing:site.yaw+Math.PI,moving:false};
    const before=structuredClone(state),park=cup.position.clone();
    camera.position.copy(log.position).add(new THREE.Vector3(5*Math.sin(site.yaw),1.2,5*Math.cos(site.yaw)));
    camera.lookAt(log.position);camera.updateMatrixWorld();
    const screen=frame(.05).stops.find(stop=>stop.id===site.id)!.screen;
    assert.ok(screen.visible);
    ray.setFromCamera(new THREE.Vector2(screen.x/540-1,1-screen.y/380),camera);
    assert.equal(rest.hits.resolve(ray.intersectObjects(rest.hits.objects(),true)[0].object),hit);
    const contact=new THREE.Box3().setFromObject(cup);
    assert.ok(Math.abs(contact.min.y-log.position.y)<.001,'the parked cup touches the sawn top');
    function checkHands(shot:ReturnType<typeof frame>){
      // A socket at the cylinder radius can put the fingers *inside* the cup.
      // Test the deformed hands in the coordinate system of the enamel mesh.
      const hands=posedMeshes(body,cup.matrixWorld.clone().invert()).flatMap(m=>m.vertices)
        .filter(v=>/^(hand|index|middle|thumb)_/.test(v.bone));
      assert.ok(hands.length>0);
      const near=(side:string,distance:(p:THREE.Vector3)=>number)=>Math.min(...hands
        .filter(v=>v.bone.endsWith('_'+side)).map(v=>distance(v.point)));
      const wall=(p:THREE.Vector3)=>Math.max(Math.abs(p.y)-.09,Math.hypot(p.x,p.z)-.093);
      const handle=(p:THREE.Vector3)=>Math.abs(Math.hypot(Math.hypot((p.x+.108)/.83,p.y/1.22)-.05,p.z)-.012);
      const where=site.id+' '+shot.phase+' '+shot.elapsed;
      const toSeat=log.matrixWorld.clone().invert().multiply(cup.matrixWorld);
      for(const {point:p} of hands){
        assert.ok(Math.abs(p.y)>=.093||Math.hypot(p.x,p.z)>=.079,'finger in mug at '+where);
        const q=p.clone().applyMatrix4(toSeat);
        assert.ok(q.y>=-.005||q.y<=-.145||Math.abs(q.x)>=LOG.halfLength||
          Math.abs(q.z+LOG.behindSeat)>=LOG.halfDepth,'finger inside log at '+where);
      }
      if(shot.elapsed>.46&&shot.elapsed<2.39)assert.ok(near('r',handle)<.015,'lost handle at '+where);
      if(shot.elapsed>1&&shot.elapsed<1.84)assert.ok(near('l',wall)<.013,'lost support at '+where);
      if(shot.phase==='waiting')assert.ok(near('r',handle)>.1&&near('l',wall)>.1,'release the mug');
      for(const side of ['l','r']){
        const wrist=at('hand_'+side),palm=at('J01-hand-contact-'+side),elbow=at('lowerarm_'+side);
        assert.ok(wrist.clone().sub(elbow).angleTo(palm.sub(wrist))<Math.PI*.45,'folded wrist at '+where);
      }
    }
    rest.set(site.id);
    let peak=false;
    for(let i=0;i<85&&!rest.ready();i++){
      const shot=frame(.05);
      if(i%2===0||shot.sip>=.99&&!peak)checkHands(shot);
      if(shot.sip<.99||peak)continue;
      peak=true;
      assert.equal(shot.seatAmount,1);
      assert.equal(frame(0).elapsed,shot.elapsed,'paused presentation does not advance the drink');
      assert.ok(life.group.children.every(o=>!o.visible),'the rest never displays a book or meal');
      const frameOfSeat=log.matrixWorld.clone().invert();
      const box=new THREE.Box3(new THREE.Vector3(-LOG.halfLength,-.135,-LOG.behindSeat-LOG.halfDepth),
        new THREE.Vector3(LOG.halfLength,0,LOG.halfDepth-LOG.behindSeat)).expandByScalar(-.015);
      const seat=penetrationReport(body,[{id:hit,box}],frameOfSeat)[0];
      assert.equal(seat.triangles,0,JSON.stringify(seat));
      const skin=posedMeshes(body).flatMap(m=>m.vertices);
      // Project the actual deformed actor and every point on the log. The
      // route selector occupies the bottom 168 CSS pixels on a desktop.
      const plank=log.getObjectByName('trail-rest-split-log') as THREE.Mesh;
      const points=plank.geometry.attributes.position;
      const timber=Array.from({length:points.count},(_,i)=>plank.localToWorld(new THREE.Vector3().fromBufferAttribute(points,i)));
      const aim=actors.player.position.clone();
      aim.y=heightAt(aim.x,aim.z)+1.5;
      for(const [width,height] of [[1100,760],[390,844],[812,375]]){
        const mobile=width/height<.8;
        const {yaw,elevation,distance,offsetX,offsetY}=trailRestFraming(site.yaw,width,height,mobile);
        const view=new THREE.PerspectiveCamera(40,width/height,.1,500);
        const horizon=Math.cos(elevation)*distance;
        view.position.set(Math.sin(yaw)*horizon,Math.sin(elevation)*distance,Math.cos(yaw)*horizon).add(aim);
        view.lookAt(aim);view.zoom=mobile?.9:1;
        view.setViewOffset(width,height,offsetX,offsetY,width,height);view.updateMatrixWorld();
        for(const point of [...timber,...skin.map(v=>v.point)]){
          const screen=point.clone().project(view);
          assert.ok(Math.abs(screen.x)<1&&screen.y<1&&(1-screen.y)*height/2<height-168);
        }
      }
      const hip=Math.min(...skin.filter(v=>v.bone==='Pelvis').map(v=>v.point.y));
      assert.ok(Math.abs(hip-log.position.y)<.04);
      const feet=skin.filter(v=>/foot|ball/.test(v.bone)).map(({point:p})=>p.y-heightAt(p.x,p.z));
      assert.ok(Math.min(...feet)>.02&&Math.min(...feet)<.05);
      const head=skin.filter(v=>v.bone==='head').map(v=>cup.worldToLocal(v.point.clone()));
      const rimGap=Math.min(...head.map(p=>Math.hypot(Math.hypot(p.x,p.z)-.094,p.y-.095)));
      assert.ok(rimGap<.03,'visible head surface reaches the rolled rim');
      assert.ok(head.every(p=>Math.abs(p.y)>.093||Math.hypot(p.x,p.z)>.08));
    }
    assert.ok(peak&&rest.ready()&&rest.busy());
    assert.ok(cup.position.distanceTo(park)<.001);
    const ankle=at('foot_r'),hips=at('Pelvis'),head=headRotation(),right=at('J01-hand-contact-r');
    for(let i=0;i<51;i++){
      const shot=frame(.1);
      if(i===21){
        assert.ok(head.angleTo(headRotation())>.2,'looks along the trail');
        const turned=headRotation();
        assert.equal(frame(0).waiting,shot.waiting);
        assert.ok(turned.angleTo(headRotation())<.001);
      }
      if(i%10===0)checkHands(shot);
      assert.ok(at('foot_r').distanceTo(ankle)<.01&&at('Pelvis').distanceTo(hips)<.01);
      assert.ok(cup.position.distanceTo(park)<.001);
    }
    assert.ok(at('J01-hand-contact-r').distanceTo(right)>.025,'the resting palm shifts');
    rest.set(null);
    assert.ok(!rest.ready()&&rest.busy());
    for(let i=0;i<24&&rest.busy();i++){
      const shot=frame(.05);
      if(i%2===0)checkHands(shot);
    }
    assert.ok(!rest.busy()&&!actors.seated());
    assert.deepEqual(actors.player.position.toArray(),[site.stand.x,heightAt(site.stand.x,site.stand.z),site.stand.z]);
    assert.deepEqual(state,before,'resting and drinking do not commit a meal or relocate the saved player');

    rest.set(site.id);
    for(let i=0;i<12;i++)frame(.05,true);
    assert.ok(cup.position.distanceTo(park)>.2);
    const held=cup.position.clone();
    rest.set(null);frame(0,true);
    assert.ok(cup.position.distanceTo(held)<.001,'cancelling a drink has no first-frame jump');
    for(let i=0;i<15&&rest.busy();i++)frame(.05,true);
    assert.ok(!rest.busy()&&cup.position.distanceTo(park)<.001);
    rest.set(site.id);
    for(let i=0;i<35;i++)frame(.1,true);
    assert.ok(rest.ready());
    const still=headRotation();
    for(let i=0;i<28;i++)assert.equal(frame(.1,true).waiting,0);
    assert.ok(still.angleTo(headRotation())<.001,'reduced motion skips idle gestures');
    rest.reset();
    assert.ok(!rest.busy()&&!actors.seated()&&cup.position.distanceTo(park)<.001);
  }
  rest.dispose();
  assert.equal(rest.hits.size,0);
});
