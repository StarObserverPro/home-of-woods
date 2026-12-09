import type {EnvironmentAudioMix} from './environment-audio-field.ts';

export const ENVIRONMENT_AUDIO_VOLUME=.4;
export const ENVIRONMENT_AUDIO_VOICES=4;
const SAMPLE_RATE=24000,LOOP_SECONDS=12;
export type EnvironmentVoice='wind'|'leaves'|'creek';

function random(seed:number){let value=seed>>>0;return ()=>{value=(Math.imul(value,1664525)+1013904223)>>>0;return value/2147483648-1;};}
/** Original, seeded PCM: warm air, soft leafy bands and a low continuous water bed.
 * There are no third-party recordings, impulses, worklets or per-droplet audio nodes. */
export function synthesizeEnvironmentLoop(kind:EnvironmentVoice,seed:number,sampleRate=SAMPLE_RATE,seconds=LOOP_SECONDS){
  const length=Math.round(sampleRate*seconds),blend=Math.min(Math.round(sampleRate*.08),Math.floor(length/8));
  const data=new Float32Array(length+blend),noise=random(seed);
  let slow=0,medium=0,fast=0;
  const slowRate=1-Math.exp(-2*Math.PI*(kind==='wind'?100:kind==='creek'?240:600)/sampleRate);
  const mediumRate=1-Math.exp(-2*Math.PI*(kind==='wind'?520:kind==='creek'?1550:1950)/sampleRate);
  const fastRate=1-Math.exp(-2*Math.PI*4400/sampleRate);
  // Warm the low-frequency state before filling the loop.
  for(let i=-sampleRate;i<data.length;i++){
    const white=noise();slow+=(white-slow)*slowRate;medium+=(white-medium)*mediumRate;fast+=(white-fast)*fastRate;
    if(i<0)continue;
    const t=i/sampleRate;
    const swell=.83+.1*Math.sin(2*Math.PI*t/seconds)+.07*Math.sin(6*Math.PI*t/seconds+.6);
    let value=kind==='wind'?slow*.77+(medium-slow)*.16:kind==='leaves'?(medium-slow)*.36+(fast-medium)*.045:slow*.52+(medium-slow)*.31;
    if(kind==='creek'){
      // One gently jittered onset per cell, above a continuous water bed. The
      // independent event hash does not disturb the seeded noise stream.
      const beat=t*3.25,event=Math.floor(beat),phase=beat-event;
      const hash=(Math.imul((event+1)^seed,0x45d9f3b)>>>0)/4294967296;
      const age=phase-(.04+.32*hash),frequency=340+260*(.5+.5*Math.sin(event*2.17+seed));
      if(age>0&&age<.56){
        const envelope=Math.sin(Math.PI*age/.56)**2*Math.exp(-age*5);
        const drop=Math.sin(2*Math.PI*frequency*(age/3.25)*(1-.10*age))*envelope;
        value+=drop*(.018+.008*hash);
      }
    }
    data[i]=value*swell;
  }
  // A short raised-cosine equal-gain overlap removes the low-frequency loop seam, without
  // fading the entire ambience down at each repetition.
  for(let i=0;i<blend;i++){
    const t=.5-.5*Math.cos(Math.PI*i/blend);data[i]=data[length+i]*(1-t)+data[i]*t;
  }
  return data.subarray(0,length);
}

function bufferFor(context:BaseAudioContext,kind:EnvironmentVoice,seed:number,channels=1){
  const buffer=context.createBuffer(channels,SAMPLE_RATE*LOOP_SECONDS,SAMPLE_RATE);
  for(let channel=0;channel<channels;channel++)buffer.copyToChannel(synthesizeEnvironmentLoop(kind,seed+channel*7919),channel);
  return buffer;
}

