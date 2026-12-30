import {TransferQuantity,transferAmount} from './TransferQuantity.tsx';
import type {TransferAmount} from './TransferQuantity.tsx';
import {useState} from 'react';
import type {PointerEvent} from 'react';
import type {ItemTransferIntent} from '../domain/interaction-access.ts';
import {ItemBrowser,ItemHeading,MenuAction} from './ItemBrowser.tsx';
import type {WoodcraftSnapshot} from '../app/woodcraft-session.ts';
import {woodcraftItem} from '../domain/woodcraft.ts';
import {WOODCRAFT} from '../content/woodcraft.ts';
import type {CarryingSnapshot,CarryIntent} from '../domain/carrying.ts';
import './carrying.css';
import {GameIcon} from './GameIcon.tsx';
import {itemIcon} from './art-icons.ts';
import {SceneAction} from './SceneActions.tsx';
import {CollectLot,PendingLoads} from './WoodHaul.tsx';

type Actions={
  view:CarryingSnapshot;
  onChange:(intent:CarryIntent)=>void;
  onHome:()=>void;
  onApproach:(id:string)=>void;
  onStart:(batchId:string)=>void;
};
type PanelProps=Actions&{
  woodcraft:WoodcraftSnapshot;
  onWood:()=>void;
  onThrow:(key:string)=>void;
  onDragStart?:(event:PointerEvent<HTMLElement>,item:ItemTransferIntent)=>void;
};

export function CarryingSummary({view}:{view:CarryingSnapshot}){
  const mode=view.visual==='drag-log'?'牵拖原木':view.method==='bundle'?'打捆':'';
  return <div className="load-meter" data-ui-grid="row">
    <span><GameIcon size={24} name={view.visual==='drag-log'?'wood-log':view.visual==='wood-bundle'&&view.method==='bundle'?'kindling-bundle':'small-pack'}/>{mode}</span>
    <span>负重 {Number(view.weight.toFixed(1))}/{view.weightLimit}</span>
    <span>空间 {Number(view.bulk.toFixed(1))}/{view.bulkLimit}</span>
    {view.speed!==1&&<span><GameIcon name="trail-boots" size={24}/>步速 {Math.round(view.speed*100)}%</span>}
  </div>;
}

const canPlace=(item:CarryingSnapshot['items'][number])=>woodcraftItem(item.itemId)&&!item.batchId&&item.movableWood;
const takeLabel=(id:string,bundled:boolean)=>id==='wood'?'牵拖一根':bundled&&woodcraftItem(id)?'带上这捆':'拿起';

