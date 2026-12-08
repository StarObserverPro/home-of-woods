import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CABIN_ENTRY, CABIN_EXTERIOR, CABIN_PORTAL, CABIN_ROOM, CABIN_WINDOW, cabinPortal } from '../src/content/cabin.ts';
import { CABIN, MOVEMENT, START } from '../src/content/world.ts';
import { atCabinEntrance, cabinApproachRoute, cabinFloorPoint, makeCabinVisit, nearCabinAction, stepCabinVisit } from '../src/domain/cabin.ts';
import { createCabinRoom } from '../src/scene/cabin/room.ts';
import { CABIN_ROOM_PLAN } from '../src/scene/cabin/shell.ts';
import { createSkySample, sampleSkyLight } from '../src/scene/lighting/sky-light.ts';
import { createAmbientOcclusion } from '../src/scene/lighting/ambient-occlusion.ts';
import { createOutdoorShadows } from '../src/scene/lighting/outdoor-shadows.ts';
import { createAtmosphereLite } from '../src/scene/atmosphere-lite.ts';
import { Resources } from '../src/scene/resources.ts';
import { canStand, canWalkSegment, move } from '../src/domain/navigation.ts';
import { CLOSED_ACCESS } from '../src/world/regions.ts';
import { makeColliders, makeTrees } from '../src/world/layout.ts';

const glb = readFileSync(new URL('../public/assets/m0/cabin.glb', import.meta.url));
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-5, `${a} differs from ${b}`);

test('both sides use the actual off-centre doorway, front window and outward normal', () => {
  const { nodes } = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  const jambs = nodes.filter((node: { name: string }) => node.name.startsWith('door_frame'));
  assert.equal(jambs.length, 2);
  close((jambs[0].translation[0] + jambs[1].translation[0]) / 2, CABIN_EXTERIOR.threshold.x);
  close(jambs[0].translation[2], CABIN_EXTERIOR.threshold.z);
  close(CABIN_PORTAL.threshold.x, CABIN.x + CABIN_ENTRY.x);
  close(CABIN_PORTAL.landing.x, CABIN_PORTAL.threshold.x);
  assert.ok(CABIN_PORTAL.landing.z > CABIN_PORTAL.threshold.z);
  const south = CABIN_ROOM_PLAN.find(wall => wall.id === 'south')!;
  const window = south.openings.find(opening => opening.kind === 'window')!;
  const windowModel = nodes.find((node: { name: string }) => node.name === 'window_recess');
  close(window.left + window.width / 2 - CABIN_ROOM.width / 2, windowModel.translation[0] * CABIN_EXTERIOR.scale);
  close(window.bottom + window.height / 2, CABIN_WINDOW.bottom + CABIN_WINDOW.height / 2);
  const turned = cabinPortal({ x: 10, z: 5 }, Math.PI / 2);
  close(turned.outward.x, 1);
  close(turned.landing.x - turned.threshold.x, CABIN_EXTERIOR.landingDistance);
  close(turned.landing.z, turned.threshold.z);
  assert.equal(makeCabinVisit().player.facing, Math.PI);
});

test('outdoor approach follows walkable camp ground and rejects a blocked landing', () => {
  const blockers = makeColliders(makeTrees());
  const route = cabinApproachRoute(START, blockers, CLOSED_ACCESS);
  // Exact navigation may reach the landing directly with one destination node.
  assert.ok(route.length > 0);
  let point = START;
  for (const next of route) {
    assert.ok(canStand(next, blockers, MOVEMENT.radius, CLOSED_ACCESS));
    assert.ok(canWalkSegment(point, next, blockers, CLOSED_ACCESS));
    const reached = move(point, next.x - point.x, next.z - point.z, blockers, CLOSED_ACCESS);
    close(reached.x, next.x);
    close(reached.z, next.z);
    point = next;
  }
  assert.deepEqual(point, CABIN_PORTAL.landing);
  assert.ok(atCabinEntrance(point));
  assert.ok(!atCabinEntrance(CABIN_PORTAL.threshold));
  assert.deepEqual(cabinApproachRoute(START, [...blockers, { id: 'blocker', ...point, radius: 1 }], CLOSED_ACCESS), []);
});

test('indoors the same walking input stops at walls and interrupts an approach to the door', () => {
  const visit = makeCabinVisit();
  assert.ok(nearCabinAction(visit.player, 'exit'));
  for (let i = 0; i < 160; i++) stepCabinVisit(visit, { x: 1, z: -1 }, MOVEMENT.fixedStep, 1, false);
  assert.deepEqual({ x: visit.player.x, z: visit.player.z }, cabinFloorPoint({ x: 100, z: -100 }));
  assert.ok(!nearCabinAction(visit.player, 'exit'));
  visit.destination = CABIN_ENTRY;
  visit.action = 'exit';
  stepCabinVisit(visit, { x: -1, z: 0 }, MOVEMENT.fixedStep, 1, false);
  assert.equal(visit.destination, null);
  assert.equal(visit.action, null);
  visit.destination = CABIN_ENTRY;
  for (let i = 0; i < 160; i++) stepCabinVisit(visit, { x: 0, z: 0 }, MOVEMENT.fixedStep, 1, false);
  assert.ok(nearCabinAction(visit.player, 'exit'));
  assert.ok(!visit.player.moving);
});

