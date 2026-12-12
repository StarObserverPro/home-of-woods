// Regenerate the geometry and route table in docs/FORESTRY_SITES.md.
import assert from 'node:assert/strict';
import { CREEK_BRIDGE } from '../../src/content/regions.ts';
import { WOODCRAFT } from '../../src/content/woodcraft.ts';
import { availableFalls, createFellingPlanner } from '../../src/domain/felling-plan.ts';
import { canFellTree } from '../../src/domain/forestry.ts';
import { workstationColliders, furnitureColliders } from '../../src/domain/furniture-placement.ts';
import { seatingColliders } from '../../src/domain/housing.ts';
import { canWalkSegment } from '../../src/domain/navigation.ts';
import { createState } from '../../src/domain/state.ts';
import { trailRestColliders } from '../../src/domain/trail-rest.ts';
import { makeTrees, makeColliders } from '../../src/world/layout.ts';
import { travelAccess } from '../../src/world/regions.ts';
import { heightAt } from '../../src/world/surface.ts';

const trees=makeTrees(), sites=trees.filter(canFellTree);
const state=createState(trees);
Object.assign(state.player,{x:-26.15,z:.05}); // Receiving point beside the timber rack.
const blockers=[...makeColliders(trees),...workstationColliders(),...furnitureColliders(state),
  ...seatingColliders(),...trailRestColliders(),
  {id:WOODCRAFT.id,x:WOODCRAFT.x,z:WOODCRAFT.z,halfX:WOODCRAFT.halfX+.2,halfZ:WOODCRAFT.halfZ+.2}];
const point=p=>p.x.toFixed(2)+', '+p.z.toFixed(2);
let directions=0, choices=0, single=0;

console.log('| 树位 | 树心 X, Z | 扫掠长度 | 通过数 | 可选数 | 默认角度 | 树梢高差 | 退到 X, Z |');
console.log('|---|---|---:|---:|---:|---:|---:|---|');
for (const t of sites) {
  state.selected=t.id;
  state.workshop.upgrades=t.regionId==='east-woodland' ? {[CREEK_BRIDGE.id]:{level:1}} : {};
  const all=availableFalls(state,t,blockers,trees);
  const planner=createFellingPlanner(state,trees,()=>blockers);
  const p=planner.read();
  assert.ok(p,t.id);
  planner.approach();
  assert.ok(state.route.length,t.id);
  for (const [i,goal] of state.route.entries()) {
    assert.ok(canWalkSegment(state.route[i-1]??state.player,goal,blockers,travelAccess(state)),t.id);
  }
  state.route=[];
  const angle=Math.atan2(p.direction.z,p.direction.x)*180/Math.PI;
  const dy=heightAt(t.x+p.reach*p.direction.x,t.z+p.reach*p.direction.z)-heightAt(t.x,t.z);
  console.log('| '+[t.id.replace('camp-regeneration:',''),point(t),p.reach.toFixed(2),all.length,
    p.count,Number(angle.toFixed(3))+'°',dy.toFixed(2),point(p.retreat)].join(' | ')+' |');
  directions+=all.length;
  choices+=p.count;
  if (p.count===1) single++;
}
assert.equal(sites.length,22);
console.error({sites:sites.length,directions,choices,single});
