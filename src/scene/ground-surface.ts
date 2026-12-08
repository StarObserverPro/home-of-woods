import * as THREE from 'three';
import {GROUND_DEBUG_MODES, GROUND_SURFACE as S} from '../content/ground-surfaces.ts';
import type {GroundDebugMode} from '../content/ground-surfaces.ts';
import {WORLD} from '../content/world.ts';
import {ROCK_CONTACT_SURFACE as CONTACT} from '../content/rocks.ts';
import {groundCoverPatchGLSL} from '../world/ground-cover.ts';
import {retainGroundDetailTexture,releaseGroundDetailTexture} from './ground-detail-texture.ts';
import type {Resources} from './resources.ts';

const number=(n:number)=>n.toFixed(6);
const range=(v:readonly number[])=>`vec2(${v.map(number).join(',')})`;
const rgb=(value:string)=>{const c=new THREE.Color(value);return `vec3(${[c.r,c.g,c.b].map(number)})`;};
const debug={value:0};
const liveMaterials=new Map<THREE.Material,THREE.Texture>();
const contactTextures=new Map<THREE.Material,THREE.Texture>();
export function setGroundDebugMode(mode:GroundDebugMode){
  const index=GROUND_DEBUG_MODES.indexOf(mode);if(index<0)throw new Error('Unknown ground surface mode');debug.value=index;
}
export function groundSurfaceStats(){
  const textures=new Set(liveMaterials.values());
  const contacts=new Set(contactTextures.values());
  return {mode:GROUND_DEBUG_MODES[debug.value],materials:liveMaterials.size,textures:textures.size,
    textureBytesWithMips:Math.ceil(textures.size*S.textureSize**2*4*4/3),contactTextures:contacts.size,
    contactTextureBytes:[...contacts].reduce((sum,texture)=>sum+((texture as THREE.DataTexture).image?.data?.byteLength??0),0),parameters:S};
}

type SurfaceOptions={
  kind?:'soil'|'stone';
  /** Compaction, moisture, exposed bedrock. Coverage is a separate input. */
  weights?:string;
  /** Living carpet, overlapping litter, deposited scree; authored by the terrain. */
  cover?:string;
  /** World-unit route arc length, signed cross distance, and XZ tangent. */
  route?:string;
  roadCoverage?:string;
  habitatAttribute?:boolean;
  waterLevel?:number;waterSlope?:number;outerRiver?:boolean;
  /** Immutable local height tiles sampled from the same surface that seats each stone. */
  contactTexture?:THREE.Texture;
};

