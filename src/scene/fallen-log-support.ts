import * as THREE from 'three';
import {WORLD} from '../content/world.ts';
import {heightAt,terrainCellTriangles} from '../world/surface.ts';

type Point = {x:number;y:number;z:number};
type Triangle = readonly [Point,Point,Point];
type HeightSampler = (x:number,z:number)=>number;
type GroundFace = {triangle:Triangle;orientation:number;x:number;z:number;y:number;dx:number;dz:number;bounds:THREE.Box2};
const UP = new THREE.Vector3(0,1,0);
/** A narrow soil seat, not a skirt or a replacement ground surface. */
export const FALLEN_LOG_CONTACT_DEPTH = .012;
const MAX_SLOPE = Math.tan(.65);
const cross = (a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
const interpolate = (a:Point,b:Point,t:number):Point=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t});

function clip(polygon:readonly Point[],a:Point,b:Point,orientation:number) {
  const output:Point[]=[];
  for(let i=0;i<polygon.length;i++){
    const p=polygon[i],q=polygon[(i+1)%polygon.length];
    const dp=orientation*cross(a,b,p),dq=orientation*cross(a,b,q);
    if(dp>=0)output.push(p);
    if((dp>=0)!==(dq>=0))output.push(interpolate(p,q,dp/(dp-dq)));
  }
  return output;
}

/** Borrow exactly the faces used to render and contact this patch of soil. */
function groundPatch(x:number,z:number,radius:number):Triangle[] {
  const firstX=Math.max(0,Math.floor((x-radius-WORLD.minX)/WORLD.step));
  const lastX=Math.min((WORLD.maxX-WORLD.minX)/WORLD.step-1,Math.floor((x+radius-WORLD.minX)/WORLD.step));
  const firstZ=Math.max(0,Math.floor((z-radius-WORLD.minZ)/WORLD.step));
  const lastZ=Math.min((WORLD.maxZ-WORLD.minZ)/WORLD.step-1,Math.floor((z+radius-WORLD.minZ)/WORLD.step));
  const result:Triangle[]=[];
  for(let iz=firstZ;iz<=lastZ;iz++)for(let ix=firstX;ix<=lastX;ix++)
    for(const [a,b,c] of terrainCellTriangles(ix,iz))result.push([a,b,c]);
  return result;
}

function groundFaces(triangles:readonly Triangle[]):GroundFace[] {
  return triangles.map(triangle=>{
    const [a,b,c]=triangle,bx=b.x-a.x,bz=b.z-a.z,cx=c.x-a.x,cz=c.z-a.z;
    const determinant=bx*cz-bz*cx;
    return {triangle,orientation:Math.sign(determinant),x:a.x,z:a.z,y:a.y,
      dx:((b.y-a.y)*cz-(c.y-a.y)*bz)/determinant,
      dz:(bx*(c.y-a.y)-cx*(b.y-a.y))/determinant,
      bounds:new THREE.Box2(new THREE.Vector2(Math.min(a.x,b.x,c.x),Math.min(a.z,b.z,c.z)),
        new THREE.Vector2(Math.max(a.x,b.x,c.x),Math.max(a.z,b.z,c.z)))};
  });
}

/** Build the immutable body footprint once; placement adds no scene resources.
 * The assembly frame is X along the log, Y up, Z across. Every attachment must
 * compose this returned rigid frame with its own authored local transform. */
