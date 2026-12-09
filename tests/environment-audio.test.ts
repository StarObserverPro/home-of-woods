import test from 'node:test';
import assert from 'node:assert/strict';
import {createEnvironmentAudio} from '../src/scene/environment-audio.ts';
import {ENVIRONMENT_AUDIO_VOLUME,synthesizeEnvironmentLoop,encodeEnvironmentWav} from '../src/scene/environment-audio-synth.ts';
import {readEnvironmentAudioVolume,writeEnvironmentAudioVolume,ENVIRONMENT_AUDIO_VOLUME_KEY} from '../src/app/audio-preferences.ts';

class Parameter{
  value=0;
  setValueAtTime(value:number){this.value=value;}
  setTargetAtTime(value:number){this.value=value;}
  cancelScheduledValues(){}
  cancelAndHoldAtTime(){}
}
class Node{
  connected=false;gain=new Parameter();frequency=new Parameter();Q=new Parameter();pan=new Parameter();
  buffer:unknown=null;loop=false;started=0;stopped=0;
  connect(){this.connected=true;}
  disconnect(){this.connected=false;}
  start(){this.started++;}
  stop(){this.stopped++;}
}
class Context{
  state='suspended';currentTime=0;destination=new Node();nodes:Node[]=[];gains:Node[]=[];sources:Node[]=[];
  resumes=0;suspends=0;closes=0;
  stateListeners=new Set<()=>void>();resumeStaysSuspended=false;
  resumeGate:Promise<void>|null=null;suspendGate:Promise<void>|null=null;
  node(){const node=new Node();this.nodes.push(node);return node;}
  createGain(){const node=this.node();this.gains.push(node);return node;}
  createBiquadFilter(){return this.node();}
  createStereoPanner(){return this.node();}
  createBufferSource(){const node=this.node();this.sources.push(node);return node;}
  createBuffer(){return {copyToChannel(){}};}
  addEventListener(_type:string,listener:()=>void){this.stateListeners.add(listener);}
  removeEventListener(_type:string,listener:()=>void){this.stateListeners.delete(listener);}
  changeState(state:string){if(this.state===state)return;this.state=state;for(const listener of this.stateListeners)listener();}
  async resume(){this.resumes++;await this.resumeGate;if(this.state!=='closed'&&!this.resumeStaysSuspended)this.changeState('running');}
  async suspend(){this.suspends++;await this.suspendGate;if(this.state!=='closed')this.changeState('suspended');}
  async close(){this.closes++;this.changeState('closed');}
}
const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
function fixture(){const context=new Context();let creates=0;const audio=createEnvironmentAudio(()=>{creates++;return context as unknown as AudioContext;});return {audio,context,creates:()=>creates};}

test('construction and volume preferences are silent; only explicit enabling creates four bounded sources',async()=>{
  const {audio,context,creates}=fixture();audio.setVolume(.6);audio.setBlocked(false);
  assert.equal(creates(),0);assert.equal(audio.stats().contextState,'uninitialized');assert.equal(audio.stats().enabled,false);
  await audio.setEnabled(true);await settle();
  assert.equal(creates(),1);assert.equal(audio.stats().audible,true);assert.equal(context.gains[0].gain.value,.6);
  assert.equal(audio.stats().liveSources,4);assert.equal(audio.stats().liveNodes,14);assert.equal(audio.stats().bufferBytes,5760000);
  await audio.setEnabled(false);await settle();assert.equal(audio.stats().audible,false);assert.equal(context.state,'suspended');
  await audio.setEnabled(true);await settle();assert.equal(creates(),1);assert.equal(audio.stats().liveSources,4);
  audio.dispose();assert.equal(audio.stats().liveSources,0);assert.equal(audio.stats().liveNodes,0);assert.equal(audio.stats().bufferBytes,0);
});

