import * as THREE from 'three';
import type {CharacterSurfaceKind} from '../content/character-surfaces.ts';

// Metres in the published J01 bind pose (+X forward). Each seam, pocket and
// its backing share a displacement, including duplicates split by UV islands.
const ramp=THREE.MathUtils.smoothstep;
function ridge(d:number, width:number){
  const t=d/width;
  return Math.exp(-t*t)-.55*Math.exp(-((t+1.45)**2));
}
function fullness(x:number,y:number,z:number,legs:boolean) {
  const side=Math.abs(z),front=Math.tanh(x*42);
  if(legs){
    const lateral=side-.079;
    const knee=y-.304+.23*lateral+.008*Math.sin(z*32);
    const ankle=y-.194-.34*lateral;
    const back=1-ramp(x,-.03,.03);
    return front*(.0031*ridge(knee,.012)*(.4+.6*back)+.0019*ridge(knee+.032,.009)
      +.0027*ridge(ankle,.010)+.0019*ridge(ankle-.024,.009)
      +.0023*ridge(y-.435+.32*lateral,.014)*ramp(x,-.02,.04));
  }
  const sleeve=ramp(side,.115,.164);
  const waist=y-.57-.34*side+.007*Math.sin(z*38);
  const elbow=y-.638+.46*(side-.185)+.15*x;
  // Keep the centre placket, collar, pocket mouths and shoulder straps seated.
  const body=(.0035*ridge(waist,.012)+.0025*ridge(waist-.034,.014)
    +.0017*ridge(y-.557+.13*z,.009))*ramp(side,.011,.041);
  const arm=.0029*ridge(elbow,.012)+.0022*ridge(elbow+.032,.009)
    +.0024*ridge(y-.568+.25*x-.18*(side-.23),.009);
  return (1-sleeve)*front*body+sleeve*Math.tanh((x-.023)*51)*arm;
}

const grain:Partial<Record<CharacterSurfaceKind,readonly [number,number,number]>>={
  cloth:[.12,1.12,1.28], canvas:[0,.87,.98], twill:[-.29,1.04,.91],
  wool:[.45,.76,.70], wax:[-.12,1.27,1.15],
};
export function finishGarmentPanel(g:THREE.BufferGeometry,kind:CharacterSurfaceKind,slot:string,style:string,name:string){
  const frame=grain[kind],uv=g.getAttribute('uv1');
  if(!frame||!uv)return;
  const edge=/滚边|镶边|线|腰头|带|门襟|edge|衬衣/.test(name);
  const angle=frame[0]+(edge?Math.PI/2:slot==='legs'?.16:slot==='neck'?-.64:0);
  const c=Math.cos(angle),s=Math.sin(angle);
  const repeat=slot==='back'?1.17:slot==='hands'?2.1:style==='town'?1.85:1.55;
  for(let i=0;i<uv.count;i++){
    const u=uv.getX(i),v=uv.getY(i);
    uv.setXY(i,(c*u-s*v)*frame[1]*repeat,(s*u+c*v)*frame[2]*repeat);
  }
  g.userData.fabricGrain={angle,repeat};
  if(slot!=='top'&&slot!=='legs')return;
  // Bend normals by the inverse transpose of the displacement gradient.
  // No re-welding or facet seams, and the source skin weights remain untouched.
  const p=g.getAttribute('position'),normal=g.getAttribute('normal');
  const amplitude=style==='town'?.84:style==='trail'?1.1:1.24,step=.0005;
  const legs=slot==='legs';
  const fold=(x:number,y:number,z:number)=>fullness(x,y,z,legs)*amplitude;
  const v=new THREE.Vector3();
  const shade=new Float32Array(p.count*3);
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),d=fold(x,y,z);
    p.setX(i,x+d);
    const axis=legs||Math.abs(z)<.14?0:.023;
    const pinch=THREE.MathUtils.clamp(Math.tanh((x-axis)*65)*d*50,-.18,.14);
    const cuff=legs?.162:.561;
    const hem=(legs||Math.abs(z)>.154)?Math.exp(-(((y-cuff)/.008)**2)):0;
    const occlusion=1+pinch-.11*hem;
    shade.fill(occlusion,i*3,i*3+3);
    if(!normal)continue;
    v.fromBufferAttribute(normal,i);
    v.x/=1+(fold(x+step,y,z)-d)/step;
    v.y-=v.x*(fold(x,y+step,z)-d)/step;
    v.z-=v.x*(fold(x,y,z+step)-d)/step;
    v.normalize();normal.setXYZ(i,v.x,v.y,v.z);
  }
  if(!g.hasAttribute('color'))g.setAttribute('color',new THREE.BufferAttribute(shade,3));
  g.userData.garmentFold=slot;
  g.computeBoundingBox();g.computeBoundingSphere();
}
