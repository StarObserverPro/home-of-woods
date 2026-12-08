import * as THREE from 'three';
import type {Resources} from './resources.ts';

/** The admitted J01 face primitive also contains both boot uppers. This is the
 * same rest-height boundary used by the fitting room, across an empty gap
 * between the boots and hands. A future mesh crossing it stays untouched. */
export const J01_BOOT_SURFACE_HEIGHT = .37;

/** Separate draw ranges, never vertices. Facial fitting deltas address the
 * original POSITION indices, and blink keeps one face material. Boot grain
 * reuses the original atlas unwrap, scaled by its actual surface area. */
export function splitJ01BootSurfaces(resources:Resources,root:THREE.Object3D){
  const candidates:THREE.SkinnedMesh[]=[];
  root.traverse(object=>{
    if(object instanceof THREE.SkinnedMesh&&object.userData.j01Part==='face'&&
        !object.geometry.userData.j01FaceBootSplit)candidates.push(object);
  });
  const summary={meshes:0,bootTriangles:0,skinTriangles:0,rejected:0};
  for(const face of candidates){
    const source=face.geometry,index=source.getIndex(),position=source.getAttribute('position'),uv=source.getAttribute('uv');
    if(!face.parent||!(face.material instanceof THREE.MeshStandardMaterial)||!index||!position||!uv)continue;
    const bootIndices:number[]=[],skinIndices:number[]=[],bootVertices=new Set<number>();
    let crossing=false;
    for(let i=0;i<index.count;i+=3){
      const triangle=[index.getX(i),index.getX(i+1),index.getX(i+2)];
      const low=triangle.map(vertex=>position.getY(vertex)<=J01_BOOT_SURFACE_HEIGHT);
      if(low.some(Boolean)&&!low.every(Boolean)){crossing=true;break;}
      if(low[0]){bootIndices.push(...triangle);triangle.forEach(vertex=>bootVertices.add(vertex));}
      else skinIndices.push(...triangle);
    }
    if(crossing){summary.rejected++;continue;}
    if(!bootIndices.length||!skinIndices.length)continue;
    // Facial targets in the admitted model never move the boots. Reject a new
    // layout with boot morphs instead of detaching it from its animation target.
    let bootMorph=false;
    for(const [name,targets] of Object.entries(source.morphAttributes)){
      const base=source.getAttribute(name);
      for(const target of targets)for(const vertex of bootVertices)for(let c=0;c<target.itemSize;c++){
        const rest=source.morphTargetsRelative?0:base?.getComponent(vertex,c)??0;
        // The admitted export carries ~1.2e-7 normal roundoff at a few boot
        // vertices; position deltas are exactly zero there.
        if(Math.abs(target.getComponent(vertex,c)-rest)>(name==='normal'?1e-6:1e-7))bootMorph=true;
      }
    }
    if(bootMorph){summary.rejected++;continue;}
    let area=0,uvArea=0;
    const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
    for(let i=0;i<bootIndices.length;i+=3){
      const [ia,ib,ic]=bootIndices.slice(i,i+3);
      a.fromBufferAttribute(position,ia);b.fromBufferAttribute(position,ib);c.fromBufferAttribute(position,ic);
      area+=b.sub(a).cross(c.sub(a)).length()*.5;
      uvArea+=Math.abs((uv.getX(ib)-uv.getX(ia))*(uv.getY(ic)-uv.getY(ia))-
        (uv.getY(ib)-uv.getY(ia))*(uv.getX(ic)-uv.getX(ia)))*.5;
    }
    if(!(area>0&&uvArea>1e-10)){summary.rejected++;continue;}
    const uvScale=Math.sqrt(area/uvArea);
    const skinGeometry=resources.own(source.clone()),bootGeometry=resources.own(source.clone());
    skinGeometry.setIndex(skinIndices);skinGeometry.clearGroups();
    skinGeometry.userData={...source.userData,j01FaceBootSplit:true};
    bootGeometry.setIndex(bootIndices);bootGeometry.clearGroups();
    const grainUv=new Float32Array(position.count*2);
    for(let i=0;i<position.count;i++){grainUv[i*2]=uv.getX(i)*uvScale;grainUv[i*2+1]=uv.getY(i)*uvScale;}
    bootGeometry.setAttribute('uv1',new THREE.Float32BufferAttribute(grainUv,2));
    bootGeometry.userData={...source.userData,j01BootSurfaceUvScale:uvScale};
    const boots=face.clone(false);
    boots.name=face.name+'-boot-uppers';boots.geometry=bootGeometry;
    boots.userData={...face.userData,j01Part:'boots',j01BootSurface:true};
    // A sibling preserves the exact local frame and shared skeleton, while
    // faceBlink and work-glove tinting continue to traverse the face alone.
    face.geometry=skinGeometry;face.parent.add(boots);
    summary.meshes++;summary.bootTriangles+=bootIndices.length/3;summary.skinTriangles+=skinIndices.length/3;
  }
  if(summary.meshes)root.userData.j01BootSurfaces=summary;
  return summary;
}
