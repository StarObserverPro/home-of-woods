import * as THREE from 'three';
import { WORLD } from '../content/world.ts';
import { WATER_BUDGET } from '../content/scene-props.ts';
import { riverX } from '../world/river.ts';
import type { Resources } from './resources.ts';
import { sampleCreekWave, CREEK_WAVE_GLSL, type CreekDebugMode } from './creek-surface.ts';

/** These are the existing nine river stones, with stable placement and identity. */
export const RAPID_GROUPS = [{ z: 36, offset: -1.1 }, { z: 54, offset: .7 }, { z: 77, offset: -.8 }] as const;
export const RAPID_ROCKS = RAPID_GROUPS.flatMap((group, cluster) => [0, 1, 2].map(member => {
  const z = group.z + (member - 1) * 1.4;
  return { id: cluster * 3 + member, z, x: riverX(z) + group.offset + (member - 1) * 1.2,
    width: .6 + member * .18, height: .65, length: .95, yaw: (cluster * 3 + member) * 1.7 };
}));

const DROP_COUNT = WATER_BUDGET.splashCount;
const TAU = Math.PI * 2;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 91.7) * 43758.5453; return x - Math.floor(x); };

export function creekDirection(z: number, span = .01) {
  const slope = (riverX(z + span) - riverX(z - span)) / (span * 2);
  const length = Math.hypot(slope, 1);
  return { x: slope / length, z: 1 / length };
}

type Waterline = { x: number; z: number }[];
type FoamVertex = { x: number; z: number; lift: number };

/** Intersect the actual transformed stone triangles with the mean water plane. */
export function stoneWaterline(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): Waterline {
  const p = geometry.getAttribute('position'), index = geometry.index;
  const points: Waterline = [], unique = new Set<string>();
  const count = index?.count ?? p.count;
  for (let i = 0; i < count; i += 3) {
    const triangle = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(p, index ? index.getX(i + j) : i + j).applyMatrix4(matrix));
    for (let j = 0; j < 3; j++) {
      const a = triangle[j], b = triangle[(j + 1) % 3];
      if ((a.y - WORLD.waterY) * (b.y - WORLD.waterY) > 0 || Math.abs(b.y - a.y) < 1e-8) continue;
      const t = (WORLD.waterY - a.y) / (b.y - a.y);
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      const key = `${x.toFixed(6)}:${z.toFixed(6)}`;
      if (!unique.has(key)) { unique.add(key); points.push({ x, z }); }
    }
  }
  const center = points.reduce((sum, p) => ({ x: sum.x + p.x / points.length, z: sum.z + p.z / points.length }), { x: 0, z: 0 });
  return points.sort((a, b) => Math.atan2(a.z - center.z, a.x - center.x) - Math.atan2(b.z - center.z, b.x - center.x));
}

function radialContact(points: Waterline, x: number, z: number, nx: number, nz: number) {
  let radius = Infinity;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const ex = b.x - a.x, ez = b.z - a.z, ax = a.x - x, az = a.z - z;
    const cross = nx * ez - nz * ex;
    if (Math.abs(cross) < 1e-8) continue;
    const t = (ax * ez - az * ex) / cross, u = (ax * nz - az * nx) / cross;
    if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) radius = Math.min(radius, t);
  }
  return Number.isFinite(radius) ? radius : .45;
}

