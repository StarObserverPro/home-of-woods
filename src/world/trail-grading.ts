import {GIANT,PATH,WORLD} from '../content/world.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {riverX} from './river.ts';

type HeightSource=(x:number,z:number)=>number;
const smooth=(a:number,b:number,value:number)=>{
  const t=Math.max(0,Math.min(1,(value-a)/(b-a)));return t*t*(3-2*t);
};

/** Bench the existing lower trail into the hillside without opening the stream to walking. */
export function createLowerTrailGrader(source:HeightSource){
  const segments=PATH.slice(1).map((b,i)=>{
    const a=PATH[i],dx=b.x-a.x,dz=b.z-a.z,lengthSquared=dx*dx+dz*dz;
    return {a,dx,dz,lengthSquared,ha:Math.max(WORLD.waterY+.85,source(a.x,a.z)),hb:Math.max(WORLD.waterY+.85,source(b.x,b.z))};
  });
  return (x:number,z:number,original:number)=>{
    if(z<=32)return original;
    let distance=Infinity,bed=original;
    for(const s of segments){
      const t=Math.max(0,Math.min(1,((x-s.a.x)*s.dx+(z-s.a.z)*s.dz)/s.lengthSquared));
      const d=Math.hypot(x-s.a.x-s.dx*t,z-s.a.z-s.dz*t);
      if(d<distance){distance=d;bed=s.ha+(s.hb-s.ha)*t;}
    }
    // A slight crowned surface drains towards a finite shoulder, rather than
    // preserving the original hillside's unwalkable transverse grade.
    bed-=Math.min(distance,3.7)*.025;
    const altar=CAMP_PROPS.altar;
    const rootBuffer=6.4+1.15*(1-smooth(-3,-1.8,x));
    const weight=(1-smooth(3.3,5.5,distance))*smooth(32,38,z)*smooth(4.6,6.2,riverX(z)-x)*smooth(rootBuffer,rootBuffer+.8,Math.hypot(x-GIANT.x,z-GIANT.z))*
      smooth(altar.radius+2.2,altar.radius+3.2,Math.hypot(x-altar.x,z-altar.z));
    return original+(bed-original)*weight;
  };
}
