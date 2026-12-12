import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {FORESTRY_TIMING as timing} from '../src/content/forestry.ts';
import {CREEK_BRIDGE} from '../src/content/regions.ts';
import {CHARACTER} from '../src/content/characters.ts';
import {canFellTree,startChop,advanceForestry,forestryPrompt,confirmFelling} from '../src/domain/forestry.ts';
import {createFellingPlanner} from '../src/domain/felling-plan.ts';
import {createState} from '../src/domain/state.ts';
import {createCharacters} from '../src/scene/characters.ts';
import {createForestryPresentation} from '../src/scene/forestry-presentation.ts';
import {makeTrees,makeColliders} from '../src/world/layout.ts';
import {workTargets} from '../src/world/felling-footwork.ts';
import {fellingOptions} from '../src/world/tree-felling-space.ts';
import {characterModels} from './glb-fixtures.ts';
import {localCharacterModels} from './local-character-fixture.ts';

const at=(o:THREE.Object3D)=>o.getWorldPosition(new THREE.Vector3());
const gapToBlade=(v:THREE.Vector3)=>Math.hypot(Math.max(0,Math.abs(v.x)-.7),Math.max(0,v.y-.067,-v.y),v.z);
const trees=makeTrees(),byId=new Map(trees.map(t=>[t.id,t])),blockers=makeColliders(trees);
const sites=trees.filter(canFellTree).map(tree=>({
  tree,option:fellingOptions(tree,blockers,{openLinks:[CREEK_BRIDGE.id]},trees)[0],
}));