test('the cutaway keeps its physical daylight casters and the wall lamp is independent', async () => {
  const source = await new GLTFLoader().parseAsync(new Uint8Array(glb).buffer, '');
  const room = createCabinRoom(source.scene);
  try {
    const sample = createSkySample();
    room.setLighting(sampleSkyLight(sample, 14, .12, 0), 14);
    room.update(0);
    const day = room.stats();
    assert.equal(day.shell.apertures, 2);
    assert.ok(day.shell.topology.every(wall => wall.ok));
    assert.ok(day.shell.cutWalls.length > 0);
    const envelope = room.scene.getObjectByName('cabin-shadow-envelope')!;
    const north = envelope.getObjectByName('north:solid-upper:shadow') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    assert.ok(north.visible && north.castShadow);
    assert.equal(north.material.colorWrite, false);
    assert.equal(north.material.depthWrite, false);
    room.orbit(2.4, 0);
    room.update(1);
    const repaired = room.stats();
    assert.notDeepEqual(repaired.shell.cutWalls, day.shell.cutWalls);
    assert.ok(north.visible && north.castShadow);
    assert.deepEqual(repaired.light, day.light);
    assert.equal(repaired.roofPatches, 2);
    room.setLighting(sampleSkyLight(sample, 14, 1, .8), 14);
    assert.ok(room.stats().light.sun < day.light.sun / 2);
    room.setLighting(sampleSkyLight(sample, 1, .12, 0), 1);
    const night = room.stats().light;
    assert.ok(night.sun < day.light.sun && night.window < day.light.window);
    room.setLamp(true);
    assert.deepEqual(room.stats().light, { ...night, lamp: 17 });
    room.setLamp(false);
    assert.deepEqual(room.stats().light, night);
  } finally {
    room.dispose();
  }
  assert.ok(room.stats().resources.disposed);
});

test('cabin visits reuse room actor materials without changing outdoor sampler owners', async () => {
  const model = await new GLTFLoader().parseAsync(new Uint8Array(glb).buffer, '');
  const room = createCabinRoom(model.scene), outdoor = new Resources();
  const renderer = { shadowMap: { enabled: false, type: THREE.BasicShadowMap } } as unknown as THREE.WebGLRenderer;
  const shadows = createOutdoorShadows(outdoor, { renderer, sun: new THREE.DirectionalLight(), bounds: { min: [-30, -4, -30], max: [30, 45, 30] } });
  const ao = createAmbientOcclusion(outdoor), air = createAtmosphereLite();
  const open = new THREE.Texture(), closed = new THREE.Texture();
  const source = new THREE.MeshStandardMaterial({ map: open }), geometry = new THREE.BoxGeometry();
  const actor = new THREE.Mesh(geometry, source), neighbour = new THREE.Mesh(geometry, source);
  shadows.bind(actor); ao.bind(actor); air.bind(actor);
  const compile = (material: THREE.Material) => {
    const shader = { uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
      vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    material.onBeforeCompile(shader, renderer);
    return shader.uniforms;
  };
  const originalHook = source.onBeforeCompile, originalKey = source.customProgramCacheKey(), originalVersion = source.version;
  const outsideUniforms = compile(source);
  let variant: THREE.MeshStandardMaterial | undefined, firstResources: ReturnType<typeof room.stats>['resources'] | undefined;
  let variantDisposed = 0, sourceDisposed = 0, textureDisposed = 0;
  source.addEventListener('dispose', () => sourceDisposed++);
  open.addEventListener('dispose', () => textureDisposed++); closed.addEventListener('dispose', () => textureDisposed++);
  try {
    for (let visit = 0; visit < 2; visit++) {
      room.bindActor(actor); room.scene.add(actor);
      if (!variant) {
        variant = actor.material;
        variant.addEventListener('dispose', () => {
          variantDisposed++;
          assert.equal(actor.material, source, 'restore the borrower before disposing its room variant');
        });
        firstResources = room.stats().resources;
      }
      assert.equal(actor.material, variant); assert.notEqual(variant, source);
      assert.equal(neighbour.material, source);
      assert.deepEqual(room.stats().resources, firstResources);
      const insideUniforms = compile(variant);
      assert.notEqual(insideUniforms.howAOLocal.value, outsideUniforms.howAOLocal.value);
      assert.equal(insideUniforms.howCrownField, undefined); assert.equal(insideUniforms.howAirLut, undefined);
      source.map = visit === 0 ? closed : open;
      const roomHook = variant.onBeforeCompile;
      room.bindActor(actor);
      assert.equal(variant.map, source.map); assert.equal(variant.onBeforeCompile, roomHook);
      room.releaseActor(); room.scene.remove(actor);
      assert.equal(actor.material, source); assert.equal(source.onBeforeCompile, originalHook);
      assert.equal(source.customProgramCacheKey(), originalKey); assert.equal(source.version, originalVersion);
      const returnedUniforms = compile(source);
      for (const name of ['howCrownField', 'howAirLut', 'howAOLocal']) assert.equal(returnedUniforms[name], outsideUniforms[name]);
      assert.equal(room.stats().actorMaterials.variants, 1); assert.equal(room.stats().actorMaterials.borrowers, 0);
    }
    room.bindActor(actor); room.scene.add(actor);
  } finally {
    room.dispose(); air.dispose(); ao.dispose(); shadows.dispose(); outdoor.dispose();
  }
  assert.equal(actor.material, source); assert.equal(variantDisposed, 1);
  assert.equal(sourceDisposed, 0); assert.equal(textureDisposed, 0);
  source.dispose(); open.dispose(); closed.dispose(); geometry.dispose();
});
