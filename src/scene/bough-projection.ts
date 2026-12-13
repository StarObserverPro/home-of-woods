import * as THREE from 'three';
import {FOREGROUND_BOUGHS as B} from '../content/foreground-boughs.ts';
import type {Tree} from '../world/layout.ts';
import {treeSolidShadowVertexCount} from './tree-shadow-range.ts';

export type BoughSource={tree:Tree;matrix:THREE.Matrix4;geometry:THREE.BufferGeometry};
export type BoughFrame={
  camera:THREE.PerspectiveCamera;subject:THREE.Vector3;sun:THREE.Vector3;
  night:number;cloud:number;wind:number;time:number;dt:number;compact:boolean;reducedMotion:boolean;
};
const {clamp,smoothstep}=THREE.MathUtils;
type Anchor={root:THREE.Vector3;slot:number};
const templates=new WeakMap<THREE.BufferGeometry,Anchor[]>();

/** A template pays for one scan, not a raycast per instance. Only the
 * coloured foliage suffix may supply a root. Even sparse sectors must use
 * a real vertex; empty ones never acquire synthetic branches. */
export function boughAnchors(g:THREE.BufferGeometry){
  const cached=templates.get(g);if(cached)return cached;
  const start=treeSolidShadowVertexCount(g),p=g.getAttribute('position');
  const result:Anchor[]=[];templates.set(g,result);
  if(start===undefined||!p||start===p.count)return result;
  let low=Infinity,high=-Infinity;
  for(let i=start;i<p.count;i++){
    const y=p.getY(i);low=Math.min(low,y);high=Math.max(high,y);
  }
  const best=new Map<number,{index:number;score:number}>();
  const step=Math.max(.85,(high-low)/B.tiers);
  for(let i=start;i<p.count;i++){
    const x=p.getX(i),z=p.getZ(i),height=p.getY(i)-low,r=Math.hypot(x,z);
    if(r<.25)continue;
    const level=Math.min(B.tiers-1,Math.floor(height/step));
    const sector=Math.round((Math.atan2(z,x)/Math.PI*.5+1)*B.sectors)%B.sectors;
    const slot=level*B.sectors+sector,score=r-.36*(height-level*step);
    if(score>(best.get(slot)?.score??-Infinity))best.set(slot,{index:i,score});
  }
  for(const [slot,{index}] of best){
    const root=new THREE.Vector3().fromBufferAttribute(p,index);
    if(!result.some(a=>a.root.distanceToSquared(root)<.16))result.push({slot,root});
  }
  return result;
}

export type BoughCard={
  key:string;depth:number;z:number;x:number;y:number;dx:number;dy:number;
  opacity:number;light:number;blur:number;column:number;tone:number;score:number;
};

/** All coordinates use the final lens, including off-centre framing. Width
 * vectors are in units of NDC height. The sprite rotates about its root. */
