import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import {createFellingBackground} from '../src/scene/felling-background.ts';

function fixture(){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera();
  const ground=new T.Mesh(),trunk=new T.Mesh(),actor=new T.Group(),hand=new T.Mesh(),hidden=new T.Group(),sun=new T.DirectionalLight();
  actor.add(hand);hidden.visible=false;scene.add(ground,trunk,actor,hidden,sun);
  const sky=scene.background=new T.Color('blue'),output=new T.WebGLRenderTarget(100,80);
  let target=output,fail='',freed=0;
  const frames:string[]=[];
  const disposed=()=>{freed++;};
  const renderer={
    autoClear:true,xr:{enabled:false},shadowMap:{autoUpdate:true,needsUpdate:false},info:{render:{calls:0}},
    setRenderTarget(t:T.WebGLRenderTarget){target=t;},
    render(s:T.Scene,c:T.Camera){
      this.info.render.calls++;
      const step=s!==scene?'depth':target!==output?'background':c.layers.mask===1?'full':'live';
      frames.push(step);
      if(step==='background'){
        target.addEventListener('dispose',disposed);
        assert.equal(trunk.visible||actor.visible||hidden.visible,false);
        assert.ok(target.depthTexture);
        assert.equal(this.shadowMap.autoUpdate,false);
      }else if(step==='depth'){
        const mat=(s.children[0] as T.Mesh).material as T.ShaderMaterial;
        assert.ok(mat.depthWrite&&mat.fragmentShader.includes('gl_FragDepth'));
        assert.equal(target,output);
      }else if(step==='live'){
        assert.equal(scene.background,null);assert.equal(this.autoClear,false);
        assert.ok(c.layers.test(hand.layers)&&c.layers.test(trunk.layers)&&c.layers.test(sun.layers));
        assert.ok(!c.layers.test(ground.layers));
      }
      if(step===fail)throw Error('draw failed');
    },
  };
  const cache=createFellingBackground(renderer as unknown as T.WebGLRenderer);
  function draw(stage='tree:axe',error=''){
    fail=error;
    try{cache.render(stage,scene,camera,output,[actor,trunk,hidden]);}
    finally{
      assert.equal(scene.background,sky);assert.equal(target,output);
      assert.equal(renderer.autoClear&&renderer.shadowMap.autoUpdate,true);
      assert.equal(hidden.visible,false);assert.ok(actor.visible&&trunk.visible);
      for(const o of [camera,hand,actor,trunk,sun])assert.equal(o.layers.mask,1);
    }
  }
  return {cache,frames,draw,camera,output,freed:()=>freed};
}

test('fixed work views reuse colour and depth only for an identical projection, pose, size and action',()=>{
  const {cache,frames,draw,camera,output,freed}=fixture();
  assert.equal(cache.stats().bytes,0);
  draw();draw();
  assert.deepEqual(frames,['background','depth','live','depth','live']);
  assert.equal(cache.stats().bytes,96000);
  camera.position.x=2;camera.updateMatrixWorld();draw();
  camera.fov=46;camera.updateProjectionMatrix();draw();
  draw('tree:saw');output.setSize(90,90);draw('tree:saw');
  assert.equal(cache.stats().captures,5);assert.equal(cache.stats().reuses,1);
  assert.equal(freed(),1);
  output.setSize(3840,2160);draw();
  assert.equal(frames.at(-1),'full');assert.equal(cache.stats().bytes,0);
  cache.release();cache.release();assert.equal(freed(),2);
});

test('a failed backdrop or live pass restores the outdoor renderer, camera and object visibility',()=>{
  for(const step of ['background','depth','live']){
    const {cache,draw}=fixture();
    assert.throws(()=>draw('job',step),/draw failed/);
    draw('job');cache.release();
    assert.equal(cache.stats().bytes,0);
  }
});
