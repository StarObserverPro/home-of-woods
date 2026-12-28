import {createForageView} from './forage-view.ts';
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {ExpeditionId, ExpeditionPoint} from '../content/forest-expedition.ts';
import {CAMERA} from '../content/world.ts';
import {OVERLOOK} from '../content/camera.ts';
import type {ExpeditionWoodSpec} from '../content/expedition-resources.ts';
import {EXPEDITION_SUPPLY_TABLE,isExpeditionWorkItem} from '../content/expedition-work.ts';
import type {ExpeditionWorkBatch} from '../content/expedition-work.ts';
import {expeditionCanStand,expeditionHeightAt,expeditionPathDistance,expeditionSegmentWalkable,prepareExpeditionLayout} from '../world/forest-expedition.ts';
import type {ExpeditionLayout} from '../world/forest-expedition.ts';
import {Resources} from './resources.ts';
import {expeditionMountainRange} from './mountain-range.ts';
import {preloadMountains,preloadTrailNavigation,preloadTrailLight} from './stand-preload.ts';
import {createExpeditionActor} from './expedition-actor.ts';
import type {ExpeditionAppearance} from './expedition-actor.ts';
import {createExpeditionVegetation} from './expedition-vegetation.ts';
import {createExpeditionCrownView} from './expedition-crown-view.ts';
import type {ExpeditionCrownVolume} from './expedition-vegetation.ts';
import {populateExpeditionProduce} from './expedition-produce.ts';
import {createForestExpeditionLighting} from './lighting/forest-expedition-lighting.ts';
import {createNearDetailShadows} from './lighting/near-detail-shadows.ts';
import {createExpeditionWorkPresentation} from './expedition-work-presentation.ts';
import {createExpeditionWorkObject,placeExpeditionGroundObject} from './expedition-work-item.ts';
import {groundSurfaceStats} from './ground-surface.ts';
import {createExpeditionGroundMaterial} from './ground-material.ts';
import {createTerrainRockBatches} from './terrain-rocks.ts';
import type {RockPlacement} from '../world/rock-layout.ts';
import {expeditionSurfaceCover,terrainSteps,finishTerrain} from './expedition-terrain.ts';
import {createExpeditionApron,expeditionApproach,expeditionApronSteps,expeditionStreamMaterial} from './expedition-apron.ts';
import type {ExpeditionApronData} from './expedition-apron.ts';
import {createExpeditionHorizonForest,expeditionForestSteps} from './expedition-horizon-forest.ts';
import type {ExpeditionForestData} from './expedition-horizon-forest.ts';
import type {ExpeditionWorkView} from './expedition-work-view.ts';
import {createCameraClearance} from './camera-clearance.ts';
import {outdoorCameraTarget} from './camera-framing.ts';
import {createCameraTreeReveal} from './camera-tree-reveal.ts';
import {clayGrassColorAt} from './understory-clay-geometry.js';
import {createNearbyGrass} from './nearby-grass.ts';

export {expeditionSurfaceCover} from './expedition-terrain.ts';
export type ExpeditionPick = {kind: 'source' | 'landmark'; id: string} | {kind: 'drop'; key: string} | {kind: 'supply'} | {kind: 'ground'; point: ExpeditionPoint};
export type ExpeditionSceneView = {
  player: ExpeditionPoint & {facing: number; speed: number}; gathering: number|null; carryingWood: boolean;
  sources: Record<string, {remaining: number}>;
  drops: {key:string;x:number;z:number;itemId:string;quantity:number;sourceId?:string;wood?:ExpeditionWoodSpec;groundYaw?:number}[];
  selected: ExpeditionPick | null;
  work?:ExpeditionWorkView;
};
const TAU = Math.PI * 2;
function seeded(seed: number) {let value = seed >>> 0; return () => {value = Math.imul(1664525, value) + 1013904223; return (value >>> 0) / 4294967296;};}
function setPick(root: THREE.Object3D, pick: ExpeditionPick) {root.traverse(object => {object.userData.expeditionPick = pick;});}

