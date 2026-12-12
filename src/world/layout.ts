import { CABIN, GIANT, HOME, TENT, WORLD_SEED } from "../content/world.ts";
import { layoutBaseHeightAt, pathDistance, riverX, layoutBaseSlopeAt } from "./surface.ts";
import {CAMP_VISITOR} from '../content/characters.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {LOG_SHELTER_POSTS} from '../content/weather.ts';
import {TENT_SCALE,TENT_SHAPE} from '../content/tent.ts';
import {CREEK_BRIDGE,REGIONS} from '../content/regions.ts';
import type {RegionId} from '../content/regions.ts';
import {regionAt} from './regions.ts';
import fixedSlots from '../content/fixed-tree-slots.json' with {type:'json'};
import {TREE_SLOT_CORRECTIONS} from '../content/tree-slot-corrections.ts';
import type {CampTreeForm} from '../content/camp-woodland.ts';
import {growCampCanopies,matureCampForm} from './camp-woodland.ts';
import {FELLING_SITE_ADJUSTMENTS} from '../content/felling-sites.ts';
import {registerCampRegeneration} from './camp-regeneration.ts';
import {treeFootRadius} from './tree-dimensions.ts';
const fixedSlotIds=new Set(fixedSlots);
export type Tree = {
  regionId?:RegionId;
  id: string;
  individualId: string;
  generation: number;
  x: number;
  z: number;
  kind: "pine" | "broadleaf";
  scale: number;
  variant: number;
  role: "managed" | "scenery" | "landmark";
  woodland?: CampTreeForm;
  regeneration?: string;
  retained?: boolean;
};
export type Collider =
  | { id: string; x: number; z: number; radius: number }
  | { id: string; x: number; z: number; halfX: number; halfZ: number };
export function makeRocks() {
  const rng = random(20261029),
    rocks: {
      id: string;
      x: number;
      z: number;
      scale: number;
      rotation: number;
    }[] = [];
  for (let i = 0; i < 65; i++) {
    const x = -110 + rng() * 226,
      z = -100 + rng() * 218;
    if (pathDistance(x, z) < 3.7 || Math.hypot(x - HOME.x, z - HOME.z) < 17)
      continue;
    const scale = 0.7 + rng() * 2,
      rotation = rng() * 6.283;
    rocks.push({ id: `rock-${i}`, x, z, scale, rotation });
  }
  // Keep the cloth footprint clear without shifting the seeded scatter elsewhere.
  // Filter after generation so every existing rock retains its sampled transform.
  return rocks.filter(p=>Math.abs(p.x-TENT.x)>TENT_SHAPE.halfWidth*TENT_SCALE+p.scale ||
    Math.abs(p.z-TENT.z)>TENT_SHAPE.halfDepth*TENT_SCALE+p.scale);
}
export function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function makeTrees(seed = WORLD_SEED): Tree[] {
  const rng = random(seed),
    trees: Tree[] = [];
  for (let row = 0; row < 26; row++)
    for (let col = 0; col < 28; col++) {
      const x = -125 + col * 9 + rng() * 6,
        z = -118 + row * 9 + rng() * 6;
      const scale = 0.85 + rng() * 0.75,
        kind = rng() < (x > -20 ? 0.91 : z < -25 ? 0.22 : 0.85) ? "pine" : "broadleaf";
      const variant = rng();
      const id = `tree-slot-${row}-${col}`;
      // Preserve the existing authored roster across terrain rendering changes and saves.
      if(seed===WORLD_SEED&&!fixedSlotIds.has(id))continue;
      if (
        seed!==WORLD_SEED&&(
        Math.abs(x - riverX(z)) < 8 ||
        pathDistance(x, z) < 6 ||
        Math.hypot((x - HOME.x)*.85, (z - HOME.z)*.7) < 23 ||
        Math.hypot(x - GIANT.x, z - GIANT.z) < 14 ||
        layoutBaseHeightAt(x, z) < 2 ||
        layoutBaseSlopeAt(x, z) > 1.3)
      )
        continue;
      // Keep the camp's east-facing view corridor open.
      if (seed!==WORLD_SEED&&x > -24 && x < 8 && z > -28 && z < 36) continue;
      const regionId=regionAt(x,z);
      const bridgeClear=Math.abs(z-CREEK_BRIDGE.west.z)<7&&x>CREEK_BRIDGE.west.x-5&&x<CREEK_BRIDGE.east.x+6;
      const region=REGIONS.find(r=>r.id===regionId);
      const managed=!!region&&Math.abs(x-riverX(z))>8&&(region.managedSlope===null||layoutBaseSlopeAt(x,z)<region.managedSlope)&&!bridgeClear;
      const role=managed?'managed':'scenery';
      trees.push({
        id,
        individualId: `${id}:g0`,
        generation: 0,
        x,
        z,
        scale,
        kind,
        variant,
        role,
        ...(regionId?{regionId}:{}),
      });
    }
  for(const [i,p] of [{x:-20,z:27,scale:1.6},{x:-63,z:22,scale:1.65}].entries()){
    const id=`tree-slot-r3-hero-${i}`;
    trees.push({...p,id,individualId:`${id}:g0`,generation:0,kind:'pine',variant:.2+i*.3,role:'managed'});
  }
  trees.push({
    id: "landmark-elder",
    individualId: "landmark-elder",
    generation: 0,
    ...GIANT,
    kind: "broadleaf",
    scale: 3.8,
    variant: 0.3,
    role: "landmark",
  });
  if(seed===WORLD_SEED)for(const tree of trees){const corrected=TREE_SLOT_CORRECTIONS[tree.id];if(corrected)Object.assign(tree,corrected);}
  for (const tree of trees) {
    if (tree.role === 'managed') tree.retained = true;
    const form = matureCampForm(tree);
    if (form) tree.woodland = form;
  }
  trees.push(...growCampCanopies(trees,makeColliders(trees),random(seed ^ 0x4a7b193d)));
  const forest = registerCampRegeneration(trees,makeColliders(trees),seed,random);
  if (seed === WORLD_SEED) for (const tree of forest) {
    const point = FELLING_SITE_ADJUSTMENTS[tree.id];
    if (point) Object.assign(tree, point);
  }
  return forest;
}
export function makeColliders(trees: Tree[]): Collider[] {
  return [
    ...Object.values(CAMP_PROPS).map(p=>({id:p.id,x:p.x,z:p.z,radius:p.radius})),
    ...LOG_SHELTER_POSTS.map((post,index)=>({
      id:`camp-log-store-post-${index}`,
      x:CAMP_PROPS.logs.x+post.x,z:CAMP_PROPS.logs.z+post.z,radius:.11,
    })),
    { id: "cabin", x:CABIN.x, z:CABIN.z+1.4, halfX: 7.5, halfZ: 7.0 },
    { id: "tent", ...TENT, halfX: 4.4, halfZ: 4.4 },
    {id:CAMP_VISITOR.id,x:CAMP_VISITOR.x,z:CAMP_VISITOR.z,radius:CAMP_VISITOR.radius},
    ...trees
      .filter((t) => t.role !== "scenery" || t.woodland !== undefined)
      .map((t) => ({
        id: t.id,
        x: t.x,
        z: t.z,
        radius: treeFootRadius(t),
      })),
    ...makeRocks().map((p) => ({
      id: p.id,
      x: p.x,
      z: p.z,
      radius: p.scale * 0.85,
    })),
  ];
}
