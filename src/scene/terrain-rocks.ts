import * as THREE from 'three';
import {ROCK_SCATTER} from '../content/rocks.ts';
import {planCampRocks} from '../world/rock-layout.ts';
import type {RockPlacement} from '../world/rock-layout.ts';
import type {Tree} from '../world/layout.ts';
import {heightAt} from '../world/surface.ts';
import {createRockGeometry} from './rock-geometry.ts';
import {applyGroundSurface} from './ground-surface.ts';
import type {RockKind, RockQuality} from './rock-geometry.ts';
import type {Resources} from './resources.ts';

type HeightSampler = (x: number, z: number) => number;
export type RockDebugMode = 'final' | 'wireframe' | 'normals' | 'habitat';
const up = new THREE.Vector3(0, 1, 0);

export function rockDebugMode(): RockDebugMode {
  if (typeof window === 'undefined') return 'final';
  const params = new URLSearchParams(window.location.search), requested = params.get('rockDebug');
  return params.has('inspect') && ['wireframe', 'normals', 'habitat'].includes(requested ?? '') ? requested as RockDebugMode : 'final';
}

/** The visible lower hull, terrain and collision envelope jointly determine the transform. */
export function seatTerrainRock(target: THREE.Object3D, geometry: THREE.BufferGeometry, p: RockPlacement, sample: HeightSampler) {
  const distance = Math.max(.2, p.radius * .65);
  const dx = (sample(p.x + distance, p.z) - sample(p.x - distance, p.z)) / (distance * 2);
  const dz = (sample(p.x, p.z + distance) - sample(p.x, p.z - distance)) / (distance * 2);
  const tilt = Math.min(.64, Math.atan(Math.hypot(dx, dz))), normal = new THREE.Vector3(-dx, 0, -dz);
  if (normal.lengthSq() < 1e-10) normal.copy(up);
  else normal.normalize().multiplyScalar(Math.sin(tilt)).setY(Math.cos(tilt));
  target.quaternion.setFromUnitVectors(up, normal).multiply(new THREE.Quaternion().setFromAxisAngle(up, p.yaw));
  target.position.set(0, 0, 0); target.scale.set(p.radius, p.height, p.radius * p.aspect); target.updateMatrix();
  const positions = geometry.getAttribute('position'), v = new THREE.Vector3();
  let footprint = 0;
  for (let i = 0; i < positions.count; i++) {
    v.fromBufferAttribute(positions, i).applyMatrix4(target.matrix); footprint = Math.max(footprint, Math.hypot(v.x, v.z));
  }
  // Inclining a tall stone must not move its visible side outside the authoritative obstacle.
  const limit = p.colliderRadius ?? p.radius;
  if (footprint > limit) {target.scale.multiplyScalar(limit / footprint); target.updateMatrix(); footprint = limit;}
  const bounds = geometry.boundingBox ?? (geometry.computeBoundingBox(), geometry.boundingBox!);
  const lowerBand = bounds.min.y + (bounds.max.y - bounds.min.y) * .34;
  const depth = Math.max(.018, p.height * .05), samples: {y: number; ground: number; lower: boolean}[] = [];
  let supportedY = Infinity, highestRelative = -Infinity;
  for (let i = 0; i < positions.count; i++) {
    v.fromBufferAttribute(positions, i).applyMatrix4(target.matrix);
    const ground = sample(p.x + v.x, p.z + v.z), lower = positions.getY(i) <= lowerBand;
    if (lower) supportedY = Math.min(supportedY, ground - v.y - depth);
    highestRelative = Math.max(highestRelative, v.y - ground);
    samples.push({y: v.y, ground, lower});
  }
  if (p.maxExposure !== undefined) {
    // Terrain grid edges can cross a rock face between its vertices. Include face
    // interiors so a shallow stone stays shallow across those terrain creases.
    const index = geometry.index, count = index?.count ?? positions.count;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const weights = [[.5, .5, 0], [0, .5, .5], [.5, 0, .5], [1 / 3, 1 / 3, 1 / 3]];
    for (let i = 0; i < count; i += 3) {
      a.fromBufferAttribute(positions, index ? index.getX(i) : i).applyMatrix4(target.matrix);
      b.fromBufferAttribute(positions, index ? index.getX(i + 1) : i + 1).applyMatrix4(target.matrix);
      c.fromBufferAttribute(positions, index ? index.getX(i + 2) : i + 2).applyMatrix4(target.matrix);
      for (const [wa, wb, wc] of weights) {
        v.copy(a).multiplyScalar(wa).addScaledVector(b, wb).addScaledVector(c, wc);
        const ground = sample(p.x + v.x, p.z + v.z);
        highestRelative = Math.max(highestRelative, v.y - ground);
        samples.push({y: v.y, ground, lower: false});
      }
    }
  }
  let y = Math.min(sample(p.x, p.z) - p.height * .12, supportedY);
  if (p.maxExposure !== undefined) y = Math.min(y, p.maxExposure - highestRelative);
  target.position.set(p.x, y, p.z); target.updateMatrix();
  const maxExposure = Math.max(...samples.map(v => v.y + y - v.ground));
  const lowerHullClearance = Math.max(...samples.filter(v => v.lower).map(v => v.y + y - v.ground));
  return {id: p.id, x: p.x, z: p.z, footprint, maxExposure, lowerHullClearance, tilt,
    capped: p.maxExposure !== undefined, colliderRadius: p.colliderRadius ?? null};
}

