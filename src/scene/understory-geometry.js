import * as T from 'three';
// Seven folded blades share one rooted crown. The ridge gives a low camera
// two lit faces without thin crossed cards or a separate stem draw.
export function grassTuft(){
 const positions=[],colors=[],root=new T.Color('#50603a'),tip=new T.Color('#a4b66c'),color=new T.Color();
 for(let blade=0;blade<7;blade++){
  const angle=blade*2.399, h=.23+(blade%4)*.045, bend=.09+(blade%3)*.035,halfWidth=.030+(blade%3)*.005;
  const point=(t,side)=>{
   const width=halfWidth*Math.pow(1-t,.85),ridge=(1-Math.abs(side))*width*.55*Math.sin(t*Math.PI);
   return {position:[Math.cos(angle)*bend*t*t-Math.sin(angle)*width*side,h*(t-.10*t*t)+ridge,Math.sin(angle)*bend*t*t+Math.cos(angle)*width*side],t};
  };
  const triangle=(...points)=>{for(const p of points){positions.push(...p.position);color.copy(root).lerp(tip,T.MathUtils.smoothstep(p.t,.04,.95)).multiplyScalar(.94+(blade%3)*.035);colors.push(color.r,color.g,color.b);}};
  for(let j=0;j<3;j++)for(const side of [-1,1]){
   const a=point(j/3,side),b=point(j/3,0),c=point((j+1)/3,side),d=point((j+1)/3,0);
   if(side<0){triangle(a,b,c);if(j<2)triangle(b,d,c);}
   else {triangle(b,a,d);if(j<2)triangle(a,c,d);}
  }
 }
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.computeVertexNormals();return g;
}
// Coherent patches couple tuft size and broken road-edge coverage; no per-frame
// noise or new random stream changes the persistent trees or their lifecycles.
export function groundCoverPatch(x,z){return Math.max(0,Math.min(1,.51+.30*Math.sin(x*.31+Math.sin(z*.17))+.19*Math.cos(z*.38-x*.12)));}
export const SHADE_THRESHOLD=.42;
// Elliptical canopy projection with a soft outer boundary; overlapping crowns accumulate.
export function canopyMask(x,z,crowns){let light=1;for(const c of crowns){const d=Math.hypot((x-c.x)/c.rx,(z-c.z)/c.rz);const t=Math.max(0,Math.min(1,(1-d)/.50));const coverage=t*t*(3-2*t)*.88;light*=1-coverage;}return 1-light;}
export function colonyField(x,z,shade){const edge=Math.max(0,Math.min(1,(shade-SHADE_THRESHOLD)/.40));const variation=.78+.15*Math.sin(x*2.2+z*.9)+.07*Math.cos(z*3-x);return edge*variation;}
