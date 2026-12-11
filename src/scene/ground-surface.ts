import * as THREE from 'three';
import {GROUND_DEBUG_MODES, GROUND_SURFACE as S} from '../content/ground-surfaces.ts';
import type {GroundDebugMode} from '../content/ground-surfaces.ts';
import {WORLD} from '../content/world.ts';
import {ROCK_CONTACT_SURFACE as CONTACT} from '../content/rocks.ts';
import {groundCoverPatchGLSL} from '../world/ground-cover.ts';
import {retainGroundDetailTexture,releaseGroundDetailTexture} from './ground-detail-texture.ts';
import type {Resources} from './resources.ts';
import {stoneSinkVertexGLSL,type StoneSinkActor} from './stone-sink.ts';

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
  trailColor?:string;
  waterLevel?:number;waterSlope?:number;outerRiver?:boolean;
  /** Road chips use their own real facets and mineral colors. */
  roadStone?:boolean;
  /** Immutable local height tiles sampled from the same surface that seats each stone. */
  contactTexture?:THREE.Texture;
  stoneSinkActor?:StoneSinkActor;
};

/** Surface response only. The shared terrain continues to own all contact heights. */
export function applyGroundSurface(material:THREE.MeshStandardMaterial,owner:Resources,options:SurfaceOptions={}){
  if(liveMaterials.has(material))return material;
  const stoneOnly=options.kind==='stone',contact=stoneOnly&&!!options.contactTexture;
  const stoneSinkActor=contact?options.stoneSinkActor:undefined;
  const texture=retainGroundDetailTexture(owner),previous=material.onBeforeCompile,previousKey=material.customProgramCacheKey();
  const habitat=options.weights??'vec3(0.)';
  const cover=options.cover??'vec3(0.)';
  const route=options.route??'vec4(vSurfaceWorld.z,vSurfaceWorld.x,0.,1.)';
  const road=options.roadCoverage??'0.';
  const trailColor=options.trailColor??'diffuseColor.rgb';
  const waterHeight=options.outerRiver
    ?`${number(WORLD.waterY)}+max(-180.-vSurfaceWorld.z,0.)*.035-max(vSurfaceWorld.z-180.,0.)*.012`
    :`${number(options.waterLevel??WORLD.waterY)}+vSurfaceWorld.z*${number(options.waterSlope??0)}`;
  material.userData.groundSurface={version:7,kind:options.kind??'soil',seed:S.seed,textureFetches:stoneOnly?(contact?8:6):10,contact};
  liveMaterials.set(material,texture);
  if(contact)contactTextures.set(material,options.contactTexture!);
  material.addEventListener('dispose',()=>{contactTextures.delete(material);if(liveMaterials.delete(material))releaseGroundDetailTexture(owner,texture);});
  material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    shader.uniforms.uGroundDetail={value:texture};shader.uniforms.uGroundDebug=debug;
    if(contact)shader.uniforms.uRockContactHeight={value:options.contactTexture};
    if(stoneSinkActor)shader.uniforms.uStoneSinkActor=stoneSinkActor;
    const varyings='varying vec3 vSurfaceWorld;varying vec3 vSurfaceWorldNormal;';
    const contactVaryings=contact?'varying vec2 vRockContactUv;varying vec2 vRockContactBase;varying vec4 vRockContactTint;':'';
    shader.vertexShader=varyings+contactVaryings+(contact?'attribute vec4 rockContactBounds;attribute vec4 rockContactTile;attribute vec4 rockContactTint;':'')+'\n'+shader.vertexShader;
    if(stoneSinkActor)shader.vertexShader=stoneSinkVertexGLSL+'\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`
      vec4 surfacePosition=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        surfacePosition=instanceMatrix*surfacePosition;
      #endif
      vSurfaceWorld=(modelMatrix*surfacePosition).xyz;
      vSurfaceWorldNormal=inverseTransformDirection(transformedNormal,viewMatrix);
      ${contact?`vec3 stoneRoot=(modelMatrix*instanceMatrix[3]).xyz;
      vRockContactUv=(vSurfaceWorld.xz-rockContactBounds.xy)/rockContactBounds.zw*rockContactTile.zw+rockContactTile.xy;
      vRockContactBase=vec2(stoneRoot.y,step(0.,rockContactTile.z));
      vRockContactTint=rockContactTint;`:''}
      ${stoneSinkActor?`float howStoneDrop=stoneSinkDepth(stoneRoot.xz,rockContactTint.w);
      vSurfaceWorld.y-=howStoneDrop;
      vRockContactTint.w=fract(rockContactTint.w);`:''}
      #include <project_vertex>
      ${stoneSinkActor?`mvPosition=viewMatrix*vec4(vSurfaceWorld,1.);
      gl_Position=projectionMatrix*mvPosition;`:''}`);
    if(stoneSinkActor)shader.vertexShader=shader.vertexShader.replace('#include <worldpos_vertex>',`#include <worldpos_vertex>
      #if defined(USE_ENVMAP) || defined(DISTANCE) || defined(USE_SHADOWMAP) || defined(USE_TRANSMISSION) || NUM_SPOT_LIGHT_COORDS > 0
        worldPosition=vec4(vSurfaceWorld,1.);
      #endif`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      ${varyings}${contactVaryings}
      ${contact?'uniform sampler2D uRockContactHeight;':''}
      ${stoneOnly?'':groundCoverPatchGLSL}
      uniform sampler2D uGroundDetail;
      uniform int uGroundDebug;
      float surfaceStone(vec3 p,vec3 weights){
        return texture2D(uGroundDetail,p.zy).g*weights.x+texture2D(uGroundDetail,p.xz).g*weights.y+texture2D(uGroundDetail,p.xy).g*weights.z;
      }
      ${stoneOnly?'':`vec4 surfaceFields(vec3 p,vec3 weights){
        return texture2D(uGroundDetail,p.zy)*weights.x+texture2D(uGroundDetail,p.xz)*weights.y+texture2D(uGroundDetail,p.xy)*weights.z;
      }
      // One screen pixel of coverage at a cut, independent of world scale.
      float groundCut(float score){
        return clamp(.5+score/max(fwidth(score),.0001),0.,1.);
      }
      vec2 gravelGrain(vec2 p,float deposit){
        // Color only for fines below the modeled size. Keep the
        // bounding radius inside its cell so the colored chips stay separate.
        vec3 h=fract(floor(p).xyx*vec3(.1031,.11369,.13787));
        h+=dot(h,h.yzx+19.19);
        vec3 seed=fract((h.xxy+h.yzz)*h.zyx);
        float size=mix(.09,.315,seed.x*seed.x);
        vec2 q=(fract(p)-.5-(seed.yz-.5)*(.86-2.*size))/size;
        vec2 axis=normalize(vec2(seed.y-.5,seed.z-.5)+vec2(.0001,0.));
        q=vec2(dot(q,axis),dot(q,vec2(-axis.y,axis.x))*mix(1.18,1.85,seed.y));
        float d=max(length(q),max(abs(q.x+.58*q.y)*1.15,abs(q.y-.37*q.x)*1.22));
        float tone=fract(seed.y*23.71+seed.x*5.27);
        float top=(1.-smoothstep(.46,1.,d))*step(mix(.85,.24,deposit),fract(seed.z*37.));
        return vec2(top*mix(.48,1.,seed.x),top*(tone-.54));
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
      ${options.roadStone?'surfaceColor=diffuseColor.rgb*(1.-moisture*.12);':''}
      ${contact?`
      // One support-height lookup, plus the existing shared earth/cover field.
      // No alpha fade, added geometry, circular decal or ambient-light multiplier.
      float contactGround=vRockContactBase.x+texture2D(uRockContactHeight,vRockContactUv).r;
      float contactHeight=max(0.,vSurfaceWorld.y-contactGround);
      vec4 contactField=texture2D(uGroundDetail,vSurfaceWorld.xz/${number(S.coverSpan)}+vec2(.37,.19));
      float contactBand=vRockContactTint.w*mix(.42,1.45,smoothstep(.24,.76,contactField.r));
      float contactVisibility=1.-smoothstep(${CONTACT.detailFade.map(number).join(',')},footprint);
      float contactWeight=(1.-smoothstep(.001,contactBand*${options.roadStone?'.33':'1.'},contactHeight))*mix(.66,1.,contactField.b)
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
      float compacted=surfaceWeights.x,traffic=clamp(${road},0.,1.);
      vec3 coverWeights=clamp(${cover},0.,1.);
      vec4 roadFrame=${route};
      vec2 routeTangent=roadFrame.zw/max(length(roadFrame.zw),.001);
      // Fixed world projections keep grains and organic silhouettes planted on
      // slopes. R earth and G rock share fetches, never their height structure.
      vec4 soilField=aggregateField;
      vec3 coverDomain=vSurfaceWorld/${number(S.coverSpan)}+vec3(.37,.43,.19);
      // The broad earth and turf channels offset the tile and group the
      // fine cutouts into pockets. Reuse the broad rock projection's fetches.
      coverDomain.xz+=(terrainField.rb-.5)*.32+(soilField.rb-.5)*.045;
      vec4 coverField=surfaceFields(coverDomain,surfaceAxes);
      vec4 roadField=texture2D(uGroundDetail,vec2(roadFrame.x/${number(S.roadAlongSpan)},roadFrame.y/${number(S.roadAcrossSpan)})+vec2(.13,.41));
      // Competing silhouettes, never a ramp from road RGB to green RGB.
      // Large worn bays carry small cut-outs. The protected tread and the
      // clear ground outside the reach both have exactly zero competition.
      float detail=1.-smoothstep(${S.verge.detailFade.map(number).join(',')},footprint);
      float contested=4.*traffic*(1.-traffic);
      float turf=(coverField.b-.5)*1.27+(soilField.b-.5)*.54;
      float soilBreak=(soilField.r-.5)*.73+(coverField.r-.5)*.34;
      float edgeScore=traffic-.5+contested*(soilBreak-turf)*detail;
      float roadCoverage=groundCut(edgeScore);
      float coverVisibility=1.-smoothstep(${S.coverFade.map(number).join(',')},footprint);
      float leafBlade=groundCut(coverField.a-.19+.4*(terrainField.r-.5))*coverVisibility;
      // Windblown groups can cross the outline on the wooded side only.
      float leafSpill=leafBlade*groundCut(coverWeights.y+.34*coverField.r-.35-traffic*traffic*.84);
      roadCoverage*=1.-leafSpill;
      vec4 layerWeights=vec4(coverWeights,surfaceWeights.z);
      layerWeights/=max(1.,dot(layerWeights,vec4(1.)));
      float organic=layerWeights.x+layerWeights.y;
      float greenShare=layerWeights.x/max(.0001,organic);
      float colonyBias=(terrainField.r-.5)*1.28+(terrainField.b-.5)*.36;
      float mossPatch=groundCut(greenShare-.5+colonyBias+turf*.56-soilBreak*.33);
      greenShare=mix(greenShare,mossPatch,detail*min(1.,min(greenShare,1.-greenShare)*6.));
      layerWeights.xy=organic*vec2(greenShare,1.-greenShare);
      layerWeights=mix(layerWeights,vec4(0.,1.,0.,0.),leafSpill);
      layerWeights*=1.-roadCoverage;
      float grass=layerWeights.x,litter=layerWeights.y,scree=layerWeights.z,rock=layerWeights.w;
      float earth=max(0.,1.-dot(layerWeights,vec4(1.)));
      float pathShare=min(1.,roadCoverage/max(earth,.0001));
      float carpetVigor=smoothstep(.06,.64,howCoverPatch(vSurfaceWorld.xz));
      float meadowHue=clamp(.60*carpetVigor+.40*coverField.r,0.,1.);
      float turfTip=groundCut(turf-.08-soilBreak*.30)*detail;
      float frayed=groundCut(traffic*.55-.32+soilBreak*.75+turf*.33+colonyBias*.52)*detail;
      float loose=groundCut(.335-compacted*.80+(terrainField.b-.5)*1.11+soilBreak*.69-turf*.25)*detail;
      if(uGroundDebug==${GROUND_DEBUG_MODES.indexOf('verge')})surfaceDiagnostic=vec3(roadCoverage,grass,litter);
      if(uGroundDebug==6)diffuseColor.rgb=mix(diffuseColor.rgb,${trailColor},roadCoverage);
      float pore=clamp(.5+(soilField.r-.5)*1.6,0.,1.);
      // Bare soil can carry relief. Vegetation and trail pixels use their
      // actual mesh normals, even where earth and foliage weights overlap.
      float shoulder=1.-smoothstep(.62,.92,compacted);
      float deposit=smoothstep(.35,.72,soilField.r*.64+roadField.r*.36+shoulder*.09+loose*.20);
      vec2 grains=vec2(0.);
      float grainVisibility=1.-smoothstep(.012,.045,footprint);
      if(roadCoverage>.001&&grainVisibility>0.){
        vec2 coord=vSurfaceWorld.xz;
        vec2 chips=gravelGrain(coord/.117,deposit);
        vec2 fines=gravelGrain(mat2(.8,.6,-.6,.8)*coord/.054,deposit)*.58;
        grains=(chips.x>fines.x?chips:fines)*pathShare*mix(.24,.91,deposit)*grainVisibility;
      }
      float soilHeight=(soilField.r-.5)*${number(S.soilRelief)};
      float middleHeight=soilHeight*earth+(smoothstep(.39,.79,soilField.r)-.45)*${number(S.screeRelief)}*scree
        +(rockSmall-.5)*${number(S.stoneWeatheringRelief)}*rock;
      float broadHeight=(rockLarge-.5)*${number(S.stoneRelief)}*rock;
      float bareMineral=1.-smoothstep(0.,.02,grass+litter+roadCoverage);
      vec2 heightGradient=(vec2(dFdx(broadHeight),dFdy(broadHeight))
        +vec2(dFdx(middleHeight),dFdy(middleHeight))*aggregateVisibility)*bareMineral;
      float relief=(broadHeight+middleHeight*aggregateVisibility)*bareMineral;
      float downhill=clamp(.5+roadFrame.y*dot(surfaceWorldNormal.xz,vec2(-routeTangent.y,routeTangent.x))*1.6,0.,1.);
      float lowStone=(rock+scree)*(1.-smoothstep(surfaceWaterY+.18,surfaceWaterY+2.,vSurfaceWorld.y));
      float moisture=clamp(max(surfaceWeights.y*(.82+.18*pore)*(1.+roadCoverage*(1.-compacted)*downhill*.3),lowStone),0.,1.);
      float soilRoughness=mix(${range(S.drySoilRoughness)}.x,${range(S.drySoilRoughness)}.y,pore);
      float weathering=clamp(.35+abs(rockSmall-.48)*1.8+rockLarge*.22,0.,1.);
      float stoneRoughness=mix(${range(S.dryStoneRoughness)}.x,${range(S.dryStoneRoughness)}.y,weathering);
      float dryRoughness=earth*mix(soilRoughness,${number(S.pathRoughness)}+.085*loose,pathShare)+grass*.88
        +litter*.89+scree*.91+rock*stoneRoughness;
      float wetRoughness=earth*.68+grass*.82+litter*.73+scree*.46+rock*mix(${range(S.wetStoneRoughness)}.x,${range(S.wetStoneRoughness)}.y,weathering);
      float surfaceRoughness=mix(dryRoughness,wetRoughness,moisture);
      vec3 looseEarth=mix(${rgb(S.verge.looseSoil)},${rgb(S.verge.humus)},coverWeights.y);
      vec3 trail=mix(${trailColor},looseEarth,loose*.77);
      float pressed=groundCut(soilField.b+.48*soilField.r-.86)*detail;
      vec3 earthColor=mix(${rgb(S.soilColor)},trail,pathShare)
        *(1.+(soilField.r-.5)*.18*aggregateVisibility+pressed*.105);
      // Sun-bleached fines and darker, damp washes cross the worn center.
      float grainTone=clamp(grains.y/max(grains.x,.001)+.55,0.,1.);
      vec3 mineral=mix(${rgb(S.grit.slate)},${rgb(S.grit.quartz)},smoothstep(.15,.85,grainTone));
      earthColor=mix(earthColor,${rgb(S.grit.earth)},deposit*pathShare*(.08+.14*shoulder));
      earthColor=mix(earthColor,mineral,grains.x*.85);
      vec3 meadowColor=mix(${rgb(S.meadow.cool)},${rgb(S.meadow.green)},smoothstep(.12,.65,meadowHue));
      meadowColor=mix(meadowColor,${rgb(S.meadow.sun)},smoothstep(.57,.96,meadowHue)*.78);
      // Shade follows the woodland habitat, even where moss won over leaves.
      meadowColor=mix(meadowColor,${rgb(S.meadow.shade)},clamp(1.24*coverWeights.y+.45*moisture,0.,.92));
      vec3 grassColor=mix(meadowColor,diffuseColor.rgb,.19);
      grassColor=mix(grassColor,${rgb(S.verge.wornGrass)},frayed*.60*(1.-coverWeights.y));
      // Only the surviving grass receives the dry, dusty tread color.
      float grassWear=smoothstep(.44,.65,traffic)*detail*(1.-coverWeights.y*.60);
      grassColor=mix(grassColor,${rgb(S.verge.troddenGrass)},grassWear*${number(S.verge.troddenGrassMix)});
      grassColor*=.95+.16*turfTip;
      vec3 litterColor=mix(${rgb(S.litterColors[0])},${rgb(S.litterColors[1])},.18+.76*leafBlade);
      litterColor=mix(litterColor,${rgb(S.verge.moss)},turfTip*(1.-leafBlade)*.48);
      vec3 stoneColor=diffuseColor.rgb*(1.+(rockLarge-.5)*.40+(rockSmall-.5)*.24*aggregateVisibility);
      vec3 gravelColor=mix(${rgb(S.soilColor)},vec3(.31,.33,.28),.70)*(.86+.28*pore*aggregateVisibility);
      vec3 surfaceColor=(earthColor*earth+grassColor*grass+litterColor*litter+gravelColor*scree+stoneColor*rock)
        *(1.-moisture*${number(S.wetDarkening)});
      vec3 identity=earth*mix(vec3(.40,.23,.10),vec3(.78,.24,.08),pathShare)
        +grass*vec3(.12,.50,.06)+litter*vec3(.63,.43,.13)+scree*vec3(.28,.48,.62)+rock*vec3(.52,.57,.62);
    `;
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      vec3 surfaceWorldNormal=normalize(vSurfaceWorldNormal);
      vec3 surfaceAxes=pow(abs(surfaceWorldNormal),vec3(4.));surfaceAxes/=max(dot(surfaceAxes,vec3(1.)),.0001);
      float footprint=max(length(dFdx(vSurfaceWorld)),length(dFdy(vSurfaceWorld)));
      float aggregateVisibility=1.-smoothstep(${S.aggregateFade.map(number).join(',')},footprint);
      ${stoneOnly?`float rockLarge=surfaceStone(vSurfaceWorld/${number(S.patchSpan)},surfaceAxes);
      float rockSmall=surfaceStone(vSurfaceWorld/${number(S.aggregateSpan)}+vec3(.17,.41,.29),surfaceAxes);`
        :`vec4 terrainField=surfaceFields(vSurfaceWorld/${number(S.patchSpan)},surfaceAxes);
      float rockLarge=terrainField.g;
      vec4 aggregateField=surfaceFields(vSurfaceWorld/${number(S.aggregateSpan)}+vec3(.17,.41,.29),surfaceAxes);
      float rockSmall=aggregateField.g;`}
      float surfaceWaterY=${waterHeight};
      ${response}
      ${options.roadStone?'vec3 detailedNormal=normal;surfaceRoughness=.84;relief=0.;':
        'vec3 detailedNormal=surfaceBump(-vViewPosition,normal,heightGradient*'+number(S.normalStrength)+');'}
      surfaceRoughness=clamp(sqrt(surfaceRoughness*surfaceRoughness+.02*(1.-aggregateVisibility)),.25,1.);
      if(uGroundDebug!=6){diffuseColor.rgb=surfaceColor;roughnessFactor=surfaceRoughness;normal=detailedNormal;}
      if(uGroundDebug==1)surfaceDiagnostic=vec3(surfaceRoughness);
      if(uGroundDebug==2)surfaceDiagnostic=inverseTransformDirection(detailedNormal,viewMatrix)*.5+.5;
      if(uGroundDebug==3)surfaceDiagnostic=vec3(clamp(.5+relief*5.,0.,1.));
      if(uGroundDebug==4)surfaceDiagnostic=vec3(moisture);
      if(uGroundDebug==5)surfaceDiagnostic=identity;
      if(uGroundDebug==${GROUND_DEBUG_MODES.indexOf('albedo')})surfaceDiagnostic=linearToOutputTexel(vec4(surfaceColor,1.)).rgb;
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <dithering_fragment>',`#include <dithering_fragment>
      if((uGroundDebug>0&&uGroundDebug<6)||uGroundDebug==7||uGroundDebug==${GROUND_DEBUG_MODES.indexOf('verge')}||uGroundDebug==${GROUND_DEBUG_MODES.indexOf('albedo')})
        gl_FragColor=vec4(surfaceDiagnostic,1.);`);
  };
  const {contactTexture:_contactTexture,stoneSinkActor:_stoneSinkActor,...signature}=options;
  material.customProgramCacheKey=()=>`${previousKey}:ground-surfaces-v7:${JSON.stringify(signature)}:contact=${contact}:sink=${!!stoneSinkActor}:${JSON.stringify(S)}`;
  material.needsUpdate=true;return material;
}

export function createStoneSurface(owner:Resources,color:THREE.ColorRepresentation='#9ca9a0',vertexColors=false,water:Pick<SurfaceOptions,'waterLevel'|'waterSlope'|'outerRiver'>={}){
  return applyGroundSurface(owner.own(new THREE.MeshStandardMaterial({color,vertexColors,roughness:.79,metalness:0})),owner,{kind:'stone',...water});
}
