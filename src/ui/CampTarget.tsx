import type {Snapshot} from '../app/runtime.ts';
import {CAMP_VISITOR} from '../content/characters.ts';
import {RIDGE_NEIGHBOUR} from '../content/npcs/ridge-neighbour/profile.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {WORKBENCH,WORKBENCH_STOOL} from '../content/workshop.ts';
import {WOODCRAFT} from '../content/woodcraft.ts';
import {CREEK_BRIDGE} from '../content/regions.ts';
import {ALTAR_LAYOUT,isAltar} from '../content/altar.ts';
import {ownedIcon,itemIcon} from './art-icons.ts';
import {PendingLoads,WoodCounts} from './WoodHaul.tsx';
import {WoodMilling} from './WoodMilling.tsx';
import type {ArtIconName} from './art-icons.ts';
import {GameIcon} from './GameIcon.tsx';
import {itemRarity} from '../domain/item-properties.ts';
import {rarityStyle} from './rarity.ts';
import {IconTabs} from './ItemBrowser.tsx';
import {SceneAction} from './SceneActions.tsx';
import {Help} from './Hints.tsx';

const symbols:Record<string,ArtIconName>={
  tent:'tent',cabin:'cabin',[WORKBENCH.id]:'workbench',[WORKBENCH_STOOL.id]:'stump-seat',
  [CAMP_PROPS.fire.id]:'campfire',[CAMP_PROPS.logs.id]:'log-rack',[WOODCRAFT.id]:'wood-log',
  [CAMP_PROPS.dryer.id]:'drying-rack',[CAMP_PROPS.altar.id]:'altar',[ALTAR_LAYOUT.oracle.id]:'oracle',[ALTAR_LAYOUT.basinId]:'mushroom',
  [CAMP_VISITOR.id]:'trade',[RIDGE_NEIGHBOUR.id]:'small-pack',[CREEK_BRIDGE.id]:'repair',
};

type HeadingProps={
  snapshot:Snapshot;name:string;tag:string;detail:string;page:string;onPage:(page:string)=>void;onClose:()=>void;
  owned?:Snapshot['workshop']['items'][number];tree:boolean;
};

export function TargetHeading({snapshot,name,tag,detail,page,onPage,onClose,owned,tree}:HeadingProps){
  const id=snapshot.selected!;
  const neighbour=id===RIDGE_NEIGHBOUR.id,merchant=id===CAMP_VISITOR.id;
  const upgrades=!isAltar(id)&&id!==CREEK_BRIDGE.id&&(snapshot.workshop.upgradeOptions.some(option=>option.status!=='planned')||!!snapshot.workshop.upgrade&&snapshot.workshop.upgrade.status!=='planned');
  const ground=snapshot.carrying.ground.find(item=>item.id===id);
  const leafPatch=snapshot.broom.patches.some(patch=>patch.id===id);
  const treeIcon=snapshot.forestry.selectedTree?.status==='sapling'?'sapling':'forest-leaf';
  const symbol=ground?itemIcon(ground.itemId,ground.wood):owned?ownedIcon(owned.definitionId,itemRarity(owned).id):leafPatch?'branch-broom':symbols[id]??
    (tree?treeIcon:snapshot.gathering.selectedTarget?'gather':'inventory');
  const {neighbour:guest,interaction}=snapshot;
  const showGuestStatus=guest.visible&&guest.phase!=='arriving'&&(!guest.near||guest.phase==='activity'||guest.phase==='leaving');
  const showTag=owned||ground||leafPatch||(id===CREEK_BRIDGE.id&&snapshot.workshop.job?.targetId!==id)||
    (id==='cabin'&&(snapshot.workshop.upgrades.cabin?.level??0)>0);
  const subtitle=neighbour?(showGuestStatus?guest.status:''):showTag?tag:'';
  const readingLetter=id===ALTAR_LAYOUT.oracle.id&&interaction?.near&&snapshot.appearance.letter;
  return <>
    <div className="target-top">
      {symbol&&<GameIcon name={symbol} size={44}/>}
      <div className="target-name">
        <h2 className={owned?'rarity-name':undefined} data-rarity={owned?itemRarity(owned).id:undefined}
          style={owned?rarityStyle(owned):undefined}>{name}</h2>
        {subtitle&&<small>{subtitle}</small>}
      </div>
      {detail&&detail!==subtitle&&!neighbour&&!merchant&&!readingLetter&&<Help label="说明" text={detail}/>}
      {merchant&&interaction?.near&&snapshot.merchant.parked&&<Help label="交易帮助" text="在货单里核对买卖明细，点结算才成交。只有粮袋能赊账，卖货先还粮款。"/>}
      <button aria-label="关闭目标详情" onClick={onClose}>×</button>
    </div>
    {!neighbour&&!merchant&&upgrades&&<IconTabs label="目标操作" tabs={[
      {id:'use',name:'使用',icon:'craft'},{id:'upgrade',name:'改造',icon:'repair'}
    ]} value={page} onChange={onPage}/>}
  </>;
}

export function LogRack({snapshot,onStore,onWarehouse,onWood,onStart,onMill}:{
  snapshot:Snapshot;onStore:()=>void;onWarehouse:()=>void;onWood:()=>void;
  onStart:(batchId:string)=>void;onMill:(key:string,revision:number)=>void;
}){
  const view=snapshot.carrying;
  return <section className="scene-stack haul-rack" aria-label="原木架">
    <WoodCounts counts={view.stock} label="营地已入库"/>
    {view.items.length>0&&<div className="scene-summary" data-ui-grid="row">
      <p>{view.visual==='drag-log'?'牵拖中的原木':`随身材料 · ${view.items.length} 组`}</p>
      <SceneAction icon="log-rack" onClick={onStore}>全部存入</SceneAction>
    </div>}
    <div className="scene-pair" data-ui-grid="row">
      <SceneAction icon="inventory" emphasis={view.items.length?'quiet':'normal'} onClick={onWarehouse}>打开仓库</SceneAction>
      <SceneAction icon="wood-log" emphasis="quiet" onClick={onWood}>去木料堆</SceneAction>
    </div>
    <WoodMilling view={snapshot.woodMilling} onMill={onMill}/>
    <PendingLoads view={view} onStart={onStart}/>
  </section>;
}
