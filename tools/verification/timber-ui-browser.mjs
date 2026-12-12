/** Targeted UI evidence: production App/runtime and actual sandbox entry points. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createServer,createLogger} from 'vite';
import {chromium} from 'playwright';

const root=fileURLToPath(new URL('../../',import.meta.url));
const out=path.resolve(process.env.TIMBER_EVIDENCE_DIR??path.join(tmpdir(),'how-timber-evidence'));
const scope=process.env.TIMBER_REVIEW_SCOPE??'all';
const origin='http://127.0.0.1:5193';
const fixturePath='/__timber-review';
const desktop={width:1280,height:800};
const smallViews=[{width:390,height:844},{width:320,height:720},{width:844,height:390}];
const guidedFrames=new Set([
  '01-desktop-hud','02-desktop-items','06-desktop-pause','desktop-clock','desktop-save',
  'game-390x844-items','game-844x390-items','game-390x844-items-notice',
  'gallery-desktop','cabin-844x390-initial','woodworking-offline-390x844','forest-390x844-bag',
]);
const report={
  result:'running',startedAt:new Date().toISOString(),sourceRevision:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
  scope,origin,browser:null,buildEntrySha256:null,woodworkingEntrySha256:null,frames:[],flows:[],focusChecks:[],journeys:[],gridChecks:[],noticeChecks:[],guideDialogChecks:[],cabinSceneChecks:[],captureHolds:[],layoutIssues:[],errors:[],failedRequests:[],warnings:[],failures:[],
  captureMethod:{viewport:'CDP Page.captureScreenshot: PNG, fromSurface=true, captureBeyondViewport=false',fullPage:'Playwright page.screenshot: fullPage=true, animations=disabled',mode:process.env.PLAYWRIGHT_LEGACY_SCREENSHOT?'legacy ForceRedraw':'CDPScreenshotNewSurface (Playwright default)',legacyScreenshotEnv:process.env.PLAYWRIGHT_LEGACY_SCREENSHOT??null,hold:'When available, DEV inspect holds the sole runtime loop through the actual screenshot, then restores its current pause owners'},
  inputs:{seed:104729,clock:'time=0, speed=0; 14:00 production calendar',save:'isolated in-memory WorldSaveStore',persistentNotice:'gridNotice=1 deliberately fails isolated store.read; the production save controller creates the warning',stock:'ten active production item IDs granted through inventoryTransaction',dpr:1},
  limits:[
    'The main UI uses the real App/runtime through a Vite review entry; npm run build is a separate required gate.',
    'Mobile checks synthesize touch in Chromium; they are not physical-device or GPU-performance certification.',
    'Screenshots require visual review. Bounds and target checks do not certify the artistic result.',
    'Guide captures enable the shared diagnostic overlay only after the clean frame, then remove it before interaction resumes; guides never change player layout.',
    'Grid checks compare declared UI relationships within 1 CSS px; world labels and drag-following previews are not screen-aligned notices.',
    'The game clock is fixed; decorative animation phases depend on elapsed rendering time.',
    'Main-game capture holds are diagnostic only: actual world/input, focus and window bounds must stay unchanged while held; a running loop must resume afterward. These captures do not measure frame rate.',
    'Story travel uses the existing DEV fixed-step owner in bounded 2-second steps after real UI commands; recorded steps are simulation advancement, not travel performance.',
    'The woodworking package is opened from its built single HTML file in an offline browser context; its full craft progression is outside this UI review.',
  ],
};
let server,browser,activePage,phase='initialise',serverLog='';
await fs.mkdir(out,{recursive:true});
const saveReport=()=>fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));
const frames=(page,count=3)=>page.evaluate(count=>new Promise(resolve=>{
  const step=()=>count-->0?requestAnimationFrame(step):resolve();step();
}),count);

async function finishScreenshotHold(page,started,filename,captureError){
  const summary=({world,...snapshot})=>({...snapshot,worldSha256:createHash('sha256').update(world).digest('hex')});
  const evidence={phase,file:path.basename(filename),result:'running',before:summary(started.before),heldStart:started.held,screenshotError:captureError?String(captureError):null};
  report.captureHolds.push(evidence);
  try{
    const finished=await page.evaluate(()=>{
      const held=window.__HOW_REVIEW_CAPTURE_HOLD__;
      if(!held)throw new Error('Capture hold context disappeared');
      let result,dom;
      try{
        const current=held.visibleWindows();
        dom={focusUnchanged:document.activeElement===held.active,focus:held.focus,
          sameWindows:current.length===held.windows.length&&current.every((node,index)=>node===held.windows[index].node),
          windows:held.windows.map(({node,label,before})=>({label,connected:node.isConnected,before,after:held.rect(node)}))};
      }finally{
        // Release before any Node-side assertion, including a failed DOM check.
        try{result=held.hook.end(held.token);}
        finally{delete window.__HOW_REVIEW_CAPTURE_HOLD__;}
      }
      dom.focusUnchanged&&=document.activeElement===held.active;
      return {...result,dom};
    });
    Object.assign(evidence,{released:finished.released,heldEnd:summary(finished.held),after:summary(finished.after),dom:finished.dom});
    assert.ok(finished.released,'The screenshot must release its own capture hold');
    assert.ok(started.held.loop.paused&&!started.held.loop.running&&!started.held.loop.scheduled,'Capture must hold the existing loop');
    for(const snapshot of [started.held,finished.held,finished.after])assert.equal(snapshot.loop.frames,started.before.loop.frames,'Runtime frames must not advance during capture');
    for(const snapshot of [finished.held,finished.after]){
      assert.equal(snapshot.world,started.before.world,'Capture must preserve the actual runtime world state');
      assert.equal(snapshot.accumulator,started.before.accumulator,'Capture must preserve the fixed-step remainder');
      assert.deepEqual(snapshot.input,started.before.input,'Capture must preserve input intent');
    }
    assert.ok(finished.dom.focusUnchanged,'Capture must retain the actual focused node');
    assert.ok(finished.dom.sameWindows,'Capture must retain the same visible window nodes');
    for(const window of finished.dom.windows){
      assert.ok(window.connected,`Capture disconnected ${window.label}`);
      window.maxDelta=Math.max(...['x','y','width','height'].map(key=>Math.abs(window.after[key]-window.before[key])));
      assert.ok(window.maxDelta<=1,`Capture changed ${window.label} bounds by ${window.maxDelta}px`);
    }
    const paused=Object.values(finished.after.owners).some(Boolean);
    assert.equal(finished.after.loop.paused,paused,'Release must respect current pause owners');
    assert.equal(finished.after.loop.running,!paused,'Release must restore the loop running state');
    assert.equal(finished.after.loop.scheduled,!paused,'Release must restore the sole RAF schedule');
    if(!paused){
      await page.waitForFunction(frames=>{
        const current=window.__HOW_CAPTURE_HOLD__?.read();
        return current&&(current.loop.frames>frames||Object.values(current.owners).some(Boolean));
      },finished.after.loop.frames,{polling:100,timeout:30000});
      evidence.resumed=await page.evaluate(()=>window.__HOW_CAPTURE_HOLD__?.read());
      assert.ok(evidence.resumed,'The live runtime capture interface must remain available');
      const nowPaused=Object.values(evidence.resumed.owners).some(Boolean);
      assert.equal(evidence.resumed.loop.paused,nowPaused,'A new pause owner must remain authoritative');
      assert.ok(nowPaused||evidence.resumed.loop.frames>finished.after.loop.frames,'The released loop must advance a real frame');
    }else evidence.resumed={loop:finished.after.loop,owners:finished.after.owners};
    evidence.result='passed';
  }catch(error){evidence.result='failed';evidence.error=String(error);throw error;}
}

async function takeScreenshot(page,{path:filename,fullPage=false,timeout=60000}){
  const held=await page.evaluate(()=>{
    const hook=window.__HOW_CAPTURE_HOLD__;
    if(!hook)return null;
    if(window.__HOW_REVIEW_CAPTURE_HOLD__)throw new Error('A screenshot capture is already active');
    const rect=node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
    const visibleWindows=()=>[...document.querySelectorAll('[data-ui-grid="window"],dialog[open],[aria-modal="true"]')].filter(node=>node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&node.getClientRects().length);
    const active=document.activeElement;
    const windows=visibleWindows().map(node=>({node,label:node.getAttribute('aria-label')||node.id||node.className,before:rect(node)}));
    const started=hook.begin();
    window.__HOW_REVIEW_CAPTURE_HOLD__={hook,token:started.token,active,focus:active?.getAttribute('aria-label')||active?.tagName,windows,visibleWindows,rect};
    return started;
  });
  // The game canvas has a fixed viewport. Use the repository's existing CDP path
  // so software-rendered frames do not enter Playwright's screenshot stability wait.
  let session,timer,captureError;
  try{
    if(fullPage)return await page.screenshot({path:filename,fullPage:true,animations:'disabled',timeout});
    session=await page.context().newCDPSession(page);
    const frame=await Promise.race([
      session.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false}),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(`CDP Page.captureScreenshot timed out after ${timeout}ms`)),timeout);}),
    ]);
    await fs.writeFile(filename,Buffer.from(frame.data,'base64'));
  }catch(error){captureError=error;throw error;}
  finally{
    clearTimeout(timer);
    try{if(held)await finishScreenshotHold(page,held,filename,captureError);}
    catch(error){if(captureError)throw new AggregateError([captureError,error],'Screenshot and capture-hold verification failed');throw error;}
    finally{await session?.detach().catch(()=>{});}
  }
}

async function recordFailure(name,page,error,{kind='interaction',frame,measured,screenshot=true}={}){
  const failure={name,phase,kind,...(frame?{frame}:{}),message:String(error),stack:error.stack};
  report.failures.push(failure);console.error(`FAIL ${name}: ${error}`);
  if(!page.isClosed()){
    if(screenshot){
      const fullPage=await page.locator('main.game-shell').count()===0;
      await takeScreenshot(page,{path:path.join(out,`failure-${name}.png`),fullPage,timeout:15000}).catch(captureError=>{
        failure.screenshotError=String(captureError);
      });
    }
    failure.dom=await page.locator('body').innerText({timeout:3000}).catch(()=>null);
    failure.layout=measured??await layout(page,{fitViewport:false}).catch(()=>null);
    const html=await page.content().catch(()=>null);
    if(html){failure.html=`failure-${name}.html`;await fs.writeFile(path.join(out,failure.html),html);}
  }
  await saveReport();
}

async function scenario(name,page,operation,cleanup){
  phase=name;activePage=page;
  const failureCount=report.failures.length;
  let passed=true;
  try{await operation();passed=report.failures.length===failureCount;}
  catch(error){
    passed=false;
    await recordFailure(name,page,error);
  }finally{
    report.flows.push({name,result:passed?'passed':'failed'});
    console.log(`${passed?'PASS':'FAIL'} ${name}`);
    // Preserve the failed UI before recovering it for the next independent scenario.
    if(cleanup)passed=await scenario(`${name}-cleanup`,page,cleanup)&&passed;
  }
  await saveReport();
  return passed;
}

async function newPage(viewport,touch=false){
  const context=await browser.newContext({viewport,deviceScaleFactor:1,isMobile:touch,hasTouch:touch,locale:'zh-CN'});
  const page=await context.newPage();activePage=page;
  page.setDefaultTimeout(30000);page.setDefaultNavigationTimeout(90000);
  let closing=false;
  const record=()=>({phase,viewport:page.viewportSize(),url:page.url()});
  page.on('pageerror',error=>report.errors.push({...record(),type:'pageerror',message:String(error)}));
  page.on('console',message=>{
    if(message.type()==='error'||/shader error|GL_INVALID|VALIDATE_STATUS.*false/i.test(message.text()))report.errors.push({...record(),type:message.type(),message:message.text()});
    else if(message.type()==='warning')report.warnings.push({...record(),message:message.text()});
  });
  page.on('response',response=>{if(response.url().startsWith(origin)&&response.status()>=400)report.failedRequests.push({...record(),url:response.url(),status:response.status()});});
  page.on('requestfailed',request=>{
    if(!closing&&request.url().startsWith(origin)&&!request.failure()?.errorText.includes('ERR_ABORTED'))report.failedRequests.push({...record(),url:request.url(),message:request.failure()?.errorText});
  });
  return {page,close:async()=>{closing=true;await context.close();}};
}

async function gameState(page){
  return page.evaluate(()=>JSON.parse(document.querySelector('#runtime-stats').textContent).current.worldState);
}
async function loadGame(page,parameters={}){
  const query=new URLSearchParams({inspect:'1',...parameters});
  await page.goto(`${origin}${fixturePath}?${query}`);
  await page.waitForFunction(()=>{
    const data=document.querySelector('#runtime-stats')?.textContent;
    if(!data||document.querySelector('.loading'))return false;
    try{return !!JSON.parse(data).current.worldState;}catch{return false;}
  },null,{timeout:180000});
  await page.locator('[data-how-ui="timber"]').waitFor();
  // Only the development diagnostic overlay is hidden from player-facing evidence.
  // Player windows and overflow remain untouched.
  await page.addStyleTag({content:'.diagnostics,.build-mark{display:none!important}'});
  await page.evaluate(()=>document.fonts.ready);
  await frames(page,4);
  assert.equal((await gameState(page)).seed,report.inputs.seed);
}

async function assertFocusIn(page,selector,stage){
  const focus=await page.evaluate(selector=>{
    const owner=document.querySelector(selector),active=document.activeElement;
    const box=active?.getBoundingClientRect();
    return {
      owner:selector,inside:!!owner?.contains(active),tag:active?.tagName.toLowerCase(),
      label:active?.getAttribute('aria-label')||active?.textContent?.trim().replace(/\s+/g,' ').slice(0,100),
      visible:!!active?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&!!active?.getClientRects().length,
      inert:!!active?.closest('[inert]'),
      rect:box?{x:box.x,y:box.y,width:box.width,height:box.height}:null,
    };
  },selector);
  report.focusChecks.push({phase,stage,...focus});
  assert.ok(focus.inside&&focus.visible&&!focus.inert,`${stage}: focus must stay in a visible, active control or panel: ${JSON.stringify(focus)}`);
}

async function layout(page,{fitViewport=true}={}){
  return page.evaluate(({fitViewport})=>{
    const rect=element=>{const r=element.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
    const description=element=>({tag:element.tagName.toLowerCase(),id:element.id,classes:typeof element.className==='string'?element.className:'',label:element.getAttribute('aria-label')||element.textContent?.trim().replace(/\s+/g,' ').slice(0,90)||'',rect:rect(element)});
    const visible=element=>element.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&element.getClientRects().length>0;
    const domScopes=[document];
    for(let index=0;index<domScopes.length;index++){
      for(const element of domScopes[index].querySelectorAll('*'))if(element.shadowRoot)domScopes.push(element.shadowRoot);
    }
    const roots=domScopes.flatMap(scope=>[...scope.querySelectorAll('[data-how-ui="timber"]')]);
    const issues=[];
    if(!roots.length)return {issues:[{kind:'missing-theme-root'}],viewport:{width:innerWidth,height:innerHeight}};
    const query=(scopes,selector)=>[...new Set(scopes.flatMap(scope=>[...scope.querySelectorAll(selector)]))];
    const modal=query(roots,'dialog[open],[role="dialog"][aria-modal="true"]').filter(visible).at(-1);
    const foreground=query(roots,'.warehouse-dialog,.route-sheet,.help-sheet,.weather-panel,.target-card').filter(visible).at(-1);
    const scopes=modal?[modal]:foreground?[foreground]:roots;
    const controls=[];const seen=new Set();
    for(const element of query(scopes,'button,summary,select,input:not([type="hidden"]),[role="button"]')){
      if(!visible(element))continue;
      const target=element.matches('input[type="checkbox"],input[type="radio"]')?(element.labels?.[0]||element):element;
      if(seen.has(target))continue;seen.add(target);
      const info=description(target);controls.push(info);
      if(info.rect.width<43.5||info.rect.height<43.5)issues.push({kind:'target-smaller-than-project-44px',...info});
      if(fitViewport&&(info.rect.x<-.5||info.rect.y<-.5||info.rect.right>innerWidth+.5||info.rect.bottom>innerHeight+.5))issues.push({kind:'control-outside-viewport',...info});
    }
    const panels=query(roots,'.warehouse-dialog,.route-sheet,.help-sheet,.weather-panel,.pause-dialog[open],.target-card,.forest-reader').filter(visible);
    const content=query(scopes,'.item-browser,.browser-body,.wood-detail,.wood-tabs,.rarity-vfx-controls').filter(visible);
    for(const element of [...panels,...content]){
      const info=description(element);
      if(element.scrollWidth>element.clientWidth+2)issues.push({kind:'content-horizontal-overflow',...info,clientWidth:element.clientWidth,scrollWidth:element.scrollWidth});
      if(fitViewport&&panels.includes(element)){
        if(info.rect.x<-.5||info.rect.y<-.5||info.rect.right>innerWidth+.5||info.rect.bottom>innerHeight+.5)issues.push({kind:'window-outside-viewport',...info});
        if(element.scrollHeight>element.clientHeight+2)issues.push({kind:'window-content-overflow',...info,clientHeight:element.clientHeight,scrollHeight:element.scrollHeight});
      }
    }
    if(document.documentElement.scrollWidth>innerWidth+2)issues.push({kind:'page-horizontal-overflow',width:innerWidth,scrollWidth:document.documentElement.scrollWidth});
    const brokenImages=query(domScopes,'img').filter(image=>image.complete&&image.naturalWidth===0).map(image=>({src:image.currentSrc||image.src,...description(image)}));
    issues.push(...brokenImages.map(image=>({kind:'unloaded-image',...image})));
    const surfaces=query(roots,'[data-timber-surface]').filter(visible).map(element=>{
      const style=getComputedStyle(element);
      return {
        role:element.dataset.timberSurface,
        paint:element.dataset.timberPaint,
        hasPaint:style.backgroundImage!=='none'||style.backgroundColor!=='rgba(0, 0, 0, 0)',
        ...description(element),
      };
    });
    if(!surfaces.length)issues.push({kind:'no-shared-timber-surfaces'});
    for(const themeRoot of roots){
      const ownSurfaces=query([themeRoot],'[data-timber-surface]').filter(visible);
      if(ownSurfaces.length&&!ownSurfaces.some(element=>element.dataset.timberPaint==='ready'))issues.push({kind:'shared-surface-painter-not-ready',...description(themeRoot)});
    }
    for(const surface of surfaces)if(surface.paint==='ready'&&!surface.hasPaint)issues.push({kind:'shared-surface-missing',...surface});
    return {viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},themeRoots:roots.length,shadowRoots:domScopes.length-1,controls,panels:panels.map(description),surfaces:surfaces.length,paintedSurfaces:surfaces.filter(surface=>surface.paint==='ready').length,issues};
  },{fitViewport});
}

async function gridGeometry(page){
  return page.evaluate(()=>{
    const tolerance=1,issues=[],checks=[];
    const scopes=[document];
    for(let index=0;index<scopes.length;index++)for(const element of scopes[index].querySelectorAll('*'))if(element.shadowRoot)scopes.push(element.shadowRoot);
    const query=selector=>[...new Set(scopes.flatMap(scope=>[...scope.querySelectorAll(selector)]))];
    const visible=element=>element.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&element.getClientRects().length>0;
    const box=element=>{const r=element.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
    const label=element=>element.id||element.getAttribute('aria-label')||(typeof element.className==='string'?element.className:'')||element.tagName.toLowerCase();
    const compare=(kind,element,actual,expected,reference)=>{
      const check={kind,element:label(element),reference,actual,expected,delta:actual-expected};checks.push(check);
      if(!Number.isFinite(actual)||!Number.isFinite(expected)||Math.abs(actual-expected)>tolerance)issues.push({...check,rect:box(element)});
    };
    const span=(panel,selector)=>{
      const style=getComputedStyle(panel),start=box(panel).left+panel.clientLeft;
      const left=start+parseFloat(style.paddingLeft);
      const right=start+panel.clientWidth-parseFloat(style.paddingRight);
      for(const element of [...panel.querySelectorAll(selector)].filter(visible)){
        const child=box(element);
        compare('content-left',element,child.left,left,label(panel));
        compare('content-right',element,child.right,right,label(panel));
      }
    };
    const roots=query('[data-how-ui="timber"]'),regions=query('[data-ui-grid]').filter(visible);
    const rootInfo=roots.map(root=>{
      const style=getComputedStyle(root),unit=parseFloat(style.getPropertyValue('--how-grid-unit'));
      // Resolve env()/max() through CSS without assuming safe-area insets are zero.
      const probe=document.createElement('i');
      probe.dataset.uiGridProbe='true';
      probe.style.cssText='position:fixed;inset:var(--how-safe-top,0px) var(--how-safe-right,0px) var(--how-safe-bottom,0px) var(--how-safe-left,0px);visibility:hidden;pointer-events:none';
      root.append(probe);const resolved=getComputedStyle(probe);
      const safe=Object.fromEntries(['left','right','top','bottom'].map(edge=>[edge,parseFloat(resolved[edge])]));probe.remove();
      if(!['viewport','module'].includes(root.dataset.uiGridRoot))issues.push({kind:'missing-grid-root',element:label(root)});
      compare('shared-grid-unit',root,unit,4,'4 CSS px grid');
      return {element:label(root),kind:root.dataset.uiGridRoot,rect:box(root),unit,safe};
    });
    if(!regions.length)issues.push({kind:'missing-grid-regions'});
    const overlays=query('[data-ui-grid-overlay]');
    if(overlays.length)issues.push({kind:'guides-visible-in-normal-mode',count:overlays.length});
    const standard=query('.game-shell :is(.warehouse-dock,.route-sheet,.help-sheet,.target-card)').filter(visible);
    const windows=standard.map(panel=>({
      element:label(panel),rect:box(panel),widthClass:getComputedStyle(panel).getPropertyValue('--how-scene-width')||'catalog',
    }));
    const game=roots.find(root=>root.matches('.game-shell'));
    if(game){
      const safe=rootInfo[roots.indexOf(game)].safe;
      for(const hud of [...game.querySelectorAll('.topbar,.hud-dock,.minimap-card,.hud-notices')].filter(visible)){
        const r=box(hud);
        if(hud.matches('.topbar,.hud-notices'))compare('hud-safe-left',hud,r.left,safe.left,'viewport left rail');
        if(hud.matches('.topbar,.hud-dock,.minimap-card'))compare('hud-safe-right',hud,r.right,innerWidth-safe.right,'viewport right rail');
        if(hud.matches('.topbar'))compare('hud-safe-top',hud,r.top,safe.top,'viewport top rail');
        if(hud.matches('.hud-dock'))compare('hud-safe-bottom',hud,r.bottom,innerHeight-safe.bottom,'viewport bottom rail');
        if(hud.matches('.hud-notices')&&r.right>innerWidth-safe.right+tolerance)issues.push({kind:'notice-stack-outside-safe-rail',element:label(hud),rect:r,safe});
      }
      for(const notice of [...game.querySelectorAll('.hud-notices > [data-ui-grid="notice"]')].filter(visible)){
        const n=box(notice);compare('notice-safe-left',notice,n.left,safe.left,'viewport left rail');
        if(n.right>innerWidth-safe.right+tolerance)issues.push({kind:'notice-outside-safe-rail',element:label(notice),rect:n,safe});
        for(const panel of standard){const p=box(panel);if(Math.min(n.right,p.right)-Math.max(n.left,p.left)>tolerance&&Math.min(n.bottom,p.bottom)-Math.max(n.top,p.top)>tolerance)issues.push({kind:'notice-overlaps-window',element:label(notice),rect:n,window:label(panel),windowRect:p});}
      }
    }
    for(const panel of standard){
      const root=panel.closest('[data-how-ui="timber"]'),rootIndex=roots.indexOf(root),safe=rootInfo[rootIndex]?.safe;
      const r=box(panel);
      if(panel.dataset.uiGrid!=='window')issues.push({kind:'missing-window-grid-role',element:label(panel)});
      if(safe){
        compare('window-safe-top',panel,r.top,safe.top,'viewport top rail');
        compare('window-safe-right',panel,r.right,innerWidth-safe.right,'viewport right rail');
        const width=getComputedStyle(panel).getPropertyValue('--how-scene-width');
        if(width)compare('compact-window-left',panel,r.left,Math.max(safe.left,innerWidth-safe.right-parseFloat(width)),'content width and safe area');
      }
      span(panel,':scope > :is(.wood-heading,.target-top,.panel-heading,.wood-tabs,.warehouse-tools,.wood-status,.action-message,.item-browser,.wood-shop,.warehouse-carry-summary,.carrying-panel,.wood-pile-toolbar)');
    }
    const sections=[
      ['.item-browser',':scope > :is(.browser-toolbar,.browser-body)'],
      ['.browser-toolbar',':scope > .wood-tabs'],
      ['.carrying-panel,.wood-shop,.save-controls',':scope > :is(.item-browser,.wood-actions,.wood-text-pages,.scene-line,.scene-summary,.save-options)'],
      ['.pause-dialog[open]',':scope > :is(.wood-tabs,.save-controls,button)'],
      ['.forest-reader',':scope > :is(.forest-reader-heading,.forest-reader-paper,.forest-reader-actions,.forest-reader-close)'],
      ['.weather-panel',':scope > :is(.weather-options,.weather-intensity,.weather-automatic,.weather-wood,.weather-work-time)'],
      ['.hourglass',':scope > p'],
      ['.wood-detail',':scope > :is(.wood-actions,.wood-text-pages,.scene-summary)'],
      ['.expedition-window',':scope > :is(.expedition-window-heading,.expedition-window-body)'],
      ['.expedition-window-body',':scope > :is(.expedition-load,.expedition-tabs,.expedition-list,.expedition-landmark-list,.expedition-window-message)'],
      ['.collection',':scope > :is(.collection-title,.collection-intro,.item-list,.inspector,.audit-panel)'],
      ['.controls[data-ui-grid="window"]',':scope > .card-content'],
      ['.card-content :is(#setup,#working)',':scope > :is(.dimensions,.tasks,.steps,.operation-inputs,.materials,.primary,.quiet)'],
    ];
    for(const [container,selector] of sections){
      for(const panel of query(container).filter(visible))span(panel,selector);
    }
    for(const shop of query('.game-shell .wood-shop').filter(visible)){
      const tools=shop.querySelector('.wood-shop-tools'),checkout=shop.querySelector('.wood-checkout');
      const a=box(tools),b=box(checkout);
      if(a.bottom<=b.top+tolerance){
        span(shop,':scope > :is(.wood-shop-tools,.wood-checkout)');
      }else{
        compare('shop-tools-left',tools,a.left,box(shop).left,label(shop));
        compare('shop-checkout-right',checkout,b.right,box(shop).right,label(shop));
        compare('shop-header-top',checkout,b.top,a.top,label(shop));
        compare('shop-header-bottom',checkout,b.bottom,a.bottom,label(shop));
        compare('shop-header-gap',checkout,b.left-a.right,parseFloat(getComputedStyle(shop).columnGap),label(shop));
      }
    }
    for(const heading of query('.game-shell :is(.target-top,.wood-heading,.panel-heading,.forest-reader-heading),.expedition-window-heading,.collection-title').filter(visible)){
      const edges=box(heading);
      const children=[...heading.children].filter(visible);
      const first=children[0],last=children.at(-1);
      if(first)compare('title-start',first,box(first).left+parseFloat(getComputedStyle(first).paddingLeft),edges.left,label(heading));
      if(last&&last!==first)compare('title-end',last,box(last).right,edges.right,label(heading));
    }
    for(const detail of query('.game-shell .wood-detail').filter(visible)){
      const heading=detail.querySelector(':scope > .wood-item-heading');
      const info=detail.querySelector(':scope > .wood-info');
      if(heading)compare('detail-title-start',heading,box(heading).left,box(detail).left,label(detail));
      if(info)compare('detail-info-end',info,box(info).right,box(detail).right,label(detail));
      // A single command hugs its label. The parent owns the remaining row width.
      for(const action of [...detail.querySelectorAll(':scope > .wood-action')].filter(visible)){
        compare('detail-action-start',action,box(action).left,box(detail).left,label(detail));
        if(box(action).right>box(detail).right+tolerance)issues.push({kind:'detail-action-overflow',rect:box(action)});
      }
    }
    if(!matchMedia('(forced-colors:active)').matches){
      for(const element of query('.wood-detail,.empty-slot,.camera-tools,.rarity-vfx-options,.inspector,[data-timber-variant="dock"]').filter(visible)){
        const style=getComputedStyle(element);
        const alpha=style.backgroundColor.startsWith('rgba(')?Number(style.backgroundColor.split(',').at(-1).slice(0,-1)):1;
        if(alpha>.16||style.backgroundImage!=='none'||Number(style.opacity)!==1){
          issues.push({kind:'decorative-fill-too-opaque',element:label(element),background:style.backgroundColor,image:style.backgroundImage,opacity:style.opacity});
        }
      }
    }
    for(const body of query('.game-shell .browser-body').filter(visible)){
      const catalog=body.querySelector(':scope > .browser-catalog'),detail=body.querySelector(':scope > .wood-detail');
      if(!catalog||!visible(catalog))continue;
      const r=box(body),c=box(catalog);
      compare('catalog-content-left',catalog,c.left,r.left,label(body));
      if(detail&&visible(detail)){
        const d=box(detail);compare('detail-content-right',detail,d.right,r.right,label(body));
        if(d.top>=c.bottom-tolerance){compare('stacked-catalog-right',catalog,c.right,r.right,label(body));compare('stacked-detail-left',detail,d.left,r.left,label(body));}
      }else compare('catalog-content-right',catalog,c.right,r.right,label(body));
      const cells=[...catalog.querySelectorAll('.browser-slots > .wood-slot')].filter(visible),rows=[];
      for(const cell of cells){const r=box(cell);let row=rows.find(row=>Math.abs(row[0].rect.top-r.top)<=tolerance);if(!row)rows.push(row=[]);row.push({element:cell,rect:r});}
      for(const row of rows){
        row.sort((a,b)=>a.rect.left-b.rect.left);
        compare('slot-row-left',row[0].element,row[0].rect.left,c.left,label(catalog));compare('slot-row-right',row.at(-1).element,row.at(-1).rect.right,c.right,label(catalog));
        for(const [index,cell] of row.entries()){
          compare('slot-equal-width',cell.element,cell.rect.width,rows[0][0].rect.width,label(rows[0][0].element));
          if(rows[0][index])compare('slot-column-alignment',cell.element,cell.rect.left,rows[0][index].rect.left,label(rows[0][index].element));
        }
      }
    }
    for(const row of regions.filter(element=>element.dataset.uiGrid==='row')){
      const children=[...row.children].filter(visible),controls=children.flatMap(child=>{
        if(child.matches('.wood-tabs'))return [...child.querySelectorAll('button')].filter(visible).map(element=>{
          const rect=box(element);
          return {element,rect,groupRect:rect};
        });
        const fields=child.matches('label')?[...child.querySelectorAll('select,input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])')].filter(visible):[];
        const targets=fields.length?fields:child.matches('button,summary,select,input:not([type="hidden"]),[role="button"]')||child.matches('label:has(input[type="checkbox"],input[type="radio"])')?[child]:[];
        return targets.map(element=>({element,rect:box(element),groupRect:box(child)}));
      });
      const lines=[];
      for(const control of controls){const r=control.groupRect;let line=lines.find(line=>Math.min(line[0].groupRect.bottom,r.bottom)-Math.max(line[0].groupRect.top,r.top)>Math.min(line[0].groupRect.height,r.height)/2);if(!line)lines.push(line=[]);line.push(control);}
      for(const line of lines){
        line.sort((a,b)=>a.rect.left-b.rect.left);const first=line[0];
        for(const member of line){compare('control-row-top',member.element,member.rect.top,first.rect.top,label(row));compare('control-row-bottom',member.element,member.rect.bottom,first.rect.bottom,label(row));}
        if(controls.length===children.length&&line.length>2){
          const gap=line[1].rect.left-first.rect.right;
          for(let index=2;index<line.length;index++)compare('control-row-gap',line[index].element,line[index].rect.left-line[index-1].rect.right,gap,label(row));
        }
      }
    }
    const modal=query('dialog:modal,[aria-modal="true"]').filter(visible).at(-1),foreground=standard.at(-1);
    const active=element=>{
      if(modal)return modal.contains(element);
      const window=element.closest('.game-shell [data-ui-grid="window"]');
      return !foreground||!window||window===foreground;
    };
    const notices=regions.filter(element=>element.dataset.uiGrid==='notice'&&active(element));
    const controls=query('[data-how-ui="timber"] :is(button,summary,select,input:not([type="hidden"]))').filter(element=>visible(element)&&active(element));
    for(const notice of notices){
      const n=box(notice);
      for(const control of controls){
        if(notice.contains(control)||control.contains(notice)||notice.getRootNode()!==control.getRootNode())continue;
        const c=box(control),width=Math.min(n.right,c.right)-Math.max(n.left,c.left),height=Math.min(n.bottom,c.bottom)-Math.max(n.top,c.top);
        if(width>tolerance&&height>tolerance)issues.push({kind:'notice-overlaps-control',element:label(notice),rect:n,control:label(control),controlRect:c,overlap:{width,height}});
      }
    }
    return {viewport:{width:innerWidth,height:innerHeight},roots:rootInfo,regions:regions.map(element=>({role:element.dataset.uiGrid,element:label(element),rect:box(element)})),windows,checks,issues};
  });
}

async function captureGuides(page,name,frame){
  const key='__HOW_REVIEW_GRID_ROOTS__';
  frame.guides={file:null,capture:'viewport',overlays:0,layout:[]};
  const unchanged=async stage=>{
    const checks=await page.evaluate(key=>(window[key]?.anchors??[]).map(({element,label,before})=>{
      const r=element.getBoundingClientRect(),after={x:r.x,y:r.y,width:r.width,height:r.height};
      return {element:label,connected:element.isConnected,before,after,maxDelta:Math.max(...Object.keys(before).map(axis=>Math.abs(after[axis]-before[axis])))};
    }),key);
    frame.guides.layout.push({stage,checks});
    assert.ok(checks.length&&checks.every(check=>check.connected&&check.maxDelta<=1),`${stage}: alignment guides must preserve existing window/control geometry: ${JSON.stringify(checks)}`);
  };
  try{
    const expectedRoots=await page.evaluate(key=>{
      const scopes=[document];
      for(let index=0;index<scopes.length;index++)for(const element of scopes[index].querySelectorAll('*'))if(element.shadowRoot)scopes.push(element.shadowRoot);
      const roots=[...new Set(scopes.flatMap(scope=>[...scope.querySelectorAll('[data-how-ui="timber"]')]))];
      const visible=element=>element.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&element.getClientRects().length>0;
      const anchors=[...new Set(roots.flatMap(root=>{
        const windows=[...root.querySelectorAll('[data-ui-grid="window"]')].filter(visible);
        const control=[...root.querySelectorAll('button,summary,select')].find(visible);
        return control?[...windows,control]:windows;
      }))].map(element=>{const r=element.getBoundingClientRect();return {element,label:element.id||element.getAttribute('aria-label')||element.className,before:{x:r.x,y:r.y,width:r.width,height:r.height}};});
      window[key]={roots:roots.map(root=>({root,value:root.getAttribute('data-ui-grid-debug')})),active:document.activeElement,anchors};
      for(const root of roots)root.setAttribute('data-ui-grid-debug','true');
      return roots.length;
    },key);
    await page.waitForFunction(expectedRoots=>{
      const scopes=[document];
      for(let index=0;index<scopes.length;index++)for(const element of scopes[index].querySelectorAll('*'))if(element.shadowRoot)scopes.push(element.shadowRoot);
      const overlays=scopes.flatMap(scope=>[...scope.querySelectorAll('[data-ui-grid-overlay]')]);
      return overlays.length===expectedRoots&&overlays.every(element=>element.querySelector('svg')&&Number(element.dataset.uiGridBoxes)>0);
    },expectedRoots,{polling:100,timeout:30000});
    const overlays=await page.evaluate(()=>{
      const scopes=[document];
      for(let index=0;index<scopes.length;index++)for(const element of scopes[index].querySelectorAll('*'))if(element.shadowRoot)scopes.push(element.shadowRoot);
      return scopes.flatMap(scope=>[...scope.querySelectorAll('[data-ui-grid-overlay]')].map(element=>({hidden:element.getAttribute('aria-hidden'),inert:element.inert,pointerEvents:getComputedStyle(element).pointerEvents,boxes:Number(element.dataset.uiGridBoxes),drawn:!!element.querySelector('svg'),topLayer:element.matches(':popover-open'),visible:element.checkVisibility()})));
    });
    assert.ok(overlays.length&&overlays.every(overlay=>overlay.hidden==='true'&&overlay.inert&&overlay.pointerEvents==='none'&&overlay.drawn&&overlay.boxes>0),'Shared guides must be drawn, hidden from accessibility, and transparent to pointer input');
    if(await page.locator('dialog:modal').count())assert.ok(overlays.every(overlay=>overlay.topLayer&&overlay.visible),'Guides over a native modal must enter the visible top layer');
    assert.equal(await page.evaluate(key=>window[key].active===document.activeElement,key),true,'Enabling alignment guides must preserve keyboard focus');
    await unchanged('enabled');
    await takeScreenshot(page,{path:path.join(out,`${name}-guides.png`),timeout:60000});
    Object.assign(frame.guides,{file:`${name}-guides.png`,expectedRoots,overlays});
  }catch(error){await recordFailure(`guides-${name}`,page,error,{kind:'grid-guides',frame:name,screenshot:false});}
  finally{
    await page.evaluate(key=>{
      for(const {root,value} of window[key]?.roots??[]){if(value===null)root.removeAttribute('data-ui-grid-debug');else root.setAttribute('data-ui-grid-debug',value);}
    },key);
    await page.waitForFunction(()=>{
      const scopes=[document];
      for(let index=0;index<scopes.length;index++)for(const element of scopes[index].querySelectorAll('*'))if(element.shadowRoot)scopes.push(element.shadowRoot);
      return scopes.every(scope=>!scope.querySelector('[data-ui-grid-overlay]'));
    },null,{polling:100,timeout:30000});
    try{await unchanged('disabled');}finally{await page.evaluate(key=>{delete window[key];},key);}
  }
}

async function capture(page,name,options={}){
  await page.waitForFunction(()=>{
    const scopes=[document];
    for(let index=0;index<scopes.length;index++)for(const element of scopes[index].querySelectorAll('*'))if(element.shadowRoot)scopes.push(element.shadowRoot);
    return scopes.every(scope=>[...scope.querySelectorAll('img')].every(image=>image.complete));
  },null,{timeout:30000});
  await frames(page,4);
  const measured=await layout(page,options);
  const grid=await gridGeometry(page);
  for(const window of grid.windows){
    const expected=report.gridChecks.filter(check=>check.viewport.width===grid.viewport.width&&check.viewport.height===grid.viewport.height)
      .flatMap(check=>check.windows.map(prior=>({...prior,frame:check.frame}))).find(prior=>prior.widthClass===window.widthClass);
    if(!expected)continue;
    for(const edge of ['left','right'])if(Math.abs(window.rect[edge]-expected.rect[edge])>1)grid.issues.push({kind:'main-windows-share-rails',element:window.element,edge,actual:window.rect[edge],expected:expected.rect[edge],referenceFrame:expected.frame,referenceWindow:expected.element});
  }
  report.gridChecks.push({frame:name,...grid});
  measured.issues.push(...grid.issues);
  const stats=await page.evaluate(()=>{
    const text=document.querySelector('#runtime-stats')?.textContent;
    if(text){const s=JSON.parse(text).current;return {seed:s.seed,gameTime:s.gameTime,shaderErrors:s.shaderErrors,contextLost:s.contextLost,drawCalls:s.drawCalls,triangles:s.triangles,graphicsBackend:s.graphicsBackend};}
    const api=window.__CABIN_AUDIT__;return api?api.stats():null;
  });
  const frame={name,file:null,screenshotStatus:'pending',...measured,stats};
  report.frames.push(frame);
  report.layoutIssues.push(...measured.issues.map(issue=>({frame:name,...issue})));
  if(stats?.shaderErrors)report.errors.push({phase,name,message:`${stats.shaderErrors} shader errors`});
  if(stats?.contextLost)report.errors.push({phase,name,message:'WebGL context lost'});
  await saveReport();
  try{
    await takeScreenshot(page,{path:path.join(out,`${name}.png`),fullPage:options.fitViewport===false,timeout:60000});
    frame.file=`${name}.png`;frame.screenshotStatus='passed';
  }catch(error){
    frame.screenshotStatus='failed';
    // Keep the flow failed, but still run its keyboard assertions and real UI close.
    // Do not retry a failed screenshot while the same renderer is still busy.
    await recordFailure(`capture-${name}`,page,error,{kind:'screenshot',frame:name,measured,screenshot:false});
  }
  if(frame.screenshotStatus==='passed'&&guidedFrames.has(name))await captureGuides(page,name,frame);
  await saveReport();console.log(`CAPTURE ${name}: ${frame.screenshotStatus}; ${measured.issues.length} layout issue(s)`);
}

async function openItems(page,touch=false){
  const button=page.locator('.bottom-toolbar').getByRole('button',{name:'打开仓库',exact:true});
  if(touch)await button.tap();else{await button.focus();await page.keyboard.press('Enter');}
  await page.getByRole('dialog',{name:'物品与仓库',exact:true}).waitFor();
  await page.getByRole('navigation',{name:'物品位置',exact:true}).getByRole('button',{name:'营地',exact:true}).click();
  await page.getByRole('group',{name:'营地材料图标',exact:true}).getByRole('button').first().waitFor();
}
async function openCampTarget(page,name){
  await page.locator('.bottom-toolbar').getByRole('button',{name:'路线',exact:true}).click();
  const route=page.locator('.route-sheet');
  await route.getByRole('group',{name:'路线图标',exact:true}).getByRole('button',{name,exact:true}).click();
  await route.getByRole('button',{name:'查看',exact:true}).click();
  const target=page.locator('.target-card');
  await target.waitFor();
  return target;
}
function hasSelectionLeaf(control) {
  return control.evaluate(element=>{
    const marker=getComputedStyle(element,'::before');
    return marker.content==='""'&&marker.backgroundImage.startsWith('url(')
      &&marker.display!=='none'&&marker.pointerEvents==='none';
  });
}
async function openSettings(page,touch=false){
  const button=page.locator('.bottom-toolbar').getByRole('button',{name:'操作',exact:true});
  if(touch)await button.tap();else await button.click();
  await page.getByRole('navigation',{name:'操作分类',exact:true}).getByRole('button',{name:'显示',exact:true}).click();
  await page.getByRole('radio',{name:'简化',exact:true}).check();
  assert.equal(await page.getByRole('radio',{name:'简化',exact:true}).isChecked(),true);
}

async function restoreGameUi(page,{viewport,releasePointer=false}={}){
  try{
    if(releasePointer){
      try{
        if(await page.locator('.item-drag-ghost').isVisible()||await page.locator('.warehouse-dock.is-dragging').isVisible()){
          await page.keyboard.press('Escape');
          await page.locator('.item-drag-ghost').waitFor({state:'hidden',timeout:10000});
        }
      }finally{await page.mouse.up();}
    }
    for(const selector of ['.forest-reader','.pause-dialog[open]']){
      const panel=page.locator(selector);
      if(await panel.isVisible()){
        await page.keyboard.press('Escape');await panel.waitFor({state:'hidden',timeout:10000});
      }
    }
    for(const [selector,label] of [
      ['.warehouse-dialog','关闭仓库'],['.route-sheet','收起路线'],
      ['.help-sheet','关闭操作说明'],['.target-card','关闭目标详情'],
    ]){
      const panel=page.locator(selector);
      if(await panel.isVisible()){
        const close=panel.getByRole('button',{name:label,exact:true});
        if(selector==='.target-card'){
          // Teardown uses the same close action without waiting for a software-rendered pointer click.
          await close.press('Enter',{timeout:10000});
        }else await close.click({timeout:10000});
        await panel.waitFor({state:'hidden',timeout:10000});
      }
    }
    const weather=page.locator('.weather-menu[open]');
    if(await weather.isVisible()){
      await weather.locator('summary').click({timeout:10000});
      await page.locator('.weather-panel').waitFor({state:'hidden',timeout:10000});
    }
  }finally{
    if(viewport){await page.setViewportSize(viewport);await frames(page,2);}
  }
}

async function advanceJourney(page,name,ready,maxSteps=30){
  const snapshot=state=>({player:state.player,route:state.route,selected:state.selected});
  const before=await gameState(page);
  const journey={phase,name,advance:'existing DEV fixed-step owner',secondsPerStep:2,maxSteps,before:snapshot(before),steps:[],result:'running'};
  report.journeys.push(journey);
  try{
    assert.ok(before.route.length>0,`${name}: the real UI command must create a route before fixed-step advancement`);
    let previous=before,stalled=0;
    for(let step=0;step<=maxSteps;step++){
      if(await ready()){journey.result='passed';return;}
      assert.ok(step<maxSteps,`${name}: did not arrive within ${maxSteps} fixed 2-second steps`);
      await page.evaluate(async()=>{
        if(typeof window.__HOW_ADVANCE_SIMULATION__!=='function')throw new Error('The existing DEV fixed-step inspection hook is unavailable');
        window.__HOW_ADVANCE_SIMULATION__(2);
        // Yield one task for React's published snapshot, independent of slow GL RAFs.
        await new Promise(resolve=>setTimeout(resolve,0));
      });
      const current=await gameState(page);
      journey.steps.push({step:step+1,...snapshot(current)});
      const distance=Math.hypot(current.player.x-previous.player.x,current.player.z-previous.player.z);
      stalled=current.route.length&&distance<1e-6?stalled+1:0;
      assert.ok(stalled<2,`${name}: an active route made no movement for two fixed steps: ${JSON.stringify(snapshot(current))}`);
      previous=current;
    }
  }catch(error){journey.result='failed';throw error;}
  finally{journey.after=snapshot(await gameState(page));await saveReport();}
}

async function desktopGame(){
  const session=await newPage(desktop),page=session.page;
  try{
    if(!await scenario('desktop-load',page,()=>loadGame(page)))return;
    await scenario('desktop-hud',page,async()=>{
      await capture(page,'01-desktop-hud');
      const camera=page.locator('.bottom-toolbar').getByRole('button',{name:'镜头',exact:true});
      assert.equal(await hasSelectionLeaf(camera),false);
      await camera.click();
      await page.locator('.camera-tools').waitFor();
      assert.equal(await hasSelectionLeaf(camera),true);
      await capture(page,'01-desktop-camera');
      await camera.click();
      assert.equal(await hasSelectionLeaf(camera),false);
    },()=>restoreGameUi(page));
    await scenario('desktop-items-keyboard-focus',page,async()=>{
      await openItems(page);
      const slots=page.getByRole('group',{name:'营地材料图标',exact:true}).getByRole('button');
      await slots.nth(1).click();assert.equal(await slots.nth(1).getAttribute('aria-pressed'),'true');
      assert.equal(await hasSelectionLeaf(slots.nth(1)),true);
      assert.equal(await hasSelectionLeaf(slots.first()),false);
      assert.equal(await hasSelectionLeaf(page.locator('.warehouse-dialog [data-timber-tab][aria-pressed="true"]')),false);
      await capture(page,'02-desktop-items');
      const pager=page.getByRole('navigation',{name:'物品分页',exact:true});
      if(await pager.count()){
        await pager.getByRole('button',{name:'下一页',exact:true}).click();
        await capture(page,'03-desktop-items-next-page');
      }
      await page.keyboard.press('Escape');await page.locator('.warehouse-dialog').waitFor({state:'hidden'});
      await frames(page,2);
      assert.equal(await page.locator('.bottom-toolbar').getByRole('button',{name:'打开仓库',exact:true}).evaluate(element=>element===document.activeElement),true,'Closing the inventory must return focus to its opener');
      await page.keyboard.press('b');await page.locator('.warehouse-dialog').waitFor();
      await page.keyboard.press('Escape');await page.locator('.warehouse-dialog').waitFor({state:'hidden'});
    },()=>restoreGameUi(page));
    await scenario('warehouse-cross-layer-layout',page,async()=>{
      await openItems(page);
      const warehouse=page.locator('.warehouse-dock');
      await warehouse.getByRole('button',{name:'物品说明',exact:true}).click();
      await capture(page,'desktop-item-notes');
      const locations=warehouse.getByRole('navigation',{name:'物品位置',exact:true});
      for(const [tab,frame] of [['随身','carrying'],['家具','furniture'],['图纸','blueprints'],['穿戴','wardrobe'],['木料堆','timber-stock']]){
        await locations.getByRole('button',{name:tab,exact:true}).click();
        await capture(page,`desktop-${frame}`);
      }
    },()=>restoreGameUi(page));
    await scenario('desktop-route-and-outside-dismiss',page,async()=>{
      await page.locator('.bottom-toolbar').getByRole('button',{name:'路线',exact:true}).click();
      await page.locator('.route-sheet').waitFor();
      const before=await gameState(page);
      await page.getByRole('group',{name:'路线图标',exact:true}).getByRole('button').nth(1).click();
      await capture(page,'04-desktop-route');
      const selected=await gameState(page);
      assert.deepEqual(selected.route,before.route,'Choosing a route row must not start walking');
      const point=await page.evaluate(()=>{
        const shell=document.querySelector('main.game-shell');
        const host=shell?.querySelector('.scene-host'),canvas=host?.querySelector('canvas');
        const scene=canvas?.getBoundingClientRect(),panel=document.querySelector('.route-sheet')?.getBoundingClientRect();
        if(!scene||!panel)return null;
        const left=Math.max(0,scene.left),top=Math.max(0,scene.top);
        const width=Math.min(innerWidth,scene.right)-left,height=Math.min(innerHeight,scene.bottom)-top;
        if(width<=0||height<=0)return null;
        for(const y of [.3,.5,.7])for(const x of [.08,.25,.5,.75,.92]){
          const p={x:left+width*x,y:top+height*y};
          if(p.x>=panel.left&&p.x<=panel.right&&p.y>=panel.top&&p.y<=panel.bottom)continue;
          const hit=document.elementFromPoint(p.x,p.y);
          // Open menus intentionally disable scene pointer events; the visible scene
          // can therefore hit the game shell while its capture handler dismisses UI.
          if(hit===shell||hit===host||hit instanceof HTMLCanvasElement&&host.contains(hit))return p;
        }
        return null;
      });
      assert.ok(point,'The open window must leave a non-interactive point inside the scene rectangle for an outside click');
      await page.mouse.click(point.x,point.y);await page.locator('.route-sheet').waitFor({state:'hidden'});
      await page.waitForTimeout(350); // Allow the normal runtime snapshot publication interval.
      const after=await gameState(page);
      assert.deepEqual(after.player,before.player,'An outside-dismiss click must not move the player');
      assert.deepEqual(after.route,before.route,'An outside-dismiss click must not add a route');
      assert.equal(after.selected,before.selected,'An outside-dismiss click must not select a world object');
    },()=>restoreGameUi(page));
    await scenario('desktop-weather-keyboard',page,async()=>{
      const summary=page.locator('summary[aria-label="天气与木料湿度"]');
      await summary.focus();await page.keyboard.press('Enter');await page.locator('.weather-panel').waitFor();
      await page.getByRole('button',{name:'切换到阴天',exact:true}).click();
      assert.equal(await page.getByRole('button',{name:'切换到阴天',exact:true}).getAttribute('aria-pressed'),'true');
      await capture(page,'05-desktop-weather');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.weather-menu').evaluate(element=>element.open),false);
      assert.equal(await summary.evaluate(element=>element===document.activeElement),true);
    },()=>restoreGameUi(page));
    await scenario('desktop-clock-menu',page,async()=>{
      const opener=page.getByLabel('沙漏速度',{exact:true});
      await opener.focus();
      await page.keyboard.press('Enter');
      await page.locator('.clock-menu[open] .hourglass').waitFor();
      try{
        await capture(page,'desktop-clock');
      }finally{
        await page.keyboard.press('Escape');
        await page.locator('.clock-menu[open]').waitFor({state:'hidden'});
      }
      assert.equal(await opener.evaluate(element=>element===document.activeElement),true);
    });
    await scenario('desktop-pause-focus',page,async()=>{
      const opener=page.getByRole('button',{name:'暂停',exact:true});
      await opener.focus();await page.keyboard.press('Enter');await page.locator('.pause-dialog[open]').waitFor();
      await capture(page,'06-desktop-pause');
      await page.getByRole('navigation',{name:'暂停选项',exact:true}).getByRole('button',{name:'显示',exact:true}).click();
      assert.equal(await hasSelectionLeaf(page.locator('.pause-dialog [data-timber-tab][aria-pressed="true"]')),true);
      await capture(page,'07-desktop-pause-display');
      await page.getByRole('navigation',{name:'暂停选项',exact:true}).getByRole('button',{name:'存档',exact:true}).click();
      await capture(page,'desktop-save');
      const save=page.locator('.save-controls');
      await save.getByRole('button',{name:'重新读取'}).click();
      assert.ok(await save.getByRole('button',{name:'确认读取'}).isVisible());
      await save.getByRole('button',{name:'取消'}).click();
      assert.equal(await save.getByRole('button',{name:'确认读取'}).count(),0);
      await page.keyboard.press('Escape');await page.locator('.pause-dialog').waitFor({state:'hidden'});
      assert.equal(await opener.evaluate(element=>element===document.activeElement),true);
    },()=>restoreGameUi(page));
    await scenario('desktop-settings',page,async()=>{
      await openSettings(page);await capture(page,'08-desktop-settings');
      await page.keyboard.press('Escape');await page.locator('.help-sheet').waitFor({state:'hidden'});
    },()=>restoreGameUi(page));
    await scenario('route-selection-survives-narrow-layout',page,async()=>{
      await page.locator('.bottom-toolbar').getByRole('button',{name:'路线',exact:true}).click();
      const route=page.locator('.route-sheet');await route.waitFor();
      const slots=page.getByRole('group',{name:'路线图标',exact:true}).getByRole('button');
      assert.ok(await slots.count()>=6,'The desktop first page must contain the sixth route item used by this resize regression');
      const selected=slots.nth(5);
      await selected.focus();await page.keyboard.press('Enter');
      const label=await selected.getAttribute('aria-label');
      const heading=await route.locator('.wood-detail h3').innerText();
      assert.equal(await selected.getAttribute('aria-pressed'),'true');
      assert.equal(await selected.evaluate(element=>element===document.activeElement),true,'The selected desktop slot must own focus before resizing');
      await capture(page,'09-route-selected-desktop');
      await page.setViewportSize(smallViews[0]);await frames(page,4);
      assert.equal(await route.locator('.browser-slots button[aria-pressed="true"]').getAttribute('aria-label'),label,'Shrinking the page capacity must preserve the selected route');
      assert.equal(await route.locator('.wood-detail h3').innerText(),heading,'The detail panel must still describe the same route');
      await assertFocusIn(page,'.route-sheet','after 1280 to 390 resize');
      await page.keyboard.press('Tab');await assertFocusIn(page,'.route-sheet','Tab after resize');
      await page.keyboard.press('Shift+Tab');await assertFocusIn(page,'.route-sheet','Shift+Tab after resize');
      await capture(page,'10-route-selected-390x844');
    },()=>restoreGameUi(page,{viewport:desktop}));
    await scenario('warehouse-drag-skips-hidden-tab-targets',page,async()=>{
      await openItems(page);
      const before=await gameState(page);
      const source=page.locator('.warehouse-dock .wood-slot.is-draggable').first();
      await source.waitFor();await source.focus();
      const box=await source.boundingBox();assert.ok(box);
      const from={x:box.x+box.width/2,y:box.y+box.height/2};
      await page.mouse.move(from.x,from.y);await page.mouse.down();
      await page.mouse.move(from.x-18,from.y-18,{steps:3});
      await page.locator('.warehouse-dock.is-dragging').waitFor();
      await page.locator('.item-drag-ghost').waitFor();await frames(page,2);
      for(const key of ['Tab','Tab','Shift+Tab']){
        await page.keyboard.press(key);await assertFocusIn(page,'.warehouse-dock',`${key} while item content is hidden by dragging`);
      }
      await capture(page,'11-warehouse-drag-keyboard');
      await page.keyboard.press('Escape');await page.locator('.item-drag-ghost').waitFor({state:'hidden'});
      await page.mouse.up();
      assert.equal(await page.locator('.warehouse-dock').isVisible(),true,'Escape must cancel the drag before closing the warehouse');
      assert.deepEqual((await gameState(page)).inventory,before.inventory,'Cancelled drag and keyboard traversal must preserve inventory');
    },()=>restoreGameUi(page,{releasePointer:true}));
    await scenario('facility-cross-layer-layout',page,async()=>{
      for(const [name,frame] of [['帐篷','tent'],['旧木屋','cabin-target'],['工作台','workbench']]){
        const target=await openCampTarget(page,name);
        await capture(page,`desktop-${frame}`);
        if(name==='工作台'){
          const upgrade=target.getByRole('button',{name:'改造',exact:true});
          await upgrade.click();
          await capture(page,'desktop-workbench-upgrade');
        }
        await target.getByRole('button',{name:'关闭目标详情',exact:true}).press('Enter');
        await target.waitFor({state:'hidden'});
      }
    },()=>restoreGameUi(page));
    await scenario('story-reader-focus-pages-and-return',page,async()=>{
      // Use the real route list and approach command; no injected target or test-only button.
      const target=await openCampTarget(page,'火塘');
      const fireItems=page.getByRole('group',{name:'火塘图标',exact:true});
      if(!await fireItems.isVisible()){
        await target.getByRole('button',{name:'走近',exact:true}).first().click();
        await advanceJourney(page,'approach-fire-through-route',()=>fireItems.isVisible());
      }
      await capture(page,'desktop-fire-pit');
      await fireItems.getByRole('button',{name:'森林故事',exact:true}).click();
      const read=target.getByRole('button',{name:'坐下阅读',exact:true});
      await read.click();await frames(page,2);
      // Sitting may first queue an ordinary walk to the clear front of the stump.
      if(!await page.locator('.forest-reader').isVisible()){
        const walking=await gameState(page);
        if(walking.route.length){
          await advanceJourney(page,'approach-reading-seat-through-route',async()=>{
            const state=await gameState(page);return state.route.length===0&&!state.player.moving;
          });
        }else assert.equal(walking.player.moving,false,'A reading attempt without a route must have completed its approach');
        await read.click();
      }
      const reader=page.locator('.forest-reader');await reader.waitFor();
      await frames(page,2);await assertFocusIn(page,'.forest-reader','two frames after opening the story');
      const firstText=await reader.locator('.forest-reader-paper p').innerText();
      const firstPage=await reader.locator('.forest-reader-page').innerText();
      assert.ok(Number(firstPage.split('/')[1])>1,'The normal story must have another page for the keyboard regression');
      await page.keyboard.press('ArrowRight');await frames(page,2);
      assert.notEqual(await reader.locator('.forest-reader-paper p').innerText(),firstText,'ArrowRight must turn the story page');
      assert.equal(Number((await reader.locator('.forest-reader-page').innerText()).split('/')[0]),2);
      await assertFocusIn(page,'.forest-reader','after turning right');
      await page.keyboard.press('ArrowLeft');await frames(page,2);
      assert.equal(await reader.locator('.forest-reader-paper p').innerText(),firstText,'ArrowLeft must return to the first story page');
      assert.equal(await reader.locator('.forest-reader-page').innerText(),firstPage);
      await capture(page,'12-story-reader-keyboard');
      await page.keyboard.press('Escape');await reader.waitFor({state:'hidden'});
      await frames(page,2);await assertFocusIn(page,'.target-card','after closing the story');
    },()=>restoreGameUi(page));
    await scenario('merchant-cross-layer-layout',page,async()=>{
      await loadGame(page,{parkedMerchant:'1'});
      const target=await openCampTarget(page,'行商'),shop=target.locator('.wood-shop');
      if(!await shop.isVisible()){
        await target.getByRole('button',{name:'走近货车',exact:true}).click();
        await advanceJourney(page,'approach-merchant-through-route',()=>shop.isVisible());
      }
      await capture(page,'desktop-merchant');
      await page.setViewportSize(smallViews[0]);
      await shop.getByRole('button',{name:'材料',exact:true}).click();
      await capture(page,'game-390x844-merchant');
      const quantity=shop.locator('.wood-quantity output'),item=shop.locator('.wood-item-heading h3');
      await shop.getByRole('button',{name:'增加数量'}).click();
      const name=await item.innerText(),bill=await shop.locator('.wood-checkout').innerText();
      assert.equal(await quantity.innerText(),'1');
      const storyRoute='**/api/ai/visitor-story';
      // Exercise the existing local-story fallback without an external service.
      const offline=route=>route.fulfill({status:200,json:{}});
      await page.route(storyRoute,offline);
      try{
        await target.getByRole('button',{name:'听故事'}).click();
        await target.locator('.merchant-story h3').waitFor();
        assert.equal(await shop.isVisible(),false);
        await target.getByRole('button',{name:'回到货摊'}).click();
        assert.equal(await shop.getByRole('button',{name:'材料',exact:true}).getAttribute('aria-pressed'),'true');
        assert.equal(await item.innerText(),name);
        assert.equal(await quantity.innerText(),'1');
        assert.equal(await shop.locator('.wood-checkout').innerText(),bill);
      }finally{await page.unroute(storyRoute,offline);}
    },()=>restoreGameUi(page,{viewport:desktop}));
  }finally{await session.close();}
}

