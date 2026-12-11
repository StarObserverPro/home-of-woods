import * as THREE from 'three';
import {woodFinishNames} from './wood-grain.ts';

type WoodPartAudit={
  path:string;system:string;visible:boolean;instances:number;triangles:number;finishes:Record<string,number>;sections:number|null;
  sourceParts?:string[];
};

/** Inspection reads rendered parts, including loaded alternatives that are
 * currently hidden. Cache shared buffers for the duration of one inspection. */
export function auditCampWood(roots:readonly THREE.Object3D[]){
  const problems:string[]=[];
  const measured=new Map<THREE.BufferGeometry,{triangles:number;finishes:Record<string,number>;issues:string[]}>();
  const parts:WoodPartAudit[]=[];
  for(const root of roots)root.traverse(object=>{
    if(!(object instanceof THREE.Mesh)||object.userData.shadowOnly)return;
    const geometry=object.geometry,slots=Array.isArray(object.material)?object.material:[object.material];
    const materials=slots.filter(material=>material.visible&&material.colorWrite);
    if(!materials.length)return;
    const cabin=materials.find(m=>m.userData.cabinSurface?.kind==='wood')?.userData.cabinSurface.finish as string|undefined;
    const native=materials.find(m=>m.userData.campWoodNative)?.userData.campWoodNative as string|undefined;
    const procedural=materials.some(m=>m.userData.proceduralWood===true);
    if(!cabin&&!native&&!procedural&&!geometry.hasAttribute('woodFinish'))return;
    const names:string[]=[];
    let node:THREE.Object3D|null=object,visible=true;
    while(node){if(node.name)names.unshift(node.name);visible&&=node.visible;node=node.parent;}
    const path=names.join('/');
    const system=cabin?`cabin:${cabin}`:native??(procedural?'wood-finish':'preview');
    if(system==='preview'&&!/placement|workbench-supported-assembly|stump-seat/.test(path)){
      problems.push(`${path}: wood coordinates without a wood material`);
    }
    const attributes=procedural?['woodCoord','woodTone','woodFinish']:cabin?['cabinCoord','cabinFrameNormal','cabinPart']:native?['uv']:[];
    let measure=measured.get(geometry);
    if(!measure){
      const position=geometry.getAttribute('position');
      const issues:string[]=[],finishes:Record<string,number>={};
      for(const name of ['position','normal',...attributes]){
        const attribute=geometry.getAttribute(name);
        if(!attribute||attribute.count!==position.count||!attribute.array.every(Number.isFinite))issues.push(name);
      }
      const finish=geometry.getAttribute('woodFinish');
      for(let i=0;finish&&i<finish.count;i++){
        const name=woodFinishNames[finish.getX(i)]??'invalid';
        finishes[name]=(finishes[name]??0)+1;
      }
      if(finishes.invalid)issues.push('finish code');
      if(!position.count)issues.push('empty geometry');
      measure={triangles:(geometry.index?.count??position.count)/3,finishes,issues};
      measured.set(geometry,measure);
    }
    for(const name of attributes)if(!geometry.hasAttribute(name))problems.push(`${path}: missing ${name}`);
    for(const issue of measure.issues)problems.push(`${path}: invalid ${issue}`);
    const instances=object instanceof THREE.InstancedMesh?object.count:1;
    parts.push({path,system,visible:visible&&instances>0,instances,triangles:measure.triangles,finishes:measure.finishes,
      sections:geometry.userData.campRoundTimber?.rows??geometry.userData.cabinGeometry?.stations??null,
      sourceParts:object.userData.campWoodSourceParts});
  });
  return {parts,geometries:measured.size,problems};
}
