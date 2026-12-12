/** DOM-only check of the real controls. The game supplies the cut and projection. */
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const fixture=`
import {createRoot} from 'react-dom/client';
import {mountGameTimber} from '/src/ui/timber/game-adapter.ts';
import '/src/ui/timber/theme.css';
import '/src/ui/timber/game-layout.css';
import {FellingCue,ForestryProgress} from '/src/ui/WoodHaul.tsx';
import '/src/ui/style.css';
import '/src/ui/hud-layout.css';
import '/src/ui/menu-art.css';
import '/src/ui/rustic-ui.css';
const host=document.querySelector('main');
const root=createRoot(host);
mountGameTimber(host);
const commands=window.commands=[];
const runtime={confirmFelling:stage=>commands.push(stage)};
window.addEventListener('keydown',event=>{
  if(event.code==='KeyE'&&event.target.tagName!=='INPUT')commands.push('world key');
});
window.show=(prompt,visible=1)=>{
  host.style.setProperty('--felling-x',innerWidth*.48+'px');
  host.style.setProperty('--felling-y',innerHeight*.55+'px');
  host.style.setProperty('--felling-visible',visible);
  const stepLabel=prompt==='notch'?'确认落斧处':prompt==='saw'?'确认锯口':'锯树干 3/8';
  const active={prompt,stepLabel,phase:'chopping',progress:.38};
  root.render(<>
    <div className="scene-host"><canvas onPointerDown={()=>commands.push('world tap')}/></div>
    {prompt&&<FellingCue key={prompt} prompt={prompt} runtime={runtime}/>}
    <div className="hud-notices"><ForestryProgress active={active} onConfirm={runtime.confirmFelling}
      onStop={()=>commands.push('cancel')}/></div>
    <div className="hud-dock"><nav className="bottom-toolbar"><button>物品</button>
      <button className="camera-toggle">镜头</button></nav></div>
    <input aria-label="编辑" style={{position:'absolute',width:50}}/>
  </>);
};
window.show('notch');
`;
const id='/src/ui/__felling-test.tsx',file=path.resolve('.'+id);
const server=await createServer({cacheDir:'.cache/felling-input',server:{host:'127.0.0.1',port:0,hmr:false,watch:null},
  plugins:[{name:'felling-input',enforce:'pre',resolveId:key=>key===id?file:null,load:key=>key===file?fixture:null}]});
const out=process.env.FELLING_UI_EVIDENCE_DIR;
let browser;
try {
  await server.listen();
  if(out)await mkdir(out,{recursive:true});
  browser=await chromium.launch({executablePath:process.env.HOW_BROWSER_EXECUTABLE,args:['--disable-webgl','--disable-gpu']});
  const page=await browser.newPage({hasTouch:true,deviceScaleFactor:1});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/__felling',route=>route.fulfill({contentType:'text/html',body:
    '<!doctype html><meta charset="utf-8"><main class="game-shell" data-felling data-how-ui="timber" data-ui-grid-root="viewport"></main>'+
    '<script type="module" src="'+id+'"></script>'}));
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/__felling');
  await page.locator('.felling-cue').waitFor();
  const events=()=>page.evaluate(()=>window.commands.splice(0));
  for(const [width,height] of [[320,720],[390,844],[844,390],[1280,800]]){
    await page.setViewportSize({width,height});
    for(const stage of ['notch','saw']){
      await page.evaluate(stage=>window.show(stage),stage);
      const cue=page.locator('[data-felling-prompt="'+stage+'"]');
      await cue.waitFor();
      const box=await cue.boundingBox();
      assert.ok(box.width>=44&&box.height>=44);
      assert.ok(Math.abs(box.x+box.width/2-width*.48)<1&&Math.abs(box.y+box.height/2-height*.55)<1);
      assert.ok(await page.locator('.forestry-progress').evaluate(panel=>
        panel.scrollWidth<=panel.clientWidth&&panel.getBoundingClientRect().bottom<=innerHeight&&
        [...panel.querySelectorAll('button')].every(el=>el.clientWidth>=44&&el.clientHeight>=44&&el.scrollWidth<=el.clientWidth)));
      assert.equal(await page.getByText('物品').isVisible(),false);
      assert.ok(await page.getByText('镜头').isVisible());
      if(out)for(const grid of [false,true]){
        await page.evaluate(grid=>document.querySelector('main').dataset.uiGridDebug=String(grid),grid);
        await page.screenshot({path:path.join(out,stage+'-'+width+(grid?'-grid':'')+'.png')});
        assert.deepEqual(await cue.boundingBox(),box);
      }
      await page.touchscreen.tap(width*.48,height*.55);
      await cue.locator('.felling-cue-label').click();
      assert.deepEqual(await events(),[stage,stage]);
    }
  }
  await page.evaluate(()=>window.show('notch',0));
  await page.locator('.felling-cue').waitFor({state:'hidden'});
  await page.locator('.felling-confirm').tap();
  await page.keyboard.down('e');
  // Even when an accelerated clock reaches the next prompt before keyup,
  // a held key may not confirm the second cut.
  await page.evaluate(()=>window.show('saw'));
  await page.locator('[data-felling-prompt="saw"]').waitFor();
  await page.keyboard.down('e');await page.keyboard.up('e');
  await page.getByLabel('编辑').focus();await page.keyboard.press('e');
  assert.deepEqual(await events(),['notch','notch']);
  await page.evaluate(()=>window.show(null));
  await page.locator('.felling-confirm').waitFor({state:'detached'});
  await page.getByText('取消采伐').click();await page.keyboard.press('e');
  assert.deepEqual(await events(),['cancel','world key']);
  assert.deepEqual(errors,[]);
  console.log('Felling cues passed for both cuts, four viewport sizes, touch, keyboard and offscreen fallback.');
} finally {
  await browser?.close();
  await server.close();
}