export function createBoughProjection(){
  const world=new THREE.Vector3(),view=new THREE.Vector3(),axis=new THREE.Vector3(),body=new THREE.Vector3();
  const lastVP=new THREE.Matrix4(),previous=new THREE.Vector3(),lastEye=new THREE.Vector3();
  const cards:BoughCard[]=[],candidates:BoughCard[]=[];
  const held=new Set<string>();
  let history=false,speed=0,checks=0,sources=0;
  function reset(){
    cards.length=0;candidates.length=0;held.clear();history=false;speed=0;checks=sources=0;
  }
  function project(input:readonly BoughSource[],frame:BoughFrame){
    const {camera,subject,sun,compact,reducedMotion,night,cloud,time,wind,dt}=frame;
    const projection=camera.projectionMatrix,m=projection.elements,aspect=m[5]/m[0];
    const eye=camera.position,zoom=1-smoothstep(eye.distanceTo(subject),B.zoomOut,B.stop);
    body.copy(subject).applyMatrix4(camera.matrixWorldInverse);
    const focus=-body.z;
    if(!zoom||focus<1){reset();return cards;}
    body.applyMatrix4(projection);
    if(eye.distanceToSquared(lastEye)>9)reset();
    cards.length=0;candidates.length=0;checks=0;sources=input.length;
    let sweep=0;
    for(const {tree,matrix,geometry} of input){
      const scale=matrix.getMaxScaleOnAxis();
      if(scale<.1)continue;
      for(const {slot,root} of boughAnchors(geometry)){
        checks++;
        world.copy(root).applyMatrix4(matrix);
        const dist2=world.distanceToSquared(eye);
        if(dist2>=B.limit**2||dist2<=B.clear**2)continue;
        view.copy(world).applyMatrix4(camera.matrixWorldInverse);
        const depth=-view.z;
        if(depth<=Math.max(camera.near,B.clear)||depth>=focus-.2)continue;
        const dist=Math.sqrt(dist2);
        view.applyMatrix4(projection);
        const hash=THREE.MathUtils.euclideanModulo(tree.variant*109.3+slot*.61803399,1);
        const form=hash<.19?0:hash<.63?1:2;
        const span=B.widths[form]*clamp(Math.sqrt(scale),.66,1.32)*(.87+.26*((hash*17)%1));
        const width=Math.min(m[5]*span/depth,2*B.maxHeightFraction,aspect*1.48);
        if(Math.abs(view.x)>1+width/aspect||Math.abs(view.y)>1+width)continue;
        // Differentiate the projected outward direction at the root. Lose
        // end-on twigs smoothly instead of flipping their image through 180°.
        axis.set(root.x,-Math.hypot(root.x,root.z)*(.16+hash*.43),root.z)
          .transformDirection(matrix).transformDirection(camera.matrixWorldInverse);
        const ax=axis.x+(view.x+m[8])*axis.z/m[0],ay=axis.y+(view.y+m[9])*axis.z/m[5];
        const length=Math.hypot(ax,ay);
        if(length<.13)continue;
        const sway=reducedMotion?0:(.018+.065*wind)*Math.sin(time*(1.3+hash)+slot+hash*16);
        const angle=Math.atan2(ay,ax)+sway+((hash*7)%1-.5)*.38;
        const dx=Math.cos(angle)*width,dy=Math.sin(angle)*width;
        const x=view.x+(.5-B.rootU)*dx/aspect,y=view.y+(.5-B.rootU)*dy;
        const edge=Math.min((1-Math.abs(x))*aspect,1-Math.abs(y))/width;
        const opacity=zoom*smoothstep(Math.min(dist,depth),B.clear,B.full)*(1-smoothstep(dist,B.soften,B.limit))*
          smoothstep(length,.13,.43)*smoothstep(edge,-.44,.02)*smoothstep(focus-depth,.2,1.2);
        if(opacity<.012)continue;
        if(history&&dt>0&&!reducedMotion){
          previous.copy(world).applyMatrix4(lastVP);
          if(previous.z>=-1&&previous.z<=1)sweep=Math.max(sweep,Math.hypot((view.x-previous.x)*aspect,view.y-previous.y)/dt);
        }
        // Sun points *to* the source. Looking towards it is backlight.
        const incidence=axis.subVectors(world,eye).dot(sun)/dist;
        const light=(1+clamp(incidence*1.3,-1,1))*(1-cloud*.65)*(1-night);
        const key=tree.id+'/'+slot;
        const score=opacity*(held.has(key)?1.28:1)*(.75+.25*smoothstep(Math.hypot((x-body.x)*aspect,y-body.y),.15,.6));
        candidates.push({key,depth,z:view.z,x,y,dx,dy,opacity,light,blur:2*(1-smoothstep(dist,1.25,5.45)),
          column:(tree.kind==='pine'?0:6)+form*2+(hash*23%1<.5?0:1),tone:hash,score});
      }
    }
    history=true;lastVP.multiplyMatrices(projection,camera.matrixWorldInverse);lastEye.copy(eye);
    speed=reducedMotion?0:Math.max(smoothstep(sweep,.2,2.2),speed*Math.exp(-Math.max(0,dt)*9));
    candidates.sort((a,b)=>b.score-a.score||(a.key<b.key?-1:a.key>b.key?1:0));
    held.clear();
    for(const c of candidates){
      if(cards.some(p=>Math.hypot((p.x-c.x)*aspect,p.y-c.y)<.35*(Math.hypot(p.dx,p.dy)+Math.hypot(c.dx,c.dy))))continue;
      cards.push(c);held.add(c.key);
      if(cards.length===(compact?B.compact:B.desktop))break;
    }
    return cards.sort((a,b)=>b.depth-a.depth);
  }
  return {project,reset,body,activity:()=>speed,stats:()=>({sources,checks,speed,cards:cards.map(c=>({...c}))})};
}
