import {useEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {requestVisitorStory} from '../app/visitor-story.ts';
import type {VisitorStoryResult} from '../app/visitor-story.ts';
import {TextPages} from './ItemBrowser.tsx';
import {SceneAction} from './SceneActions.tsx';

/** Keep the shop mounted so that listening never resets the cart, category or selection. */
export function VisitorStory({day,visitIndex,disabled,children}:{
  day:number;visitIndex:number;disabled:boolean;children:ReactNode;
}){
  const [result,setResult]=useState<VisitorStoryResult|null>(null);
  const [open,setOpen]=useState(false);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  async function toggle(){
    if(open){
      request.current?.abort();request.current=null;
      setOpen(false);return;
    }
    if(disabled||request.current)return;
    setOpen(true);
    if(result)return;
    const controller=new AbortController();request.current=controller;
    try{
      const next=await requestVisitorStory({day,visitIndex},{signal:controller.signal});
      if(!controller.signal.aborted)setResult(next);
    }catch{
      if(!controller.signal.aborted)setOpen(false);
    }finally{
      if(request.current===controller)request.current=null;
    }
  }
  return <section className="merchant-visit" aria-label="行商见闻" data-ui-grid="content">
    <div className="scene-summary" data-ui-grid="row">
      <p>{!open?'“一路上碰见件趣事，想听听吗？”':!result?'行商想了想…':
        result.source==='local'?'行商翻开了旧游记。':'行商说起路上的见闻。'}</p>
      <SceneAction icon={open?'trade':'read'} emphasis="quiet" aria-expanded={open}
        disabled={disabled&&!open} onClick={()=>void toggle()}>{open?'回到货摊':'听故事'}</SceneAction>
    </div>
    {open&&<article className="merchant-story" aria-live="polite" aria-busy={!result}>
      {result&&<><h3>{result.story.title}</h3>
        <TextPages text={result.story.paragraphs.join('\n\n')} size={96} label="行商故事分页"/>
      </>}
    </article>}
    <div hidden={open}>{children}</div>
  </section>;
}
