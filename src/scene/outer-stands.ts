import {bakeStandHorizon} from './stand-horizon.ts';
import * as THREE from 'three';
import {RAINIER_CAMP, RAINIER_TREE_ARCHETYPES} from '../content/rainier-ecology.ts';
import type {CanopySeed} from '../world/occlusion.ts';
import type {Resources} from './resources.ts';
import {STAND_RADIUS, standRandom} from './outer-stand-field.ts';
import {fringeSubdivisions,planStands} from './stand-plan.ts';
import type {StandPlan,StandRoster} from './stand-plan.ts';
import {addStandTree,addFringeCrown,addStandGrove,StandMeshData} from './outer-stand-geometry.ts';

import {bindStandLod,createStandBands,standMaterial} from './stand-lod.ts';
export {bindStandLod} from './stand-lod.ts';

type Tile={i:number;j:number;data:StandMeshData;bands:ReturnType<typeof createStandBands>};
const tileSpan=9;

function standTiles(sample:(x:number,z:number)=>number,plan:StandPlan,coverageDebug=false){
  const tiles=new Map<string,Tile>(),canopySeeds:CanopySeed[]=[];
  // Each root and each group has one tile owner. Adjacent tiles sample the
  // same world-space habitat. Nothing here enters the tree roster.
  function tileFor(i:number,j:number){
    const a=Math.floor(i/tileSpan),b=Math.floor(j/tileSpan),key=a+':'+b;
    let t=tiles.get(key);
    if(!t){t={i:a,j:b,data:new StandMeshData(),bands:createStandBands()};t.data.debug=coverageDebug;tiles.set(key,t);}
    return t;
  }
  let trees=0,cohortCrowns=0;
  const species:Record<string,number>={},sectors:Record<string,{area:number;trees:number}>={};
  for(const p of plan.leaders){
    const tile=tileFor(p.i,p.j);
    const canopy=addStandTree(tile.data,p);tile.bands.collect(tile.data,p);trees++;species[p.kind]=(species[p.kind]??0)+1;
    // The occlusion owner's fixed outer field ends at 750 u. It receives the
    // same crowns/cover irrespective of LOD, position changes or camera angle.
    if(p.extent<765)canopySeeds.push(canopy);
  }
  for(const p of plan.groups){
    const radius=p.groveRadius;
    const tile=tileFor(p.i,p.j),canopy=addStandGrove(tile.data,p,radius,sample);
    if(p.extent<765)canopySeeds.push(canopy);
  }
  // Resolve the two foreground valley faces in real volumes. The higher
  // frequency lattice shares the stand habitat and crosses all tile borders.
  for(const p of plan.fringe){
    const tile=tileFor(Math.floor(p.i/fringeSubdivisions),Math.floor(p.j/fringeSubdivisions));
    canopySeeds.push(addFringeCrown(tile.data,p));tile.bands.collect(tile.data,p);cohortCrowns++;
    species[p.kind]=(species[p.kind]??0)+1;
  }
  return {tiles,trees,cohortCrowns,species,sectors,canopySeeds};
}

// The producer and consumer traverse the exact same stable batches, including
// the seam where a sparse leader and the dense fringe share a tile.
export function bakeOuterLight(plan:StandPlan,sample:(x:number,z:number)=>number){
  const {tiles}=standTiles(sample,plan);
  return bakeStandHorizon(Array.from(tiles.values(),tile=>tile.data));
}

