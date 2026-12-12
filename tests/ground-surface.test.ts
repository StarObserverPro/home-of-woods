import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Resources} from '../src/scene/resources.ts';
import {groundDetailData,groundDetailTexture} from '../src/scene/ground-detail-texture.ts';
import {applyGroundSurface,createStoneSurface,groundSurfaceStats,setGroundDebugMode} from '../src/scene/ground-surface.ts';
import {createExpeditionGroundMaterial,createGroundMaterial} from '../src/scene/ground-material.ts';
import {createExpeditionLayout} from '../src/world/forest-expedition.ts';
import {paintSceneryTrails} from '../src/scene/trail-material.js';
import {createExpeditionVegetation} from '../src/scene/expedition-vegetation.ts';

test('surface fields are reproducible, varied and periodic across the texture seam',()=>{
  const size=128,data=groundDetailData(size),again=groundDetailData(size);
  assert.deepEqual(data,again);assert.notDeepEqual(data,groundDetailData(size,9817));
  for(let channel=0;channel<4;channel++){
    const values=new Set<number>();let edge=0,interior=0;
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const current=data[(y*size+x)*4+channel];values.add(current);
      const delta=Math.abs(current-data[(y*size+(x+1)%size)*4+channel]);
      if(x===size-1)edge+=delta;else interior+=delta;
    }
    assert.ok(values.size>100,'Each physical field has a useful range');
    assert.ok(edge/size<interior/(size*(size-1))*2.5+1,'Wrap seam must not become a ridge');
  }
});

test('ground and stone share one linear mipmapped tile per scene and release their live diagnostics',()=>{
  const before=groundSurfaceStats().materials,a=new Resources(),b=new Resources();
  const terrain=applyGroundSurface(a.own(new THREE.MeshStandardMaterial()),a),stone=createStoneSurface(a);
  assert.equal(applyGroundSurface(terrain,a),terrain);
  assert.equal(groundDetailTexture(a),groundDetailTexture(a));
  assert.notEqual(groundDetailTexture(a),groundDetailTexture(b));
  assert.equal(groundDetailTexture(a).colorSpace,THREE.NoColorSpace);
  assert.equal(groundDetailTexture(a).minFilter,THREE.LinearMipmapLinearFilter);
  assert.equal(groundSurfaceStats().materials,before+2);
  let released=0;groundDetailTexture(a).addEventListener('dispose',()=>released++);
  stone.dispose();assert.equal(groundSurfaceStats().materials,before+1);
  a.dispose();a.dispose();b.dispose();
  assert.equal(released,1);assert.equal(groundSurfaceStats().materials,before);
});

test('meadow pigment has continuous color patches and litter retains finite silhouettes',()=>{
  const data=groundDetailData(128),count=data.length/4;
  for(const channel of [2,3]){
    let empty=0,marked=0,sumR=0,sumC=0,sumRR=0,sumCC=0,sumRC=0;
    for(let i=0;i<count;i++){
      const r=data[i*4]/255,c=data[i*4+channel]/255;
      if(c<.005)empty++;if(c>.15)marked++;
      sumR+=r;sumC+=c;sumRR+=r*r;sumCC+=c*c;sumRC+=r*c;
    }
    const correlation=(sumRC-sumR*sumC/count)/Math.sqrt((sumRR-sumR*sumR/count)*(sumCC-sumC*sumC/count));
    if(channel===2){
      assert.ok(marked/count>.68&&empty/count<.1,'Meadow color extends between the modeled blades');
      assert.ok(sumCC/count-(sumC/count)**2>.009,'Pigment variation remains visible across the patch');
    }else assert.ok(empty/count>.42&&marked/count>.035,'Litter leaves space for the surrounding ground');
    assert.ok(Math.abs(correlation)<.23,'Organic pigment has a distribution independent of earth relief');
  }
});

test('grass, litter and compacted path receive color and keep their geometric normals',()=>{
  const owner=new Resources();
  try{
    const material=createGroundMaterial(owner);
    const shader={vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader,uniforms:{}};
    material.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms,{} as THREE.WebGLRenderer);
    const source=shader.fragmentShader;
    assert.match(source,/bareMineral=1\.-smoothstep\(0\.,\.02,grass\+litter\+roadCoverage\)/);
    assert.match(source,/aggregateVisibility\)\*bareMineral/);
    assert.match(source,/earthColor=mix\(earthColor,mineral/);
    assert.match(source,/grassColor=mix\(meadowColor/);
    assert.doesNotMatch(source,/organicHeight|grassRelief|grassBlade|roadGravelRelief|pathHeight/);
  }finally{owner.dispose();}
});

test('pure stone compilation excludes road and organic inputs',()=>{
  const owner=new Resources(),stone=createStoneSurface(owner);
  const shader={vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader,uniforms:{}};
  stone.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms,{} as THREE.WebGLRenderer);
  assert.ok(!shader.fragmentShader.includes('roadField=')&&!shader.fragmentShader.includes('coverField='));
  assert.ok(!shader.fragmentShader.includes('surfaceFields('),'Pure stone keeps only its two G triplanar fields');
  assert.ok(!shader.vertexShader.includes('attribute vec3 surfaceCover'));
  assert.equal(stone.userData.groundSurface.textureFetches,6);owner.dispose();
});

