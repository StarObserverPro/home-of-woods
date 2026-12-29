import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createServer, preview } from 'vite';
import { WORLD_SAVE_DATABASE } from '../../src/app/world-save-store.ts';
import { expeditionSupplyWorkStand } from '../../src/content/expedition-work.ts';
import { FOOD_GRILLED_MUSHROOMS_ITEM_ID, GRILLED_MUSHROOMS_NAME } from '../../src/content/food.ts';
import { CAMP_PROPS } from '../../src/content/scene-props.ts';
import { awardCarried } from '../../src/domain/carrying.ts';
import { createForestExpedition, moveExpeditionPlayer, serializeForestExpedition } from '../../src/domain/forest-expedition.ts';
import { diningReadingSpot } from '../../src/domain/housing.ts';
import { inventoryTransaction } from '../../src/domain/inventory.ts';
import { createSaveContext } from '../../src/domain/save-context.ts';
import { createStarterState } from '../../src/domain/state.ts';
import { serializeWorldSave } from '../../src/domain/world-save.ts';
import { cachedExpeditionLayout, expeditionCanStand, expeditionSegmentWalkable } from '../../src/world/forest-expedition.ts';

const out = process.env.TIMBER_EVIDENCE_DIR ?? path.join(tmpdir(), 'how-timber-integration');
const report = {
  revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  renderer: 'Chromium ANGLE/SwiftShader', flows: [], geometry: [], screenshots: [], errors: [], failures: [],
};
await mkdir(out, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
let browser, exhibits;

const button = (root, name) => root.getByRole('button', { name, exact: true });
const mushroom = { itemId: 'mushroom', qualityId: 'ordinary' };
const forestSaveKey = 'home-of-woods.forest-expedition.v1';
const small = { width: 320, height: 720 };
const desktop = { width: 1280, height: 800 };
const mobile = { width: 390, height: 844 };
const landscape = { width: 844, height: 390 };

async function screenshot(page, name) {
  // After rotating or narrowing the viewport, Chromium can leave the first
  // capture pending on the old surface. Retry only that read, never the UI flow.
  const viewport = page.viewportSize();
  const attempts = name.startsWith('failure-') ? 1 : 2;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const session = await page.context().newCDPSession(page);
    const timeout = new Error(`Screenshot timed out: ${name}`);
    let timer;
    try {
      const frame = await Promise.race([
        session.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(timeout), 30000); }),
      ]);
      const png = Buffer.from(frame.data, 'base64');
      // All contexts use deviceScaleFactor 1. Reject a stale pre-resize frame.
      assert.equal(png.toString('ascii', 12, 16), 'IHDR', name);
      assert.equal(png.readUInt32BE(16), viewport.width, name);
      assert.equal(png.readUInt32BE(20), viewport.height, name);
      await writeFile(path.join(out, name + '.png'), png);
      report.screenshots.push({ name, viewport, attempts: attempt });
      return;
    } catch (error) {
      if (error !== timeout || attempt === attempts) throw error;
      console.warn(`Retrying screenshot on a fresh Chromium session: ${name}`);
    } finally {
      clearTimeout(timer);
      await session.detach().catch(() => {});
    }
  }
}

async function run(name, viewport, touch, operation, source = origin) {
  console.log(`RUN ${name}`);
  const context = await browser.newContext({ viewport, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1, locale: 'zh-CN' });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const record = (message) => report.errors.push({ flow: name, message });
  page.on('pageerror', error => record(String(error)));
  page.on('console', message => {
    if (message.type() === 'error' || /shader error|GL_INVALID/i.test(message.text())) {
      const { url } = message.location();
      record(url ? `${message.text()} (${url})` : message.text());
    }
  });
  page.on('response', response => {
    if (response.url().startsWith(source) && response.status() >= 400) record(`${response.status()} ${response.url()}`);
  });
  page.on('requestfailed', request => {
    if (request.url().startsWith(source) && !request.failure()?.errorText.includes('ERR_ABORTED')) {
      record(`${request.failure()?.errorText} ${request.url()}`);
    }
  });
  const errorCount = report.errors.length;
  try {
    await operation(page, source);
    assert.equal(report.errors.length, errorCount, JSON.stringify(report.errors.slice(errorCount)));
    report.flows.push(name);
    console.log(`PASS ${name}`);
  } catch (error) {
    const ui = await page.locator('body').innerText({ timeout: 3000 }).catch(() => '');
    report.failures.push({ name, error: error.stack, ui });
    console.error(`FAIL ${name}`, error);
    await screenshot(page, `failure-${name}`).catch(() => {});
  } finally {
    await context.close();
  }
}

