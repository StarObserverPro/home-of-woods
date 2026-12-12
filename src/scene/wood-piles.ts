import * as THREE from 'three';
import type {Point} from '../content/world.ts';
import {WOOD_TONES,woodBatchToneSeed} from '../content/wood-tones.ts';
import type {InventoryStack} from '../domain/inventory.ts';
import {woodShape} from '../domain/woodcraft.ts';
import {heightAt} from '../world/surface.ts';
import {supportBundle,supportedWood} from './camp-ground-wood.ts';
import {createCampLog} from './camp-log-model.ts';
import {campRoundTimber} from './camp-timber.ts';
import type {Resources} from './resources.ts';
import {scrapGeometry,scrapMaterial} from './scrap-geometry.ts';
import {woodMaterial} from './wood-grain.ts';
import {woodToneGeometry} from './wood-tones.ts';

const UP=new THREE.Vector3(0,1,0), Z=new THREE.Vector3(0,0,1);
const ACROSS=new THREE.Quaternion().setFromAxisAngle(Z,-Math.PI/2);
const SPLIT_ON_SIDE=new THREE.Quaternion(-.5,-.5,-.5,.5);
export const isPileMaterial=(id:string)=>id==='wood'||id==='branch'||id==='small-wood'||id==='scrap-fuel';

/** Both rack and ground use one draw material for the trimmed poles, including the two cut ends. */
export function poleGeometry(r:Resources){
  return r.geometry('trimmed-stock-pole',()=>{
    const g=campRoundTimber(.9,1,1,'trimmed-pole',{kind:'branch',sides:8});
    const side=new THREE.Color('#a47b50'),end=new THREE.Color(WOOD_TONES.warm.end);
    const normal=g.getAttribute('normal'),colors=new Float32Array(3*normal.count);
    for(let i=0;i<normal.count;i++)(Math.abs(normal.getY(i))>.8?end:side).toArray(colors,i*3);
    g.setAttribute('color',new THREE.BufferAttribute(colors,3));
    return g;
  });
}

export function poleMaterial(r:Resources){return woodMaterial(r,'#ffffff',.79,true);}

/** Unit radii. A partial upper row sits in the valleys of the row below it. */
function rows(count:number,columns:number){
  const positions:{y:number;z:number}[]=[];
  for(let row=0;positions.length<count;row++){
    const n=columns-row%2;
    for(let i=0;i<n&&positions.length<count;i++)positions.push({y:row*Math.sqrt(3),z:2*i+1-n});
  }
  return positions;
}

/** The outside tangents of the small poles form a loop that fits even a flat pair. */
export function bindingLoop(seats:{y:number;z:number;radius:number}[],strand:number){
  const points:THREE.Vector3[]=[];
  for(let i=0;i<24;i++){
    const y=Math.cos(i*Math.PI/12),z=Math.sin(i*Math.PI/12);
    const outside=seats.reduce((a,b)=>a.y*y+a.z*z+a.radius>b.y*y+b.z*z+b.radius?a:b);
    const offset=outside.radius+strand*.23;
    points.push(new THREE.Vector3(0,outside.y+offset*y,outside.z+offset*z));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points,true),36,strand,5,true);
}

/** The cut sequence and pickable drops share the exact same local poses.
 * The root origin stays on the interaction point, even when individual logs follow a slope. */
export function createWoodPile(r:Resources,stack:InventoryStack,p:Point,height=heightAt){
  const root=new THREE.Group();
  root.position.set(p.x,height(p.x,p.z),p.z);
  const log=stack.itemId==='wood',scrap=stack.itemId==='scrap-fuel';
  const count=Math.min(stack.quantity,18),{length,radius}=woodShape(stack);
  const seats=rows(count,Math.min(5,Math.ceil((Math.sqrt(8*count+1)-1)/2)));
  const pieces:THREE.Mesh[]=[];
  const add=(mesh:THREE.Mesh,name:string)=>{
    mesh.name=name;mesh.castShadow=mesh.receiveShadow=true;
    pieces.push(mesh);root.add(mesh);
  };
  const tone=woodBatchToneSeed(stack);
  const twist=new THREE.Quaternion().setFromAxisAngle(UP,log?0:scrap?.39:-.17);
  for(const [i,seat] of seats.entries()){
    if(log){
      const piece=createCampLog(r,stack);
      piece.quaternion.copy(ACROSS);
      piece.position.set(Math.sin(i*4)*.05,seat.y*radius,seat.z*radius);
      add(piece,'camp-haul-log');
    }else if(scrap){
      const geometry=woodToneGeometry(r,r.geometry('camp-split-scrap',scrapGeometry),tone);
      const piece=new THREE.Mesh(geometry,scrapMaterial(r));
      piece.quaternion.copy(SPLIT_ON_SIDE);
      if(i%2)piece.rotateOnWorldAxis(UP,Math.PI);
      piece.position.set(Math.sin(i*2.8)*.07,seat.y*.071,seat.z*.125);
      add(piece,'ground-split-scrap');
    }else{
      const piece=new THREE.Mesh(woodToneGeometry(r,poleGeometry(r),tone),poleMaterial(r));
      piece.scale.set(radius,length,radius);
      piece.position.set(Math.sin(i*4.7)*.036,seat.y*radius,seat.z*radius);
      piece.quaternion.copy(ACROSS);
      if(i%2)piece.rotateOnWorldAxis(UP,Math.PI);
      add(piece,'ground-trimmed-pole');
    }
  }
  if(!scrap&&!log&&count>1){
    const loop=r.geometry('pole-lashing:'+count,()=>bindingLoop(seats.map(s=>({...s,radius:1})),.16));
    for(const side of [-1,1]){
      const tie=new THREE.Mesh(loop,r.material('#e0b574',.94));
      tie.scale.setScalar(radius);tie.position.x=side*length*.26;
      add(tie,'pole-lashing');
    }
  }
  // Loose logs lie independently. Bound stock keeps its rigid cross section on uneven ground.
  const rigid=(!log&&!scrap)||seats.some(seat=>seat.y>0);
  for(const piece of pieces){
    piece.position.applyQuaternion(twist);
    piece.quaternion.premultiply(twist);
    if(rigid)continue;
    const center={x:p.x+piece.position.x,z:p.z+piece.position.z};
    const matrix=supportedWood(piece.geometry,center,piece.quaternion,piece.scale,height);
    matrix.decompose(piece.position,piece.quaternion,piece.scale);
    piece.position.sub(root.position);
  }
  if(rigid)supportBundle(pieces,root.position,height);
  return root;
}