export function CarryingControls({view,woodcraft,onChange,onHome,onApproach,onStart,onWood,onThrow,onDragStart}:PanelProps){
  const [place,setPlace]=useState('pack');
  const [amount,setAmount]=useState<TransferAmount>('max');
  const bundled=view.method==='bundle';
  return <section className="carrying-panel" aria-label="随身与搬运">
    <div className="wood-actions">
      {view.visual!=='drag-log'&&<MenuAction secondary onClick={()=>onChange({kind:'method',method:bundled?'hands':'bundle'})}>
        {bundled?'改为散拿':'整理打捆'}
      </MenuAction>}
      <MenuAction icon="log-rack" disabled={view.storageNear&&!view.items.length} onClick={()=>view.storageNear?onChange({kind:'store'}):onHome()}>
        {view.storageNear?'全部存入':'走近仓库'}
      </MenuAction>
      <MenuAction icon={place==='pack'?'gather':'small-pack'} secondary onClick={()=>setPlace(place==='pack'?'ground':'pack')}>{place==='pack'?'地上材料':'随身材料'}</MenuAction>
    </div>
    {place==='pack'&&<PendingLoads view={view} onStart={onStart}/>}
    {(place==='pack'?view.items:view.ground).some(item=>item.quantity>1&&(place==='pack'||item.itemId!=='wood'))&&
      <TransferQuantity label={place==='pack'?'放下数量':'拿取数量'} value={amount} onChange={setAmount}/>}
    {place==='pack'?<ItemBrowser empty="随身没有材料" items={view.items.map(item=>({...item,id:item.key,icon:itemIcon(item.itemId,item.wood)}))} label="随身材料"
      canDragItem={canPlace} onItemPointerDown={onDragStart?(event,item)=>onDragStart(event,{kind:'material',key:item.key,name:item.name}):undefined}
      renderDetail={item=><>
        <ItemHeading name={item.name} icon={item.icon} subtitle={`${item.batchId?'待入库 · ':''}×${item.quantity}`}/>
        <div className="wood-actions">
          {view.storageNear&&<MenuAction onClick={()=>onChange({kind:'store',key:item.key})}>存入营地</MenuAction>}
          <MenuAction secondary onClick={()=>onChange({kind:'drop',key:item.key,quantity:transferAmount(amount,item.quantity)})}>放下</MenuAction>
          {canPlace(item)&&<MenuAction disabled={woodcraft.count>=WOODCRAFT.maxPieces} onClick={()=>woodcraft.near&&woodcraft.ready?onThrow(item.key):onWood()}>投放木料</MenuAction>}
        </div>
      </>}/>:<ItemBrowser empty="地上没有材料" items={view.ground.map(item=>({...item,icon:itemIcon(item.itemId,item.wood)}))} label="地上材料" renderDetail={item=>{
        const lot=view.lots.find(entry=>entry.batchId===item.batchId);
        return <>
          <ItemHeading name={item.name} icon={item.icon} subtitle={`距离 ${item.distance.toFixed(1)} 米`}/>
          <div className="wood-actions">
            <MenuAction label={item.near&&item.itemId!=='wood'?'拿起所选数量':undefined} disabled={item.near&&!!item.takeReason}
              onClick={()=>item.near?onChange({kind:'take',key:item.key,quantity:item.itemId==='wood'?1:transferAmount(amount,item.quantity)}):onApproach(item.id)}>
              {item.near?takeLabel(item.itemId,bundled):'走近'}
            </MenuAction>
          </div>
          {item.near&&item.takeReason&&<p className="wood-reason">{item.takeReason}</p>}
          {lot&&<CollectLot view={view} lot={lot} onStart={onStart}/>}
        </>;
      }}/>}
  </section>;
}

export function carryingDetails(id:string|null,view:CarryingSnapshot){
  const item=view.ground.find(s=>s.id===id);
  if(!item)return null;
  const detail=item.itemId==='wood'?'一次拖一根原木，送到原木架入库。':
    woodcraftItem(item.itemId)?'打捆能省空间。把木料送到原木架入库。':
    '在原木架旁存入营地。';
  return {title:`${item.name} × ${item.quantity}`,tag:`${item.batchId?'待入库 · ':''}距你 ${item.distance.toFixed(1)} 米`,detail};
}

export function GroundCarryControls({id,view,onChange,onApproach,onStart,onHome}:Actions&{id:string|null}){
  const item=view.ground.find(s=>s.id===id);
  if(!item)return null;
  const lot=view.lots.find(entry=>entry.batchId===item.batchId);
  const bundled=view.method==='bundle';
  return <section className="scene-stack" aria-label="搬运这堆材料">
    {lot&&<CollectLot view={view} lot={lot} onStart={onStart}/>}
    <div className="tree-actions" data-ui-grid="row">
      {item.near?<SceneAction icon={item.itemId==='wood'?'wood-log':'gather'} disabled={!!item.takeReason} title={item.takeReason}
        onClick={()=>onChange({kind:'take',key:item.key,quantity:item.itemId==='wood'?1:'max'})}>
        {takeLabel(item.itemId,bundled)}
      </SceneAction>:<SceneAction icon="approach" onClick={()=>onApproach(item.id)}>走近</SceneAction>}
      {item.near&&item.itemId!=='wood'&&woodcraftItem(item.itemId)&&view.visual!=='drag-log'&&
        <SceneAction emphasis="quiet" onClick={()=>onChange({kind:'method',method:bundled?'hands':'bundle'})}>{bundled?'改为散拿':'整理打捆'}</SceneAction>}
      {view.items.length>0&&<SceneAction emphasis="quiet" onClick={onHome}>去原木架</SceneAction>}
    </div>
    {item.near&&item.takeReason&&<p className="wood-reason">{item.takeReason}</p>}
  </section>;
}
