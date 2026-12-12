import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

/** Drive only visible game controls. Pausing lets presentation finish a camera
 * move with the simulation frozen. The observer owns no timer or frame loop. */
export async function recordCameraRoute(page,out){
  const dir=path.join(out,'sequence');await mkdir(dir,{recursive:true});
  const frames=[],pending=[];
  await page.exposeFunction('landscapeFrame',(frame,jpeg)=>{
    if(jpeg){
      frame.image='sequence/'+String(frames.length).padStart(4,'0')+'.jpg';
      pending.push(writeFile(path.join(out,frame.image),Buffer.from(jpeg.split(',')[1],'base64')));
    }
    frames.push(frame);
  });
  await page.evaluate(()=>{
    const stats=document.querySelector('#runtime-stats');
    const canvas=document.querySelector('canvas[aria-label="森林之家可玩山谷"]');
    let previous=-1,shot=0;
    window.routePhase='';
    const read=()=>{
      const s=JSON.parse(stats.textContent).current,n=s.sceneSpace.outsideFrames;
      if(!window.routePhase||previous===n)return;
      previous=n;
      const rig=s.sceneSpace.outdoorCamera.overlook,pass=s.forestView.passes,a=s.frameChannelAudit;
      const payload={phase:window.routePhase,n,pose:rig.current,mode:rig.mode,pending:rig.pending,
        selected:s.forestView.direct,submitted:pass.profile+pass.full+pass.near+s.streaming.sceneryInstances,
        complete:s.forestView.ready,forecast:s.forestView.forecastOnly,queue:s.frameWork.pending,
        writes:pass.matrixWrites+s.streaming.frameMatrixWrites,residency:pass.residency,
        color:a.forest.camp.color.triangles+a.forest.outer.color.triangles,
        mirror:a.channels.mirror.triangles,totals:a.totals,update:a.updateMs,drawWall:a.drawWallMs,
        grass:s.understory.grass,shaderErrors:s.shaderErrors,lost:s.contextLost,focus:s.optics.focusDistance,
        tilt:s.optics.tiltShiftAmount,targets:s.optics.targets};
      const capture=(shot++%2===0||!rig.pending);
      window.lastLandscape=window.landscapeFrame(payload,capture?canvas.toDataURL('image/jpeg',.9):null);
    };
    window.routeObserver=new MutationObserver(read);
    window.routeObserver.observe(stats,{subtree:true,childList:true,characterData:true});
  });
  const move=async(phase,controls)=>{
    const resume=page.getByRole('button',{name:'回到山谷',exact:true});
    if(await resume.isVisible())await resume.click();
    const zoom=page.getByRole('button',{name:'缩小',exact:true});
    if(!(await zoom.isVisible()))await page.getByRole('button',{name:'镜头',exact:true}).click();
    await zoom.waitFor({state:'visible'});
    const before=await page.evaluate(({phase,controls})=>{
      const click=label=>{
        const button=document.querySelector('button[aria-label="'+label+'"]');
        if(!button||button.disabled||!button.getClientRects().length)throw Error('Unavailable control '+label);
        button.click();
      };
      const n=JSON.parse(document.querySelector('#runtime-stats').textContent).current.sceneSpace.outsideFrames;
      window.routePhase=phase;
      for(const [label,count] of controls)for(let i=0;i<count;i++)click(label);
      click('暂停');
      const hold=window.__HOW_CAPTURE_HOLD__.begin();
      window.__HOW_CAPTURE_HOLD__.end(hold.token);
      return {n,world:hold.before.world};
    },{phase,controls});
    await page.waitForFunction(n=>{
      const s=JSON.parse(document.querySelector('#runtime-stats').textContent).current;
      return s.sceneSpace.outsideFrames>n&&!s.sceneSpace.outdoorCamera.overlook.pending&&
        !s.frameWork.pending&&window.__HOW_CAPTURE_HOLD__.read().loop.mode==='stopped';
    },before.n,{polling:150,timeout:600000});
    const after=await page.evaluate(async()=>{
      window.routePhase='';await window.lastLandscape;
      const s=JSON.parse(document.querySelector('#runtime-stats').textContent).current;
      const hold=window.__HOW_CAPTURE_HOLD__.begin();
      window.__HOW_CAPTURE_HOLD__.end(hold.token);
      return {world:hold.before.world,rig:s.sceneSpace.outdoorCamera.overlook};
    });
    assert.equal(before.world===after.world,true,'presentation cannot advance gameplay');
    await Promise.all(pending);await writeFile(path.join(out,'motion.json'),JSON.stringify(frames,null,2));
    console.log(phase,frames.length,after.rig.current);
    return after.rig;
  };
  const high=await move('rise',[['缩小',16],['抬高镜头',4]]);
  assert.equal(high.current.distance,220);assert.ok(Math.abs(high.current.elevation-Math.PI*35/180)<1e-6);
  await move('turn',[['镜头右转',4]]);
  await move('reverse',[['镜头左转',7]]);
  const low=await move('return',[['复位镜头',1]]);
  await page.evaluate(()=>window.routeObserver.disconnect());
  assert.equal(low.current.distance,14);assert.ok(low.groundReady);
  assert.ok(frames.length>15&&frames.every(f=>f.complete&&!f.shaderErrors&&!f.lost));
  const rise=frames.filter(f=>f.phase==='rise'),fall=frames.filter(f=>f.phase==='return');
  assert.ok(rise.some(f=>f.tilt===0)&&rise.some(f=>f.tilt>.1&&f.tilt<.9)&&rise.at(-1).tilt===1);
  assert.ok(fall.some(f=>f.tilt>.1&&f.tilt<.9)&&fall.at(-1).tilt===0);
  assert.ok(frames.every(f=>f.targets<=2&&f.tilt>=0&&f.tilt<=1));
  for(const phase of [rise,fall]){
    const direction=phase===rise?1:-1;
    for(let i=1;i<phase.length;i++){
      const change=direction*(phase[i].tilt-phase[i-1].tilt);
      assert.ok(change>=-1e-5&&change<.36,'gradual defocus over consecutive camera frames');
    }
  }
  assert.ok(frames.some(f=>f.pose.distance===220&&f.grass?.resident===0&&f.grass.submitted===0),'overview drops the grass draw');
  assert.ok(frames.at(-1).grass?.submitted>0,'returning to the player restores local grass');
  const unequal=frames.filter(f=>f.submitted!==f.selected);
  assert.equal(unequal.length,0,'all planned tree color instances are present exactly once');
  return {frameCount:frames.length,images:frames.filter(f=>f.image).length,
    peakForest:Math.max(...frames.map(f=>f.color)),gaps:unequal.length,high:high.current,low:low.current};
}
