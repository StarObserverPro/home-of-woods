import * as THREE from 'three';
import type { Resources } from '../resources.ts';
import { CABIN_SURFACES } from '../../content/cabin-surfaces.ts';

export type CabinWoodFinish = 'log' | 'weathered' | 'sawn' | 'deck';
export type CabinSurfaceDebug = 'beauty' | 'albedo' | 'roughness' | 'normal' | 'identity' | 'clay';
export type CabinGrainAxis = 'x' | 'y' | 'z';
type Coordinates = { seed: string | number; units?: number; axis?: CabinGrainAxis; bounds?: THREE.Box3 };
type SurfaceSpec = { kind: 'wood' | 'stone'; finish: CabinWoodFinish };
type SurfaceBinding = { owner: Resources; spec: SurfaceSpec; debug: { value: number } };
const axes: CabinGrainAxis[] = ['x', 'y', 'z'];
export const CABIN_SURFACE_DEBUG_MODES: readonly CabinSurfaceDebug[] = ['beauty', 'albedo', 'roughness', 'normal', 'identity', 'clay'];
const modes = CABIN_SURFACE_DEBUG_MODES;
const bindings = new WeakMap<THREE.MeshStandardMaterial, SurfaceBinding>();
const caches = new WeakMap<Resources, Map<string, THREE.MeshStandardMaterial>>();

function seedValue(seed: string | number) {
  let hash = 2166136261;
  for (const letter of String(seed)) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  return (hash >>> 0) / 4294967296;
}

/** The frame is captured before component rotation/translation/merging. Its
 * units do not depend on how many boards share a material or on board length. */
function coordinates<T extends THREE.BufferGeometry>(geometry: T, options: Coordinates, wood: boolean): T {
  const units = options.units ?? 1;
  if (!(Number.isFinite(units) && units > 0)) throw new RangeError('Cabin texture units must be positive');
  geometry.computeBoundingBox();
  // A cutaway wall can have several disjoint meshes while retaining one
  // authored frame, so a section cut never restarts its grain or knot field.
  const bounds = options.bounds ?? geometry.boundingBox;
  if (!bounds || bounds.isEmpty()) throw new Error('Cabin surface needs finite geometry');
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  if (![...size.toArray(), ...center.toArray()].every(Number.isFinite)) throw new Error('Cabin surface needs finite geometry');
  const along = options.axis ?? axes.reduce((a, b) => size[a] >= size[b] ? a : b);
  const frame = wood ? [along, ...axes.filter(axis => axis !== along)] : axes;
  const position = geometry.getAttribute('position');
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const normal = geometry.getAttribute('normal');
  const coord = new Float32Array(position.count * 3), frameNormal = new Float32Array(position.count * 3);
  const part = new Float32Array(position.count * 4), seed = seedValue(options.seed);
  const component = (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, axis: CabinGrainAxis, i: number) =>
    axis === 'x' ? attribute.getX(i) : axis === 'y' ? attribute.getY(i) : attribute.getZ(i);
  for (let i = 0; i < position.count; i++) {
    frame.forEach((axis, j) => {
      coord[i * 3 + j] = (component(position, axis, i) - center[axis]) * units;
      frameNormal[i * 3 + j] = component(normal, axis, i);
      part[i * 4 + j + 1] = Math.max(.0001, size[axis] * units / 2);
    });
    part[i * 4] = seed;
  }
  geometry.setAttribute('cabinCoord', new THREE.BufferAttribute(coord, 3));
  geometry.setAttribute('cabinFrameNormal', new THREE.BufferAttribute(frameNormal, 3));
  geometry.setAttribute('cabinPart', new THREE.BufferAttribute(part, 4));
  geometry.userData.cabinSurface = { kind: wood ? 'wood' : 'stone', axis: wood ? along : null, seed: options.seed, units };
  return geometry;
}

export function cabinWoodCoordinates<T extends THREE.BufferGeometry>(geometry: T, options: Coordinates): T {
  return coordinates(geometry, options, true);
}
export function cabinStoneCoordinates<T extends THREE.BufferGeometry>(geometry: T, options: Omit<Coordinates, 'axis'>): T {
  return coordinates(geometry, options, false);
}

