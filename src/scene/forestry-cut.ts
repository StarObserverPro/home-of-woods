import * as THREE from 'three';
import {CHARACTER} from '../content/characters.ts';
import {FORESTRY_TIMING} from '../content/forestry.ts';
import {CUT,ramp} from './actions/motion.js';

/** The ring meshes are copies owned by this cut tree. The standing forest,
 * contact cylinder, and shared bark/needle atlases remain immutable. */
export function workingSeam(stump:THREE.Group,upper:THREE.Group,radius:number) {
  const strips:{geometry:THREE.BufferGeometry,indices:number[],side:number}[]=[];
  for(const [parent,side] of [[stump,-1],[upper,1]] as const){
    for(const o of parent.children){
      if(!(o instanceof THREE.Mesh))continue;
      if(!o.userData.cutRing)continue;
      const g:THREE.BufferGeometry=o.geometry;
      const a=g.getAttribute('position'),indices:number[]=[];
      const limit=g.userData.rimCount??a.count;
      for(let i=0;i<limit;i++)if(Math.abs(a.getY(i)-CUT.height)<.12)indices.push(i);
      if(!indices.length)continue;
      strips.push({geometry:g,indices,side});
    }
  }
  let lastFace=-1,lastBack=-1;
  return (notch:number,saw:number)=>{
    if(notch===lastFace&&saw===lastBack)return;
    lastFace=notch;lastBack=saw;
    const front=.97-.77*notch,back=-.98+1.03*saw;
    for(const {geometry,indices,side} of strips){
      const {chipsFirst,chipCount,grainsFirst,grains}=geometry.userData;
      if(chipsFirst!=null){
        const end=saw>0?grainsFirst+3*Math.floor(grains*saw):chipsFirst+12*Math.floor(chipCount*notch);
        geometry.setDrawRange(0,end);
      }
      const a=geometry.getAttribute('position');
      for(const index of indices){
        const x=a.getX(index)/radius;
        const z=a.getZ(index)/radius;
        const scallop=.005*Math.sin(18*z+side*3*x)+.003*Math.cos(36*z);
        const open=notch*(.11+scallop)*ramp(x,front,.99);
        // A narrow horizontal kerf advances from the back toward the band of
        // intact fibres. The V on the face widens only on an actual impact.
        const depth=saw>0?ramp(back-x,0,.14):0;
        const y=CUT.height+side*open+depth*(.035+side*.016);
        a.setY(index,y);
      }
      a.needsUpdate=true;
      if(geometry.getAttribute('normal'))geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
    }
  };
}

/** Split the authored non-indexed sprays into connected pieces along the bole.
 * Each branch/needle pad peels as one rigid patch. Keep triangle neighbours
 * together even when they straddle a work station. Computed once at trimming. */
export function limbSections(positions:Float32Array,scaleY:number,stemHeight:number){
  const n=positions.length/3;
  const links=Int32Array.from({length:n/3},(_,i)=>i);
  function find(i:number):number{
    while(links[i]!==i){links[i]=links[links[i]];i=links[i];}
    return i;
  }
  const corners=new Map<string,number>();
  for(let i=0;i<n;i++){
    const v=i*3,key=positions[v]+','+positions[v+1]+','+positions[v+2];
    const triangle=Math.floor(i/3),previous=corners.get(key);
    if(previous!==undefined)links[find(triangle)]=find(previous);
    else corners.set(key,triangle);
  }
  const patches=new Map<number,{sum:THREE.Vector3,count:number}>();
  for(let i=0;i<n;i++){
    const root=find(Math.floor(i/3));
    let patch=patches.get(root);
    if(!patch){patch={sum:new THREE.Vector3(),count:0};patches.set(root,patch);}
    patch.sum.x+=positions[i*3];patch.sum.y+=positions[i*3+1];patch.sum.z+=positions[i*3+2];
    patch.count++;
  }
  const stations=new Uint8Array(n),centres=new Float32Array(positions.length);
  for(const {sum,count} of patches.values())sum.divideScalar(count);
  for(let i=0;i<n;i++){
    const patch=patches.get(find(Math.floor(i/3)))!;
    patch.sum.toArray(centres,i*3);
    const t=patch.sum.y*scaleY/stemHeight;
    stations[i]=t<.58?0:t<.81?1:2;
  }
  return {stations,centres};
}

/** Sample independently of frame count so restoring a save in the middle of
 * a stroke reconstructs the same wood removal and impact scatter. */
export function sawDepth(progress:number){
  return ramp(progress,.08,.9);
}
export function axeProgress(at:number,key:'notch'|'limb',reduced:boolean){
  const {seconds,count,start}=FORESTRY_TIMING[key],period=seconds/count;
  const t=(at-start)/period-CHARACTER.strikePhase;
  if(t<0)return {age:Infinity,cuts:0};
  const completed=Math.min(count-1,Math.floor(t+1e-8)),age=Math.max(0,(t-completed)*period);
  const release=reduced?1:ramp(age,0,key==='limb'?.38:.095);
  return {age,cuts:(completed+release)/count};
}

export function cutState(elapsed:number,reduced:boolean){
  const face=axeProgress(elapsed,'notch',reduced);
  return {
    notch:face.cuts,strikeAge:face.age,
    saw:sawDepth((elapsed-FORESTRY_TIMING.saw.start)/FORESTRY_TIMING.saw.seconds),
    limbs:axeProgress(elapsed,'limb',reduced).cuts,
  };
}