/** The live and OfflineAudioContext paths instantiate exactly this graph. */
export function createEnvironmentAudioGraph(context:BaseAudioContext){
  const nodes:AudioNode[]=[],sources:AudioBufferSourceNode[]=[];
  const own=<T extends AudioNode>(node:T):T=>{nodes.push(node);return node;};
  const enclosure=own(context.createBiquadFilter()),master=own(context.createGain());
  enclosure.type='lowpass';enclosure.Q.value=.5;enclosure.frequency.value=4200;
  master.gain.value=0;enclosure.connect(master);master.connect(context.destination);
  function voice(kind:EnvironmentVoice,seed:number,stereo=false){
    const source=own(context.createBufferSource()),gain=own(context.createGain()),pan=own(context.createStereoPanner());
    source.buffer=bufferFor(context,kind,seed,stereo?2:1);source.loop=true;gain.gain.value=0;
    source.connect(gain);gain.connect(pan);pan.connect(enclosure);source.start();sources.push(source);
    return {gain:gain.gain,pan:pan.pan};
  }
  const wind=voice('wind',104729,true),leaves=[voice('leaves',4879),voice('leaves',9277)],creek=voice('creek',33149);
  let disposed=false;
  function target(parameter:AudioParam,value:number,time:number,schedule:boolean,immediate=false){
    if(!schedule){
      if(typeof parameter.cancelAndHoldAtTime==='function')parameter.cancelAndHoldAtTime(time);
      else {const held=parameter.value;parameter.cancelScheduledValues(time);parameter.setValueAtTime(held,time);}
    }
    if(immediate)parameter.setValueAtTime(value,time);else parameter.setTargetAtTime(value,time,.16);
  }
  return {
    setMix(mix:EnvironmentAudioMix,time=context.currentTime,schedule=false){
      if(disposed)return;
      target(enclosure.frequency,mix.lowpass,time,schedule);
      target(wind.gain,mix.windGain*mix.enclosureGain,time,schedule);
      target(creek.gain,(mix.creek?.gain??0)*.88*mix.enclosureGain,time,schedule);
      target(creek.pan,(mix.creek?.pan??0)*.9,time,schedule);
      leaves.forEach((voice,i)=>{
        target(voice.gain,(mix.leaves[i]?.gain??0)*mix.enclosureGain,time,schedule);
        target(voice.pan,mix.leaves[i]?.pan??0,time,schedule);
      });
    },
    setVolume(value:number,immediate=false,time=context.currentTime,schedule=false){
      if(!disposed)target(master.gain,value,time,schedule,immediate);
    },
    dispose(){
      if(disposed)return;disposed=true;
      master.gain.cancelScheduledValues(context.currentTime);master.gain.setValueAtTime(0,context.currentTime);
      for(const source of sources){try{source.stop();}catch{/* already stopped */}source.buffer=null;}
      for(const node of nodes)node.disconnect();
      sources.length=0;nodes.length=0;
    },
    stats:()=>({liveSources:sources.length,liveNodes:nodes.length,bufferBytes:disposed?0:5*SAMPLE_RATE*LOOP_SECONDS*4}),
  };
}

export function encodeEnvironmentWav(channels:readonly Float32Array[],sampleRate:number){
  const frames=channels[0]?.length??0,count=channels.length,bytes=new ArrayBuffer(44+frames*count*2),view=new DataView(bytes);
  const word=(at:number,text:string)=>{for(let i=0;i<text.length;i++)view.setUint8(at+i,text.charCodeAt(i));};
  word(0,'RIFF');view.setUint32(4,bytes.byteLength-8,true);word(8,'WAVE');word(12,'fmt ');view.setUint32(16,16,true);
  view.setUint16(20,1,true);view.setUint16(22,count,true);view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*count*2,true);
  view.setUint16(32,count*2,true);view.setUint16(34,16,true);word(36,'data');view.setUint32(40,frames*count*2,true);
  let offset=44;for(let frame=0;frame<frames;frame++)for(const channel of channels){
    const sample=Math.max(-1,Math.min(1,channel[frame]));view.setInt16(offset,Math.round(sample*(sample<0?32768:32767)),true);offset+=2;
  }
  return bytes;
}

/** An audible verification artifact, independent of the live device's mute/transport state. */
export async function renderEnvironmentAudioSample(mix:EnvironmentAudioMix,seconds=8,volume=ENVIRONMENT_AUDIO_VOLUME){
  if(!Number.isFinite(seconds)||seconds<1||seconds>30||!Number.isFinite(volume)||volume<0||volume>1)throw Error('Audio review requires 1..30 seconds and volume 0..1');
  const context=new OfflineAudioContext(2,Math.ceil(seconds*48000),48000),graph=createEnvironmentAudioGraph(context);
  graph.setMix(mix,0,true);graph.setVolume(volume,false,0,true);graph.setVolume(0,false,seconds-.4,true);
  try{
    const buffer=await context.startRendering(),channels=[buffer.getChannelData(0),buffer.getChannelData(1)];
    const rms=channels.map(channel=>Math.sqrt(channel.reduce((sum,value)=>sum+value*value,0)/channel.length));
    let peak=0;for(const channel of channels)for(const value of channel)peak=Math.max(peak,Math.abs(value));
    return {wav:encodeEnvironmentWav(channels,buffer.sampleRate),metrics:{seconds,sampleRate:buffer.sampleRate,channels:2,rms,peak},mix};
  }finally{graph.dispose();}
}
