import * as THREE from 'three';
import { woodToneHash } from '../../content/wood-tones.ts';
import type { Resources } from '../resources.ts';
import { woodCoordinates, woodMaterial } from '../wood-grain.ts';

type Point = readonly [number, number, number];
export type TentTimberSpec = {
  from: Point; to: Point; radius: number; seed: string | number;
  kind?: 'pole' | 'stake';
  detail?: 'full' | 'low';
};
type Ring = { t: number; center: THREE.Vector3; tangent: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3; points: THREE.Vector3[] };
const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const mix = THREE.MathUtils.lerp;
const random = (seed: string | number, salt: string) => woodToneHash(`${seed}:${salt}`) / 4294967295;
const angularDistance = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** A single closed, ring-lofted piece. Local +Y runs from the buried/cut end
 * to the top end; only after its grain and end grain are assigned is it placed.
 * The same emitted rings supply the rope seats, including a stake's neck. */
export function createTentTimber(spec: TentTimberSpec) {
  const start = new THREE.Vector3(...spec.from), end = new THREE.Vector3(...spec.to);
  const delta = end.clone().sub(start), length = delta.length(), kind = spec.kind ?? 'pole';
  if (![...spec.from, ...spec.to, spec.radius].every(Number.isFinite) || length < 1e-5 || spec.radius <= 0)
    throw new Error('Tent timber needs two distinct finite endpoints and a positive radius');
  const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.clone().normalize());
  const detail = spec.detail ?? 'full', sides = detail === 'low' ? 8 : 10, phase = random(spec.seed, 'phase') * TAU;
  const knotT = .32 + random(spec.seed, 'knot-height') * .28;
  const knotAngle = random(spec.seed, 'knot-side') * TAU;
  const knotWidth = Math.min(.10, Math.max(.014, spec.radius * 1.3 / length));
  const knotAngularWidth = .11;
  const nearPole = detail === 'full' && kind === 'pole';
  const bend = Math.min(length * .035, spec.radius * (kind === 'stake' ? .42 : .78));
  const bendX = (random(spec.seed, 'bend-x') * 1.2 - .6) * bend;
  const bendZ = (random(spec.seed, 'bend-z') * 1.2 - .6) * bend;
  // Give near-view long timber a reliable silhouette change: independent
  // signed noise terms previously cancelled to almost a straight line.
  const nearBend = Math.min(length * .035, spec.radius * (1.03 + .20 * random(spec.seed, 'bend-scale')));
  const nearAngle = (random(spec.seed, 'bend-side') > .5 ? 0 : Math.PI)
    + (random(spec.seed, 'bend-plane') * 2 - 1) * .38;
  const kinkT = .37 + random(spec.seed, 'kink') * .28;
  const center = (t: number) => {
    // Broad growth curvature plus one shallow change of direction; the endpoints
    // remain construction datums rather than being displaced by random noise.
    const bow = Math.sin(Math.PI * t), elbow = t < kinkT ? t / kinkT : (1 - t) / (1 - kinkT);
    if (nearPole) {
      const alongBend = nearBend * (.65 * bow + .35 * elbow);
      const crossBend = nearBend * .10 * Math.sin(t * TAU);
      return new THREE.Vector3(Math.cos(nearAngle) * alongBend - Math.sin(nearAngle) * crossBend,
        t * length, Math.sin(nearAngle) * alongBend + Math.cos(nearAngle) * crossBend);
    }
    return new THREE.Vector3(bow * bendX + elbow * bend * .35,
      t * length, bow * bendZ + Math.sin(t * TAU) * bend * .16);
  };
  const bevelT = Math.min(.035, spec.radius * .24 / length);
  const stakeProfile: readonly Point[] = [
    [0, .07, 0], [.20, .78, 0], [.28, 1.0, 0], [.64, .91, 0],
    [.72, .90, 0], [.765, .74, 0], [.815, .74, 0], [.86, 1.02, 0],
    [.94, 1.10, 0], [.975, 1.08, 0], [1, .84, 0],
  ];
  const radiusScale = (t: number) => {
    if (kind === 'stake') {
      let i = 0;
      while (i < stakeProfile.length - 2 && t > stakeProfile[i + 1][0]) i++;
      const a = stakeProfile[i], b = stakeProfile[i + 1];
      return mix(a[1], b[1], (t - a[0]) / (b[0] - a[0]));
    }
    const endBevel = Math.min(1, t / bevelT, (1 - t) / bevelT);
    if (nearPole) {
      const growth = (.11 * Math.sin(t * TAU * 1.3 + phase) + .022 * Math.sin(t * TAU * 2.6 - phase)) * Math.sin(Math.PI * t);
      return (1 - .17 * t) * (.86 + .14 * endBevel) * (1 + growth);
    }
    return (1 - .11 * t) * (.86 + .14 * endBevel)
      * (1 + .055 * Math.sin(t * TAU * 1.3 + phase) + .025 * Math.sin(t * TAU * 2.6 - phase));
  };
  // The room silhouette retains its end bevels and bend, while a low-detail
  // stake still owns the pointed end, cord seat and battered head. Grain and
  // scars share the same material at both levels, independent of ring count.
  const samples = detail === 'low'
    ? kind === 'stake'
      ? [0, .28, .64, .765, .815, .94, .975, 1]
      : [0, bevelT, .22, kinkT, .67, .88, 1 - bevelT, 1]
    : kind === 'stake'
      ? stakeProfile.map(p => p[0])
      : [0, bevelT, .15, .30, .45, .60, .75, .90, 1 - bevelT, 1];
  if (detail === 'full') samples.push(knotT - knotWidth, knotT, knotT + knotWidth, kinkT);
  const times = [...new Set(samples.map(t => Math.round(clamp(t, 0, 1) * 1e6) / 1e6))].sort((a, b) => a - b);
  const rings: Ring[] = times.map(t => {
    const c = center(t), tangent = center(Math.min(1, t + 1e-4)).sub(center(Math.max(0, t - 1e-4))).normalize();
    const u = new THREE.Vector3(1, 0, 0).addScaledVector(tangent, -tangent.x).normalize();
    const v = tangent.clone().cross(u).normalize();
    const points = Array.from({ length: sides }, (_, i) => {
      const angle = i / sides * TAU;
      const oval = 1 + .085 * Math.cos(angle * 2 + phase) + .035 * Math.sin(angle * 3 - phase + t * 2);
      const knot = Math.exp(-(((t - knotT) / knotWidth) ** 2 + (angularDistance(angle, knotAngle) / .6) ** 2));
      // A branch scar swells the silhouette locally; no separate floating disc.
      const radius = spec.radius * radiusScale(t) * (oval + knot * .12);
      const point = c.clone().addScaledVector(u, Math.cos(angle) * radius).addScaledVector(v, Math.sin(angle) * radius);
      if (kind === 'stake' && t > .94) {
        // Uneven compressed/chipped top edge from repeated hammer blows. Its
        // cap shares these exact vertices, so the detail cannot leave a crack.
        const chip = .3 + .7 * random(spec.seed, `head-${i}`);
        point.addScaledVector(tangent, -spec.radius * .18 * chip * (t - .94) / .06);
      }
      return point;
    });
    return { t, center: c, tangent, u, v, points };
  });

  const vertices = rings.flatMap(ring => ring.points);
  const faces: number[][] = [];
  const faceUV: number[][][] = [];
  const faceKind: ('side' | 'end')[] = [];
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    faces.push([j * sides + i, j * sides + next, (j + 1) * sides + next, (j + 1) * sides + i]);
    faceUV.push([[i / sides, rings[j].t], [(i + 1) / sides, rings[j].t],
      [(i + 1) / sides, rings[j + 1].t], [i / sides, rings[j + 1].t]]);
    faceKind.push('side');
  }
  for (const top of [false, true]) {
    const ringIndex = top ? rings.length - 1 : 0, ring = rings[ringIndex], centerIndex = vertices.length;
    vertices.push(ring.center.clone());
    for (let i = 0; i < sides; i++) {
      const indices = top ? [i, (i + 1) % sides] : [(i + 1) % sides, i];
      faces.push([centerIndex, ringIndex * sides + indices[0], ringIndex * sides + indices[1]]);
      faceUV.push([[.5, .5], ...indices.map(index => [.5 + Math.cos(index / sides * TAU) * .5, .5 + Math.sin(index / sides * TAU) * .5])]);
      faceKind.push('end');
    }
  }
  const faceNormals = faces.map(face => vertices[face[1]].clone().sub(vertices[face[0]])
    .cross(vertices[face[2]].clone().sub(vertices[face[0]])).normalize());
  const adjacency = vertices.map(() => [] as number[]);
  faces.forEach((face, index) => face.forEach(vertex => adjacency[vertex].push(index)));
  const p: number[] = [], n: number[] = [], uv: number[] = [], colors: number[] = [], local: number[] = [], knots: number[] = [];
  const crease = Math.cos(THREE.MathUtils.degToRad(38));
  faces.forEach((face, faceIndex) => {
    for (let triangle = 1; triangle < face.length - 1; triangle++) for (const corner of [0, triangle, triangle + 1]) {
      const vertexIndex = face[corner], point = vertices[vertexIndex], normal = new THREE.Vector3();
      for (const neighbor of adjacency[vertexIndex]) {
        if (faceKind[faceIndex] === faceKind[neighbor] && faceNormals[neighbor].dot(faceNormals[faceIndex]) >= crease)
          normal.add(faceNormals[neighbor]);
      }
      normal.normalize(); p.push(...point.toArray()); n.push(...normal.toArray()); uv.push(...faceUV[faceIndex][corner]);
      const ringIndex = Math.min(rings.length - 1, Math.floor(vertexIndex / sides));
      const t = faceKind[faceIndex] === 'end' ? (point.y > length / 2 ? 1 : 0) : rings[ringIndex].t;
      const angle = faceKind[faceIndex] === 'side' ? faceUV[faceIndex][corner][0] : 0;
      const weather = .91 + .095 * Math.cos(angle * TAU + phase) + .04 * Math.sin(t * 9 + phase);
      const cut = faceKind[faceIndex] === 'end' ? 1.19 : kind === 'stake' && t < .28 ? 1.06 : 1;
      const groundStain = kind === 'stake' ? 1 - .20 * (1 - THREE.MathUtils.smoothstep(t, .18, .45)) : 1;
      colors.push(weather * cut * groundStain * 1.025, weather * cut * groundStain, weather * cut * groundStain * .96);
      local.push(t, angle, faceKind[faceIndex] === 'end' ? 1 : 0);
      knots.push(knotT, knotAngle / TAU, knotWidth, knotAngularWidth);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('tentWoodLocal', new THREE.Float32BufferAttribute(local, 3));
  geometry.setAttribute('tentWoodKnot', new THREE.Float32BufferAttribute(knots, 4));
  woodCoordinates(geometry, 'round-board', 'y', spec.seed, i =>
    local[i * 3 + 2] ? kind === 'stake' && local[i * 3] > .5 ? 'split' : 'cut' : 'weathered');
  geometry.applyQuaternion(rotation); geometry.translate(...spec.from);
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  geometry.userData.timber = { kind, detail, seed: spec.seed, from: [...spec.from], to: [...spec.to], radius: spec.radius,
    radialSegments: sides, sections: rings.length, triangles: p.length / 9 };

  const worldPoint = (point: THREE.Vector3) => point.applyQuaternion(rotation).add(start);
  const interval = (value: number) => {
    const t = clamp(value, 0, 1); let lower = 0;
    while (lower < rings.length - 2 && t > rings[lower + 1].t) lower++;
    return { lower, fraction: (t - rings[lower].t) / (rings[lower + 1].t - rings[lower].t) };
  };
  const sectionAt = (t: number) => {
    const { lower, fraction } = interval(t), a = rings[lower], b = rings[lower + 1];
    const center = worldPoint(a.center.clone().lerp(b.center, fraction));
    const tangent = a.tangent.clone().lerp(b.tangent, fraction).normalize().applyQuaternion(rotation);
    const u = a.u.clone().lerp(b.u, fraction).normalize().applyQuaternion(rotation), v = tangent.clone().cross(u).normalize();
    const radius = mix(a.points[0].distanceTo(a.center), b.points[0].distanceTo(b.center), fraction);
    return { center, tangent, u, v, radius };
  };
  const surfaceAt = (t: number, angle: number, clearance = 0) => {
    const { lower, fraction } = interval(t), around = ((angle / TAU % 1) + 1) % 1 * sides;
    const side = Math.floor(around), next = (side + 1) % sides, across = around - side;
    const a = rings[lower].points[side], b = rings[lower].points[next], c = rings[lower + 1].points[next], d = rings[lower + 1].points[side];
    // Match the two emitted triangles, not an ideal circular cylinder or a
    // bilinear patch that floats slightly above a non-planar loft quad.
    const point = across >= fraction
      ? a.clone().multiplyScalar(1 - across).addScaledVector(b, across - fraction).addScaledVector(c, fraction)
      : a.clone().multiplyScalar(1 - fraction).addScaledVector(c, across).addScaledVector(d, fraction - across);
    const c0 = rings[lower].center.clone().lerp(rings[lower + 1].center, fraction);
    if (clearance) point.addScaledVector(point.clone().sub(c0).normalize(), clearance);
    return worldPoint(point);
  };
  const toward = (t: number, target: THREE.Vector3 | Point, clearance = 0) => {
    const section = sectionAt(t), point = target instanceof THREE.Vector3 ? target : new THREE.Vector3(...target);
    const direction = point.clone().sub(section.center);
    return surfaceAt(t, Math.atan2(direction.dot(section.v), direction.dot(section.u)), clearance);
  };
  return { geometry, sectionAt, surfaceAt, toward,
    design: { verts: vertices.map(vertex => worldPoint(vertex.clone()).toArray()), faces },
    tieT: kind === 'stake' ? .79 : .5 };
}

const materialCache = new WeakMap<Resources, THREE.MeshStandardMaterial>();
/** Reuse the game's filtered grain/wood-tone shader. The extra broad oval scar
 * bends that same grain and couples its pigment to roughness; no extra texture
 * or draw pass is introduced. One material is shared by every tent pole/stake. */
export function tentTimberMaterial(resources: Resources) {
  if (resources.disposed) throw new Error('Resource owner destroyed');
  const existing = materialCache.get(resources); if (existing) return existing;
  const source = woodMaterial(resources, '#ad8b62', .88, true), compileWood = source.onBeforeCompile;
  const woodProgramKey = source.customProgramCacheKey();
  const material = resources.own(source.clone());
  material.name = 'tent-seasoned-timber'; material.userData.proceduralWood = true;
  material.onBeforeCompile = (shader, renderer) => {
    compileWood.call(material, shader, renderer);
    shader.vertexShader = 'attribute vec3 tentWoodLocal; attribute vec4 tentWoodKnot; varying vec3 vTentWoodLocal; varying vec4 vTentWoodKnot;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvTentWoodLocal=tentWoodLocal;vTentWoodKnot=tentWoodKnot;');
    shader.fragmentShader = `varying vec3 vTentWoodLocal; varying vec4 vTentWoodKnot;
vec2 howTentKnotDelta(){
  float around=fract(vTentWoodLocal.y-vTentWoodKnot.y+.5)-.5;
  return vec2((vTentWoodLocal.x-vTentWoodKnot.x)/vTentWoodKnot.z,around/vTentWoodKnot.w);
}
float howTentKnotCoverage(float viewDistance){
  vec2 delta=howTentKnotDelta();
  float footprint=max(length(dFdx(delta)),length(dFdy(delta)));
  float distanceFade=1.-smoothstep(22.,42.,viewDistance);
  return (1.-smoothstep(.35,1.4,footprint))*(1.-vTentWoodLocal.z)*distanceFade;
}
float howTentGrainWarp(float viewDistance){
  vec2 delta=howTentKnotDelta();
  return .035*delta.y*exp(-dot(delta,delta)*.65)*howTentKnotCoverage(viewDistance);
}
float howTentScar(float viewDistance){
  float radius=length(howTentKnotDelta());
  float core=exp(-radius*radius*7.);
  float rim=smoothstep(.42,.62,radius)*(1.-smoothstep(.78,1.03,radius));
  return (.24*core+.14*rim)*howTentKnotCoverage(viewDistance);
}
` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('vec2 howWoodUV=vHowWood.xy;',
      'vec2 howWoodUV=vHowWood.xy+vec2(0.,howTentGrainWarp(length(vViewPosition)));');
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\nif(howWoodDebug<3.5) diffuseColor.rgb*=1.-howTentScar(length(vViewPosition));');
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>',
      '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+howTentScar(length(vViewPosition))*.22,0.,1.);');
  };
  material.customProgramCacheKey = () => `${woodProgramKey}:tent-scar-v1`;
  materialCache.set(resources, material); return material;
}
