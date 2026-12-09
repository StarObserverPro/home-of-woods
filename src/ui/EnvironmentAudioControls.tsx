import {TimberButton} from './timber/components.tsx';
import './environment-audio-controls.css';

export function EnvironmentAudioControls({enabled,volume,onEnabled,onVolume,disabled=false,notice=''}:{
  enabled:boolean;volume:number;onEnabled:(value:boolean)=>void;onVolume:(value:number)=>void;disabled?:boolean;notice?:string;
}){
  return <section className="environment-audio-controls" data-ui-grid="content" aria-labelledby="environment-audio-heading">
    <h2 id="environment-audio-heading">林间环境声</h2>
    <p>轻风、树叶与溪水。靠近溪边时水声更清楚，走进屋内后声音会收下来。</p>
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
    <p>{enabled?'回到山谷后播放；暂停或切走页面时会安静下来。':'每次进入山谷默认安静，可以随时开启。'}音量会记住。</p>
    {notice&&<p role="status" data-ui-grid="notice">{notice}</p>}
  </section>;
}
