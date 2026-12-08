import * as THREE from 'three';
import {GROUND_DEBUG_MODES, GROUND_SURFACE as S} from '../content/ground-surfaces.ts';
import type {GroundDebugMode} from '../content/ground-surfaces.ts';
import {WORLD} from '../content/world.ts';
import {retainGroundDetailTexture,releaseGroundDetailTexture} from './ground-detail-texture.ts';
import type {Resources} from './resources.ts';

const number = (n: number) => n.toFixed(6);
const range = (v: readonly number[]) => `vec2(${v.map(number).join(',')})`;
const debug = {value: 0};
const liveMaterials = new Map<THREE.Material,THREE.Texture>();
export function setGroundDebugMode(mode: GroundDebugMode) {
  const index = GROUND_DEBUG_MODES.indexOf(mode);
  if (index < 0) throw new Error('Unknown ground surface mode');
  debug.value = index;
}
export function groundSurfaceStats() {
  const textures = new Set<THREE.Texture>();
  for (const texture of liveMaterials.values()) textures.add(texture);
  return {mode: GROUND_DEBUG_MODES[debug.value], materials: liveMaterials.size, textures: textures.size,
    textureBytesWithMips: Math.ceil(textures.size * S.textureSize ** 2 * 4 * 4 / 3), parameters: S};
}

type SurfaceOptions = {
  kind?: 'soil' | 'stone';
  /** Evaluated after the host's color/trail hooks: compacted soil, moisture, exposed stone. */
  weights?: string;
  habitatAttribute?: boolean;
  waterLevel?: number;
  waterSlope?: number;
  outerRiver?: boolean;
};

