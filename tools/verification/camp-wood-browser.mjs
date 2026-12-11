/** Reproducible camp inventory and fixed views through the real App and scene. */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {chromium} from 'playwright';

const root=fileURLToPath(new URL('../../',import.meta.url));
const out=path.resolve(process.env.CAMP_WOOD_EVIDENCE??path.join(tmpdir(),'how-camp-wood-audit'));
const fixture='/__camp-wood-review';
const port=Number(process.env.CAMP_WOOD_PORT??4196);
const html='<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><title>森林之家营地木件检视</title></head><body><div id="root"></div><script type="module" src="/tools/verification/camp-wood-fixture.ts"></script></body></html>';
const report={result:'running',engine:'headless Chromium + SwiftShader',scenes:[],frames:[],errors:[]};
const save=()=>writeFile(path.join(out,'camp-wood-audit.json'),JSON.stringify(report,null,2));
await mkdir(out,{recursive:true});
let server,browser;
try{
  server=await createServer({root,server:{host:'127.0.0.1',port,strictPort:true,hmr:false,watch:null},plugins:[{
    name:'camp-wood-review-entry',
    configureServer(vite){vite.middlewares.use(async(req,res,next)=>{
      if(req.url?.split('?')[0]!==fixture)return next();
      try{
        res.setHeader('Content-Type','text/html');
        res.end(await vite.transformIndexHtml(fixture,html,req.originalUrl));
      }catch(error){next(error);}
    });},
  }]});
  await server.listen();
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,
    args:['--no-proxy-server','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
      '--disable-background-timer-throttling','--disable-renderer-backgrounding']});
  report.browser=browser.version();
  const stages=(process.env.CAMP_WOOD_STAGES??'starter,built,phone').split(',');
  const selectedShots=process.env.CAMP_WOOD_SHOTS?.split(',');
  for(const stage of stages){
    const phone=stage==='phone',built=stage!=='starter';
    const context=await browser.newContext({viewport:{width:240,height:180},deviceScaleFactor:1,
      isMobile:phone,hasTouch:phone,reducedMotion:'reduce'});
    try{
      const page=await context.newPage();page.setDefaultTimeout(90000);
      page.on('pageerror',error=>{report.errors.push(String(error));console.error(error);});
      page.on('console',message=>{
        if(message.type()==='error'){report.errors.push(message.text().slice(0,5000));console.error(message.text().slice(0,1000));}
      });
      const url=new URL(fixture,'http://127.0.0.1:'+port);
      url.searchParams.set('inspect','1');url.searchParams.set('hour','14');url.searchParams.set('stage',built?'built':'starter');
      const pending=new Set();
      page.on('request',request=>pending.add(request.url()));
      for(const event of ['requestfinished','requestfailed'])page.on(event,request=>pending.delete(request.url()));
      console.log('Opening',stage);
      const response=await page.goto(url.href,{waitUntil:'commit'});
      assert.ok(response?.ok(),'Local review entry loaded');
      try{
        await page.waitForFunction(()=>{
          const stats=JSON.parse(document.querySelector('#runtime-stats')?.textContent??'{}').current;
          return !!window.__HOW_RENDER_REVIEW__?.campWood&&stats?.drawCalls>0||
            document.querySelector('.loading h2')?.textContent==='山谷暂时没能打开';
        },null,{polling:150,timeout:150000});
        const error=await page.locator('.loading').filter({hasText:'山谷暂时没能打开'}).textContent({timeout:1000}).catch(()=>null);
        if(error)throw new Error(error);
      }catch(error){
        report.entry={stage,pending:[...pending].slice(0,24),url:page.url()};
        throw error;
      }
      const size=phone?{width:390,height:844}:{width:980,height:690};
      await page.setViewportSize(size);
      await page.waitForFunction(({width,height})=>{
        const canvas=document.querySelector('canvas[aria-label="森林之家可玩山谷"]');
        return canvas?.width===width&&canvas.height===height;
      },size,{polling:150});
      const audit=await page.evaluate(()=>window.__HOW_RENDER_REVIEW__.campWood());
      report.scenes.push({stage,...audit});await save();
      assert.deepEqual(audit.problems,[]);
      const parts=audit.parts;
      const requirePart=(test,visible=true)=>assert.ok(parts.some(part=>
        (test.test(part.path)||part.sourceParts?.some(name=>test.test(part.path+'/'+name)))&&(!visible||part.visible)),test.source);
      for(const expression of [/stored-logs$/, /stored-log-cuts$/, /workbench-top-plank$/, /camp-woodcraft\/.*rail$/,
        /charred-hearth-logs$/, /evening-reading-stump$/, /tent:small-drum:body$/, /woodcutting_axe_handle$/,
        /wayfinding-board-/, /merchant-covered-wagon\/.*wheelFL.*wood$/, /cabin\/.*porch_step/])requirePart(expression,!/woodcutting/.test(expression.source));
      for(const expression of built?[/built-drying-rack\/.*dryer-shelf-slat/, /bridge-deck-planks$/,
        /cabin-repair-first-stage/, /hanging-wood-chime/, /audit:doorbell\/.*crossbar/, /audit:guest-bench\/supported-surface/,
        /audit:prep-table\/prep-wooden-spoon/, /audit:branch-broom\/.*broom-handle/, /workbench-diagonal-braces/]
        :[/unbuilt-drying-rack-worksite\/dryer-site-stake/,/bridge-construction-stakes/])requirePart(expression);

      await page.evaluate(async()=>{
        const {VIEWS,CAMP_PROPS}=await import('/src/content/scene-props.ts');
        const {WORKBENCH}=await import('/src/content/workshop.ts');
        const {MERCHANT_SCENE}=await import('/src/content/merchant.ts');
        const {bridgeHeightAt}=await import('/src/world/traversal.ts');
        const {heightAt}=await import('/src/world/surface.ts');
        const view=(preset,p,y,yaw,elevation,distance,base=heightAt(p.x,p.z))=>
          Object.assign(VIEWS[preset],{target:[p.x,base+y,p.z],yaw,elevation,distance,zoom:1});
        view('camp',CAMP_PROPS.logs,1.63,.66,.22,7.5);
        view('woodcraft',WORKBENCH,.95,.58,.31,5.7);
        view('fire',CAMP_PROPS.fire,.62,.66,.40,6.8);
        view('squirrel',CAMP_PROPS.dryer,1.05,.68,.26,5.8);
        view('wildlife',MERCHANT_SCENE.wagon,1.22,2.2,.24,7.3);
        view('meal',{x:-38.15,z:11.6},.76,-.24,.30,6.5);
        view('creekNear',{x:24,z:38},.90,-1.07,.20,7.8,bridgeHeightAt(24,38));
      });
      const capture=async(preset,label,wood='beauty',post=false)=>{
        const details=page.locator('details.diagnostics');
        await details.evaluate(node=>{node.style.display='';node.open=true;});
        await page.getByLabel('场景观察位置').selectOption(preset);
        await page.waitForFunction(value=>JSON.parse(document.querySelector('#runtime-stats').textContent).current.scenePreset===value,preset,{polling:120});
        await details.evaluate(node=>{node.style.display='none';});
        const frame=await page.evaluate(({wood,post})=>{
          const hold=window.__HOW_CAPTURE_HOLD__.begin();
          try{
            const camera=window.__HOW_RENDER_REVIEW__.set({wood,cabinSurface:wood,atmosphere:post?'final':'off',optics:post?'final':'off'});
            const stats=JSON.parse(document.querySelector('#runtime-stats').textContent).current;
            const canvas=document.querySelector('canvas[aria-label="森林之家可玩山谷"]');
            const gl=canvas.getContext('webgl2');
            return {png:canvas.toDataURL('image/png'),camera,seed:stats.seed,graphics:stats.graphicsBackend,
              calls:stats.drawCalls,triangles:stats.triangles,shaderErrors:stats.shaderErrors,contextLost:stats.contextLost,
              error:gl.getError(),width:canvas.width,height:canvas.height};
          }finally{window.__HOW_CAPTURE_HOLD__.end(hold.token);}
        },{wood,post});
        const {png,...stats}=frame;
        assert.equal(stats.shaderErrors,0);assert.equal(stats.contextLost,false);assert.equal(stats.error,0);
        assert.equal(stats.seed,104729);assert.equal(stats.width,size.width);assert.equal(stats.height,size.height);
        const file=stage+'-'+label+'.png',bytes=Buffer.from(png.split(',')[1],'base64');
        assert.ok(bytes.length>12000,'Capture contains an actual scene');
        await writeFile(path.join(out,file),bytes);
        report.frames.push({file,preset,wood,post,...stats});await save();
        console.log(file,stats.width+'×'+stats.height,stats.calls,stats.triangles);
      };
      const shots=stage==='starter'
        ?[['camp','stock','beauty',true],['woodcraft','workbench'],['fire','hearth'],['squirrel','dryer-site']]
        :phone
          ?[['camp','stock','beauty',true],['meal','furniture'],['tentJoinery','tent']]
          :[['camp','stock'],['camp','stock-clay','clay'],['camp','stock-normal','normal'],
            ['camp','stock-roughness','roughness'],['squirrel','drying-rack'],['creekNear','bridge'],
            ['cabinJoinery','cabin'],['tentJoinery','tent'],['meal','furniture'],['wildlife','wagon']];
      for(const [preset,label,mode,post] of shots)
        if(!selectedShots||selectedShots.includes(label))await capture(preset,label,mode,post);
    }finally{await context.close();}
  }
  assert.deepEqual(report.errors,[]);
  report.result='passed';
}catch(error){
  report.result='failed';report.failure=String(error.stack??error);console.error(error);process.exitCode=1;
}finally{
  await save();
  await browser?.close();
  await server?.close();
}
