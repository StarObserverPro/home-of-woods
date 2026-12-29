import {Help} from './Hints.tsx';
import {readingPages} from './reading-pages.ts';
import {useEffect,useMemo,useState} from 'react';
import {TimberButton,TimberHeading} from './timber/components.tsx';

function usePageCapacity(maximum:number){
  const read=()=>Math.min(maximum,window.innerWidth<=540||window.innerHeight<=520?4:8);
  const [size,setSize]=useState(read);
  useEffect(()=>{const resize=()=>setSize(read());window.addEventListener('resize',resize);resize();return()=>window.removeEventListener('resize',resize);},[maximum]);
  return size;
}

import type {ReactNode,PointerEvent} from 'react';
import {GameIcon} from './GameIcon.tsx';
import type {ArtIconName} from './art-icons.ts';

export type MenuItem={id:string;name:string;icon:ArtIconName|null;category?:string;caption?:string;quantity?:number;badge?:string;muted?:boolean};
export type MenuTab={id:string;name:string;icon?:ArtIconName};
export function IconTabs({tabs,value,onChange,label}:{tabs:readonly MenuTab[];value:string;onChange:(id:string)=>void;label:string}){
  const iconTabs=tabs.every(tab=>tab.icon)&&tabs.length>2;
  return <nav className="wood-tabs" data-icon-tabs={iconTabs||undefined} aria-label={label}>
    {tabs.map(tab => (
      <button key={tab.id} type="button" data-timber-surface="button" data-timber-tab=""
        data-timber-selection="leaf" aria-label={tab.name} data-hint={iconTabs?tab.name:undefined} aria-pressed={value===tab.id}
        onClick={()=>onChange(tab.id)}>
        {tab.icon&&<GameIcon name={tab.icon} size={27}/>}
        <span>{tab.name}</span>
      </button>
    ))}
  </nav>;
}
export function WoodHeading({title,icon,onClose,closeLabel='关闭窗口',children}:{title:string;icon?:ArtIconName;onClose?:()=>void;closeLabel?:string;children?:ReactNode}){
  return <TimberHeading className="wood-heading">{icon&&<GameIcon name={icon} size={32}/>}<h2>{title}</h2>{children}{onClose&&<button type="button" className="wood-close" aria-label={closeLabel} onClick={onClose}>×</button>}</TimberHeading>;
}
export function Pager({page,pages,onChange,label='物品分页'}:{page:number;pages:number;onChange:(page:number)=>void;label?:string}){
  if(pages<=1)return null;
  return <nav className="wood-pager" aria-label={label}><button type="button" aria-label="上一页" disabled={page===0} onClick={()=>onChange(page-1)}>‹</button><span>{page+1}/{pages}</span><button type="button" aria-label="下一页" disabled={page+1>=pages} onClick={()=>onChange(page+1)}>›</button></nav>;
}
/** Local selection only. Quantities, eligibility and commits belong to the runtime snapshot. */
export function ItemBrowser<T extends MenuItem>({items,categories,renderDetail,label,empty='暂无物品',pageSize=8,tools,showNames=false,onItemPointerDown,canDragItem,companion,initialId}:{
  items:readonly T[];categories?:readonly MenuTab[];renderDetail:(item:T)=>ReactNode;label:string;empty?:string;pageSize?:number;tools?:ReactNode;showNames?:boolean;
  initialId?:string;
  companion?:(selected:T|undefined,select:(item?:T)=>void)=>ReactNode;
  onItemPointerDown?:(event:PointerEvent<HTMLElement>,item:T)=>void;canDragItem?:(item:T)=>boolean;
}){
  const [category,setCategory]=useState('all');
  // The atlas can have a visible page without an open place card.
  const [openedId,openItem]=useState<string>();
  const [selection,setSelection]=useState(()=>({id:initialId??items[0]?.id??'',index:0}));
  pageSize=usePageCapacity(pageSize);
  const filtered=items.filter(item=>category==='all'||item.category===category);
  const retained=filtered.findIndex(item=>item.id===selection.id);
  const index=retained>=0?retained:Math.min(selection.index,Math.max(0,filtered.length-1));
  const selected=filtered[index],selectedId=selected?.id??'';
  const pages=Math.max(1,Math.ceil(filtered.length/pageSize));
  // Keep nearby places together if the final page would have only one entry.
  const orphan=companion&&pages>1&&filtered.length%pageSize===1;
  const pageStart=(page:number)=>page*pageSize-(orphan&&page===pages-1?Math.floor(pageSize/4):0);
  const current=index>=pageStart(pages-1)?pages-1:Math.floor(index/pageSize);
  const shown=filtered.slice(pageStart(current),pageStart(current+1));
  // Keep the item as the page anchor. If it is removed, retain its nearest remaining position.
  useEffect(()=>{setSelection(previous=>previous.id===selectedId&&previous.index===index?previous:{id:selectedId,index});},[selectedId,index,selection.id,selection.index]);
  const active=companion&&openedId!==selectedId?undefined:selected;
  const detail=active&&<section key={active.id} className="wood-detail" aria-label="选中详情">{renderDetail(active)}</section>;
  const browser=<section className="item-browser" aria-label={label}>
    {(categories||tools)&&<div className="browser-toolbar">{categories&&<IconTabs tabs={categories} value={category} label={`${label}分类`} onChange={id=>{openItem(undefined);setCategory(id);setSelection({id:'',index:0});}}/>}{tools}</div>}
    <div className="browser-body">
      <div className="browser-catalog"><div className="browser-slots" role="group" aria-label={`${label}图标`}>
        {shown.map((item,offset)=>{
          const draggable=!!onItemPointerDown&&(!canDragItem||canDragItem(item));
          const hint=showNames&&(!item.caption||item.caption===item.name)&&!draggable?undefined:
            item.name+(item.quantity!==undefined?' × '+item.quantity:'')+(item.badge?' · '+item.badge:'')+(draggable?' · 按住拖到场景':'');
          return <button type="button" className={'wood-slot'+(item.muted?' is-muted':'')+(draggable?' is-draggable':'')} key={item.id} data-timber-surface="slot" data-timber-seed={item.id} data-timber-selection="leaf" aria-pressed={active?.id===item.id} aria-label={item.name+(item.quantity!==undefined?`，${item.quantity}份`:'')+(item.badge?`，${item.badge}`:'')} data-hint={hint} onPointerDown={event=>{if(draggable)onItemPointerDown?.(event,item);}} onClick={()=>{if(companion)openItem(item.id);setSelection({id:item.id,index:pageStart(current)+offset});}}>
          <GameIcon name={item.icon} size={showNames?36:60}/>{showNames&&<span className="slot-name">{item.caption??item.name}</span>}{item.quantity!==undefined&&<strong className="slot-quantity">{item.quantity}</strong>}{item.badge&&<span className="slot-badge">{item.badge}</span>}
        </button>;
        })}
        {shown.length>0&&Array.from({length:pageSize-shown.length},(_,i)=><div className="wood-slot empty-slot" key={`empty-${i}`} aria-hidden="true"/>)}
        {!shown.length&&<p className="wood-empty">{empty}</p>}
      </div>
      <Pager page={current} pages={pages} onChange={next=>{openItem(undefined);const index=pageStart(next);setSelection({id:filtered[index]?.id??'',index});}}/>
      </div>
      {!companion&&detail}
    </div>
  </section>;
  if(!companion||!selected)return browser;
  return <div className="browser-pair" data-ui-grid="content">
    {companion(active,item=>{
      openItem(item?.id);
      if(!item)return;
      // Selecting a landmark off the current page reveals its catalog entry, too.
      const inFilter=filtered.findIndex(value=>value.id===item.id);
      if(inFilter<0)setCategory(item.category??'all');
      setSelection({id:item.id,index:Math.max(0,inFilter)});
    })}
    {browser}
    {detail}
  </div>;
}
export function ItemHeading({name,icon,subtitle}:{name:string;icon:ArtIconName|null;subtitle?:ReactNode}){
  return <div className="wood-item-heading"><GameIcon name={icon} size={46}/><div><h3>{name}</h3>{subtitle&&<small>{subtitle}</small>}</div></div>;
}
export function MenuAction({icon,children,disabled,onClick,secondary=false,label}:{icon?:ArtIconName;children:ReactNode;disabled?:boolean;onClick:()=>void;secondary?:boolean;label?:string}){
  return <TimberButton aria-label={label} emphasis={secondary?'quiet':'normal'} className={secondary?'wood-action secondary':'wood-action'} disabled={disabled} onClick={onClick}>{icon&&<GameIcon name={icon} size={25}/>}<span>{children}</span></TimberButton>;
}
export type MaterialCount={name:string;available?:number;quantity:number;icon?:ArtIconName};
export function materialIcon(name:string):ArtIconName{
  return /五金|铁件/.test(name)?'hardware-kit':/帆布|布面/.test(name)?'canvas-roll':/碎柴/.test(name)?'scrap-fuel':/中小料|枝/.test(name)?'branch':/菌/.test(name)?'mushroom':/盐/.test(name)?'cooking-salt':/米/.test(name)?'rice':/燕麦/.test(name)?'oats':/豆/.test(name)?'beans':'wood-log';
}
export function MaterialCounts({items}:{items:readonly MaterialCount[]}){
  return <div className="wood-materials" role="group" aria-label="所需材料" data-ui-grid="row">
    {items.map((item,i)=>{
      const missing=item.available!==undefined&&item.available<item.quantity;
      const hint=item.name+' · '+(item.available===undefined?'':'现有 '+item.available+'，')+'需要 '+item.quantity;
      return <TimberButton key={item.name+'-'+i} emphasis="quiet" className={missing?'is-missing':undefined}
        data-hint={hint} data-help="" aria-label={hint} aria-expanded={false}>
        <GameIcon name={item.icon??materialIcon(item.name)} size={28}/>
        <span>{missing&&'缺 '}{item.available===undefined?'×'+item.quantity:item.available+'/'+item.quantity}</span>
      </TimberButton>;
    })}
  </div>;
}
export function QuantityControl({value,max,onChange,min=1}:{value:number;max:number;onChange:(value:number)=>void;min?:number}){
  return <div className="wood-quantity" aria-label="操作数量"><button type="button" aria-label="减少数量" disabled={value<=min} onClick={()=>onChange(value-1)}>−</button><output aria-label="当前数量">{value}</output><button type="button" aria-label="增加数量" disabled={value>=max} onClick={()=>onChange(value+1)}>＋</button></div>;
}
export function TextPages({text,label='说明',size=90}:{text:string;label?:string;size?:number}){
  const [page,setPage]=useState(0);
  const parts=useMemo(()=>readingPages(text,size),[text,size]);
  const current=Math.min(page,parts.length-1);
  return <div className="wood-text-pages"><p>{parts[current]}</p><Pager page={current} pages={parts.length} onChange={setPage} label={label}/></div>;
}
export function ItemNotes({text,children}:{text:string;children:ReactNode}){
  return <>{text.trim()&&<Help className="wood-info" label="物品说明" text={text.trim()}/>}{children}</>;
}
