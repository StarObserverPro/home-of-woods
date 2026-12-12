/** Camera/input regression on the actual game, using ordinary saved worlds and UI actions. */
import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
import {reviewForestCamera} from './forest-camera-review.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const origin=process.env.HOW_REVIEW_ORIGIN??`http://127.0.0.1:${process.env.CAMERA_PORT??5208}`;
const out=path.resolve(process.env.CAMERA_EVIDENCE_DIR??'/tmp/how-camera-controls');
const canvas='canvas[aria-label="森林之家可玩山谷"]';
const selectedFlows=(process.env.CAMERA_FLOWS??'desktop,mobile').split(',');
const selectedCases=(process.env.CAMERA_CASES??'framing,housing,gather').split(',');
const baseline=process.env.CAMERA_BASELINE==='1';
assert.ok(out!==path.resolve(root)&&!out.startsWith(path.resolve(root)+path.sep),'Keep images outside the repository');
async function listSources(relative='src'){
  const entries=await fs.readdir(path.join(root,relative),{withFileTypes:true});
  const paths=await Promise.all(entries.map(entry=>entry.isDirectory()?listSources(path.posix.join(relative,entry.name)):
    entry.isFile()?[path.posix.join(relative,entry.name)]:[]));
  return paths.flat().sort();
}
const readSourceManifest=async()=>Promise.all((await listSources()).map(async name=>({path:name,
  sha256:createHash('sha256').update(await fs.readFile(path.join(root,name))).digest('hex')})));
const sourceDigest=manifest=>createHash('sha256').update(manifest.map(file=>file.path+'\0'+file.sha256).join('\n')).digest('hex');
const sourceManifest=await readSourceManifest();
const report={status:'running',sourceRevision:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
  sourceTreeSha256:sourceDigest(sourceManifest),sourceFiles:sourceManifest.length,
  startedAt:new Date().toISOString(),origin,seed:104729,baseline,frames:[],flows:[],resizeChecks:[],errors:[],warnings:[],failedRequests:[],
  limits:['Fixtures are valid ordinary saved worlds built with domain modules; subsequent controls use the actual game UI.',
    'Natural keyboard/touch input uses the one existing RAF. Action/route acceleration uses the existing DEV fixed-step owner.',
    'Idle camera settling and an input-triggered panorama return use the same-aspect 384x256 desktop / 195x422 phone viewport; inputs begin and evidence frames are captured at 960x640 / 390x844. Held resizes use the existing zero-dt renderer and verify camera pose, projection, world, input and loop preservation. Compact transition frames can select different optics/LOD and do not establish full-resolution transition performance.',
    'Published diagnostic samples are recorded, not an added RAF. Discrete samples do not establish high-frame-rate smoothness.',
    'Chromium SwiftShader and a phone viewport verify behavior and rendering, not physical mobile GPU performance.']};
