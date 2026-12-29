import type {Runtime} from '../app/runtime.ts';
import type {weatherSnapshot} from '../domain/weather.ts';
import {moistureName,fineWorkMultiplier} from '../domain/weather.ts';
import {GameIcon} from './GameIcon.tsx';
import type {ArtIconName} from './art-icons.ts';
import './weather-controls.css';

type WeatherView=ReturnType<typeof weatherSnapshot>;
type WeatherKind=WeatherView['weather'];
const WEATHER_OPTIONS:readonly {id:WeatherKind;name:string;icon:ArtIconName}[]=[
  {id:'sunny',name:'晴天',icon:'weather-sun'},
  {id:'cloudy',name:'阴天',icon:'weather-cloud'},
  {id:'rain',name:'下雨',icon:'weather-rain'},
  {id:'snow',name:'下雪',icon:'weather-snow'},
];

function WoodMoisture({exposure,woods}:{exposure:'open'|'sheltered';woods:WeatherView['woods']}){
  const batches=woods.filter(wood=>wood.exposure===exposure);
  const quantity=batches.reduce((total,wood)=>total+wood.quantity,0);
  const moisture=quantity?batches.reduce((total,wood)=>total+wood.moisture*wood.quantity,0)/quantity:0;
  const percent=Math.round(moisture*100);
  const label=batches.some(wood=>wood.snow>.05)?'积雪 · 湿度':moistureName(moisture)+' · ';
  return <div className="weather-wood-group">
    <div><strong>{exposure==='open'?'露天木料':'棚下木料'}</strong><span>{quantity?`${quantity} 份`:'暂无'}</span></div>
    {quantity>0&&<><progress max={1} value={moisture} aria-label={`${exposure==='open'?'露天':'棚下'}木料湿度`}/><small>{label}{percent}%</small></>}
  </div>;
}

export function WeatherWorkNotice({view,moisture}:{view:WeatherView|null;moisture?:number}){
  if(!view||moisture===undefined&&!view.woods.some(wood=>wood.available&&wood.quantity>0))return null;
  const multiplier=moisture===undefined?view.fineWorkMultiplier:fineWorkMultiplier(moisture);
  const extra=Math.round((multiplier-1)*100);
  if(!extra)return null;
  return <p className="weather-work-notice" aria-label="木料湿度与精工用时">
    {moisture===undefined?'木料受潮':`木料湿度 ${Math.round(moisture*100)}%`}，精工用时约增加 {extra}%
  </p>;
}

export function WeatherControls({view,inspection,disabled}:{
  view:WeatherView|null;inspection?:Runtime['inspection'];disabled:boolean;
}){
  if(!view)return null;
  const selected=WEATHER_OPTIONS.find(option=>option.id===view.weather)!;
  const precipitating=view.weather==='rain'||view.weather==='snow';
  const sky=precipitating&&view.intensity>0
    ? (view.intensity<.3?'小':view.intensity<.65?'中':'大')+view.name
    : selected.name;
  const wind=view.windy?'阵风':'微风';
  const hasAvailableWood=view.woods.some(wood=>wood.available&&wood.quantity>0);
  return <div className="weather-controls">
    <details className="weather-menu" onKeyDown={event=>{
      if(event.key==='Escape'){
        event.preventDefault();event.stopPropagation();event.currentTarget.open=false;
        event.currentTarget.querySelector('summary')?.focus();
      }
    }}>
      <summary aria-label="天气与木料湿度" data-hint={`${sky} · ${view.feel} · ${wind}，查看木料湿度`}>
        <GameIcon name={selected.icon} size={25}/><span className="touch-name">{sky}</span><span aria-hidden="true">▾</span>
      </summary>
      <section className="weather-panel" aria-label="营地天气">
        <div className="weather-now" data-ui-grid="row">
          <strong>{sky}</strong><span>{view.feel} · {wind}</span>
        </div>
        {import.meta.env.DEV&&inspection&&<>
          <div className="weather-options" data-ui-grid="row" role="group" aria-label="切换天气">
            {WEATHER_OPTIONS.map(option=><button type="button" key={option.id} data-timber-surface="button" data-timber-tone="moss" data-timber-selection="leaf" disabled={disabled}
              aria-label={`切换到${option.name}`} aria-pressed={option.id===view.weather}
              onClick={()=>inspection.setWeather(option.id)}><GameIcon name={option.icon} size={24}/>{option.name}</button>)}
          </div>
          <label className="weather-intensity"><span>雨雪强度 <output>{Math.round(view.intensity*100)}%</output></span>
            <input aria-label="雨雪强度" type="range" min={0} max={100} step={1} value={Math.round(view.intensity*100)} disabled={disabled||!precipitating} onChange={event=>inspection.setWeatherIntensity(Number(event.target.value)/100)}/>
          </label>
          <label className="weather-automatic"><input type="checkbox" checked={view.auto} disabled={disabled} onChange={event=>inspection.setWeatherAutomatic(event.target.checked)}/>自然天气</label>
        </>}
        <div className="weather-wood" role="group" aria-label="木料湿度">
          <WoodMoisture exposure="open" woods={view.woods}/>
          <WoodMoisture exposure="sheltered" woods={view.woods}/>
        </div>
        {hasAvailableWood&&<p className="weather-work-time">精工用时 ×{view.fineWorkMultiplier.toFixed(2)}</p>}
      </section>
    </details>
  </div>;
}