/** Shared material response; never displaces geometry or creates a second contact surface. */
export function applyGroundSurface(material: THREE.MeshStandardMaterial, owner: Resources, options: SurfaceOptions = {}) {
  if (liveMaterials.has(material)) return material;
  const texture = retainGroundDetailTexture(owner), previous = material.onBeforeCompile, previousKey = material.customProgramCacheKey();
  const weights = options.habitatAttribute ? 'vSurfaceHabitat' : options.weights ?? (options.kind === 'stone' ? 'vec3(0.,0.,1.)' : 'vec3(0.,0.,0.)');
  const waterHeight=options.outerRiver
    ? `${number(WORLD.waterY)}+max(-180.-vSurfaceWorld.z,0.)*.035-max(vSurfaceWorld.z-180.,0.)*.012`
    : `${number(options.waterLevel??WORLD.waterY)}+vSurfaceWorld.z*${number(options.waterSlope??0)}`;
  material.userData.groundSurface = {version: 2, kind: options.kind ?? 'soil', seed: S.seed};
  liveMaterials.set(material,texture);
  material.addEventListener('dispose', () => {if(liveMaterials.delete(material))releaseGroundDetailTexture(owner,texture);});
  material.onBeforeCompile = function(shader, renderer) {
    previous.call(this, shader, renderer);
    shader.uniforms.uGroundDetail = {value: texture}; shader.uniforms.uGroundDebug = debug;
    shader.vertexShader = `varying vec3 vSurfaceWorld;varying vec3 vSurfaceWorldNormal;${options.habitatAttribute ? 'attribute vec3 surfaceHabitat;varying vec3 vSurfaceHabitat;' : ''}\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
      vec4 surfacePosition=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        surfacePosition=instanceMatrix*surfacePosition;
      #endif
      vSurfaceWorld=(modelMatrix*surfacePosition).xyz;
      vSurfaceWorldNormal=inverseTransformDirection(transformedNormal,viewMatrix);
      ${options.habitatAttribute ? 'vSurfaceHabitat=surfaceHabitat;' : ''}
      #include <project_vertex>`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vSurfaceWorld;
      varying vec3 vSurfaceWorldNormal;
      ${options.habitatAttribute ? 'varying vec3 vSurfaceHabitat;' : ''}
      uniform sampler2D uGroundDetail;
      uniform int uGroundDebug;
      vec4 surfaceTile(vec3 p,vec3 weights){
        return texture2D(uGroundDetail,p.zy)*weights.x+texture2D(uGroundDetail,p.xz)*weights.y+texture2D(uGroundDetail,p.xy)*weights.z;
      }
      vec3 surfaceBump(vec3 position,vec3 baseNormal,vec2 heightGradient){
        vec3 dx=dFdx(position),dy=dFdy(position);
        vec3 r1=cross(dy,baseNormal),r2=cross(baseNormal,dx);
        float determinant=dot(dx,r1);
        vec3 gradient=sign(determinant)*(heightGradient.x*r1+heightGradient.y*r2);
        return normalize(max(abs(determinant),1.e-10)*baseNormal-gradient);
      }
      vec3 surfaceDiagnostic=vec3(0.);
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      // World-unit triplanar coordinates keep the same scale on a trail, bank and vertical face.
      vec3 surfaceWorldNormal=normalize(vSurfaceWorldNormal);
      vec3 surfaceAxes=pow(abs(surfaceWorldNormal),vec3(4.));
      surfaceAxes/=max(dot(surfaceAxes,vec3(1.)),.0001);
      vec3 surfaceWeights=clamp(${weights},0.,1.);
      float compacted=surfaceWeights.x,stone=surfaceWeights.z;
      float footprint=max(length(dFdx(vSurfaceWorld)),length(dFdy(vSurfaceWorld)));
      float aggregateVisibility=1.-smoothstep(${S.aggregateFade.map(number).join(',')},footprint);
      float grainVisibility=1.-smoothstep(${S.grainFade.map(number).join(',')},footprint);
      vec4 broad=surfaceTile(vSurfaceWorld/${number(S.patchSpan)},surfaceAxes);
      vec4 aggregate=surfaceTile(vSurfaceWorld/${number(S.aggregateSpan)},surfaceAxes);
      vec4 grain=surfaceTile(vSurfaceWorld/${number(S.grainSpan)}+vec3(.31,.73,.17),surfaceAxes);
      float structure=clamp(.5+(broad.a-.5)*1.35+(aggregate.a-.5)*1.4,0.,1.);
      float surfaceWaterY=${waterHeight};
      float lowStone=stone*(1.-smoothstep(surfaceWaterY+.18,surfaceWaterY+2.,vSurfaceWorld.y));
      float moisture=clamp(max(surfaceWeights.y,lowStone)*(.55+.45*structure),0.,1.);
      float broadStoneHeight=(broad.g-.5)*${number(S.stoneRelief)}*stone;
      float soilHeight=(aggregate.r-.5)*mix(${number(S.soilRelief)},${number(S.compactedRelief)},compacted);
      float stoneGrain=mix(${range(S.stoneGrainRelief)}.x,${range(S.stoneGrainRelief)}.y,structure);
      float weatheredStoneHeight=(aggregate.a-.5)*${number(S.stoneWeatheringRelief)}+(aggregate.r-.5)*stoneGrain;
      float aggregateHeight=mix(soilHeight,weatheredStoneHeight,stone);
      float grainHeight=(grain.r-.5)*${number(S.grainRelief)}*(1.-compacted*.5)*(1.-stone*.35);
      float relief=broadStoneHeight+aggregateHeight*aggregateVisibility+grainHeight*grainVisibility;
      // Differentiate the fields before applying derivative-based filters. Nested derivatives are undefined in GLSL ES.
      // Large rock joints retain their own mip-filtered footprint when soil grains become subpixel.
      vec2 heightGradient=vec2(dFdx(broadStoneHeight),dFdy(broadStoneHeight))+vec2(dFdx(aggregateHeight),dFdy(aggregateHeight))*aggregateVisibility+vec2(dFdx(grainHeight),dFdy(grainHeight))*grainVisibility;
      float dryRoughness=mix(mix(${range(S.drySoilRoughness)}.x,${range(S.drySoilRoughness)}.y,structure),mix(${range(S.compactedRoughness)}.x,${range(S.compactedRoughness)}.y,structure),compacted);
      dryRoughness=mix(dryRoughness,mix(${range(S.dryStoneRoughness)}.x,${range(S.dryStoneRoughness)}.y,structure),stone);
      float surfaceRoughness=mix(dryRoughness,mix(${range(S.wetStoneRoughness)}.x,${range(S.wetStoneRoughness)}.y,structure),moisture*mix(.58,1.,stone));
      vec3 detailedNormal=surfaceBump(-vViewPosition,normal,heightGradient*${number(S.normalStrength)});
      // Bounded unresolved-band energy broadens distant highlights without differentiating a perturbed normal again.
      float variance=.025*(1.-grainVisibility)+.035*(1.-aggregateVisibility);
      surfaceRoughness=clamp(sqrt(surfaceRoughness*surfaceRoughness+variance),.25,1.);
      float aggregateTone=mix((aggregate.r-.5)*mix(.34,.24,compacted),(aggregate.a-.5)*.26+(aggregate.r-.5)*.16,stone);
      float tone=1.+(broad.a-.5)*.25+(broad.g-.5)*.52*stone+aggregateTone*aggregateVisibility+(grain.b-.12)*.1*grainVisibility;
      float mineral=aggregate.b*aggregateVisibility*mix(.13,.21,stone)*(1.-compacted*.55);
      vec3 surfaceColor=diffuseColor.rgb*tone;
      surfaceColor=mix(surfaceColor,surfaceColor*vec3(1.15,1.10,1.01)+vec3(.025),mineral);
      surfaceColor*=1.-moisture*${number(S.wetDarkening)};
      if(uGroundDebug!=6){diffuseColor.rgb=surfaceColor;roughnessFactor=surfaceRoughness;normal=detailedNormal;}
      if(uGroundDebug==1)surfaceDiagnostic=vec3(surfaceRoughness);
      if(uGroundDebug==2)surfaceDiagnostic=inverseTransformDirection(detailedNormal,viewMatrix)*.5+.5;
      if(uGroundDebug==3)surfaceDiagnostic=vec3(clamp(.5+relief*5.,0.,1.));
      if(uGroundDebug==4)surfaceDiagnostic=vec3(moisture);
      if(uGroundDebug==5)surfaceDiagnostic=mix(vec3(.18,.36,.08),vec3(.64,.30,.10),compacted)*(1.-stone)+vec3(.5,.58,.68)*stone;
    `);
    // Diagnostics bypass lighting, tone mapping and fog; the production path remains Three's PBR.
    shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif(uGroundDebug>0&&uGroundDebug<6)gl_FragColor=vec4(surfaceDiagnostic,1.);');
  };
  material.customProgramCacheKey = () => `${previousKey}:ground-surfaces-v2:${JSON.stringify(options)}:${JSON.stringify(S)}`;
  material.needsUpdate = true;
  return material;
}

export function createStoneSurface(owner: Resources, color: THREE.ColorRepresentation = '#9ca9a0', vertexColors = false, water: Pick<SurfaceOptions,'waterLevel'|'waterSlope'|'outerRiver'> = {}) {
  return applyGroundSurface(owner.own(new THREE.MeshStandardMaterial({color, vertexColors, roughness: .79, metalness: 0})), owner, {kind: 'stone',...water});
}
