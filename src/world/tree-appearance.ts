import type {Tree} from './layout.ts';
import {heightAt,riverX} from './surface.ts';
import {chooseRainierTreeKind} from '../content/rainier-ecology.ts';
import {TREE_SLOT_CORRECTIONS} from '../content/tree-slot-corrections.ts';
import {CREEK_BRIDGE,REGIONS} from '../content/regions.ts';
import {CAMP_LOW_BRANCH_STANDS,TREE_RESOURCE_HOSTS} from '../content/tree-resources.ts';
import {CAMP_TREE_SPECIES} from '../content/camp-woodland.ts';
const hosts=new Set<string>([...TREE_RESOURCE_HOSTS,...Object.keys(CAMP_LOW_BRANCH_STANDS)]);
function tallerRetainedCrown(tree:Tree,bridgeCorridor:boolean){
 if(!tree.retained||tree.role!=='managed'||tree.kind!=='pine'||tree.regeneration||
    bridgeCorridor||hosts.has(tree.id)||TREE_SLOT_CORRECTIONS[tree.id])return false;
 const area=REGIONS.find(r=>r.id===tree.regionId)?.resourceArea;
 if(area&&tree.x>=area.minX&&tree.x<=area.maxX&&tree.z>=area.minZ&&tree.z<=area.maxZ)return false;
 // Leave low neighbours in each patch. No new slots, thicker stems or shifted contact points.
 const bank=Math.abs(tree.x-riverX(tree.z));
 return bank>12&&tree.variant<.66+.12*Math.sin(tree.x*.17+tree.z*.10);
}
export const TREE_SHAPE_NAMES=['松','云杉','冷杉','栎','桦','杨','榆','鹅掌楸'] as const;
export function treeVisual(tree:Tree){
 let hash=2166136261;for(const c of tree.id)hash=Math.imul(hash^c.charCodeAt(0),16777619);hash>>>=0;
 if(tree.woodland){
  const {species,layer}=tree.woodland,variant=(hash>>>16)%2;
  return {species:tree.kind==='pine'?0:3,variant,key:`camp-${species}-${layer}-${variant}`,seed:1200+variant*317,name:CAMP_TREE_SPECIES[species].name};
 }
 const n=(hash%10000)/10000,high=Math.max(0,Math.min(1,heightAt(tree.x,tree.z)/35)),bank=Math.max(0,1-Math.abs(tree.x-riverX(tree.z))/45);
 const weights=tree.kind==='pine'?[1.1,.4+high,.3+high]:[1,.65,.25+bank*1.6,.35+bank,.35];
 let v=n*weights.reduce((a,b)=>a+b,0),index=0;for(;index<weights.length-1;index++){v-=weights[index];if(v<=0)break;}
 let species=tree.kind==='pine'?index:index+3;
 // Scenery consumes the regional mix while resource-bearing trees retain their
 // authored shapes, contact geometry and economic identities.
 const bridgeCorridor=tree.x>CREEK_BRIDGE.west.x-8&&tree.x<CREEK_BRIDGE.east.x+16&&Math.abs(tree.z-CREEK_BRIDGE.west.z)<14;
 if(tree.role==='scenery'&&!TREE_SLOT_CORRECTIONS[tree.id]&&!bridgeCorridor){
  const kind=chooseRainierTreeKind(heightAt(tree.x,tree.z),Math.abs(tree.x-riverX(tree.z)),n);
  species={pine:0,spruce:1,fir:2,oak:3,poplar:5}[kind];
 }
 const variant=(hash>>>16)%3,tall=tallerRetainedCrown(tree,bridgeCorridor);
 return {species,variant,tall,key:`${species}-${variant}${tall?'-tall':''}`,seed:1000+species*31+variant*117,name:TREE_SHAPE_NAMES[species]};
}
