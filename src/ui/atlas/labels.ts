import {CAMP_VISITOR} from '../../content/characters.ts';
import {places,type Place} from './places.ts';
import {clamp,type Chart,type Pixel} from './projection.ts';

type Box=Pixel&{width:number;height:number};
export type Label=Box&{place:Place;point:Pixel;text:string;selected:boolean};
const overlaps=(a:Box,b:Box)=>Math.abs(a.x-b.x)*2<a.width+b.width&&Math.abs(a.y-b.y)*2<a.height+b.height;
const shortNames:Record<string,string>={home:'营地',giant:'巨木','east-bank':'东岸'};
const landmarks=places.filter(p=>p.legend).sort((a,b)=>Number(a.id==='creek')-Number(b.id==='creek'));

export function scaleBar(chart:Chart){
  const meters=[1,2,5,10,20,50].filter(n=>n*chart.scale<chart.width*.18).at(-1)??1;
  const length=meters*chart.scale,width=22+Math.max(length,40);
  return {meters,length,bounds:{x:width/2,y:chart.height-20,width,height:40}};
}

export function chartLabels(chart:Chart,player:Pixel,selected:Place|undefined,built:boolean,parked:boolean){
  const {width,height,zoom,pixel}=chart;
  const small=!selected,compact=width<390;
  const font=small?12:compact?14:16;
  const labels:Label[]=[];
  const occupied:Box[]=[{...player,width:small?16:27,height:small?16:27},
    {x:width-(small?15:30),y:small?18:36,width:small?30:60,height:small?36:72}];
  if(!small)occupied.push(scaleBar(chart).bounds);
  // Reserve 44 px for each touch target. Collapse crowded anchors to their
  // regional name first. Selection always wins, even for coincident stands.
  const candidates=[selected,...landmarks,...places.filter(place=>!place.legend)];
  const anchors=places.filter(place=>place===selected||place.legend||!small&&zoom>=1.85)
    .map(place=>({place,...pixel(place.mark),width:12,height:12}));
  for(const place of candidates){
    if(!place||labels.some(l=>l.place===place))continue;
    const active=place===selected;
    if(!active){
      if(small&&!shortNames[place.id])continue;
      if(place.id==='home'&&(zoom>=1.85||selected?.mark===place.mark||
        selected&&selected.mark.x===place.mark.x&&selected.mark.z===place.mark.z))continue;
      if(!place.legend&&zoom<1.85)continue;
      if(place.id===CAMP_VISITOR.id&&!parked)continue;
    }
    const p=pixel(place.mark);
    if(p.x<0||p.y<0||p.x>width||p.y>height)continue;
    const title=place.id==='bridge'&&!built?'待修木桥':place.id===CAMP_VISITOR.id&&!parked?'行商停靠处':place.legend??place.name;
    const text=small?shortNames[place.id]:title;
    const w=Math.max(small?0:44,text.length*font+(small?6:16)),h=small?18:44;
    if(w>width-4||h>height-4)continue;
    let best:Label|undefined,score=Infinity;
    for(const gap of small?[5,11]:active?[19,34]:[11,19,32]){
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]){
        const x=clamp(p.x+dx*(w/2+gap),w/2+3,width-w/2-3);
        const y=clamp(p.y+dy*(h/2+gap*.65),h/2+3,height-h/2-3);
        const candidate={x,y,width:w,height:h,place,point:p,text,selected:active};
        if(occupied.some(b=>overlaps(candidate,b)))continue;
        const distance=Math.hypot(Math.max(0,Math.abs(x-p.x)-w/2),Math.max(0,Math.abs(y-p.y)-font*.8));
        if(distance<gap*.65)continue;
        // Prefer short callouts that do not cover another destination.
        const obscured=anchors.some(point=>point.place!==place&&overlaps(candidate,point));
        const overBridge=place.id==='bridge'&&dy===0;
        const cost=distance+(obscured?30:0)+(dy<0?8:0)+(dx===0?1:0)+(overBridge?45:0);
        if(cost<score){best=candidate;score=cost;}
      }
      if(best&&score<30)break;
    }
    if(best){labels.push(best);occupied.push(best);}
  }
  return {labels,font};
}

export function pickLabel(labels:readonly Label[],p:Pixel){
  const hit=labels.find(l=>Math.abs(l.x-p.x)<=l.width/2&&Math.abs(l.y-p.y)<=l.height/2);
  if(hit)return hit.place;
  let nearest:Place|undefined,distance=22;
  for(const label of labels){
    const d=Math.hypot(label.point.x-p.x,label.point.y-p.y);
    if(d<distance){distance=d;nearest=label.place;}
  }
  return nearest;
}
