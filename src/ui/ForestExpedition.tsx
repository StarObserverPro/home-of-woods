import {useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import type {PointerEvent as ReactPointerEvent, ReactNode} from 'react';
import type {ForestExpeditionRuntime} from '../app/forest-expedition-runtime.ts';
import {EXPEDITIONS, EXPEDITION_BY_ID} from '../content/forest-expedition.ts';
import type {ExpeditionWoodSpec} from '../content/expedition-resources.ts';
import type {ExpeditionPoint} from '../content/forest-expedition.ts';
import type {ForestExpeditionSnapshot} from '../domain/forest-expedition.ts';
import type {CarryIntent} from '../domain/carrying.ts';
import {Help,mountHints} from './Hints.tsx';
import {GameIcon} from './GameIcon.tsx';
import {itemIcon} from './art-icons.ts';
import {TimberButton, TimberHeading, TimberPanel} from './timber/components.tsx';
import {useWindowFocus} from './timber/use-window-focus.ts';
import './timber/theme.css';
import './forest-expedition.css';

type WindowName = 'bag' | 'sources' | 'supply' | 'pause';
type BagTab = 'carried' | 'stored' | 'ground';
type Source = ForestExpeditionSnapshot['sources'][number];
type GroundStack = ForestExpeditionSnapshot['ground'][number];
type Action = NonNullable<ForestExpeditionSnapshot['action']>;

const decimal = (value: number) => Number(value.toFixed(1)).toString();
const distanceLabel = (value: number) => `约 ${Math.ceil(value)} 米`;
const durationLabel = (seconds: number) => seconds < 60 ? `${Math.ceil(seconds)} 秒` : `${Math.ceil(seconds / 60)} 分钟`;
const pendingLabel = (mapId: keyof typeof EXPEDITION_BY_ID | null) => mapId ? `${EXPEDITION_BY_ID[mapId].name}的长材待归架` : '';
function sourceStatus(source: Source) {
  const stock = source.depleted
    ? source.recoverable ? `${durationLabel(source.waitSeconds)}后再来` : '已收取'
    : `剩 ${source.remaining} ${source.unit}`;
  return source.near ? stock : `${distanceLabel(source.distance)} · ${stock}`;
}

function ProduceName({itemId,wood,children}:{itemId:string;wood?:ExpeditionWoodSpec;children:ReactNode}) {
  return <span className="expedition-produce-name"><GameIcon name={itemIcon(itemId,wood)} size={28}/><span>{children}</span></span>;
}

/** Lists retain their place while distances and quantities change. */
function PagedList<T>({items, render, label, empty, pageSize = 4}: {
  items: readonly T[]; render: (item: T) => ReactNode; label: string; empty: string; pageSize?: number;
}) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, pages - 1);
  useEffect(() => {setPage(0);}, [label]);
  return <section className="expedition-list" aria-label={label} data-ui-grid="content">
    {items.length ? <div className="expedition-rows">{items.slice(current * pageSize, (current + 1) * pageSize).map(render)}</div>
      : <p className="expedition-empty">{empty}</p>}
    {pages > 1 && <nav className="expedition-pager" aria-label={`${label}分页`} data-ui-grid="row">
      <TimberButton emphasis="quiet" aria-label={`${label}上一页`} disabled={current === 0} onClick={() => setPage(current - 1)}>上一页</TimberButton>
      <span aria-live="polite">{current + 1} / {pages}</span>
      <TimberButton emphasis="quiet" aria-label={`${label}下一页`} disabled={current + 1 === pages} onClick={() => setPage(current + 1)}>下一页</TimberButton>
    </nav>}
  </section>;
}

