import * as THREE from 'three';
import {OCCLUSION as C} from '../../content/occlusion.ts';
import type {CanopyField,OcclusionVolume} from '../../world/occlusion.ts';
import type {Resources} from '../resources.ts';
import {bakeLocalOcclusion} from '../../world/local-occlusion-field.ts';
import type {LocalOcclusionField} from '../../world/local-occlusion-field.ts';
import {SHADOW_PROFILES} from '../../content/shadows.ts';
import type {CharacterContactPatch} from './character-contact-shadows.ts';

const contactBudget=SHADOW_PROFILES.character.maxFeet;
const finiteVector=(v:THREE.Vector3)=>Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z);

/** Screen footprint in CSS pixels; projection matrix includes lens, zoom and view offsets. */
export function occlusionFootprintPixels(camera:THREE.Camera,viewportHeight:number,viewDepth:number,footprint:number=C.detailFootprint){
  const scale=Math.abs(camera.projectionMatrix.elements[5])*viewportHeight*.5;
  if(!Number.isFinite(scale)||scale<=0||!Number.isFinite(viewDepth))return 0;
  if((camera as THREE.OrthographicCamera).isOrthographicCamera)return footprint*scale;
  if((camera as THREE.PerspectiveCamera).isPerspectiveCamera)return footprint*scale/Math.max(.001,Math.abs(viewDepth));
  return 0;
}

