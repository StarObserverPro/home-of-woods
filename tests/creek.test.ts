import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WORLD } from '../src/content/world.ts';
import { WATER_BUDGET } from '../src/content/scene-props.ts';
import { riverX } from '../src/world/river.ts';
import { heightAt } from '../src/world/surface.ts';
import { buildRiver } from '../src/world/horizon.js';
import { Resources } from '../src/scene/resources.ts';
import { createTerrain } from '../src/scene/terrain.ts';
import { createCreek } from '../src/scene/creek.ts';
import { buildCreekSurfaceGeometry, sampleCreekWave } from '../src/scene/creek-surface.ts';
import { createCreekRapids, stoneWaterline } from '../src/scene/creek-rapids.ts';

const close = (actual: number, expected: number, tolerance: number, label: string) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} versus ${expected}`);

function mesh<T extends THREE.Mesh>(root: THREE.Object3D, name: string): T {
  const found = root.getObjectByName(name);
  assert.ok(found instanceof THREE.Mesh, `${name} must be a real draw object`);
  return found as T;
}

function creekFixture(extensions = false) {
  const resources = new Resources(), { water } = createTerrain(resources);
  const reaches = extensions ? [[-720, WORLD.minZ], [WORLD.maxZ, 720]].map(([start, end]) =>
    resources.own(buildRiver(start, end).translate(0, -WORLD.waterY, 0))) : [];
  const creek = createCreek(resources, water, reaches);
  return { resources, water, creek, reaches };
}

test('macro-wave normals match numerical surface slopes through shore and distance fades', () => {
  const epsilon = 1e-5;
  // Stay off authored centerline knots. An affine real-bed sample isolates
  // the analytic depth-fade chain rule from terrain triangle-edge cusps.
  for (const z of [-145, -135, -70, 13, 29, 42, 53, 57.3, 85, 140]) {
    for (const across of [-4.4, -3.8, -3.4, -2, 0, 2, 3.5, 3.85, 4.4]) {
      for (const time of [0, .37, 7.5]) {
        const x = riverX(z) + across;
        for(const depth of [-.1,0,.07,.19,.24,.7]){
          const bed=(px:number,pz:number)=>({depth:depth+(px-x)*.11-(pz-z)*.08,dx:.11,dz:-.08});
          const wave=(px:number,pz:number)=>sampleCreekWave(px,pz,time,bed(px,pz)),sample=wave(x,z);
          assert.ok(Object.values(sample).every(Number.isFinite));
          assert.ok(Math.abs(sample.height) <= .045001, 'the bounded macro field cannot lift a shore-sized wave');
          const dx=(wave(x+epsilon,z).height-wave(x-epsilon,z).height)/(2*epsilon);
          const dz=(wave(x,z+epsilon).height-wave(x,z-epsilon).height)/(2*epsilon);
          close(sample.dx, dx, 2e-6, `x slope at ${x},${z},${time}, depth ${depth}`);
          close(sample.dz, dz, 2e-6, `z slope at ${x},${z},${time}, depth ${depth}`);
        }
      }
    }
  }
});

test('legacy strip subdivision preserves source positions and sloping continuations', () => {
  const resources = new Resources(), { water } = createTerrain(resources);
  const sources = [water.geometry, resources.own(buildRiver(-720, WORLD.minZ).translate(0, -WORLD.waterY, 0)),
    resources.own(buildRiver(WORLD.maxZ, 720).translate(0, -WORLD.waterY, 0))];
  try {
    for (const source of sources) {
      const sourcePositions = source.getAttribute('position'), before = Array.from(sourcePositions.array);
      const rows = new Map<number, { left: THREE.Vector3; right: THREE.Vector3 }>();
      for (let i = 0; i < sourcePositions.count; i++) {
        const point = new THREE.Vector3().fromBufferAttribute(sourcePositions, i), row = rows.get(point.z);
        if (!row) rows.set(point.z, { left: point.clone(), right: point.clone() });
        else {
          if (point.x < row.left.x) row.left.copy(point);
          if (point.x > row.right.x) row.right.copy(point);
        }
      }
      const ordered = [...rows].sort(([a], [b]) => a - b), output = buildCreekSurfaceGeometry(source);
      try {
        const positions = output.getAttribute('position'), uv = output.getAttribute('uv');
        let boundaries = 0;
        for (let i = 0; i < positions.count; i++) {
          const u = uv.getX(i);
          if (u !== 0 && u !== 1) continue;
          const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
          const right = ordered.findIndex(([rowZ]) => rowZ >= z - 1e-5);
          const b = ordered[right < 0 ? ordered.length - 1 : right];
          const a = ordered[Math.max(0, (right < 0 ? ordered.length - 1 : right) - 1)];
          const fraction = b[0] === a[0] ? 0 : (z - a[0]) / (b[0] - a[0]);
          const side = u === 0 ? 'left' : 'right';
          close(x, THREE.MathUtils.lerp(a[1][side].x, b[1][side].x, fraction), 1e-4, 'original bank x');
          close(y, THREE.MathUtils.lerp(a[1][side].y, b[1][side].y, fraction), 1e-5, 'original bank height');
          for (const seconds of Math.abs(z)>=150?[0, 1.7, 7.5]:[]) {
            const wave = sampleCreekWave(x, z, seconds);
            close(wave.height, 0, 1e-8, 'distant continuation displacement');
            close(wave.dx, 0, 1e-8, 'distant continuation x slope');
            close(wave.dz, 0, 1e-8, 'distant continuation z slope');
          }
          boundaries++;
        }
        assert.ok(boundaries >= ordered.length * 2, 'every original bank row survives');
        assert.ok(output.index && output.index.count > 0);
        assert.equal(output.getAttribute('streamDepth').count,positions.count,'bed depth survives subdivision');
        assert.equal(output.getAttribute('streamDepthGradient').count,positions.count,'bed plane gradients reach the shader');
        assert.deepEqual(Array.from(sourcePositions.array), before, 'the authoritative input strip remains untouched');
      } finally { output.dispose(); }
    }
  } finally { resources.dispose(); }
});

test('curved foam has finite, upward triangles and stays within the river without rebuilding per frame', () => {
  const resources = new Resources(), rapids = createCreekRapids(resources);
  try {
    const foam = mesh<THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>(rapids.group, 'waterline-collars-and-lee-foam');
    const positions = foam.geometry.getAttribute('position'), fields = foam.geometry.getAttribute('foamField'), indices = foam.geometry.index!;
    assert.ok(indices.count > 0 && indices.count / 3 < 12000, 'foam remains one bounded local geometry');
    assert.ok(Array.from(positions.array).every(Number.isFinite));
    assert.ok(Array.from(fields.array).every(Number.isFinite));
    for (let i = 0; i < positions.count; i++) {
      assert.ok(fields.getZ(i) >= 0 && fields.getZ(i) <= 1.01, 'coverage is bounded');
      if (fields.getZ(i) > .001) {
        assert.ok(heightAt(positions.getX(i),positions.getZ(i)) <= WORLD.waterY-.03+2e-5,
          'visible foam remains above the actual submerged bed and outside dry deposits');
      }
    }
    for (let i = 0; i < indices.count; i += 3) {
      const a = indices.getX(i), b = indices.getX(i + 1), c = indices.getX(i + 2);
      const bx = positions.getX(b) - positions.getX(a), bz = positions.getZ(b) - positions.getZ(a);
      const cx = positions.getX(c) - positions.getX(a), cz = positions.getZ(c) - positions.getZ(a);
      assert.ok(bz * cx - bx * cz > 1e-8, `foam triangle ${i / 3} must not fold back at a river bend`);
    }
    const geometry = foam.geometry, allocation = resources.stats(), before = Array.from(positions.array);
    for (const time of [.3, 1.2, 3.8]) rapids.update(time, .7);
    assert.equal(foam.geometry, geometry);
    assert.deepEqual(resources.stats(), allocation, 'updating wakes must not allocate render resources');
    assert.deepEqual(Array.from(positions.array), before, 'the shared vertex wave field handles water contact on the GPU');
    close(foam.material.uniforms.time.value, 3.8, 0, 'foam phase');
  } finally { resources.dispose(); }
});

test('droplets emerge next to real transformed stone waterlines and remain positive-scale in the channel through full cycles', () => {
  const resources = new Resources(), rapids = createCreekRapids(resources);
  try {
    const rocks = mesh<THREE.InstancedMesh>(rapids.group, 'nine-existing-rapid-stones');
    const drops = mesh<THREE.InstancedMesh>(rapids.group, 'rock-shoulder-spray');
    const matrix = new THREE.Matrix4(), point = new THREE.Vector3(), scale = new THREE.Vector3(), rotation = new THREE.Quaternion();
    const geometry = rocks.geometry, rockPositions = geometry.getAttribute('position'), rockIndices = geometry.index;
    const profiles: ReturnType<typeof stoneWaterline>[] = [];
    for (let i = 0; i < rocks.count; i++) {
      rocks.getMatrixAt(i, matrix);
      const outline = stoneWaterline(geometry, matrix);
      assert.ok(outline.length >= 3, 'a partially submerged rock must have a nonempty waterline');
      const triangles: THREE.Triangle[] = [];
      for (let j = 0; j < (rockIndices?.count ?? rockPositions.count); j += 3) {
        const vertices = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(rockPositions, rockIndices ? rockIndices.getX(j + k) : j + k).applyMatrix4(matrix));
        triangles.push(new THREE.Triangle(...vertices as [THREE.Vector3, THREE.Vector3, THREE.Vector3]));
      }
      for (const contact of outline) {
        const at = new THREE.Vector3(contact.x, WORLD.waterY, contact.z), nearest = new THREE.Vector3();
        const distance = Math.min(...triangles.map(triangle => triangle.closestPointToPoint(at, nearest).distanceTo(at)));
        assert.ok(distance < 1e-6, 'a claimed contact must lie on an actual transformed rock triangle');
      }
      profiles.push(outline);
    }
    function distanceToStone(x: number, z: number) {
      let nearest = Infinity;
      for (const profile of profiles) for (let i = 0; i < profile.length; i++) {
        const a = profile[i], b = profile[(i + 1) % profile.length], dx = b.x - a.x, dz = b.z - a.z;
        const t = THREE.MathUtils.clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
        nearest = Math.min(nearest, Math.hypot(x - a.x - t * dx, z - a.z - t * dz));
      }
      return nearest;
    }
    const previous: THREE.Vector3[] = [], births = new Set<number>();
    for (let frame = 0; frame <= 240; frame++) {
      rapids.update(frame / 120, 1);
      for (let i = 0; i < drops.count; i++) {
        drops.getMatrixAt(i, matrix); matrix.decompose(point, rotation, scale);
        assert.ok(matrix.elements.every(Number.isFinite));
        assert.ok(Math.min(scale.x, scale.y, scale.z) > 0, 'particle envelopes must never mirror an instance');
        assert.ok(Math.abs(point.x - riverX(point.z)) + Math.max(scale.x, scale.z) < WORLD.riverHalfWidth,
          'droplets must not land on the bank');
        const prior = previous[i];
        if (prior && Math.hypot(point.x - prior.x, point.z - prior.z) > .15) {
          assert.ok(distanceToStone(point.x, point.z) < .045, 'a new droplet must originate at a real stone shoulder');
          births.add(i);
        }
        previous[i] = point.clone();
      }
    }
    assert.equal(births.size, drops.count, 'observe at least one complete lifetime for every emitter');
  } finally { resources.dispose(); }
});

test('reduced motion freezes the water field while moving cameras refresh one budgeted reflection and stationary cameras reuse it', () => {
  const { resources, creek } = creekFixture();
  try {
    const water = mesh<THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>(creek.group, 'bounded-planar-river-reflection');
    const foam = mesh<THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>(creek.group, 'waterline-collars-and-lee-foam');
    const drops = mesh<THREE.InstancedMesh>(creek.group, 'rock-shoulder-spray');
    creek.update(.9, 1, false, true, false);
    const before = Array.from(drops.instanceMatrix.array);
    const flowBefore = creek.stats().rapids.foamTransport.tracked;
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1.4, .1, 1000);
    scene.add(creek.group); scene.updateMatrixWorld(true);
    camera.position.set(2, 4, 57); camera.lookAt(4.6, WORLD.waterY, 54); camera.updateMatrixWorld();
    let currentTarget: THREE.WebGLRenderTarget | null = null, renders = 0, clock = 2;
    // Exercise Three's real Reflector callback and projection update. Only its
    // GPU submission is replaced, so this tests camera-driven cache behavior
    // rather than duplicating the scheduling predicate in the assertion.
    const renderer = {
      autoClear: true, xr: { enabled: true }, shadowMap: { autoUpdate: true },
      state: { buffers: { depth: { setMask() {} } } },
      getRenderTarget: () => currentTarget,
      setRenderTarget(target: THREE.WebGLRenderTarget | null) { currentTarget = target; },
      render(actualScene: THREE.Scene, reflectedCamera: THREE.Camera) {
        assert.equal(actualScene, scene);
        assert.equal(currentTarget, creek.reflectionTarget);
        close(reflectedCamera.position.y, 2 * WORLD.waterY - camera.position.y, 1e-8, 'actual mirrored camera height');
        renders++;
      },
    };
    for (const mobile of [false, true]) {
      const interval = mobile ? WATER_BUDGET.mobileInterval : WATER_BUDGET.interval;
      const draw = () => {
        clock += 1 / 60; camera.updateMatrixWorld();
        creek.update(clock, .4, true, true, mobile, undefined, camera);
        water.onBeforeRender(renderer as unknown as THREE.WebGLRenderer, scene, camera, water.geometry, water.material, creek.group);
        const afterFirstDraw = renders;
        water.onBeforeRender(renderer as unknown as THREE.WebGLRenderer, scene, camera, water.geometry, water.material, creek.group);
        assert.equal(renders, afterFirstDraw, 'multiple water draws share one reflection update');
        assert.equal(currentTarget, null);
        assert.equal(renderer.xr.enabled, true);
        assert.equal(renderer.shadowMap.autoUpdate, true);
      };
      const frames = (count: number) => { for (let i = 0; i < count; i++) draw(); };
      draw(); // Initial lighting/quality changes invalidate the cached mirror.
      const initial = renders;
      frames(interval * 2);
      assert.equal(renders, initial, 'a stationary reduced-motion camera reuses its reflection');
      const previousProjection = water.material.uniforms.textureMatrix.value.clone() as THREE.Matrix4;
      camera.position.x += .7; camera.lookAt(4.6, WORLD.waterY, 54);
      frames(interval);
      assert.equal(renders, initial + 1, 'translation/orbit refreshes within the existing interval');
      assert.ok(!previousProjection.equals(water.material.uniforms.textureMatrix.value), 'the actual projected reflection follows the new view');
      frames(interval * 2);
      assert.equal(renders, initial + 1, 'the refreshed stationary view is cached again');
      camera.zoom += .15; camera.updateProjectionMatrix();
      frames(interval);
      assert.equal(renders, initial + 2, 'zoom alone also invalidates the view-dependent cache');
      for (let i = 0; i < interval * 2; i++) { camera.position.x += .02; draw(); }
      assert.equal(renders, initial + 4, 'continuous camera movement preserves the 3/4-frame reflection budget');
      assert.equal(water.material.uniforms.time.value, .9);
      assert.equal(foam.material.uniforms.time.value, .9);
      assert.deepEqual(Array.from(drops.instanceMatrix.array), before, 'camera refresh does not animate spray');
      assert.deepEqual(creek.stats().rapids.foamTransport.tracked, flowBefore, 'camera refresh does not advance transported foam');
      assert.equal(water.material.uniforms.day.value, .4);
      assert.equal(foam.material.uniforms.day.value, .4);
      assert.equal(creek.reflectionTarget.width, mobile ? WATER_BUDGET.mobileSize : WATER_BUDGET.desktopSize);
      const inViewPosition = camera.position.clone(), inViewQuaternion = camera.quaternion.clone();
      const beforeReturn = renders;
      camera.position.set(2000, 100, 2000); camera.lookAt(2100, 100, 2100); camera.updateMatrixWorld();
      creek.update(clock + .1, .4, true, true, mobile, undefined, camera);
      assert.equal(creek.stats().reflectionInView, false);
      assert.equal(renders, beforeReturn, 'fully offscreen water does no reflection work even without a draw callback');
      camera.position.copy(inViewPosition); camera.position.x += .3; camera.quaternion.copy(inViewQuaternion);
      draw();
      assert.equal(renders, beforeReturn + 1, 'the first returning water frame refreshes without waiting for the interval');
      frames(interval);
      assert.equal(renders, beforeReturn + 1, 'returning once does not disable the reflection cache');
    }
    for (const [time, mode] of [[1.5, 'foam'], [5.4, 'normals']] as const) {
      creek.setReview(time, mode);
      creek.update(8, .4, true, true, false);
      assert.equal(water.material.uniforms.time.value, time);
      assert.equal(foam.material.uniforms.time.value, time);
      assert.equal(creek.stats().debugMode, mode);
      assert.equal(drops.visible, false);
    }
    creek.clearReview(); creek.clearReview();
    creek.update(8.5, .4, true, true, false);
    assert.equal(water.material.uniforms.time.value, .9, 'leaving review restores the original reduced-motion phase');
    assert.equal(foam.material.uniforms.time.value, .9);
    assert.deepEqual(Array.from(drops.instanceMatrix.array), before, 'review exit restores the exact frozen spray pose');
    assert.deepEqual(creek.stats().rapids.foamTransport.tracked, flowBefore, 'review exit restores the exact frozen foam transport');
    assert.equal(creek.stats().debugMode, 'final');
    assert.equal(foam.visible, true);
    assert.equal(drops.visible, true);
    creek.update(9.2, .4, false, false, false);
    assert.equal(water.material.uniforms.time.value, 9.2);
    assert.equal(foam.material.uniforms.time.value, 9.2);
    assert.notDeepEqual(Array.from(drops.instanceMatrix.array), before);
    assert.equal(water.material.uniforms.hasReflection.value, 0);
    assert.equal(creek.reflectionTarget.width, WATER_BUDGET.desktopSize);
    creek.clearReview();
    creek.update(10, .4, true, false, false);
    assert.equal(water.material.uniforms.time.value, 9.2, 'an ordinary inspector exit cannot restore a stale sampled phase');
  } finally { creek.dispose(); resources.dispose(); }
});

test('all three water reaches share one mirror and the resource owner releases each new allocation once', () => {
  const { resources, water, creek, reaches } = creekFixture(true);
  const reflector = mesh<THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>(creek.group, 'bounded-planar-river-reflection');
  const upstream = mesh<THREE.Mesh>(creek.group, 'upstream-continuation'), downstream = mesh<THREE.Mesh>(creek.group, 'downstream-continuation');
  assert.equal(upstream.material, reflector.material);
  assert.equal(downstream.material, reflector.material);
  assert.equal(creek.stats().renderTargets, 1);
  assert.equal(creek.reflectionTarget.width, WATER_BUDGET.desktopSize);
  assert.equal(water.visible, false);
  const owned = new Set<THREE.BufferGeometry | THREE.Material | THREE.InstancedMesh | THREE.WebGLRenderTarget>([creek.reflectionTarget, ...reaches]);
  creek.group.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    owned.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) owned.add(material);
    if (object instanceof THREE.InstancedMesh) owned.add(object);
  });
  const releases = new Map([...owned].map(resource => [resource, 0]));
  for (const resource of owned) resource.addEventListener('dispose', () => releases.set(resource, releases.get(resource)! + 1));
  creek.dispose(); creek.dispose();
  assert.equal(water.visible, true);
  assert.equal(creek.group.children.length, 0);
  assert.ok([...releases.values()].every(count => count === 0), 'detaching a creek does not release shared assets early');
  resources.dispose(); resources.dispose();
  assert.ok([...releases.values()].every(count => count === 1), 'including instance matrix buffers and the sole render target');
  assert.deepEqual(resources.stats(), { geometries: 0, materials: 0, extras: 0, disposed: true });
});
