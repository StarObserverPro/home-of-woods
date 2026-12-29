/** Real camp navigation: pointer input, sampled fixed-step travel, and held CDP captures. */
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import * as THREE from 'three';
import {chromium} from 'playwright';
import {isGraphicsFailure} from './tent-portal-browser.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const canvasSelector='canvas[aria-label="森林之家可玩山谷"]';
const digest=value=>createHash('sha256').update(value).digest('hex');
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const waitState=(page,predicate,arg=null,timeout=90000)=>page.waitForFunction(predicate,arg,{timeout,polling:100});
export const readState=page=>page.evaluate(()=>JSON.parse(document.querySelector('#runtime-stats').textContent).current);
const expectQuietWalk=async(page,phase)=>{
  const notices=await page.locator('.hud-notices .message').allTextContents();
  assert.deepEqual(notices,[],phase+' should rely on the ground markers');
};

function assertScene(state,label){
  assert.equal(state.seed,104729,label+': fixed seed');
  assert.equal(state.sceneSpace.active,'outdoor',label+': actual camp');
  assert.equal(state.shaderErrors,0,label+': shader errors');
  assert.equal(state.contextLost,false,label+': live context');
  assert.ok(state.drawCalls>0&&state.triangles>0,label+': rendered geometry');
}

/** Read the current camera and shared terrain; this never moves a camera or actor. */
export async function projectGround(page,point){
  const sample=await page.evaluate(async point=>{
    const state=JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    const canvas=document.querySelector('canvas[aria-label="森林之家可玩山谷"]'),rect=canvas.getBoundingClientRect();
    const {heightAt}=await import('/src/world/surface.ts');
    return {camera:state.sceneSpace.outdoorCamera,world:{x:point.x,y:point.y??heightAt(point.x,point.z),z:point.z},
      rect:{left:rect.left,top:rect.top,width:rect.width,height:rect.height}};
  },point);
  const c=sample.camera,camera=new THREE.PerspectiveCamera(c.fov,c.aspect,.1,10000);
  camera.position.fromArray(c.position);camera.lookAt(new THREE.Vector3().fromArray(c.target));camera.updateMatrixWorld();
  const ndc=new THREE.Vector3(sample.world.x,sample.world.y,sample.world.z).project(camera);
  const x=sample.rect.left+(ndc.x+1)*sample.rect.width/2,y=sample.rect.top+(1-ndc.y)*sample.rect.height/2;
  const visible=Math.abs(ndc.x)<1&&Math.abs(ndc.y)<1&&ndc.z>-1&&ndc.z<1;
  const canvasHit=visible&&await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.tagName==='CANVAS',{x,y});
  return {x,y,visible,canvasHit,world:sample.world,camera:c,ndc:ndc.toArray()};
}

/** Hold the existing loop. Only a requested resize needs an extra zero-dt render. */
export async function captureFrame(page,out,name,{viewport}={}){
  const folder=path.resolve(out);
  assert.ok(folder!==path.resolve(root)&&!folder.startsWith(path.resolve(root)+path.sep),'Screenshots stay outside the repository');
  await fs.mkdir(folder,{recursive:true});
  const hold=await page.evaluate(()=>window.__HOW_CAPTURE_HOLD__.begin());
  let result;
  try{
    const resized=!!viewport&&(page.viewportSize()?.width!==viewport.width||page.viewportSize()?.height!==viewport.height);
    if(resized){
      await page.setViewportSize(viewport);
      await waitState(page,({selector,width,height})=>{
        const canvas=document.querySelector(selector);
        return canvas?.width===Math.round(width*devicePixelRatio)&&canvas?.height===Math.round(height*devicePixelRatio);
      },{selector:canvasSelector,...viewport});
      await page.evaluate(()=>window.__HOW_RENDER_REVIEW__.set({}));
    }
    const state=await readState(page);assertScene(state,name);
    assert.equal((await page.evaluate(()=>window.__HOW_CAPTURE_HOLD__.read())).loop.mode,'stopped');
    const cdp=await page.context().newCDPSession(page);let bytes;
    try{const shot=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true});bytes=Buffer.from(shot.data,'base64');}
    finally{await cdp.detach();}
    assert.ok(bytes.length>10000,name+': nonempty screenshot');
    const filename=path.join(folder,name+'.png');await fs.writeFile(filename,bytes);
    result={state,frame:{name,filename,viewport:page.viewportSize(),dpr:1,zeroDtRenderForResize:resized,
      seed:state.seed,gameTime:state.gameTime,player:state.player,camera:state.sceneSpace.outdoorCamera,
      navigation:state.navigationFeedback,graphicsBackend:state.graphicsBackend,
      shaderErrors:state.shaderErrors,drawCalls:state.drawCalls,triangles:state.triangles,
      pngBytes:bytes.length,pngSha256:digest(bytes)}};
  }finally{
    const release=await page.evaluate(token=>window.__HOW_CAPTURE_HOLD__.end(token),hold.token);
    assert.equal(release.released,true,name+': release');
    assert.equal(release.held.world,hold.before.world,name+': capture freezes world');
    assert.equal(release.held.accumulator,hold.before.accumulator,name+': capture preserves fixed-step remainder');
    assert.deepEqual(release.held.input,hold.before.input,name+': capture preserves inputs');
    assert.equal(release.held.loop.frames,hold.before.loop.frames,name+': no second loop');
    if(result)result.hold={name,worldSha256:digest(hold.before.world),frames:release.held.loop.frames};
  }
  return result;
}

