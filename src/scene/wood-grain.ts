import * as THREE from 'three';
import type {Resources} from './resources.ts';
import {WOOD_FINISHES,WOOD_GRAIN} from '../content/wood-grain.ts';
import type {WoodFinish} from '../content/wood-grain.ts';
import {woodToneHash} from '../content/wood-tones.ts';
import {setWoodTone} from './wood-tones.ts';

type Axis='x'|'y'|'z';
type Surface='board'|'raw'|'round-board'|'end';
type FinishAt=WoodFinish|((vertex:number,cut:boolean)=>WoodFinish);
const axes:Axis[]=['x','y','z'];
export const woodFinishNames=Object.keys(WOOD_FINISHES) as WoodFinish[];
const finishCode=(finish:WoodFinish)=>woodFinishNames.indexOf(finish);
const component=(attribute:THREE.BufferAttribute|THREE.InterleavedBufferAttribute,a:Axis,i:number)=>
  a==='x'?attribute.getX(i):a==='y'?attribute.getY(i):attribute.getZ(i);

/** Capture grain before transforming/merging. Explicit finish selectors cover
 * torn ends, feet and other surfaces whose use cannot be inferred from normals. */
export function woodCoordinates<T extends THREE.BufferGeometry>(
  geometry:T,surface:Surface='board',axis?:Axis,toneSeed?:string|number,selectFinish?:FinishAt,
):T {
  geometry.computeBoundingBox();
  const bounds=geometry.boundingBox!,size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
  const along=axis??axes.reduce((a,b)=>size[a]>=size[b]?a:b),across=axes.filter(a=>a!==along);
  const position=geometry.getAttribute('position'),normal=geometry.getAttribute('normal'),uv=geometry.getAttribute('uv');
  const data=new Float32Array(position.count*3),finishData=new Float32Array(position.count*2);
  const unit=(a:Axis,i:number)=>(component(position,a,i)-center[a])/Math.max(size[a],.0001)+.5;
  const seed=toneSeed??`${surface}:${along}:${size.toArray().join(',')}`,phase=woodToneHash(seed)/4294967296;
  const round=surface==='raw'||surface==='round-board';
  const grainShift=(phase-.5)*.08;
  const sideFinish=surface==='raw'?'bark':surface==='round-board'?'worked':'sawn';
  for(let i=0;i<position.count;i++){
    const end=surface==='end'||Math.abs(component(normal,along,i))>.8;
    const u=end?unit(across[0],i):unit(along,i);
    const transverse=across.reduce((a,b)=>Math.abs(component(normal,a,i))<=Math.abs(component(normal,b,i))?a:b);
    // Cylinder seams are duplicated; allowing a full UV turn keeps coarse
    // bark, knots and bump derivatives aligned across the seam.
    const v=end?unit(across[1],i):round&&uv?uv.getX(i):unit(transverse,i);
    const finish=typeof selectFinish==='function'?selectFinish(i,end):end?'cut':selectFinish??sideFinish;
    data.set([u,v+(end||round?0:grainShift),end?2:surface==='raw'?1:round?-1:0],i*3);
    finishData.set([finishCode(finish),phase],i*2);
  }
  geometry.setAttribute('woodCoord',new THREE.BufferAttribute(data,3));
  geometry.setAttribute('woodFinish',new THREE.BufferAttribute(finishData,2));
  return setWoodTone(geometry,seed);
}

const glslNumber=(value:number)=>value.toFixed(4);
const finishGLSL=woodFinishNames.map((name,index)=>{
  const {frequency,contrast,roughness,relief}=WOOD_FINISHES[name];
  return 'if (finish < '+(index+.5)+' ) return vec4('+[frequency,contrast,roughness,relief].map(glslNumber).join(',')+');';
}).join('\n  ');

