import test from 'node:test';
import assert from 'node:assert/strict';
import type * as THREE from 'three';
import {createFrameChannelAudit} from '../src/scene/frame-channel-audit.ts';

test('counts actual submitted draws in disjoint channels, retains stage timing, restores renderer',()=>{
  const main={},shadow={},mirror={},other={};
  const geometry={userData:{treeSolidShadowVertexCount:3},hasAttribute:()=>true};
  const generic={userData:{},hasAttribute:()=>false};
  let target:object|null=null,t=0;
  const render={calls:0,triangles:0};
  const original=()=>{render.calls++;render.triangles+=7;t+=2;};
  const fixture={info:{render},getRenderTarget:()=>target,renderBufferDirect:original};
  const audit=createFrameChannelAudit(fixture as unknown as THREE.WebGLRenderer,main as THREE.Camera,shadow as THREE.Camera,mirror as THREE.WebGLRenderTarget,()=>t);
  const draw=(camera:object,g=generic)=>Reflect.apply(fixture.renderBufferDirect,fixture,[camera,null,g]);
  audit.beginUpdate();t+=3;audit.mark('actors');t+=4;audit.mark('forest');audit.endUpdate(true);
  audit.beginDraw();draw(main);draw(shadow,geometry);draw(shadow);target=mirror;draw(other);target=null;draw(other);audit.endDraw();
  const a=audit.stats()!;
  assert.deepEqual(a.updateMs,{actors:3,forest:4});
  assert.deepEqual(a.residual,{calls:0,triangles:0});
  assert.equal(a.drawWallMs,10);
  for(const c of Object.values(a.channels))assert.deepEqual(c,{calls:1,triangles:7,submitMs:2});
  audit.dispose();assert.equal(fixture.renderBufferDirect,original);
});