/** Keep sampled journeys cheap on software WebGL; the existing loop owns resizing too. */
async function resizeHeld(page,viewport,{cameraEvidence=false}={}){
  const originalViewport=page.viewportSize();
  const resized=originalViewport?.width!==viewport.width||originalViewport?.height!==viewport.height;
  if(!resized&&!cameraEvidence)return;
  const hold=await page.evaluate(()=>window.__HOW_CAPTURE_HOLD__.begin());
  let evidence;
  try{
    // This zero-dt owner's return is synchronous; React diagnostics can lag a
    // moving camera by one frame even after the capture hold has begun.
    const before=cameraEvidence?await page.evaluate(()=>window.__HOW_RENDER_REVIEW__.set({})):null;
    let after=before;
    if(resized){
      await page.setViewportSize(viewport);
      await waitState(page,({selector,width,height})=>{
        const canvas=document.querySelector(selector);
        return canvas?.width===Math.round(width*devicePixelRatio)&&canvas?.height===Math.round(height*devicePixelRatio);
      },{selector:canvasSelector,...viewport});
      after=await page.evaluate(()=>window.__HOW_RENDER_REVIEW__.set({}));
    }
    if(cameraEvidence){
      // The route may resume as soon as groundReady becomes true. Compare both
      // cameras inside this one hold, before another real movement frame can run.
      const delta={};
      for(const key of ['position','target']){
        delta[key]=Math.hypot(...before[key].map((v,i)=>v-after[key][i]));
        assert.ok(delta[key]<.002,'Same-aspect resize preserves '+key);
      }
      for(const key of ['yaw','elevation','zoom','fov','aspect'])delta[key]=Math.abs(before[key]-after[key]);
      assert.ok(delta.fov<1e-4&&delta.aspect<1e-6,'Same-aspect resize preserves projection');
      assert.ok(delta.yaw<1e-8&&delta.elevation<1e-8&&delta.zoom<1e-8,'Same-aspect resize preserves orientation and zoom');
      evidence={originalViewport,viewport,resized,before,after,delta};
    }
  }finally{
    const release=await page.evaluate(token=>window.__HOW_CAPTURE_HOLD__.end(token),hold.token);
    assert.equal(release.released,true);assert.equal(release.held.world,hold.before.world,'Resize preserves world');
    assert.equal(release.held.accumulator,hold.before.accumulator,'Resize preserves fixed-step remainder');
    assert.deepEqual(release.held.input,hold.before.input,'Resize preserves inputs');
    assert.equal(release.held.loop.frames,hold.before.loop.frames,'Resize does not run a second loop');
    if(evidence)evidence.hold={worldSha256:digest(hold.before.world),frames:release.held.loop.frames,
      accumulator:release.held.accumulator};
  }
  return evidence;
}

