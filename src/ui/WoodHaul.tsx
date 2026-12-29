import {useEffect,useState} from 'react';
import type {Runtime,Snapshot} from '../app/runtime.ts';
import type {CarryingSnapshot} from '../domain/carrying.ts';
import {GameIcon} from './GameIcon.tsx';
import {SceneAction} from './SceneActions.tsx';
import {TimberButton} from './timber/components.tsx';
import './wood-haul.css';

type Lot=CarryingSnapshot['lots'][number];
type StartHaul=(batchId:string)=>void;
const materials=[
  {key:'wood',icon:'wood-log',name:'原木',itemId:'wood'},
  {key:'branch',icon:'branch',name:'中小料',itemId:'branch'},
  {key:'scrap',icon:'scrap-fuel',name:'碎柴',itemId:'scrap-fuel'},
] as const;

/** Keep the same order before felling, when sorting at the stump and after unloading. */
export function WoodCounts({counts,label}:{counts:CarryingSnapshot['stock'];label:string}){
  return <div className="haul-counts" role="group" aria-label={label} data-ui-grid="row">
    {materials.map(({key,name,icon})=><span key={key}>
      <GameIcon name={icon} size={32}/><span>{name}<strong>{counts[key]}</strong></span>
    </span>)}
  </div>;
}

export function CollectLot({lot,view,onStart}:{lot:Lot;view:CarryingSnapshot;onStart:StartHaul}){
  if(view.haul)return null;
  const loaded=view.items.some(item=>item.batchId!==lot.batchId);
  return <div className={loaded?'scene-summary haul-collect':'scene-stack haul-collect'} data-ui-grid="row">
    {loaded&&<p>先送回随身材料，再运这批。</p>}
    <SceneAction icon="log-rack" data-hint="整批送回原木架" aria-description="整批送回原木架" onClick={()=>onStart(lot.batchId)}>分趟运回</SceneAction>
  </div>;
}

/** Remains available at the rack or in the pack after a break, including a reload. */
export function PendingLoads({view,onStart}:{view:CarryingSnapshot;onStart:StartHaul}){
  const [picked,setPicked]=useState('');
  const lot=view.lots.find(item=>item.batchId===picked)??view.lots[0];
  if(!lot||view.haul)return null;
  const describe=(item:Lot)=>`原木 ${item.wood} · 中小料 ${item.branch} · 碎柴 ${item.scrap}`;
  return <section className="haul-pending" aria-label="待运木料" data-ui-grid="content">
    {view.lots.length===1?<div className="haul-batch" data-ui-grid="row"><strong>待运</strong><span>{describe(lot)}</span></div>:
      <label className="haul-batch" data-ui-grid="row">待运
        <select aria-label="选择待运木料" value={lot.batchId} onChange={event=>setPicked(event.target.value)}>
          {view.lots.map(item=><option key={item.batchId} value={item.batchId}>
            {Math.round(item.distance)} 米 · {describe(item)}
          </option>)}
        </select>
      </label>}
    <CollectLot lot={lot} view={view} onStart={onStart}/>
  </section>;
}

export function HaulProgress({view,onStop}:{view:CarryingSnapshot;onStop:()=>void}){
  const active=view.haul;
  if(!active)return null;
  return <aside className="active-work haul-progress" aria-label="自动收运">
    <div role="status"><strong>{active.label}</strong><span>待入库 {active.remaining} 份</span></div>
    <SceneAction icon="pause" emphasis="quiet" onClick={onStop}>暂停收运</SceneAction>
  </aside>;
}

type ForestAction=NonNullable<Snapshot['forestry']['active']>;
type Cut=NonNullable<ForestAction['prompt']>;
const cuts={notch:'落斧',saw:'下锯'} as const;

function BowSawIcon(){
  return <svg aria-hidden="true" width="28" height="28" viewBox="0 0 36 36">
    <g transform="rotate(-22 18 18)" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 24V15Q4 9 11 9H24Q30 9 31 15L32 24" stroke="#9f492c" strokeWidth="4" fill="none"/>
      <path d="M3 19V15Q3 8 11 8H24Q30 8 31 14" stroke="#edab64" strokeWidth="1.6" fill="none"/>
      <path d="M3 15V22" stroke="#89532e" strokeWidth="5"/>
      <path d="M2 15V21" stroke="#dda167" strokeWidth="1.5"/>
      <path d="M4 23H32V27l-2 -2-2 2-2-2-2 2-2-2-2 2-2-2-2 2-2-2-2 2-2-2-2 2-2-2-2 2Z" fill="#e7e6d6"/>
      <circle cx="4" cy="23" r="1.7" fill="#f3c384"/><circle cx="32" cy="23" r="1.7" fill="#f3c384"/>
    </g>
  </svg>;
}

