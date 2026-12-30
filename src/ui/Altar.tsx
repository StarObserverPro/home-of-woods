import {useEffect,useState} from 'react';
import {ALTAR_LAYOUT,ALTAR_SITE,LETTERS} from '../content/altar.ts';
import type {Runtime,Snapshot} from '../app/runtime.ts';
import {IconTabs} from './ItemBrowser.tsx';
import {itemIcon,ownedIcon} from './art-icons.ts';
import {SceneAction,ActionLine} from './SceneActions.tsx';
import './altar.css';

const tabs=[
  {id:ALTAR_SITE.id,name:'种子',icon:'forest-leaf'},
  {id:ALTAR_LAYOUT.basinId,name:'供盘',icon:'mushroom'},
  {id:ALTAR_LAYOUT.oracle.id,name:'回信',icon:'oracle'},
] as const;
const working={pray:'合掌祈祷',offer:'献上鲜菌',broom:'为枝扫帚祈愿',bowl:'为木碗祈愿'};

export function AltarControls({snapshot,runtime,disabled}:{
  snapshot:Snapshot;runtime:Runtime|null;disabled:boolean;
}){
  const {selected,itemOracle:{choices,targets},appearance:{activity,letter}}=snapshot;
  const [stack,setStack]=useState<string|null>(null);
  const [recipient,setRecipient]=useState<string|null>(null);
  const target=targets.find(t=>t.instanceId===recipient);
  const choice=choices.find(c=>c.key===stack)??choices[0];
  const onPlate=selected===ALTAR_LAYOUT.basinId;
  const pending=activity&&activity.phase!=='answered';
  const preview=onPlate&&!pending?choice?.itemId:undefined;
  const original=target?.definitionId;
  const matching=targets.filter(t=>t.definitionId===original);
  const label=target&&matching.length>1?target.name+' · '+(matching.indexOf(target)+1)+'/'+matching.length:target?.name;
  useEffect(()=>{
    runtime?.previewAltar(preview,original);
    return ()=>runtime?.previewAltar();
  },[runtime,preview,original]);
  const nextStack=()=>setStack(choices[(choices.indexOf(choice)+1)%choices.length].key);
  const nextTarget=()=>setRecipient(targets[(target?targets.indexOf(target):-1)+1]?.instanceId??null);
  const message=letter?LETTERS[letter].message:null;
  if(pending)return <section className="scene-stack altar-controls" data-ui-grid-root="module" data-ui-grid="content" aria-label="祭坛仪式">
    <ActionLine title={working[activity.kind]} icon={activity.kind==='pray'?'forest-leaf':'mushroom'}
      detail={activity.kind!=='pray'?'现在收回，鲜菌还在。':undefined}>
      <SceneAction disabled={disabled} emphasis="quiet" onClick={()=>runtime?.cancelAction()}>{activity.kind==='pray'?'停下':'收回'}</SceneAction>
    </ActionLine>
    <progress aria-label="祈愿进度" value={activity.progress} max={1}/>
    {snapshot.workshop.speed===0&&<SceneAction icon="play" onClick={()=>runtime?.setClockSpeed(1)}>继续计时</SceneAction>}
  </section>;
  return <section className="scene-stack altar-controls" data-ui-grid-root="module" data-ui-grid="content" aria-label="祈祷与供奉">
    <IconTabs tabs={tabs} label="祭坛" value={selected!} onChange={id=>runtime?.select(id)}/>
    {onPlate?<>
      {choices.length?<ActionLine icon={itemIcon(choice.itemId)??'mushroom'} title={choice.name}
        detail={choice.quality+' · '+choice.location+' '+choice.quantity+' 份'}>
        {choices.length>1&&<SceneAction disabled={disabled} emphasis="quiet" onClick={nextStack}>换一份</SceneAction>}
      </ActionLine>:<ActionLine icon="mushroom" title="缺 1 份鲜菌" detail="去松树或栎树下找找。">
        <SceneAction onClick={()=>runtime?.select(ALTAR_SITE.id)}>去祈祷</SceneAction>
      </ActionLine>}
      {!!choices.length&&<>
        <ActionLine icon={target?ownedIcon(target.definitionId,target.rarityId)??'oracle':'blueprint'} title={label??'求木墩图纸'}
          detail={target?(target.hasTrait?'这件已经得到过回应。':target.reason||target.riteName):'有机会得到暖木墩或稳木墩图纸。没有新图纸也会消耗供品。'}>
          {!!targets.length&&<SceneAction disabled={disabled} emphasis="quiet" onClick={nextTarget}>{target?'换一个':'为物祈愿'}</SceneAction>}
        </ActionLine>
        <SceneAction icon="altar" disabled={disabled||!!target&&!target.canStart}
          onClick={()=>target?runtime?.offerItemOracle(target.instanceId,target.riteId,choice.key):runtime?.offer(choice.key)}>
          献上{choice.name} × 1
        </SceneAction>
      </>}
    </>:selected===ALTAR_LAYOUT.oracle.id?<>
      <p className="altar-letter">{message??'祈祷或献上鲜菌后，回信会留在这里。'}</p>
    </>:<>
      {message&&<p className="altar-letter" role="status">{message}</p>}
      <div className="scene-pair" data-ui-grid="row">
        <SceneAction disabled={disabled} icon="forest-leaf" onClick={()=>runtime?.ritual('prayer')}>合掌祈祷</SceneAction>
        <SceneAction disabled={disabled} icon="mushroom" emphasis="quiet" onClick={()=>runtime?.select(ALTAR_LAYOUT.basinId)}>选供品</SceneAction>
      </div>
      {!choices.length&&<p className="wood-note">祈祷可以空手，供奉需要 1 份鲜菌。</p>}
    </>}
  </section>;
}
