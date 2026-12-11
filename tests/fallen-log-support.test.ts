import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createFallenLogSupport,FALLEN_LOG_CONTACT_DEPTH} from '../src/scene/fallen-log-support.ts';
import {Models} from '../src/scene/models.ts';
import {Resources} from '../src/scene/resources.ts';
import {makeTrees} from '../src/world/layout.ts';
import {createState} from '../src/domain/state.ts';
import {heightAt} from '../src/world/surface.ts';
import {createUnderstory} from '../src/scene/understory.js';
import {chunkKey} from '../src/world/regions.ts';

type Point={x:number;y:number;z:number};
function terrainFromStrips(xs:readonly number[],height:(x:number,z:number)=>number){
  const triangles:[Point,Point,Point][]=[];
  for(let i=1;i<xs.length;i++){
    const a={x:xs[i-1],y:height(xs[i-1],-3),z:-3},b={x:xs[i],y:height(xs[i],-3),z:-3};
    const c={x:xs[i-1],y:height(xs[i-1],3),z:3},d={x:xs[i],y:height(xs[i],3),z:3};
    triangles.push([a,c,b],[b,c,d]);
  }
  return triangles;
}

/** Independent dense triangle-interior audit, not the production clipping path. */
function inspectHull(geometry:THREE.BufferGeometry,matrix:THREE.Matrix4,height:(x:number,z:number)=>number,steps=24){
  const position=geometry.getAttribute('position'),index=geometry.index!;
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),point=new THREE.Vector3();
  let minimum=Infinity,left=Infinity,right=Infinity,count=0;
  for(let face=0;face<index.count;face+=3){
    a.fromBufferAttribute(position,index.getX(face)).applyMatrix4(matrix);
    b.fromBufferAttribute(position,index.getX(face+1)).applyMatrix4(matrix);
    c.fromBufferAttribute(position,index.getX(face+2)).applyMatrix4(matrix);
    for(let u=0;u<=steps;u++)for(let v=0;v<=steps-u;v++){
      point.copy(a).multiplyScalar(1-(u+v)/steps).addScaledVector(b,u/steps).addScaledVector(c,v/steps);
      const gap=point.y-height(point.x,point.z);minimum=Math.min(minimum,gap);count++;
      if(point.x<matrix.elements[12]-.45)left=Math.min(left,gap);
      if(point.x>matrix.elements[12]+.45)right=Math.min(right,gap);
    }
  }
  return {minimum,left,right,count};
}

test('a rigid body follows planar longitudinal and transverse slopes with its whole lower face supported',t=>{
  const body=new THREE.BoxGeometry(2,.4,.5);t.after(()=>body.dispose());
  const support=createFallenLogSupport(body,new THREE.Matrix4());
  for(const [dx,dz]of [[0,0],[.4,0],[0,-.35],[.25,.3]]){
    const height=(x:number,z:number)=>dx*x+dz*z;
    const seated=support.place(0,0,height,terrainFromStrips([-3,3],height));
    const audit=inspectHull(body,seated.matrix,height);
    assert.ok(Math.abs(audit.minimum+FALLEN_LOG_CONTACT_DEPTH)<1e-6,`full hull clearance ${audit.minimum}`);
    assert.ok(Math.abs(audit.left+FALLEN_LOG_CONTACT_DEPTH)<1e-6);
    assert.ok(Math.abs(audit.right+FALLEN_LOG_CONTACT_DEPTH)<1e-6);
    const up=new THREE.Vector3(0,1,0).transformDirection(seated.matrix),expected=new THREE.Vector3(-dx,1,-dz).normalize();
    assert.ok(up.distanceTo(expected)<1e-6,'the shared frame follows the soil plane, including cross slope');
    assert.ok(Math.abs(seated.matrix.determinant()-1)<1e-8,'seating preserves rigid scale and outward winding');
    assert.equal(seated.placementEvaluations,17,'the initial placement solve is bounded');
  }
});

test('a soil ridge crossing a face interior supports the log even when all original bottom corners miss it',t=>{
  const body=new THREE.BoxGeometry(2,.4,.5);t.after(()=>body.dispose());
  const height=(x:number,z:number)=>.18*Math.max(0,1-Math.abs(x-.2)/.55)+.05*z;
  const seated=createFallenLogSupport(body,new THREE.Matrix4()).place(0,0,height,
    terrainFromStrips([-3,-.35,.2,.75,3],height));
  const audit=inspectHull(body,seated.matrix,height,72);
  assert.ok(audit.minimum>=-FALLEN_LOG_CONTACT_DEPTH-1e-7,`interior ridge clearance ${audit.minimum}`);
  assert.ok(audit.minimum<.002,'the rigid log rests on the ridge, instead of hovering above its entire footprint');
  const point=new THREE.Vector3(),position=body.getAttribute('position');let vertexOnlyLift=-Infinity;
  const vertexOnlyFrame=new THREE.Matrix4();
  for(let i=0;i<position.count;i++){
    point.fromBufferAttribute(position,i);
    vertexOnlyLift=Math.max(vertexOnlyLift,height(point.x,point.z)-point.y);
  }
  vertexOnlyFrame.elements[13]=vertexOnlyLift-FALLEN_LOG_CONTACT_DEPTH;
  assert.ok(inspectHull(body,vertexOnlyFrame,height,72).minimum<-.10,
    'the negative control seats every original corner but intersects the hidden interior ridge');
});