for(const native of [true,false]){
  test((native?'J01':'KayKit')+' follows the trunk with its head, then waits at both cuts with empty hands',async t=>{
    const {resources,models}=native?await localCharacterModels():await characterModels();
    const {tree,option}=sites.find(p=>p.tree.id==='camp-regeneration:camp-edge:8')!;
    const forest=models.createForest([tree]);
    const actor=createCharacters(resources,models,trees,forest.selections,()=>undefined);
    const s=createState(trees);
    Object.assign(s.player,option.stand);
    assert.ok(startChop(s,tree,blockers,true).ok);
    const job=s.forestry.active!,anchor={...s.player};
    const body=native?actor.player.getObjectByName('J01 林工')!:actor.player.children[0];
    const head=body.getObjectByName('head')!;
    const feet:THREE.Bone[]=[];
    body.traverse(node=>{if(node instanceof THREE.Bone&&/^foot[._]?[lr]$/.test(node.name))feet.push(node);});
    assert.equal(feet.length,2);
    const axe=actor.player.getObjectByName('forestry-hand-axe')!,saw=actor.player.getObjectByName('forestry-bow-saw')!;
    const sample=(time:number,reduced=false)=>{
      s.time=job.startedAt+time;advanceForestry(s,byId);
      const snapshot=JSON.stringify(job);
      actor.update(s,reduced);actor.present(s.time,reduced,false);
      assert.equal(JSON.stringify(job),snapshot);assert.deepEqual(s.player,anchor);
      return head.getWorldQuaternion(new THREE.Quaternion());
    };
    const empty=()=>{
      assert.ok(!axe.visible&&!saw.visible);
      assert.equal(actor.getImpact(),null);assert.equal(actor.stats().forestryWork,null);
    };
    const neutral=sample(0),start=at(actor.player);
    const view=new THREE.Vector3(Math.sin(anchor.facing),0,Math.cos(anchor.facing)).applyQuaternion(neutral.clone().invert());
    const angle=(progress:number,reduced=false)=>{
      const orientation=sample(timing.survey.seconds*progress,reduced);
      empty();assert.ok(at(actor.player).distanceTo(start)<1e-6);
      return Math.asin(view.clone().applyQuaternion(orientation).y);
    };
    const rising=angle(.3),high=angle(.56);
    assert.ok(rising>.2&&high>rising+.2&&high<1.05);
    assert.ok(Math.abs(angle(.56)-high)<1e-5,'holding the frame cannot add another neck rotation');
    actor.resetLocomotion();
    assert.ok(Math.abs(angle(.56)-high)<1e-5,'the same lift survives a fresh pose');
    assert.ok(Math.abs(angle(.56,true))<.02,'reduced motion keeps a level head');
    assert.ok(angle(.85)<high-.2&&Math.abs(angle(.999))<.02);
    sample(timing.approach.start+timing.approach.seconds*.55);empty();
    assert.ok(at(actor.player).distanceTo(start)>.6);
    for(const stage of ['notch','saw'] as const){
      const {start}=timing[stage];
      for(let i=18;i>0;i--)sample(start-i/30);
      const lastStep=feet.map(at);
      sample(start);empty();
      assert.equal(forestryPrompt(s),stage);
      const waiting=at(actor.player);
      const planted=feet.map((foot,i)=>{
        assert.ok(at(foot).distanceTo(lastStep[i])<.03,'brakes before the clock stops');
        return {point:at(foot),rotation:foot.getWorldQuaternion(new THREE.Quaternion())};
      });
      const checkBoots=()=>{
        const stride=actor.stats().localPlayer?.stride;
        if(native){assert.equal(stride?.weight,0);assert.equal(stride?.settling,null);}
        feet.forEach((foot,i)=>{
          assert.ok(at(foot).distanceTo(planted[i].point)<1e-5,stage+' planted '+foot.name);
          assert.ok(foot.getWorldQuaternion(new THREE.Quaternion()).angleTo(planted[i].rotation)<.001);
        });
      };
      if(stage==='saw'){
        // A slow frame can skip almost the entire walk around the tree.
        actor.resetLocomotion();
        sample(timing.notch.start+.4);sample(start-.04);sample(start);checkBoots();
      }
      actor.resetLocomotion();
      sample(start+30);empty();checkBoots();
      assert.ok(at(actor.player).distanceTo(waiting)<1e-6);
      assert.ok(actor.stats().liveliness.player.headPitch>0,'looks down at the mark');
      assert.ok(confirmFelling(s,stage));
      sample(timing[stage].start+.4);
      assert.equal(axe.visible,stage==='notch');assert.equal(saw.visible,stage==='saw');
      assert.ok(at(actor.player).distanceTo(waiting)<1e-6);
    }
    t.diagnostic('Peak elevation '+THREE.MathUtils.radToDeg(high).toFixed(1)+' degrees');
    actor.dispose();resources.dispose();
  });

  test((native?'J01':'KayKit')+' grips the real bow on both flanks and clears the returning blade',async t=>{
    const {resources,models}=native?await localCharacterModels():await characterModels();
    const forest=models.createForest(sites.map(({tree})=>tree));
    const scene=createForestryPresentation({models,resources,forestGroup:forest.group,trees,selections:forest.selections});
    const actor=createCharacters(resources,models,trees,forest.selections,()=>undefined);
    const saw=actor.player.getObjectByName('forestry-bow-saw')!,handle=saw.getObjectByName('saw-grip')!;
    const axe=actor.player.getObjectByName('forestry-hand-axe')!;
    const body=native?actor.player.getObjectByName('J01 林工')!:actor.player.children[0];
    const bones=new Map<string,THREE.Bone>();
    body.traverse(node=>{if(node instanceof THREE.Bone)bones.set(node.name.replaceAll('.',''),node);});
    const palm=(side:string)=>at(bones.get((native?'J01-hand-contact-':'handslot')+side)!);
    const joints=[...bones].filter(([name])=>native?/^(Pelvis|spine_|head|thigh_|calf_|foot_)/.test(name):
      /^(hips|spine|chest|head|upperleg|lowerleg|foot)/.test(name));
    const hands=new Set<string>();
    let maxGap=0,clearance=Infinity;
    assert.equal(sites.length,22);
    for(const {tree,option} of sites){
      assert.ok(option,tree.id);
      const s=createState(trees);
      s.workshop.upgrades[CREEK_BRIDGE.id]={level:1,completedPaths:[],investments:[],updatedAt:0};
      Object.assign(s.player,option.stand);
      assert.equal(startChop(s,tree,blockers).ok,true,tree.id);
      const job=s.forestry.active!,dir=s.forestry.slots[tree.id].fallDirection,targets=workTargets(tree,dir);
      const along=new THREE.Vector3(dir.x,0,dir.z),stroke=new THREE.Vector3(dir.z,0,-dir.x);
      actor.resetLocomotion();
      function sample(time:number){
        s.time=time+job.startedAt;
        advanceForestry(s,byId);scene.update(s);actor.update(s);actor.present(s.time,false,false);
        return actor.stats();
      }
      for(const stage of ['notch','saw','limb','buck'] as const){
        const {start,seconds,count}=timing[stage],period=seconds/count;
        const target=targets[stage],centre=new THREE.Vector3(target.x,target.y,target.z);
        if(stage==='notch'||stage==='limb'){
          sample(start); // Allow the gait-to-work blend before the first impact.
          const stats=sample(start+period*CHARACTER.strikePhase);
          assert.ok(axe.visible&&!saw.visible&&stats.stopFound,tree.id+' '+stage);
          assert.ok(Math.abs(stats.contactClearance!)<.001);
          const contact=actor.getImpact()!.point.clone().sub(centre);
          if(stage==='notch'){
            assert.ok(contact.dot(along)>target.radius*.3&&Math.abs(contact.y)<.06,tree.id+' notch face');
            assert.ok(Math.hypot(contact.x,contact.z)<target.radius+.01);
          }else assert.ok(Math.hypot(contact.x,contact.z)<.14,tree.id+' limbing');
          if(native)assert.ok((stats.localPlayer?.gripGap??1)<.02,tree.id+' '+stage);
          continue;
        }
        let first=0;
        for(const cycle of [0,.5,1,count-.5,count-.001]){
          const stats=sample(start+period*cycle),work=stats.forestryWork;
          const label=tree.id+' '+stage+' '+cycle;
          assert.ok(work&&saw.visible&&!axe.visible&&stats.mode==='saw',label);
          assert.equal(work.stage,stage);hands.add(work.working);
          const p=at(handle),gap=p.distanceTo(palm(work.working));
          maxGap=Math.max(maxGap,gap);
          assert.ok(gap<.02&&work.freeHandGap!<.02,label+' grip '+gap);
          const support=palm(work.working==='l'?'r':'l');
          assert.ok(gapToBlade(saw.worldToLocal(support))>.16,label+' free palm');
          for(const [name,bone] of joints){
            const gap=gapToBlade(saw.worldToLocal(at(bone)));
            assert.ok(gap>.12,label+' '+name+' to blade '+gap);
            clearance=Math.min(clearance,gap);
          }
          // The handle travels, the cut plane stays put. The actual frame
          // has to span the full diameter at both ends of every stroke.
          const impact=actor.getImpact()!.point;
          const local=saw.worldToLocal(impact.clone());
          assert.ok(Math.abs(local.x)+target.radius<.7&&Math.hypot(local.y,local.z)<1e-5,label);
          const cut=impact.clone().sub(centre);
          assert.ok(Math.abs(cut.dot(stroke))<1e-6,label);
          if(stage==='saw')assert.ok(Math.abs(cut.y)<1e-6&&Math.abs(cut.dot(along))<=target.radius,label);
          else assert.ok(Math.abs(cut.dot(along))<1e-6&&cut.y<=0&&cut.y>=-2*target.radius,label);
          if(cycle===0)first=p.dot(stroke);
          if(cycle===.5)assert.ok(Math.abs(first-p.dot(stroke))>.3,label+' push');
          if(cycle===1)assert.ok(Math.abs(first-p.dot(stroke))<1e-6,label+' pull');
        }
        sample(start+seconds+.05);
        assert.ok(!saw.visible&&!axe.visible);
      }
      // The poles still move while the worker tightens the loop.
      const line=actor.player.getObjectByName('forestry-gathering-line')!;
      for(const phase of [.78,.87]){
        sample(timing.gather.start+timing.gather.seconds*phase);
        assert.ok(line.visible,tree.id);
        const strand=line.children[0],loop=line.children[1];
        let grip=palm('r');
        if(!native)actor.player.traverseVisible(o=>{if(o.name==='handslotr')grip=at(o);});
        assert.ok(grip.distanceTo(strand.localToWorld(new THREE.Vector3(0,.5,0)))<.001);
        const pole=forest.group.getObjectByName('sorting-branch')!.getObjectByName('ground-trimmed-pole')!;
        assert.ok(at(loop).distanceTo(at(pole))<.001);
      }
      sample(timing.return.start+.01);
      assert.ok(!line.visible);
    }
    assert.equal(hands.size,2);
    if(native){
      // Match the mobile jump from walking up to the second offered lane
      // straight to an axe impact, with the presentation clock held still.
      const tree=byId.get('camp-regeneration:camp-edge:8')!,s=createState(trees);
      s.selected=tree.id;
      const proposal=createFellingPlanner(s,trees,()=>blockers).cycle();
      assert.ok(proposal&&proposal.index===1);
      Object.assign(s.player,proposal.stand);
      actor.resetLocomotion();actor.update(s,false,0);actor.present(0,false,false);
      assert.equal(startChop(s,tree,blockers).ok,true);
      s.time=timing.notch.start+.7;scene.update(s);actor.update(s,false,0);actor.present(0,false,false);
      assert.ok(axe.visible&&actor.stats().stopFound);
      for(const side of ['l','r']){
        const hand=axe.worldToLocal(palm(side));
        assert.ok(Math.hypot(hand.x,hand.z)<.02&&hand.y>=-.02&&hand.y<=.56,side+' lost the axe after a skipped frame');
      }
      s.time=timing.saw.start+2.11;scene.update(s);actor.update(s,false,0);actor.present(0,false,false);
      assert.ok(saw.visible&&at(handle).distanceTo(palm(actor.stats().forestryWork!.working))<.02);
    }
    t.diagnostic('Maximum palm gap '+maxGap+', minimum non-arm joint clearance '+clearance);
    actor.dispose();scene.dispose();resources.dispose();
  });
}
