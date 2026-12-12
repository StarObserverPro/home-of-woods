import * as THREE from 'three';
import {V,vegetationNoise as noise,VegetationBuilder} from './expedition-vegetation-geometry.ts';
import type {Resources} from './resources.ts';

/** Leave the leaf litter behind after picking. The bottom of each folded
 * blade follows the same slope as its cluster. One static draw per bed. */
export function addForageLitter(base:THREE.Group,owner:Resources,id:string,parts:THREE.Vector3[],ground:(x:number,z:number)=>number){
  const geometry=owner.geometry('forage-litter:'+id,()=>{
    const builder=new VegetationBuilder('mid'),seed=[...id].reduce((n,c)=>31*n+c.charCodeAt(0)|0,71);
    const position=(root:THREE.Vector3,a:number,d:number,h:number)=>{
      const x=root.x+Math.cos(a)*d,z=root.z+Math.sin(a)*d;
      return base.worldToLocal(V(x,ground(x,z)+h,z));
    };
    const greens=['#8d9a39','#b3b858','#637936','#748940','#b0a84d'];
    const dry=['#ac6b35','#dba155','#96663f','#b58a3e'];
    for(const [i,p] of parts.entries()){
      for(let j=0;j<6;j++){
        const k=seed+i*113+j*19,angle=6.28*noise(k),dist=.105+.20*noise(k+3);
        const root=p.clone().add(V(Math.cos(angle)*dist,0,Math.sin(angle)*dist));
        const green=j<3;
        for(let l=0;l<(green?4:1);l++){
          const a=angle+noise(k+7+l)*3.9-1.9,h=green?.058+.113*noise(k+11+l):.012;
          const length=green?.064+.11*noise(k+2+l):.12+.09*noise(k+5);
          const width=green?.016:.037;
          const start=position(root,a,0,green?-.008:.004);
          const end=position(root,a,length,h*(green?.88:.7));
          const side=V(-Math.sin(a)*width,0,Math.cos(a)*width);
          const knot=position(root,a,length*.48,h*.74);
          const mid=knot.clone().add(V(0,.012));
          const left=knot.clone().add(side),right=knot.clone().sub(side);
          const vertices:number[]=[];
          for(const [a,b] of [[start,left],[left,end],[end,right],[right,start]]){
            vertices.push(...a.toArray(),...b.toArray(),...mid.toArray(),...mid.toArray(),...b.toArray(),...a.toArray());
          }
          const leaf=new THREE.BufferGeometry();
          leaf.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
          builder.add(leaf,green?greens[(i+l+j)%greens.length]:dry[(i+j)%dry.length]);
        }
      }
    }
    return builder.finish()!;
  });
  const mat=owner.material('#ffffff',.84);mat.vertexColors=mat.flatShading=true;
  const leaves=new THREE.Mesh(geometry,mat);leaves.receiveShadow=true;
  leaves.name='forage-leaf-litter';base.add(leaves);
}