async function openCamp(page, portrait) {
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  const entry = page.locator('#game-entry');
  const art = entry.locator('.entry-art img').first();
  await art.waitFor();
  const opening = await art.evaluate(img => ({
    source: img.currentSrc, width: img.naturalWidth, height: img.naturalHeight,
    display: getComputedStyle(img.closest('#game-entry')).display,
  }));
  assert.ok(opening.width > 0 && opening.height > 0);
  assert.equal(opening.source.endsWith('-portrait.webp'), portrait);
  assert.equal(opening.display, 'grid');
  if (portrait) await screenshot(page, 'portrait-opening');
  const countdown = page.locator('#game-entry[data-entry-phase="countdown"]');
  const error = page.locator('#game-entry[data-entry-phase="error"]');
  await countdown.or(error).waitFor({ timeout: 180000 });
  if (await error.count()) throw new Error(await error.locator('.entry-error').textContent());
  const handoff = await countdown.evaluate(el => ({
    progress: el.querySelector('progress').value,
    inert: document.querySelector('.game-shell').inert,
  }));
  assert.deepEqual(handoff, { progress: 100, inert: true });
  await entry.waitFor({ state: 'detached', timeout: 30000 });
  await page.locator('.game-shell:not([inert])').waitFor();
}

async function campMeal(page) {
  // Use the same saved-world parser as a returning player, with one completed meal.
  const state = createStarterState();
  Object.assign(state.player, diningReadingSpot().stand);
  state.selected = CAMP_PROPS.fire.id;
  state.inventory = inventoryTransaction(state.inventory, [{
    itemId: FOOD_GRILLED_MUSHROOMS_ITEM_ID, qualityId: 'ordinary', delta: 1,
  }]);
  const saved = await serializeWorldSave(state, createSaveContext(), { sequence: 1, savedAt: 0 });
  await page.context().setStorageState({
    cookies: [],
    origins: [{
      origin, localStorage: [],
      indexedDB: [{
        name: WORLD_SAVE_DATABASE, version: 1,
        stores: [{ name: 'world', autoIncrement: false, records: [{ key: 'primary', value: saved }], indexes: [] }],
      }],
    }],
  });
  await openCamp(page, false);
  await button(page, '回到山谷').press('Enter');
  const target = page.locator('.target-card');
  const food = target.getByRole('region', { name: '营地食物' });
  const serving = button(food, `${GRILLED_MUSHROOMS_NAME}，1份`);
  await serving.waitFor();
  await serving.press('Enter');
  await food.getByRole('heading', { name: GRILLED_MUSHROOMS_NAME, exact: true }).waitFor();
  const eat = button(food, '坐下吃');
  await eat.waitFor();
  assert.ok(await eat.isEnabled(), 'The selected serving must enable the meal action');
  await eat.press('Enter');
  const hiddenTarget = page.locator('.target-card[hidden]');
  await hiddenTarget.waitFor({ state: 'attached', timeout: 10000 });
  assert.equal(await hiddenTarget.evaluate(el => getComputedStyle(el).display), 'none');
  assert.ok(await button(page, '路线').isVisible(), 'Camp HUD must return during the meal');
}

