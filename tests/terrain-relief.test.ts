import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMP_PROPS } from '../src/content/scene-props.ts';
import { CREEK_BRIDGE } from '../src/content/regions.ts';
import { TERRAIN_RELIEF } from '../src/content/terrain-relief.ts';
import { GIANT, HOME, PATH, WORLD } from '../src/content/world.ts';
import { canStand } from '../src/domain/navigation.ts';
import { buildClosedTerrain } from '../src/world/closed-terrain.ts';
import { makeColliders, makeTrees } from '../src/world/layout.ts';
import { heightAt, layoutBaseHeightAt, pathDistance } from '../src/world/surface.ts';
import { terrainNoise } from '../src/world/terrain-relief.ts';
import { fellingSpaceIsClear, fellingStandCandidates } from '../src/world/tree-felling-space.ts';
import { terrainLandformReport } from '../tools/verification/terrain-landforms-metrics.mjs';
import { sampleGorgeLandform } from '../src/world/gorge-landform.ts';
import { riverX } from '../src/world/river.ts';
import { gorgeSection } from '../src/world/gorge-profile.ts';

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
  assert.ok(geometry.userData.totalTriangles<32000,'only rock and narrow road cells receive finer topology');
  assert.ok(geometry.userData.refinedCells>500&&geometry.userData.refinedCells<1400);
  assert.equal(geometry.userData.relief.nearGridStep,2);
  assert.equal(geometry.userData.relief.rockGridStep,1);
  geometry.dispose();
});

test('road wear stays shallow while installation footprints and the full bridge keep their authored grades', () => {
  const preserved = (x:number,z:number) => assert.ok(Math.abs(heightAt(x,z)-layoutBaseHeightAt(x,z))<1e-9,`${x},${z}`);
  for (let i=1;i<PATH.length;i++) {
    const a=PATH[i-1],b=PATH[i],length=Math.hypot(b.x-a.x,b.z-a.z);
    for (let step=0;step<=10;step++) for (const side of [-.7,0,.7]) {
      const t=step/10,x=a.x+(b.x-a.x)*t-(b.z-a.z)/length*side,z=a.z+(b.z-a.z)*t+(b.x-a.x)/length*side;
      // The lower road receives a structural grade, checked independently
      // across its full walking width in navigation-route.test.ts.
      if(z>=31)continue;
      const delta=heightAt(x,z)-layoutBaseHeightAt(x,z);
      assert.ok(delta>-.98&&delta<.26,`bounded worn road at ${x},${z}: ${delta}`);
    }
  }
  const footprints:readonly (readonly [{x:number;z:number},number])[]=[
    [HOME,18],[GIANT,5],...Object.values(CAMP_PROPS).map(p=>[p,p.radius] as const),
  ];
  for (const [point,radius] of footprints) {
    for (let x=-radius;x<=radius;x+=.7) for (let z=-radius;z<=radius;z+=.7) if(Math.hypot(x,z)<radius)preserved(point.x+x,point.z+z);
  }
  // The outer root buffer borders the regraded trail; allow only a
  // change below .001 world units there from shared triangle edges.
  for(let dx=-6;dx<=6;dx+=.7)for(let dz=-6;dz<=6;dz+=.7){
    if(Math.hypot(dx,dz)>=6)continue;
    const x=GIANT.x+dx,z=GIANT.z+dz;
    assert.ok(Math.abs(heightAt(x,z)-layoutBaseHeightAt(x,z))<.001,`outer root buffer: ${x},${z}`);
  }
  for(let x=CREEK_BRIDGE.west.x-2;x<=CREEK_BRIDGE.east.x+2;x+=.5) {
    for(let z=35.6;z<=40.4;z+=.4)preserved(x,z);
  }
});

