import {standHorizonSteps} from './stand-horizon.ts';
import * as THREE from 'three';
import type {ExpeditionTree,ExpeditionTreeKind} from '../content/forest-expedition.ts';
import {RAINIER_TREE_ARCHETYPES} from '../content/rainier-ecology.ts';
import {expeditionHabitatAt,expeditionPathDistance} from '../world/forest-expedition.ts';
import type {ExpeditionLayout} from '../world/forest-expedition.ts';
import {routeFrameAt} from '../world/ground-cover.ts';
import {EXPEDITION_TREE_PROFILES} from './expedition-vegetation.ts';
import {standRandom} from './outer-stand-field.ts';
import {addStandGrove,addStandTree,StandMeshData} from './outer-stand-geometry.ts';
import type {ExpeditionApronData} from './expedition-apron.ts';
import {standMaterial} from './stand-lod.ts';
import {finishTerrain} from './expedition-terrain.ts';
import type {CrownSite} from './stand-plan.ts';
import {standGrowth} from './stand-succession.ts';
import type {Resources} from './resources.ts';

type Apron=Pick<ExpeditionApronData,'heightAt'|'waterAt'|'trail'>;
type Site=CrownSite&{species:ExpeditionTreeKind};
const shape={
  redwood:'pine',hemlock:'spruce',spruce:'spruce',cedar:'fir',fir:'fir',pine:'pine',
  birch:'poplar',aspen:'poplar',ash:'poplar',maple:'oak',beech:'oak',oak:'oak',elm:'oak',
  serviceberry:'poplar',hazel:'oak',berry:'oak',
} as const satisfies Record<ExpeditionTreeKind,CrownSite['kind']>;
const smooth=THREE.MathUtils.smoothstep;

/** Draw from the plot's own stand composition, proportions and palette.
 * No generated root becomes a layout tree, resource, collider or pick. */
