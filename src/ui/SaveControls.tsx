import {TextPages} from './ItemBrowser.tsx';
import {ActionLine,SceneAction} from './SceneActions.tsx';
import { useState } from 'react';
import type { SaveStatus } from '../app/save-controller.ts';
export function SaveControls({ status, onSave, onReload, onRestore, onExport }: {
  status: SaveStatus; onSave: () => Promise<unknown>; onReload: () => Promise<unknown>;
  onRestore: () => Promise<unknown>; onExport: (which: 'primary' | 'backup') => Promise<string | null>;
}) {
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  const [pending,setPending] = useState<'load'|'restore'|null>(null);
  const waiting = busy || status.state === 'loading' || status.state === 'saving';
  const run = async (operation: () => Promise<unknown>) => {
    setBusy(true); setNotice('');
    try { await operation(); } catch (error) { setNotice(`操作未完成：${error instanceof Error ? error.message : String(error)}`); }
    finally { setBusy(false); }
  };
  const download = async (which: 'primary' | 'backup') => {
    const raw = await onExport(which);
    if (raw === null) { setNotice('尚无这份存档记录。'); return; }
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `home-of-woods-${which}.json`; link.click();
    URL.revokeObjectURL(url);
  };
  const restore=pending==='restore';
  return <section className="save-controls" aria-label="世界存档" aria-busy={waiting}>
    <ActionLine icon="note-box" title="当前进度" detail={<span role="status">{notice||status.message}</span>}>
      <SceneAction disabled={waiting||!status.canSave} onClick={()=>{setPending(null);void run(onSave);}}>保存世界</SceneAction>
    </ActionLine>
    <div className="save-options" data-ui-grid="content">
      <div className="scene-pair" data-ui-grid="row">
        <SceneAction emphasis="quiet" disabled={waiting||!status.hasPrimary} onClick={()=>void run(()=>download('primary'))}>导出主档</SceneAction>
        <SceneAction emphasis="quiet" disabled={waiting||!status.hasBackup} onClick={()=>void run(()=>download('backup'))}>导出备份</SceneAction>
      </div>
      <div className="scene-pair" data-ui-grid="row">
        <SceneAction emphasis="quiet" aria-expanded={pending==='load'} disabled={waiting}
          onClick={()=>setPending(pending==='load'?null:'load')}>重新读取</SceneAction>
        <SceneAction emphasis="quiet" aria-expanded={restore} disabled={waiting||!status.canRestore}
          onClick={()=>setPending(restore?null:'restore')}>恢复副本</SceneAction>
      </div>
    </div>
    {pending&&<div className="scene-summary" data-ui-grid="row">
      <p id="save-consequence" role="status">{restore?'主档和备份都会被有效副本覆盖。可以先导出留底。':'回到上次保存的进度，未保存的改动会丢失。'}</p>
      <div className="scene-pair">
        <SceneAction disabled={waiting} emphasis="quiet" onClick={()=>setPending(null)}>取消</SceneAction>
        <SceneAction disabled={waiting||(restore&&!status.canRestore)} aria-describedby="save-consequence"
          onClick={()=>{setPending(null);void run(restore?onRestore:onReload);}}>{restore?'确认恢复':'确认读取'}</SceneAction>
      </div>
    </div>}
    {status.diagnostics.length>0&&<TextPages text={status.diagnostics.join('；')} size={60}/>}
  </section>;
}
