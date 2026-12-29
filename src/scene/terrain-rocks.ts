import * as THREE from 'three';
import {ROCK_SCATTER} from '../content/rocks.ts';
import {planCampRocks} from '../world/rock-layout.ts';
import type {RockPlacement} from '../world/rock-layout.ts';
import type {Tree} from '../world/layout.ts';
import {heightAt} from '../world/surface.ts';
import {createRockGeometry} from './rock-geometry.ts';
import {rockContactSamples} from './ground-rocks.ts';
import {applyGroundSurface} from './ground-surface.ts';
import {createRockContactAtlas} from './rock-contact.ts';
import {addRockContactTints} from './rock-contact-surface.ts';
import {createNearStoneView} from './near-stone-view.ts';
import type {RockContactCoverSampler} from './rock-contact-surface.ts';
import type {RockKind, RockQuality} from './rock-geometry.ts';
import type {Resources} from './resources.ts';

type HeightSampler = (x: number, z: number) => number;
export type RockDebugMode = 'final' | 'wireframe' | 'normals' | 'habitat';
const up = new THREE.Vector3(0, 1, 0);
const supportSamples = new WeakMap<THREE.BufferGeometry,{lowerBand:number;points:THREE.Vector3[]}>();

export function rockDebugMode(): RockDebugMode {
  if (typeof window === 'undefined') return 'final';
  if(!import.meta.env?.DEV)return 'final';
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
  let contact = supportSamples.get(geometry);
  if (!contact) {
    // Cache face interiors once per shared geometry, including the exact edge
    // where a face crosses the lower hull band. Vertices alone miss that rim.
    const points = rockContactSamples(geometry);
    const index = geometry.index, count = index?.count ?? positions.count;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < count; i += 3) {
      a.fromBufferAttribute(positions, index ? index.getX(i) : i);
      b.fromBufferAttribute(positions, index ? index.getX(i + 1) : i + 1);
      c.fromBufferAttribute(positions, index ? index.getX(i + 2) : i + 2);
      const vertices = [a, b, c], crossings: THREE.Vector3[] = [];
      for (let j = 0; j < 3; j++) {
        const from = vertices[j], to = vertices[(j + 1) % 3];
        if ((from.y - lowerBand) * (to.y - lowerBand) < 0)
          crossings.push(from.clone().lerp(to, (lowerBand - from.y) / (to.y - from.y)));
      }
      if (crossings.length === 2) for (let j = 0; j <= 6; j++) {
        const point = crossings[0].clone().lerp(crossings[1], j / 6);
        point.y = lowerBand; points.push(point);
      }
    }
    contact = {lowerBand, points}; supportSamples.set(geometry, contact);
  }
  const depth = Math.max(.018, p.height * .05), margin = .005;
  let supportedY = Infinity, highestRelative = -Infinity, highestLowerRelative = -Infinity;
  for (const point of contact.points) {
    v.copy(point).applyMatrix4(target.matrix);
    const relative = v.y - sample(p.x + v.x, p.z + v.z);
    highestRelative = Math.max(highestRelative, relative);
    if (point.y <= contact.lowerBand + 1e-8) {
      highestLowerRelative = Math.max(highestLowerRelative, relative);
      supportedY = Math.min(supportedY, -relative - depth - margin);
    }
  }
  if (p.maxExposure !== undefined) {
    // Refine only faces that cross a bend in the authoritative surface. A thin
    // gully can fall between a uniform grid's samples even when all vertices lie
    // underground. Scalar recursion reuses the three transform vectors below.
    const refine = (ax:number,ay:number,az:number,ah:number,bx:number,by:number,bz:number,bh:number,
      cx:number,cy:number,cz:number,ch:number,level:number):void => {
      const abx=(ax+bx)*.5,aby=(ay+by)*.5,abz=(az+bz)*.5,abh=sample(abx,abz);
      const bcx=(bx+cx)*.5,bcy=(by+cy)*.5,bcz=(bz+cz)*.5,bch=sample(bcx,bcz);
      const cax=(cx+ax)*.5,cay=(cy+ay)*.5,caz=(cz+az)*.5,cah=sample(cax,caz);
      const center=(ay+by+cy)/3-sample((ax+bx+cx)/3,(az+bz+cz)/3);
      highestRelative=Math.max(highestRelative,ay-ah,by-bh,cy-ch,aby-abh,bcy-bch,cay-cah,center);
      const error=Math.max(Math.abs(abh-(ah+bh)*.5),Math.abs(bch-(bh+ch)*.5),Math.abs(cah-(ch+ah)*.5),
        Math.abs(center-((ay-ah)+(by-bh)+(cy-ch))/3));
      if (error <= .001 || level >= 7) return;
      refine(ax,ay,az,ah,abx,aby,abz,abh,cax,cay,caz,cah,level+1);
      refine(abx,aby,abz,abh,bx,by,bz,bh,bcx,bcy,bcz,bch,level+1);
      refine(cax,cay,caz,cah,bcx,bcy,bcz,bch,cx,cy,cz,ch,level+1);
      refine(abx,aby,abz,abh,bcx,bcy,bcz,bch,cax,cay,caz,cah,level+1);
    };
    const index=geometry.index,count=index?.count??positions.count;
    const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
    for (let i=0;i<count;i+=3) {
      a.fromBufferAttribute(positions,index?index.getX(i):i).applyMatrix4(target.matrix);
      b.fromBufferAttribute(positions,index?index.getX(i+1):i+1).applyMatrix4(target.matrix);
      c.fromBufferAttribute(positions,index?index.getX(i+2):i+2).applyMatrix4(target.matrix);
      const ax=p.x+a.x,az=p.z+a.z,bx=p.x+b.x,bz=p.z+b.z,cx=p.x+c.x,cz=p.z+c.z;
      refine(ax,a.y,az,sample(ax,az),bx,b.y,bz,sample(bx,bz),cx,c.y,cz,sample(cx,cz),0);
    }
  }
  let y = Math.min(sample(p.x, p.z) - p.height * .12, supportedY);
  if (p.maxExposure !== undefined) y = Math.min(y, p.maxExposure - highestRelative - margin);
  target.position.set(p.x, y, p.z); target.updateMatrix();
  const maxExposure = highestRelative + y;
  const lowerHullClearance = highestLowerRelative + y;
  return {id: p.id, x: p.x, z: p.z, footprint, maxExposure, lowerHullClearance, tilt,
    capped: p.maxExposure !== undefined, colliderRadius: p.colliderRadius ?? null};
}