export function createOuterStands(r:Resources,sample:(x:number,z:number)=>number,existing:StandRoster,coverageDebug=false,baked?:StandPlan){
  const start=performance.now(),plan=baked??planStands(sample,existing);
  const group=new THREE.Group();group.name='scenery-only-altitude-forest';
  const material=r.own(standMaterial(!coverageDebug));
  let meshes=0,solidTriangles=0,cheapTriangles=0,capacityTriangles=0,bytes=0,canopyArea=0,groves=0,groveTips=0,reliefGroups=0,reliefTriangles=0;
  const {tiles,trees,cohortCrowns,species,sectors,canopySeeds}=standTiles(sample,plan,coverageDebug);
  const batches=Array.from(tiles.values(),t=>t.data);
  const vertices=batches.reduce((n,b)=>n+b.positions.length/3,0);
  const reuse=plan.light?.length===vertices;
  const light=reuse?plan.light!:bakeStandHorizon(batches);
  let cursor=0;
  for(const tile of tiles.values()){
    const {data}=tile;
    if(!data.positions.length)continue;
    const starts=tile.bands.finish(data);
    const geometry=r.own(data.finish(light.subarray(cursor,cursor+data.positions.length/3))),mesh=new THREE.Mesh(geometry,material);
    cursor+=data.positions.length/3;
    const detailed=data.detailed.length,common=data.shared.length,cheap=data.cheap.length;
    const maximum=Math.max(detailed,cheap)+common,min=cheap+common;
    mesh.name=`horizon-stand-${tile.i}-${tile.j}`;mesh.userData.forestChannel='outer';
    const lod=bindStandLod(mesh,detailed,common,cheap,25+standRandom(tile.i,tile.j,353)*5,starts);
    const count=Math.max(1,data.anchors),mean=data.meanHeight/count;
    mesh.userData.stand={tile:[tile.i,tile.j],anchors:data.anchors,canopyArea:Math.round(data.canopyArea),
      meanHeight:mean,heightDeviation:Math.sqrt(Math.max(0,data.heightSquared/count-mean**2)),
      meanHabitat:data.habitat/count,groves:data.groves,groveTips:data.groveTips,dominant:Object.entries(data.species).sort((a,b)=>b[1]-a[1])[0]?.[0]??null,
      triangleCapacity:geometry.index!.count/3,richTriangles:maximum/3,cheapTriangles:min/3,lod};
    group.add(mesh);meshes++;
    for(const attribute of Object.values(geometry.attributes))bytes+=attribute.array.byteLength;
    bytes+=geometry.index!.array.byteLength;solidTriangles+=maximum/3;cheapTriangles+=min/3;capacityTriangles+=geometry.index!.count/3;
    canopyArea+=data.canopyArea;groves+=data.groves;groveTips+=data.groveTips;reliefGroups+=data.reliefGroups;reliefTriangles+=data.reliefTriangles;
    const center=geometry.boundingSphere!.center;
    const name=Math.abs(center.x)>Math.abs(center.z)?center.x>0?'east':'west':center.z>0?'south':'north';
    const sector=sectors[name]??={area:0,trees:0};sector.area+=Math.round(data.canopyArea);sector.trees+=data.anchors;
  }
  group.userData={canopySeeds,trees:trees+cohortCrowns,triangles:solidTriangles,geometryTriangles:solidTriangles,requestedMode:'stands',effectiveMode:'stands',
    biome:RAINIER_CAMP.id,species,speciesNames:Object.fromEntries(Object.entries(RAINIER_TREE_ARCHETYPES).map(([k,s])=>[k,s.name])),
    placement:'rendered-terrain',representation:'scenery-only',stands:{seed:RAINIER_CAMP.seed,fieldSamples:(2*STAND_RADIUS+1)**2,
      source:baked?'prebaked':'generated',lightSource:reuse?'prebaked':'generated',lightBytes:light.byteLength,buildMs:Math.round((performance.now()-start)*100)/100,
      minXZ:-1580,maxXZ:1580,tiles:meshes,grossCanopyArea:Math.round(canopyArea),groves,groveTips,
      reliefGroups,reliefTriangles,sectors,treeAnchors:trees,cohortCrowns,richTriangles:solidTriangles,cheapTriangles,indexTriangleCapacity:capacityTriangles,
      geometryBytes:bytes,textureBytes:0,templateBytes:0,instanceBufferBytes:0,overlayDebug:coverageDebug,
      castsShadow:false,staticCrownSeeds:canopySeeds.length,materials:1},
    impostor:{requested:false,status:'disabled',atlasLoaded:false,cards:0,triangles:0,textureBytes:0}};
  return group;
}
