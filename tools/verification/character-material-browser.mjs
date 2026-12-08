/** Paired real-asset surface diagnostics with the shared room lighting and no postprocessing. */
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';

const root=fileURLToPath(new URL('../../',import.meta.url));
const origin=process.env.HOW_MATERIAL_REVIEW_ORIGIN??'http://127.0.0.1:5201';
const out=path.resolve(process.env.CHARACTER_MATERIAL_EVIDENCE_DIR??'/tmp/how-character-materials');
assert.ok(out!==path.resolve(root)&&!out.startsWith(path.resolve(root)+path.sep));
const report={status:'running',visualReview:'pending',frames:[],errors:[],warnings:[],
  revision:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
  workingDiffSha256:createHash('sha256').update(execFileSync('git',['diff','--binary','HEAD'],{cwd:root})).digest('hex'),
  limits:['This isolated diagnostic uses the public KayKit GLB. Actual J01 evidence is captured separately with its local asset.',
    'Left: source material. Right: shared character surfaces. Both preserve the source shape and use the same clip and lighting sample.',
    'Shared interior lighting is tested without a room shell or postprocessing. This isolates the material and does not replace main-game frames.',
    'Software WebGL is not physical mobile performance evidence.']};
let server,browser,log='';
await fs.mkdir(out,{recursive:true});
try{
  if(!process.env.HOW_MATERIAL_REVIEW_ORIGIN){
    const url=new URL(origin);
    server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host',url.hostname,'--port',url.port,'--strictPort'],{cwd:root,stdio:['ignore','pipe','pipe']});
    for(const stream of [server.stdout,server.stderr])stream.on('data',b=>log=(log+b).slice(-30000));
  }
  let ready=false;
  for(let i=0;i<100;i++){
    try{if((await fetch(origin)).ok){ready=true;break;}}catch{}
    if(server?.exitCode!=null)throw Error(log);
    await delay(200);
  }
  assert.ok(ready,'Vite is ready');
  browser=await chromium.launch({headless:true,executablePath:process.env.HOW_BROWSER_EXECUTABLE??'/tmp/chromium',
    args:['--no-sandbox','--disable-dev-shm-usage','--ignore-gpu-blocklist','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  report.browser=browser.version();
  const page=await browser.newPage({viewport:{width:1100,height:760},deviceScaleFactor:1});
  page.on('pageerror',e=>report.errors.push(String(e)));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());else if(m.type()==='warning')report.warnings.push(m.text());});
  await page.route('**/__character-material-review',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><title>Character material verification</title><style>html,body{margin:0;background:#8c9692}canvas{display:block}</style>'}));
  await page.goto(origin+'/__character-material-review');
  report.setup=await page.evaluate(async()=>{
    const {THREE,GLTFLoader,clone,Resources,applyCharacterSurfaces,createCharacterSurfaceDebug,
      createInteriorMaterials,createInteriorLighting,createSkySample,sampleSkyLight}=await import('/tools/verification/character-material-fixture.ts');
    const resources=new Resources(),roomResources=new Resources();
    const loader=new GLTFLoader();
    const [player,motion]=await Promise.all([loader.loadAsync('/assets/characters/player.glb'),loader.loadAsync('/assets/characters/motions.glb')]);
    const owned=new Set();
    for(const gltf of [player,motion])gltf.scene.traverse(object=>{
      if(!object.isMesh)return;
      owned.add(object.geometry);
      for(const material of Array.isArray(object.material)?object.material:[object.material]){
        owned.add(material);for(const value of Object.values(material))if(value?.isTexture)owned.add(value);
      }
    });
    for(const resource of owned)resources.own(resource);
    const scene=new THREE.Scene();scene.background=new THREE.Color('#8c9692');
    const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
    renderer.setSize(1100,760);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
    document.body.append(renderer.domElement);
    const lighting=createInteriorLighting(scene,new THREE.Vector3(0,2,3));
    const sky=createSkySample();sampleSkyLight(sky,14,.1,0);lighting.setSky(sky,14);renderer.toneMappingExposure=lighting.exposure;
    const original=clone(player.scene),current=clone(player.scene);
    const left=new THREE.Group(),right=new THREE.Group();left.position.x=-.85;right.position.x=.85;
    left.add(original);right.add(current);scene.add(left,right);
    const clip=motion.animations.find(clip=>clip.name==='Idle_A');if(!clip)throw Error('Missing actual idle clip');
    const mixers=[original,current].map(actor=>{const mixer=new THREE.AnimationMixer(actor);mixer.clipAction(clip).play();mixer.setTime(.15);return mixer;});
    const summary=applyCharacterSurfaces(resources,current,'kaykit');
    for(const actor of [original,current])actor.traverse(mesh=>{
      if(mesh.isMesh)mesh.castShadow=mesh.receiveShadow=true;
      if(mesh.isSkinnedMesh)resources.own(mesh.skeleton);
    });
    const floor=new THREE.Mesh(resources.own(new THREE.PlaneGeometry(12,12)),resources.material('#a8ada4',1));
    floor.rotation.x=-Math.PI/2;floor.position.y=-.004;floor.receiveShadow=true;scene.add(floor);
    const camera=new THREE.PerspectiveCamera(32,1100/760,.05,30);camera.position.set(0,1.65,5.9);camera.lookAt(0,1.0,0);
    const room=createInteriorMaterials(roomResources);room.bind(current);
    const before=new Map();current.traverse(mesh=>{if(mesh.isMesh)before.set(mesh,mesh.material);});
    const debug=createCharacterSurfaceDebug(resources,current);
    function capture(mode='final',hour=14,far=false,seconds=.15){
      debug.set(mode);sampleSkyLight(sky,hour,.1,0);lighting.setSky(sky,hour);renderer.toneMappingExposure=lighting.exposure;
      camera.position.set(0,far?2.4:1.65,far?10.8:5.9);camera.lookAt(0,1.0,0);
      mixers.forEach(mixer=>mixer.setTime(seconds));scene.updateMatrixWorld(true);renderer.render(scene,camera);
      const gl=renderer.getContext(),info=renderer.info;
      return {image:renderer.domElement.toDataURL('image/png'),mode,hour,far,seconds,
        glError:gl.getError(),lost:gl.isContextLost(),drawCalls:info.render.calls,triangles:info.render.triangles,
        memory:{...info.memory},programs:info.programs.length,lighting:lighting.stats(),resources:resources.stats(),room:room.stats()};
    }
    function dispose(){
      debug.dispose();let restored=true;for(const [mesh,material]of before)restored&&=mesh.material===material;
      room.dispose();lighting.dispose();mixers.forEach(m=>m.stopAllAction());scene.clear();
      roomResources.dispose();resources.dispose();renderer.renderLists.dispose();
      const after={memory:{...renderer.info.memory},resources:resources.stats(),room:roomResources.stats(),debugRestored:restored};
      renderer.dispose();renderer.domElement.remove();return after;
    }
    window.__CHARACTER_MATERIAL_TEST__={capture,dispose};
    return {model:'KayKit R3',summary,room:room.stats(),renderer:renderer.getContext().getParameter(renderer.getContext().RENDERER)};
  });
  for(const spec of [
    ['paired-day','final',14,false,.15],['identity','identity',14,false,.15],['albedo','albedo',14,false,.15],
    ['roughness','roughness',14,false,.15],['normal','normal',14,false,.15],['paired-night','final',22,false,.15],
    ['paired-far','final',14,true,.15],['paired-idle-next','final',14,false,.65],
  ]){
    const [name,...args]=spec;const frame=await page.evaluate(args=>window.__CHARACTER_MATERIAL_TEST__.capture(...args),args);
    assert.equal(frame.glError,0);assert.equal(frame.lost,false);assert.ok(frame.drawCalls>0&&frame.triangles>0);
    const {image,...stats}=frame;await fs.writeFile(path.join(out,name+'.png'),Buffer.from(image.split(',')[1],'base64'));
    report.frames.push({name,...stats});console.log('MATERIAL_FRAME',name);
  }
  report.disposal=await page.evaluate(()=>window.__CHARACTER_MATERIAL_TEST__.dispose());
  assert.equal(report.disposal.debugRestored,true);assert.equal(report.disposal.resources.extras,0);assert.equal(report.disposal.room.extras,0);
  assert.deepEqual(report.errors,[]);report.status='passed';console.log(JSON.stringify({status:report.status,frames:report.frames.length,disposal:report.disposal}));
}catch(error){report.status='failed';report.failure=String(error.stack??error);console.error(error);process.exitCode=1;}
finally{await browser?.close().catch(()=>{});server?.kill('SIGTERM');await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));await fs.writeFile(path.join(out,'vite.log'),log);}
