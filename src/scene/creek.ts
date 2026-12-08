import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { WATER_BUDGET } from '../content/scene-props.ts';
import type { Resources } from './resources.ts';
import { buildCreekSurfaceGeometry, buildCreekWaterSurfaces, createCreekShader, CREEK_DEBUG_MODES, type CreekDebugMode } from './creek-surface.ts';
import { createCreekRapids } from './creek-rapids.ts';
import { createSurfaceViewDemand } from './surface-view-demand.ts';

type CreekLighting = {sunDirection: THREE.Vector3; sunColor: THREE.Color; sunIntensity: number};

export function createCreek(r: Resources, surface: THREE.Mesh, extensions: THREE.BufferGeometry[] = [], terrain?:{ground:THREE.BufferGeometry;apron:THREE.BufferGeometry}) {
  const group = new THREE.Group(); group.name = 'reflective-creek-and-rapids';
  const waterDomain=terrain?buildCreekWaterSurfaces(terrain.ground,terrain.apron):null;
  if(waterDomain){
    // The hidden navigation pick surface shares the exact visible footprint.
    // Its previous cached geometry remains owned by Resources.
    surface.geometry=r.own(waterDomain.main);
    extensions=waterDomain.extensions.map(geometry=>r.own(geometry));
  }
  const geometry = r.own(buildCreekSurfaceGeometry(surface.geometry).rotateX(Math.PI / 2));
  const reflector = new Reflector(geometry, { textureWidth: WATER_BUDGET.desktopSize, textureHeight: WATER_BUDGET.desktopSize,
    multisample: 0, clipBias: .005, shader: createCreekShader() });
  reflector.rotation.x = -Math.PI / 2; reflector.position.copy(surface.position);
  reflector.name = 'bounded-planar-river-reflection'; group.add(reflector);
  const material = reflector.material as THREE.ShaderMaterial; r.own(material);
  // The authoritative bed and deposited bars remain visible through shallow water.
  material.transparent = true; material.depthWrite = false;
  const reflectionTarget = r.own(reflector.getRenderTarget()); surface.visible = false;
  const extensionMeshes = extensions.map((extension, i) => {
    const mesh = new THREE.Mesh(r.own(buildCreekSurfaceGeometry(extension).rotateX(Math.PI / 2)), material);
    mesh.rotation.x = -Math.PI / 2; mesh.position.copy(surface.position);
    mesh.name = i === 0 ? 'upstream-continuation' : 'downstream-continuation'; group.add(mesh); return mesh;
  });
  const rapids = createCreekRapids(r); group.add(rapids.group);
  const reflectionDemand = createSurfaceViewDemand([reflector, ...extensionMeshes]);
  const original = reflector.onBeforeRender;
  let frame = 0, passes = 0, enabled = true, reduced = false, disposed = false, mobile = false;
  let visualTime = 0, invalidated = true, lastDay = 1, reflectionPending = true;
  let reflectionInView: boolean | null = null;
  let reviewTime: number | null = null, reviewResumeTime = 0, debugMode: CreekDebugMode = 'final';
  const reflectedCameraWorld = new THREE.Matrix4(), reflectedProjection = new THREE.Matrix4();
  let hasReflectedCamera = false;
  const surfaceTriangles = [geometry, ...extensionMeshes.map(mesh => mesh.geometry)].reduce((n, g) => n + (g.index?.count ?? 0) / 3, 0);
  const updateReflectionView = (camera: THREE.Camera) => {
    const visible = reflectionDemand.visibleFrom(camera);
    // No water callback runs when the entire river is frustum-culled. The real
    // frame owner also calls this, so its next visible frame refreshes at once.
    if (!visible || reflectionInView === false && visible) invalidated = true;
    reflectionInView = visible;
    return visible;
  };
  // All reaches share one mean-plane reflection, refreshed by the first visible
  // draw. Small geometric waves perturb its lookup; there is no second mirror.
  const beforeWater: THREE.Object3D['onBeforeRender'] = function(renderer, scene, camera, geometry, mat, group) {
    if (disposed || !reflectionPending) return;
    reflectionPending = false; frame++;
    // Reduced motion freezes the water field, not the view of its surroundings.
    // Compare the actual draw camera so routes, orbit interpolation and zoom all
    // refresh the same bounded mirror cache without bypassing its frame budget.
    const cameraChanged = !hasReflectedCamera || !reflectedCameraWorld.equals(camera.matrixWorld) || !reflectedProjection.equals(camera.projectionMatrix);
    if (!enabled || !updateReflectionView(camera) || (!invalidated && ((reduced && !cameraChanged) || frame % (mobile ? WATER_BUDGET.mobileInterval : WATER_BUDGET.interval) !== 0))) return;
    invalidated = false;
    const auto = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    try {
      for (const mesh of extensionMeshes) mesh.visible = false;
      original.call(reflector, renderer, scene, camera, geometry, mat, group);
      reflectedCameraWorld.copy(camera.matrixWorld); reflectedProjection.copy(camera.projectionMatrix); hasReflectedCamera = true;
      material.uniformsNeedUpdate = true; passes++;
    } finally {
      for (const mesh of extensionMeshes) mesh.visible = true;
      renderer.shadowMap.autoUpdate = auto;
    }
  };
  reflector.onBeforeRender = beforeWater;
  for (const mesh of extensionMeshes) mesh.onBeforeRender = beforeWater;
  return {
    group, reflectionTarget,
    reflectionVisibleFrom: (camera: THREE.Camera) => !disposed && reflectionDemand.visibleFrom(camera),
    update(time: number, day: number, reduce: boolean, reflect: boolean, isMobile: boolean, light?: CreekLighting, camera?: THREE.Camera) {
      if (disposed) return;
      reflectionPending = true;
      if (camera) updateReflectionView(camera);
      if (reviewTime !== null) visualTime = reviewTime;
      else if (!reduce) visualTime = time;
      reduced = reduce;
      if (enabled !== reflect || Math.abs(lastDay - day) > .04) { invalidated = true; lastDay = day; }
      enabled = reflect;
      if (mobile !== isMobile) {
        mobile = isMobile;
        const size = mobile ? WATER_BUDGET.mobileSize : WATER_BUDGET.desktopSize;
        reflectionTarget.setSize(size, size); invalidated = true;
      }
      material.uniforms.time.value = visualTime; material.uniforms.day.value = day;
      material.uniforms.hasReflection.value = enabled ? 1 : 0;
      material.uniforms.debugMode.value = CREEK_DEBUG_MODES[debugMode];
      if (light) {
        material.uniforms.sunDirection.value.copy(light.sunDirection);
        material.uniforms.sunColor.value.copy(light.sunColor);
      }
      material.uniforms.sunIntensity.value = light?.sunIntensity ?? 0;
      rapids.update(visualTime, day);
    },
    setReview(seconds: number, mode: CreekDebugMode) {
      if (reviewTime === null) reviewResumeTime = visualTime;
      reviewTime = seconds; debugMode = mode; rapids.setDebugMode(mode); invalidated = true;
    },
    clearReview() {
      // A sampled frame must not become the frozen live phase after inspection.
      if (reviewTime !== null) visualTime = reviewResumeTime;
      reviewTime = null; debugMode = 'final'; rapids.setDebugMode('final'); invalidated = true;
    },
    invalidate() { invalidated = true; },
    stats: () => ({ reflectionSize: mobile ? WATER_BUDGET.mobileSize : WATER_BUDGET.desktopSize,
      interval: mobile ? WATER_BUDGET.mobileInterval : WATER_BUDGET.interval, reflectionPasses: passes,
      renderTargets: 1, surfaceTriangles, reflectionBounds: reflectionDemand.bounds, reflectionInView, waterDomain:waterDomain?.stats??null, rocks: rapids.stats().rocks, spray: rapids.stats().spray,
      foam: rapids.stats().foam, rapids: rapids.stats(), visualTime, debugMode, enabled, disposed }),
    dispose() {
      if (disposed) return; disposed = true; surface.visible = true; group.removeFromParent(); group.clear();
    },
  };
}