test('off-path geometry contains finite raised blocks and excavated hollows', t => {
  const deltas:number[]=[];
  for(let z=-78;z<=78;z+=1.5)for(let x=-78;x<=78;x+=1.5) {
    if(pathDistance(x,z)<8.5)continue;
    deltas.push(heightAt(x,z)-layoutBaseHeightAt(x,z));
  }
  const mean=deltas.reduce((sum,d)=>sum+d,0)/deltas.length;
  const deviation=Math.sqrt(deltas.reduce((sum,d)=>sum+(d-mean)**2,0)/deltas.length);
  assert.ok(deltas.some(d=>d>.2)&&deltas.some(d=>d<-.2),'actual geometry has both raised and depressed patches');
  assert.ok(Number.isFinite(deviation)&&deviation>.12,`geometric SD ${deviation}`);
  assert.ok(deltas.every(Number.isFinite),'all geometric height changes remain finite');
  t.diagnostic(`off-path samples=${deltas.length}; height-delta SD=${deviation.toFixed(4)} game units`);
});

test('fixed rock windows contain organized world-unit relief after their main slope is removed', t => {
  const report=terrainLandformReport(),windows=report.records.filter(r=>r.eligible);
  assert.equal(report.records.length,20);assert.equal(windows.length,11,'all predefined fully exposed windows, not the largest results');
  for(const window of windows){
    const {sigmaY,p95p05,peakToPeak,sigmaNormal}=window.current;
    assert.equal(window.current.samples,561);
    // A window can lie within a large face or cross a joint. Require real
    // world-unit form without forcing every rock patch into identical steps.
    assert.ok(sigmaY>.4&&sigmaY<3.5&&sigmaY>window.baseline.sigmaY,JSON.stringify(window));
    assert.ok(p95p05>1&&p95p05<12&&peakToPeak>1.5&&peakToPeak<16);
    assert.ok(sigmaNormal>.1&&sigmaNormal<2.5);
  }
  t.diagnostic(`rock residual sigmaY ${Math.min(...windows.map(w=>w.current.sigmaY)).toFixed(3)}–${Math.max(...windows.map(w=>w.current.sigmaY)).toFixed(3)}u; each window fits its own world-space plane`);
});

test('deep rock joints end at the depositional toe without opening new dry pits below the creek bed', () => {
  let samples=0;
  for(let z=-30;z<=75;z+=.5)for(const side of [-1,1])for(let inset=2.4;inset<=5;inset+=.5){
    const x=riverX(z)+side*(6+inset);
    if(sampleGorgeLandform(x,z).exposedRock<.6)continue;
    const previous=layoutBaseHeightAt(x,z),height=heightAt(x,z);samples++;
    assert.ok(height>=Math.min(previous,WORLD.waterY+.15)-.2,`toe support at ${x},${z}: ${height}`);
  }
  assert.ok(samples>1000,'both valley banks are sampled, not only the photographed location');
});

test('finite valley sections contain broad platforms, rear walls and a recessed talus apron', () => {
  const sectionHeight=(side:number,z:number,u:number)=>{
    const section=gorgeSection(riverX(z)+side*30,z);return heightAt(section.bank+side*u,z);
  };
  for(const [side,z,start,end] of [[-1,-2,5,11.5],[-1,17,6,9.5],[1,51.5,3.5,11]] as const){
    const heights:number[]=[];for(let u=start;u<=end;u+=.25)heights.push(sectionHeight(side,z,u));
    assert.ok(Math.max(...heights)-Math.min(...heights)<1,'at least three world units of actual platform, not a tiny summit');
    assert.ok(sectionHeight(side,z,13.5)>Math.max(...heights)+3,'a separate higher wall stands behind the platform');
  }
  const westLevel=sectionHeight(-1,17,8);
  for(let u=10;u<=12;u+=.25)assert.ok(sectionHeight(-1,17,u)>westLevel-.2,'the back wall starts from the platform instead of opening a moat');
  const foot:number[]=[];for(let u=2;u<=7;u+=.25)foot.push(sectionHeight(1,24,u));
  assert.ok(Math.max(...foot)-Math.min(...foot)<2,'the recessed wall leaves a broad gently rising toe');
  assert.ok(sectionHeight(1,24,12)>Math.max(...foot)+8,'the apron and rear rock face occupy different depths');
});

