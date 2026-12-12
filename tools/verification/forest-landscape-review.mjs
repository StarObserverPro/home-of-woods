// Same production scene and stored world at all scales. Run against a local Vite dev server.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {recordCameraRoute} from './forest-landscape-motion.mjs';
const root=path.resolve(import.meta.dirname,'../..');
const origin=new URL(process.env.LANDSCAPE_URL??'http://127.0.0.1:5286');
assert.equal(origin.hostname,'127.0.0.1');
const out=path.resolve(process.env.EVIDENCE_DIR??path.join(os.tmpdir(),'how-landscape'));
assert.ok(out!==root&&!out.startsWith(root+path.sep));
await mkdir(out,{recursive:true});
const views=JSON.parse(await readFile(path.join(import.meta.dirname,'forest-next-bookmarks.json'),'utf8'));
const grass=JSON.parse(await readFile(path.join(import.meta.dirname,'clay-forest-bookmarks.json'),'utf8'));
const road={target:[-35,.38,39],heightAnchor:[-35,39],yaw:.56,elevation:.19,distance:5.6,zoom:1};
const fern={target:[-61.09335,.55,-25.39497],heightAnchor:[-61.09335,-25.39497],yaw:.25,elevation:.20,distance:5.6,zoom:1};
const meadow={target:[-36.2,.29,6.4],heightAnchor:[-36.2,6.4],yaw:.58,elevation:.19,distance:5.6,zoom:1};
const bookmarks={edge:views.edge,understory:views.understory,branches:grass.understory,rocksDetail:road,regenerationTerrace:fern,rocksCamp:meadow};
// Reuse two neutral review slots to see the ridge from opposite bearings.
// Neither bookmark changes the default camera or the player's position.
if(process.env.LANDSCAPE_CHECK==='aerial'){
  bookmarks.rocksCamp={target:[-35,23.15,2],yaw:-.13,elevation:.23,distance:182,zoom:.55};
  bookmarks.rocksDetail={target:[-35,23.15,2],yaw:.265,elevation:.205,distance:170,zoom:.635};
}
const detail=process.env.LANDSCAPE_CHECK==='detail';
const sizes={desktop:[1100,760],road:[1100,760],wide:[1528,686],phone:[390,844],motion:[660,456]};
const report={engine:'headless Chromium',url:origin.href,frames:[],errors:[]};
const save=()=>writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));
const browser=await chromium.launch({headless:true,executablePath:process.env.HOW_BROWSER_EXECUTABLE,args:['--disable-dev-shm-usage','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
async function visit(name) {
  const [width,height]=sizes[name],phone=name==='phone';
  const context=await browser.newContext({viewport:{width:240,height:180},deviceScaleFactor:1,isMobile:phone,hasTouch:phone});
  const page=await context.newPage();page.setDefaultTimeout(600000);
  if(name==='motion')await page.addInitScript(()=>{
    // Keep the canvas readable between real animation frames. This route is
    // visual/functional evidence only and never a GPU time benchmark.
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(kind,options){
      if(kind==='webgl2')return get.call(this,kind,{...options,preserveDrawingBuffer:true});
      return get.call(this,kind,options);
    };
  });
  page.on('pageerror',e=>{console.error(e);report.errors.push(e.message);});
  page.on('console',e=>{if(e.type()==='error'){console.error(e.text().slice(0,650));report.errors.push(e.text().slice(0,3000));}});
  const state=()=>page.evaluate(()=>JSON.parse(document.querySelector('#runtime-stats').textContent).current);
  const wait=async(preset)=>page.waitForFunction(expected=>{
    const s=JSON.parse(document.querySelector('#runtime-stats')?.textContent??'{}').current;
    return window.__HOW_RENDER_REVIEW__&&s?.drawCalls>0&&s.frameWork.pending===0&&
      window.__HOW_CAPTURE_HOLD__?.read().loop.mode==='stopped'&&(expected==null||s.scenePreset===expected);
  },preset,{polling:100});
  await page.route('**/__landscape-save',r=>r.fulfill({contentType:'text/html',body:'<link rel="icon" href="data:,">'}));
  await page.goto(origin.origin+'/__landscape-save');
  await page.evaluate(async(atRoad)=>{
    const {createStarterState}=await import('/src/domain/state.ts');
    const {createWeather}=await import('/src/domain/weather.ts');
    const {createSaveContext}=await import('/src/domain/save-context.ts');
    const {serializeWorldSave}=await import('/src/domain/world-save.ts');
    const {createBrowserWorldSaveStore}=await import('/src/app/world-save-store.ts');
    const current=createStarterState(),store=createBrowserWorldSaveStore();
    if(atRoad)Object.assign(current.player,{x:-35,z:36});
    current.weather={...createWeather(current.time),kind:'sunny',auto:false};
    const raw=await serializeWorldSave(current,createSaveContext(),{sequence:1,savedAt:0});
    if(!await store.compareAndSwap(await store.read(),{primary:raw,backup:raw}))throw Error('Starter save failed');
  },name==='road');
  console.log('Loading',name);
  origin.searchParams.set('inspect','1');origin.searchParams.set('hour','14');origin.searchParams.set('frameChannels','1');
  await page.goto(origin.href,{waitUntil:'domcontentloaded'});
  await wait(null);await page.locator('.game-entry').waitFor({state:'hidden'});
  const initial=await state();assert.equal(initial.characters.model,'J01 林工');
  await page.setViewportSize({width,height});
  await page.waitForFunction(([w,h])=>{const canvas=document.querySelector('canvas[aria-label="森林之家可玩山谷"]');return canvas?.width===w&&canvas.height===h;},[width,height]);
  await page.evaluate(async({bookmarks,phone,width,height})=>{
    const {VIEWS}=await import('/src/content/scene-props.ts');
    const {heightAt}=await import('/src/world/surface.ts');
    const {navigationOpticsProjection}=await import('/src/scene/overlook-optics-rules.ts');
    for(const [k,b] of Object.entries(bookmarks)){
      const {target,yaw,elevation,distance,zoom,heightAnchor}=Object.assign({},b,phone?b.phone:{});
      if(heightAnchor)target[1]+=heightAt(...heightAnchor);
      const z=k==='edge'?navigationOpticsProjection({elevation,zoom:.48,distance},width/height,phone).zoom/(phone?.8:1):zoom;
      Object.assign(VIEWS[k],{target,yaw,elevation,distance,zoom:z});
    }
  },{bookmarks,phone,width,height});
  const capture=async(label,off=false)=>{
    await wait(null);
    const hold=await page.evaluate(()=>window.__HOW_CAPTURE_HOLD__.begin());
    try{
      const {png,frame,error}=await page.evaluate(off=>{
        const s=JSON.parse(document.querySelector('#runtime-stats').textContent).current;
        if(off==='detail')window.__HOW_RENDER_REVIEW__.set({atmosphere:'final',optics:'final',ground:'detail-shadow-off'});
        else window.__HOW_RENDER_REVIEW__.set({atmosphere:off?'off':'final',optics:off?'off':'final',ground:'final'});
        const canvas=document.querySelector('canvas[aria-label="森林之家可玩山谷"]');
        return {png:canvas.toDataURL('image/png'),frame:s.sceneSpace.outsideFrames,error:canvas.getContext('webgl2').getError()};
      },detail&&off?'detail':off);
      assert.equal(error,0);
      await page.waitForFunction(n=>JSON.parse(document.querySelector('#runtime-stats').textContent).current.sceneSpace.outsideFrames>n,frame);
      const s=await state(),audit=s.frameChannelAudit;
      assert.equal(s.seed,104729);assert.equal(s.gameTime,0);assert.equal(s.shaderErrors,0);assert.equal(s.contextLost,false);
      assert.deepEqual(s.worldState,initial.worldState);
      assert.deepEqual(audit.residual,{calls:0,triangles:0});
      const file=name+'-'+label+(off?'-off':'')+'.png';
      await writeFile(path.join(out,file),Buffer.from(png.split(',')[1],'base64'));
      const {seed,gameTime,appearance,graphicsBackend,gpu,river,forestView,frameWork,streaming,horizon,understory,groundSurfaces,optics}=s;
      report.frames.push({file,width,height,dpr:1,seed,gameTime,appearance,graphicsBackend,gpu,camera:s.sceneSpace.outdoorCamera,
        audit,river,forestView,frameWork,streaming,horizon,understory,groundSurfaces,optics,environment:s.environment,
        detailShadows:s.detailShadows,road:s.roadStones,player:s.player});
      if(detail){
        for(const part of Object.values(audit.detail)){
          assert.equal(part.treeWoodShadow.calls,0);assert.equal(part.otherShadow.calls,0);assert.equal(part.mirror.calls,0);
        }
        if(label==='edge'||label==='rocksDetail'&&name==='desktop'){
          assert.equal(understory.grass.submitted,0);assert.equal(s.roadStones.retained,0);
          assert.equal(s.detailShadows.active,false);
          for(const part of Object.values(audit.detail))assert.equal(part.color.calls,0);
        }
        if(label==='rocksDetail'&&name==='road')assert.ok(s.roadStones.retained>0&&s.detailShadows.stones>0);
        if(label==='rocksCamp')assert.ok(s.detailShadows.tufts>0);
      }
      await save();console.log(file,audit.totals,'forest',audit.forest?.camp.color.triangles,audit.forest?.outer.color.triangles);
    }finally{await page.evaluate(t=>window.__HOW_CAPTURE_HOLD__.end(t),hold.token);}
  };
  await capture('follow');
  if(name==='motion'){
    report.motion=await recordCameraRoute(page,out);
    await save();await context.close();return;
  }
  const transfer=await page.evaluate(()=>window.__HOW_CAPTURE_HOLD__.begin());
  const close=page.getByRole('button',{name:'回到山谷',exact:true});
  if(await close.isVisible())await close.click();
  const presets=process.env.LANDSCAPE_VIEWS?.split(',')??(detail?(name==='road'?['rocksDetail']:name==='phone'?['rocksCamp','edge']:['rocksCamp','rocksDetail','edge']):name==='wide'?['edge']:['edge','rocksDetail','rocksCamp','branches','understory','regenerationTerrace','creekNear','creekBank']);
  for(const [i,preset] of presets.entries()){
    await page.locator('details.diagnostics').evaluate(e=>{e.style.display='';e.open=true;});
    await page.getByLabel('场景观察位置').selectOption(preset);
    await page.locator('details.diagnostics').evaluate(e=>{e.style.display='none';});
    if(!i)await page.evaluate(t=>window.__HOW_CAPTURE_HOLD__.end(t),transfer.token);
    await wait(preset);await capture(preset);
    if(process.env.LANDSCAPE_LIGHTS==='1'&&preset==='edge'){
      // A bookmark restores the inspector's hour, overriding the URL.
      for(const [button,hour,tag] of [['黄昏',18,'dusk'],['夜晚',23,'night'],['白昼',14,null]]){
        await page.locator('.scene-inspector button').filter({hasText:button}).evaluate(b=>b.click());
        await page.waitForFunction(h=>JSON.parse(document.querySelector('#runtime-stats').textContent).current.appearance.hour===h,hour);
        await wait(preset);
        if(tag){
          await capture(preset+'-'+tag);
          const f=report.frames.at(-1);
          assert.equal(f.appearance.hour,hour);
          assert.equal(f.horizon.forest.stands.lightSource,'prebaked');
        }
      }
    }
    if(detail?(preset==='rocksCamp'||name==='road'&&preset==='rocksDetail'):name==='desktop'&&['edge','rocksDetail','branches','regenerationTerrace'].includes(preset))await capture(preset,true);
  }
  await context.close();
}
try{for(const name of (process.env.LANDSCAPE_SIZES??(detail?'desktop,road,phone':'desktop,wide,phone')).split(','))await visit(name);
  assert.deepEqual(report.errors,[]);report.complete=true;
}finally{await save();await browser.close();}
