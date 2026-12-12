import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createOuterStands,bindStandLod} from '../src/scene/outer-stands.ts';
import {StandMeshData,addFringeCrown,addStandGrove} from '../src/scene/outer-stand-geometry.ts';
import {createStandField,STAND_RADIUS} from '../src/scene/outer-stand-field.ts';
import {buildClosedTerrain} from '../src/world/closed-terrain.ts';
import {buildApron,riverX,routeDistance} from '../src/world/horizon.js';
import {createTerrainSampler} from '../src/world/terrain-sampler.js';
import {makeTrees} from '../src/world/layout.ts';
import {regionAt} from '../src/world/regions.ts';
import {Resources} from '../src/scene/resources.ts';

/** Fixed real 35° / 220 u camp composition. Raycasts honor both the opaque
 * game geometry and the index slice selected for this camera. */
function checkOverlook(forest:THREE.Group,ground:THREE.BufferGeometry,apron:THREE.BufferGeometry){
  const camera=new THREE.PerspectiveCamera(75.713898,1100/760,.1,3200),target=new THREE.Vector3(-35,23.15,2);
  const pitch=35*Math.PI/180,yaw=-.13,distance=220;
  camera.position.copy(target).add(new THREE.Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(distance));
  camera.lookAt(target);camera.updateMatrixWorld();forest.updateMatrixWorld();
  const frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const renderer={domElement:{clientHeight:760},getRenderTarget:()=>null} as unknown as THREE.WebGLRenderer;
  const visible=forest.children.filter(mesh=>frustum.intersectsObject(mesh)) as THREE.Mesh[];
  let triangles=0;const scene=new THREE.Scene();
  for(const mesh of visible){
    mesh.onBeforeRender(renderer,scene,camera,mesh.geometry,mesh.material as THREE.Material,null!);
    triangles+=mesh.geometry.drawRange.count/3;
  }
  // The approved density increase allows about 120k more submitted triangles
  // than the earlier 59,960-triangle exterior at this same camera.
  assert.ok(triangles<=180000,`edge camera selected ${triangles} exterior triangles`);
  const ray=new THREE.Raycaster(),ndc=new THREE.Vector2(),material=new THREE.MeshBasicMaterial();
  const land=[new THREE.Mesh(ground,material),new THREE.Mesh(apron,material)];
  const zones=[
    ['west',.04,.24,.27,.60,.67],['east',.83,.32,.98,.60,.56],['opposite',.34,.16,.66,.30,.72],
    ['seam',.20,.55,.36,.78,.44],['ridge',.55,.12,.71,.21,.72],
  ] as const;
  const coverage:Record<string,number>={};
  for(const [name,x0,y0,x1,y1,minimum] of zones){
    let samples=0,covered=0;
    for(let row=0;row<6;row++)for(let col=0;col<8;col++){
      ndc.set(2*(x0+(x1-x0)*(col+.5)/8)-1,1-2*(y0+(y1-y0)*(row+.5)/6));
      ray.setFromCamera(ndc,camera);ray.far=Infinity;
      const surface=ray.intersectObjects(land,false)[0];
      if(!surface||Math.max(Math.abs(surface.point.x),Math.abs(surface.point.z))<105)continue;
      samples++;ray.far=surface.distance;
      if(ray.intersectObjects(visible,false).length)covered++;
    }
    coverage[name]=covered/samples;
    assert.ok(samples>=12&&coverage[name]>minimum,`${name}: ${covered}/${samples} projected exterior samples`);
  }
  material.dispose();console.log('OVERLOOK_STANDS',JSON.stringify({calls:visible.length,triangles,coverage}));
}

