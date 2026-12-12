// Sample the fitted character with exactly the same timeline at two
// stops. Optional argument is another trusted checkout for comparison.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=process.argv[2]??resolve(import.meta.dirname,'../..');
const source=file=>import(pathToFileURL(resolve(root,file)).href);
const {localCharacterModels}=await source('tests/local-character-fixture.ts');
const {posedMeshes}=await source('tests/seated-geometry.ts');
const {createCharacters}=await source('src/scene/characters.ts');
const {createLifePresentation}=await source('src/scene/life-presentation.ts');
const {createTrailRestPresentation}=await source('src/scene/trail-rest-presentation.ts');
const {TRAIL_RESTS,TRAIL_REST_LOG:log}=await source('src/content/trail-rest.ts');
const {createStarterState}=await source('src/domain/state.ts');
const {resources,models}=await localCharacterModels(),state=createStarterState([]);
const actor=createCharacters(resources,models,[],new Map(),()=>undefined);
const life=createLifePresentation(resources,actor.player);
const rest=createTrailRestPresentation(resources,actor,life);
const worker=actor.player.getObjectByName('J01 林工');
const dt=1/30;
let time=0;
function frame(){
  time+=dt;life.restorePose();actor.update(state,false,time);
  life.update(state,dt,false,false,actor.seatAmount());
  rest.update(dt,false);actor.present(time,false,rest.busy());
  actor.player.updateMatrixWorld(true);rest.group.updateMatrixWorld(true);
}
try{
  for(const site of TRAIL_RESTS){
    state.player={...site.stand,facing:site.yaw+Math.PI,moving:false};
    const seat=rest.group.getObjectByName('trail-rest.'+site.id),mug=seat.getObjectByName('trail-rest-mug');
    frame();rest.set(site.id);
    let cupFrames=0,seatFrames=0,peak=0;
    for(let i=1;i<=170;i++){
      if(i===141)rest.set(null);
      frame();
      const skin=posedMeshes(worker,seat.matrixWorld.clone().invert());
      const hands=skin.flatMap(m=>m.vertices).filter(v=>/^(hand|thumb|middle|index)_/.test(v.bone));
      assert.ok(hands.length);
      const toMug=mug.matrixWorld.clone().invert().multiply(seat.matrixWorld);
      let inside=0,wood=false;
      for(const {point:p} of hands){
        if(Math.abs(p.x)<log.halfLength&&Math.abs(p.z+log.behindSeat)<log.halfDepth&&p.y<-.005&&p.y>-.145)wood=true;
        p.applyMatrix4(toMug);
        if(Math.abs(p.y)<.093&&Math.hypot(p.x,p.z)<.079)inside++;
      }
      if(inside)cupFrames++;
      if(wood)seatFrames++;
      peak=Math.max(peak,inside);
    }
    assert.ok(!rest.busy());
    console.log({id:site.id,frames:170,cupFrames,seatFrames,peak});
    rest.reset();
  }
}finally{rest.dispose();life.dispose();actor.dispose();resources.dispose();}
