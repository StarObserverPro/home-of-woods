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
import {TimberButton} from './timber/components.tsx';

const symbols:Record<string,ArtIconName>={
  tent:'tent',cabin:'cabin',[WORKBENCH.id]:'workbench',[WORKBENCH_STOOL.id]:'stump-seat',
  [CAMP_PROPS.fire.id]:'campfire',[CAMP_PROPS.logs.id]:'log-rack',[WOODCRAFT.id]:'wood-log',
  [CAMP_PROPS.dryer.id]:'drying-rack',[CAMP_PROPS.altar.id]:'altar',[ALTAR_LAYOUT.oracle.id]:'oracle',[ALTAR_LAYOUT.basinId]:'mushroom',
  [CAMP_VISITOR.id]:'trade',[RIDGE_NEIGHBOUR.id]:'small-pack',[CREEK_BRIDGE.id]:'repair',
};

type HeadingProps={
  snapshot:Snapshot;name:string;tag:string;page:string;onPage:(page:string)=>void;onClose:()=>void;
  owned?:Snapshot['workshop']['items'][number];tree:boolean;
};

export function TargetHeading({snapshot,name,tag,page,onPage,onClose,owned,tree}:HeadingProps){
  const id=snapshot.selected!;
  const neighbour=id===RIDGE_NEIGHBOUR.id,merchant=id===CAMP_VISITOR.id;
  const upgrades=!isAltar(id)&&id!==CREEK_BRIDGE.id&&!!(snapshot.workshop.upgradeOptions.length||snapshot.workshop.upgrade);
  const ground=snapshot.carrying.ground.find(item=>item.id===id);
  const symbol=ground?itemIcon(ground.itemId):owned?ownedIcon(owned.definitionId,itemRarity(owned).id):symbols[id]??
    (tree?'forest-leaf':snapshot.gathering.selectedTarget?'gather':'inventory');
  const neighbourState=snapshot.neighbour;
  const subtitle=neighbour?neighbourState.status+(neighbourState.clockReason?' · 暂不能加速':''):merchant?'':tree||snapshot.gathering.selectedTarget?'':tag;
  return <>
    <div className="target-top">
      {symbol&&<GameIcon name={symbol} size={44}/>}
      <div className="target-name">
        <h2 className={owned?'rarity-name':undefined} data-rarity={owned?itemRarity(owned).id:undefined}
          style={owned?rarityStyle(owned):undefined}>{name}</h2>
        {subtitle&&<small>{subtitle}</small>}
      </div>
      {!neighbour&&!merchant&&!upgrades&&<TimberButton className="target-info" emphasis="quiet"
        aria-label={page==='info'?'返回操作':'说明'} aria-pressed={page==='info'} onClick={()=>onPage(page==='info'?'use':'info')}>
        {page==='info'?'返回':<GameIcon name="read" size={26}/>}
      </TimberButton>}
      <button aria-label="关闭目标详情" onClick={onClose}>×</button>
    </div>
    {!neighbour&&!merchant&&upgrades&&<IconTabs label="目标操作" tabs={[
      {id:'use',name:'使用',icon:'craft'},{id:'upgrade',name:'改造',icon:'repair'},{id:'info',name:'说明',icon:'read'}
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
      <p>{view.visual==='drag-log'?'解开牵绳，把原木滚上架。':'把随身材料分开码好，存进仓库。'}</p>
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
