import {CREEK_BRIDGE,EAST_BANK} from '../../content/regions.ts';
import {CABIN,GIANT,type Point} from '../../content/world.ts';
import type {Snapshot} from '../../app/runtime.ts';
import {chartMarks} from './labels.ts';
import {clamp,heading,type Chart,type Pixel} from './projection.ts';
import {maxPixels,paperColor,stamp,type Print} from './paper.ts';
import type {Place} from './places.ts';

export type Position=Pick<Snapshot,'x'|'z'|'facing'|'route'|'visited'|'moving'>;
type Pen=CanvasRenderingContext2D;
const dark='#253f32',red='#ae4025',cream='#fff5d9';

function dot(ctx:Pen,p:Pixel,r:number,fill:string,stroke:string,line=2){
  ctx.beginPath();ctx.arc(p.x,p.y,r,0,Math.PI*2);
  ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke();
}

function bridge(ctx:Pen,chart:Chart,built:boolean,small:boolean){
  const {west,east,width}=CREEK_BRIDGE;
  const a=chart.pixel(west),b=chart.pixel(east),span=b.x-a.x;
  const depth=Math.max(small?4:7,width*chart.scale);
  ctx.save();ctx.translate(a.x,a.y);
  if(built){
    ctx.fillStyle='#673f2c';ctx.fillRect(0,-depth/2,span,depth);
    const n=Math.ceil(span/Math.max(4,1.1*chart.scale));
    ctx.fillStyle='#e9ba77';
    for(let i=0;i<n;i++)ctx.fillRect(i*span/n+.6,-depth*.32,span/n-1.2,depth*.64);
  }else{
    ctx.strokeStyle='#714426';ctx.lineWidth=small?2:3;
    ctx.beginPath();
    for(const x of [0,span]){ctx.moveTo(x,-depth/2);ctx.lineTo(x,depth/2);}
    ctx.stroke();
    ctx.setLineDash([1,5]);ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(span,0);ctx.stroke();
  }
  ctx.restore();
}

function route(ctx:Pen,chart:Chart,player:Position,small:boolean,preview?:Point[]){
  const path=preview??player.route;
  if(!path.length)return;
  const end=chart.pixel(path[path.length-1]);
  ctx.save();
  ctx.beginPath();
  for(const place of [player,...path]){
    const p=chart.pixel(place);ctx.lineTo(p.x,p.y);
  }
  ctx.strokeStyle=preview?cream:'#612d25';ctx.lineWidth=small?4:7;ctx.stroke();
  ctx.strokeStyle=preview?red:'#ffce53';ctx.lineWidth=small?2:4;ctx.setLineDash([6,7]);ctx.stroke();
  ctx.restore();dot(ctx,end,small?3:6,preview?red:'#ffcf5a',preview?cream:'#612d25');
}

function pointer(ctx:Pen,p:Pixel,facing:number,small:boolean){
  const d=heading(facing),r=small?5.5:8;
  ctx.save();
  ctx.translate(p.x,p.y);ctx.rotate(Math.atan2(d.y,d.x));
  ctx.beginPath();ctx.moveTo(2.3*r,0);ctx.lineTo(-r,-r);ctx.lineTo(-.55*r,0);ctx.lineTo(-r,r);ctx.closePath();
  ctx.lineWidth=small?5:7;ctx.strokeStyle='#632c1b';ctx.stroke();
  ctx.strokeStyle='#fffce5';ctx.lineWidth=small?3:4;ctx.stroke();
  ctx.fillStyle='#e04024';ctx.fill();ctx.restore();
}

function margins(ctx:Pen,chart:Chart,print:Print,small:boolean){
  const {width:w,height:h}=chart;
  const gap=small?6:clamp(w*.08,20,48);
  const wash=(x:number,y:number,dx:number,dy:number)=>{
    const g=ctx.createLinearGradient(x,y,x+dx,y+dy);
    g.addColorStop(0,'#f9e5b7dc');g.addColorStop(.5,'#f8e7b950');g.addColorStop(1,'#f8e7b900');
    ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
  };
  wash(0,0,0,gap);wash(0,h,0,-gap);wash(0,0,gap,0);wash(w,0,-gap,0);
  // A marginal illustration, kept beyond the eastern walking area.
  if(!small&&chart.zoom===1&&h>=196&&print.art){
    const free=w-chart.pixel({x:EAST_BANK.maxX,z:0}).x;
    const width=Math.min(136,free*.8,h*.32);
    if(width<68)return;
    const x=w-free/2,y=h-width*.43-17;
    const wash=ctx.createRadialGradient(x,y,0,x,y,width*.85);
    wash.addColorStop(0,paperColor);wash.addColorStop(.6,'#f7e7bde6');wash.addColorStop(1,'#f7e7bd00');
    ctx.fillStyle=wash;ctx.fillRect(0,0,w,h);
    stamp(ctx,print.art,'mountain',x,y,width,.5);
  }
}

function surround(ctx:Pen,chart:Chart,print:Print,small:boolean){
  const {width:w}=chart;
  const size=small?22:clamp(w*.086,32,58);
  const x=w-(small?5:12)-size/2;
  stamp(ctx,print.art,'north',x,small?5:12,size,0);
}

export function drawChart(canvas:HTMLCanvasElement,chart:Chart,print:Print,player:Position,built:boolean,parked:boolean,small:boolean,selected?:Place,preview?:Point[]){
  const {width,height,pixel,scale}=chart;
  const ratio=Math.min(Math.max(1.5,window.devicePixelRatio),maxPixels/Math.max(width,height));
  const w=Math.round(width*ratio),h=Math.round(height*ratio);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  const ctx=canvas.getContext('2d')!;
  ctx.setTransform(w/width,0,0,h/height,0,0);
  ctx.lineCap='round';ctx.lineJoin='round';ctx.fillStyle=paperColor;ctx.fillRect(0,0,width,height);
  const corner=pixel(print);
  ctx.drawImage(print.canvas,corner.x,corner.y,scale*print.width,scale*print.height);
  margins(ctx,chart,print,small);
  const at=(p:Point,kind:Parameters<typeof stamp>[2],w:number)=>{
    const pos=pixel(p);stamp(ctx,print.art,kind,pos.x,pos.y,w);
  };
  const size=small?18:clamp(23+scale*8,33,76);
  at(CABIN,'cabin',size);
  at(GIANT,'cedar',size*1.04);
  bridge(ctx,chart,built,small);
  const pos=pixel(player);
  const marks=small?[]:chartMarks(chart,selected,parked);
  for(const {place} of marks){
    if(place.id==='lookout')at(place.mark,'sign',size*.67);
    if(place.id==='creek')at(place.mark,'rocks',size*.53);
    if(place.id==='east-bank')at(place.mark,'firs',size*.82);
  }
  if(selected?.goal&&Math.hypot(selected.mark.x-selected.goal.x,selected.mark.z-selected.goal.z)*scale>10)
    dot(ctx,pixel(selected.goal),5,cream,red,3);
  route(ctx,chart,player,small,preview);
  for(const {point,place} of marks){
    if(place===selected||place.id==='bridge')continue;
    const seen=player.visited.includes(place.id);
    dot(ctx,point,4.5,seen?dark:cream,seen?cream:dark);
  }
  if(selected){
    const p=pixel(selected.mark);
    dot(ctx,p,9,cream,red,3);
    dot(ctx,p,4,red,cream);
  }
  surround(ctx,chart,print,small);
  pointer(ctx,pos,player.facing,small);
  return marks;
}
