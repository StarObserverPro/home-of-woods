import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {cachedExpeditionLayout, expeditionCanStand, expeditionHeightAt, expeditionSegmentWalkable} from '../src/world/forest-expedition.ts';
import {EXPEDITION_SUPPLY_TABLE} from '../src/content/expedition-work.ts';
import {createExpeditionVegetation} from '../src/scene/expedition-vegetation.ts';
import {birchSapSourceVisual, populateExpeditionProduce} from '../src/scene/expedition-produce.ts';
import {createExpeditionSapSupport} from '../src/scene/expedition-sap-support.ts';
import {BIRCH_SAP_MOUNT_HEIGHT, createSapCan, createSapItemModel, createSapSpoon, createSapStove, createSyrupBottle,
  sapBoilPresentation, sapCollectionPresentation} from '../src/scene/expedition-sap-work.ts';
import {auditMeshData} from '../src/scene/cabin/geometry-quality-kit/mesh-topology-audit.js';
import {Resources} from '../src/scene/resources.ts';

const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
function world(object: THREE.Object3D) {return object.getWorldPosition(new THREE.Vector3());}
function mesh(root: THREE.Object3D, name: string) {
  const object = root.getObjectByName(name);
  assert.ok(object instanceof THREE.Mesh, name);
  return object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
}
function surface(mesh: THREE.Mesh, from: THREE.Vector3, direction: THREE.Vector3) {
  mesh.updateWorldMatrix(true, false);
  return new THREE.Raycaster(from, direction).intersectObject(mesh)[0]?.point;
}
function near(a: number, b: number, limit = .001) {assert.ok(Math.abs(a - b) <= limit, `${a} and ${b} differ by more than ${limit}`);}
function close(a: THREE.Vector3, b: THREE.Vector3, limit = .001) {near(a.distanceTo(b), 0, limit);}
function flowEnd(stream: THREE.Mesh, last: boolean) {
  const position = stream.geometry.getAttribute('position'), center = new THREE.Vector3(), sample = new THREE.Vector3();
  for (let i = 0; i < 8; i++) center.add(sample.fromBufferAttribute(position, (last ? position.count - 8 : 0) + i));
  return stream.localToWorld(center.multiplyScalar(1 / 8));
}

function assertClosed(part: THREE.Mesh) {
  const position = part.geometry.getAttribute('position');
  const verts = Array.from({length: position.count}, (_, i) => [position.getX(i), position.getY(i), position.getZ(i)]);
  const indexed = part.geometry.getIndex()!;
  const faces = Array.from({length: indexed.count / 3}, (_, i) => [indexed.getX(i * 3), indexed.getX(i * 3 + 1), indexed.getX(i * 3 + 2)]);
  const audit = auditMeshData({verts, faces});
  assert.ok(audit.ok, `${part.name} ${JSON.stringify(audit.issues)}`);
}

test('the actual white birch supports the same can, and the bent tap fills it through its open mouth', () => {
  const layout = cachedExpeditionLayout('lower');
  const site = layout.resourceSites.find(entry => entry.role === 'sap')!;
  const host = layout.trees.find(entry => entry.id === site.hostTreeId)!;
  assert.equal(host.kind, 'birch');
  const owner = new Resources(), vegetation = createExpeditionVegetation(owner);
  const base = new THREE.Group(), harvest = new THREE.Group();
  base.position.set(site.x + 1.6, site.y, site.z - .7);
  base.add(harvest);
  assert.equal(populateExpeditionProduce(site, layout.id, base, harvest, host, vegetation, owner), true);
  const tap = birchSapSourceVisual(harvest)!;
  assert.ok(tap);
  const bark = vegetation.trunkSurface(host, new THREE.Vector3(site.x, site.y, site.z), BIRCH_SAP_MOUNT_HEIGHT)!;
  close(world(tap.root), bark);
  const stance = world(tap.stand);
  assert.ok(expeditionCanStand(layout, stance.x, stance.z));
  assert.ok(expeditionSegmentWalkable(layout, stance, site));
  assert.ok(Math.hypot(stance.x - site.x, stance.z - site.z) < 1.6);
  const can = createSapCan(owner);
  tap.root.add(can.root); can.root.position.copy(tap.canPosition.position);
  close(world(can.grip), world(tap.hook));
  const grip = world(can.grip), ground = expeditionHeightAt(layout.id, world(can.root).x, world(can.root).z);
  assert.ok(world(can.root).y - ground > .8);
  assert.ok(Math.hypot(grip.x - stance.x, grip.z - stance.z) < .55);

  const hookMesh = mesh(tap.root, 'birch-tap-iron-load-hook');
  assertClosed(hookMesh);
  assertClosed(mesh(tap.root, 'birch-tap-open-bronze-spout'));
  const wrap = mesh(can.root, 'sap-can-bail-wrap');
  const hookPoint = surface(hookMesh, grip.clone().addScaledVector(UP, .015), DOWN)!;
  const underside = surface(wrap, grip.clone().addScaledVector(DOWN, .07), UP)!;
  near(hookPoint.y, underside.y, .004);
  for (const pin of tap.root.children.filter(child => child.name.startsWith('birch-tap-bark-rivet-'))) {
    const pinWorld = world(pin);
    const wood = vegetation.trunkSurface(host, pinWorld, pinWorld.y - host.y)!;
    const bounds = (pin as THREE.Mesh).geometry.boundingBox!;
    const z = pin.worldToLocal(wood).z;
    assert.ok(z > bounds.min.z + .01 && z < bounds.max.z - .005, `pin meets real bark at local z=${z}`);
  }
  const shell = mesh(can.root, 'sap-can-rolled-shell');
  const floor = surface(shell, world(can.inlet).addScaledVector(UP, .2), DOWN)!;
  near(floor.y - world(can.root).y, .041);
  const openHeight = world(can.inlet).y;
  const nozzle = world(tap.mouth);
  const flow = mesh(tap.root, 'birch-sap-filling-stream');
  const levels = [.34, .48, .68].map(progress => {
    const {fill, stream} = sapCollectionPresentation(progress);
    can.setFill(fill); tap.update(stream, progress * 2.4, world(can.liquidTarget));
    assert.ok(flow.visible);
    close(flowEnd(flow, false), nozzle);
    close(flowEnd(flow, true), world(can.liquidTarget));
    return world(can.liquidTarget).y;
  });
  assert.ok(levels[0] < levels[1] && levels[1] < levels[2] && levels[2] < openHeight);
  can.setFill(sapCollectionPresentation(.78).fill); tap.update(0, 2.4);
  assert.equal(flow.visible, false);
  const originalRoot = can.root;
  const carried = new THREE.Group(); carried.attach(can.root);
  assert.equal(originalRoot.parent, carried);
  assert.equal(tap.root.getObjectByName(originalRoot.name), undefined);
  assert.ok(mesh(can.root, 'sap-can-sap').visible);
  vegetation.dispose(); owner.dispose();
});

