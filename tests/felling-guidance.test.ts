import test from 'node:test';
import assert from 'node:assert/strict';
import {startPlayerChop} from '../src/app/player-actions.ts';
import {FORESTRY,FORESTRY_TIMING as timing,forestryDuration} from '../src/content/forestry.ts';
import {MOVEMENT} from '../src/content/world.ts';
import {activeFallIsClear,availableFalls} from '../src/domain/felling-plan.ts';
import {advanceForestry,cancelChop,confirmFelling,forestryPrompt,forestrySnapshot,volumePoints,type FellingPrompt} from '../src/domain/forestry.ts';
import {synchronizeGatheringHosts} from '../src/domain/gathering.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {validateSavedForestry} from '../src/domain/save-forestry.ts';
import {createState,type GameState} from '../src/domain/state.ts';
import {prepareWorldSave,serializeWorldSave} from '../src/domain/world-save.ts';
import {makeTrees,makeColliders} from '../src/world/layout.ts';

const trees=makeTrees(),blockers=makeColliders(trees),ctx=createSaveContext(trees);
const tree=ctx.trees.get('camp-regeneration:camp-edge:8')!;
const lane=availableFalls(createState(trees),tree,blockers,trees)[0];

function ready(){
  const s=createState(trees);s.selected=tree.id;Object.assign(s.player,lane.stand);
  return s;
}
function begin(){
  const s=ready();
  assert.ok(startPlayerChop(s,tree,blockers,true).ok);
  return s;
}
function waitAt(s:GameState,stage:FellingPrompt){
  const a=s.forestry.active!;
  // Either jump would have finished the whole job without a pending cue.
  for(const delta of [forestryDuration*2,forestryDuration*8]){
    s.time+=delta;
    advanceForestry(s,ctx.trees,()=>assert.fail('no site commit while a prompt is due'));
    const snapshot=forestrySnapshot(s,ctx.trees).active!;
    assert.equal(forestryPrompt(s),stage);assert.equal(snapshot.prompt,stage);
    assert.equal(snapshot.stage,stage);assert.equal(snapshot.phase,'chopping');
    assert.ok(Math.abs(snapshot.progress-timing[stage].start/forestryDuration)<1e-8);
    assert.equal(snapshot.hits,stage==='notch'?0:FORESTRY.hits);
    assert.equal(s.forestry.ledger.reserved,a.cost);assert.equal(s.forestry.ledger.used,0);
    assert.equal(a.committedAt,null);assert.equal(s.forestry.slots[tree.id].status,'chopping');
    assert.deepEqual(s.forestry.completedActions,[]);
  }
}
async function reload(s:GameState){
  synchronizeGatheringHosts(s,ctx.registry);
  const saved=await serializeWorldSave(s,ctx,{sequence:1,savedAt:s.time});
  const result=await prepareWorldSave(saved,ctx);
  assert.equal(result.decision,'restored',result.diagnostics.join(', '));
  assert.deepEqual(result.value.forestry,s.forestry);
  return result.value;
}
function confirmOnce(s:GameState,stage:FellingPrompt){
  const before=structuredClone(s.forestry.active);
  assert.equal(confirmFelling(s,stage==='notch'?'saw':'notch'),false);
  assert.deepEqual(s.forestry.active,before);
  assert.ok(confirmFelling(s,stage));
  const confirmed=structuredClone(s.forestry.active);
  assert.equal(forestryPrompt(s),null);
  assert.equal(confirmFelling(s,stage),false);
  assert.deepEqual(s.forestry.active,confirmed);
}

