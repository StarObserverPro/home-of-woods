import type {RainierTreeKind} from '../content/rainier-ecology.ts';

type Terrain=(x:number,z:number)=>number;
type Random=(i:number,j:number,salt:number)=>number;
type Site={x:number;z:number;y:number;dx:number;dz:number;bankWetness:number;soilPocket:number;
  drainage:number;opening:number;habitat:number;individual:number;kind:RainierTreeKind};

const unit=(v:number)=>Math.max(0,Math.min(1,v));
const smooth=(a:number,b:number,v:number)=>{const t=unit((v-a)/(b-a));return t*t*(3-2*t);};

function patch(x:number,z:number,salt:number,random:Random){
  const i=Math.floor(x),j=Math.floor(z),u=smooth(0,1,x-i),v=smooth(0,1,z-j);
  return (1-v)*((1-u)*random(i,j,salt)+u*random(i+1,j,salt))+
    v*((1-u)*random(i,j+1,salt)+u*random(i+1,j+1,salt));
}

/** Art-directed growth potential in world units. The prevailing wind and
 * relative age are fixed for this landscape, independent of live weather.
 * These values affect the vertical profile and pigment only. */
export function standGrowth(p:Site,sample:Terrain,random:Random){
  const {x,z,y,dx,dz,individual}=p;
  // Compare against terrain on both sides of a prevailing SW flow. A local
  // slope alone would mistake an exposed shoulder for a sheltered hollow.
  const relief=(u:number,v:number)=>{
    const h=sample(x+u,z+v);
    return Number.isFinite(h)?(h-y)/30:0;
  };
  const upwind=relief(-24,18),downwind=relief(24,-18);
  const across=(relief(18,24)+relief(-18,-24))*.5;
  const slope=Math.hypot(dx,dz),normalLength=Math.hypot(1,slope);
  const windward=(.8*dx-.6*dz)/normalLength,north=dz/normalLength;
  const hollow=.25*(upwind+downwind)+.5*across;
  const shelter=smooth(.01,.44,.76*upwind-.24*windward);
  const crest=smooth(.015,.21,-hollow);
  const exposed=unit(.62*smooth(.02,.60,.52*windward-.48*upwind)+.65*crest);
  const wet=unit(.44+.27*p.bankWetness+.14*p.drainage-.26*(1-p.soilPocket)+
    .30*north+.21*shelter+.16*smooth(0,.21,hollow)-.24*crest-.14*slope);
  // A large cohort follows the slope. Windthrow and the younger patches
  // around openings break it into smaller stands at a different orientation.
  const along=.8*x-.6*z,side=.6*x+.8*z;
  const cohort=patch((along+.46*y)/119,(side-.31*y)/91,4217,random);
  const recovery=patch((x-.28*y)/39,(z+.33*y)/32,4229,random);
  const age=unit(.09+.74*smooth(.22,.78,.67*cohort+.33*recovery)+
    .16*individual-.21*(1-p.opening)-.13*exposed);
  const growth=.60+.76*age+.33*(wet-.45)+.14*shelter-.19*exposed+.10*(p.habitat-.50);
  // A few old Douglas-firs persist above younger cohorts. Retain variation
  // among neighbours in the same patch without redrawing the ground plan.
  const survivor=smooth(.89,1,individual)*(p.kind==='pine'?1:p.kind==='spruce'?.52:.18);
  const stature=Math.max(.46,growth)+survivor*(.23+.29*(1-age));
  const groveTone=unit(.52+.56*(.5-age)+.48*(.5-wet)+.11*exposed);
  return {age,wet,groveTone,stature,shelter,exposed};
}
