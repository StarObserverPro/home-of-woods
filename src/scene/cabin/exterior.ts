import * as THREE from 'three';
import { CABIN_DETAIL } from '../../content/cabin-detail.ts';
import { CABIN_EXTERIOR } from '../../content/cabin.ts';
import { CABIN } from '../../content/world.ts';
import { heightAt } from '../../world/surface.ts';
import type { Resources } from '../resources.ts';
import {
  cabinRandom, cabinSeed, createCabinLogGeometry, createCabinStoneGeometry,
  createCabinStringerGeometry, createCabinTimberGeometry,
} from './geometry.ts';
import type { CabinAxis, CabinSize } from './geometry.ts';
import { cabinStoneCoordinates, cabinStoneMaterial, cabinWoodCoordinates, cabinWoodMaterial } from './surface.ts';

type Triple = [number, number, number];
type Rotation = [number, number, number, number];
type Kind = 'log' | 'timber' | 'stone' | 'mortar' | 'recess' | 'stringer';
type WoodFinish = 'log' | 'weathered' | 'sawn' | 'deck';
export type CabinPartPlan = {
  name: string; kind: Kind; role: string; size: Triple; position: Triple;
  quaternion: Rotation; scale: Triple; axis: CabinAxis; color: string; seed: number;
  finish?: WoodFinish; flatTop?: boolean; course?: number;
  groundSamples?: { x: number; z: number; height: number }[];
  contour?: [number, number][];
};
export type CabinDetailPlan = {
  version: 1; seed: number; parts: CabinPartPlan[];
  stairs: { top: number; innerZ: number; outerZ: number; underside: number; treadNames: string[] }[];
  groundDatum: number;
};
type PlanOptions = { seed?: number; groundAt?: (x: number, z: number) => number };
const identity: Rotation = [0, 0, 0, 1];

function longest(size: CabinSize): CabinAxis { return (['x', 'y', 'z'] as const)[size.indexOf(Math.max(...size))]; }
function kindFor(name: string): Kind {
  if (/^(back_log|side_log|front_left|front_right)/.test(name)) return 'log';
  if (/^(door_shadow|window_recess)/.test(name)) return 'recess';
  return 'timber';
}