const foamVertexShader = `
uniform float time;
attribute vec4 foamField;
varying vec4 vFoam;
${CREEK_WAVE_GLSL}
void main() {
  vFoam = foamField;
  vec4 world = modelMatrix * vec4(position, 1.0);
  world.y += creekMacro(world.xz).x;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
const foamFragmentShader = `
uniform float time, day, debugMode;
varying vec4 vFoam;
float hash21(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise21(vec2 p) {
  vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x), mix(hash21(i+vec2(0,1)),hash21(i+1.),f.x),f.y);
}
void main() {
  // Breakup is advected by the same positive downstream flow as the wakes.
  vec2 p=vec2(vFoam.x*7.2, (vFoam.y-time*(.85+.18*vFoam.w))*2.8)+vFoam.w*17.;
  float patches=noise21(p*.72)*.65+noise21(p*1.71+8.3)*.35;
  float footprint=max(length(dFdx(p)),length(dFdy(p)));
  float detail=1.-smoothstep(.3,1.3,footprint);
  float bubbles=noise21(p*3.2+2.7);
  float density=clamp(vFoam.z,0.,1.);
  // Lose coverage downstream instead of spreading a translucent grey sheet.
  // Fine cells can open all the way to water; subpixel cells converge to coverage.
  float edge=max(.018,fwidth(patches)*.75);
  float threshold=mix(.78,.44,sqrt(density));
  float islands=smoothstep(threshold-edge,threshold+edge,patches);
  float cellEdge=max(.025,fwidth(bubbles));
  float cells=mix(.66,smoothstep(.38-cellEdge,.58+cellEdge,bubbles),detail);
  float alpha=.78*islands*cells*smoothstep(0.,.12,density);
  if(alpha<.008)discard;
  vec3 color=mix(vec3(.10,.19,.22),vec3(.78,.91,.86),day);
  color*=.84+.16*bubbles;
  if(debugMode>.5)color=vec3(1.);
  gl_FragColor=vec4(color,alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** One joined foam draw and one reusable droplet batch; no per-frame GPU allocation. */
export function createCreekRapids(r: Resources) {
  const group = new THREE.Group(); group.name = 'stone-coupled-creek-rapids';
  const rockGeometry = r.geometry('r5-stream-rock', () => new THREE.IcosahedronGeometry(1, 0));
  const rocks = r.own(new THREE.InstancedMesh(rockGeometry, r.material('#647b79', .86), RAPID_ROCKS.length));
  rocks.name = 'nine-existing-rapid-stones'; rocks.receiveShadow = true;
  const transform = new THREE.Object3D();
  const profiles = RAPID_ROCKS.map((rock, i) => {
    transform.position.set(rock.x, WORLD.waterY - .15, rock.z);
    transform.rotation.set(.2, rock.yaw, .1); transform.scale.set(rock.width, rock.height, rock.length); transform.updateMatrix();
    rocks.setMatrixAt(i, transform.matrix);
    return stoneWaterline(rockGeometry, transform.matrix);
  });
  group.add(rocks);

  const positions: number[] = [], fields: number[] = [], indices: number[] = [], vertices: FoamVertex[] = [];
  function vertex(x: number, z: number, lift: number, lateral: number, downstream: number, mask: number, seed: number) {
    const bank = clamp01((WORLD.riverHalfWidth - Math.abs(x - riverX(z)) - .03) / .35);
    vertices.push({ x, z, lift }); positions.push(x, WORLD.waterY + lift, z); fields.push(lateral, downstream, mask * bank, seed);
  }
  function quad(a: number, b: number, c: number, d: number) { indices.push(a, c, b, b, c, d); }
  RAPID_ROCKS.forEach((rock, ri) => {
    const direction = creekDirection(rock.z), nx = direction.z, nz = -direction.x, seed = hash(ri + 1);
    // A thin, curved collar starts at the actual stone/water intersection. It is
    // strongest on the upstream shoulder; it is never a full white circular rim.
    let start = vertices.length;
    const steps = 40, bands = 4;
    for (let a = 0; a <= steps; a++) {
      const angle = a / steps * TAU, ox = Math.cos(angle), oz = Math.sin(angle);
      const radius = radialContact(profiles[ri], rock.x, rock.z, ox, oz);
      const front = Math.max(0, -(ox * direction.x + oz * direction.z));
      const width = .11 + front * .19 + .035 * Math.sin(angle * 3 + ri);
      for (let band = 0; band <= bands; band++) {
        const t = band / bands, distance = radius * .97 + width * t;
        const mask = Math.sin(Math.PI * t) * (.10 + .90 * front);
        vertex(rock.x + ox * distance, rock.z + oz * distance, .018 + front * Math.sin(Math.PI * t) * .075,
          (ox * nx + oz * nz) * distance, (ox * direction.x + oz * direction.z) * distance, mask, seed);
      }
    }
    for (let a = 0; a < steps; a++) for (let b = 0; b < bands; b++) {
      const p = start + a * (bands + 1) + b; quad(p, p + 1, p + bands + 1, p + bands + 2);
    }
    // Two shoulder strands merge into a broken widening lee. The whole patch
    // fades to zero at its boundary and moves with the local bent river track.
    start = vertices.length;
    const rows = 22, cols = 12, length = 2.8 + seed * 1.5;
    for (let j = 0; j <= rows; j++) {
      const progress = j / rows, distance = .3 + progress * length;
      const z = rock.z + distance * direction.z;
      const local = creekDirection(z, 1.2), normal = { x: local.z, z: -local.x };
      const centerX = riverX(z) + rock.x - riverX(rock.z);
      const radius = radialContact(profiles[ri], rock.x, rock.z, nx, nz);
      const halfWidth = radius + .18 + progress * .30;
      for (let k = 0; k <= cols; k++) {
        const cross = k / cols * 2 - 1, lateral = cross * halfWidth;
        const shoulder = Math.exp(-Math.pow((Math.abs(cross) - (.60 - progress * .38)) / (.17 + progress * .22), 2));
        const fade = clamp01(progress * 5) * Math.pow(1 - progress, 1.5);
        const mask = Math.pow(Math.max(0, 1 - cross * cross), 1.5) * (.04 + .96 * shoulder) * fade * .96;
        vertex(centerX + normal.x * lateral, z + normal.z * lateral, .021,
          lateral, distance, mask, seed);
      }
    }
    for (let j = 0; j < rows; j++) for (let k = 0; k < cols; k++) {
      const p = start + j * (cols + 1) + k; quad(p, p + 1, p + cols + 1, p + cols + 2);
    }
  });
  const foamGeometry = r.own(new THREE.BufferGeometry());
  foamGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  foamGeometry.setAttribute('foamField', new THREE.Float32BufferAttribute(fields, 4)); foamGeometry.setIndex(indices);
  foamGeometry.computeBoundingBox(); foamGeometry.boundingBox!.expandByScalar(.15); foamGeometry.computeBoundingSphere(); foamGeometry.boundingSphere!.radius += .15;
  const foamMaterial = r.own(new THREE.ShaderMaterial({ name: 'advected-stone-foam', vertexShader: foamVertexShader, fragmentShader: foamFragmentShader,
    uniforms: { time: { value: 0 }, day: { value: 1 }, debugMode: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  const foam = new THREE.Mesh(foamGeometry, foamMaterial); foam.name = 'waterline-collars-and-lee-foam'; group.add(foam);
  const sprayMaterial = r.own(new THREE.MeshStandardMaterial({ name: 'small-translucent-water-drops', color: '#a5d4d4', roughness: .10,
    metalness: 0, transparent: true, opacity: .46, depthWrite: false }));
  const spray = r.own(new THREE.InstancedMesh(r.geometry('creek-rounded-drops', () => new THREE.SphereGeometry(1, 7, 5)), sprayMaterial, DROP_COUNT));
  spray.instanceMatrix.setUsage(THREE.DynamicDrawUsage); spray.name = 'rock-shoulder-spray'; group.add(spray);
  const emitters = Array.from({ length: DROP_COUNT }, (_, i) => {
    const ri = i % RAPID_ROCKS.length, rock = RAPID_ROCKS[ri], direction = creekDirection(rock.z);
    const side = hash(i * 3 + 12) < .5 ? -1 : 1;
    const nx = direction.z * side, nz = -direction.x * side;
    const ox = nx * .86 - direction.x * .51, oz = nz * .86 - direction.z * .51;
    const radius = radialContact(profiles[ri], rock.x, rock.z, ox, oz);
    return { rock: ri, x: rock.x + ox * (radius + .025), z: rock.z + oz * (radius + .025),
      vx: ox * (.35 + hash(i + 81) * .35) + direction.x * .7,
      vz: oz * (.35 + hash(i + 81) * .35) + direction.z * .7,
      life: .48 + hash(i + 27) * .3, phase: hash(i + 42), radius: (.017 + hash(i + 17) * .018) * .68 };
  });
  const dropUp = new THREE.Vector3(0, 1, 0), dropVelocity = new THREE.Vector3();
  let time = 0, mode: CreekDebugMode = 'final';
  function update(seconds: number, day: number) {
    time = seconds; foamMaterial.uniforms.time.value = seconds; foamMaterial.uniforms.day.value = day;
    for (let i = 0; i < emitters.length; i++) {
      const e = emitters[i], phase = (seconds / e.life + e.phase) % 1, age = phase * e.life;
      const x = e.x + e.vx * age, z = e.z + e.vz * age;
      const height = .5 * 4.8 * e.life * e.life * phase * (1 - phase);
      const envelope = Math.min(1, phase * 12, (1 - phase) * 10);
      transform.position.set(x, WORLD.waterY + sampleCreekWave(x, z, seconds).height + .018 + height, z);
      const verticalSpeed = 2.4 * e.life * (1 - 2 * phase);
      dropVelocity.set(e.vx, verticalSpeed, e.vz).normalize();
      transform.quaternion.setFromUnitVectors(dropUp, dropVelocity);
      const radius = e.radius * Math.max(.001, envelope);
      transform.scale.set(radius, radius * (1 + Math.min(.8, Math.abs(verticalSpeed) * .5)), radius); transform.updateMatrix();
      spray.setMatrixAt(i, transform.matrix);
    }
    spray.instanceMatrix.needsUpdate = true;
    if (!spray.boundingSphere) { spray.computeBoundingSphere(); spray.boundingSphere!.radius += 2; }
  }
  update(0, 1);
  return { group, update,
    setDebugMode(value: CreekDebugMode) { mode = value; foam.visible = value === 'final' || value === 'foam'; spray.visible = value === 'final'; foamMaterial.uniforms.debugMode.value = value === 'foam' ? 1 : 0; },
    stats: () => ({ rocks: rocks.count, spray: spray.count, foam: 1, foamTriangles: indices.length / 3,
      foamVertices: vertices.length, emitters: emitters.length, contactPoints: profiles.map(p => p.length), visualTime: time, debugMode: mode,
      simulation: 'authored-stone-wakes', extraRenderTargets: 0 }),
  };
}
