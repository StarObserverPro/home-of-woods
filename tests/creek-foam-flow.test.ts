import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WORLD } from '../src/content/world.ts';
import { CREEK_FOAM } from '../src/content/creek-foam.ts';
import { heightAt } from '../src/world/surface.ts';
import { Resources } from '../src/scene/resources.ts';
import { createCreekRapids, creekDirection, stoneWaterline } from '../src/scene/creek-rapids.ts';
import { buildCreekFoamFlow, foamSweepIsOpen, sampleFoamPacket } from '../src/scene/creek-foam-flow.ts';
import type { FoamPoint, FoamFlowPath } from '../src/scene/creek-foam-flow.ts';
import { creekDropSweepIsWet } from '../src/scene/creek-wet-region.ts';

function fixture() {
  const resources = new Resources(), rapids = createCreekRapids(resources);
  const stones = rapids.group.getObjectByName('nine-existing-rapid-stones') as THREE.InstancedMesh;
  const foam = rapids.group.getObjectByName('waterline-collars-and-lee-foam') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  const matrix = new THREE.Matrix4();
  const rocks = Array.from({ length: stones.count }, (_, id) => {
    stones.getMatrixAt(id, matrix); return { id, waterline: stoneWaterline(stones.geometry, matrix) };
  });
  return { resources, rapids, foam, rocks, flow: buildCreekFoamFlow(rocks) };
}

// Independent winding test against the submitted stone/water intersections.
function inside(p: FoamPoint, outline: readonly FoamPoint[]) {
  let angle = 0;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    angle += Math.atan2((a.x - p.x) * (b.z - p.z) - (a.z - p.z) * (b.x - p.x),
      (a.x - p.x) * (b.x - p.x) + (a.z - p.z) * (b.z - p.z));
  }
  return Math.abs(angle) > Math.PI;
}

test('actual stone shoulders produce bounded connected wet paths and the submitted flow ribbons never cover stone interiors', t => {
  const { resources, rapids, rocks, flow, foam } = fixture(); t.after(() => resources.dispose());
  const stats = rapids.stats().foamTransport;
  assert.ok(flow.paths.length >= 8 && flow.paths.length <= rocks.length * CREEK_FOAM.pathsPerRock);
  assert.ok(flow.rejectedSources > 0, 'shore and neighbouring stones cancel unsuitable sources');
  assert.equal(stats.packetCapacity, flow.paths.length * CREEK_FOAM.packetsPerPath);
  assert.ok(stats.packetCapacity <= 72);
  assert.ok(flow.paths.some(path => path.rock === 4), 'the near-view rapid has a genuinely transported source');
  for (const path of flow.paths) {
    const outline = rocks[path.rock].waterline;
    const center = outline.reduce((p, q) => ({ x: p.x + q.x / outline.length, z: p.z + q.z / outline.length }), { x: 0, z: 0 });
    const direction = creekDirection(center.z), first = path.points[0], shoulder = path.points[CREEK_FOAM.arcSteps], last = path.points.at(-1)!;
    const downstream = (p: FoamPoint) => (p.x - center.x) * direction.x + (p.z - center.z) * direction.z;
    const across = (p: FoamPoint) => ((p.x - center.x) * direction.z - (p.z - center.z) * direction.x) * path.side;
    assert.ok(downstream(first) < -.15 && across(first) > .15, 'a source is on the upstream shoulder of its own real stone');
    assert.ok(downstream(shoulder) > .15 && across(shoulder) > .15, 'the same path rounds that stone before entering the lee');
    assert.ok(downstream(last) > downstream(shoulder) + .35, 'there is a downstream run after the shoulder');
    for (let i = 1; i < path.points.length; i++) {
      const a = path.points[i - 1], b = path.points[i];
      assert.ok(b.distance > a.distance);
      assert.ok(creekDropSweepIsWet(a.x, a.z, b.x - a.x, b.z - a.z, Math.max(a.width, b.width)),
        'the entire transported band, including the path between samples, stays over the real wet bed');
    }
  }
  const positions = foam.geometry.getAttribute('position'), transport = foam.geometry.getAttribute('foamFlow'), index = foam.geometry.index!;
  let flowTriangles = 0;
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (transport.getY(ids[0]) <= 0) continue;
    flowTriangles++;
    for (let u = 0; u <= 3; u++) for (let v = 0; v <= 3 - u; v++) {
      const weights = [1 - (u + v) / 3, u / 3, v / 3];
      const p = { x: ids.reduce((sum, id, j) => sum + positions.getX(id) * weights[j], 0),
        z: ids.reduce((sum, id, j) => sum + positions.getZ(id) * weights[j], 0) };
      assert.ok(heightAt(p.x, p.z) <= WORLD.waterY - .03 + 3e-5);
      assert.ok(rocks.every(rock => !inside(p, rock.waterline)), 'the rendered band cannot cut through a stone or an adjacent stone');
    }
  }
  assert.ok(flowTriangles > 1000 && flowTriangles < 7000);
  const path = flow.paths[0], p = path.points.at(-5)!, before = path.points.at(-6)!, length = Math.hypot(p.x - before.x, p.z - before.z);
  const a = { x: p.x - (p.x - before.x) / length * .24, z: p.z - (p.z - before.z) / length * .24 };
  const b = { x: p.x + (p.x - before.x) / length * .24, z: p.z + (p.z - before.z) / length * .24 };
  const obstruction = { id: 99, waterline: [{ x: p.x - .06, z: p.z - .06 }, { x: p.x + .06, z: p.z - .06 },
    { x: p.x + .06, z: p.z + .06 }, { x: p.x - .06, z: p.z + .06 }] };
  assert.equal(foamSweepIsOpen(a, b, .02, []), true);
  assert.equal(foamSweepIsOpen(a, b, .02, [obstruction]), false,
    'even when both endpoints are open, crossing an obstacle between them rejects the sweep');
});

