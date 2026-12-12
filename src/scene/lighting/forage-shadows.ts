import * as THREE from 'three';
import type {CapFootprint} from '../forage-mushrooms.ts';

type Ground=(x:number,z:number)=>number;
type Stamp=(channel:0|1,x:number,z:number,dx:number,dz:number,rx:number,rz:number,opacity:number,lift:number)=>void;
type Part={matrix:THREE.Matrix4;previous:THREE.Matrix4;visible:()=>boolean;active:boolean;
  caps?:CapFootprint[];fruit?:THREE.Vector3[];ground:Ground};

/** Small, registered portions borrow the local soil mask. The matrix may be a
 * stable patch transform or the fruiting stem's live world transform. */
export function createForageShadows(radius:number){
  const parts:Part[]=[];
  const base=new THREE.Vector3(),top=new THREE.Vector3();
  function add(g:THREE.BufferGeometry,matrix:THREE.Matrix4,visible:()=>boolean,ground:Ground){
    const {caps,fruit}=g.userData;
    if(!caps&&!fruit)return false;
    parts.push({matrix,previous:new THREE.Matrix4(),active:false,visible,caps,fruit,ground});
    return true;
  }
  function changed(x:number,z:number){
    let dirty=false;
    for(const p of parts){
      const m=p.matrix.elements;
      const active=(m[12]-x)**2+(m[14]-z)**2<radius*radius&&p.visible();
      if(p.active!==active||active&&!p.previous.equals(p.matrix)){
        p.active=active;p.previous.copy(p.matrix);dirty=true;
      }
    }
    return dirty;
  }
  function project(sx:number,sz:number,stamp:Stamp){
    let count=0;
    for(const p of parts){
      if(!p.active)continue;
      const m=p.matrix,scale=m.getMaxScaleOnAxis();
      // Intersect the light line with the receiving slope a second time.
      // Do not shear the cap with the camera or always assume horizontal soil.
      const liftAt=(point:THREE.Vector3)=>{
        const h=Math.max(0,point.y-p.ground(point.x,point.z));
        return THREE.MathUtils.clamp(point.y-p.ground(point.x+h*sx,point.z+h*sz),.45*h,1.6*h);
      };
      if(p.caps)for(const c of p.caps){
        base.set(c.x,0,c.z).applyMatrix4(m);
        top.set(c.x+c.dx,c.height,c.z+c.dz).applyMatrix4(m);
        const h=liftAt(top),foot=c.foot*scale,r=c.radius*scale;
        stamp(0,base.x,base.z,1,0,foot*1.38,foot*1.28,120,0);
        // The narrowing stem connects the contact to the displaced umbra.
        for(let i=0;i<5;i++){
          const t=i/5,w=foot*(1-.39*t);
          stamp(1,base.x+(top.x-base.x+sx*h)*t,base.z+(top.z-base.z+sz*h)*t,sx,sz,
            w+.12*h*Math.hypot(sx,sz),w,204,t*h);
        }
        stamp(1,top.x+sx*h,top.z+sz*h,sx,sz,r*(1+.07*Math.hypot(sx,sz)),r*.94,211,h*1.8);
        count++;
      }
      if(p.fruit)for(const berry of p.fruit){
        top.copy(berry).applyMatrix4(m);
        const h=liftAt(top),r=.078*scale;
        stamp(1,top.x+sx*h,top.z+sz*h,sx,sz,r*1.28,r,148,h);
        count++;
      }
    }
    return count;
  }
  return {add,changed,project,active:()=>parts.some(p=>p.active)};
}
