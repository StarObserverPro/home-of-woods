import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const radialSegments=16,heightSegments=8;
export type GarmentCut={top:number;bottom:number;height:number;fold:number;centerY:number;
  /** Elliptical chest cross sections, measured in the reviewed rig's bone space. */
  profile?:readonly {y:number;x:number;z:number}[]};

export function characterGarmentCut(id:'field-shirt'|'canvas-vest'|'work-jacket'):GarmentCut{
  const vest=id==='canvas-vest',jacket=id==='work-jacket',bottom=jacket?-.63:vest?-.52:-.60,top=.275;
  return {top:.30,bottom:.41,height:top-bottom,fold:vest?.004:.007,centerY:(top+bottom)/2,
    profile:[{y:bottom,x:jacket?.44:.42,z:jacket?.385:.37},{y:-.42,x:.435,z:.38},
      {y:-.24,x:.425,z:.38},{y:-.08,x:.405,z:.375},{y:.08,x:.365,z:.35},
      {y:.17,x:.32,z:.30},{y:top,x:.30,z:.275}]};
}

/** Broad, quiet folds belong to the garment silhouette; yarns belong to its maps.
 * Edge rings stay fixed so cuffs/waist bands remain seated on the same shell. */
export function foldedGarment(top:number,bottom:number,height:number,fold=.006){
  const geometry=new THREE.CylinderGeometry(top,bottom,height,radialSegments,heightSegments);
  const p=geometry.getAttribute('position');
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),radius=Math.hypot(x,z);
    if(radius<1e-6)continue;
    const t=THREE.MathUtils.clamp(y/height+.5,0,1),angle=Math.atan2(z,x);
    const envelope=Math.sin(Math.PI*t)**2;
    const crease=(Math.cos(angle*4+t*1.8)+.38*Math.cos(angle*7-t*2.1))*fold*envelope;
    p.setXYZ(i,x*(1+crease/radius),y,z*(1+crease/radius));
  }
  geometry.computeVertexNormals();
  // Cylinder's first/last wall vertices are duplicated for UV wrapping. Share
  // only their normals; keep their UVs and the separate cap normals intact.
  const normals=geometry.getAttribute('normal'),normal=new THREE.Vector3();
  for(let row=0;row<=heightSegments;row++){
    const first=row*(radialSegments+1),last=first+radialSegments;
    normal.set(normals.getX(first)+normals.getX(last),normals.getY(first)+normals.getY(last),normals.getZ(first)+normals.getZ(last)).normalize();
    normals.setXYZ(first,normal.x,normal.y,normal.z);normals.setXYZ(last,normal.x,normal.y,normal.z);
  }
  return geometry;
}

/** The KayKit chest is wider at the shoulders/waist than at its neckline. Its
 * chest bone sits inside the upper torso, not at the garment's top edge. */
export function garmentShell(cut:GarmentCut){
  const geometry=foldedGarment(cut.top,cut.bottom,cut.height,cut.fold);
  if(!cut.profile)return geometry;
  const p=geometry.getAttribute('position'),profile=cut.profile;
  for(let i=0;i<p.count;i++){
    const y=p.getY(i)+cut.centerY,t=THREE.MathUtils.clamp(p.getY(i)/cut.height+.5,0,1);
    const radius=THREE.MathUtils.lerp(cut.bottom,cut.top,t);
    let lo=profile[0],hi=profile[profile.length-1];
    for(let j=1;j<profile.length;j++)if(y<=profile[j].y){lo=profile[j-1];hi=profile[j];break;}
    const blend=THREE.MathUtils.clamp((y-lo.y)/(hi.y-lo.y),0,1);
    p.setXYZ(i,p.getX(i)*THREE.MathUtils.lerp(lo.x,hi.x,blend)/radius,p.getY(i),
      p.getZ(i)*THREE.MathUtils.lerp(lo.z,hi.z,blend)/radius);
  }
  geometry.computeVertexNormals();
  const normal=geometry.getAttribute('normal'),v=new THREE.Vector3();
  for(let row=0;row<=heightSegments;row++){
    const first=row*(radialSegments+1),last=first+radialSegments;
    v.fromBufferAttribute(normal,first).add(new THREE.Vector3().fromBufferAttribute(normal,last)).normalize();
    normal.setXYZ(first,v.x,v.y,v.z);normal.setXYZ(last,v.x,v.y,v.z);
  }
  return geometry;
}

