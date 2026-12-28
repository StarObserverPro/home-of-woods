/** Run after npm run build. Add --dev for the matching grid and inspection check. */
import assert from 'node:assert/strict';
import {mkdir,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {createServer,preview} from 'vite';
import {checkAudioControls} from './environment-audio-browser.mjs';

const dev=process.argv.includes('--dev');
const output=process.env.HOW_UI_OUTPUT??await mkdtemp(join(tmpdir(),'woods-player-ui-'));
await mkdir(output,{recursive:true});
console.log('Screenshots',output);
const options={host:'127.0.0.1',port:dev?5392:5393,strictPort:true};
const server=dev?await createServer({server:{...options,hmr:false,watch:null}}):await preview({preview:options});
if(dev)await server.listen();
const origin='http://127.0.0.1:'+options.port;
let browser;
try{
  if(!dev){
    for(const path of ['/sandbox/cabin-interior/','/sandbox/timber-ui/','/sandbox/forest-expedition/','/__local-character/j01.glb','/__scene-capture','/__evidence/walkthrough']){
      const response=await fetch(origin+path,{headers:{Accept:'text/html'}});
      assert.equal(response.status,404,path);
    }
  }
  browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  for(const touch of [false,true]){
    const label=(dev?'dev':'play')+(touch?'-phone':'-desktop');
    const viewport=touch?{width:390,height:844}:{width:1120,height:700};
    const page=await browser.newPage({viewport,hasTouch:touch,isMobile:touch,deviceScaleFactor:1,reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',line=>{if(line.type()==='error')console.error(label,line.text().slice(0,500));});
    page.on('response',r=>{if(r.status()>=400)errors.push(r.url());});
    page.setDefaultTimeout(90000);
    const btn=name=>page.getByRole('button',{name,exact:true});
    // The fixture has fixed windows. Check that the centre is reachable before
    // dispatching a real mouse or touchscreen event, even on software WebGL.
    const activate=async locator=>{
      await locator.waitFor({state:'visible'});
      const [x,y]=await locator.evaluate(el=>{
        const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
        if(el.matches(':disabled')||!el.contains(document.elementFromPoint(x,y)))
          throw Error('Control unavailable or covered: '+(el.getAttribute('aria-label')||el.textContent));
        return [x,y];
      });
      if(touch)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);
    };
    const click=name=>activate(btn(name));
    const tip=page.locator('.how-hint:popover-open');
    const shot=async(name)=>{
      await page.waitForTimeout(180);
      await page.screenshot({path:join(output,label+'-'+name+'.jpg'),quality:90});
      console.log(label,name);
    };
    const check=async(selector)=>{
      const result=await page.locator(selector).evaluate(root=>{
        const visible=node=>node.checkVisibility({visibilityProperty:true})&&node.getBoundingClientRect().width;
        const undersized=[...root.querySelectorAll('button,summary')].filter(visible).filter(el=>el.offsetWidth<44||el.offsetHeight<44)
          .map(el=>[el.getAttribute('aria-label')||el.innerText,el.offsetWidth,el.offsetHeight]);
        const bounds=root.getBoundingClientRect();
        const rows=[...root.querySelectorAll('.wood-tabs,.bottom-toolbar,.guide-topics')].filter(visible);
        const misaligned=rows.filter(row=>{
          const box=row.getBoundingClientRect();
          const items=[...row.children].filter(visible).map(el=>el.getBoundingClientRect());
          return items.length&&(Math.abs(items[0].left-box.left)>1||Math.abs(items.at(-1).right-box.right)>1||
            items.some((item,i)=>i&&Math.abs(item.top-items[i-1].top)<1&&Math.abs(item.bottom-items[i-1].bottom)>1));
        }).map(r=>r.className);
        return {undersized,misaligned,overflow:Math.max(0,root.scrollWidth-root.clientWidth,root.scrollHeight-root.clientHeight,
          -bounds.left,-bounds.top,bounds.right-innerWidth,bounds.bottom-innerHeight)};
      });
      console.log(label,selector,result);
      assert.deepEqual(result.undersized,[]);assert.deepEqual(result.misaligned,[]);assert.ok(result.overflow<=1);
    };
    try{
      const query='/?inspect=1&uiGrid=1'+(dev?'':'&hour=1&rockDebug=wireframe&frameChannels=1&farForest=impostor&tentMaterial=wireframe&optics=depth&ao=off');
      await page.goto(origin+query,{waitUntil:'domcontentloaded'});
      await page.locator('#game-entry:not([data-entry-phase="error"])').waitFor({state:'detached',timeout:180000});
      assert.equal(await page.locator('#game-entry').count(),0,'Entry failed');
      const boundary=await page.evaluate(()=>({debug:!!document.querySelector('.diagnostics'),guide:!!document.querySelector('[data-ui-grid-overlay]'),
        hooks:!!window.__HOW_CAPTURE_HOLD__,weather:!!document.querySelector('.weather-options')}));
      console.log(label,boundary);
      assert.deepEqual(boundary,{debug:dev,guide:dev,hooks:dev,weather:dev});
      let hold;
      if(dev){
        await page.locator('.diagnostics').evaluate(node=>node.style.display='none');
        hold=await page.evaluate(()=>window.__HOW_CAPTURE_HOLD__.begin().token);
      }
      await shot('hud');
      await check('.bottom-toolbar');
      await check('.topbar');
      if(!touch){
        await btn('打开仓库').hover();
        await page.waitForTimeout(380);assert.equal(await tip.count(),0);
        await shot('hover');
      }
      await click('打开仓库');
      await page.locator('.warehouse-dock').waitFor();
      await shot('bag');
      await check('.warehouse-dock');
      if(!touch){
        await btn('物品帮助').focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        await tip.waitFor();
        assert.match(await tip.textContent(),/打捆/);
        await page.keyboard.press('Enter');
      }else await click('物品帮助');
      await tip.waitFor();
      await shot('bag-hint');
      const inside=await tip.evaluate(el=>{
        const b=el.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight;
      });
      assert.ok(inside,'Help stays inside the viewport');
      await page.keyboard.press('Escape');
      await tip.waitFor({state:'hidden'});
      assert.ok(await btn('关闭仓库').isVisible());
      await click('图纸');
      await page.locator('.warehouse-dock .wood-info').waitFor();
      await click('物品说明');
      await tip.waitFor();
      await shot('blueprints');
      await check('.warehouse-dock');
      if(touch)await click('物品说明');else await page.keyboard.press('Escape');
      await click('关闭仓库');
      await click('路线');
      await check('.route-sheet');
      assert.doesNotMatch(await page.locator('.route-sheet').innerText(),/[\p{L}\p{N}]/u);
      await click('帐篷');
      await click('地点说明');
      await shot('route');
      await click('地点说明');
      await click('查看');
      await click('说明');
      await tip.waitFor();await shot('target');
      await click('关闭目标详情');
      await click('操作');
      await click('营地');
      await click('收运');
      assert.match(await page.locator('.guide-page').innerText(),/分趟运回/);
      await shot('guide');await check('.help-sheet');
      await click('显示');
      await click('奇趣动作说明');await tip.waitFor();
      await shot('display');
      await click('关闭操作说明');
      await click('暂停');
      await click('声音');
      await checkAudioControls(page);
      await click('环境声说明');await tip.waitFor();
      await page.keyboard.press('Escape');
      assert.ok(await page.locator('.pause-dialog[open]').isVisible());
      await click('存档');
      await click('重新读取');
      assert.match(await page.locator('#save-consequence').innerText(),/丢失/);
      await shot('save');
      await click('取消');
      await click('休息');
      await click('回到山谷');
      await click('路线');
      await click('风景');
      await click('林地小径');
      if(dev)await page.evaluate(token=>{window.__HOW_CAPTURE_HOLD__.end(token);},hold);
      await click('进入林地');
      await page.locator('.camp-forest-trip .expedition-status').waitFor({timeout:120000});
      assert.equal(await page.evaluate(()=>!!window.__forestExpedition),dev);
      await shot('forest');
      await check('.expedition-bottom');
      await click('行囊');
      await click('整理行囊帮助');
      await tip.waitFor();
      await shot('forest-bag');
      await check('.expedition-window');
      await click('关闭窗口');
      await click('暂停');
      await click('继续漫步');
      await page.locator('.expedition-window').waitFor({state:'hidden'});
      assert.deepEqual(errors,[]);
    }catch(error){
      console.error(label,errors,await page.locator('body').innerText({timeout:3000}).catch(()=>''));throw error;
    }finally{await page.close();}
  }
}finally{await browser?.close();await server.close();}