export function createFallenLogSupport(geometry:THREE.BufferGeometry,bodyLocal:THREE.Matrix4) {
  const position=geometry.getAttribute('position'),index=geometry.index,triangles:THREE.Vector3[][]=[];
  const bounds=new THREE.Box3();let radius=0;
  for(let face=0;face<(index?.count??position.count);face+=3){
    const triangle=[0,1,2].map(offset=>{
      const point=new THREE.Vector3().fromBufferAttribute(position,index?index.getX(face+offset):face+offset).applyMatrix4(bodyLocal);
      bounds.expandByPoint(point);radius=Math.max(radius,point.length());return point;
    });
    triangles.push(triangle);
  }
  const halfX=Math.max(.1,Math.max(Math.abs(bounds.min.x),Math.abs(bounds.max.x))*.85);
  const halfZ=Math.max(.1,Math.max(Math.abs(bounds.min.z),Math.abs(bounds.max.z))*.85);

  return {place(x:number,z:number,sample:HeightSampler=heightAt,terrain:readonly Triangle[]=groundPatch(x,z,radius)) {
    const ground=groundFaces(terrain),matrix=new THREE.Matrix4(),normal=new THREE.Vector3(),rotation=new THREE.Quaternion();
    const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
    // A footprint-wide plane is less sensitive to one small soil ridge than a
    // derivative at the center. The later exact contact pass still owns ridges.
    let dx=0,dz=0;
    for(const offset of [-1,0,1]){
      dx+=(sample(x+halfX,z+offset*halfZ)-sample(x-halfX,z+offset*halfZ))/(6*halfX);
      dz+=(sample(x+offset*halfX,z+halfZ)-sample(x+offset*halfX,z-halfZ))/(6*halfZ);
    }
    const clampSlope=(sx:number,sz:number)=>{
      const ratio=Math.min(1,MAX_SLOPE/Math.max(1e-12,Math.hypot(sx,sz)));
      return [sx*ratio,sz*ratio] as const;
    };
    [dx,dz]=clampSlope(dx,dz);

    function supportY(sx:number,sz:number) {
      normal.set(-sx,1,-sz).normalize();rotation.setFromUnitVectors(UP,normal);
      matrix.makeRotationFromQuaternion(rotation).setPosition(x,0,z);
      let lift=-Infinity,contacts=0;
      for(const triangle of triangles){
        a.copy(triangle[0]).applyMatrix4(matrix);b.copy(triangle[1]).applyMatrix4(matrix);c.copy(triangle[2]).applyMatrix4(matrix);
        // Positive projected area is a downward-facing body face. The extrema
        // of two planar height functions lie at their clipped polygon vertices,
        // including terrain creases crossing between the original log vertices.
        if(cross(a,b,c)<=1e-12)continue;
        const minX=Math.min(a.x,b.x,c.x),maxX=Math.max(a.x,b.x,c.x),minZ=Math.min(a.z,b.z,c.z),maxZ=Math.max(a.z,b.z,c.z);
        for(const face of ground){
          if(maxX<face.bounds.min.x||minX>face.bounds.max.x||maxZ<face.bounds.min.y||minZ>face.bounds.max.y)continue;
          let fragment:Point[]=[a,b,c];
          for(let edge=0;edge<3&&fragment.length>=3;edge++)fragment=clip(fragment,face.triangle[edge],face.triangle[(edge+1)%3],face.orientation);
          if(fragment.length<3)continue;
          for(const point of fragment){
            const height=face.y+face.dx*(point.x-face.x)+face.dz*(point.z-face.z);
            lift=Math.max(lift,height-point.y);contacts++;
          }
        }
      }
      if(!Number.isFinite(lift))throw new Error('Fallen log has no supporting terrain faces');
      return {lift,contacts};
    }

    // Settle the rigid body around the fitted slope. Lowering its center only
    // after the complete hull clears the ground prevents a high endpoint from
    // becoming the arbitrary pivot. This is a bounded placement solve, not a
    // per-frame physics body or a deformation of the wood to match the soil.
    let best=supportY(dx,dz),evaluations=1;
    for(const step of [.12,.06,.03,.015]){
      const candidates=[[dx-step,dz],[dx+step,dz],[dx,dz-step],[dx,dz+step]];
      for(const [cx,cz] of candidates){
        const [sx,sz]=clampSlope(cx,cz),candidate=supportY(sx,sz);evaluations++;
        if(candidate.lift<best.lift-1e-8){dx=sx;dz=sz;best=candidate;}
      }
    }
    normal.set(-dx,1,-dz).normalize();rotation.setFromUnitVectors(UP,normal);
    matrix.makeRotationFromQuaternion(rotation).setPosition(x,best.lift-FALLEN_LOG_CONTACT_DEPTH,z);
    return {matrix,tilt:Math.atan(Math.hypot(dx,dz)),contactDepth:FALLEN_LOG_CONTACT_DEPTH,
      contactVertices:best.contacts,terrainFaces:ground.length,placementEvaluations:evaluations};
  }};
}
