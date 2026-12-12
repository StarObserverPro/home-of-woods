import test from 'node:test';
import assert from 'node:assert/strict';
import {TRAIL_RESTS} from '../src/content/trail-rest.ts';
import {bakeTrailNavigation,createExpeditionLayout,findExpeditionPath,prepareExpeditionLayout} from '../src/world/forest-expedition.ts';
import {unpackNavigation} from '../src/world/expedition-nav-bake.ts';
import {createExpeditionTerrainPrep} from '../src/scene/forest-expedition-scene.ts';

for(const {mapId} of TRAIL_RESTS)test(mapId+' trail edges reproduce the direct map, routes and resource anchors',()=>{
  const buffer=bakeTrailNavigation(mapId);
  const prep=prepareExpeditionLayout(mapId,()=>buffer);
  let steps=0;
  while(!prep.step())steps++;
  const layout=prep.activate();
  assert.ok(prep.navigationBaked);
  const actual=createExpeditionLayout(mapId);
  assert.deepEqual(layout,actual);
  for(const target of [...actual.landmarks.map(l=>l.approach),...actual.resourceSites,actual.supply]){
    assert.deepEqual(findExpeditionPath(layout,layout.spawn,target),findExpeditionPath(actual,actual.spawn,target));
  }
  const cells=unpackNavigation(layout,buffer)!;
  assert.ok(cells.edges.some(v=>v>0));
  const changed={...layout,trees:layout.trees.map((t,i)=>i===0?{...t,x:t.x+.25}:t)};
  assert.equal(unpackNavigation(changed,buffer),undefined);
  const other={...layout,id:mapId==='upper'?'lower' as const:'upper' as const};
  assert.equal(unpackNavigation(other,buffer),undefined);
  assert.equal(unpackNavigation(layout,buffer.slice(0,-1)),undefined);
  prep.dispose();
  const broken=buffer.slice(0);
  new Uint8Array(broken)[50]^=1;
  const fallback=prepareExpeditionLayout(mapId,()=>broken);
  let cold=0;
  while(!fallback.step())cold++;
  assert.equal(fallback.navigationBaked,false);
  assert.ok(steps<cold);
  assert.deepEqual(fallback.activate(),actual);
  fallback.dispose();
});

test('abandoning a trail cancels the pending edge table, while a completed table transfers once',()=>{
  const buffer=bakeTrailNavigation('upper');
  let cancels=0,takes=0;
  const load=()=>({settled:undefined,cancel(){cancels++;},take(){takes++;return buffer;}});
  let stopped=0;
  const loadLight=()=>({settled:undefined,cancel(){stopped++;},take(){return undefined;}});
  const abandoned=createExpeditionTerrainPrep('upper',load,loadLight);
  abandoned.step();
  abandoned.dispose();
  assert.equal(cancels,1);assert.equal(stopped,1);
  assert.equal(takes,0);
  const ready=createExpeditionTerrainPrep('upper',load);
  while(!ready.step()){}
  assert.ok(ready.navigationBaked);
  assert.equal(takes,1);
  ready.dispose();
  const check=prepareExpeditionLayout('upper');
  assert.equal(check.layout,undefined);
  check.dispose();
});