let server,serverLog='',browser,context,page,phase='startup',closing=false,heartbeatBusy=false;
const heartbeat=setInterval(async()=>{
  if(!page||closing||heartbeatBusy)return;heartbeatBusy=true;
  try{const s=await stats();const summary={phase,owner:camera(s).owner,player:s.player,selected:s.worldState?.selected,loop:s.loop,
    cameraControl:s.cameraControl,overlook:camera(s).overlook,drawCalls:s.drawCalls};
    await fs.writeFile(path.join(out,'live-state.json'),JSON.stringify(summary,null,2));
    console.log('CAMERA_LIVE',JSON.stringify({phase,owner:summary.owner,frames:s.loop.frames,mode:s.loop.mode,handoff:s.cameraControl?.handoff,overlook:camera(s).overlook.mode}));
  }catch{}finally{heartbeatBusy=false;}
},15000);heartbeat.unref();
const angular=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const stats=()=>page.evaluate(()=>JSON.parse(document.querySelector('#runtime-stats').textContent).current);
const camera=s=>s.sceneSpace.outdoorCamera;
const actualYaw=c=>Math.atan2(c.position[0]-c.target[0],c.position[2]-c.target[2]);
const actualRadius=c=>Math.hypot(...c.position.map((value,index)=>value-c.target[index]));
const actualPitch=c=>Math.atan2(c.position[1]-c.target[1],Math.hypot(c.position[0]-c.target[0],c.position[2]-c.target[2]));
const button=name=>page.getByRole('button',{name,exact:true});
const click=locator=>page.viewportSize().width<600?locator.tap():locator.click();
const wait=(fn,arg,timeout=90000)=>page.waitForFunction(fn,arg,{timeout,polling:100});
const hash=value=>createHash('sha256').update(value).digest('hex');
async function checkpoint(){report.phase=phase;await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));}
async function step(name){phase=name;console.log('CAMERA_PHASE',phase);await checkpoint();}
async function startServer(){
  if(!process.env.HOW_REVIEW_ORIGIN){const url=new URL(origin);server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host',url.hostname,'--port',url.port,'--strictPort'],{cwd:root,stdio:['ignore','pipe','pipe']});
    for(const stream of [server.stdout,server.stderr])stream.on('data',value=>{serverLog=(serverLog+value).slice(-40000);});}
  for(let i=0;i<120;i++){try{if((await fetch(origin,{signal:AbortSignal.timeout(1000)})).ok)return;}catch{}
    if(server&&server.exitCode!==null)throw Error(serverLog);await delay(250);}
  throw Error('Vite readiness timeout: '+serverLog);
}
function observe(){
  page.on('pageerror',error=>{report.errors.push({phase,message:String(error)});console.log('CAMERA_BROWSER_ERROR',String(error));});
  page.on('console',entry=>{const message=entry.text();
    if(entry.type()==='error'){report.errors.push({phase,message});console.log('CAMERA_BROWSER_ERROR',message);}
    else if(entry.type()==='warning')report.warnings.push({phase,message});});
  page.on('requestfailed',request=>{if(!closing&&!request.failure()?.errorText.includes('ERR_ABORTED'))report.failedRequests.push({phase,url:request.url(),failure:request.failure()});});
}
async function fresh(kind,viewport){
  console.log('CAMERA_SETUP','context',kind,viewport);
  if(context){closing=true;await context.close();closing=false;}
  context=await browser.newContext({viewport,deviceScaleFactor:1,hasTouch:viewport.width<600,isMobile:viewport.width<600});
  await context.addInitScript(()=>{
    const samples=window.__HOW_CAMERA_OBSERVATION__=[];
    let previous='';
    new MutationObserver(()=>{const text=document.querySelector('#runtime-stats')?.textContent;if(!text||text===previous)return;previous=text;
      let s;try{s=JSON.parse(text).current;}catch{return;}if(!s?.sceneSpace?.outdoorCamera)return;
      samples.push({wallMs:performance.now(),gameTime:s.gameTime,player:s.player,camera:s.sceneSpace.outdoorCamera,cameraControl:s.cameraControl,routeNodes:s.routeNodes,
        action:s.gathering?.action,shaderErrors:s.shaderErrors,loop:s.loop.mode});if(samples.length>1400)samples.shift();
    }).observe(document,{subtree:true,childList:true,characterData:true});
  });
  page=await context.newPage();page.setDefaultTimeout(60000);page.setDefaultNavigationTimeout(90000);observe();
  await page.route('**/__camera-fixture',route=>route.fulfill({body:'<!doctype html><title>Camera fixture</title>',contentType:'text/html'}));
  await page.goto(origin+'/__camera-fixture');
  console.log('CAMERA_SETUP','fixture-page');
  const fixture=await page.evaluate(async kind=>{
    const {createStarterState}=await import('/src/domain/state.ts');
    const {createSaveContext}=await import('/src/domain/save-context.ts');
    const {serializeWorldSave}=await import('/src/domain/world-save.ts');
    const {createBrowserWorldSaveStore}=await import('/src/app/world-save-store.ts');
    const {CAMERA}=await import('/src/content/world.ts');
    const {OVERLOOK}=await import('/src/content/camera.ts');
    const state=createStarterState();
    if(kind==='housing'){
      const {WORKBENCH}=await import('/src/content/workshop.ts');state.player={...WORKBENCH.stand,facing:Math.PI,moving:false};state.selected=WORKBENCH.id;
    }else if(kind==='gather'){
      const {createGatheringRegistry}=await import('/src/domain/gathering-registry.ts');
      const {RUNTIME_MODELS}=await import('/src/content/assets.ts');
      const {makeTrees,makeColliders}=await import('/src/world/layout.ts');
      const {interactionRoute}=await import('/src/domain/gathering.ts');
      const registry=createGatheringRegistry({assetIds:RUNTIME_MODELS.map(asset=>asset.assetId)}),colliders=makeColliders(makeTrees());
      const sources=[...registry.sources.values()].filter(source=>source.definitionId==='forage.mushroom-cluster'&&source.region!=='east-woodland')
        .sort((a,b)=>Math.hypot(a.x-state.player.x,a.z-state.player.z)-Math.hypot(b.x-state.player.x,b.z-state.player.z));
      const source=sources.find(source=>{const route=interactionRoute(state,source,registry,colliders);if(!route.reachable)return false;
        if(route.route.length)Object.assign(state.player,route.route.at(-1));return true;});
      if(!source)throw Error('No reachable camp mushroom fixture');state.selected=source.sourceId;
    }
    const raw=await serializeWorldSave(state,createSaveContext(),{sequence:1,savedAt:0});const store=createBrowserWorldSaveStore();
    await store.compareAndSwap(await store.read(),{primary:raw,backup:raw});
    return {kind,seed:state.seed,player:state.player,selected:state.selected,camera:CAMERA,overlook:OVERLOOK};
  },kind);
  console.log('CAMERA_SETUP','fixture-saved',fixture);
  await page.goto(origin+'/?inspect=1&hour=14',{waitUntil:'domcontentloaded'});
  console.log('CAMERA_SETUP','game-dom');
  await page.locator('.loading').waitFor({state:'hidden',timeout:90000});
  console.log('CAMERA_SETUP','game-loaded');
  await wait(()=>!!window.__HOW_CAPTURE_HOLD__&&!!window.__HOW_RENDER_REVIEW__&&!!JSON.parse(document.querySelector('#runtime-stats')?.textContent??'{}').current?.sceneSpace?.outdoorCamera);
  await page.locator('details.diagnostics').evaluate(element=>{element.style.display='none';});
  await button('回到山谷').waitFor({state:'visible',timeout:30000});await click(button('回到山谷'));
  console.log('CAMERA_SETUP','resumed');
  const resumed=await stats();
  console.log('CAMERA_STATE',JSON.stringify({owner:camera(resumed).owner,player:resumed.player,selected:resumed.worldState.selected,
    loop:resumed.loop,drawCalls:resumed.drawCalls,triangles:resumed.triangles,cameraControl:resumed.cameraControl}));
  await fs.writeFile(path.join(out,'initial-state.json'),JSON.stringify(resumed,null,2));
  await wait(()=>{const s=JSON.parse(document.querySelector('#runtime-stats').textContent).current;return s.drawCalls>0&&s.triangles>0;});
  const s=await stats();assert.equal(s.seed,report.seed);assert.equal(s.shaderErrors,0);assert.equal(s.sceneSpace.active,'outdoor');
  report.flows.push({name:phase,fixture,viewport,model:s.characters.model,checks:[]});
  return report.flows.at(-1);
}
async function heldCamera(){
  const result=await page.evaluate(()=>{
    const previous=JSON.parse(document.querySelector('#runtime-stats').textContent).current.sceneSpace.outsideFrames;
    return {previous,pose:window.__HOW_RENDER_REVIEW__.set({})};
  });
  if(result.pose)return result.pose;
  // Candidate verification scripts also run against older baseline worktrees.
  // Their inspect hook returns void; wait for the zero-dt render publication.
  await wait(previous=>JSON.parse(document.querySelector('#runtime-stats').textContent).current.sceneSpace.outsideFrames>previous,result.previous,10000);
  return camera(await stats());
}
async function resizeHeld(viewport){
  const from=page.viewportSize();
  if(from.width===viewport.width&&from.height===viewport.height)return;
  assert.ok(Math.abs(from.width/from.height-viewport.width/viewport.height)<1e-9,'Settling keeps the same camera aspect');
  const hold=await page.evaluate(()=>window.__HOW_CAPTURE_HOLD__.begin());
  let before,after,release;
  try{
    // Runtime diagnostic publication is throttled during normal play. Refresh
    // it while held so these two poses describe the actual resize, not two RAFs.
    before=await heldCamera();
    await page.setViewportSize(viewport);
    await wait(({selector,width,height})=>{const canvas=document.querySelector(selector);
      return canvas?.width===Math.round(width*devicePixelRatio)&&canvas?.height===Math.round(height*devicePixelRatio);
    },{selector:canvas,...viewport});
    after=await heldCamera();
    report.resizeChecks.push({phase,from,to:viewport,before,after,
      worldSha256:hash(hold.before.world),frames:hold.held.loop.frames});
    for(const key of ['position','target'])assert.ok(Math.hypot(...before[key].map((value,index)=>value-after[key][index]))<.002,'Held same-aspect resize preserves '+key);
    assert.ok(Math.abs(before.fov-after.fov)<1e-4&&Math.abs(before.aspect-after.aspect)<1e-6,'Held same-aspect resize preserves projection');
  }finally{
    release=await page.evaluate(token=>window.__HOW_CAPTURE_HOLD__.end(token),hold.token);
    assert.equal(release.released,true);assert.equal(release.held.world,hold.before.world,'Resize preserves world');
    assert.equal(release.held.accumulator,hold.before.accumulator,'Resize preserves fixed-step remainder');
    assert.deepEqual(release.held.input,hold.before.input,'Resize preserves inputs');
    assert.equal(release.held.loop.frames,hold.before.loop.frames,'Resize does not advance the loop');
  }
}
async function settle(timeout=90000){
  const ready=()=>{const s=JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    const p=s.sceneSpace.outdoorCamera.overlook;
    return !s.cameraControl?.handoff?.active&&!s.cameraControl?.clearance?.recovering&&
      Math.abs(p.current.yaw-p.desired.yaw)<.001&&Math.abs(p.current.elevation-p.desired.elevation)<.001&&
      Math.abs(p.current.zoom-p.desired.zoom)<.001&&Math.abs(p.current.distance-p.desired.distance)<.02;};
  if(await page.evaluate(ready))return;
  const viewport=page.viewportSize(),compact=viewport.width<viewport.height?{width:195,height:422}:{width:384,height:256};
  try{
    await resizeHeld(compact);
    await wait(ready,null,timeout);
  }finally{await resizeHeld(viewport);}
}
async function capture(name,noPost=false){
  const hold=await page.evaluate(()=>window.__HOW_CAPTURE_HOLD__.begin());
  try{
    const pixels=await page.evaluate(noPost=>{window.__HOW_RENDER_REVIEW__.set(noPost?{optics:'off'}:{});
      const canvas=document.querySelector('canvas[aria-label="森林之家可玩山谷"]'),gl=canvas.getContext('webgl2');
      const data=canvas.toDataURL('image/png');return {png:data.split(',')[1],error:gl.getError(),lost:gl.isContextLost(),width:canvas.width,height:canvas.height};},noPost);
    assert.equal(pixels.error,0);assert.equal(pixels.lost,false);
    const raw=Buffer.from(pixels.png,'base64');assert.ok(raw.length>10000);
    await fs.writeFile(path.join(out,name+'-canvas.png'),raw);
    const cdp=await context.newCDPSession(page);let shot;
    try{shot=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true});}finally{await cdp.detach();}
    const bytes=Buffer.from(shot.data,'base64');await fs.writeFile(path.join(out,name+'.png'),bytes);
    const s=await stats();report.frames.push({name,noPost,viewport:page.viewportSize(),gameTime:s.gameTime,player:s.player,camera:camera(s),cameraControl:s.cameraControl,
      graphicsBackend:s.graphicsBackend,drawCalls:s.drawCalls,triangles:s.triangles,shaderErrors:s.shaderErrors,frameMsP50:s.frameMsP50,frameMsP95:s.frameMsP95,
      sha256:hash(bytes),canvasSha256:hash(raw),canvasSize:[pixels.width,pixels.height]});
    await checkpoint();
  }finally{
    if(noPost)await page.evaluate(()=>window.__HOW_RENDER_REVIEW__.set({optics:'final'}));
    const end=await page.evaluate(token=>window.__HOW_CAPTURE_HOLD__.end(token),hold.token);
    assert.equal(end.released,true);assert.equal(end.held.world,hold.before.world);assert.equal(end.held.accumulator,hold.before.accumulator);
    assert.deepEqual(end.held.input,hold.before.input);assert.equal(end.held.loop.frames,hold.before.loop.frames);
  }
}
async function clearTrace(){await page.evaluate(()=>{window.__HOW_CAMERA_OBSERVATION__.length=0;});}
async function trace(name){const samples=await page.evaluate(()=>window.__HOW_CAMERA_OBSERVATION__);await fs.writeFile(path.join(out,name+'.json'),JSON.stringify(samples,null,2));return samples;}
async function cameraTool(name){if(!await page.locator('.camera-tools').isVisible())await click(button('镜头'));await click(button(name));}
async function closeCamera(){if(await page.locator('.camera-tools').isVisible())await click(button('镜头'));}
async function pinchNear(name){
  await step(name+': two-finger pinch');
  const before=camera(await stats()),box=await page.locator(canvas).boundingBox();assert.ok(box);
  const cdp=await context.newCDPSession(page),cx=box.x+box.width*.5,cy=box.y+box.height*.52;
  const points=half=>[{x:cx-half,y:cy,id:1},{x:cx+half,y:cy,id:2}];
  try{
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(40).slice(0,1)});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(40)});
    for(const half of [47.5,55,62.5,70])await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(half)});
  }finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();}
  await settle();const after=camera(await stats());
  assert.ok(Math.abs(angular(actualYaw(after),actualYaw(before)))<.03,'Symmetric two-finger pinch preserves visible bearing');
  assert.ok(after.overlook.current.distance<before.overlook.current.distance-1||after.overlook.current.zoom>before.overlook.current.zoom+.02,
    'Symmetric two-finger pinch changes the camera distance or zoom');
  await capture(name+'-pinched-close');
  return {before,after};
}
async function movement(key,minimum=.2,timeout=120000){
  await button('镜头').waitFor({state:'visible'});
  const initial=await stats(),before=initial.player,viewport=page.viewportSize();
  const compact=viewport.width<viewport.height?{width:195,height:422}:{width:384,height:256};
  const returning=!camera(initial).overlook.groundReady;
  let touch;
  if(page.viewportSize().width<600){
    const box=await page.getByRole('group',{name:'触控移动摇杆'}).boundingBox();assert.ok(box,'Visible touch joystick');
    touch=await context.newCDPSession(page);
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+(key==='KeyS'?32:-32),id:1}]});
  }else{await page.locator(canvas).focus();await page.keyboard.down(key);}
  try{
    // The original-size keyboard/joystick event requests the normal return.
    // Keep that input and the one RAF; only reduce software-rendered pixels
    // while it returns, then restore the evidence viewport under a hold.
    if(returning)await resizeHeld(compact);
    await wait(({before,minimum})=>{
      const s=JSON.parse(document.querySelector('#runtime-stats').textContent).current;
      const moved=Math.hypot(s.player.x-before.x,s.player.z-before.z);
      if(!s.sceneSpace.outdoorCamera.overlook.groundReady&&moved>.02)
        throw Error('Input travel started before the panorama camera returned');
      return moved>minimum;
    },{before,minimum},timeout);
  }finally{
    if(touch){await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await touch.detach();}else await page.keyboard.up(key);
    if(returning)await resizeHeld(viewport);
  }
  return {before,after:(await stats()).player};
}
async function framingFlow(name,viewport){
  await step(name+': default framing');const flow=await fresh('framing',viewport);
  await settle();await closeCamera();
  const initial=camera(await stats());
  await capture(name+'-default');
  if(!baseline){
    assert.ok(Math.abs(actualPitch(initial))<.01,'The displayed default optical axis is horizontal');
    assert.ok(Math.abs(initial.overlook.current.distance-14)<.01,'The default requested camera is at the close 14-unit radius');
    assert.ok(actualRadius(initial)>5,'The default camera is usable rather than collapsed into the actor');
    assert.equal(initial.overlook.groundReady,true);
  }
  await clearTrace();await step(name+': near framing');
  for(let i=0;i<3;i++)await cameraTool('放大');
  await settle();await closeCamera();
  const close=camera(await stats());await capture(name+'-near');
  assert.ok(Math.abs(angular(actualYaw(close),actualYaw(initial)))<.02,'Zooming in cannot choose another bearing');
  assert.ok(Math.abs(actualPitch(close)-actualPitch(initial))<.01,'Zooming in cannot turn the camera towards the ground');
  if(!baseline){
    assert.ok(close.overlook.current.distance<initial.overlook.current.distance-1,'Close zoom moves the eye towards the subject');
    assert.equal(close.overlook.groundReady,true);
  }
  if(baseline){flow.checks.push('baseline default and near frames captured using the same ordinary UI');return;}
  await step(name+': bounded pitch');
  for(let i=0;i<6;i++)await cameraTool('降低镜头');
  await settle();await closeCamera();
  const up=camera(await stats());
  assert.ok(Math.abs(actualPitch(up)+Math.PI/18)<.01,'Upward view stops at ten degrees');
  assert.equal(up.overlook.groundReady,true,'Looking up leaves walking available');
  assert.ok(actualRadius(up)>5,'Looking up does not drive the eye underground and collapse its radius');
  await capture(name+'-pitch-up');
  for(let i=0;i<8;i++)await cameraTool('抬高镜头');
  await settle();await closeCamera();
  const down=camera(await stats());
  assert.ok(Math.abs(actualPitch(down)-Math.PI*35/180)<.01,'Downward view stops at thirty-five degrees');
  assert.equal(down.overlook.groundReady,true,'Ordinary pitch controls never demand a high-view return');
  await capture(name+'-pitch-down');
  if(viewport.width<600)await pinchNear(name);
  await cameraTool('复位镜头');await settle();await closeCamera();
  const reset=camera(await stats());
  assert.ok(Math.abs(actualPitch(reset))<.01,'Reset restores the level optical axis');
  assert.ok(Math.abs(angular(actualYaw(reset),actualYaw(initial)))<.01,'Reset restores the starting bearing');
  assert.ok(Math.abs(reset.overlook.current.distance-14)<.01);
  await capture(name+'-reset');
  await step(name+': level walking');
  const walked=await movement('KeyS');await settle();
  const moving=camera(await stats());
  assert.ok(Math.abs(actualPitch(moving))<.01,'Following a walking actor preserves the level view');
  assert.ok(Math.abs(angular(actualYaw(moving),actualYaw(reset)))<.02,'Terrain and movement cannot choose another camera side');
  const travelYaw=Math.atan2(walked.after.x-walked.before.x,walked.after.z-walked.before.z);
  assert.ok(Math.abs(angular(travelYaw,actualYaw(reset)))<.12,'Walking continues along the visible camera basis');
  await capture(name+'-walking');
  flow.checks.push('default and zoom preserve a horizontal optical axis; pitch is bounded to ten degrees up / thirty-five down; reset and walking preserve the frame');
  await trace(name+'-framing-transition');
}
async function housingFlow(name,viewport){
  await step(name+': housing');const flow=await fresh('housing',viewport);
  await wait(()=>JSON.parse(document.querySelector('#runtime-stats').textContent).current.sceneSpace.outdoorCamera.owner==='housing');
  await settle();
  const selectedPose=camera(await stats());
  await capture(name+'-housing');await clearTrace();
  await click(button('关闭目标详情'));await settle();
  await step(name+': manual camera after housing');
  const before=camera(await stats());
  assert.ok(Math.abs(angular(actualYaw(before),actualYaw(selectedPose)))<.03,'Closing furniture preserves its displayed bearing');
  await cameraTool('镜头左转');await settle();const rotated=camera(await stats());
  assert.ok(actualRadius(rotated)<28,'Closing furniture retains the near camera');
  assert.ok(angular(actualYaw(rotated),actualYaw(before))<-.04,'Left control changes the visible bearing');
  await closeCamera();await capture(name+'-manually-rotated');flow.checks.push('manual turn changes the visible navigation camera');
  if(viewport.width<600){flow.pinch=await pinchNear(name);flow.checks.push('a real symmetric two-finger pinch changes scale without rotating the camera');}
  await click(button('路线'));await page.locator('.route-sheet').getByRole('button',{name:'工作台',exact:true}).click();
  await page.locator('.route-sheet').getByRole('button',{name:'查看',exact:true}).click();
  await wait(()=>JSON.parse(document.querySelector('#runtime-stats').textContent).current.sceneSpace.outdoorCamera.owner==='housing');
  await settle();
  const poseBefore=camera(await stats());
  assert.ok(Math.abs(angular(actualYaw(poseBefore),actualYaw(rotated)))<.03,'Selecting furniture preserves bearing');
  await capture(name+'-housing-rotated');await click(button('关闭目标详情'));
  await step(name+': walking from housing');
  const walked=await movement('KeyS');await settle();
  const after=camera(await stats());assert.ok(distance(walked.before,walked.after)>.2);
  assert.ok(Math.abs(angular(actualYaw(after),actualYaw(poseBefore)))<.03,'Walking preserves the visible camera bearing');
  const travelYaw=Math.atan2(walked.after.x-walked.before.x,walked.after.z-walked.before.z);
  assert.ok(Math.abs(angular(travelYaw,actualYaw(poseBefore)))<.12,'Backward input follows the displayed camera basis');
  await capture(name+'-walk-from-housing');flow.checks.push('closing furniture details then walking preserves the screen bearing');
  await trace(name+'-housing-transition');
  if(await button('关闭目标详情').isVisible())await click(button('关闭目标详情'));
  await step(name+': overlook return');
  await clearTrace();
  // A panorama is an explicit zoom-out request. Pitch alone remains a normal,
  // walkable close view and cannot silently send the eye back to the old orbit.
  for(let i=0;i<22;i++)await cameraTool('缩小');
  for(let i=0;i<4;i++)await cameraTool('抬高镜头');
  await settle(300000);
  const high=camera(await stats());assert.equal(high.overlook.mode,'overlook');assert.equal(high.overlook.groundReady,false);
  assert.ok(actualRadius(high)>=high.overlook.desired.distance*.75,'The workbench overlook reaches valley scale without being trapped by foreground trees');
  await capture(name+'-overlook');await closeCamera();
  const highWalk=await movement('KeyS',.2,300000);await settle();const low=camera(await stats());
  assert.equal(low.overlook.groundReady,true);assert.ok(distance(highWalk.before,highWalk.after)>.2);
  assert.ok(Math.abs(angular(actualYaw(high),actualYaw(low)))<.03,'Overlook return preserves bearing');
  assert.ok(Math.abs(low.overlook.desired.distance-14)<.01,'Returning from a panorama requests the default close radius');
  assert.ok(actualRadius(low)>5,'Returning from the workbench panorama retains a usable close view');
  assert.ok(Math.abs(actualPitch(low))<.01,'Returning from the panorama restores the level view');
  await capture(name+'-overlook-return',true);flow.checks.push('high view returns to walking before travel, preserving bearing');
  const samples=await trace(name+'-overlook-transition');
  for(const sample of samples.filter(sample=>!sample.camera.overlook.groundReady))
    assert.ok(distance(sample.player,highWalk.before)<.02,'Travel waits until the high-view return is ready');
}
async function gatheringFlow(name,viewport){
  await step(name+': gathering');const flow=await fresh('gather',viewport);
  const before=camera(await stats());await clearTrace();await capture(name+'-before-gather');
  await click(button('采蘑菇'));
  await wait(()=>JSON.parse(document.querySelector('#runtime-stats').textContent).current.worldState.gathering.action?.phase==='performing');
  await capture(name+'-gathering');
  const during=camera(await stats());assert.ok(Math.abs(angular(actualYaw(during),actualYaw(before)))<.03,'Ordinary gathering respects the chosen camera bearing');
  assert.ok(Math.abs(actualPitch(during)-actualPitch(before))<.01,'Gathering keeps the chosen pitch instead of forcing a downward view');
  for(let i=0;i<12&&(await stats()).worldState.gathering.action?.phase!=='completed';i++)
    await page.evaluate(()=>window.__HOW_ADVANCE_SIMULATION__(.5));
  assert.equal((await stats()).worldState.gathering.action?.phase,'completed');
  await settle();const after=camera(await stats());
  assert.ok(Math.abs(angular(actualYaw(after),actualYaw(before)))<.03,'Gathering completion preserves the chosen bearing');
  assert.ok(Math.abs(actualPitch(after)-actualPitch(before))<.01,'Gathering completion does not leave the camera in a forced downward view');
  await capture(name+'-after-gather');await click(button('关闭目标详情'));
  await cameraTool('镜头左转');await settle();await closeCamera();
  const manual=camera(await stats());assert.ok(angular(actualYaw(manual),actualYaw(after))<-.04,'Manual camera remains available after gathering');
  await capture(name+'-gather-manual');flow.checks.push('gather start and completion preserve camera authority; controls work after closing the target card');
  await trace(name+'-gather-transition');
}
try{
  await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'source-manifest.json'),JSON.stringify(sourceManifest,null,2));await startServer();
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),
    args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-timer-throttling','--disable-renderer-backgrounding',
      '--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  report.browser=browser.version();
  for(const name of selectedFlows){const viewport=name==='mobile'?{width:390,height:844}:{width:960,height:640};
    if(selectedCases.includes('framing')){
      await framingFlow(name,viewport);
      if(!baseline){
        await step(name+': forest framing');
        // The camp flow is complete. Release its WebGL context before opening
        // the forest module so two real scenes do not compete for SwiftShader.
        closing=true;await context.close();context=null;page=null;closing=false;
        report.flows.push(await reviewForestCamera(browser,{origin,out,name,viewport}));
      }
    }
    if(selectedCases.includes('housing'))await housingFlow(name,viewport);
    if(selectedCases.includes('gather'))await gatheringFlow(name,viewport);}
  report.finalSourceTreeSha256=sourceDigest(await readSourceManifest());
  assert.equal(report.finalSourceTreeSha256,report.sourceTreeSha256,'Source files stay fixed throughout the browser run');
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failedRequests,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=String(error);report.stack=error.stack;process.exitCode=1;
  try{await trace('failure-trace');}catch{}
  try{report.failureState=await stats();await capture('failure');}catch{}
}finally{
  report.finishedAt=new Date().toISOString();await checkpoint();await fs.writeFile(path.join(out,'vite.log'),serverLog);
  clearInterval(heartbeat);
  closing=true;await context?.close();await browser?.close();server?.kill('SIGTERM');
  console.log('CAMERA_RESULT',JSON.stringify({status:report.status,phase,frames:report.frames.length,failure:report.failure}));
}
