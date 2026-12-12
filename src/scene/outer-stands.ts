import * as THREE from 'three';
import {RAINIER_CAMP, RAINIER_TREE_ARCHETYPES} from '../content/rainier-ecology.ts';
import type {CanopySeed} from '../world/occlusion.ts';
import type {Resources} from './resources.ts';
import {createStandField, STAND_RADIUS, standRandom} from './outer-stand-field.ts';
import type {StandPoint} from './outer-stand-field.ts';
import {addStandTree,addFringeCrown,addStandGrove,StandMeshData} from './outer-stand-geometry.ts';

type Tile={i:number;j:number;data:StandMeshData};
const tileSpan=9;
const localCenter=new THREE.Vector3();

/** These slices share their solid multi-crown groups. A non-main camera selects its
 * own draw range at submission. A forecast never adds a single color draw. */
export function bindStandLod(mesh:THREE.Mesh,detail:number,shared:number,cheap:number,threshold:number){
  const geometry=mesh.geometry,states=new WeakMap<THREE.Camera,boolean>();
  const summary={changes:0,detailedSubmissions:0,cheapSubmissions:0};
  const maxCount=Math.max(detail,cheap)+shared;
  geometry.setDrawRange(detail>=cheap?0:detail,maxCount);
  if(detail===0&&cheap===0){
    mesh.onBeforeRender=()=>{summary.cheapSubmissions++;};
    return summary;
  }
  mesh.onBeforeRender=(renderer,_scene,camera)=>{
    const actualHeight=renderer.getRenderTarget()?.height??renderer.domElement.clientHeight;
    const sphere=geometry.boundingSphere!;
    localCenter.copy(sphere.center).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    const depth=Math.max(1,-localCenter.z-sphere.radius*.65);
    // 12 u is the typical dominant crown height here. The renderer already
    // culled the tile against this pass. Only its projected detail remains.
    const pixels=6*Math.abs(camera.projectionMatrix.elements[5])*actualHeight/
      ((camera as THREE.OrthographicCamera).isOrthographicCamera?1:depth);
    const prev=states.get(camera),rich=detail>0&&pixels>threshold*(prev===true?.83:1.14);
    if(prev!==undefined&&prev!==rich)summary.changes++;
    states.set(camera,rich);if(rich)summary.detailedSubmissions++;else summary.cheapSubmissions++;
    const start=rich?0:detail,count=shared+(rich?detail:cheap);
    if(geometry.drawRange.start!==start||geometry.drawRange.count!==count)geometry.setDrawRange(start,count);
  };
  return summary;
}

