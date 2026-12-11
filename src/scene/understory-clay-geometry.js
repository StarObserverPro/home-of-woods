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

/** Each folded leaf rises from its own small triangle of roots. Two sections
 * carry the crease around the bend and taper into a single curved tip. */
export function clayGrassTuft(){
 const g=new ClayGeometry(),dark=new T.Color('#586a32'),light=new T.Color('#b3c86c');
 const heights=[.37,.54,.44,.61,.32,.48,.56,.40],shadowBlades=[];
 for(let blade=0;blade<heights.length;blade++){
  const angle=blade*2.399,height=heights[blade],lean=[.16,.12,.20,.13,.17,.14,.10,.19][blade];
  const direction=new T.Vector3(Math.cos(angle),0,Math.sin(angle)),side=new T.Vector3(-direction.z,0,direction.x);
  const base=direction.clone().multiplyScalar([.115,.05,.071,.01,.094,.102,.056,.038][blade]);
  const width=.018+(blade%3)*.005,drift=.032*Math.sin(blade*3.9);
  const root=dark.clone().offsetHSL((blade%3-1)*.018,0,(blade%2)*.024);
  const top=light.clone().offsetHSL((blade%3-1)*.022,0,(blade%2)*.036);
  const section=(h,forward,lateral,span,brightness)=>{
   const center=base.clone().addScaledVector(direction,forward).addScaledVector(side,lateral);center.y=h;
   return [[-1,-.35],[1,-.35],[.09,1]].map(([a,b])=>g.point(
    center.clone().addScaledVector(side,span*a).addScaledVector(direction,span*.36*b),
    root.clone().lerp(top,brightness).multiplyScalar(b===1?1.07:.96)));
  };
  const foot=section(0,0,0,width*.78,0),fold=section(height*.58,lean*.19,drift*.25,width,.48);
  const end=base.clone().addScaledVector(direction,lean).addScaledVector(side,drift);end.y=height;
  const tip=g.point(end,top);
  // The ground projector shares these centre lines with the folded leaves.
  shadowBlades.push({base,fold:base.clone().addScaledVector(direction,lean*.19).addScaledVector(side,drift*.25).setY(height*.58),tip:end,width});
  g.triangle(foot[2],foot[1],foot[0]);
  for(let i=0;i<3;i++){
   const j=(i+1)%3;
   g.triangle(foot[i],foot[j],fold[j]);g.triangle(foot[i],fold[j],fold[i]);
   g.triangle(fold[i],fold[j],tip);
  }
 }
 const geometry=g.finish();
 geometry.userData.clayPlant={part:'grass',blades:heights.length,closed:true,rootHeight:0};
 geometry.userData.shadowBlades=shadowBlades;
 return geometry;
}

/** Stable patch-level tint: sun yellow-green, deep green and muted grey-green. */
export function clayGrassColorAt(x,z,patch=0.5){
 const palette=[[1.26,1.01,.61],[.91,1.08,.76],[.70,.86,.71],[.68,.88,1.02],[1.11,1.09,.77]];
 const n=Math.floor((.5+.5*Math.sin(x*.24+z*.36+Math.sin(x*.63-z*.17)))*palette.length)%palette.length;
 return new T.Color().setRGB(...palette[n]).multiplyScalar(.91+patch*.12);
}

/** Authored growth postures share their topology and buried root ring. */
export const CLAY_SHRUB_POSTURES=Object.freeze(['compact','upright','spreading']);
export function clayShrub(variant=0){
 const g=new ClayGeometry(),stem=new T.Color('#758052'),dark=new T.Color('#63834b'),light=new T.Color('#91a65e');
 const upright=variant===1,spreading=variant===2;
 for(let shoot=0;shoot<3;shoot++){
  const a=shoot*2.399+.3,radial=new T.Vector3(Math.cos(a),0,Math.sin(a));
  const lateral=new T.Vector3(-Math.sin(a),0,Math.cos(a));
  const height=upright?[1.10,.65,.87][shoot]:spreading?[.25,.39,.18][shoot]:.53+(shoot%2)*.11;
  const reach=upright?[.27,.38,.24][shoot]:spreading?[.73,.67,.82][shoot]:.49;
  const points=[new T.Vector3(0,-.58,0),radial.clone().multiplyScalar(.11).setY(-.16),
   radial.clone().multiplyScalar(upright?.19:spreading?.40:.30).setY(upright?.35:spreading?.12:.25),
   radial.clone().multiplyScalar(reach).addScaledVector(lateral,spreading?(shoot-1)*.10:upright?(1-shoot)*.06:0).setY(height)];
  g.stem(points,[.040,.035,.024,.011],stem);
  for(let row=0;row<2;row++)for(const side of [-1,1]){
   const along=(upright?.24+shoot*.12:spreading?.38:.32)+side*.055;
   const root=points[row+1].clone().lerp(points[row+2],along);
   const tip=root.clone().addScaledVector(lateral,side*(.43-row*.055)*(upright?.70:spreading?1.08:1))
    .addScaledVector(radial,upright?.18:spreading?.28:.24).add(new T.Vector3(0,(.10-row*.025)*(upright?1.55:spreading?.45:1),0));
   g.leaf(root,tip,(.19-row*.025)*(upright?.78:spreading?1.07:1),.042-row*.004,dark.clone().lerp(light,(row+shoot*.35)*.31),.05);
  }
  g.leaf(points[3],points[3].clone().addScaledVector(radial,upright?.18:.31)
   .add(new T.Vector3(0,upright?.21:spreading?.08:.15,0)),upright?.12:.15,.035,light,.025);
 }
 const geometry=g.finish();geometry.userData.clayPlant={part:'shrub',shoots:3,closed:true,rootHeight:-.54,posture:CLAY_SHRUB_POSTURES[variant]};return geometry;
}

/** Built-in instanced morphing keeps three visibly different silhouettes in
 * one draw. Absolute targets retain their own smooth normals and fixed roots. */
export function clayShrubPostures(){
 const geometry=clayShrub(),targets=[clayShrub(1),clayShrub(2)];
 geometry.morphAttributes.position=targets.map(target=>target.getAttribute('position').clone());
 geometry.morphAttributes.normal=targets.map(target=>target.getAttribute('normal').clone());
 geometry.morphTargetsRelative=false;
 geometry.userData.clayPlant.postures=[...CLAY_SHRUB_POSTURES];
 geometry.computeBoundingBox();geometry.computeBoundingSphere();
 targets.forEach(target=>target.dispose());return geometry;
}

/** Position-derived identity never consumes the established scatter RNG. */
export function clayShrubPostureAt(x,z){
 const a=Math.round(x*1000),b=Math.round(z*1000);
 let key=Math.imul(a^0x6d2b79f5,0x45d9f3b)^Math.imul(b^0x27d4eb2d,0x119de1f3);
 key=Math.imul(key^key>>>16,0x45d9f3b);return ((key^key>>>16)>>>0)%CLAY_SHRUB_POSTURES.length;
}
