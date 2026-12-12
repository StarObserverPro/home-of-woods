import * as THREE from 'three';
import {VegetationBuilder,V} from './expedition-vegetation-geometry.ts';
import {ALTAR_LAYOUT} from '../content/altar.ts';
import type {Resources} from './resources.ts';

const TAU=Math.PI*2;
type Point=[number,number,number];
type Section=[radius:number,height:number,tone:string];
const color=(hex:string,gain=1)=>new THREE.Color(hex).multiplyScalar(gain);
export const stoneMaterial=(r:Resources)=>r.own(new THREE.MeshStandardMaterial({vertexColors:true,flatShading:true,roughness:.84}));

/** Closed profile of a turned part. The last ring can return down the inside of a dish.
 * Each ring is closed independently of the seam, so the lip keeps actual thickness. */
export class Carving{
  private vertices:number[]=[];
  private colors:number[]=[];
  private indices:number[]=[];
  private vertex(p:THREE.Vector3,c:THREE.Color){
    const index=this.vertices.length/3;this.vertices.push(p.x,p.y,p.z);this.colors.push(c.r,c.g,c.b);return index;
  }
  private join(a:number[],b:number[]){
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length;this.indices.push(a[i],b[i],a[j],a[j],b[i],b[j]);
    }
  }
  private cap(ring:number[],reverse:boolean){
    for(let i=1;i<ring.length-1;i++){
      this.indices.push(ring[0],ring[reverse?i+1:i],ring[reverse?i:i+1]);
    }
  }
  turn(center:Point,profile:Section[],sides=12,stretch=1,rough=0){
    let previous:number[]=[];
    const axis=new THREE.Vector3(...center);
    for(const [radius,y,tone] of profile){
      const ring=Array.from({length:sides},(_,i)=>{
        const a=TAU*(i+.5)/sides;
        const r=radius*(1+rough*(Math.cos(a*3+axis.x)*.6+Math.sin(a*5)*.4));
        const p=V(r*Math.cos(a),y,stretch*r*Math.sin(a)).add(axis);
        return this.vertex(p,color(tone,1+.075*Math.sin(i*7.17+axis.z)));
      });
      if(previous.length)this.join(previous,ring);else this.cap(ring,false);
      previous=ring;
    }
    this.cap(previous,true);
  }
  /** Radial blocks with front and rear bevels. The XY variant is a floating voussoir. */
  arc(angle:number,span:number,inside:number,outside:number,low:number,high:number,
    bevel:number,steps:number,tones:[string,string,string],upright=false){
    const mid=(inside+outside)/2;
    let last:number[]=[];
    for(let i=0;i<=steps;i++){
      const a=angle+span*(i/steps-.5),w=upright?Math.sin(Math.PI*i/steps)*.07:0;
      const outer=outside+w;
      const shape:Section[]=[
        [inside+bevel,low,tones[0]],[outer-bevel,low,tones[0]],[outer,low+bevel,tones[0]],
        [outer,high-bevel,tones[1]],[outer-bevel,high,tones[2]],[inside+bevel,high,tones[2]],
        [inside,high-bevel,tones[1]],[inside,low+bevel,tones[0]],
      ];
      const ring=shape.map(([r,h,tone])=>{
        const x=r*Math.cos(a),z=r*Math.sin(a);
        return this.vertex(upright?V(x-mid,z,h):V(x,h,z),color(tone,.96+.07*Math.cos(a*7)));
      });
      // In the vertical version +Z replaces +Y, changing handedness.
      if(!upright)ring.reverse();
      if(i===0)this.cap(ring,false);else this.join(last,ring);
      last=ring;
    }
    this.cap(last,true);
  }
  geometry(){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.vertices,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.colors,3));
    g.setIndex(this.indices);g.computeVertexNormals();g.computeBoundingSphere();return g;
  }
}

/** A ridge between the two faces catches grazing light. The side taper is shared
 * by rooted ferns, the seed cotyledons, and the bronze leaves of the inlay. */
