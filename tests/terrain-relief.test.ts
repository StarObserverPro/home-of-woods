import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMP_PROPS } from '../src/content/scene-props.ts';
import { CREEK_BRIDGE } from '../src/content/regions.ts';
import { TERRAIN_RELIEF } from '../src/content/terrain-relief.ts';
import { GIANT, HOME, PATH } from '../src/content/world.ts';
import { canStand } from '../src/domain/navigation.ts';
import { buildClosedTerrain } from '../src/world/closed-terrain.ts';
import { makeColliders, makeTrees } from '../src/world/layout.ts';
import { heightAt, layoutBaseHeightAt, pathDistance } from '../src/world/surface.ts';
import { terrainNoise } from '../src/world/terrain-relief.ts';
import { fellingSpaceIsClear, fellingStandCandidates } from '../src/world/tree-felling-space.ts';

test('real relief remains a closed surface and contact samples agree inside its visible triangles', () => {
  const geometry = buildClosedTerrain(), positions = geometry.getAttribute('position'), indices = geometry.index!;
  const edges = new Map<string, {count:number; direction:number}>(), welded = new Map<string,number>();
  const weld = (i:number) => {
    const key = `${positions.getX(i)}:${positions.getY(i)}:${positions.getZ(i)}`;
    if (!welded.has(key)) welded.set(key,welded.size);
    return welded.get(key)!;
  };
  let samples = 0, maxContactError = 0;
  for (let i=0;i<indices.count;i+=3) {
    const ids = [indices.getX(i),indices.getX(i+1),indices.getX(i+2)];
    for (let side=0;side<3;side++) {
      const a=weld(ids[side]),b=weld(ids[(side+1)%3]),key=a<b?`${a}:${b}`:`${b}:${a}`;
      const entry=edges.get(key)??{count:0,direction:0};entry.count++;entry.direction+=a<b?1:-1;edges.set(key,entry);
    }
    if (i>=geometry.userData.topTriangles*3) continue;
    for (const weights of [[.23,.31,.46],[.61,.19,.20]]) {
      const x=ids.reduce((sum,id,k)=>sum+positions.getX(id)*weights[k],0);
      const y=ids.reduce((sum,id,k)=>sum+positions.getY(id)*weights[k],0);
      const z=ids.reduce((sum,id,k)=>sum+positions.getZ(id)*weights[k],0);
      if (Math.abs(x)>88||Math.abs(z)>88) continue;
      maxContactError=Math.max(maxContactError,Math.abs(heightAt(x,z)-y));samples++;
    }
  }
  assert.ok(samples>30000);
  assert.ok(maxContactError<.00015,`visible/contact error ${maxContactError}`);
  assert.ok([...edges.values()].every(edge=>edge.count===2&&edge.direction===0),'no cracks or flipped face seams');
  assert.ok(geometry.userData.totalTriangles<23000,'relief keeps the existing bounded terrain topology');
  assert.equal(geometry.userData.relief.nearGridStep,2);
  geometry.dispose();
});

test('compacted paths, installation footprints and the full bridge retain their authored grades', () => {
  const preserved = (x:number,z:number) => assert.ok(Math.abs(heightAt(x,z)-layoutBaseHeightAt(x,z))<1e-9,`${x},${z}`);
  for (let i=1;i<PATH.length;i++) {
    const a=PATH[i-1],b=PATH[i],length=Math.hypot(b.x-a.x,b.z-a.z);
    for (let step=0;step<=10;step++) for (const side of [-.7,0,.7]) {
      const t=step/10;preserved(a.x+(b.x-a.x)*t-(b.z-a.z)/length*side,a.z+(b.z-a.z)*t+(b.x-a.x)/length*side);
    }
  }
  const footprints:readonly (readonly [{x:number;z:number},number])[]=[
    [HOME,18],[GIANT,6],...Object.values(CAMP_PROPS).map(p=>[p,p.radius] as const),
  ];
  for (const [point,radius] of footprints) {
    for (let x=-radius;x<=radius;x+=.7) for (let z=-radius;z<=radius;z+=.7) if(Math.hypot(x,z)<radius)preserved(point.x+x,point.z+z);
  }
  for(let x=CREEK_BRIDGE.west.x-2;x<=CREEK_BRIDGE.east.x+2;x+=.5) {
    for(let z=35.6;z<=40.4;z+=.4)preserved(x,z);
  }
});

test('off-path height variation contains broad hollows and mounds with a bounded geometric budget', t => {
  const deltas:number[]=[];
  for(let z=-78;z<=78;z+=1.5)for(let x=-78;x<=78;x+=1.5) {
    if(pathDistance(x,z)<8.5)continue;
    deltas.push(heightAt(x,z)-layoutBaseHeightAt(x,z));
  }
  const mean=deltas.reduce((sum,d)=>sum+d,0)/deltas.length;
  const deviation=Math.sqrt(deltas.reduce((sum,d)=>sum+(d-mean)**2,0)/deltas.length);
  assert.ok(deltas.some(d=>d>.2)&&deltas.some(d=>d<-.2),'actual geometry has both raised and depressed patches');
  assert.ok(deviation>.12&&deviation<.6,`geometric SD ${deviation}`);
  assert.ok(deltas.every(d=>Number.isFinite(d)&&Math.abs(d)<3),'local relief remains subordinate to the valley');
  t.diagnostic(`off-path samples=${deltas.length}; height-delta SD=${deviation.toFixed(4)} game units`);
});

test('established edge trees keep their identities and can still be worked on the final surface', () => {
  const trees=makeTrees(),colliders=makeColliders(trees),byId=new Map(trees.map(tree=>[tree.id,tree]));
  // These occupied boundary sites previously failed/succeeded on small detail changes.
  for(const [id,x,z] of [
    ['camp-regeneration:west-shade:11',-64.56,28.11],
    ['camp-regeneration:west-terrace:3',-.25,22.48],
    ['camp-regeneration:west-terrace:267',.64,25.42],
    ['camp-regeneration:east-terrace:48',37.08,49.42],
  ] as const) {
    const tree=byId.get(id);assert.ok(tree,id);assert.equal(tree.x,x);assert.equal(tree.z,z);
  }
  const access={openLinks:[CREEK_BRIDGE.id]},working=trees.filter(tree=>tree.regeneration&&tree.role==='managed');
  assert.ok(working.length>15);
  for(const tree of working)assert.ok(fellingStandCandidates(tree,0).some(stand=>
    canStand(stand,colliders,undefined,access)&&fellingSpaceIsClear(tree,stand,colliders,access)),tree.id);
});

test('fixed and stress seeds produce continuous bounded fields without a load-order dependency', () => {
  for(const seed of [TERRAIN_RELIEF.seed,0,0xffffffff,47291]) {
    for(let z=-20;z<20;z+=.37) {
      const a=terrainNoise(12,z,4.6,seed),b=terrainNoise(12+.0001,z,4.6,seed);
      assert.equal(a,terrainNoise(12,z,4.6,seed));assert.ok(Math.abs(a)<=1&&Math.abs(a-b)<.001);
    }
  }
  assert.notEqual(terrainNoise(12,5,4.6),terrainNoise(12,5,4.6,0));
});
