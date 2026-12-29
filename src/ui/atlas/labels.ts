import {CAMP_VISITOR} from '../../content/characters.ts';
import {CREEK_BRIDGE} from '../../content/regions.ts';
import {places,type Place} from './places.ts';
import {clamp,type Chart,type Pixel} from './projection.ts';

export type MapMark=Pixel&{place:Place;point:Pixel};
const landmarks=places.filter(p=>p.legend||p.id==='cabin').sort((a,b)=>Number(a.id==='bridge')-Number(b.id==='bridge'));
const details=places.filter(p=>!landmarks.includes(p));
const bridgeCenter={x:(CREEK_BRIDGE.west.x+CREEK_BRIDGE.east.x)/2,z:CREEK_BRIDGE.west.z};

// Keep a distinct 44px target for every displayed pin. Artwork is rooted at
// the world coordinate and can also be tapped slightly above its base.
export function chartMarks(chart:Chart,selected:Place|undefined,parked:boolean){
  const {pixel,width,height,zoom}=chart;
  const marks:MapMark[]=[];
  if(width<44||height<44)return marks;
  for(const place of [selected,...landmarks,...details]){
    if(!place||marks.some(m=>m.place===place))continue;
    if(place!==selected){
      if(place.id==='home'&&zoom>=1.85)continue;
      if(!place.legend&&place.id!=='cabin'&&zoom<1.85)continue;
      if(place.id===CAMP_VISITOR.id&&!parked)continue;
    }
    const point=pixel(place.mark);
    const deck=pixel(bridgeCenter);
    const anchor=place.id==='bridge'&&deck.x<=width?deck:point;
    if(anchor.x<0||anchor.y<0||anchor.x>width||anchor.y>height)continue;
    // On small maps the west bridgehead, cedar and gravel bank almost meet.
    // Shift the touch rectangle, never the painted position or walking goal.
    const raised=['cabin','giant','lookout','east-bank'].includes(place.id);
    const dx=chart.scale<2&&place.id==='giant'?-18:chart.scale<2&&place.id==='east-bank'?18:0;
    const dy=raised?-18:place.id==='creek'?21:0;
    for(const [u,v] of [[dx,dy],[0,0],[0,21],[0,-21],[-21,0],[21,0],[-21,21],[21,21],[-21,-21],[21,-21]]){
      const x=clamp(anchor.x+u,22,width-22),y=clamp(anchor.y+v,22,height-22);
      if(marks.some(m=>Math.abs(m.x-x)<44&&Math.abs(m.y-y)<44))continue;
      marks.push({x,y,point,place});break;
    }
  }
  return marks;
}

export function pickMark(marks:readonly MapMark[],p:Pixel){
  return marks.find(m=>Math.abs(m.x-p.x)<=22&&Math.abs(m.y-p.y)<=22)?.place;
}
