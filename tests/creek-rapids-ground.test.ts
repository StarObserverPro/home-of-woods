import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {WORLD} from '../src/content/world.ts';
import {heightAt} from '../src/world/surface.ts';
import {Resources} from '../src/scene/resources.ts';
import {createCreekRapids,RAPID_ROCKS,stoneWaterline} from '../src/scene/creek-rapids.ts';
import {clipCreekFoam} from '../src/scene/creek-wet-region.ts';

function fixture(){
  const resources=new Resources(),rapids=createCreekRapids(resources);
  const rocks=rapids.group.getObjectByName('nine-existing-rapid-stones') as THREE.InstancedMesh;
  const foam=rapids.group.getObjectByName('waterline-collars-and-lee-foam') as THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>;
  const drops=rapids.group.getObjectByName('rock-shoulder-spray') as THREE.InstancedMesh;
  return {resources,rapids,rocks,foam,drops};
}

function transformedTriangles(geometry:THREE.BufferGeometry,matrix:THREE.Matrix4){
  const position=geometry.getAttribute('position'),index=geometry.index,triangles:THREE.Vector3[][]=[];
  for(let i=0;i<(index?.count??position.count);i+=3)triangles.push([0,1,2].map(j=>
    new THREE.Vector3().fromBufferAttribute(position,index?index.getX(i+j):i+j).applyMatrix4(matrix)));
  return triangles;
}

test('shared river rocks keep their layout, bury their complete foot, and retain an ordered star-shaped waterline after seating',t=>{
  const {resources,rocks}=fixture();t.after(()=>resources.dispose());
  assert.equal(rocks.geometry.userData.rock.kind,'river');
  assert.equal(rocks.geometry.userData.rock.triangles,320);
  assert.ok(rocks.geometry.hasAttribute('color'));
  assert.equal(rocks.castShadow,true,'river stones cast onto the real bed and surrounding solid receivers');
  assert.equal(rocks.receiveShadow,true);
  assert.equal((rocks.material as THREE.Material).userData.groundSurface.kind,'stone');
  const matrix=new THREE.Matrix4(),reference=new THREE.Object3D(),point=new THREE.Vector3();let lowered=0;
  for(let i=0;i<rocks.count;i++){
    rocks.getMatrixAt(i,matrix);const rock=RAPID_ROCKS[i];
    reference.position.set(rock.x,WORLD.waterY-.15,rock.z);reference.rotation.set(.2,rock.yaw,.1);
    reference.scale.set(rock.width,rock.height,rock.length);reference.updateMatrix();
    for(let element=0;element<16;element++)if(element!==13)assert.ok(Math.abs(matrix.elements[element]-reference.matrix.elements[element])<3e-6,'seating changes only the vertical position');
    assert.ok(matrix.elements[13]<=WORLD.waterY-.15+1e-6);
    if(matrix.elements[13]<WORLD.waterY-.16)lowered++;
    const triangles=transformedTriangles(rocks.geometry,matrix),ys=triangles.flatMap(triangle=>triangle.map(p=>p.y));
    const bottom=Math.min(...ys),foot=bottom+(Math.max(...ys)-bottom)*.12;
    for(const[a,b,c]of triangles)for(let u=0;u<=6;u++)for(let v=0;v<=6-u;v++){
      point.copy(a).multiplyScalar(1-(u+v)/6).addScaledVector(b,u/6).addScaledVector(c,v/6);
      if(point.y<=foot)assert.ok(point.y-heightAt(point.x,point.z)<=-.035+2e-5,'the whole foot, including face interiors, stays embedded');
    }
    for(const waterOffset of [-.045,-.0225,0,.0225,.045]){
      const shifted=matrix.clone();shifted.elements[13]-=waterOffset;
      const profile=stoneWaterline(rocks.geometry,shifted);
      assert.ok(profile.length>=3,'these partially submerged rocks retain a real waterline');
      const edges:{a:THREE.Vector3;b:THREE.Vector3}[]=[];
      for(const triangle of transformedTriangles(rocks.geometry,shifted)){
        const hits:THREE.Vector3[]=[];
        for(let side=0;side<3;side++){
          const a=triangle[side],b=triangle[(side+1)%3],da=a.y-WORLD.waterY,db=b.y-WORLD.waterY;
          if(da*db<0)hits.push(a.clone().lerp(b,da/(da-db)));
        }
        if(hits.length===2)edges.push({a:hits[0],b:hits[1]});
      }
      const center=profile.reduce((sum,p)=>({x:sum.x+p.x/profile.length,z:sum.z+p.z/profile.length}),{x:0,z:0});
      for(let j=0;j<profile.length;j++){
        const a=profile[j],b=profile[(j+1)%profile.length];
        const near=(p:{x:number;z:number},q:{x:number;z:number})=>Math.hypot(p.x-q.x,p.z-q.z)<1e-6;
        assert.ok(edges.some(edge=>(near(a,edge.a)&&near(b,edge.b))||(near(a,edge.b)&&near(b,edge.a))), 'angle sorting follows a real triangle/plane segment, including concave corners');
        assert.ok((b.x-a.x)*(center.z-a.z)-(b.z-a.z)*(center.x-a.x)>=-1e-8,'the emitter origin remains inside the star-shaped kernel');
      }
    }
  }
  assert.ok(lowered>0,'the fixture exposes the old floating rock placement');
});

