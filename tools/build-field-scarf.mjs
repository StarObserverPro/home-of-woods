import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';

globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend();}
};

/** Original linen neckerchief, authored in the KayKit chest attachment frame.
 * +Y is up, +Z is the front of the wearer. This is a thin solid fabric shell:
 * the collar flares onto the shoulders and two folded ends overlap at the tie.
 * The small tie is a folded cloth strip, rather than a spherical ornament.
 * The shell is 0.006 local units thick. Only the concealed roots of the ends
 * intentionally meet the collar and the overfold; the hanging faces separate.
 */
const thickness=.006;
const linen=new THREE.Color('#d9c7a1'),hem=new THREE.Color('#bfa77e');
const fabric=new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.91,metalness:0});
fabric.name='matte-warm-linen';
const root=new THREE.Group();root.name='field-scarf';
root.userData={author:'Home of Woods',origin:'project-original',frame:'+Y up; +Z wearer front; chest local',shellThickness:thickness};
const reports=[];

function sheet(name,points,quads,edgeShade){
  const normals=points.map(()=>new THREE.Vector3());
  const edges=new Map();
  const edgeKey=(a,b)=>a<b?`${a}:${b}`:`${b}:${a}`;
  for(const face of quads){
    const [a,b,c]=face;
    const normal=new THREE.Vector3().crossVectors(points[b].clone().sub(points[a]),points[c].clone().sub(points[a]));
    assert.ok(normal.lengthSq()>1e-16,name+' has a nondegenerate cloth panel');
    for(const vertex of face)normals[vertex].add(normal);
    for(let i=0;i<face.length;i++){
      const a=face[i],b=face[(i+1)%face.length],key=edgeKey(a,b);
      if(edges.has(key))edges.get(key).uses++;else edges.set(key,{a,b,uses:1});
    }
  }
  normals.forEach(normal=>normal.normalize());
  const count=points.length;
  const vertices=[...points.map((p,i)=>p.clone().addScaledVector(normals[i],thickness/2)),
    ...points.map((p,i)=>p.clone().addScaledVector(normals[i],-thickness/2))];
  const faces=[];
  for(const face of quads){faces.push(face);faces.push([...face].reverse().map(i=>i+count));}
  for(const {a,b,uses} of edges.values()){
    assert.ok(uses<=2,name+' is a single cloth surface');
    if(uses===1)faces.push([b,a,a+count,b+count]);
  }
  const indices=[];
  for(const face of faces)for(let i=1;i<face.length-1;i++)indices.push(face[0],face[i],face[i+1]);
  const closedEdges=new Map();let volume=0;
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2];
    const area=new THREE.Vector3().crossVectors(vertices[b].clone().sub(vertices[a]),vertices[c].clone().sub(vertices[a])).length();
    assert.ok(area>1e-10,name+' has no zero-area triangles');
    volume+=vertices[a].dot(new THREE.Vector3().crossVectors(vertices[b],vertices[c]))/6;
    for(const [v,w] of [[a,b],[b,c],[c,a]]){
      const key=edgeKey(v,w);closedEdges.set(key,(closedEdges.get(key)??0)+1);
    }
  }
  assert.ok([...closedEdges.values()].every(uses=>uses===2),name+' shell is closed');
  assert.ok(volume>0,name+' shell faces outwards');
  const positions=vertices.flatMap(point=>point.toArray());
  assert.ok(positions.every(Number.isFinite));
  const colors=vertices.flatMap((_,i)=>{
    const color=linen.clone().lerp(hem,edgeShade(i%count)).multiplyScalar(i<count?1:.92);
    return color.toArray();
  });
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();geometry.computeBoundingBox();
  const mesh=new THREE.Mesh(geometry,fabric);mesh.name=name;mesh.castShadow=mesh.receiveShadow=true;
  mesh.userData={shellThickness:thickness,construction:'solidified folded cloth surface'};
  root.add(mesh);
  reports.push({name,vertices:vertices.length,triangles:indices.length/3,volume,bounds:{min:geometry.boundingBox.min.toArray(),max:geometry.boundingBox.max.toArray()}});
  return mesh;
}

