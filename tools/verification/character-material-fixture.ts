// Browser-only verification imports the production factories through Vite's single Three instance.
export * as THREE from 'three';
export {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
export {clone} from 'three/addons/utils/SkeletonUtils.js';
export {Resources} from '../../src/scene/resources.ts';
export {applyCharacterSurfaces,createCharacterSurfaceDebug} from '../../src/scene/character-surfaces.ts';
export {createInteriorMaterials} from '../../src/scene/lighting/interior-materials.ts';
export {createInteriorLighting} from '../../src/scene/lighting/interior-lighting.ts';
export {createSkySample,sampleSkyLight} from '../../src/scene/lighting/sky-light.ts';
export {loadReviewPlayer,createReviewPlayer} from './character-review-fixture.ts';
