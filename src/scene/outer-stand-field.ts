import {chooseRainierTreeKind, RAINIER_CAMP, rainierDensityAt, rainierTreeScale} from '../content/rainier-ecology.ts';
import type {RainierTreeKind} from '../content/rainier-ecology.ts';
import {riverX, riverY, routeDistance} from '../world/horizon.js';
import {regionAt} from '../world/regions.ts';
import {sampleGorgeLandform} from '../world/gorge-landform.ts';

export const STAND_RADIUS = 38;
const HALF_EXTENT = 1580;
const seed = RAINIER_CAMP.seed;
export type StandPoint = ReturnType<ReturnType<typeof createStandField>['point']>;
export type StandSpecies = RainierTreeKind;
type HeightSampler = (x:number,z:number)=>number;

export function standRandom(i:number,j:number,salt=0){
  let h=Math.imul(i,73856093)^Math.imul(j,19349663)^(seed+salt);
  h=Math.imul(h^(h>>>16),0x7feb352d);
  h=Math.imul(h^(h>>>15),0x846ca68b);
  return ((h^(h>>>16))>>>0)/4294967296;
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
// A single progressively wider lattice reaches all four terrain edges without
// T junctions. Jitter is keyed by the shared lattice vertex, never by its owner.
function latticeScale(radius:number){
  if(radius<.001)return 12;
  const d=Math.max(0,radius-12);
  return (12*radius+(HALF_EXTENT-12*STAND_RADIUS)*(d/(STAND_RADIUS-12))**2)/radius;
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
    const salt=subdivision===1?0:1500;
    const u=(i+(standRandom(i,j,31+salt)-.5)*.80)/subdivision,v=(j+(standRandom(i,j,43+salt)-.5)*.80)/subdivision;
    const factor=latticeScale(Math.max(Math.abs(u),Math.abs(v)));
    const x=Math.max(-HALF_EXTENT,Math.min(HALF_EXTENT,u*factor));
    const z=Math.max(-HALF_EXTENT,Math.min(HALF_EXTENT,v*factor));
    const y=sample(x,z),extent=Math.max(Math.abs(x),Math.abs(z));
    const dx=(sample(x+2,z)-sample(x-2,z))*.25,dz=(sample(x,z+2)-sample(x,z-2))*.25;
    const signedBank=x-riverX(z),bank=Math.abs(signedBank);
    const route=extent<=270?routeDistance(x,z):Infinity;
    const rock=extent<=150?sampleGorgeLandform(x,z).exposedRock:0,slope=Math.hypot(dx,dz);
    const wet=1-smooth(22,110,bank);
    const density=rainierDensityAt({x,z,height:y,bankDistance:bank,slope});
    const habitat=density*(1-rock)*(.97+.08*clamp((dz-dx)*.8+.5))+.025*wet;
    // Protect actual managed regions, stored roots and the camp. Outside
    // these the same groves can cross the rectangular terrain seam.
    const campClearing=Math.hypot((x+36)/46,(z-2)/49)<1;
    const opening=gladeEdge(x,z);
    const hardOpen=campClearing||slope>1.15||rock>.60||!Number.isFinite(y)||(bank<70&&y<riverY(z)+2.6)||bank<18||route<5.8||
      (extent<=150&&(!!regionAt(x,z)||!clearsRoster(x,z)));
    const groveTone=.50+.24*Math.sin(.051*x+.029*z)+.19*Math.sin(.018*z-.025*x)+.07*Math.cos(.071*z-.043*x);
    const speciesSample=standRandom(i,j,83);
    const kind=groveTone>.71&&bank<125&&speciesSample>.74?(wet>.38?'poplar':'oak'):
      chooseRainierTreeKind(y,bank,speciesSample);
    const scale=rainierTreeScale(kind,x,z,y);
    const age=standRandom(i,j,2137),maturity=.68+.40*groveTone+.39*age;
    const treeHeight=(kind==='oak'?7.8:kind==='poplar'?10.2:9.2)*scale.height*maturity;
    const treeWidth=(kind==='oak'?3.6:kind==='poplar'?2.3:2.92)*scale.width*(.80+.32*groveTone+.28*age);
    const canopyMask=hardOpen?-1:Math.min(opening-.22,(habitat-.10)*3.8,(bank-19)/20,(route-8)/12);
    const closure=smooth(0,.70,canopyMask);
    const silhouette=standRandom(i,j,91);
    const showTree=!hardOpen&&opening>.08&&habitat>.09&&silhouette<
      (extent<240?.34+.82*habitat:extent<580?.16+.45*habitat+.20*(1-closure):.065+.15*habitat+.09*(1-closure));
    const fringeChance=(.38+.58*smooth(.105,.54,habitat))*opening*(1-smooth(340,620,extent));
    const fringeTree=!hardOpen&&standRandom(i,j,1231)<fringeChance;
    return {i,j,x,z,y,dx,dz,extent,signedBank,habitat,canopyMask,closure,
      showTree,fringeTree,kind,treeHeight,treeWidth,angle:standRandom(i,j,109)*Math.PI*2,tone:standRandom(i,j,113),wet,groveTone,opening,age};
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
  return {point,groveClears};
}