async function travelSample(page,seconds=null){
  return page.evaluate(seconds=>{
    const read=()=>({
      state:JSON.parse(document.querySelector('#runtime-stats').textContent).current,
      gate:window.__HOW_CAPTURE_HOLD__?.read()??null,
      entryVisible:!!document.querySelector('#game-entry'),
      notices:{message:document.querySelector('.hud-notices .message')?.textContent?.trim()??'',
        saveWarning:document.querySelector('.save-warning')?.textContent?.trim()??'',
        pause:document.querySelector('.pause-dialog[open]')?.textContent?.trim().slice(0,600)??''},
    });
    const before=read(),owners=before.gate?.owners;
    if(seconds===null)return before;
    if(!window.__HOW_ADVANCE_SIMULATION__||before.entryVisible||!owners||owners.manualPause||owners.inspectionOpen||owners.contextLost||owners.hidden||owners.destroyed)
      return {...before,error:'The existing simulation owner is unavailable or paused before this sample.'};
    try{window.__HOW_ADVANCE_SIMULATION__(seconds);return read();}
    catch(error){return {...read(),error:String(error)};}
  },seconds);
}

function assertTravelAvailable(sample,step){
  const owners=sample.gate?.owners;
  if(!sample.error&&!sample.entryVisible&&owners&&!owners.manualPause&&!owners.inspectionOpen&&!owners.contextLost&&!owners.hidden&&!owners.destroyed)return;
  const diagnostic={step,error:sample.error,entryVisible:sample.entryVisible,gate:sample.gate,notices:sample.notices,
    player:sample.state?.player,routeNodes:sample.state?.worldState?.route?.length};
  const error=new Error('Navigation travel interrupted: '+JSON.stringify(diagnostic));
  error.navigationDiagnostics=diagnostic;throw error;
}

/** Let the real follow camera catch up after a viewport change before projecting a click. */
export async function settleCamera(page,{maxSamples=6,tolerance=.002}={}){
  let sample=await travelSample(page);assertTravelAvailable(sample,'camera-before');
  assert.equal(sample.state.worldState.route.length,0,'Camera settling requires an idle route');
  assert.equal(sample.state.player.moving,false,'Camera settling requires a stationary player');
  const player=sample.state.worldState.player,route=sample.state.worldState.route;
  let previous=sample.state.sceneSpace.outdoorCamera,stable=0;
  const samples=[{advancedSeconds:0,camera:previous,gameTime:sample.state.gameTime}];
  const delta=(a,b)=>Math.hypot(...a.map((value,index)=>value-b[index]));
  for(let step=1;step<=maxSamples;step++){
    sample=await travelSample(page,1);assertTravelAvailable(sample,'camera-'+step);
    assert.deepEqual(sample.state.worldState.player,player,'Camera settling does not move the player');
    assert.deepEqual(sample.state.worldState.route,route,'Camera settling does not create a route');
    const camera=sample.state.sceneSpace.outdoorCamera;
    const changes={position:delta(camera.position,previous.position),target:delta(camera.target,previous.target),
      fov:Math.abs(camera.fov-previous.fov),aspect:Math.abs(camera.aspect-previous.aspect)};
    stable=changes.position<tolerance&&changes.target<tolerance&&changes.fov<1e-4&&changes.aspect<1e-6?stable+1:0;
    samples.push({advancedSeconds:step,camera,changes,stableSamples:stable,gameTime:sample.state.gameTime});
    if(stable>=2)return {viewport:page.viewportSize(),tolerance,samples,source:'Existing fixed-step inspection owner, one second per sample; camera and player are never injected'};
    previous=camera;
  }
  const error=new Error('Camera failed to settle before pointer projection: '+JSON.stringify(samples));
  error.cameraSamples=samples;throw error;
}

/** Sample the existing fixed-step owner; do not interpret these endpoints as a 60 Hz recording. */
export async function advanceToDestination(page,{target,stepSeconds=5,maxSteps=30}={}){
  assert.ok(stepSeconds>0&&stepSeconds<=5,'Existing inspection accepts at most five seconds');
  let sample=await travelSample(page);assertTravelAvailable(sample,0);
  let state=sample.state;
  const destination=target??state.worldState.route.at(-1);
  assert.ok(destination,'A real pointer command must supply the destination first');
  const trace=[{sample:0,advancedSeconds:0,gameTime:state.gameTime,player:state.player,route:state.worldState.route}];
  for(let step=0;step<maxSteps&&state.worldState.route.length;step++){
    sample=await travelSample(page,stepSeconds);assertTravelAvailable(sample,step+1);
    state=sample.state;assertScene(state,'sampled travel');
    trace.push({sample:step+1,advancedSeconds:(step+1)*stepSeconds,gameTime:state.gameTime,player:state.player,route:state.worldState.route,
      owners:sample.gate.owners,notices:sample.notices});
  }
  assert.equal(state.worldState.route.length,0,'Route finishes within the bounded sampled journey');
  assert.ok(distance(state.player,destination)<.04,'Actual actor reaches the exact clicked destination');
  return {destination,stepSeconds,viewport:page.viewportSize(),source:'Existing __HOW_ADVANCE_SIMULATION__ fixed-step owner; discrete endpoints, not a 60 Hz recording',
    trace,sampledPolylineLength:trace.slice(1).reduce((sum,sample,index)=>sum+distance(trace[index].player,sample.player),0),state};
}

