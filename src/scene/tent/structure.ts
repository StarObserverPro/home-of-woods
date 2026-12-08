import * as THREE from 'three';
import { TENT_JOINERY as J, TENT_SHAPE as S } from '../../content/tent.ts';
import type { Resources } from '../resources.ts';
import { mergeTentParts, tentRoofPoint, tentTube } from './geometry.ts';
import type { TentGround } from './grounding.ts';
import { tentCatenary, tentCatenaryGeometry } from './rigging.ts';
import { createTentTimber, tentTimberMaterial } from './timber.ts';

type Point = readonly [number, number, number];
type Timber = ReturnType<typeof createTentTimber>;
export type TentStructureState = { poles: boolean; ropes: boolean };

/** Construction datums own the frame, cloth ties and peg seats. Upgrade state
 * selects a frame on these same feet, rather than stacking a second A-frame. */
export function createTentStructure(r: Resources, ground?: TentGround) {
  const group = new THREE.Group(); group.name = 'tent:structure';
  const wood = tentTimberMaterial(r), ropeMaterial = r.material('#b49b6d', .95);
  const mesh = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Group = group) => {
    const part = new THREE.Mesh(r.own(geometry), material); part.name = name;
    part.castShadow = part.receiveShadow = true; part.userData.tentDynamicMaterial = true;
    parent.add(part); return part;
  };
  const feet = ([-1, 1] as const).flatMap(end => ([-1, 1] as const).map(side => {
    const x = side * J.footX, z = end * J.frameZ, groundY = ground?.(x, z) ?? .10 + J.footEmbed;
    return { id: `tent:foot:${side}:${end}`, side, end, groundY,
      point: [x, groundY - J.footEmbed, z] as Point, top: [-side * .045, J.ridgeY + .025, z] as Point };
  }));
  const wrap = (timber: Timber, t: number, target: THREE.Vector3, radius: number = J.ropeRadius) => {
    const section = timber.sectionAt(t), direction = target.clone().sub(section.center);
    const angle = Math.atan2(direction.dot(section.v), direction.dot(section.u));
    const point = timber.surfaceAt(t, angle, radius * .92);
    const points = Array.from({ length: 13 }, (_, i) =>
      timber.surfaceAt(t, angle + i / 12 * Math.PI * 2, radius * .92));
    const paths = [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, 'centripetal'), 12, radius, 4, false)];
    // A short tucked end, made from the same seat rather than a floating knot.
    paths.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([point,
      point.clone().addScaledVector(section.tangent, .06),
      point.clone().addScaledVector(section.tangent, .08).addScaledVector(direction.normalize(), .035)], false, 'centripetal'), 4, radius, 4, false));
    return { point, geometries: paths };
  };
  const makeFrame = (reinforced: boolean) => {
    const frame = new THREE.Group(); frame.name = reinforced ? 'tent:reinforced-frame' : 'tent:base-frame'; group.add(frame);
    const timbers = feet.map(foot => createTentTimber({ from: foot.point, to: foot.top,
      radius: reinforced ? J.reinforcedPoleRadius : J.poleRadius, seed: foot.id, detail: ground ? 'full' : 'low' }));
    const ridge = createTentTimber({ from: [0, J.ridgeY, -2.79], to: [0, J.ridgeY, 2.79],
      radius: J.ridgeRadius, seed: 'tent:ridge', detail: ground ? 'full' : 'low' });
    timbers.push(ridge);
    mesh(reinforced ? 'tent:reinforced-timber-frame' : 'tent:fixed-timber-frame',
      mergeTentParts(timbers.map(part => part.geometry)), wood, frame);
    const bindings: THREE.BufferGeometry[] = [];
    for (let i = 0; ground && i < feet.length; i++) {
      const foot = feet[i], other = new THREE.Vector3(0, J.ridgeY, -foot.end * J.frameZ);
      bindings.push(...wrap(timbers[i], .963, other, .014).geometries);
      // Sewn hem is held against the low end of each A-frame leg.
      const corner = tentRoofPoint(foot.side, 1, foot.end > 0 ? 1 : 0, ground);
      const seat = wrap(timbers[i], .025, corner, .012);
      bindings.push(...seat.geometries, tentTube([corner.toArray(),
        corner.clone().lerp(seat.point, .5).add(new THREE.Vector3(0, .02, 0)).toArray(), seat.point.toArray()], .012, 6));
    }
    if(bindings.length)mesh(reinforced ? 'tent:reinforced-lashings' : 'tent:base-lashings', mergeTentParts(bindings), ropeMaterial, frame);
    return { frame, ridge };
  };
  const base = makeFrame(false), reinforced = ground ? makeFrame(true) : null;
  if (reinforced) reinforced.frame.visible = false;

  const ropeRecords: { id: string; start: number[]; end: number[]; maxSag: number; length: number; minGroundClearance: number | null }[] = [];
  const stakeRecords: { id: string; groundY: number; tip: number[]; head: number[]; tie: number[] }[] = [];
  const addRope = (id: string, from: THREE.Vector3, to: THREE.Vector3, parent: THREE.Group, radius: number = J.ropeRadius) => {
    const profile = tentCatenary(from.toArray(), to.toArray(), { tensionRatio: J.guyTensionRatio, segments: 24 });
    const minGroundClearance = ground ? Math.min(...Array.from({ length: 65 }, (_, i) => {
      const p = profile.curve.getPoint(i / 64); return p.y - radius - ground(p.x, p.z);
    })) : null;
    ropeRecords.push({ id, start: from.toArray(), end: to.toArray(), maxSag: profile.maxSag,
      length: profile.length, minGroundClearance });
    return { geometry: tentCatenaryGeometry(from.toArray(), to.toArray(), radius,
      { tensionRatio: J.guyTensionRatio, segments: ground ? 20 : 12, radialSegments: ground ? 6 : 4 }), parent };
  };
  const stake = (id: string, x: number, z: number, away: THREE.Vector3, toward: THREE.Vector3) => {
    const groundY = ground?.(x, z) ?? 0;
    const axis = away.clone().setY(0).normalize();
    const tip = new THREE.Vector3(x, groundY - J.stakeEmbed, z).addScaledVector(axis, -J.stakeLean * .38);
    const head = new THREE.Vector3(x, groundY + J.stakeHeight, z).addScaledVector(axis, J.stakeLean * .62);
    const timber = createTentTimber({ from: tip.toArray(), to: head.toArray(), radius: J.stakeRadius, seed: id,
      kind: 'stake', detail: ground ? 'full' : 'low' });
    const binding = wrap(timber, timber.tieT, toward);
    stakeRecords.push({ id, groundY, tip: tip.toArray(), head: head.toArray(), tie: binding.point.toArray() });
    return { timber, binding };
  };

  // Rear ridge only: leave the entrance and its right-hand approach unobstructed.
  const rear = stake('tent:rear-peg', 0, J.rearStakeZ, new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, J.ridgeY, -2.75));
  mesh('tent:rear-wooden-peg', rear.timber.geometry, wood);
  const ridgeSeat = wrap(base.ridge, .014, rear.binding.point);
  const rearKnots = ground ? [...rear.binding.geometries, ...ridgeSeat.geometries]
    : [rear.binding.geometries[0], ridgeSeat.geometries[0]];
  if(!ground){rear.binding.geometries[1].dispose();ridgeSeat.geometries[1].dispose();}
  mesh('tent:rear-ridge-and-peg-knots', mergeTentParts(rearKnots), ropeMaterial);
  mesh('tent:ridge-guy-lines', addRope('tent:rear-guy', ridgeSeat.point, rear.binding.point, group).geometry, ropeMaterial);

  const guys = new THREE.Group(); guys.name = 'tent:corner-rigging'; guys.visible = false;
  if (ground) {
    group.add(guys);
    const stakes: THREE.BufferGeometry[] = [], bindings: THREE.BufferGeometry[] = [], lines: THREE.BufferGeometry[] = [];
    for (const foot of feet) {
      const along = foot.end > 0 ? 1 : 0;
      const cloth = tentRoofPoint(foot.side, J.guyAcross, along, ground);
      const outside = new THREE.Vector3(foot.side, -.23, foot.end * .12).normalize();
      const eye = cloth.clone().addScaledVector(outside, .13);
      const seamA = tentRoofPoint(foot.side, J.guyAcross - .020, along, ground);
      const seamB = tentRoofPoint(foot.side, J.guyAcross + .020, along, ground);
      // A doubled stitched tie leaves the actual pinned edge, and its outer eye
      // is the exact start point of the tensioned guy. Wind cannot detach it.
      bindings.push(tentTube([seamA.toArray(), seamA.clone().lerp(eye, .6).toArray(), eye.toArray(),
        seamB.clone().lerp(eye, .6).toArray(), seamB.toArray()], .025, 12));
      const peg = stake(`tent:corner-peg:${foot.side}:${foot.end}`, foot.side * J.stakeX, foot.end * J.stakeZ,
        new THREE.Vector3(foot.side, 0, foot.end * .10), eye);
      stakes.push(peg.timber.geometry); bindings.push(...peg.binding.geometries);
      lines.push(addRope(`tent:corner-guy:${foot.side}:${foot.end}`, eye, peg.binding.point, guys).geometry);
    }
    mesh('tent:four-profiled-corner-pegs', mergeTentParts(stakes), wood, guys);
    mesh('tent:corner-tie-loops-and-peg-knots', mergeTentParts(bindings), ropeMaterial, guys);
    mesh('tent:tensioned-corner-guys', mergeTentParts(lines), ropeMaterial, guys);
  }

  let state: TentStructureState = { poles: false, ropes: false };
  return {
    group, feet, stakes: stakeRecords, ropes: ropeRecords,
    setState(next: TentStructureState) {
      state = { poles: !!reinforced && next.poles, ropes: !!ground && next.ropes }; base.frame.visible = !next.poles || !reinforced;
      if (reinforced) reinforced.frame.visible = next.poles;
      guys.visible = !!ground && next.ropes;
    },
    stats: () => ({ grounded: !!ground, reinforced: state.poles, guysFitted: state.ropes,
      feet, stakes: stakeRecords.filter(s => state.ropes || s.id === 'tent:rear-peg'),
      ropes: ropeRecords.filter(s => state.ropes || s.id === 'tent:rear-guy') }),
  };
}