test('shared stand coordinates retain stream, road, roster and natural openings across all four slopes',()=>{
  const terrain=buildClosedTerrain(),apron=buildApron(terrain),sample=createTerrainSampler([terrain,apron]);
  const roster=makeTrees(),r=new Resources(),field=createStandField(sample,roster),open=[],wood=[],collar=[];
  const original=r.own.bind(r),released:number[]=[];
  r.own=resource=>{
    const index=released.push(0)-1,dispose=resource.dispose.bind(resource);
    resource.dispose=()=>{released[index]++;dispose();};return original(resource);
  };
  for(let j=-STAND_RADIUS;j<=STAND_RADIUS;j++)for(let i=-STAND_RADIUS;i<=STAND_RADIUS;i++){
    const p=field.point(i,j);
    if(p.extent<620&&p.extent>220&&Math.abs(p.signedBank)>70)
      (p.canopyMask>0?wood:open).push(p);
    if(!p.showTree)continue;
    if(p.extent<155){
      collar.push(p);assert.equal(regionAt(p.x,p.z),null);
      assert.ok(roster.every(t=>Math.hypot(p.x-t.x,p.z-t.z)>=(t.role==='scenery'?4.1:9)));
    }
    assert.ok(Math.abs(p.x-riverX(p.z))>=15&&routeDistance(p.x,p.z)>5.7);
  }
  assert.ok(collar.length>=30);assert.ok(wood.length>open.length&&open.length>35);
  for(const p of [...wood.slice(0,5),...collar.slice(-5)].reverse())assert.deepEqual(field.point(p.i,p.j),p);
  const forest=createOuterStands(r,sample,roster),s=forest.userData.stands;
  console.log('OUTER_STANDS',JSON.stringify({...s,trees:forest.userData.trees,collar:collar.length,openSamples:open.length,woodSamples:wood.length}));
  assert.ok(s.cheapTriangles<s.richTriangles&&s.groveTips>s.groves*3);
  assert.ok(s.tiles>10&&s.tiles<115&&s.instanceBufferBytes===0&&s.textureBytes===0);
  assert.ok(s.geometryBytes<9*1024*1024&&s.indexTriangleCapacity>s.cheapTriangles);
  for(const sector of Object.values(s.sectors) as {area:number;trees:number}[])assert.ok(sector.area>180000&&sector.trees>100);
  assert.equal(Object.keys(s.sectors).length,4);
  for(const object of forest.children){
    const mesh=object as THREE.Mesh;
    const material=mesh.material as THREE.MeshStandardMaterial;
    assert.ok(material.vertexColors&&!material.normalMap&&!material.bumpMap&&!material.roughnessMap&&!material.map);
    assert.ok(mesh.frustumCulled&&!mesh.castShadow&&mesh.userData.forestChannel==='outer');
    assert.ok(mesh.geometry.boundingSphere!.radius<1000);
    assert.ok(mesh.userData.stand.anchors+mesh.userData.stand.canopyArea>0);
  }
  checkOverlook(forest,terrain,apron);
  r.dispose();r.dispose();assert.ok(released.length>s.tiles&&released.every(n=>n===1));
  terrain.dispose();apron.dispose();
});

test('each small conifer keeps its supported stem and an overlapping second whorl in both views',()=>{
  const field=createStandField(()=>33,[]);
  const p={...field.point(14,2),kind:'spruce' as const,x:175,y:33,z:14,extent:175};
  const data=new StandMeshData(),seed=addFringeCrown(data,p);
  for(const indices of [[...data.shared,...data.detailed],[...data.shared,...data.cheap]]){
    const heights=[...new Set(indices)].map(i=>data.positions[3*i+1]-p.y);
    assert.ok(Math.min(...heights)<0);assert.ok(Math.abs(Math.max(...heights)-seed.height)<.01);
    assert.ok(new Set(heights.filter(h=>h>seed.height*.32&&h<seed.height*.80)).size>=4);
  }
});