test('a gesture in the pause menu unlocks audio without playing it; later unpause resumes it',async()=>{
  const {audio,context}=fixture();await audio.setEnabled(true);await settle();
  assert.equal(audio.stats().unlocked,true);assert.equal(audio.stats().blocked,true);
  assert.equal(audio.stats().audible,false);assert.equal(context.state,'suspended');assert.equal(context.gains[0].gain.value,0);
  audio.setBlocked(false);await settle();assert.equal(audio.stats().audible,true);assert.equal(context.state,'running');
  audio.dispose();
});

test('pause or hide mutes synchronously even while suspend waits and no update is called',async()=>{
  const {audio,context}=fixture();audio.setBlocked(false);await audio.setEnabled(true);await settle();
  let finish!:()=>void;context.suspendGate=new Promise(resolve=>{finish=resolve;});
  audio.setBlocked(true);assert.equal(context.state,'running');assert.equal(context.gains[0].gain.value,0);assert.equal(audio.stats().audible,false);
  // A quick visibility return cannot leave a stale suspend as the final state.
  audio.setBlocked(false);finish();await settle();assert.equal(context.state,'running');assert.equal(audio.stats().audible,true);
  audio.setVolume(0);await settle();assert.equal(context.state,'suspended');assert.equal(context.gains[0].gain.value,0);
  audio.setVolume(.25);await settle();assert.equal(context.state,'running');assert.equal(context.gains[0].gain.value,.25);
  audio.dispose();
});

test('disable and dispose during pending gesture unlock cannot revive an old graph',async()=>{
  const {audio,context}=fixture();let finish!:()=>void;
  context.resumeGate=new Promise(resolve=>{finish=resolve;});audio.setBlocked(false);
  const pending=audio.setEnabled(true);await audio.setEnabled(false);assert.equal(audio.stats().transitioning,true);
  audio.dispose();assert.equal(audio.stats().transitioning,false);audio.dispose();finish();await pending;await settle();
  assert.equal(audio.stats().disposed,true);assert.equal(audio.stats().audible,false);assert.equal(context.closes,1);
  assert.equal(audio.stats().transitioning,false);
  assert.ok(context.sources.every(source=>source.stopped===1&&source.buffer===null));
  assert.ok(context.nodes.every(node=>!node.connected));assert.equal(await audio.setEnabled(true),false);
});

test('external suspension recovers once, respects a newer pause, and removes its state listener on disposal',async()=>{
  const {audio,context}=fixture();audio.setBlocked(false);await audio.setEnabled(true);await settle();
  const before=context.resumes;assert.equal(context.stateListeners.size,1);
  context.changeState('suspended');await settle();
  assert.equal(context.resumes,before+1);assert.equal(audio.stats().audible,true);assert.equal(audio.stats().liveSources,4);
  audio.setBlocked(true);await settle();const pausedResumes=context.resumes;
  // The device returning to running cannot restart a scene the player paused.
  context.changeState('running');assert.equal(context.gains[0].gain.value,0);await settle();
  assert.equal(context.resumes,pausedResumes);assert.equal(context.state,'suspended');assert.equal(audio.stats().audible,false);
  audio.setBlocked(false);await settle();context.resumeStaysSuspended=true;const attempted=context.resumes;
  context.changeState('suspended');await settle();
  for(const listener of context.stateListeners)listener();await settle();
  assert.equal(context.resumes,attempted+1,'A failed device recovery does not recursively retry or react to duplicate events');
  assert.equal(audio.stats().transitioning,false);assert.equal(audio.stats().audible,false);
  audio.dispose();assert.equal(context.stateListeners.size,0);
  context.changeState('suspended');await settle();assert.equal(context.resumes,attempted+1);
  assert.equal(audio.stats().liveSources,0);assert.equal(audio.stats().liveNodes,0);
});

