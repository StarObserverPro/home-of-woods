import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {selectEastBankChecks,changedFiles,makePlan} from '../tools/verification/east-bank-plan.mjs';

test('known presentation-only edits retain a real crossing smoke and do not request hauling or touch replay',()=>{
  const plan=selectEastBankChecks(['src/scene/environment-audio-synth.ts','tests/environment-audio.test.ts','docs/WORLD_EXPANSION.md']);
  assert.equal(plan.mode,'smoke');assert.deepEqual(plan.flows,['smoke']);
});

test('a mixed change cannot hide business, source ownership, formal assets or new integrations behind a presentation file',()=>{
  for(const file of ['src/domain/carrying.ts','src/world/traversal.ts','src/app/runtime.ts','src/ui/App.tsx','src/content/regions.ts',
    'src/scene/create-scene.ts','src/scene/streamed-forest.ts','src/scene/characters.ts','src/scene/new-east-owner.ts',
    'public/assets/characters/j01.glb','.nvmrc','package-lock.json','index.html',
    'tests/local-character-fixture.ts','tests/glb-fixtures.ts','tests/seated-geometry.ts',
    'tools/verification/actor-reference.mjs','tools/verification/east-bank.mjs']){
    const plan=selectEastBankChecks(['src/scene/rock-geometry.ts',file]);
    assert.equal(plan.mode,'full',file);assert.deepEqual(plan.flows,['travel','haul','mobile'],file);
  }
});

test('manual verification, missing comparison and unexpected inputs fail toward complete coverage',()=>{
  assert.equal(selectEastBankChecks(['src/scene/creek.ts'],{manual:true}).mode,'full');
  assert.equal(selectEastBankChecks(['src/scene/creek.ts'],{diffAvailable:false}).mode,'full');
  for(const input of [[],null,[''],['README.md']])assert.equal(selectEastBankChecks(input).mode,'full');
});

test('a rename out of a gameplay path cannot evade full selection, and an unavailable base is explicit',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'how-east-plan-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git('init','--quiet');git('config','user.name','Local verification');git('config','user.email','verification@example.invalid');
  fs.mkdirSync(path.join(dir,'src/domain'),{recursive:true});fs.mkdirSync(path.join(dir,'src/scene'),{recursive:true});
  fs.writeFileSync(path.join(dir,'src/domain/carrying.ts'),'export const ownership = true;\n');
  git('add','.');git('commit','--quiet','-m','base');const base=git('rev-parse','HEAD');
  git('mv','src/domain/carrying.ts','src/scene/rock-geometry.ts');git('commit','--quiet','-m','move');const head=git('rev-parse','HEAD');
  assert.deepEqual(changedFiles(base,head,dir),['src/domain/carrying.ts','src/scene/rock-geometry.ts']);
  assert.equal(makePlan({base,head,cwd:dir}).mode,'full');
  const unavailable=makePlan({base:'missing-base',head,cwd:dir});
  assert.equal(unavailable.mode,'full');assert.ok(unavailable.diffError);assert.equal(unavailable.base,'missing-base');
});