/** Shape quality belongs to the fixed roster, independent of near-detail visibility. */
export function createTerrainRockBatches(r: Resources, placements: readonly RockPlacement[], sample: HeightSampler,
  {name = 'terrain-aware-rocks', distant = false, debug = rockDebugMode(), seed = ROCK_SCATTER.seed, outerRiver = false,
    palette = ROCK_SCATTER.palette, contactCover, waterLevel, waterSlope, horizon = false}: {
    name?: string; distant?: boolean; debug?: RockDebugMode; seed?: number; outerRiver?: boolean; horizon?: boolean;
    palette?:Record<RockKind,string>;contactCover?:RockContactCoverSampler;waterLevel?:number;waterSlope?:number;
  } = {}) {
  const group = new THREE.Group(); group.name = name;
  const batches = new Map<string, {kind: RockKind; variant: number; quality: RockQuality; items: RockPlacement[]}>();
  for (const p of placements) {
    const quality = horizon ? 'horizon' : distant || p.radius < .28 ? 'far' : 'near', key = `${p.kind}:${p.variant}:${quality}`;
    if (!batches.has(key)) batches.set(key, {kind: p.kind, variant: p.variant, quality, items: []});
    batches.get(key)!.items.push(p);
  }
  const materials = new Map<RockKind, THREE.Material>(), dummy = new THREE.Object3D(), color = new THREE.Color();
  const meshes:THREE.InstancedMesh[]=[],detailRadii:number[][]=[],exposures:Float32Array[]=[],view=createNearStoneView(r);
  const grounding: ReturnType<typeof seatTerrainRock>[] = [];
  const roles: Record<string, number> = {}, byKind: Record<string, number> = {};
  let triangles = 0;
  for (const [key, batch] of batches) {
    const geometry = r.geometry(`terrain-rock:${key}`, () => createRockGeometry(batch.kind, batch.variant, batch.quality));
    if (!materials.has(batch.kind)) {
      const material = debug === 'normals' ? new THREE.MeshNormalMaterial() : new THREE.MeshStandardMaterial({
        color: debug === 'habitat' ? {field: '#a8b66a', talus: '#b38c68', river: '#749fa8'}[batch.kind] : palette[batch.kind],
        roughness: batch.kind === 'river' ? .84 : .94, metalness: 0, vertexColors: debug !== 'habitat', wireframe: debug === 'wireframe',
      });
      material.name = `terrain-rock-${batch.kind}-${debug}`; materials.set(batch.kind, r.own(material));
    }
    const mesh = r.own(new THREE.InstancedMesh(geometry, materials.get(batch.kind)!, batch.items.length));
    mesh.name = `${name}:${key}`;
    const radii:number[]=[],exposure=new Float32Array(batch.items.length);
    batch.items.forEach((p, i) => {
      const seated=seatTerrainRock(dummy,geometry,p,sample);
      grounding.push(seated);mesh.setMatrixAt(i,dummy.matrix);
      // Woodland scatter also labels its decorative stones as boulders.
      // A genuine collision radius or a bank silhouette always takes priority.
      const small=!distant&&!horizon&&!outerRiver&&p.colliderRadius===undefined
        &&(p.role!=='bank'||batch.quality==='far')&&p.radius<=.46&&seated.maxExposure<=ROCK_SCATTER.insetHeight;
      radii.push(small?p.radius:0);
      exposure[i]=Math.max(0,seated.maxExposure);
      mesh.setColorAt(i, color.setScalar(debug === 'final' || debug === 'wireframe' ? p.tint : 1));
      roles[p.role] = (roles[p.role] ?? 0) + 1; byKind[p.kind] = (byKind[p.kind] ?? 0) + 1;
    });
    mesh.userData.rockIds = batch.items.map(p => p.id);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.computeBoundingBox(); mesh.computeBoundingSphere();
    triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3 * mesh.count;
    group.add(mesh);meshes.push(mesh);detailRadii.push(radii);exposures.push(exposure);
  }
  const surfaced=debug==='final'||debug==='wireframe';
  const contact=surfaced&&!distant&&meshes.length?createRockContactAtlas(r,meshes.map(mesh=>({mesh,heightAt:sample}))):null;
  meshes.forEach((mesh,i)=>view.register(mesh,detailRadii[i],exposures[i],contact?.getBinding(mesh),
    contact?addRockContactTints(mesh,contactCover,source=>detailRadii[i][source]>0?exposures[i][source]:undefined):undefined));
  if(surfaced)for(const material of materials.values())if(material instanceof THREE.MeshStandardMaterial)
    applyGroundSurface(material,r,{kind:'stone',outerRiver,waterLevel,waterSlope,contactTexture:contact?.texture,
      stoneSinkActor:detailRadii.some(radii=>radii.some(radius=>radius>0))?view.sinkActor:undefined});
  const stats = {seed, instances: placements.length, batches: batches.size, triangles, byKind, roles, debugMode: debug,
    contact:contact?.stats()??null,
    maxInsetExposure: Math.max(0, ...grounding.filter(p => p.capped).map(p => p.maxExposure)),
    maximumLowerHullClearance: grounding.length ? Math.max(...grounding.map(p => p.lowerHullClearance)) : 0,
    maximumFootprintOverrun: Math.max(0, ...grounding.filter(p => p.colliderRadius !== null).map(p => p.footprint - p.colliderRadius!)),
  };
  group.userData.rocks = stats;
  return {group, stats: () => stats, placements, grounding,updateView:view.updateView};
}

export function createCampRocks(r: Resources, trees: readonly Tree[] = []) {
  return createTerrainRockBatches(r, planCampRocks(trees), heightAt);
}
