import type {Point} from '../content/world.ts';
import type {Tree,Collider} from '../world/layout.ts';
import {fellingOptions,type FellingOption} from '../world/tree-felling-space.ts';
import {travelAccess,regionOpen,regionAt} from '../world/regions.ts';
import {pilesReachable} from './felling-products.ts';
import {canFellTree,type ForestryHost,type FellingPreview} from './forestry.ts';
import {findPath} from './navigation.ts';

const samePoint=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z)<1e-4;
const sameLane=(a:FellingOption,b:FellingOption)=>samePoint(a.stand,b.stand)&&samePoint(a.retreat,b.retreat);

/** Only offer a fall if the player can reach the wood after the tree comes down.
 * A saved stump can block the ground but no longer has a standing crown. */
function candidates(host:ForestryHost,tree:Tree,blockers:Collider[],trees:readonly Tree[]){
  const access=travelAccess(host);
  if(!canFellTree(tree)||host.forestry.slots[tree.id]?.status!=='standing'||
    !regionOpen(tree.regionId??regionAt(tree.x,tree.z)??'home-woodland',access))return [];
  const neighbours=trees.filter(t=>host.forestry.slots[t.id]?.status!=='stump');
  return fellingOptions(tree,blockers,access,neighbours);
}
export function availableFalls(host:ForestryHost,tree:Tree,blockers:Collider[],trees:readonly Tree[]){
  const access=travelAccess(host);
  return candidates(host,tree,blockers,trees)
    .filter(p=>pilesReachable(tree,p.stand,p.direction,blockers,access));
}

/** Selection owns a temporary preview. The active tree owns the committed
 * direction, including after loading. No per-frame pathfinding while walking. */
export function createFellingPlanner(host:ForestryHost,trees:readonly Tree[],colliders:()=>Collider[]){
  const byId=new Map(trees.map(tree=>[tree.id,tree]));
  let cacheKey='',choices:FellingOption[]=[],index=0;
  function read():FellingPreview|null {
    const tree=host.selected?byId.get(host.selected):undefined;
    if(!canFellTree(tree)||host.forestry.active||host.forestry.slots[tree.id]?.status!=='standing'){
      cacheKey='';choices=[];return null;
    }
    const key=[host.forestry.slots[tree.id].individualId,host.inventory.revision,travelAccess(host).openLinks.join(',')].join(':');
    if(cacheKey!==key){
      const previous=choices[index];
      const options=availableFalls(host,tree,colliders(),trees);
      // Keep the strongest option in each visibly distinct direction. Retain
      // a restored stand when the previous camera yaw is no longer available.
      const first=options.find(p=>previous&&sameLane(p,previous))??
        options.find(p=>samePoint(host.player,p.stand));
      choices=[];
      if(first)choices.push(first);
      for(const p of options){
        if(choices.every(q=>p.direction.x*q.direction.x+p.direction.z*q.direction.z<.93))choices.push(p);
        if(choices.length===5)break;
      }
      if(choices.length===1&&options.length>1){
        const other=options.find(p=>!sameLane(p,choices[0]));
        if(other)choices.push(other);
      }
      index=0;cacheKey=key;
    }
    const p=choices[index];
    return p?{...p,index,count:choices.length,atStand:!host.route.length&&samePoint(host.player,p.stand)}:null;
  }
  function cycle(){
    const p=read();
    if(!p||p.count<2)return p;
    index=(index+1)%p.count;
    return read();
  }
  function approach(){
    const p=read();
    if(!p)return '没有能同时让树倒下、让人退开的地方。';
    if(p.atStand)return '已经站稳，可以开始采伐。';
    host.route=findPath(host.player,p.stand,colliders(),travelAccess(host));
    return host.route.length?'正在走到作业位置。':'到不了这个位置，请换个倒向或先清出通路。';
  }
  /** Do not trust a stale marker if a prop was placed, or a tree grew in the way. */
  function confirm(tree:Tree,blockers:Collider[]){
    const p=read();
    if(!p?.atStand||tree.id!==host.selected)return null;
    const fresh=candidates(host,tree,blockers,trees).find(q=>sameLane(q,p));
    if(!fresh||!pilesReachable(tree,fresh.stand,fresh.direction,blockers,travelAccess(host))){
      cacheKey='';
      return null;
    }
    return fresh;
  }
  return {read,cycle,approach,confirm};
}