const fragmentFunctions=/* glsl */`
vec4 howWoodStyle(float finish) {
  ${finishGLSL}
  return vec4(6.,.2,0.,0.);
}
float howWoodBand(float phase, float width, float footprint) {
  float edge = min(.35, max(.045, footprint*.65));
  return 1. - smoothstep(width-edge,width+edge,abs(fract(phase)-.5));
}
vec3 howWoodReliefNormal(vec3 viewPosition, vec3 normal, vec2 derivative, float faceSign) {
  vec3 dx = dFdx(viewPosition), dy = dFdy(viewPosition);
  vec3 rx = cross(dy,normal), ry = cross(normal,dx);
  float det = dot(dx,rx)*faceSign;
  vec3 gradient = sign(det)*(derivative.x*rx + derivative.y*ry)/max(abs(det),1e-10);
  gradient *= min(1.,${glslNumber(WOOD_GRAIN.maxNormalSlope)}/max(length(gradient),1e-5));
  return normalize(normal-gradient);
}
`;

const surfaceGLSL=/* glsl */`
vec2 howWoodUV=vHowWood.xy;
float howWoodType=vHowWoodFinish.x, howWoodSeed=vHowWoodFinish.y;
vec4 howWoodParams=howWoodStyle(howWoodType);
float howWoodRound=step(.5,abs(vHowWood.z))*(1.-step(1.5,vHowWood.z));
float howWoodEnd=step(1.5,vHowWood.z);
float howWoodAngle=howWoodUV.y*6.2831853;
float howWoodX=howWoodUV.x*6.2831853;
float howWoodOffset=(howWoodSeed+.13)*6.2831853;
float howWoodDistance=1.-smoothstep(${glslNumber(WOOD_GRAIN.distanceFadeStart)},${glslNumber(WOOD_GRAIN.distanceFadeEnd)},length(vViewPosition));

// Slow lengthwise drift and locally diverted grain around a branch knot.
float howWoodBend=.037*sin(howWoodX*.69+howWoodOffset)+.018*sin(howWoodX*1.7+howWoodOffset);
float howWoodRugged=smoothstep(2.5,4.,howWoodType)*(1.-step(6.5,howWoodType));
float howWoodBroad=sin(howWoodAngle*3.+howWoodX*.69+howWoodOffset)
  *sin(howWoodAngle*2.-howWoodX*.47-howWoodOffset*1.5);
float howWoodKnotY=fract(howWoodSeed*1.71+.21);
float howWoodAcross=mix(howWoodUV.y-howWoodKnotY,fract(howWoodUV.y-howWoodKnotY+.5)-.5,howWoodRound);
float howWoodAlong=howWoodUV.x-(.25+.5*fract(howWoodSeed*2.47));
vec2 howWoodKnotPoint=vec2(howWoodAlong/.19,howWoodAcross/.145);
float howWoodKnotR=length(howWoodKnotPoint);
float howWoodKnot=(1.-smoothstep(.2,1.3,howWoodKnotR))*(1.-howWoodEnd)
  *mix(.34,.90,step(2.5,howWoodType))*(1.-step(5.5,howWoodType));
float howWoodPhase=(howWoodUV.y+howWoodBend+howWoodBroad*(.012+.033*howWoodRugged)+howWoodAcross*howWoodKnot*.72)
  *howWoodParams.x;
float howWoodRing=length((howWoodUV-vec2(.48,.52)+vec2(.13,-.09)*(howWoodSeed-.5))*vec2(1.07,1.));
howWoodPhase=mix(howWoodPhase,howWoodRing*howWoodParams.x+.16*sin(howWoodRing*29.),howWoodEnd);
float howWoodFoot=fwidth(howWoodPhase);
float howWoodResolved=(1.-smoothstep(.20,.68,howWoodFoot))*howWoodDistance;
float howWoodGrain=howWoodBand(howWoodPhase,mix(.12,.18,howWoodRugged)+.028*howWoodBroad*(1.-howWoodEnd),howWoodFoot)*howWoodResolved;
float howWoodScar=(1.-smoothstep(.08,.53,howWoodKnotR))*howWoodKnot*howWoodDistance*(1.-smoothstep(.4,1.5,fwidth(howWoodKnotR)));
float howWoodPores=(.5+.5*sin(howWoodAngle*13.+howWoodX*1.9+howWoodOffset)
  *sin(howWoodAngle*8.-howWoodX*2.4))*howWoodDistance;
howWoodPores*=1.-smoothstep(.12,.38,fwidth(howWoodAngle*2.+howWoodX));
float howWoodPath=howWoodUV.x-.5;
float howWoodWalking=step(6.5,howWoodType)*exp(-8.*howWoodPath*howWoodPath);
float howWoodAsh=step(5.5,howWoodType)*(1.-step(6.5,howWoodType));
float howWoodBreak=howWoodBroad*(1.-howWoodEnd)*howWoodDistance*howWoodRugged;
float howWoodHeight=howWoodParams.w*(-.77*howWoodGrain-.85*howWoodScar+.49*howWoodBreak+.16*howWoodPores)
  *(1.-.62*howWoodWalking);
float howWoodRoughness=howWoodParams.z+.055*howWoodGrain*step(.5,howWoodType)+.08*howWoodScar+.04*howWoodBreak-.13*howWoodWalking;
diffuseColor.rgb*=vHowWoodTone;
diffuseColor.rgb*=1.-howWoodParams.y*((.68+.11*howWoodBroad)*howWoodGrain+.37*howWoodScar)+.09*howWoodBreak+.04*howWoodWalking;
diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.28,1.38,1.47),
  howWoodAsh*howWoodDistance*smoothstep(.18,.72,howWoodBroad)*.52);
if (howWoodDebug > 3.5) { diffuseColor.rgb=vec3(.43); howWoodHeight=0.; }
`;

