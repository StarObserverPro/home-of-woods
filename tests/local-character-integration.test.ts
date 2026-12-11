import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {buildExpeditionActor} from '../src/scene/expedition-actor.ts';
import {Resources} from '../src/scene/resources.ts';
import {parseGeometryFile} from './glb-fixtures.ts';
import {localCharacterGLTF} from './local-character-fixture.ts';

test('the real local worker and carried wood turn together without snapping to the input heading',async()=>{
  const [player,motions,j01]=await Promise.all([
    parseGeometryFile('public/assets/characters/player.glb'),
    parseGeometryFile('public/assets/characters/motions.glb'),localCharacterGLTF(),
  ]);
  const owner=new Resources(),decoration={...motions,scene:new THREE.Group()};
  const [fieldPack,fieldScarf]=await Promise.all([parseGeometryFile('public/assets/characters/field-pack.glb'),parseGeometryFile('public/assets/characters/field-scarf.glb')]);
  const actor=buildExpeditionActor(owner,{player,motions,j01,mushrooms:decoration,branches:decoration,fieldPack,fieldScarf});
  try{
    assert.equal(actor.stats().model,'J01 林工');
    assert.ok(actor.stats().local?.stride,'the real signed locomotion bundle is active');
    const native=actor.root.getObjectByName('J01 林工')!;
    const bundle=actor.root.getObjectByName('carried-wood-bundle')!;
    const frame={x:0,y:0,z:0,facing:0,speed:0,gathering:null,carryingWood:true,groundAt:()=>0};
    actor.update(frame,1/60);
    const modelBefore=native.getWorldQuaternion(new THREE.Quaternion());
    const woodBefore=bundle.getWorldQuaternion(new THREE.Quaternion());
    actor.update({...frame,facing:Math.PI/2},1/60);
    const modelDelta=native.getWorldQuaternion(new THREE.Quaternion()).multiply(modelBefore.invert());
    const woodDelta=bundle.getWorldQuaternion(new THREE.Quaternion()).multiply(woodBefore.invert());
    const angle=modelDelta.angleTo(new THREE.Quaternion());
    assert.ok(angle>.05&&angle<.4,`a 90-degree input turns the visible body gradually, got ${angle}`);
    assert.ok(modelDelta.angleTo(woodDelta)<1e-6,'the carried prop follows the same visible turn');
    const log=bundle.children[0] as THREE.Mesh<THREE.CylinderGeometry>;
    const {height,radiusTop,radiusBottom}=log.geometry.parameters;
    for(let i=0;i<60;i++){
      actor.update({...frame,facing:Math.PI/2},1/60);
      for(const side of ['l','r'] as const){
        const p=log.worldToLocal(actor.palm(side,new THREE.Vector3())!);
        const radius=THREE.MathUtils.lerp(radiusBottom,radiusTop,.5+p.y/height);
        assert.ok(Math.abs(p.y)<height/2&&Math.abs(Math.hypot(p.x,p.z)-radius)<.025,
          'both palms stay at the lower log surface throughout the turn');
      }
    }
    assert.ok(Math.abs(actor.root.rotation.y-Math.PI/2)<1e-5,'the turn reaches the requested heading');
  }finally{actor.dispose();owner.dispose();}
});