const commonGLSL = /* glsl */`
varying vec3 vCabinCoord;
varying vec3 vCabinFrameNormal;
varying vec4 vCabinPart;
uniform float cabinSurfaceDebug;
float cabinHash(vec3 p) {
  p = fract(p * .1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float cabinNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(cabinHash(i), cabinHash(i + vec3(1.,0.,0.)), f.x),
                 mix(cabinHash(i + vec3(0.,1.,0.)), cabinHash(i + vec3(1.,1.,0.)), f.x), f.y),
             mix(mix(cabinHash(i + vec3(0.,0.,1.)), cabinHash(i + vec3(1.,0.,1.)), f.x),
                 mix(cabinHash(i + vec3(0.,1.,1.)), cabinHash(i + vec3(1.,1.,1.)), f.x), f.y), f.z);
}
float cabinResolved(float footprint, float spacing) {
  return 1. - smoothstep(spacing / ${CABIN_SURFACES.filterStartPixels.toFixed(1)}, spacing / ${CABIN_SURFACES.filterEndPixels.toFixed(1)}, footprint);
}
float cabinBand(float phase) {
  float aa = min(.42, max(.045, fwidth(phase) * .65));
  float stripe = abs(fract(phase) - .5);
  return 1. - smoothstep(.15 - aa, .15 + aa, stripe);
}
// Surface-gradient bump: relief is measured in the same scene units as the
// captured coordinates. It remains unchanged when a component is merged.
vec3 cabinReliefNormal(vec3 viewPosition, vec3 surfaceNormal, vec2 heightGradient, float faceDirection) {
  vec3 dx = dFdx(viewPosition), dy = dFdy(viewPosition);
  vec3 rx = cross(dy, surfaceNormal), ry = cross(surfaceNormal, dx);
  float determinant = dot(dx, rx) * faceDirection;
  vec3 gradient = sign(determinant) * (heightGradient.x * rx + heightGradient.y * ry)
    / max(abs(determinant), 1e-10);
  gradient *= min(1., ${CABIN_SURFACES.maxNormalSlope.toFixed(2)} / max(length(gradient), 1e-5));
  return normalize(surfaceNormal - gradient);
}
`;