/** The source retains the authored apertures, roof bays, rafter joints, and repair part names. */
export function createCabinDetailPlan(source: THREE.Object3D, options: PlanOptions = {}): CabinDetailPlan {
  const seed = options.seed ?? CABIN_DETAIL.seed, ground = options.groundAt ?? heightAt;
  const groundDatum = ground(CABIN.x, CABIN.z), { scale, yaw } = CABIN_EXTERIOR;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const groundLocal = (x: number, z: number) => (ground(CABIN.x + (c * x + s * z) * scale, CABIN.z + (-s * x + c * z) * scale) - groundDatum) / scale;
  const plan: CabinDetailPlan = { version: 1, seed, parts: [], stairs: [], groundDatum };
  const add = (name: string, kind: Kind, size: Triple, position: Triple, color: string, extras: Partial<CabinPartPlan> = {}) => {
    const part: CabinPartPlan = {
      name, kind, role: kind, size, position, quaternion: [...identity], scale: [1, 1, 1],
      axis: longest(size), color, seed: cabinSeed(`${seed}:${name}`), ...extras,
    };
    plan.parts.push(part); return part;
  };
  source.updateWorldMatrix(true, true);
  source.traverse(object => {
    if (!(object instanceof THREE.Mesh) || /^(stone_foundation|wood_floor|porch_step)/.test(object.name)) return;
    const box = new THREE.Box3().setFromBufferAttribute(object.geometry.getAttribute('position') as THREE.BufferAttribute);
    const size = box.getSize(new THREE.Vector3()), localCenter = box.getCenter(new THREE.Vector3());
    const position = localCenter.applyMatrix4(object.matrixWorld), rotation = new THREE.Quaternion(), objectScale = new THREE.Vector3();
    object.matrixWorld.decompose(new THREE.Vector3(), rotation, objectScale);
    const kind = kindFor(object.name);
    const color = kind === 'recess' ? '#354438' : kind === 'log'
      ? (cabinRandom(cabinSeed(object.name), 1) > .55 ? '#a0825d' : '#927252')
      : object.name.startsWith('roof_board') ? '#9e7952' : '#b18b5f';
    const part = add(object.name, kind, size.toArray() as Triple, position.toArray() as Triple, color, {
      quaternion: rotation.toArray() as Rotation, scale: objectScale.toArray() as Triple,
      finish: kind === 'log' ? 'log' : 'sawn', role: object.name.replace(/[._]?\d+$/, ''),
    });
    if (kind !== 'log') return;
    const course = Math.round((position.y - CABIN_DETAIL.logs.firstCenter) / CABIN_DETAIL.logs.coursePitch);
    part.course = course;
    // Alternating corner ownership exposes end grain without interpenetrating two complete logs.
    // The receiving course terminates at the inner flank of the crossing member.
    const fullX = course % 2 === 0;
    if (object.name.startsWith('side_log')) {
      part.size[2] = 2 * (fullX ? CABIN_DETAIL.logs.frontInnerZ : CABIN_DETAIL.logs.cornerTailZ);
      part.position[2] = 0; part.axis = 'z';
    } else {
      const extent = fullX ? CABIN_DETAIL.logs.cornerTailX : CABIN_DETAIL.logs.sideInnerX;
      const originalLo = position.x - size.x / 2, originalHi = position.x + size.x / 2;
      const lo = object.name.startsWith('front_right') ? originalLo : -extent;
      const hi = object.name.startsWith('front_left') ? originalHi : extent;
      part.size[0] = hi - lo; part.position[0] = (hi + lo) / 2; part.axis = 'x';
    }
    if (course < 6) {
      const seam = [...part.size] as Triple, at = [...part.position] as Triple;
      const lengthAxis = part.axis === 'x' ? 0 : 2;
      const commonHalfSpan = part.axis === 'x' ? CABIN_DETAIL.logs.sideInnerX : CABIN_DETAIL.logs.frontInnerZ;
      // Chinking belongs to the wall shared by adjoining courses, not the free log tails.
      // Intersecting with this particular member also retains the open doorway intervals.
      const lo = Math.max(-commonHalfSpan, part.position[lengthAxis] - part.size[lengthAxis] / 2) + .015;
      const hi = Math.min(commonHalfSpan, part.position[lengthAxis] + part.size[lengthAxis] / 2) - .015;
      seam[lengthAxis] = hi - lo; at[lengthAxis] = (lo + hi) / 2;
      seam[1] = .067; at[1] += CABIN_DETAIL.logs.coursePitch / 2;
      seam[part.axis === 'x' ? 2 : 0] *= .40;
      add(`chinking-${object.name}`, 'mortar', seam, at, '#756a56', { role: 'log-joint' });
    }
  });

  // Retain the original floor datum and a closed structural subfloor beneath the board joints.
  add('wood_floor', 'timber', [8.8, .175, 6.4], [0, .6125, 0], '#80694c', { role: 'floor-base', finish: 'sawn', flatTop: true });
  const rows = 17, pitch = 6.4 / rows;
  for (let row = 0; row < rows; row++) {
    const split = row % 2 ? -1.55 : 1.05;
    const spans = [[-4.4, split], [split, 4.4]];
    spans.forEach(([lo, hi], section) => add(`wood_floor${String(row * 2 + section + 1).padStart(3, '0')}`, 'timber',
      [hi - lo - .009, .075, pitch - .009], [(lo + hi) / 2, .7375, -3.2 + (row + .5) * pitch], '#9b815d',
      { role: 'floor-board', axis: 'x', finish: 'deck', flatTop: true }));
  }
  // Fill the old gap between the deck edge at 3.2 and the doorway datum at 3.35.
  add('door_threshold', 'timber', [2.2, .10, .25], [-.6, .725, 3.30], '#aa8960', { role: 'threshold', axis: 'x', finish: 'deck', flatTop: true });

  const F = CABIN_DETAIL.foundation;
  add('stone_foundation', 'mortar', [9.2 - .28, .59, 6.8 - .28], [0, .225, 0], '#62675a', { role: 'foundation-core' });
  let stoneIndex = 0;
  for (let course = 0; course < 2; course++) for (const side of ['front', 'back', 'left', 'right'] as const) {
    const alongX = side === 'front' || side === 'back', outerSign = side === 'front' || side === 'right' ? 1 : -1;
    const cornerOwner = alongX ? course === 0 : course === 1;
    const half = (alongX ? F.halfWidth : F.halfDepth) - (cornerOwner ? 0 : F.stoneDepth);
    const sideSeed = cabinSeed(`${seed}:${course}:${side}`), divisions = Math.round(half * 2 / .92), pitch = half * 2 / divisions;
    const cuts = [-half];
    for (let i = 1; i < divisions; i++) cuts.push(-half + (i + (cabinRandom(sideSeed, i) - .5) * .28) * pitch);
    cuts.push(half);
    for (let i = 0; i < cuts.length - 1; i++) {
      const lo = cuts[i], hi = cuts[i + 1], along = (lo + hi) / 2;
      const outer = outerSign * (alongX ? F.halfDepth : F.halfWidth);
      const samples = [lo + .04, along, hi - .04].map(a => {
        const x = alongX ? a : outer, z = alongX ? outer : a;
        return { x, z, height: groundLocal(x, z) };
      });
      const bottom = course === 0 ? Math.min(...samples.map(p => p.height)) - F.embed : F.course + F.joint / 2;
      const top = course === 0 ? F.course - F.joint / 2 : F.top;
      if (bottom > top - .04) continue;
      const depth = F.stoneDepth - F.joint;
      const size: Triple = alongX ? [hi - lo - F.joint, top - bottom, depth] : [depth, top - bottom, hi - lo - F.joint];
      const p: Triple = alongX ? [along, (bottom + top) / 2, outer - outerSign * F.stoneDepth / 2]
        : [outer - outerSign * F.stoneDepth / 2, (bottom + top) / 2, along];
      const colors = ['#8e9180', '#7f8576', '#9b9b87'];
      add(`stone_foundation${String(++stoneIndex).padStart(3, '0')}`, 'stone', size, p, colors[(i + course + (alongX ? 0 : 1)) % colors.length],
        { role: cornerOwner && (i === 0 || i === cuts.length - 2) ? 'foundation-quoin' : 'foundation-stone', course, groundSamples: samples });
    }
  }

  const T = CABIN_DETAIL.stairs;
  for (let step = 0; step < T.count; step++) {
    const top = (step + 1) * T.rise, outerZ = T.outerZ - step * T.going, innerZ = outerZ - T.going;
    const underside = top - T.treadThickness, names: string[] = [];
    const boardDepth = (T.going - T.boardGap) / 2;
    for (let board = 0; board < 2; board++) {
      const name = `porch_step${step}_${board}`; names.push(name);
      // The outer board carries the worn nosing; its top stays on the same tread plane.
      const extra = board === 1 ? T.nosing : 0;
      add(name, 'timber', [T.width, T.treadThickness, boardDepth + extra],
        [T.centerX, top - T.treadThickness / 2, innerZ + boardDepth / 2 + board * (boardDepth + T.boardGap) + extra / 2], '#9f815a',
        { role: 'stair-tread', axis: 'x', finish: 'deck', flatTop: true });
    }
    plan.stairs.push({ top, innerZ, outerZ, underside, treadNames: names });
  }
  const contour: [number, number][] = [];
  for (let step = T.count - 1; step >= 0; step--) {
    const tread = plan.stairs[step];
    contour.push([tread.innerZ, tread.underside], [tread.outerZ, tread.underside]);
  }
  contour.push([T.outerZ, .025], [T.outerZ - T.going, .025], [T.innerZ, .20]);
  for (const [index, dx] of T.stringerOffsets.entries()) {
    add(`porch_stringer${index}`, 'stringer', [T.stringerWidth, .60, T.outerZ - T.innerZ], [T.centerX + dx, 0, 0], '#806548',
      { role: 'stair-stringer', axis: 'z', finish: 'sawn', contour });
    const x = T.centerX + dx, z = T.outerZ - .27, groundY = groundLocal(x, z);
    const bottom = groundY - .10, top = .025;
    add(`porch_footing${index}`, 'stone', [.42, top - bottom, .55], [x, (bottom + top) / 2, z], '#888c7b',
      { role: 'stair-footing', groundSamples: [{ x, z, height: groundY }] });
  }
  // A rear cross member transfers the two stringers into the sill/stone foundation.
  add('porch_header', 'timber', [2.12, .24, .20], [T.centerX, .42, T.innerZ + .075], '#806548', { role: 'stair-header', axis: 'x', finish: 'sawn' });
  return plan;
}

