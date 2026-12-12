import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createCampOcclusion} from '../src/scene/lighting/camp-occlusion.ts';
import {Resources} from '../src/scene/resources.ts';
import {createState} from '../src/domain/state.ts';
import {makeTrees} from '../src/world/layout.ts';
import {OCCLUSION} from '../src/content/occlusion.ts';
import {WORLD} from '../src/content/world.ts';
import {createStandField,standRandom,STAND_RADIUS} from '../src/scene/outer-stand-field.ts';
import {regionAt} from '../src/world/regions.ts';
import {riverX,routeDistance} from '../src/world/horizon.js';

test('exterior crowns shade the fine grid, including across its boundary, and never restore a stump',t=>{
  const r=new Resources(),scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera();
  const tree=makeTrees().find(t=>t.role==='managed'&&t.x<0)!,state=createState([tree]);
  const outerSeeds=[{x:121,z:-55,radius:7,height:18},{x:WORLD.maxX+3,z:-29,radius:6,height:18}];
  const scenery={...tree,id:'scenic',role:'scenery' as const,x:88,z:29,woodland:undefined,scale:2};
  const scenicCrowns=new Map([[scenery.id,{radius:2,height:6}]]);
  const ao=createCampOcclusion({resources:r,scene,trees:[tree,scenery],scenicCrowns,props:new Map(),buildingSources:new Map(),
    campRoots:new Map(),interactionRoots:()=>[],outerSeeds,surfaceAt:()=>0});
  t.after(()=>{ao.dispose();r.dispose();});
  const material=r.own(new THREE.MeshStandardMaterial());
  ao.bindMaterial(material);
  const shader={vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader,
    uniforms:THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms)};
  material.onBeforeCompile(shader,{} as THREE.WebGLRenderer);
  const fine=shader.uniforms.howAOCore.value as THREE.DataTexture;
  const density=(x:number,z:number,channel=0)=>{
    const {data,width,height}=fine.image;
    const ix=Math.round((x-WORLD.minX)/(WORLD.maxX-WORLD.minX)*(width-1));
    const iz=Math.round((z-WORLD.minZ)/(WORLD.maxZ-WORLD.minZ)*(height-1));
    return data[4*(iz*width+ix)+channel];
  };
  ao.update(state,0,camera,0);
  const atFringe=density(121,-55),atSeam=density(WORLD.maxX,-29);
  assert.ok(atFringe>0&&atSeam>0&&density(tree.x,tree.z)>0);
  assert.equal(density(scenery.x,scenery.z,2),Math.round(255*6*scenery.scale/OCCLUSION.canopyHeightRange));
  assert.equal(density(scenery.x+8,scenery.z),0,'a wider legacy fallback radius must not override measured crowns');
  const version=fine.version;
  ao.update(state,OCCLUSION.forestRefreshSeconds,camera,0);
  assert.equal(fine.version,version);
  state.forestry.slots[tree.id].status='stump';
  ao.update(state,OCCLUSION.forestRefreshSeconds,camera,0);
  assert.equal(density(tree.x,tree.z),0);
  assert.equal(density(121,-55),atFringe);
  assert.equal(density(WORLD.maxX,-29),atSeam);
});

test('opposite slopes do not copy one another and displaced leaders recheck terrain and exclusions',()=>{
  const sample=(x:number,z:number)=>50+.03*x-.025*z;
  const field=createStandField(sample,[]);
  let mirrors=0,pairs=0,displaced=0,rechecked=false;
  for(let j=-STAND_RADIUS;j<=STAND_RADIUS;j++)for(let i=1;i<=STAND_RADIUS;i++){
    if(standRandom(i,j)===standRandom(-i,-j))mirrors++;
    pairs++;
  }
  assert.ok(mirrors<pairs*.01,'opposite slopes share the same stand seed');
  for(let i=-14;i<=14;i++)for(let j=-14;j<=14;j++){
    const center=field.point(i,j);
    if(!center.showTree||!center.groveEligible)continue;
    const leader=field.emergent(center);
    if(!leader.showTree||leader.extent>150)continue;
    const separation=Math.hypot(leader.x-center.x,leader.z-center.z);
    assert.ok(separation>0,'a tree shares its crown group centre');
    assert.equal(leader.y,sample(leader.x,leader.z));
    assert.deepEqual(field.emergent(field.point(i,j)),leader);
    assert.equal(regionAt(leader.x,leader.z),null);
    assert.ok(routeDistance(leader.x,leader.z)>5.7&&Math.abs(leader.x-riverX(leader.z))>=18);
    displaced++;
    if(rechecked||separation<4.2)continue;
    const guarded=createStandField(sample,[{x:leader.x,z:leader.z,role:'scenery'}]);
    const sameCell=guarded.point(i,j);
    assert.ok(sameCell.showTree);
    assert.equal(guarded.emergent(sameCell).showTree,false,'a root moved onto a reserved slot');
    rechecked=true;
  }
  assert.ok(displaced>0&&rechecked);
});
