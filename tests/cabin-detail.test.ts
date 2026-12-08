import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CABIN_DETAIL } from '../src/content/cabin-detail.ts';
import { CABIN_EXTERIOR, CABIN_ROOF_REPAIR } from '../src/content/cabin.ts';
import { Resources } from '../src/scene/resources.ts';
import { createCabinDetailPlan, createDetailedCabin } from '../src/scene/cabin/exterior.ts';
import type { CabinPartPlan } from '../src/scene/cabin/exterior.ts';
import { createCabinLogGeometry, createCabinTimberGeometry, createCabinStoneGeometry } from '../src/scene/cabin/geometry.ts';
import { buildingOcclusionVolumes } from '../src/scene/lighting/building-occlusion.ts';
import { createCabinRepair } from '../src/scene/cabin-repair.ts';
import { Models } from '../src/scene/models.ts';
import { createCabinRoom } from '../src/scene/cabin/room.ts';

async function sourceCabin() {
  const bytes = await readFile(new URL('../public/assets/m0/cabin.glb', import.meta.url));
  return (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '')).scene;
}
const close = (actual: number, expected: number, tolerance = 1e-5) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} differs from ${expected}`);
const bounds = (p: CabinPartPlan) => new THREE.Box3(new THREE.Vector3(...p.position).addScaledVector(new THREE.Vector3(...p.size), -.5), new THREE.Vector3(...p.position).addScaledVector(new THREE.Vector3(...p.size), .5));

test('the detailed plan preserves doorway, window, repair transforms, and deterministic member identity', async () => {
  const source = await sourceCabin(), before = source.toJSON(), first = createCabinDetailPlan(source), again = createCabinDetailPlan(source);
  assert.deepEqual(JSON.parse(JSON.stringify(first)), again, 'the plan is serializable and seeded without mutable render objects');
  for (const name of ['door_frame', 'door_frame001', 'door_lintel', 'window_recess', ...CABIN_ROOF_REPAIR.map(p => p.source)]) {
    const original = source.getObjectByName(name)!;
    const part = first.parts.find(p => p.name === name)!;
    assert.ok(part, `${name} is a shared contract`);
    part.position.forEach((p, i) => close(p, original.position.toArray()[i]));
    part.quaternion.forEach((p, i) => close(p, original.quaternion.toArray()[i]));
  }
  assert.deepEqual(source.toJSON(), before, 'planning does not replace or alter authored source data');
  assert.equal(new Set(first.parts.map(p => p.name)).size, first.parts.length);
  const another = createCabinDetailPlan(source, { seed: first.seed + 9 });
  assert.notDeepEqual(another.parts.filter(p => p.kind === 'stone').map(p => p.size), first.parts.filter(p => p.kind === 'stone').map(p => p.size));
  assert.deepEqual(another.stairs, first.stairs, 'variation cannot move contact/entry datums');
});

test('the exterior stairs have five equal rises, real tread/stringer/stone contacts, and a clear landing', async () => {
  const resources = new Resources(), source = await sourceCabin(), cabin = createDetailedCabin(resources, source);
  try {
    const plan = createCabinDetailPlan(source), { stairs: T } = CABIN_DETAIL;
    const elevations = [0, ...plan.stairs.map(p => p.top), CABIN_EXTERIOR.threshold.y];
    for (let i = 1; i < elevations.length; i++) close(elevations[i] - elevations[i - 1], T.rise);
    assert.equal(plan.stairs.length, 4);
    for (let i = 1; i < plan.stairs.length; i++) close(plan.stairs[i].outerZ, plan.stairs[i - 1].innerZ);
    close(plan.stairs.at(-1)!.innerZ, CABIN_EXTERIOR.threshold.z);
    const landingZ = CABIN_EXTERIOR.threshold.z + CABIN_EXTERIOR.landingDistance / CABIN_EXTERIOR.scale;
    assert.ok(T.outerZ + T.nosing < landingZ - .45, 'the nosing stays behind the existing approach point');
    cabin.updateMatrixWorld(true);
    for (const [index, dx] of T.stringerOffsets.entries()) {
      const stringer = cabin.getObjectByName(`porch_stringer${index}`) as THREE.Mesh;
      const footing = cabin.getObjectByName(`porch_footing${index}`) as THREE.Mesh;
      const x = T.centerX + dx, toeZ = T.outerZ - .27;
      const under = new THREE.Raycaster(new THREE.Vector3(x, -1, toeZ), new THREE.Vector3(0, 1, 0)).intersectObject(stringer)[0];
      const support = new THREE.Raycaster(new THREE.Vector3(x, 1, toeZ), new THREE.Vector3(0, -1, 0)).intersectObject(footing)[0];
      assert.ok(under && support, 'the two solid support surfaces cover the same foot point');
      close(under.point.y, support.point.y);
      for (const tread of plan.stairs) for (const name of tread.treadNames) {
        const board = cabin.getObjectByName(name) as THREE.Mesh;
        const z = board.position.z;
        const timberBottom = new THREE.Raycaster(new THREE.Vector3(x, -1, z), new THREE.Vector3(0, 1, 0)).intersectObject(board)[0];
        const stringerTop = new THREE.Raycaster(new THREE.Vector3(x, 2, z), new THREE.Vector3(0, -1, 0)).intersectObject(stringer)[0];
        assert.ok(timberBottom && stringerTop);
        close(timberBottom.point.y, stringerTop.point.y, 2e-5);
      }
    }
  } finally { resources.dispose(); }
});

test('the exterior closes the floor with a low-cost proxy while the room owns its detailed walking surface', async () => {
  const resources = new Resources(), source = await sourceCabin(), cabin = createDetailedCabin(resources, source);
  const room = createCabinRoom(cabin);
  try {
    const floor = cabin.getObjectByName('wood_floor') as THREE.Mesh<THREE.BufferGeometry>;
    const plan = cabin.userData.cabinPlan;
    assert.ok(floor && floor.castShadow && floor.receiveShadow);
    assert.equal(plan.parts.filter((p: CabinPartPlan) => p.role === 'floor-board').length, 0);
    assert.ok(cabin.userData.cabinDetail.metrics.trianglesByRole['floor-base'] <= 12, 'the outdoor floor is a closed low-detail backing');
    assert.ok(floor.geometry.hasAttribute('cabinCoord'), 'simplification retains the physical wood sampling coordinates');
    cabin.updateMatrixWorld(true);
    for (const x of [-4.35, -.6, 4.35]) for (const z of [-3.15, 0, 3.15]) {
      const top = new THREE.Raycaster(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, -1, 0)).intersectObject(floor)[0];
      const bottom = new THREE.Raycaster(new THREE.Vector3(x, 0, z), new THREE.Vector3(0, 1, 0)).intersectObject(floor)[0];
      assert.ok(top && bottom, 'doorway and open-roof sightlines retain a solid floor on both sides');
      close(top.point.y, CABIN_EXTERIOR.threshold.y);
      close(bottom.point.y, .525);
    }
    const roomFloors: { mesh: THREE.Mesh<THREE.BufferGeometry>; firstVertex: number; vertexCount: number }[] = [];
    room.scene.traverse(part => {
      if (!(part instanceof THREE.Mesh)) return;
      const range = (part.userData.parts as { name: string; firstVertex: number; vertexCount: number }[] | undefined)?.find(p => p.name === 'room:boards');
      if (range) roomFloors.push({ mesh: part, ...range });
    });
    const roomFloor = roomFloors[0];
    assert.ok(roomFloor && roomFloor.mesh.geometry !== floor.geometry, 'the entered room retains its own batched plank geometry');
    assert.ok(roomFloor.vertexCount / 3 > 12, 'the exterior simplification must not replace the room walking surface');
    const roomPositions = roomFloor.mesh.geometry.getAttribute('position');
    let roomTop = -Infinity;
    for (let i = roomFloor.firstVertex; i < roomFloor.firstVertex + roomFloor.vertexCount; i++) roomTop = Math.max(roomTop, roomPositions.getY(i));
    close(roomTop, 0);
  } finally { room.dispose(); resources.dispose(); }
});

test('bedded masonry follows actual sloping ground and alternating log corners have no competing volume', async () => {
  const source = await sourceCabin(), plan = createCabinDetailPlan(source);
  const stones = plan.parts.filter(p => p.kind === 'stone' && p.role.startsWith('foundation-'));
  assert.ok(stones.length >= 40);
  assert.ok(stones.some(p => p.groundSamples!.some(s => s.height > .4)), 'the actual rear uphill side is sampled');
  for (const stone of stones) {
    const b = bounds(stone);
    if (stone.course === 0) assert.ok(b.min.y <= Math.min(...stone.groundSamples!.map(p => p.height)) - .06, 'lowest stone beds enter the terrain');
    if (stone.course === 1) close(b.max.y, CABIN_DETAIL.foundation.top);
  }
  for (let course = 0; course < 7; course++) {
    const logs = plan.parts.filter(p => p.kind === 'log' && p.course === course);
    for (const a of logs.filter(p => p.axis === 'x')) for (const b of logs.filter(p => p.axis === 'z')) {
      const overlap = bounds(a).intersect(bounds(b)).getSize(new THREE.Vector3());
      assert.ok(overlap.x * overlap.y * overlap.z < 1e-6, 'a corner belongs to one crossing log in each course');
    }
  }
  for (const seam of plan.parts.filter(p => p.role === 'log-joint')) {
    const log = plan.parts.find(p => p.name === seam.name.replace('chinking-', ''))!;
    const axis = log.axis === 'x' ? 0 : 2, half = axis === 0 ? CABIN_DETAIL.logs.sideInnerX : CABIN_DETAIL.logs.frontInnerZ;
    const lo = seam.position[axis] - seam.size[axis] / 2, hi = seam.position[axis] + seam.size[axis] / 2;
    assert.ok(lo >= -half && hi <= half, 'no chinking continues onto a free corner tail');
    const wallLo = Math.max(-half, log.position[axis] - log.size[axis] / 2);
    const wallHi = Math.min(half, log.position[axis] + log.size[axis] / 2);
    assert.ok(lo >= wallLo && hi <= wallHi, 'the same doorway aperture stays open');
    assert.ok(seam.size[axis] >= wallHi - wallLo - .031, 'the remaining wall joint stays continuous across its full core');
  }
});

test('slow log shape changes remain inside the structural envelope and keep horizontal bedding planes', () => {
  for (const seed of [23, 24, 25, 26]) {
    const g = createCabinLogGeometry([7, .43, .52], { axis: 'x', seed });
    try {
      const p = g.getAttribute('position'), sections = new Map<string, { lo: number; hi: number; bottom: number; top: number }>();
      for (let i = 0; i < p.count; i++) {
        assert.ok(Math.abs(p.getX(i)) <= 3.500001 && Math.abs(p.getY(i)) <= .215001 && Math.abs(p.getZ(i)) <= .260001);
        if (Math.abs(p.getX(i)) > 3.49) continue; // The end chamfer intentionally leaves the contact beds.
        const key = p.getX(i).toFixed(5), section = sections.get(key) ?? { lo: Infinity, hi: -Infinity, bottom: Infinity, top: -Infinity };
        section.lo = Math.min(section.lo, p.getZ(i)); section.hi = Math.max(section.hi, p.getZ(i));
        section.bottom = Math.min(section.bottom, p.getY(i)); section.top = Math.max(section.top, p.getY(i));
        sections.set(key, section);
      }
      const widths = [...sections.values()].map(s => s.hi - s.lo);
      const variation = Math.max(...widths) / Math.min(...widths) - 1;
      assert.ok(variation > .05 && variation < .085, 'the visible broad changes remain restrained, rather than identically straight or wavy');
      for (const section of sections.values()) { close(section.bottom, -.215); close(section.top, .215); }
    } finally { g.dispose(); }
  }
});

test('exposed board wear changes the upper silhouette without lifting the lower bearing faces', () => {
  for (const seed of [23, 24, 25, 26]) for (const wearProfile of ['stair-tread', 'roof-board'] as const) {
    const tread = wearProfile === 'stair-tread';
    const size = (tread ? [2.2, .075, .24] : [5.5, .18, .52]) as [number, number, number];
    const options = { ...CABIN_DETAIL.timber, axis: 'x' as const, seed, flatTop: tread };
    const plain = createCabinTimberGeometry(size, options), worn = createCabinTimberGeometry(size, { ...options, wearProfile });
    const material = new THREE.MeshBasicMaterial(), board = new THREE.Mesh(worn, material), original = new THREE.Mesh(plain, material);
    try {
      for (const x of [-size[0] * .35, 0, size[0] * .35]) for (const z of [-size[2] * .25, 0, size[2] * .25]) {
        const ray = new THREE.Raycaster(new THREE.Vector3(x, -1, z), new THREE.Vector3(0, 1, 0));
        const before = ray.intersectObject(original)[0], after = ray.intersectObject(board)[0];
        assert.ok(before && after, 'both surfaces cover the same bearing points');
        close(after.point.y, before.point.y);
      }
      assert.equal(worn.userData.cabinGeometry.stations, plain.userData.cabinGeometry.stations, 'visible wear reuses the existing longitudinal sections');
      const x = (tread ? worn.userData.cabinGeometry.wornAt - .5 : 1 / 3 - .5) * size[0];
      const top = new THREE.Raycaster(new THREE.Vector3(x, 1, 0), new THREE.Vector3(0, -1, 0)).intersectObject(board)[0];
      assert.ok(top, 'the worn face stays solid');
      const hollow = size[1] / 2 - top.point.y;
      assert.ok(hollow >= .006 && hollow <= size[1] * .22, `a broad shallow hollow must be visible and retain board thickness: ${hollow}`);
    } finally { plain.dispose(); worn.dispose(); material.dispose(); }
  }
});

test('generated timber and stone are closed finite solids with outward faces, and detail survives shared resource lifetime', async () => {
  for (const g of [
    createCabinLogGeometry([7, .43, .52], { axis: 'x', seed: 23 }),
    createCabinTimberGeometry([2.2, .075, .24], { axis: 'x', seed: 23, flatTop: true }),
    createCabinTimberGeometry([2.2, .075, .24], { axis: 'x', seed: 23, cup: .0015 }),
    createCabinTimberGeometry([2.2, .075, .24], { axis: 'x', seed: 23, flatTop: true, wearProfile: 'stair-tread' }),
    createCabinTimberGeometry([5.5, .18, .52], { axis: 'x', seed: 24, wearProfile: 'roof-board' }),
    createCabinTimberGeometry([.18, 2.4, .22], { axis: 'y', seed: 24 }),
    createCabinTimberGeometry([.24, .075, 2.2], { axis: 'z', seed: 25, flatTop: true }),
    createCabinStoneGeometry([.9, .25, .48], 23),
  ]) {
    const position = g.getAttribute('position'), normal = g.getAttribute('normal');
    assert.ok([...position.array, ...normal.array].every(Number.isFinite));
    const edges = new Map<string, number>(), id = (v: THREE.Vector3) => v.toArray().map(n => n.toFixed(6)).join(',');
    for (let i = 0; i < position.count; i += 3) {
      const p = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(position, i + k));
      const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]));
      assert.ok(n.length() > 1e-8, 'no zero-area triangles');
      assert.ok(n.dot(p[0].clone().add(p[1]).add(p[2])) >= -1e-6, 'faces point outside');
      for (let e = 0; e < 3; e++) {
        const key = [id(p[e]), id(p[(e + 1) % 3])].sort().join('|');
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    assert.ok([...edges.values()].every(n => n === 2), 'every welded geometric edge has two adjacent faces');
    g.dispose();
  }
  const resources = new Resources(), models = new Models(resources), source = await sourceCabin();
  const detailed = createDetailedCabin(resources, source); models.templates.set('cabin', detailed);
  const repair = createCabinRepair(models), placement = models.staticClone('cabin');
  const metrics = detailed.userData.cabinDetail.metrics;
  assert.ok(metrics.triangles <= CABIN_DETAIL.tessellation.maxTriangles, `cabin template exceeds its ${CABIN_DETAIL.tessellation.maxTriangles} triangle budget: ${metrics.triangles}`);
  assert.ok(metrics.materialSlots <= 18);
  assert.equal(placement.children.length, metrics.materialSlots);
  assert.ok(buildingOcclusionVolumes('cabin', detailed, placement).some(p => p.id === 'cabin:foundation-contact'));
  for (const mesh of placement.children as THREE.Mesh[]) if ((mesh.material as THREE.Material).userData.cabinSurface) assert.ok(mesh.geometry.hasAttribute('cabinCoord'));
  let disposed = 0;
  const shared = (detailed.getObjectByName(CABIN_ROOF_REPAIR[0].source) as THREE.Mesh).geometry;
  shared.addEventListener('dispose', () => disposed++);
  repair.update(1); repair.dispose(); assert.equal(disposed, 0);
  resources.dispose(); resources.dispose(); assert.equal(disposed, 1);
});
