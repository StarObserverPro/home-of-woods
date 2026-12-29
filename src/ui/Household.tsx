import {ItemBrowser,ItemHeading,MenuAction} from './ItemBrowser.tsx';
import {useState} from 'react';
import {GameIcon} from './GameIcon.tsx';
import {WORKBENCH} from '../content/workshop.ts';
import type {BroomSnapshot} from '../domain/broom.ts';
import {broomHasMark,broomHasWillful} from '../domain/broom.ts';
import {itemRarity} from '../domain/item-properties.ts';
import {rarityStyle} from './rarity.ts';

export function broomDetails(id:string|null,view:BroomSnapshot){
  const patch=view.patches.find(patch=>patch.id===id);
  if(patch)return {title:patch.name,tag:patch.swept?'已成堆':'散落的叶片',detail:'用枝扫帚扫拢落叶，再扫一次就能把叶堆拨到另一边。'};
  const item=view.items.find(item=>item.instanceId===id);if(!item)return null;
  return {title:'枝扫帚',tag:[itemRarity(item).name,broomHasMark(item)&&'叶形印记',broomHasWillful(item)&&'扫帚不听话'].filter(Boolean).join(' · '),
    detail:'扫拢落叶后再扫一次，就能把叶堆拨到另一边。'};
}
function BroomIcon(){return <GameIcon name="branch-broom" size={64}/>;}
export function BroomInventory({view,onSelect}:{view:BroomSnapshot;onSelect:(id:string)=>void}){
  if(!view.items.length)return null;
  return <section className="owned-furniture" aria-label="日常扫帚"><h3>日常扫帚</h3><div className="owned-grid">
    {view.items.map(item=><article className="owned-card" key={item.instanceId} style={rarityStyle(item)}>
      <BroomIcon/><strong>枝扫帚</strong><small>{itemRarity(item).name} · {item.location.kind==='inventory'?'在仓库':'已摆放'}</small>
      {(broomHasMark(item)||broomHasWillful(item))&&<p>{[broomHasMark(item)?'叶形印记（普通词条）':'',broomHasWillful(item)?'不听话（史诗词条）':''].filter(Boolean).join(' · ')}</p>}
      <button className="context-button" onClick={()=>onSelect(item.instanceId)}>查看扫帚 · 选择用法</button>
    </article>)}
  </div></section>;
}
type BroomProps={
  selected:string|null;view:BroomSnapshot;disabled:boolean;busy:boolean;playing:boolean;
  onLearn:()=>void;onCraft:(mark:boolean)=>void;onApproach:(patchId:string)=>void;
  onSweep:(instanceId:string,patchId:string)=>void;onPlace:(id:string)=>void;onPack:(id:string)=>void;
};
export function BroomControls({selected,view,disabled,busy,playing,onLearn,onCraft,onApproach,onSweep,onPlace,onPack}:BroomProps){
  const [mark,setMark]=useState(true);
  if(selected===WORKBENCH.id){
    if(!view.workbenchNear)return null;
    return <details name="workbench-section" className="context-details" aria-label="枝扫帚手作"><summary><GameIcon name="branch-broom" size={27}/>日常扫帚</summary>
      <div className="housing-recipe"><strong>枝扫帚</strong><span>{view.blueprint.costs.map(c=>`${c.name} ${c.available}/${c.quantity}`).join(' · ')}</span>
        {view.blueprint.learned?<>
          <label className="reduced"><input type="checkbox" checked={mark} disabled={disabled||busy} onChange={e=>setMark(e.currentTarget.checked)}/>留下叶形手作印记</label>
          <button className="context-button" disabled={disabled||busy||!view.blueprint.canCraft} title={view.blueprint.reason} onClick={()=>onCraft(mark)}>制作枝扫帚</button>
          {!view.blueprint.canCraft&&<small>{view.blueprint.reason}</small>}
        </>:<button className="context-button" disabled={disabled||busy} onClick={onLearn}>学会枝扫帚图纸</button>}
      </div>
    </details>;
  }
  const selectedPatch=view.patches.find(patch=>patch.id===selected);
  const item=view.items.find(item=>item.instanceId===(selectedPatch?view.selectedItemId:selected));
  if(!item)return selectedPatch?<p>先在工作台做一把枝扫帚。</p>:null;
  if(item.location.kind!=='inventory')return <section className="housing-controls" aria-label="扫帚摆放"><div className="tree-actions">
    <button className="context-button" disabled={disabled||busy||playing} onClick={()=>onPlace(item.instanceId)}>移动扫帚</button>
    <button className="context-button" disabled={disabled||busy||playing} onClick={()=>onPack(item.instanceId)}>收回扫帚</button>
  </div><p>收回扫帚后才能扫叶。</p></section>;
  const sweepAction=(patch:BroomSnapshot['patches'][number])=><>
    <MenuAction disabled={disabled||busy||playing||!patch.requiresApproach&&!patch.canUse}
      onClick={()=>patch.requiresApproach?onApproach(patch.id):onSweep(item.instanceId,patch.id)}>
      {patch.requiresApproach?'走近':patch.swept?'拨到另一侧':'扫拢'}
    </MenuAction>
    {!patch.requiresApproach&&!patch.canUse&&<p className="wood-reason">{patch.reason}</p>}
  </>;
  return <section className="housing-controls" aria-label="扫叶" aria-busy={playing}>
    {selectedPatch?<div className="tree-actions">{sweepAction(selectedPatch)}</div>:
      <ItemBrowser label="扫叶位置" items={view.patches.map(patch=>({...patch,icon:'branch-broom' as const}))} renderDetail={patch=><>
        <ItemHeading name={patch.name} icon="branch-broom" subtitle={patch.swept?'已成堆':'散落的叶片'}/>
        {sweepAction(patch)}
      </>}/>}
    <button className="context-button" disabled={disabled||busy||playing} onClick={()=>onPlace(item.instanceId)}>摆放扫帚</button>
  </section>;
}
