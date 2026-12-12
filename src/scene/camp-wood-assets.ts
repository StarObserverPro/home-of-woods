import * as THREE from 'three';
import type {WoodFinish} from '../content/wood-grain.ts';
import type {Resources} from './resources.ts';
import {woodCoordinates,woodMaterial} from './wood-grain.ts';

/** The wagon and crib assets batch different parts by paint. Join duplicated
 * corner positions for the grain frame only, leaving the authored mesh intact. */
function woodIslands(geometry:THREE.BufferGeometry){
  const p=geometry.getAttribute('position'),index=geometry.index;
  const parents=Array.from({length:p.count},(_,i)=>i),seen=new Map<string,number>();
  function root(i:number){
    while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}
    return i;
  }
  for(let i=0;i<p.count;i++){
    const key=[p.getX(i),p.getY(i),p.getZ(i)].map(v=>Math.round(v*1e5)).join(':');
    const previous=seen.get(key);
    if(previous===undefined)seen.set(key,i);else parents[i]=previous;
  }
  for(let i=0;i<(index?.count??p.count);i+=3){
    const a=root(index?index.getX(i):i);
    parents[root(index?index.getX(i+1):i+1)]=a;
    parents[root(index?index.getX(i+2):i+2)]=a;
  }
  const parts=new Map<number,number[]>();
  for(let i=0;i<p.count;i++){
    const key=root(i),part=parts.get(key);
    if(part)part.push(i);else parts.set(key,[i]);
  }
  return parts.values();
}

function annotateParts(geometry:THREE.BufferGeometry,seed:string,finish:WoodFinish){
  const position=geometry.getAttribute('position'),normal=geometry.getAttribute('normal');
  const coord=new THREE.BufferAttribute(new Float32Array(position.count*3),3);
  const profile=new THREE.BufferAttribute(new Float32Array(position.count*2),2);
  const tone=new THREE.BufferAttribute(new Float32Array(position.count*3),3);
  const p=new THREE.Vector3(),n=new THREE.Vector3();
  let partIndex=0;
  for(const vertices of woodIslands(geometry)){
    const ps:number[]=[],ns:number[]=[];
    for(const i of vertices){ps.push(...p.fromBufferAttribute(position,i).toArray());ns.push(...n.fromBufferAttribute(normal,i).toArray());}
    const frame=new THREE.BufferGeometry()
      .setAttribute('position',new THREE.Float32BufferAttribute(ps,3))
      .setAttribute('normal',new THREE.Float32BufferAttribute(ns,3));
    woodCoordinates(frame,'board',undefined,`${seed}:${partIndex++}`,finish);
    for(const [name,target] of [['woodCoord',coord],['woodFinish',profile],['woodTone',tone]] as const){
      const source=frame.getAttribute(name);
      vertices.forEach((vertex,j)=>{for(let k=0;k<target.itemSize;k++)target.setComponent(vertex,k,source.getComponent(j,k));});
    }
    frame.dispose();
  }
  return geometry.setAttribute('woodCoord',coord).setAttribute('woodFinish',profile).setAttribute('woodTone',tone);
}

/** Apply existing material identities to the visible wood only. Asset nodes,
 * axes, hinges, wheel pivots and the blade contact mesh stay as authored. */
export function applyCampWoodAsset(r:Resources,model:string,root:THREE.Object3D){
  if(!['axe','merchant-wagon','branches','drying-vessels'].includes(model))return;
  root.traverse(object=>{
    if(!(object instanceof THREE.Mesh)||!(object.material instanceof THREE.MeshStandardMaterial))return;
    const source=object.material;
    const isTimber=/^wood(?:Dark|Light)?$/.test(source.name);
    let finish:WoodFinish;
    if(model==='axe'&&object.name==='woodcutting_axe_handle')finish='worked';
    else if(model==='merchant-wagon'&&isTimber)finish=object.name.startsWith('wheel')?'sawn':'weathered';
    else if(model==='branches'&&isTimber)finish='bark';
    else if(model==='drying-vessels'&&object.parent?.name==='amber-bottle'&&source.color.getHexString()==='a5885b'){
      finish='worked';object.name='drying-bottle-cork';
    }else return;
    // GLTFLoader owns no mutable attributes after load. Keep the index,
    // position and normal buffers shared within the scene's resource owner.
    annotateParts(object.geometry,`${model}:${object.name}:${source.name}`,finish);
    object.material=woodMaterial(r,source.color,source.roughness,source.vertexColors);
  });
}