/** Shared immutable batches. Quality is chosen by physical size/region, never by a popping per-frame switch. */
export function createTerrainRockBatches(r: Resources, placements: readonly RockPlacement[], sample: HeightSampler,
  {name = 'terrain-aware-rocks', distant = false, debug = rockDebugMode(), seed = ROCK_SCATTER.seed, outerRiver = false}: {name?: string; distant?: boolean; debug?: RockDebugMode; seed?: number; outerRiver?: boolean} = {}) {
  const group = new THREE.Group(); group.name = name;
  const batches = new Map<string, {kind: RockKind; variant: number; quality: RockQuality; items: RockPlacement[]}>();
  for (const p of placements) {
    const quality = distant || p.radius < .28 ? 'far' : 'near', key = `${p.kind}:${p.variant}:${quality}`;
    if (!batches.has(key)) batches.set(key, {kind: p.kind, variant: p.variant, quality, items: []});
    batches.get(key)!.items.push(p);
  }
  const materials = new Map<RockKind, THREE.Material>(), dummy = new THREE.Object3D(), color = new THREE.Color();
  const grounding: ReturnType<typeof seatTerrainRock>[] = [];
  const roles: Record<string, number> = {}, byKind: Record<string, number> = {};
  let triangles = 0;
  for (const [key, batch] of batches) {
    const geometry = r.geometry(`terrain-rock:${key}`, () => createRockGeometry(batch.kind, batch.variant, batch.quality));
    if (!materials.has(batch.kind)) {
      const material = debug === 'normals' ? new THREE.MeshNormalMaterial() : new THREE.MeshStandardMaterial({
        color: debug === 'habitat' ? {field: '#a8b66a', talus: '#b38c68', river: '#749fa8'}[batch.kind] : ROCK_SCATTER.palette[batch.kind],
        roughness: batch.kind === 'river' ? .84 : .94, metalness: 0, vertexColors: debug !== 'habitat', wireframe: debug === 'wireframe',
      });
      if(material instanceof THREE.MeshStandardMaterial && (debug === 'final' || debug === 'wireframe'))
        applyGroundSurface(material,r,{kind:'stone',outerRiver});
      material.name = `terrain-rock-${batch.kind}-${debug}`; materials.set(batch.kind, r.own(material));
    }
    const mesh = r.own(new THREE.InstancedMesh(geometry, materials.get(batch.kind)!, batch.items.length));
    mesh.name = `${name}:${key}`;
    batch.items.forEach((p, i) => {
      grounding.push(seatTerrainRock(dummy, geometry, p, sample)); mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.setScalar(debug === 'final' || debug === 'wireframe' ? p.tint : 1));
      roles[p.role] = (roles[p.role] ?? 0) + 1; byKind[p.kind] = (byKind[p.kind] ?? 0) + 1;
    });
    mesh.userData.rockIds = batch.items.map(p => p.id);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.computeBoundingBox(); mesh.computeBoundingSphere();
    triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3 * mesh.count;
    group.add(mesh);
  }
  const stats = {seed, instances: placements.length, batches: batches.size, triangles, byKind, roles, debugMode: debug,
    maxInsetExposure: Math.max(0, ...grounding.filter(p => p.capped).map(p => p.maxExposure)),
    maximumLowerHullClearance: grounding.length ? Math.max(...grounding.map(p => p.lowerHullClearance)) : 0,
    maximumFootprintOverrun: Math.max(0, ...grounding.filter(p => p.colliderRadius !== null).map(p => p.footprint - p.colliderRadius!)),
  };
  group.userData.rocks = stats;
  return {group, stats: () => stats, placements, grounding};
}

export function createCampRocks(r: Resources, trees: readonly Tree[] = []) {
  return createTerrainRockBatches(r, planCampRocks(trees), heightAt);
}
