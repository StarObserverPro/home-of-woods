import {WoodStock} from './WoodStock.tsx';
import { WOODCRAFT } from '../content/woodcraft.ts';
import type { WoodcraftSnapshot } from '../app/woodcraft-session.ts';
import './woodcraft.css';
export function woodcraftDetails(selected:string|null,view:WoodcraftSnapshot) {
  if(selected===WOODCRAFT.id)return {title:'营地木料堆',tag:'',detail:'新伐的木料先送到原木架。围框里的木料要收回仓库才能用。'};
  const piece=view.items.find(p=>p.id===selected);
  return piece?{title:piece.name,tag:'木料堆',detail:'抽走下面的木料，上面的可能滑落。'}:null;
}
export function WoodcraftControls({selected,view,disabled,onOpen,onWarehouse,onPrepare,onCollectAll,onThrow,onCollect,onClose}:{selected:string|null;view:WoodcraftSnapshot;disabled:boolean;onOpen:()=>void;onWarehouse:()=>void;onPrepare:()=>void;onCollectAll:()=>void;onThrow:()=>void;onCollect:(id:string)=>void;onClose:()=>void}) {
  if(selected!==WOODCRAFT.id&&!view.items.some(p=>p.id===selected))return null;
  return <section className="woodcraft-controls" aria-label="营地木料堆操作">
    <p>可投放 {view.available} · 堆中 {view.count}/{WOODCRAFT.maxPieces}{view.queued?` · 待落稳 ${view.queued}`:''}</p>
    <WoodStock view={view}/>
    {!view.near&&<button className="context-button" disabled={disabled} onClick={onOpen}>走近木料堆</button>}
    {view.loading&&<p role="status">正在准备木料堆…</p>}
    {view.error&&<><p role="alert">木料堆暂不可用。</p><button className="context-button" disabled={disabled} onClick={onOpen}>重试</button></>}
    {view.near&&<div className="woodcraft-buttons">
      <button className="context-button" disabled={disabled} onClick={onWarehouse}>打开仓库</button>
      <button className="context-button" disabled={disabled||!view.near||!view.ready||!view.available||view.count>=WOODCRAFT.maxPieces} onClick={onPrepare}>全部放入</button>
      <button className="context-button" disabled={disabled||!view.ready||!view.count} onClick={onCollectAll}>全部收回仓库</button>
      <button className="context-button" disabled={disabled||!view.near||!view.ready||!view.available||view.count>=WOODCRAFT.maxPieces} onClick={onThrow}>放下一根</button>
      {selected!==WOODCRAFT.id&&<button className="context-button" disabled={disabled||!view.near||!view.ready} onClick={()=>onCollect(selected!)}>收回这根木料</button>}
    </div>}
    {view.near&&view.ready&&view.count>=WOODCRAFT.maxPieces&&<p>木料堆已满，先收回几根。</p>}
    {view.near&&view.ready&&view.count<WOODCRAFT.maxPieces&&!view.available&&<p>没有可放的木料。新伐的木料要先送到原木架。</p>}
  </section>;
}
export function WoodDropControls({active,onCancel}:{active:boolean;onCancel:()=>void}) {
  return active?<aside className="wood-drop-panel" aria-label="投放木料"><strong>点围框内的落点</strong><button className="context-button" onClick={onCancel}>取消投放</button></aside>:null;
}
