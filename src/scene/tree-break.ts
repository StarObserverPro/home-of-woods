import * as T from 'three';
import {CUT,ramp} from './actions/motion.js';

type Ground=(x:number,z:number)=>number;
const noise=(i:number)=>.5+.5*Math.sin(i*19.53+Math.sin(i*7.2)*3.7);

/** End grain, splinters and chips share one untextured draw material. Its
 * vertex colours stay in linear space for the scene's sun and weather. */
export function cutEnd(edge:T.Vector3[],radius:number,upper:boolean,close:boolean,ground?:Ground){
  const positions:number[]=[],colours:number[]=[],ids:number[]=[];
  const side=upper?1:-1;
  const heart=new T.Color('#ba804f'),sap=new T.Color('#f1ca87'),bark=new T.Color('#785135');
  const tint=new T.Color();
  function point(x:number,y:number,z:number,color:T.Color){
    positions.push(x,y,z);colours.push(color.r,color.g,color.b);
    return positions.length/3-1;
  }
  // Concentric bands share an eccentric pith and meet the actual bark outline.
  // Duplicate the rim coordinates exactly so the opening cannot leave a sleeve.
  const rings=close?[0,.06,.15,.17,.24,.29,.31,.43,.45,.55,.57,.69,.705,.79,.81,.9,.94,1]:
    [0,.46,.71,.92,1];
  const n=edge.length;
  for(const [j,r] of rings.entries()){
    for(const [i,p] of edge.entries()){
      const drift=r*(1-r)*(.058*Math.sin(2.6*j+i*6*Math.PI/n)+.035*Math.cos(i*16*Math.PI/n));
      const x=p.x*(r+drift)-radius*.077*(1-r),z=p.z*(r+drift)+radius*.039*(1-r);
      const latewood=close&&j>1&&rings[j]-rings[j-1]<.04;
      tint.copy(heart).lerp(sap,.12+r*.86);
      if(r===1)tint.copy(bark);
      tint.multiplyScalar((latewood?.67:.92)+noise(i+3*j)*.13);
      const a=point(x,CUT.height,z,tint);
      if(j>0){
        const b=a-i+(i+1)%n;
        if(j>1)ids.push(a-n,a,b-n);
        ids.push(b-n,a,b);
      }
    }
  }
  const rimCount=positions.length/3;
  // The torn strip is narrow. Raking splinters have uneven shoulders and
  // split tips, with complementary long fibres left on opposite ends.
  const teeth=close?19:8;
  for(let i=0;i<teeth;i++){
    const x=radius*(.069+.109*noise(i+17)),z=radius*(i/(teeth-1)-.5)*1.63;
    const h=radius*(.11+.41*(upper?1-noise(i):noise(i)));
    const w=radius*(close?.035:.051),base=CUT.height+side*.012;
    const a=point(x-w,base,z-w*1.4,heart);
    point(x+w,base,z-w*1.24,tint.copy(heart).lerp(sap,.42));
    point(x+w*.45,base,z+w*1.6,heart);
    point(x+side*h*.19,CUT.height-side*h,z+w*(noise(i*7)-.5),sap);
    ids.push(a,a+1,a+3,a+1,a+2,a+3,a+2,a,a+3);
  }
  const chipsFirst=ids.length,chipCount=close?14:7;
  if(!upper&&ground)for(let i=0;i<chipCount;i++){
    const angle=(noise(1+i)-.5)*2.6,d=radius*(1.72+noise(i+10)*2.1);
    const x=d*Math.cos(angle),z=d*Math.sin(angle);
    const width=.011+.016*noise(i+2),length=.027+.035*noise(i+11);
    const c=Math.cos(2.4*i),s=Math.sin(2.4*i);
    const chip=(u:number,v:number,lift:number,color:T.Color)=>{
      const px=x+u*c-v*s,pz=z+v*c+u*s;
      return point(px,ground(px,pz)+lift,pz,color);
    };
    const a=chip(-length,0,.008,i%3?heart:bark);
    chip(0,width,.006,heart);chip(length,0,.01,sap);chip(0,-width,.004,heart);
    chip(length*.12,0,.018,i%3?sap:heart);
    for(let j=0;j<4;j++)ids.push(a+j,a+(j+1)%4,a+4);
  }
  // Fine grains gather below the back cut. Their small facets share the
  // stump mesh and rest on the slope, so no particle emitter survives the job.
  const grainsFirst=ids.length,grains=close?30:10;
  if(!upper&&ground)for(let i=0;i<grains;i++){
    const x=-radius*(1.59+noise(i+28)*.8),z=radius*(noise(i+34)-.5)*2.3;
    const w=.004+.007*noise(i+25);
    const a=point(x-w,ground(x-w,z)+.006,z,heart);
    point(x+w,ground(x+w,z)+.007,z,sap);
    point(x,ground(x,z+w*2)+.011,z+w*2,sap);
    ids.push(a,a+1,a+2);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colours,3));
  g.setIndex(ids);g.computeVertexNormals();
  g.userData.rimCount=rimCount;
  if(ground&&!upper){
    Object.assign(g.userData,{chipsFirst,chipCount,grainsFirst,grains});
    g.setDrawRange(0,chipsFirst);
  }
  return g;
}

/** Thin ribbons stretch between two local anchors. Each one breaks at a
 * slightly different opening angle, before the butt clears the stump. */
export function tearingFibres(radius:number,material:T.Material){
  const count=12;
  const geometry=new T.BufferGeometry();
  const positions=new T.Float32BufferAttribute(new Float32Array(count*6*3),3);
  const colours:number[]=[],ids:number[]=[];
  for(let i=0;i<count;i++){
    const j=i*6;
    ids.push(j,j+1,j+2,j+2,j+1,j+3,j+2,j+3,j+4,j+4,j+3,j+5);
    for(let k=0;k<6;k++)colours.push(.84+.12*noise(i),.51+.16*noise(i),.22);
  }
  geometry.setIndex(ids);geometry.setAttribute('position',positions);
  geometry.setAttribute('color',new T.Float32BufferAttribute(colours,3));
  const mesh=new T.Mesh(geometry,material);
  mesh.name='breaking-fibres';mesh.userData.treeActionInterior=true;mesh.visible=false;
  mesh.receiveShadow=true;mesh.frustumCulled=false;
  const tip=new T.Vector3();
  function pose(upper:T.Group,progress:number){
    mesh.visible=progress>.008&&progress<.42;
    if(!mesh.visible)return;
    for(let i=0;i<count;i++){
      const x=radius*(.035+.088*noise(i+1)),z=(i/(count-1)-.5)*radius*1.58;
      const strain=ramp(progress,.17+.15*noise(i),.275+.145*noise(i));
      tip.set(x-.018,CUT.height+.013,z).applyQuaternion(upper.quaternion).add(upper.position);
      for(let row=0;row<3;row++){
        const t=row*.5;
        const width=radius*.034*(1-strain)*(row===1?.57:1);
        const px=x+(tip.x-x)*t-(row===1?.011:0);
        const py=CUT.height-.006+(tip.y-CUT.height+.006)*t;
        const first=i*6+row*2;
        positions.setXYZ(first,px,py,z-width);positions.setXYZ(first+1,px,py,z+width);
      }
    }
    positions.needsUpdate=true;geometry.computeVertexNormals();
  }
  return {mesh,pose};
}