function woodGLSL(finish: CabinWoodFinish) {
  const log = finish === 'log', weathered = finish === 'weathered', deck = finish === 'deck';
  const growth = CABIN_SURFACES.wood.growth[finish];
  return /* glsl */`
  vec3 cabinP = vCabinCoord;
  vec3 cabinN = normalize(vCabinFrameNormal);
  float cabinSeed = vCabinPart.x * 81.71;
  float cabinFootprint = max(length(dFdx(cabinP)), length(dFdy(cabinP)));
  float cabinEnd = smoothstep(.68, .96, abs(cabinN.x));
  float cabinCoarse = cabinNoise(vec3(cabinP.x * .43, cabinP.yz * 2.3) + cabinSeed);
  float cabinPithAngle = cabinSeed * 3.13;
  vec2 cabinPith = vec2(cos(cabinPithAngle), sin(cabinPithAngle)) * vCabinPart.zw * ${log || weathered ? '.24' : '1.45'};
  vec2 cabinCross = cabinP.yz - cabinPith;
  float cabinAcross = abs(cabinN.y) < abs(cabinN.z) ? cabinP.y : cabinP.z;
  float cabinAcrossHalfSize = abs(cabinN.y) < abs(cabinN.z) ? vCabinPart.z : vCabinPart.w;
  float cabinKnotX = (fract(cabinSeed * .71) - .5) * vCabinPart.y * 1.55;
  float cabinKnotAcross = (fract(cabinSeed * 1.31) - .5) * cabinAcrossHalfSize * 1.2;
  float cabinHasKnot = step(${log ? '.42' : '.65'}, fract(cabinSeed * 1.73)) * (1. - cabinEnd);
  float cabinKnot = exp(-pow((cabinP.x - cabinKnotX) / ${log ? '.64' : '.29'}, 2.)
    -pow((cabinAcross - cabinKnotAcross) / ${log ? '.19' : '.115'}, 2.)) * cabinHasKnot;
  // The growth cylinder continues into the cut end. Broad branch scars have
  // elliptical rings and gently deflect the neighbouring lengthwise fibres.
  float cabinWarp = ${log ? '.044 * sin(cabinP.x * .56 + cabinSeed) + .020 * sin(cabinP.x * 1.37 + cabinSeed)' : '.024 * sin(cabinP.x * .83 + cabinSeed) + .008 * sin(cabinP.x * 2.07 + cabinSeed)'}
    + ${log ? '.048' : '.028'} * (cabinCoarse - .5);
  float cabinRadius = length(cabinCross * vec2(1., .92));
  // Slow dilation keeps fibres coherent while avoiding a row of equal-width
  // router grooves. Use the same field on side and end faces.
  float cabinGrowthSpacing = ${growth.spacing.toFixed(3)} * (1. + .10 * sin(cabinP.x * .63 + cabinSeed));
  float cabinGrowthPhase = (cabinRadius + cabinWarp + cabinKnot * ${log ? '.085' : '.045'}) / cabinGrowthSpacing;
  float cabinGrainFade = cabinResolved(cabinFootprint, cabinGrowthSpacing);
  float cabinGrowthAA = min(.42, max(${growth.softness.toFixed(3)}, fwidth(cabinGrowthPhase) * .65));
  float cabinGrowthWidth = .14 + .045 * sin(cabinP.x * .71 + cabinSeed);
  float cabinGrowth = ((1. - smoothstep(cabinGrowthWidth - cabinGrowthAA, cabinGrowthWidth + cabinGrowthAA,
    abs(fract(cabinGrowthPhase) - .5))) - .28) * cabinGrainFade;
  float cabinKnotRadius = length(vec2((cabinP.x - cabinKnotX) * .43, cabinAcross - cabinKnotAcross));
  float cabinKnotBands = (cabinBand(cabinKnotRadius / .105) - .30) * (1. - smoothstep(.10, .36, cabinKnotRadius))
    * cabinHasKnot * cabinResolved(cabinFootprint, .105);
  float cabinFibreFade = cabinResolved(cabinFootprint, ${CABIN_SURFACES.wood.fibreSpacing.toFixed(3)});
  float cabinFibre = (cabinNoise(vec3(cabinP.x * 1.35, cabinCross * 44.) + cabinSeed + 9.2) - .5) * cabinFibreFade;
  float cabinEndDistance = max(0., vCabinPart.y - abs(cabinP.x));
  float cabinCheckRun = mix(.25, .80, fract(cabinSeed * 3.17));
  float cabinEndCheck = 1. - smoothstep(cabinCheckRun * .12, cabinCheckRun, cabinEndDistance);
  vec2 cabinCheckDirection = vec2(cos(cabinSeed), sin(cabinSeed));
  float cabinCheckDistance = abs(dot(cabinCross, cabinCheckDirection))
    + .003 * sin(cabinP.x * 15. + cabinSeed);
  float cabinCheckAA = max(.002, fwidth(cabinCheckDistance));
  float cabinSplit = (1. - smoothstep(${CABIN_SURFACES.wood.splitWidth.toFixed(3)} - cabinCheckAA,
    ${CABIN_SURFACES.wood.splitWidth.toFixed(3)} + cabinCheckAA, cabinCheckDistance))
    * cabinEndCheck * smoothstep(.025, .11, cabinRadius)
    * cabinResolved(cabinFootprint, .045) * (1. - cabinEnd);
  // Saw marks belong to a cut face. Their strength falls before they can
  // become a distant screen-space moire pattern.
  float cabinSaw = sin((cabinP.y + cabinP.z * .17) * 125. + cabinSeed)
    * cabinEnd * cabinResolved(cabinFootprint, .050);
  float cabinEdgeDistance = min(vCabinPart.z - abs(cabinP.y), vCabinPart.w - abs(cabinP.z));
  float cabinEdgeWear = (1. - smoothstep(.004, .045, cabinEdgeDistance)) * (1. - cabinEnd);
  float cabinWear = ${deck ? '(1. - smoothstep(vCabinPart.y * .17, vCabinPart.y * .70, abs(cabinP.x))) * abs(cabinN.y)' : '.0'};
  float cabinWeather = ${weathered ? '.25' : deck ? '.17' : log ? '.10' : '.06'} * smoothstep(.28, .77, cabinCoarse);
  float cabinTone = .92 + .14 * fract(cabinSeed * 2.37);
  float cabinGrowthContrast = ${growth.contrast.toFixed(3)} * mix(1., .68, cabinEnd);
  diffuseColor.rgb *= cabinTone * (1. + (cabinCoarse - .5) * ${log ? '.24' : '.12'} - cabinGrowth * cabinGrowthContrast
    - cabinFibre * ${log ? '.025' : '.035'} - cabinSplit * .18 - cabinKnot * .08 - cabinKnotBands * .12);
  float cabinGrey = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(cabinGrey * 1.10, cabinGrey * 1.07, cabinGrey), cabinWeather);
  diffuseColor.rgb *= 1. + cabinEdgeWear * .045 + cabinWear * .055 - cabinEnd * .035;
  float cabinHeight = (1. - cabinEnd) * (${growth.relief.toFixed(4)} * (cabinGrowth * .72 + cabinFibre * .25)
    - ${CABIN_SURFACES.wood.splitRelief.toFixed(4)} * cabinSplit - ${log || weathered ? '.0028' : '.0005'} * cabinKnotBands);
  diffuseColor.rgb *= 1. - cabinSaw * .012;
  float cabinRoughDelta = (1. - cabinEnd) * (cabinGrowth * ${log ? '.07' : '.035'} + cabinFibre * .025 + cabinSplit * .055
    + cabinWeather * .15 - cabinEdgeWear * .035 - cabinWear * .12) - cabinEnd * .055;
  vec3 cabinIdentity = vec3(.64, .36, .13);
  `;
}

