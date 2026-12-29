import {canFellTree} from '../domain/forestry.ts';
import { recordCanvas } from "../app/recorder.ts";
import {WardrobeLab} from './WardrobeLab.tsx';
import {SceneInspector} from './SceneInspector.tsx';
import {useEffect,useRef,useState} from 'react';
import type {Dispatch,RefObject,SetStateAction} from 'react';
import type {Runtime,Snapshot} from '../app/runtime.ts';
import type {makeTrees} from '../world/layout.ts';
import {CAMP_VISITOR} from '../content/characters.ts';
import {WORKBENCH} from '../content/workshop.ts';
import './development.css';

type Props={
  runtime:RefObject<Runtime|null>;host:RefObject<HTMLElement|null>;snapshot:Snapshot;
  mountVersion:number;snapshotVersion:number;setMountVersion:Dispatch<SetStateAction<number>>;
  mapOpen:boolean;ready:boolean;warehouseOpen:boolean;readerOpen:boolean;trees:ReturnType<typeof makeTrees>;
};
export default function DevelopmentPanel({runtime,host,snapshot,mountVersion,snapshotVersion,setMountVersion,mapOpen,ready,warehouseOpen,readerOpen,trees}:Props){
  const [audit,setAudit]=useState<Record<string,unknown>[]>([]);
  const recording = useRef<(() => void) | null>(null),
    recordUrlRef = useRef("");
  const recordBlob=useRef<Blob|null>(null);
  const recordMode=useRef<'walkthrough'|'forestry'|'gathering'>('walkthrough');
  const [recordSaved,setRecordSaved]=useState('');
  const [recordUrl, setRecordUrl] = useState(""),
    [capturing, setCapturing] = useState(false);
  useEffect(
    () => () => {
      recording.current?.();
      if (recordUrlRef.current) URL.revokeObjectURL(recordUrlRef.current);
    },
    [],
  );
  const startRecording = (mode:'walkthrough'|'forestry'|'gathering'='walkthrough') => {
    const canvas = host.current?.querySelector("canvas");
    if (!canvas || capturing) return;
    recordMode.current=mode;
    recordBlob.current=null;
    if(recordUrlRef.current)URL.revokeObjectURL(recordUrlRef.current);
    recordUrlRef.current='';
    setRecordUrl('');
    setCapturing(true);
    setRecordSaved('');
    if(mode==='walkthrough')runtime.current?.navigate("creek");
    recording.current = recordCanvas(canvas, (blob) => {
      if (recordUrlRef.current) URL.revokeObjectURL(recordUrlRef.current);
      recordUrlRef.current = URL.createObjectURL(blob);
      recordBlob.current=blob;
      setRecordUrl(recordUrlRef.current);
      setCapturing(false);
      recording.current = null;
    });
  };
  const saveRecording=async()=>{
    if(!recordBlob.current||capturing)return;
    try{
      const response=await fetch(`/__evidence/${recordMode.current}`,{method:'POST',headers:{'Content-Type':'video/webm'},body:recordBlob.current});
      if(!response.ok)throw new Error(await response.text());
      const result=await response.json();setRecordSaved(`已保存：${result.saved}（${result.bytes} 字节）`);
    }catch(e){setRecordSaved(`保存失败：${e instanceof Error?e.message:String(e)}`);}
  };
  return (
    <details className="diagnostics" hidden={mapOpen}>
      <summary>运行检查</summary>
      <button id="toggle-ambient-occlusion" aria-pressed={(snapshot.stats.occlusion as {enabled?:boolean}|undefined)?.enabled??true} onClick={()=>runtime.current?.inspection?.setAmbientOcclusion(!((snapshot.stats.occlusion as {enabled?:boolean}|undefined)?.enabled??true))}>局部遮蔽 / 林间衰减：{(snapshot.stats.occlusion as {enabled?:boolean}|undefined)?.enabled===false?'关':'开'}</button>
      <SceneInspector key={mountVersion} runtime={()=>runtime.current?.inspection??null} active={typeof snapshot.stats.scenePreset==='string'} audits={audit}/>
      <WardrobeLab key={'wardrobe-'+mountVersion} runtime={()=>runtime.current?.inspection??null}
        localPlayer={(snapshot.stats.characters as {model?:string}|undefined)?.model==='J01 林工'}/>
      <button
        disabled={capturing}
        onClick={() => {
          const previous=runtime.current;
          previous?.destroy();
          if(previous)setAudit(a=>[...a,previous.stats()]);
          setMountVersion((v) => v + 1);
        }}
      >
        卸载并重入
      </button>
      <button
        title="选择离当前位置最近的成熟经营树"
        onClick={() => {
          const current=runtime.current;
          if(!current)return;
          const slots=current.getState().forestry.slots;
          const nearest=trees
            .filter(t=>canFellTree(t)&&slots[t.id]?.status==='standing')
            .sort((a,b)=>Math.hypot(a.x-snapshot.x,a.z-snapshot.z)-Math.hypot(b.x-snapshot.x,b.z-snapshot.z))[0];
          current.select(nearest?.id??null);
        }}
      >
        选择经营树
      </button>
      <button onClick={() => runtime.current?.select("landmark-elder")}>
        选择巨木
      </button>
      <button onClick={() => runtime.current?.select("cabin")}>
        选择木屋
      </button>
      <button onClick={() => runtime.current?.select(WORKBENCH.id)}>选择工作台</button><button onClick={() => runtime.current?.select(CAMP_VISITOR.id)}>选择行商</button>
      <button onClick={() => runtime.current?.select('grove-altar')}>选择祭坛</button>
      {import.meta.env.DEV&&<button onClick={()=>runtime.current?.inspection?.stepReviewSimulation(10)} disabled={!ready||snapshot.paused||warehouseOpen||readerOpen}>推进 10 秒正常模拟</button>}
      <button onClick={() => runtime.current?.inspection?.selectGathering('branch')}>选择树上枝杈</button><button onClick={()=>runtime.current?.inspection?.selectGathering('scrap')}>选择地面碎柴</button>
      <button onClick={() => runtime.current?.inspection?.selectGathering('mushroom')}>选择蘑菇簇</button>
      <label>动作停帧秒数 <input aria-label="动作停帧秒数" type="number" min="0" step="0.05" defaultValue="1.15" onChange={e=>runtime.current?.inspection?.captureActionAt(Number(e.target.value))}/></label>
      <button onClick={()=>runtime.current?.inspection?.captureActionAt(1.15)}>下一动作接触停帧</button>
      <button onClick={()=>runtime.current?.inspection?.inspectCharacter('horizontal')}>检视横砍止点</button>
      <button onClick={()=>runtime.current?.inspection?.inspectCharacter('vertical')}>检视竖劈止点</button>
      <button onClick={()=>runtime.current?.inspection?.inspectCharacter(null)}>结束动作检视</button>
      <button onClick={()=>startRecording('walkthrough')} disabled={capturing}>
        {capturing && recordMode.current==='walkthrough' ? "录制漫步中…" : "录制20秒漫步"}
      </button>
      <button onClick={()=>startRecording('forestry')} disabled={capturing}>
        {capturing && recordMode.current==='forestry' ? "录制采伐中…" : "录制20秒采伐"}
      </button>
      <button onClick={()=>startRecording('gathering')} disabled={capturing}>{capturing && recordMode.current==='gathering' ? '录制采集中…' : '录制20秒采集'}</button>
      {recordUrl && (
        <>
        <video
          src={recordUrl}
          controls
          width="300"
          aria-label={recordMode.current==='forestry' ? '山谷采伐录像' : '山谷漫步录像'}
        />
        {import.meta.env.DEV && <button onClick={saveRecording} disabled={capturing}>保存录像到沙盒</button>}
        {recordSaved && <p role="status">{recordSaved}</p>}
        </>
      )}
      <pre
        id="runtime-stats"
        data-audit-ready={Number(snapshot.stats.samples) > 90}
        data-runtime-version={snapshotVersion}
      >
        {JSON.stringify({ current: snapshot.stats, audit }, null, 2)}
      </pre>
    </details>
  );
}
