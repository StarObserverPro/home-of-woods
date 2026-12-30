import test from 'node:test';
import assert from 'node:assert/strict';
import {RARITIES} from '../src/content/rarities.ts';
import {BRANCH_HARVEST_SPEC} from '../src/content/wood-uses.ts';
import {LOG_MILLING} from '../src/content/wood-milling.ts';
import {EXPEDITION_RESOURCES} from '../src/content/expedition-resources.ts';
import {createState} from '../src/domain/state.ts';
import {createSaveContext} from '../src/domain/save-context.ts';
import {inventoryTransaction,woodBatch} from '../src/domain/inventory.ts';
import {warehouseSnapshot} from '../src/domain/warehouse-view.ts';
import {carryingSnapshot} from '../src/domain/carrying.ts';
import {itemOracleSnapshot} from '../src/domain/item-oracle.ts';
import {mealVesselsSnapshot} from '../src/domain/meal-vessels.ts';
import {ART_ICONS,blueprintSubjectIcon,itemIcon,ownedIcon} from '../src/ui/art-icons.ts';

test('owned benches and bowls show their grade while plans and borrowed bowls stay generic',()=>{
  for(const {id} of RARITIES){
    for(const [definition,family] of [['furniture.guest-bench','bench'],['vessel.wooden-bowl','bowl']] as const){
      const icon=ownedIcon(definition,id);
      assert.equal(icon,`${family}-${id}`);
      assert.ok(icon&&Object.hasOwn(ART_ICONS,icon));
    }
  }
  assert.equal(ownedIcon('vessel.wooden-bowl','future'),'bowl-common');
  assert.equal(itemIcon('vessel.wooden-bowl'),'wooden-bowl');
  assert.equal(blueprintSubjectIcon('blueprint.bench-guided'),'guest-bench');
  assert.equal(blueprintSubjectIcon('blueprint.wooden-bowl'),'wooden-bowl');
});

test('tent ropes have a distinct subject in both the blueprint and the upgrade menu',()=>{
  assert.equal(blueprintSubjectIcon('blueprint.tent-ropes'),'rope-coil');
  assert.equal(blueprintSubjectIcon('tent:ropes'),'rope-coil');
  assert.equal(blueprintSubjectIcon('tent'),'tent');
});

test('the meal and offering selectors use the same bowl grade, independent of its prayer reward',()=>{
  const state=createState();
  state.inventory.instances=[{instanceId:'bowl-1',definitionId:'vessel.wooden-bowl',blueprintId:'blueprint.wooden-bowl',
    location:{kind:'inventory'},createdAt:0,rarityId:'rare',traits:[]}];
  const [bowl]=mealVesselsSnapshot(state).bowls;
  const [target]=itemOracleSnapshot(state).targets;
  assert.equal(bowl.rarityId,'rare');
  assert.equal(target.instanceId,bowl.instanceId);
  assert.equal(ownedIcon(target.definitionId,target.rarityId),'bowl-rare');
});

test('known branch dimensions distinguish batches in storage, in hand and on the ground',()=>{
  const state=createState();
  const branch={itemId:'branch',qualityId:'ordinary',delta:1};
  state.inventory=inventoryTransaction(state.inventory,[
    {...branch,wood:woodBatch(BRANCH_HARVEST_SPEC)},
    {...branch,wood:woodBatch(LOG_MILLING.straightStock),transport:{kind:'carried'}},
    {...branch,wood:woodBatch(EXPEDITION_RESOURCES.branch.woodSpec!),transport:{kind:'ground',x:state.player.x,z:state.player.z}},
  ]);
  const stored=warehouseSnapshot(state,createSaveContext().registry).items.find(item=>item.itemId==='branch')!;
  const {items:[held],ground:[dropped]}=carryingSnapshot(state);
  assert.equal(itemIcon(stored.itemId,stored.wood),'branch-forked');
  assert.equal(itemIcon(held.itemId,held.wood),'branch-straight');
  assert.equal(itemIcon(dropped.itemId,dropped.wood),'branch-thick');
  assert.equal(itemIcon('branch',EXPEDITION_RESOURCES['curved-branch'].woodSpec),'branch-forked');
  assert.equal(itemIcon('branch',null),'branch');
  assert.equal(itemIcon('wood',EXPEDITION_RESOURCES['long-timber'].woodSpec),'wood-log');
});
