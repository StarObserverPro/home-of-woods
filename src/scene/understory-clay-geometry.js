import * as T from 'three';

// Small closed forms use their silhouette and smooth normals for soft clay
// highlights. All colours are broad authored ramps; there is no texture noise.
class ClayGeometry {
 constructor(){this.positions=[];this.colors=[];this.indices=[];}
 point(p,color){const i=this.positions.length/3;this.positions.push(p.x,p.y,p.z);this.colors.push(color.r,color.g,color.b);return i;}
 triangle(a,b,c){this.indices.push(a,b,c);}
 leaf(root,tip,width,thickness,color,arch=0){
  const direction=tip.clone().sub(root).normalize();
  const side=new T.Vector3(-direction.z,0,direction.x).normalize();
  const normal=side.clone().cross(direction).normalize();
  const at=(t,s,lift)=>root.clone().lerp(tip,t).addScaledVector(side,s*width)
   .addScaledVector(normal,Math.sin(t*Math.PI)*arch+lift);
  const rim=[[0,0],[.27,.82],[.70,1],[1,0],[.73,-.88],[.28,-.77]];
  const ids=rim.map(([t,s])=>this.point(at(t,s,0),color));
  const top=this.point(at(.51,.025,thickness),color.clone().multiplyScalar(1.055));
  const bottom=this.point(at(.51,.025,-thickness*.65),color.clone().multiplyScalar(.92));
  for(let i=0;i<ids.length;i++){
   const next=(i+1)%ids.length;
   this.triangle(top,ids[i],ids[next]);this.triangle(bottom,ids[next],ids[i]);
  }
 }
 stem(points,radii,color,sides=4){
  const rings=[];let side=new T.Vector3(0,0,1);
  for(let i=0;i<points.length;i++){
   const tangent=points[Math.min(i+1,points.length-1)].clone().sub(points[Math.max(0,i-1)]).normalize();
   side.addScaledVector(tangent,-side.dot(tangent)).normalize();
   const normal=tangent.clone().cross(side).normalize(),ring=[];
   for(let j=0;j<sides;j++){
    const a=j/sides*Math.PI*2;
    ring.push(this.point(points[i].clone().addScaledVector(side,Math.cos(a)*radii[i])
     .addScaledVector(normal,Math.sin(a)*radii[i]),color));
   }
   rings.push(ring);
   if(i)for(let j=0;j<sides;j++){
    const k=(j+1)%sides,a=rings[i-1][j],b=rings[i-1][k],c=ring[j],d=ring[k];
    this.triangle(a,b,c);this.triangle(b,d,c);
   }
  }
  const first=rings[0],last=rings.at(-1);
  for(let i=1;i<sides-1;i++){
   this.triangle(first[0],first[i+1],first[i]);this.triangle(last[0],last[i],last[i+1]);
  }
 }
 finish(){
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(this.positions,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(this.colors,3));
  geometry.setIndex(this.indices);geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
  return geometry;
 }
}

// Leaves attach to the exact same sampled arc as the rachis, so a low camera
// sees a continuous plant rather than floating diamonds around a straight rod.
const FERN_ARC=Object.freeze([0,.20,.40,.60,.80,1].map(t=>new T.Vector3(t,Math.sin(t*Math.PI*.82)*.65,0)));
function fernPoint(t){
 const f=T.MathUtils.clamp(t,0,1)*(FERN_ARC.length-1),i=Math.min(FERN_ARC.length-2,Math.floor(f));
 return FERN_ARC[i].clone().lerp(FERN_ARC[i+1],f-i);
}
export function clayFernLeaves(){
 const g=new ClayGeometry(),deep=new T.Color('#527b48'),young=new T.Color('#8aa65c');
 for(let row=0;row<4;row++)for(const side of [-1,1]){
  const t=.25+row*.17,root=fernPoint(t),spread=.24*(1-t)+.055;
  const tip=root.clone().add(new T.Vector3(.10+row*.008,.026+row*.006,side*spread));
  g.leaf(root,tip,.050-row*.006,.014-row*.0018,deep.clone().lerp(young,row*.16),.012);
 }
 const root=fernPoint(.87),tip=fernPoint(1).add(new T.Vector3(.095,.045,0));
 g.leaf(root,tip,.047,.013,deep.clone().lerp(young,.70),.017);
 const geometry=g.finish();geometry.userData.clayPlant={part:'fern-leaves',pairs:4,terminal:1,closed:true};return geometry;
}
export function clayFernRachis(){
 const g=new ClayGeometry();
 g.stem(FERN_ARC,[.016,.016,.014,.011,.008,.0035],new T.Color('#7e9251'));
 const geometry=g.finish();geometry.userData.clayPlant={part:'fern-rachis',closed:true};return geometry;
}