function* planHorizonSteps(current:ExpeditionLayout,apron:Apron){
  const {bounds,definition,spawn}=current;
  const {trail,waterAt,heightAt}=apron;
  const leaders:Site[]=[],groups:Site[]=[];
  const byHabitat=new Map<string,ExpeditionTree[]>();
  for(const tree of current.trees){
    if(tree.landmark||tree.height<5)continue;
    const trees=byHabitat.get(tree.habitatId)??[];
    trees.push(tree);byHabitat.set(tree.habitatId,trees);
  }
  const outside=(x:number,z:number)=>Math.max(bounds.minX-x,x-bounds.maxX,bounds.minZ-z,z-bounds.maxZ);
  const random=(i:number,j:number,k:number)=>standRandom(i,j,k+definition.seed);
  const road=Math.max(...current.routes.map(r=>r.halfWidth));
  function* layer(grove:boolean){
    const pitch=grove?14:10,limit=Math.ceil((grove?272:195)/pitch);
    for(let j=-limit;j<=limit;j++)for(let i=-limit;i<=limit;i++){
      if(i===-limit&&j%2===0)yield;
      const pick=(salt:number)=>random(i,j,salt+(grove?137:0));
      const x=(i+.94*(pick(1)-.5)+.24*Math.sin(j*.48))*pitch;
      const z=(j+.94*(pick(2)-.5)+.25*Math.sin(i*.39))*pitch;
      const edge=outside(x,z);
      if(edge<3||edge>184)continue;
      const depth=edge+8*Math.sin(.043*x-.061*z)+6*Math.sin(.053*z+.032*x);
      // Stagger individual crowns and multi-tip patches across a broad band.
      const weight=grove?smooth(depth,24,64)*(1-smooth(edge,148,184)):1-smooth(depth,32,90);
      const habitat=expeditionHabitatAt(current,x,z),trees=byHabitat.get(habitat.id);
      if(!trees||pick(3)>weight*(grove?.96-.19*habitat.openness:.90-.43*habitat.openness))continue;
      const source=trees[Math.floor(pick(4)*trees.length)],kind=shape[source.kind];
      const groveRadius=(9+.045*edge)*(.86+.28*pick(5));
      const young=.65+.35*smooth(edge,3,39);
      const treeWidth=source.crownRadius*young*(.97+.23*pick(6));
      const radius=grove?1.10*groveRadius:1.45*treeWidth;
      const water=waterAt(z),bank=Math.abs(x-water.x);
      if(edge<radius+.6||bank<definition.stream.bankWidth+1.25*radius||
        expeditionPathDistance(current,x,z)<road+radius+1||
        routeFrameAt(trail.points,x,z,trail.halfWidth).distance<trail.halfWidth+radius+1)continue;
      // Frame the supply clearing on both sides of the entry orbit. Keep the
      // actual default pull-back ray clear, with lower growth at its margins.
      const back=z-spawn.z;
      const gap=back>0&&back<101+radius?Math.abs(x-spawn.x-Math.tan(.18)*back)-radius:Infinity;
      if(gap<9)continue;
      const y=heightAt(x,z),dx=(heightAt(x+1,z)-heightAt(x-1,z))*.5,dz=(heightAt(x,z+1)-heightAt(x,z-1))*.5;
      const slope=Math.hypot(dx,dz);
      if(!Number.isFinite(y+slope)||y<water.y+.5||slope>.92)continue;
      const opening=1-.4*habitat.openness;
      const growth=standGrowth({x,z,y,dx,dz,kind,habitat:1-habitat.openness,individual:pick(7),opening,
        bankWetness:1-smooth(bank,10,52),soilPocket:1-.55*slope,drainage:habitat.moisture},heightAt,random);
      // Scale the valley's static detail distances to this small woodland.
      // The closest trees retain stems. Beyond the overlap only relief remains.
      const extent=grove?90+5.3*depth:Math.min(300,90+2.8*edge);
      const treeHeight=source.height*(.38+.62*growth.stature)*young*(.52+.48*smooth(gap,9,27));
      // Estimate open sky from the sampled slope and habitat. A separate
      // whole-map neighbour sweep would block a preview frame.
      const sky=THREE.MathUtils.clamp(.81+.15*habitat.openness+.10*growth.exposed-
        .15*growth.shelter-.08*growth.wet+.08*(growth.age-.5)+(grove?.04:0),.48,1);
      const point:Site={i,j,x,y,z,kind,species:source.kind,extent,treeHeight,treeWidth,groveRadius,
        habitat:1-habitat.openness,closure:opening,opening,tone:pick(8),angle:pick(9)*Math.PI*2,
        wet:growth.wet,age:growth.age,groveTone:growth.groveTone,sky};
      (grove?groups:leaders).push(point);
    }
  }
  yield* layer(false);yield* layer(true);
  return {leaders,groups};
}

export function planExpeditionHorizon(current:ExpeditionLayout,apron:Apron){
  return finishTerrain(planHorizonSteps(current,apron));
}

// Keep the shading of valley boughs, with the bark and a leaf tint from
// each local species. This lets pale birch stems continue across the edge.
class PlotStand extends StandMeshData{
  bark=new THREE.Color();leaf=new THREE.Color();sourceBark=new THREE.Color();tint=new THREE.Color();
  speciesColors(p:Site){
    const profile=EXPEDITION_TREE_PROFILES[p.species];
    this.bark.set(profile.bark);this.leaf.set(profile.leaf);this.sourceBark.set(RAINIER_TREE_ARCHETYPES[p.kind].trunk);
  }
  override vertex(v:Parameters<StandMeshData['vertex']>[0]){
    v.color=v.color.equals(this.sourceBark)?this.bark:this.tint.copy(v.color).lerp(this.leaf,.27);
    return super.vertex(v);
  }
}

export type ExpeditionForestData={
  tiles:Map<string,THREE.BufferGeometry>;
  lightSource:'prebaked'|'generated';
  reliefGroups:number;
  trees:number;
  groves:number;
  dispose():void;
};

