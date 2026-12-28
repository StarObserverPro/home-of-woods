import {MaterialCounts} from './ItemBrowser.tsx';
import {SceneAction} from './SceneActions.tsx';
import {CREEK_BRIDGE} from '../content/regions.ts';
import type {WorkshopSnapshot} from '../domain/workshop.ts';

export function BridgeControls({view,disabled,onBuild,onCancel}:{view:WorkshopSnapshot;disabled:boolean;onBuild:()=>void;onCancel:()=>void}){
  const bridge=view.upgrade;
  if(bridge?.targetId!==CREEK_BRIDGE.id||!bridge.near||bridge.level>0)return null;
  const working=view.job?.kind==='upgrade'&&view.job.targetId===CREEK_BRIDGE.id;
  return <div className="tree-work">
    {working?<><p>正在搭建木桥…</p><progress aria-label="修桥进度" value={view.job!.progress} max={1}/><button className="context-button" onClick={onCancel}>取消施工</button></>:<>
      <MaterialCounts items={bridge.materials.map(material=>({name:material.name,available:material.available,quantity:material.required}))}/>
      <SceneAction icon="repair" disabled={disabled||!bridge.canStart} onClick={onBuild}>修建木桥</SceneAction>
      {!bridge.canStart&&bridge.reason&&<p className="action-reason">{bridge.reason}</p>}
    </>}
  </div>;
}