function fixture(){
  const resources=new Resources(),trees=makeTrees(),models=new Models(resources);
  const forest=models.createForest(trees),understory=createUnderstory(resources,trees,forest.selections);
  const parts=['log','hollow','moss','snag'].map(name=>understory.group.getObjectByName(`understory-${name}`) as THREE.InstancedMesh);
  return {resources,models,understory,parts,state:createState(trees)};
}

test('all twelve real fallen logs clear the exact terrain and carry their end, moss and branch in one host frame',t=>{
  const {resources,models,understory,parts}=fixture();t.after(()=>{models.clear();resources.dispose();});
  const [body]=parts,bodyLocal=new THREE.Matrix4().makeRotationZ(Math.PI/2).scale(new THREE.Vector3(.25,1.7,.23));
  const localInverse=bodyLocal.clone().invert(),matrix=new THREE.Matrix4(),other=new THREE.Matrix4(),frame=new THREE.Matrix4();
  const local=new THREE.Object3D();
  const attachments=[
    {position:[-.85,0,0],scale:[.16,.018,.14],rotation:[0,0,Math.PI/2]},
    {position:[0,.17,0],scale:[.45,.06,.15],rotation:[0,0,0]},
    {position:[.2,.15,0],scale:[.05,.5,.05],rotation:[.6,0,.5]},
  ];
  assert.equal(body.count,12);assert.ok(parts.every(part=>part.count===body.count));
  let checked=0;
  for(let instance=0;instance<body.count;instance++){
    body.getMatrixAt(instance,matrix);frame.multiplyMatrices(matrix,localInverse);
    const audit=inspectHull(body.geometry,matrix,heightAt);checked+=audit.count;
    assert.ok(audit.minimum>=-FALLEN_LOG_CONTACT_DEPTH-3e-5,`log ${instance}: no deep terrain intersection (${audit.minimum})`);
    assert.ok(audit.minimum<=.003,`log ${instance}: supported (${audit.minimum})`);
    assert.ok(audit.left<.025&&audit.right<.025,`log ${instance}: both longitudinal support regions remain close to soil (${audit.left},${audit.right})`);
    const up=new THREE.Vector3(0,1,0).transformDirection(frame);
    assert.ok(Math.acos(Math.min(1,up.y))<=.65+1e-6,'inclination stays within the placement contract');
    for(let part=0;part<attachments.length;part++){
      const spec=attachments[part];local.position.fromArray(spec.position);local.scale.fromArray(spec.scale);
      local.rotation.set(...spec.rotation as [number,number,number]);local.updateMatrix();
      const expected=frame.clone().multiply(local.matrix);parts[part+1].getMatrixAt(instance,other);
      assert.ok(other.elements.every((value,index)=>Math.abs(value-expected.elements[index])<1e-5),
        `${parts[part+1].name} inherits its host, including slope and joint offsets`);
    }
  }
  assert.ok(checked>100000,'the independent check includes face interiors across the full roster');
  assert.ok(Number(understory.stats().capacityTriangles)<160000,'the denser understory remains within its bounded triangle budget');
  assert.equal(understory.stats().batches,10,'seating adds no new draw batches');
});

test('whole fallen-log assemblies survive view compaction and chunk removal without idle uploads',t=>{
  const {resources,models,understory,parts,state}=fixture();t.after(()=>{models.clear();resources.dispose();});
  const original=parts.map(mesh=>Float32Array.from(mesh.instanceMatrix.array));
  const first=new THREE.Matrix4();parts[0].getMatrixAt(0,first);
  const target=new THREE.Vector3().setFromMatrixPosition(first),camera=new THREE.PerspectiveCamera(42,1.5,.1,10);
  camera.position.copy(target).add(new THREE.Vector3(2,1.2,3));camera.lookAt(target);camera.updateMatrixWorld();
  understory.update(state,undefined,1,{camera,guard:0});
  assert.ok(parts[0].count>0&&parts[0].count<12);
  assert.ok(parts.every(mesh=>mesh.count===parts[0].count),'all four parts share one view decision');
  const versions=parts.map(mesh=>[mesh.instanceMatrix.version,mesh.instanceColor!.version]);
  for(let frame=0;frame<6;frame++)understory.update(state,undefined,1,{camera,guard:0});
  assert.deepEqual(parts.map(mesh=>[mesh.instanceMatrix.version,mesh.instanceColor!.version]),versions);
  const away=camera.clone();away.position.copy(camera.position);away.lookAt(camera.position.clone().add(camera.position.clone().sub(target)));away.updateMatrixWorld();
  understory.update(state,undefined,1,{camera:away,guard:0});const currentCounts=parts.map(mesh=>mesh.count);
  understory.update(state,undefined,1,{camera:away,forecastCameras:[camera],guard:0});
  assert.deepEqual(parts.map(mesh=>mesh.count),currentCounts,'forecast-only objects stay out of current submissions');
  understory.update(state,undefined,1,{camera,guard:0});
  const active=new Set([chunkKey(target)]);understory.update(state,active,2);
  assert.ok(parts.every(mesh=>mesh.count===parts[0].count),'all four parts share the host chunk');
  active.clear();understory.update(state,active,3);assert.ok(parts.every(mesh=>mesh.count===0));
  understory.update(state,undefined,4);
  parts.forEach((mesh,index)=>{assert.equal(mesh.count,12);assert.deepEqual(Float32Array.from(mesh.instanceMatrix.array),original[index]);});
});
