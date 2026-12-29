import {useLayoutEffect,useRef,useState} from 'react';
import {boxItems,canPrint,collections,dyeIds,dyes,customizableById,garmentById,garmentFinish,prints,type Collection,type Print} from '../content/garments.ts';
import {AFFIX_TRIGGER_LIBRARY,LOW_TIER_AFFIX_CANDIDATES} from '../content/affix-vfx-library.ts';
import {rarityDefinition} from '../content/rarities.ts';
import {STARTER_WEAR} from '../content/wardrobe.ts';
import type {WardrobeIntent,WardrobeView} from '../domain/wardrobe.ts';
import {slotIcon} from './art-icons.ts';
import {GameIcon} from './GameIcon.tsx';
import {TimberButton as Button} from './timber/components.tsx';
import './field-wardrobe.css';

const views={front:'正面',side:'侧面',back:'背面',detail:'近看'};
const pages={dress:'换装',color:'染织',work:'做工'};
type Look=keyof typeof views;
type Props={onBack:()=>void;onClose:()=>void;view:WardrobeView;onChange:(intent:WardrobeIntent)=>void;onView:(side:Look|null,w:number,h:number)=>void};
export function Wardrobe({view,onChange,onView,onBack,onClose}:Props){
  const [index,select]=useState(0),[look,turn]=useState<Look>('front'),[page,setPage]=useState<keyof typeof pages>('dress');
  const root=useRef<HTMLDivElement>(null),preview=useRef(onView);
  preview.current=onView;
  useLayoutEffect(()=>{
    const panel=root.current?.closest('aside');
    if(!panel)return;
    let last=-1;
    const sync=()=>{
      const rect=panel.getBoundingClientRect();
      const edge=rect.left<window.innerWidth*.16?rect.top:rect.left;
      if(last===edge)return;
      last=edge;preview.current(look,rect.left,rect.top);
    };
    const observer=new ResizeObserver(sync);
    observer.observe(panel);window.addEventListener('resize',sync);sync();
    return ()=>{observer.disconnect();window.removeEventListener('resize',sync);};
  },[look]);
  useLayoutEffect(()=>()=>preview.current(null,0,0),[]);
  const slot=view.slots[index],item=slot.equipped,pattern=item&&customizableById.get(item.definitionId);
  const options=[...slot.available,...boxItems.filter(entry=>entry.slotId===slot.slotId&&entry.definitionId!==item?.definitionId
    &&!slot.available.some(candidate=>candidate.definitionId===entry.definitionId))];
  const rarity=item&&rarityDefinition(item.rarityId),finish=item&&garmentFinish(item.rarityId);
  const active=pattern&&!(page==='work'&&pattern.style==='starter')?page:'dress';
  const affixes=LOW_TIER_AFFIX_CANDIDATES.filter(a=>item?.traits.includes(a.id));
  const wearing=(style:Collection)=>view.slots.every(({equipped})=>style==='starter'?
    STARTER_WEAR.some(s=>s.definitionId===equipped?.definitionId):equipped&&garmentById.get(equipped.definitionId)?.style===style);
  return <div className="field-wardrobe" data-ui-grid-root="module" ref={root}>
    <div data-ui-grid="row" className="wardrobe-view" role="group" aria-label="试穿视角">
      <Button className="wardrobe-return" aria-label="返回物品" onClick={onBack}>物品</Button>
      {(Object.keys(views) as Look[]).map(key=>
      <Button key={key} emphasis="quiet" aria-pressed={look===key} onClick={()=>turn(key)}>{views[key]}</Button>)}
      <Button className="wardrobe-return" aria-label="关闭衣柜" onClick={onClose}>×</Button>
    </div>
    <div data-ui-grid="row" role="group" aria-label="整套换装">{(Object.keys(collections) as Collection[]).map(style=>
      <Button key={style} data-timber-selection="leaf" aria-pressed={wearing(style)} onClick={()=>{onChange({kind:'outfit',style});setPage('dress');}}>{collections[style]}</Button>)}</div>
    <div data-ui-grid="content" role="group" aria-label="穿戴位置">{view.slots.map((s,i)=>
      <Button key={s.slotId} data-timber-selection="leaf" aria-pressed={index===i} aria-label={s.label} data-hint={s.label+' · '+(s.equipped?.name??'未穿戴')} onClick={()=>{select(i);setPage('dress');}}>
        <GameIcon name={slotIcon(s.slotId)} size={28}/><span className="touch-name">{s.label}</span></Button>)}</div>
    <div data-ui-grid="row" className="garment-name"><strong>{item?.name??slot.label+' · 未穿戴'}</strong>
      {rarity&&<span style={{color:rarity.color}}>{rarity.name}</span>}
      {pattern&&item&&<span>{dyes[item.dye].name}{canPrint(pattern.slot,pattern.style)&&' · '+prints[item.print]}</span>}</div>
    {pattern&&<div data-ui-grid="row" className={pattern.style==='starter'?'wardrobe-two':'wardrobe-three'} role="group" aria-label="整理衣物">{(Object.keys(pages) as (keyof typeof pages)[]).filter(p=>p!=='work'||pattern.style!=='starter').map(p=>
      <Button key={p} emphasis="quiet" aria-pressed={active===p} onClick={()=>setPage(p)}>{pages[p]}</Button>)}</div>}
    {active==='dress'&&<div data-ui-grid="content" className="wardrobe-two" role="group" aria-label="可换衣物">
      {options.map(entry=><Button key={'instanceId' in entry?entry.instanceId:entry.definitionId}
        onClick={()=>onChange('instanceId' in entry?{kind:'equip',slotId:slot.slotId,instanceId:entry.instanceId}:{kind:'take',definitionId:entry.definitionId})}>
        <i className="garment-tier" aria-hidden="true" style={{backgroundColor:rarityDefinition(entry.rarityId).color}}/>{entry.name}</Button>)}
      {item&&<Button emphasis="quiet" onClick={()=>onChange({kind:'unequip',slotId:slot.slotId})}>脱下</Button>}
    </div>}
    {item&&pattern&&active==='color'&&<>
      <div data-ui-grid="content" className="wardrobe-swatches" role="group" aria-label="布料染色">{dyeIds.map(dye=>
        <Button key={dye} aria-pressed={item.dye===dye} data-hint={dyes[dye].name} aria-label={dyes[dye].name}
          onClick={()=>onChange({kind:'dye',instanceId:item.instanceId,dye})}>
          {dye==='original'?'原色':<i className="garment-swatch" style={{backgroundColor:dyes[dye].hex}}/>}</Button>)}</div>
      {canPrint(pattern.slot,pattern.style)&&<div data-ui-grid="row" role="group" aria-label="织纹">{(Object.keys(prints) as Print[]).map(print=>
        <Button key={print} aria-pressed={item.print===print} onClick={()=>onChange({kind:'print',instanceId:item.instanceId,print})}>{prints[print]}</Button>)}</div>}
    </>}
    {item&&pattern&&finish&&active==='work'&&<>
      <p>{collections[pattern.style]} · {finish.upgrade?pattern.upgrade:'日常素款'}</p>
      {affixes.map(a=><p key={a.id} title={a.imagery}>{a.name} · {AFFIX_TRIGGER_LIBRARY.find(t=>t.id===a.triggerId)?.name}时显现</p>)}
      <div data-ui-grid="row" className="wardrobe-two">
        {finish.attachment&&<Button onClick={()=>onChange({kind:'trim',instanceId:item.instanceId,show:item.hideTrim})}>{item.hideTrim?'戴上':'收起'}{pattern.attachment}</Button>}
        {affixes.length>0&&<Button onClick={()=>onChange({kind:'effects',instanceId:item.instanceId,show:item.quiet})}>{item.quiet?'恢复':'暂停'}特效</Button>}
      </div>
    </>}
  </div>;
}
