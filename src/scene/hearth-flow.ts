import * as THREE from 'three';
import type {Resources} from './resources.ts';

/** Values in hearth coordinates. The same gust carries heat, sparks and older smoke. */
export function hearthFlow(time:number,wind:number){
  const pulse=.50+.24*Math.sin(time*3.13)+.16*Math.sin(time*6.87+.9)+.10*Math.cos(time*10.23);
  const drift=wind*(.68+.22*Math.sin(time*.92)+.10*Math.cos(time*1.86));
  return {pulse,drift};
}
export type HearthCover='open'|'pot'|'grill'|'smoker';
export type HearthAir={cover:HearthCover;wind:number;smoking:boolean};
const count=7,sides=6,rows=4;
const tau=Math.PI*2;
const ramp=THREE.MathUtils.smoothstep;

/** Four nested contours fold into one broken, rolling, six-sided puff. The
 * outer rim and core fade independently; only a few births retain an opening. */
export function createHearthSmoke(r:Resources){
  const geometry=r.own(new THREE.BufferGeometry());
  const positions=new THREE.BufferAttribute(new Float32Array(count*sides*rows*3),3).setUsage(THREE.DynamicDrawUsage);
  const colors=new THREE.BufferAttribute(new Float32Array(count*sides*rows*4),4).setUsage(THREE.DynamicDrawUsage);
  const indices:number[]=[];
  for(let i=0;i<count;i++)for(let k=0;k<rows-1;k++)for(let j=0;j<sides;j++){
    const start=(i*rows+k)*sides,a=start+j,b=start+(j+1)%sides;
    indices.push(a,b,a+sides,b,b+sides,a+sides);
  }
  geometry.setAttribute('position',positions);geometry.setAttribute('color',colors);geometry.setIndex(indices);
  geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(.6,3.9,0),4.8);
  const material=r.own(new THREE.MeshBasicMaterial({transparent:true,vertexColors:true,depthWrite:false,
    side:THREE.DoubleSide,forceSinglePass:true}));
  const mesh=new THREE.Mesh(geometry,material);mesh.name='hearth-hex-curls';mesh.renderOrder=22;
  const fresh=new THREE.Color('#e4b78a'),cool=new THREE.Color('#95a3ae'),tint=new THREE.Color();
  const offsets=[.02,.131,.295,.39,.576,.712,.909];
  function update(t:number,air:HearthAir,drift:number){
    const hood=air.cover==='smoker',pot=air.cover==='pot';
    const source=hood?2.51:pot?1.04:air.cover==='grill'?1.26:1.16;
    for(let i=0;i<count;i++){
      const life=t/(5.6+.21*i)+offsets[i],age=life%1;
      const seed=i*2.39996+Math.floor(life)*1.43;
      const curl=seed+age*3.8,roll=Math.sin(curl),wave=Math.cos(curl);
      const hole=seed%5.7<2.55?.245:.013;
      const span=(hood?.105:.16)+age*(.65+.18*Math.sin(seed));
      const lift=age*(4.6-1.1*age)*(hood?.88:1);
      const spread=hood?ramp(age,0,.32):1;
      const x=(pot?.82:0)+drift*age*1.86+spread*(.16*roll+.18*Math.sin(t*.86-lift*1.48));
      const z=(hood?-.34:0)+spread*.14*wave+.22*age*Math.sin(t*.62-lift)+.50*drift*age;
      const y=source+lift+.09*roll;
      const opacity=ramp(age,0,.16)*(1-ramp(age,.42,1))*(air.smoking?.405:pot?.14:.295);
      tint.copy(fresh).lerp(cool,ramp(age,0,.52));
      for(let j=0;j<sides;j++){
        const theta=tau*j/sides+seed+age*(.62+.53*wave),c=Math.cos(theta),s=Math.sin(theta);
        const warp=Math.sin(2*theta+curl);
        const tear=ramp(age,.21,.78)*ramp(Math.cos(theta-curl*1.3),-.58,.8);
        const radius=span*(1+.12*warp-.12*tear);
        for(let k=0;k<rows;k++){
          const f=k===0?hole:k===1?.42:k===2?.73:1;
          const u=radius*f,idx=(i*rows+k)*sides+j;
          const rim=k===1?1:k===2?.66:0;
          positions.setXYZ(idx,x+u*c,y+u*(.68*s+.21*roll*c+.112*warp)+span*(k===0?.18:k===1?.31:k===2?.10:-.19),
            z+u*(.78*s-.22*wave*c));
          colors.setXYZW(idx,tint.r,tint.g,tint.b,opacity*rim*(1-tear)*(.84+.16*warp));
        }
      }
    }
    positions.needsUpdate=colors.needsUpdate=true;
  }
  return {mesh,update};
}
