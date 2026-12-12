import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {clayFernLeaves,clayFernRachis,clayGrassTuft,clayGrassColorAt,clayShrub,clayShrubPostures} from '../src/scene/understory-clay-geometry.js';

test('grass blades form thick varied-height fans and stable regional color families',()=>{
  const grass=clayGrassTuft(),p=grass.getAttribute('position'),color=grass.getAttribute('color');
  const blades=grass.userData.clayPlant.blades,stride=p.count/blades,heights:number[]=[],feet=new Set<string>();
  for(let blade=0;blade<blades;blade++){
    let top=-Infinity;for(let i=blade*stride;i<(blade+1)*stride;i++){
      top=Math.max(top,p.getY(i));if(p.getY(i)===0)feet.add(p.getX(i).toFixed(3)+','+p.getZ(i).toFixed(3));
    }
    heights.push(top);
  }
  assert.ok(feet.size>=blades*2,'the tuft has a broad, planted root bed');
  assert.ok(Math.max(...heights)>.55&&Math.min(...heights)<.35,'leaf tips have several visible heights');
  assert.ok(new Set(Array.from({length:color.count},(_,i)=>`${color.getX(i).toFixed(3)}:${color.getY(i).toFixed(3)}:${color.getZ(i).toFixed(3)}`)).size>5,'root and tip colors differ');
  const palette=new Set<number>();for(let x=-80;x<=80;x+=10)palette.add(clayGrassColorAt(x,4,.5).getHex());
  assert.ok(palette.size>=3,'world-space grass patches do not all use one green');
  assert.deepEqual(clayGrassColorAt(14,20,.5).toArray(),clayGrassColorAt(14,20,.5).toArray());grass.dispose();
});

test('clay foliage has closed outward shells and finite smooth normals within its geometry budget',()=>{
  for(const [create,budget] of [[clayFernLeaves,108],[clayFernRachis,44],[clayGrassTuft,80],
    [clayShrub,280],[()=>clayShrub(1),280],[()=>clayShrub(2),280]] as const){
    const geometry=create(),position=geometry.getAttribute('position'),normal=geometry.getAttribute('normal'),index=geometry.index!;
    assert.ok(index.count/3<=budget,create.name);
    const links=new Map<string,{count:number;orientation:number}>(),neighbours=Array.from({length:position.count},()=>new Set<number>());
    const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
    for(let i=0;i<position.count;i++){
      a.fromBufferAttribute(position,i);b.fromBufferAttribute(normal,i);
      assert.ok([a.x,a.y,a.z,b.x,b.y,b.z].every(Number.isFinite),`${create.name} finite attributes`);
      assert.ok(Math.abs(b.length()-1)<2e-6,`${create.name} unit normals`);
    }
    for(let face=0;face<index.count;face+=3){
      const ids=[index.getX(face),index.getX(face+1),index.getX(face+2)];
      a.fromBufferAttribute(position,ids[0]);b.fromBufferAttribute(position,ids[1]);c.fromBufferAttribute(position,ids[2]);
      assert.ok(b.clone().sub(a).cross(c.clone().sub(a)).length()>1e-7,`${create.name} nondegenerate faces`);
      for(let edge=0;edge<3;edge++){
        const u=ids[edge],v=ids[(edge+1)%3],key=`${Math.min(u,v)}:${Math.max(u,v)}`;
        const record=links.get(key)??{count:0,orientation:0};record.count++;record.orientation+=u<v?1:-1;links.set(key,record);
        neighbours[u].add(v);neighbours[v].add(u);
      }
    }
    for(const edge of links.values()){
      assert.equal(edge.count,2,`${create.name} has no open or nonmanifold edge`);
      assert.equal(edge.orientation,0,`${create.name} adjacent faces agree on winding`);
    }
    // Each separate leaf or woody shoot must enclose positive volume, not only
    // a positive sum that could hide one inside-out blade behind another.
    const components=new Int32Array(position.count).fill(-1);let count=0;
    for(let root=0;root<position.count;root++)if(components[root]<0){
      const pending=[root];components[root]=count;
      while(pending.length){const vertex=pending.pop()!;for(const next of neighbours[vertex])if(components[next]<0){components[next]=count;pending.push(next);}}
      count++;
    }
    const volumes=new Float64Array(count);
    for(let face=0;face<index.count;face+=3){
      const first=index.getX(face);a.fromBufferAttribute(position,first);b.fromBufferAttribute(position,index.getX(face+1));c.fromBufferAttribute(position,index.getX(face+2));
      volumes[components[first]]+=a.dot(b.cross(c))/6;
    }
    for(const volume of volumes)assert.ok(volume>1e-7,`${create.name} encloses a visible thickness (${volume})`);
    const repeat=create();
    assert.deepEqual(repeat.getAttribute('position').array,position.array,'plant geometry is independent of runtime random streams');
    assert.deepEqual(repeat.index!.array,index.array);repeat.dispose();geometry.dispose();
  }
});