test('the visible macro ledge retains geometric crease normals without changing its contact positions', () => {
  const geometry=buildClosedTerrain(),position=geometry.getAttribute('position'),normal=geometry.getAttribute('normal');
  const shared=new Map<string,Set<number>>();
  for(let corner=0;corner<geometry.userData.topTriangles*3;corner++){
    const id=geometry.index!.getX(corner),x=position.getX(id),z=position.getZ(id);
    if(z< -11||z>7||gorgeSection(x,z).side!==-1)continue;
    const key=`${x}:${position.getY(id)}:${z}`,ids=shared.get(key)??new Set<number>();ids.add(id);shared.set(key,ids);
  }
  let distinctFolds=0;
  for(const ids of shared.values()){
    let cosine=1;
    for(const a of ids)for(const b of ids)cosine=Math.min(cosine,
      normal.getX(a)*normal.getX(b)+normal.getY(a)*normal.getY(b)+normal.getZ(a)*normal.getZ(b));
    if(cosine<.6)distinctFolds++;
  }
  assert.ok(distinctFolds>10,'the front, back and finite side edges remain distinct surfaces in the rendered normals');
  assert.ok(geometry.getAttribute('position').count<16000,'normal separation is local, not a flat-shaded copy of every triangle');
  geometry.dispose();
});

test('channel gravel bars rise through the real water plane and terrain vertices carry continuous landform coverage', () => {
  let emergent=0;
  for(let z=4;z<65;z+=.5)for(const side of [-1,1])for(let d=3.1;d<4.5;d+=.25){
    const x=riverX(z)+side*d,field=sampleGorgeLandform(x,z);
    if(field.bar>.3&&heightAt(x,z)>WORLD.waterY+.1)emergent++;
  }
  assert.ok(emergent>25,'some bounded gravel bars are actually visible above water');
  const bar=TERRAIN_RELIEF.gorge.gravelBar;
  assert.ok(heightAt(riverX(bar.z)+bar.side*bar.distance,bar.z)>WORLD.waterY+.5,'the broad creek bar is not hidden by the water or a protected footprint');
  let barArea=0;
  for(let z=bar.z-3;z<=bar.z+3;z+=.5)for(let d=2;d<=6;d+=.5){
    const x=riverX(z)+bar.side*d;
    if(sampleGorgeLandform(x,z).bar>.3&&heightAt(x,z)>WORLD.waterY+.15)barArea+=.25;
  }
  assert.ok(barArea>8,'the exposed bar has an area, not only a single elevated vertex');
  for(const z of [48,52,56])for(const side of [-1,1])for(const d of [4.5,6,8]){
    const landform=sampleGorgeLandform(riverX(z)+side*d,z);
    assert.ok(landform.soilPocket<.1&&landform.scree>.8,'the wet bank is mineral ground rather than a continuous grass carpet');
  }
  for(const z of [14,50,56]){
    const bed=sampleGorgeLandform(riverX(z),z);
    assert.ok(bed.channel>.99&&bed.scree>=.64&&bed.soilPocket<.1,'the shallow-water view reveals a mineral bed, not exposed earth');
  }
  const geometry=buildClosedTerrain(),positions=geometry.getAttribute('position'),landform=geometry.getAttribute('groundLandform');
  assert.equal(landform.itemSize,4);assert.equal(landform.count,positions.count);
  assert.equal(geometry.groups[0].count,geometry.userData.topTriangles*3,'one semantic material covers the complete top surface');
  assert.ok(Array.from(landform.array).every(n=>Number.isFinite(n)&&n>=0&&n<=1));
  geometry.dispose();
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