function ActionProgress({action, suspended, onCancel}: {action: Action; suspended: boolean; onCancel: () => void}) {
  return <section className="expedition-progress" data-ui-grid="notice" aria-label="当前动作" aria-busy="true">
    <div className="expedition-progress-text"><strong>{action.name}</strong><span>{suspended ? '已暂停' : `还需 ${durationLabel(action.remainingSeconds)}`}</span>
      <progress max={1} value={action.progress} aria-label={`${action.name}进度`}/></div>
    <TimberButton emphasis="quiet" onClick={onCancel}>取消</TimberButton>
  </section>;
}

function DirectionButton({label, children, x, y, runtime, className}: {
  label: string; children: ReactNode; x: number; y: number; runtime: ForestExpeditionRuntime; className: string;
}) {
  const stop = () => runtime.setMoveVector(0, 0);
  const start = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    runtime.setMoveVector(x, y);
  };
  return <TimberButton className={className} emphasis="quiet" aria-label={label}
    onPointerDown={start} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
    onKeyDown={event => {if (event.key === ' ' || event.key === 'Enter') {event.preventDefault(); runtime.setMoveVector(x, y);}}}
    onKeyUp={stop} onBlur={stop}>{children}</TimberButton>;
}

/** The runtime owns every game fact; this component owns only open windows and their focus. */
export function ForestExpeditionApp({runtime,onReturn,returnLabel='回营地'}: {runtime: ForestExpeditionRuntime;onReturn?:()=>void;returnLabel?:string}) {
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>mountHints(root.current!),[]);
  const view = useSyncExternalStore(runtime.subscribe, runtime.snapshot, runtime.snapshot);
  const {domain, layout} = view;
  const [panel, setPanel] = useState<WindowName | null>(null);
  const [bagTab, setBagTab] = useState<BagTab>('carried');

  useEffect(() => () => {runtime.setPanelOpen(false); runtime.setMoveVector(0, 0);}, [runtime]);
  useWindowFocus(panel ? '.expedition-window' : null, panel);

  // Gate input synchronously: an ensuing walk command must not be cleared by a late open effect.
  const changePanel = useCallback((next: WindowName | null) => {
    runtime.setPanelOpen(next !== null);
    setPanel(next);
  }, [runtime]);
  const closePanel = useCallback(() => changePanel(null), [changePanel]);
  const resume = useCallback(() => {closePanel(); runtime.setPaused(false);}, [closePanel, runtime]);
  const togglePause = useCallback(() => {
    if (runtime.snapshot().paused) resume();
    else {runtime.setPaused(true); changePanel('pause');}
  }, [changePanel, resume, runtime]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation();
        if (panel === 'pause') resume();
        else if (panel) closePanel();
        else togglePause();
      } else if (event.key.toLowerCase() === 'b') {
        event.preventDefault(); event.stopPropagation();
        if (panel === 'pause') return;
        changePanel(panel === 'bag' ? null : 'bag');
      }
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [panel, closePanel, resume, togglePause, changePanel]);

  const walk = (point: ExpeditionPoint) => {closePanel(); runtime.walkTo(point);};
  const supply = () => {
    if (domain.storage.near) changePanel('supply');
    else {closePanel(); runtime.returnToSupply();}
  };
  const inspectSource = (source: Source, approach = false) => {
    closePanel(); runtime.select({kind: 'source', id: source.id});
    if (approach) runtime.walkTo(source.point);
  };
  const inspectGround = (stack: GroundStack) => {
    closePanel(); runtime.select({kind: 'drop', key: stack.key}); runtime.walkTo(stack.point);
  };
  const process = (recipeId: string) => {
    if(runtime.process(recipeId))closePanel();
  };
  const carry = (intent:CarryIntent) => {if(runtime.carry(intent))closePanel();};
  const sources = useMemo(() => [...domain.sources].sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id)), [domain.sources]);
  const ground = useMemo(() => [...domain.ground].sort((a, b) => a.distance - b.distance || a.key.localeCompare(b.key)), [domain.ground]);
  const selected = view.selected;
  const selectedSource = selected?.kind === 'source' ? domain.sources.find(source => source.id === selected.id) : undefined;
  const selectedDrop = selected?.kind === 'drop' ? domain.ground.find(stack => stack.key === selected.key) : undefined;
  const selectedLandmark = selected?.kind === 'landmark' ? layout.landmarks.find(mark => mark.id === selected.id) : undefined;
  const landmarkTree = selectedLandmark ? layout.trees.find(tree => tree.id === selectedLandmark.treeId) : undefined;
  const landmarkHabitat = landmarkTree ? layout.habitats.find(habitat => habitat.id === landmarkTree.habitatId) : undefined;
  const title = panel === 'bag' ? '整理行囊' : panel === 'sources' ? '林间物产' : panel === 'supply' ? '补给与加工' : '歇一会儿';
  const busy = !!domain.action;
  const timberQuota = `长材额度 ${domain.timber.remaining} / ${domain.timber.limit}`;
  const targetReason = !panel && !busy && (selectedSource && !selectedSource.depleted
    ? selectedSource.reason : selectedDrop?.near && selectedDrop.takeReason);
  const [dismissed, dismiss] = useState(-1);
  const lastMessage = dismissed === view.messageId || targetReason === view.message ? '' : view.message;
  useEffect(()=>{
    if (!view.message) return;
    const timer=setTimeout(()=>dismiss(view.messageId),4500);
    return ()=>clearTimeout(timer);
  },[view.message,view.messageId]);
  const instructions={
    bag:bagTab==='stored'?'三片林地共用补给架。回营时，寄存的材料留在架上。':
      bagTab==='ground'?'放下的材料留在这片林地，回来还能拿。':'随身物品会带回营地。打捆能省空间，重量不变。',
    sources:'物产从近到远排列。点「查看」选中目标，走近后再采集。三片林地共用长材额度。',
    supply:'先把原料存到架上。成品可从「行囊」的「寄存」里取回。收液罐只能领一次，熬完糖浆会归还空罐。',
    pause:'点地面或用方向键行走，按住 Shift 小跑。拖动转镜头，双指或滚轮缩放。按 B 看行囊，Esc 关闭窗口。'+
      (onReturn?'走回小径出口可换林地或'+returnLabel+'。':'三片林地共用行囊、补给架和长材额度。'),
  };

  function renderBag() {
    return <>
      <nav className="expedition-tabs" aria-label="物品所在位置" data-ui-grid="row">
        {([['carried', '随身'], ['stored', '寄存'], ['ground', '地面']] as const).map(([tab, name]) =>
          <TimberButton key={tab} emphasis="quiet" aria-pressed={bagTab === tab} onClick={() => setBagTab(tab)}>{name} <span>{domain[tab].length}</span></TimberButton>)}
      </nav>
      <div className="expedition-load" data-ui-grid="row">
        <p>负重 {decimal(domain.carryLoad.weight)} / {decimal(domain.carryLoad.weightLimit)}<br/><span>空间 {decimal(domain.carryLoad.bulk)} / {decimal(domain.carryLoad.bulkLimit)}</span><br/><span>{timberQuota}</span></p>
        <TimberButton emphasis="quiet" disabled={busy || view.paused} aria-pressed={domain.carryMethod === 'bundle'} onClick={() => runtime.carry({kind: 'method', method: domain.carryMethod === 'bundle' ? 'hands' : 'bundle'})}>{domain.carryMethod === 'bundle' ? '解开束带' : '整理打捆'}</TimberButton>
      </div>
      {!domain.storage.near && bagTab !== 'ground' && domain[bagTab].length > 0 &&
        <TimberButton disabled={busy || view.paused} onClick={supply}>去补给架</TimberButton>}
      {bagTab === 'carried' && <PagedList items={domain.carried} label="随身物品" empty="行囊空空" render={stack =>
        <div key={stack.key} className="expedition-stock-row" data-ui-grid="row">
          <div className="expedition-row-copy"><strong><ProduceName itemId={stack.itemId} wood={stack.wood}>{stack.name} × {stack.quantity}</ProduceName></strong>{stack.pendingMapId && <small>{pendingLabel(stack.pendingMapId)}</small>}</div>
          <div className="expedition-row-actions"><TimberButton emphasis="quiet" disabled={busy || view.paused} aria-label={`放下全部${stack.name}`} onClick={() => carry({kind: 'drop', key: stack.key, quantity: 'max'})}>放下</TimberButton>
            {domain.storage.near && <TimberButton disabled={busy || view.paused} aria-label={`存入全部${stack.name}`} onClick={() => carry({kind: 'store', key: stack.key})}>存入</TimberButton>}</div>
        </div>}/>}
      {bagTab === 'stored' && <>
        <PagedList items={domain.stored} label="寄存物品" empty="架上暂无材料" render={stack =>
          <div key={stack.key} className="expedition-stock-row" data-ui-grid="row"><div className="expedition-row-copy"><strong><ProduceName itemId={stack.itemId} wood={stack.wood}>{stack.name} × {stack.quantity}</ProduceName></strong></div>
            {domain.storage.near && <div className="expedition-row-actions"><TimberButton disabled={busy || view.paused} aria-label={`取回一份${stack.name}`} onClick={() => carry({kind: 'withdraw', key: stack.key, quantity: 1})}>取一份</TimberButton>
              {stack.quantity > 1 && <TimberButton emphasis="quiet" disabled={busy || view.paused} aria-label={`尽量取回${stack.name}`} onClick={() => carry({kind: 'withdraw', key: stack.key, quantity: 'max'})}>尽量取</TimberButton>}</div>}
          </div>}/>
      </>}
      {bagTab === 'ground' && <>
        <PagedList items={ground} label="地面物品" empty="地面暂无材料" render={stack =>
          <div key={stack.key} className="expedition-stock-row" data-ui-grid="row"><div className="expedition-row-copy"><strong><ProduceName itemId={stack.itemId} wood={stack.wood}>{stack.name} × {stack.quantity}</ProduceName></strong>{!stack.near && <span>{distanceLabel(stack.distance)}</span>}{!busy && stack.near && stack.takeReason && <small>{stack.takeReason}</small>}</div>
            <TimberButton disabled={view.paused || (stack.near && !!stack.takeReason)} onClick={() => stack.near ? carry({kind: 'take', key: stack.key, quantity: 'max'}) : inspectGround(stack)}>{stack.near ? '拿起来' : '走近'}</TimberButton>
          </div>}/>
      </>}
      {domain.carryLoad.reason && <p className="expedition-note" role="status">{domain.carryLoad.reason}</p>}
    </>;
  }

  function renderSources() {
    return <>
      <PagedList items={sources} label="附近物产" empty="附近暂无物产" render={source =>
        <div key={source.id} className="expedition-source-row" data-ui-grid="row" data-source-id={source.id}>
          <div className="expedition-row-copy"><strong><ProduceName itemId={source.itemId} wood={source.wood}>{source.name}</ProduceName></strong><span>{sourceStatus(source)}</span></div>
          <div className="expedition-row-actions"><TimberButton emphasis="quiet" onClick={() => inspectSource(source)}>查看</TimberButton>{!source.near && <TimberButton disabled={view.paused} onClick={() => inspectSource(source, true)}>走近</TimberButton>}</div>
        </div>}/>
      <div className="expedition-landmark-list" data-ui-grid="content"><h3>地标</h3>
        {layout.landmarks.map(mark => <TimberButton key={mark.id} emphasis="quiet" onClick={() => {closePanel(); runtime.select({kind: 'landmark', id: mark.id});}}>{mark.name}</TimberButton>)}
      </div>
    </>;
  }

  function renderSupply() {
    return <>
      <div className="expedition-supply-actions" data-ui-grid="row">
        <TimberButton disabled={!domain.storage.near || !domain.carried.length || busy || view.paused} onClick={() => carry({kind: 'store'})}>存入随身物品</TimberButton>
        <TimberButton emphasis="quiet" disabled={!domain.storage.canClaimContainer || view.paused} onClick={() => {if(runtime.claimContainer())closePanel();}}>{domain.storage.containerIssued ? '收液罐已领' : '领取收液罐'}</TimberButton>
      </div>
      {!domain.storage.near && <TimberButton onClick={() => {closePanel(); runtime.returnToSupply();}}>走回补给架</TimberButton>}
      <PagedList items={domain.recipes} pageSize={2} label="林间加工" empty="暂无配方" render={recipe =>
        <div key={recipe.id} className="expedition-recipe" data-ui-grid="content">
          <div className="expedition-recipe-heading" data-ui-grid="row"><strong>{recipe.name}</strong><span>{durationLabel(recipe.durationSeconds)}</span>
            <Help label={recipe.name+'说明'} text={recipe.description}/>
          </div>
          <ul className="expedition-recipe-ingredients" aria-label="原料" data-ui-grid="row">
            {recipe.inputs.map(input=><li key={input.label}>
              <div className="expedition-recipe-icons" aria-hidden="true">
                {input.itemIds.map(itemId=><GameIcon key={itemId} name={itemIcon(itemId)} size={24}/>)}
              </div>
              <span>{input.label} × {input.quantity}</span>
            </li>)}
          </ul>
          <div className="expedition-recipe-bottom" data-ui-grid="row"><div>
            <ul className="expedition-recipe-yield" aria-label="产物" data-ui-grid="content">
              {recipe.outputs.map(output=><li key={output.itemId}>
                <ProduceName itemId={output.itemId}>{output.name} × {output.quantity}</ProduceName>
              </li>)}
            </ul>
            {recipe.missing.length > 0 && <small>{recipe.missing.join('，')}</small>}</div><TimberButton disabled={!recipe.enabled || view.paused} onClick={() => process(recipe.id)}>开始</TimberButton></div>
        </div>}/>
    </>;
  }

  function renderPause() {
    return <>
      <GameIcon name="rest" size={48}/>
      <TimberButton className="expedition-resume" onClick={resume}>继续漫步</TimberButton>
      <p className="expedition-note">{view.saveStatus === 'saved' ? '已保存' : view.saveStatus === 'pending' ? '保存中…' : view.saveWarning}</p>
    </>;
  }

  return <div ref={root} className="expedition-ui" data-expedition-map={domain.activeMapId} data-expedition-panel={panel ?? 'none'}>
    <div className="expedition-top" data-ui-grid="hud" aria-hidden={panel ? true : undefined}>
      <header className="expedition-topbar" data-ui-grid="row">
        <div className="expedition-status"><strong>{view.habitat}</strong>
          {!panel && domain.carried.length > 0 && <span>负重 {decimal(domain.carryLoad.weight)} / {decimal(domain.carryLoad.weightLimit)}</span>}
        </div>
        <nav className="expedition-map-tabs" aria-label="选择林地" data-ui-grid="row">{EXPEDITIONS.map(definition =>
          <TimberButton key={definition.id} emphasis="quiet" aria-pressed={domain.activeMapId === definition.id} disabled={busy} onClick={() => {closePanel(); runtime.switchMap(definition.id);}}>{definition.name}</TimberButton>)}
        </nav>
      </header>
    </div>

    {!panel && <div className="expedition-notices hud-notices" data-ui-grid="notice">
      {domain.action && <div data-timber-surface="slot" className="expedition-notice-surface"><ActionProgress action={domain.action} suspended={view.paused} onCancel={() => runtime.cancel()}/></div>}
      {lastMessage && <p className="expedition-message" role="status">{lastMessage}</p>}
      {view.saveStatus === 'unavailable' && <p className="expedition-save-warning" role="status">{view.saveWarning}</p>}
      {view.error && <p className="expedition-save-warning" role="alert">林地暂时停下了。重新打开页面可从已保存的位置继续。</p>}
    </div>}

    {!panel && !view.paused && <>
      <div className="expedition-movement" data-ui-grid="hud" aria-label="移动方向">
        <DirectionButton runtime={runtime} className="expedition-direction-up" label="向前走" x={0} y={-1}>↑</DirectionButton>
        <DirectionButton runtime={runtime} className="expedition-direction-left" label="向左走" x={-1} y={0}>←</DirectionButton>
        <TimberButton className="expedition-run" emphasis="quiet" aria-label={view.running ? '切换为走路' : '切换为跑步'} aria-pressed={view.running} onClick={() => runtime.setRunning(!view.running)}>{view.running ? '跑' : '走'}</TimberButton>
        <DirectionButton runtime={runtime} className="expedition-direction-right" label="向右走" x={1} y={0}>→</DirectionButton>
        <DirectionButton runtime={runtime} className="expedition-direction-down" label="向后走" x={0} y={1}>↓</DirectionButton>
      </div>
      <div className={`expedition-camera${view.selected ? ' expedition-camera-with-target' : ''}`} data-ui-grid="hud" aria-label="镜头控制">
        <TimberButton emphasis="quiet" aria-label="镜头向左转" data-hint="镜头向左转" onClick={() => runtime.orbit(36)}><GameIcon name="camera-left" size={24}/></TimberButton>
        <TimberButton emphasis="quiet" aria-label="镜头向右转" data-hint="镜头向右转" onClick={() => runtime.orbit(-36)}><GameIcon name="camera-right" size={24}/></TimberButton>
        <TimberButton emphasis="quiet" aria-label="拉近镜头" data-hint="拉近镜头" onClick={() => runtime.zoom(-160)}><GameIcon name="camera-zoom-in" size={24}/></TimberButton>
        <TimberButton emphasis="quiet" aria-label="拉远镜头" data-hint="拉远镜头" onClick={() => runtime.zoom(160)}><GameIcon name="camera-zoom-out" size={24}/></TimberButton>
        <TimberButton className="expedition-camera-reset" emphasis="quiet" aria-label="复位" data-hint="复位镜头" onClick={() => runtime.resetCamera()}><GameIcon name="camera-reset" size={26}/></TimberButton>
      </div>
    </>}

    {!panel && !domain.action && view.selected && view.selected.kind !== 'ground' && <section className="expedition-target" data-timber-surface="slot" data-ui-grid="hud" aria-label="选中目标">
      <div className="expedition-target-heading" data-ui-grid="row"><h2>{selectedSource?.name ?? selectedDrop?.name ?? selectedLandmark?.name ?? (view.selected.kind === 'supply' ? '林地补给架' : '林间物件')}</h2>
        {(selectedSource?.hint||landmarkHabitat?.note)&&<Help label="目标说明" text={selectedSource?.hint||landmarkHabitat?.note||''}/>}
        <TimberButton emphasis="quiet" aria-label="收起目标详情" onClick={() => runtime.select(null)}>×</TimberButton></div>
      {selectedSource && <><p className="expedition-target-meta">{sourceStatus(selectedSource)}</p>
        {!selectedSource.depleted && <>
          {selectedSource.timberCost > 0 && <p className="expedition-target-meta">{timberQuota}</p>}
          {targetReason && <p className="expedition-target-reason" role="status">{targetReason}</p>}
          <TimberButton disabled={view.paused || (selectedSource.near && !selectedSource.canGather)} onClick={() => runtime.primary()}>{selectedSource.actionLabel}</TimberButton>
        </>}</>}
      {selectedDrop && <><p className="expedition-target-meta">{!selectedDrop.near && distanceLabel(selectedDrop.distance)+' · '}{selectedDrop.quantity} 份</p>{targetReason && <p className="expedition-target-reason" role="status">{targetReason}</p>}
        <TimberButton disabled={view.paused || (selectedDrop.near && !!selectedDrop.takeReason)} onClick={() => runtime.primary()}>{selectedDrop.near ? '拿起来' : '走近'}</TimberButton></>}
      {selectedLandmark && <>{landmarkHabitat && <p className="expedition-target-meta">{landmarkHabitat.name}</p>}{landmarkTree && <p>约有 {Math.round(landmarkTree.height / 2)} 个人高</p>}<TimberButton disabled={view.paused} onClick={() => walk(selectedLandmark.approach)}>走近</TimberButton></>}
      {view.selected.kind === 'supply' && <>{!domain.storage.near && <p className="expedition-target-meta">{distanceLabel(Math.hypot(domain.player.x - layout.supply.x, domain.player.z - layout.supply.z))}</p>}<TimberButton disabled={view.paused} onClick={supply}>{domain.storage.near ? '打开补给架' : '走近'}</TimberButton></>}
    </section>}

    <nav className={`expedition-bottom${onReturn ? ' expedition-bottom-camp' : ''}`} aria-label="林地操作" data-ui-grid="hud" aria-hidden={panel ? true : undefined}>
      <TimberButton aria-label="行囊" data-hint="行囊" aria-pressed={panel === 'bag'} onClick={() => changePanel(panel === 'bag' ? null : 'bag')}><GameIcon name="small-pack" size={28}/><span className="touch-name">行囊</span></TimberButton>
      <TimberButton aria-label="物产" data-hint="物产" aria-pressed={panel === 'sources'} onClick={() => changePanel(panel === 'sources' ? null : 'sources')}><GameIcon name="gather" size={28}/><span className="touch-name">物产</span></TimberButton>
      <TimberButton aria-label="补给" data-hint="补给" aria-pressed={panel === 'supply'} disabled={view.paused && panel !== 'pause'} onClick={supply}><GameIcon name="log-rack" size={28}/><span className="touch-name">补给</span></TimberButton>
      {view.campExit && onReturn && <TimberButton data-timber-density="compact" disabled={busy||view.paused||view.campExit.returning} onClick={async()=>{if(await runtime.returnToCamp())onReturn();}}>
        {view.campExit.near?returnLabel:'去出口'}
      </TimberButton>}
      <TimberButton emphasis="quiet" aria-label={view.paused?'继续':'暂停'} data-hint={view.paused?'继续':'暂停 · Esc'} aria-pressed={view.paused} onClick={togglePause}>
        <GameIcon name={view.paused?'play':'pause'} size={28}/><span className="touch-name">{view.paused?'继续':'暂停'}</span>
      </TimberButton>
    </nav>

    {panel && <div className="expedition-window-layer" onPointerDown={event => {if (event.target === event.currentTarget && panel !== 'pause') closePanel();}}>
      <TimberPanel className={`expedition-window expedition-window-${panel}`} role="dialog" aria-modal="true" aria-labelledby="expedition-window-title" tabIndex={-1} onPointerDown={event => event.stopPropagation()}>
        <TimberHeading className="expedition-window-heading" data-ui-grid="row"><h2 id="expedition-window-title">{title}</h2><Help label={title+'帮助'} text={instructions[panel]}/><TimberButton emphasis="quiet" aria-label={panel === 'pause' ? '关闭暂停窗口' : '关闭窗口'} onClick={panel === 'pause' ? resume : closePanel}>×</TimberButton></TimberHeading>
        {domain.action && <ActionProgress action={domain.action} suspended onCancel={() => runtime.cancel()}/>}
        <div className="expedition-window-body" data-ui-grid="content">
          {panel === 'bag' ? renderBag() : panel === 'sources' ? renderSources() : panel === 'supply' ? renderSupply() : renderPause()}
          {panel !== 'pause' && lastMessage && <p className="expedition-window-message" data-ui-grid="notice" role="status">{lastMessage}</p>}
        </div>
      </TimberPanel>
    </div>}
  </div>;
}

export default ForestExpeditionApp;
