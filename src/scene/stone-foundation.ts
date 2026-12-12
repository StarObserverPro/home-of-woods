import * as THREE from 'three';
import {Carving,stoneMaterial} from './altar-stonework.ts';
import {V,VegetationBuilder} from './expedition-vegetation-geometry.ts';
import {heightAt} from '../world/surface.ts';
import type {planStoneFoundation} from '../world/prop-foundation.ts';
import type {Resources} from './resources.ts';
type Plan=ReturnType<typeof planStoneFoundation>;
export function buildFoundationGeometry(plan:Plan){
  const sides=16,p:number[]=[],indices:number[]=[];
  for(let i=0;i<sides;i++){const a=i/sides*Math.PI*2,x=Math.cos(a)*plan.radius,z=Math.sin(a)*plan.radius;
    p.push(x,0,z,x,heightAt(plan.x+x,plan.z+z)-plan.levelY-.25,z);
  }
  const top=p.length/3;p.push(0,0,0);const bottom=p.length/3;p.push(0,plan.low-plan.levelY-.3,0);
  for(let i=0;i<sides;i++){const a=i*2,b=((i+1)%sides)*2;indices.push(top,b,a,a,b,a+1,b,b+1,a+1,bottom,a+1,b+1);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setIndex(indices);g.computeVertexNormals();g.userData={levelY:plan.levelY,radius:plan.radius,bottomEmbeds:.25};return g;
}
export function createStoneFoundation(r:Resources,plan:Plan){
  const group=new THREE.Group();group.name='r5b-grounded-level-stone-foundation';
  const core=new THREE.Mesh(r.own(buildFoundationGeometry(plan)),r.material('#596b62',.9));core.receiveShadow=true;core.castShadow=true;group.add(core);
  const wall=new Carving(),moss=new VegetationBuilder('near'),step=.58;
  // The solid core closes the joints. Wider, staggered foot stones remain inside the collision radius.
  for(let row=0;row<Math.ceil((plan.levelY-plan.low+.3)/step);row++){
    const n=16-(row%3),span=Math.PI*2/n;
    for(let i=0;i<n;i++){
      const a=(i+(row%2)*.51)*span,x=Math.cos(a)*plan.radius,z=Math.sin(a)*plan.radius;
      const top=-row*step-.015,bottom=top-step+.018;
      const ground=heightAt(plan.x+x,plan.z+z)-plan.levelY;
      if(top<ground-.46)continue;
      const dark=['#68796d','#7f8874','#738478','#828d7c'][(i+row*3)%4];
      wall.arc(a,span-.007,plan.radius-.37,plan.radius+.127+.041*Math.sin(i*7+row*14),
        bottom,top,.063,2,['#424d45',dark,'#9fa28b']);
      if(row>0||ground>-.28||i%3===0)continue;
      for(let j=0;j<4;j++){
        const t=a+span*(j-1.5)/5;
        const at=V(3.14*Math.cos(t),.003,3.14*Math.sin(t));
        moss.cluster(at,V(.32,.109,.29),j%2?'#819540':'#708638',i*4+j,0);
        if(j%2===0)moss.pendant(at.multiplyScalar(1.05),.35+.47*(1+Math.sin(i*37+j)),.14,'#65853d',i*11+j);
      }
    }
  }
  const material=stoneMaterial(r);
  for(const geometry of [wall.geometry(),moss.finish()]){
    if(!geometry)continue;
    const mesh=new THREE.Mesh(r.own(geometry),material);mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
  }
  return group;
}