// All steps are CPU-only. Each packed tile belongs to the preview until
// the chosen map takes it. Cancelling mid-pack closes the generator.
function* buildStands(current:ExpeditionLayout,apron:Apron){
  const {leaders,groups}=yield* planHorizonSteps(current,apron);
  const batches=new Map<string,PlotStand>();
  function tile(p:Site){
    const id=Math.floor(p.x/150)+':'+Math.floor(p.z/150);
    let data=batches.get(id);
    if(!data){data=new PlotStand();batches.set(id,data);}
    data.speciesColors(p);
    return data;
  }
  let count=0;
  for(const p of leaders){
    if(count++%24===0)yield;
    addStandTree(tile(p),p);
  }
  for(const p of groups){
    if(count++%24===0)yield;
    addStandGrove(tile(p),p,p.groveRadius,apron.heightAt);
  }
  return {leaders,groups,batches};
}

// The ordered vertices, not a tree count alone, identify a light stream.
// Millimetres avoid tiny differences in trigonometric functions across engines.
function shapeKey(seed:number,plots:PlotStand[]){
  let key=seed;
  for(const plot of plots){
    for(const x of plot.positions)key=Math.imul(key^Math.round(x*1000),16777619);
    for(const v of plot.shared)key=Math.imul(key^v,16777619);
  }
  return key>>>0;
}
const lightFormat=0x484c5401;
export function bakeExpeditionLight(current:ExpeditionLayout,apron:Apron){
  const {batches}=finishTerrain(buildStands(current,apron));
  const plots=Array.from(batches.values()),words=finishTerrain(standHorizonSteps(plots,true));
  const buffer=new ArrayBuffer(8+words.byteLength);
  new Uint32Array(buffer,0,2).set([lightFormat,shapeKey(current.definition.seed,plots)]);
  new Uint16Array(buffer,8).set(words);
  return buffer;
}

function readLight(buffer:ArrayBuffer,seed:number,plots:PlotStand[]){
  if(buffer.byteLength!==8+2*plots.reduce((n,p)=>n+p.positions.length/3,0))return;
  const [format,key]=new Uint32Array(buffer,0,2);
  if(format!==lightFormat||key!==shapeKey(seed,plots))return;
  const words=new Uint16Array(buffer,8);
  for(const word of words)if(word&0x8000)return;
  return words;
}

export function* expeditionForestSteps(current:ExpeditionLayout,apron:Apron,takeLight?:()=>ArrayBuffer|undefined):Generator<void,ExpeditionForestData>{
  const {leaders,groups,batches}=yield* buildStands(current,apron);
  const plots=Array.from(batches.values()),bytes=takeLight?.();
  const saved=bytes&&readLight(bytes,current.definition.seed,plots);
  const light=saved??(yield* standHorizonSteps(plots,true));
  let cursor=0;
  const tiles=new Map<string,THREE.BufferGeometry>();
  function dispose(){
    for(const geometry of tiles.values())geometry.dispose();
    tiles.clear();
  }
  let reliefGroups=0,complete=false;
  try{
    for(const [id,data] of batches){
      yield;
      tiles.set(id,data.finish(light.subarray(cursor,cursor+data.positions.length/3)));
      cursor+=data.positions.length/3;
      reliefGroups+=data.reliefGroups;
      batches.delete(id);
    }
    complete=true;
    return {tiles,trees:leaders.length,groves:groups.length,reliefGroups,dispose,lightSource:saved?'prebaked':'generated'};
  }finally{
    if(!complete)dispose();
  }
}

export function createExpeditionHorizonForest(resources:Resources,current:ExpeditionLayout,apron:Apron,
  prepared?:ExpeditionForestData){
  const group=new THREE.Group();group.name='expedition-horizon-forest';
  const material=resources.own(standMaterial());
  const forest=prepared??finishTerrain(expeditionForestSteps(current,apron));
  let triangles=0,geometryBytes=0;
  for(const [id,geometry] of forest.tiles){
    const mesh=new THREE.Mesh(resources.own(geometry),material);
    mesh.name='expedition-stand-'+id;
    triangles+=geometry.index!.count/3;
    geometryBytes+=geometry.index!.array.byteLength;
    for(const attribute of Object.values(geometry.attributes))geometryBytes+=attribute.array.byteLength;
    group.add(mesh);
  }
  group.userData.forest={trees:forest.trees,groves:forest.groves,reliefGroups:forest.reliefGroups,tiles:forest.tiles.size,triangles,
    geometryBytes,lightSource:forest.lightSource,prewarmed:!!prepared};
  forest.tiles.clear();
  return group;
}
