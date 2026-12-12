import * as THREE from 'three';
import { WORLD } from '../content/world.ts';
import { WATER_BUDGET } from '../content/scene-props.ts';
import { CREEK_FOAM, CREEK_FOAM_CLUSTER } from '../content/creek-foam.ts';
import { riverX } from '../world/river.ts';
import {heightAt} from '../world/surface.ts';
import type { Resources } from './resources.ts';
import { sampleCreekWave, CREEK_WAVE_GLSL, type CreekDebugMode } from './creek-surface.ts';
import {createRockGeometry} from './rock-geometry.ts';
import {createStoneSurface} from './ground-surface.ts';
import {clipCreekFoam,creekDropSweepIsWet,creekRockSupportY} from './creek-wet-region.ts';
import {buildCreekFoamFlow,sampleFoamPacket} from './creek-foam-flow.ts';
import {CREEK_FOAM_CLUSTER_GLSL} from './creek-foam-shape.ts';
import type {WaterTier} from './creek-visibility.ts';

/** These are the existing nine river stones, with stable placement and identity. */
export const RAPID_GROUPS = [{ z: 36, offset: -1.1 }, { z: 54, offset: .7 }, { z: 77, offset: -.8 }] as const;
export const RAPID_ROCKS = RAPID_GROUPS.flatMap((group, cluster) => [0, 1, 2].map(member => {
  const z = group.z + (member - 1) * 1.4;
  return { id: cluster * 3 + member, z, x: riverX(z) + group.offset + (member - 1) * 1.2,
    width: .6 + member * .18, height: .65, length: .95, yaw: (cluster * 3 + member) * 1.7 };
}));

const DROP_COUNT = WATER_BUDGET.splashCount;
const TAU = Math.PI * 2;
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 91.7) * 43758.5453; return x - Math.floor(x); };

export function creekDirection(z: number, span = .01) {
  const slope = (riverX(z + span) - riverX(z - span)) / (span * 2);
  const length = Math.hypot(slope, 1);
  return { x: slope / length, z: 1 / length };
}