async function campForest(page) {
  await openCamp(page, true);
  await button(page, '路线').tap();
  const route = page.getByRole('dialog', { name: '路线', exact: true });
  await button(route, '风景').tap();
  await button(route, '林地小径').tap();
  await button(route, '进入林地').tap();
  const forest = page.locator('.camp-forest-trip[data-ui-grid-root="viewport"][data-how-ui="timber"]');
  await button(forest, '物产').tap({ timeout: 90000 });
  const panel = forest.getByRole('dialog', { name: '林间物产' });
  await panel.locator('button[data-timber-paint="ready"]').first().waitFor();
  assert.equal(await forest.locator('[data-how-ui], [data-ui-grid-root]').count(), 0);
  assert.ok(await page.locator('.game-shell[inert]').count());
  assert.ok(await panel.locator('.expedition-source-row img').count() > 0);
  await button(panel, '关闭窗口').tap();
  await panel.waitFor({ state: 'detached' });
}

async function recipeGeometry(panel) {
  await panel.locator('.expedition-recipe img').evaluateAll(images => Promise.all(images.map(image => image.decode())));
  const bounds = await panel.evaluate(window => {
    const rect = node => node.getBoundingClientRect();
    const heading = window.querySelector('.expedition-window-heading');
    const body = window.querySelector('.expedition-window-body');
    const bodyRect = rect(body);
    const drift = [rect(heading.querySelector('h2')).left - bodyRect.left, rect(heading).right - bodyRect.right];
    let minTarget = Math.min(rect(heading.querySelector('button')).width, rect(heading.querySelector('button')).height);
    const spills = [];
    for (const recipe of body.querySelectorAll('.expedition-recipe')) {
      const label = recipe.querySelector('strong').textContent;
      const ingredients = recipe.querySelector('[aria-label="原料"]');
      const yieldList = recipe.querySelector('[aria-label="产物"]');
      const help = recipe.querySelector('.expedition-recipe-heading [data-help]');
      const start = recipe.querySelector('.expedition-recipe-bottom button');
      const helpRect = rect(help);
      minTarget = Math.min(minTarget, helpRect.width, helpRect.height);
      if (!help.dataset.hint) throw new Error('Missing preparation help: ' + label);
      const startRect = rect(start);
      for (const row of [recipe, recipe.querySelector('.expedition-recipe-heading'), ingredients, yieldList]) {
        drift.push(rect(row).left - bodyRect.left);
      }
      drift.push(rect(recipe).right - startRect.right, rect(yieldList).top - startRect.top);
      minTarget = Math.min(minTarget, startRect.width, startRect.height);
      for (const node of recipe.querySelectorAll('li, li img, li span, small, button')) {
        const box = rect(node);
        if (box.left < bodyRect.left - 1 || box.right > bodyRect.left + body.clientWidth + 1) spills.push(label);
      }
    }
    return {
      drift: Math.max(...drift.map(Math.abs)), minTarget, spills, width: window.clientWidth,
      horizontalOverflow: body.scrollWidth - body.clientWidth,
    };
  });
  const viewport = panel.page().viewportSize();
  report.geometry.push({ viewport, ...bounds });
  assert.ok(bounds.drift <= 1, JSON.stringify(bounds));
  assert.ok(bounds.minTarget >= 44, JSON.stringify(bounds));
  assert.equal(bounds.horizontalOverflow, 0);
  assert.deepEqual(bounds.spills, []);
  return bounds;
}

