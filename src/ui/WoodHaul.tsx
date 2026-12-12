import {useState} from 'react';
import type {Runtime,Snapshot} from '../app/runtime.ts';
import type {CarryingSnapshot} from '../domain/carrying.ts';
import {GameIcon} from './GameIcon.tsx';
import {SceneAction} from './SceneActions.tsx';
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
  return <div className="scene-summary haul-collect" data-ui-grid="row">
    <p>{loaded?'先把随身材料全部送回原木架，再运这一批。':'自动收运整批。原木逐根拖，中小料和碎柴打捆。'}</p>
    <SceneAction icon="log-rack" onClick={()=>onStart(lot.batchId)}>分趟运回</SceneAction>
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

export function ForestryProgress({active,onStop}:{active:NonNullable<Snapshot['forestry']['active']>;onStop:()=>void}){
  return <aside className="active-work haul-progress" aria-label="当前林业动作">
    <div>
      <strong>{active.stepLabel}</strong>
      <div className="work-progress" role="progressbar" aria-label={active.stepLabel}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(active.progress*100)}>
        <span style={{width:`${active.progress*100}%`}}/>
      </div>
    </div>
    {active.phase==='chopping'&&<SceneAction emphasis="quiet" onClick={onStop}>停止挥斧</SceneAction>}
  </aside>;
}

export function TreeWork({snapshot,runtime}:{snapshot:Snapshot;runtime:Runtime|null}){
  const {forestry,carrying,food,moving}=snapshot;
  const tree=forestry.selectedTree;
  if(!tree)return null;
  const mayFell=tree.cost>0&&tree.status==='standing';
  const lot=tree.status==='stump'&&carrying.lots.find(item=>item.batchId===tree.batchId);
  const piles=lot?carrying.ground.filter(item=>item.batchId===lot.batchId):[];
  return <div className="tree-work scene-stack" data-ui-grid="content">
    <div className="tree-facts" data-ui-grid="row">
      <span>{lot?'分堆完毕 · 待入库':tree.statusLabel}</span><span>距你 {tree.distance.toFixed(1)} 米</span>
    </div>
    {mayFell&&<>
      <div className="haul-batch" data-ui-grid="row">
        <strong>预计出料</strong><span>耗 {tree.cost} 点 · 可用 {forestry.points.available} 点</span>
      </div>
      <WoodCounts label="预计出料" counts={{wood:tree.yield,branch:tree.branches,scrap:tree.scraps}}/>
      <p className="wood-note">树倒后自动去枝、截段，分堆放好。细枝和叶子留在林里。</p>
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
      {!tree.canChop&&(tree.near||!tree.canApproach)&&tree.reason&&<p className="action-reason">{tree.reason}</p>}
      {mayFell&&!food.heavyWork&&!tree.near&&<p className="action-reason">今天先采菌拾枝。吃顿正餐，明早就能干重活了。</p>}
      {tree.canApproach&&!tree.near&&<SceneAction icon="approach" onClick={()=>runtime?.approachSelected()}>{moving?'正在走近…':'走近'}</SceneAction>}
      {mayFell&&tree.near&&<SceneAction icon="axe" disabled={!tree.canChop||!food.heavyWork} onClick={()=>runtime?.chopSelected()}>砍树</SceneAction>}
    </>}
  </div>;
}