/** The scene projects the current cut. Each prompt owns one discrete input, never a repeat timer. */
export function FellingCue({prompt,runtime}:{prompt:Cut;runtime:Pick<Runtime,'confirmFelling'>}){
  useEffect(()=>{
    const key=(event:KeyboardEvent)=>{
      if(event.code!=='KeyE'||event.defaultPrevented||event.isComposing||event.ctrlKey||event.altKey||event.metaKey||event.shiftKey||
        event.target instanceof Element&&event.target.closest('input,textarea,select,[contenteditable],dialog'))return;
      event.preventDefault();
      event.stopPropagation();
      if(!event.repeat)runtime.confirmFelling(prompt);
    };
    document.addEventListener('keydown',key,true);
    return()=>document.removeEventListener('keydown',key,true);
  },[runtime,prompt]);
  return <TimberButton className="felling-cue" data-felling-prompt={prompt} aria-label={cuts[prompt]}
    onPointerDown={event=>event.stopPropagation()} onClick={event=>{event.stopPropagation();runtime.confirmFelling(prompt);}}>
    <span className="felling-cue-label" data-timber-surface="badge">
      {prompt==='notch'?<GameIcon name="axe" size={28}/>:<BowSawIcon/>}{cuts[prompt]}
    </span>
  </TimberButton>;
}

export function ForestryProgress({active,onStop,onConfirm}:{active:ForestAction;onStop:()=>void;onConfirm:(cut:Cut)=>void}){
  const {prompt,stepLabel}=active;
  const percent=Math.floor(active.progress*100);
  return <aside className="active-work haul-progress forestry-progress" aria-label="当前林业动作" data-await-cut={prompt??undefined}>
    <div>
      <div className="forestry-status">
        <strong aria-live={prompt?'polite':'off'}>{stepLabel}</strong>
        {!prompt&&<span aria-hidden="true">{percent}%</span>}
      </div>
      <div className="work-progress" role="progressbar" aria-label="采伐与分料" aria-valuetext={stepLabel+'，'+percent+'%'}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <span style={{width:`${active.progress*100}%`}}/>
      </div>
    </div>
    {prompt&&<TimberButton key={prompt} className="scene-action felling-confirm" aria-keyshortcuts="E"
      aria-label={'从进度栏'+cuts[prompt]} onClick={()=>onConfirm(prompt)}>
      <kbd aria-hidden="true">E</kbd>{cuts[prompt]}
    </TimberButton>}
    {active.phase==='chopping'&&<SceneAction emphasis="quiet" onClick={onStop}>取消采伐</SceneAction>}
  </aside>;
}

export function TreeWork({snapshot,runtime}:{snapshot:Snapshot;runtime:Runtime|null}){
  const {forestry,carrying,food}=snapshot;
  const tree=forestry.selectedTree;
  if(!tree)return null;
  const mayFell=tree.cost>0&&tree.status==='standing';
  const plan=mayFell?tree.plan:null;
  const atStand=plan?.atStand??tree.near;
  const lot=tree.status==='stump'&&carrying.lots.find(item=>item.batchId===tree.batchId);
  const piles=lot?carrying.ground.filter(item=>item.batchId===lot.batchId):[];
  return <div className="tree-work scene-stack" data-ui-grid="content">
    <div className={plan?'tree-facts haul-batch':'tree-facts'} data-ui-grid="row">
      <span>{lot?'待入库':tree.status==='stump'?'等待补生':tree.statusLabel}</span>
      {plan&&<div className="felling-legend">
        <span aria-live="polite">{plan.count===1?'仅此倒向':`倒向 ${plan.index+1} / ${plan.count}`}</span>
      </div>}
      <span>距你 {tree.distance.toFixed(1)} 米</span>
    </div>
    {mayFell&&<>
      <div className="haul-batch" data-ui-grid="row">
        <strong>预计出料</strong><span>耗 {tree.cost} 点 · 可用 {forestry.points.available} 点</span>
      </div>
      <WoodCounts label="预计出料" counts={{wood:tree.yield,branch:tree.branches,scrap:tree.scraps}}/>
    </>}
    {lot?<section className="scene-stack" aria-label="这棵树的待运木料" data-ui-grid="content">
      <WoodCounts label="待入库" counts={lot}/>
      <CollectLot view={carrying} lot={lot} onStart={id=>runtime?.startHaul(id)}/>
      {piles.length>0&&<div className="haul-manual" aria-label="挑一堆手动搬" data-ui-grid="row">
        <span>自己搬</span>
        {materials.map(({itemId,name})=>{
          const stack=piles.find(item=>item.itemId===itemId);
          return stack&&<SceneAction key={itemId} emphasis="quiet" onClick={()=>runtime?.approachMaterial(stack.id)}>{name}</SceneAction>;
        })}
      </div>}
    </section>:<>
      {mayFell&&!tree.canChop&&(!plan||atStand||!tree.canApproach)&&tree.reason&&<p className="action-reason">{tree.reason}</p>}
      {mayFell&&!food.heavyWork&&!atStand&&tree.canApproach&&<p className="action-reason">吃顿正餐，明早可伐木。</p>}
      {mayFell&&plan&&<div className={plan.count>1?'scene-pair':'scene-stack'} data-ui-grid="row">
        {plan.count>1&&<SceneAction emphasis="quiet" onClick={()=>runtime?.cycleFallDirection()}>换个倒向</SceneAction>}
        {!atStand&&tree.canApproach?
          <SceneAction icon="approach" onClick={()=>runtime?.approachSelected()}>走近</SceneAction>:
          <SceneAction icon="axe" disabled={!tree.canChop||!atStand||!food.heavyWork} onClick={()=>runtime?.chopSelected()}>砍树</SceneAction>}
      </div>}
    </>}
  </div>;
}
