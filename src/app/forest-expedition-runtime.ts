import type {ExpeditionId, ExpeditionPoint} from '../content/forest-expedition.ts';
import {EXPEDITION_WORK_GROUND_REACH,EXPEDITION_WORK_STAND_TOLERANCE,expeditionSupplySurfaceAt,expeditionSupplyWorkStand,expeditionWorkGroundDistance,expeditionWorkStation,isExpeditionWorkItem} from '../content/expedition-work.ts';
import {expeditionResourceItem,EXPEDITION_RESOURCES} from '../content/expedition-resources.ts';
import type {ExpeditionStoredBatch,ExpeditionWorkBatch,ExpeditionWorkStock} from '../content/expedition-work.ts';
import {lazyExpeditionLayouts, expeditionCanStand, expeditionHabitatAt, expeditionSegmentWalkable, findExpeditionPath} from '../world/forest-expedition.ts';
import type {ExpeditionLayout} from '../world/forest-expedition.ts';
import {campExpeditionContext,nearExpeditionExit} from '../domain/camp-expedition.ts';
import {createInventory} from '../domain/inventory.ts';
import {advanceExpedition, beginExpeditionGather, beginExpeditionProcess, cancelExpeditionAction, changeExpeditionCarrying, claimExpeditionContainer,
  createForestExpedition, expeditionLoad, expeditionSnapshot, moveExpeditionPlayer, restoreForestExpedition, serializeForestExpedition, switchExpeditionMap} from '../domain/forest-expedition.ts';
import type {ExpeditionContext, ExpeditionResult, ForestExpeditionSnapshot, ForestExpeditionState} from '../domain/forest-expedition.ts';
import type {CarryIntent} from '../domain/carrying.ts';
import {createForestExpeditionScene} from '../scene/forest-expedition-scene.ts';
import type {ExpeditionPick, ExpeditionSceneView, ExpeditionTerrainPrep} from '../scene/forest-expedition-scene.ts';
import type {ExpeditionAppearance} from '../scene/expedition-actor.ts';
import type {ExpeditionWorkTransfer} from '../scene/expedition-work-view.ts';
import {createLoop} from './runtime-loop.ts';
import {timberSides} from './timber-approach.ts';

export type ExpeditionAppView = {
  domain: ForestExpeditionSnapshot; layout: ExpeditionLayout; selected: ExpeditionPick | null; habitat: string;
  message: string; messageId: number; paused: boolean; moving: boolean; running: boolean; error: string | null;
  saveWarning: string;
  saveStatus: 'saved' | 'pending' | 'unavailable';
  campExit: {near: boolean; returning: boolean} | null;
};
export type CampExpeditionSession = {
  initial: ForestExpeditionState;
  context: ExpeditionContext;
  appearance?:ExpeditionAppearance;
  takeTerrain?():ExpeditionTerrainPrep|undefined;
  checkpoint(state: ForestExpeditionState): Promise<boolean>;
  finish(state: ForestExpeditionState): Promise<boolean>;
};
const SAVE_KEY = 'home-of-woods.forest-expedition.v1';
const TRANSFER_SECONDS = .85;
type WorkStack=ForestExpeditionSnapshot['carried'][number];
const workBatch=(stack:WorkStack|undefined):ExpeditionWorkBatch|null=>stack&&isExpeditionWorkItem(stack.itemId)?
  {item:stack.itemId,sourceId:stack.sourceId,wood:stack.wood,groundYaw:stack.groundYaw}:null;

