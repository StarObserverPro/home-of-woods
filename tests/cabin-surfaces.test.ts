import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Resources } from '../src/scene/resources.ts';
import { createAmbientOcclusion } from '../src/scene/lighting/ambient-occlusion.ts';
import {
  cabinWoodCoordinates, cabinStoneCoordinates, cabinWoodMaterial, cabinStoneMaterial,
  cloneCabinSurfaceMaterial, setCabinSurfaceDebug,
} from '../src/scene/cabin/surface.ts';

function shaderFor(material: THREE.MeshStandardMaterial) {
  const shader = {
    uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  } as Parameters<THREE.Material['onBeforeCompile']>[0];
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

test('cabin grain retains component direction and scene-scale spacing through transform and batching', () => {
  const board = new THREE.BoxGeometry(.32, .24, 2.4).toNonIndexed();
  const originalPositions = Array.from(board.getAttribute('position').array);
  cabinWoodCoordinates(board, { axis: 'z', seed: 'door-jamb:west', units: 1.6 });
  const p = board.getAttribute('position'), n = board.getAttribute('normal');
  const grain = board.getAttribute('cabinCoord'), frame = board.getAttribute('cabinFrameNormal');
  assert.deepEqual(Array.from(p.array), originalPositions);
  for (let i = 0; i < p.count; i++) {
    assert.ok(Math.abs(grain.getX(i) - p.getZ(i) * 1.6) < 1e-6);
    assert.equal(frame.getX(i), n.getZ(i));
  }
  const grainBefore = Array.from(grain.array), frameBefore = Array.from(frame.array);
  board.rotateY(.91).rotateX(-.32).translate(9, 7, -11);
  const other = cabinWoodCoordinates(new THREE.BoxGeometry(.32, .24, 4.8).toNonIndexed(), { axis: 'z', seed: 'door-jamb:east', units: 1.6 });
  other.rotateZ(.44).translate(-3, 2, 8);
  const merged = mergeGeometries([board, other])!;
  assert.deepEqual(Array.from(merged.getAttribute('cabinCoord').array).slice(0, grainBefore.length), grainBefore);
  assert.deepEqual(Array.from(merged.getAttribute('cabinFrameNormal').array).slice(0, frameBefore.length), frameBefore);
  const longer = other.getAttribute('cabinPart');
  assert.ok(Math.abs(longer.getY(0) - board.getAttribute('cabinPart').getY(0) * 2) < 1e-6);
  assert.equal(longer.getZ(0), board.getAttribute('cabinPart').getZ(0));
  assert.notEqual(longer.getX(0), board.getAttribute('cabinPart').getX(0));
  board.dispose(); other.dispose(); merged.dispose();
});

test('masonry keeps vertical contact coordinates and deterministic seeds without changing the stone silhouette', () => {
  const a = new THREE.DodecahedronGeometry(.7, 0).scale(1.6, .65, 1.1), b = a.clone();
  const positions = Array.from(a.getAttribute('position').array);
  cabinStoneCoordinates(a, { seed: 'north-course:2:5', units: 1.6 });
  cabinStoneCoordinates(b, { seed: 'north-course:2:5', units: 1.6 });
  assert.deepEqual(Array.from(a.getAttribute('position').array), positions);
  assert.deepEqual(Array.from(a.getAttribute('cabinPart').array), Array.from(b.getAttribute('cabinPart').array));
  const coords = a.getAttribute('cabinCoord'), part = a.getAttribute('cabinPart');
  let lowest = Infinity;
  for (let i = 0; i < coords.count; i++) lowest = Math.min(lowest, coords.getY(i) + part.getZ(i));
  assert.ok(Math.abs(lowest) < 1e-6, 'lower-face moisture is relative to the actual stone bottom');
  assert.throws(() => cabinStoneCoordinates(b, { seed: 1, units: 0 }), /positive/);
  a.dispose(); b.dispose();
});

test('separate cutaway wall sections share the same grain at their seam', () => {
  const bounds = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(6, 3.2, .24));
  const lower = new THREE.BoxGeometry(6, .72, .24).translate(3, .36, .12);
  const upper = new THREE.BoxGeometry(6, 2.48, .24).translate(3, 1.96, .12);
  for (const part of [lower, upper]) cabinWoodCoordinates(part, { axis: 'x', seed: 'wall:north', bounds });
  const atSeam = (part: THREE.BufferGeometry) => {
    const position = part.getAttribute('position'), coord = part.getAttribute('cabinCoord'), data = part.getAttribute('cabinPart');
    const points = new Map<string, number[]>();
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getY(i) - .72) > 1e-6) continue;
      const key = `${position.getX(i).toFixed(4)}:${position.getZ(i).toFixed(4)}`;
      points.set(key, [coord.getX(i), coord.getY(i), coord.getZ(i), data.getX(i), data.getY(i), data.getZ(i), data.getW(i)]);
    }
    return points;
  };
  const a = atSeam(lower), b = atSeam(upper);
  assert.equal(a.size, 4); assert.equal(b.size, 4);
  for (const [key, values] of a) {
    const other = b.get(key)!;
    assert.ok(other);
    values.forEach((value, i) => assert.ok(Math.abs(value - other[i]) < 1e-6));
  }
  lower.dispose(); upper.dispose();
});

