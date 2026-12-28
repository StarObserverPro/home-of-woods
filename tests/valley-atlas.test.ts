import assert from 'node:assert/strict';
import test from 'node:test';
import {CAMP_FOREST_TRAIL} from '../src/content/forest-expedition.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {TRAIL_RESTS} from '../src/content/trail-rest.ts';
import {CABIN,GIANT,PATH,START,TENT,WAYPOINTS,type Point} from '../src/content/world.ts';
import {CREEK_BRIDGE,REGIONS,REGION_LINKS} from '../src/content/regions.ts';
import {regionAt} from '../src/world/regions.ts';
import {chartMarks,pickMark} from '../src/ui/atlas/labels.ts';
import {places,placeNote} from '../src/ui/atlas/places.ts';
import {heading,overview,project,surveyBounds,valleyBounds,zoomAt} from '../src/ui/atlas/projection.ts';

const place=(id:string)=>places.find(p=>p.id===id)!;
const sizes=[{width:628,height:480},{width:334,height:316},{width:424,height:218},{width:264,height:244}];
const same=(actual:Point,expected:Point)=>assert.ok(Math.hypot(actual.x-expected.x,actual.z-expected.z)<1e-8);

test('the directory and the chart share the physical marks and each actual navigation endpoint',()=>{
  assert.equal(new Set(places.map(p=>p.id)).size,places.length);
  for(const wp of WAYPOINTS)same(place(wp.id).goal!,wp);
  for(const rest of TRAIL_RESTS){
    const entry=place('trail-rest.'+rest.id);
    same(entry.goal!,rest.stand);same(entry.mark,rest.seat);
  }
  same(place('giant').mark,GIANT);same(place('bridge').goal!,CREEK_BRIDGE.stand);
  same(place('cabin').mark,CABIN);same(place('tent').mark,TENT);
  same(place(CAMP_FOREST_TRAIL.id).mark,CAMP_FOREST_TRAIL.point);
  for(const prop of [CAMP_PROPS.logs,CAMP_PROPS.fire,CAMP_PROPS.altar])same(place(prop.id).mark,prop);
});

test('region envelopes include both banks and expand for a new region or outlying stop',()=>{
  const {minX,maxX,minZ,maxZ}=valleyBounds;
  for(const {bounds} of REGIONS){
    for(let x=bounds.minX;x<bounds.maxX;x+=3)for(let z=bounds.minZ;z<bounds.maxZ;z+=3){
      if(regionAt(x,z))assert.ok(x>=minX&&x<=maxX&&z>=minZ&&z<=maxZ);
    }
  }
  const bounds={minX:maxX+10,maxX:maxX+60,minZ:maxZ+10,maxZ:maxZ+70};
  const expanded=surveyBounds([...REGIONS,{bank:'east',bounds}],[{x:minX-40,z:minZ-10}]);
  assert.equal(expanded.maxX,bounds.maxX);assert.equal(expanded.maxZ,bounds.maxZ);
  assert.equal(expanded.minX,minX-40);assert.equal(expanded.minZ,minZ-10);
});

test('all viewport sizes use a single north-up scale and reversible CSS coordinates',()=>{
  for(const size of [...sizes,{width:104,height:77}]){
    const chart=project(size,overview());
    for(const mark of [...places.map(p=>p.mark),...PATH,...REGION_LINKS.flatMap(l=>[l.fromPortal,l.toPortal])]){
      const p=chart.pixel(mark);
      assert.ok(p.x>=0&&p.x<=size.width&&p.y>=0&&p.y<=size.height);
      same(chart.world(p),mark);
    }
    const origin=chart.pixel(START);
    assert.ok(Math.abs(chart.pixel({...START,x:START.x+1}).x-origin.x-chart.scale)<1e-8);
    assert.ok(Math.abs(chart.pixel({...START,z:START.z-1}).y-origin.y+chart.scale)<1e-8);
    const pivot={x:size.width*.45,y:size.height*.55};
    same(project(size,zoomAt(chart,pivot,3)).world(pivot),chart.world(pivot));
  }
  assert.ok(heading(0).y>0&&heading(Math.PI/2).x>0&&heading(Math.PI).y<0&&heading(-Math.PI/2).x<0);
});

test('atlas pins have separate 44px targets and selection keeps its real position',()=>{
  for(const size of sizes)for(const selected of places)for(const zoom of [1,3.5,8]){
    const chart=project(size,{zoom,center:selected.mark});
    const marks=chartMarks(chart,selected,true);
    assert.equal(marks[0]?.place,selected,selected.id+' at '+zoom);
    for(const mark of marks){
      assert.ok(mark.x>=22&&mark.x<=size.width-22&&mark.y>=22&&mark.y<=size.height-22);
      assert.equal(pickMark(marks,mark),mark.place);
      same(chart.world(mark.point),mark.place.mark);
      for(const other of marks)if(other!==mark){
        assert.ok(Math.abs(mark.x-other.x)>=44||Math.abs(mark.y-other.y)>=44);
      }
    }
  }
});

test('the overview has no text labels or default selection, and bridge and forest are separate stops',()=>{
  for(const size of sizes){
    const chart=project(size,overview());
    const marks=chartMarks(chart,undefined,true);
    assert.equal(pickMark(marks,{x:1,y:1}),undefined);
    for(const id of ['east-bank','giant','lookout','cabin']){
      const p=place(id);
      assert.equal(pickMark(marks,chart.pixel(p.mark)),p,id+' at '+size.width);
    }
    for(const mark of marks)assert.ok(!('text' in mark));
  }
  const chart=project(sizes[0],overview());
  const mid={x:(CREEK_BRIDGE.west.x+CREEK_BRIDGE.east.x)/2,z:CREEK_BRIDGE.west.z};
  assert.equal(pickMark(chartMarks(chart,undefined,false),chart.pixel(mid)),place('bridge'));
  assert.notEqual(placeNote(place('east-bank'),true),placeNote(place('east-bank'),false));
});