async function dialogueGame(){
  const session=await newPage(smallViews[0],true),page=session.page;
  try{
    await scenario('neighbour-choices-and-text-input',page,async()=>{
      await loadGame(page,{neighbour:'1'});
      const target=page.locator('.target-card'),input=target.getByRole('textbox');
      const greet=target.getByRole('button',{name:'打个招呼'});
      await greet.click();
      await input.press('1');await input.press('2');
      assert.equal(await input.inputValue(),'12');
      await input.fill('');
      await capture(page,'game-390x844-neighbour');
      await target.getByRole('button',{name:'约下回'}).click();
      assert.equal(await target.getByRole('button',{name:'约下回'}).count(),0);
      for(const [key,place] of [['2','火塘'],['1','工作台']]){
        await greet.press(key);
        await page.waitForFunction(place=>document.querySelector('.neighbour-conversation p:last-child')?.textContent.includes(place),place);
        assert.equal(await target.locator('.action-message').count(),0,'One copy of the reply is enough');
      }
      await page.keyboard.press('Escape');await target.waitFor({state:'hidden'});
    });
  }finally{await session.close();}
}

async function mobileGame(){
  const session=await newPage(smallViews[0],true),page=session.page;
  try{
    if(!await scenario('mobile-load',page,()=>loadGame(page)))return;
    for(const viewport of smallViews){
      await page.setViewportSize(viewport);await frames(page,4);
      const label=`${viewport.width}x${viewport.height}`;
      if(viewport.width===320){
        await scenario('game-320x720-camera',page,async()=>{
          const camera=page.locator('.bottom-toolbar').getByRole('button',{name:'镜头',exact:true});
          await camera.tap();
          try{
            const tools=page.locator('.camera-tools > button');
            await tools.first().waitFor();
            assert.equal(await tools.count(),7);
            for(const control of await tools.all()){
              const rect=await control.boundingBox();
              assert.ok(rect&&rect.x>=0&&rect.x+rect.width<=viewport.width&&rect.width>=44&&rect.height>=44);
            }
            await capture(page,'game-320x720-camera');
          }finally{await camera.tap();}
        });
      }
      await scenario(`game-${label}-touch-items`,page,async()=>{
        await openItems(page,true);await capture(page,`game-${label}-items`);
        await page.getByRole('button',{name:'关闭仓库',exact:true}).tap();
        await page.locator('.warehouse-dialog').waitFor({state:'hidden'});
      },()=>restoreGameUi(page));
      await scenario(`game-${label}-touch-settings`,page,async()=>{
        await openSettings(page,true);await capture(page,`game-${label}-settings`);
        await page.getByRole('button',{name:'关闭操作说明',exact:true}).tap();
        await page.locator('.help-sheet').waitFor({state:'hidden'});
      },()=>restoreGameUi(page));
      if(viewport.height<=520){
        await scenario('landscape-pause-display-restores-hud',page,async()=>{
          await page.getByRole('button',{name:'暂停',exact:true}).tap();
          const pause=page.locator('.pause-dialog');
          await pause.getByRole('button',{name:'显示',exact:true}).tap();
          await capture(page,'game-844x390-pause-display');
          await page.keyboard.press('Escape');
          await pause.waitFor({state:'hidden'});
        },()=>restoreGameUi(page));
      }
    }
    await scenario('game-390x844-persistent-notice',page,async()=>{
      await page.setViewportSize(smallViews[0]);
      await loadGame(page,{gridNotice:'1'});
      const warning=page.locator('.save-warning');await warning.waitFor();
      // An unreadable save starts the real runtime paused. Resume through its UI
      // before checking the persistent warning beside normal game windows.
      const pause=page.locator('.pause-dialog[open]');await pause.waitFor();
      await pause.getByRole('button',{name:'回到山谷',exact:true}).tap();
      await pause.waitFor({state:'hidden'});
      assert.equal(await warning.isVisible(),true,'Resuming the valley must retain the unreadable-save warning');
      report.noticeChecks.push({phase,stage:'resume-after-store-read-failure',action:'回到山谷',pauseClosed:true,warningVisible:true});
      await capture(page,'game-390x844-notice');
      await openItems(page,true);
      assert.equal(await warning.isVisible(),true,'The real save warning must remain visible while the inventory is open');
      const notice=await page.evaluate(()=>{
        const shell=document.querySelector('.game-shell'),stack=document.querySelector('.hud-notices'),warning=document.querySelector('.save-warning'),panel=document.querySelector('.warehouse-dock');
        const rect=element=>{const r=element.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom};};
        const style=getComputedStyle(stack);
        return {display:getComputedStyle(shell).display,row:style.gridRowStart,position:style.position,inStack:warning.parentElement===stack,stack:rect(stack),warning:rect(warning),window:rect(panel)};
      });
      report.noticeChecks.push({phase,stage:'window-and-notice',viewport:page.viewportSize(),...notice});
      assert.equal(notice.display,'grid','The shared viewport must reserve normal layout space for notices');
      assert.equal(notice.row,'2','Persistent notices must occupy the second viewport grid row');
      assert.ok(notice.inStack&&!['absolute','fixed'].includes(notice.position),'The warning must participate in the normal notice stack');
      assert.ok(notice.window.bottom<=notice.stack.top+1,'The inventory must finish above the reserved notice row');
      await capture(page,'game-390x844-items-notice');
      await page.getByRole('button',{name:'关闭仓库',exact:true}).tap();
      await page.locator('.warehouse-dialog').waitFor({state:'hidden'});
    },()=>restoreGameUi(page));
  }finally{await session.close();}
}

