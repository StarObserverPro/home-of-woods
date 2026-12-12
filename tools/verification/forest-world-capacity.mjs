// Offline CPU inventory. No render loop, GPU allocation, file I/O or player save.
import assert from 'node:assert/strict';
import {CREEK_BRIDGE, WORLD_STREAMING} from '../../src/content/regions.ts';
import {FRAME_WORK_BUDGET} from '../../src/content/frame-budget.ts';
import {START, WORLD, WAYPOINTS, MOVEMENT} from '../../src/content/world.ts';
import {WOODCRAFT} from '../../src/content/woodcraft.ts';
import {CAMP_PROPS} from '../../src/content/scene-props.ts';
import {createStarterState} from '../../src/domain/state.ts';
import {campExpeditionContext} from '../../src/domain/camp-expedition.ts';
import {forestryColliders, canFellTree} from '../../src/domain/forestry.ts';
import {furnitureColliders, workstationColliders} from '../../src/domain/furniture-placement.ts';
import {seatingColliders} from '../../src/domain/housing.ts';
import {canStand, planNavigation} from '../../src/domain/navigation.ts';
import {buildClosedTerrain} from '../../src/world/closed-terrain.ts';
import {buildApron, ROUTES, sampleRoute, exteriorHeight} from '../../src/world/horizon.js';
import {createTerrainSampler} from '../../src/world/terrain-sampler.js';
import {heightAt, SLOPE_SAMPLE_RADIUS} from '../../src/world/surface.ts';
import {makeTrees, makeColliders} from '../../src/world/layout.ts';
import {travelAccess} from '../../src/world/regions.ts';
import {Resources} from '../../src/scene/resources.ts';
import {Models} from '../../src/scene/models.ts';
import {createOuterStands} from '../../src/scene/outer-stands.ts';
import {createUnderstory} from '../../src/scene/understory.js';
import {createFrameWorkQueue} from '../../src/scene/frame-work-queue.ts';
import {createStreamedForest} from '../../src/scene/streamed-forest.ts';
import {createForestPasses} from '../../src/scene/forest-passes.ts';

const trees = makeTrees(), state = createStarterState(trees);
const ground = buildClosedTerrain(), apron = buildApron(ground);
const sample = createTerrainSampler([ground, apron]);
apron.computeBoundingBox();
const halfWidth = apron.boundingBox.max.x;
const width = halfWidth - apron.boundingBox.min.x;
const height = apron.boundingBox.max.z - apron.boundingBox.min.z;
const closed = travelAccess(state);
// Compare the two access states in memory. No upgrade or inventory is committed.
state.workshop.upgrades[CREEK_BRIDGE.id] = {level:1, completedPaths:[], investments:[], updatedAt:state.time};
const linked = travelAccess(state);
// Same blockers as runtime.activeColliders for a fresh camp.
const dryer = CAMP_PROPS.dryer;
const blockers = [
  ...(state.workshop.upgrades[dryer.id]?.level>0 ? [{id:dryer.id,x:dryer.x,z:dryer.z,radius:.95}] : []),
  {id: WOODCRAFT.id, x: WOODCRAFT.x, z: WOODCRAFT.z, halfX: WOODCRAFT.halfX+.2, halfZ: WOODCRAFT.halfZ+.2},
  ...forestryColliders(makeColliders(trees), new Map(trees.map(t => [t.id,t])), state.forestry, state.time),
  ...workstationColliders(), ...furnitureColliders(state), ...seatingColliders(),
];

function errorSummary(errors) {
  errors.sort((a,b) => a-b);
  return {samples: errors.length, p95: errors[Math.ceil(errors.length*.95)-1] ?? null,
    max: errors.at(-1) ?? null, overPointOne: errors.filter(e => e > .1).length};
}

// The gameplay sampler clamps off-map points. Compare the extended analytic
// recipe separately to avoid attributing those clamp errors to the renderer.
function compareLand(inner, outer, spacing) {
  const contact = [], analytic = [], legal = [];
  const start = -outer + spacing/2;
  for (let z=start; z<outer; z+=spacing) for (let x=start; x<outer; x+=spacing) {
    if (Math.max(Math.abs(x), Math.abs(z)) < inner) continue;
    const y = sample(x,z);
    assert.ok(Number.isFinite(y), `no terrain at ${x},${z}`);
    const delta = Math.abs(heightAt(x,z)-y);
    contact.push(delta);
    analytic.push(Math.abs(exteriorHeight(x,z)-y));
    if (canStand({x,z},blockers,MOVEMENT.radius,linked)) legal.push(delta);
  }
  return {inner,outer,spacing, heightAtError: errorSummary(contact),
    exteriorHeightError: errorSummary(analytic), standableGroundError: errorSummary(legal)};
}

