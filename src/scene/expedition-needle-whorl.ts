import * as THREE from 'three';
import {V, vegetationNoise as noise} from './expedition-vegetation-geometry.ts';

/** Dress an existing spruce or fir layer in its already mapped local frame.
 * Keep the broadest rim tips, one low tip and the exact terminal bud.
 * The camera reveal and the woodland's shadow field use these same bounds. */
export function needleWhorl(source:THREE.BufferGeometry,slot:number,layers:number,seed:number,fir:boolean,far:boolean){
  const p=source.getAttribute('position');
  source.computeBoundingBox();
  const box=source.boundingBox!,bottom=box.min.y,span=box.max.y-bottom;
  const bud=V(),base=V(),rim:THREE.Vector3[]=[];
  for(let i=0;i<p.count;i++){
    const v=V().fromBufferAttribute(p,i);
    if(v.y===box.max.y)bud.copy(v);
    else if(!rim.some(r=>r.distanceToSquared(v)<1e-10))rim.push(v);
  }
  // The cap centre lies on the leaning stem. Sort the other vertices around
  // it, independent of the duplicated UV seam and cap vertices.
  base.copy(rim.reduce((a,b)=>a.distanceToSquared(bud)<b.distanceToSquared(bud)?a:b));
  rim.splice(rim.findIndex(v=>v.equals(base)),1);
  const axis=(t:number)=>base.clone().lerp(bud,t);
  const angle=(v:THREE.Vector3)=>Math.atan2(v.z-base.z,v.x-base.x);
  rim.sort((a,b)=>angle(a)-angle(b));
  const radius=base.distanceTo(rim[0]),leader=slot===layers-1;
  const widest=rim.reduce((a,b)=>Math.hypot(a.x,a.z)>=Math.hypot(b.x,b.z)?a:b);
  const count=slot===0?rim.length:5;
  const arc=Math.PI*2/count,phase=noise(seed+144)*Math.PI*2;
  const start=slot===0?angle(rim[0]):phase+slot*1.74+(noise(seed+slot*12)-.5)*.35;
  const tips:THREE.Vector3[]=[],clefts:THREE.Vector3[]=[],ridges:THREE.Vector3[]=[];
  for(let i=0;i<count;i++){
    const n=seed+slot*97+i*13;
    const a=start+arc*i;
    const drop=Math.max(.01,.142+.114*Math.cos(2*a+phase)+.106*(noise(n)-.5));
    const reach=Math.min(1.07,(.715+.34*noise(n+1))*(1+.14*Math.sin(slot/(layers-1)*Math.PI)));
    const point=(offset:number,r:number,t:number)=>axis(t).add(V(Math.cos(a+offset)*radius*r,0,Math.sin(a+offset)*radius*r));
    const tip=slot===0?rim[i].clone().setY(bottom+(i===0?0:drop*span)):point((noise(n+2)-.5)*arc*.29,reach,drop);
    if(slot===0&&rim[i]!==widest&&tip.x!==box.min.x&&tip.x!==box.max.x&&tip.z!==box.min.z&&tip.z!==box.max.z){
      tip.multiply(V(.73+.24*noise(n+1),1,.73+.24*noise(n+2)));
    }
    tips.push(tip);
    clefts.push(point(arc*(.41+.18*noise(n+3)),.475+.23*noise(n+4),.205+.18*noise(n+5)));
    // Fold the fan along its supporting branch. Fir shoulders climb more
    // steeply. A tapered leader grows up through the final rosette.
    ridges.push(point(.084,reach*((leader?.39:.59)+.20*noise(n+7)),.38+.23*noise(n+6)+(fir?.05:0)));
  }
  const belly=axis(.19),positions:number[]=[];
  const face=(a:THREE.Vector3,b:THREE.Vector3,c:THREE.Vector3)=>positions.push(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z);
  for(let i=0;i<count;i++){
    const tip=tips[i],next=clefts[i],prev=clefts[(i+count-1)%count];
    const ridge=far&&!leader?bud:ridges[i];
    if(ridge!==bud){face(bud,next,ridge);face(bud,ridge,prev);}
    face(ridge,next,tip);face(ridge,tip,prev);
    face(belly,tip,next);face(belly,prev,tip);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  return {geometry,stem:axis(.38),branch:axis(.38).lerp(tips[0],.70),leaderY:bottom+span*.66};
}