test('the stone worktop supports visible output vessels and both gravity streams reach their real receivers', () => {
  const layout = cachedExpeditionLayout('lower');
  const owner = new Resources(), station = new THREE.Group();
  const floor = (x: number, z: number) => expeditionHeightAt(layout.id, x, z);
  const z = layout.supply.z + EXPEDITION_SUPPLY_TABLE.z;
  station.position.set(layout.supply.x, floor(layout.supply.x, z), z);
  const worktop = createExpeditionSapSupport(owner, station, floor);
  const stove = createSapStove(owner);
  const slab = worktop.children[0] as THREE.Mesh;
  assert.ok(slab.isMesh);
  worktop.add(stove.root);
  const can = createSapCan(owner), bottle = createSyrupBottle(owner), spoon = createSapSpoon(owner);
  stove.canRest.add(can.root); stove.syrupOutput.add(bottle.root); stove.spoonRest.add(spoon.root);
  station.updateMatrixWorld(true);
  assert.equal(stove.emptyCanOutput, stove.canRest);
  const table = new THREE.Box3().setFromObject(slab, true);
  for (const fixture of [mesh(stove.root, 'sap-stove-tabletop-heat-pad'), can.root, bottle.root, spoon.root]) {
    const footprint = new THREE.Box3().setFromObject(fixture, true);
    near(footprint.min.y, table.max.y);
    assert.ok(footprint.min.x >= table.min.x && footprint.max.x <= table.max.x, fixture.name);
    assert.ok(footprint.min.z >= table.min.z && footprint.max.z <= table.max.z, fixture.name);
  }
  assert.ok(new THREE.Box3().setFromObject(can.root).max.z < new THREE.Box3().setFromObject(bottle.root).min.z);
  for (const x of [-.5, .5, 1.5]) {
    const from = world(stove.root).add(new THREE.Vector3(x, 1.1, 2.75));
    const aim = world(bottle.inlet).lerp(world(bottle.root), .5).sub(from);
    const view = new THREE.Raycaster(from, aim.clone().normalize(), 0, aim.length());
    assert.equal(view.intersectObject(can.root).length, 0, 'the output bottle remains visible from the front of the worktop');
  }
  assert.ok(world(spoon.grip).distanceTo(world(spoon.bowl)) > .25);
  const pot = mesh(stove.root, 'sap-stove-pan-hollow-and-drained');
  const panBase = new THREE.Box3().setFromObject(pot).min.y;
  for (const object of stove.root.children.filter(child => child.name.startsWith('sap-stove-pan-support:'))) {
    const support = new THREE.Box3().setFromObject(object);
    near(support.max.y, panBase);
    assert.ok(support.min.z <= world(stove.root).z + .21 && support.max.z >= world(stove.root).z - .21);
  }
  const panCenter = world(stove.pot);
  assert.equal(surface(pot, panCenter.clone().addScaledVector(UP, .4), DOWN), undefined, 'the drain goes through the open pan floor');
  assert.ok(surface(pot, panCenter.clone().add(new THREE.Vector3(.06, .4, 0)), DOWN));

  // Rotate the same can at the pour anchor. Its fluid section remains level inside the tilted can.
  stove.root.attach(can.root); can.root.rotation.z = 1.02;
  can.root.position.set(0, 0, 0);
  can.root.position.sub(stove.root.worldToLocal(world(can.pourLip))).add(stove.pour.position);
  close(world(can.pourLip), world(stove.pour));
  can.setFill(.6, 1.02);
  const fluid = mesh(can.root, 'sap-can-sap');
  const points = fluid.geometry.getAttribute('position');
  const drawn = new Set(Array.from((fluid.geometry.index!.array as Uint16Array).slice(0, fluid.geometry.drawRange.count)));
  const heights = [...drawn].map(i => fluid.localToWorld(new THREE.Vector3().fromBufferAttribute(points, i)).y);
  assert.ok(heights.length > 8);
  near(Math.max(...heights), Math.min(...heights), .00001);
  const bottleMouth = world(bottle.inlet);
  stove.update(.29, world(can.pourLip), bottleMouth);
  const pour = mesh(stove.root, 'sap-stove-from-can-stream');
  assert.ok(pour.visible);
  close(flowEnd(pour, false), world(can.pourLip));
  close(flowEnd(pour, true), world(stove.pot));
  const actualLip = world(can.pourLip).add(new THREE.Vector3(.018, .009, -.010));
  stove.refreshPour(.29, actualLip);
  close(flowEnd(pour, false), actualLip);
  close(flowEnd(pour, true), world(stove.pot));
  const pool = mesh(stove.root, 'sap-stove-reducing-liquid');
  stove.update(.44);
  const rawHeight = pool.position.y, rawColour = pool.material.color.clone();
  assert.ok(mesh(stove.root, 'sap-stove-fire-tongue:0').visible);
  assert.ok(stove.root.getObjectByName('sap-stove-steam:2')?.visible);
  stove.update(.72);
  assert.ok(rawHeight > pool.position.y + .06 && !rawColour.equals(pool.material.color));
  const closedLever = world(stove.leverGrip);
  const bottling = .84;
  bottle.setCorked(false); bottle.setFill(sapBoilPresentation(bottling).bottled);
  stove.update(bottling, undefined, bottleMouth);
  const openLever = world(stove.leverGrip);
  assert.ok(openLever.distanceTo(closedLever) > .1);
  assert.ok(new THREE.Box3().setFromObject(mesh(stove.root, 'sap-stove-stopcock-tab')).containsPoint(openLever));
  const amber = mesh(stove.root, 'sap-stove-to-bottle-stream');
  assert.ok(amber.visible);
  close(flowEnd(amber, true), bottleMouth);
  close(flowEnd(amber, false), world(stove.root.getObjectByName('sap-stove-syrup-drain-mouth')!));
  assert.ok(flowEnd(amber, false).y > bottleMouth.y + .03);
  assert.equal(bottle.cork.visible, false);
  stove.update(null); bottle.setCorked(true); bottle.setFill(1);
  assert.equal(amber.visible, false);
  assert.equal(pool.visible, false);
  assert.ok(bottle.cork.visible);
  owner.dispose();
});

