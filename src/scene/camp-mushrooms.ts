import * as THREE from 'three';
import {heightAt} from '../world/surface.ts';
import type {GatheringSource,ResourcePatch} from '../world/gathering-layout.ts';
import type {GatheringState} from '../domain/gathering.ts';
import type {Point} from '../content/world.ts';
import {forageLevel} from './forage-detail.ts';
import {mushroomGeometry,mushroomGrip} from './forage-mushrooms.ts';
import type {SoilFungus} from './forage-mushrooms.ts';
import {supportedWood} from './camp-ground-wood.ts';
import type {Resources} from './resources.ts';
import type {createNearDetailShadows} from './lighting/near-detail-shadows.ts';
import {CAMP_MUSHROOM_GRASP} from './camp-gather-work.ts';
import type {CampGatherWork} from './camp-gather-work.ts';

type Patch={sourceId:string;patch:ResourcePatch;work:CampGatherWork;proxy:THREE.Mesh;level:number;shown:boolean};
const matches=(p:Point,q:Point)=>Math.hypot(p.x-q.x,p.z-q.z)<.00001;

export function campCap(r:Resources,kind:SoilFungus,compact=false){
  return r.geometry('camp-cap:'+kind+':'+compact,()=>mushroomGeometry(kind,compact));
}
export function capMaterial(r:Resources){
  const mat=r.material('#ffffff',.765);
  mat.vertexColors=true;mat.flatShading=true;
  return mat;
}

/** Two species, one near and one simplified draw each. A patch's stable
 * matrix belongs to the patch, not to its temporary slot in either draw. */
export function createCampMushrooms(r:Resources,group:THREE.Group,hit:THREE.Material,shadows?:ReturnType<typeof createNearDetailShadows>){
  const pools=new Map<string,Patch[]>(),batches:{mesh:THREE.InstancedMesh;patches:Patch[];level:number}[]=[];
  const depth=new THREE.Vector3();
  function plant(s:GatheringSource,root:THREE.Group){
    const kind=s.hostKind==='pine'?'conifer-mushroom':'hardwood-mushroom';
    const g=campCap(r,kind);
    const patchList=(s.patches??[]).map((patch,i)=>{
      const size=patch.scale*(1.42+.23*Math.sin(patch.rotation*13+i*1.75));
      const spin=new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP,patch.rotation);
      const matrix=supportedWood(g,patch,spin,new THREE.Vector3(size,size,size),heightAt,.001);
      const grip=new THREE.Vector3(...mushroomGrip(kind)).applyMatrix4(matrix);
      const work:CampGatherWork={itemId:'mushroom',fungus:kind,matrices:[matrix],grip};
      const proxy=new THREE.Mesh(r.geometry('cap-hit',()=>new THREE.SphereGeometry(1,10,6)),hit);
      proxy.position.set(patch.x,patch.y+.16*size,patch.z).sub(root.position);
      proxy.userData.gatherPatch=i;
      proxy.scale.set(.42,.26,.42);root.add(proxy);
      const record={sourceId:s.sourceId,patch,work,level:-1,proxy,shown:false};
      shadows?.addForage(g,matrix,()=>record.shown,heightAt);
      return record;
    });
    pools.set(s.sourceId,patchList);
  }
  function build(){
    for(const kind of ['conifer-mushroom','hardwood-mushroom'] as const){
      const patches=[...pools.values()].flat().filter(p=>p.work.fungus===kind);
      if(!patches.length)continue;
      for(const level of [1,2]){
        const mesh=r.own(new THREE.InstancedMesh(campCap(r,kind,level===1),capMaterial(r),patches.length));
        mesh.name=kind+(level===1?'-mid':'-near');
        mesh.receiveShadow=true;mesh.castShadow=!shadows;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        patches.forEach((p,i)=>mesh.setMatrixAt(i,p.work.matrices[0]));
        mesh.computeBoundingSphere();mesh.count=0;mesh.visible=false;
        group.add(mesh);batches.push({mesh,patches,level});
      }
    }
  }
  function update(state:GatheringState,available:Map<string,boolean>,camera?:THREE.PerspectiveCamera,height=720){
    const a=state.action, focal=camera?height*camera.projectionMatrix.elements[5]*.5:0;
    for(const {patches,level,mesh} of batches){
      let count=0,dirty=false;
      for(const p of patches){
        if(level===1){
          const active=a?.phase==='performing'&&a.sourceId===p.sourceId&&matches(a.targetAnchor,p.patch);
          const held=active&&a.progress*a.durationSeconds>=CAMP_MUSHROOM_GRASP;
          const dist=camera?Math.abs(depth.copy(p.work.grip).applyMatrix4(camera.matrixWorldInverse).z):0;
          const ppm=dist>0?focal/dist:100;
          p.level=active||!camera?2:forageLevel(ppm*.34,p.level,p.work.grip.distanceTo(camera.position));
          const radius=THREE.MathUtils.clamp(22/ppm,.36,.68);
          p.proxy.scale.set(radius,.18+radius*.21,radius);
          p.proxy.visible=!held&&p.level>0&&(available.get(p.sourceId)||p.level===2);
          p.shown=!held&&p.level>0&&!!available.get(p.sourceId);
        }
        if(!p.shown||p.level!==level)continue;
        const m=p.work.matrices[0],arr=mesh.instanceMatrix.array;
        // Every patch has a unique XZ. Idle frames need no upload.
        if(arr[count*16+12]!==Math.fround(m.elements[12])||arr[count*16+14]!==Math.fround(m.elements[14])){
          mesh.setMatrixAt(count,m);dirty=true;
        }
        count++;
      }
      mesh.count=count;mesh.visible=count>0;
      if(dirty)mesh.instanceMatrix.needsUpdate=true;
    }
  }
  return {plant,build,update,
    work(id:string,anchor?:Point){
      const list=pools.get(id);return anchor?list?.find(p=>matches(p.patch,anchor))?.work:list?.[0]?.work;
    },
    stats:()=>({batches:batches.length,drawn:batches.reduce((sum,b)=>sum+b.mesh.count,0)}),
    clear(){pools.clear();batches.length=0;},
  };
}
