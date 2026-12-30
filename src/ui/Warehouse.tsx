import {Help} from './Hints.tsx';
import {WoodStock} from './WoodStock.tsx';
import {TransferQuantity,transferAmount} from './TransferQuantity.tsx';
import type {TransferAmount} from './TransferQuantity.tsx';
import {ItemBrowser,IconTabs,WoodHeading,ItemHeading,ItemNotes,MenuAction} from './ItemBrowser.tsx';
import {useEffect,useRef,useState} from 'react';
import type {ReactNode,PointerEvent} from 'react';
import type {WarehouseView} from '../domain/warehouse-view.ts';
import type {ItemTransferIntent} from '../domain/interaction-access.ts';
import type {WoodcraftSnapshot} from '../app/woodcraft-session.ts';
import {woodcraftItem} from '../domain/woodcraft.ts';
import {WOODCRAFT} from '../content/woodcraft.ts';
import {GameIcon} from './GameIcon.tsx';
import {itemIcon} from './art-icons.ts';
import type {ArtIconName} from './art-icons.ts';
import './warehouse.css';

const TABS:{id:string;name:string;icon:ArtIconName}[]=[{id:'carrying',name:'随身',icon:'small-pack'},{id:'all',name:'营地',icon:'log-rack'},{id:'furniture',name:'家具',icon:'stump-seat'},{id:'blueprints',name:'图纸',icon:'blueprint'},{id:'wardrobe',name:'穿戴',icon:'wardrobe'},{id:'ground',name:'木料堆',icon:'wood-log'}];
const help:Record<string,string>={
  carrying:'打捆省空间，不减重量。新伐的木料送到原木架入库后才能用。',
  all:'在原木架旁取料。原木一次拖一根。可投放的木料能直接拖进围框。',
  furniture:'按住家具拖到场景里摆放，也能把摆好的家具拖回仓库。',
  blueprints:'◇ 表示暂无可用图纸。副本有次数限制，学会后可反复使用。',
  wardrobe:'整套换装后仍能单独换一件。换下的衣物留在衣箱里。',
  ground:'在围框旁投放木料。等木料落稳，可以直接拖回仓库。',
};
export function Warehouse({open,view,woodcraft,onClose,onApproach,onFocus,onThrow,onCollect,onDragStart,dragging,notice,furniture,blueprints,wardrobe,carrying,carrySummary,storageNear,onWithdraw,onApproachStore,onCollectAll}:{
  open:boolean;view:WarehouseView;woodcraft:WoodcraftSnapshot;onClose:()=>void;onApproach:()=>void;onFocus:()=>void;
  onThrow:(key:string)=>void;onCollect:(id:string)=>void;onDragStart:(event:PointerEvent<HTMLElement>,item:ItemTransferIntent)=>void;
  dragging:boolean;notice:string;furniture:ReactNode;blueprints:ReactNode;wardrobe:(back:()=>void)=>ReactNode;carrying:ReactNode;carrySummary:ReactNode;
  onCollectAll:()=>void;storageNear:boolean;onWithdraw:(key:string,quantity:number|'max')=>void;onApproachStore:()=>void;
}) {
  const panel=useRef<HTMLElement>(null),closeRef=useRef(onClose);closeRef.current=onClose;
  const [amount,setAmount]=useState<TransferAmount>('max');
  const [category,setCategory]=useState('carrying'),[materialFilter,setMaterialFilter]=useState('all');
  useEffect(()=>{if(!open)return;const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();closeRef.current();}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[open]);
  const items=view.items.filter(i=>i.quantity>0&&(materialFilter==='all'||i.category===materialFilter)).map(item=>({...item,id:item.key,icon:itemIcon(item.itemId,item.wood),badge:item.qualityName}));
  if(!open)return null;
  return <aside ref={panel} tabIndex={-1} role="dialog" aria-modal="false" className={'warehouse-dialog warehouse-dock'+(dragging?' is-dragging':'')} aria-label="物品与仓库" data-transfer-target="warehouse">
    <WoodHeading title={'物品 · '+TABS.find(tab=>tab.id===category)?.name} icon="inventory" onClose={onClose} closeLabel="关闭仓库">
      <Help label="物品帮助" text={help[category]}/>
    </WoodHeading>
    <IconTabs tabs={TABS} value={category} onChange={setCategory} label="物品位置"/>
    {category==='carrying'&&<><div className="warehouse-carry-summary">{carrySummary}</div>{carrying}</>}
    {category==='all'&&<div className="warehouse-tools">{items.some(item=>item.recognized&&item.itemId!=='wood'&&item.quantity>1)&&<TransferQuantity label="取出数量" value={amount} onChange={setAmount}/>}<select aria-label="材料分类" value={materialFilter} onChange={e=>setMaterialFilter(e.target.value)}><option value="all">全部类别</option>{view.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
    {category==='all'&&<ItemBrowser items={items} label="营地材料" canDragItem={item=>!!item.movableWood} onItemPointerDown={(event,item)=>onDragStart(event,{kind:'material',key:item.key,name:item.name})} renderDetail={item=><>
      <ItemHeading name={item.name} icon={item.icon} subtitle={`${item.qualityName} · ${item.quantity} 份`}/>
      <ItemNotes text={`${item.description} ${item.specification??''} ${item.uses.join('、')}`}><div className="wood-actions">
      {item.recognized&&<MenuAction icon={item.itemId==='wood'?'wood-log':'small-pack'} onClick={()=>storageNear?onWithdraw(item.key,item.itemId==='wood'?1:transferAmount(amount,item.quantity)):onApproachStore()}>{storageNear?(item.itemId==='wood'?'牵拖一根':'取出'):'走近取出'}</MenuAction>}
      {woodcraftItem(item.itemId)&&<MenuAction icon={item.icon??undefined} disabled={woodcraft.near&&(!item.movableWood||!woodcraft.ready||woodcraft.count>=WOODCRAFT.maxPieces)} onClick={()=>woodcraft.near?onThrow(item.key):onApproach()}>{woodcraft.near?'投放 1 份':'走近木料堆'}</MenuAction>}
      </div></ItemNotes>
    </>}/>}
    {category==='ground'&&<div className="wood-pile-toolbar">
      <WoodStock view={woodcraft}/>
      {woodcraft.items.length>0&&<MenuAction disabled={woodcraft.near&&!woodcraft.ready} onClick={()=>woodcraft.near?onCollectAll():onApproach()}>
        {woodcraft.near?'全部收回仓库':'走近木料堆'}
      </MenuAction>}
    </div>}
    {category==='ground'&&<ItemBrowser empty="木料堆是空的" items={woodcraft.items.map(item=>({...item,icon:itemIcon(item.itemId,item.wood),quantity:1,badge:item.queued?'待落稳':undefined}))} label="木料堆材料" canDragItem={()=>woodcraft.near&&woodcraft.ready} onItemPointerDown={(event,item)=>onDragStart(event,{kind:'loose-wood',id:item.id,name:item.name})} renderDetail={item=><>
      <ItemHeading name={item.name} icon={item.icon} subtitle={item.queued?'待落稳':undefined}/>
      {woodcraft.near&&<MenuAction disabled={!woodcraft.ready} onClick={()=>onCollect(item.id)}>收回仓库</MenuAction>}
    </>}/>}
    {category==='furniture'&&furniture}{category==='blueprints'&&blueprints}{category==='wardrobe'&&wardrobe(()=>setCategory('carrying'))}
    {(notice||category==='ground'&&woodcraft.loading)&&<footer className="wood-status" role="status" aria-live="polite">{notice||'正在准备木料堆…'}</footer>}
  </aside>;
}