/** Surface response only. The shared terrain continues to own all contact heights. */
export function applyGroundSurface(material:THREE.MeshStandardMaterial,owner:Resources,options:SurfaceOptions={}){
  if(liveMaterials.has(material))return material;
  const stoneOnly=options.kind==='stone',attributes=!!options.habitatAttribute&&!stoneOnly,contact=stoneOnly&&!!options.contactTexture;
  const texture=retainGroundDetailTexture(owner),previous=material.onBeforeCompile,previousKey=material.customProgramCacheKey();
  const habitat=attributes?'vSurfaceHabitat':options.weights??'vec3(0.)';
  const cover=attributes?'vSurfaceCover':options.cover??'vec3(0.)';
  const route=attributes?'vSurfaceRoute':options.route??'vec4(vSurfaceWorld.z,vSurfaceWorld.x,0.,1.)';
  const road=attributes?'vSurfaceRoad':options.roadCoverage??'0.';
  const waterHeight=options.outerRiver
    ?`${number(WORLD.waterY)}+max(-180.-vSurfaceWorld.z,0.)*.035-max(vSurfaceWorld.z-180.,0.)*.012`
    :`${number(options.waterLevel??WORLD.waterY)}+vSurfaceWorld.z*${number(options.waterSlope??0)}`;
  material.userData.groundSurface={version:5,kind:options.kind??'soil',seed:S.seed,textureFetches:stoneOnly?(contact?8:6):10,contact};
  liveMaterials.set(material,texture);
  if(contact)contactTextures.set(material,options.contactTexture!);
  material.addEventListener('dispose',()=>{contactTextures.delete(material);if(liveMaterials.delete(material))releaseGroundDetailTexture(owner,texture);});
  material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    shader.uniforms.uGroundDetail={value:texture};shader.uniforms.uGroundDebug=debug;
    if(contact)shader.uniforms.uRockContactHeight={value:options.contactTexture};
    const varyings='varying vec3 vSurfaceWorld;varying vec3 vSurfaceWorldNormal;';
    const contactVaryings=contact?'varying vec2 vRockContactUv;varying vec2 vRockContactBase;varying vec4 vRockContactTint;':'';
    const habitatVaryings=attributes?'varying vec3 vSurfaceHabitat;varying vec3 vSurfaceCover;varying vec4 vSurfaceRoute;varying float vSurfaceRoad;':'';
    shader.vertexShader=varyings+habitatVaryings+contactVaryings+(contact?'attribute vec4 rockContactBounds;attribute vec4 rockContactTile;attribute vec4 rockContactTint;':'')+(attributes?'attribute vec3 surfaceHabitat;attribute vec3 surfaceCover;attribute vec4 surfaceRoute;attribute float surfaceRoad;':'')+'\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`
      vec4 surfacePosition=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        surfacePosition=instanceMatrix*surfacePosition;
      #endif
      vSurfaceWorld=(modelMatrix*surfacePosition).xyz;
      vSurfaceWorldNormal=inverseTransformDirection(transformedNormal,viewMatrix);
      ${contact?`vRockContactUv=(vSurfaceWorld.xz-rockContactBounds.xy)/rockContactBounds.zw*rockContactTile.zw+rockContactTile.xy;
      vRockContactBase=vec2((modelMatrix*instanceMatrix[3]).y,step(0.,rockContactTile.z));
      vRockContactTint=rockContactTint;`:''}
      ${attributes?'vSurfaceHabitat=surfaceHabitat;vSurfaceCover=surfaceCover;vSurfaceRoute=surfaceRoute;vSurfaceRoad=surfaceRoad;':''}
      #include <project_vertex>`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      ${varyings}${habitatVaryings}${contactVaryings}
      ${contact?'uniform sampler2D uRockContactHeight;':''}
      ${stoneOnly?'':groundCoverPatchGLSL}
      uniform sampler2D uGroundDetail;
      uniform int uGroundDebug;
      float surfaceStone(vec3 p,vec3 weights){
        return texture2D(uGroundDetail,p.zy).g*weights.x+texture2D(uGroundDetail,p.xz).g*weights.y+texture2D(uGroundDetail,p.xy).g*weights.z;
      }
      ${stoneOnly?'':`vec4 surfaceFields(vec3 p,vec3 weights){
        return texture2D(uGroundDetail,p.zy)*weights.x+texture2D(uGroundDetail,p.xz)*weights.y+texture2D(uGroundDetail,p.xy)*weights.z;
      }`}
      vec3 surfaceBump(vec3 position,vec3 baseNormal,vec2 heightGradient){
        vec3 dx=dFdx(position),dy=dFdy(position);
        vec3 r1=cross(dy,baseNormal),r2=cross(baseNormal,dx);
        float determinant=dot(dx,r1);
        vec3 gradient=sign(determinant)*(heightGradient.x*r1+heightGradient.y*r2);
        return normalize(max(abs(determinant),1.e-10)*baseNormal-gradient);
      }
      vec3 surfaceDiagnostic=vec3(0.);
    `);
    const response=stoneOnly?`
      float moisture=1.-smoothstep(surfaceWaterY+.18,surfaceWaterY+2.,vSurfaceWorld.y);
      float broadHeight=(rockLarge-.5)*${number(S.stoneRelief)};
      float middleHeight=(rockSmall-.5)*${number(S.stoneWeatheringRelief)};
      vec2 heightGradient=vec2(dFdx(broadHeight),dFdy(broadHeight))+vec2(dFdx(middleHeight),dFdy(middleHeight))*aggregateVisibility;
      float relief=broadHeight+middleHeight*aggregateVisibility;
      float weathering=clamp(.35+abs(rockSmall-.48)*1.8+rockLarge*.22,0.,1.);
      float surfaceRoughness=mix(mix(${range(S.dryStoneRoughness)}.x,${range(S.dryStoneRoughness)}.y,weathering),mix(${range(S.wetStoneRoughness)}.x,${range(S.wetStoneRoughness)}.y,weathering),moisture);
      vec3 surfaceColor=diffuseColor.rgb*(1.+(rockLarge-.5)*.40+(rockSmall-.5)*.24*aggregateVisibility)*(1.-moisture*${number(S.wetDarkening)});
      ${contact?`
      // One support-height lookup, plus the existing shared earth/cover field.
      // No alpha fade, added geometry, circular decal or ambient-light multiplier.
      float contactGround=vRockContactBase.x+texture2D(uRockContactHeight,vRockContactUv).r;
      float contactHeight=max(0.,vSurfaceWorld.y-contactGround);
      vec4 contactField=texture2D(uGroundDetail,vSurfaceWorld.xz/${number(S.coverSpan)}+vec2(.37,.19));
      float contactBand=vRockContactTint.w*mix(.42,1.45,smoothstep(.24,.76,contactField.r));
      float contactVisibility=1.-smoothstep(${CONTACT.detailFade.map(number).join(',')},footprint);
      float contactWeight=(1.-smoothstep(.004,contactBand,contactHeight))*mix(.66,1.,contactField.b)
        *vRockContactBase.y*contactVisibility;
      if(uGroundDebug==8)contactWeight=0.;
      vec3 contactColor=vRockContactTint.rgb*(.92+.16*contactField.r)*(1.-moisture*${number(S.wetDarkening)});
      surfaceColor=mix(surfaceColor,contactColor,contactWeight*${number(CONTACT.colorStrength)});
      surfaceRoughness=mix(surfaceRoughness,.94,contactWeight*.75);
      heightGradient*=1.-contactWeight*.45;
      if(uGroundDebug==7)surfaceDiagnostic=vec3(contactWeight);
      `:''}
      vec3 identity=vec3(.52,.57,.62);
    `:`
      vec3 surfaceWeights=clamp(${habitat},0.,1.);
      float compacted=surfaceWeights.x,roadCoverage=clamp(${road},0.,1.);
      vec3 coverWeights=clamp(${cover},0.,1.);
      float rock=surfaceWeights.z*(1.-roadCoverage);
      vec4 layerWeights=vec4(coverWeights,rock);
      layerWeights/=max(1.,dot(layerWeights,vec4(1.)));
      float grass=layerWeights.x,litter=layerWeights.y,scree=layerWeights.z;
      rock=layerWeights.w;
      float earth=1.-dot(layerWeights,vec4(1.));
      vec4 roadFrame=${route};
      vec2 routeTangent=roadFrame.zw/max(length(roadFrame.zw),.001);
      // Fixed world projections keep grains and organic silhouettes planted on
      // slopes. R earth and G rock share fetches, never their height structure.
      vec4 soilField=aggregateField;
      vec4 coverField=surfaceFields(vSurfaceWorld/${number(S.coverSpan)}+vec3(.37,.43,.19),surfaceAxes);
      vec4 roadField=texture2D(uGroundDetail,vec2(roadFrame.x/${number(S.roadAlongSpan)},roadFrame.y/${number(S.roadAcrossSpan)})+vec2(.13,.41));
      float carpetVigor=smoothstep(.06,.64,howCoverPatch(vSurfaceWorld.xz));
      float grassBlade=smoothstep(mix(.19,.025,carpetVigor),mix(.50,.30,carpetVigor),coverField.b);
      float leafBlade=smoothstep(.025,.36,coverField.a);
      float pore=clamp(.5+(soilField.r-.5)*1.6,0.,1.);
      // Soil grains remain unoriented. Only sparse, interrupted impressions follow
      // the route; the independent earth sample keeps them from becoming wood grain.
      float imprintPresence=smoothstep(.36,.63,soilField.r);
      float roadGroove=min(roadField.r-.52,0.)*imprintPresence;
      float shoulder=1.-smoothstep(.62,.92,compacted);
      float shoulderGrit=smoothstep(.61,.74,soilField.r)*shoulder;
      float soilHeight=(soilField.r-.5)*${number(S.soilRelief)};
      float pathHeight=(soilField.r-.5)*mix(${number(S.soilRelief*.65)},${number(S.compactedRelief)},compacted)
        +roadGroove*${number(S.compactedRelief*.55)}+shoulderGrit*${number(S.soilRelief*.32)};
      // Organic cover occludes the earth structure; it never recolors the same R relief green.
      float soilVisible=earth*(1.-smoothstep(.22,.62,grass+litter));
      float middleHeight=mix(soilHeight,pathHeight,roadCoverage)*soilVisible
        +(smoothstep(.39,.79,soilField.r)-.45)*${number(S.screeRelief)}*scree
        +(rockSmall-.5)*${number(S.stoneWeatheringRelief)}*rock;
      float organicHeight=coverField.b*${number(S.grassRelief)}*mix(.16,1.,carpetVigor)*grass+coverField.a*${number(S.litterRelief)}*litter;
      float broadHeight=(rockLarge-.5)*${number(S.stoneRelief)}*rock;
      float coverVisibility=1.-smoothstep(${S.coverFade.map(number).join(',')},footprint);
      // Differentiate unfiltered signals first: a footprint must never enter a nested derivative.
      vec2 heightGradient=vec2(dFdx(broadHeight),dFdy(broadHeight))
        +vec2(dFdx(middleHeight),dFdy(middleHeight))*aggregateVisibility
        +vec2(dFdx(organicHeight),dFdy(organicHeight))*coverVisibility;
      float relief=broadHeight+middleHeight*aggregateVisibility+organicHeight*coverVisibility;
      float downhill=clamp(.5+roadFrame.y*dot(surfaceWorldNormal.xz,vec2(-routeTangent.y,routeTangent.x))*1.6,0.,1.);
      float lowStone=(rock+scree)*(1.-smoothstep(surfaceWaterY+.18,surfaceWaterY+2.,vSurfaceWorld.y));
      float moisture=clamp(max(surfaceWeights.y*(.82+.18*pore)*(1.+roadCoverage*(1.-compacted)*downhill*.3),lowStone),0.,1.);
      float soilRoughness=mix(${range(S.drySoilRoughness)}.x,${range(S.drySoilRoughness)}.y,pore);
      float pathRoughness=mix(${range(S.compactedRoughness)}.x,${range(S.compactedRoughness)}.y,clamp(.25+pore*.35+(1.-compacted)*.25+imprintPresence*.06,0.,1.));
      float weathering=clamp(.35+abs(rockSmall-.48)*1.8+rockLarge*.22,0.,1.);
      float stoneRoughness=mix(${range(S.dryStoneRoughness)}.x,${range(S.dryStoneRoughness)}.y,weathering);
      float dryRoughness=earth*mix(soilRoughness,pathRoughness,roadCoverage)+grass*(.94-.045*grassBlade)
        +litter*(.94-.16*leafBlade)+scree*.91+rock*stoneRoughness;
      float wetRoughness=earth*.58+grass*.78+litter*.62+scree*.46+rock*mix(${range(S.wetStoneRoughness)}.x,${range(S.wetStoneRoughness)}.y,weathering);
      float surfaceRoughness=mix(dryRoughness,wetRoughness,moisture);
      vec3 earthColor=mix(${rgb(S.soilColor)},diffuseColor.rgb,roadCoverage*.88)
        *(1.+(soilField.r-.5)*mix(.30,.15,roadCoverage)*aggregateVisibility
          +roadGroove*.06*roadCoverage*aggregateVisibility+shoulderGrit*.09*roadCoverage*aggregateVisibility);
      vec3 grassColor=mix(${rgb(S.grassColor)},diffuseColor.rgb,.25)*(.91+.18*grassBlade*coverVisibility);
      vec3 litterColor=mix(${rgb(S.litterColors[0])},${rgb(S.litterColors[1])},.23+.64*leafBlade*coverVisibility);
      vec3 stoneColor=diffuseColor.rgb*(1.+(rockLarge-.5)*.40+(rockSmall-.5)*.24*aggregateVisibility);
      vec3 gravelColor=mix(${rgb(S.soilColor)},vec3(.31,.33,.28),.70)*(.86+.28*pore*aggregateVisibility);
      vec3 surfaceColor=(earthColor*earth+grassColor*grass+litterColor*litter+gravelColor*scree+stoneColor*rock)
        *(1.-moisture*${number(S.wetDarkening)});
      vec3 identity=earth*mix(vec3(.40,.23,.10),vec3(.78,.24,.08),roadCoverage)
        +grass*vec3(.12,.50,.06)+litter*vec3(.63,.43,.13)+scree*vec3(.28,.48,.62)+rock*vec3(.52,.57,.62);
    `;
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      vec3 surfaceWorldNormal=normalize(vSurfaceWorldNormal);
      vec3 surfaceAxes=pow(abs(surfaceWorldNormal),vec3(4.));surfaceAxes/=max(dot(surfaceAxes,vec3(1.)),.0001);
      float footprint=max(length(dFdx(vSurfaceWorld)),length(dFdy(vSurfaceWorld)));
      float aggregateVisibility=1.-smoothstep(${S.aggregateFade.map(number).join(',')},footprint);
      float rockLarge=surfaceStone(vSurfaceWorld/${number(S.patchSpan)},surfaceAxes);
      ${stoneOnly?`float rockSmall=surfaceStone(vSurfaceWorld/${number(S.aggregateSpan)}+vec3(.17,.41,.29),surfaceAxes);`
        :`vec4 aggregateField=surfaceFields(vSurfaceWorld/${number(S.aggregateSpan)}+vec3(.17,.41,.29),surfaceAxes);
      float rockSmall=aggregateField.g;`}
      float surfaceWaterY=${waterHeight};
      ${response}
      vec3 detailedNormal=surfaceBump(-vViewPosition,normal,heightGradient*${number(S.normalStrength)});
      surfaceRoughness=clamp(sqrt(surfaceRoughness*surfaceRoughness+.02*(1.-aggregateVisibility)),.25,1.);
      if(uGroundDebug!=6){diffuseColor.rgb=surfaceColor;roughnessFactor=surfaceRoughness;normal=detailedNormal;}
      if(uGroundDebug==1)surfaceDiagnostic=vec3(surfaceRoughness);
      if(uGroundDebug==2)surfaceDiagnostic=inverseTransformDirection(detailedNormal,viewMatrix)*.5+.5;
      if(uGroundDebug==3)surfaceDiagnostic=vec3(clamp(.5+relief*5.,0.,1.));
      if(uGroundDebug==4)surfaceDiagnostic=vec3(moisture);
      if(uGroundDebug==5)surfaceDiagnostic=identity;
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <dithering_fragment>','#include <dithering_fragment>\nif((uGroundDebug>0&&uGroundDebug<6)||uGroundDebug==7)gl_FragColor=vec4(surfaceDiagnostic,1.);');
  };
  const {contactTexture:_contactTexture,...signature}=options;
  material.customProgramCacheKey=()=>`${previousKey}:ground-surfaces-v5:${JSON.stringify(signature)}:contact=${contact}:${JSON.stringify(S)}`;
  material.needsUpdate=true;return material;
}

export function createStoneSurface(owner:Resources,color:THREE.ColorRepresentation='#9ca9a0',vertexColors=false,water:Pick<SurfaceOptions,'waterLevel'|'waterSlope'|'outerRiver'>={}){
  return applyGroundSurface(owner.own(new THREE.MeshStandardMaterial({color,vertexColors,roughness:.79,metalness:0})),owner,{kind:'stone',...water});
}
