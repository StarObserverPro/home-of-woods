import type {EnvironmentAudioMix} from './environment-audio-field.ts';
import {createEnvironmentAudioGraph,ENVIRONMENT_AUDIO_VOLUME} from './environment-audio-synth.ts';

/** One optional owner; construction is silent and does not touch AudioContext. */
export function createEnvironmentAudio(createContext:()=>AudioContext=()=>new AudioContext({latencyHint:'playback'})){
  let context:AudioContext|null=null,graph:ReturnType<typeof createEnvironmentAudioGraph>|null=null;
  let enabled=false,unlocked=false,blocked=true,disposed=false,volume=ENVIRONMENT_AUDIO_VOLUME;
  let transitioning=false,lastError:string|null=null,mix:EnvironmentAudioMix|null=null;
  let activation:Promise<boolean>|null=null;
  let detachStateListener:(()=>void)|null=null;
  const shouldPlay=()=>enabled&&unlocked&&!blocked&&!disposed&&volume>0;
  function fail(error:unknown){
    lastError=error instanceof Error?error.message:'环境音暂时无法开启。';
    detachStateListener?.();detachStateListener=null;activation=null;transitioning=false;
    enabled=false;unlocked=false;graph?.dispose();graph=null;
    const audio=context;context=null;
    if(audio&&audio.state!=='closed')void audio.close().catch(()=>{});
  }
  function syncTransport(){
    const audio=context;if(!audio||disposed)return;
    const play=shouldPlay();graph?.setVolume(play?volume:0,!play);
    if(transitioning||audio.state==='closed')return;
    if(play&&audio.state!=='running'||!play&&audio.state==='running'){
      transitioning=true;
      const action=play?audio.resume():audio.suspend();
      void action.then(()=>{
        if(disposed||audio!==context)return;
        transitioning=false;
        // Reconcile a newer pause/enable decision, but do not recursively retry
        // a resume that the device left suspended. A later state change or user
        // action may try again; a stuck device must not create a promise storm.
        if(shouldPlay()!==play)syncTransport();
      }).catch(error=>{if(!disposed&&audio===context)fail(error);});
    }
  }
  function observeContext(audio:AudioContext){
    let observed=audio.state;
    const changed=()=>{
      if(disposed||audio!==context||audio.state===observed)return;
      observed=audio.state;
      if(observed==='closed'){fail(Error('环境声已被浏览器关闭，可以重新开启。'));return;}
      syncTransport();
    };
    audio.addEventListener('statechange',changed);
    detachStateListener=()=>audio.removeEventListener('statechange',changed);
  }
  return {
    isEnabled:()=>enabled,
    /** Called directly from the player's button gesture, including while the pause menu is open. */
    setEnabled(value:boolean):Promise<boolean>{
      if(disposed)return Promise.resolve(false);
      enabled=value;lastError=null;
      if(!value){graph?.setVolume(0,true);syncTransport();return Promise.resolve(true);}
      if(unlocked){syncTransport();return Promise.resolve(true);}
      if(activation)return activation;
      try{
        if(!context||context.state==='closed'){
          context=createContext();observeContext(context);graph=createEnvironmentAudioGraph(context);
          if(mix)graph.setMix(mix);
        }
        const audio=context;
        // Resume is invoked before leaving the input event, not in a promise
        // callback or a later frame. The graph remains muted during unlock.
        transitioning=true;
        activation=audio.resume().then(()=>{
          if(disposed||audio!==context)return false;
          transitioning=false;activation=null;
          unlocked=true;syncTransport();return enabled;
        }).catch(error=>{if(!disposed&&audio===context)fail(error);return false;});
        return activation;
      }catch(error){transitioning=false;fail(error);return Promise.resolve(false);}
    },
    setVolume(value:number){
      if(disposed||!Number.isFinite(value))return;
      volume=Math.max(0,Math.min(1,value));syncTransport();
    },
    /** The runtime invokes this synchronously before stopping its sole frame loop. */
    setBlocked(value:boolean){if(disposed||blocked===value)return;blocked=value;syncTransport();},
    update(value:EnvironmentAudioMix){if(disposed)return;mix=value;graph?.setMix(value);},
    stats(){return {enabled,unlocked,blocked,disposed,volume,lastError,contextState:context?.state??'uninitialized',
      audible:shouldPlay()&&context?.state==='running',transitioning,
      ...(graph?.stats()??{liveSources:0,liveNodes:0,bufferBytes:0}),mix};},
    dispose(){
      if(disposed)return;disposed=true;enabled=false;unlocked=false;blocked=true;
      transitioning=false;activation=null;
      detachStateListener?.();detachStateListener=null;
      graph?.dispose();graph=null;
      const audio=context;
      if(audio&&audio.state!=='closed')void audio.close().catch(()=>{});
    },
  };
}
