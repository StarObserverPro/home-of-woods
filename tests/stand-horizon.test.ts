import test from 'node:test';
import assert from 'node:assert/strict';
import {bakeStandHorizon,standHorizonSteps} from '../src/scene/stand-horizon.ts';

function grove(x:number,y:number){
  // A separate tile to the west of the first sample blocks only its sun.
  const patch={positions:[x-18,y,-16,x-2,y,-16,x-2,y,0,x-18,y,0],shared:[0,1,2,0,2,3]};
  const probes={positions:[x,y-10,0,x,y+1,0,x+50,y-10,50],shared:[]};
  return {patch,probes};
}

test('one crown can shade its neighbour across a batch boundary, leaving emergents and clearings open',()=>{
  for(const x of [0,440,1150]){
    const {patch,probes}=grove(x,80);
    const light=bakeStandHorizon([probes,patch]);
    const ambient=light[0]&31,solar=(light[0]>>5)&31,lunar=(light[0]>>10)&31;
    assert.ok(ambient>0&&solar>lunar&&lunar===0);
    assert.ok(light.slice(1,3).every(v=>v===0));
    const shifted=grove(x,240);
    assert.deepEqual(bakeStandHorizon([shifted.patch,shifted.probes]).slice(-3),light.slice(0,3));
  }
});

test('optional sprays never cast a baked shadow and sliced preparation gives the same local light',()=>{
  const {patch,probes}=grove(0,20);
  const optional={...patch,shared:[],detailed:patch.shared};
  assert.ok(bakeStandHorizon([probes,optional]).every(v=>v===0));
  const it=standHorizonSteps([probes,patch],true);
  let step=it.next();
  assert.equal(step.done,false);
  while(!step.done)step=it.next();
  assert.deepEqual(step.value,bakeStandHorizon([probes,patch]));
});