test('manufactured sap shells are closed and ground items share exact vessel geometry and resource lifetime', () => {
  const owner = new Resources(), can = createSapCan(owner), bottle = createSyrupBottle(owner);
  const spoon = createSapSpoon(owner), stove = createSapStove(owner);
  const parts = [mesh(can.root, 'sap-can-rolled-shell'), mesh(can.root, 'sap-can-forged-bail'),
    mesh(bottle.root, 'syrup-bottle-open-glass-shell'), mesh(spoon.root, 'sap-spoon-shaped-bowl'),
    mesh(stove.root, 'sap-stove-pan-hollow-and-drained'), mesh(stove.root, 'sap-stove-gravity-drain')];
  parts.forEach(assertClosed);
  const canDrop = createSapItemModel(owner, 'sap-filled-can')!;
  const emptyDrop = createSapItemModel(owner, 'sap-can')!;
  const syrupDrop = createSapItemModel(owner, 'forest-syrup')!;
  assert.equal(mesh(canDrop, 'sap-can-rolled-shell').geometry, parts[0].geometry);
  assert.equal(mesh(emptyDrop, 'sap-can-rolled-shell').geometry, parts[0].geometry);
  assert.equal(mesh(syrupDrop, 'syrup-bottle-open-glass-shell').geometry, parts[2].geometry);
  assert.ok(mesh(canDrop, 'sap-can-sap').visible);
  assert.equal(emptyDrop.getObjectByName('sap-can-sap'), undefined);
  const owned = owner.stats();
  for (let i = 0; i < 16; i++) {
    createSapItemModel(owner, 'sap-filled-can'); createSapItemModel(owner, 'sap-can'); createSapItemModel(owner, 'forest-syrup');
  }
  assert.deepEqual(owner.stats(), owned);
  owner.dispose();
});
