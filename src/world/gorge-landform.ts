import {CLIFF} from '../content/cliffs.ts';
import {TERRAIN_RELIEF} from '../content/terrain-relief.ts';
import {WORLD} from '../content/world.ts';
import {gorgeSection} from './gorge-profile.ts';
import {riverX} from './river.ts';
import {authoredBaseHeight,plateauHeight,pathDistance} from './terrain-layout.ts';
import {terrainReliefEnvelope} from './terrain-relief.ts';
import {gorgeBlockHeight,gorgeToeFloor} from './gorge-blocks.ts';
import {gorgeSectionShapeAt} from './gorge-sections.ts';

export type GorgeLandform={exposedRock:number;scree:number;soilPocket:number;drainage:number;channel:number;bar:number};
type GorgeShape=GorgeLandform&{delta:number;influence:number;normalDomain:string};
const G=TERRAIN_RELIEF.gorge;
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const smooth=(a:number,b:number,x:number)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
const empty:GorgeShape={delta:0,influence:0,exposedRock:0,scree:0,soilPocket:1,drainage:0,channel:0,bar:0,normalDomain:'soil'};
const cache=new Map<string,GorgeShape>();
function hash(i:number,salt:number){let n=Math.imul(i^TERRAIN_RELIEF.seed^salt,1597334677);n=Math.imul(n^(n>>>15),2246822519);return ((n^(n>>>13))>>>0)/4294967296;}

function channelShape(x:number,z:number,side:number):GorgeShape{
  const distance=Math.abs(x-riverX(z));if(distance>9.2)return empty;
  const channel=1-smooth(4,8.4,distance),wetBank=smooth(3.8,4.6,distance)*(1-smooth(8,9.2,distance));
  const base=authoredBaseHeight(x,z),protection=terrainReliefEnvelope(x,z);
  let bar=0,delta=0;
  const deposit=(cz:number,bankDistance:number,rx:number,rz:number,crest:number)=>{
    const dx=(x-riverX(z)-side*bankDistance)/rx,dz=(z-cz)/rz;
    const shape=clamp(1-Math.max(Math.abs(dx),Math.abs(dz),Math.abs(dx*.55+dz*.5)));
    const weight=smooth(0,.65,shape);
    delta=Math.max(delta,Math.max(0,crest-base)*weight*protection);bar=Math.max(bar,weight*protection);
  };
  const section=Math.floor(z/14);
  for(let band=section-1;band<=section+1;band++){
    if((hash(band,1709)<.5?-1:1)!==side)continue;
    deposit(band*14+3+hash(band,1801)*4,3.7+hash(band,1907)*.65,1.3+hash(band,1999)*.7,2.8+hash(band,2081)*1.8,WORLD.waterY+.35+hash(band,2143)*.5);
  }
  const focus=G.gravelBar;
  if(side===focus.side)deposit(focus.z,focus.distance,focus.halfWidth,focus.halfLength,WORLD.waterY+focus.crestAboveWater);
  return {delta,influence:bar,exposedRock:channel*.3*(1-bar)+bar*.04,scree:Math.max(channel*.64,wetBank*.88,bar*.98),soilPocket:1-Math.max(channel*.97,wetBank*.97,bar*.99),
    drainage:channel,channel,bar,normalDomain:bar>.2?'gravel-bar':'channel'};
}