async function cabin(viewport,touch=false){
  const session=await newPage(viewport,touch),page=session.page;
  const label=`cabin-${viewport.width}x${viewport.height}`;
  const checkScene=async state=>{
    if(viewport.width>760)return;
    const measured=await page.evaluate(()=>{
      const rect=element=>{const r=element.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,height:r.height};};
      const scene=document.querySelector('.viewport'),controls=document.querySelector('.stage-controls'),placement=document.querySelector('#placement-panel');
      return {scene:rect(scene),controls:rect(controls),placement:placement.checkVisibility()?rect(placement):null};
    });
    report.cabinSceneChecks.push({phase,state,viewport,...measured});
    assert.ok(measured.scene.height>=320,'Phone cabin scene must retain at least 320 CSS px of height');
    assert.ok(measured.controls.top>=measured.scene.bottom-1,'Phone cabin controls must follow the scene instead of covering it');
    if(state==='placement'){
      assert.ok(measured.placement,'The placement control panel must be visible');
      const a=measured.scene,b=measured.placement;
      assert.ok(Math.min(a.right,b.right)-Math.max(a.left,b.left)<=1||Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<=1,'Phone placement controls must not intersect the scene viewport');
    }
  };
  try{
    if(!await scenario(`${label}-load`,page,async()=>{
      await page.goto(`${origin}/sandbox/cabin-interior/`);
      await page.waitForFunction(()=>window.__VISUAL_READY__===true&&!!window.__CABIN_AUDIT__,null,{timeout:150000});
    }))return;
    await scenario(`${label}-move-cancel`,page,async()=>{
      await checkScene('initial');
      await capture(page,`${label}-initial`,{fitViewport:false});
      // Discover a real, already placed item. No fixture-only furniture command.
      const item=page.locator('[data-select]:enabled').first();
      if(touch)await item.tap();else await item.click();
      const before=await page.evaluate(()=>window.__CABIN_AUDIT__.getSnapshot());
      await page.locator('[data-action="move"]').click();
      await page.locator('#placement-panel').waitFor();
      await checkScene('placement');
      await capture(page,`${label}-placement`,{fitViewport:false});
      await page.locator('#place-cancel').click();
      assert.deepEqual(await page.evaluate(()=>window.__CABIN_AUDIT__.getSnapshot()),before,'Cancel must preserve the committed cabin state');
    },async()=>{
      const cancel=page.locator('#place-cancel');
      if(await cancel.isVisible()){
        await cancel.click({timeout:10000});
        await page.locator('#placement-panel').waitFor({state:'hidden',timeout:10000});
      }
    });
    await scenario(`${label}-empty-restore`,page,async()=>{
      await page.locator('[data-preset="empty"]').click();
      const before=await page.evaluate(()=>window.__CABIN_AUDIT__.getSnapshot());
      await page.locator('[data-restore]').first().click();
      const after=await page.evaluate(()=>window.__CABIN_AUDIT__.getSnapshot());
      assert.equal(after.items.filter(item=>item.location.kind!=='stored').length,before.items.filter(item=>item.location.kind!=='stored').length+1);
      await capture(page,`${label}-restored`,{fitViewport:false});
    });
  }finally{await session.close();}
}

