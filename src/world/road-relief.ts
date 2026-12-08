import {WORLD} from '../content/world.ts';
import {ROAD_RELIEF as R} from '../content/road-relief.ts';
import {mainRouteFrameAt} from './ground-cover.ts';
import {terrainReliefEnvelope} from './terrain-relief.ts';

const clamp=(n:number)=>Math.max(0,Math.min(1,n));
const smooth=(a:number,b:number,n:number)=>{const t=clamp((n-a)/(b-a));return t*t*(3-2*t);};
type HeightField=(x:number,z:number)=>number;
function hash(i:number,salt:number){let n=Math.imul(i^salt,0x45d9f3b);n=Math.imul(n^(n>>>16),0x45d9f3b);return ((n^(n>>>16))>>>0)/4294967296;}
const hollow=(v:number)=>{const t=clamp(1-v*v);return t*t;};

/** The erosion hollow and its loose downstream shoulder share this feature roster. */
export function roadWashout(index:number){
  if(hash(index,571)<.23)return null;
  return {
    center:(index+.5)*R.hollowSpacing+(hash(index,947)-.5)*3.0,
    length:R.hollowLength[0]+hash(index,193)*(R.hollowLength[1]-R.hollowLength[0]),
    width:R.hollowWidth[0]+hash(index,317)*(R.hollowWidth[1]-R.hollowWidth[0]),
    depth:R.hollowDepth[0]+hash(index,719)*(R.hollowDepth[1]-R.hollowDepth[0]),
    crossOffset:(hash(index,449)-.5)*.6,
  };
}

/**
 * A walked dirt path: broad wear hollow, loose shoulders and a broken runoff
 * groove on the downhill side. All lengths/heights are world units. Features
 * below the terrain grid's support belong to the material, not this field.
 * `base` must be the undetailed terrain, so sampling cannot recurse into heightAt.
 */
export function roadReliefAt(x:number,z:number,base:HeightField){
  const route=mainRouteFrameAt(x,z);
  if(route.distance>R.influenceEnd)return 0;
  const envelope=terrainReliefEnvelope(x,z)*(1-smooth(R.influenceStart,R.influenceEnd,route.distance));
  if(envelope<=0)return 0;
  const h=base(x,z);
  if(h<WORLD.waterY+1)return 0;
  const nx=-route.tangentZ,nz=route.tangentX;
  const crossfall=(base(x+nx*2,z+nz*2)-base(x-nx*2,z-nz*2))/4;
  const grade=Math.abs(base(x+route.tangentX*3,z+route.tangentZ*3)-base(x-route.tangentX*3,z-route.tangentZ*3))/6;
  const downhill=-Math.tanh(crossfall*9);
  const along=route.along,cross=route.cross;
  const wear=.64+.22*Math.sin(along*.39)+.14*Math.sin(along*.91+.8);
  const wornCenter=-R.centerDepth*Math.exp(-((cross/R.centerWidth)**2))*wear;
  const shoulder=R.shoulderHeight*Math.exp(-(((Math.abs(cross)-R.shoulderOffset)/R.shoulderWidth)**2))*(.68+.32*Math.sin(along*.57+1.1));
  // Finite, unequal washouts share a downhill outlet. They are separate spatial
  // features, not an all-road sine band or a uniform increase in micro-noise.
  const cell=Math.floor(along/R.hollowSpacing);let washed=0,runoffPulse=0;
  const gradeBudget=1-smooth(R.gradeFade[0],R.gradeFade[1],Math.hypot(grade,crossfall));
  for(let n=cell-1;n<=cell+1;n++){
    const feature=roadWashout(n);if(!feature)continue;
    const across=downhill*.45+feature.crossOffset;
    const alongWeight=hollow((along-feature.center)/feature.length);
    washed-=feature.depth*alongWeight*hollow((cross-across)/feature.width)*gradeBudget;
    runoffPulse=Math.max(runoffPulse,alongWeight);
  }
  // A nearly flat crossfall has no invented left/right drainage preference.
  const runoff=Math.abs(downhill)*smooth(.05,.42,grade+Math.abs(crossfall));
  const grooveCenter=downhill*(R.grooveOffset+.18*Math.sin(along*.26));
  const intermittent=.25+.75*runoffPulse;
  const groove=-R.grooveDepth*runoff*intermittent*Math.exp(-(((cross-grooveCenter)/R.grooveWidth)**2));
  const packed=.055*Math.sin(along*.78+cross*.4)*Math.sin(along*.31-cross*.6)
    *(1-smooth(.8,2.1,Math.abs(cross)));
  return (wornCenter+shoulder+washed+groove+packed)*envelope;
}