/** Stable geological blocks: their identity follows the bank, never a mesh triangle. */
function evaluate(x:number,z:number):GorgeShape{
  const section=gorgeSection(x,z),{side,inset,width}=section;
  const shore=channelShape(x,z,side);
  if(inset<G.toeStart||inset>width+G.plateauFade)return shore;
  const top=plateauHeight(section.rim,z);
  if(top-.7<CLIFF.minimumRelief)return shore;
  const protection=terrainReliefEnvelope(x,z)*smooth(5,9,pathDistance(x,z));
  const key=`${x}:${z}`,cached=cache.get(key);if(cached)return cached;
  const influence=protection*smooth(G.toeStart,G.fullRockInset,inset)*(1-smooth(width-.7,width+G.plateauFade,inset));
  const exposed=smooth(G.toeStart,G.fullRockInset,inset)*(1-smooth(width-.7,width+G.plateauFade,inset))*smooth(5,9,pathDistance(x,z));
  const base=authoredBaseHeight(x,z);
  const block=Math.floor((z+.23*inset+side*3.7)/G.blockLength),faces=gorgeBlockHeight(inset,z,side,base);
  const {joint}=faces;
  const macro=gorgeSectionShapeAt(x,z);
  // Keep broad ledges genuinely broad. Rough back walls retain their block
  // faces, while ledge tops and deposited aprons carry shallower local relief.
  const detailWeight=Math.max(.07,1-macro.amount*.25-macro.shelf*.68-macro.deposit*.63);
  let shaped=macro.height+(faces.height-base)*detailWeight-joint*(1-smooth(2,width*.8,inset))*.35*(1-macro.deposit*.8);
  shaped+=Math.max(0,macro.backstop-shaped)*macro.backstopWeight;
  shaped=Math.max(gorgeToeFloor(inset,base),shaped);
  const fan=1-smooth(1.5,4.5,faces.jointDistance);
  const toe=smooth(.8,2.1,inset)*(1-smooth(4,7.2,inset));
  const deposit=toe*fan*(.35+.35*hash(block,293));
  shaped+=deposit;
  let blockCover=0;
  // Three partially buried angular blocks per joint. The upper envelope is
  // part of this same height field; no decorative boulder can hide its floor.
  for(let n=block-1;n<=block+1;n++)for(let piece=0;piece<3;piece++){
    const seed=n*7+piece,cz=n*G.blockLength-side*3.7+(hash(seed,557)-.5)*4.8;
    const cs=gorgeSection(riverX(cz)+side*30,cz),cu=2.5+hash(seed,911)*3.4,cx=cs.bank+side*cu;
    const rx=1.2+hash(seed,431)*.9,rz=1.5+hash(seed,733)*1.4;
    const dx=(x-cx)/rx,dz=(z-cz)/rz;
    const distance=Math.max(Math.abs(dx),Math.abs(dz),Math.abs(dx*.68+dz*.58));
    if(distance>1.15)continue;
    const floor=gorgeSectionShapeAt(cx,cz).height,height=G.screeMinHeight+hash(seed,1223)*G.screeHeightRange;
    const grade=Math.hypot((authoredBaseHeight(cx+.5,cz)-authoredBaseHeight(cx-.5,cz)),(authoredBaseHeight(cx,cz+.5)-authoredBaseHeight(cx,cz-.5)));
    const cap=floor+height-distance*(height+grade*Math.max(rx,rz)+.7);
    if(cap>shaped){shaped=cap;blockCover=Math.max(blockCover,1-smooth(.45,1.05,distance));}
  }
  const scree=Math.max(clamp((deposit*1.25+blockCover)*exposed),macro.deposit*.86*exposed,shore.scree);
  const pocket=clamp(Math.max(faces.bench*.38,macro.shelf*.26)*(1-joint)*(1-scree));
  const result={delta:Math.max((shaped-base)*influence,shore.delta||-Infinity),influence:Math.max(influence,shore.influence),
    exposedRock:Math.max(clamp(exposed*(.96-pocket*.52))*(1-shore.bar*.96),shore.exposedRock),scree,
    soilPocket:Math.min(1-exposed+exposed*pocket,shore.soilPocket),
    drainage:Math.max(clamp(exposed*(joint*.9+toe*.2)),shore.drainage),channel:shore.channel,bar:shore.bar,
    // Smooth the one-unit support mesh. Hard domains inferred from triangle
    // centroids made otherwise continuous oblique features read as tooth rows.
    normalDomain:'gorge'};
  cache.set(key,result);return result;
}
/** Geometry, material coverage and vegetation use the same landform recipe. */
export function sampleGorgeLandform(x:number,z:number):GorgeLandform{
  const {exposedRock,scree,soilPocket,drainage,channel,bar}=evaluate(x,z);return {exposedRock,scree,soilPocket,drainage,channel,bar};
}
export const gorgeHeightDeltaAt=(x:number,z:number)=>evaluate(x,z).delta;
export const gorgeInfluenceAt=(x:number,z:number)=>evaluate(x,z).influence;
export const gorgeNormalDomainAt=(x:number,z:number)=>evaluate(x,z).normalDomain;