async function forestWindows(){
  const session=await newPage(smallViews[0],true),page=session.page;
  try{
    await scenario('forest-window-cross-layer-layout',page,async()=>{
      await page.goto(`${origin}/sandbox/forest-expedition/`);
      const hud=page.locator('.expedition-bottom');
      const panel=page.locator('.expedition-window');
      for(const [button,frame] of [['行囊','bag'],['物产','sources'],['暂停','pause']]){
        await hud.getByRole('button',{name:button,exact:true}).tap();
        await panel.waitFor();
        const scrolls=frame==='sources';
        await capture(page,`forest-390x844-${frame}`,{fitViewport:!scrolls});
        if(scrolls){
          const landmark=panel.locator('.expedition-landmark-list button').last();
          await landmark.focus();
          assert.equal(await landmark.evaluate(element=>{
            const body=element.closest('.expedition-window-body');
            const area=body.getBoundingClientRect(),target=element.getBoundingClientRect();
            return body.scrollTop>0&&target.top>=area.top-1&&target.bottom<=area.bottom+1;
          }),true,'Focusing the last landmark must scroll it fully inside the window');
          await landmark.tap();
          await page.locator('.expedition-target').waitFor();
        }else{
          await panel.locator('.expedition-window-heading button').tap();
        }
        await panel.waitFor({state:'hidden'});
      }
    });
  }finally{await session.close();}
}

