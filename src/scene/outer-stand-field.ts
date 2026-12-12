import {chooseRainierTreeKind, RAINIER_CAMP, rainierDensityAt, rainierTreeScale} from '../content/rainier-ecology.ts';
import type {RainierTreeKind} from '../content/rainier-ecology.ts';
import {riverX, riverY, routeDistance} from '../world/horizon.js';
import {regionAt} from '../world/regions.ts';
import {sampleGorgeLandform} from '../world/gorge-landform.ts';
import {standGrowth} from './stand-succession.ts';

export const STAND_RADIUS = 38;
const HALF_EXTENT = 1580;
const seed = RAINIER_CAMP.seed;
const fringeSalt=1500;
export type StandPoint = ReturnType<ReturnType<typeof createStandField>['point']>;
export type StandSpecies = RainierTreeKind;
type HeightSampler = (x:number,z:number)=>number;

export function standRandom(i:number,j:number,salt=0){
  // XOR between signed axes mirrored about a third of the valley's tree
  // choices. Add in integer space before mixing the seed and channel.
  let h=(Math.imul(i,73856093)+Math.imul(j,19349663))^(seed+salt);
  h=Math.imul(h^(h>>>16),0x7feb352d);
  h=Math.imul(h^(h>>>15),0x846ca68b);
  return ((h^(h>>>16))>>>0)/4294967296;
}

// Shape and spacing keep their individual seed even when the baked age
// varies across an entire stand. This also reproduces the branch phase
// from a packed site without an extra attribute in the bake.
export function standIndividual(i:number,j:number,fringe:boolean){
  return standRandom(i,j,2137+(fringe?fringeSalt:0));
}

const clamp=(x:number)=>Math.min(1,Math.max(0,x));
const smooth=(lo:number,hi:number,x:number)=>{const t=clamp((x-lo)/(hi-lo));return t*t*(3-2*t);};
// Windthrow openings have their own boundaries. A low stand-density sample
// on a forested slope still carries shorter crowns, with fewer emergents.
function gladeEdge(x:number,z:number){
  const cell=104,i=Math.floor(x/cell),j=Math.floor(z/cell);
  let edge=1;
  for(let a=i-1;a<=i+1;a++)for(let b=j-1;b<=j+1;b++){
    if(standRandom(a,b,2009)>.68)continue;
    const dx=x-(a+.20+.60*standRandom(a,b,2011))*cell;
    const dz=z-(b+.20+.60*standRandom(a,b,2027))*cell;
    const yaw=standRandom(a,b,2039)*Math.PI,c=Math.cos(yaw),s=Math.sin(yaw);
    const radius=9+15*standRandom(a,b,2053);
    const d=Math.hypot((dx*c+dz*s)/(radius*1.45),(dz*c-dx*s)/radius);
    edge=Math.min(edge,smooth(.56,1.28,d));
  }
  return edge;
}
// Ease the cell spacing over several hundred units. A rounded distance near
// camp avoids aligning the change in density to the square terrain seam.
// The outer boundary still lands on the four sides of the existing apron.
function latticeScale(u:number,v:number){
  const edge=Math.max(Math.abs(u),Math.abs(v));
  if(edge<.001)return 11.7;
  const rounded=Math.pow(u**4+v**4,.25);
  const radius=edge+(rounded-edge)*(1-smooth(16,STAND_RADIUS,edge));
  const spread=Math.max(0,(radius-7)/(STAND_RADIUS-7));
  return 11.7+(HALF_EXTENT-11.7*STAND_RADIUS)*spread**2.8/radius;
}