test('contact stone uses terrain-relative height and the shared cover field without changing opacity or ambient light',()=>{
  const owner=new Resources(),before=groundSurfaceStats().contactTextures;
  const heights=owner.own(new THREE.DataTexture(new Uint16Array(4),2,2,THREE.RedFormat,THREE.HalfFloatType));
  const stone=applyGroundSurface(owner.own(new THREE.MeshStandardMaterial()),owner,{kind:'stone',contactTexture:heights});
  const shader={vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader,uniforms:{}};
  stone.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms,{} as THREE.WebGLRenderer);
  assert.equal((shader.uniforms as Record<string,{value:unknown}>).uRockContactHeight.value,heights);
  assert.match(shader.vertexShader,/vSurfaceWorld\.xz-rockContactBounds\.xy/);
  assert.match(shader.vertexShader,/modelMatrix\*instanceMatrix\[3\]/);
  assert.match(shader.fragmentShader,/vSurfaceWorld\.y-contactGround/);
  assert.match(shader.fragmentShader,/surfaceColor=mix\(surfaceColor,contactColor/);
  assert.ok(!shader.fragmentShader.includes('reflectedLight.indirectDiffuse*='),'Material transition is not a second ambient shadow');
  assert.ok(!shader.fragmentShader.includes('diffuseColor.a*=')&&!stone.transparent,'A rock remains an opaque solid');
  assert.equal(stone.userData.groundSurface.textureFetches,8);
  assert.equal(groundSurfaceStats().contactTextures,before+1);
  setGroundDebugMode('contact');assert.equal(groundSurfaceStats().mode,'contact');
  setGroundDebugMode('contact-off');assert.equal(groundSurfaceStats().mode,'contact-off');
  setGroundDebugMode('final');owner.dispose();assert.equal(groundSurfaceStats().contactTextures,before);
});

test('painted scenery trails feed the shared surface response and keep separate shader cache keys',()=>{
  const owner=new Resources(),ground=paintSceneryTrails(createGroundMaterial(owner)),stone=createStoneSurface(owner);
  const shader={vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader,uniforms:{}};
  ground.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms,{} as THREE.WebGLRenderer);
  assert.equal(ground.userData.groundSurface.textureFetches,10);
  const source=shader.fragmentShader;
  const main=source.indexOf('groundCover(vGroundXZ)'),junction=source.indexOf('sceneryTrail(vGroundXZ)');
  assert.ok(main>=0&&junction>main&&source.indexOf('groundCut(edgeScore)')>junction,
    'Main and side routes are resolved before cutting the shared material silhouette');
  assert.doesNotMatch(source,/groundSurfaceCover\s*\*=|diffuseColor\.rgb\s*=\s*sceneryTrail/,
    'A junction cannot suppress cover twice or repaint the substrate');
  assert.notEqual(ground.customProgramCacheKey(),stone.customProgramCacheKey());
  setGroundDebugMode('roughness');assert.equal(groundSurfaceStats().mode,'roughness');
  setGroundDebugMode('final');owner.dispose();
});

test('woodland paths cut the same turf profile per fragment without vertex-painted route masks',()=>{
  const owner=new Resources();
  try{
    const keys=new Set<string>();
    for(const id of ['upper','mixed','lower'] as const){
      const material=createExpeditionGroundMaterial(owner,createExpeditionLayout(id));
      const shader={vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader,uniforms:{}};
      material.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms,{} as THREE.WebGLRenderer);
      assert.doesNotMatch(shader.vertexShader,/attribute \w+ surface(Road|Route)/);
      const source=shader.fragmentShader,project=source.indexOf('expeditionGround(vGroundXZ)');
      assert.ok(project>=0&&source.indexOf('groundCut(edgeScore)')>project);
      assert.match(source,/fwidth\(score\)/,'Only the current pixel footprint softens the cut');
      assert.equal(material.userData.groundSurface.textureFetches,10);
      keys.add(material.customProgramCacheKey());
    }
    assert.equal(keys.size,3,'Map-specific route programs cannot alias each other');
  }finally{owner.dispose();}
});

test('leaving forest features keeps a live ground tile and releases an unshared tile',()=>{
  const owner=new Resources(),terrain=createGroundMaterial(owner),texture=groundDetailTexture(owner);
  const vegetation=createExpeditionVegetation(owner);
  vegetation.createFeature({id:'stone',kind:'moss-rock',x:0,y:0,z:0});
  let released=0;texture.addEventListener('dispose',()=>released++);
  vegetation.dispose();assert.equal(released,0);assert.equal(groundDetailTexture(owner),texture);
  owner.releaseOwned(terrain);assert.equal(released,1);assert.equal(owner.stats().extras,0);owner.dispose();
  const another=new Resources(),features=createExpeditionVegetation(another);
  features.createFeature({id:'stone',kind:'moss-rock',x:0,y:0,z:0});
  features.dispose();assert.equal(another.stats().extras,0);another.dispose();
});
