import test from 'node:test';
import assert from 'node:assert/strict';
import {groundCoverAt,groundCoverPatch,mainRouteFrameAt,roadEdgePadding,routeFrameAt,sceneryRoadAt} from '../src/world/ground-cover.ts';

test('route coordinates preserve world-unit arc length, side and direction through a bend',()=>{
  const points=[{x:0,z:0},{x:10,z:0},{x:10,z:12}];
  const first=routeFrameAt(points,4,2),next=routeFrameAt(points,8,8);
  assert.equal(first.along,4);assert.equal(first.cross,2);assert.equal(first.distance,2);
  assert.equal(first.tangentX,1);assert.equal(first.tangentZ,0);
  assert.equal(next.along,18);assert.equal(next.cross,2);assert.equal(next.distance,2);
  assert.equal(next.tangentX,0);assert.equal(next.tangentZ,1);
  assert.equal(routeFrameAt(points,10,0).along,10);
  const main=mainRouteFrameAt(-14,-27);assert.ok(Number.isFinite(main.along)&&main.distance<1e-8);
});

test('living carpet, litter, road coverage and deposits retain their own semantic masks',()=>{
  const open=groundCoverAt(12,18,{forest:0,roadCoverage:0}),forest=groundCoverAt(12,18,{forest:1,roadCoverage:0});
  assert.ok(open.grass>.6&&open.litter===0);
  assert.ok(forest.litter>.6&&forest.grass<.19);
  const road=groundCoverAt(12,18,{forest:0,roadCoverage:1,roadDistance:0});
  assert.equal(road.grass,0);assert.equal(road.litter,0);assert.equal(road.compaction,1);
  const rock=groundCoverAt(12,18,{forest:0,roadCoverage:0,exposedRock:1,soilPocket:0});
  assert.equal(rock.grass,0);assert.equal(rock.litter,0);
  const gravel=groundCoverAt(12,18,{forest:1,roadCoverage:0,scree:.9});
  assert.equal(gravel.scree,.9);assert.ok(gravel.grass+gravel.litter<.1);
  assert.equal(groundCoverPatch(12,18),groundCoverPatch(12,18));
});

test('shade and moisture select understory while road and rock remove the same habitat',()=>{
  const base={forest:.8,roadCoverage:0,moisture:.8};
  const closed=groundCoverAt(12,18,{...base,canopy:.9}),open=groundCoverAt(12,18,{...base,canopy:.1});
  const dry=groundCoverAt(12,18,{...base,canopy:.9,moisture:.05});
  assert.ok(closed.fern>open.fern&&closed.fern>dry.fern);
  assert.ok(open.sunGrass>closed.sunGrass);
  const road=groundCoverAt(12,18,{...base,canopy:.9,roadCoverage:1});
  const rock=groundCoverAt(12,18,{...base,canopy:.9,soilPocket:0});
  assert.equal(road.fern+road.shrub+road.sunGrass,0);
  assert.equal(rock.fern+rock.shrub+rock.sunGrass,0);
});

test('the shared colony field opens broad sparse soil pockets between dense turf',()=>{
  let sparse=0,dense=0,joined=0,total=0;
  for(let z=-100;z<=100;z+=2)for(let x=-100;x<=100;x+=2){
    const cover=groundCoverAt(x,z,{forest:0,roadCoverage:0});total++;
    if(cover.grass<.25){
      sparse++;
      if(groundCoverAt(x+1,z,{forest:0,roadCoverage:0}).grass<.25)joined++;
    }
    if(cover.grass>.90)dense++;
    assert.ok(cover.grass>=.10&&cover.grass<=1);
  }
  assert.ok(sparse>total*.05&&dense>total*.20,'The same field contains distinct sparse and dense habitats');
  assert.ok(joined>sparse*.80,'Bare pockets extend across neighboring ground, not isolated pixel holes');
});

test('main-world cover includes painted auxiliary roads without masking independent forest maps',()=>{
  for(const [x,z] of [[-30,59.5],[5.5,43]]){
    assert.ok(mainRouteFrameAt(x,z).distance>2.6,'The check lies on an auxiliary road outside the main path');
    const cover=groundCoverAt(x,z,{forest:0});
    assert.equal(cover.roadCoverage,1);assert.equal(cover.compaction,1);
    assert.equal(cover.grass,0);assert.equal(cover.litter,0);assert.equal(cover.scree,0);
    const separateMap=groundCoverAt(x,z,{forest:0,roadCoverage:0});
    assert.equal(separateMap.roadCoverage,0);assert.ok(separateMap.grass>.5);
  }
});

test('auxiliary road shoulders apply coverage once and gated continuations fade out',()=>{
  const x=5.5+2.12*2/Math.sqrt(5),z=43+2.12/Math.sqrt(5);
  const road=sceneryRoadAt(x,z),cover=groundCoverAt(x,z,{forest:0}),uncovered=groundCoverAt(x,z,{forest:0,roadCoverage:0});
  assert.ok(road.roadCoverage>.2&&road.roadCoverage<.8);
  assert.equal(cover.roadCoverage,road.roadCoverage);
  assert.ok(Math.abs(cover.grass-uncovered.grass*(1-road.roadCoverage))<1e-12,'Partial coverage must not be squared');
  assert.equal(sceneryRoadAt(181,89).roadCoverage,0,'The authored east gate ends in a faded road');
});

test('turf breaks into both sides independently, keeping the tread and distant ground intact',()=>{
  for(const width of [1.6,1.9,2.4,2.6]){
    let left=0,right=0;
    for(let i=0;i<320;i++){
      const z=-20+i/8;
      const traffic=(x:number)=>groundCoverAt(x,z,{forest:0,roadDistance:Math.abs(x),roadHalfWidth:width}).roadCoverage;
      assert.equal(traffic(0),1);
      assert.equal(traffic(width+roadEdgePadding),0);
      assert.equal(traffic(-width-roadEdgePadding),0);
      const a=traffic(-width),b=traffic(width);
      if(a>.5&&b<.5)left++;
      if(a<.5&&b>.5)right++;
      assert.equal(traffic(-width),a,'The result must not depend on traversal order');
    }
    assert.ok(left>0&&right>0,'Both banks have soil incursions and grass bites');
  }
});
