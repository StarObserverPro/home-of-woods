import {HOME,PATH} from '../content/world.ts';
import type {Point} from '../content/world.ts';
import valley from '../content/valley-r3.json' with {type:'json'};
import {cutGorgeHeight} from './gorge-profile.ts';
import {riverX} from './river.ts';

const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
const smooth=(a:number,b:number,v:number)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);};
export function segmentDistance(p:Point,a:Point,b:Point){
  const dx=b.x-a.x,dz=b.z-a.z,t=clamp(((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz),0,1);
  return Math.hypot(p.x-a.x-dx*t,p.z-a.z-dz*t);
}
export function pathDistance(x:number,z:number){return Math.min(...PATH.slice(1).map((p,i)=>segmentDistance({x,z},PATH[i],p)));}
/** The atlas and its original authored grades remain stable layout inputs. */
export function plateauHeight(x:number,z:number){
  const columns=(valley.max-valley.min)/valley.step+1;
  const gx=clamp((x-valley.min)/valley.step,0,columns-1.000001),gz=clamp((z-valley.min)/valley.step,0,columns-1.000001);
  const xi=Math.floor(gx),zi=Math.floor(gz),u=gx-xi,v=gz-zi;
  const a=valley.heights[zi*columns+xi],b=valley.heights[zi*columns+xi+1],c=valley.heights[(zi+1)*columns+xi],d=valley.heights[(zi+1)*columns+xi+1];
  const h=u+v<=1?a+(b-a)*u+(c-a)*v:d+(c-d)*(1-u)+(b-d)*(1-v);
  const camp=1-smooth(12,22,Math.hypot((x-HOME.x)*.92,(z-HOME.z)*.67));
  return h*(1-camp)+21.5*camp;
}
export function authoredBaseHeight(x:number,z:number){
  const river=1-smooth(3.2,20,Math.abs(x-riverX(z))),legacy=plateauHeight(x,z)*(1-river)+.7*river;
  const weight=Math.min(smooth(7,10,pathDistance(x,z)),smooth(22,27,Math.hypot(x-HOME.x,z-HOME.z)));
  return legacy*(1-weight)+cutGorgeHeight(x,z,plateauHeight)*weight;
}
