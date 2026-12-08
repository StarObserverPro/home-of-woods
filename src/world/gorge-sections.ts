import {TERRAIN_RELIEF} from '../content/terrain-relief.ts';
import {gorgeSection} from './gorge-profile.ts';
import {authoredBaseHeight} from './terrain-layout.ts';

const G=TERRAIN_RELIEF.gorge;
const clamp=(v:number)=>Math.max(0,Math.min(1,v));
const smooth=(a:number,b:number,v:number)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
const mix=(a:number,b:number,t:number)=>a+(b-a)*clamp(t);
type SectionShape={height:number;amount:number;shelf:number;deposit:number;backstop:number;backstopWeight:number};
const cache=new Map<string,SectionShape>();

/**
 * A few finite cross sections create actual space: an outward ledge, a recessed
 * wall with a broad toe, and a low apron behind the creek bar. They have separate
 * along-valley extents and levels; no elevation band traverses the whole wall.
 */
export function gorgeSectionShapeAt(x:number,z:number):SectionShape{
  const key=`${x}:${z}`,cached=cache.get(key);if(cached)return cached;
  const base=authoredBaseHeight(x,z),section=gorgeSection(x,z),{side,inset:u,width,bank,rim}=section;
  let height=base,amount=0,shelf=0,deposit=0,backstop=base,backstopWeight=0;
  for(const feature of G.sections){
    if(feature.side!==side)continue;
    // Finite planar side closures leave a real edge at the end of a rock body.
    // A smoothstep cap made the same broad platform read as a rounded mound.
    const along=clamp((feature.halfLength-Math.abs(z-feature.z))/feature.edgeFade);
    const cross=smooth(.3,1.8,u)*(1-smooth(width-.8,width+2.2,u)),weight=along*cross;
    if(weight<=0)continue;
    const foot=authoredBaseHeight(bank,z),top=authoredBaseHeight(rim,z);
    let target=base,localShelf=0,localDeposit=0;
    if(feature.kind==='ledge'){
      const start=authoredBaseHeight(bank+side*feature.frontStart,z);
      const level=foot+(top-foot)*feature.levelFraction;
      const shelfEndHeight=level+(feature.shelfEnd-feature.frontEnd)*feature.shelfGrade;
      if(u<feature.frontStart)target=base;
      else if(u<feature.frontEnd)target=mix(start,level,(u-feature.frontStart)/(feature.frontEnd-feature.frontStart));
      else if(u<feature.shelfEnd)target=level+(u-feature.frontEnd)*feature.shelfGrade;
      else if(u<width)target=mix(shelfEndHeight,top,(u-feature.shelfEnd)/(width-feature.shelfEnd));
      localShelf=smooth(feature.frontEnd-.3,feature.frontEnd+.35,u)*(1-smooth(feature.shelfEnd-.35,feature.shelfEnd+.3,u));
      // A deep secondary joint must not turn the rear edge of a ledge into a
      // moat below the platform. Its back wall starts at the shelf's own level.
      const back=smooth(feature.shelfEnd-.8,feature.shelfEnd-.2,u)*(1-smooth(width-.5,width+1,u))*weight;
      if(back>backstopWeight){backstop=shelfEndHeight+Math.max(0,u-feature.shelfEnd)*.22;backstopWeight=back;}
      // The low downstream ledge is an apron adjoining the real gravel bar.
      if(feature.levelFraction<.3)localDeposit=1-smooth(feature.shelfEnd-.8,feature.shelfEnd+.6,u);
    }else{
      const toe=foot+feature.footEnd*feature.footGrade;
      if(u<feature.footEnd)target=foot+Math.max(0,u)*feature.footGrade;
      else if(u<width)target=mix(toe,top,(u-feature.footEnd)/(width-feature.footEnd));
      localDeposit=1-smooth(feature.footEnd-.8,feature.footEnd+.6,u);
    }
    height+=(target-height)*weight;amount=Math.max(amount,weight);
    shelf=Math.max(shelf,localShelf*weight);deposit=Math.max(deposit,localDeposit*weight);
  }
  const result={height,amount,shelf,deposit,backstop,backstopWeight};cache.set(key,result);return result;
}
