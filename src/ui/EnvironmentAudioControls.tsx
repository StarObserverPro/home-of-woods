import {Help} from './Hints.tsx';
import {TimberButton} from './timber/components.tsx';
import './environment-audio-controls.css';

export function EnvironmentAudioControls({enabled,volume,onEnabled,onVolume,disabled=false,notice=''}:{
  enabled:boolean;volume:number;onEnabled:(value:boolean)=>void;onVolume:(value:number)=>void;disabled?:boolean;notice?:string;
}){
  return <section className="environment-audio-controls" data-ui-grid="content" aria-labelledby="environment-audio-heading">
    <header className="audio-heading" data-ui-grid="row"><h2 id="environment-audio-heading">林间环境声</h2>
      <Help label="环境声说明" text="走近溪边能听清水声，进屋后会安静些。暂停或切走页面时静音。音量会保留，每次进入游戏需手动开启。"/>
    </header>
    <div data-ui-grid="row">
      <TimberButton id="environment-audio-toggle" aria-pressed={enabled} disabled={disabled} onClick={()=>onEnabled(!enabled)}>
        {enabled?'关闭环境声':'开启环境声'}
      </TimberButton>
    </div>
    <label className="environment-audio-volume" htmlFor="environment-audio-volume" data-ui-grid="row">
      <span>环境声音量</span><output>{Math.round(volume*100)}%</output>
      <input id="environment-audio-volume" type="range" min="0" max="100" step="5" value={Math.round(volume*100)}
        disabled={disabled} onChange={event=>onVolume(Number(event.currentTarget.value)/100)}/>
    </label>
    {enabled&&<p role="status">回到山谷后播放</p>}
    {notice&&<p role="status" data-ui-grid="notice">{notice}</p>}
  </section>;
}