/** The one application owner for time, commands, movement, frame scheduling and sample persistence. */
export async function createForestExpeditionRuntime(canvas: HTMLCanvasElement, options: {
  /** Development harnesses may exercise the actual UI/domain without a GPU. */
  createScene?: typeof createForestExpeditionScene; storageKey?: string; camp?: CampExpeditionSession; signal?:AbortSignal;
} = {}) {
  const storageKey = options.storageKey ?? SAVE_KEY, camp = options.camp;
  const layouts=lazyExpeditionLayouts();
  const context=camp?.context??campExpeditionContext(createInventory());
  let state = camp?.initial ?? createForestExpedition(context), saveAvailable = true, saveStatus: ExpeditionAppView['saveStatus'] = 'saved';
  let message = '', messageId = 0, routeNotice = false, error: string | null = null;
  const saveFailure = '暂时无法保存，请保持页面打开。';
  let saveWarning = saveFailure;
  function notify(text: string, route = false) {
    message = text;
    messageId++;
    routeNotice = route;
  }
  function clearRouteNotice() {if (routeNotice) notify('');}
  try {if (!camp) {const saved = localStorage.getItem(storageKey); if (saved) state = restoreForestExpedition(saved, context);}}
  catch {saveAvailable = false; saveStatus = 'unavailable'; saveWarning = '无法读写林地存档，原进度已保留。';}
  const scene=await (options.createScene??createForestExpeditionScene)(canvas,camp?.appearance);
  try {
    options.signal?.throwIfAborted();
    scene.setMap(layouts[state.activeMapId],camp?.takeTerrain?.());
  } catch (error) {scene.dispose();throw error;}
  let selected: ExpeditionPick | null = null, paused = false, panelOpen = false, running = false, destroyed = false, contextLost = false, returning = false, finished = false;
  let vector = {x: 0, y: 0}, route: ExpeditionPoint[] = [], facing = Math.PI, speed = 0;
  let atDestination:(()=>void)|null=null;
  let transfer:(Omit<ExpeditionWorkTransfer,'progress'>&{startedAt:number})|null=null;
  let preferredHeld:ExpeditionWorkBatch|null=null;
  let checkpoint: Promise<void> | undefined;
  let checkpointRequested = false;
  let lastPublish = -1, lastSave = state.time, lastSavedRevision = state.revision, lastSavedTime = state.time;
  let published: ExpeditionAppView, snapshot = expeditionSnapshot(state, context);
  const listeners = new Set<() => void>(), keys = new Set<string>(), removers: (() => void)[] = [];
  const pointers = new Map<number, {x: number; y: number}>();
  let start = {x: 0, y: 0}, dragged = false, pinch = 0;
  function publish() {
    snapshot = expeditionSnapshot(state, context);
    published = {domain: snapshot, layout: layouts[state.activeMapId], selected, habitat: expeditionHabitatAt(state.activeMapId, state.player.x, state.player.z).name,
      message, messageId, paused, moving: route.length > 0 || speed > .01, running, error, saveStatus, saveWarning,
      campExit: camp ? {near: nearExpeditionExit(state,context), returning} : null};
    for (const listener of listeners) listener();
    lastPublish = state.time;
  }
  function save() {
    if (returning || finished || !saveAvailable || (lastSavedRevision === state.revision && lastSavedTime === state.time)) return;
    if (camp) {
      if (checkpoint) {checkpointRequested = true; return;}
      const captured = state;
      lastSavedRevision = state.revision; lastSavedTime = state.time; lastSave = state.time;
      saveWarning = saveFailure;
      checkpoint = camp.checkpoint(captured).then(ok => {
        if (!ok) {saveStatus = 'unavailable';lastSavedRevision=-1;}
        else if (state.revision === captured.revision) saveStatus='saved';
      }).catch(() => {saveStatus='unavailable';lastSavedRevision=-1;}).finally(() => {
        checkpoint=undefined;
        if (checkpointRequested) {checkpointRequested=false;save();}
        if (!destroyed && !finished) publish();
      });
      return;
    }
    try {localStorage.setItem(storageKey, serializeForestExpedition(state)); saveStatus = 'saved'; lastSavedRevision = state.revision; lastSavedTime = state.time; lastSave = state.time;}
    catch {saveAvailable = false; saveStatus = 'unavailable';}
  }
  function commit(result: ExpeditionResult, feedback: 'receipt' | 'failure-only' = 'receipt') {
    const before = state; state = result.state;
    // The progress card and the carrying control already show their new state.
    notify(result.ok && (state.action || feedback === 'failure-only') ? '' : result.message, !!result.approach);
    if (state !== before && saveAvailable) saveStatus = 'pending';
    save();
    publish(); return result;
  }
  function clearMovement() {keys.clear(); vector = {x: 0, y: 0}; speed = 0;}
  function clearPointers() {
    const captured = [...pointers.keys()];
    pointers.clear(); start = {x: 0, y: 0}; dragged = false; pinch = 0;
    for (const id of captured) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }
  function stopRoute() {route = []; atDestination=null; scene.destination(null);}
  function walkTo(point: ExpeditionPoint, then?:()=>void):boolean {
    if (paused) {notify('请先继续漫步。', true); publish(); return false;}
    const next = findExpeditionPath(layouts[state.activeMapId], state.player, point);
    if (!next.length) {notify('这里走不通，试试沿小径靠近。', true); publish(); return false;}
    clearRouteNotice();
    if (state.action) {
      state = cancelExpeditionAction(state).state;
      notify('已中断操作，材料未消耗。');
    }
    transfer=null;
    atDestination=then??null;
    route = next; scene.destination(point); publish(); return true;
  }
  function select(pick: ExpeditionPick | null) {
    clearRouteNotice();
    if(atDestination)stopRoute();
    if (!pick) {selected = null; publish(); return;}
    if (pick.kind === 'ground') {selected = null; walkTo(pick.point); return;}
    selected = pick; publish();
  }
  function primary() {
    if (!selected || paused) return;
    stopRoute();
    if (selected.kind === 'source') {
      const id=selected.id, stand=scene.sourceWorkStand(id,state.sources[id]?.remaining);
      const gather=()=>{
        transfer=null;
        const result=commit(beginExpeditionGather(state,id,context));
        if(result.approach)walkTo(result.approach);
        return result.ok;
      };
      if(stand&&!state.action&&state.sources[id]?.remaining>0)atWorkStand(stand,gather);else gather();
    } else if (selected.kind === 'drop') {
      carry({kind:'take',key:selected.key,quantity:'max'});
    } else if (selected.kind === 'landmark') {
      const landmark = layouts[state.activeMapId].landmarks.find(mark => mark.id === (selected as {id: string}).id);
      if (landmark) walkTo(landmark.approach);
    } else if (selected.kind === 'supply') walkTo(layouts[state.activeMapId].supply);
  }
  function atWorkStand(stand:ExpeditionPoint, perform:()=>boolean):boolean {
    if(paused || returning)return false;
    if(Math.hypot(stand.x-state.player.x,stand.z-state.player.z)>EXPEDITION_WORK_STAND_TOLERANCE)return walkTo(stand,perform);
    stopRoute();clearMovement();
    return perform();
  }
  function heldStack(rows:readonly WorkStack[]) {
    const wanted=preferredHeld;
    return (wanted&&rows.find(row=>row.itemId===wanted.item&&row.sourceId===wanted.sourceId&&
      row.wood?.straightness===wanted.wood?.straightness&&row.wood?.lengthMm===wanted.wood?.lengthMm))
      ??rows.find(row=>row.itemId==='wood')??rows.find(row=>isExpeditionWorkItem(row.itemId));
  }
  function workDropPoint(batch:ExpeditionWorkBatch):ExpeditionPoint|undefined {
    const map=layouts[state.activeMapId];
    const reach=expeditionWorkGroundDistance(batch.item),grip=scene.groundWorkContact(batch,state.player);
    const span=batch.item==='wood'?Math.min(2,(batch.wood?.lengthMm??2600)/2000):0;
    const directions=batch.item==='wood'?timberSides(batch.groundYaw??0,facing):[facing,facing+Math.PI,facing+Math.PI/2,facing-Math.PI/2];
    for(const direction of directions){
      const dx=state.player.x+Math.sin(direction)*reach-grip.x,dz=state.player.z+Math.cos(direction)*reach-grip.z;
      const fit=Math.min(1,EXPEDITION_WORK_GROUND_REACH/Math.max(.01,Math.hypot(dx,dz)));
      const point={x:state.player.x+dx*fit,z:state.player.z+dz*fit};
      if(!expeditionCanStand(map,point.x,point.z)||!expeditionSegmentWalkable(map,state.player,point,.24))continue;
      const ends=span?[{x:point.x-span,z:point.z},point,{x:point.x+span,z:point.z}]:[point];
      if(ends.every(end=>!expeditionSupplySurfaceAt(map.supply,end,.16)&&expeditionCanStand(map,end.x,end.z,.16)))return point;
    }
  }
  function carry(intent:CarryIntent):boolean {
    const rows=intent.kind==='take'?snapshot.ground:intent.kind==='withdraw'?snapshot.stored:snapshot.carried;
    const stack='key' in intent&&intent.key?rows.find(row=>row.key===intent.key):intent.kind==='store'?heldStack(rows):undefined;
    const batch=workBatch(stack);
    const visual=batch&&intent.kind!=='method'?{...batch,kind:intent.kind}:null;
    const groundPoint=intent.kind==='take'?snapshot.ground.find(row=>row.key===intent.key)?.point:undefined;
    const perform=()=>{
      const dropPoint=visual?.kind==='drop'?workDropPoint(visual):undefined;
      if(visual?.kind==='drop'&&!dropPoint&&visual.item==='wood'){
        notify('请到能放下整根木料的空地。');publish();return false;
      }
      const previousGround=snapshot.ground;
      const result=commit(changeExpeditionCarrying(state,intent,context,dropPoint),intent.kind==='method'?'failure-only':'receipt');
      if(result.approach)walkTo(result.approach);
      if(!result.ok||!visual)return false;
      if(intent.kind==='take'&&selected?.kind==='drop'&&selected.key===intent.key&&!snapshot.ground.some(row=>row.key===intent.key)){
        selected=null;publish();
      }
      const point=intent.kind==='drop'?(dropPoint??state.player):groundPoint;
      const after=visual.kind==='take'?snapshot.ground:visual.kind==='withdraw'?snapshot.stored:snapshot.carried;
      const quantity=stack?stack.quantity-(after.find(row=>row.key===stack.key)?.quantity??0):1;
      const placed=visual.kind==='drop'&&point?snapshot.ground.find(row=>row.itemId===visual.item&&row.sourceId===visual.sourceId&&
        row.x===point.x&&row.z===point.z&&row.quantity>(previousGround.find(before=>row.key===before.key)?.quantity??0)):undefined;
      if(visual.kind==='take'||visual.kind==='withdraw')preferredHeld=visual;
      transfer={...visual,startedAt:state.time,point,quantity,groundKey:placed?.key??(visual.kind==='take'?stack?.key:undefined)};
      return true;
    };
    const station=visual&&(intent.kind==='store'||intent.kind==='withdraw')?expeditionWorkStation(visual.item):null;
    if(visual&&groundPoint&&!state.action){
      const grip=scene.groundWorkContact(visual,groundPoint),reach=expeditionWorkGroundDistance(visual.item);
      const dx=state.player.x-grip.x,dz=state.player.z-grip.z,distance=Math.hypot(dx,dz);
      const stands=visual.item==='wood'?timberSides(visual.groundYaw??0,Math.atan2(dx,dz))
        .map(angle=>({x:grip.x+Math.sin(angle)*reach,z:grip.z+Math.cos(angle)*reach})):
        [{x:grip.x+(distance>.01?dx/distance:0)*reach,z:grip.z+(distance>.01?dz/distance:1)*reach}];
      const map=layouts[state.activeMapId];
      for(const stand of stands){
        if(!expeditionSupplySurfaceAt(map.supply,stand,0)&&expeditionCanStand(map,stand.x,stand.z)&&
          expeditionSegmentWalkable(map,stand,groundPoint,.20))return atWorkStand(stand,perform);
      }
    }
    return station&&!state.action?atWorkStand(expeditionSupplyWorkStand(layouts[state.activeMapId].supply,station),perform):perform();
  }
  function process(recipeId:string):boolean {
    const station=expeditionWorkStation(recipeId);
    const start=()=>{transfer=null; return commit(beginExpeditionProcess(state,recipeId,context)).ok;};
    return station&&!state.action?atWorkStand(expeditionSupplyWorkStand(layouts[state.activeMapId].supply,station),start):start();
  }
  function claimContainer():boolean {
    const claim=()=>{
      const result=commit(claimExpeditionContainer(state,context));
      if(!result.ok)return false;
      preferredHeld={item:'sap-can'}; transfer={kind:'withdraw',item:'sap-can',startedAt:state.time}; return true;
    };
    return state.action?claim():atWorkStand(expeditionSupplyWorkStand(layouts[state.activeMapId].supply,'sap'),claim);
  }
  function switchMap(id: ExpeditionId) {
    if (id === state.activeMapId || returning) return;
    if (camp && !nearExpeditionExit(state,context)) {
      if (walkTo(layouts[state.activeMapId].spawn)) {notify('到出口后，再选一次林地。', true);publish();}
      return;
    }
    const from = camp ? {...state,positions:{...state.positions,[id]:layouts[id].spawn}} : state;
    const result = switchExpeditionMap(from, id, context); if (!result.ok) {commit(result); return;}
    clearMovement(); clearPointers(); stopRoute(); transfer=null; selected = null; state = result.state; notify('');
    scene.setMap(layouts[id]); scene.resetCamera(); save(); publish(); render(0);
  }
  function move(dt: number) {
    const x = vector.x + (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    const z = vector.y + (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
    const manual = Math.hypot(x, z) > .05;
    if (!manual && !route.length) {speed = 0; return;}
    if (manual) {stopRoute();clearRouteNotice();}
    let dx: number, dz: number, available = Infinity;
    if (manual) {const yaw = scene.yaw(), length = Math.max(1, Math.hypot(x, z)); dx = (x * Math.cos(yaw) + z * Math.sin(yaw)) / length; dz = (-x * Math.sin(yaw) + z * Math.cos(yaw)) / length;}
    else {
      const next = route[0]; dx = next.x - state.player.x; dz = next.z - state.player.z; available = Math.hypot(dx, dz);
      if (available < .006) {
        route.shift(); speed=0;
        if(!route.length){const arriving=atDestination;stopRoute();arriving?.();}
        return;
      }
      dx /= available; dz /= available;
    }
    const pace=running||keys.has('shift')?scene.runSpeed:scene.walkSpeed;
    const amount=Math.min(available,pace*expeditionLoad(state).speed*dt);
    const from = state.player, next = {x: from.x + dx * amount, z: from.z + dz * amount}, layout = layouts[state.activeMapId];
    let destination: ExpeditionPoint | null = expeditionSegmentWalkable(layout, from, next) ? next : null;
    // A manual nudge can slide along a trunk; click paths are already checked as full segments.
    if (!destination && manual) for (const candidate of [{x: next.x, z: from.z}, {x: from.x, z: next.z}]) {
      if (expeditionSegmentWalkable(layout, from, candidate)) {destination = candidate; break;}
    }
    if (destination) {
      const result = moveExpeditionPlayer(state, destination, context); state = result.state;
      if(Math.hypot(state.player.x-from.x,state.player.z-from.z)>.00001)transfer=null;
      if (result.message) notify(result.message, !result.ok);
      const actualX = state.player.x - from.x, actualZ = state.player.z - from.z;
      speed = dt > 0 ? Math.hypot(actualX, actualZ) / dt : 0;
      if (speed > .01) facing = Math.atan2(actualX, actualZ);
      if (saveAvailable) saveStatus = 'pending';
    } else {speed = 0; if (!manual) {stopRoute(); notify('前面过不去，换个落脚点。', true);}}
  }
  function render(dt: number) {
    const action=state.action;
    const gathering=action?Math.max(0,Math.min(1,(state.time-action.startedAt)/(action.finishAt-action.startedAt))):null;
    const held=workBatch(heldStack(snapshot.carried));
    const stored:ExpeditionWorkStock={};
    const storedBatches:ExpeditionStoredBatch[]=[];
    for(const stack of snapshot.stored){
      const batch=workBatch(stack);
      if(batch){stored[batch.item]=(stored[batch.item]??0)+stack.quantity;storedBatches.push({...batch,quantity:stack.quantity});}
    }
    const transferProgress=transfer?Math.min(1,(state.time-transfer.startedAt)/TRANSFER_SECONDS):1;
    if(transferProgress>=1)transfer=null;
    const view: ExpeditionSceneView = {player: {...state.player, facing, speed}, gathering, carryingWood: snapshot.carried.some(stack => stack.itemId === 'wood' || stack.itemId === 'branch'), sources: state.sources, drops: snapshot.ground, selected,
      work:{time:state.time,action,progress:gathering,transfer:transfer?{...transfer,progress:transferProgress}:null,
        held:held?.item??null,heldBatch:held??undefined,stored,storedBatches,sapCanIssued:state.sapCanIssued}};
    scene.render(view, dt);
  }
  function tick(dt: number, draw = true) {
    if (destroyed) return;
    const active = !returning && !paused && !panelOpen && !contextLost;
    if (active) {
      move(dt);
      const previous=state.action, settled=state.lastSettledAction;
      const result = advanceExpedition(state, state.time + dt, context), changed = result.state.revision !== state.revision; state = result.state;
      if(previous?.kind==='gather'&&state.lastSettledAction!==settled){
        const role=layouts[previous.mapId].resourceSites.find(site=>site.id===previous.sourceId)?.role;
        const item=role&&expeditionResourceItem(role,previous.mapId);
        if(role&&item&&isExpeditionWorkItem(item)&&EXPEDITION_RESOURCES[role].destination==='carried')
          preferredHeld={item,sourceId:previous.sourceId,wood:EXPEDITION_RESOURCES[role].woodSpec};
      }
      if (result.message) notify(result.message);
      if (changed) {save(); publish();}
      if (state.time - lastSave >= 3) save();
    }
    if (state.time - lastPublish > .12 || lastPublish < 0) publish();
    if (draw) render(active ? dt : 0);
  }
  const loop = createLoop(dt => {try {tick(dt);} catch (failure) {paused = true; error = failure instanceof Error ? failure.message : '林地暂时停下了'; clearMovement(); publish();}},
    {request: callback => window.requestAnimationFrame(callback), cancel: id => window.cancelAnimationFrame(id)}, clearMovement);

  function listen<T extends EventTarget>(target: T, type: string, callback: EventListener, options?: AddEventListenerOptions) {
    target.addEventListener(type, callback, options); removers.push(() => target.removeEventListener(type, callback, options));
  }
  listen(window, 'keydown', ((event: KeyboardEvent) => {
    if (returning || panelOpen || event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
    const key = event.key.toLowerCase();
    if (['w','a','s','d','arrowup','arrowleft','arrowdown','arrowright','shift'].includes(key)) {if (!paused) {event.preventDefault(); keys.add(key);}}
    if (event.repeat) return;
    if (key === 'q') scene.orbit(18); else if (key === 'e') scene.orbit(-18);
  }) as EventListener);
  listen(window, 'keyup', ((event: KeyboardEvent) => {keys.delete(event.key.toLowerCase());}) as EventListener);
  listen(window, 'blur', (() => {clearMovement(); clearPointers(); save();}) as EventListener);
  listen(document, 'visibilitychange', (() => {clearMovement(); clearPointers(); save(); loop.setPaused(document.hidden || contextLost || returning);}) as EventListener);
  listen(canvas, 'webglcontextlost', (event => {
    event.preventDefault(); contextLost = true; clearMovement(); clearPointers(); stopRoute(); save(); loop.setPaused(true);
    notify('画面中断，游戏已暂停。'); publish();
  }) as EventListener);
  listen(canvas, 'webglcontextrestored', (() => {
    if (destroyed) return; contextLost = false; notify(''); publish(); loop.setPaused(document.hidden || returning);
  }) as EventListener);
  listen(window, 'pagehide', (() => save()) as EventListener);
  listen(canvas, 'contextmenu', (event => event.preventDefault()) as EventListener);
  listen(canvas, 'pointerdown', ((event: PointerEvent) => {
    if (returning || panelOpen || paused || contextLost || document.hidden || destroyed) return;
    canvas.setPointerCapture(event.pointerId); pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
    if (pointers.size === 1) {start = {x: event.clientX, y: event.clientY}; dragged = false;}
    if (pointers.size === 2) {const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); dragged = true;}
  }) as EventListener);
  listen(canvas, 'pointermove', ((event: PointerEvent) => {
    const previous = pointers.get(event.pointerId); if (!previous || returning || panelOpen || paused || contextLost || document.hidden || destroyed) return;
    const dx = event.clientX - previous.x, dy = event.clientY - previous.y;
    pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
    if (pointers.size === 2) {const [a, b] = [...pointers.values()], current = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) scene.zoom((pinch - current) * 4); pinch = current;}
    else if (pointers.size === 1 && (dragged || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 7)) {dragged = true; scene.orbit(dx, dy);}
  }) as EventListener);
  listen(canvas, 'pointerup', ((event: PointerEvent) => {
    if (!pointers.has(event.pointerId)) return;
    if (!dragged && !returning && !panelOpen && !paused && !contextLost && !document.hidden && !destroyed) select(scene.pick(event.clientX, event.clientY));
    pointers.delete(event.pointerId); pinch = 0;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  }) as EventListener);
  listen(canvas, 'pointercancel', (() => clearPointers()) as EventListener);
  listen(canvas, 'lostpointercapture', ((event: PointerEvent) => {if (pointers.has(event.pointerId)) clearPointers();}) as EventListener);
  listen(canvas, 'wheel', ((event: WheelEvent) => {if (!panelOpen) {event.preventDefault(); scene.zoom(event.deltaY);}}) as EventListener, {passive: false});
  const resizeObserver = new ResizeObserver(() => scene.resize()); resizeObserver.observe(canvas);
  try {publish();render(0);loop.setPaused(document.hidden);}
  catch(error) {
    loop.destroy();removers.forEach(remove=>remove());resizeObserver.disconnect();scene.dispose();
    throw error;
  }
  const runtime = {
    snapshot: () => published,
    subscribe(listener: () => void) {listeners.add(listener); return () => {listeners.delete(listener);};},
    switchMap, select, primary, walkTo,
    async returnToCamp() {
      if (!camp || returning || paused || state.action) return false;
      if (!nearExpeditionExit(state,context)) {
        selected=null;
        walkTo(layouts[state.activeMapId].spawn);
        return false;
      }
      returning=true;clearMovement();clearPointers();stopRoute();loop.setPaused(true);publish();
      try {
        await checkpoint;
        finished=await camp.finish(state);
        return finished;
      } catch {
        return false;
      } finally {
        if (!finished) {
          saveWarning='返程未保存，请保持页面打开并重试。';saveStatus='unavailable';
          returning=false;loop.setPaused(document.hidden || contextLost);publish();
        }
      }
    },
    returnToSupply() {selected = {kind: 'supply'}; walkTo(layouts[state.activeMapId].supply);},
    carry,process,claimContainer,
    cancel() {stopRoute(); clearMovement(); transfer=null; commit(cancelExpeditionAction(state));},
    setPaused(value: boolean) {paused = value; clearMovement(); clearPointers(); save(); publish();},
    setPanelOpen(value: boolean) {panelOpen = value; clearMovement(); clearPointers(); if (value) {stopRoute();notify('');} publish();},
    setMoveVector(x: number, y: number) {vector = {x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y))};},
    setRunning(value: boolean) {running = value; publish();},
    orbit: scene.orbit, zoom: scene.zoom, resetCamera: scene.resetCamera,
    dispose() {if (destroyed) return; save(); destroyed = true; clearPointers(); loop.destroy(); removers.forEach(remove => remove()); resizeObserver.disconnect(); listeners.clear(); scene.dispose(); if (import.meta.env?.DEV && inspectionInstalled) delete (window as unknown as Record<string, unknown>).__forestExpedition;},
  };
  let inspectionInstalled = false;
  if (import.meta.env?.DEV && new URLSearchParams(location.search).get('inspect')==='1') {
    inspectionInstalled = true;
    (window as unknown as Record<string, unknown>).__forestExpedition = {
      snapshot: () => ({...structuredClone(published.domain), selected, message, paused, panelOpen, route: structuredClone(route), scene: scene.stats(), loop: loop.stats(), saveStatus}),
      layout: () => ({...layouts[state.activeMapId], grid: undefined}),
      project: scene.project,
      camera(name: 'near' | 'design' | 'far') {scene.bookmark(name); render(0);},
      diagnostic(mode: 'final' | 'terrain' | 'wood') {scene.diagnostic(mode); render(0);},
      /** Bounded fixed steps run the same tick and temporarily suspend its only scheduler. */
      advance(seconds: number) {
        if (!Number.isFinite(seconds) || seconds < 0 || seconds > 5) throw new Error('Inspection steps must be between zero and five seconds');
        const wasRunning = loop.stats().running; loop.setPaused(true);
        try {for (let left = seconds; left > 1e-8;) {const dt = Math.min(1 / 30, left); tick(dt, false); left -= dt;} publish(); render(0);}
        finally {if (wasRunning && !document.hidden) loop.setPaused(false);}
      },
    };
  }
  return runtime;
}
export type ForestExpeditionRuntime = Awaited<ReturnType<typeof createForestExpeditionRuntime>>;