// One continuous flared wrap. Front is gently lowered; the broad face has a
// shallow fold ridge, and both sewn edges have a readable rolled allowance.
{
  const around=28,across=5,points=[],quads=[];
  for(let row=0;row<across;row++){
    const t=row/(across-1),ridge=Math.sin(t*Math.PI)*.009;
    for(let i=0;i<around;i++){
      const theta=i/around*Math.PI*2,c=Math.cos(theta),s=Math.sin(theta);
      const rx=THREE.MathUtils.lerp(.196,.271,t)+ridge;
      const rz=THREE.MathUtils.lerp(.165,.273,t)+ridge;
      const wrinkle=.003*Math.sin(theta*5+.3)*Math.sin(t*Math.PI);
      points.push(new THREE.Vector3((rx+wrinkle)*s,
        THREE.MathUtils.lerp(.249,.144,t)-(.032+.011*t)*c,
        (rz+wrinkle)*c+.014));
    }
  }
  for(let row=0;row<across-1;row++)for(let i=0;i<around;i++){
    const next=(i+1)%around,a=row*around+i,b=row*around+next;
    quads.push([a,a+around,b+around,b]);
  }
  sheet('field-scarf-wrap',points,quads,i=>{
    const row=Math.floor(i/around);return row===0||row===across-1?.46:row===2?.06:.02;
  });
}

// Cross-sections preserve generous flat cloth planes. Each end has a soft
// longitudinal fold, an angled hem and a different length, avoiding a cone.
function tail(name,rows){
  const uValues=[-1,-.89,-.46,0,.43,.89,1],points=[],quads=[];
  for(let row=0;row<rows.length;row++){
    const [x,y,z,width,twist,bias]=rows[row];
    for(const u of uValues){
      const last=row===rows.length-1;
      const crease=(1-Math.abs(u))*.013-Math.max(0,-u)*.004;
      points.push(new THREE.Vector3(x+u*width/2,y+(last?u*.017:0)+Math.abs(u)*bias,z+crease+u*twist));
    }
  }
  for(let row=0;row<rows.length-1;row++)for(let col=0;col<uValues.length-1;col++){
    const a=row*uValues.length+col;
    quads.push([a,a+uValues.length,a+uValues.length+1,a+1]);
  }
  return sheet(name,points,quads,i=>{
    const row=Math.floor(i/uValues.length),col=i%uValues.length;
    return col===0||col===uValues.length-1||row===rows.length-1?.6:col===2?.15:0;
  });
}
tail('scarf-tail-left',[
  [-.030,.105,.282,.073,.001,0],[-.041,.078,.338,.100,-.004,0],
  [-.059,.010,.355,.119,-.010,.002],[-.073,-.080,.354,.112,-.006,.003],
  [-.056,-.178,.339,.080,.005,.003],
]);
tail('scarf-tail-right',[
  [.021,.108,.290,.063,.001,0],[.038,.077,.359,.084,.003,0],
  [.071,.018,.375,.101,.007,.002],[.101,-.047,.368,.089,.012,.003],
  [.087,-.119,.347,.065,.015,.003],
]);

// A short overfold cinches the two roots. It is a flattened bent ribbon with
// visible breadth and a creased lip, not a ball-shaped knot.
{
  const points=[],quads=[],cols=7,rows=4;
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
    const u=c/(cols-1)*2-1,v=r/(rows-1);
    points.push(new THREE.Vector3(u*.058-.006,
      .133-v*.070+u*.006,
      .254+v*.092+(1-u*u)*.012+Math.sin(v*Math.PI)*.004));
  }
  for(let r=0;r<rows-1;r++)for(let c=0;c<cols-1;c++){
    const a=r*cols+c;quads.push([a,a+cols,a+cols+1,a+1]);
  }
  sheet('scarf-fold-overlap',points,quads,i=>Math.floor(i/cols)===0||Math.floor(i/cols)===rows-1?.45:.06);
}

const triangles=reports.reduce((sum,part)=>sum+part.triangles,0);
assert.ok(triangles<=1600);
assert.equal(root.children.length,4);
const bounds=new THREE.Box3().setFromObject(root);
assert.ok(bounds.max.z<.4&&bounds.min.y>-.22&&bounds.max.y<.31);
const output=new URL('../public/assets/characters/field-scarf.glb',import.meta.url);
await mkdir(new URL('.',output),{recursive:true});
const binary=await new GLTFExporter().parseAsync(root,{binary:true});
await writeFile(output,Buffer.from(binary));
console.log(JSON.stringify({file:'public/assets/characters/field-scarf.glb',bytes:binary.byteLength,triangles,
  materials:1,parts:reports,bounds:{min:bounds.min.toArray(),max:bounds.max.toArray()}},null,2));
