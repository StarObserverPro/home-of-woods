import {useEffect,useLayoutEffect,useRef,useState,type PointerEvent} from 'react';
import type {Runtime} from '../../app/runtime.ts';
import type {Point} from '../../content/world.ts';
import {CAMP_FOREST_TRAIL} from '../../content/forest-expedition.ts';
import {nearCampForestTrail} from '../../domain/camp-expedition.ts';
import {TimberButton} from '../timber/components.tsx';
import {drawChart,type Position} from './draw.ts';
import {pickLabel,type Label} from './labels.ts';
import {cachedPrint,requestPrint,type Survey} from './paper.ts';
import {limitZoom,overview,project,zoomAt,type Pixel,type View} from './projection.ts';
import type {Place} from './places.ts';
import './atlas.css';

export type MapProps={survey:Survey;player:Position;built:boolean;parked:boolean};
type Controls={selected:Place;select:(item:Place)=>void;previewRoute:Runtime['previewRoute']};
const distance=(a:Pixel,b:Pixel)=>Math.hypot(a.x-b.x,a.y-b.y);

export function ValleyMap({survey,player,built,parked,controls}:MapProps&{controls?:Controls}){
  const ref=useRef<HTMLCanvasElement>(null);
  const labels=useRef<Label[]>([]);
  const [print,setPrint]=useState(()=>cachedPrint(survey));
  const [view,setView]=useState<View>(()=>overview());
  const [size,setSize]=useState({width:0,height:0});
  const selected=controls?.selected;
  const chart=project(size,view);
  const [preview,setPreview]=useState<{place:Place;path:Point[];meters:number}>();
  const previewRoute=controls?.previewRoute;
  const walking=player.moving||player.route.length>0;
  const planned=!walking&&preview&&preview.place===selected?preview:undefined;
  useEffect(()=>{
    setPreview(undefined);
    if(walking||!selected?.goal||!previewRoute||(selected.id==='east-bank'&&!built))return;
    if(selected.id===CAMP_FOREST_TRAIL.id&&nearCampForestTrail(player))return;
    if(Math.hypot(player.x-selected.goal.x,player.z-selected.goal.z)<.5)return;
    // Skip transient selections during rapid paging. Never plan on a render tick.
    const timer=setTimeout(()=>{
      const path=previewRoute(selected.goal!,selected.rest?.id);
      if(!path.length)return;
      let meters=0,previous:Point=player;
      for(const p of path){meters+=Math.hypot(p.x-previous.x,p.z-previous.z);previous=p;}
      setPreview({place:selected,path,meters});
    },130);
    return ()=>clearTimeout(timer);
  },[previewRoute,selected,built,walking,player.x,player.z]);
  useEffect(()=>{
    let live=true;
    requestPrint(survey).then(image=>{if(live)setPrint(image);});
    return ()=>{live=false;};
  },[survey]);
  useLayoutEffect(()=>{
    const measure=()=>{
      const {width,height}=ref.current!.getBoundingClientRect();
      setSize(prev=>prev.width===width&&prev.height===height?prev:{width,height});
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(ref.current!);
    return ()=>observer.disconnect();
  },[]);
  useLayoutEffect(()=>{
    if(selected)setView(previous=>previous.zoom===1?previous:{...previous,center:selected.mark});
  },[selected]);
  // The runtime publishes fresh arrays for every status report, including while idle.
  const pathKey=player.route.map(p=>p.x+','+p.z).join('|'),visitedKey=player.visited.join('|');
  useLayoutEffect(()=>{
    if(print&&size.width&&size.height){
      labels.current=drawChart(ref.current!,chart,print,player,built,parked,selected,planned?.path);
    }
  },[print,size,view,player.x,player.z,player.facing,pathKey,visitedKey,built,parked,selected,planned]);

  const touch=useRef(new Map<number,Pixel>()),start=useRef<Pixel|null>(null);
  const local=(e:PointerEvent<HTMLCanvasElement>)=>{
    const rect=e.currentTarget.getBoundingClientRect();
    return {x:e.clientX-rect.left,y:e.clientY-rect.top};
  };
  function down(e:PointerEvent<HTMLCanvasElement>){
    if(e.button!==0||!controls||touch.current.size>=2)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p=local(e);touch.current.set(e.pointerId,p);
    start.current=touch.current.size===1?p:null;
  }
  function move(e:PointerEvent<HTMLCanvasElement>){
    const p=local(e),old=touch.current.get(e.pointerId);
    if(!old){
      if(controls)e.currentTarget.style.cursor=pickLabel(labels.current,p)?'pointer':view.zoom>1?'grab':'default';
      return;
    }
    if(start.current&&distance(start.current,p)<6)return;
    start.current=null;touch.current.set(e.pointerId,p);
    const other=[...touch.current].find(([id])=>id!==e.pointerId)?.[1];
    if(other){
      setView(zoomAt(chart,other,chart.zoom*distance(other,p)/Math.max(1,distance(other,old))));
    }else if(chart.zoom>1){
      setView({zoom:chart.zoom,center:{x:chart.center.x+(old.x-p.x)/chart.scale,z:chart.center.z+(old.y-p.y)/chart.scale}});
    }
  }
  function end(e:PointerEvent<HTMLCanvasElement>){
    if(!touch.current.delete(e.pointerId))return;
    const p=local(e);
    if(e.type==='pointerup'&&start.current&&distance(start.current,p)<6){
      const place=pickLabel(labels.current,p);
      if(place)controls?.select(place);
    }
    start.current=null;
  }
  const enlarge=(ratio:number)=>setView({zoom:limitZoom(chart.zoom*ratio),
    center:chart.zoom===1&&selected?selected.mark:chart.center});
  useEffect(()=>{
    const node=ref.current!;
    if(!controls)return;
    const wheel=(event:WheelEvent)=>{
      event.preventDefault();
      const {left,top}=node.getBoundingClientRect();
      const p={x:event.clientX-left,y:event.clientY-top};
      setView(prev=>zoomAt(project(size,prev),p,prev.zoom*Math.exp(-Math.sign(event.deltaY)*.22)));
    };
    node.addEventListener('wheel',wheel,{passive:false});
    return ()=>node.removeEventListener('wheel',wheel);
  },[size,!!controls]);

  const canvas=<canvas ref={ref} role="img" className={controls?'valley-map':'minimap'}
    aria-label={'山谷地图，北在上方。红箭头是你的位置。木桥'+(built?'已接通':'待修建')+
      (player.route.length?'，金色虚线为剩余路线':'')+(selected?'。已选'+selected.name+'，可通过地点目录切换':'')}
    data-zoom={chart.zoom} onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}/>;
  if(!controls)return canvas;
  return <div className="valley-chart" data-ui-grid="content">
    <div className="valley-page">{canvas}</div>
    <div className="valley-tools" data-ui-grid="row">
      <TimberButton emphasis="quiet" onClick={()=>setView(overview())}>全图</TimberButton>
      <TimberButton emphasis="quiet" aria-label="我的位置" onClick={()=>setView({zoom:Math.max(3.5,view.zoom),center:{x:player.x,z:player.z}})}>{size.width<360?'定位':'我的位置'}</TimberButton>
      <span aria-live="polite">{planned?(size.width>360?'预计步行 ':'预览 ')+Math.ceil(planned.meters)+' 米':player.route.length?'行走中':size.width>430?'点选地名 · 放大后可拖动':Math.round(view.zoom*100)+'%'}</span>
      <TimberButton emphasis="quiet" aria-label="缩小地图" disabled={view.zoom<=1} onClick={()=>enlarge(1/1.75)}>−</TimberButton>
      <TimberButton emphasis="quiet" aria-label="放大地图" disabled={view.zoom>=8} onClick={()=>enlarge(1.75)}>＋</TimberButton>
    </div>
  </div>;
}