const stoneGLSL = /* glsl */`
  vec3 cabinP = vCabinCoord;
  float cabinSeed = vCabinPart.x * 113.1;
  float cabinFootprint = max(length(dFdx(cabinP)), length(dFdy(cabinP)));
  float cabinMineral = cabinNoise(cabinP * 3.1 + cabinSeed);
  float cabinChipFade = cabinResolved(cabinFootprint, .10);
  float cabinPoreFade = cabinResolved(cabinFootprint, .029);
  float cabinChips = (cabinNoise(cabinP * 14. + cabinSeed + 7.7) - .5) * cabinChipFade;
  float cabinPores = (cabinNoise(cabinP * 49. + cabinSeed + 41.8) - .5) * cabinPoreFade;
  // Broken mineral planes remain broad. The joints between stones are actual
  // masonry geometry, not a rectangular grid painted across the whole plinth.
  float cabinSeamDistance = abs(cabinMineral - .48);
  float cabinVein = (1. - smoothstep(.015, .065, cabinSeamDistance)) * cabinChipFade;
  float cabinFoot = 1. - smoothstep(.03, min(.35, vCabinPart.z * 1.45), cabinP.y + vCabinPart.z);
  float cabinDamp = cabinFoot * smoothstep(.27, .68, cabinMineral);
  float cabinTone = .88 + .23 * fract(cabinSeed * 3.17);
  diffuseColor.rgb *= cabinTone * (.95 + (cabinMineral - .5) * .25 + cabinChips * .19 + cabinPores * .10 - cabinVein * .08);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.73, .80, .69), cabinDamp * .40);
  float cabinHeight = ${CABIN_SURFACES.stone.relief.toFixed(3)} * (cabinChips * .95 + cabinPores * .24 - cabinVein * .18);
  float cabinRoughDelta = cabinChips * .12 + cabinPores * .08 + cabinVein * .035 - cabinDamp * .07;
  vec3 cabinIdentity = vec3(.38, .48, .55);
`;

