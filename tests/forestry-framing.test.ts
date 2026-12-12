import assert from 'node:assert/strict';
import test from 'node:test';
import {PerspectiveCamera,Vector3,Object3D} from 'three';
import {FORESTRY,FORESTRY_TIMING as timing} from '../src/content/forestry.ts';
import {CREEK_BRIDGE} from '../src/content/regions.ts';
import type {Point} from '../src/content/world.ts';
import {makeColliders,makeTrees} from '../src/world/layout.ts';
import {heightAt} from '../src/world/surface.ts';
import {fellingOptions} from '../src/world/tree-felling-space.ts';
import {fellingFootwork,onStem} from '../src/world/felling-footwork.ts';
import {createFellingSurvey,createForestryCamera,forestryFrames,forestryShot,forestryShotAge} from '../src/scene/forestry-framing.ts';
import {createCameraHandoff} from '../src/scene/camera-handoff.ts';
import {clearCameraDistance} from '../src/scene/camera-clearance.ts';

const trees=makeTrees(),blockers=makeColliders(trees),access={openLinks:[CREEK_BRIDGE.id]};
const approved=trees.filter(t=>t.role==='managed'&&!t.retained);
const ground=(p:Point,lift=0)=>new Vector3(p.x,heightAt(p.x,p.z)+lift,p.z);
const worker=(p:Point)=>[ground(p),ground(p,2.48)];

test('hold both tool sequences, pull back during the retreat and move in after impact',()=>{
  assert.equal(forestryShot(0),'look');
  assert.equal(forestryShot(timing.approach.start),'cut');
  assert.equal(forestryShot(timing.notch.end),'saw');
  assert.equal(forestryShot(timing.saw.end-.01),'saw');
  assert.equal(forestryShot(timing.retreat.start),'fall');
  assert.equal(forestryShot(timing.fall.end),'fall');
  assert.equal(forestryShot(timing.limbWalk.start),'sort');
  assert.equal(forestryShot(timing.return.end),'sort');
  assert.equal(forestryShot(null),'piles');

  const tree=approved.find(t=>t.id==='camp-regeneration:camp-edge:8')!;
  const {direction,stand}=fellingOptions(tree,blockers,access,trees)[0];
  let plans=0;
  const frame=createForestryCamera(trees,()=>{plans++;return blockers;});
  const read=(elapsed:number|null,w=920)=>frame('action-1',tree,direction,stand,access,w,720,forestryShot(elapsed),undefined,elapsed??0);
  const low=read(0),high=read(timing.survey.seconds*.58);
  const eye=(f:typeof low)=>new Vector3().setFromSphericalCoords(f.distance,Math.PI/2-f.elevation,f.yaw).add(f.target);
  assert.ok(high.elevation<-.5&&Math.abs(low.elevation)<.2);
  assert.equal(low,read(timing.survey.end-.01));
  for(let i=0;i<20;i++)assert.ok(eye(low).distanceTo(eye(read(i*timing.survey.seconds/20)))<1e-6);
  assert.equal(read(timing.approach.start),read(timing.notch.end-.02));
  assert.equal(read(timing.circle.start),read(timing.saw.end-.02));
  assert.notEqual(read(timing.notch.start),read(timing.saw.start));
  assert.equal(read(timing.retreat.start),read(timing.settle.start));
  assert.equal(read(timing.limb.start),read(timing.return.start));
  read(null);
  assert.equal(plans,1);
  read(null,390);
  assert.equal(plans,2,'rotation recomposes the work area');
});