test('context creation failure remains silent and a fresh gesture can retry',async()=>{
  const context=new Context();let fail=true;
  const audio=createEnvironmentAudio(()=>{if(fail)throw Error('unsupported device');return context as unknown as AudioContext;});
  assert.equal(await audio.setEnabled(true),false);assert.equal(audio.stats().liveSources,0);assert.equal(audio.stats().unlocked,false);
  fail=false;audio.setBlocked(false);assert.equal(await audio.setEnabled(true),true);await settle();assert.equal(audio.stats().audible,true);audio.dispose();
});

test('procedural PCM is reproducible, finite, low-DC and distinct for each voice',()=>{
  const signatures:number[]=[];
  for(const kind of ['wind','leaves','creek'] as const){
    const first=synthesizeEnvironmentLoop(kind,7,24000,2),second=synthesizeEnvironmentLoop(kind,7,24000,2);
    assert.deepEqual(first,second);let sum=0,power=0,peak=0;
    for(const sample of first){assert.ok(Number.isFinite(sample));sum+=sample;power+=sample*sample;peak=Math.max(peak,Math.abs(sample));}
    const rms=Math.sqrt(power/first.length);assert.ok(rms>.015&&rms<.2);assert.ok(Math.abs(sum/first.length)<.01);assert.ok(peak<.65);
    signatures.push(first[100]);
  }
  assert.equal(new Set(signatures).size,3);
});

test('WAV export is stereo signed PCM with correct rate, length and clamping',()=>{
  const wav=encodeEnvironmentWav([new Float32Array([0,-1,2]),new Float32Array([.5,1,-2])],48000),view=new DataView(wav);
  assert.equal(wav.byteLength,56);assert.equal(view.getUint16(22,true),2);assert.equal(view.getUint32(24,true),48000);
  assert.equal(view.getUint32(40,true),12);assert.equal(view.getInt16(48,true),-32768);assert.equal(view.getInt16(52,true),32767);
  assert.equal(view.getInt16(54,true),-32768);
});

test('only loudness is stored; missing, invalid and unavailable stores keep the quiet default',()=>{
  const values=new Map<string,string>(),store={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value);}};
  assert.equal(readEnvironmentAudioVolume(store),ENVIRONMENT_AUDIO_VOLUME);assert.equal(writeEnvironmentAudioVolume(.65,store),true);
  assert.equal(readEnvironmentAudioVolume(store),.65);assert.deepEqual([...values.keys()],[ENVIRONMENT_AUDIO_VOLUME_KEY]);
  for(const invalid of ['NaN','Infinity','-1','2','']){values.set(ENVIRONMENT_AUDIO_VOLUME_KEY,invalid);assert.equal(readEnvironmentAudioVolume(store),ENVIRONMENT_AUDIO_VOLUME);}
  assert.equal(writeEnvironmentAudioVolume(NaN,store),false);assert.equal(writeEnvironmentAudioVolume(.5,null),false);
  assert.equal(readEnvironmentAudioVolume(null),ENVIRONMENT_AUDIO_VOLUME);
});

// Production buffer seeds, not just a two-second fixture. Every 100 ms
// contains energy: the overlap and irregular liquid resonances are not gates.
test('full-length environment loops retain a continuous bed and bounded high-frequency proxy',()=>{
  for(const [kind,seed] of [['wind',104729],['wind',112648],['leaves',4879],['leaves',9277],['creek',33149]] as const){
    const samples=synthesizeEnvironmentLoop(kind,seed),window=2400;
    assert.equal(samples.length,288000);
    let power=0,difference=0;
    for(let i=0;i<samples.length;i++){
      power+=samples[i]**2;
      difference+=(samples[i]-samples[(i+samples.length-1)%samples.length])**2;
    }
    const rms=Math.sqrt(power/samples.length);
    for(let start=0;start<samples.length;start+=window){
      let local=0;for(let i=start;i<start+window;i++)local+=samples[i]**2;
      assert.ok(Math.sqrt(local/window)>rms*.5,kind+' silent window '+start);
    }
    assert.ok(Math.sqrt(difference/power)<({wind:.38,leaves:1.10,creek:.79}[kind]),kind);
  }
});