test('faded clones retain the cabin surface, compose with real AO, and remain owned by the correct scene', () => {
  const outside = new Resources(), inside = new Resources();
  const timber = cabinWoodMaterial(outside, '#977047', 'log');
  assert.equal(timber, cabinWoodMaterial(outside, '#977047', 'log'));
  assert.notEqual(timber, cabinWoodMaterial(outside, '#977047', 'deck'));
  const masonry = cabinStoneMaterial(outside, '#7a7c70');
  assert.notEqual(timber, masonry);
  const ao = createAmbientOcclusion(outside);
  ao.bindMaterial(timber);
  const outdoorShader = shaderFor(timber);
  assert.ok(outdoorShader.uniforms.cabinSurfaceDebug);
  assert.ok(outdoorShader.uniforms.howAOEnabled);
  const fade = timber.clone();
  fade.transparent = true;
  fade.opacity = .22;
  assert.equal(shaderFor(fade).uniforms.howAOEnabled, undefined, 'scene lighting rebinds to its own fade material');
  ao.bindMaterial(fade);
  const fadedShader = shaderFor(fade);
  assert.equal(fadedShader.uniforms.cabinSurfaceDebug, outdoorShader.uniforms.cabinSurfaceDebug);
  assert.equal(fadedShader.uniforms.howAOEnabled, outdoorShader.uniforms.howAOEnabled);
  const room = cloneCabinSurfaceMaterial(inside, timber);
  const roomShader = shaderFor(room);
  assert.ok(roomShader.uniforms.cabinSurfaceDebug);
  assert.equal(roomShader.uniforms.howAOEnabled, undefined);
  assert.notEqual(roomShader.uniforms.cabinSurfaceDebug, outdoorShader.uniforms.cabinSurfaceDebug);
  setCabinSurfaceDebug(timber, 'clay');
  assert.equal(fadedShader.uniforms.cabinSurfaceDebug.value, 5);
  assert.equal(roomShader.uniforms.cabinSurfaceDebug.value, 0);
  let timberDisposals = 0, fadeDisposals = 0, roomDisposals = 0;
  timber.addEventListener('dispose', () => timberDisposals++);
  fade.addEventListener('dispose', () => fadeDisposals++);
  room.addEventListener('dispose', () => roomDisposals++);
  ao.dispose();
  assert.ok(shaderFor(timber).uniforms.cabinSurfaceDebug);
  assert.equal(shaderFor(timber).uniforms.howAOEnabled, undefined);
  outside.dispose(); outside.dispose();
  assert.equal(timberDisposals, 1); assert.equal(fadeDisposals, 1); assert.equal(roomDisposals, 0);
  assert.throws(() => timber.clone(), /destroyed/);
  assert.throws(() => cabinStoneMaterial(outside, '#7a7c70'), /destroyed/);
  inside.dispose(); assert.equal(roomDisposals, 1);
});