test('one land-supported group has separate crown peaks and low saddles, and warm and cool stands vary in hue',()=>{
  const sample=(x:number,z:number)=>65+.18*x-.07*z;
  const p={...createStandField(sample,[]).point(18,5),kind:'spruce' as const};
  const cool=new StandMeshData(),warm=new StandMeshData();
  addStandGrove(cool,{...p,groveTone:0},23,sample);addStandGrove(warm,{...p,groveTone:1},23,sample);
  const relative:number[]=[],peaks:number[]=[];
  for(let i=0;i<cool.positions.length;i+=3){
    const dy=cool.positions[i+1]-sample(cool.positions[i],cool.positions[i+2]);
    relative.push(dy);if(cool.normals[i+1]>.90)peaks.push(dy);
  }
  assert.ok(peaks.length>=4&&new Set(peaks).size>=4);
  assert.ok(Math.min(...relative)<Math.max(...peaks)*.3);
  const redGreen=(m:StandMeshData)=>m.colors.filter((_,i)=>i%3===0).reduce((a,v)=>a+v,0)/m.colors.filter((_,i)=>i%3===1).reduce((a,v)=>a+v,0);
  assert.ok(redGreen(warm)>redGreen(cool)*1.15);
});

test('a cheap reflected pass selects its own index slice without changing the main camera history or uploading buffers',()=>{
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(4,4,4),new THREE.MeshStandardMaterial());
  mesh.geometry.computeBoundingSphere();const lod=bindStandLod(mesh,12,6,3,20);
  const main=new THREE.PerspectiveCamera(45,1,.1,3200),mirror=main.clone();
  main.position.z=120;main.updateMatrixWorld();mirror.position.z=800;mirror.updateMatrixWorld();
  const renderer={domElement:{clientHeight:760},getRenderTarget:()=>null} as unknown as THREE.WebGLRenderer;
  const scene=new THREE.Scene(),draw=(camera:THREE.Camera)=>mesh.onBeforeRender(renderer,scene,camera,mesh.geometry,mesh.material,null!);
  draw(main);assert.deepEqual(mesh.geometry.drawRange,{start:0,count:18});
  draw(mirror);assert.deepEqual(mesh.geometry.drawRange,{start:12,count:9});
  for(let i=0;i<60;i++)draw(main);
  assert.equal(lod.changes,0);assert.equal(lod.detailedSubmissions,61);
  assert.equal(mesh.geometry.index!.version,0);mesh.geometry.dispose();mesh.material.dispose();
});

test('far stands retain each scallop of the canopy on a single slope-following surface',()=>{
  const sample=(x:number,z:number)=>13+.15*x+.075*z;
  const p={...createStandField(sample,[]).point(27,5),kind:'spruce' as const};
  const far=new StandMeshData(),close=new StandMeshData();
  const a=addStandGrove(far,p,23,sample),b=addStandGrove(close,{...p,extent:355},23,sample);

  assert.ok(p.extent>620);
  assert.deepEqual(a,b);
  assert.equal(far.reliefGroups,1);
  assert.equal(far.shared.length/3,far.reliefTriangles);
  assert.equal(far.reliefTriangles,2*(far.groveTips-1));
  assert.equal(far.positions.length/3,1+far.reliefTriangles);
  assert.ok(far.shared.length<close.shared.length/2);
  assert.ok(far.canopyArea>0);
  // At 540 u a group uses the same original tip count as its solid form.
  const equivalent=new StandMeshData();
  addStandGrove(equivalent,{...p,extent:540},23,sample);
  assert.ok(Math.abs(equivalent.canopyArea-close.canopyArea)<1e-6);
  for(let i=3;i<equivalent.positions.length;i+=3){
    const [x,,z]=equivalent.positions.slice(i,i+3);
    assert.ok(close.positions.some((v,j)=>j%3===0&&v===x&&close.positions[j+2]===z));
  }
  for(let i=0;i<far.positions.length;i+=3){
    const [x,y,z]=far.positions.slice(i,i+3);
    assert.ok(y>sample(x,z));
  }
});
