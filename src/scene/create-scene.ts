import {gatherAtPatch} from '../domain/gathering.ts';
import {createFrameChannelAudit} from './frame-channel-audit.ts';
import {createAtmosphereLite} from './atmosphere-lite.ts';
import type {AtmosphereDebug} from './atmosphere-lite.ts';
import {RAINIER_CAMP} from '../content/rainier-ecology.ts';
import {createOverlookOptics,applyNavigationOptics,overlookAmount} from './overlook-optics.ts';
import type {OverlookOpticsMode} from '../content/overlook-optics.ts';
import {loadImpostorAtlas} from './impostors/runtime.ts';
import type {ImpostorAtlas} from './impostors/runtime.ts';
import {createAnchoredOverlook} from './anchored-overlook.ts';
import type {OrbitPose} from './anchored-overlook.ts';
import {OVERLOOK} from '../content/camera.ts';
import {positionNavigationCamera,updateNavigationForecast} from './camera-forecast.ts';
import {outdoorCameraTarget,followOutdoorCameraTarget} from './camera-framing.ts';
import {navigationZoomForProjection} from './overlook-optics-rules.ts';
import {createCameraHandoff} from './camera-handoff.ts';
import {createCameraClearance} from './camera-clearance.ts';
import {createCameraTreeReveal} from './camera-tree-reveal.ts';
import {exteriorHeight} from '../world/horizon.js';
import {createCampOcclusion} from './lighting/camp-occlusion.ts';
import {createCampShadows} from './lighting/camp-shadows.ts';
import {createCharacterContactShadows} from './lighting/character-contact-shadows.ts';
import {createStreamedForest} from './streamed-forest.ts';
import {FOREST_VIEW} from '../content/forest-detail.ts';
import {createForestPasses} from './forest-passes.ts';
import {createTerrainFootprint} from './forest-depth-layers.ts';
import {createForestViewPlanner} from './forest-view-plan.ts';
import {createForestCrownLod} from './forest-crown-lod.ts';
import {createFrameWorkQueue} from './frame-work-queue.ts';
import {FRAME_WORK_BUDGET} from '../content/frame-budget.ts';
import {createCreekBridge} from './creek-bridge.ts';
import {CREEK_BRIDGE} from '../content/regions.ts';
import {travelAccess} from '../world/regions.ts';
import {travelHeightAt} from '../world/traversal.ts';
import {createHaulPresentation} from './haul-presentation.ts';
import {campLogTransfer} from './camp-log-carry.ts';
import type {CarryIntent} from '../domain/carrying.ts';
import type {InventoryState} from '../domain/inventory.ts';
import type {Point} from '../content/world.ts';
import {createWildlifePresentation} from './wildlife-presentation.ts';
import {wildlifeViews,landmarkInspectionView,foxInspectionView} from '../domain/wildlife.ts';
import type {FoxReviewPose} from './fox-expression.ts';
import type {RarityVfxMode} from '../content/item-vfx.ts';
import {createWoodcraftPresentation} from './woodcraft-presentation.ts';
import {WOODCRAFT,insideWoodcraft} from '../content/woodcraft.ts';
import {createWorkshopPresentation} from './workshop-presentation.ts';
import {createCabinEaves} from './cabin/eaves.ts';
import {createHousingPresentation} from './housing-presentation.ts';
import {createLifePresentation} from './life-presentation.ts';
import {createTrailRestPresentation,trailRestFraming} from './trail-rest-presentation.ts';
import type {TrailRestId} from '../content/trail-rest.ts';
import {createBroomPresentation} from './broom-presentation.ts';
import type {BroomUseEvent} from '../domain/broom.ts';
import type {MealCommitted} from '../domain/food.ts';
import {nearestPrepTable} from '../domain/kitchen-whimsy.ts';
import type {WhimsyMode} from '../content/whimsy-display.ts';
import {diningReadingSpot} from '../domain/housing.ts';
import type {SeatContact} from './seated-pose.ts';
import {SEAT_DEFINITION,WORKBENCH} from '../content/workshop.ts';
import {HOUSING,isHousingFurniture} from '../content/housing.ts';
import {createMerchantWagon} from './merchant-wagon.ts';
import type {PlacementDraft} from '../domain/furniture-placement.ts';
import {CAMP_VISITOR} from '../content/characters.ts';
import {createUnderstory} from './understory.js';
import {createNearDetailShadows} from './lighting/near-detail-shadows.ts';
import {treeVisual} from '../world/tree-appearance.ts';
import {CAMP_REGENERATION_STRIPS} from '../content/camp-woodland.ts';
import {workTargets} from '../world/felling-footwork.ts';
import {forestryBeat} from '../content/forestry.ts';
import {forestryPrompt,canFellTree} from '../domain/forestry.ts';
import {createFellingPreview} from './felling-preview.ts';
import * as THREE from "three";
import { CABIN, CAMERA, GIANT, TENT, WORLD } from "../content/world.ts";
import { CABIN_EXTERIOR, CABIN_PORTAL, CABIN_ROOM } from '../content/cabin.ts';
import type { CabinPlayer } from '../domain/cabin.ts';
import { TENT_SCALE, TENT_SHAPE } from '../content/tent.ts';
import type { TentDebugMode } from '../content/tent.ts';
import { TENT_PORTAL, TENT_ROOM } from '../content/tent-room.ts';
import type { TentPlayer } from '../domain/tent.ts';
import type { GameState } from "../domain/state.ts";
import type { EntryWarmup } from '../app/entry-warmup.ts';
import { selectEntryShaders } from './entry-shader-warmup.ts';
import {makeColliders} from "../world/layout.ts";
import type { Collider,Tree } from "../world/layout.ts";
import { heightAt, clamp } from "../world/surface.ts";
import { Resources } from "./resources.ts";
import { Models } from "./models.ts";
import {createSign} from "./wayfinding-sign.ts";
import { createScenery, createTerrain } from "./terrain.ts";
import {createEnvironment} from './environment.ts';
import {createEnvironmentAudio} from './environment-audio.ts';
import {createEnvironmentAudioField} from './environment-audio-field.ts';
import type {EnvironmentAudioPose,EnvironmentAudioReviewOptions} from './environment-audio-field.ts';
import {renderEnvironmentAudioSample} from './environment-audio-synth.ts';
import {createWeatherPresentation} from './weather-presentation.ts';
import {weatherConditions} from '../domain/weather.ts';
import {preloadMountains,preloadStandPlan} from './stand-preload.ts';
import {createHorizon} from './horizon.ts';
import {createCreek} from './creek.ts';
import type {CreekDebugMode} from './creek-surface.ts';
import {createCampProps} from './camp-props.ts';
import {auditCampWood} from './camp-wood-audit.ts';
import {createSelectionMarker} from './selection-marker.ts';
import {createCabinRepair} from './cabin-repair.ts';
import {createCabinRoom} from './cabin/room.ts';
import {setCabinSurfaceDebug} from './cabin/surface.ts';
import type {CabinSurfaceDebug} from './cabin/surface.ts';
import {createTentExterior} from './tent/exterior.ts';
import {tentLocalGround} from './tent/grounding.ts';
import {createTentRoom} from './tent/room.ts';
import {createSkySample,sampleSkyLight} from './lighting/sky-light.ts';
import {createCampExteriors} from './camp-exteriors.ts';
import {VIEWS,CAMP_PROPS,DINING_SEAT} from '../content/scene-props.ts';
import type {SceneAppearance,SceneViewPreset} from '../content/scene-props.ts';
import {sceneAppearanceAt,daylightAt} from '../domain/scene-props.ts';
import {createFellingBackground} from './felling-background.ts';
import {createForestryPresentation} from './forestry-presentation.ts';
import {createFellingSurvey,createForestryCamera,forestryShot,forestryShotAge} from './forestry-framing.ts';
import { createGatheringPresentation } from './gathering-presentation.ts';
import type { GatheringRegistry } from '../domain/gathering-registry.ts';
import {createCharacters} from './characters.ts';
import {createNavigationFeedback} from './navigation-feedback.ts';
import type {NavigationCue} from './navigation-feedback.ts';
import {createNeighbourPresentation} from './neighbour.ts';
import {createVillagers} from './villagers.ts';
import {guestAtHearth} from '../domain/neighbour-supper.ts';
import {NPC_VISIT} from '../content/npc-visit.ts';
import {GUEST_HEARTH} from '../content/npcs/ridge-neighbour/hearth.ts';
import {RIDGE_NEIGHBOUR} from '../content/npcs/ridge-neighbour/profile.ts';
import type {CharacterInspection} from './characters.ts';
import type {WardrobeLook} from '../content/wardrobe-preview.ts';

export type SceneIntent =
  | { kind: "wood-drop"; x:number; y:number; z:number }
  | { kind: 'cabin-door' }
  | { kind: 'cabin-lamp' }
  | { kind: 'tent-door' }
  | { kind: "select"; id: string; patch?:number }
  | { kind: 'preview-move'; point: Point | null }
  | { kind: "move"; x: number; z: number };
export async function createScene(
  host: HTMLElement,
  trees: Tree[],
  intent: (value: SceneIntent) => void,
  gatheringRegistry: GatheringRegistry,
  campColliders:()=>Collider[]=()=>makeColliders(trees),
  entry?: EntryWarmup,
  initialTime = 0,
) {
  const resources = new Resources();
  const cleanup: Array<() => void> = [];
  try {
    return await buildScene(host, trees, intent, gatheringRegistry, campColliders, resources, dispose => cleanup.push(dispose), entry, initialTime);
  } catch (error) {
    for (const dispose of cleanup.reverse()) {
      try { dispose(); } catch (cleanupError) { console.warn('Partial scene cleanup failed', cleanupError); }
    }
    resources.dispose();
    throw error;
  }
}