/** Stable local grass colonies: the same planner serves all three habitats. */
export function planExpeditionGrass(current:ExpeditionLayout){
  const random=seeded(current.definition.seed+1741),routeCandidates:{x:number;z:number}[]=[],candidates:{x:number;z:number}[]=[];
  // Reserve a few rooted colonies around the actual entry, outside the route
  // and supply clearing, so the first near-player load has meaningful coverage.
  for(const radius of [5,7,9])for(let i=0;i<16;i++){
    if(candidates.length>=6)break;
    const a=(i+.17*radius)*TAU/16,x=current.spawn.x+Math.cos(a)*radius,z=current.spawn.z+Math.sin(a)*radius;
    if(expeditionPathDistance(current,x,z)<3.5||Math.hypot(x-current.supply.x,z-current.supply.z)<4||
      current.resourceSites.some(s=>Math.hypot(s.x-x,s.z-z)<3)||candidates.some(c=>Math.hypot(c.x-x,c.z-z)<2.3))continue;
    const y=expeditionHeightAt(current.id,x,z),{cover}=expeditionSurfaceCover(current,x,y,z);
    if(cover.sunGrass>=.13&&cover.scree<=.2)candidates.push({x,z});
  }
  for(const route of current.routes)for(let i=1;i<route.points.length;i++){
    const a=route.points[i-1],b=route.points[i],dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);if(length<.01)continue;
    const steps=Math.max(1,Math.floor(length/7));
    for(let j=0;j<steps;j++)for(const side of [-1,1]){
      const t=(j+.5)/steps,edge=route.halfWidth+1.55;
      routeCandidates.push({x:a.x+dx*t-dz/length*side*edge,z:a.z+dz*t+dx/length*side*edge});
    }
  }
  // Sample across the complete route, reserving space for clearing colonies.
  for(let i=0;i<44&&routeCandidates.length;i++)candidates.push(routeCandidates[Math.floor(i*(routeCandidates.length-1)/43)]);
  for(let i=0;i<120;i++)candidates.push({x:(random()-.5)*150,z:(random()-.5)*150});
  const result:{x:number;y:number;z:number;angle:number;scale:number;heightScale:number;patch:number;colonyX:number;colonyZ:number}[]=[];
  for(let colony=0;colony<candidates.length&&result.length<768;colony++){
    const {x,z}=candidates[colony];
    if(expeditionPathDistance(current,x,z)<3.5||current.resourceSites.some(s=>Math.hypot(s.x-x,s.z-z)<3))continue;
    const y=expeditionHeightAt(current.id,x,z),{cover}=expeditionSurfaceCover(current,x,y,z);
    if(cover.sunGrass<.13||cover.scree>.2)continue;
    for(let j=0;j<12&&result.length<768;j++){
      const angle=j*2.399+colony,dist=Math.sqrt((j+.3)/12),gx=x+Math.cos(angle)*dist,gz=z+Math.sin(angle)*dist;
      if(expeditionPathDistance(current,gx,gz)<3.2||current.resourceSites.some(s=>Math.hypot(s.x-gx,s.z-gz)<2.5))continue;
      const gy=expeditionHeightAt(current.id,gx,gz),local=expeditionSurfaceCover(current,gx,gy,gz).cover;
      if(local.sunGrass<.12||local.scree>.2)continue;
      const scale=.90+local.patch*.3+(.5+.5*Math.sin(j*4.8+colony))*.40;
      result.push({x:gx,y:gy,z:gz,angle,scale,heightScale:scale*(.80+.35*(.5+.5*Math.sin(j*2.1+colony))),patch:local.patch,colonyX:x,colonyZ:z});
    }
  }
  return result;
}

/** One visit owns all speculative CPU data. Only a chosen, matching map may
 * transfer the geometry to its scene. Never retire a borrowed layout. */
export function createExpeditionTerrainPrep(id:ExpeditionId,load=preloadTrailNavigation,loadLight=preloadTrailLight) {
  // Overlap one small edge table with the trees and terrain grid. A slow
  // download never blocks the visit and can never change already used paths.
  let graph:Pick<ReturnType<typeof preloadTrailNavigation>,'take'|'cancel'>|undefined;
  const spatial=prepareExpeditionLayout(id,()=>graph?.take());
  if(!spatial.layout)graph=load(id);
  // Only this route. Re-entered maps can share their layout but the fresh
  // renderer will still need its own exterior vertices and light words.
  const light=loadLight(id);
  let geometry:THREE.BufferGeometry|undefined,outer:ExpeditionApronData|undefined,forest:ExpeditionForestData|undefined;
  let disposed=false;
  function* prepare(){
    while(!spatial.layout){spatial.step();yield;}
    geometry=yield* terrainSteps(spatial.layout);
    outer=yield* expeditionApronSteps(spatial.layout,geometry);
    forest=yield* expeditionForestSteps(spatial.layout,outer,()=>light.take());
  }
  const steps=prepare();
  function step(){return disposed||!!steps.next().done;}
  function dispose(){
    if(disposed)return;
    graph?.cancel();light.cancel();
    steps.return();
    disposed=true;
    geometry?.dispose();geometry=undefined;
    outer?.geometry.dispose();outer=undefined;
    forest?.dispose();forest=undefined;
    spatial.dispose();
  }
  function take(current:ExpeditionLayout,acceptOuter?:(data:ExpeditionApronData,forest:ExpeditionForestData)=>void){
    if(disposed||current!==spatial.layout){dispose();return null;}
    while(!step()){ /* Complete a partially prepared entrance. */ }
    const result=geometry;
    if(outer&&forest&&acceptOuter)acceptOuter(outer,forest);
    else {outer?.geometry.dispose();forest?.dispose();}
    disposed=true;
    geometry=undefined;outer=undefined;forest=undefined;
    spatial.dispose(true);
    return result;
  }
  return {id,step,activate:spatial.activate,take,dispose,get lightBaked(){return forest?.lightSource==='prebaked';},get navigationBaked(){return spatial.navigationBaked;},get ready(){return !!forest;}};
}
export type ExpeditionTerrainPrep=ReturnType<typeof createExpeditionTerrainPrep>;

