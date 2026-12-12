import test from 'node:test';
import assert from 'node:assert/strict';
import {standGrowth} from '../src/scene/stand-succession.ts';
import {createStandField,standRandom} from '../src/scene/outer-stand-field.ts';
import {addStandTree,addFringeCrown,addStandGrove,StandMeshData} from '../src/scene/outer-stand-geometry.ts';
import type {CrownSite} from '../src/scene/stand-plan.ts';

const site={x:0,z:0,y:20,dx:0,dz:0,bankWetness:0,soilPocket:.7,drainage:0,opening:1,
  habitat:.7,individual:.45,kind:'pine'} as const;
const level=()=>site.y;

test('wind, relief and soil control growth even for an identical seed and elevation',()=>{
  function slope(direction:number){
    const dx=.36*direction,dz=-.27*direction;
    return standGrowth({...site,dx,dz},(x,z)=>site.y+dx*x+dz*z,standRandom);
  }
  const lee=slope(-1),windward=slope(1);
  assert.ok(lee.shelter>windward.shelter&&lee.stature>windward.stature);
  const hollow=standGrowth(site,(x,z)=>site.y+.005*(x*x+z*z),standRandom);
  const ridge=standGrowth(site,(x,z)=>site.y-.005*(x*x+z*z),standRandom);
  assert.ok(hollow.exposed<ridge.exposed&&hollow.wet>ridge.wet&&hollow.stature>ridge.stature);
  const damp=standGrowth({...site,soilPocket:1,drainage:1},level,standRandom);
  const dry=standGrowth({...site,soilPocket:0},level,standRandom);
  assert.ok(damp.wet>dry.wet&&damp.groveTone<dry.groveTone&&damp.stature>dry.stature);
});

test('cohorts keep nearby variation smaller while old leaders can rise above regeneration',()=>{
  const sample=(x:number,z:number)=>standGrowth({...site,x,z,individual:standRandom(x,z)},level,standRandom);
  let near=0,far=0;
  for(let x=-240;x<240;x+=20)for(let z=-240;z<240;z+=20){
    const a=sample(x,z).age;
    near+=(a-sample(x+4,z-4).age)**2;
    far+=(a-sample(x+90,z-90).age)**2;
  }
  assert.ok(near>0&&near<far);
  const edge={...site,opening:.2};
  const regrowth=standGrowth(edge,level,standRandom);
  const survivor=standGrowth({...edge,individual:.999},level,standRandom);
  assert.ok(regrowth.age<standGrowth(site,level,standRandom).age);
  assert.ok(survivor.stature>standGrowth({...edge,individual:.999,kind:'oak'},level,standRandom).stature);
});

test('changing succession preserves canopy footprints and both LOD index sequences',()=>{
  const p=createStandField(level,[]).point(14,-7);
  const young={...p,age:.1,wet:.2,groveTone:.8,treeHeight:9};
  const mature={...p,age:.9,wet:.8,groveTone:.2,treeHeight:22};
  const grove=(m:StandMeshData,t:CrownSite)=>addStandGrove(m,t,t.groveRadius,level);
  for(const build of [addStandTree,addFringeCrown,grove]){
    const a=new StandMeshData(),b=new StandMeshData();
    const small=build(a,young),tall=build(b,mature);
    assert.ok(small.height<tall.height);
    assert.equal(small.radius,tall.radius);
    assert.notDeepEqual(a.colors,b.colors);
    assert.deepEqual([a.shared,a.cheap,a.detailed],[b.shared,b.cheap,b.detailed]);
    // Stem feet thicken as a tree grows. All above-ground shoots, tips
    // and shoulders must project to the same XZ coordinates.
    const projected=(mesh:StandMeshData)=>mesh.positions.filter((_,i,v)=>i%3!==1&&v[i-i%3+1]>site.y);
    assert.deepEqual(projected(a),projected(b));
  }
});
