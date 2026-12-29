import assert from 'node:assert/strict';
import test from 'node:test';
import {createForestExpeditionRuntime} from '../src/app/forest-expedition-runtime.ts';
import {campExpeditionContext} from '../src/domain/camp-expedition.ts';
import {createForestExpedition} from '../src/domain/forest-expedition.ts';
import {createInventory} from '../src/domain/inventory.ts';
import type {createForestExpeditionScene} from '../src/scene/forest-expedition-scene.ts';

test('forest walks and arrival stay quiet, while blocked routes and actual gains reach the player', async t => {
  // Supply only the browser shell and scene. Use the real route planner, clock and inventory.
  let frame: FrameRequestCallback, now = 0;
  const step = () => frame(now += 100);
  const host = Object.assign(new EventTarget(), {
    requestAnimationFrame(callback: FrameRequestCallback) {frame = callback;return 1;},
    cancelAnimationFrame() {},
  });
  const globals = {
    window:host, document:Object.assign(new EventTarget(), {hidden:false}),
    ResizeObserver:class {observe() {} disconnect() {}},
  };
  for (const [name,value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(() => original ? Object.defineProperty(globalThis,name,original) : Reflect.deleteProperty(globalThis,name));
  }
  const context = campExpeditionContext(createInventory());
  const initial = createForestExpedition(context, {initialMapId:'lower'});
  const site = context.maps.lower.resourceSites.find(source => source.role === 'berry')!;
  const createScene = (async () => ({
    walkSpeed:12, runSpeed:18, setMap(){}, destination(){}, render(){}, dispose(){}, resetCamera(){},
    sourceWorkStand:() => site,
  })) as unknown as typeof createForestExpeditionScene;
  const runtime = await createForestExpeditionRuntime(new EventTarget() as HTMLCanvasElement, {
    createScene, camp:{initial, context, checkpoint:async () => true, finish:async () => false},
  });
  const view = runtime.snapshot;
  try {
    const invalid = {x:1_000,z:1_000};
    assert.equal(runtime.walkTo(invalid), false);
    assert.ok(view().message);
    const first = view().messageId;
    assert.equal(runtime.walkTo(invalid), false);
    assert.notEqual(view().messageId, first, 'repeated failures can show again after the notice expires');
    assert.ok(runtime.walkTo(site));
    assert.equal(view().message, '');
    assert.ok(runtime.walkTo(initial.player));
    for (let i = 0; i < 6; i++) step();
    assert.equal(view().moving, false);
    assert.equal(view().message, '');

    runtime.select({kind:'source',id:site.id});
    runtime.primary();
    for (let i = 0; i < 100 && !view().domain.action; i++) {
      step();
      assert.equal(view().message, '', 'walking and progress need no narration');
    }
    assert.equal(view().domain.action?.kind, 'gather');
    for (let i = 0; i < 100 && view().domain.action; i++) step();
    const stack = view().domain.carried[0];
    assert.equal(stack.quantity, 1);
    assert.ok(view().message.includes(stack.name));
    runtime.setPanelOpen(true);
    runtime.carry({kind:'method',method:'bundle'});
    assert.equal(view().domain.carryMethod, 'bundle');
    assert.equal(view().message, '');
    runtime.setPanelOpen(false);
    await runtime.returnToCamp();
    for (let i = 0; i < 100 && view().moving; i++) {
      step();
      assert.equal(view().message, '');
    }
    assert.equal(view().campExit?.near, true);
    runtime.switchMap('upper');
    assert.equal(view().domain.activeMapId, 'upper');
    assert.equal(view().message, '');
    assert.equal(await runtime.returnToCamp(), false);
    assert.equal(view().saveStatus, 'unavailable');
    assert.ok(view().saveWarning);
  } finally {runtime.dispose();}
});
