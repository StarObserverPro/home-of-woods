import {ENVIRONMENT_AUDIO_VOLUME} from '../scene/environment-audio-synth.ts';

export const ENVIRONMENT_AUDIO_VOLUME_KEY='home-of-woods.environment-volume';
type PreferenceStore=Pick<Storage,'getItem'|'setItem'>;
function browserStore():PreferenceStore|null{try{return typeof window==='undefined'?null:window.localStorage;}catch{return null;}}
/** Remember loudness only. Each newly entered scene still starts silent. */
export function readEnvironmentAudioVolume(store:PreferenceStore|null=browserStore()){
  try{
    const text=store?.getItem(ENVIRONMENT_AUDIO_VOLUME_KEY);if(text==null||text.trim()==='')return ENVIRONMENT_AUDIO_VOLUME;
    const value=Number(text);return Number.isFinite(value)&&value>=0&&value<=1?value:ENVIRONMENT_AUDIO_VOLUME;
  }catch{return ENVIRONMENT_AUDIO_VOLUME;}
}
export function writeEnvironmentAudioVolume(volume:number,store:PreferenceStore|null=browserStore()){
  if(!store||!Number.isFinite(volume)||volume<0||volume>1)return false;
  try{store.setItem(ENVIRONMENT_AUDIO_VOLUME_KEY,String(volume));return true;}catch{return false;}
}