async function buildScene(
  host: HTMLElement,
  trees: Tree[],
  intent: (value: SceneIntent) => void,
  gatheringRegistry: GatheringRegistry,
  campColliders: () => Collider[],
  r: Resources,
  onFailure: (dispose: () => void) => void,
  entry?: EntryWarmup,
  initialTime = 0,
) {
  const renderParams=new URLSearchParams(window.location.search);
  const requestedForest=renderParams.get('farForest');
  const forestMode=requestedForest==='trees'?'trees':requestedForest==='impostor'?'impostor':requestedForest==='mass'?'mass':'stands';
  const standLoad=forestMode==='stands'&&!(import.meta.env.DEV&&renderParams.get('standBake')==='off')
    ?preloadStandPlan(trees,entry?.signal):undefined;
  if(standLoad)onFailure(standLoad.cancel);
  const ridgeLoad=import.meta.env.DEV&&renderParams.get('ridgeBake')==='off'?undefined:preloadMountains(entry?.signal);
  if(ridgeLoad)onFailure(ridgeLoad.cancel);
  const models = new Models(r);
  onFailure(() => models.clear());
  await models.load(entry, initialTime);
  // Post-disposal diagnostics retain only numeric/string metadata, never a
  // model/template reference. The real unload button reads stats after clear().
  const cabinExteriorDetail=structuredClone(models.templates.get('cabin')?.userData.cabinDetail??null);
  if (entry) await entry.stage('terrain');
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  const canvas = renderer.domElement;
  const fade = document.createElement('div');
  function releaseRenderer() {
    renderer.renderLists.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
    fade.remove();
  }
  onFailure(releaseRenderer);
  renderer.setPixelRatio(1);
  let shaderErrors=0;
  renderer.debug.onShaderError=(gl,program,vertex,fragment)=>{
    shaderErrors++;
    console.error('Scene shader compilation',gl.getProgramInfoLog(program),gl.getShaderInfoLog(vertex),gl.getShaderInfoLog(fragment));
  };
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const gl=renderer.getContext(),debugRenderer=gl.getExtension('WEBGL_debug_renderer_info');
  const graphicsBackend=debugRenderer ? gl.getParameter(debugRenderer.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "森林之家可玩山谷");
  canvas.setAttribute("role", "application");
  host.appendChild(canvas);
  fade.className = 'scene-fade';
  fade.setAttribute('aria-hidden', 'true');
  host.appendChild(fade);
  const scene = new THREE.Scene();
  const airMode=renderParams.get('atmosphere')??'final';
  const atmosphere=createAtmosphereLite((['off','transmittance','inscatter'].includes(airMode)?airMode:'final') as AtmosphereDebug,!(import.meta.env.DEV&&renderParams.has('inspect')&&renderParams.get('airLayer')==='off'));
  onFailure(atmosphere.dispose);
  const opticsMode=renderParams.get('optics')??'final';
  const optics=createOverlookOptics(renderer,(['off','depth','coc'].includes(opticsMode)?opticsMode:'final') as OverlookOpticsMode);
  onFailure(optics.dispose);
  const backdrop=createFellingBackground(renderer);
  onFailure(backdrop.release);
  let lockedCut='',litCut='';
  const environment=createEnvironment(r,{renderer,sharedAtmosphere:true,ridges:ridgeLoad?.take()});
  onFailure(environment.dispose);
  const light=environment.lighting;
  scene.add(environment.group);
  scene.environment=environment.environmentMap;
  scene.environmentIntensity=light.environmentIntensity;
  renderer.toneMappingExposure=light.recommendedExposure;
  scene.fog = null; // Shared height-integrated air owns surface scattering, including mountains.
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 3200);
  const environmentAudio=createEnvironmentAudio(),audioField=createEnvironmentAudioField(trees),audioForward=new THREE.Vector3();
  onFailure(environmentAudio.dispose);
  let audioPose:EnvironmentAudioPose|null=null;
  const overlook=createAnchoredOverlook(import.meta.env.DEV&&renderParams.get('revealRate')==='original'?1:OVERLOOK.revealRateScale),forecastCamera=camera.clone();
  const cameraHandoff=createCameraHandoff();
  const cameraForward=new THREE.Vector3();
  const forecastCameras=OVERLOOK.forecastSeconds.map(()=>camera.clone());
  let cameraOwner='navigation';
  let followTargetPending=false;
  let overlookSelection:string|null|undefined;
  let releasedHousingId:string|null|undefined;
  let showKitchenGestures=true;
  let watchedCookStart:number|undefined;
  let yaw = CAMERA.yaw,
    elevation = CAMERA.elevation,
    zoom: number = CAMERA.zoom,
    destroyed = false,
    reducedMotion = false,
    elapsed = 0,
    ambientTime = 0,
    mobile = false;
  const target = new THREE.Vector3();
  const desired = new THREE.Vector3(),
    offset = new THREE.Vector3();
  const followTarget=new THREE.Vector3();
  const forecastTarget=new THREE.Vector3();
  const followPlayer=new THREE.Vector3();
  const navigationTarget=(pose:OrbitPose,out:THREE.Vector3)=>{
    // A level walking shot belongs to the actor, not a distant camp overview.
    out.set(followPlayer.x,followPlayer.y+CAMERA.focusHeight,followPlayer.z);
    return outdoorCameraTarget(out,out,pose.elevation,pose.distance);
  };
  const hemi = new THREE.HemisphereLight(light.skyColor, light.groundColor, light.ambientIntensity);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(light.sunColor, light.sunIntensity);
  scene.add(sun, sun.target);
  const { ground, water } = createTerrain(r);
  if (entry) await entry.stage('valley');
  // Visual-only forest is replaceable without changing the playable world.
  let forestAtlas:ImpostorAtlas|undefined,impostorLoadError:string|null=null;
  if(forestMode==='impostor'){
    try{forestAtlas=await loadImpostorAtlas('/assets/forest-impostors/rainier-conifer-cluster.json');}
    catch(error){impostorLoadError=error instanceof Error?error.message:String(error);}
  }
  if (entry?.signal.aborted) { forestAtlas?.dispose(); entry.signal.throwIfAborted(); }
  const horizon=createHorizon(r,ground.geometry,trees,forestMode,forestAtlas,standLoad?.take());
  // Batches are registered before their shared atlas, so teardown releases users first.
  if(forestAtlas)r.own(forestAtlas);
  scene.add(horizon.group);
  const river=createCreek(r,water,horizon.riverExtensions,{ground:ground.geometry,apron:horizon.groundGeometry}),camp=createCampProps(r,models.clone('drying-vessels'));
  const bridge=createCreekBridge(r);
  scene.add(river.group,camp.group,bridge.group);
  const auditParams=new URLSearchParams(window.location.search),auditHour=auditParams.has('inspect')&&auditParams.has('hour')?Number(auditParams.get('hour')):NaN;
  const frameAudit=import.meta.env.DEV&&auditParams.has('inspect')&&auditParams.get('frameChannels')==='1'
    ?createFrameChannelAudit(renderer,camera,sun.shadow.camera,river.reflectionTarget):null;
  if(frameAudit)onFailure(frameAudit.dispose);
  const cabinSurfaceParam=auditParams.has('inspect')?auditParams.get('cabinSurface'):null;
  let cabinSurfaceMode:CabinSurfaceDebug=(['beauty','albedo','roughness','normal','identity','clay'].includes(cabinSurfaceParam??'')?cabinSurfaceParam:'beauty') as CabinSurfaceDebug;
  let appearance=sceneAppearanceAt(0),scenePreset:SceneViewPreset|null=null,sceneOverrides:Partial<SceneAppearance>={};
  let foxReview:FoxReviewPose={seconds:0,blink:0,gaze:[0,0]};
  let cabinRoom:ReturnType<typeof createCabinRoom>|null=null;
  let cabinPlayer:CabinPlayer|null=null;
  let tentRoom:ReturnType<typeof createTentRoom>|null=null;
  let tentPlayer:TentPlayer|null=null;
  const activeInterior=()=>tentPlayer?tentRoom:cabinPlayer?cabinRoom:null;
  const inside=()=>!!tentPlayer||!!cabinPlayer;
  function updateEnvironmentAudio(state:GameState,activeCamera:THREE.Camera,wind:number){
    const space=tentPlayer?'tent':cabinPlayer?'cabin':'outdoor';
    const pose=tentPlayer??cabinPlayer??state.player;
    const yaw=space==='cabin'?CABIN_EXTERIOR.yaw:0,c=Math.cos(yaw),s=Math.sin(yaw);
    const origin=space==='tent'?TENT:space==='cabin'?CABIN:{x:0,z:0};
    const x=origin.x+c*pose.x+s*pose.z,z=origin.z-s*pose.x+c*pose.z;
    const floor=space==='outdoor'?travelHeightAt(x,z,travelAccess(state)):heightAt(origin.x,origin.z)+
      (space==='tent'?TENT_ROOM.floorY:CABIN_EXTERIOR.threshold.y*CABIN_EXTERIOR.scale);
    activeCamera.getWorldDirection(audioForward);
    // Interior coordinates share the building's authored doorway frame.
    const forward={x:c*audioForward.x+s*audioForward.z,z:-s*audioForward.x+c*audioForward.z};
    audioPose={listener:{x,y:floor+1.6,z},forward,space,time:state.time,wind};
    if(environmentAudio.isEnabled())environmentAudio.update(audioField.sample(audioPose,state.forestry.slots));
  }
  let cabinTime=0, lastCabinLightAt=0, outsideFrames=0;
  let tentTime=0, lastTentLightAt=0, tentDoorOpen=true;
  let fadeAmount=0, returnDoorView=false, returnTentView=false, snapOutdoorTarget=true;
  let schedulePresentation=()=>{};
  let presentationDirty=false;
  const requestPresentation=()=>{presentationDirty=true;schedulePresentation();};
  const cabinSky=createSkySample();
  let sceneCamera:{yaw:number;elevation:number;zoom:number;target:THREE.Vector3}|null=null;
  scene.add(ground, water);
  if (entry) await entry.stage('forest');
  const scenery = createScenery(r, trees);
  scene.add(scenery.group);
  const forest = models.createForest(trees,true);
  const cameraTreeReveal=createCameraTreeReveal();cameraTreeReveal.bind(forest.group);
  onFailure(cameraTreeReveal.dispose);
  const cameraClearance=createCameraClearance(exteriorHeight);
  const forestryCamera=createForestryCamera(trees,campColliders);
  const fellingSurvey=createFellingSurvey(trees,campColliders);
  const smallTrees = trees.filter(tree=>tree.regeneration);
  const applicationTrees = smallTrees.filter(canFellTree);
  const regenerationStrips = CAMP_REGENERATION_STRIPS.map(strip=>({
    id:strip.id,small:smallTrees.filter(tree=>tree.regeneration===strip.id).length,
    applications:applicationTrees.filter(tree=>tree.regeneration===strip.id).length,
  }));
  scene.add(forest.group);
  const understory=createUnderstory(r,trees,forest.selections);scene.add(understory.group);
  const detailShadows=createNearDetailShadows(r,ground.material[0],[understory.group,scenery.group]);
  const detailSun=new THREE.Vector3();
  const frameWork=createFrameWorkQueue();
  const streaming=createStreamedForest(forest,trees,frameWork,understory.chunkKeys);
  onFailure(() => { frameWork.dispose(); streaming.dispose(); });
  const runFrameWork = () => frameWork.run({
    budgetMs: mobile ? FRAME_WORK_BUDGET.compactMs : FRAME_WORK_BUDGET.desktopMs,
    maxSteps: FRAME_WORK_BUDGET.maxSteps,
  });
  const forestPasses=createForestPasses(forest,models,r,frameWork,
    !(import.meta.env.DEV&&auditParams.has('inspect')&&renderParams.get('forestProfiles')==='off'));
  onFailure(forestPasses.dispose);
  let restoreUnderstory=false;
  river.setReflectionHooks({
    before(){
      restoreUnderstory=understory.group.visible;understory.group.visible=false;
      detailShadows.beforeReflection();
      forestPasses.reflectionHooks.before();
    },
    after(){
      forestPasses.reflectionHooks.after();understory.group.visible=restoreUnderstory;
      detailShadows.afterReflection();
    },
  });
  const footprint=createTerrainFootprint(horizon.surfaceAt);
  let navigationFocus=0;
  const forestViewPlanner=createForestViewPlanner(forestPasses.batches);
  const forestCrownLod=createForestCrownLod(forest.sceneryBatches,
    !(import.meta.env.DEV&&auditParams.has('inspect')&&renderParams.get('forestCrownLod')==='near'));
  onFailure(() => forestCrownLod.dispose());
  let forestViewStats:ReturnType<typeof forestViewPlanner.plan>['stats']|null=null;
  let forestViewReady=true,frameViewRepairs=0;
  const viewport=()=>({width:host.clientWidth,height:host.clientHeight});
  const reflectionPlaneFor = () => appearance.reflections&&river.reflectionVisibleFrom(camera,viewport())?WORLD.waterY:undefined;
  if (entry) await entry.stage('camp');
  const props = new Map<string, THREE.Object3D>();
  const tent=createTentExterior(r,{groundAt:tentLocalGround(heightAt,
    {x:TENT.x,y:heightAt(TENT.x,TENT.z),z:TENT.z,scale:TENT_SCALE})});
  const tentMode=renderParams.get('tentMaterial');
  const tentDebug=(['clay','wireframe','normals'].includes(tentMode??'')?tentMode:'final') as TentDebugMode;
  tent.setDebugMode(tentDebug);
  const fixedTentWind=auditParams.has('inspect')&&auditParams.has('tentWindTime')?Number(auditParams.get('tentWindTime')):NaN;
  const previewTentStructure=import.meta.env.DEV&&auditParams.has('inspect')&&auditParams.get('tentStructure')==='upgraded';
  const buildingSources=new Map(models.templates);
  buildingSources.set('tent',tent.group.clone(true));
  for (const [name, p] of [
    ["cabin", CABIN],
    ["tent", TENT],
  ] as const) {
    const model = name==='tent'?tent.group:models.staticClone(name);
    model.scale.setScalar(name==='cabin'?CABIN_EXTERIOR.scale:TENT_SCALE);
    if(name==='cabin')model.rotation.y=CABIN_EXTERIOR.yaw;
    model.position.set(p.x, heightAt(p.x, p.z), p.z);
    scene.add(model);
    props.set(name, model);
  }
  const cabinRepair=createCabinRepair(models);
  props.get('cabin')!.add(cabinRepair.group);
  const campExteriors=createCampExteriors(r,props.get('tent')! as THREE.Group,props.get('cabin')! as THREE.Group,camp.roots.get(CAMP_PROPS.fire.id)!,
    changed=>tent.setCanvasVariant(changed?'sage':'warm'),tent.setStructure);
  const housing=createHousingPresentation(r,props.get('cabin')!);
  scene.add(housing.group);
  // At eye level, walls and tent cloth need the same local sight corridor as
  // trunks. Compose with the existing material instead of swapping an entire
  // building to transparency; cloth, wood detail and physical shadows survive.
  props.forEach(root=>cameraTreeReveal.bind(root));
  setCabinSurfaceDebug(props.get('cabin')!,cabinSurfaceMode);
  const gathering = createGatheringPresentation(r, models, gatheringRegistry,detailShadows);
  const characters=createCharacters(r,models,trees,forest.selections,gathering.work),player=characters.player;
  const neighbour=createNeighbourPresentation(r,models);scene.add(neighbour.group);
  const villagers=createVillagers(models,campColliders);scene.add(villagers.group);
  const visibleObject=(object:THREE.Object3D|undefined|null)=>{if(!object)return null;for(let current:THREE.Object3D|null=object;current;current=current.parent)if(!current.visible)return null;return object;};
  const life=createLifePresentation(r,player,{curtainTargets(event,state){
    const cue=event.curtain;if(!cue)return {pot:null,spoon:null};
    const hook=visibleObject(campExteriors.parts.get(cue.hookId));
    const pot=state.workshop.mounted['camp-fire:top']===cue.hookId&&(state.workshop.upgrades[cue.potId]?.level??0)>=1&&hook?visibleObject(campExteriors.parts.get(cue.potId)):null;
    const table=cue.spoonTableId?state.inventory.instances?.find(item=>item.instanceId===cue.spoonTableId&&item.definitionId==='furniture.prep-side-table'&&item.location.kind==='world'):null;
    const spoon=table?visibleObject(housing.object(table.instanceId)?.getObjectByName('prep-wooden-spoon')):null;
    return {pot,spoon};
  }});
  const broom=createBroomPresentation(r,player);scene.add(broom.group);
  const trailRest=createTrailRestPresentation(r,characters,life);scene.add(trailRest.group);
  let readingFocus:SeatContact|null=null;
  let readingMode=false,mealFraming=false;
  let lastState:GameState|null=null;
  scene.add(player,characters.visitor);
  if(characters.apparel)scene.add(characters.apparel.root);
  const merchantWagon=createMerchantWagon(r,models.clone('merchant-wagon'));scene.add(merchantWagon.group);
  const wildlife=createWildlifePresentation(r,models);scene.add(wildlife.group);
  const workshop=createWorkshopPresentation(r,models);scene.add(workshop.group);workshop.hits.register(characters.visitor,CAMP_VISITOR.id);workshop.hits.register(merchantWagon.group,CAMP_VISITOR.id);
  workshop.hits.register(neighbour.group,RIDGE_NEIGHBOUR.id);
  const woodcraft=createWoodcraftPresentation(r);scene.add(woodcraft.group);
  let woodDropMode=false;
  let placementMode=false;
  let fitting:{side:'front'|'side'|'back'|'detail';x:number;y:number}|null=null;
  let inspectionCamera:{yaw:number;elevation:number;zoom:number;target:THREE.Vector3}|null=null;
  const fallPreview=createFellingPreview(r);scene.add(fallPreview.group);
  const forestry=createForestryPresentation({models,resources:r,forestGroup:forest.group,trees,selections:forest.selections,
    bindTreeSurface(root){weather.bind(root,'tree');outdoorShadows.bindTree(root);localOcclusion.bind(root);atmosphere.bind(root);cameraTreeReveal.bind(root);},
  });
  scene.add(gathering.group);
  const hauling=createHaulPresentation(r,models);scene.add(hauling.group);
  const logSlots={ground:hauling.logPlacement,rack:camp.logPlacement};
  scene.add(characters.campLog.group);
  const signs = [
    { x: -24, z: -37, label: "宅后望台 ↑" },
    { x: -31, z: 12, label: "溪谷小径 ↓" },
    { x: 47, z: 34, label: "东岸林地 →" },
  ];
  for (const p of signs) {
    const sign = createSign(r, p.label);
    sign.position.set(p.x, heightAt(p.x, p.z), p.z);
    scene.add(sign);
  }
  const marker = createSelectionMarker(r);
  scene.add(marker.object);
  const navigationFeedback = createNavigationFeedback(r);
  let navigationPreview: NavigationCue | null = null, navigationNotice: NavigationCue | null = null;
  let navigationDistanceTier:'near'|'overview'='near';
  scene.add(navigationFeedback.group);
  const ray = new THREE.Raycaster(),
    pointer = new THREE.Vector2(),
    treeById = new Map(trees.map((t) => [t.id, t]));
  const weather=createWeatherPresentation(r,scene,props);
  weather.bind(ground,'ground');weather.bind(understory.group,'ground');weather.bind(forest.group,'tree');
  weather.bind(bridge.group);weather.bind(gathering.group);weather.bind(trailRest.group);
  weather.bind(horizon.group);weather.bind(scenery.group);weather.bind(camp.group);
  props.forEach(root=>weather.bind(root));
  const eaves=createCabinEaves(r,props.get('cabin')!);
  weather.bind(eaves.group);cameraTreeReveal.bind(eaves.group);
  weather.addDynamicSurface(housing.group);weather.addDynamicSurface(workshop.group);
  weather.addDynamicSurface(broom.group);weather.addDynamicSurface(woodcraft.group);
  const headWorld=new THREE.Vector3(),revealCenter=new THREE.Vector3();
  const screenRay = (clientX: number, clientY: number) => {
    const activeRoom=activeInterior();
    const activeCamera=activeRoom?.camera??camera;
    (activeRoom?.scene??scene).updateMatrixWorld(true);activeCamera.updateMatrixWorld(true);
    const rect = canvas.getBoundingClientRect();
    pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((clientY - rect.top) / rect.height) * 2,
    );
    ray.setFromCamera(pointer, activeCamera);
  };
  const interactionHit=()=>ray.intersectObjects([...trailRest.hits.objects(),...bridge.hits.objects(),...broom.hits.objects(),...housing.hits.objects(),...hauling.hits.objects(),...woodcraft.hits.objects(),...workshop.hits.objects(),...forestry.getPickTargets(),...props.values(),...gathering.hits.objects(),...camp.hits.filter(o=>o.userData.propActive!==false)], true).find(hit=>{let o:THREE.Object3D|null=hit.object;while(o){if(!o.visible)return false;o=o.parent;}return true;});
  const walkableObjects=()=>bridge.built.visible?[ground,bridge.built]:[ground];
  const terrainHit=()=>ray.intersectObjects(walkableObjects(),true)[0];
  // The hidden source mesh is the exact surface drawn by the creek reflector.
  // Refusing a water click at the riverbed would displace its visible marker.
  const navigationSurfaceHit=()=>ray.intersectObjects([...walkableObjects(),water],true)[0];
  const interactionId=(hit:THREE.Intersection):string|null=>{
    const direct=trailRest.hits.resolve(hit.object)??bridge.hits.resolve(hit.object)??hauling.hits.resolve(hit.object)??woodcraft.hits.resolve(hit.object)??
      workshop.hits.resolve(hit.object)??housing.hits.resolve(hit.object)??broom.hits.resolve(hit.object)??
      hit.object.userData.propId??gathering.hits.resolve(hit.object);
    if(direct)return direct;
    let root:THREE.Object3D=hit.object;
    while(root.parent&&root.parent!==scene&&root.parent!==forest.group)root=root.parent;
    return [...props.entries()].find(([,object])=>object===root)?.[0]??(treeById.has(root.name)?root.name:null);
  };
  const pick = (clientX: number, clientY: number) => {
    screenRay(clientX,clientY);
    if(cabinPlayer&&cabinRoom){
      const hit=cabinRoom.pick(ray);
      if(hit)intent(hit);
      return;
    }
    if(tentPlayer&&tentRoom){
      const hit=tentRoom.pick(ray);
      if(hit)intent(hit);
      return;
    }
    const hit = interactionHit(),
      surfaceHit = placementMode?terrainHit():navigationSurfaceHit();
    if(woodDropMode){const drop=ray.intersectObjects([...woodcraft.hits.objects(),...walkableObjects()],true)[0];if(drop)intent({kind:'wood-drop',x:drop.point.x,y:drop.point.y,z:drop.point.z});return;}
    if(placementMode){if(surfaceHit)intent({kind:'move',x:surfaceHit.point.x,z:surfaceHit.point.z});return;}
    const doorwayHit=ray.intersectObjects(tent.doorTargets,true)[0];
    if(doorwayHit&&(!hit||doorwayHit.distance<=hit.distance+.12)&&(!surfaceHit||doorwayHit.distance<surfaceHit.distance+.2)){
      intent({kind:'tent-door'});return;
    }
    if(surfaceHit&&insideWoodcraft(surfaceHit.point,0)&&(!hit||hit.distance>surfaceHit.distance+.2)){intent({kind:'select',id:WOODCRAFT.id});return;}
    if (hit && (!surfaceHit || hit.distance < surfaceHit.distance + 0.2)) {
      const id=interactionId(hit);
      if (id) { intent({ kind: "select", id,patch:hit.object.userData.gatherPatch }); return; }
    }
    if (surfaceHit)
      intent({ kind: "move", x: surfaceHit.point.x, z: surfaceHit.point.z });
  };
  let cameraAction='',cameraOverride='',navigationTakenOver=false,framingTimber=false;
  const takeVisibleCamera=()=>{
    camera.getWorldDirection(cameraForward);
    const distance=camera.position.distanceTo(target);
    // The displayed orientation, including a handoff, owns the next gesture.
    target.copy(camera.position).addScaledVector(cameraForward,distance);
    const observedElevation=Math.atan2(-cameraForward.y,Math.hypot(cameraForward.x,cameraForward.z));
    overlook.takeControl({yaw:Math.atan2(-cameraForward.x,-cameraForward.z),elevation:observedElevation,
      zoom:navigationZoomForProjection(camera.zoom,observedElevation,camera.aspect,mobile,distance),distance},target);
    ({yaw,elevation,zoom}=overlook.plan().current);
    // A gesture can interrupt an automatic return while its owner is already
    // navigation. Rebase once; retaining the old start would make it double back.
    cameraHandoff.begin('navigation',camera,target,false,true);
    cameraClearance.reset();
  };
  const manualCamera=()=>{
    if(inside()||borrowedOutdoorCamera())return;
    cameraOverride=cameraAction;
    if(cameraOwner==='action'||cameraOwner==='housing'||cameraHandoff.pending()&&cameraOwner==='navigation'&&!navigationTakenOver){
      takeVisibleCamera();
      releasedHousingId=lastState?.selected??null;
      returnDoorView=false;returnTentView=false;
      cameraOwner='navigation';
      navigationTakenOver=true;
    }
  };
  const borrowedOutdoorCamera=()=>!!scenePreset||characters.getInspection()!==null;
  const cameraInputChanged=()=>{
    clearNavigationPreview();
    if(!overlook.groundReady()&&overlookSelection===undefined)overlookSelection=lastState?.selected??null;
    requestPresentation();
  };
  const pointers = new Map<
    number,
    { x: number; y: number; sx: number; sy: number; drag: boolean }
  >();
  let multi = false,
    lastPinch = 0;
  let lastPreviewAt = -Infinity;
  let previewTimer:number|null=null,pendingPreview:{x:number;y:number}|null=null;
  const clearNavigationPreview = () => {
    if(previewTimer!==null)window.clearTimeout(previewTimer);
    previewTimer=null;pendingPreview=null;
    intent({kind:'preview-move',point:null});
  };
  const flushNavigationPreview = () => {
    previewTimer=null;
    const sample=pendingPreview;pendingPreview=null;
    if(!sample||destroyed||fadeAmount>0||inside()||woodDropMode||placementMode)return;
    lastPreviewAt=performance.now();
    screenRay(sample.x,sample.y);
    const surface=navigationSurfaceHit(),hit=interactionHit();
    const doorway=ray.intersectObjects(tent.doorTargets,true)[0];
    const doorFirst=doorway&&(!hit||doorway.distance<=hit.distance+.12)&&(!surface||doorway.distance<surface.distance+.2);
    // The same visible surface and object precedence as the click handler.
    const objectFirst=hit&&(!surface||hit.distance<surface.distance+.2)&&!!interactionId(hit);
    const ground=surface&&!objectFirst&&!doorFirst&&!insideWoodcraft(surface.point,0);
    intent({kind:'preview-move',point:ground?{x:surface.point.x,z:surface.point.z}:null});
  };
  const previewGround = (e: PointerEvent) => {
    if(e.pointerType!=='mouse'||destroyed||fadeAmount>0||inside()||woodDropMode||placementMode)return;
    pendingPreview={x:e.clientX,y:e.clientY};
    const wait=Math.max(0,120-(performance.now()-lastPreviewAt));
    if(!wait){if(previewTimer!==null)window.clearTimeout(previewTimer);flushNavigationPreview();}
    else if(previewTimer===null)previewTimer=window.setTimeout(flushNavigationPreview,wait);
  };
  const pointerDown = (e: PointerEvent) => {
    if (destroyed || fadeAmount>0) return;
    clearNavigationPreview();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      sx: e.clientX,
      sy: e.clientY,
      drag: false,
    });
    if (pointers.size > 1) {
      multi = true;
      const p = [...pointers.values()];
      lastPinch = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
    }
  };
  const pointerMove = (e: PointerEvent) => {
    const p = pointers.get(e.pointerId);
    if (!p) {previewGround(e);return;}
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (Math.hypot(p.x - p.sx, p.y - p.sy) > 6) p.drag = true;
    if (pointers.size === 2) {
      const ps = [...pointers.values()],
        dist = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
      if (lastPinch > 0) view.zoomBy(dist / lastPinch);
      lastPinch = dist;
    } else if (pointers.size===1&&p.drag&&!multi) {
      const room=activeInterior();
      if(room){room.orbit(dx*.006,dy*.003);requestPresentation();}
      else {
        view.rotate(-dx*.006);
        view.elevate(dy*.003);
      }
    }
  };
  const pointerUp = (e: PointerEvent) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    if (e.type !== "pointercancel" && !p.drag && !multi && fadeAmount===0)
      pick(e.clientX, e.clientY);
    pointers.delete(e.pointerId);
    if (!pointers.size) {
      multi = false;
      lastPinch = 0;
    }
    if (canvas.hasPointerCapture(e.pointerId))
      canvas.releasePointerCapture(e.pointerId);
  };
  const clearPointers=()=>{
    const ids=[...pointers.keys()];pointers.clear();multi=false;lastPinch=0;
    for(const id of ids)if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
  };
  const lostPointerCapture=(e:PointerEvent)=>{if(pointers.has(e.pointerId))clearPointers();};
  const hiddenPointers=()=>{if(document.hidden)clearPointers();};
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    clearNavigationPreview();
    if(!fadeAmount)view.zoomBy(Math.exp(-e.deltaY*.001));
  };
  const contextMenu = (e: Event) => e.preventDefault();
  if (entry) await entry.stage('lighting');
  canvas.addEventListener("pointerdown", pointerDown);
  canvas.addEventListener("pointermove", pointerMove);
  canvas.addEventListener("pointerup", pointerUp);
  canvas.addEventListener("pointercancel", pointerUp);
  canvas.addEventListener("pointerleave", clearNavigationPreview);
  canvas.addEventListener('lostpointercapture',lostPointerCapture);
  window.addEventListener('blur',clearPointers);
  document.addEventListener('visibilitychange',hiddenPointers);
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("contextmenu", contextMenu);
  const resize = () => {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h || destroyed) return;
    optics.resetMotion();
    renderer.setSize(w, h);
    const aspect = w / h;
    mobile = aspect < 0.8;
    camera.aspect=aspect;
    camera.updateProjectionMatrix();
    if(cabinRoom){
      cabinRoom.camera.aspect=aspect;
      cabinRoom.camera.updateProjectionMatrix();
    }
    if(tentRoom){tentRoom.camera.aspect=aspect;tentRoom.camera.updateProjectionMatrix();}
    if(inside()&&lastState)view.render(lastState,0);
    // A paused outdoor loop must repaint the cleared canvas through its normal
    // presentation scheduler, including the resized HDR/depth buffers.
    if(!inside()){river.invalidate();requestPresentation();}
  };
  const observer = new ResizeObserver(resize);
  onFailure(() => observer.disconnect());
  observer.observe(host);
  resize();
  const outdoorShadows=createCampShadows({resources:r,renderer,sun,scene,models,forest,ground:ground.geometry,leafTransmission:!(import.meta.env.DEV&&auditParams.has('inspect')&&auditParams.get('leafTransmission')==='off')});
  onFailure(outdoorShadows.dispose);
  outdoorShadows.bind(scene);
  const characterContacts=createCharacterContactShadows(r,{surfaceAt:(x,z)=>lastState?travelHeightAt(x,z,travelAccess(lastState)):heightAt(x,z)});
  const localOcclusion=createCampOcclusion({resources:r,scene,trees:forest.canopyTrees,scenicCrowns:forest.scenicCrowns,props,buildingSources,campRoots:camp.roots,interactionRoots:()=>[...housing.hits.objects(),...workshop.hits.objects()],outerSeeds:horizon.canopySeeds,surfaceAt:horizon.surfaceAt});
  onFailure(localOcclusion.dispose);
  localOcclusion.bind(scene);
  atmosphere.bind(scene);
  let airScannedRevision=-1;
  const shell=host.closest<HTMLElement>('.game-shell');
  const cuePoint=new THREE.Vector3();
  let cueVisible=false;
  function hideFellingCue(){
    if(cueVisible)shell?.style.setProperty('--felling-visible','0');
    cueVisible=false;
  }
  function projectFellingCue(state:GameState){
    const action=state.forestry.active,prompt=forestryPrompt(state);
    const tree=prompt&&action?treeById.get(action.treeId):null;
    if(!shell||!tree||!prompt||!action)return hideFellingCue();
    const dir=state.forestry.slots[tree.id].fallDirection,contact=workTargets(tree,dir)[prompt];
    const offset=contact.radius*(prompt==='notch'?1:-1);
    cuePoint.set(tree.x+dir.x*offset,contact.y,tree.z+dir.z*offset).project(camera);
    const box=canvas.getBoundingClientRect(),base=shell.getBoundingClientRect();
    const x=(cuePoint.x+1)*box.width/2,y=(1-cuePoint.y)*box.height/2;
    if(Math.abs(cuePoint.z)>1||x<48||y<76||x>box.width-48||y>box.height-36)return hideFellingCue();
    shell.style.setProperty('--felling-x',(box.left-base.left+x)+'px');
    shell.style.setProperty('--felling-y',(box.top-base.top+y)+'px');
    shell.style.setProperty('--felling-visible','1');cueVisible=true;
  }
  const dynamicSurfaceRoots=[housing.group,housing.mountedGroup,workshop.group,woodcraft.group,hauling.group,forestry.sortingGroup,gathering.group,
    characters.campLog.group,broom.group,wildlife.group,villagers.group];
  function drawOutdoorFrame(pose: OrbitPose = overlook.plan().current) {
    renderer.info.reset();renderer.info.autoReset=false;
    frameAudit?.beginDraw();
    const useActorLens=cameraOwner==='navigation'||cameraOwner==='action';
    // A distant landscape bookmark observes the live aerial treatment too.
    // Close-up asset inspections and other borrowed cameras stay neutral.
    const wideReview=cameraOwner==='scene'&&camera.position.distanceTo(target)>=95;
    // Camera mode uses actual actor distance. Focus uses camera-space depth.
    const focusPoint=cameraOwner==='action'?target:headWorld;
    const m=camera.matrixWorldInverse.elements;
    const focusDepth=Math.max(.5,-(m[2]*focusPoint.x+m[6]*focusPoint.y+m[10]*focusPoint.z+m[14]));
    forestPasses.beginDraw();
    try{
      optics.render(scene,camera,{amount:cameraOwner==='navigation'?overlookAmount(pose):0,
        focusDistance:cameraOwner==='navigation'&&navigationFocus?navigationFocus:camera.position.distanceTo(target),compact:host.clientWidth<600||host.clientHeight<500,
        subject:headWorld,actorDistance:useActorLens||wideReview?camera.position.distanceTo(headWorld):undefined,nearFocusDistance:focusDepth,
        tiltSubjectY:cameraOwner==='navigation'||wideReview?headWorld.y:undefined,
        motion:useActorLens&&!reducedMotion,historyKey:cameraOwner},lockedCut?output=>{
          const roots=forestry.workRoots();
          if(roots.length){
            roots.push(player);
            if(characters.apparel)roots.push(characters.apparel.root);
          }
          backdrop.render(lockedCut,scene,camera,output,roots);
        }:undefined);
      if(lockedCut&&!optics.stats().active)backdrop.release();
    }finally{forestPasses.endDraw();}
    weather.renderLens(renderer);
    frameAudit?.endDraw();
    outsideFrames++;
    schedulePresentation();
  }
  const entryShaderStats: {parallel:boolean;scene:ReturnType<typeof selectEntryShaders>['stats']|null;reflection:ReturnType<typeof selectEntryShaders>['stats']|null;
    sceneMs:number;reflectionMs:number;frameMs:number;preparation:{planningPasses:number;queueSlices:number;steps:number;completedJobs:number;wallMs:number}} = {
    parallel: false, scene: null, reflection: null, sceneMs:0,reflectionMs:0,frameMs:0,
    preparation:{planningPasses:0,queueSlices:0,steps:0,completedJobs:0,wallMs:0},
  };
  async function warmPrograms(target: THREE.WebGLRenderTarget | null, signal: AbortSignal) {
    signal.throwIfAborted();
    const startedAt=performance.now();
    const previous = renderer.getRenderTarget();
    const selection = selectEntryShaders(scene, camera, target ? {mirrorY:water.position.y,exclude:[river.group]} : {});
    entryShaderStats[target ? 'reflection' : 'scene'] = selection.stats;
    let compile: Promise<THREE.Object3D>;
    try {
      renderer.setRenderTarget(target);
      compile = renderer.compileAsync(selection.root, camera, scene);
    } finally {
      // Three starts the programs synchronously and polls their completion afterwards.
      renderer.setRenderTarget(previous);
    }
    let interrupt!: () => void;
    const interrupted = new Promise<void>(resolve => { interrupt = resolve; });
    const timer = window.setTimeout(interrupt, 15_000);
    signal.addEventListener('abort', interrupt, { once: true });
    try {
      await Promise.race([compile, interrupted]);
      signal.throwIfAborted();
    } finally {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', interrupt);
      entryShaderStats[target ? 'reflectionMs' : 'sceneMs']=performance.now()-startedAt;
    }
  }
  const view = {
    auditCampWood:import.meta.env.DEV?()=>auditCampWood([
      scene,...(cabinRoom?[cabinRoom.scene]:[]),...(tentRoom?[tentRoom.scene]:[]),
    ]):undefined,
    setNavigationFeedback(preview:NavigationCue|null,notice:NavigationCue|null){
      if(navigationPreview===preview&&navigationNotice===notice)return;
      navigationPreview=preview;navigationNotice=notice;
      requestPresentation();
    },
    playerWalkSpeed:characters.walkSpeed,
    playerRunSpeed:characters.runSpeed,
    resetPlayerMotion:characters.resetLocomotion,
    carryCommitted(before:InventoryState,after:InventoryState,intent:CarryIntent,point:Point){
      const transfer=campLogTransfer(before,after,intent,point,logSlots);
      if(transfer){characters.campLog.begin(transfer);overlook.requestFollow();}
      return transfer?.kind;
    },
    async prepareFirstFrame(state: GameState, entry: EntryWarmup) {
      await entry.stage('spawn');
      const preparation=entryShaderStats.preparation,preparationStartedAt=performance.now(),beforePreparation=frameWork.stats();
      const resolveView=()=>{
        entry.signal.throwIfAborted();
        // Install this saved state's camera, lights, reflection demand and far
        // view plan before draining. No draw or simulation advance occurs.
        view.render(state,0,0,false,false);preparation.planningPasses++;
      };
      resolveView();
      let pending=frameWork.stats().pending,total=pending;
      for (;;) {
        while (pending > 0) {
          entry.signal.throwIfAborted();
          runFrameWork();preparation.queueSlices++;
          pending=frameWork.stats().pending;
          entry.progress(total ? 1-pending/total : 1);
          if(pending>0)await entry.paint();
        }
        // Commits can change the residency and bindings. Reconcile those into
        // the same frozen first frame, and finish any resulting view work too.
        resolveView();
        pending=frameWork.stats().pending;
        if(!pending)break;
        total=Math.max(total,pending);
        await entry.paint();
      }
      const prepared=frameWork.stats();
      preparation.steps=prepared.totalSteps-beforePreparation.totalSteps;
      preparation.completedJobs=prepared.completed-beforePreparation.completed;
      preparation.wallMs=performance.now()-preparationStartedAt;
      entry.progress(1);
      if (renderer.extensions.has('KHR_parallel_shader_compile')) {
        entryShaderStats.parallel = true;
        if (reflectionPlaneFor()!==undefined) {
          await entry.stage('reflectionShaders');
          await warmPrograms(river.reflectionTarget, entry.signal);
        }
        await entry.stage('sceneShaders');
        await warmPrograms(null, entry.signal);
      }
      await entry.stage('frame');
      const frameStartedAt=performance.now();
      drawOutdoorFrame();
      const frameError = '山谷的第一帧未能绘制，请重新进入。';
      if (gl.isContextLost() || shaderErrors || !('fenceSync' in gl)) throw new Error(frameError);
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) throw new Error(frameError);
      try {
        // The WebGL draw call only submits work. Leave the entry visible until the GPU finishes.
        gl.flush();
        const deadline = performance.now() + 15_000;
        let result = gl.clientWaitSync(sync, 0, 0);
        while (result === gl.TIMEOUT_EXPIRED && performance.now() < deadline) {
          await entry.paint();
          result = gl.clientWaitSync(sync, 0, 0);
        }
        if (result === gl.WAIT_FAILED || result === gl.TIMEOUT_EXPIRED || gl.isContextLost()) {
          throw new Error(frameError);
        }
      } finally {
        gl.deleteSync(sync);
        entryShaderStats.frameMs=performance.now()-frameStartedAt;
      }
      // The first scene and its active character are complete before optional
      // future visitor appearances begin loading, during the existing countdown.
      void models.loadDeferredCharacters(requestPresentation);
    },
    fellingNeedsRedraw:()=>presentationDirty||cameraHandoff.pending()||cameraClearance.pending()||overlook.pending()||followTargetPending,
    hasPendingPresentation:()=>!inside()&&(frameWork.stats().pending>0||overlook.pending()||followTargetPending||cameraHandoff.pending()||cameraClearance.pending())||presentationDirty,
    setPresentationScheduler(callback:()=>void){schedulePresentation=callback;},
    setCameraAdvanceScale(value:number){overlook.setAdvanceScale(value);},
    clearCameraInput:clearPointers,
    prepareForMovement(){
      if(scenePreset)view.inspectScene(null);
      if(cameraOwner==='action'&&!framingTimber||cameraOwner==='housing')manualCamera();
      const ready=overlook.requestFollow();
      if(!ready)requestPresentation();
      return ready;
    },
    getCameraPlan(){
      const plan=overlook.plan();
      // A borrowed view can return between frames, before cameraOwner is
      // reassigned by render. Its resumed high rig still needs a forecast now.
      const navigation=!inside()&&!borrowedOutdoorCamera()&&(cameraOwner==='navigation'||!overlook.groundReady());
      const destination=plan.destination
        ?outdoorCameraTarget(forecastTarget,plan.destination,plan.desired.elevation,plan.desired.distance)
        :navigationTarget(plan.desired,forecastTarget);
      const desiredTarget=[destination.x,destination.y,destination.z];
      if(navigation){
        updateNavigationForecast(forecastCamera,camera,plan.desired,destination,mobile);
        for(let index=0;index<forecastCameras.length;index++){
          const sample=overlook.forecast(OVERLOOK.forecastSeconds[index],target,pose=>navigationTarget(pose,forecastTarget));
          updateNavigationForecast(forecastCameras[index],camera,sample.pose,sample.target,mobile);
        }
      }
      else forecastCamera.copy(activeInterior()?.camera??camera);
      return {...plan,owner:cameraOwner,handoff:cameraHandoff.stats(),clearance:cameraClearance.stats(),currentCamera:activeInterior()?.camera??camera,
        desiredCamera:forecastCamera,forecastCameras:navigation?forecastCameras:[],
        currentTarget:target.toArray(),desiredTarget};
    },
    setAmbientOcclusion:(enabled:boolean)=>(activeInterior()?.occlusion??localOcclusion).setEnabled(enabled),
    setEnvironmentAudioEnabled(value:boolean){
      // Disabled scenes only cache the current actor/camera pose. Sample once
      // inside the enabling gesture so the first audible frame is up to date.
      if(value&&audioPose&&lastState)environmentAudio.update(audioField.sample(audioPose,lastState.forestry.slots));
      return environmentAudio.setEnabled(value);
    },
    setEnvironmentAudioVolume:environmentAudio.setVolume,
    // Drop the valley-only render targets while the expedition owns the
    // screen. The terrain, save owner and player state can resume in place.
    releaseFellingView(){litCut='';backdrop.release();requestPresentation();},
    parkValley(){
      litCut='';backdrop.release();
      if(destroyed||inside())return;
      optics.releaseTargets();river.park();forestPasses.reset();
      sun.shadow.map?.depthTexture?.dispose();
      sun.shadow.map?.dispose();sun.shadow.map=null;
      sun.shadow.mapPass?.dispose();sun.shadow.mapPass=null;
      sun.shadow.needsUpdate=true;
      renderer.renderLists.dispose();
    },
    setEnvironmentAudioBlocked:environmentAudio.setBlocked,
    environmentAudioStats:environmentAudio.stats,
    async renderEnvironmentAudioReview(options:EnvironmentAudioReviewOptions={}){
      if(destroyed||!audioPose||!lastState)throw Error('Audio review requires a prepared scene');
      const point=options.listener,forward=options.forward??audioPose.forward,space=options.space??audioPose.space;
      if(point&&(!Number.isFinite(point.x)||!Number.isFinite(point.z)||point.x<WORLD.minX||point.x>WORLD.maxX||point.z<WORLD.minZ||point.z>WORLD.maxZ)||
        !Number.isFinite(forward.x)||!Number.isFinite(forward.z)||Math.hypot(forward.x,forward.z)<.001||!['outdoor','tent','cabin'].includes(space))throw Error('Invalid audio review pose');
      const listener=point?{...point,y:heightAt(point.x,point.z)+1.6}:audioPose.listener;
      const reviewField=createEnvironmentAudioField(trees),mix=reviewField.sample({...audioPose,listener,forward,space},lastState.forestry.slots);
      return renderEnvironmentAudioSample(mix,options.seconds,options.volume);
    },
    setCanopyShadows:(enabled:boolean)=>outdoorShadows.setEnabled(enabled),
    setCharacterContacts:(enabled:boolean)=>characterContacts.setEnabled(enabled),
    setAtmosphereMode:(mode:AtmosphereDebug)=>{atmosphere.setDebug(mode);river.invalidate();requestPresentation();},
    setOpticsMode:(mode:OverlookOpticsMode)=>{optics.setMode(mode);requestPresentation();},
    setCabinSurfaceMode:(mode:CabinSurfaceDebug)=>{
      cabinSurfaceMode=mode;
      setCabinSurfaceDebug(props.get('cabin')!,mode);
      if(cabinRoom)setCabinSurfaceDebug(cabinRoom.scene,mode);
      requestPresentation();
    },
    getAppearance:()=>({...appearance}),
    wildlifeAvailable:()=>wildlife.available(),
    wildlifeObserved:()=>wildlife.observedIds(),
    sampleFox(pose:FoxReviewPose){
      if(scenePreset!=='fox')throw Error('Select the fox scene inspector before sampling');
      foxReview={...pose};
    },
    sampleCharacter(seconds:number){characters.sampleIdle(seconds);},
    sampleWater(pose:{seconds:number;mode:CreekDebugMode}){river.setReview(pose.seconds,pose.mode);},
    inspectScene(preset:SceneViewPreset|null,overrides:Partial<SceneAppearance>={}){
      // Resetting a room camera must keep its borrowed camp rig untouched.
      if(inside())return;
      if(preset&&!sceneCamera)sceneCamera={yaw,elevation,zoom,target:target.clone()};
      if(!preset&&sceneCamera){({yaw,elevation,zoom}=sceneCamera);target.copy(sceneCamera.target);sceneCamera=null;}
      scenePreset=preset;sceneOverrides=preset?{...overrides}:{};river.clearReview();
      overlook.setBorrower(preset?'scene':characters.getInspection()!==null?'character':null);
      if(preset){const p=VIEWS[preset];yaw=p.yaw;elevation=p.elevation;zoom=p.zoom;target.fromArray(p.target);}river.invalidate();
    },
    capture(state:GameState){view.render(state,0);return canvas.toDataURL('image/png');},
    canvas,
    camera,
    renderer,
    setFellingPreview(...args:Parameters<typeof fallPreview.update>){
      fallPreview.update(...args);
      fellingSurvey.select(...args);
    },
    getYaw: () => {
      (activeInterior()?.camera??camera).getWorldDirection(cameraForward);
      return Math.atan2(-cameraForward.x,-cameraForward.z);
    },
    cabinLampOn:()=>cabinRoom?.lampOn??false,
    setCabinLamp:(value:boolean)=>cabinRoom?.setLamp(value),
    cabinFade(value:number){fadeAmount=value;fade.style.opacity=String(value);},
    tentFade(value:number){fadeAmount=value;fade.style.opacity=String(value);},
    setTentDoorOpen(value:boolean){
      tentDoorOpen=value;
      tent.setDoorOpen(value,true);
      tentRoom?.setDoorOpen(value);
      requestPresentation();
    },
    prepareTent(){
      if(tentRoom)return;
      tentRoom=createTentRoom();
      tentRoom.camera.aspect=camera.aspect;
      tentRoom.camera.updateProjectionMatrix();
      tentRoom.occlusion.setEnabled(auditParams.get('ao')!=='off');
      tentRoom.setDoorOpen(tentDoorOpen);
      tentRoom.setDebugMode(tentDebug);
    },
    enterTent(pose:TentPlayer,state:GameState){
      if(!tentRoom)return;
      tentRoom.bindActor(player);
      characters.apparel?.suspend();life.clearWarmth();
      tentRoom.scene.add(player);
      characters.resetLocomotion();tentPlayer=pose;
      overlook.setBorrower('tent');cameraOwner='tent';followTargetPending=false;
      tentTime=0;lastTentLightAt=state.time;
      tentRoom.resetCamera();
      const conditions=weatherConditions(state);
      const hour=Number.isFinite(auditHour)&&auditHour>=0&&auditHour<=24?auditHour:sceneAppearanceAt(state.time).hour;
      tentRoom.setLighting(sampleSkyLight(cabinSky,hour,conditions.cloud,conditions.rain),hour);
      tentRoom.setCanvasVariant((state.workshop.upgrades['tent:canvas']?.level??0)>0?'sage':'warm');
      canvas.setAttribute('aria-label','帐篷内');
    },
    leaveTent(focusDoor=false){
      if(!tentPlayer||!tentRoom)return;
      tentRoom.releaseActor();
      scene.add(player);outdoorShadows.bind(player);localOcclusion.bind(player);atmosphere.bind(player);
      characters.resetLocomotion();tentPlayer=null;
      overlook.setBorrower(scenePreset?'scene':characters.getInspection()!==null?'character':null);
      if(focusDoor)overlook.requestFollow();
      returnTentView=focusDoor;snapOutdoorTarget=focusDoor;
      canvas.setAttribute('aria-label','森林之家可玩山谷');river.invalidate();
    },
    prepareCabin(){
      if(cabinRoom)return;
      cabinRoom=createCabinRoom(models.templates.get('cabin')!);
      setCabinSurfaceDebug(cabinRoom.scene,cabinSurfaceMode);
      cabinRoom.camera.aspect=camera.aspect;
      cabinRoom.camera.updateProjectionMatrix();
      cabinRoom.occlusion.setEnabled(auditParams.get('ao')!=='off');
    },
    enterCabin(pose:CabinPlayer,state:GameState){
      if(!cabinRoom)return;
      cabinRoom.bindActor(player);
      characters.apparel?.suspend();life.clearWarmth();
      cabinRoom.scene.add(player);
      characters.resetLocomotion();
      cabinPlayer=pose;
      overlook.setBorrower('cabin');cameraOwner='cabin';followTargetPending=false;
      cabinTime=0;
      lastCabinLightAt=state.time;
      cabinRoom.resetCamera();
      cabinRoom.setLighting(light,appearance.hour);
      canvas.setAttribute('aria-label','木屋室内');
    },
    leaveCabin(focusDoor=false){
      if(!cabinPlayer||!cabinRoom)return;
      cabinRoom.releaseActor();
      scene.add(player);
      outdoorShadows.bind(player);
      localOcclusion.bind(player);
      atmosphere.bind(player);
      characters.resetLocomotion();
      cabinPlayer=null;
      overlook.setBorrower(scenePreset?'scene':characters.getInspection()!==null?'character':null);
      if(focusDoor)overlook.requestFollow();
      returnDoorView=focusDoor;
      snapOutdoorTarget=focusDoor;
      canvas.setAttribute('aria-label','森林之家可玩山谷');
      river.invalidate();
    },
    transferPoint(clientX:number,clientY:number,wood:boolean){
      const rect=canvas.getBoundingClientRect();
      if(clientX<rect.left||clientX>rect.right||clientY<rect.top||clientY>rect.bottom)return null;
      screenRay(clientX,clientY);
      const hit=wood?ray.intersectObjects([...woodcraft.hits.objects(),...walkableObjects()],true)[0]:terrainHit();
      return hit?{x:hit.point.x,y:hit.point.y,z:hit.point.z}:null;
    },
    transferItemAt(clientX:number,clientY:number){
      screenRay(clientX,clientY);
      const hit=interactionHit(),terrain=terrainHit();
      if(!hit||(terrain&&hit.distance>terrain.distance+.2))return null;
      const woodId=woodcraft.hits.resolve(hit.object);
      if(woodId)return {kind:'loose-wood' as const,id:woodId};
      const id=workshop.hits.resolve(hit.object)??housing.hits.resolve(hit.object)??broom.hits.resolve(hit.object);
      return id&&id!==CAMP_VISITOR.id?{kind:'furniture' as const,id}:null;
    },
    setWoodcraftDrop(value:boolean){woodDropMode=value;},
    setPlacement(value:PlacementDraft|null){placementMode=!!value;if(value)overlook.requestFollow();workshop.setPreview(value&&lastState?.inventory.instances?.find(i=>i.instanceId===value.instanceId)?.definitionId===SEAT_DEFINITION?value:null);housing.setPreview(value);broom.setPreview(value);},
    resetCamera() {
      const room=activeInterior();
      if(room){room.resetCamera();requestPresentation();return;}
      if(borrowedOutdoorCamera()){yaw=CAMERA.yaw;elevation=CAMERA.elevation;zoom=CAMERA.zoom;}
      else {manualCamera();releasedHousingId=lastState?.selected??null;returnDoorView=false;returnTentView=false;overlook.reset();}
      cameraInputChanged();
    },
    rotate(amount: number) {
      if(!Number.isFinite(amount)||amount===0)return;
      const room=activeInterior();
      if(room){room.orbit(-amount,0);requestPresentation();return;}
      manualCamera();
      if(borrowedOutdoorCamera())yaw+=amount;else overlook.rotate(amount);
      cameraInputChanged();
    },
    elevate(amount:number){
      if(inside()||cameraOwner==='placement'||!Number.isFinite(amount)||amount===0)return;
      manualCamera();
      if(borrowedOutdoorCamera())elevation=clamp(elevation+amount,CAMERA.minElevation,OVERLOOK.maxElevation);
      else overlook.elevate(amount,target);
      cameraInputChanged();
    },
    zoomBy(amount: number) {
      if(!Number.isFinite(amount)||amount<=0||amount===1)return;
      const room=activeInterior();
      if(room){room.zoomBy(amount);requestPresentation();return;}
      if(amount<1&&cameraOwner==='placement')return;
      manualCamera();
      if(borrowedOutdoorCamera())zoom=clamp(zoom*amount,CAMERA.minZoom,CAMERA.maxZoom);
      else overlook.zoomBy(amount,target);
      cameraInputChanged();
    },
    setTrailRest(id:TrailRestId|null){
      if(id){
        broom.cancel();view.cancelMeal();
        if(readingMode)view.setReading(false);
        cameraOverride='';
      }
      trailRest.set(id);requestPresentation();
    },
    trailRestReady:trailRest.ready,trailRestBusy:trailRest.busy,resetTrailRest:trailRest.reset,
    setReading(value:boolean,seat?:SeatContact){if(value)broom.cancel();readingMode=value;readingFocus=value&&seat?seat:null;life.cancelMeal();mealFraming=false;characters.setReading(value,seat);life.setReading(value);view.inspectScene(value?'meal':null);if(value)yaw=(seat?.facing??DINING_SEAT.facing)-.55;},
    presentMeal(kind:MealCommitted['kind'],event?:MealCommitted){broom.cancel();const seat=diningReadingSpot().seat;readingFocus=seat;life.presentMeal(kind,event);mealFraming=true;characters.setReading(true,seat);view.inspectScene('meal');yaw=DINING_SEAT.facing-.88;},
    presentBroom(event:BroomUseEvent){view.cancelMeal();readingMode=false;readingFocus=null;life.setReading(false);characters.setReading(false);view.inspectScene(null);return broom.present(event);},
    isBroomPlaying:()=>broom.isPlaying(),cancelBroom:()=>broom.cancel(),
    resetPresentationHistory(){tent.endStretch();trailRest.reset();streaming.reset();forestPasses.reset();view.cancelMeal();life.resetPresentationHistory();broom.resetPresentationHistory();},
    isMealPlaying:()=>life.isMealPlaying(),
    cancelMeal(){if(!mealFraming)return;life.cancelMeal();mealFraming=false;if(!readingMode){readingFocus=null;characters.setReading(false);view.inspectScene(null);}},
    ringHousingBell(id:string){housing.ring(id);},
    setRarityVfxMode(mode:RarityVfxMode){workshop.setRarityVfxMode(mode);housing.setRarityVfxMode(mode);broom.setRarityVfxMode(mode);life.setRarityVfxMode(mode);},
    wakeTent(){life.clearWarmth();tent.beginStretch();},
    setStoryPage(id:string,page:number,count:number){campExteriors.night.setPage(id,page,count);},
    setWhimsyMode(mode:WhimsyMode){
      showKitchenGestures=mode!=='off';
      broom.setWhimsyMode(mode);life.setWhimsyMode(mode);characters.apparel?.setDisplay(mode);
      housing.setWhimsyMode(mode);campExteriors.setWhimsyMode(mode);
      campExteriors.night.setMode(mode);woodcraft.setWhimsyMode(mode);eaves.setWhimsyMode(mode);tent.setWhimsyMode(mode);
    },
    setReducedMotion(value: boolean) {
      reducedMotion = value;
    },
    setWardrobe(patch:Partial<WardrobeLook>){characters.setWardrobe(patch);},
    fitWardrobe(side:'front'|'side'|'back'|'detail'|null,x:number,y:number){
      if(!side&&!fitting)return;
      fitting=side?{side,x,y}:null;
      view.inspectCharacter(side?'fitting':null);
      if(side){
        yaw=player.rotation.y+({front:-.30,side:-1.53,back:Math.PI-.28,detail:-.24})[side];
        elevation=.12;zoom=1;
      }
    },
    inspectCharacter(value:CharacterInspection){
      if(value&&!inspectionCamera){inspectionCamera={yaw,elevation,zoom,target:target.clone()};yaw=player.rotation.y-(value==='wardrobe'?.34:.6);elevation=value==='wardrobe'?.16:.24;zoom=1;}
      if(!value&&inspectionCamera){({yaw,elevation,zoom}=inspectionCamera);target.copy(inspectionCamera.target);inspectionCamera=null;}
      characters.setInspection(value);
      overlook.setBorrower(value?'character':scenePreset?'scene':null);
    },
    render(state: GameState, dt: number, presentationDt = dt, prepareWork = false, draw = true) {
      if (destroyed) return;
      presentationDirty=false;
      lastState=state;
      const conditions=weatherConditions(state);
      if(tentPlayer&&tentRoom){
        optics.suspend();
        tentTime+=Math.max(0,Math.min(dt,.1));
        if(Math.abs(state.time-lastTentLightAt)>=6){
          const hour=Number.isFinite(auditHour)&&auditHour>=0&&auditHour<=24?auditHour:sceneAppearanceAt(state.time).hour;
          tentRoom.setLighting(sampleSkyLight(cabinSky,hour,conditions.cloud,conditions.rain),hour);
          lastTentLightAt=state.time;
        }
        characters.updateInCabin(state,tentPlayer,TENT_ROOM.floorY,reducedMotion,tentTime);
        tentRoom.bindActor(player);
        tentRoom.update(tentTime,dt,reducedMotion,conditions.wind);
        tentRoom.occlusion.updateCamera(tentRoom.camera,host.clientHeight);
        updateEnvironmentAudio(state,tentRoom.camera,conditions.wind);
        renderer.toneMappingExposure=tentRoom.exposure;
        renderer.info.reset();renderer.info.autoReset=false;
        renderer.render(tentRoom.scene,tentRoom.camera);
        schedulePresentation();return;
      }
      if(cabinPlayer&&cabinRoom){
        optics.suspend();
        cabinTime+=Math.max(0,Math.min(dt,.1));
        if(Math.abs(state.time-lastCabinLightAt)>=6){
          const hour=Number.isFinite(auditHour)&&auditHour>=0&&auditHour<=24?auditHour:sceneAppearanceAt(state.time).hour;
          cabinRoom.setLighting(sampleSkyLight(cabinSky,hour,conditions.cloud,conditions.rain),hour);
          lastCabinLightAt=state.time;
        }
        characters.updateInCabin(state,cabinPlayer,CABIN_ROOM.floorY,reducedMotion,cabinTime);
        cabinRoom.bindActor(player);
        cabinRoom.update(state.workshop.upgrades.cabin?.level??0);
        updateEnvironmentAudio(state,cabinRoom.camera,conditions.wind);
        renderer.toneMappingExposure=cabinRoom.exposure;
        renderer.info.reset();renderer.info.autoReset=false;
        renderer.render(cabinRoom.scene,cabinRoom.camera);
        schedulePresentation();
        return;
      }
      const forestFrameStart=performance.now();
      frameAudit?.beginUpdate();
      renderer.toneMappingExposure=light.recommendedExposure;
      elapsed = state.time;
      ambientTime += Math.max(0,Math.min(dt,.1));
      appearance={...sceneAppearanceAt(state.time),...(Number.isFinite(auditHour)&&auditHour>=0&&auditHour<=24?{hour:auditHour}:{}),...sceneOverrides};
      if(state.ritual?.startedAt!=null&&state.time-state.ritual.startedAt<8){if(state.ritual.phase==='completed')appearance.altar='resting';else if(state.ritual.phase==='performing'&&state.time-state.ritual.startedAt>3.5)appearance.altar='answering';}
      if((sceneOverrides.hour!==undefined||Number.isFinite(auditHour))&&sceneOverrides.fire===undefined)appearance.fire=daylightAt(appearance.hour).night>.5;
      // A real cooking job lights the hearth even when the daily decorative fire is off.
      if(state.food.cooking&&sceneOverrides.fire===undefined)appearance.fire=true;
      weather.setWeather(conditions,dt);
      environment.setWeather(weather.profile);
      const sky=environment.setHour(appearance.hour);
      hemi.color.copy(light.skyColor);hemi.groundColor.copy(light.groundColor);hemi.intensity=light.ambientIntensity;
      sun.color.copy(light.sunColor);sun.intensity=light.sunIntensity;
      scene.environmentIntensity=light.environmentIntensity;
      atmosphere.update(light,weather.profile.cloud,weather.profile.rain);
      if(state.workshop.job?.kind==='offering'&&state.workshop.job.phase==='working')appearance.altar='answering';
      characters.campLog.advance(ambientTime,reducedMotion);
      camp.update(ambientTime,appearance,state.inventory,sky.night,reducedMotion,!!state.food.drying,
        (state.workshop.upgrades[CAMP_PROPS.dryer.id]?.level??0)>0,characters.campLog.maskRack(),
        state.workshop.mounted?.['camp-fire:top']==='camp-fire:grill'||
        (state.workshop.mounted?.['camp-fire:top']==='camp-fire:hook'&&(state.workshop.upgrades['camp-fire:pot']?.level??0)>0));
      const { x, z, facing, moving } = state.player,
        y = travelHeightAt(x,z,travelAccess(state));
      followPlayer.set(x,y,z);
      frameAudit?.mark('environment');
      streaming.update(state);
      // Once entry is complete, only the main frame owner grants this slice.
      if(prepareWork)runFrameWork();
      frameAudit?.mark('streamingAndPreparation');
      bridge.update(state);
      forestry.update(state,reducedMotion);
      if(mealFraming&&(state.player.moving||state.route.length||state.workshop.job||state.forestry.active||state.gathering.action?.phase==='performing'))view.cancelMeal();
      campExteriors.restoreSpoon();
      life.restorePose();
      broom.restorePose();
      hauling.update(state.inventory,state.player,travelAccess(state),state.forestry.active?.id);
      hauling.maskLog(characters.campLog.maskGround());
      const logGround=characters.campLog.groundPose(logSlots);
      characters.update(state,reducedMotion,ambientTime,logGround);
      neighbour.update(state,reducedMotion,ambientTime);
      villagers.update(state,reducedMotion,ambientTime);
      life.update(state,dt,reducedMotion,false,characters.seatAmount());
      trailRest.update(dt,reducedMotion);
      broom.update(state,dt,reducedMotion,sky.night);
      if(mealFraming&&!life.isMealPlaying()){
        view.cancelMeal();
        characters.update(state,reducedMotion,ambientTime,logGround);
      }
      housing.update(state,dt,reducedMotion,sky.night);
      merchantWagon.update(state.time,reducedMotion);
      forestry.alignContact(characters.getImpact());
      cabinRepair.update(state.workshop.upgrades?.cabin?.level??0);
      campExteriors.update(state.workshop,state.food.cooking,state.time,reducedMotion,conditions.rain,state.inventory,
        life.isMealPlaying()?undefined:housing.object);
      campExteriors.night.update(dt,readingMode,readingFocus,appearance.fire,reducedMotion);
      if(previewTentStructure)tent.setStructure({ropes:true,poles:true});
      tent.update({time:Number.isFinite(fixedTentWind)?fixedTentWind:ambientTime,delta:dt,reducedMotion,
        windStrength:weather.profile.wind,windDirection:{x:.8,z:.3},chimes:campExteriors.parts.get('tent:chimes')});
      const action=state.gathering.action,ritual=state.ritual,craft=state.workshop.job;
      const sweeping=broom.action(),rest=trailRest.current();
      characters.present(ambientTime,reducedMotion,!!sweeping||life.isMealPlaying()||!!rest);
      characters.campLog.present(state.inventory,logSlots,characters.logGroundActive(),!!sweeping||life.isMealPlaying()||!!rest||
        readingMode||!!state.forestry.active||state.gathering.action?.phase==='performing'||state.workshop.job?.phase==='working'||
        state.ritual?.phase==='performing'||characters.getInspection()!==null);
      const logAction=characters.campLog.action();
      const felling=state.forestry.active;
      const cutSlot=state.selected?state.forestry.slots[state.selected]:null;
      // Retain the work area while the just-finished stump card is open.
      // A different selection, a walk or any orbit gesture releases the shot.
      const timber=felling?state.forestry.slots[felling.treeId]:
        !felling&&cutSlot?.status==='stump'&&cutSlot.actionId===cameraAction&&!state.player.moving&&!state.route.length?cutSlot:null;
      const survey=!timber&&overlook.groundReady()&&!placementMode&&!woodDropMode
        ?fellingSurvey.nearbySelection(state.selected,state.player,!!state.route.length):undefined;
      const surveyId=survey?'fell-preview.'+survey.tree.id:'';
      cameraAction=rest?'trail-rest.'+rest.id:sweeping?.id??(craft?.phase==='working'?craft.id:action?.phase==='performing'?action.actionId:ritual?.phase==='performing'?`prayer-${ritual.startedAt}`:logAction?.id??timber?.actionId??surveyId);
      const guidedCraft=craft?.phase==='working'&&!!craft.assembly;
      const inspection=characters.getInspection(),inspecting=inspection!==null;
      const wardrobeCamera=inspection==='wardrobe';
      const wantsFraming=!!cameraAction && cameraOverride!==cameraAction && (!reducedMotion||guidedCraft||sweeping) && !scenePreset && !inspecting;
      if(wantsFraming)overlook.requestFollow();
      overlook.setBorrower(scenePreset?'scene':inspecting?'character':null);
      frameAudit?.mark('actorsAndCamp');
      const previousNavigationPose=overlook.plan().current;
      navigationTarget(previousNavigationPose,followTarget);
      // Commit one plan from the final camera. Forecasts never move this frame's eye.
      const wasReturning=overlook.plan().mode==='returning';
      overlook.update(presentationDt,followTarget);
      let cameraPlan=overlook.plan();
      if(wasReturning&&cameraPlan.groundReady&&!scenePreset&&!inspecting)target.copy(followTarget);
      if(!scenePreset&&!inspecting)({yaw,elevation,zoom}=cameraPlan.current);
      if(cameraPlan.groundReady)overlookSelection=undefined;
      const framed=wantsFraming&&cameraPlan.groundReady;
      // Ownership changes have one explicit handoff below. Do not repeatedly
      // blend a persistent target against the actor at a frame-dependent rate.
      const blend=framed?1:0;
      const climbing=action?.phase==='performing'&&action.motionTag==='gather.climb';
      const branchView=climbing?characters.gatherClimbView():null;
      // The player's bearing survives every ordinary action. Actor rotations
      // and collision slides cannot select another side of the subject.
      let viewYaw=yaw;
      let viewElevation=elevation;
      const housingItem=state.inventory.instances?.find(i=>i.instanceId===state.selected);
      const distanceToDoor=Math.hypot(x-CABIN_PORTAL.landing.x,z-CABIN_PORTAL.landing.z);
      if(distanceToDoor>3||state.selected&&state.selected!=='cabin')returnDoorView=false;
      const focusDoor=(state.selected==='cabin'||returnDoorView)&&distanceToDoor<4;
      const distanceToTent=Math.hypot(x-TENT_PORTAL.landing.x,z-TENT_PORTAL.landing.z);
      if(distanceToTent>3||state.selected&&state.selected!=='tent')returnTentView=false;
      const focusTent=(state.selected==='tent'||returnTentView)&&distanceToTent<4;
      const hanging=housingItem?.location.kind!=='mounted'?null:
        housingItem.definitionId===HOUSING.doorbell.definitionId?HOUSING.doorbell:
        housingItem.definitionId===HOUSING.noteBox.definitionId?HOUSING.noteBox:null;
      // Hand the camera back on a new pot, never during a manual orbit of this one.
      const cookStart=state.food.cooking?.startedAt;
      if(cookStart!==watchedCookStart&&cookStart!==undefined&&releasedHousingId===CAMP_PROPS.fire.id)releasedHousingId=undefined;
      watchedCookStart=cookStart;
      const watchingFire=state.selected===CAMP_PROPS.fire.id&&!!state.food.cooking&&!reducedMotion&&state.clock.speed<=1&&
        Math.hypot(x-CAMP_PROPS.fire.x,z-CAMP_PROPS.fire.z)<=3.9;
      const guest=state.selected===RIDGE_NEIGHBOUR.id&&state.npcs?.['ridge-neighbour']?.visit.active;
      const watchingGuest=guest&&!reducedMotion&&guestAtHearth(guest)&&
        Math.hypot(x-guest.position.x,z-guest.position.z)<=NPC_VISIT.interactionReach;
      const housingPoint=watchingGuest?GUEST_HEARTH.stand:watchingFire?CAMP_PROPS.fire:focusDoor?CABIN_PORTAL.threshold:focusTent?TENT_PORTAL.threshold:hanging?hanging.point:
        state.selected===CAMP_PROPS.logs.id?CAMP_PROPS.logs:state.selected===WORKBENCH.id?WORKBENCH:housingItem&&isHousingFurniture(housingItem.definitionId)&&housingItem.location.kind==='world'?housingItem.location:null;
      if(releasedHousingId!==undefined&&state.selected!==releasedHousingId)releasedHousingId=undefined;
      const requestedHousing=!scenePreset&&!framed&&!inspecting&&!state.player.moving&&!state.route.length&&releasedHousingId===undefined&&housingPoint&&Math.hypot(state.player.x-housingPoint.x,state.player.z-housingPoint.z)<6?housingPoint:null;
      if(requestedHousing&&!cameraPlan.groundReady&&state.selected!==overlookSelection)overlook.requestFollow();
      const focusHousing=cameraPlan.groundReady?requestedHousing:null;
      const rackView=focusHousing===CAMP_PROPS.logs;
      const closeHearth=focusHousing===CAMP_PROPS.fire;
      const closeGuest=focusHousing===GUEST_HEARTH.stand;
      const closePost=!!focusHousing&&!!hanging;
      // A conducting spoon belongs to the table. Keep both participants
      // in frame in the same physical layout that the cooking effect uses.
      const spoonId=closeHearth&&showKitchenGestures&&state.food.cooking?.series==='grain-porridge'
        &&campExteriors.parts.get('camp-fire:pot-lid')?.visible?nearestPrepTable(state.inventory):null;
      const table=spoonId?housing.object(spoonId)?.position:undefined;
      const tableSpan=table?Math.hypot(table.x-CAMP_PROPS.fire.x,table.z-CAMP_PROPS.fire.z):0;
      const closeGrill=closeHearth&&state.workshop.mounted?.['camp-fire:top']==='camp-fire:grill';
      const focusPlacement=placementMode&&!scenePreset&&!framed&&!inspecting&&cameraPlan.groundReady;
      const previousOwner=cameraOwner;
      cameraOwner=scenePreset?'scene':inspecting?'character':framed?'action':focusPlacement?'placement':focusHousing?'housing':'navigation';
      if(cameraOwner==='navigation'&&(previousOwner==='action'||previousOwner==='housing')&&cameraPlan.groundReady){
        // The wide, tilted felling view is temporary. Blend back to the walking
        // rig; other close-up actions hand their current lens to the player.
        if(!framingTimber)takeVisibleCamera();
        cameraPlan=overlook.plan();viewYaw=yaw;viewElevation=elevation;
        releasedHousingId=state.selected??null;navigationTakenOver=true;
      }
      if(cameraOwner!=='navigation')navigationTakenOver=false;
      const preview=framed&&cameraAction===surveyId?survey:undefined;
      framingTimber=!!preview||!!framed&&!!timber&&timber.actionId===cameraAction;
      const fellingAge=felling?state.time-felling.startedAt:0;
      const shot=framingTimber&&timber?forestryShot(felling?fellingAge:null):null;
      const cameraKey=cameraOwner==='action'?`action:${cameraAction}${preview?':'+preview.key:shot?':'+shot:''}`:cameraOwner==='housing'?`housing:${state.selected??(focusDoor?'cabin':'tent')}`:cameraOwner;
      const cut=!!scenePreset||inspecting||previousOwner==='scene'||previousOwner==='character'||previousOwner==='cabin'||previousOwner==='tent';
      const timberFrame=preview?fellingSurvey.frame(preview,state.player,host.clientWidth,host.clientHeight):
        shot&&timber?forestryCamera(cameraAction,treeById.get(timber.slotId)!,timber.fallDirection,state.player,
          travelAccess(state),host.clientWidth,host.clientHeight,shot,felling?.side,fellingAge,
          shot==='fall'?forest.selections.get(timber.slotId)?.userData.actionTree?.upper:undefined):null;
      // The overhead plan can face away from the worker. Avoid a fast
      // half-orbit on entry, or when the next clear angle crosses the tree.
      let changeSide=false;
      if(timberFrame&&(shot==='look'||shot==='cut'||shot==='fall')){
        camera.getWorldDirection(cameraForward);
        const turn=timberFrame.yaw-Math.atan2(-cameraForward.x,-cameraForward.z);
        changeSide=Math.cos(turn)<(shot==='look'?.5:0);
      }
      const cameraChanged=cameraHandoff.begin(cameraKey,camera,target,cut||changeSide);
      if(cameraChanged&&(cut||changeSide))optics.resetMotion();
      // The handoff starts at an already collision-resolved eye. Do not apply
      // the previous owner's contraction fraction to that eye a second time.
      if(cameraChanged)cameraClearance.reset();
      const plucking=action?.phase==='performing'&&action.motionTag==='gather.pluck';
      const restFrame=rest&&framed?trailRestFraming(rest.yaw,host.clientWidth,host.clientHeight,mobile):null;
      const actionDistance=timberFrame?timberFrame.distance:restFrame?restFrame.distance:plucking?(mobile?7.3:6.1):guidedCraft?(mobile?13:11.5):sweeping?(mobile?13:11):branchView?(mobile?13:11.5):10;
      const fittingPanel=inspection==='fitting'?fitting:null;
      const detail=fittingPanel?.side==='detail';
      const stageFrame=scenePreset==='meal'&&readingMode
        ?campExteriors.night.frame(host.clientWidth,host.clientHeight,yaw,elevation,zoom):null;
      const shotDistance=stageFrame?stageFrame.distance:fittingPanel?(detail?2.6:4.55):wardrobeCamera?7.5:inspecting?11:mealFraming&&scenePreset==='meal'?4.85:scenePreset?VIEWS[scenePreset].distance:focusPlacement?22:rackView?10:closeGuest?7.8:closeHearth?6.1+tableSpan*.48:closePost?5.8:focusHousing?21:THREE.MathUtils.lerp(cameraPlan.current.distance,actionDistance,blend);
      if(inspecting)desired.set(x,y+(detail?1.59:1.25),z);
      else navigationTarget(cameraPlan.current,desired);
      if(focusHousing){
        const focusHeight=focusDoor?heightAt(CABIN.x,CABIN.z)+CABIN_EXTERIOR.threshold.y*CABIN_EXTERIOR.scale+1.6:focusTent?heightAt(TENT.x,TENT.z)+2.3:
          hanging?props.get('cabin')!.localToWorld(new THREE.Vector3().copy(hanging.anchor)).y:heightAt(focusHousing.x,focusHousing.z)+1.2;
        desired.set(focusHousing.x,focusHeight,focusHousing.z);
        // Look through the open front. A small cross angle leaves the handler
        // beside the logs rather than directly in front of the cut ends.
        if(rackView){viewYaw=x<focusHousing.x ? .31 : -.31;viewElevation=.21;}
        if(closeHearth){
          desired.y=heightAt(focusHousing.x,focusHousing.z)+1.65;
          viewYaw=x>=focusHousing.x?-.52:.52;viewElevation=closeGrill?.62:.50;
          if(table){
            const dx=table.x-focusHousing.x,dz=table.z-focusHousing.z;
            desired.x+=dx*.41;desired.z+=dz*.41;
            // Choose the side opposite the player so the actor cannot block the spoon.
            viewYaw=Math.atan2(dx,dz)+(dz*(x-focusHousing.x)>dx*(z-focusHousing.z)?-1:1)*1.39;
            viewElevation=.55;
          }else if(closeGrill){
            desired.x+=.22;desired.z+=.24;
          }
        }
        if(closeGuest){
          // Across the line of conversation, looking in from outside the fire ring.
          const dx=x-focusHousing.x,dz=z-focusHousing.z;
          desired.x+=dx*.43;desired.z+=dz*.43;
          viewYaw=Math.atan2(dx,dz)+(dz>=0?1:-1)*1.36;viewElevation=.22;
        }
        if(closePost){viewYaw=hanging===HOUSING.noteBox?-.31:.28;viewElevation=.07;}
      }
      if(focusPlacement)desired.set(x,y+.7,z);
      if(framed){
        desired.copy(player.position).add(new THREE.Vector3(0,branchView?1.25+branchView.lift*.85:1,0));
        if(timberFrame){
          viewYaw=timberFrame.yaw;viewElevation=timberFrame.elevation;desired.copy(timberFrame.target);
        }else if(restFrame){
          // Keep the cup and both hands in view above the route choices.
          // An orbit gesture releases the ordinary action camera immediately.
          viewYaw=restFrame.yaw;viewElevation=restFrame.elevation;
          desired.y=exteriorHeight(desired.x,desired.z)+1.5;
        }else if(plucking){
          desired.lerp(action.targetAnchor,.31);desired.y+=.12;
        }
        if(guidedCraft)desired.set(WORKBENCH.x,heightAt(WORKBENCH.x,WORKBENCH.z)+1.55,WORKBENCH.z);
        if(sweeping)desired.set(sweeping.focus.x,heightAt(sweeping.focus.x,sweeping.focus.z)+.85,sweeping.focus.z);
      }
      // A forestry frame already specifies the optical target, including
      // the upward tilt and the falling crown. Preserve its authored eye.
      if(!timberFrame&&(focusHousing||focusPlacement||framed))outdoorCameraTarget(desired,desired,viewElevation,shotDistance);
      if(timberFrame||inspecting||snapOutdoorTarget&&!cameraPlan.anchor)target.copy(desired);
      else if(scenePreset){target.fromArray(VIEWS[scenePreset].target);if(scenePreset==='altar')target.y=camp.foundation.levelY+1.9;if(scenePreset==='ritual')target.y=camp.foundation.levelY+2.5;}
      else if(cameraPlan.anchor)outdoorCameraTarget(target,cameraPlan.anchor,cameraPlan.current.elevation,cameraPlan.current.distance);
      else if(cameraHandoff.pending())target.copy(desired);
      else if(cameraOwner==='navigation')followOutdoorCameraTarget(target,desired,previousNavigationPose,cameraPlan.current,reducedMotion?1:1-Math.exp(-presentationDt*5));
      else target.lerp(desired,reducedMotion?1:1-Math.exp(-presentationDt*5));
      snapOutdoorTarget=false;
      if(scenePreset==='meal'&&readingFocus){target.set(readingFocus.x,heightAt(readingFocus.x,readingFocus.z)+1.1,readingFocus.z);}
      if(stageFrame){
        target.set(stageFrame.x,stageFrame.y,stageFrame.z);
        viewYaw=stageFrame.yaw;viewElevation=stageFrame.elevation;
      }
      followTargetPending=cameraOwner==='navigation'&&!cameraPlan.anchor&&target.distanceTo(navigationTarget(cameraPlan.current,followTarget))>OVERLOOK.targetEpsilon;
      offset
        .set(
          Math.sin(viewYaw) * Math.cos(viewElevation),
          Math.sin(viewElevation),
          Math.cos(viewYaw) * Math.cos(viewElevation),
        )
        .multiplyScalar(shotDistance);
      camera.position.copy(target).add(offset);
      if(cameraOwner==='navigation')positionNavigationCamera(camera,cameraPlan.current,target,false);
      else if(scenePreset||inspecting)camera.position.y=Math.max(camera.position.y,exteriorHeight(camera.position.x,camera.position.z)+(scenePreset==='fox'?.6:.4));
      camera.lookAt(target);
      workshop.update(state,camera,dt,reducedMotion,sky.night);woodcraft.update(state.woodcraft,state.player,ambientTime,sky.night,conditions,reducedMotion);
      camera.zoom = THREE.MathUtils.lerp(zoom,1,blend) * (mobile ? scenePreset?.8:THREE.MathUtils.lerp(1.45,.9,blend) : 1);
      if(focusHousing)camera.zoom=1;
      if(focusPlacement)camera.zoom=1.05;
      if(stageFrame){
        camera.zoom=stageFrame.zoom;
        camera.setViewOffset(host.clientWidth,host.clientHeight,stageFrame.offsetX,stageFrame.offsetY,host.clientWidth,host.clientHeight);
      }else if(closeHearth||closePost||closeGuest){
        const w=host.clientWidth,h=host.clientHeight;
        const portrait=w<h,side=portrait?0:closeGuest?Math.min(w*.56,486):Math.min(w*.46,440);
        const top=portrait?(closeGuest?h*.58:Math.min(h*.48,closeHearth?271:364)):0;
        const span=closeGuest?Math.hypot(x-GUEST_HEARTH.stand.x,z-GUEST_HEARTH.stand.z)+2.4:table?tableSpan+3.4:closeGrill?3.45:closeHearth?4.45:3.85;
        camera.zoom=Math.min((w-side)/span,(h-top)/(closeGrill?3.8:closeHearth?4.75:4.2))*shotDistance*2*Math.tan(Math.PI/9)/h;
        camera.setViewOffset(w,h,side/2,-top/2,w,h);
      }else if(fittingPanel){
        const w=host.clientWidth,h=host.clientHeight;
        const below=fittingPanel.x<w*.16;
        const available=below?Math.max(.20,fittingPanel.y/h):Math.min(1,fittingPanel.x/h*2);
        camera.zoom=available;
        camera.setViewOffset(w,h,below?0:(w-fittingPanel.x)*.5,below?(h-fittingPanel.y)*.5:0,w,h);
      }else if(rackView){
        const w=host.clientWidth,h=host.clientHeight,portrait=w<h;
        const side=portrait?0:Math.min(428,w*.68),above=portrait?Math.min(366,h*.56):0;
        const floor=Math.min(h*.15,portrait?76:40);
        camera.zoom=Math.min((w-side)/7.4,(h-above-floor)/4.6)*shotDistance*2*Math.tan(Math.PI/9)/h;
        camera.setViewOffset(w,h,side/2,(floor-above)/2,w,h);
      }else if(timberFrame){
        camera.zoom=timberFrame.zoom;
        camera.setViewOffset(host.clientWidth,host.clientHeight,timberFrame.offsetX,timberFrame.offsetY,host.clientWidth,host.clientHeight);
      }else if(restFrame)camera.setViewOffset(host.clientWidth,host.clientHeight,restFrame.offsetX,restFrame.offsetY,host.clientWidth,host.clientHeight);
      else if(readingMode&&camera.aspect>=1&&host.clientWidth<1000){camera.setViewOffset(host.clientWidth,host.clientHeight,host.clientWidth*.24,0,host.clientWidth,host.clientHeight);}
      else if((guidedCraft||sweeping)&&framed&&mobile&&camera.aspect>=1){camera.setViewOffset(host.clientWidth,host.clientHeight,-host.clientWidth*.20,0,host.clientWidth,host.clientHeight);}
      // Reading stays above its bottom sheet; target cards occupy the top, so
      // their subjects move down. Positive view offsets move the image up.
      else if((readingMode||focusHousing||framed)&&mobile&&camera.aspect<1){camera.setViewOffset(host.clientWidth,host.clientHeight,0,host.clientHeight*(readingMode ? .25 : (guidedCraft||sweeping)&&framed ? -.22 : -.16),host.clientWidth,host.clientHeight);}
      else camera.clearViewOffset();
      if(['wildlife','stagVista','goatVista','creekBank'].includes(scenePreset??'')&&camera.aspect<1)camera.zoom*=camera.aspect;
      camera.fov=40;
      if(cameraOwner==='navigation')applyNavigationOptics(camera,cameraPlan.current,mobile);
      cameraHandoff.apply(camera,target,presentationDt,framingTimber||!!rest&&!!framed,
        framingTimber?(felling?forestryShotAge(fellingAge):0):undefined);
      if(!scenePreset&&!inspecting)cameraClearance.update(camera,target,presentationDt,cut,plucking?.72:1.5);
      // The timber camera looks over a work area. Keep nearer foreground
      // trees out of the way without dissolving the cut trunk at the feet.
      if(framingTimber)revealCenter.copy(player.position).setY(player.position.y+1.2).lerp(camera.position,.23);
      else revealCenter.set(x,y+1.2,z);
      cameraTreeReveal.update(revealCenter,shot!=='look'&&!scenePreset&&(!inspecting||!!fittingPanel));
      camera.updateProjectionMatrix();
      updateEnvironmentAudio(state,camera,conditions.wind);
      environment.update(ambientTime,dt,camera.position,reducedMotion);
      eaves.update(state.workshop,weather.profile,sky.night,cabinRoom?.lampOn??false,ambientTime,camera.position,reducedMotion);
      frameAudit?.mark('cameraAndEnvironment');
      scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);
      if(felling||cueVisible)projectFellingCue(state);
      // Render the waiting stance normally once. Its complete sun map
      // (including both the worker and trunk) is held during the strokes.
      const stage=felling&&framingTimber&&!preview?forestryBeat(fellingAge).stage:null;
      const fixed=(stage==='notch'||stage==='saw')&&!cameraHandoff.pending()&&!cameraClearance.pending()
        ?cameraAction+':'+stage:'';
      // Loading a save in mid-stroke can skip the prompt. In that case
      // establish the full scene and shadow map before capturing a plate.
      lockedCut=fixed&&fixed===litCut&&!forestryPrompt(state)?fixed:'';
      if(draw)litCut=fixed;
      // If the lens moves even within the same shot, recompute all visible
      // surfaces. During a lock the work tree, actor and chips still animate.
      if(!lockedCut)backdrop.release();
      const frozen=lockedCut&&backdrop.matches(lockedCut,camera);
      if(!frozen)gathering.update(state.gathering,streaming.activeChunks,camera,host.clientHeight);
      characters.apparel?.update(state,dt,appearance.fire,conditions,reducedMotion,
        2*camera.position.distanceTo(player.position)*Math.tan(camera.fov*Math.PI/360)/(Math.max(1,host.clientHeight)*camera.zoom),inspecting);
      frameAudit?.mark('matrixWorld');
      if(!frozen)river.update(ambientTime,sky.day,reducedMotion,appearance.reflections,host.clientWidth<600||host.clientHeight<500,light,camera,viewport());
      const pool=state.selected?gatheringRegistry.sources.get(state.selected):undefined;
      const selected = state.selected
        ? ((state.selected===RIDGE_NEIGHBOUR.id?neighbour.point():null) ?? (state.selected===CREEK_BRIDGE.id?CREEK_BRIDGE.stand:null) ?? trailRest.point(state.selected) ?? broom.point(state.selected) ?? housing.point(state.selected) ?? hauling.point(state.selected) ?? woodcraft.point(state.selected) ?? workshop.point(state.selected) ?? (state.selected===CAMP_VISITOR.id&&characters.visitor.visible?characters.visitor.position:null) ?? (pool?gatherAtPatch(pool,state):null) ?? treeById.get(state.selected) ??
          (state.selected === "cabin"
            ? CABIN
            : state.selected === "tent"
              ? TENT
              : Object.values(CAMP_PROPS).find(p=>p.id===state.selected)??null))
        : null;
      marker.update(state.selected,plucking||felling?null:selected,(x,z)=>travelHeightAt(x,z,travelAccess(state)));
      const navigationAccess=travelAccess(state);
      const navigationDistance=camera.position.distanceTo(target);
      if(navigationDistance>75)navigationDistanceTier='overview';
      else if(navigationDistance<60)navigationDistanceTier='near';
      navigationFeedback.update({player:state.player,route:state.route,preview:navigationPreview,notice:navigationNotice,
        distanceTier:navigationDistanceTier,
        heightAt:(x,z)=>travelHeightAt(x,z,navigationAccess),
        blockedHeightAt:(x,z)=>Math.max(WORLD.waterY+.05,travelHeightAt(x,z,navigationAccess))});
      // Trees and buildings reveal only obstructing fragments; no camera turn,
      // collider change or whole-building disappearance is needed.
      headWorld.set(x,y+1.7,z);
      const forecast = (cameraPlan.pending||followTargetPending||state.player.moving)?view.getCameraPlan().forecastCameras:[];
      if(!frozen){
        const wildlifeSeen=wildlifeViews(state.wildlife,state.time).filter(v=>scenePreset!=='fox'||v.definitionId!=='wildlife.fox');
        if(scenePreset==='stagVista')wildlifeSeen.push(landmarkInspectionView('wildlife.stag',state.time));
        if(scenePreset==='goatVista')wildlifeSeen.push(landmarkInspectionView('wildlife.goat',state.time));
        if(scenePreset==='fox')wildlifeSeen.push(foxInspectionView());
        wildlife.update(wildlifeSeen,state.time,appearance.hour,camera,reducedMotion,headWorld,scenePreset==='fox'?foxReview:undefined);
        weather.update(ambientTime,dt,state.player,camera,host.clientWidth<600||host.clientHeight<500,reducedMotion);
        frameAudit?.mark('waterWildlifeWeather');
        outdoorShadows.update(state,dt,light.sunDirection,sky.night,player.position);
        frameAudit?.mark('shadowField');
        // Shadow cameras are normally refreshed by Three during the draw. The
        // visibility plan must consume this frame's sun and target instead.
        sun.updateMatrixWorld();sun.target.updateMatrixWorld();sun.shadow.updateMatrices(sun);
        const mirrorY = reflectionPlaneFor();
        const forestView=forestViewPlanner.plan({camera,state,forecastCameras:forecast,
          shadowCamera:sun.shadow.camera,mirrorY,mirrorBounds:river.reflectionBounds(),terrainOccluded:river.terrainOccluded,
          forecastGuard:FOREST_VIEW.forecastGuard,viewport:viewport()});
        const subject=state.selected?(forest.selections.get(state.selected)??props.get(state.selected)):undefined;
        navigationFocus=cameraOwner==='navigation'?footprint.update(camera,target,subject,presentationDt):0;
        const colorIDs=forestPasses.update(forestView,state,presentationDt,mobile);
        scenery.updateView(camera,host.clientHeight,state.player);
        streaming.submitColor(colorIDs,forestPasses.matrixFor);
        frameViewRepairs=streaming.ensureCurrentView(colorIDs);
        const crownLodChanged=forestCrownLod.update(forestView);
        forestViewReady=streaming.isViewReady(colorIDs);
        // Keep readiness in diagnostics; do not stall the camera for fine scenic trees.
        overlook.setAdvanceScale(1);
        forestViewStats=forestView.stats;
        understory.update(state,streaming.activeChunks,streaming.residencyRevision,
          {camera,viewport:viewport(),shadowCamera:sun.shadow.camera});
        detailShadows.update(state.player,detailSun.subVectors(sun.position,sun.target.position).normalize());
        frameAudit?.mark('forestViewAndUnderstory');
        localOcclusion.update(state,dt,camera,sky.night);
        localOcclusion.updateCamera(camera,host.clientHeight);
        characterContacts.update([...characters.footContacts(),...neighbour.footContacts(),...villagers.footContacts()]);
        localOcclusion.setCharacterContacts(characterContacts.contacts());
        life.warmFootsteps(characterContacts.contacts());
        if(airScannedRevision!==streaming.residencyRevision||crownLodChanged){
          outdoorShadows.bindTree(forest.group);localOcclusion.bind(forest.group);atmosphere.bind(forest.group);
          airScannedRevision=streaming.residencyRevision;
        }
      }
      // Small dynamic roots may acquire new materials during ordinary gameplay.
      for(const root of dynamicSurfaceRoots){
        outdoorShadows.bind(root);localOcclusion.bind(root);atmosphere.bind(root);
      }
      frameAudit?.mark('occlusionAndBinding');
      frameAudit?.endUpdate(draw);
      if(draw)drawOutdoorFrame(cameraPlan.current);
      const pose=cameraPlan.current;
      const stationary=pose.yaw===previousNavigationPose.yaw&&pose.elevation===previousNavigationPose.elevation&&
        pose.distance===previousNavigationPose.distance&&pose.zoom===previousNavigationPose.zoom;
      forestPasses.afterFrame({
        active:draw&&prepareWork&&dt>0&&cameraOwner==='navigation'&&!forecast.length&&!document.hidden&&
          stationary&&!cameraHandoff.pending()&&!cameraClearance.pending(),
        compact:mobile,elapsedMs:performance.now()-forestFrameStart,frameMs:presentationDt*1000,
      });
    },
    stats() {
      const doorHitPoint=tent.group.localToWorld(new THREE.Vector3(0,2.25,TENT_SHAPE.doorZ+.03));
      const doorNdc=doorHitPoint.clone().project(camera);
      const doorScreenPoint={x:(doorNdc.x+1)*canvas.clientWidth/2,y:(1-doorNdc.y)*canvas.clientHeight/2,
        visible:!inside()&&Math.abs(doorNdc.x)<1&&Math.abs(doorNdc.y)<1&&doorNdc.z>-1&&doorNdc.z<1};
      const floorNdc=tentRoom?new THREE.Vector3(0,TENT_ROOM.floorY,.3).project(tentRoom.camera):null;
      const {cookingSteam,grillFood,kitchenWhimsy}=campExteriors.stats();
      return {
        trailRest:trailRest.stats(camera,canvas.clientWidth,canvas.clientHeight),
        life:life.stats(),broom:broom.stats(),housing:housing.stats(),woodcraft:woodcraft.stats(),workshop:workshop.stats(),understory:understory.stats(),treeShapes:trees.reduce((counts,t)=>{const name=treeVisual(t).name;counts[name]=(counts[name]??0)+1;return counts;},{} as Record<string,number>),appearance:{...appearance},scenePreset,camp:camp.stats(),terrain:ground.geometry.userData,shaderErrors,
        cabinEaves:eaves.stats(),campNight:campExteriors.night.stats(),kitchenWhimsy,
        cookingSteam,grillFood,rocks:scenery.rocks(),roadStones:scenery.road.stats(),detailShadows:detailShadows.stats(),
        resources: r.stats(),
        entryWarmup:{...entryShaderStats,models:models.loadStats()},
        navigationFeedback:navigationFeedback.stats(),
        occlusion:(activeInterior()?.occlusion??localOcclusion).stats(),
        tentExterior:{...tent.stats(),doorHitPoint:doorHitPoint.toArray(),doorScreenPoint},
        cabinExterior:{...cabinExteriorDetail,surfaceMode:cabinSurfaceMode},
        sceneSpace:{active:tentPlayer?'tent':cabinPlayer?'cabin':'outdoor',outsideFrames,fade:fadeAmount,cabin:cabinRoom?.stats()??null,
          tent:tentRoom?{...tentRoom.stats(),floorTapScreenPoint:floorNdc?{x:(floorNdc.x+1)*canvas.clientWidth/2,y:(1-floorNdc.y)*canvas.clientHeight/2}:null}:null,
          outdoorCamera:{yaw,elevation,zoom,target:target.toArray(),position:camera.position.toArray(),fov:camera.getEffectiveFOV(),aspect:camera.aspect,owner:cameraOwner,overlook:overlook.plan()}},
        shadows:outdoorShadows.stats(),characterContacts:characterContacts.stats(),
        wildlife:wildlife.stats(),
        frameChannelAudit:frameAudit?.stats()??null,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        gpu: { ...renderer.info.memory, programs: renderer.info.programs?.length ?? 0 },
        zoom,
        yaw,
        elevation,
        fellingFocus:{detail:forestry.detailStats(),cueVisible,background:backdrop.stats()},
        cameraControl:{owner:cameraOwner,displayedYaw:view.getYaw(),handoff:cameraHandoff.stats(),clearance:cameraClearance.stats(),treeReveal:cameraTreeReveal.stats()},
        canvas: { width: canvas.width, height: canvas.height },
        treeCount: trees.length,
        graphicsBackend,
        managedTrees: trees.filter((t) => t.role === "managed").length,
        hauling:hauling.stats(),
        streaming:streaming.stats(),
        frameWork:frameWork.stats(),
        forestView:{...forestViewStats,footprint:cameraOwner==='navigation'?footprint.stats():null,
          passes:forestPasses.stats(),crownLod:forestCrownLod.stats(),ready:forestViewReady,frameRepairs:frameViewRepairs},
        regeneration:{totalTreeSites:trees.length,small:smallTrees.length,applications:applicationTrees.length,
          standing:applicationTrees.filter(tree=>lastState?.forestry.slots[tree.id]?.status==='standing').length,strips:regenerationStrips},
        gatheringHits: gathering.hits.size,
        characters:characters.stats(),
        neighbour:neighbour.stats(),
        villagers:villagers.stats(),
        gatheringPresentation: gathering.stats(),
        environment:environment.stats(),
        atmosphere:atmosphere.stats(),optics:optics.stats(),campRegion:RAINIER_CAMP.id,
        weatherPresentation:weather.stats(),
        horizon:{...horizon.stats(),impostorLoadError},
        river:river.stats(),
        environmentAudio:environmentAudio.stats(),
        destroyed,
        contextLost: renderer.getContext().isContextLost(),
      };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      frameAudit?.dispose();
      environmentAudio.dispose();
      if(previewTimer!==null)window.clearTimeout(previewTimer);
      previewTimer=null;pendingPreview=null;
      frameWork.dispose();
      schedulePresentation=()=>{};
      observer.disconnect();
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerup", pointerUp);
      canvas.removeEventListener("pointercancel", pointerUp);
      canvas.removeEventListener("pointerleave", clearNavigationPreview);
      canvas.removeEventListener('lostpointercapture',lostPointerCapture);
      window.removeEventListener('blur',clearPointers);
      document.removeEventListener('visibilitychange',hiddenPointers);
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("contextmenu", contextMenu);
      pointers.clear();
      cabinRoom?.dispose();
      tentRoom?.dispose();
      atmosphere.dispose();
      optics.dispose();
      localOcclusion.dispose();
      characterContacts.dispose();outdoorShadows.dispose();
      weather.dispose();
      cameraTreeReveal.dispose();
      woodcraft.dispose();
      workshop.dispose();
      eaves.dispose();
      housing.dispose();
      broom.dispose();
      trailRest.dispose();life.dispose();
      hideFellingCue();backdrop.release();forestry.dispose();
      river.setReflectionHooks();forestPasses.dispose();forestCrownLod.dispose();streaming.dispose();bridge.dispose();
      characters.dispose();
      neighbour.dispose();
      villagers.dispose();
      merchantWagon.dispose();
      wildlife.dispose();
      gathering.dispose();
      campExteriors.dispose();
      hauling.dispose();
      cabinRepair.dispose();
      river.dispose();
      camp.dispose();
      environment.dispose();
      horizon.dispose();
      scene.environment=null;
      scene.clear();
      props.clear();
      forest.selections.clear();
      models.clear();
      r.dispose();
      sun.shadow.map?.depthTexture?.dispose();
      sun.shadow.map?.dispose();
      sun.shadow.mapPass?.dispose();
      releaseRenderer();
    },
  };
  return view;
}
export type SceneView = Awaited<ReturnType<typeof createScene>>;