async function recipesAndCarry(page, exhibitOrigin) {
  const maps = Object.fromEntries(['upper', 'mixed', 'lower'].map(id => [id, cachedExpeditionLayout(id)]));
  const context = {
    maps, canStand: (id, point) => expeditionCanStand(maps[id], point.x, point.z),
    canInteract: (id, from, to) => expeditionSegmentWalkable(maps[id], from, to, .24),
  };
  const state = createForestExpedition(context, { initialMapId: 'lower' });
  const moved = moveExpeditionPlayer(state, expeditionSupplyWorkStand(maps.lower.supply, 'fungi'), context);
  assert.ok(moved.ok, moved.message);
  moved.state.inventory = awardCarried(inventoryTransaction(state.inventory, [{ ...mushroom, delta: 2 }]), mushroom, 1);
  await page.context().addInitScript(({ key, value }) => localStorage.setItem(key, value), {
    key: forestSaveKey, value: serializeForestExpedition(moved.state),
  });
  await page.goto(`${exhibitOrigin}/sandbox/forest-expedition/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await button(page, '补给').tap({ timeout: 90000 });
  const panel = page.getByRole('dialog', { name: '补给与加工' });
  const fungi = panel.locator('.expedition-recipe').filter({ hasText: '晾制菌干' });
  const syrup = panel.locator('.expedition-recipe').filter({ hasText: '熬制树液糖浆' });
  await fungi.waitFor();
  assert.equal(await fungi.getByRole('list', { name: '原料' }).locator('img').count(), 6);
  assert.match(await fungi.getByRole('list', { name: '产物' }).innerText(), /× 2/);
  assert.ok(await button(fungi, '开始').isDisabled());
  assert.match(await button(fungi, '开始').evaluate(el => getComputedStyle(el).backgroundImage), /grain-horizontal/);
  await page.setViewportSize(desktop);
  await recipeGeometry(panel);
  await screenshot(page, 'desktop-forest-recipes');
  await page.setViewportSize(small);
  await fungi.scrollIntoViewIfNeeded();
  await recipeGeometry(panel);
  await screenshot(page, '320px-fungi');
  const next = button(panel, '林间加工下一页');
  await next.tap();
  await next.tap();
  await syrup.waitFor();
  assert.equal(await syrup.getByRole('list', { name: '原料' }).locator('li').count(), 2);
  assert.equal(await syrup.getByRole('list', { name: '产物' }).locator('li').count(), 2);
  await syrup.scrollIntoViewIfNeeded();
  const clean = await recipeGeometry(panel);
  await screenshot(page, '320px-syrup');
  const host = page.locator('#forest-expedition');
  await host.evaluate(el => { el.dataset.uiGridDebug = 'true'; });
  await page.locator('[data-ui-grid-overlay] svg').waitFor();
  assert.equal(await page.locator('[data-ui-grid-overlay]').count(), 1);
  assert.deepEqual(await recipeGeometry(panel), clean);
  await screenshot(page, '320px-syrup-guides');
  await host.evaluate(el => { delete el.dataset.uiGridDebug; });
  await page.locator('[data-ui-grid-overlay]').waitFor({ state: 'detached' });
  await page.setViewportSize(landscape);
  await recipeGeometry(panel);
  await syrup.scrollIntoViewIfNeeded();
  await screenshot(page, 'landscape-syrup');
  await page.setViewportSize(small);
  await button(panel, '存入随身物品').tap();
  await panel.waitFor({ state: 'detached' });
  await button(page, '补给').tap();
  await button(fungi, '开始').tap();
  await panel.waitFor({ state: 'detached' });
  await page.getByRole('region', { name: '当前动作' }).getByText('晾制菌干', { exact: true }).waitFor();
}

try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
  });
  report.browser = browser.version();
  await run('camp-meal-desktop', desktop, false, campMeal);
  await run('opening-and-main-forest-mobile', mobile, true, campForest);
  // Only the isolated recipe fixture and its grid guides need the dev server.
  // The meal and camp-to-forest flows above always exercise the actual player build.
  const exhibitPath = '/sandbox/forest-expedition/';
  assert.equal((await fetch(origin + exhibitPath)).status, 404);
  // preview() leaves NODE_ENV set to production, even for a subsequent dev server.
  const previousEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'development';
    exhibits = await createServer({
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
      cacheDir: '.cache/vite-forest-recipes',
      optimizeDeps: { entries: ['sandbox/forest-expedition/index.html'] },
    });
    assert.equal(exhibits.config.env.DEV, true);
    await exhibits.listen();
    const exhibitOrigin = 'http://127.0.0.1:' + exhibits.httpServer.address().port;
    await run('forest-recipes-and-storage', small, true, recipesAndCarry, exhibitOrigin);
  } finally {
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;
  }
} finally {
  await browser?.close();
  await exhibits?.close();
  await server.close();
  await writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
}
if (report.failures.length) process.exitCode = 1;
