import * as THREE from 'three';
import {VegetationBuilder,vegetationNoise} from './expedition-vegetation-geometry.ts';
import {crownPigment,shadeCrown} from './crown-pigment.ts';
import {needleTuft} from './low-boughs.ts';

// Species colour stays dominant. Both tiers draw the same seeded pair of
// warmer olive and cooler blue-green pigments as the surrounding stands.
export function campLeafTint(base:THREE.Color,seed:number,conifer:boolean) {
  return crownPigment(base,seed%2===0 ? .11 : .89,conifer);
}

/** Give each closed leaf cluster its own cool underside and sunlit ridge.
 * Blend the facets on the round crowns with their ellipsoid normals. Branch
 * sprays and whorls already carry a continuous normal along the bough. */
function shadeLobe(geometry:THREE.BufferGeometry,start:number,count:number,round:boolean){
  const p=geometry.getAttribute('position'),c=geometry.getAttribute('color'),n=geometry.getAttribute('normal');
  const bounds=new THREE.Box3(),v=new THREE.Vector3(),tint=new THREE.Color();
  for(let i=start;i<start+count;i++)bounds.expandByPoint(v.fromBufferAttribute(p,i));
  const center=bounds.getCenter(new THREE.Vector3()),span=bounds.getSize(new THREE.Vector3()).max(new THREE.Vector3(.001,.001,.001));
  const normal=new THREE.Vector3();
  for(let i=start;i<start+count;i++){
    shadeCrown(tint.fromBufferAttribute(c,i),(p.getY(i)-bounds.min.y)/span.y);
    c.setXYZ(i,tint.r,tint.g,tint.b);
    if(round){
      v.fromBufferAttribute(p,i).sub(center).divide(span).divide(span).normalize();
      normal.fromBufferAttribute(n,i).lerp(v,.62).normalize();
      n.setXYZ(i,normal.x,normal.y,normal.z);
    }
  }
}

/** Use the builder's own piece boundaries, before any merges, so the
 * underside and leading shoulder of every individual fan survive packing. */
export class CampCrownBuilder extends VegetationBuilder {
  private readonly lobes:{count:number;round:boolean}[]=[];
  override add(g:THREE.BufferGeometry,color:THREE.ColorRepresentation,bark=0){
    this.lobes.push({count:g.index?.count??g.attributes.position.count,round:g instanceof THREE.IcosahedronGeometry});
    super.add(g,color,bark);
  }
  override finish(){
    const g=super.finish();
    if(g){
      let start=0;
      for(const {count,round} of this.lobes){shadeLobe(g,start,count,round);start+=count;}
    }
    return g;
  }
}

/** The older kit stores the whorl's original stem lean in its transformed
 * cone. Follow that axis and sweep successive rims away from each other.
 * The terminal whorl needs a compact shoulder above the flat cut of the
 * trunk even in the reduced model. Other shoulders are near detail only. */
