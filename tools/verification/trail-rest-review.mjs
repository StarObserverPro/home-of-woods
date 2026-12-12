// Run against the local game dev server, outside the published tree.
// The stored fixture starts at the log. Movement tests cover both outbound
// paths. This check exercises touch/picking, both renderers and the save.
import path from 'node:path';
import os from 'node:os';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const origin=new URL(process.env.LANDSCAPE_URL??'http://127.0.0.1:5286/').origin+'/';
assert.equal(new URL(origin).hostname,'127.0.0.1');
const id=process.env.REST_STOP??'pass',phone=process.env.REST_SIZE==='phone';
assert.ok(id==='pass'||id==='downstream');
const choice=process.env.REST_CHOICE??(id==='pass'?'forest':'camp');
assert.ok(choice==='forest'||choice==='camp');
const root=path.resolve(import.meta.dirname,'../..');
const out=path.resolve(process.env.EVIDENCE_DIR??path.join(os.tmpdir(),'trail-'+id+'-'+choice));
assert.ok(out!==root&&!out.startsWith(root+path.sep));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.HOW_BROWSER_EXECUTABLE,headless:true,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage','--disable-background-timer-throttling']});
const compact={width:384,height:256},size=phone?{width:390,height:844}:{width:1100,height:760};
const context=await browser.newContext({viewport:compact,deviceScaleFactor:1,isMobile:phone,hasTouch:phone});
const page=await context.newPage();page.setDefaultTimeout(240000);
const record={id,phone,choice,frames:[],errors:[],navigationRequests:[],lightRequests:[]};
page.on('request',request=>{
 const match=new URL(request.url()).pathname.match(/valley-trail-(upper|lower|mixed)-/);
 if(match)record.navigationRequests.push(match[1]);
 const light=new URL(request.url()).pathname.match(/valley-light-(upper|lower|mixed)-/);
 if(light)record.lightRequests.push(light[1]);
});
const log=(...args)=>console.log(new Date().toISOString().slice(11,19),...args);
const save=()=>writeFile(out+'/status.json',JSON.stringify(record,null,2));
page.on('console',msg=>{if(msg.type()==='error'){record.errors.push(msg.text().slice(0,240));log('error',msg.text().slice(0,200));}});
page.on('pageerror',e=>{log('uncaught',e.message);record.errors.push(e.message);});
await page.addInitScript(()=>{
  const get=HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext=function(kind,options){
    if(kind==='webgl2')return get.call(this,kind,{...options,preserveDrawingBuffer:true});
    return get.call(this,kind,options);
  };
});
const read=async()=>page.evaluate(()=>{
 const s=JSON.parse(document.querySelector('#runtime-stats')?.textContent??'{}').current;
 const t=s?.trailRest,p=t?.presentation,world=s?.worldState;
 return {phase:t?.phase,id:t?.id,animation:p?.phase,elapsed:p?.elapsed,sip:p?.sip,seat:p?.seatAmount,camp:t?.campReady,forest:t?.forestReady,steps:t?.preparedSteps,
   player:world?.player,route:world?.route.length,valleyTargets:s?.optics?.targets,mountain:s?.environment?.mountainSource,site:p?.stops?.find(x=>x.id===t.id)?.screen,shaderErrors:s?.shaderErrors,forestActive:s?.forestActive,activeMapId:world?.expedition?.activeMapId};
});
const snap=async(name,full=true)=>{
 const f=await read();log(name,JSON.stringify(f).slice(0,364));record.frames.push({name,...f});
 await save();
 if(!full)return;
 const hold=await page.evaluate(()=>window.__HOW_CAPTURE_HOLD__.begin());
 try{
   await page.screenshot({path:out+'/'+name+'.png',timeout:180000});
   const img=await page.evaluate(()=>document.querySelector('canvas[aria-label="森林之家可玩山谷"]').toDataURL('image/png'));
   await writeFile(out+'/'+name+'-scene.png',Buffer.from(img.split(',')[1],'base64'));
 }finally{await page.evaluate(t=>window.__HOW_CAPTURE_HOLD__.end(t),hold.token);}
};
const pauseState=()=>page.evaluate(()=>[...document.querySelectorAll('button')].filter(e=>e.offsetHeight).map(e=>e.innerText||e.ariaLabel).slice(-23));
const button=name=>page.getByRole('button',{name,exact:true});
const drive=async(s)=>page.evaluate(s=>window.__HOW_ADVANCE_SIMULATION__(s),s);
const at=async(condition,limit=125,step=.1)=>{
 for(let i=0;i<limit;i++){const t=await read();if(condition(t))return t;
  if(i%12===0)log('tick',i,t.id,t.phase,t.animation,t.elapsed,t.steps);
  await drive(step);
 }
 throw Error('phase not reached '+JSON.stringify(await read()));
};
// Capture the actual game canvas at fixed simulation increments, with no
// extra wall-clock ticks between frames even on a software WebGL device.
async function motion(){
 const fps=12;
 await mkdir(out+'/sequence',{recursive:true});
 await button('歇脚').waitFor();
 let token=await button('歇脚').evaluate(b=>{b.click();return window.__HOW_CAPTURE_HOLD__.begin().token;});
 let stood=false,idle=0;
 try{
  for(let i=0;i<fps*14;i++){
   const leave=!stood&&(record.frames.at(-1)?.waiting??0)>=5.7;
   const shot=await page.evaluate(({token,leave,dt})=>{
    const hold=window.__HOW_CAPTURE_HOLD__;
    if(!hold.end(token).released)throw Error('capture step');
    if(leave){
      const up=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='起身');
      if(!up)throw Error('missing stand control');
      up.click();
    }
    window.__HOW_ADVANCE_SIMULATION__(dt);
    const next=hold.begin();
    const current=JSON.parse(document.querySelector('#runtime-stats').textContent).current;
    const t=current.trailRest.presentation;
    const canvas=document.querySelector('canvas[aria-label="森林之家可玩山谷"]');
    return {token:next.token,phase:t.phase,elapsed:t.elapsed,waiting:t.waiting,seat:t.seatAmount,sip:t.sip,
      errors:current.shaderErrors,image:canvas.toDataURL('image/jpeg',.96).split(',')[1]};
   },{token,leave,dt:1/fps});
   token=shot.token;stood||=leave;
   const {image,...sample}=shot;
   assert.equal(sample.errors,0);
   record.frames.push({i,...sample});
   await writeFile(out+'/sequence/'+String(i).padStart(3,'0')+'.jpg',Buffer.from(image,'base64'));
   if(i%6===0){log('frame',i,sample.phase,sample.elapsed,sample.waiting);await save();}
   if(stood&&sample.phase==='idle'&&++idle===3)break;
  }
 }finally{await page.evaluate(t=>window.__HOW_CAPTURE_HOLD__.end(t),token);}
 assert.ok(record.frames.some(f=>f.sip>.98)&&stood&&idle===3);
}
try{
 await page.route('**/__trail-save',r=>r.fulfill({contentType:'text/html',body:'<link rel="icon" href="data:,">'}));
 await page.goto(origin+'__trail-save');
 await page.evaluate(async id=>{
   const {createStarterState}=await import('/src/domain/state.ts');
   const {createWeather}=await import('/src/domain/weather.ts');
   const {createSaveContext}=await import('/src/domain/save-context.ts');
   const {serializeWorldSave}=await import('/src/domain/world-save.ts');
   const {createBrowserWorldSaveStore}=await import('/src/app/world-save-store.ts');
   const {TRAIL_RESTS}=await import('/src/content/trail-rest.ts');
   const current=createStarterState(),store=createBrowserWorldSaveStore(),here=TRAIL_RESTS.find(s=>s.id===id);
   Object.assign(current.player,here.stand);
   current.weather={...createWeather(current.time),kind:'sunny',auto:false};
   const raw=await serializeWorldSave(current,createSaveContext(),{sequence:1,savedAt:0});
   if(!await store.compareAndSwap(await store.read(),{primary:raw,backup:raw}))throw Error('Starter save failed');
 },id);
 log('load',id);
 await page.goto(origin+'?inspect=1&hour=14',{waitUntil:'domcontentloaded'});
 await button('回到山谷').waitFor();await page.locator('.game-entry').waitFor({state:'hidden'});
 await page.locator('details.diagnostics').evaluateAll(els=>els.forEach(e=>e.style.display='none'));
 if(process.env.REST_MOTION==='1'){
  await page.setViewportSize({width:720,height:510});
  await button('回到山谷').click();
  await motion();
 }else await route();
 assert.deepEqual(record.errors,[]);record.complete=true;log('finished');
}catch(e){log('failed',e.message);record.failure=e.message;log('controls',await pauseState().catch(()=>[]));await page.screenshot({path:out+'/failure.png',timeout:25000}).catch(()=>{});throw e;}
finally{await save();await browser.close();}