export function createStandField(sample:HeightSampler,existing:readonly {x:number;z:number;role?:string}[]){
  const occupied=new Map<string,{x:number;z:number;role?:string}[]>();
  for(const t of existing){
    const key=Math.floor(t.x/12)+':'+Math.floor(t.z/12);
    if(!occupied.has(key))occupied.set(key,[]);
    occupied.get(key)!.push(t);
  }
  function clearsRoster(x:number,z:number,margin=0){
    const i=Math.floor(x/12),j=Math.floor(z/12),span=Math.ceil((9+margin)/12);
    for(let a=i-span;a<=i+span;a++)for(let b=j-span;b<=j+span;b++)
      if(occupied.get(a+':'+b)?.some(t=>(t.x-x)**2+(t.z-z)**2<((t.role==='scenery'?4.1:9)+margin)**2))return false;
    return true;
  }
  function point(i:number,j:number,subdivision=1){
    const salt=subdivision===1?0:fringeSalt;
    // A small cross-axis bend breaks long lines without moving a tile border
    // or drawing another random stream when the camera changes.
    const u=(i+(standRandom(i,j,31+salt)-.5)*.92)/subdivision+.26*Math.sin(.61*j/subdivision);
    const v=(j+(standRandom(i,j,43+salt)-.5)*.92)/subdivision+.25*Math.sin(.53*u);
    const scale=latticeScale(u,v);
    return site(i,j,u*scale,v*scale,salt);
  }
  function site(i:number,j:number,x:number,z:number,salt:number){
    x=Math.max(-HALF_EXTENT,Math.min(HALF_EXTENT,x));
    z=Math.max(-HALF_EXTENT,Math.min(HALF_EXTENT,z));
    const y=sample(x,z),extent=Math.max(Math.abs(x),Math.abs(z));
    const dx=(sample(x+2,z)-sample(x-2,z))*.25,dz=(sample(x,z+2)-sample(x,z-2))*.25;
    const signedBank=x-riverX(z),bank=Math.abs(signedBank);
    const route=extent<=270?routeDistance(x,z):Infinity;
    const land=extent<=150?sampleGorgeLandform(x,z):undefined,rock=land?.exposedRock??0,slope=Math.hypot(dx,dz);
    const wet=1-smooth(22,110,bank);
    const density=rainierDensityAt({x,z,height:y,bankDistance:bank,slope});
    const habitat=density*(1-rock)*(.97+.08*clamp((dz-dx)*.8+.5))+.025*wet;
    // Protect actual managed regions, stored roots and the camp. Outside
    // these the same groves can cross the rectangular terrain seam.
    const campClearing=Math.hypot((x+36)/46,(z-2)/49)<1;
    const opening=gladeEdge(x,z);
    const hardOpen=campClearing||slope>1.15||rock>.60||!Number.isFinite(y)||(bank<70&&y<riverY(z)+2.6)||bank<18||route<5.8||
      (extent<=150&&(!!regionAt(x,z)||!clearsRoster(x,z)));
    // Keep species choice, horizontal spread and exclusions independent of
    // vertical succession. A changing height must never relocate a crown.
    const spread=clamp(.29+.39*habitat+.14*wet+.18*Math.sin(.051*x+.029*z)+.13*Math.sin(.018*z-.025*x));
    const speciesSample=standRandom(i,j,83+salt);
    const kind=spread>.71&&bank<125&&speciesSample>.74?(wet>.38?'poplar':'oak'):
      chooseRainierTreeKind(y,bank,speciesSample);
    const scale=rainierTreeScale(kind,x,z,y);
    const individual=standIndividual(i,j,salt===fringeSalt);
    const growth=standGrowth({x,z,y,dx,dz,bankWetness:wet,soilPocket:land?.soilPocket??1,
      drainage:land?.drainage??0,opening,habitat,individual,kind},sample,standRandom);
    const treeHeight=(kind==='oak'?7.8:kind==='poplar'?10.2:9.2)*scale.height*growth.stature;
    const treeWidth=(kind==='oak'?3.6:kind==='poplar'?2.3:2.92)*scale.width*(.80+.32*spread+.28*individual);
    const canopyMask=hardOpen?-1:Math.min(opening-.22,(habitat-.10)*3.8,(bank-19)/20,(route-8)/12);
    const closure=smooth(0,.70,canopyMask),groveEligible=canopyMask>.035&&opening>=.38;
    const distance=Math.hypot(x,z),tone=standRandom(i,j,113+salt);
    const thinning=smooth(175,570,distance),fringeEnd=smooth(340,630,distance);
    const dominant=.32+.80*habitat,scattered=.08+.16*habitat+.13*(1-closure);
    const showTree=!hardOpen&&opening>.08&&habitat>.09&&standRandom(i,j,91+salt)<
      dominant+(scattered-dominant)*thinning;
    const fringeChance=(.42+.54*smooth(.105,.54,habitat))*opening*(1-fringeEnd);
    const fringeTree=!hardOpen&&standRandom(i,j,1231+salt)<fringeChance;
    const range=Math.pow(x**4+z**4,.25);
    const groveRadius=(7.0+Math.max(0,range-100)*.031)*(1+.41*habitat)*(.88+.20*tone);
    return {i,j,x,z,y,dx,dz,extent,signedBank,habitat,canopyMask,closure,groveEligible,groveRadius,
      showTree,fringeTree,kind,treeHeight,treeWidth,angle:standRandom(i,j,109+salt)*Math.PI*2,tone,wet:growth.wet,groveTone:growth.groveTone,opening,age:growth.age,sky:1};
  }
  // An emergent on a group's shoulder must be rooted on its own terrain.
  // A displaced root can fail the same bank/road/roster checks as any other.
  function emergent(p:ReturnType<typeof point>){
    if(!p.groveEligible)return p;
    const angle=p.angle+1.27,offset=p.groveRadius*(.59+.28*p.tone);
    const next=site(p.i,p.j,p.x+Math.cos(angle)*offset,p.z+Math.sin(angle)*offset,0);
    return {...next,showTree:p.showTree&&next.canopyMask>0};
  }
  function groveClears(x:number,z:number,radius:number){
    const extent=Math.max(Math.abs(x),Math.abs(z));
    if(extent+radius>1598)return false;
    if(Math.abs(x-riverX(z))<18+2.1*radius)return false;
    if(extent<280&&routeDistance(x,z)<6+radius)return false;
    if(extent>151+radius)return true;
    if(!clearsRoster(x,z,radius))return false;
    for(let k=0;k<8;k++){
      const a=k*Math.PI/4,px=x+Math.cos(a)*radius,pz=z+Math.sin(a)*radius;
      if(regionAt(px,pz)||(Math.max(Math.abs(px),Math.abs(pz))<=150&&sampleGorgeLandform(px,pz).exposedRock>.60))return false;
    }
    return true;
  }
  return {point,emergent,groveClears};
}