async function doctor(browser){
  const context=await browser.newContext({viewport:{width:96,height:96},deviceScaleFactor:1});
  try{
    const page=await context.newPage();await page.setContent('<canvas width="64" height="64"></canvas>');
    const probe=await page.evaluate(()=>{
      const gl=document.querySelector('canvas').getContext('webgl2');if(!gl)return {available:false};
      gl.clearColor(.25,.5,.75,1);gl.clear(gl.COLOR_BUFFER_BIT);
      const pixel=new Uint8Array(4);gl.readPixels(32,32,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      const ext=gl.getExtension('WEBGL_debug_renderer_info');
      return {available:true,pixel:[...pixel],error:gl.getError(),contextLost:gl.isContextLost(),
        renderer:gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL??gl.RENDERER),version:gl.getParameter(gl.VERSION)};
    });
    assert.equal(probe.available,true);assert.equal(probe.error,0);assert.equal(probe.contextLost,false);
    assert.ok(probe.pixel.slice(0,3).every((v,i)=>Math.abs(v-[64,128,191][i])<=2),'Non-black WebGL2 probe');
    const cdp=await context.newCDPSession(page);
    try{assert.ok((await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true})).data.length>100);}
    finally{await cdp.detach();}
    return probe;
  }finally{await context.close();}
}

async function enterGame(page,report){
  for(let attempt=0;attempt<2;attempt++){
    await waitState(page,()=>{
      const retry=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='重新进入'&&b.getBoundingClientRect().width>0);
      const s=JSON.parse(document.querySelector('#runtime-stats')?.textContent??'{}').current;
      return !!retry||!!s&&!!window.__HOW_CAPTURE_HOLD__&&!!window.__HOW_ADVANCE_SIMULATION__&&!!window.__HOW_RENDER_REVIEW__&&
        !document.querySelector('#game-entry')&&!document.querySelector('main')?.inert&&s.frameWork.pending===0&&s.drawCalls>0;
    },null,180000);
    const retry=page.getByRole('button',{name:'重新进入',exact:true});
    if(!await retry.isVisible())return;
    report.entryAttempts.push({attempt:attempt+1,reason:await page.locator('.loading').innerText()});
    assert.equal(attempt,0,'Only one explicit re-entry retry is allowed');
    await retry.click();
  }
  throw Error('Game entry did not reach readiness');
}

