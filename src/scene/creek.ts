import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { WATER_BUDGET } from '../content/scene-props.ts';
import type { Resources } from './resources.ts';
import { buildCreekSurfaceGeometry, buildCreekWaterSurfaces, createCreekShader, CREEK_DEBUG_MODES, type CreekDebugMode } from './creek-surface.ts';
import { createCreekRapids } from './creek-rapids.ts';
import { createSurfaceViewDemand } from './surface-view-demand.ts';
import {createCreekVisibility,type CreekViewport} from './creek-visibility.ts';

type CreekLighting = {sunDirection: THREE.Vector3; sunColor: THREE.Color; sunIntensity: number};
type ReflectionHooks = {before:()=>void;after:()=>void};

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
  const meshes:THREE.Mesh[]=[reflector,...extensionMeshes];
  const plan=waterDomain&&terrain?createCreekVisibility(waterDomain.domain.triangles,terrain.ground):null;
  const reflectionDemand=plan?null:createSurfaceViewDemand(meshes);
  // The old uncut strip has no wet-domain index. Main-game water always
  // uses the original clipped polygons and their matching refined ranges.
  const bands=plan?[1,2].map(tier=>r.own(new THREE.ShaderMaterial({
    name:'creek-W'+tier,defines:{CREEK_BAND:tier},uniforms:material.uniforms,
    vertexShader:material.vertexShader,fragmentShader:material.fragmentShader,transparent:true,depthWrite:false,
  }))):[];
  bands.push(material);
  let lastChange=-1,zeroFrames=0,submittedTriangles=0,reflectionHooks:ReflectionHooks|undefined;
  const counters=()=>({reflectionPasses:0,foamUpdates:0,sprayWrites:0,sprayUploadBytes:0,foamIndexUploadBytes:0});
  const work=counters(),total=counters();
  function applySections(){
    if(!plan||lastChange===plan.changes())return;
    lastChange=plan.changes();submittedTriangles=0;
    for(const mesh of meshes){
      const g=mesh.geometry;
      g.clearGroups();mesh.material=bands;
      for(const {section,start,count} of g.userData.sections){
        const tier=plan.tier(g.userData.reach,section);
        if(!tier)continue;
        const previous=g.groups.at(-1);
        if(previous && previous.start+previous.count===start && previous.materialIndex===tier-1)previous.count+=count;
        else g.addGroup(start,count,tier-1);
        submittedTriangles+=count/3;
      }
      mesh.visible=g.groups.length>0;
    }
  }
  const original = reflector.onBeforeRender;
  let frame = 0, passes = 0, enabled = true, reduced = false, disposed = false, mobile = false;
  let visualTime = 0, invalidated = true, lastDay = 1, reflectionPending = true;
  let reflectionInView: boolean | null = null;
  let reviewTime: number | null = null, reviewResumeTime = 0, debugMode: CreekDebugMode = 'final';
  const reflectedCameraWorld = new THREE.Matrix4(), reflectedProjection = new THREE.Matrix4();
  let hasReflectedCamera = false;
  const surfaceTriangles = [geometry, ...extensionMeshes.map(mesh => mesh.geometry)].reduce((n, g) => n + (g.index?.count ?? 0) / 3, 0);
  const reflectionVisibleFrom = (camera:THREE.Camera,viewport?:CreekViewport) => {
    if(disposed||!group.visible||!reflector.layers.test(camera.layers))return false;
    if(!plan)return reflectionDemand!.visibleFrom(camera);
    plan.measure(camera,viewport??{width:760*(camera instanceof THREE.PerspectiveCamera?camera.aspect:1),height:760});
    return !!plan.mirror() && camera.matrixWorld.elements[13]>=surface.position.y;
  };
  const updateReflectionView = (camera: THREE.Camera,viewport?:CreekViewport) => {
    const visible = reflectionVisibleFrom(camera,viewport);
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
    if (!enabled || !(plan?reflectionInView:updateReflectionView(camera)) || camera.matrixWorld.elements[13]<surface.position.y ||
      (!invalidated && ((reduced && !cameraChanged) || frame % (mobile ? WATER_BUDGET.mobileInterval : WATER_BUDGET.interval) !== 0))) return;
    const visibility=meshes.map(mesh=>mesh.visible);
    const auto = renderer.shadowMap.autoUpdate, xr=renderer.xr.enabled, previousTarget=renderer.getRenderTarget();
    renderer.shadowMap.autoUpdate = false;
    try {
      reflectionHooks?.before();
      for (const mesh of extensionMeshes) mesh.visible = false;
      original.call(reflector, renderer, scene, camera, geometry, mat, group);
      reflectedCameraWorld.copy(camera.matrixWorld); reflectedProjection.copy(camera.projectionMatrix); hasReflectedCamera = true;
      material.uniforms.hasReflection.value=1;invalidated=false;
      material.uniformsNeedUpdate = true; passes++;work.reflectionPasses++;total.reflectionPasses++;
    } catch(error) {
      // Reflector restores these itself on success, but an exception during
      // its nested render must not strand the main pass on the mirror target.
      invalidated=true;material.uniforms.hasReflection.value=0;
      renderer.xr.enabled=xr;
      if(renderer.getRenderTarget()!==previousTarget)renderer.setRenderTarget(previousTarget);
      throw error;
    } finally {
      meshes.forEach((mesh,i)=>mesh.visible=visibility[i]);
      renderer.shadowMap.autoUpdate = auto;
      reflectionHooks?.after();
    }
  };
  reflector.onBeforeRender = beforeWater;
  for (const mesh of extensionMeshes) mesh.onBeforeRender = beforeWater;
  return {
    group, reflectionTarget,
    // Share the clipped footprint, before tessellation and camera culling.
    waterFootprint:waterDomain?.domain.triangles??[],
    terrainOccluded:(eye:THREE.Vector3,box:THREE.Box3,nearDistance:number)=>plan?.terrainOccluded(eye,box,nearDistance)??false,
    reflectionVisibleFrom,
    reflectionBounds:()=>plan?.mirror(),
    setReflectionHooks(hooks?:ReflectionHooks){reflectionHooks=hooks;},
    update(time: number, day: number, reduce: boolean, reflect: boolean, isMobile: boolean, light?: CreekLighting, camera?: THREE.Camera,viewport?:CreekViewport) {
      if (disposed) return;
      work.reflectionPasses=0;
      if (camera){updateReflectionView(camera,viewport);applySections();}
      const visible=!camera||!disposed&&group.visible&&reflector.layers.test(camera.layers)&&(plan?plan.visible():!!reflectionInView);
      zeroFrames=visible?0:zeroFrames+1;
      reflectionPending=visible && reflect && reflectionInView!==false;
      if (reviewTime !== null) visualTime = reviewTime;
      else if (!reduce) visualTime = time;
      reduced = reduce;
      if (enabled !== reflect || Math.abs(lastDay - day) > .04) { invalidated = true; lastDay = day; }
      enabled = reflect;
      if (mobile !== isMobile || reflectionTarget.width===1) {
        mobile = isMobile;
        const size = mobile ? WATER_BUDGET.mobileSize : WATER_BUDGET.desktopSize;
        reflectionTarget.setSize(size, size); invalidated = true;
      }
      material.uniforms.time.value = visualTime; material.uniforms.day.value = day;
      material.uniforms.hasReflection.value = enabled && reflectionInView && hasReflectedCamera && !invalidated ? 1 : 0;
      material.uniforms.debugMode.value = CREEK_DEBUG_MODES[debugMode];
      if (light) {
        material.uniforms.sunDirection.value.copy(light.sunDirection);
        material.uniforms.sunColor.value.copy(light.sunColor);
      }
      material.uniforms.sunIntensity.value = light?.sunIntensity ?? 0;
      const activity=rapids.update(visualTime,day,camera?plan?.effectTier:undefined,!visible||!!(camera&&plan&&!plan.hasFoam()));
      Object.assign(work,activity);
      total.foamUpdates+=work.foamUpdates;total.sprayWrites+=work.sprayWrites;
      total.sprayUploadBytes+=work.sprayUploadBytes;total.foamIndexUploadBytes+=work.foamIndexUploadBytes;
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
    park(){
      reflectionPending=false;hasReflectedCamera=false;invalidated=true;
      material.uniforms.hasReflection.value=0;
      reflectionTarget.setSize(1,1);
    },
    invalidate() { invalidated = true; },
    stats: () => {const effects=rapids.stats(),demand=plan?.stats();return { reflectionSize: mobile ? WATER_BUDGET.mobileSize : WATER_BUDGET.desktopSize,
      interval: mobile ? WATER_BUDGET.mobileInterval : WATER_BUDGET.interval, reflectionPasses: passes,
      renderTargets: 1, surfaceTriangles, reflectionBounds: reflectionDemand?.bounds??demand?.sections.length, reflectionInView, waterDomain:waterDomain?.stats??null,
      demand:{...demand,zeroFrames,submittedTriangles},work:{frame:{...work},total:{...total}},reflectionReady:!!material.uniforms.hasReflection.value,
      rocks:effects.rocks,spray:effects.spray,foam:effects.foam,rapids:effects,visualTime,debugMode,enabled,disposed};},
    dispose() {
      if (disposed) return; disposed = true; surface.visible = true; group.removeFromParent(); group.clear();
    },
  };
}
