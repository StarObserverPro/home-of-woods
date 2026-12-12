import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import {V,VegetationBuilder} from './expedition-vegetation-geometry.ts';

// A folded blade with a raised midrib, rolled tip and a narrow petiole.
// Directions come from the supporting shoot, never from the camera.
export function leafSpray(builder:VegetationBuilder,base:THREE.Vector3,axis:THREE.Vector3,scale:number,seed:number,count=3){
  const heading=Math.atan2(axis.z,axis.x);
  for(let i=0;i<count;i++){
    const a=heading+(i===0?0:i===1?1.12:-1.25)+.16*Math.sin(seed*5+i);
    const length=scale*(i===0?1:.67+.16*Math.cos(seed+i*4));
    const dir=V(Math.cos(a),.18+.35*Math.sin(seed*3+i*2),Math.sin(a));
    const width=V(-dir.z,.42*Math.cos(a+seed),dir.x).multiplyScalar(length*.31);
    const point=(t:number,side=0,fold=0)=>base.clone().addScaledVector(dir,t*length)
      .addScaledVector(width,side).add(V(0,(.14*Math.sin(Math.PI*t)+fold)*length,0));
    const mid=point(.52,0,.035),low=point(.52,0,-.05);
    const rim=[base,point(.27,.72),point(.53,1),point(.8,.60),point(1,0,-.074),
      point(.77,-.63),point(.49,-.94),point(.23,-.61)];
    const vertices:number[]=[];
    for(let j=0;j<rim.length;j++){
      const a=rim[j],b=rim[(j+1)%rim.length];
      vertices.push(...a.toArray(),...b.toArray(),...mid.toArray(),...b.toArray(),...a.toArray(),...low.toArray());
    }
    const blade=new THREE.BufferGeometry();
    blade.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    builder.add(blade,['#79973e','#a3b957','#577938','#90a944','#608844'][(seed+i)%5]);
    builder.branch([base,mid,point(.87,0,-.02)],[.017*length,.012*length,.003*length],'#bdc86e',0,3);
  }
}

const berries={
  serviceberry:['#a13e71','#f96158','#7850a2','#d44064'],
  'forest-berry':['#ed4a36','#bc233d','#fb7945','#ef3546'],
  'blue-forest-berry':['#578cde','#4653ae','#8dbdff','#6b78ce'],
  'red-forest-berry':['#fa6341','#ca2f39','#ed4035','#f99456'],
} as const;
export type BerryKind=keyof typeof berries;

/** The cut point is the origin. Keep the same pedicel and blossom scar in
 * the player's hand, on the drying rack and in the growing raceme. */
export function fruitGeometry(kind:BerryKind,compact=false){
  const b=new VegetationBuilder('mid'),blue=kind==='blue-forest-berry',june=kind==='serviceberry';
  const joint=V(.003,-.049,-.004),hue=berries[kind],size=june?1:blue?.92:.9;
  b.branch([V(0,.025),joint],[.013,.009],'#94a34c',0,5);
  const berriesAt=[V(-.072,-.111,-.02),V(.072,-.125,.021),V(.008,-.222,-.023),V(-.009,-.148,.079)];
  for(const [i,point] of berriesAt.entries()){
    const at=point.multiplyScalar(size),r=[.076,.078,.07,.052][i]*size;
    const height=r*(blue?.89:june?.96:1.08);
    const pole=V(at.x*.37,-1,at.z*.28).normalize();
    const end=at.clone().addScaledVector(pole,-height*.83);
    b.branch([joint,end],[.009,.005],'#96a24c',0,4);
    if(kind==='red-forest-berry'&&!compact){
      b.cluster(at,V(r*.91,r,r*.88),hue[i],i,0);
      for(let l=0;l<6;l++){
        const arc=l*Math.PI/3;
        b.cluster(at.clone().add(V(Math.cos(arc)*r*.65,Math.sin(arc*2)*r*.37,Math.sin(arc)*r*.65)),
          V(r*.48,r*.58,r*.46),hue[(l+i)%3],l+4,0);
      }
    }else b.cluster(at,V(r,height,r*.96),hue[i],i+14,compact?0:1);
    if(!compact){
      const scar=at.clone().addScaledVector(pole,height*.94);
      // A short five-lobed calyx lies opposite the stem. Its centre is cupped.
      const v:number[]=[];
      for(let j=0;j<10;j++){
        const edge=(n:number)=>scar.clone().add(V(Math.cos(n*Math.PI/5),0,Math.sin(n*Math.PI/5))
          .multiplyScalar(r*(n%2?.24:.43))).addScaledVector(pole,r*(n%2?.03:.14));
        v.push(...scar.toArray(),...edge(j).toArray(),...edge(j+1).toArray());
      }
      const mark=new THREE.BufferGeometry();mark.setAttribute('position',new THREE.Float32BufferAttribute(v,3));
      b.add(mark,blue?'#273665':june?'#501c3d':'#852931');
    }
  }
  const g=b.finish()!,p=g.getAttribute('position'),c=g.getAttribute('color');
  // Fruit bloom on upper shoulders breaks up neighbouring fruit in shade.
  const colour=new THREE.Color(),bloom=new THREE.Color(blue?'#b5e6ff':'#ffc5a1');
  for(let i=0;i<p.count;i++){
    const y=p.getY(i);
    if(y>-.05)continue;
    let best=Infinity,amount=0;
    for(const at of berriesAt){
      const dx=p.getX(i)-at.x,dy=y-at.y,dz=p.getZ(i)-at.z,d=dx*dx+dy*dy+dz*dz;
      if(d<best){best=d;amount=THREE.MathUtils.smoothstep(dy,-.024,.073);}
    }
    colour.fromBufferAttribute(c,i).multiplyScalar(.79+amount*.36).lerp(bloom,amount*(blue?.26:.18));
    c.setXYZ(i,colour.r,colour.g,colour.b);
  }
  g.deleteAttribute("normal");
  const fruit=mergeVertices(g,.00001);g.dispose();fruit.computeVertexNormals();
  fruit.userData.fruit=berriesAt;
  return fruit;
}
