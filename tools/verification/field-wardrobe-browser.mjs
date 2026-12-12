/** Deterministic J01 fitting at game scale, using production mounting and lighting. */
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';

const out=path.resolve(process.env.WARDROBE_EVIDENCE??'.cache/field-wardrobe');
await mkdir(out,{recursive:true});
const server=process.env.HOW_ORIGIN?null:await createServer({server:{host:'127.0.0.1',port:5292,strictPort:true}});await server?.listen();
const browser=await chromium.launch({executablePath:process.env.HOW_BROWSER_EXECUTABLE||undefined,
  args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[];
try{
  const page=await browser.newPage({viewport:{width:720,height:900}});
  page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text().slice(0,300));}});
  page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/field-fitting',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset=utf-8><body></body>'}));
  await page.goto((process.env.HOW_ORIGIN||'http://127.0.0.1:5292')+'/field-fitting');
  await page.evaluate(async()=>{
    const {THREE:T,GLTFLoader,Resources,createCharacterSurfaceDebug,loadReviewPlayer,applyCharacterSurfaces,
      createInteriorLighting,createSkySample,sampleSkyLight}=await import('/tools/verification/character-material-fixture.ts');
    const {ownReviewModel}=await import('/tools/verification/character-review-fixture.ts');
    const {createCharacters}=await import('/src/scene/characters.ts');
    const {Models}=await import('/src/scene/models.ts');
    const {createStarterState}=await import('/src/domain/state.ts');
    const {weatherConditions}=await import('/src/domain/weather.ts');
    const conditions=(sample,raining=false)=>weatherConditions({...sample,weather:{...sample.weather,auto:false,kind:raining?'rain':'sunny'}});
    const {changeWardrobe}=await import('/src/domain/wardrobe.ts');
    const {createFittingRig}=await import('/sandbox/j01-wardrobe/stage-rig.ts');
    const r=new Resources(),loader=new GLTFLoader(),models=new Models(r);
    const player=await loadReviewPlayer(r,loader);
    applyCharacterSurfaces(r,player.scene,'j01');
    models.templates.set('j01',player.scene);models.animations.set('j01',player.animations);
    await Promise.all(['player','visitor','axe','motions','field-pack','field-scarf','j01-wardrobe'].map(async name=>{
      const gltf=await loader.loadAsync('/assets/characters/'+name+'.glb');
      ownReviewModel(r,gltf.scene);
      const id=name==='player'?'ranger':name;
      models.templates.set(id,gltf.scene);models.animations.set(id,gltf.animations);
    }));
    const actor=createCharacters(r,models,[],new Map(),()=>undefined),state=createStarterState([]);
    const scene=new T.Scene(),character=actor.player;scene.background=new T.Color('#c4ccba');
    scene.add(character,actor.apparel.root);
    const body=character.getObjectByName('J01 林工').children[0],skin=body.getObjectByProperty('isSkinnedMesh',true);
    const {createFootContactAnchors}=await import('/src/scene/lighting/foot-contact-anchors.ts');
    const anchors=createFootContactAnchors(body,{idPrefix:'player',toePrefix:'ball'});
    const rig=createFittingRig(character,body,player.animations,skin);
    const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
    renderer.setSize(720,900);renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
    document.body.append(renderer.domElement);
    const lighting=createInteriorLighting(scene,new T.Vector3(-2,2,1));
    const sky=createSkySample();sampleSkyLight(sky,14,.1,0);lighting.setSky(sky,14);renderer.toneMappingExposure=lighting.exposure;
    const floor=new T.Mesh(r.own(new T.PlaneGeometry(36,36)),r.material('#9fa891',1));
    floor.rotation.x=-Math.PI/2;floor.position.y=-.004;floor.receiveShadow=true;scene.add(floor);
    const camera=new T.PerspectiveCamera(31,.8,.05,60);
    const debug=createCharacterSurfaceDebug(r,character);
    const {clockBoundary}=await import('/src/domain/affix-clock.ts');
    const {riverX}=await import('/src/world/river.ts');
    let last='';
    window.fit=({style,angle=0,mode='final',pose='stand',phase=.25,dist=5.05,center=1.20,elevation=.1,intents=[],event=null})=>{
      debug.set('final');
      if(style!==last||intents.length){
        const change=intent=>{state.inventory=changeWardrobe(state.inventory,intent).inventory;};
        if(style!==last)change({kind:'outfit',style});
        for(const intent of intents)change(intent);
        last=style;actor.update(state,false,.1);actor.present(.1,false,false);
      }
      character.position.set(0,0,0);character.rotation.y=angle-1.57;
      rig.sample(0,pose,phase,false,anchors.update,null);
      camera.position.set(-dist*Math.cos(elevation),center+dist*Math.sin(elevation),0);camera.lookAt(0,center,0);
      debug.set(mode);scene.updateMatrixWorld(true);
      if(event){
        const fx=actor.apparel,threshold=clockBoundary(event,0,true)??1;
        const sample={...state,time:threshold-.1,player:{...state.player,x:-10,z:0,moving:false}};
        fx.suspend();fx.update(sample,100,false,conditions(sample,event==='weather.rain-stops'),false,.003);
        sample.player.moving=event==='player.walk-start';
        if(event==='place.riverside')sample.player.x=riverX(0);
        sample.time+=.2;
        fx.update(sample,.58,false,conditions(sample),false,.003);
      }
      renderer.render(scene,camera);
      const gl=renderer.getContext(),info=renderer.info;
      return {image:renderer.domElement.toDataURL('image/png'),gl:gl.getError(),calls:info.render.calls,
        triangles:info.render.triangles,memory:{...info.memory},effects:actor.apparel.stats(),active:actor.stats().localPlayer.outfit};
    };
    window.clearEffects=()=>{actor.apparel.suspend();actor.apparel.update(state,100,false,conditions(state),false,.003);};
    window.finish=()=>{debug.dispose();rig.dispose();actor.dispose();lighting.dispose();scene.clear();models.clear();r.dispose();renderer.dispose();};
  });
  const frames=[];
  const capture=async(name,opts)=>{
    const {image,...stats}=await page.evaluate(opts=>window.fit(opts),opts);
    assert.equal(stats.gl,0);assert.ok(stats.active);assert.equal(Object.keys(stats.active.worn).length,opts.style==='starter'?0:8);
    frames.push({name,...opts,...stats});
    await writeFile(path.join(out,name+'.png'),Buffer.from(image.split(',')[1],'base64'));
    console.log(name,stats.calls,stats.triangles);
  };
  const sets=['starter','yard','town','trail'];
  for(const style of sets)await capture(style,{style,angle:.32});
  for(const style of sets.slice(1)){
    await capture(style+'-back',{style,angle:2.86});
    await capture(style+'-detail',{style,angle:-.18,dist:1.90,center:1.51,elevation:.05});
    await capture(style+'-walk',{style,angle:1.3,pose:'walk'});
    await capture(style+'-reach',{style,pose:'reach',angle:-.35});
    await capture(style+'-squat',{style,pose:'squat',angle:.6,center:1.05});
  }
  const natives=await page.evaluate(async()=>{
    const {customizableById,canPrint}=await import('/src/content/garments.ts');
    return [...customizableById.values()].filter(g=>g.style==='starter').map(g=>({
      key:g.definitionId,instanceId:g.definitionId==='apparel.field-shirt'?'box-apparel.field-shirt':'starter-wear-'+g.definitionId.split('.').at(-1),
      print:canPrint(g.slot,g.style),
    }));
  });
  for(const [i,item] of natives.entries()){
    if(item.key==='apparel.field-shirt')await capture('field-shirt',{style:'starter',angle:.26,intents:[{kind:'take',definitionId:item.key}]});
    const side=item.key.includes('pack')?2.9:.26;
    const before=await page.evaluate(angle=>window.fit({style:'starter',angle}).image,side);
    const after=await page.evaluate(({item,side})=>window.fit({style:'starter',angle:side,
      intents:[{kind:'dye',instanceId:item.instanceId,dye:'berry'}]}).image,{item,side});
    if(before===after)errors.push(item.key+' failed the visible dye check');
    console.log(item.key,before===after?'unchanged':'dyed');
    await page.evaluate(item=>window.fit({style:'starter',angle:.26,intents:[{kind:'dye',instanceId:item.instanceId,dye:'original'}]}),item);
  }
  await capture('field-printed',{style:'starter',angle:.28,intents:natives.filter(n=>n.key!=='apparel.starter-work-shirt')
    .map((n,i)=>({kind:'dye',instanceId:n.instanceId,dye:['ink','charcoal','ink','rust','ash','honey','honey','pine'][i]}))
    .concat([{kind:'print',instanceId:'box-apparel.field-shirt',print:'check'}])});
  await capture('native-red',{style:'starter',angle:.24,intents:[{kind:'take',definitionId:'apparel.field-shirt'},
    {kind:'dye',instanceId:'box-apparel.field-shirt',dye:'berry'}]});
  await capture('starter-back',{style:'starter',angle:2.85,intents:[{kind:'outfit',style:'starter'},
    ...natives.filter(n=>n.key!=='apparel.field-shirt').map(n=>({kind:'dye',instanceId:n.instanceId,dye:'original'}))]});
  await capture('starter-walk',{style:'starter',angle:1.36,pose:'walk'});
  await capture('starter-detail',{style:'starter',angle:-.18,dist:1.9,center:1.51});
  await capture('starter-print',{style:'starter',angle:.2,dist:2.36,center:1.56,
    intents:[{kind:'dye',instanceId:'starter-wear-starter-work-shirt',dye:'pine'},
      {kind:'print',instanceId:'starter-wear-starter-work-shirt',print:'check'}]});
  for(const [style,id,tag] of [['yard','player.walk-start','step'],['town','time.dusk','evening'],['trail','weather.rain-stops','after-rain'],['trail','time.dawn','dawn'],['trail','place.riverside','river']]){
    await capture('effect-'+tag,{style,angle:.2,center:1.31,dist:5.55,event:id});
    assert.ok(frames.at(-1).effects?.length,'fired: '+id);
  }
  await page.evaluate(()=>window.clearEffects());
  for(const [style,print,dye] of [['yard','check','berry'],['town','pin','ink'],['trail','chevron','lake']]){
    const instanceId='box-apparel.'+style+'-top';
    await capture(style+'-print',{style,angle:.2,dist:2.36,center:1.56,intents:[{kind:'print',instanceId,print},{kind:'dye',instanceId,dye}]});
  }
  for(const mode of ['albedo','identity','normal','roughness'])await capture('diag-'+mode,{style:'trail',mode,dist:2,center:1.55});
  await capture('mixed',{style:'town',angle:.38,intents:['yard-head','trail-legs','yard-back','trail-feet','yard-neck'].map(k=>({kind:'take',definitionId:'apparel.'+k})).concat({kind:'dye',instanceId:'box-apparel.town-top',dye:'berry'})});
  await page.evaluate(()=>window.finish());
  await writeFile(path.join(out,'wardrobe.json'),JSON.stringify({frames,errors},null,2));
  assert.deepEqual(errors,[]);
}finally{await browser.close();await server?.close();}
