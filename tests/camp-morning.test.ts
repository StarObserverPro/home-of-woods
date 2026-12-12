import test from 'node:test';
import assert from 'node:assert/strict';
import {Group} from 'three';
import {Resources} from '../src/scene/resources.ts';
import {createTentExterior} from '../src/scene/tent/exterior.ts';
import {TENT_CLOTH} from '../src/content/tent.ts';

test('Z51 moves existing cloth only after waking and keeps all seam vertices tied',()=>{
  const r=new Resources(),tent=createTentExterior(r),chimes=new Group();
  const mesh=tent.panels.left.geometry,position=mesh.getAttribute('position'),weight=mesh.getAttribute('tentWindWeight');
  const original=position.array.slice(),buffers=r.geometryBufferBytes();
  let time=0;
  function play(){
    let max=0,swing=0;
    for(let frame=0;frame<54;frame++){
      tent.update({time:time+=.1,delta:.1,reducedMotion:false,windStrength:0,chimes});
      max=Math.max(max,tent.stats().stretch);
      swing=Math.max(swing,Math.abs(chimes.rotation.z));
      for(let i=0;i<position.count;i++)if(weight.getX(i)<1e-6){
        assert.equal(position.getX(i),original[3*i]);assert.equal(position.getY(i),original[3*i+1]);
      }
    }
    assert.deepEqual(position.array,original);
    assert.equal(tent.stats().stretch,0);
    return {max,swing};
  }
  tent.beginStretch();assert.equal(play().max,0);
  tent.setCanvasVariant('sage');assert.equal(play().max,0);
  tent.beginStretch();const full=play();
  assert.ok(full.max>0&&full.max<=TENT_CLOTH.maxStretch&&full.swing>0);
  assert.equal(play().max,0);
  tent.setWhimsyMode('simple');tent.beginStretch();const light=play();
  assert.ok(light.max>0&&light.max<full.max&&light.swing<full.swing);
  tent.beginStretch();tent.update({time:time+=.1,delta:.1,reducedMotion:true,chimes});
  assert.equal(play().max,0);
  tent.setWhimsyMode('off');tent.beginStretch();assert.equal(play().max,0);
  assert.equal(r.geometryBufferBytes(),buffers);
  r.dispose();
});