test('three shrub postures share planted roots and topology but have clearly different height and spread',()=>{
  const forms=[clayShrub(),clayShrub(1),clayShrub(2)],morph=clayShrubPostures();
  try{
    const base=forms[0].getAttribute('position'),rootHeight=forms[0].userData.clayPlant.rootHeight;
    for(const [variant,geometry] of forms.entries()){
      const positions=geometry.getAttribute('position');
      assert.deepEqual(geometry.index!.array,forms[0].index!.array,'all postures use the same closed topology');
      assert.equal(geometry.index!.count/3,264,'sparsity comes from authored growth, not extra leaves');
      for(let i=0;i<positions.count;i++){
        const point=new THREE.Vector3().fromBufferAttribute(positions,i);
        assert.ok(morph.boundingBox!.containsPoint(point),'bounds include every selected posture');
        assert.ok(point.distanceTo(morph.boundingSphere!.center)<=morph.boundingSphere!.radius+1e-6);
        if(base.getY(i)<=rootHeight)assert.deepEqual(point.toArray(),new THREE.Vector3().fromBufferAttribute(base,i).toArray(),'buried root ring stays fixed');
        if(variant)assert.deepEqual(point.toArray(),new THREE.Vector3().fromBufferAttribute(morph.morphAttributes.position[variant-1],i).toArray());
      }
    }
    const size=forms.map(form=>form.boundingBox!.getSize(new THREE.Vector3()));
    assert.ok(size[1].y>size[0].y*1.3,'upright shoots create a visibly taller tier');
    assert.ok(size[2].y<size[0].y*.85,'spreading shoots stay low');
    assert.ok(Math.max(size[2].x,size[2].z)>Math.max(size[0].x,size[0].z)*1.2,'spreading foliage opens a wider silhouette');
  }finally{forms.forEach(form=>form.dispose());morph.dispose();}
});

test('every fern leaflet starts on its own curved rachis and both parts use the same local frame',()=>{
  const leaves=clayFernLeaves(),rachis=clayFernRachis(),lp=leaves.getAttribute('position'),rp=rachis.getAttribute('position');
  const centers:THREE.Vector3[]=[];
  for(let ring=0;ring<rp.count;ring+=4){
    const center=new THREE.Vector3();for(let side=0;side<4;side++)center.add(new THREE.Vector3().fromBufferAttribute(rp,ring+side));centers.push(center.multiplyScalar(.25));
  }
  const root=new THREE.Vector3(),closest=new THREE.Vector3(),segment=new THREE.Line3();
  for(let leaf=0;leaf<lp.count;leaf+=8){
    root.fromBufferAttribute(lp,leaf);let distance=Infinity;
    for(let ring=1;ring<centers.length;ring++){
      segment.set(centers[ring-1],centers[ring]);segment.closestPointToPoint(root,true,closest);distance=Math.min(distance,root.distanceTo(closest));
    }
    assert.ok(distance<1e-6,`leaf root is attached to the curved stem (${distance})`);
  }
  assert.ok(centers.at(-1)!.y<centers[3].y,'the outer leaf axis arches and droops as one continuous structure');
  leaves.dispose();rachis.dispose();
});
