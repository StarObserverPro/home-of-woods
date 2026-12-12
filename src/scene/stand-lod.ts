import * as THREE from 'three';
import {standRandom} from './outer-stand-field.ts';
import type {StandMeshData} from './outer-stand-geometry.ts';
import type {CrownSite} from './stand-plan.ts';

const divisions=8;
const center=new THREE.Vector3();

/** Classify entire sprays, never individual triangles. The permanent silhouette
 * is a single suffix. Each step makes another small, spatially scattered set
 * of branches visible, with no second draw, blend, texture or buffer upload. */
export function createStandBands(){
  const bins=Array.from({length:divisions},()=>[] as number[]);
  return {
    collect(data:StandMeshData,p:CrownSite){
      if(!data.detailed.length)return;
      const chance=standRandom(p.i,p.j,1553);
      const bin=bins[Math.floor(chance*divisions)];
      for(const index of data.detailed)bin.push(index);
      data.detailed.length=0;
    },
    finish(data:StandMeshData){
      const starts=[0];
      for(const bin of bins){
        if(!bin.length)continue;
        for(const index of bin)data.detailed.push(index);
        starts.push(data.detailed.length);
      }
      return starts;
    },
  };
}

export function bindStandLod(mesh:THREE.Mesh,detail:number,shared:number,cheap:number,threshold:number,
  starts:readonly number[]=[0,detail]){
  const geometry=mesh.geometry,states=new WeakMap<THREE.Camera,number>();
  const summary={changes:0,detailedSubmissions:0,cheapSubmissions:0,partialSubmissions:0};
  geometry.setDrawRange(detail>=cheap?0:detail,Math.max(detail,cheap)+shared);
  if(!detail&&!cheap){
    mesh.onBeforeRender=()=>{summary.cheapSubmissions++;};
    return summary;
  }
  const steps=starts.length-1;
  // Small tiles can have only one available step. The upper and lower
  // thresholds still differ, even when the view hovers at a boundary.
  const boundary=(step:number)=>threshold*(1+.86*(.5-(step+.5)/steps));
  mesh.onBeforeRender=(renderer,_scene,camera)=>{
    const height=renderer.getRenderTarget()?.height??renderer.domElement.clientHeight;
    const sphere=geometry.boundingSphere!;
    center.copy(sphere.center).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    const depth=Math.max(1,-center.z-sphere.radius*.38);
    const pixels=6*Math.abs(camera.projectionMatrix.elements[5])*height/
      ((camera as THREE.OrthographicCamera).isOrthographicCamera?1:depth);
    // Draw ranges belong to the actual pass. A reflection never changes
    // the main camera's hysteresis, and a forecast never calls this hook.
    const prev=states.get(camera);
    let level=prev??0;
    while(level<steps&&pixels<boundary(level)*(prev===undefined?1:.93))level++;
    while(level>0&&pixels>boundary(level-1)*1.07)level--;
    if(prev!==undefined&&prev!==level)summary.changes++;
    states.set(camera,level);
    if(level===steps)summary.cheapSubmissions++;
    else{
      summary.detailedSubmissions++;
      if(level>0)summary.partialSubmissions++;
    }
    const start=starts[level],count=shared+detail-start+(level===steps?cheap:0);
    if(geometry.drawRange.start!==start||geometry.drawRange.count!==count)geometry.setDrawRange(start,count);
  };
  return summary;
}

/** Use the rounded normals of the authored canopy, with a low-poly facet
 * contribution like the lobes on the camp trees. No duplicated vertices. */
export function standMaterial(sharedLight=true){
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.85});
  material.userData.standHorizon=sharedLight;
  material.onBeforeCompile=shader=>{
    if(sharedLight){
      shader.vertexShader='attribute highp float standHorizon; varying vec3 vStandHorizon;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n vStandHorizon=mod(floor(standHorizon/vec3(1.,32.,1024.)),32.)/31.;');
      shader.fragmentShader='varying vec3 vStandHorizon;\n'+shader.fragmentShader;
    }
    const marker='#include <normal_fragment_begin>';
    if(!shader.fragmentShader.includes(marker))throw Error('Missing forest normal anchor');
    shader.fragmentShader=shader.fragmentShader.replace(marker,marker+`
      vec3 standFace=cross(dFdx(vViewPosition),dFdy(vViewPosition));
      float standLen2=dot(standFace,standFace);
      if(standLen2>1.e-14){
        float farStand=smoothstep(94.,354.,length(vViewPosition));
        normal=normalize(mix(normal,standFace*inversesqrt(standLen2),mix(.36,.075,farStand)));
        ${sharedLight?`
          // Neighbouring slopes share the open side of the sky. Let the
          // crown normals converge in a hollow, retaining exposed tips.
          vec2 skyTilt=vec2(.88,.47)*vStandHorizon.g-vec2(.57,.82)*vStandHorizon.b;
          vec3 skyNormal=mat3(viewMatrix)*normalize(vec3(skyTilt.x,1.3,skyTilt.y));
          float hollow=smoothstep(.02,.60,vStandHorizon.r);
          float shelter=.18*farStand+(.20+.22*farStand)*hollow;
          normal=normalize(mix(normal,skyNormal,shelter));
        `:'normal=normalize(mix(normal,mat3(viewMatrix)*vec3(0.,1.,0.),.18*farStand));'}
        nonPerturbedNormal=normal;
      }`);
  };
  material.customProgramCacheKey=()=>sharedLight?'how-stand-horizon-2':'how-stand-facets-2';
  return material;
}
