import { WORLD, type Point } from '../content/world.ts';
import { endOffset } from './felling-footwork.ts';
import type { Collider, Tree } from './layout.ts';
import { onBridge } from './traversal.ts';
import { heightAt } from './surface.ts';
import { treeVisual } from './tree-appearance.ts';
import { campTreeDimensions, treeTrunkRadius } from './tree-dimensions.ts';

type Band = {lo:number; hi:number; radius:number};
type Section = {axis:number; radius:number};
const MARGIN = .05;
const MAX_CLEARANCE = 4;

// Upper envelopes of the original meshes, indexed like treeVisual(). Older
// scenic slots have no woodland profile, but can still snag a falling crown.
const LEGACY_HEIGHT = [5.5,5.1,5.7,4.8,5.8,7.3,7.3,7.2];
const LEGACY_RADIUS = [3.03,2.82,2.44,3.44,3.05,1.14,3.5,1.54];
const TALL_HEIGHT = [10,10,11.6];
const TALL_RADIUS = [3.4,3.7,3.1];

export function fellingReach(tree: Tree) {
  // The tallest foliage extends slightly beyond the profile's stem height.
  return tree.scale * (tree.woodland ? campTreeDimensions(tree.woodland).height : 6.6) * 1.015;
}

/** Trunk and crown at elevations relative to the cut. A smaller tree can
 * swing under a high old-growth canopy while still hitting its trunk. */
export function treeBands(t: Tree, pivot: number): Band[] {
  const ground=heightAt(t.x,t.z)-pivot;
  let height:number, radius:number, bottom:number, taper:boolean;
  if (t.woodland) {
    const profile=campTreeDimensions(t.woodland);
    height=profile.height*t.scale*1.015;
    radius=profile.crown*t.scale*(t.kind==='pine' ? 1.08 : 1.15);
    bottom=t.kind==='broadleaf' ? (t.role==='landmark' ? .47 : .63)
      : Math.max(.15,profile.crownBase-(t.woodland.species==='douglas-fir' ? .055 : .085));
    taper=t.kind==='pine';
  } else {
    const {tall,species}=treeVisual(t);
    height=(tall ? TALL_HEIGHT : LEGACY_HEIGHT)[species]*t.scale*1.015;
    radius=(tall ? TALL_RADIUS : LEGACY_RADIUS)[species]*t.scale;
    bottom=species===0 ? .35 : species>=3 ? .39 : .025;
    taper=species===1 || species===2;
  }
  const bands=[
    {lo:ground,hi:ground+height,radius:treeTrunkRadius(t)*1.18},
    {lo:ground+height*bottom,hi:ground+height*(taper ? .69 : 1),radius},
  ];
  if (taper) bands.push({lo:ground+height*.69,hi:ground+height,radius:radius*.69});
  return bands;
}

function movingSections(tree:Tree, hinge:number) {
  const reach=fellingReach(tree);
  const width=(tree.woodland ? campTreeDimensions(tree.woodland).crown : 2.8)*tree.scale*1.08;
  const start=tree.kind==='broadleaf' ? .65 : tree.woodland?.species==='douglas-fir' ? .34 : .22;
  const sections:Section[]=[];
  for (let i=1;i<=5;i++) {
    sections.push({axis:(start*reach-hinge)*i/5,radius:treeTrunkRadius(tree)*1.18});
  }
  for (let i=0;i<=10;i++) {
    const fraction=start+(1-start)*i/10;
    const taper=tree.kind==='broadleaf' ? 1-Math.max(0,fraction-.87)*1.65 : 1-Math.max(0,fraction-.38)*1.1;
    sections.push({axis:fraction*reach-hinge,radius:width*taper});
  }
  return sections;
}

/** Precompute the arc once for all proposed bearings. Each sphere follows
 * the stem through the horizontal and downhill part of a fall. The butt
 * moves away from the stump as the crown lands, as in actions/tree.js. */
export function forestSweep(tree:Tree, trees:readonly Tree[], local:Collider[]) {
  const reach=fellingReach(tree), hinge=.88*tree.scale, pivot=heightAt(tree.x,tree.z)+hinge;
  const sections=movingSections(tree,hinge);
  const width=Math.max(...sections.map(s=>s.radius));
  const shift=endOffset(tree), drop=hinge-treeTrunkRadius(tree);
  const arcs=sections.flatMap(({axis,radius})=>Array.from({length:29},(_,i)=>{
    const angle=i*Math.PI/36;
    const slide=Math.max(0,Math.min(1,(angle/(Math.PI/2)-.35)/.65));
    return {along:axis*Math.sin(angle)+shift*slide, height:axis*Math.cos(angle)-drop*slide, radius};
  }));
  const neighbours=trees.filter(t=>t.id!==tree.id && (t.x-tree.x)**2+(t.z-tree.z)**2 < (reach+18)**2)
    .map(t=>({id:t.id,x:t.x-tree.x,z:t.z-tree.z,bands:treeBands(t,pivot)}));
  const ids=new Set(neighbours.map(t=>t.id));
  const props=local.filter(c=>c.id!==tree.id && !ids.has(c.id));

  function headroom(p:Point) {
    const y=heightAt(p.x,p.z)-pivot;
    return !neighbours.some(o=>{
      const distanceSquared=(o.x+tree.x-p.x)**2+(o.z+tree.z-p.z)**2;
      return o.bands.some(b=>y+2.52>b.lo && y<b.hi && distanceSquared<(b.radius+.37)**2);
    });
  }

  function clearance(dir:Point) {
    // Props have footprints but no height. Reserve the full fallen outline
    // against rocks, furniture, buildings and stumps, including each flank.
    for (const {axis,radius} of sections) {
      const x=tree.x+dir.x*(axis+shift), z=tree.z+dir.z*(axis+shift);
      for (const side of [-radius,0,radius]) {
        const px=x-dir.z*side, pz=z+dir.x*side;
        if (onBridge(px,pz) || heightAt(px,pz)<=WORLD.waterY+.15) return 0;
      }
      for (const c of props) {
        if ('radius' in c) {
          if ((x-c.x)**2+(z-c.z)**2 < (radius+c.radius+MARGIN)**2) return 0;
        } else {
          const dx=Math.max(0,Math.abs(x-c.x)-c.halfX), dz=Math.max(0,Math.abs(z-c.z)-c.halfZ);
          if (dx*dx+dz*dz < (radius+MARGIN)**2) return 0;
        }
      }
    }
    let best=MAX_CLEARANCE;
    for (const o of neighbours) {
      const along=o.x*dir.x+o.z*dir.z, side=Math.abs(o.x*dir.z-o.z*dir.x);
      // Existing overlap behind the hinge separates as the tree moves.
      // These neighbours still participate in all stance and retreat tests.
      if (along<0) continue;
      const near=Math.sqrt(Math.max(0,along-reach)**2+side*side);
      for (const {lo,hi,radius} of o.bands) {
        if (near>radius+width+best || lo>reach-hinge+width+best) continue;
        for (const s of arcs) {
          const y=Math.max(0,lo-s.height,s.height-hi);
          if (y>=best+s.radius) continue;
          const distanceSquared=(along-s.along)**2+side*side;
          if (distanceSquared>=(best+s.radius+radius)**2) continue;
          const d=Math.max(0,Math.sqrt(distanceSquared)-radius);
          best=Math.min(best,Math.sqrt(d*d+y*y)-s.radius);
          if (best<MARGIN) return 0;
        }
      }
    }
    return best;
  }
  return {clearance,headroom};
}