// Test the existing visual trails as candidate alignments. Point grades alone
// cannot establish connectivity, clearance along an edge or a valid portal.
function checkTrail(route) {
  const points = sampleRoute(route,.5), r = SLOPE_SAMPLE_RADIUS;
  const slopes = points.map(({x,z}) => Math.hypot(sample(x+r,z)-sample(x-r,z),
    sample(x,z+r)-sample(x,z-r))/(2*r));
  const core = slopes.filter((_,i) => Math.max(Math.abs(points[i].x), Math.abs(points[i].z)) <= 90);
  const grade = list => ({samples: list.length, max: Math.max(...list), overLimit: list.filter(s => s>MOVEMENT.maxSlope).length});
  const [x,z] = route.gate;
  const {status,reason} = planNavigation(START,{x,z},blockers,linked);
  return {id: route.id, gate: {x,z,status,reason}, inCentralSquare: grade(core), entireTrail: grade(slopes)};
}

// Hypothetical flat, indexed grid. Use today's attributes; no allocation, edge
// stitching, local refinement, walls, collision cells, or vegetation here.
const bytesPerVertex = Object.values(ground.attributes).reduce((sum,a) => sum + a.itemSize*a.array.BYTES_PER_ELEMENT,0);
function grid(width,height,step) {
  const nx = Math.ceil(width/step), nz = Math.ceil(height/step);
  const vertices = (nx+1)*(nz+1), triangles = 2*nx*nz;
  const indexBytes = vertices>65535 ? 4 : 2;
  return {width,height,step,vertices,triangles,bytes: vertices*bytesPerVertex + triangles*3*indexBytes};
}

function measureForest() {
  const r = new Resources(), models = new Models(r), queue = createFrameWorkQueue(() => 0);
  const forest = models.createForest(trees,true);
  const plants = createUnderstory(r,trees,forest.selections);
  const stream = createStreamedForest(forest,trees,queue,plants.chunkKeys);
  const passes = createForestPasses(forest,models,r,queue);
  try {
    const {totalChunks,detailTrees} = stream.stats();
    const checkpoints = [];
    function settle(point) {
      Object.assign(state.player,{x:point.x,z:point.z});
      stream.update(state);
      for (let i=0; queue.stats().pending; i++) {
        assert.ok(i<1000, 'streaming failed to settle');
        queue.run({budgetMs:FRAME_WORK_BUDGET.desktopMs,maxSteps:FRAME_WORK_BUDGET.maxSteps});
      }
    }
    // Isolate residency, not time. Sample each actual path at <=1u intervals
    // and drain the queue there. No camera pass or simulated production frames.
    for (const id of ['home','lookout','bridge','east-bank','home']) {
      const destination = WAYPOINTS.find(w => w.id===id);
      const plan = planNavigation(state.player,destination,blockers,linked);
      assert.equal(plan.status,'reachable',`${id}: ${plan.reason}`);
      if (!plan.route.length) settle(destination);
      for (const node of plan.route) {
        const {x,z} = state.player;
        const n = Math.max(1,Math.ceil(Math.hypot(node.x-x,node.z-z)));
        for (let i=1; i<=n; i++) settle({x:x+(node.x-x)*i/n,z:z+(node.z-z)*i/n});
      }
      const {loadedChunks,detailTrees,loads,unloads} = stream.stats();
      checkpoints.push({id,legLength:plan.distance,loadedChunks,detailTrees,loads,unloads,geometryBytes:r.geometryBufferBytes()});
    }
    return {trees:trees.length,slots:Object.keys(state.forestry.slots).length,
      fellableByType:trees.filter(canFellTree).length, totalChunks, initialDetailTrees:detailTrees,
      streaming:WORLD_STREAMING,checkpoints};
  } finally {
    passes.dispose(); stream.dispose(); queue.dispose(); models.clear(); r.dispose();
  }
}

const outerOwner = new Resources();
try {
  const outer = createOuterStands(outerOwner,sample,trees);
  const {tiles,geometryBytes,seed} = outer.userData.stands;
  const expeditions = Object.values(campExpeditionContext(state.inventory).maps).map(map => ({
    id:map.id,bounds:map.bounds,trees:map.trees.length,sites:map.resourceSites.length,
    gridBytes:map.grid.positions.byteLength + map.grid.indices.byteLength,
  }));
  const east = WAYPOINTS.find(p => p.id==='east-bank');
  const report = {
    scope:'CPU layout and geometry capacities, not GPU memory, frame rate or whole-process RAM',
    seed:state.seed, main:{topTriangles:ground.userData.topTriangles,refinedCells:ground.userData.refinedCells},
    apron:{width,height,triangles:apron.index.count/3,...apron.userData}, outer:{seed,tiles,geometryBytes},
    land:[compareLand(0,90,2),compareLand(90,WORLD.maxX,2),
      compareLand(WORLD.maxX,320,8),compareLand(320,halfWidth,32)],
    maxSlope:MOVEMENT.maxSlope, trails:ROUTES.filter(route => route.gate).map(checkTrail),
    eastBeforeBridge:planNavigation(START,east,blockers,closed).status, forest:measureForest(), expeditions,
    estimates:{bytesPerVertex, continuousGrid:[WORLD.step,ground.userData.relief.rockGridStep].map(step => grid(width,height,step)),
      singleChunk:grid(WORLD_STREAMING.chunkSize,WORLD_STREAMING.chunkSize,WORLD.step)},
  };
  console.log(JSON.stringify(report,null,2));
} finally {
  outerOwner.dispose(); ground.dispose(); apron.dispose();
}
