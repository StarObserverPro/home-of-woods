// Replay the real per-frame CPU budget with an already available module.
// No WebGL, layout publication, simulation advancement or display refresh.
// The interval count and CPU distribution are diagnostics, not a timing gate.
import {bakeTrailLight} from '../trail-light-bake.ts';
import assert from 'node:assert/strict';
import {createTrailRestSession} from '../../src/app/trail-rest-session.ts';
import {TRAIL_RESTS} from '../../src/content/trail-rest.ts';
import {WOODCRAFT} from '../../src/content/woodcraft.ts';
import {createStarterState} from '../../src/domain/state.ts';
import {furnitureColliders,workstationColliders} from '../../src/domain/furniture-placement.ts';
import {seatingColliders} from '../../src/domain/housing.ts';
import {trailRestColliders} from '../../src/domain/trail-rest.ts';
import {createExpeditionTerrainPrep} from '../../src/scene/forest-expedition-scene.ts';
import {makeTrees,makeColliders} from '../../src/world/layout.ts';
import {bakeTrailNavigation,prepareExpeditionLayout} from '../../src/world/forest-expedition.ts';

const trees=makeTrees();
const report=[];
const round=n=>Math.round(n*1000)/1000;
for(const site of TRAIL_RESTS){
  const bytes=bakeTrailNavigation(site.mapId),light=bakeTrailLight(site.mapId);
  for(const baked of [false,true]){
    let candidate;
    const state=createStarterState(trees);
    Object.assign(state.player,site.stand);
    const colliders=[...makeColliders(trees),...workstationColliders(),...furnitureColliders(state),
      ...seatingColliders(),...trailRestColliders(),
      {id:WOODCRAFT.id,x:WOODCRAFT.x,z:WOODCRAFT.z,halfX:WOODCRAFT.halfX+.2,halfZ:WOODCRAFT.halfZ+.2}];
    const view={setTrailRest(){},resetTrailRest(){},trailRestReady:()=>false,trailRestBusy:()=>true};
    const session=createTrailRestSession(state,()=>colliders,view,async()=>id=>
      candidate=createExpeditionTerrainPrep(id,()=>({cancel(){},take(){return baked?bytes:undefined;}}),
        ()=>({cancel(){},take(){return baked?light:undefined;}})));
    assert.equal(session.request(site.id),'');
    // The saved fixture is already at the destination.
    state.route=[];
    session.advance(1/60);
    await Promise.resolve();
    assert.equal(session.phase(),'resting');
    const slices=[];
    let previous=0;
    do {
      const start=performance.now();
      session.advance(1/60);
      slices.push(performance.now()-start);
      const {preparedSteps}=session.snapshot();
      assert.ok(preparedSteps-previous<=12);
      previous=preparedSteps;
      assert.ok(slices.length<2500);
    }while(!session.snapshot().forestReady);
    assert.ok(session.snapshot().campReady);
    assert.equal(candidate.navigationBaked,baked);
    assert.equal(candidate.lightBaked,baked);
    const routeMs=round(slices.shift());
    slices.sort((a,b)=>a-b);
    report.push({map:site.mapId,baked,routeMs,terrainSteps:previous,terrainSlices:slices.length,
      medianMs:round(slices[Math.floor(slices.length/2)]),p95Ms:round(slices[Math.ceil(.95*slices.length)-1]),
      longestMs:round(slices.at(-1)),over2ms:slices.filter(ms=>ms>2).length});
    session.reset();
    const check=prepareExpeditionLayout(site.mapId);
    assert.equal(check.layout,undefined,'an abandoned choice must not have entered the map cache');
    check.dispose();
  }
}
console.log(JSON.stringify(report,null,2));
