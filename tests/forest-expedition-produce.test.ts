import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createExpeditionLayout, expeditionCanStand, expeditionHeightAt, expeditionSegmentWalkable} from '../src/world/forest-expedition.ts';
import {createExpeditionVegetation} from '../src/scene/expedition-vegetation.ts';
import {forageLevel} from '../src/scene/forage-detail.ts';
import {birchSapSourceVisual,expeditionGatherVisual,populateExpeditionProduce} from '../src/scene/expedition-produce.ts';
import {EXPEDITION_RESOURCES,expeditionResourceItem} from '../src/content/expedition-resources.ts';
import {Resources} from '../src/scene/resources.ts';
import {createForestExpedition, restoreForestExpedition} from '../src/domain/forest-expedition.ts';

const maps = {
  upper: createExpeditionLayout('upper'),
  mixed: createExpeditionLayout('mixed'),
  lower: createExpeditionLayout('lower'),
};

test('real forest produce geometry is present on each host and cheap to draw', () => {
  const extents = new Map();
  for (const layout of Object.values(maps)) {
    const resources = new Resources(), vegetation = createExpeditionVegetation(resources);
    for (const site of layout.resourceSites) {
      const base = new THREE.Group(), harvest = new THREE.Group();
      base.position.set(site.x+1.6,expeditionHeightAt(layout.id,site.x+1.6,site.z-.7),site.z-.7);
      base.add(harvest);
      const host = layout.trees.find(tree => tree.id===site.hostTreeId);
      assert.equal(populateExpeditionProduce(site,layout.id,base,harvest,host,vegetation,resources),true,site.id);
      const meshes:THREE.Mesh[]=[];
      harvest.traverse(object=>{if(object instanceof THREE.Mesh)meshes.push(object);});
      if(site.role==='sap'){
        const fixture=birchSapSourceVisual(harvest);
        assert.ok(fixture?.hook&&fixture.mouth&&fixture.stand,site.id);
        assert.ok(meshes.length<=10,site.id);
        continue;
      }
      const count=EXPEDITION_RESOURCES[site.role].capacity;
      assert.equal(meshes.length,count,site.id);
      const vertices=meshes.reduce((count,mesh)=>count+mesh.geometry.getAttribute('position').count,0);
      assert.ok(vertices<5000,site.id);
      base.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(harvest);
      const center = bounds.getCenter(new THREE.Vector3());
      assert.ok(bounds.min.y >= expeditionHeightAt(layout.id,center.x,center.z)-.22,site.id);
      if (site.role === 'tree-fruit') assert.ok(host && bounds.min.y > site.y + .85 && bounds.max.y < site.y+1.55,site.id);
      if (site.substrate === 'standing-trunk') assert.ok(host && bounds.min.y > host.y+.5,site.id);
      if (site.substrate) extents.set(site.role, bounds.getSize(new THREE.Vector3()));
      if(site.role==='tree-fruit')continue;
      const visual=expeditionGatherVisual(harvest);
      assert.ok(visual,site.id);
      assert.equal(visual.itemId,expeditionResourceItem(site.role,layout.id));
      assert.ok(expeditionCanStand(layout,visual.stand.x,visual.stand.z),site.id);
      assert.ok(expeditionSegmentWalkable(layout,visual.stand,site,.24),site.id);
      for(let remaining=count;remaining>0;remaining--){
        const point=visual.target(remaining,new THREE.Vector3()), orientation=visual.orientation(remaining,new THREE.Quaternion());
        assert.ok(point?.toArray().every(Number.isFinite)&&orientation?.toArray().every(Number.isFinite),site.id);
        assert.ok(Math.hypot(point.x-visual.stand.x,point.z-visual.stand.z)<.65,site.id);
        visual.update(remaining,true);
        assert.equal(harvest.children.filter(child=>child.visible).length,remaining-1,site.id);
        assert.deepEqual(visual.target(remaining,new THREE.Vector3()),point);
        assert.deepEqual(visual.orientation(remaining,new THREE.Quaternion()),orientation);
      }
      visual.update(count);
      assert.equal(harvest.children.filter(child=>child.visible).length,count,site.id);
      assert.equal(visual.target(0,new THREE.Vector3()),null,site.id);
    }
    vegetation.dispose(); resources.dispose();
    assert.equal(resources.stats().extras,0);
  }
  assert.ok(extents.get('wood-ear').y > extents.get('wood-fungus').y);
  assert.equal(extents.size,3);
});

test('adding a source to a v1 session preserves inventory and restores exhausted existing sources', () => {
  const context = {maps};
  const state = createForestExpedition(context,{time:10});
  const oldId = 'expedition.upper.nurse-log', newId = 'expedition.lower.bank-wood-ear';
  state.sources[oldId] = {remaining:0, version:3, nextReadyAt:220};
  const legacy = {...state,schemaVersion:1,sources:{...state.sources}};
  delete legacy.sources[newId];
  const restored = restoreForestExpedition(legacy,context);
  assert.deepEqual(restored,state);
  assert.throws(()=>restoreForestExpedition({...legacy,schemaVersion:2},context));
});

test('produce follows the projected size with separate enter and exit thresholds',()=>{
  assert.equal(forageLevel(28,1,9),2);
  assert.equal(forageLevel(23,2,10),2);
  assert.equal(forageLevel(19,2,13),1);
  assert.equal(forageLevel(23,1,10),1);
  assert.equal(forageLevel(4,1,41),1);
  assert.equal(forageLevel(3,1,41),0);
  assert.equal(forageLevel(4,0,41),0);
  assert.equal(forageLevel(8,0,41),1);
  assert.equal(forageLevel(12,1,49),0);
  assert.equal(forageLevel(12,0,46),0);
});
