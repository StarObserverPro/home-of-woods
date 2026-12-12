import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {TRAIL_REST_LOG as LOG} from '../content/trail-rest.ts';
import type {TrailRest} from '../content/trail-rest.ts';
import {heightAt} from '../world/surface.ts';
import {campBoard,campRoundTimber} from './camp-timber.ts';
import type {Resources} from './resources.ts';
import {woodMaterial} from './wood-grain.ts';

function batch(parts:THREE.BufferGeometry[]){
  const flat=parts.map(part=>{
    const piece=part.index?part.toNonIndexed():part;
    if(piece!==part)part.dispose();
    piece.deleteAttribute('uv');
    return piece;
  });
  const merged=mergeGeometries(flat,false);
  for(const part of flat)part.dispose();
  return merged;
}

function paint(g:THREE.BufferGeometry,tint:string){
  const c=new THREE.Color(tint),count=g.attributes.position.count;
  const values=new Float32Array(3*count);
  for(let i=0;i<count;i++)c.toArray(values,i*3);
  g.setAttribute('color',new THREE.BufferAttribute(values,3));
  return g;
}

const turned=(points:number[][])=>new THREE.LatheGeometry(points.map(([x,y])=>new THREE.Vector2(x,y)),14);
const ring=(radius:number,thickness:number,y:number)=>
  new THREE.TorusGeometry(radius,thickness,5,14).rotateX(Math.PI/2).translate(0,y,0);

export const MUG_HALF_HEIGHT=.095;
export const SEAT_FRONT=LOG.halfDepth-LOG.behindSeat+LOG.seatFrontOffset;
function enamelMug(){
  // The same hollow mug rests on the log, travels to the lips and returns.
  const h=MUG_HALF_HEIGHT;
  return batch([
    paint(turned([[0,-h],[.074,-h],[.085,-.084],[.094,h],[.086,h],[.076,-.075],[0,-.075]]),'#f7deb0'),
    paint(ring(.09,.008,h),'#2d4851'),
    paint(new THREE.CylinderGeometry(.086,.085,.022,14,1,true).translate(0,-.054,0),'#cc583a'),
    paint(new THREE.TorusGeometry(.050,.012,5,10).scale(.83,1.22,1).translate(-.108,0,0),'#bd4a30'),
  ]);
}

function flask(band:string){
  const brass='#ba925e',iron='#354342';
  return batch([
    paint(turned([[0,0],[.14,0],[.167,.038],[.167,.30],[.158,.343],[.086,.40],[.086,.432],[0,.432]]),'#536f58'),
    paint(new THREE.CylinderGeometry(.17,.17,.082,14,1,true).translate(0,.198,0),band),
    paint(ring(.161,.012,.049),brass),paint(ring(.163,.011,.301),brass),
    paint(new THREE.CylinderGeometry(.094,.09,.038,12).translate(0,.43,0),iron),
    paint(new THREE.CylinderGeometry(.053,.05,.04,10).translate(0,.465,0),'#ad7040'),
    paint(new THREE.TorusGeometry(.18,.013,5,14,Math.PI).scale(1,1.33,1).translate(0,.295,0),iron),
    ...[-1,1].map(side=>paint(new THREE.SphereGeometry(.029,7,4).translate(.171*side,.292,0),brass)),
  ]).translate(.79,0,-.089);
}

/** The horizontal seat is our origin. Each cut support reaches the actual
 * slope under its own footprint. The log dimensions also drive navigation. */
export function createTrailRestModel(r:Resources,site:TrailRest,enamel:THREE.MeshStandardMaterial){
  const root=new THREE.Group();
  root.name='trail-rest.'+site.id;
  root.position.set(site.seat.x,heightAt(site.seat.x,site.seat.z)+LOG.height,site.seat.z);
  root.rotation.y=site.yaw;
  const add=(name:string,geometry:THREE.BufferGeometry,material:THREE.Material)=>{
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name=name;mesh.castShadow=mesh.receiveShadow=true;
    root.add(mesh);
    return mesh;
  };
  const length=2*LOG.halfLength,depth=2*LOG.halfDepth,z=-LOG.behindSeat;
  const wood=r.geometry(root.name+':timber',()=>{
    const parts=[
      campBoard([length,.145,depth],root.name,{axis:'x',fitted:true,finish:'weathered'}).translate(0,-.0725,z),
      campRoundTimber(.30,.31,length-.045,root.name,{sides:12}).rotateZ(-Math.PI/2).scale(1,.54,1).translate(0,-.182,z),
    ];
    for(const side of [-1,1]){
      const x=side*length*.341;
      const base=root.localToWorld(new THREE.Vector3(x,0,z));
      const bottom=heightAt(base.x,base.z)-root.position.y-.19,top=-.195;
      parts.push(campRoundTimber(.21,.25,top-bottom,root.name+side,{kind:'stump',sides:11}).translate(x,(top+bottom)/2,z));
      for(const offset of [-.22,.22]){
        parts.push(campRoundTimber(.026,.03,.035,'trail-pin',{kind:'turned',sides:7}).translate(x,-.015,z+offset));
      }
    }
    return batch(parts);
  });
  add('trail-rest-split-log',wood,woodMaterial(r,'#b78958'));
  const band=site.id==='pass'?'#ad6549':'#c4a466';
  add('trail-rest-flask',r.geometry(root.name+':flask',()=>flask(band)),enamel);
  const mug=add('trail-rest-mug',r.geometry('trail-rest:enamel-mug',enamelMug),enamel);
  const hips=root.localToWorld(new THREE.Vector3(0,0,SEAT_FRONT));
  return {root,mug,site,contact:{x:hips.x,z:hips.z,facing:site.yaw,surfaceY:root.position.y,width:depth}};
}