export function createOuterStands(r:Resources,sample:(x:number,z:number)=>number,existing:readonly {x:number;z:number}[],coverageDebug=false){
  const group=new THREE.Group();group.name='scenery-only-altitude-forest';
  const material=r.own(new THREE.MeshStandardMaterial({vertexColors:true})),field=createStandField(sample,existing),tiles=new Map<string,Tile>();
  const grid:StandPoint[]=[],canopySeeds:CanopySeed[]=[];
  for(let j=-STAND_RADIUS;j<=STAND_RADIUS;j++)for(let i=-STAND_RADIUS;i<=STAND_RADIUS;i++)
    grid.push(field.point(i,j));
  // Each root and each group has one tile owner. Adjacent tiles sample the
  // same world-space habitat. Nothing here enters the tree roster.
  function tileFor(i:number,j:number){
    const a=Math.floor(i/tileSpan),b=Math.floor(j/tileSpan),key=a+':'+b;
    let t=tiles.get(key);
    if(!t){t={i:a,j:b,data:new StandMeshData()};t.data.debug=coverageDebug;tiles.set(key,t);}
    return t;
  }
  let trees=0,cohortCrowns=0,meshes=0,solidTriangles=0,cheapTriangles=0,capacityTriangles=0,bytes=0,canopyArea=0,groves=0,groveTips=0;
  const species:Record<string,number>={},sectors:Record<string,{area:number;trees:number}>={};
  for(const p of grid){
    if(!p.showTree)continue;
    const tile=tileFor(p.i,p.j);
    addStandTree(tile.data,p);trees++;species[p.kind]=(species[p.kind]??0)+1;
    // The occlusion owner's fixed outer field ends at 750 u. It receives the
    // same crowns/cover irrespective of LOD, position changes or camera angle.
    if(p.extent<765)canopySeeds.push({x:p.x,z:p.z,radius:p.treeWidth,height:p.treeHeight});
  }
  for(const p of grid){
    if(p.canopyMask<=.035||p.opening<.38)continue;
    const radius=(7.4+Math.max(0,p.extent-120)*.027)*(1+.37*p.habitat)*(.88+.20*p.tone);
    if(!field.groveClears(p.x,p.z,radius*1.06))continue;
    const tile=tileFor(p.i,p.j),canopy=addStandGrove(tile.data,p,radius,sample);
    if(p.extent<765)canopySeeds.push(canopy);
  }
  // Resolve the two foreground valley faces in real volumes. The higher
  // frequency lattice shares the stand habitat and crosses all tile borders.
  const subdivisions=2.38,range=Math.ceil(28*subdivisions);
  for(let j=-range;j<=range;j++)for(let i=-range;i<=range;i++){
    const p=field.point(i,j,subdivisions);
    if(!p.fringeTree)continue;
    const tile=tileFor(Math.floor(i/subdivisions),Math.floor(j/subdivisions));
    canopySeeds.push(addFringeCrown(tile.data,p));cohortCrowns++;
    species[p.kind]=(species[p.kind]??0)+1;
  }
  for(const tile of tiles.values()){
    const {data}=tile;
    if(!data.positions.length)continue;
    const geometry=r.own(data.finish()),mesh=new THREE.Mesh(geometry,material);
    const detailed=data.detailed.length,common=data.shared.length,cheap=data.cheap.length;
    const maximum=Math.max(detailed,cheap)+common,min=cheap+common;
    mesh.name=`horizon-stand-${tile.i}-${tile.j}`;mesh.userData.forestChannel='outer';
    const lod=bindStandLod(mesh,detailed,common,cheap,20+standRandom(tile.i,tile.j,353)*6);
    const count=Math.max(1,data.anchors),mean=data.meanHeight/count;
    mesh.userData.stand={tile:[tile.i,tile.j],anchors:data.anchors,canopyArea:Math.round(data.canopyArea),
      meanHeight:mean,heightDeviation:Math.sqrt(Math.max(0,data.heightSquared/count-mean**2)),
      meanHabitat:data.habitat/count,groves:data.groves,groveTips:data.groveTips,dominant:Object.entries(data.species).sort((a,b)=>b[1]-a[1])[0]?.[0]??null,
      triangleCapacity:geometry.index!.count/3,richTriangles:maximum/3,cheapTriangles:min/3,lod};
    group.add(mesh);meshes++;
    for(const attribute of Object.values(geometry.attributes))bytes+=attribute.array.byteLength;
    bytes+=geometry.index!.array.byteLength;solidTriangles+=maximum/3;cheapTriangles+=min/3;capacityTriangles+=geometry.index!.count/3;
    canopyArea+=data.canopyArea;groves+=data.groves;groveTips+=data.groveTips;
    const center=geometry.boundingSphere!.center;
    const name=Math.abs(center.x)>Math.abs(center.z)?center.x>0?'east':'west':center.z>0?'south':'north';
    const sector=sectors[name]??={area:0,trees:0};sector.area+=Math.round(data.canopyArea);sector.trees+=data.anchors;
  }
  group.userData={canopySeeds,trees:trees+cohortCrowns,triangles:solidTriangles,geometryTriangles:solidTriangles,requestedMode:'stands',effectiveMode:'stands',
    biome:RAINIER_CAMP.id,species,speciesNames:Object.fromEntries(Object.entries(RAINIER_TREE_ARCHETYPES).map(([k,s])=>[k,s.name])),
    placement:'rendered-terrain',representation:'scenery-only',stands:{seed:RAINIER_CAMP.seed,fieldSamples:grid.length,
      minXZ:-1580,maxXZ:1580,tiles:meshes,grossCanopyArea:Math.round(canopyArea),groves,groveTips,
      sectors,treeAnchors:trees,cohortCrowns,richTriangles:solidTriangles,cheapTriangles,indexTriangleCapacity:capacityTriangles,
      geometryBytes:bytes,textureBytes:0,templateBytes:0,instanceBufferBytes:0,overlayDebug:coverageDebug,
      castsShadow:false,staticCrownSeeds:canopySeeds.length,materials:1},
    impostor:{requested:false,status:'disabled',atlasLoaded:false,cards:0,triangles:0,textureBytes:0}};
  return group;
}