async function route(){
 await button('回到山谷').click();await snap('arrive',false);
 log('controls',await pauseState());
 const site=(await read()).site;
 if(site?.visible&&!phone){
  await page.mouse.click(site.x,site.y);
  await drive(.12);
 }
 if((await read()).phase==='nearby'){if(phone)await button('歇脚').tap({timeout:120000});else await button('歇脚').click({timeout:120000});}
 await at(t=>t.seat>.28,24);
 await page.setViewportSize(size);
 await at(t=>t.sip>.67||t.elapsed>1.21,32);
 await snap('sip');
 const sip=await read();assert.equal(sip.seat,1);
 await page.setViewportSize(compact);
 await at(t=>t.phase==='ready',155);
 await page.setViewportSize(size);await drive(.09);
 await snap('choice');
 log('choosing',await pauseState());
 const ready=await read();
 assert.ok(ready.camp&&ready.steps);
 if(choice==='forest')await page.locator('.trail-rest-actions button').last().click();
 else await button('回营地').click();
 await page.setViewportSize(compact);
 for(let i=0;i<126;i++){
  if(await page.locator('.camp-forest-trip').count())break;
  const t=await read();
  if(t.forestActive||t.route>0)break;
  if(i%12===0)log('transition',i,t.animation,t.phase,t.steps);
  try{await drive(.1);}catch{break;}
 }
 if(choice==='forest'){
  await page.waitForFunction(()=>window.__forestExpedition?.snapshot()?.scene?.terrainPreparation);
  const trip=await page.evaluate(()=>window.__forestExpedition.snapshot());
  const {mountainSource,terrainPreparation}=trip.scene;
  record.trip={activeMapId:trip.activeMapId,terrainPreparation,mountainSource,terrain:trip.scene.apron,parked:(await read()).valleyTargets};log('trip',record.trip);
  await save();
  await page.setViewportSize(size);
  await page.waitForFunction(({width,height})=>{
    const c=document.querySelector('.camp-forest-trip canvas');
    return c?.width===width&&c.height===height;
  },size);await page.screenshot({path:out+'/beyond.png'});
  await page.evaluate(()=>window.__forestExpedition.camera('far'));
  await page.screenshot({path:out+'/far.png'});
  log('far',await pauseState());
  assert.ok(terrainPreparation.reused&&terrainPreparation.complete);
  assert.equal(record.trip.activeMapId,id==='pass'?'upper':'lower');
  assert.equal(record.trip.parked,0);
  assert.equal(record.trip.terrain.prewarmed,true);
  assert.equal(record.trip.terrain.edgeVertices,360);
  await page.locator('.camp-forest-trip').getByRole('button',{name:'回歇脚处',exact:true}).click({timeout:120000});
  await page.locator('.camp-forest-trip').waitFor({state:'hidden'});
  await drive(.15);
  await snap('returned');
  const back=await read();
  assert.equal(back.id,id);assert.equal(back.phase,'nearby');
  assert.equal(back.shaderErrors,0);assert.equal(back.forestActive,false);
 }else{
  await snap('leave',false);
  for(let i=0;i<24;i++){const t=await read();if(!t.route&&t.phase!=='rising'&&i>0)break;await drive(3);}
  await page.setViewportSize(size);await drive(.12);await snap('home');
  const t=await read();assert.ok(Math.hypot(t.player.x+35,t.player.z-2)<1.1);
 }
 if(process.env.REST_CHECK_BAKE==='1'){
  assert.deepEqual(record.navigationRequests,[id==='pass'?'upper':'lower']);
  assert.deepEqual(record.lightRequests,[id==='pass'?'upper':'lower']);
  if(choice==='forest'){
   assert.equal(record.trip.terrainPreparation.navigationBaked,true);
   assert.equal(record.trip.terrain.forest.lightSource,'prebaked');
  }
 }
}
