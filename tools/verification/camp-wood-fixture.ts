/** Actual camp runtime with constructed in-memory states and no persisted save store. */
import {createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {App} from '../../src/ui/App.tsx';
import {createStarterState} from '../../src/domain/state.ts';
import {inventoryTransaction} from '../../src/domain/inventory.ts';
import {transferWood} from '../../src/domain/woodcraft.ts';
import {findUpgradeProfile} from '../../src/content/upgrades.ts';
import {MERCHANT_VISIT} from '../../src/content/merchant.ts';
import {CREEK_BRIDGE} from '../../src/content/regions.ts';
import {CAMP_PROPS} from '../../src/content/scene-props.ts';
import {WORKBENCH_BRACING} from '../../src/content/workshop-series.ts';
import {SEAT_DEFINITION} from '../../src/content/workshop.ts';
import {HOUSING} from '../../src/content/housing.ts';
import {BROOM,BROOM_BLUEPRINTS} from '../../src/content/broom.ts';
import {heightAt} from '../../src/world/surface.ts';
import type {SaveRecords,WorldSaveStore} from '../../src/app/world-save-store.ts';
import type {OwnedItem} from '../../src/domain/owned-items.ts';
import '../../src/ui/style.css';
import '../../src/ui/hud-layout.css';
import '../../src/ui/menu-art.css';
import '../../src/ui/rustic-ui.css';

const state=createStarterState();
state.time=MERCHANT_VISIT.arrivalSeconds+1;
state.clock.speed=0;
state.weather={...state.weather,kind:'sunny',auto:false};
state.inventory=inventoryTransaction(state.inventory,[
  {itemId:'wood',qualityId:'ordinary',delta:10},
  {itemId:'branch',qualityId:'ordinary',delta:5},
  {itemId:'scrap-fuel',qualityId:'ordinary',delta:4},
]);
if(new URLSearchParams(location.search).get('stage')==='built'){
  const upgrades=['cabin','cabin:roof','cabin:windows','cabin:entry','tent:ropes','tent:poles','tent:chimes',
    'camp-fire:stones','camp-fire:support',CAMP_PROPS.dryer.id,CREEK_BRIDGE.id,WORKBENCH_BRACING.id];
  for(const id of upgrades){
    const path=findUpgradeProfile(id)!.paths[0];
    state.workshop.upgrades[id]={level:path.toLevel,completedPaths:[path.id],updatedAt:0,
      investments:path.materials.map(m=>({itemId:m.typeId==='wood.log'?'wood':'branch',qualityId:'ordinary',quantity:m.quantity}))};
  }
  const owned=(instanceId:string,definitionId:string,blueprintId:string,location:OwnedItem['location']):OwnedItem=>
    ({instanceId,definitionId,blueprintId,location,createdAt:0,rarityId:'common',traits:[]});
  const placed=(x:number,z:number)=>({kind:'world' as const,x,z,rotation:.25});
  state.inventory.instances?.push(
    owned('audit:guest-bench',HOUSING.guestBench.definitionId,'blueprint.guest-bench',placed(-37,11)),
    owned('audit:prep-table','furniture.prep-side-table','blueprint.prep-side-table',placed(-39,11)),
    owned('audit:stump-seat',SEAT_DEFINITION,'blueprint.stump-cozy',placed(-37,13)),
    owned('audit:branch-broom',BROOM.definitionId,BROOM_BLUEPRINTS[0].id,placed(-39,13)),
    owned('audit:doorbell',HOUSING.doorbell.definitionId,'blueprint.pinecone-doorbell',
      {kind:'mounted',hostId:HOUSING.doorbell.hostId,slotId:HOUSING.doorbell.slotId}),
  );
  transferWood(state,'one');
  const [log]=state.woodcraft.pieces;
  if(log)Object.assign(log,{phase:'loose',sleeping:true,position:{x:log.position.x,y:heightAt(log.position.x,log.position.z)+.27,z:log.position.z}});
}

let records:SaveRecords={primary:null,backup:null};
const store:WorldSaveStore={
  async read(){return {...records};},
  async compareAndSwap(expected,next){
    if(expected.primary!==records.primary||expected.backup!==records.backup)return false;
    records={...next};return true;
  },
};
const root=createRoot(document.getElementById('root')!);
root.render(createElement<{review:{state:typeof state;store:WorldSaveStore}}>(App,{review:{state,store}}));
import.meta.hot?.dispose(()=>root.unmount());