function install(material: THREE.MeshStandardMaterial, binding: SurfaceBinding) {
  const { owner, spec, debug } = binding;
  bindings.set(material, binding);
  material.userData.cabinSurface = { kind: spec.kind, finish: spec.finish, units: 'scene', debug: modes[debug.value] };
  material.onBeforeCompile = shader => {
    shader.uniforms.cabinSurfaceDebug = debug;
    shader.vertexShader = `attribute vec3 cabinCoord; attribute vec3 cabinFrameNormal; attribute vec4 cabinPart;
      varying vec3 vCabinCoord; varying vec3 vCabinFrameNormal; varying vec4 vCabinPart;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vCabinCoord = cabinCoord; vCabinFrameNormal = cabinFrameNormal; vCabinPart = cabinPart;`);
    shader.fragmentShader = commonGLSL + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + (spec.kind === 'wood' ? woodGLSL(spec.finish) : stoneGLSL) + `
      if (cabinSurfaceDebug > 4.5) { diffuseColor.rgb = vec3(.43); cabinHeight = 0.; }`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = cabinSurfaceDebug > 4.5 ? .85 : clamp(roughnessFactor + cabinRoughDelta, .56, .98);`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal = cabinReliefNormal(-vViewPosition, normal, vec2(dFdx(cabinHeight), dFdy(cabinHeight)), faceDirection);
      // Weather wrappers run before this anchor; clay remains a neutral
      // geometry inspection even when rain or snow is active.
      if (cabinSurfaceDebug > 4.5) { diffuseColor.rgb = vec3(.43); roughnessFactor = .85; }`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
      if (cabinSurfaceDebug > .5 && cabinSurfaceDebug < 4.5) {
        if (cabinSurfaceDebug < 1.5) gl_FragColor.rgb = linearToOutputTexel(vec4(diffuseColor.rgb, 1.)).rgb;
        else if (cabinSurfaceDebug < 2.5) gl_FragColor.rgb = vec3(roughnessFactor);
        else if (cabinSurfaceDebug < 3.5) gl_FragColor.rgb = normal * .5 + .5;
        else gl_FragColor.rgb = cabinIdentity;
      }`);
  };
  material.customProgramCacheKey = () => `how-cabin-surface-v2:${spec.kind}:${spec.finish}`;
  // Three's base clone intentionally drops shader hooks. Faded building
  // variants keep their surface layer, while weather/AO bind their own hooks.
  material.clone = function () {
    if (owner.disposed) throw new Error('Resource owner destroyed');
    const result = owner.own(new THREE.MeshStandardMaterial().copy(this));
    install(result, { owner, spec: { ...spec }, debug });
    return result as typeof this;
  };
  return material;
}

function materialFor(owner: Resources, color: THREE.ColorRepresentation, spec: SurfaceSpec) {
  if (owner.disposed) throw new Error('Resource owner destroyed');
  let cache = caches.get(owner);
  if (!cache) { cache = new Map(); caches.set(owner, cache); }
  const colorValue = new THREE.Color(color);
  const key = `${spec.kind}:${spec.finish}:${colorValue.getHexString()}`;
  const existing = cache.get(key); if (existing) return existing;
  const roughness = spec.kind === 'wood' ? CABIN_SURFACES.wood.roughness[spec.finish] : CABIN_SURFACES.stone.roughness;
  const material = owner.own(new THREE.MeshStandardMaterial({ color: colorValue, roughness, metalness: 0 }));
  material.name = `cabin-${spec.kind}-${spec.finish}`;
  install(material, { owner, spec, debug: { value: 0 } });
  cache.set(key, material);
  return material;
}

export function cabinWoodMaterial(owner: Resources, color: THREE.ColorRepresentation, finish: CabinWoodFinish = 'weathered') {
  return materialFor(owner, color, { kind: 'wood', finish });
}
export function cabinStoneMaterial(owner: Resources, color: THREE.ColorRepresentation) {
  return materialFor(owner, color, { kind: 'stone', finish: 'weathered' });
}

/** Explicit cross-owner copy for a room: retain the procedural surface, never
 * the source scene's live weather, canopy or AO uniform owners. */
export function cloneCabinSurfaceMaterial(owner: Resources, source: THREE.MeshStandardMaterial) {
  if (owner.disposed) throw new Error('Resource owner destroyed');
  const result = owner.own(new THREE.MeshStandardMaterial().copy(source));
  const binding = bindings.get(source);
  if (binding) install(result, { owner, spec: { ...binding.spec }, debug: { value: binding.debug.value } });
  return result;
}

export function setCabinSurfaceDebug(target: THREE.Object3D | THREE.Material, mode: CabinSurfaceDebug) {
  const set = (material: THREE.Material) => {
    if (!(material instanceof THREE.MeshStandardMaterial)) return;
    const binding = bindings.get(material); if (!binding) return;
    binding.debug.value = modes.indexOf(mode);
    material.userData.cabinSurface.debug = mode;
  };
  if (target instanceof THREE.Material) set(target);
  else target.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    (Array.isArray(object.material) ? object.material : [object.material]).forEach(set);
  });
}