type FrontSample=(x:number,y:number)=>{z:number;normal:THREE.Vector3};

/** Sample the actual tapered/folded mesh, including its triangulation. The same
 * cut owns shell and details; a widening jacket never swallows its lower buttons. */
function onGarment(cut:GarmentCut,build:(front:FrontSample)=>THREE.BufferGeometry){
  const geometry=garmentShell(cut);
  const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const shell=new THREE.Mesh(geometry,material);
  shell.position.y=cut.centerY;shell.updateMatrixWorld(true);
  const ray=new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,0,-1));
  const originZ=Math.max(cut.top,cut.bottom)+Math.abs(cut.fold)*2+1;
  const front:FrontSample=(x,y)=>{
    // Avoid a floating-point tie on the duplicated cylinder meridian at x=0.
    ray.ray.origin.set(Math.abs(x)<1e-8?1e-8:x,y,originZ);
    const hit=ray.intersectObject(shell,false)[0];
    if(!hit?.face||hit.point.z<=0)throw new Error('Garment detail lies outside its front panel');
    return {z:hit.point.z,normal:hit.face.normal.clone()};
  };
  try{return build(front);}finally{geometry.dispose();material.dispose();}
}

/** Sewn panel with a soft bevel and chamfered lower corners. Subdivision keeps
 * a long placket attached between folds; +Z is the chest's authored front. */
function panel(front:FrontSample,x:number,y:number,width:number,height:number,lift=.0045,depth=.008){
  const vertices:number[]=[],indices:number[]=[];
  const columns=Math.max(2,Math.ceil(width/.03)),rows=Math.max(2,Math.ceil(height/.03));
  for(let row=0;row<=rows;row++){
    const v=row/rows-.5;
    const corner=v<-.35?1-(Math.abs(v)-.35)/.15*.28:1;
    for(let column=0;column<=columns;column++){
      const u=column/columns-.5,px=x+u*width*corner,py=y+v*height;
      const inset=Math.min((.5-Math.abs(u))*width*corner,(.5-Math.abs(v))*height);
      const bevel=THREE.MathUtils.smoothstep(inset,0,.008);
      vertices.push(px,py,front(px,py).z+lift+depth*bevel);
    }
  }
  for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
    const a=row*(columns+1)+column,b=a+1,c=a+columns+1,d=c+1;
    indices.push(a,b,d,a,d,c);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  return geometry;
}

function joined(parts:THREE.BufferGeometry[]){
  const result=mergeGeometries(parts,false)!;
  for(const part of parts)part.dispose();
  return result;
}

export function garmentFront(cut:GarmentCut,vest=false){
  // A broad placket and real patch pockets remain readable at gameplay scale.
  const top=cut.centerY+cut.height*.5-.055;
  return onGarment(cut,front=>joined([
    panel(front,0,top-cut.height*.41,.052,cut.height*.82),
    panel(front,-.175,-.100,.175,.168,.0045,.009),
    ...(vest?[panel(front,.175,-.305,.175,.145,.0045,.009)]:[]),
  ]));
}

export function garmentWelts(cut:GarmentCut,vest=false){
  return onGarment(cut,front=>joined([
    panel(front,-.175,-.017,.171,.021,.014,.003),
    ...(vest?[panel(front,.175,-.233,.171,.021,.014,.003)]:[]),
  ]));
}

export function garmentButtons(cut:GarmentCut){
  const top=cut.centerY+cut.height*.5-.055;
  return onGarment(cut,front=>joined([.11,.30,.49,.68].map(fraction=>{
    const y=top-cut.height*fraction,sample=front(0,y);
    const center=new THREE.Vector3(0,y,sample.z).addScaledVector(sample.normal,.017);
    const button=new THREE.CylinderGeometry(.012,.013,.007,8);
    button.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),sample.normal));
    button.translate(center.x,center.y,center.z);
    return button;
  })));
}