/** Run in one process so Vite and Chromium share the execution network namespace. */
export async function runNavigationReview(){
  const origin=process.env.HOW_REVIEW_ORIGIN??'http://127.0.0.1:5201';
  const out=path.resolve(process.env.NAVIGATION_EVIDENCE_DIR??'/tmp/how-navigation-evidence');
  assert.ok(out!==path.resolve(root)&&!out.startsWith(path.resolve(root)+path.sep),'Evidence stays outside the repository');
  await fs.mkdir(out,{recursive:true});
  const report={status:'running',origin,startedAt:new Date().toISOString(),
    revision:process.env.SOURCE_REVISION??execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
    workingTreeChanges:execFileSync('git',['diff','--name-only','HEAD'],{cwd:root,encoding:'utf8'}).trim().split('\n').filter(Boolean),
    inputs:{seed:104729,hour:14,dpr:1,startupViewport:{width:320,height:240},desktop:{width:960,height:640},phone:{width:390,height:844}},
    limits:['Real mouse/touch events select routes; no actor, route, camera or save state is injected.',
      'Travel is sampled in bounded five-second calls to the existing fixed-step inspection owner, not a second simulation or RAF.',
      'Trajectory records are discrete endpoints, not 60 Hz motion evidence; high-frequency turns are covered by domain movement tests.',
      'Capture holds freeze the world. Resizing uses one existing zero-dt renderer call; ordinary captures use the already drawn frame.',
      'SwiftShader and a phone viewport do not establish physical mobile GPU performance. PNGs require visual inspection.'],
    entryAttempts:[],flows:[],frames:[],holds:[],cameraSettles:[],cameraViews:[],cameraReturns:[],pointerEvents:[],errors:[],warnings:[],failedRequests:[]};
  let server,browser,context,page,phase='startup',serverLog='',closing=false;
  const checkpoint=async()=>{
    if(page&&!page.isClosed()){
      try{
        const observed=await page.evaluate(()=>({
          pointers:window.__HOW_NAVIGATION_POINTERS__??[],
          message:document.querySelector('.hud-notices .message')?.textContent?.trim()??'',
          saveWarning:document.querySelector('.save-warning')?.textContent?.trim()??'',
          gate:window.__HOW_CAPTURE_HOLD__?.read()??null,
        }));
        report.pointerEvents=observed.pointers;report.lastObserved={phase,...observed,pointers:undefined};
      }catch(error){report.checkpointReadFailure=String(error);}
    }
    report.phase=phase;await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({status:report.status,phase,frames:report.frames.length}));
  };
  const capture=async(name,options)=>{const result=await captureFrame(page,out,name,options);report.frames.push(result.frame);report.holds.push(result.hold);await checkpoint();return result.state;};
  const settle=async name=>{phase=name;await checkpoint();report.cameraSettles.push({name,...await settleCamera(page)});await checkpoint();};
  const frameViewport=async(name,viewport)=>{
    // Normal navigation depends on aspect/mobile, not absolute CSS size.
    // Settle at the same aspect with fewer software-rendered pixels, then draw
    // the real full-size scene once through its existing held renderer.
    const compact=viewport.width<viewport.height?{width:195,height:422}:{width:384,height:256};
    await resizeHeld(page,compact);await settle(name);
    const before=(await readState(page)).sceneSpace.outdoorCamera;
    await resizeHeld(page,viewport);
    const after=(await readState(page)).sceneSpace.outdoorCamera;
    for(const key of ['position','target'])assert.ok(Math.hypot(...before[key].map((v,i)=>v-after[key][i]))<.002,'Same-aspect resize preserves '+key);
    assert.ok(Math.abs(before.fov-after.fov)<1e-4&&Math.abs(before.aspect-after.aspect)<1e-6,'Same-aspect resize preserves projection');
    report.cameraSettles.at(-1).fullViewport={viewport,camera:after};
  };
  const overview=async name=>{
    // These fixed navigation targets span the whole camp. Request that view
    // through the real controls; the default close, level shot need not include
    // an altar road behind the camera or water across the valley.
    phase=name;await checkpoint();
    await resizeHeld(page,report.inputs.desktop);
    const button=name=>page.getByRole('button',{name,exact:true});
    if(!await page.locator('.camera-tools').isVisible())await button('镜头').click();
    // This is view preparation, not the mouse/touch route input under test.
    // Dispatch the existing visible button handlers in one task so software
    // WebGL need not paint 26 intermediate panoramas between those requests.
    const intents=await page.evaluate(()=>{
      const activate=label=>{
        const control=document.querySelector(`.camera-tools button[aria-label="${label}"]`);
        if(!control||control.disabled||!control.getClientRects().length||getComputedStyle(control).visibility==='hidden')
          throw Error('Unavailable camera preparation control: '+label);
        control.click();
      };
      for(let i=0;i<22;i++)activate('缩小');
      for(let i=0;i<4;i++)activate('抬高镜头');
      return {zoomOut:22,raise:4,dispatch:'Visible UI button handlers in one preparation task'};
    });
    await button('镜头').click();
    await resizeHeld(page,{width:384,height:256});
    await waitState(page,()=>{
      const s=JSON.parse(document.querySelector('#runtime-stats').textContent).current;
      const p=s.sceneSpace.outdoorCamera.overlook;
      return p.mode==='overlook'&&!p.groundReady&&!s.cameraControl?.handoff?.active&&!s.cameraControl?.clearance?.recovering&&
        Math.abs(p.current.elevation-p.desired.elevation)<.001&&Math.abs(p.current.distance-p.desired.distance)<.02&&
        Math.abs(p.current.zoom-p.desired.zoom)<.001;
    },null,300000);
    const state=await readState(page);
    assert.equal(state.worldState.route.length,0,'Overview setup does not create a route');
    assert.equal(state.player.moving,false,'Overview setup keeps the player still');
    report.cameraViews.push({name,source:'Actual zoom-out and pitch UI controls',intents,camera:state.sceneSpace.outdoorCamera});
  };
  const waitForRouteCamera=async(name,player)=>{
    const viewport=page.viewportSize();
    const compact=viewport.width<viewport.height?{width:195,height:422}:{width:384,height:256};
    assert.ok(Math.abs(viewport.width/viewport.height-compact.width/compact.height)<1e-6,'Camera return keeps the input viewport aspect');
    const before=(await readState(page)).sceneSpace.outdoorCamera;
    const observation={name,before,playerBefore:player,viewport,compact,timeoutMs:300000,
      source:'Original-size pointer input; real presentation frames at the same-aspect compact viewport, then held zero-dt restoration before original-size capture. Travel stays still while groundReady is false.',
      limitation:'Compact rendering can select different optics/LOD detail; this verifies camera and route behavior, not original-size transition performance or physical GPU performance.'};
    report.cameraReturns.push(observation);
    observation.compactResize=await resizeHeld(page,compact,{cameraEvidence:true});
    await checkpoint();
    const started=Date.now();
    await waitState(page,player=>{
      const s=JSON.parse(document.querySelector('#runtime-stats').textContent).current;
      const ready=s.sceneSpace.outdoorCamera.overlook.groundReady;
      if(!ready&&Math.hypot(s.player.x-player.x,s.player.z-player.z)>.02)
        throw Error('Route travel started before the overview camera returned');
      return ready;
    },player,300000);
    observation.waitedMs=Date.now()-started;
    observation.restore=await resizeHeld(page,viewport,{cameraEvidence:true});
    const after=observation.restore.after;
    assert.equal(after.overlook.mode,'follow','A pointer route returns to the walking camera');
    assert.ok(Math.abs(after.overlook.current.distance-14)<.02,'Route return restores the default close radius');
    assert.ok(Math.abs(after.overlook.current.elevation)<.001,'Route return restores the level view');
    assert.deepEqual(page.viewportSize(),viewport,'Route capture restores the original input viewport');
    observation.after=after;observation.status='passed';
  };
  try{
    await checkpoint();
    if(!process.env.HOW_REVIEW_ORIGIN){
      const url=new URL(origin);
      server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host',url.hostname,'--port',url.port,'--strictPort'],{cwd:root,stdio:['ignore','pipe','pipe']});
      for(const stream of [server.stdout,server.stderr])stream.on('data',data=>{serverLog=(serverLog+data).slice(-60000);});
    }
    const deadline=Date.now()+45000;let ready=false;
    while(Date.now()<deadline){
      if(server&&server.exitCode!==null)throw Error('Vite exited: '+serverLog);
      try{if((await fetch(origin,{signal:AbortSignal.timeout(1500)})).ok){ready=true;break;}}catch{/* bounded server readiness probe */}
      await delay(200);
    }
    assert.ok(ready,'Vite responds before browser launch');
    phase='browser doctor';await checkpoint();
    browser=await chromium.launch({headless:true,...(process.env.HOW_BROWSER_EXECUTABLE?{executablePath:process.env.HOW_BROWSER_EXECUTABLE}:{}),
      args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    report.browser=browser.version();report.probe=await doctor(browser);
    phase='startup';await checkpoint();
    context=await browser.newContext({viewport:report.inputs.startupViewport,deviceScaleFactor:1,hasTouch:true,reducedMotion:'no-preference'});
    await context.addInitScript(()=>{
      const events=window.__HOW_NAVIGATION_POINTERS__=[];
      for(const type of ['pointerdown','pointerup','pointercancel'])document.addEventListener(type,event=>{
        let camera=null;try{camera=JSON.parse(document.querySelector('#runtime-stats')?.textContent??'{}').current?.sceneSpace?.outdoorCamera??null;}catch{/* diagnostics are optional during entry */}
        events.push({type:event.type,pointerType:event.pointerType,pointerId:event.pointerId,clientX:event.clientX,clientY:event.clientY,
          button:event.button,buttons:event.buttons,at:performance.now(),
          target:{tag:event.target?.tagName,id:event.target?.id,label:event.target?.getAttribute?.('aria-label')},camera});
        if(events.length>120)events.shift();
      },{capture:true,passive:true});
    });
    page=await context.newPage();page.setDefaultTimeout(90000);page.setDefaultNavigationTimeout(90000);
    page.on('pageerror',error=>report.errors.push({phase,source:'pageerror',message:String(error)}));
    page.on('crash',()=>report.errors.push({phase,source:'crash',message:'Browser tab crashed'}));
    page.on('console',entry=>{
      const message=entry.text();
      if(entry.type()==='error'||isGraphicsFailure(message))report.errors.push({phase,source:'console',message});
      else if(entry.type()==='warning')report.warnings.push({phase,message});
    });
    page.on('requestfailed',request=>{if(!closing&&!request.failure()?.errorText.includes('ERR_ABORTED'))report.failedRequests.push({phase,url:request.url(),failure:request.failure()});});
    page.on('response',response=>{if(response.url().startsWith(origin)&&response.status()>=400)report.failedRequests.push({phase,url:response.url(),status:response.status()});});
    // Use the rendered scene and input readiness below as the entry gate.
    await page.goto(origin+'/?inspect=1&hour=14',{waitUntil:'commit'});await enterGame(page,report);
    let state=await readState(page);assertScene(state,'fresh entry');assert.equal(state.appearance.hour,14);
    assert.equal((await page.evaluate(()=>window.__HOW_CAPTURE_HOLD__.read())).owners.manualPause,false);
    await page.locator('details.diagnostics').evaluate(element=>{element.style.display='none';});
    phase='desktop resize';await checkpoint();
    await overview('desktop navigation overview');
    await frameViewport('desktop camera settle',report.inputs.desktop);await capture('desktop-overview');

    phase='desktop hover';await checkpoint();
    await waitState(page,()=>{
      const s=JSON.parse(document.querySelector('#runtime-stats').textContent).current;
      return !document.querySelector('#game-entry')&&!s.player.moving&&s.worldState.route.length===0;
    });
    const before=await readState(page),altar={x:-14,z:55},screen=await projectGround(page,altar);
    assert.ok(screen.visible&&screen.canvasHit,'Altar road is visible and unobscured');
    const prior=before.navigationFeedback;
    const matched=prior.markers.preview==='reachable'&&prior.previewTarget&&distance(prior.previewTarget,altar)<.08;
    await page.mouse.move(screen.x,screen.y);
    await waitState(page,({target,minimumRebuilds})=>{
      const feedback=JSON.parse(document.querySelector('#runtime-stats').textContent).current.navigationFeedback;
      return feedback.markers.preview==='reachable'&&feedback.rebuilds.preview>=minimumRebuilds&&feedback.previewTarget&&
        Math.hypot(feedback.previewTarget.x-target.x,feedback.previewTarget.z-target.z)<.08;
    },{target:altar,minimumRebuilds:prior.rebuilds.preview+(matched?0:1)});
    state=await readState(page);assert.deepEqual(state.worldState.player,before.worldState.player,'Hover does not move the player');
    assert.deepEqual(state.worldState.route,before.worldState.route,'Hover does not commit a route');
    assert.ok(distance(state.navigationFeedback.previewTarget,altar)<.08,'Preview matches the real ground ray');
    await expectQuietWalk(page,'Route preview');
    report.flows.push({name:'desktop-hover',screen,player:state.player,route:state.worldState.route});await capture('desktop-preview');

    phase='desktop click';await checkpoint();await page.mouse.click(screen.x,screen.y);
    await waitState(page,()=>JSON.parse(document.querySelector('#runtime-stats').textContent).current.worldState.route.length>0);
    state=await readState(page);const clicked=state.worldState.route.at(-1);assert.ok(distance(clicked,altar)<.08,'Clicked route keeps the requested ground point');
    await waitForRouteCamera('desktop pointer return',before.player);
    await expectQuietWalk(page,'Desktop walking');
    report.flows.push({name:'desktop-click',clicked,plannedRoute:state.worldState.route});await capture('desktop-route');
    phase='desktop sampled arrival';await checkpoint();await resizeHeld(page,report.inputs.startupViewport);
    report.flows.push({name:'desktop-travel',...await advanceToDestination(page,{target:clicked})});
    await expectQuietWalk(page,'Desktop arrival');
    await overview('water navigation overview');
    await frameViewport('water camera settle',report.inputs.desktop);await capture('desktop-arrived');

    phase='water refusal';await checkpoint();
    const water=await page.evaluate(async()=>{const {riverX}=await import('/src/world/surface.ts');const {WORLD}=await import('/src/content/world.ts');return {x:riverX(58),y:WORLD.waterY,z:58};});
    const waterScreen=await projectGround(page,water);assert.ok(waterScreen.visible&&waterScreen.canvasHit,'Actual water surface is visible');
    const shore=await readState(page);
    await page.mouse.move(waterScreen.x,waterScreen.y);
    await waitState(page,()=>JSON.parse(document.querySelector('#runtime-stats').textContent).current.navigationFeedback.markers.preview==='blocked');
    await expectQuietWalk(page,'Water preview');
    await page.mouse.click(waterScreen.x,waterScreen.y);
    await waitState(page,()=>JSON.parse(document.querySelector('#runtime-stats').textContent).current.navigationFeedback.markers.notice==='blocked');
    state=await readState(page);assert.deepEqual(state.worldState.route,[]);assert.deepEqual(state.worldState.player,shore.worldState.player);
    assert.ok(state.navigationFeedback.noticeTarget&&distance(state.navigationFeedback.noticeTarget,water)<.08,'Water refusal marks the actual clicked water surface');
    const reason=await page.locator('.hud-notices .message').innerText();assert.match(reason,/水|桥|岸/,'Water refusal explains the cause');
    report.flows.push({name:'water-refusal',point:water,screen:waterScreen,reason,feedback:state.navigationFeedback});await capture('desktop-water-blocked');

    phase='phone resize';await checkpoint();
    await frameViewport('phone camera settle',report.inputs.phone);await capture('phone-initial');
    const phoneGoal={x:-20,z:54},touch=await projectGround(page,phoneGoal);assert.ok(touch.visible&&touch.canvasHit,'Phone road point is visible and unobscured');
    phase='phone touch';report.phoneTouchProjection=touch;await checkpoint();const cdp=await context.newCDPSession(page);
    try{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:touch.x,y:touch.y,radiusX:1,radiusY:1,force:1}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}finally{await cdp.detach();}
    await waitState(page,()=>JSON.parse(document.querySelector('#runtime-stats').textContent).current.worldState.route.length>0);
    state=await readState(page);const touched=state.worldState.route.at(-1);assert.ok(distance(touched,phoneGoal)<.08,'Touch keeps the requested ground point');
    await waitForRouteCamera('phone pointer return',shore.player);
    await expectQuietWalk(page,'Touch walking after a blocked move');
    report.flows.push({name:'phone-touch',screen:touch,destination:touched,route:state.worldState.route});await capture('phone-route');
    phase='phone sampled arrival';await checkpoint();await resizeHeld(page,report.inputs.startupViewport);
    report.flows.push({name:'phone-travel',...await advanceToDestination(page,{target:touched})});
    await expectQuietWalk(page,'Phone arrival');
    await frameViewport('phone arrival camera settle',report.inputs.phone);await capture('phone-arrived');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal phone overflow');
    const acceptedEntryErrors=report.errors.filter(error=>report.entryAttempts.length===1&&error.phase==='startup'&&error.source!=='crash'&&/山谷的第一帧未能绘制/.test(error.message));
    report.acceptedEntryErrors=acceptedEntryErrors;
    assert.deepEqual(report.errors.filter(error=>!acceptedEntryErrors.includes(error)),[],'No unhandled browser/graphics errors or crashes');
    assert.deepEqual(report.failedRequests,[],'Assets and modules load');report.status=report.entryAttempts.length?'passed-with-entry-retry':'passed';
  }catch(error){
    report.status='failed';report.failure=String(error);report.stack=error.stack;
    if(error.navigationDiagnostics)report.travelFailure=error.navigationDiagnostics;
    if(error.cameraSamples)report.failedCameraSamples=error.cameraSamples;
    if(page){try{const failed=await travelSample(page);report.failureState=failed.state;report.failureUI=failed.notices;report.failureGate=failed.gate;}catch{/* crash diagnostics remain recorded */}}
  }finally{
    closing=true;report.finishedAt=new Date().toISOString();await checkpoint();
    await context?.close().catch(()=>{});await browser?.close().catch(()=>{});server?.kill('SIGTERM');
    if(server)await fs.writeFile(path.join(out,'vite.log'),serverLog);
    console.log(JSON.stringify({status:report.status,out,frames:report.frames.length,failure:report.failure}));
  }
  return report;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const report=await runNavigationReview();if(report.status==='failed')process.exitCode=1;
}