test('foam is clipped through actual dry interiors and carries the same bed plane as the visible water',t=>{
  const {resources,foam}=fixture();t.after(()=>resources.dispose());
  const p=foam.geometry.getAttribute('position'),d=foam.geometry.getAttribute('streamDepth'),gradient=foam.geometry.getAttribute('streamDepthGradient'),index=foam.geometry.index!;
  assert.ok(index.count/3>2000&&index.count/3<12000,'the cropped rapid patches remain a bounded visible batch');
  assert.ok(Array.from(gradient.array).every(Number.isFinite));
  for(let i=0;i<index.count;i+=3){
    const ids=[index.getX(i),index.getX(i+1),index.getX(i+2)];
    const [a,b,c]=ids.map(id=>new THREE.Vector3().fromBufferAttribute(p,id));
    assert.ok((b.z-a.z)*(c.x-a.x)-(b.x-a.x)*(c.z-a.z)>1e-8,'cropping does not emit folded or collapsed faces');
    for(let u=0;u<=4;u++)for(let v=0;v<=4-u;v++){
      const weights=[1-(u+v)/4,u/4,v/4],x=ids.reduce((sum,id,j)=>sum+p.getX(id)*weights[j],0),z=ids.reduce((sum,id,j)=>sum+p.getZ(id)*weights[j],0);
      const depth=WORLD.waterY-heightAt(x,z),interpolated=ids.reduce((sum,id,j)=>sum+d.getX(id)*weights[j],0);
      assert.ok(depth>=.03-3e-5,'an entire visible foam triangle must stay over the submerged bed');
      assert.ok(Math.abs(depth-interpolated)<3e-5,'the rasterized depth is the actual bed plane, not an interpolation across a dry crease');
    }
  }
  // All three corners are submerged, but the real gravel bar rises inside this
  // triangle. A vertex-only mask would leave floating whitewater over its centre.
  const triangle=[{x:12.57,z:45},{x:4.476363636363635,z:55},{x:5.118181818181817,z:56}];
  assert.ok(triangle.every(p=>heightAt(p.x,p.z)<WORLD.waterY-.03));
  const dry={x:6.820681818181817,z:53};assert.ok(heightAt(dry.x,dry.z)>WORLD.waterY+.1);
  const pieces=clipCreekFoam(triangle,(a,b,t)=>({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t}));
  let area=0;
  for(const piece of pieces)for(let j=1;j<piece.vertices.length-1;j++){
    const [a,b,c]=[piece.vertices[0],piece.vertices[j],piece.vertices[j+1]];
    const cross=(p:{x:number;z:number},q:{x:number;z:number},r:{x:number;z:number})=>(q.x-p.x)*(r.z-p.z)-(q.z-p.z)*(r.x-p.x);
    const signed=cross(a,b,c);area+=Math.abs(signed)/2;
    if(Math.abs(signed)>1e-9)assert.ok([cross(a,b,dry),cross(b,c,dry),cross(c,a,dry)].some(v=>Math.sign(signed)*v< -1e-8),'the known dry interior is removed from the actual polygon coverage');
  }
  assert.ok(area>0&&area<7,'clipping keeps the wet parts while cutting the real dry intrusion');
});

test('every submitted droplet body stays over submerged terrain through complete lifetimes',t=>{
  const {resources,rapids,drops}=fixture();t.after(()=>resources.dispose());
  assert.ok(drops.count>0&&drops.count<rapids.stats().sprayCapacity,'the real dry bar suppresses unsuitable emitters instead of hiding zero-scale instances');
  const matrix=new THREE.Matrix4(),point=new THREE.Vector3(),vertices=drops.geometry.getAttribute('position');
  for(let frame=0;frame<=96;frame++){
    rapids.update(frame/48,1);
    for(let i=0;i<drops.count;i++){
      drops.getMatrixAt(i,matrix);
      for(let j=0;j<vertices.count;j++){
        point.fromBufferAttribute(vertices,j).applyMatrix4(matrix);
        const bed=heightAt(point.x,point.z);
        assert.ok(bed<=WORLD.waterY-.03+3e-5,'the complete moving drop remains inside the wet footprint');
        assert.ok(point.y>bed,'no part of the water drop intersects the solid bed');
      }
    }
  }
});