/** Shared, world-anchored ambient attenuation. No framebuffer pass or extra draws. */
export function createAmbientOcclusion(resources:Resources){
  const count=C.maxVolumes;
  function localTexture(field:LocalOcclusionField){
    const tex=resources.own(new THREE.Data3DTexture(field.data,...field.size));
    tex.format=THREE.RGFormat;tex.minFilter=tex.magFilter=THREE.LinearFilter;
    tex.wrapS=tex.wrapT=tex.wrapR=THREE.ClampToEdgeWrapping;tex.unpackAlignment=1;tex.generateMipmaps=false;tex.needsUpdate=true;return tex;
  }
  let localField=bakeLocalOcclusion([]),localBakeMs=0,local=localTexture(localField);
  function texture(field?:CanopyField){
    const tex=resources.own(new THREE.DataTexture(field?.data??new Uint8Array([0,0,255,255]),field?.size??1,field?.size??1,THREE.RGBAFormat));
    tex.minFilter=tex.magFilter=THREE.LinearFilter;tex.wrapS=tex.wrapT=THREE.ClampToEdgeWrapping;tex.generateMipmaps=false;tex.colorSpace=THREE.NoColorSpace;tex.needsUpdate=true;return tex;
  }
  const core=texture(),outer=texture();
  const uniforms={howAOEnabled:{value:1},howAOVolumeCount:{value:0},howAOBroadCount:{value:0},howAOMin:{value:new THREE.Vector3()},howAOMax:{value:new THREE.Vector3()},howAOLocal:{value:local},howAOGrid:{value:new THREE.Vector3(1,1,1)},howAONight:{value:0},howAOCore:{value:core},howAOOuter:{value:outer},howAOCoreBounds:{value:new THREE.Vector4(-150,-150,300,300)},howAOOuterBounds:{value:new THREE.Vector4(-750,-750,1500,1500)},howAOFieldEnabled:{value:0}};
  const viewUniforms={howAOProjection:{value:new THREE.Vector2()},howAOContactCount:{value:0},
    howAOContactCenters:{value:Array.from({length:contactBudget},()=>new THREE.Vector3())},
    howAOContactNormals:{value:Array.from({length:contactBudget},()=>new THREE.Vector3(0,1,0))},
    howAOContactTangents:{value:Array.from({length:contactBudget},()=>new THREE.Vector3(0,0,1))},
    howAOContactShape:{value:Array.from({length:contactBudget},()=>new THREE.Vector4())}};
  let volumes:readonly OcclusionVolume[]=[],coreField:CanopyField|undefined,outerField:CanopyField|undefined,updates=0,disposed=false;
  const materials=new Map<THREE.Material,{compile:THREE.Material['onBeforeCompile'];key:THREE.Material['customProgramCacheKey'];installed:THREE.Material['onBeforeCompile'];onDispose:()=>void}>();
  // Streamed action trees own temporary materials; their disposal must also release our references.
  function releaseMaterial(material:THREE.Material){
    const old=materials.get(material);if(!old)return;
    material.removeEventListener('dispose',old.onDispose);
    if(material.onBeforeCompile===old.installed){material.onBeforeCompile=old.compile;material.customProgramCacheKey=old.key;material.needsUpdate=true;}
    materials.delete(material);
  }
  const fragment=`
    varying vec3 vHowAOPosition;
    uniform float howAOEnabled,howAONight,howAOFieldEnabled;
    uniform int howAOVolumeCount,howAOBroadCount;
    uniform vec3 howAOMin,howAOMax;
    uniform highp sampler3D howAOLocal;
    uniform vec3 howAOGrid;
    uniform sampler2D howAOCore,howAOOuter;
    uniform vec4 howAOCoreBounds,howAOOuterBounds;
    uniform vec2 howAOProjection;
    uniform int howAOContactCount;
    uniform vec3 howAOContactCenters[${contactBudget}],howAOContactNormals[${contactBudget}],howAOContactTangents[${contactBudget}];
    uniform vec4 howAOContactShape[${contactBudget}];
    float howDetailVisibility(vec3 viewPosition){
      // Old independent sandboxes retain their original distance behavior until opted in.
      if(howAOProjection.x<.5)return 1.-smoothstep(${C.nearFull.toFixed(1)},${C.nearEnd.toFixed(1)},length(viewPosition));
      float pixels=${C.detailFootprint}*howAOProjection.y;
      if(howAOProjection.x<1.5)pixels/=max(.001,abs(viewPosition.z));
      return smoothstep(${C.detailMinPixels.toFixed(1)},${C.detailFullPixels.toFixed(1)},pixels);
    }
    float howCharacterContact(vec3 p,vec3 normal){
      float contact=0.;
      for(int i=0;i<${contactBudget};i++){
        if(i>=howAOContactCount)break;
        vec3 n=howAOContactNormals[i],t=howAOContactTangents[i],d=p-howAOContactCenters[i];
        vec4 shape=howAOContactShape[i];
        if(any(greaterThan(abs(d),vec3(max(shape.x,shape.y)+shape.w))))continue;
        vec2 footprint=vec2(dot(d,cross(n,t))/shape.x,dot(d,t)/shape.y);
        float radial=1.-smoothstep(.35,1.,length(footprint));
        float plane=1.-smoothstep(shape.w*.2,shape.w,abs(dot(d,n)));
        float facing=smoothstep(.35,.85,dot(normal,n));
        // Overlapping feet use the stronger footprint, never an accumulating dark disk.
        contact=max(contact,shape.z*radial*plane*facing);
      }
      return contact;
    }
    float howCanopyAO(vec3 p){
      if(howAOFieldEnabled<.5)return 0.;
      vec2 co=(p.xz-howAOCoreBounds.xy)/howAOCoreBounds.zw;
      vec2 ou=(p.xz-howAOOuterBounds.xy)/howAOOuterBounds.zw;
      if(any(lessThan(ou,vec2(0.)))||any(greaterThan(ou,vec2(1.))))return 0.;
      vec4 f=texture2D(howAOOuter,ou);
      if(all(greaterThanEqual(co,vec2(0.)))&&all(lessThanEqual(co,vec2(1.)))){
        float edge=min(min(co.x,1.-co.x),min(co.y,1.-co.y));
        f=mix(f,texture2D(howAOCore,co),smoothstep(0.,.025,edge));
      }
      float base=${C.heightMin.toFixed(1)}+f.g*${C.heightRange.toFixed(1)};
      float canopy=max(3.,f.b*${C.canopyHeightRange.toFixed(1)});
      float below=1.-smoothstep(base+1.0,base+canopy*.9,p.y);
      return f.r*below*${C.forestStrength};
    }
  `;
  function bindMaterial(material:THREE.Material){
    if(disposed||!(material instanceof THREE.MeshStandardMaterial)||material.userData.skipAmbientOcclusion)return;
    // Existing weather/enchantment wrappers retain this key when carrying our hook forward.
    if(materials.has(material)||material.customProgramCacheKey().includes(':how-ao-v1'))return;
    const compile=material.onBeforeCompile,key=material.customProgramCacheKey,oldKey=key.call(material);
    const installed:THREE.Material['onBeforeCompile']=function(this:THREE.Material,shader,renderer){
      compile.call(this,shader,renderer);Object.assign(shader.uniforms,uniforms,viewUniforms);
      if(!shader.vertexShader.includes('#include <project_vertex>')||!shader.fragmentShader.includes('#include <aomap_fragment>'))throw new Error(`Ambient occlusion shader anchors missing: ${material.name}`);
      shader.vertexShader='varying vec3 vHowAOPosition;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
        vec4 howAOWorld=vec4(transformed,1.);
        #ifdef USE_BATCHING
          howAOWorld=batchingMatrix*howAOWorld;
        #endif
        #ifdef USE_INSTANCING
          howAOWorld=instanceMatrix*howAOWorld;
        #endif
        vHowAOPosition=(modelMatrix*howAOWorld).xyz;`);
      shader.fragmentShader=fragment+'\n'+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('#include <aomap_fragment>',`#include <aomap_fragment>
        if(howAOEnabled>.5){
          float howNear=howDetailVisibility(vViewPosition);
          float howBroad=0.,howDetail=0.;
          // One cached trilinear lookup replaces per-pixel traversal of every room/contact volume.
          if(howAOVolumeCount>0&&all(greaterThanEqual(vHowAOPosition,howAOMin))&&all(lessThanEqual(vHowAOPosition,howAOMax))){
            vec3 uv=(vHowAOPosition-howAOMin)/max(howAOMax-howAOMin,vec3(.001));
            vec2 shade=texture(howAOLocal,(uv*(howAOGrid-1.)+.5)/howAOGrid).rg;
            howBroad=shade.r;howDetail=shade.g;
          }
          vec3 howWN=inverseTransformDirection(normal,viewMatrix);
          float howPreset=${C.distantUnderside}*(1.-smoothstep(-.3,.65,howWN.y));
          float howOccluded=max(max(howBroad,howDetail*howNear),max(howCanopyAO(vHowAOPosition),howPreset));
          ${material.userData.standHorizon?'howOccluded=max(howOccluded,.68*smoothstep(.012,.72,vStandHorizon.r));':''}
          float howContact=howCharacterContact(vHowAOPosition,howWN);
          #ifdef HOW_NEAR_DETAIL
            howContact=max(howContact,howNearShade.r);
          #endif
          float howAmbient=max(${C.minimumAmbient},1.-howOccluded*mix(1.,.72,howAONight));
          // Overlapping near contacts share one term and the same ambient floor.
          howAmbient=max(${C.minimumAmbient},howAmbient*(1.-howContact*mix(1.,.72,howAONight)));
          reflectedLight.indirectDiffuse*=howAmbient;
          reflectedLight.indirectSpecular*=sqrt(howAmbient);
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect*=sqrt(howAmbient);
          #endif
        }`);
    };
    material.onBeforeCompile=installed;material.customProgramCacheKey=()=>`${oldKey}:how-ao-v1:projection-contact-v1`;
    const onDispose=()=>releaseMaterial(material);
    material.needsUpdate=true;materials.set(material,{compile,key,installed,onDispose});material.addEventListener('dispose',onDispose);
  }
  function visitMaterials(root:THREE.Object3D,visit:(material:THREE.Material)=>void){
    root.traverse(object=>{if(object instanceof THREE.Mesh)for(const m of Array.isArray(object.material)?object.material:[object.material])visit(m);});
  }
  function setVolumes(next:readonly OcclusionVolume[]){
    if(next.length>count)throw new Error(`Ambient occlusion volume budget exceeded: ${next.length}/${count}`);
    for(const v of next)if(![...v.center,...v.halfSize,v.yaw,v.softness,v.strength].every(Number.isFinite)||v.halfSize.some(n=>n<0)||v.softness<=0||v.strength<0||v.strength>1)throw new Error(`Invalid ambient occlusion volume: ${v.id}`);
    volumes=[...next.filter(v=>!v.detail),...next.filter(v=>v.detail)];
    uniforms.howAOVolumeCount.value=volumes.length;uniforms.howAOBroadCount.value=volumes.filter(v=>!v.detail).length;
    const start=performance.now();localField=bakeLocalOcclusion(volumes);localBakeMs=performance.now()-start;
    uniforms.howAOMin.value.fromArray(localField.min);uniforms.howAOMax.value.fromArray(localField.max);uniforms.howAOGrid.value.fromArray(localField.size);
    // GPU texture storage is immutable after upload. Replace ownership and the shared
    // uniform when a moved/removed item changes the grid dimensions; reuse otherwise.
    if(local.image.width!==localField.size[0]||local.image.height!==localField.size[1]||local.image.depth!==localField.size[2]){
      resources.releaseOwned(local);local=localTexture(localField);uniforms.howAOLocal.value=local;
    }else{local.image.data=localField.data;local.needsUpdate=true;}
    updates++;
  }
  function setCanopy(kind:'core'|'outer',field:CanopyField){
    const tex=kind==='core'?core:outer,b=field.bounds;tex.image={data:field.data,width:field.size,height:field.size};tex.needsUpdate=true;
    (kind==='core'?uniforms.howAOCoreBounds:uniforms.howAOOuterBounds).value.set(b.minX,b.minZ,b.maxX-b.minX,b.maxZ-b.minZ);
    if(kind==='core')coreField=field;else outerField=field;uniforms.howAOFieldEnabled.value=coreField&&outerField?1:0;
  }
  function updateCamera(camera:THREE.Camera,viewportHeight:number){
    if(disposed)return;
    const mode=(camera as THREE.PerspectiveCamera).isPerspectiveCamera?1:(camera as THREE.OrthographicCamera).isOrthographicCamera?2:0;
    const scale=Math.abs(camera.projectionMatrix.elements[5])*viewportHeight*.5;
    viewUniforms.howAOProjection.value.set(mode&&Number.isFinite(scale)&&scale>0?mode:0,Number.isFinite(scale)?Math.max(0,scale):0);
  }
  function setCharacterContacts(contacts:readonly CharacterContactPatch[]){
    if(disposed)return;
    if(contacts.length>contactBudget)throw new Error(`Character contact budget exceeded: ${contacts.length}/${contactBudget}`);
    let count=0;
    for(const contact of contacts){
      if(!finiteVector(contact.center)||!finiteVector(contact.normal)||!finiteVector(contact.tangent)
        ||!Number.isFinite(contact.radii.x)||!Number.isFinite(contact.radii.y)||!Number.isFinite(contact.strength)||!Number.isFinite(contact.receiverThickness)
        ||contact.radii.x<=0||contact.radii.y<=0||contact.receiverThickness<=0||contact.strength<=0)continue;
      viewUniforms.howAOContactCenters.value[count].copy(contact.center);
      viewUniforms.howAOContactNormals.value[count].copy(contact.normal);
      viewUniforms.howAOContactTangents.value[count].copy(contact.tangent);
      viewUniforms.howAOContactShape.value[count].set(contact.radii.x,contact.radii.y,Math.min(SHADOW_PROFILES.character.maxStrength,contact.strength),contact.receiverThickness);
      count++;
    }
    viewUniforms.howAOContactCount.value=count;
  }
  return {bind:(root:THREE.Object3D)=>visitMaterials(root,bindMaterial),
    unbind:(root:THREE.Object3D)=>visitMaterials(root,releaseMaterial),bindMaterial,setVolumes,setCanopy,updateCamera,setCharacterContacts,
    setEnabled(value:boolean){uniforms.howAOEnabled.value=value?1:0;},
    setNight(value:number){uniforms.howAONight.value=THREE.MathUtils.clamp(value,0,1);},
    stats(){return {version:C.version,enabled:!!uniforms.howAOEnabled.value,volumes:volumes.map(v=>v.id),regions:volumes.map(v=>({id:v.id,center:[...v.center],halfSize:[...v.halfSize],yaw:v.yaw,detail:v.detail})),volumeBudget:count,broadVolumes:uniforms.howAOBroadCount.value,spatialBounds:[uniforms.howAOMin.value.toArray(),uniforms.howAOMax.value.toArray()],updates,materials:materials.size,canopyFields:[coreField?.size??1,outerField?.size??1],localFieldSize:[...localField.size],localTextureBytes:localField.data.byteLength,lastLocalBakeMs:Math.round(localBakeMs*100)/100,textureBytes:localField.data.byteLength+(coreField?.data.byteLength??4)+(outerField?.data.byteLength??4),extraDrawCalls:0,extraRenderPasses:0,near:[C.nearFull,C.nearEnd],minimumAmbient:C.minimumAmbient,
      detailMode:viewUniforms.howAOProjection.value.x>0?'projected-footprint':'legacy-distance',detailPixelRange:[C.detailMinPixels,C.detailFullPixels],characterContacts:viewUniforms.howAOContactCount.value};},
    dispose(){if(disposed)return;disposed=true;viewUniforms.howAOContactCount.value=0;for(const material of materials.keys())releaseMaterial(material);},
  };
}
