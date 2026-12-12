import assert from 'node:assert/strict';
import test from 'node:test';
import {PerspectiveCamera,Vector3} from 'three';
import {FORESTRY} from '../src/content/forestry.ts';
import {makeColliders,makeTrees} from '../src/world/layout.ts';
import {heightAt} from '../src/world/surface.ts';
import {CLOSED_ACCESS} from '../src/world/regions.ts';
import {fellingSpaceIsClear,fellingStandCandidates} from '../src/world/tree-felling-space.ts';
import {forestryFraming} from '../src/scene/forestry-framing.ts';
import {onStem} from '../src/scene/forestry-trim.ts';
import {clearCameraDistance} from '../src/scene/camera-clearance.ts';

test('hillside felling keeps the worker and all three pickup points visible around the HUD',()=>{
  const trees=makeTrees(),blockers=makeColliders(trees);
  const tree=trees.find(t=>t.id==='camp-regeneration:camp-edge:8')!;
  const stand=fellingStandCandidates(tree,.74).find(p=>fellingSpaceIsClear(tree,p,blockers,CLOSED_ACCESS))!;
  const length=Math.hypot(tree.x-stand.x,tree.z-stand.z);
  const dir={x:(tree.x-stand.x)/length,z:(tree.z-stand.z)/length};
  const axis=Math.atan2(-dir.x,-dir.z);
  const along=forestryFraming(tree,dir,stand,axis,0,844,390,false);
  const across=forestryFraming(tree,dir,stand,axis+Math.PI*.5,0,844,390,false);
  assert.ok(along.elevation>across.elevation,'look down a little more when the tree falls away');
  for(const [w,h] of [[320,720],[390,844],[844,390],[848,508],[1040,708],[1440,900]])for(const finished of [false,true]){
    for(let i=0;i<8;i++){
      const yaw=axis+i*Math.PI/4;
      const {target,elevation,distance,zoom,offsetX,offsetY}=forestryFraming(tree,dir,stand,yaw,0,w,h,finished);
      const camera=new PerspectiveCamera(40,w/h,.1,3200);
      camera.position.setFromSphericalCoords(distance,Math.PI/2-elevation,yaw).add(target);
      camera.zoom=zoom;camera.lookAt(target);camera.setViewOffset(w,h,offsetX,offsetY,w,h);
      camera.updateMatrixWorld();
      assert.ok(clearCameraDistance(target,camera.position,heightAt)>distance-.01,'hill does not contract the boom');
      const samples=Object.values(FORESTRY.pileOffsets).map(d=>({...onStem(tree,dir,d),lift:.14}));
      samples.push({...stand,lift:0},{...stand,lift:2.3});
      if(!finished)for(const sign of [-1,1]){
        const p=onStem(tree,dir,1,1.3*sign);
        samples.push({...p,lift:0},{...p,lift:2.3});
      }
      for(const point of samples){
        const p=new Vector3(point.x,heightAt(point.x,point.z)+point.lift,point.z).project(camera);
        const x=(p.x+1)*w/2,y=(1-p.y)*h/2;
        assert.ok(x>0&&x<w&&y>0&&y<h);
        if(w<h)assert.ok(finished?y>h*.46:y<h*.7,'clear of the stump card and action strip');
        else if(finished)assert.ok(x<w-420,'left of the upper-right stump card');
        else if(h<=520)assert.ok(x>276,'right of the work strip on a landscape phone');
      }
    }
  }
});
