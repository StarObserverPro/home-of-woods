import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {createExpeditionVegetation,EXPEDITION_TREE_PROFILES} from '../src/scene/expedition-vegetation.ts';
import {createExpeditionLayout} from '../src/world/forest-expedition.ts';

test('layered expedition evergreens retain physical bounds, close each fan and shelter the upper wood',t=>{
  const vegetation=createExpeditionVegetation(),material=new THREE.MeshBasicMaterial();
  t.after(()=>{vegetation.dispose();material.dispose();});
  const trees=createExpeditionLayout('upper').trees;
  const directions=Array.from({length:12},(_,i)=>new THREE.Vector3(Math.cos(i*Math.PI/6),.31,Math.sin(i*Math.PI/6)).normalize());
  directions.push(new THREE.Vector3(0,1,0));
  for(const kind of ['spruce','fir'] as const)for(const variant of [0,1,2]){
    const spec=trees.find(s=>s.kind===kind&&s.variant===variant)!;
    const radius=spec.crownRadius/spec.height*10,start=EXPEDITION_TREE_PROFILES[kind].crownStart*10;
    let volume;
    for(const quality of ['near','mid','far'] as const){
      const tree=vegetation.createTree(spec,quality);
      const crown=(tree.getObjectByName('crown') as THREE.InstancedMesh).geometry;
      const p=crown.getAttribute('position'),c=crown.getAttribute('color');
      const {min,max}=crown.boundingBox!;
      const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-5);
      // The original nine-sided base defined both camera and sun volumes.
      close(min.y,start);close(max.y,10);close(max.z,radius);
      close(min.z,-Math.cos(Math.PI/9)*radius);
      close(max.x,Math.cos(Math.PI/18)*radius);close(min.x,-max.x);
      volume??=tree.userData.crownVolumes;
      assert.deepEqual(tree.userData.crownVolumes,volume);
      assert.ok(p.count/3<=(quality==='far'?150:210));

      const colors=new Set<number>(),edges=new Set<string>(),skirt=new Set<number>();
      for(let i=0;i<p.count;i++){
        const v=new THREE.Vector3().fromBufferAttribute(p,i);
        const reach=Math.hypot(v.x,v.z);
        assert.ok(reach<=radius+1e-5);
        if(reach>radius*.96&&v.y<start+.75)skirt.add(v.y);
        colors.add(new THREE.Color().fromBufferAttribute(c,i).getHex());
        const next=(i%3===2?i-2:i+1);
        const a=v.toArray().join(),b=new THREE.Vector3().fromBufferAttribute(p,next).toArray().join();
        assert.notEqual(a,b);
        if(!edges.delete(b+'>'+a))edges.add(a+'>'+b);
      }
      assert.equal(edges.size,0,'each front-facing edge has its opposite on the same closed fan');
      assert.ok(colors.size>28&&skirt.size>=4,'layered pigment and drooping branch tips survive simplification');

      const trunk=(tree.getObjectByName('trunk') as THREE.Mesh).geometry.getAttribute('position');
      const foliage=new THREE.Mesh(crown,material);
      let sampled=0;
      for(let i=0;i<trunk.count;i++){
        const point=new THREE.Vector3().fromBufferAttribute(trunk,i);
        if(point.y<start+.55)continue;
        for(const d of directions){
          const origin=point.clone().addScaledVector(d,16);
          const ray=new THREE.Raycaster(origin,d.clone().negate(),0,16-.001);
          assert.ok(ray.intersectObject(foliage).length>0,kind+' has an exposed branch tip');
        }
        sampled++;
      }
      assert.ok(sampled>0);
      vegetation.releaseGroup(tree);
    }
  }
});
