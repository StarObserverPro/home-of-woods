import * as THREE from 'three';
import {NEAR_DETAIL} from '../content/forest-detail.ts';
import type {Resources} from './resources.ts';

const levelsPerUnit = 1024;
const burialMargin = .02;
const beginSquared = (NEAR_DETAIL.draw - NEAR_DETAIL.fade) ** 2;
const endSquared = NEAR_DETAIL.draw ** 2;

/** The fractional part keeps the rock's contact band. The integer part
 * stores its measured exposure plus a burial margin in the same float. */
export function packStoneContactBand(band: number, exposure?: number) {
  return exposure === undefined ? band : Math.ceil((exposure + burialMargin) * levelsPerUnit) + band;
}

export type StoneSinkActor = {value: THREE.Vector2};

export const stoneSinkVertexGLSL = `
uniform vec2 uStoneSinkActor;
float stoneSinkDepth(vec2 stoneRoot, float packedBand) {
  vec2 fromActor = stoneRoot - uStoneSinkActor;
  float sink = smoothstep(${beginSquared.toFixed(4)}, ${endSquared.toFixed(4)}, dot(fromActor, fromActor));
  return sink * floor(packedBand) * ${(1 / levelsPerUnit).toFixed(10)};
}`;

/** Mixed batches already cast a real shadow. Move only their small rows in
 * the same depth pass, using the same contact float as the color material. */
export function createStoneSinkDepth(owner: Resources, actor: StoneSinkActor) {
  const material = owner.own(new THREE.MeshDepthMaterial());
  material.customProgramCacheKey = () => 'stone-sink-depth-v1';
  material.onBeforeCompile = shader => {
    shader.uniforms.uStoneSinkActor = actor;
    shader.vertexShader = 'attribute vec4 rockContactTint;\n' + stoneSinkVertexGLSL + '\n' + shader.vertexShader.replace(
      '#include <project_vertex>', `#include <project_vertex>
      vec2 stoneRoot = (modelMatrix * instanceMatrix[3]).xz;
      mvPosition -= viewMatrix[1] * stoneSinkDepth(stoneRoot, rockContactTint.w);
      gl_Position = projectionMatrix * mvPosition;`,
    );
  };
  return material;
}