async function gallery(){
  const session=await newPage(desktop),page=session.page;
  try{
    if(!await scenario('gallery-load',page,async()=>{
      await page.goto(`${origin}/sandbox/timber-ui/`);
      await page.locator('#timber-lab[data-how-ui="timber"]').waitFor();
    }))return;
    await scenario('gallery-real-controls',page,async()=>{
      assert.equal(await page.locator('.game-shell').count(),0,'The gallery URL must resolve its own entry, not the game fallback');
      const sample=page.locator('#shape-sample');
      const grainSize=()=>sample.evaluate(element=>getComputedStyle(element).backgroundSize.split(',').at(-1).trim());
      assert.equal(await grainSize(),'768px 128px','A long board samples the horizontal texture at a fixed scale');
      await page.getByRole('button',{name:'短块',exact:true}).click();
      assert.equal(await grainSize(),'768px 128px','A short block crops the same texture');
      await page.getByRole('button',{name:'竖条',exact:true}).click();
      await page.locator('#shape-sample[data-timber-shape="post"]').waitFor();
      assert.equal(await grainSize(),'128px 768px','An upright uses the rotated crop at the same scale');
      await page.getByRole('button',{name:'长板',exact:true}).click();
      await page.locator('#shape-sample[data-timber-shape="plank"]').waitFor();
      await capture(page,'gallery-desktop',{fitViewport:false});
      assert.equal(await page.locator('#material-count').innerText(),'3');
      await page.getByRole('button',{name:'取出一根',exact:true}).click();
      assert.equal(await page.locator('#material-count').innerText(),'4');
      await page.getByRole('button',{name:'制作',exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('#craft-status')?.textContent.includes('完成了木凳'));
      assert.equal(await page.locator('#material-count').innerText(),'0');
      await page.locator('#shadow-light').click();
      assert.equal(await page.locator('#shadow-status').innerText(),'灯火已点亮');
      await capture(page,'gallery-after-interaction',{fitViewport:false});
      await page.getByRole('button',{name:'长文字',exact:true}).click();
      await page.setViewportSize(smallViews[0]);await capture(page,'gallery-390x844-long-text',{fitViewport:false});
      await page.setViewportSize(smallViews[1]);await capture(page,'gallery-320x720-long-text',{fitViewport:false});
      await page.setViewportSize(smallViews[0]);
      const normal=page.getByRole('button',{name:'按一下木块',exact:true});
      assert.match(await normal.evaluate(element=>getComputedStyle(element).backgroundImage),/url\(/);
      await page.getByRole('button',{name:'纯色回退',exact:true}).click();
      assert.equal(await normal.evaluate(element=>getComputedStyle(element).backgroundImage),'none');
      await capture(page,'gallery-390x844-fallback',{fitViewport:false});
    });
  }finally{await session.close();}
}

async function woodworking(){
  const entry=path.join(root,'sandbox/woodworking/dist/woodworking.html');
  report.woodworkingEntrySha256=createHash('sha256').update(await fs.readFile(entry)).digest('hex');
  const session=await newPage(desktop),page=session.page;
  try{
    await page.context().setOffline(true);
    page.on('request',request=>{
      if(/^https?:/.test(request.url()))report.failedRequests.push({phase,url:request.url(),message:'The standalone woodworking file requested a network resource while offline'});
    });
    if(!await scenario('woodworking-offline-load',page,async()=>{
      await page.goto(pathToFileURL(entry).href);
      await page.locator('#workshop [data-how-ui="timber"]').waitFor();
      await page.locator('#workshop [data-timber-paint="ready"]').first().waitFor();
    }))return;
    await scenario('woodworking-offline-shadow-controls',page,async()=>{
      await capture(page,'woodworking-offline-desktop',{fitViewport:false});
      await page.getByRole('button',{name:'放上工作台',exact:true}).click();
      await page.locator('#working').waitFor();
      await page.getByRole('button',{name:'选择建议面',exact:true}).click();
      const lineStep=page.getByRole('button',{name:'定线',exact:true});
      await lineStep.click();
      await page.locator('#offset-number').waitFor();
      const canvas=page.locator('#workshop canvas');
      const view=()=>canvas.evaluate(({dataset})=>({angle:dataset.viewQuaternion,scale:dataset.viewScale}));
      const before=await view();
      assert.ok(before.angle&&before.scale,'The workbench has drawn the starting view');
      await page.getByRole('button',{name:'向左转动',exact:true}).click();
      await frames(page,2);
      const after=await view();
      assert.notEqual(after.angle,before.angle,'The camera control rotates the workpiece view');
      assert.equal(after.scale,before.scale,'Rotating retains the workpiece scale');
      assert.equal(await lineStep.getAttribute('aria-pressed'),'true','Rotating retains the active operation');
      await capture(page,'woodworking-offline-started',{fitViewport:false});
    });
    for(const viewport of smallViews){
      const name=`woodworking-offline-${viewport.width}x${viewport.height}`;
      await scenario(name,page,async()=>{
        await page.setViewportSize(viewport);
        await capture(page,name,{fitViewport:false});
      });
    }
    const guideKey='__HOW_SHADOW_DIALOG_GUIDES__',component=page.locator('#workshop [data-how-ui="timber"]');
    const inspection={kind:'native-dialog inspection',trigger:'existing #discard-dialog.showModal(); no cutting or business discard',result:'running'};
    report.guideDialogChecks.push(inspection);
    const readInspection=()=>page.evaluate(key=>{
      const state=window[key];if(!state)return {};
      const {dialog,overlay}=state,active=dialog.getRootNode().activeElement;
      const r=dialog.getBoundingClientRect();
      return {openedAt:state.openedAt,events:state.events,modal:dialog.matches(':modal'),topLayer:!!overlay?.matches(':popover-open'),visible:!!overlay?.checkVisibility(),focusInDialog:dialog.contains(active),active:active?.getAttribute('data-a')||active?.tagName,dialogRect:{x:r.x,y:r.y,width:r.width,height:r.height}};
    },guideKey);
    const inspected=await scenario('woodworking-shadow-native-dialog-guides',page,async()=>{
      await page.setViewportSize(desktop);await frames(page,2);
      assert.equal(await page.locator('[data-ui-grid-overlay]').count(),0,'The native-dialog inspection must begin with guides disabled');
      await component.evaluate((root,key)=>{
        window[key]={root,previous:root.getAttribute('data-ui-grid-debug'),dialog:root.querySelector('#discard-dialog'),events:[]};
        root.setAttribute('data-ui-grid-debug','true');
      },guideKey);
      await page.waitForFunction(()=>{
        const overlays=document.querySelectorAll('[data-ui-grid-overlay]');
        return overlays.length===1&&overlays[0].matches(':popover-open')&&!!overlays[0].querySelector('svg')&&Number(overlays[0].dataset.uiGridBoxes)>0;
      },null,{polling:100,timeout:30000});
      await page.evaluate(key=>{
        const state=window[key];state.overlay=document.querySelector('[data-ui-grid-overlay]');
        state.listener=event=>state.events.push({oldState:event.oldState,newState:event.newState,at:performance.now()});
        state.overlay.addEventListener('beforetoggle',state.listener);
        state.openedAt=performance.now();state.dialog.showModal();
      },guideKey);
      // A still-open popover can remain behind a newly opened modal. Require the
      // existing overlay to close/reopen after showModal(), not merely exist.
      await page.waitForFunction(key=>window[key].events.some(event=>event.newState==='open'&&event.at>=window[key].openedAt),guideKey,{polling:100,timeout:30000});
      Object.assign(inspection,await readInspection());
      assert.ok(inspection.modal&&inspection.topLayer&&inspection.visible,'The Shadow DOM modal and raised guide overlay must both be visible in the top layer');
      assert.ok(inspection.focusInDialog,'Raising guides above the Shadow DOM modal must preserve its keyboard focus');
      const name='woodworking-shadow-native-dialog-guides';
      await takeScreenshot(page,{path:path.join(out,`${name}.png`),timeout:60000});
      report.frames.push({name,file:`${name}.png`,screenshotStatus:'passed',viewport:page.viewportSize(),inspection:'native-dialog inspection',guideDialog:{...inspection,result:'passed'}});
    },async()=>{
      Object.assign(inspection,await readInspection());
      await page.evaluate(key=>{const state=window[key];state?.overlay?.removeEventListener('beforetoggle',state.listener);},guideKey);
      if(await page.locator('#discard-dialog').isVisible()){
        await page.locator('#discard-dialog').getByRole('button',{name:'继续加工',exact:true}).click();
        await page.locator('#discard-dialog').waitFor({state:'hidden'});
      }
      await page.evaluate(key=>{
        const state=window[key];if(!state)return;
        if(state.previous===null)state.root.removeAttribute('data-ui-grid-debug');else state.root.setAttribute('data-ui-grid-debug',state.previous);
        delete window[key];
      },guideKey);
      await page.waitForFunction(()=>!document.querySelector('[data-ui-grid-overlay]'),null,{polling:100,timeout:30000});
    });
    inspection.result=inspected?'passed':'failed';
  }finally{await session.close();}
}

try{
  if(!['desktop','mobile','modules','dialogue','all'].includes(scope))throw new Error(`Unknown TIMBER_REVIEW_SCOPE: ${scope}`);
  report.buildEntrySha256=createHash('sha256').update(await fs.readFile(path.join(root,'dist/index.html'))).digest('hex');
  const logger=createLogger();
  const baseInfo=logger.info.bind(logger),baseWarn=logger.warn.bind(logger),baseError=logger.error.bind(logger);
  logger.info=(message,options)=>{serverLog+=`${message}\n`;baseInfo(message,options);};
  logger.warn=(message,options)=>{serverLog+=`${message}\n`;baseWarn(message,options);};
  logger.error=(message,options)=>{serverLog+=`${message}\n`;baseError(message,options);};
  const fixtureHtml='<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><link rel="icon" href="/assets/ui-r1/icons/cabin-64.png"><title>森林之家 · 木质界面检视</title></head><body><div id="root"></div><script type="module" src="/tools/verification/timber-ui-fixture.ts"></script></body></html>';
  server=await createServer({root,customLogger:logger,server:{host:'127.0.0.1',port:5193,strictPort:true,hmr:false,watch:null},plugins:[{
    name:'timber-review-entry',configureServer(vite){vite.middlewares.use(async(req,res,next)=>{
      if(req.url?.split('?')[0]!==fixturePath)return next();
      try{const html=await vite.transformIndexHtml(fixturePath,fixtureHtml,req.originalUrl);res.statusCode=200;res.setHeader('Content-Type','text/html');res.end(html);}
      catch(error){next(error);}
    });},
  }]});
  await server.listen();phase='launch Chromium';
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
  report.browser=await browser.version();
  if(scope==='all'||scope==='desktop')await desktopGame();
  if(scope==='all'||scope==='mobile')await mobileGame();
  if(scope==='all'||scope==='dialogue')await dialogueGame();
  if(scope==='all'||scope==='modules'){
    await gallery();
    for(const viewport of [desktop,...smallViews])await cabin(viewport,viewport!==desktop);
    await forestWindows();
    await woodworking();
  }
  assert.deepEqual(report.errors,[],'Unexpected browser console/page errors');
  assert.deepEqual(report.failedRequests,[],'Assets or modules failed to load');
  assert.deepEqual(report.layoutIssues,[],'UI target/bounds failures; see each frame and rectangle in report.json');
  assert.deepEqual(report.failures,[],'One or more interaction scenarios failed');
  report.result='passed';console.log(`Timber UI review passed (${scope}): ${report.frames.length} frames / ${report.flows.length} flows`);
}catch(error){
  report.result='failed';report.failure={phase,message:String(error),stack:error.stack};
  console.error(error);process.exitCode=1;
  if(activePage&&!activePage.isClosed()){
    const fullPage=await activePage.locator('main.game-shell').count()===0;
    await takeScreenshot(activePage,{path:path.join(out,'failure.png'),timeout:15000,fullPage}).catch(()=>{});
  }
}finally{
  await browser?.close().catch(()=>{});await server?.close();
  report.finishedAt=new Date().toISOString();
  await fs.writeFile(path.join(out,'server.log'),serverLog);await saveReport();
}
