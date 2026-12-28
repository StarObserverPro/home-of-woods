import assert from 'node:assert/strict';
import test from 'node:test';
import {CAMP_FOREST_TRAIL} from '../src/content/forest-expedition.ts';
import {CAMP_PROPS} from '../src/content/scene-props.ts';
import {TRAIL_RESTS} from '../src/content/trail-rest.ts';
import {CABIN,GIANT,PATH,START,TENT,WAYPOINTS,type Point} from '../src/content/world.ts';
import {CREEK_BRIDGE,REGIONS,REGION_LINKS} from '../src/content/regions.ts';
import {regionAt} from '../src/world/regions.ts';
import {chartLabels,pickLabel,scaleBar} from '../src/ui/atlas/labels.ts';
import {places} from '../src/ui/atlas/places.ts';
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

test('selection survives crowding, pan and resize with distinct 44 px label targets',()=>{
  for(const size of sizes)for(const selected of places)for(const zoom of [1,3.5,8]){
    const chart=project(size,{zoom,center:selected.mark});
    const {labels}=chartLabels(chart,chart.pixel(START),selected,false,true);
    assert.equal(labels.find(label=>label.selected)?.place,selected,selected.id+' at '+zoom);
    for(const label of labels){
      assert.ok(label.width>=44&&label.height>=44);
      assert.equal(pickLabel(labels,label),label.place);
      same(chart.world(label.point),label.place.mark);
      for(const other of [...labels,scaleBar(chart).bounds])if(other!==label){
        assert.ok(Math.abs(label.x-other.x)*2>=label.width+other.width||Math.abs(label.y-other.y)*2>=label.height+other.height);
      }
    }
  }
});

test('bridge completion relabels the same point and the small map uses human-readable bank names',()=>{
  const chart=project(sizes[0],overview());
  for(const built of [false,true]){
    const {labels}=chartLabels(chart,chart.pixel(START),place('bridge'),built,false);
    const bridge=labels.find(label=>label.selected)!;
    same(chart.world(bridge.point),CREEK_BRIDGE.stand);
    assert.equal(bridge.text,built?CREEK_BRIDGE.name:'待修木桥');
  }
  const mini=project({width:116,height:86},overview());
  const labels=chartLabels(mini,mini.pixel(START),undefined,false,false).labels;
  assert.equal(labels.find(l=>l.place.id==='east-bank')?.text,'东岸');
});
