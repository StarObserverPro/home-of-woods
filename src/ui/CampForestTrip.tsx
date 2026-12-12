import {nearExpeditionExit} from '../domain/camp-expedition.ts';
import {useEffect, useRef, useState} from 'react';
import type {CampExpeditionSession, ForestExpeditionRuntime} from '../app/forest-expedition-runtime.ts';
import type {ForestExpeditionApp} from './ForestExpedition.tsx';
import {TimberButton} from './timber/components.tsx';
import {mountTimberTheme} from './timber/mount.ts';
import {useWindowFocus} from './timber/use-window-focus.ts';

type Props={session:CampExpeditionSession;returnLabel:string;onReturn:()=>void};
type MountedTrip={runtime:ForestExpeditionRuntime;App:typeof ForestExpeditionApp};

/** Keep the recovery controls available even when a forest bundle can't load. */
export default function CampForestTrip({session,returnLabel,onReturn}:Props) {
  const host=useRef<HTMLElement>(null),canvas=useRef<HTMLCanvasElement>(null);
  const [trip,setTrip]=useState<MountedTrip|null>(null);
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  const [returning,setReturning]=useState(false);
  useWindowFocus(error?'.camp-forest-loading':null);
  async function returnToTrail(){
    setReturning(true);
    try {
      if(await session.finish(session.initial)){onReturn();return;}
      setError('返程没能保存，请重试。');
    } catch {setError('返程没能保存，请重试。');}
    finally {setReturning(false);}
  }
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    let instance:ForestExpeditionRuntime|undefined;
    const unmountTheme=mountTimberTheme(host.current!);
    async function enter(){
      const [{createForestExpeditionRuntime},{ForestExpeditionApp:App}]=await Promise.all([
        import('../app/forest-expedition-runtime.ts'),import('./ForestExpedition.tsx'),
      ]);
      if(signal.aborted)return;
      instance=await createForestExpeditionRuntime(canvas.current!,{camp:session,signal});
      if(signal.aborted){instance.dispose();return;}
      setTrip({runtime:instance,App});
    }
    void enter().catch(reason=>{
      if(!signal.aborted){console.error(reason);setError('林地暂时打不开。');}
    });
    return ()=>{controller.abort();instance?.dispose();unmountTheme();};
  },[session,attempt]);
  return <main ref={host} className="camp-forest-trip" data-how-ui="timber" data-ui-grid-root="viewport">
    <canvas key={attempt} ref={canvas} aria-label="林地，点地面行走，拖动画面转动镜头"/>
    {trip ? <trip.App runtime={trip.runtime} returnLabel={returnLabel} onReturn={onReturn}/>
      : <div className="camp-forest-loading" role={error?'alert':'status'} tabIndex={-1}>
        {error ? <>{error}
          <TimberButton disabled={returning} onClick={()=>{setError('');setAttempt(n=>n+1);}}>重试</TimberButton>
          {!session.initial.action&&nearExpeditionExit(session.initial,session.context)&&
            <TimberButton disabled={returning} onClick={returnToTrail}>{returnLabel}</TimberButton>}
        </> : '正在走进林地…'}
      </div>}
  </main>;
}