/** A mountable renderer. No RAF, input listeners, inventory mutation or save writer. */
export async function createForestExpeditionScene(canvas:HTMLCanvasElement,appearance?:ExpeditionAppearance) {
  const reduced=appearance?.reducedMotion??window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const owner = new Resources(), renderer = new THREE.WebGLRenderer({canvas, antialias: true, alpha: false});
  let shaderErrors = 0;
  renderer.debug.onShaderError = (gl, program) => {shaderErrors++; console.error('Forest expedition shader compilation', gl.getProgramInfoLog(program));};
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(43, 1, .15, 2000);
  const hemi = new THREE.HemisphereLight('#e1eadd', '#56654a', 2.15); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff0d0', 3.0); sun.castShadow = true; scene.add(sun, sun.target);
  const sunDirection = new THREE.Vector3(-32,68,28).normalize().toArray();
  let actor: Awaited<ReturnType<typeof createExpeditionActor>>;
  const ridgeLoad=preloadMountains();
  try {actor = await createExpeditionActor(owner,appearance);}
  catch (error) {ridgeLoad.cancel();owner.dispose(); renderer.dispose(); renderer.forceContextLoss(); throw error;}
  const range=expeditionMountainRange(owner,ridgeLoad.take());
  scene.add(actor.root,range.group);
  const ray = new THREE.Raycaster(), cursor = new THREE.Vector2(), target = new THREE.Vector3(), cameraTarget = new THREE.Vector3();
  const direction = new THREE.Vector3(), segment = new THREE.Vector3(), probe = new THREE.Vector3();
  let layout: ExpeditionLayout, mapOwner: Resources | null = null, mapRoot = new THREE.Group();
  let apron:ReturnType<typeof createExpeditionApron>,horizonForest:THREE.Group;
  const cameraClearance=createCameraClearance((x,z)=>apron.heightAt(x,z));
  const cameraTreeReveal=createCameraTreeReveal(),revealCenter=new THREE.Vector3();
  let vegetation: ReturnType<typeof createExpeditionVegetation> | null = null;
  let lighting: ReturnType<typeof createForestExpeditionLighting> | null = null;
  let forage:ReturnType<typeof createForageView>;
  let detailShadows:ReturnType<typeof createNearDetailShadows>;
  let rockView:ReturnType<typeof createTerrainRockBatches>['updateView'];
  const detailSun=new THREE.Vector3();
  let work:ReturnType<typeof createExpeditionWorkPresentation>;
  let terrain: THREE.Mesh, sources = new Map<string, THREE.Group>(), dropRoot = new THREE.Group(), dropKey = '';
  let pickRoots: THREE.Object3D[] = [], treeChunks: {group: THREE.Group; volumes: ExpeditionCrownVolume[]; view:ReturnType<typeof createExpeditionCrownView>}[] = [];
  let nearbyGrass:{mesh:THREE.InstancedMesh;update(player:{x:number;z:number},camera:THREE.PerspectiveCamera,viewportHeight:number):number;stats():unknown}|null=null;
  let selection: THREE.Object3D, destination: THREE.Object3D, supplyGlow: THREE.Object3D;
  let supplyPickVolume: THREE.Mesh;
  let dropHitMaterial: THREE.MeshBasicMaterial | null = null;
  let yaw = .18, pitch:number = CAMERA.elevation, distance:number = CAMERA.distance,
    targetDistance:number = CAMERA.distance, snapCamera = true, disposed = false;
  let diagnostics: 'final' | 'terrain' | 'wood' = 'final';
  let width = 1, height = 1;
  const stats = {mapBuilds: 0, terrainPreparation:{reused:false,complete:false,navigationBaked:false}, vegetation: {} as unknown, rocks:{} as unknown, visibleTrees: 0,
    understory:{grassTufts:0,grassCandidates:0,ferns:0,shrubs:0,mossRocks:0}};

  function primitive(geo: THREE.BufferGeometry, material: THREE.Material, root: THREE.Object3D, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(geo, material); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; root.add(mesh); return mesh;
  }
  function disc(radius: number, color: string, opacity: number) {
    const root = new THREE.Group();
    const geometry = mapOwner!.own(new THREE.RingGeometry(radius - .035, radius + .035, 40, 1, 0, TAU * .90));
    const material = mapOwner!.own(new THREE.MeshBasicMaterial({color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide}));
    const mesh = new THREE.Mesh(geometry, material); mesh.rotation.x = -Math.PI / 2; root.add(mesh); return root;
  }
  function terrainMesh(current: ExpeditionLayout, resources: Resources, prep?:ExpeditionTerrainPrep) {
    const complete = !!prep?.ready;
    let outer:ExpeditionApronData|undefined,forest:ExpeditionForestData|undefined;
    const prepared = prep?.take(current,(data,trees)=>{
      resources.own(data.geometry);outer=data;forest=resources.own(trees);
    });
    stats.terrainPreparation = {reused:!!prepared, complete:!!prepared && complete,navigationBaked:!!prepared&&!!prep?.navigationBaked};
    const geometry = resources.own(prepared ?? finishTerrain(terrainSteps(current)));
    const material=createExpeditionGroundMaterial(resources,{...current,routes:[...current.routes,expeditionApproach(current)]});
    const mesh = new THREE.Mesh(geometry, material); mesh.receiveShadow = true; mesh.name = 'authoritative-terrain';
    return {mesh,outer,forest};
  }
  function waterMesh(current: ExpeditionLayout, resources: Resources, stream:THREE.Material) {
    for (const water of current.water) {
      const points: number[] = [], indices: number[] = [];
      water.points.forEach((point, i) => {
        points.push(point.x - water.halfWidth, point.y, point.z, point.x + water.halfWidth, point.y, point.z);
        if (i) {const a = (i - 1) * 2, c = i * 2; indices.push(a, c, a + 1, a + 1, c, c + 1);}
      });
      const geometry = resources.own(new THREE.BufferGeometry()); geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3)); geometry.setIndex(indices); geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, stream);
      mesh.name = 'woodland-stream'; mesh.receiveShadow = true; mapRoot.add(mesh);
      // Quiet broken highlights retain the creek's direction without a second water simulation.
      const strokes: number[] = [];
      for (let i = 1; i < water.points.length - 1; i += 2) {
        const p = water.points[i], offset = Math.sin(i * 2.31) * water.halfWidth * .6;
        strokes.push(p.x + offset - .35, p.y + .035, p.z, p.x + offset + .7, p.y + .035, p.z + .18);
      }
      const lines = new THREE.LineSegments(resources.own(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(strokes, 3))),
        resources.own(new THREE.LineBasicMaterial({color: '#d8e9d7', transparent: true, opacity: .38})));
      mapRoot.add(lines);
    }
  }
  function decorations(current: ExpeditionLayout, resources: Resources) {
    stats.understory={grassTufts:0,grassCandidates:0,ferns:0,shrubs:0,mossRocks:0};
    const random = seeded(current.definition.seed + 91),placements:RockPlacement[]=[];
    for (let i = 0; i < 200; i++) {
      const x = (random() - .5) * 169, z = (random() - .5) * 169;
      if (expeditionPathDistance(current, x, z) < 4 || current.resourceSites.some(s => Math.hypot(s.x - x, s.z - z) < 3)) continue;
      if (placements.length >= 145) break;
      const size = .35 + random() * .8;
      random(); const yaw=random()*TAU; random(); // Keep the established deterministic decoration roster.
      placements.push({id:`woodland-stone-${i}`,x,z,radius:size,height:size*.84,aspect:.82,yaw,
        kind:'field',variant:i%3,tint:1,role:'boulder'});
    }
    const rockColor=current.definition.palette.rock;
    const rocks=createTerrainRockBatches(resources,placements,(x,z)=>expeditionHeightAt(current.id,x,z),{
      name:'woodland-natural-stones',palette:{field:rockColor,talus:rockColor,river:rockColor},
      waterLevel:current.definition.stream.y,waterSlope:current.definition.stream.slope,
      contactCover:(x,z)=>{
        const {cover,rock}=expeditionSurfaceCover(current,x,expeditionHeightAt(current.id,x,z),z);
        // The contact palette's mineral channel includes bare rock as well as loose gravel.
        return {...cover,scree:cover.scree+rock*(1-cover.roadCoverage)};
      },
    });
    mapRoot.add(rocks.group);stats.rocks=rocks.stats();rockView=rocks.updateView;
    const features: THREE.Group[] = [];
    for (let i = 0; i < 120; i++) {
      const tree = current.trees[Math.floor(random() * current.trees.length)], angle = random() * TAU, radius = tree.trunkRadius + 1 + random() * 3;
      const x = tree.x + Math.cos(angle) * radius, z = tree.z + Math.sin(angle) * radius;
      if (expeditionPathDistance(current, x, z) < 3.2 || current.resourceSites.some(s => Math.hypot(s.x - x, s.z - z) < 3)) continue;
      const y=expeditionHeightAt(current.id,x,z),{cover}=expeditionSurfaceCover(current,x,y,z);
      if(cover.fern+cover.shrub<.18)continue;
      const kind=cover.fern > .31 ? 'fern' : i % 3 ? 'shrub' : 'moss-rock';
      stats.understory[kind==='fern'?'ferns':kind==='shrub'?'shrubs':'mossRocks']++;
      features.push(vegetation!.createFeature({id: `understory-${i}`, kind, x, y, z, height: .5 + random() * .65, radius: .65, rotation: random() * TAU, variant: i % 3}));
    }
    // Decoration never needs individual interaction: collapse it into shared material batches.
    const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const root of features) {
      root.updateMatrixWorld(true); root.traverse(object => {
        if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
        const copy = object.geometry.clone().applyMatrix4(object.matrixWorld);
        const group = parts.get(object.material) ?? []; group.push(copy); parts.set(object.material, group);
      });
    }
    for (const [material, geometries] of parts) {
      const merged = mergeGeometries(geometries, false);
      geometries.forEach(g => g.dispose());
      if (merged) {const mesh = new THREE.Mesh(resources.own(merged), material); mesh.castShadow = true; mesh.receiveShadow = true; mapRoot.add(mesh);}
    }
    // The same rooted tuft and habitat weights serve all three independent
    // woodland maps; their own terrain, openness, moisture and paths remain authoritative.
    const up=new THREE.Vector3(0,1,0),normal=new THREE.Vector3(),yaw=new THREE.Quaternion(),grassPlacements=planExpeditionGrass(current);
    nearbyGrass=createNearbyGrass(resources,grassPlacements,(p,transform,color)=>{
      const e=.2;normal.set(expeditionHeightAt(current.id,p.x-e,p.z)-expeditionHeightAt(current.id,p.x+e,p.z),2*e,
        expeditionHeightAt(current.id,p.x,p.z-e)-expeditionHeightAt(current.id,p.x,p.z+e)).normalize();
      transform.position.set(p.x,p.y-.008,p.z);transform.quaternion.setFromUnitVectors(up,normal).multiply(yaw.setFromAxisAngle(up,p.angle));
      transform.scale.set(p.scale,p.heightScale,p.scale);color.copy(clayGrassColorAt(p.colonyX,p.colonyZ,p.patch));
    },'expedition-sunlit-grass');
    stats.understory.grassCandidates=grassPlacements.length;mapRoot.add(nearbyGrass.mesh);
  }
  function createSourceModels(current: ExpeditionLayout, resources: Resources) {
    const sphere = resources.geometry('source-seed', () => new THREE.IcosahedronGeometry(1, 1));
    const hitMaterial = resources.own(new THREE.MeshBasicMaterial({visible: false}));
    const trees = new Map(current.trees.map(tree => [tree.id,tree]));
    for (const site of current.resourceSites) {
      const base = new THREE.Group(); base.name = site.id; base.position.set(site.x + 1.6, expeditionHeightAt(current.id, site.x + 1.6, site.z - .7), site.z - .7);
      const harvest = new THREE.Group(); harvest.name = 'harvest'; base.add(harvest);
      const host = site.hostTreeId ? trees.get(site.hostTreeId) : undefined;
      const detailed = populateExpeditionProduce(site,current.id,base,harvest,host,vegetation!,resources);
      const fixedWork=work.addSource(site,harvest);
      if(fixedWork)base.userData.fixedWork=true;
      if (!detailed) {
        if (site.role === 'soil-fungus') {
          const group = actor.templates.mushrooms.clone(true); group.scale.setScalar(1.65); harvest.add(group);
        } else if (site.role === 'branch' || site.role === 'curved-branch') {
          const group = actor.templates.branches.clone(true); group.scale.setScalar(site.role === 'curved-branch' ? 1.65 : 1.2); group.rotation.y = .6; harvest.add(group);
        } else if (site.role === 'long-timber') {
          harvest.add(vegetation!.createFeature({id: site.id + '-wood', kind: 'fallen-log', x: 0, y: .05, z: 0, length: 5.4, radius: .40, rotation: 1.05}));
          base.add(vegetation!.createFeature({id: site.id + '-root', kind: 'root-plate', x: -2.65 * Math.cos(1.05), y: 0, z: 2.65 * Math.sin(1.05), radius: .8, height: 1.7, rotation: 1.05 + Math.PI}));
        } else {
          for (let i = 0; i < 5; i++) {
            const item = primitive(sphere, resources.material('#86664b', .6), harvest, Math.sin(i * 2) * .45, .16, Math.cos(i * 2) * .42);
            item.scale.set(.16, .24, .18);
          }
        }
      }
      const pick = {kind: 'source', id: site.id} as const;
      base.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(fixedWork??harvest);
      if (detailed && bounds.isEmpty()) throw new Error(`Missing harvest geometry: ${site.id}`);
      const center = bounds.isEmpty() ? base.position.clone() : bounds.getCenter(new THREE.Vector3());
      base.userData.visualPoint = {x:center.x,y:center.y,z:center.z};
      if (detailed) {
        setPick(fixedWork??harvest,pick);
        const size = bounds.getSize(new THREE.Vector3()).addScalar(.22);
        const hit = new THREE.Mesh(resources.geometry('source-box',()=>new THREE.BoxGeometry()),hitMaterial);hit.scale.copy(size);
        hit.position.copy(base.worldToLocal(center)); hit.userData.expeditionPick = pick; base.add(hit);
        forage.add(site,harvest,hit,bounds);
      } else {
        setPick(base,pick);
        const hit = new THREE.Mesh(resources.geometry('source-hit', () => new THREE.CylinderGeometry(1.5, 1.5, 1.5, 10)),hitMaterial);
        hit.position.y = .7; hit.userData.expeditionPick = pick; base.add(hit);
      }
      sources.set(site.id, base); pickRoots.push(base); mapRoot.add(base);
    }
  }
  function supplyStation(current: ExpeditionLayout, resources: Resources) {
    const root = new THREE.Group(),z=current.supply.z+EXPEDITION_SUPPLY_TABLE.z;
    root.position.set(current.supply.x, expeditionHeightAt(current.id, current.supply.x,z),z);root.name='trail-supply';
    const wood = resources.material('#987249', .83), dark = resources.material('#5b5036', .88);
    const box = resources.geometry('supply-box', () => new THREE.BoxGeometry(1, 1, 1));
    for (const x of [-1.15, 1.15]) for (const z of [-.55, .55]) primitive(box, wood, root, x, .6, z).scale.set(.14, 1.2, .14);
    primitive(box,wood,root,0,EXPEDITION_SUPPLY_TABLE.top-.08,0).scale.set(EXPEDITION_SUPPLY_TABLE.halfWidth*2,.16,EXPEDITION_SUPPLY_TABLE.halfDepth*2);
    const rack = primitive(box,dark,root,.88,.29,.18);rack.scale.set(.65,.50,.74);
    for (let i = 0; i < 3; i++) primitive(box, wood, root, -.82 + i * .42, .3, -.12).scale.set(.31, .56, .72);
    for (const x of [-1.4, 1.4]) primitive(box, wood, root, x, 1.55, -.7).scale.set(.13, 3.1, .13);
    const roof = primitive(box, resources.material('#6f8060', .9), root, 0, 3.12, -.22); roof.scale.set(3.4, .18, 2.0); roof.rotation.x = -.11;
    supplyPickVolume = new THREE.Mesh(resources.geometry('supply-hit', () => new THREE.BoxGeometry(3.5, 3.4, 2)), resources.own(new THREE.MeshBasicMaterial({visible: false})));
    supplyPickVolume.position.y = 1.7; root.add(supplyPickVolume);
    setPick(root, {kind: 'supply'}); pickRoots.push(root); mapRoot.add(root);
    supplyGlow = disc(2.3, '#e3cf94', .6); supplyGlow.position.set(current.supply.x, current.supply.y + .07, current.supply.z); mapRoot.add(supplyGlow);
    return root;
  }

  function setMap(current: ExpeditionLayout, prep?:ExpeditionTerrainPrep) {
    try {mountMap(current,prep);}
    finally {prep?.dispose();}
  }
  function mountMap(current: ExpeditionLayout, prep?:ExpeditionTerrainPrep) {
    actor.reset();
    cameraClearance.reset();
    lighting?.dispose(); lighting=null;
    mapRoot.removeFromParent(); vegetation?.dispose(); mapOwner?.dispose(); mapOwner = new Resources();
    dropHitMaterial = mapOwner.own(new THREE.MeshBasicMaterial({visible: false}));
    layout = current; sources = new Map(); pickRoots = []; treeChunks = []; nearbyGrass=null; dropKey = '';
    mapRoot = new THREE.Group(); mapRoot.name = `forest-${current.id}`; scene.add(mapRoot);
    const palette = current.definition.palette;
    range.air.set(palette.fog);
    scene.background = new THREE.Color(palette.sky); scene.fog = new THREE.Fog(palette.fog, current.id === 'upper' ? 48 : 75, current.id === 'upper' ? 175 : 240);
    const surface=terrainMesh(current,mapOwner,prep),stream=expeditionStreamMaterial(mapOwner,current);
    terrain=surface.mesh;mapRoot.add(terrain);waterMesh(current,mapOwner,stream);
    // Visual extensions share this map's owners but never enter pickRoots,
    // gameplay routes, tree shadow volumes or the authoritative height field.
    apron=createExpeditionApron(mapOwner,current,terrain,surface.outer,stream);
    horizonForest=createExpeditionHorizonForest(mapOwner,current,apron,surface.forest);
    cameraTreeReveal.bind(horizonForest);
    apron.group.add(horizonForest);mapRoot.add(apron.group);
    vegetation = createExpeditionVegetation(mapOwner, {heightAt: (x, z) => expeditionHeightAt(current.id, x, z),water:current.definition.stream});
    // A representative 180-unit plot fits one batch set. Group by authored variant,
    // not sparse spatial cells; a 24-unit grid would fragment nearly every tree.
    const trees = current.trees, group = vegetation.batchTrees(trees, 'mid');
    // A level view can pass through the trunk below its crown. Reveal only
    // obstructing vegetation fragments; terrain and physical shadows stay solid.
    cameraTreeReveal.bind(group);
    mapRoot.add(group); treeChunks.push({group, volumes: group.userData.crownVolumes,view:createExpeditionCrownView(group)});
    decorations(current,mapOwner);
    detailShadows=createNearDetailShadows(mapOwner,terrain.material as THREE.Material,[mapRoot]);
    work=createExpeditionWorkPresentation(mapOwner,mapRoot,supplyStation(current,mapOwner),
      (x,z)=>expeditionHeightAt(current.id,x,z),root=>lighting?.bind(root));
    forage=createForageView(mapOwner,current.id,detailShadows);
    createSourceModels(current,mapOwner);
    for (const landmark of current.landmarks) {
      const tree = current.trees.find(t => t.id === landmark.treeId)!;
      const proxy = new THREE.Mesh(mapOwner.own(new THREE.CylinderGeometry(tree.trunkRadius, tree.trunkRadius * 1.15, Math.min(tree.height, 18), 10)), mapOwner.own(new THREE.MeshBasicMaterial({visible: false})));
      proxy.position.set(tree.x, tree.y + Math.min(tree.height, 18) / 2, tree.z); proxy.userData.expeditionPick = {kind: 'landmark', id: landmark.id}; mapRoot.add(proxy); pickRoots.push(proxy);
    }
    selection = disc(1.7, '#ffe2a2', .85); selection.visible = false; mapRoot.add(selection);
    destination = disc(.5, '#e1e9ce', .65); destination.visible = false; mapRoot.add(destination);
    dropRoot = new THREE.Group(); mapRoot.add(dropRoot);
    lighting=createForestExpeditionLighting(mapOwner,{renderer,sun,scene,layout:current,
      canopies:treeChunks.flatMap(chunk=>chunk.volumes),sunDirection,
      ambientEnabled:!import.meta.env?.DEV||new URLSearchParams(window.location.search).get('ao')!=='off'});
    stats.mapBuilds++; stats.vegetation = vegetation.stats(); stats.visibleTrees = current.trees.length;
    snapCamera = true;
  }
  function updateDrops(drops: ExpeditionSceneView['drops']) {
    const key = JSON.stringify(drops.map(({key,x,z,itemId,quantity}) => ({key,x,z,itemId,quantity}))); if (key === dropKey) return; dropKey = key;
    for (const object of dropRoot.children) pickRoots = pickRoots.filter(root => root !== object);
    dropRoot.clear();
    for (const drop of drops) {
      const resources=mapOwner!;
      const batch=isExpeditionWorkItem(drop.itemId)?{item:drop.itemId,sourceId:drop.sourceId,wood:drop.wood,groundYaw:drop.groundYaw}:null;
      const good=batch&&createExpeditionWorkObject(resources,batch,'ground');
      const root=good?good.root:new THREE.Group();
      if(good&&batch)placeExpeditionGroundObject(good,batch,drop,(x,z)=>expeditionHeightAt(layout.id,x,z));
      else {
        root.position.set(drop.x,expeditionHeightAt(layout.id,drop.x,drop.z)+.1,drop.z);
        const wood = /wood|branch|timber/.test(drop.itemId);
        const mesh = new THREE.Mesh(resources.geometry(wood ? 'ground-wood' : 'ground-sack', () => wood ? new THREE.CylinderGeometry(.18, .21, 2.5, 8) : new THREE.IcosahedronGeometry(.4,1)), resources.material(wood ? '#9c794f' : '#b6a17a', .85));
        mesh.rotation.z=wood?Math.PI/2:0;mesh.position.y=wood ? .2 : .3;
        mesh.castShadow=true;mesh.receiveShadow=true;root.add(mesh);
      }
      const timber=drop.itemId==='wood';
      const hit = new THREE.Mesh(resources.geometry(timber?'timber-drop-hit':'drop-hit',()=>timber?
        new THREE.BoxGeometry(2.7,.64,.89):new THREE.SphereGeometry(.77,8,6)),dropHitMaterial!);
      if(timber)hit.position.y=.28;
      root.add(hit);
      setPick(root, {kind: 'drop', key: drop.key}); pickRoots.push(root); dropRoot.add(root);
    }
    lighting?.bind(dropRoot);
  }
  function resize() {
    const rect = canvas.getBoundingClientRect(), w = Math.max(1, Math.round(rect.width)), h = Math.max(1, Math.round(rect.height));
    if (w === width && h === height) return;
    width = w; height = h; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function render(view: ExpeditionSceneView, dt: number) {
    if (disposed || !layout) return; resize();
    const groundAt=(x:number,z:number)=>expeditionHeightAt(layout.id,x,z);
    const y=groundAt(view.player.x,view.player.z);
    const pose=work.prepare(view.work,view.sources,new THREE.Vector3(view.player.x,y,view.player.z),view.player.facing,groundAt);
    actor.update({...view.player,facing:pose?.facing??view.player.facing,y,groundAt,gathering:view.gathering,carryingWood:view.carryingWood,work:pose},dt);
    work.finish(actor.palm);
    const cameraDt=THREE.MathUtils.clamp(Number.isFinite(dt)?dt:0,0,OVERLOOK.maxDelta),cut=snapCamera;
    // Keep the player's chosen bearing. A small framing change follows the
    // working palm, with a lower eye line for a crouch and no orbit or cut.
    const action=view.work?.action;
    const focus=action?.kind==='gather'?forage.get(action.sourceId):null;
    const p=view.work?.progress??0;
    const amount=focus&&!reduced?THREE.MathUtils.smoothstep(p,0,.38)*(1-THREE.MathUtils.smoothstep(p,.67,1)):0;
    target.set(view.player.x, y + CAMERA.focusHeight, view.player.z);
    if(focus&&amount){
      target.x+=(focus.center.x-view.player.x)*amount*.36;
      target.z+=(focus.center.z-view.player.z)*amount*.36;
      target.y-=amount*(focus.ground?.83:.38);
    }
    const zoom=1+amount*THREE.MathUtils.clamp(.125+(targetDistance-5)*.071,.125,.54);
    if(zoom!==camera.zoom){camera.zoom=zoom;camera.updateProjectionMatrix();}
    if (snapCamera) {cameraTarget.copy(target); distance = targetDistance; snapCamera = false;}
    else {cameraTarget.lerp(target, 1 - Math.exp(-7 * cameraDt)); distance += (targetDistance - distance) * (1 - Math.exp(-8 * cameraDt));}
    // The follow focus remains on the actor. Looking up lifts the optical
    // target instead of orbiting the eye underneath the ground.
    outdoorCameraTarget(target,cameraTarget,pitch,distance);
    const shoulder=forage.shoulder(view.player,yaw,pitch,distance,view.sources,cameraDt,cut,!reduced&&!action);
    target.x+=Math.cos(yaw)*shoulder;target.z-=Math.sin(yaw)*shoulder;
    const horizontal = Math.cos(pitch) * distance;
    camera.position.set(target.x + Math.sin(yaw) * horizontal, target.y + Math.sin(pitch) * distance, target.z + Math.cos(yaw) * horizontal);
    // A portrait crop needs the parallax of a shoulder view too. Offset
    // the optical centre just enough to keep the worker inside the frame.
    const shift=shoulder*camera.projectionMatrix.elements[5]*height*.5/distance;
    const crop=Math.sign(shift)*Math.max(0,Math.abs(shift)-width*.165);
    if(crop)camera.setViewOffset(width,height,-crop,0,width,height);
    else if(camera.view?.enabled)camera.clearViewOffset();
    range.group.visible=apron.group.visible=diagnostics==='final';
    camera.lookAt(target);
    cameraClearance.update(camera,target,cameraDt,cut,1.5-amount*(focus?.ground?.83:.38));
    cameraTreeReveal.update(revealCenter.set(view.player.x,y+1.2,view.player.z),diagnostics==='final');
    // Foliage reveals the actor, including when the optical target is higher.
    direction.copy(cameraTarget).sub(camera.position); const lengthSq = direction.lengthSq();
    for (const chunk of treeChunks) {
      chunk.group.visible = diagnostics !== 'terrain';
      for (const crown of chunk.volumes) {
        // Crown volume, not root distance, determines whether a giant can cover the player.
        probe.set(...crown.center); segment.copy(probe).sub(camera.position);
        const t = THREE.MathUtils.clamp(segment.dot(direction) / lengthSq, 0, 1);
        segment.copy(camera.position).addScaledVector(direction, t);
        const blocks = crown.halfSize[1] > 1.15 && t > .04 && t < 1 && segment.distanceTo(probe) < crown.radius + 1.4;
        vegetation!.setCrownOpacity(chunk.group, crown.id, diagnostics === 'wood' ? .02 : blocks ? .17 : 1);
      }
      if(chunk.group.visible)chunk.view.update(camera);
    }
    for(const [id,root] of sources)root.getObjectByName('harvest')!.visible=root.userData.fixedWork===true||(view.sources[id]?.remaining??0)>0;
    const transfer=view.work?.transfer;
    const releasing=transfer?.kind==='drop'&&transfer.progress<.55&&transfer.groundKey;
    updateDrops(releasing?view.drops.flatMap(drop=>{
      const quantity=drop.key===transfer!.groundKey?drop.quantity-(transfer!.quantity??1):drop.quantity;
      return quantity>0?[{...drop,quantity}]:[];
    }):view.drops);
    selection.visible = false;
    const selected = view.selected;
    const position = selected?.kind === 'source' ? layout.resourceSites.find(s => s.id === selected.id)
      : selected?.kind === 'landmark' ? layout.landmarks.find(s => s.id === selected.id)
      : selected?.kind === 'supply' ? layout.supply : selected?.kind === 'drop' ? view.drops.find(d => d.key === selected.key) : null;
    if(position&&!action){
      const patch=selected?.kind==='source'&&forage.get(selected.id);
      const at=patch?patch.center:position;
      selection.scale.setScalar(patch?.48:1);
      selection.visible=true;selection.position.set(at.x,groundAt(at.x,at.z)+.055,at.z);
    }
    camera.updateMatrixWorld();
    forage.update(camera,height,view.sources,view.work?.action?.kind==='gather'?view.work.action.sourceId:undefined);
    stats.understory.grassTufts=nearbyGrass?.update(view.player,camera,height)??0;
    rockView(camera,height,view.player);
    lighting?.update({focus:[view.player.x,y,view.player.z],dt,camera,viewportHeight:height,feet:actor.feet()});
    detailShadows.update(view.player,detailSun.subVectors(sun.position,sun.target.position).normalize());
    renderer.render(scene, camera);
  }
  return {
    canvas, setMap, render, resize, walkSpeed:actor.walkSpeed, runSpeed:actor.runSpeed,
    sourceWorkStand(id:string,remaining?:number){
      const stand=work.sourceStand(id,remaining),site=layout.resourceSites.find(source=>source.id===id);
      if(stand&&site&&expeditionCanStand(layout,stand.x,stand.z)&&expeditionSegmentWalkable(layout,stand,site,.24))return stand;
      return work.sourceStand(id);
    },
    groundWorkContact:(batch:ExpeditionWorkBatch,point:ExpeditionPoint)=>work.groundContact(batch,point),
    yaw: () => yaw,
    orbit(dx: number, dy = 0) {
      if(!Number.isFinite(dx)||!Number.isFinite(dy))return;
      yaw -= dx * .005; pitch = THREE.MathUtils.clamp(pitch + dy * .004,CAMERA.minElevation,OVERLOOK.maxElevation);
    },
    zoom(delta: number) {
      if(Number.isFinite(delta))targetDistance = THREE.MathUtils.clamp(targetDistance * Math.exp(delta * .001),OVERLOOK.minManualDistance,96);
    },
    resetCamera() {yaw = .18; pitch = CAMERA.elevation; targetDistance = CAMERA.distance; cameraClearance.reset();},
    bookmark(name: 'near' | 'design' | 'far') {
      yaw = .18; pitch = name === 'far' ? OVERLOOK.maxElevation : CAMERA.elevation;
      targetDistance = name === 'near' ? 10 : name === 'far' ? 90 : CAMERA.distance;
      cameraClearance.reset(); snapCamera = true;
    },
    diagnostic(mode: typeof diagnostics) {diagnostics = mode;},
    destination(point: ExpeditionPoint | null) {destination.visible = !!point; if (point) destination.position.set(point.x, expeditionHeightAt(layout.id, point.x, point.z) + .09, point.z);},
    project(point: ExpeditionPoint & {y?: number}) {const p = new THREE.Vector3(point.x, point.y ?? expeditionHeightAt(layout.id, point.x, point.z) + .5, point.z).project(camera); return {x: (p.x + 1) * width / 2, y: (1 - p.y) * height / 2, visible: p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1};},
    pick(clientX: number, clientY: number): ExpeditionPick | null {
      const rect = canvas.getBoundingClientRect(); cursor.set((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2); ray.setFromCamera(cursor, camera);
      const hits=ray.intersectObjects(pickRoots,true).filter(({object})=>{
        if(!object.userData.expeditionPick)return false;
        for(let o:THREE.Object3D|null=object;o;o=o.parent)if(!o.visible)return false;
        return true;
      });
      const first=hits[0];
      if(first?.object===supplyPickVolume){
        // A visible item beside the rack should remain selectable inside the rack's generous hit area.
        const solid=hits.find(({object})=>object instanceof THREE.Mesh&&object!==supplyPickVolume&&object.material!==dropHitMaterial);
        if(solid?.object.userData.expeditionPick.kind==='drop')return solid.object.userData.expeditionPick as ExpeditionPick;
      }
      const ground = ray.intersectObject(terrain)[0];
      if(first&&(!ground||first.distance<=ground.distance+.08))return first.object.userData.expeditionPick as ExpeditionPick;
      return ground ? {kind: 'ground', point: {x: ground.point.x, z: ground.point.z}} : null;
    },
    stats: () => ({...stats, harvest:forage?.stats(), apron:apron?{...apron.stats(),visible:apron.group.visible,forest:horizonForest.userData.forest}:null, grass:nearbyGrass?.stats()??null, shaderErrors, groundSurfaces:groundSurfaceStats(), drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
      viewport: {width, height, dpr: renderer.getPixelRatio()}, camera: {position: camera.position.toArray(), target: target.toArray(), focus:cameraTarget.toArray(),
        distance:camera.position.distanceTo(target),requestedDistance:distance,targetDistance,yaw,pitch,clearance:cameraClearance.stats(),treeReveal:cameraTreeReveal.stats()}, mountainSource:range.source,renderer: renderer.capabilities.isWebGL2 ? 'WebGL2' : 'WebGL', postProcessing: false,
      crownViews:treeChunks.map(chunk=>chunk.view.stats()),detailShadows:detailShadows?.stats(),
      lighting:lighting?.stats(),footAnchors:actor.footStats(),character:actor.stats(),work:work.stats(),
      sourceVisuals:Object.fromEntries([...sources].map(([id,root])=>[id,root.userData.visualPoint]))}),
    dispose() {if (disposed) return; disposed = true; lighting?.dispose(); cameraTreeReveal.dispose(); actor.dispose(); vegetation?.dispose(); mapOwner?.dispose(); owner.dispose(); sun.shadow.dispose(); renderer.dispose(); renderer.forceContextLoss(); scene.clear();},
  };
}
