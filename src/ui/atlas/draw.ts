import {CREEK_BRIDGE,EAST_BANK} from '../../content/regions.ts';
import {CABIN,GIANT,type Point} from '../../content/world.ts';
import type {Snapshot} from '../../app/runtime.ts';
import {chartLabels,scaleBar,type Label} from './labels.ts';
import {clamp,heading,type Chart,type Pixel} from './projection.ts';
import {maxPixels,paperColor,stamp,trace,type Print} from './paper.ts';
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

function annotation(ctx:Pen,label:Label,font:number,small:boolean,visited:boolean){
  const {point:p,x,y,text,selected}=label;
  const w=font*text.length/2+(selected?7:2),h=font*.8;
  ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(clamp(p.x,x-w,x+w),clamp(p.y,y-h,y+h));
  ctx.strokeStyle=cream;ctx.lineWidth=4;ctx.stroke();
  ctx.strokeStyle=selected?red:dark;ctx.lineWidth=2;ctx.stroke();
  dot(ctx,p,small?2.7:selected?6:4,selected?red:visited?dark:cream,selected||visited?cream:dark);
  ctx.font='bold '+font+'px "Noto Serif SC","Songti SC","SimSun",serif';
  ctx.textAlign='center';ctx.textBaseline='middle';
  if(selected){
    ctx.fillStyle=red;ctx.beginPath();ctx.roundRect(x-w,y-h,w*2,h*2,5);ctx.fill();
  }else{
    ctx.strokeStyle=cream;ctx.lineWidth=small?3.5:5;ctx.strokeText(text,x,y+1);
  }
  ctx.fillStyle=selected?cream:dark;ctx.fillText(text,x,y+1);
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
    const x=w-free/2,y=h-width*.43-32;
    const wash=ctx.createRadialGradient(x,y,0,x,y,width*.85);
    wash.addColorStop(0,paperColor);wash.addColorStop(.6,'#f7e7bde6');wash.addColorStop(1,'#f7e7bd00');
    ctx.fillStyle=wash;ctx.fillRect(0,0,w,h);
    stamp(ctx,print.art,'mountain',x,y,width,.5);
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=dark;ctx.strokeStyle=cream;ctx.lineWidth=4;
    ctx.font='bold '+clamp(width*.14,12,17)+'px "Songti SC","SimSun",serif';
    ctx.strokeText('雷尼尔山麓',x,h-20);ctx.fillText('雷尼尔山麓',x,h-20);
  }
}

function surround(ctx:Pen,chart:Chart,print:Print,small:boolean){
  const {width:w,height:h}=chart;
  const size=small?22:clamp(w*.086,32,58);
  const x=w-(small?5:12)-size/2;
  stamp(ctx,print.art,'north',x,small?16:25,size,0);
  ctx.fillStyle=dark;ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.font='bold '+(small?11:15)+'px Georgia, serif';
  ctx.lineWidth=3;ctx.strokeStyle=cream;ctx.strokeText('N',x,small?10:16);ctx.fillText('N',x,small?10:16);
  if(small)return;
  // Scale bar in world units, just as the distance in the catalog.
  const {meters:step,length}=scaleBar(chart);
  ctx.fillStyle=dark;ctx.font='bold 13px sans-serif';ctx.textAlign='left';
  ctx.strokeText(step+' 米',16,h-27);ctx.fillText(step+' 米',16,h-27);
  ctx.fillRect(16,h-17,length,4);ctx.fillRect(16,h-20,3,7);ctx.fillRect(13+length,h-20,3,7);
}

export function drawChart(canvas:HTMLCanvasElement,chart:Chart,print:Print,player:Position,built:boolean,parked:boolean,selected?:Place,preview?:Point[]){
  const {width,height,pixel,scale}=chart,small=!selected;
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
  const {labels,font}=chartLabels(chart,pos,selected,built,parked);
  for(const label of labels){
    if(label.place.id==='lookout'&&!small)at(label.place.mark,'sign',size*.67);
    if(label.place.id==='creek'&&!small)at(label.place.mark,'rocks',size*.53);
    if(label.place.id==='east-bank')at(label.place.mark,'firs',size*.82);
  }
  if(selected?.goal&&Math.hypot(selected.mark.x-selected.goal.x,selected.mark.z-selected.goal.z)*scale>10)
    dot(ctx,pixel(selected.goal),5,cream,red,3);
  route(ctx,chart,player,small,preview);
  for(const label of labels)annotation(ctx,label,font,small,player.visited.includes(label.place.id));
  surround(ctx,chart,print,small);
  pointer(ctx,pos,player.facing,small);
  return labels;
}