test('long frame jumps stop at both cuts and saved prompts resume once in order',async()=>{
  let s=begin();
  const action=s.forestry.active!.id;
  assert.equal(forestrySnapshot(s,ctx.trees).active?.stage,'survey');
  assert.equal(confirmFelling(s,'notch'),false);assert.equal(confirmFelling(s,'saw'),false);
  for(const stage of ['notch','saw'] as const){
    waitAt(s,stage);
    s=await reload(s);
    assert.equal(forestryPrompt(s),stage);
    assert.ok(activeFallIsClear(s,tree,blockers,trees));
    confirmOnce(s,stage);
    advanceForestry(s,ctx.trees);
    assert.equal(s.forestry.active?.phase,'chopping');
    assert.equal(s.inventory.stacks.length,0);
  }
  s=await reload(s);
  assert.equal(forestryPrompt(s),null);
  s.time=s.forestry.active!.startedAt+timing.fall.start;
  advanceForestry(s,ctx.trees,t=>activeFallIsClear(s,t,blockers,trees));
  assert.equal(s.forestry.active?.phase,'falling');
  assert.deepEqual(s.forestry.completedActions,[action]);
  assert.equal(s.forestry.ledger.used,volumePoints(tree));assert.equal(s.forestry.ledger.reserved,0);
  assert.equal(s.inventory.stacks.length,3);
  const awarded=structuredClone(s.inventory);
  s.time+=FORESTRY.fallSeconds+.1;
  advanceForestry(s,ctx.trees);advanceForestry(s,ctx.trees);
  assert.equal(s.forestry.active,null);assert.deepEqual(s.inventory,awarded);
  assert.deepEqual(s.forestry.completedActions,[action]);
});

test('a fixed-step arrival from world time zero leaves a saveable start before and after input',async()=>{
  const s=begin();
  while(s.time<timing.notch.start&&!forestryPrompt(s))s.time+=MOVEMENT.fixedStep;
  advanceForestry(s,ctx.trees);
  assert.equal(forestryPrompt(s),'notch');
  const resumed=await reload(s);
  confirmOnce(resumed,'notch');
  assert.equal((await reload(resumed)).forestry.active?.guidance,'saw');
});

test('either cue can be cancelled, and obstruction at the last instant releases the same reservation',()=>{
  for(const stop of ['notch','saw','blocked']){
    const s=begin(),before=structuredClone(s.inventory);
    waitAt(s,'notch');
    if(stop!=='notch'){confirmOnce(s,'notch');waitAt(s,'saw');}
    if(stop==='blocked'){
      confirmOnce(s,'saw');
      const atFall=s.forestry.active!.startedAt+timing.fall.start;
      s.time=atFall-.01;advanceForestry(s,ctx.trees,()=>assert.fail('site check is premature'));
      assert.ok(activeFallIsClear(s,tree,blockers,trees));
      const blocked=[...blockers,{id:'moved-furniture',...lane.retreat,radius:.65}];
      let checks=0;s.time=atFall;
      advanceForestry(s,ctx.trees,t=>{checks++;return activeFallIsClear(s,t,blocked,trees);});
      assert.equal(checks,1);
    }else assert.ok(cancelChop(s).ok);
    s.time+=forestryDuration;advanceForestry(s,ctx.trees);
    assert.equal(s.forestry.active,null);assert.equal(forestryPrompt(s),null);
    assert.equal(s.forestry.slots[tree.id].status,'standing');assert.equal(s.forestry.slots[tree.id].actionId,null);
    assert.equal(s.forestry.ledger.used,0);assert.equal(s.forestry.ledger.reserved,0);
    assert.deepEqual(s.forestry.completedActions,[]);assert.deepEqual(s.inventory,before);
  }
});

test('guided starts require a checked flank and save validation rejects impossible cue order',()=>{
  const unplanned=ready(),before=structuredClone(unplanned.forestry);
  assert.equal(startPlayerChop(unplanned,tree,undefined,true).ok,false);
  assert.deepEqual(unplanned.forestry,before);
  const s=begin();
  for(const [time,guidance] of [[0,'saw'],[timing.notch.start,'done'],[timing.saw.start,'notch'],[timing.saw.start,'unknown']] as const){
    const invalid={...s.forestry,active:{...s.forestry.active,guidance}};
    assert.throws(()=>validateSavedForestry(invalid,ctx,time),/forestry\.active\.guidance/);
  }
});