function interpolatedTravel(geometry: THREE.BufferGeometry, path: FoamFlowPath, p: FoamPoint) {
  const positions = geometry.getAttribute('position'), flow = geometry.getAttribute('foamFlow'), fields = geometry.getAttribute('foamField'), index = geometry.index!;
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (Math.abs(fields.getW(ids[0]) - path.seed) > 1e-6 || Math.abs(flow.getY(ids[0]) - path.life) > 1e-5) continue;
    const [a, b, c] = ids.map(id => ({ x: positions.getX(id), z: positions.getZ(id) }));
    const determinant = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    const wa = ((b.z - c.z) * (p.x - c.x) + (c.x - b.x) * (p.z - c.z)) / determinant;
    const wb = ((c.z - a.z) * (p.x - c.x) + (a.x - c.x) * (p.z - c.z)) / determinant, wc = 1 - wa - wb;
    if (Math.min(wa, wb, wc) >= -3e-4) return flow.getX(ids[0]) * wa + flow.getX(ids[1]) * wb + flow.getX(ids[2]) * wc;
  }
  return null;
}

test('a released raft travels around the shoulder and downstream while its submitted travel time and alpha age together', t => {
  const { resources, flow, foam } = fixture(); t.after(() => resources.dispose());
  for (const path of flow.paths) {
    const birth = .5 * path.period - path.phase;
    const newborn = sampleFoamPacket(path, birth + .001, 0);
    const young = sampleFoamPacket(path, birth + .4, 0);
    const middle = sampleFoamPacket(path, birth + path.life * .5, 0);
    const old = sampleFoamPacket(path, birth + path.life * .9, 0);
    const gone = sampleFoamPacket(path, birth + path.life * .9999, 0);
    assert.ok(newborn.opacity < .001 && young.opacity > .5, 'a source appears smoothly at its own shoulder');
    assert.ok(middle.opacity < young.opacity && old.opacity < middle.opacity * .45 && gone.opacity < .001,
      'one moving raft ages and dissolves before its slot recycles');
    assert.ok(Math.hypot(old.x - young.x, old.z - young.z) > 1, 'the centre moves in world space, not just a noise phase');
    for (const fraction of [.11, .37, .68, .91]) {
      const seconds = birth + fraction * path.life, packet = sampleFoamPacket(path, seconds, 0);
      const travel = interpolatedTravel(foam.geometry, path, packet);
      assert.notEqual(travel, null, 'the diagnostic centre lies inside its actually submitted ribbon');
      assert.ok(Math.abs(travel! - packet.age) < 2e-4,
        'interpolated GPU travel time agrees with world-space motion through terrain clipping');
      const phase = ((seconds + path.phase - travel!) / path.period) % 1;
      assert.ok(Math.abs(phase - .5) < 2e-4, 'the source pulse arrives at this world position at the right absolute time');
    }
  }
});

test('direct seeks reproduce transported foam without new GPU allocations, changing topology, or another clock', t => {
  const { resources, rapids, foam } = fixture(); t.after(() => resources.dispose());
  const allocations = resources.stats(), index = Array.from(foam.geometry.index!.array);
  const attributes = Object.fromEntries(Object.entries(foam.geometry.attributes).map(([name, attribute]) => [name, Array.from(attribute.array)]));
  rapids.update(1.4, .7);
  const first = rapids.stats().foamTransport;
  for (const seconds of [9, 1000, .2, 1.4]) rapids.update(seconds, .7);
  assert.deepEqual(rapids.stats().foamTransport, first, 'replay does not depend on which frames were visited previously');
  assert.equal(foam.material.uniforms.time.value, 1.4);
  assert.equal(rapids.stats().visualTime, 1.4);
  assert.ok(first.activePackets > 0 && first.activePackets <= first.packetCapacity);
  assert.equal(first.drawCalls, 1);
  assert.equal(first.extraRenderTargets, 0);
  assert.equal(first.perFrameBufferUploads, 0);
  assert.deepEqual(resources.stats(), allocations);
  assert.deepEqual(Array.from(foam.geometry.index!.array), index);
  for (const [name, values] of Object.entries(attributes)) assert.deepEqual(Array.from(foam.geometry.getAttribute(name).array), values);
  rapids.setDebugMode('foam');
  assert.equal(foam.visible, true);
  rapids.setDebugMode('normals');
  assert.equal(foam.visible, false);
  rapids.setDebugMode('final');
  assert.equal(foam.visible, true);
});
