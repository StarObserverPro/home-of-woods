import * as THREE from 'three';
import {expeditionResourceItem} from '../content/expedition-resources.ts';
import type {ExpeditionId,ExpeditionResourceSite} from '../content/forest-expedition.ts';
import {expeditionHeightAt} from '../world/forest-expedition.ts';
import {forageLevel} from './forage-detail.ts';
import {fruitGeometry} from './forage-fruit.ts';
import type {BerryKind} from './forage-fruit.ts';
import {mushroomGeometry} from './forage-mushrooms.ts';
import type {SoilFungus} from './forage-mushrooms.ts';
import type {Resources} from './resources.ts';
import type {createNearDetailShadows} from './lighting/near-detail-shadows.ts';

type Part={mesh:THREE.Mesh;full:THREE.BufferGeometry;simple:THREE.BufferGeometry};
type Site={root:THREE.Group;parts:Part[];center:THREE.Vector3;size:THREE.Vector3;proxy:THREE.Mesh;
  level:0|1|2;remaining:number;ground:boolean;accents:THREE.Object3D[]};

/** Per-map, bounded to registered groups. No second inventory or per-frame geometry. */
export function createForageView(resources:Resources,map:ExpeditionId,shadows:ReturnType<typeof createNearDetailShadows>){
  const sites=new Map<string,Site>();
  const groundAt=(x:number,z:number)=>expeditionHeightAt(map,x,z);
  const depth=new THREE.Vector3(),bounds=new THREE.Box3(),center=new THREE.Vector3();
  const levels=[0,0,0];
  function add(site:ExpeditionResourceSite,root:THREE.Group,proxy:THREE.Mesh,box:THREE.Box3){
    if(!['soil-fungus','tree-fruit','berry','nut','wood-ear','wood-fungus','shelf-fungus'].includes(site.role))return;
    const item=expeditionResourceItem(site.role,map),parts:Part[]=[];
    root.traverse(mesh=>{
      if(!(mesh instanceof THREE.Mesh))return;
      const full=mesh.geometry;
      let simple=full;
      if(full.userData.caps||full.userData.fruit){
        simple=resources.geometry('forage-mid:'+item,()=>full.userData.caps?
          mushroomGeometry(item as SoilFungus,true):fruitGeometry(item as BerryKind,true));
        const visible=()=>root.visible&&mesh.parent!.visible;
        if(shadows.addForage(full,mesh.matrixWorld,visible,groundAt))mesh.castShadow=false;
      }
      parts.push({mesh,full,simple});
    });
    const accents=root.parent!.children.filter(o=>['forage-leaf-litter','reachable-serviceberry-shoot','harvest-woody-attachment'].includes(o.name));
    sites.set(site.id,{root,proxy,parts,center:box.getCenter(new THREE.Vector3()),size:box.getSize(new THREE.Vector3()),
      level:2,accents,remaining:-1,ground:site.role==='soil-fungus'});
  }
  function update(camera:THREE.PerspectiveCamera,height:number,life:Record<string,{remaining:number}>,working?:string){
    levels.fill(0);
    const focal=camera.projectionMatrix.elements[5]*height*.5;
    for(const [id,site] of sites){
      const {root,center:origin,parts,proxy}=site;
      const z=-depth.copy(origin).applyMatrix4(camera.matrixWorldInverse).z;
      const ppm=focal/Math.max(.1,Math.abs(z));
      const level=working===id?2:forageLevel(ppm*.32,site.level,origin.distanceTo(camera.position));
      const remaining=life[id]?.remaining??0;
      levels[level]++;
      root.visible=level!==0&&remaining>0;
      if(level!==site.level&&level!==0)for(const p of parts)p.mesh.geometry=level===2?p.full:p.simple;
      if(level!==site.level)for(const accent of site.accents)accent.visible=level!==0;
      site.level=level;
      // The empty place is still inspectable up close. A distant invisible
      // volume must never intercept a tap intended for the path.
      proxy.visible=level!==0&&(remaining>0||level===2);
      if(!proxy.visible)continue;
      root.updateWorldMatrix(true,true);
      if(remaining!==site.remaining){
        bounds.makeEmpty();
        for(const {mesh,full} of parts){
          if(remaining>0&&!mesh.parent!.visible)continue;
          if(!full.boundingBox)full.computeBoundingBox();
          bounds.union(partBox.copy(full.boundingBox!).applyMatrix4(mesh.matrixWorld));
        }
        if(!bounds.isEmpty()){
          bounds.getCenter(center);proxy.position.copy(proxy.parent!.worldToLocal(center));
          bounds.getSize(site.size);
        }
        site.remaining=remaining;
      }
      const pad=Math.min(.56,Math.max(.14,42/ppm-Math.min(site.size.x,site.size.y)));
      proxy.scale.copy(site.size).addScalar(pad);
      proxy.updateMatrixWorld(true);
    }
  }
  const partBox=new THREE.Box3();
  // A straight walk can hide a whole patch behind the pack. Translate the
  // camera and look target together to retain the chosen travel bearing.
  let offset=0;
  function shoulder(player:{x:number;z:number;speed:number},yaw:number,pitch:number,dist:number,
    life:Record<string,{remaining:number}>,dt:number,cut:boolean,enabled:boolean){
    const {smoothstep}=THREE.MathUtils;
    const sin=Math.sin(yaw),cos=Math.cos(yaw);
    let desired=0;
    if(enabled&&dist<17&&pitch<.46&&(player.speed>.05||Math.abs(offset)>.04)){
      for(const [id,site] of sites){
        if(!life[id]?.remaining)continue;
        const dx=site.center.x-player.x,dz=site.center.z-player.z;
        const forward=-dx*sin-dz*cos,lateral=dx*cos-dz*sin;
        if(forward<=1.4||forward>=11||Math.abs(lateral)>1.16)continue;
        const sign=Math.abs(lateral)<.24?Math.sign(offset)||1:Math.sign(lateral);
        const width=Math.min(2.32,dist*.24,.72*(dist+forward)/forward);
        const need=width*smoothstep(forward,1.4,3.7)*(1-smoothstep(forward,7,11))*
          (1-smoothstep(Math.abs(lateral),.26,1.16))*(1-smoothstep(pitch,.26,.46))*(1-smoothstep(dist,12,17));
        if(need>Math.abs(desired))desired=sign*need;
      }
    }
    offset=cut?0:THREE.MathUtils.lerp(offset,desired,1-Math.exp(-4.8*dt));
    return offset;
  }
  return {add,update,shoulder,get:(id:string)=>sites.get(id),stats:()=>({hidden:levels[0],mid:levels[1],near:levels[2]})};
}