function shapeWhorl(g:THREE.BufferGeometry,phase:number,tier:number,near:boolean,fir:boolean,tint:THREE.Color){
  g.computeBoundingBox();
  const bounds=g.boundingBox!,center=bounds.getCenter(new THREE.Vector3()),span=bounds.max.y-bounds.min.y;
  const original=g.getAttribute('position') as THREE.BufferAttribute,base=new THREE.Vector3(),apex=new THREE.Vector3();
  let radius=0;
  for(let i=0;i<original.count;i++){
    if(original.getY(i)===bounds.max.y)apex.fromBufferAttribute(original,i);
    else if(Math.hypot(original.getX(i)-center.x,original.getZ(i)-center.z)<.1*span)base.fromBufferAttribute(original,i);
  }
  for(let i=0;i<original.count;i++)if(original.getY(i)===bounds.min.y)
    radius=Math.max(radius,Math.hypot(original.getX(i)-base.x,original.getZ(i)-base.z));
  const leader=tier===1;
  const fans=near&&tier<=.5 ? new CampCrownBuilder('mid') : undefined;
  const shape=new THREE.ConeGeometry(1,1,leader ? 9 : 12,near||leader ? 2 : 1);
  const p=shape.getAttribute('position'),normal=shape.getAttribute('normal');
  const shift=phase*.16+tier*(fir ? 5.31 : 4.13),dir=new THREE.Vector3();
  const lobes=tier>.36&&tier<.70 ? 4 : 3;
  const reach=1+(fir ? .19 : .05)+(fir ? .31 : .27)*Math.sin(tier*Math.PI);
  // The fir's thinner terminal whorl needs its shoulder higher up to
  // enclose the same flat, seven-sided wood cap as the wider spruce.
  const shoulderY=fir ? .96 : .957;
  const shoulderR=fir ? .415 : .292;
  for(let i=0;i<p.count;i++){
    const t=p.getY(i)+.5;
    // Centre of the belly and leader are the only points on the trunk.
    if(Math.hypot(p.getX(i),p.getZ(i))<.001){
      if(t>0)p.setXYZ(i,apex.x+(leader ? .014*radius : 0),apex.y,apex.z);
      else p.setXYZ(i,base.x,base.y+.11*span,base.z);
      normal.setXYZ(i,0,t>0 ? 1 : -1,0);
      continue;
    }
    // Branches travel in staggered groups. Pinch the gap between boughs
    // back to the stem and turn the exposed fingers out and down.
    const a0=Math.atan2(p.getZ(i),p.getX(i));
    const a=a0+shift+.092*Math.sin(a0*2+phase)+(t>0 ? .09 : 0);
    const sweep=Math.cos(a-phase),finger=Math.sin(2*a+phase);
    const cleft=Math.cos(lobes*a0);
    const notch=.155*cleft+.13*sweep+.078*finger;
    const s=leader ? (t>0 ? shoulderY : .11+notch*.58) : (t>0 ? .48+.27*notch : .16+notch);
    const flare=leader ? (t>0 ? shoulderR+.018*sweep : reach*(1+.19*finger+.09*sweep)) :
      reach*((t>0 ? .72 : .89)-.236*cleft+.127*finger-.094*sweep);
    const x=Math.cos(a),z=Math.sin(a);
    dir.lerpVectors(base,apex,s);
    // Keep the inside of each low tier closed. The old skirt's longest
    // points now belong to individual sprays branching out of that core.
    if(fans&&t===0&&cleft<-.98&&normal.getY(i)>0){
      const tip=dir.clone().add(new THREE.Vector3(x,0,z).multiplyScalar(radius*flare));
      const fork=base.clone().lerp(tip,.36);fork.y+=span*.22;
      const across=new THREE.Vector3(z,0,-x);
      needleTuft(fans,fork,tip,radius*.238,span*.177,tint,.5+.42*finger);
      for(const side of [-1,1]){
        const end=fork.clone().lerp(tip,.72+.10*side*finger).addScaledVector(across,radius*.34*side);
        end.y+=span*(.03*side-.08);
        needleTuft(fans,fork,end,radius*.166,span*.132,tint.clone().multiplyScalar(1+.095*side),.5+.43*sweep*side);
      }
    }
    const breadth=radius*flare*(fans ? t>0 ? .84 : .66 : 1);
    p.setXYZ(i,dir.x+breadth*x,dir.y,dir.z+breadth*z);
    // Analytic normals shade both copies of the UV seam identically.
    // Preserve the sharp transition to the underside along the torn rim.
    const underside=normal.getY(i)<0;
    dir.set(x,underside ? -1.2 : (.58+.14*radius/span-.31*cleft),z).normalize();
    normal.setXYZ(i,dir.x,dir.y,dir.z);
  }
  original.copy(p as THREE.BufferAttribute);g.setIndex(shape.index);g.setAttribute('normal',normal);g.setAttribute('uv',shape.getAttribute('uv'));
  g.clearGroups();g.computeBoundingBox();g.computeBoundingSphere();shape.dispose();
  if(fans){
    fans.add(g.clone(),tint);
    return fans.finish();
  }
}

/** Camp-only pass over the older species kit. The independent expedition
 * kit keeps its own plant envelope. No new material or draw call. */
export function dressCampCrowns(root:THREE.Group,species:number,seed:number){
  const needle=species<3,whorled=species===1||species===2;
  const crowns=root.children.filter((mesh):mesh is THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>=>
    mesh instanceof THREE.Mesh&&mesh.name==='crown');
  for(const [slot,mesh] of crowns.entries()){
    const g=mesh.geometry;
    const base=campLeafTint(mesh.material.color,seed,needle);
    const phase=vegetationNoise(seed+slot*137)*Math.PI*2;
    const tint=base.multiplyScalar(.89+.24*vegetationNoise(seed+slot*97+5));
    if(whorled){
      const detailed=shapeWhorl(g,phase,slot/(crowns.length-1),root.userData.detail>1,species===2,tint);
      if(detailed){mesh.geometry=detailed;g.dispose();continue;}
    }
    if(species===0){
      // Grow the exposed pads around their existing branch ends. The
      // upper pad keeps the authored height of the interactive pine.
      g.computeBoundingBox();
      const center=g.boundingBox!.getCenter(new THREE.Vector3());
      g.translate(-center.x,-center.y,-center.z);
      g.scale(1.24,slot===crowns.length-1 ? 1 : 1.2,1.24);
      g.translate(center.x,center.y,center.z);
    }
    const count=g.getAttribute('position').count;
    const c=new THREE.BufferAttribute(new Float32Array(count*3),3);
    g.setAttribute('color',c);
    for(let i=0;i<count;i++)c.setXYZ(i,tint.r,tint.g,tint.b);
    shadeLobe(g,0,count,!whorled);
  }
  // The kit shares one material between lobes. Transfer pigment only once
  // before the action / standing split.
  for(const mesh of crowns){
    mesh.material.color.set(0xffffff);mesh.material.vertexColors=true;mesh.material.flatShading=false;
  }
  return root;
}