export function leaf(start:THREE.Vector3,tip:THREE.Vector3,width:number,depth:number,bend:number){
  const d=tip.clone().sub(start),u=V(d.y,-d.x,0).normalize(),n=u.clone().cross(d).normalize();
  const p:number[]=[],idx:number[]=[];
  const add=(t:number,w:number,h:number)=>{
    const v=start.clone().addScaledVector(d,t).addScaledVector(u,w*width).addScaledVector(n,h*depth+bend*Math.sin(t*Math.PI));
    p.push(v.x,v.y,v.z);
  };
  add(0,0,0);
  for(const [t,w] of [[.32,.95],[.63,1]]){
    add(t,w,0);add(t,0,1);add(t,-w,0);add(t,0,-.48);
  }
  add(1,0,0);
  for(let i=1;i<=4;i++){
    const j=i%4+1;idx.push(0,j,i,i,j,i+4,i+4,j,j+4,i+4,j+4,9);
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setIndex(idx.reverse());g.computeVertexNormals();return g;
}

export function buildTerrace(r:Resources){
  const terrace=new THREE.Group();terrace.name='altar-rooted-terrace';
  const stone=new Carving(),wood=new VegetationBuilder('near');
  const add=(g:THREE.BufferGeometry,name:string)=>{
    const mesh=new THREE.Mesh(r.own(g),material);mesh.name=name;mesh.castShadow=mesh.receiveShadow=true;terrace.add(mesh);
  };
  const material=stoneMaterial(r);
  stone.turn([0,0,0],[[3.11,-.13,'#354748'],[3.12,.015,'#53665d'],[3,.09,'#758478']],20);
  for(let i=0;i<16;i++){
    const a=i*TAU/16;
    stone.arc(a,TAU/16-.012,2.13,3.08+.045*Math.sin(i*5.2),.052,.217+.016*Math.cos(i*2.1),.048,2,
      ['#57615a','#929681',['#b2b59b','#aaad94','#a1a98e','#c0bba0'][i%4]]);
  }
  stone.turn([0,0,-.12],[[2.3,.05,'#414f46'],[2.25,.21,'#69796a'],[2.12,.33,'#bdc1a6'],[1.96,.34,'#aaa88b']],16,1,.022);
  stone.turn([0,0,-.36],[[1.86,.32,'#354944'],[1.88,.47,'#6d8476'],[1.8,.54,'#c5bd97'],[1.67,.56,'#a3aa8a']],14,.77,.035);
  // The central slab is a single, undercut table, with a recessed bronze band.
  stone.turn([0,0,1.37],[[1.4,.30,'#404f49'],[1.52,.4,'#91a18b'],[1.29,.51,'#636f61'],[1.2,.72,'#566d61'],
    [1.29,.76,'#aa8548'],[1.44,.80,'#dbc083'],[1.61,.84,'#51695e'],[1.64,.93,'#9baa90'],[1.56,.995,'#d8d0ac']],12,.435);
  for(const [i,slot] of ALTAR_LAYOUT.offeringSlots.entries()){
    const central=i===1;
    stone.turn([slot.x,.99,slot.z],central?
      [[.38,0,'#61462d'],[.43,.045,'#b68d50'],[.51,.19,'#8b663a'],[.50,.236,'#ffd985'],[.445,.239,'#cfad63'],[.39,.152,'#7d6141'],[.32,.14,'#625138']]:
      [[.18,0,'#354a45'],[.22,.07,'#7a8c74'],[.17,.13,'#5a7466'],[.295,.235,'#d9ad59'],[.26,.26,'#ffe0a2'],[.20,.19,'#925f2d']],central?16:10);
  }
  for(const side of [-1,1]){
    const sign=side,high=side<0?1:.74;
    const bark=side<0?'#754934':'#845339';
    const branch=(points:Point[],radii:number[],tone=bark,sides=7)=>
      wood.branch(points.map(([x,y,z])=>V(x*sign,y,z)),radii,tone,1,sides);
    branch([[1.17,.34,-.36],[1.53,.81,-.54],[1.85,1.53,-.58],[1.92,2.4*high,-.63],
      [1.78,3.28*high,-.60],[side<0?1.49:1.84,3.94*high,-.43],[side<0?1.04:1.91,4.38*high,-.33]],[.4,.35,.26,.22,.16,.097,.026]);
    branch([[1.78,1.26,-.58],[2.21,1.72,-.67],[2.42,2.18,-.54],[2.33,2.77,-.53]],[.19,.15,.09,.018],'#926141');
    branch([[1.56,.61,-.38],[2.04,.42,.18],[2.34,.28,.89],[2.02,.2,1.63]],[.275,.225,.135,.023]);
    branch([[1.62,1.2,-.42],[1.91,.79,-.03],[1.86,.4,.8],[1.48,.29,1.46]],[.14,.17,.1,.016],'#a27449');
    branch([[1.33,.64,-.54],[1.89,.38,-1.1],[1.76,.25,-1.92],[1.25,.17,-2.45]],[.23,.18,.093,.02]);
    for(const [x,y,z] of [[side<0?1.48:1.84,3.92*high,-.43],[side<0?1.03:1.91,4.36*high,-.34],[2.33,2.74,-.53],[2.36,2.23,-.49],[2.16,.34,.53],[1.79,.36,-1.51]]){
      for(let j=0;j<5;j++){
        const a=j*2.4+x*2.1,l=.36+.14*Math.sin(a*4);
        const start=V(x*side,y,z);
        wood.add(leaf(start,start.clone().add(V(l*Math.cos(a),l*(.58+Math.sin(a)),.29*Math.sin(a*2))),.108,.044,.05),
          ['#779742','#a3ba4d','#557a42','#94ab43','#bfc755'][j]);
      }
    }
  }
  // Continue the two bronze leaf sprays below the bowl. The stem follows
  // the lip of the table instead of cutting a flat line through the slab.
  for(const side of [-1,1]){
    const edge=(x:number,y:number)=>V(side*x,y,1.37+.435*Math.sqrt(1.61**2-x*x));
    wood.branch([edge(.012,.855),edge(.4,.867),edge(.82,.92),edge(1.24,.86)],[.018,.019,.018,.009],'#dbac55',0,4);
    for(let j=0;j<4;j++){
      const x=.13+j*.24;
      wood.add(leaf(edge(x,.85+.047*Math.sin(x*2)),edge(x+.18,j%2?.962:.806),.039,.026,.024),'#f3c372');
    }
    // Ferns emerge from the open joints near the roots. Keep the central step clear.
    for(let i=0;i<3;i++){
      const a=.17+.37*i;
      const start=V(side*2.72*Math.cos(a),.215,2.72*Math.sin(a));
      const tip=start.clone().add(V(.53*side,.4+.13*i,.14));
      const middle=start.clone().lerp(tip,.58);middle.y+=.12;
      wood.branch([start,middle,tip],[.024,.016,.008],'#a2b958',1,4);
      for(let n=1;n<=4;n++)for(const k of [-1,1]){
        const stem=n<=2?start.clone().lerp(middle,n/2):middle.clone().lerp(tip,(n-2)/2);
        const end=stem.clone().add(V(.08*side,.13-.012*n,k*(.31-.049*n)));
        wood.add(leaf(stem,end,.064-.006*n,.028,.045*k),['#6e9749','#8db349','#aecc5d','#c9cd6b'][n-1]);
      }
    }
  }
  for(let i=0;i<27;i++){
    const a=2.22+i*.184,rad=2.49+.29*Math.sin(i*4);
    const p=V(rad*Math.cos(a),.207,rad*Math.sin(a));
    const h=.11+.06*Math.sin(i*3.7);
    wood.cluster(p,V(.38,h,.29),['#86a047','#6d863e','#96a64d'][i%3],i,0);
    if(i%2===0)wood.cluster(p.clone().add(V(.19,h*.52,-.09)),V(.22,.10,.23),'#a6b655',91+i,0);
  }
  add(stone.geometry(),'altar-flagstones-and-table');
  add(wood.finish()!,'altar-cedar-roots-and-ferns');
  return terrace;
}
