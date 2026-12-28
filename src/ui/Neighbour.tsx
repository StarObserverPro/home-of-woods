import {useLayoutEffect,useRef,useState} from 'react';
import type {NeighbourView} from '../app/npc-session.ts';
import type {NpcVisitInteraction} from '../domain/npc-visit.ts';
import {RIDGE_NEIGHBOUR} from '../content/npcs/ridge-neighbour/profile.ts';
import {GameIcon} from './GameIcon.tsx';
import {SceneAction} from './SceneActions.tsx';
import {TimberButton} from './timber/components.tsx';
import './neighbour.css';

export function neighbourDetails(id:string|null,view:NeighbourView){
  return id===RIDGE_NEIGHBOUR.id?{title:view.name,tag:'山那边的邻居',detail:RIDGE_NEIGHBOUR.home}:null;
}

export function NeighbourNotice({view,disabled,onOpen}:{view:NeighbourView;disabled:boolean;onOpen:()=>void}){
  return <TimberButton className="neighbour-notice" data-ui-grid="notice" disabled={disabled} onClick={onOpen}
    aria-label={view.near&&view.phase!=='leaving'?'聊聊':'看看'} aria-description={view.name+' · '+view.status}>
    <GameIcon name="small-pack" size={32}/>
  </TimberButton>;
}

function Conversation({view}:{view:NeighbourView}){
  const log=useRef<HTMLDivElement>(null);
  const last=view.history.at(-1);
  const extra=view.line&&(last?.role!=='npc'||last.text!==view.line);
  const arriving=view.phase==='arriving';
  // A new reply should be in view. Movement and clock updates must not reset scrollback.
  useLayoutEffect(()=>{
    const element=log.current;
    if(element)element.scrollTop=element.scrollHeight;
  },[view.line,view.history.length,last?.text,view.history.at(-2)?.text]);
  return <div ref={log} className="neighbour-conversation" role="log" aria-label="最近的交谈" aria-live="polite" tabIndex={0}>
    {view.history.map((line,index)=><p key={index} className={line.role==='player'?'neighbour-player-line':undefined}>
      <strong>{line.role==='player'?'你':view.name}</strong><span>{line.text}</span>
    </p>)}
    {extra&&<p>{!arriving&&<strong>{view.name}</strong>}<span>{view.line}</span></p>}
  </div>;
}

export function NeighbourControls({view,disabled,onApproach,onAction,onTalk,onPromise}:{
  view:NeighbourView;disabled:boolean;onApproach:()=>void;
  onAction:(action:NpcVisitInteraction,activityId?:string)=>void;onTalk:(text:string)=>void;onPromise:()=>void;
}){
  const [input,setInput]=useState('');
  if(!view.visible)return <p className="wood-note">阿榆已经回去了，改天再见。</p>;
  const unavailable=disabled||view.focused;
  const conversation=view.phase!=='leaving'&&view.near;
  return <section className="neighbour-controls" aria-label="与阿榆相处" data-ui-grid-root="module" data-ui-grid="content">
    <div className="neighbour-talk">
      <Conversation view={view}/>
      {conversation&&<form className="neighbour-input" data-ui-grid="row" onSubmit={event=>{
        event.preventDefault();
        const text=input.trim();
        if(!text||unavailable)return;
        onTalk(text);setInput('');
      }}>
        <input id="neighbour-speech" aria-label="和他说句话" value={input} maxLength={240} autoComplete="off"
          placeholder="和阿榆说点什么…" disabled={unavailable} onChange={event=>setInput(event.target.value)}/>
        {input.trim()?<SceneAction type="submit" disabled={unavailable}>发送</SceneAction>:
          <SceneAction type="button" disabled={unavailable} onClick={()=>onAction('greet')}>打个招呼</SceneAction>}
      </form>}
    </div>
    {view.phase==='leaving'?null:!view.near?
      <SceneAction icon="approach" disabled={disabled} onClick={onApproach}>走近阿榆</SceneAction>:
      <div className="neighbour-choices">
        <section className="neighbour-invites" aria-label="邀请阿榆">
          <h3>一起去哪里？</h3>
          <div className="scene-pair" data-ui-grid="row">
            {view.activities.map(item=>{
              const work=item.id==='neighbour:workbench',fire=item.id==='neighbour:fire';
              return <SceneAction key={item.id} icon={work?'workbench':fire?'campfire':'route'}
                shortcut={work?1:fire?2:undefined} disabled={unavailable||!item.available}
                aria-describedby={!item.available&&item.reason?item.id:undefined}
                onClick={()=>onAction('activity',item.id)}>{work?'看木作':fire?'去烤火':item.label}</SceneAction>;
            })}
          </div>
          {view.activities.map(item=>!item.available&&item.reason&&<p key={item.id} id={item.id} className="wood-note">{item.reason}</p>)}
        </section>
        <div className="scene-summary" data-ui-grid="row">
          {view.canPromise?<><p id="next-visit">“下回再来看看木作吧。”</p>
            <SceneAction emphasis="quiet" disabled={unavailable} aria-describedby="next-visit" onClick={onPromise}>约下回</SceneAction>
          </>:<p role="status">已约好下次一起看木作。</p>}
        </div>
        <div className="scene-pair" role="group" aria-label="结束交谈" data-ui-grid="row">
          <SceneAction emphasis="quiet" disabled={disabled} onClick={()=>onAction('roam')}>让他逛逛</SceneAction>
          <SceneAction emphasis="quiet" disabled={disabled} onClick={()=>onAction('goodbye')}>道别</SceneAction>
        </div>
      </div>}
  </section>;
}