test('the actual tree rotation guides the fall and a small impact decays before ground work',()=>{
  const tree=approved.find(t=>t.id==='camp-regeneration:camp-edge:8')!;
  const {direction:dir,stand}=fellingOptions(tree,blockers,access,trees)[0];
  const upper=new Object3D(),frame=createForestryCamera(trees,()=>blockers);
  upper.position.copy(ground(tree));upper.scale.setScalar(tree.scale);upper.updateMatrixWorld();
  const read=(time:number)=>frame('action',tree,dir,stand,access,390,844,'fall',undefined,time,upper);
  const before=read(timing.fall.start);
  upper.quaternion.setFromAxisAngle(new Vector3(dir.z,0,-dir.x),Math.PI*.46);
  upper.updateMatrixWorld();
  const after=read(timing.fall.end),impact=read(timing.fall.end+.05),steady=read(timing.limbWalk.start-.01);
  assert.ok(before.target.y>after.target.y);
  const delta=after.target.clone().sub(before.target);
  assert.ok(delta.x*dir.x+delta.z*dir.z>1,'the optical target travels with the falling bole');
  const displacement=Math.abs(impact.offsetY-after.offsetY);
  assert.ok(displacement>.3&&displacement<8);
  assert.deepEqual(steady,after);
});

test('a long frame cannot leave either tool or the falling tree in mid-handoff',()=>{
  const handoff=createCameraHandoff();
  const camera=new PerspectiveCamera(),target=new Vector3();
  camera.position.z=16;camera.lookAt(target);
  handoff.begin('navigation',camera,target);
  for(const at of [timing.notch.start,timing.saw.start,timing.fall.start,timing.limb.start]){
    handoff.begin(forestryShot(at),camera,target);
    const end=camera.position.clone().add(new Vector3(10,3,1));
    camera.position.copy(end);camera.lookAt(target);
    handoff.apply(camera,target,.016,true,forestryShotAge(at));
    assert.equal(handoff.pending(),false);
    assert.deepEqual(camera.position,end);
  }
});

test('preview, alternative and completed shots restart on the presentation clock with the world paused',()=>{
  const handoff=createCameraHandoff(),camera=new PerspectiveCamera(),target=new Vector3();
  camera.position.z=12;camera.lookAt(target);
  handoff.begin('navigation',camera,target);
  for(const key of ['preview-0','preview-1','piles']){
    handoff.begin(key,camera,target);
    assert.equal(handoff.stats().progress,0);
    handoff.apply(camera,target,.4,true,0);
    assert.ok(Math.abs(handoff.stats().progress-.4)<1e-6);
    handoff.apply(camera,target,.7,true,0);
    assert.equal(handoff.pending(),false);
  }
});

test('a nearby plan releases on a walk and never borrows the camera from a distant selection',()=>{
  const tree=approved[0],plan=fellingOptions(tree,blockers,access,trees)[0];
  const survey=createFellingSurvey(trees,()=>blockers);
  survey.select(tree,{...plan,index:0,count:1,atStand:true});
  const player={...plan.stand,moving:false};
  assert.ok(survey.nearbySelection(tree.id,player,false));
  assert.equal(survey.nearbySelection(tree.id,player,true),undefined);
  assert.equal(survey.nearbySelection(tree.id,{...player,moving:true},false),undefined);
  assert.equal(survey.nearbySelection(tree.id,{...player,x:player.x+12},false),undefined);
  assert.equal(survey.nearbySelection(null,player,false),undefined);
  survey.select(undefined,null);
  assert.equal(survey.nearbySelection(tree.id,player,false),undefined);
});