/** Original procedural replacement of the exterior kit; no state, navigation, or renderer ownership. */
export function createDetailedCabin(resources: Resources, source: THREE.Object3D, options: PlanOptions = {}): THREE.Group {
  const plan = createCabinDetailPlan(source, options), root = new THREE.Group();
  root.name = 'cabin';
  let triangles = 0;
  const trianglesByRole: Record<string, number> = {};
  for (const part of plan.parts) {
    let geometry: THREE.BufferGeometry, material: THREE.Material;
    if (part.kind === 'log' || part.kind === 'timber' || part.kind === 'stringer') {
      geometry = part.kind === 'log' ? createCabinLogGeometry(part.size, { seed: part.seed, axis: part.axis })
        : part.kind === 'stringer' ? createCabinStringerGeometry(part.size[0], part.contour!)
          : createCabinTimberGeometry(part.size, { ...CABIN_DETAIL.timber, seed: part.seed, axis: part.axis, flatTop: part.flatTop });
      cabinWoodCoordinates(geometry, { axis: part.axis, seed: part.seed, units: CABIN_EXTERIOR.scale });
      material = cabinWoodMaterial(resources, part.color, part.finish ?? 'weathered');
    } else if (part.kind === 'stone') {
      geometry = createCabinStoneGeometry(part.size, part.seed);
      cabinStoneCoordinates(geometry, { seed: part.seed, units: CABIN_EXTERIOR.scale });
      material = cabinStoneMaterial(resources, part.color);
    } else {
      geometry = new THREE.BoxGeometry(...part.size);
      material = resources.material(part.color, part.kind === 'recess' ? .93 : .97);
    }
    const mesh = new THREE.Mesh(resources.own(geometry), material);
    mesh.name = part.name; mesh.position.set(...part.position); mesh.quaternion.set(...part.quaternion); mesh.scale.set(...part.scale);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.cabinPart = { role: part.role, kind: part.kind, seed: part.seed, course: part.course };
    root.add(mesh);
    const count = geometry.index ? geometry.index.count / 3 : geometry.getAttribute('position').count / 3;
    triangles += count;
    trianglesByRole[part.role] = (trianglesByRole[part.role] ?? 0) + count;
  }
  root.userData.cabinPlan = plan;
  root.userData.cabinDetail = {
    seed: plan.seed,
    metrics: {
      parts: plan.parts.length, triangles, trianglesByRole,
      logs: plan.parts.filter(p => p.kind === 'log').length,
      foundationStones: plan.parts.filter(p => p.role.startsWith('foundation-') && p.kind === 'stone').length,
      treads: plan.stairs.length, treadBoards: plan.parts.filter(p => p.role === 'stair-tread').length,
      stringers: plan.parts.filter(p => p.kind === 'stringer').length,
      localRiser: CABIN_DETAIL.stairs.rise, worldRiser: CABIN_DETAIL.stairs.rise * CABIN_EXTERIOR.scale,
      materialSlots: new Set(root.children.filter((p): p is THREE.Mesh => p instanceof THREE.Mesh).map(p => (p.material as THREE.Material).uuid)).size,
    },
    construction: 'hewn-log-courses / bedded-fieldstone / supported-four-tread-stair',
    groundDatum: plan.groundDatum,
  };
  return root;
}
