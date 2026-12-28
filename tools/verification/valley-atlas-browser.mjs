/** Real game UI, fixed camera and seed, in-memory starter/built camp fixtures.
 * Run with Node 24 and Playwright Chromium. Screenshots live outside the repository. */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {WAYPOINTS,WORLD_SEED} from '../../src/content/world.ts';
import {CREEK_BRIDGE} from '../../src/content/regions.ts';
import {chartMarks} from '../../src/ui/atlas/labels.ts';
import {overview,project} from '../../src/ui/atlas/projection.ts';
import {places} from '../../src/ui/atlas/places.ts';

const out=process.env.HOW_ATLAS_OUT||join(tmpdir(),'home-of-woods-atlas');
await mkdir(out,{recursive:true});
const entry='/__atlas-review';
const html='<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="/tools/verification/camp-wood-fixture.ts"></script></body></html>';
const server=await createServer({server:{host:'127.0.0.1',port:5304,strictPort:true,hmr:false,watch:null},plugins:[{
  name:'atlas-review',configureServer(vite){
    vite.middlewares.use(async(req,res,next)=>{
      if(req.url?.split('?')[0]!==entry)return next();
      try{res.setHeader('Content-Type','text/html');res.end(await vite.transformIndexHtml(entry,html,req.originalUrl));}
      catch(error){next(error);}
    });
  },
}]});
const report={seed:WORLD_SEED,frames:[],errors:[],checks:[]};
let browser;
async function inspect(stage){
  const built=stage==='built';
  const page=await browser.newPage({viewport:{width:260,height:195},hasTouch:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(30000);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)report.errors.push([r.status(),r.url()]);});
  const button=name=>page.getByRole('button',{name,exact:true});
  const map=page.locator('.valley-map'),panel=page.locator('.valley-sheet');
  const world=()=>page.evaluate(()=>JSON.parse(document.getElementById('runtime-stats').textContent).current.worldState);
  const frames=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  const fullMap=async()=>{
    await button('全图').tap();
    await panel.locator('.valley-map[data-zoom="1"]').waitFor({timeout:5000});
  };
  const gestures=async box=>{
    const x=box.x+box.width/2,y=box.y+box.height/2;
    const zoom=async()=>Number(await map.getAttribute('data-zoom'));
    await button('放大地图').click();await frames();
    const first=await zoom();assert.ok(first>1);
    await page.mouse.move(x,y);await page.mouse.wheel(0,-145);
    await page.waitForFunction(z=>+document.querySelector('.valley-map').dataset.zoom>z,first,{timeout:6000});
    await map.evaluate(node=>node.beforeDrag=node.toDataURL());
    await page.mouse.down();await page.mouse.move(x+80,y-45,{steps:6});await page.mouse.up();await frames();
    assert.ok(await map.evaluate(node=>{const changed=node.beforeDrag!==node.toDataURL();delete node.beforeDrag;return changed;}));
    await button('缩小地图').tap();await fullMap();
    const cdp=await page.context().newCDPSession(page);
    const touch=(type,dx)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:dx?[{x:x-dx,y,id:1},{x:x+dx,y,id:2}]:[]});
    await touch('touchStart',35);await touch('touchMove',70);await touch('touchMove',92);await touch('touchEnd',0);
    await cdp.detach();await frames();
    assert.ok(Math.abs(await zoom()-92/35)<.05,'Both fingers contribute to the zoom');
    await fullMap();
    await quiet();
  };
  const shot=async name=>{
    await frames();
    await page.screenshot({path:join(out,name+'.png'),timeout:90000});
    console.log(name);report.frames.push(name);
  };
  const quiet=async()=>{
    await frames();
    assert.doesNotMatch(await panel.innerText(),/[\p{L}\p{N}]/u);
    assert.equal(await panel.locator('.wood-detail').count(),0);
    assert.equal(await page.locator('.how-hint:popover-open').count(),0);
  };
  const readLayout=()=>panel.evaluate(el=>{
    const rect=selector=>{const {x,y,width,height}=el.querySelector(selector).getBoundingClientRect();return [x,y,width,height];};
    const small=[...el.querySelectorAll('button')].filter(b=>b.offsetWidth<44||b.offsetHeight<44).map(b=>b.ariaLabel);
    const outside=[...el.querySelectorAll('button')].filter(b=>{const r=b.getBoundingClientRect();return r.top<0||r.left<0||r.right>innerWidth+1||r.bottom>innerHeight+1;});
    return {small,outside:outside.length,overflow:Math.max(el.scrollHeight-el.clientHeight,el.scrollWidth-el.clientWidth),
      body:rect('.browser-pair'),chart:rect('.valley-map'),tools:rect('.valley-tools'),tabs:rect('.wood-tabs'),slots:rect('.browser-slots')};
  });
  const gridPair=async(name,read,layout)=>{
    await shot(name);
    await page.locator('main.game-shell').evaluate(el=>el.dataset.uiGridDebug='true');
    await page.locator('[data-ui-grid-overlay]').first().waitFor({state:'attached'});
    await shot(name+'-grid');assert.deepEqual(await read(),layout);
    await page.locator('main.game-shell').evaluate(el=>el.dataset.uiGridDebug='false');
    await frames();
  };
  const pair=async name=>{
    const layout=await readLayout(),{chart,tools,tabs,slots}=layout;
    report.checks.push({name,layout});
    assert.deepEqual(layout.small,[]);assert.equal(layout.outside,0);assert.ok(layout.overflow<=1,JSON.stringify(layout));
    for(const [a,b] of [[chart,tools],[tabs,slots]]){
      assert.ok(Math.abs(a[0]-b[0])<=1&&Math.abs(a[0]+a[2]-b[0]-b[2])<=1);
    }
    await gridPair(name,readLayout,layout);
  };
  const readHud=()=>page.evaluate(()=>{
    const boxes=selector=>[...document.querySelectorAll(selector)].map(node=>{
      const {x,y,width,height}=node.getBoundingClientRect();
      return {x,y,width,height};
    });
    return {top:boxes('.topbar summary,.topbar .clock-resume,.topbar .pause'),bottom:boxes('.trail-tools button'),
      map:boxes('.map-expand')[0],gap:parseFloat(getComputedStyle(document.querySelector('.topbar')).columnGap)};
  });
  const checkHud=async name=>{
    const layout=await readHud(),{top,bottom,map,gap}=layout;
    report.checks.push({name,layout});
    const near=(a,b)=>assert.ok(Math.abs(a-b)<=1,JSON.stringify(layout));
    const size=top[0].width;
    assert.ok(size>=44);
    for(const row of [top,bottom]){
      for(const [i,cell] of row.entries()){
        near(cell.width,size);near(cell.height,size);near(cell.y,row[0].y);
        if(i)near(cell.x,row[i-1].x+size+gap);
      }
      near(row.at(-1).x,top.at(-1).x);
    }
    if(page.viewportSize().height<=500)assert.equal(map.width,0);
    else{
      near(map.x,top.at(-3).x);near(map.x,bottom.at(-3).x);
      near(map.x+map.width,top.at(-1).x+size);
      near(map.y,top[0].y+size+gap);near(map.height,2*size+gap);
    }
    await gridPair(name,readHud,layout);
  };
  try{
    await page.goto(server.resolvedUrls.local[0].slice(0,-1)+entry+'?inspect=1&stage='+stage);
    await page.waitForFunction(()=>window.__HOW_CAPTURE_HOLD__&&JSON.parse(document.querySelector('#runtime-stats')?.textContent??'{}').current?.drawCalls>0,undefined,{timeout:210000});
    await page.setViewportSize({width:1280,height:800});
    await page.waitForFunction(()=>document.querySelector('.scene-host canvas')?.width===1280&&document.querySelector('.minimap')?.width>200,undefined,{timeout:150000});
    const token=await page.evaluate(()=>window.__HOW_CAPTURE_HOLD__.begin().token);
    const initial=await world();
    if(!built){
      await button('展开路线').hover();await page.waitForTimeout(375);
      assert.equal(await page.locator('.how-hint:popover-open').count(),0);
      for(const name of ['.minimap-card','.topbar','.bottom-toolbar','.hud-notices']){
        assert.doesNotMatch(await page.locator(name).innerText(),/[\p{L}\p{N}]/u);
      }
      await checkHud('atlas-hud');
      for(const [width,height] of [[390,844],[844,390],[320,720]]){
        await page.setViewportSize({width,height});await frames();
        await checkHud('atlas-hud-'+width);
      }
      await page.setViewportSize({width:1280,height:800});await frames();
      await page.locator('.clock-controls summary').click();
      await page.locator('.journey-summary').waitFor({timeout:5000});
      await page.keyboard.press('Escape');
      await page.locator('.journey-summary').waitFor({state:'hidden',timeout:5000});
    }
    await button('展开路线').click();await map.waitFor();await frames();
    const box=await map.boundingBox(),chart=project(box,overview());
    const labels=chartMarks(chart,undefined,true);
    const east=labels.find(label=>label.place.id==='east-bank');assert.ok(east);
    if(!built){
      await button('帐篷').hover();await page.waitForTimeout(380);await quiet();
      await button('路线帮助').focus();await page.keyboard.press('Tab');await quiet();
      await pair('atlas-desktop');
      await button('帐篷').click();
      for(const help of ['路线帮助','地点说明']){
        await button(help).tap();
        await page.locator('.how-hint[data-pinned]').waitFor({timeout:8000});
        await page.keyboard.press('Escape');await frames();
        assert.ok(await map.isVisible());
        assert.equal(await button('帐篷').getAttribute('aria-pressed'),'true');
      }
      await page.touchscreen.tap(box.x+40,box.y+40);await quiet();
      await gestures(box);
      await button('工作台').click();await button('查看').click();
      await page.locator('.target-card').waitFor();assert.equal((await world()).selected,places.find(p=>p.name==='工作台').id);
      await page.keyboard.press('Escape');await button('路线').click();await map.waitFor();
    }
    await page.touchscreen.tap(box.x+east.x,box.y+east.y);
    await page.getByRole('button',{name:'溪流东岸林',pressed:true}).waitFor();
    assert.deepEqual((await world()).route,initial.route);
    if(built){
      await page.locator('.valley-tools span').filter({hasText:'预计步行'}).waitFor();
      await shot('atlas-crossing-preview');
      await button('前往').click();await map.waitFor({state:'hidden'});
      const trip=await world();assert.ok(trip.route.length>0);
      assert.ok(trip.route.some(p=>p.x===CREEK_BRIDGE.east.x&&p.z===CREEK_BRIDGE.east.z));
      await button('路线').click();await map.waitFor();
      assert.deepEqual((await world()).route,trip.route);
      await quiet();
      await shot('atlas-walking');await page.keyboard.press('Escape');
      assert.deepEqual((await world()).route,trip.route);
      await page.setViewportSize({width:320,height:240});
      await page.evaluate(token=>window.__HOW_CAPTURE_HOLD__.end(token).released,token);
      // Let the equipped character walk at its real clip speed, including on the bridge.
      for(let i=0;i<20&&(await world()).route.length;i++){
        await page.evaluate(()=>window.__HOW_ADVANCE_SIMULATION__(5));
      }
      await frames();
      const after=await world(),goal=WAYPOINTS.find(p=>p.id==='east-bank');
      assert.ok(Math.hypot(after.player.x-goal.x,after.player.z-goal.z)<.1,JSON.stringify(after.player));
      assert.ok(after.visited.includes(goal.id));report.checks.push({arrival:after.player});
    }else{
      await shot('atlas-locked');
      await button('上一页').tap();await button('下一页').tap();
      await button('溪流东岸林').tap();await button('查看木桥').tap();
      await page.locator('.target-card').waitFor();
      const locked=await world();assert.equal(locked.selected,CREEK_BRIDGE.id);assert.equal(locked.route.length,0);
      await page.keyboard.press('Escape');await button('路线').click();
      await button('风景').tap();await quiet();await button('守林巨木').tap();
      await page.locator('.valley-tools span').filter({hasText:'预计步行'}).waitFor();
      await shot('atlas-giant');
      for(const [width,height] of [[390,844],[844,390],[320,720]]){
        await page.setViewportSize({width,height});await frames();
        await page.getByRole('button',{name:'守林巨木',pressed:true}).waitFor();
        await shot('atlas-detail-'+width);
        const chartBox=await map.boundingBox();
        await page.touchscreen.tap(chartBox.x+30,chartBox.y+30);await quiet();
        await pair('atlas-'+width);
        await button('守林巨木').tap();
        await button('我的位置').tap();assert.ok(Number(await map.getAttribute('data-zoom'))>1);
        if(width===390)await shot('atlas-camp');
        await fullMap();
      }
      await page.keyboard.press('Tab');assert.ok(await panel.evaluate(el=>el.contains(document.activeElement)));
      await page.keyboard.press('Escape');await frames();assert.ok(await button('路线').evaluate(el=>el===document.activeElement));
      assert.deepEqual((await world()).player,initial.player);
      await page.evaluate(token=>window.__HOW_CAPTURE_HOLD__.end(token).released,token);
    }
  }catch(error){await shot('failure-'+stage).catch(()=>{});throw error;}
  finally{await page.close();}
}
try{
  await server.listen();
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  for(const stage of (process.env.HOW_ATLAS_STAGES??'starter,built').split(','))await inspect(stage);
  assert.deepEqual(report.errors,[]);report.ok=true;
}finally{
  await browser?.close();await server.close();
  await writeFile(join(out,'atlas-review.json'),JSON.stringify(report,null,2));
}