test('workers, falling tips and pickup points stay clear of terrain and the HUD on every approved tree',()=>{
  assert.equal(approved.length,22);
  for(const tree of approved){
    const option=fellingOptions(tree,blockers,access,trees)[0];
    assert.ok(option,tree.id);
    const {direction:dir,stand,reach}=option;
    const plan=fellingFootwork(tree,dir,stand,blockers,access)!;
    const piles=Object.values(FORESTRY.pileOffsets).map(d=>ground(onStem(tree,dir,d),.16));
    const arc=Array.from({length:19},(_,i)=>{
      const a=i*Math.PI/36,hinge=.88*tree.scale;
      const p=onStem(tree,dir,(reach-hinge)*Math.sin(a));
      return new Vector3(p.x,Math.max(heightAt(p.x,p.z),heightAt(tree.x,tree.z)+hinge+(reach-hinge)*Math.cos(a)),p.z);
    });
    const subjects={
      look:[...worker(stand),...worker(tree)],
      canopy:[ground(tree,reach),ground(tree,reach*.65)],
      cut:plan.routes.approach.flatMap(worker).concat(ground(tree,.88*tree.scale)),
      saw:plan.routes.circle.flatMap(worker).concat(ground(tree,.915*tree.scale)),
      fall:[...worker(plan.retreat),...worker(plan.saw),ground(tree),...arc],
      sort:[...piles,...[plan.limb,plan.buck,...plan.routes.return].flatMap(worker)],
      piles:[...piles,...worker(plan.start)],
      survey:[...worker(plan.start),ground(plan.retreat,.06),ground(onStem(tree,dir,reach),.06)],
    };
    const preview=createFellingSurvey(trees,()=>blockers);
    preview.select(tree,{...option,index:0,count:1,atStand:true});
    const selection=preview.nearbySelection(tree.id,{...stand,moving:false},false)!;
    for(const [w,h] of [[320,720],[390,844],[844,390],[848,508],[1040,708],[1440,900]]){
      const frames={...forestryFrames(tree,dir,stand,trees,blockers,access,w,h,plan.side),
        survey:preview.frame(selection,stand,w,h)};
      for(const shot of Object.keys(frames) as (keyof typeof frames)[]){
        const {target,yaw,elevation,distance,zoom,offsetX,offsetY}=frames[shot];
        const camera=new PerspectiveCamera(40,w/h,.1,3200);
        camera.position.setFromSphericalCoords(distance,Math.PI/2-elevation,yaw).add(target);
        camera.zoom=zoom;camera.lookAt(target);camera.setViewOffset(w,h,offsetX,offsetY,w,h);
        camera.updateMatrixWorld();
        const label=[tree.id,w,h,shot].join(' ');
        assert.ok(clearCameraDistance(target,camera.position,heightAt)>distance-.01,label);
        assert.equal(frames[shot].blocked,0,label+' clear sight lines');
        if(shot==='canopy')assert.ok(elevation<-.46,label+' view from below the crown');
        const finished=shot==='piles'||shot==='survey';
        for(const sample of subjects[shot]){
          const p=sample.clone().project(camera);
          const x=(p.x+1)*w/2,y=(1-p.y)*h/2;
          assert.ok(x>0&&x<w&&y>0&&y<h&&Math.abs(p.z)<1,label);
          if(w<h)assert.ok(finished?y>(w<350?421:400):y<h-145,label);
          else if(finished)assert.ok(x<w-420,label);
          else assert.ok(y<h-94,label);
        }
        if(shot==='cut'||shot==='saw'){
          const p=shot==='cut'?plan.notch:plan.saw;
          const face=shot==='cut'?1:-1,contact=shot==='cut'?plan.targets.notch:plan.targets.saw;
          assert.ok((dir.x*Math.sin(yaw)+dir.z*Math.cos(yaw))*face>.25,label+' face the active cut');
          const cue=new Vector3(tree.x+dir.x*face*contact.radius,contact.y,tree.z+dir.z*face*contact.radius).project(camera);
          const x=(cue.x+1)*w/2,y=(1-cue.y)*h/2;
          assert.ok(x>48&&x<w-48&&y>76&&y<h-(w<h?178:120),label+' tap area and caption');
          const [a,b]=worker(p).map(v=>v.project(camera));
          const workerHeight=(b.y-a.y)*h/2;
          const gap=Math.abs(ground(p,1.3).project(camera).x-ground(tree).project(camera).x)*w/2;
          assert.ok(workerHeight>Math.min(110,h*.26),label+' tool close-up');
          assert.ok(gap>workerHeight*.31,label+' separate the work face and the near shoulder');
        }
      }
    }
  }
});