type Waterline = { x: number; z: number }[];
type FoamVertex = { x: number; z: number; lift: number };
type FoamPoint = FoamVertex & {field: number[]; flow: number[]};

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
attribute vec4 foamFlow;
attribute float streamDepth;
attribute vec2 streamDepthGradient;
varying vec4 vFoam;
varying vec4 vFlow;
${CREEK_WAVE_GLSL}
void main() {
  vFoam = foamField;
  vFlow = foamFlow;
  vec4 world = modelMatrix * vec4(position, 1.0);
  world.y += creekMacro(world.xz,streamDepth,streamDepthGradient).x;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
const foamFragmentShader = `
uniform float time, day, debugMode;
varying vec4 vFoam;
varying vec4 vFlow;
float hash21(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise21(vec2 p) {
  vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x), mix(hash21(i+vec2(0,1)),hash21(i+1.),f.x),f.y);
}
${CREEK_FOAM_CLUSTER_GLSL}
void main() {
  float alpha, tint;
  if(vFlow.y>0.) {
    // Boundary emission at (time - travelTime) solves transport along the
    // actual curved path. A complete raft moves; its surface does not shimmer.
    float emitted=(time+vFlow.w-vFlow.x)/vFlow.z;
    float local=(fract(emitted)-.5)/${CREEK_FOAM.pulseHalfWidth};
    vec2 packet=vec2(vFoam.x,local);
    vec2 footprint=max(fwidth(packet),vec2(.0001));
    float raftMask=foamClusterCoverage(packet,vFoam.w,floor(emitted),footprint);
    float progress=vFlow.x/vFlow.y;
    float ageFade=smoothstep(0.,${CREEK_FOAM.birthSeconds},vFlow.x)*exp(-progress*${CREEK_FOAM.decay})
      *(1.-smoothstep(${CREEK_FOAM.fadeStart},1.,progress));
    alpha=${CREEK_FOAM.peakAlpha}*raftMask*ageFade;
    tint=.94+.06*cos(local*2.+vFoam.w*6.);
  } else {
    // Only the thin impact collar stays attached to the rock. Broad, fixed
    // breakup keeps it clay-like; moving foam belongs to the paths above.
    vec2 p=vec2(vFoam.x*5.,vFoam.y*4.)+vFoam.w*17.;
    float patches=noise21(p);
    float edge=max(.035,fwidth(patches)*.75), density=clamp(vFoam.z,0.,1.);
    float islands=smoothstep(.55-edge,.67+edge,patches+.18*sqrt(density));
    alpha=.58*islands*smoothstep(0.,.16,density);
    tint=.92+.08*patches;
  }
  if(alpha<.008)discard;
  vec3 color=mix(vec3(.10,.19,.22),vec3(.78,.91,.86),day);
  color*=tint;
  if(debugMode>.5)color=vec3(1.);
  gl_FragColor=vec4(color,alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** One joined foam draw and one reusable droplet batch; no per-frame GPU allocation. */
export function createCreekRapids(r: Resources) {
  const group = new THREE.Group(); group.name = 'stone-coupled-creek-rapids';
  const rockGeometry = r.geometry('r5-stream-rock', () => createRockGeometry('river',1));
  const rocks = r.own(new THREE.InstancedMesh(rockGeometry, createStoneSurface(r,'#647b79',true), RAPID_ROCKS.length));
  rocks.name = 'nine-existing-rapid-stones'; rocks.castShadow = true; rocks.receiveShadow = true;
  const transform = new THREE.Object3D();
  const profiles = RAPID_ROCKS.map((rock, i) => {
    transform.position.set(rock.x, 0, rock.z);
    transform.rotation.set(.2, rock.yaw, .1); transform.scale.set(rock.width, rock.height, rock.length); transform.updateMatrix();
    const positions=rockGeometry.getAttribute('position'),index=rockGeometry.index,triangles=[];
    for(let j=0;j<(index?.count??positions.count);j+=3)triangles.push([0,1,2].map(k=>
      new THREE.Vector3().fromBufferAttribute(positions,index?index.getX(j+k):j+k).applyMatrix4(transform.matrix)));
    transform.position.y=creekRockSupportY(triangles,WORLD.waterY-.15);transform.updateMatrix();
    rocks.setMatrixAt(i, transform.matrix);
    return stoneWaterline(rockGeometry, transform.matrix);
  });
  const contacts=profiles.map(points=>({
    x:points.reduce((sum,p)=>sum+p.x,0)/Math.max(1,points.length),
    z:points.reduce((sum,p)=>sum+p.z,0)/Math.max(1,points.length),
    wet:points.length>=3&&points.some(p=>heightAt(p.x,p.z)<WORLD.waterY-.03),
  }));
  group.add(rocks);

  const fields: number[] = [], flows: number[] = [], indices: number[] = [], vertices: FoamVertex[] = [];
  const ranges:{end:number;minTier:2|3;start:number;count:number;box:THREE.Box3}[]=[];
  const recordRange=(minTier:2|3)=>ranges.push({end:indices.length,minTier,start:0,count:0,box:new THREE.Box3()});
  function vertex(x: number, z: number, lift: number, lateral: number, downstream: number, mask: number, seed: number,
    flow: readonly number[] = [0,0,0,0]) {
    // The final bed-plane clipping below owns the shore, including wider bends.
    vertices.push({ x, z, lift }); fields.push(lateral, downstream, mask, seed); flows.push(...flow);
  }
  function quad(a: number, b: number, c: number, d: number) { indices.push(a, c, b, b, c, d); }
  RAPID_ROCKS.forEach((_rock, ri) => {
    const contact=contacts[ri];if(!contact.wet)return;
    const direction = creekDirection(contact.z), nx = direction.z, nz = -direction.x, seed = hash(ri + 1);
    // A thin, curved collar starts at the actual stone/water intersection. It is
    // strongest on the upstream shoulder; it is never a full white circular rim.
    const start = vertices.length;
    const steps = 40, bands = 4;
    for (let a = 0; a <= steps; a++) {
      const angle = a / steps * TAU, ox = Math.cos(angle), oz = Math.sin(angle);
      const radius = radialContact(profiles[ri], contact.x, contact.z, ox, oz);
      const front = Math.max(0, -(ox * direction.x + oz * direction.z));
      const width = .11 + front * .19 + .035 * Math.sin(angle * 3 + ri);
      for (let band = 0; band <= bands; band++) {
        const t = band / bands, distance = radius * .97 + width * t;
        const mask = Math.sin(Math.PI * t) * (.10 + .90 * front);
        vertex(contact.x + ox * distance, contact.z + oz * distance, .018 + front * Math.sin(Math.PI * t) * .075,
          (ox * nx + oz * nz) * distance, (ox * direction.x + oz * direction.z) * distance, mask, seed);
      }
    }
    for (let a = 0; a < steps; a++) for (let b = 0; b < bands; b++) {
      const p = start + a * (bands + 1) + b; quad(p, p + 1, p + bands + 1, p + bands + 2);
    }
    recordRange(3);
  });
  const transport=buildCreekFoamFlow(profiles.map((waterline,id)=>({id,waterline})));
  const leeRocks=new Set<number>();
  for(const path of transport.paths){
    const start=vertices.length;
    path.points.forEach((point,j)=>{
      const before=path.points[Math.max(0,j-1)],after=path.points[Math.min(path.points.length-1,j+1)];
      const dx=after.x-before.x,dz=after.z-before.z,length=Math.hypot(dx,dz);
      for(const across of [-1,0,1])vertex(point.x+dz/length*point.width*across,point.z-dx/length*point.width*across,.021,
        across,point.distance,1,path.seed,[point.distance/path.speed,path.life,path.period,path.phase]);
    });
    for(let j=0;j<path.points.length-1;j++)for(let k=0;k<2;k++){
      const p=start+j*3+k;quad(p,p+1,p+3,p+4);
    }
    // W2 retains just one transported lee path per contributing rock.
    recordRange(leeRocks.has(path.rock)?3:2);leeRocks.add(path.rock);
  }
  const wetPositions: number[] = [], wetFields: number[] = [], wetFlows: number[] = [], wetDepths: number[] = [], wetGradients: number[] = [], wetIndices: number[] = [];
  const wetVertices = new Map<string,number>();
  const interpolateFoam = (a: FoamPoint, b: FoamPoint, t: number): FoamPoint => ({
    x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, lift: a.lift + (b.lift - a.lift) * t,
    field: a.field.map((value,j) => value + (b.field[j] - value) * t),
    flow: a.flow.map((value,j) => value + (b.flow[j] - value) * t),
  });
  let rangeIndex=0;
  const extent=new THREE.Vector3();
  for(let i=0;i<indices.length;i+=3){
    while(i>=ranges[rangeIndex].end)rangeIndex++;
    const range=ranges[rangeIndex];
    const triangle = indices.slice(i,i+3).map(index => ({...vertices[index],field:fields.slice(index*4,index*4+4),flow:flows.slice(index*4,index*4+4)}));
    for(const piece of clipCreekFoam(triangle,interpolateFoam)) for(let j=1;j<piece.vertices.length-1;j++){
      const [a,b,c]=[piece.vertices[0],piece.vertices[j],piece.vertices[j+1]];
      if((b.z-a.z)*(c.x-a.x)-(b.x-a.x)*(c.z-a.z)<=1e-8)continue;
      for(const index of [0,j,j+1]){
        const p=piece.vertices[index];
        // Share only identical submitted attributes; depth-gradient creases and
        // independent wake fields keep separate vertices at the same position.
        const key=[p.x,WORLD.waterY+p.lift,p.z,...p.field,...p.flow,piece.depths[index],...piece.depthGradient].map(Math.fround).join(',');
        let vertex=wetVertices.get(key);
        if(vertex===undefined){
          vertex=wetDepths.length;wetVertices.set(key,vertex);
          wetPositions.push(p.x,WORLD.waterY+p.lift,p.z);wetFields.push(...p.field);wetFlows.push(...p.flow);
          wetDepths.push(piece.depths[index]);wetGradients.push(...piece.depthGradient);
        }
        wetIndices.push(vertex);
        if(!range.count)range.start=wetIndices.length-1;
        range.count++;range.box.expandByPoint(extent.set(p.x,WORLD.waterY+p.lift,p.z));
      }
    }
  }
  const foamGeometry = r.own(new THREE.BufferGeometry());
  foamGeometry.setAttribute('position', new THREE.Float32BufferAttribute(wetPositions, 3));
  foamGeometry.setAttribute('foamField', new THREE.Float32BufferAttribute(wetFields, 4));
  foamGeometry.setAttribute('foamFlow', new THREE.Float32BufferAttribute(wetFlows, 4));
  foamGeometry.setAttribute('streamDepth',new THREE.Float32BufferAttribute(wetDepths,1));
  foamGeometry.setAttribute('streamDepthGradient',new THREE.Float32BufferAttribute(wetGradients,2));
  foamGeometry.setIndex(wetIndices);
  for(const range of ranges)range.box.expandByScalar(.055);
  const foamIndex=foamGeometry.index!.setUsage(THREE.DynamicDrawUsage),sourceIndices=foamIndex.array.slice();
  foamGeometry.computeBoundingBox(); foamGeometry.boundingBox!.expandByScalar(.15); foamGeometry.computeBoundingSphere(); foamGeometry.boundingSphere!.radius += .15;
  const foamMaterial = r.own(new THREE.ShaderMaterial({ name: 'transported-stone-foam', vertexShader: foamVertexShader, fragmentShader: foamFragmentShader,
    uniforms: { time: { value: 0 }, day: { value: 1 }, debugMode: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  const foam = new THREE.Mesh(foamGeometry, foamMaterial); foam.name = 'waterline-collars-and-lee-foam'; foam.renderOrder=2; group.add(foam);
  const sprayMaterial = r.own(new THREE.MeshStandardMaterial({ name: 'small-translucent-water-drops', color: '#a5d4d4', roughness: .10,
    metalness: 0, transparent: true, opacity: .46, depthWrite: false }));
  const spray = r.own(new THREE.InstancedMesh(r.geometry('creek-rounded-drops', () => new THREE.SphereGeometry(1, 7, 5)), sprayMaterial, DROP_COUNT));
  spray.instanceMatrix.setUsage(THREE.DynamicDrawUsage); spray.name = 'rock-shoulder-spray'; spray.renderOrder=3; group.add(spray);
  const emitters = Array.from({ length: DROP_COUNT }, (_, i) => {
    const ri = i % RAPID_ROCKS.length, contact=contacts[ri];if(!contact.wet)return null;
    const direction = creekDirection(contact.z);
    const side = hash(i * 3 + 12) < .5 ? -1 : 1;
    const nx = direction.z * side, nz = -direction.x * side;
    const ox = nx * .86 - direction.x * .51, oz = nz * .86 - direction.z * .51;
    const radius = radialContact(profiles[ri], contact.x, contact.z, ox, oz);
    if(heightAt(contact.x+ox*radius,contact.z+oz*radius)>WORLD.waterY-.03)return null;
    return { rock: ri, x: contact.x + ox * (radius + .025), z: contact.z + oz * (radius + .025),
      vx: ox * (.35 + hash(i + 81) * .35) + direction.x * .7,
      vz: oz * (.35 + hash(i + 81) * .35) + direction.z * .7,
      life: .48 + hash(i + 27) * .3, phase: hash(i + 42), radius: (.017 + hash(i + 17) * .018) * .68 };
  }).filter(e=>e!==null).filter(e=>creekDropSweepIsWet(e.x,e.z,e.vx*e.life,e.vz*e.life,e.radius*1.8));
  spray.count=emitters.length;
  const sweeps=emitters.map(e=>new THREE.Box3().setFromPoints([
    new THREE.Vector3(e.x,WORLD.waterY-.06,e.z),
    new THREE.Vector3(e.x+e.vx*e.life,WORLD.waterY+.08+.6*e.life*e.life,e.z+e.vz*e.life),
  ]).expandByScalar(e.radius*1.8));
  const dropUp = new THREE.Vector3(0, 1, 0), dropVelocity = new THREE.Vector3();
  let time = 0, mode: CreekDebugMode = 'final';
  const active:number[]=[],next:number[]=[];
  let sprayTime=NaN,foamMask=-1;
  const work={foamUpdates:0,sprayWrites:0,sprayUploadBytes:0,foamIndexUploadBytes:0};
  function update(seconds: number, day: number, tier?:(box:THREE.Box3)=>WaterTier, dormant=false) {
    work.foamUpdates=work.sprayWrites=work.sprayUploadBytes=work.foamIndexUploadBytes=0;
    if(dormant){
      foam.visible=spray.visible=false;spray.count=0;
      return work;
    }
    let mask=0;
    if(mode==='final'||mode==='foam')for(let i=0;i<ranges.length;i++){
      const range=ranges[i];
      if(range.count && (!tier||tier(range.box)>=range.minTier))mask|=1<<i;
    }
    foam.visible=mask!==0;
    // Inspector seeks also set the hidden foam clock in normal/crest views.
    if(!foam.visible&&mode!=='final'){
      time=seconds;foamMaterial.uniforms.time.value=seconds;foamMaterial.uniforms.day.value=day;
    }
    if(foam.visible){
      if(foamMask!==mask){
        let offset=0;
        for(let i=0;i<ranges.length;i++)if(mask&(1<<i)){
          const {start,count}=ranges[i];
          foamIndex.array.set(sourceIndices.subarray(start,start+count),offset);offset+=count;
        }
        foamGeometry.setDrawRange(0,offset);
        foamIndex.clearUpdateRanges();foamIndex.addUpdateRange(0,offset);foamIndex.needsUpdate=true;
        work.foamIndexUploadBytes=offset*foamIndex.array.BYTES_PER_ELEMENT;
        foamMask=mask;
      }
      if(time!==seconds)work.foamUpdates++;
      time=seconds;foamMaterial.uniforms.time.value=seconds;foamMaterial.uniforms.day.value=day;
    }
    next.length=0;
    if(mode==='final')for(let i=0;i<emitters.length;i++)if(!tier || tier(sweeps[i])===3)next.push(i);
    spray.count=next.length;spray.visible=next.length>0;
    if(!spray.visible || (sprayTime===seconds&&next.length===active.length&&next.every((id,i)=>id===active[i])))return work;
    sprayTime=seconds;active.length=0;
    for (let i = 0; i < next.length; i++) {
      active.push(next[i]);
      const e = emitters[next[i]], phase = (seconds / e.life + e.phase) % 1, age = phase * e.life;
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
      work.sprayWrites++;
    }
    spray.instanceMatrix.clearUpdateRanges();spray.instanceMatrix.addUpdateRange(0,next.length*16);
    work.sprayUploadBytes=next.length*16*Float32Array.BYTES_PER_ELEMENT;
    spray.instanceMatrix.needsUpdate = true;
    if (!spray.boundingSphere) { spray.computeBoundingSphere(); spray.boundingSphere!.radius += 2; }
    return work;
  }
  update(0, 1);
  return { group, update,
    setDebugMode(value: CreekDebugMode) { mode = value; foam.visible = value === 'final' || value === 'foam'; spray.visible = value === 'final'; foamMaterial.uniforms.debugMode.value = value === 'foam' ? 1 : 0; },
    stats: () => ({ rocks: rocks.count, spray: spray.count, sprayCapacity: DROP_COUNT, foam: Number(foam.visible), foamTriangles: wetIndices.length / 3,
      visibleFoamTriangles:foam.visible?foamGeometry.drawRange.count/3:0, visibleEmitters:spray.visible?active.slice():[],
      foamVertices: wetDepths.length, emitters: emitters.length, wetRocks:contacts.filter(p=>p.wet).length, contactPoints: profiles.map(p => p.length), visualTime: time, debugMode: mode,
      simulation: 'bounded-stone-streamline-transport', extraRenderTargets: 0,
      foamTransport:{paths:transport.paths.length,packetsPerPath:CREEK_FOAM.packetsPerPath,
        clusterShapes:CREEK_FOAM_CLUSTER.shapes.length,clusterLobes:3,clusterMirroring:true,
        packetCapacity:transport.paths.length*CREEK_FOAM.packetsPerPath,maxPacketCapacity:RAPID_ROCKS.length*CREEK_FOAM.pathsPerRock*CREEK_FOAM.packetsPerPath,
        activePackets:foam.visible?transport.paths.reduce((sum,path)=>sum+Array.from({length:CREEK_FOAM.packetsPerPath},(_,slot)=>sampleFoamPacket(path,time,slot)).filter(packet=>packet.opacity>.02).length,0):0,
        rejectedSources:transport.rejectedSources,shortenedPaths:transport.shortenedPaths,
        guidePoints:transport.paths.reduce((sum,path)=>sum+path.points.length,0),
        sourceRockIds:[...new Set(transport.paths.map(path=>path.rock))],
        speedWorldUnitsPerSecond:transport.paths.map(path=>path.speed),lifeSeconds:transport.paths.map(path=>path.life),
        tracked:foam.visible?transport.paths.filter(path=>path.rock>=3&&path.rock<=5).map(path=>sampleFoamPacket(path,time,0)):[],
        drawCalls:Number(foam.visible),extraRenderTargets:0,perFrameBufferUploads:Number(work.foamIndexUploadBytes>0)} }),
  };
}
