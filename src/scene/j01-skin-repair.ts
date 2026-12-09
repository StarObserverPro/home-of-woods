import * as THREE from 'three';
import type {Resources} from './resources.ts';

type Seam={a:number;b:number;sourceA:number;sourceB:number};
const canonical=(name:string)=>name.toLowerCase().replace(/[^a-z0-9]/g,'');

/** Close the admitted J01 boot shell onto its sole without changing the rig. */
export function repairJ01Skin(resources:Resources,actor:THREE.Object3D){
  const skins:THREE.SkinnedMesh[]=[];
  actor.traverse(object=>{if(object instanceof THREE.SkinnedMesh)skins.push(object);});
  const part=(mesh:THREE.Object3D)=>{
    for(let node:THREE.Object3D|null=mesh;node&&node!==actor;node=node.parent){
      if(typeof node.userData.j01Part==='string')return node.userData.j01Part as string;
    }
    return '';
  };
  // New surface preparation splits the atlas into face and boot-upper indices.
  // Repair the indexed boot upper; raw/older fitted assets still use the face atlas.
  const body=skins.find(mesh=>mesh.userData.j01BootSurface===true)??skins.find(mesh=>part(mesh)==='face');
  const soles=skins.filter(mesh=>{
    if(part(mesh)!=='boots')return false;
    mesh.geometry.computeBoundingBox();const bounds=mesh.geometry.boundingBox!;
    return bounds.max.y-bounds.min.y<.00001&&Math.abs(bounds.min.y)<.001;
  });
  const report={repaired:false,openings:0,stitchedEdges:0,removedTriangles:0,addedTriangles:0,maximumOriginalGap:0,groundY:0};
  const changes:Array<{mesh:THREE.SkinnedMesh;geometry:THREE.BufferGeometry;material:THREE.Material|THREE.Material[];replacement:THREE.BufferGeometry;frustumCulled:boolean}>=[];
  let disposed=false;
  const result={stats:()=>({...report}),dispose(){
    if(disposed)return;disposed=true;
    for(const {mesh,geometry,material,replacement,frustumCulled} of changes){
      mesh.geometry=geometry;mesh.material=material;mesh.frustumCulled=frustumCulled;resources.releaseOwned(replacement);
    }
  }};
  if(!body||soles.length!==1)return result;
  const sole=soles[0],source=body.geometry,index=source.getIndex();
  const positions=source.getAttribute('position'),joints=source.getAttribute('skinIndex'),weights=source.getAttribute('skinWeight');
  if(!index||!joints||!weights)return result;
  const names=body.skeleton.bones.map(bone=>canonical(bone.name));
  const footJoints=new Set(names.flatMap((name,i)=>/^(foot|ball)[lr]$/.test(name)?[i]:[]));
  const soleNames=new Map(sole.skeleton.bones.map((bone,i)=>[canonical(bone.name),i]));
  const jointMap=names.map(name=>soleNames.get(name));
  if(footJoints.size!==4||jointMap.some(value=>value===undefined))return result;
  const bindToSole=sole.bindMatrix.clone().invert().multiply(body.bindMatrix);
  // The bottom patches were flattened independently from the boot upper. Their
  // old outline cannot be used as the upper seam; recover that seam from the
  // actual face/hand/boot atlas mesh, welding only its duplicated UV positions.
  const welded=new Map<string,number>(),representatives:number[]=[],remap:number[]=[];
  for(let vertex=0;vertex<positions.count;vertex++){
    const key=[positions.getX(vertex),positions.getY(vertex),positions.getZ(vertex)].map(value=>Math.round(value*1e5)).join(',');
    let id=welded.get(key);
    if(id===undefined){id=representatives.length;welded.set(key,id);representatives.push(vertex);}
    remap.push(id);
  }
  const edges=new Map<string,{count:number;seam:Seam}>();
  for(let offset=0;offset<index.count;offset+=3){
    const face=[index.getX(offset),index.getX(offset+1),index.getX(offset+2)];
    for(let edge=0;edge<3;edge++){
      const sourceA=face[edge],sourceB=face[(edge+1)%3],a=remap[sourceA],b=remap[sourceB];
      if(a===b)continue;
      const key=Math.min(a,b)+':'+Math.max(a,b),prior=edges.get(key);
      if(prior)prior.count++;else edges.set(key,{count:1,seam:{a,b,sourceA,sourceB}});
    }
  }
  const footWeight=(vertex:number)=>{
    let weight=0;
    for(let channel=0;channel<joints.itemSize;channel++)if(footJoints.has(joints.getComponent(vertex,channel)))weight+=weights.getComponent(vertex,channel);
    return weight;
  };
  const ankleHeights=[names.indexOf('footl'),names.indexOf('footr')].map(joint=>
    new THREE.Vector3().setFromMatrixPosition(body.skeleton.boneInverses[joint].clone().invert()).applyMatrix4(body.bindMatrix.clone().invert()).y);
  const ceiling=Math.min(...ankleHeights)*.45;
  const seams=[...edges.values()].filter(({count,seam})=>count===1&&[seam.sourceA,seam.sourceB].every(vertex=>
    positions.getY(vertex)<ceiling&&positions.getY(vertex)>-.001&&footWeight(vertex)>.98)).map(value=>value.seam);
  const neighbors=new Map<number,number[]>();
  for(const {a,b} of seams){
    if(!neighbors.has(a))neighbors.set(a,[]);if(!neighbors.has(b))neighbors.set(b,[]);
    neighbors.get(a)!.push(b);neighbors.get(b)!.push(a);
  }
  if(!neighbors.size||[...neighbors.values()].some(list=>list.length!==2))return result;
  const remaining=new Set(neighbors.keys()),loops:number[][]=[];
  while(remaining.size){
    const first=remaining.values().next().value!,loop=[first];remaining.delete(first);
    let previous=-1,current=first;
    while(true){
      const next=neighbors.get(current)!.find(value=>value!==previous)!;
      if(next===first)break;
      if(!remaining.has(next))return result;
      loop.push(next);remaining.delete(next);previous=current;current=next;
    }
    loops.push(loop);
  }
  if(loops.length!==4)return result;
  const groundY=sole.geometry.boundingBox!.min.y;
  const output:number[]=[],skinIndices:number[]=[],skinWeights:number[]=[],triangles:number[]=[];
  const point=new THREE.Vector3();
  const vertex=(sourceVertex:number,bottom=false)=>{
    point.fromBufferAttribute(positions,sourceVertex).applyMatrix4(bindToSole);
    if(bottom)point.y=groundY;
    const id=output.length/3;output.push(point.x,point.y,point.z);
    for(let channel=0;channel<4;channel++){
      skinIndices.push(jointMap[joints.getComponent(sourceVertex,channel)]!);
      skinWeights.push(weights.getComponent(sourceVertex,channel));
    }
    return id;
  };
  for(const seam of seams){
    const a=vertex(seam.sourceA),b=vertex(seam.sourceB),lowerA=vertex(seam.sourceA,true),lowerB=vertex(seam.sourceB,true);
    // Reverse the source boundary edge so the new side wall closes it.
    triangles.push(b,a,lowerA,b,lowerA,lowerB);
    report.maximumOriginalGap=Math.max(report.maximumOriginalGap,positions.getY(seam.sourceA)-groundY,positions.getY(seam.sourceB)-groundY);
  }
  for(const loop of loops){
    const contour=loop.map(id=>new THREE.Vector2(positions.getX(representatives[id]),positions.getZ(representatives[id])));
    const ids=loop.map(id=>vertex(representatives[id],true));
    for(const [a,b,c] of THREE.ShapeUtils.triangulateShape(contour,[])){
      const first=contour[a],second=contour[b],third=contour[c];
      const up=(second.y-first.y)*(third.x-first.x)-(second.x-first.x)*(third.y-first.y);
      triangles.push(ids[a],ids[up<0?b:c],ids[up<0?c:b]);
    }
  }
  const geometry=resources.own(new THREE.BufferGeometry());
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(output,3));
  geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(skinIndices,4));
  geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(skinWeights,4));
  geometry.setIndex(triangles);geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
  // The prepared leather's normal/roughness textures consume rest-space UV1.
  // New bottom and wall faces have no inherited atlas topology.
  const normal=geometry.getAttribute('normal'),position=geometry.getAttribute('position');
  const uv=new Float32Array(position.count*2);
  for(let i=0;i<position.count;i++){
    const x=Math.abs(normal.getX(i)),y=Math.abs(normal.getY(i)),z=Math.abs(normal.getZ(i));
    uv[i*2]=x>y&&x>z?-position.getZ(i):position.getX(i);
    uv[i*2+1]=y>=x&&y>=z?position.getZ(i):position.getY(i);
  }
  geometry.setAttribute('uv1',new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv.slice(),2));
  // Borrow the admitted boot lining's leather material. Its owner also owns the
  // shared skeleton and atlas; disposing this repair must release neither.
  const leather=skins.find(mesh=>part(mesh)==='boots'&&mesh!==sole&&!Array.isArray(mesh.material)&&
    mesh.material instanceof THREE.MeshStandardMaterial&&!mesh.material.map)?.material;
  changes.push({mesh:sole,geometry:sole.geometry,material:sole.material,replacement:geometry,frustumCulled:sole.frustumCulled});
  sole.geometry=geometry;if(leather)sole.material=leather;
  sole.frustumCulled=false;
  report.repaired=true;report.openings=loops.length;report.stitchedEdges=seams.length;
  report.removedTriangles=changes[0].geometry.getIndex()!.count/3;report.addedTriangles=triangles.length/3;report.groundY=groundY;
  return result;
}
