// node tools/prepare-merchant-donkey.mjs
// Work in the animal's bind pose, Y up, +Z towards the muzzle. Preserve the
// author's animation space, including the centimetre conversion on the rig.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {deinterleaveGeometry,mergeGeometries,mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {fitHarness} from './merchant-harness.mjs';

const source=new URL('../sources/quaternius/ultimate-animated-animals/Donkey.glb',import.meta.url);
const output=new URL('../public/assets/merchant/donkey.glb',import.meta.url);
const bytes=await readFile(source);
const sha=data=>createHash('sha256').update(data).digest('hex');
assert.equal(sha(bytes),'a18a95f8d282fe0dbb3b7a82fd1563588447849f9bf18bb96f6438a4a6b46b2f');
const {scene,animations}=await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer,'');
scene.updateMatrixWorld(true);
const original=scene.getObjectByName('Donkey'),parts=original.children;
const {skeleton,matrixWorld}=parts[0];
assert.ok(parts.every(p=>p.skeleton===skeleton&&p.matrixWorld.equals(matrixWorld)));
const inverse=matrixWorld.clone().invert();
const rig=new T.Skeleton(skeleton.bones,skeleton.boneInverses.map(m=>m.clone().multiply(inverse)));
const palette={
  Main:'#998e84',Main_Light:'#f0dec2',Hair:'#493935',Muzzle:'#c6a989',
  Hooves:'#433b38',Eye_Dark:'#291f20',Eye_White:'#fff6de',
};
const body=[],v=new T.Vector3();
// Replace the dark, flat nose patch with a pair of inset nostrils. Reuse
// its exact five border points per side so the new rim meets the muzzle.
function sculptNose(patch){
  const pos=patch.attributes.position,vertices=[],colors=[],indices=[],joints=[],weights=[];
  const head=rig.bones.findIndex(b=>b.name==='Head');
  const points=Array.from({length:pos.count},(_,i)=>new T.Vector3().fromBufferAttribute(pos,i));
  function add(p,color){
    vertices.push(...p.toArray());colors.push(...new T.Color(color).toArray());
    joints.push(head,0,0,0);weights.push(1,0,0,0);
  }
  for(const side of [-1,1]){
    const angle=p=>Math.atan2(p.y-2.688,side*p.x-.114);
    const border=points.filter((p,i)=>side*p.x>=-1e-5&&points.findIndex(q=>q.distanceToSquared(p)<1e-10)===i)
      .sort((a,b)=>angle(a)-angle(b));
    assert.equal(border.length,5);
    const base=vertices.length/3;
    const face=(a,b,c)=>indices.push(base+a,base+(side>0?b:c),base+(side>0?c:b));
    for(const p of border)add(p,palette.Muzzle);
    for(const [r,z,color] of [[1.24,2.988,'#bb9678'],[.98,2.993,'#6b4b3d'],[.76,2.95,'#30252a']]){
      for(let i=0;i<10;i++){
        const a=(i-4)*Math.PI/5,x=.042*r*Math.cos(a),y=.035*r*Math.sin(a);
        add(new T.Vector3(side*(.121+x),2.692+y+.36*x,z-.65*x-.18*y),color);
      }
    }
    for(let i=0;i<5;i++){
      const b=(i+1)%5,n=i*2+5;
      face(i,b,n+1);face(i,n+1,n);face(b,5+b*2,n+1);
    }
    for(let j=5;j<25;j+=10)for(let i=0;i<10;i++){
      const a=j+i,b=j+(i+1)%10;
      face(a,b,b+10);face(a,b+10,a+10);
    }
    for(let j=1;j<9;j++)face(25,25+j,26+j);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setAttribute('skinIndex',new T.Uint16BufferAttribute(joints,4));
  g.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
  g.setIndex(indices);g.computeVertexNormals();return g;
}
for(const part of parts){
  const name=part.material.name,inner=part.name==='Donkey_6';
  assert.ok(palette[name]);
  const geo=part.geometry.clone().applyMatrix4(matrixWorld);
  deinterleaveGeometry(geo);
  const {position,normal}=geo.attributes;
  const colors=[],base=new T.Color(inner?'#c88673':palette[name]);
  // Blend the facets across the coat, keeping a crisp change at each colour
  // boundary. Do not smooth together the two sides of an ear or the eyes.
  const coat=name==='Main'||name==='Main_Light';
  const key=i=>v.fromBufferAttribute(position,i).toArray().map(x=>x.toFixed(5)).join('/');
  const normals=new Map();
  if(coat)for(let i=0;i<position.count;i++){
    const k=key(i);
    if(!normals.has(k))normals.set(k,new T.Vector3());
    normals.get(k).add(v.fromBufferAttribute(normal,i));
  }
  for(let i=0;i<position.count;i++){
    const color=base.clone();
    if(coat){
      const avg=normals.get(key(i)).normalize();
      v.fromBufferAttribute(normal,i).lerp(avg,.64).normalize();
      normal.setXYZ(i,v.x,v.y,v.z);
      if(name==='Main'){
        const y=position.getY(i);
        color.lerp(new T.Color('#594843'),.75*(1-T.MathUtils.smoothstep(y,.2,1.28)));
        color.lerp(new T.Color('#514340'),T.MathUtils.smoothstep(y,3.73,3.94));
      }
    }
    if(name==='Hair'&&!inner){
      const {x,y,z}=v.fromBufferAttribute(position,i);
      if(z>2.4&&y>3.45){
        // Taper and sweep the flat-cut forelock off the forehead.
        position.setXYZ(i,.65*x+.034,y-.04-.03*Math.sign(x),z-.04-.012*Math.sign(x));
      }
    }
    if(coat||name==='Muzzle'){
      const {x,y,z}=v.fromBufferAttribute(position,i);
      if(z>2.7)position.setX(i,x*(1+.24*T.MathUtils.smoothstep(z,2.7,2.86)));
      // Open the existing fold between the lips so it survives at play scale.
      if(z>2.88&&z<2.909&&y<2.565){
        position.setY(i,y-.034);position.setZ(i,z+.027);
        color.set('#936452');
      }
      if(y<2.52&&z>2.75)position.setZ(i,z+.062);
    }
    if(name==='Eye_Dark'||name==='Eye_White'){
      // Retain the original inlaid eye and catchlight. Enlarge in the
      // tangent plane, not through the side of the face.
      const p=v.fromBufferAttribute(position,i),s=Math.sign(p.x);
      const tangent=new T.Vector3(-.53*s,0,.848);
      p.addScaledVector(tangent,.24*tangent.dot(p.clone().sub(new T.Vector3(s*.232,3.13,2.46))));
      const shine=name==='Eye_White';
      position.setXYZ(i,p.x+s*(shine?.011:.008),3.13+1.32*(p.y-3.13)-(shine?.006:0),p.z+(shine?.009:.006));
    }
    colors.push(...color.toArray());
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  body.push(name==='Muzzle'?sculptNose(geo):geo);
}
const harness=fitHarness(body);
const geometry=mergeVertices(mergeGeometries([...body,harness.geometry]),1e-6);
const skin=new T.SkinnedMesh(geometry,new T.MeshStandardMaterial({vertexColors:true,roughness:.82,metalness:0}));
skin.name='merchant-donkey';
skin.userData.shaftRims=harness.sockets.map(pair=>pair.map(p=>{
  for(let i=0;i<geometry.attributes.position.count;i++){
    if(v.fromBufferAttribute(geometry.attributes.position,i).distanceToSquared(p)<1e-12)return i;
  }
  throw new Error('Missing shaft ring on fitted harness');
}));
skin.bind(rig,new T.Matrix4());
skin.normalizeSkinWeights();
original.parent.add(skin);
original.removeFromParent();
const clips=['Idle','Walk'].map(name=>{
  const clip=animations.find(c=>c.name==='AnimalArmature|'+name);
  assert.ok(clip);clip.name=name.toLowerCase();return clip.optimize();
});
scene.userData={author:'Quaternius',pack:'Ultimate Animated Animal Pack (July 2021)',source:source.href.split('/').at(-1),
  license:'CC0-1.0',adaptation:'Warm grey coat, vertex colours, fitted harness, idle and walk only.'};
globalThis.FileReader??=class{
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend();}
};
const file=Buffer.from(await new GLTFExporter().parseAsync(scene,{binary:true,animations:clips,trs:true}));
const check=await new GLTFLoader().parseAsync(new Uint8Array(file).buffer,'');
const animal=check.scene.getObjectByName(skin.name);
const mixer=new T.AnimationMixer(check.scene);
mixer.clipAction(check.animations[0]).play();mixer.setTime(0);
check.scene.updateMatrixWorld(true);
const bounds=new T.Box3().setFromObject(animal,true);
assert.ok(Math.abs(bounds.min.y)<.02&&bounds.max.y>3.8&&bounds.max.y<4.25,JSON.stringify(bounds));
await writeFile(output,file);
console.log({bytes:file.length,sha256:sha(file),vertices:geometry.attributes.position.count,
  triangles:geometry.index.count/3,joints:rig.bones.length,bounds});