export const woodSurfaceDebugModes=['beauty','albedo','roughness','normal','clay'] as const;
export type WoodSurfaceDebug=(typeof woodSurfaceDebugModes)[number];
const debug={value:0};
/** The capture tool changes this shared render diagnostic between held frames. */
export function setWoodSurfaceDebug(mode:WoodSurfaceDebug){debug.value=woodSurfaceDebugModes.indexOf(mode);}

const caches=new WeakMap<Resources,Map<string,THREE.MeshStandardMaterial>>();
/** Owner-cached materials. Finishes travel per face in the same draw and
 * survive static batching, instancing, tint variants and placement. */
export function woodMaterial(r:Resources,color:THREE.ColorRepresentation,roughness=.82,vertexColors=false){
  if(r.disposed)throw new Error('Resource owner destroyed');
  let cache=caches.get(r);if(!cache){cache=new Map();caches.set(r,cache);}
  const value=new THREE.Color(color);
  const key=`${value.getHexString()}:${roughness}:${vertexColors}`;const existing=cache.get(key);if(existing)return existing;
  const material=r.own(new THREE.MeshStandardMaterial({color:value,roughness,vertexColors}));
  material.name='procedural-wood';material.userData.proceduralWood=true;
  material.onBeforeCompile=shader=>{
    shader.uniforms.howWoodDebug=debug;
    shader.vertexShader='attribute vec3 woodCoord; attribute vec3 woodTone; attribute vec2 woodFinish; varying vec3 vHowWood; varying vec3 vHowWoodTone; varying vec2 vHowWoodFinish;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvHowWood=woodCoord;vHowWoodFinish=woodFinish;vHowWoodTone=woodTone.x>0.?woodTone:vec3(1.);');
    shader.fragmentShader='varying vec3 vHowWood; varying vec3 vHowWoodTone; varying vec2 vHowWoodFinish; uniform float howWoodDebug;\n'+fragmentFunctions+'\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+surfaceGLSL);
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      roughnessFactor=howWoodDebug>3.5?.85:clamp(roughnessFactor+howWoodRoughness,.46,.99);`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      normal=howWoodReliefNormal(-vViewPosition,normal,vec2(dFdx(howWoodHeight),dFdy(howWoodHeight)),faceDirection);
      if(howWoodDebug>3.5) diffuseColor.rgb=vec3(.43);`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <dithering_fragment>',`#include <dithering_fragment>
      if(howWoodDebug>.5&&howWoodDebug<3.5) {
        if(howWoodDebug<1.5) gl_FragColor.rgb=linearToOutputTexel(vec4(diffuseColor.rgb,1.)).rgb;
        else if(howWoodDebug<2.5) gl_FragColor.rgb=vec3(roughnessFactor);
        else gl_FragColor.rgb=normal*.5+.5;
      }`);
  };
  material.customProgramCacheKey=()=> 'how-wood-surface-v4';
  cache.set(key,material);return material;
}
