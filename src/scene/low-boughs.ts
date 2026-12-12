import * as THREE from 'three';
import {V, type VegetationBuilder} from './expedition-vegetation-geometry.ts';

/** A single closed tuft. Staggering opposite edges along the axis breaks
 * up the underside silhouette without resolving individual needles. */
export function needleTuft(leaves:VegetationBuilder,base:THREE.Vector3,tip:THREE.Vector3,
  width:number,depth:number,tint:THREE.Color,variation:number){
  const across=V(tip.z-base.z,0,base.x-tip.x).normalize();
  const along=tip.clone().sub(base),up=across.clone().cross(along).normalize().negate();
  const points:number[]=[],indices:number[]=[];
  const rings=leaves.quality!=='near' ? [[.24,.83],[.64,1]] : [[.16,.66],[.38,1],[.57,.84],[.77,.71]];
  points.push(...base.toArray());
  for(const [t,flare] of rings){
    const arch=Math.sin(Math.PI*t),middle=base.clone().addScaledVector(along,t)
      .addScaledVector(across,(variation-.5)*.45*arch*width)
      .addScaledVector(up,depth*arch*(.23+variation*.23));
    const roll=(variation-.5)*.79;
    const notch=t===.57;
    for(let i=0;i<5;i++){
      const angle=(i+.24)*Math.PI*2/5;
      const x=Math.cos(angle),y=Math.sin(angle);
      const outside=i===0||i===2;
      const tooth=outside ? (i===0)===notch ? -.047 : .077 : 0;
      const w=flare*(outside&&tooth<0 ? .69 : 1);
      points.push(...middle.clone().addScaledVector(along,tooth)
        .addScaledVector(across,width*w*x)
        .addScaledVector(up,depth*w*(y*(y>0 ? 1 : .64)+roll*x)).toArray());
    }
  }
  const end=points.length/3;
  points.push(...tip.toArray());
  for(let i=0;i<5;i++){
    const a=1+i,b=1+(i+1)%5,last=(rings.length-1)*5;
    indices.push(0,b,a,end,a+last,b+last);
    for(let j=0;j<last;j+=5)indices.push(a+j,b+j,a+j+5,b+j,b+j+5,a+j+5);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  g.setIndex(indices);g.computeVertexNormals();leaves.add(g,tint);
}

/** Preserve the original stem → elbow → end path, with two staggered pairs
 * of small, load-free shoots. Their wood belongs to the same shadow range
 * as the parent, but contributes no new gathering or felling handles. */
export function lowNeedleFan(leaves:VegetationBuilder,wood:VegetationBuilder,
  origin:THREE.Vector3,elbow:THREE.Vector3,tip:THREE.Vector3,width:number,depth:number,
  bark:THREE.ColorRepresentation,tint:THREE.Color,variation:number){
  const near=leaves.quality==='near';
  const across=V(tip.z-origin.z,0,origin.x-tip.x).normalize();
  const spine=origin.clone().lerp(elbow,near ? .87 : .08);
  needleTuft(leaves,spine,tip,width*(near ? .24 : .38),depth*(near ? .46 : .59),tint,variation);
  for(let pair=0;pair<(near ? 2 : 1);pair++)for(const side of [-1,1]){
    const offset=(variation-.5)*side;
    const start=origin.clone().lerp(elbow,(pair ? .94 : .43)+.085*side);
    const end=origin.clone().lerp(tip,(pair ? .86 : .64)+.065*offset)
      .addScaledVector(across,side*width*((pair ? .47 : .78)+.13*offset));
    end.y+=depth*(side*.13-.19+offset*.26);
    const joint=start.clone().lerp(end,near ? .21 : 0);
    if(near){
      const r=Math.min(.018,width*.019);
      wood.branch([start,start.clone().lerp(end,.41)],[r,r*.35],bark,1,4);
    }
    needleTuft(leaves,joint,end,width*(near ? pair ? .21 : .27 : .36),depth*(pair ? .39 : .48),
      tint.clone().offsetHSL(.009*side,0,.023*(side+offset)),.5+offset);
  }
}
