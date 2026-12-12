import {useState} from 'react';
import {LOG_MILLING} from '../content/wood-milling.ts';
import type {WoodMillingSnapshot} from '../domain/wood-milling.ts';
import {SceneAction} from './SceneActions.tsx';

type Props={view?:WoodMillingSnapshot;onMill:(key:string,revision:number)=>void};
function missing(estimate:WoodMillingSnapshot['estimates'][number]){
  const {missingPanels,missingLegs,missingShorts}=estimate;
  return [missingPanels&&`${missingPanels} 块板`,missingLegs&&`${missingLegs} 根长脚料`,
    missingShorts&&`${missingShorts} 根短料`].filter(Boolean).join('、');
}
export function WoodMilling({view,onMill}:Props){
  const [open,setOpen]=useState(false);
  const [project,setProject]=useState(0);
  const [chosen,setChosen]=useState('');
  const [confirm,setConfirm]=useState<{key:string;revision:number}|null>(null);
  if(!view)return null;
  const {revision,estimates,choices,logCount}=view;
  const plan=estimates[project],index=Math.max(0,choices.findIndex(c=>c.key===chosen)),choice=choices[index];
  const {pieces,straightStock,fuel,minLengthMm,minDiameterMm}=LOG_MILLING;
  const pending=choice&&confirm?.key===choice.key&&confirm.revision===revision;
  const after=plan.after[index];
  return <div className="scene-stack haul-mill" aria-label="整件木作估料">
    <SceneAction icon="craft" emphasis="quiet" aria-expanded={open} onClick={()=>{setOpen(!open);setConfirm(null);}}>
      {open?'收起配料与开料':'配料与开料'}
    </SceneAction>
    {open&&<>
      <div className="scene-summary" data-ui-grid="row">
        <div><strong>{plan.name}</strong>
          <p>{plan.panels} 块板 · {plan.legs>0&&`${plan.legs} 根长脚料 · `}{plan.shorts} 根短料</p>
          <p aria-live="polite">{plan.sets?`架上的料约够做 ${plan.sets} 套。`:`还差 ${missing(plan)}。`}</p>
        </div>
        <SceneAction emphasis="quiet" onClick={()=>setProject((project+1)%estimates.length)}>换样式</SceneAction>
      </div>
      <p>按架上的原木估算面板，直料留给脚和横档。试算不扣料。</p>
      {choice?<div className="scene-stack">
        <div className="scene-summary" data-ui-grid="row">
          <div><strong>开 1 根原木</strong>
            <p>长 {choice.length/10} 厘米 · 径 {choice.diameter/10} 厘米</p>
            <p>{choice.quality} · {choice.moisture} · 这批有 {choice.quantity} 根</p>
          </div>
          {choices.length>1&&<SceneAction emphasis="quiet" onClick={()=>{
            setConfirm(null);setChosen(choices[(index+1)%choices.length].key);
          }}>换一批</SceneAction>}
        </div>
        <p>锯出 {pieces} 根 {straightStock.lengthMm/10} 厘米直料，另收 {fuel} 份碎柴。</p>
        {pending?<>
          <p role="status">{logCount===1?'这是最后一根可开料的原木。':'锯开后不能复原。'}
            {after===plan.sets?(after?`开后仍够配 ${after} 套。`:'锯开也凑不齐一套。'):`可配的套数会从 ${plan.sets} 套变成 ${after} 套。`}</p>
          <div className="scene-pair" data-ui-grid="row">
            <SceneAction emphasis="quiet" onClick={()=>setConfirm(null)}>留着</SceneAction>
            <SceneAction onClick={()=>{setConfirm(null);onMill(choice.key,revision);}}>确认开料</SceneAction>
          </div>
        </>:<SceneAction icon="wood-log" onClick={()=>setConfirm({key:choice.key,revision})}>锯成直料</SceneAction>}
      </div>:<p>开料需要一根入库的直原木，至少长 {minLengthMm/10} 厘米、直径 {minDiameterMm/10} 厘米。</p>}
    </>}
  </div>;
}
