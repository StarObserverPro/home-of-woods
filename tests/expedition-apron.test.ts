import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createExpeditionLayout,expeditionCanStand} from '../src/world/forest-expedition.ts';
import {createExpeditionApron} from '../src/scene/expedition-apron.ts';
import {createExpeditionHorizonForest} from '../src/scene/expedition-horizon-forest.ts';
import {finishTerrain,terrainSteps} from '../src/scene/expedition-terrain.ts';
import {createExpeditionTerrainPrep} from '../src/scene/forest-expedition-scene.ts';
import {Resources} from '../src/scene/resources.ts';

test('the four non-playable slopes stitch to the real grid and have one triangle-accurate surface',()=>{
  for(const id of ['upper','mixed','lower'] as const){
    const current=createExpeditionLayout(id),owner=new Resources();
    try{
      const core=owner.own(finishTerrain(terrainSteps(current)));
      const mesh=new THREE.Mesh(core,owner.material('#828c60'));
      const apron=createExpeditionApron(owner,current,mesh);
      const soil=apron.group.getObjectByName('expedition-outer-slopes') as THREE.Mesh;
      assert.strictEqual(soil.material,mesh.material);
      for(const child of apron.group.children){
        assert.equal(child.castShadow,false);
        assert.equal(child.userData.expeditionPick,undefined);
      }
      const {minX,minZ,maxX,maxZ}=current.bounds,{columns,rows,step}=current.grid;
      const outer=soil.geometry,p=outer.attributes.position,index=outer.index!;
      const seams=new Set<number>();
      for(let i=0;i<p.count;i++){
        const x=p.getX(i),z=p.getZ(i);
        const beyond=Math.max(minX-x,x-maxX,minZ-z,z-maxZ);
        assert.ok(beyond>=0);
        if(beyond>0)continue;
        const inner=(z-minZ)/step*columns+(x-minX)/step;
        seams.add(inner);
        for(const name of ['position','normal','color','groundLandform']){
          const a=core.attributes[name],b=outer.attributes[name];
          for(let channel=0;channel<a.itemSize;channel++){
            assert.equal(a.getComponent(inner,channel),b.getComponent(i,channel));
          }
        }
      }
      assert.equal(seams.size,2*columns+2*rows-4);
      // The projected area counts a ring exactly once. No hidden surface
      // covers the central terrain or connects opposite ends of the stream.
      const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),q=new THREE.Vector3();
      let area=0;
      for(let i=0;i<index.count;i+=3){
        a.fromBufferAttribute(p,index.getX(i));b.fromBufferAttribute(p,index.getX(i+1));c.fromBufferAttribute(p,index.getX(i+2));
        q.copy(a).add(b).add(c).multiplyScalar(1/3);
        assert.ok(q.x<minX||q.x>maxX||q.z<minZ||q.z>maxZ);
        assert.ok(Math.abs(apron.heightAt(q.x,q.z)-q.y)<1e-6);
        const projected=b.sub(a).cross(c.sub(a)).y*.5;
        assert.ok(projected>0);area+=projected;
      }
      const {radius}=apron.stats();
      assert.equal(area,4*radius*radius-(maxX-minX)*(maxZ-minZ));
      assert.equal(expeditionCanStand(current,0,maxZ+1),false);
      const stream=current.water[0];
      for(const end of [stream.points[0],stream.points.at(-1)!]){
        assert.deepEqual(apron.waterAt(end.z),{x:end.x,y:end.y});
      }
      for(let z=-radius;z<=radius;z+=.25){
        if(z>minZ&&z<maxZ)continue;
        const water=apron.waterAt(z);
        assert.ok(apron.heightAt(water.x,z)<water.y);
        for(const side of [-1,1])assert.ok(apron.heightAt(water.x+stream.halfWidth*side,z)>water.y);
      }
    }finally{owner.dispose();}
  }
});

test('a warmed entrance transfers both the outer terrain and its stand to the same scene owner',()=>{
  const prep=createExpeditionTerrainPrep('lower'),owner=new Resources();
  try{
    while(!prep.step()){}
    const layout=prep.activate();
    let mounted=false;
    const core=prep.take(layout,(data,trees)=>{
      const apron=createExpeditionApron(owner,layout,undefined,data);
      const forest=createExpeditionHorizonForest(owner,layout,apron,trees);
      assert.equal(apron.stats().prewarmed,true);
      assert.strictEqual((apron.group.children[0] as THREE.Mesh).geometry,data.geometry);
      assert.equal(forest.userData.forest.prewarmed,true);
      assert.ok(forest.children.length);
      mounted=true;
    });
    assert.ok(mounted&&core);
    owner.own(core);
    assert.equal(prep.take(layout),null);
  }finally{prep.dispose();owner.dispose();}
});
