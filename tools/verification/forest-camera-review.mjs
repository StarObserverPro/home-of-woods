/** Actual forest-module camera controls, sharing the caller's Chromium session. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const pitch=c=>Math.atan2(c.position[1]-c.target[1],Math.hypot(c.position[0]-c.target[0],c.position[2]-c.target[2]));
const angular=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));

export async function reviewForestCamera(browser,{origin,out,name,viewport}){
  const context=await browser.newContext({viewport,deviceScaleFactor:1,hasTouch:viewport.width<600,isMobile:viewport.width<600});
  const page=await context.newPage(),result={name:name+'-forest',status:'running',startedAt:new Date().toISOString(),frames:[],errors:[],failedRequests:[]};
  let closing=false;
  page.setDefaultTimeout(90000);page.setDefaultNavigationTimeout(90000);
  page.on('pageerror',error=>result.errors.push(String(error)));
  page.on('console',entry=>{if(entry.type()==='error')result.errors.push(entry.text());});
  page.on('requestfailed',request=>{if(!closing&&!request.failure()?.errorText.includes('ERR_ABORTED'))result.failedRequests.push({url:request.url(),failure:request.failure()});});
  const read=()=>page.evaluate(()=>window.__forestExpedition.snapshot());
  const button=label=>page.getByRole('button',{name:label,exact:true});
  const click=locator=>viewport.width<600?locator.tap():locator.click();
  const bounded=promise=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Forest failure evidence timed out after 15 seconds')),15000);
    promise.then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});});
  async function settle(){
    await page.waitForFunction(()=>{
      const s=window.__forestExpedition?.snapshot(),c=s?.scene?.camera;
      if(!c)return false;
      const dx=c.position[0]-c.target[0],dy=c.position[1]-c.target[1],dz=c.position[2]-c.target[2];
      const shownPitch=Math.atan2(dy,Math.hypot(dx,dz)),shownYaw=Math.atan2(dx,dz);
      return s.scene.drawCalls>0&&s.scene.triangles>0&&Math.abs(c.requestedDistance-c.targetDistance)<.02&&!c.clearance.recovering&&
        Math.abs(shownPitch-c.pitch)<.002&&Math.abs(Math.atan2(Math.sin(shownYaw-c.yaw),Math.cos(shownYaw-c.yaw)))<.002;
    },null,{timeout:120000,polling:100});
  }
  async function capture(label){
    const frame=await page.evaluate(()=>{
      // The module's existing fixed-step inspection owner renders this frame;
      // canvas readback happens synchronously before another RAF can advance it.
      window.__forestExpedition.advance(0);
      const canvas=document.querySelector('#forest-canvas'),gl=canvas.getContext('webgl2');
      return {state:window.__forestExpedition.snapshot(),png:canvas.toDataURL('image/png').split(',')[1],
        glError:gl.getError(),contextLost:gl.isContextLost()};
    });
    assert.equal(frame.glError,0);assert.equal(frame.contextLost,false);assert.equal(frame.state.scene.shaderErrors,0);
    const bytes=Buffer.from(frame.png,'base64');assert.ok(bytes.length>10000);
    const filename=name+'-forest-'+label;
    await fs.writeFile(path.join(out,filename+'-canvas.png'),bytes);
    await page.screenshot({path:path.join(out,filename+'.png')});
    result.frames.push({name:filename,viewport,state:frame.state,glError:frame.glError});
  }
  async function drag(dy){
    const box=await page.locator('#forest-canvas').boundingBox();assert.ok(box);
    const x=box.x+box.width*.5,y=box.y+box.height*.45;
    if(viewport.width<600){
      const cdp=await context.newCDPSession(page);
      try{
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
        for(let i=1;i<=12;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+dy*i/12,id:1}]});
      }finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();}
    }else{
      await page.mouse.move(x,y);await page.mouse.down();
      try{await page.mouse.move(x,y+dy,{steps:12});}finally{await page.mouse.up();}
    }
    await settle();
  }
  try{
    await page.goto(origin+'/sandbox/forest-expedition/?inspect=1',{waitUntil:'domcontentloaded'});
    await settle();
    for(const [index,map] of ['雾杉高林','斑荫横岭','白桦溪甸'].entries()){
      if(index){await click(button(map));await settle();}
      const initial=(await read()).scene.camera;
      assert.ok(Math.abs(pitch(initial))<.01,map+': default optical axis is level');
      assert.ok(Math.abs(initial.requestedDistance-14)<.02,map+': default is close follow');
      assert.ok(initial.distance>5,map+': the eye has not collapsed into the actor');
      assert.ok(initial.treeReveal.enabled&&initial.treeReveal.boundMaterials>0&&initial.treeReveal.compiledMaterials>0,map+': trunk and crown reveal is bound and compiled');
      await capture('map-'+index+'-default');
    }
    const before=(await read()).scene.camera;
    await drag(-180);const up=(await read()).scene.camera;
    assert.ok(Math.abs(pitch(up)+Math.PI/18)<.01,'Forest upward pitch stops at ten degrees');
    assert.ok(up.distance>5,'Forest upward pitch does not push the eye underground');
    assert.ok(Math.abs(angular(up.yaw,before.yaw))<.01,'Vertical dragging preserves bearing');
    await capture('up');
    await drag(240);const down=(await read()).scene.camera;
    assert.ok(Math.abs(pitch(down)-Math.PI*35/180)<.01,'Forest downward pitch stops at thirty-five degrees');
    await capture('down');
    await click(button('复位'));await settle();
    const reset=(await read()).scene.camera;
    assert.ok(Math.abs(pitch(reset))<.01);assert.ok(Math.abs(reset.requestedDistance-14)<.02);
    await capture('reset');
    assert.deepEqual(result.errors,[]);assert.deepEqual(result.failedRequests,[]);result.status='passed';
    return result;
  }catch(error){
    result.status='failed';result.failure=String(error);result.stack=error.stack;result.evidenceErrors=[];
    try{result.failureState=await bounded(page.evaluate(()=>{
      let snapshot=null,snapshotError=null;
      try{snapshot=window.__forestExpedition?.snapshot()??null;}catch(error){snapshotError=String(error);}
      return {snapshot,snapshotError,url:location.href,title:document.title,bodyText:document.body?.innerText?.slice(0,16000)??''};
    }));}catch(failure){result.evidenceErrors.push({kind:'snapshot',error:String(failure)});}
    try{
      const current=await bounded(page.evaluate(()=>{const canvas=document.querySelector('#forest-canvas');
        return canvas?{png:canvas.toDataURL('image/png').split(',')[1],width:canvas.width,height:canvas.height}:null;}));
      if(current){const file=name+'-forest-failure-canvas.png',bytes=Buffer.from(current.png,'base64');
        await fs.writeFile(path.join(out,file),bytes);result.failureCanvas={file,width:current.width,height:current.height,bytes:bytes.length};}
    }catch(failure){result.evidenceErrors.push({kind:'canvas',error:String(failure)});}
    try{const file=name+'-forest-failure.png';await page.screenshot({path:path.join(out,file),timeout:15000});result.failureScreenshot=file;}
    catch(failure){result.evidenceErrors.push({kind:'page',error:String(failure)});}
    throw error;
  }finally{
    result.finishedAt=new Date().toISOString();
    try{await fs.writeFile(path.join(out,name+'-forest-report.json'),JSON.stringify(result,null,2));}
    finally{closing=true;await context.close();}
  }
}
