import * as THREE from 'three';
import {WORLD} from '../content/world.ts';
import {sampleGorgeLandform} from '../world/gorge-landform.ts';
import {buildApron,buildRiver} from '../world/horizon.js';
import {createTerrainSampler} from '../world/terrain-sampler.js';
import {createGroundMaterial} from './ground-material.ts';
import {paintSceneryTrails} from './trail-material.js';
import {createOuterForest} from './outer-forest.js';
import type {ForestVisualMode} from './outer-forest.js';
import type {StandPlan} from './stand-plan.ts';
import type {ImpostorAtlas} from './impostors/runtime.ts';
import {createRocks,portalProps} from './landscape-props.js';
import type {Resources} from './resources.ts';
import type {CanopySeed} from '../world/occlusion.ts';
import type {Tree} from '../world/layout.ts';

/** Decorative extension of the scene-owned terrain. No navigation, IDs or save state. */
export function createHorizon(r:Resources,ground:THREE.BufferGeometry,trees:Tree[],visual:ForestVisualMode='mass',atlas?:ImpostorAtlas,baked?:StandPlan){
  const group=new THREE.Group();group.name='continuous-valley-horizon';
  const geometry=r.own(buildApron(ground)),material=createGroundMaterial(r),compile=material.onBeforeCompile;
  const positions=geometry.getAttribute('position'),landforms=new Float32Array(positions.count*4);
  for(let i=0;i<positions.count;i++){const x=positions.getX(i),z=positions.getZ(i),f=Math.max(Math.abs(x),Math.abs(z))<=150?sampleGorgeLandform(x,z):{exposedRock:0,scree:0,soilPocket:1,drainage:0};landforms.set([f.exposedRock,f.scree,f.soilPocket,f.drainage],i*4);}
  geometry.setAttribute('groundLandform',new THREE.BufferAttribute(landforms,4));
  material.vertexColors=true;
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.fragmentShader=shader.fragmentShader.replace('diffuseColor.rgb=groundCover(vGroundXZ);',`
      float outerDistance=max(abs(vGroundXZ.x),abs(vGroundXZ.y));
      diffuseColor.rgb=mix(groundCover(vGroundXZ),vColor.rgb,smoothstep(150.,240.,outerDistance));
      float exposed=(1.-smoothstep(.49,.73,vGroundUp))*smoothstep(151.,177.,outerDistance);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.26,.30,.28)*(.92+.08*sin(vGroundWorld.y*.23+vGroundWorld.x*.04)),exposed*.88);`);
  };
  const groundKey=material.customProgramCacheKey();
  material.customProgramCacheKey=()=> `${groundKey}:continuous-horizon-ground-r3`;
  paintSceneryTrails(material);
  const apron=new THREE.Mesh(geometry,material);apron.name='continuous-exterior-apron';apron.receiveShadow=true;
  const sample=createTerrainSampler([ground,geometry]),params=import.meta.env?.DEV?new URLSearchParams(globalThis.location?.search):null;
  const forest=createOuterForest(r,sample,trees,{mode:visual,atlas,baked,coverageDebug:!!params?.has('inspect')&&params.get('standDebug')==='coverage'});
  const rocks=createRocks(r,sample),portals=portalProps(r,sample);
  group.add(apron,forest,rocks,portals);
  // Creek owns presentation of every segment and shares its reflection/lighting uniforms.
  const riverExtensions=[[-720,WORLD.minZ],[WORLD.maxZ,720]].map(([start,end])=>r.own(buildRiver(start,end).translate(0,-WORLD.waterY,0)));
  let disposed=false;
  return {group,groundGeometry:geometry,riverExtensions,canopySeeds:forest.userData.canopySeeds as CanopySeed[],surfaceAt:sample,
    stats(){
      const measure=(root:THREE.Object3D)=>{let meshes=0,triangles=0;root.traverse(object=>{if(object instanceof THREE.Mesh){meshes++;triangles+=object.userData.stand?.richTriangles??(object.geometry.index?.count??object.geometry.getAttribute('position').count)/3*(object instanceof THREE.InstancedMesh?object.count:1);}});return {meshes,triangles};};
      const {meshes,triangles}=measure(group),components={apron:measure(apron),forest:measure(forest),rocks:measure(rocks),portals:measure(portals)};
      const {canopySeeds:_,...forestSummary}=forest.userData;
      if(forestSummary.stands){
        const lod={changes:0,detailedSubmissions:0,cheapSubmissions:0,partialSubmissions:0};
        for(const mesh of forest.children){
          const s=mesh.userData.stand?.lod;if(!s)continue;
          lod.changes+=s.changes;lod.detailedSubmissions+=s.detailedSubmissions;lod.cheapSubmissions+=s.cheapSubmissions;lod.partialSubmissions+=s.partialSubmissions;
        }
        forestSummary.stands={...forestSummary.stands,lod};
      }
      return {meshes,triangles,components,forest:forestSummary,seam:{...geometry.userData},riverExtensions:riverExtensions.length,disposed};
    },
    dispose(){if(disposed)return;disposed=true;group.removeFromParent();group.clear();},
  };
}
