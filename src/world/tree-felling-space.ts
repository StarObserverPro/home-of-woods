import { FORESTRY } from '../content/forestry.ts';
import type { Point } from '../content/world.ts';
import { fellingFootwork, onStem } from './felling-footwork.ts';
import { fellingReach, forestSweep } from './felling-sweep.ts';
import { heightAt, pathDistance } from './surface.ts';
import { canTraverseSegment, onBridge } from './traversal.ts';
import { canStand, canWalkSegment } from '../domain/navigation.ts';
import type { Collider, Tree } from './layout.ts';
import type { TravelAccess } from './regions.ts';
import { campTreeDimensions, treeFootRadius, treeTrunkRadius } from './tree-dimensions.ts';

export function fellingStandDistance(tree: Tree) {
  return FORESTRY.preferredStandOffset + (tree.regeneration ? treeTrunkRadius(tree) : treeFootRadius(tree));
}

export function fellingStandCandidates(tree: Tree, preferredAngle: number) {
  const radius = fellingStandDistance(tree);
  const angles = tree.regeneration
    ? Array.from({length:16},(_,i)=>i * Math.PI / 8).sort((a,b) => Math.cos(b-preferredAngle)-Math.cos(a-preferredAngle))
    : [0,.55,-.55,1.1,-1.1,Math.PI/2,-Math.PI/2,Math.PI].map(offset=>preferredAngle+offset);
  return angles.map(a => ({x:tree.x+Math.cos(a)*radius,z:tree.z+Math.sin(a)*radius}));
}

export function fellingSpaceIsClear(tree: Tree, stand: Point, blockers: Collider[], access: TravelAccess) {
  const dx = tree.x - stand.x, dz = tree.z - stand.z;
  const length = Math.hypot(dx, dz);
  if (length < .001) return false;
  const x = dx / length, z = dz / length;
  const others = blockers.filter(c => c.id !== tree.id);
  const form = tree.regeneration && tree.woodland ? campTreeDimensions(tree.woodland) : null;
  const reach = (form?.height ?? 5.5) * tree.scale;
  const steps = Math.max(1, Math.ceil((reach - .6) / .4));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, distance = form ? .6 + (reach - .6) * t : .6 + i * .4;
    if (distance > reach + .0001) break;
    const width = form ? (.18 + Math.max(0, (t - .4) / .6) * form.crown * .49) * tree.scale : .65 * tree.scale;
    for (const side of [-width, 0, width]) {
      if (!canStand({ x: tree.x + x * distance - z * side, z: tree.z + z * distance + x * side }, others, undefined, access)) return false;
    }
  }
  return true;
}

export type FellingOption = {direction:Point; stand:Point; retreat:Point; reach:number};
const BEARINGS = 64;

/** Selection and in-progress rechecks share the exact same geometry. Only
 * selection can search for a different bearing or a different working side. */
export function assessFellingSite(tree:Tree, blockers:Collider[], access:TravelAccess, trees:readonly Tree[]) {
  const reach=fellingReach(tree), radius=fellingStandDistance(tree);
  const local=blockers.filter(c=>Math.abs(c.x-tree.x)<reach+4+('radius' in c ? c.radius : c.halfX)
    && Math.abs(c.z-tree.z)<reach+4+('radius' in c ? c.radius : c.halfZ));
  const sweep=forestSweep(tree,trees,local);
  const base=heightAt(tree.x,tree.z);
  const ground=local.filter(c=>c.id!==tree.id);
  const narrow=.18*tree.scale;
  const wide=narrow+(tree.woodland ? campTreeDimensions(tree.woodland).crown*.49*tree.scale : 0);
  return (direction:Point, stand=onStem(tree,direction,-radius), lockedSide?:number)=>{
    if (tree.role!=='managed' || tree.retained) return null;
    const clearance=sweep.clearance(direction);
    if (!clearance) return null;
    const {x,z}=onStem(tree,direction,reach);
    const grade=Math.abs(heightAt(x,z)-base)/reach;
    if (onBridge(x,z) || grade>.58) return null;
    if (!canStand(stand,local,undefined,access) || !fellingSpaceIsClear(tree,stand,local,access)) return null;
    const walk=fellingFootwork(tree,direction,stand,local,access,lockedSide);
    if (!walk || !Object.values(walk.routes).every(path=>path.every((p,i)=>!i||sweep.headroom(path[i-1],p)))) return null;
    // Walk the centres and edges of the landing strip over the terrain's
    // triangle boundaries. A thin obstacle or steep bank can fall between
    // the coarse recruitment samples even when the endpoints are clear.
    if (!canWalkSegment(onStem(tree,direction,.6),{x,z},ground,access)) return null;
    for (const side of [-1,1]) {
      const a=onStem(tree,direction,.6,narrow*side);
      const b=onStem(tree,direction,.6+(reach-.6)*.4,narrow*side);
      const c=onStem(tree,direction,reach,wide*side);
      if (!canTraverseSegment(a,b,access) || !canTraverseSegment(b,c,access)) return null;
    }
    // Prefer a large gap and a shallow grade. Nearby paths give a bonus
    // only after the entire lane and working route have been admitted.
    const road=Math.max(0,1-pathDistance(x,z)/8);
    return {option:{direction,stand,retreat:walk.retreat,reach},score:clearance+road-grade*3};
  };
}

/** Recruitment keeps its original 16 bearings and clearance rules. Solve
 * against the final forest here so changing an animation cannot reassign
 * permits to different trees in an existing save. */
export function fellingOptions(tree:Tree, blockers:Collider[], access:TravelAccess, trees:readonly Tree[]):FellingOption[] {
  const assess=assessFellingSite(tree,blockers,access,trees);
  const options:{option:FellingOption; score:number}[]=[];
  for (let i=0;i<BEARINGS;i++) {
    const angle=2*Math.PI*i/BEARINGS;
    const candidate=assess({x:Math.cos(angle),z:Math.sin(angle)});
    if (candidate) options.push(candidate);
  }
  return options.sort((a,b)=>b.score-a.score).map(p=>p.option);
}