/** Six plump blades share a planted root; 72 triangles replace the old 70. */
export function clayGrassTuft(){
 const g=new ClayGeometry(),dark=new T.Color('#657b44'),light=new T.Color('#9fae6b');
 for(let blade=0;blade<6;blade++){
  const angle=blade*2.399,height=.29+(blade%3)*.045,lean=.14+(blade%3)*.04;
  const direction=new T.Vector3(Math.cos(angle),0,Math.sin(angle));
  const side=new T.Vector3(-Math.sin(angle),0,Math.cos(angle));
  const normal=direction.clone().multiplyScalar(-1).add(new T.Vector3(0,.34,0)).normalize();
  const width=.033+(blade%3)*.005;
  const at=(t,s,lift)=>direction.clone().multiplyScalar(lean*t*t).addScaledVector(side,width*s)
   .add(new T.Vector3(0,height*(t-.10*t*t),0)).addScaledVector(normal,lift);
  const rim=[[0,0],[.29,.92],[.72,.63],[1,0],[.71,-.62],[.28,-.87]];
  const ids=rim.map(([t,s])=>g.point(at(t,s,0),dark.clone().lerp(light,t*.80)));
  const top=g.point(at(.50,0,.012),dark.clone().lerp(light,.45));
  const bottom=g.point(at(.50,0,-.009),dark.clone().lerp(light,.31));
  for(let i=0;i<ids.length;i++){
   const next=(i+1)%ids.length;g.triangle(top,ids[i],ids[next]);g.triangle(bottom,ids[next],ids[i]);
  }
 }
 const geometry=g.finish();geometry.userData.clayPlant={part:'grass',blades:6,closed:true,rootHeight:0};return geometry;
}

/** A compact shrub is a few connected woody shoots with broad, thick leaves. */
export function clayShrub(){
 const g=new ClayGeometry(),stem=new T.Color('#758052'),dark=new T.Color('#63834b'),light=new T.Color('#91a65e');
 for(let shoot=0;shoot<3;shoot++){
  const a=shoot*2.399+.3,radial=new T.Vector3(Math.cos(a),0,Math.sin(a));
  const lateral=new T.Vector3(-Math.sin(a),0,Math.cos(a));
  const points=[new T.Vector3(0,-.58,0),radial.clone().multiplyScalar(.11).setY(-.16),
   radial.clone().multiplyScalar(.30).setY(.25),radial.clone().multiplyScalar(.49).setY(.53+(shoot%2)*.11)];
  g.stem(points,[.040,.035,.024,.011],stem);
  for(let row=0;row<2;row++)for(const side of [-1,1]){
   const root=points[row+1].clone().lerp(points[row+2],.32+side*.055);
   const tip=root.clone().addScaledVector(lateral,side*(.43-row*.055))
    .addScaledVector(radial,.24).add(new T.Vector3(.0,.10-row*.025,0));
   g.leaf(root,tip,.19-row*.025,.042-row*.004,dark.clone().lerp(light,(row+shoot*.35)*.31),.05);
  }
  g.leaf(points[3],points[3].clone().addScaledVector(radial,.31).add(new T.Vector3(0,.15,0)),.15,.035,light,.025);
 }
 const geometry=g.finish();geometry.userData.clayPlant={part:'shrub',shoots:3,closed:true,rootHeight:-.54};return geometry;
}
