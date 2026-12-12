import * as THREE from 'three';
import {clamp,mix,random,smooth} from '../world/horizon.js';

// The authored skyline anchors the landmarks. All carving below it is in the
// local footprint, so that even a wide, distant range has a readable silhouette.
function crest(spec,x){
 const spine=spec.spine;
 let i=1;
 while(i<spine.length-1&&spine[i][0]<x)i++;
 const a=spine[i-1],b=spine[i],t=clamp((x-a[0])/(b[0]-a[0]),0,1);
 return {z:mix(a[1],b[1],t),h:mix(a[2],b[2],t)};
}

function lattice(x,z,seed){
 let n=Math.imul(x,1597334677)^Math.imul(z,3812015801)^seed;
 n=Math.imul(n^(n>>>16),2246822519);
 return (n^(n>>>13))/2147483648;
}

function noise(x,z,seed){
 const i=Math.floor(x),j=Math.floor(z),u=smooth(0,1,x-i),v=smooth(0,1,z-j);
 return mix(mix(lattice(i,j,seed),lattice(i+1,j,seed),u),
            mix(lattice(i,j+1,seed),lattice(i+1,j+1,seed),u),v);
}

// Unequally spaced cirques feed winding ice tongues. A tributary has its own
// head and width but shares a point on the main channel at its lower end.
function catchments(spec){
 const rnd=random(spec.seed),basins=[];
 for(let x=-.69+rnd()*.09;x<.73;){
  const width=.105+.12*rnd(),ridge=crest(spec,x);
  const branches=[];
  const count=1+Math.floor(rnd()*3);
  for(let i=0;i<count;i++){
   const join=.34+.35*rnd();
   branches.push({join,start:join-.16-rnd()*.22,reach:(i%2?1:-1)*(.76+.8*rnd()),size:.13+.17*rnd()});
  }
  basins.push({x,z:ridge.z-.015,width,drift:.35*x+.33*(rnd()-.5),
    bend:.07*(rnd()-.5),depth:(.10+.11*rnd())*ridge.h,branches});
  x+=width*(1.42+.76*rnd());
 }
 return basins;
}

function relief(spec,basins,x,z){
 const seed=spec.seed;
 const warp=noise(x*4,z*3,seed);
 const axis=x-clamp(z,0,1)*(.21*x+.13*warp);
 const ridge=crest(spec,axis);
 const front=z-ridge.z;
 const t=Math.abs(front)/(front>0?1-ridge.z:1+ridge.z);
 const medium=noise(axis*13,z*7,seed+1),fine=noise(axis*29,z*19,seed+2);
 const foot=clamp(1-t*(1+.19*warp+.07*medium),0,1);
 let h=ridge.h*Math.pow(foot,front>0?1.38:1.16);
 let cut=0,ice=0,shoulder=0;
 for(const basin of basins){
  const s=z-basin.z;
  if(s<=0||s>=.94)continue;
  const flow=basin.x+basin.drift*s+basin.bend*Math.sin(7*s)+.018*medium;
  const dx=(x-flow)/basin.width;
  if(Math.abs(dx)>2.4)continue;
  const u=Math.abs(dx);
  const head=smooth(0,.19,s),tail=1-smooth(.36,.92,s);
  const bowl=(1-smooth(.14,1,u))*(1-smooth(.19,.46,s));
  const tongue=(1-smooth(.03,.49,u))*tail;
  let channel=Math.max(bowl,tongue*.67)*head;
  for(const branch of basin.branches){
   if(s<=branch.start||s>branch.join)continue;
   const v=(branch.join-s)/(branch.join-branch.start);
   const distance=Math.abs(dx-v*branch.reach);
   const stream=(1-smooth(0,branch.size,distance))*(1-smooth(.68,1,v));
   channel=Math.max(channel,stream*.47*head);
  }
  cut=Math.max(cut,basin.depth*channel);
  ice=Math.max(ice,channel);
  const rim=1-smooth(0,.62,Math.abs(u-.92));
  shoulder=Math.max(shoulder,rim*basin.depth*.55*head*tail);
 }
 const flank=smooth(.06,.38,t)*(1-smooth(.5,.94,t));
 h+=shoulder-cut+(.047*medium+.021*fine)*(.42+flank)*(.3+ridge.h);
 // Broken talus fans disappear into the existing terrain before the perimeter.
 const edge=1-smooth(.72,1,Math.max(Math.abs(x),Math.abs(z)));
 const height=spec.baseY+spec.height*Math.max(0,h)*edge;
 return {height,ice,strata:warp+.32*medium};
}

export function massHeight(spec,nx,nz){
 return relief(spec,catchments(spec),nx,nz).height;
}

export function mountainLayout(spec){
 const [sx,sz]=spec.segments;
 return {vertices:(sx+1)*(sz+1)+1,faces:2*(sx*sz+sx+sz)};
}

// Derive the entire topology from the binary32 heights. Following the gentler
// diagonal through each saddle avoids a visible grid. Both paths use this rule,
// so a bake needs neither an index stream nor duplicated flat normals.
function mountainIndices(spec,positions){
 const [sx,sz]=spec.segments;
 const indices=new Uint16Array(3*mountainLayout(spec).faces);
 const height=i=>positions[3*i+1];
 let n=0;
 function triangle(a,b,c){indices[n++]=a;indices[n++]=b;indices[n++]=c;}
 for(let j=0;j<sz;j++)for(let i=0;i<sx;i++){
  const a=j*(sx+1)+i,b=a+1,c=a+sx+1,d=c+1;
  if(Math.abs(height(a)-height(d))<Math.abs(height(b)-height(c))){
   triangle(a,c,d);triangle(a,d,b);
  }else{
   triangle(a,c,b);triangle(b,c,d);
  }
 }
 const perimeter=[];
 for(let i=0;i<sx;i++)perimeter.push(i);
 for(let j=0;j<sz;j++)perimeter.push(j*(sx+1)+sx);
 for(let i=sx;i>0;i--)perimeter.push(sz*(sx+1)+i);
 for(let j=sz;j>0;j--)perimeter.push(j*(sx+1));
 const bottom=positions.length/3-1;
 for(let i=0;i<perimeter.length;i++)triangle(perimeter[i],perimeter[(i+1)%perimeter.length],bottom);
 return indices;
}

export function buildMountainSurface(spec){
 const [sx,sz]=spec.segments,layout=mountainLayout(spec);
 const positions=new Float32Array(3*layout.vertices),samples=[];
 const basins=catchments(spec),rnd=random(spec.seed+571);
 for(let j=0;j<=sz;j++)for(let i=0;i<=sx;i++){
  const nx=(i+(i>0&&i<sx ? .42*(rnd()-.5) : 0))/sx*2-1;
  const nz=(j+(j>0&&j<sz ? .42*(rnd()-.5) : 0))/sz*2-1;
  const sample=relief(spec,basins,nx,nz),offset=samples.length*3;
  samples.push(sample);
  positions[offset]=spec.center[0]+nx*spec.radius[0];
  positions[offset+1]=sample.height;
  positions[offset+2]=spec.center[1]+nz*spec.radius[1];
 }
 positions.set([spec.center[0],-65,spec.center[1]],samples.length*3);
 samples.push({height:-65,ice:0,strata:0});
 const indices=mountainIndices(spec,positions),faces=new Uint32Array(layout.faces);
 const indexed=new THREE.BufferGeometry();
 indexed.setAttribute('position',new THREE.BufferAttribute(positions,3));
 indexed.setIndex(new THREE.BufferAttribute(indices,1));
 indexed.computeVertexNormals();
 const slope=indexed.getAttribute('normal');
 const p=new THREE.Vector3(),q=new THREE.Vector3(),r=new THREE.Vector3(),n=new THREE.Vector3();
 const rock=new THREE.Color('#556477'),ledge=new THREE.Color('#938a80');
 const snow=new THREE.Color('#fffaf3'),ice=new THREE.Color('#93c3d9'),fir=new THREE.Color('#3b5454');
 const c=new THREE.Color(),frost=new THREE.Color();
 // Accumulation depends on the local face AND surrounding slope. Hard lips
 // keep the low-poly silhouette of rock outcrops against the snowfields.
 for(let i=0;i<indices.length;i+=3){
  const a=indices[i],b=indices[i+1],d=indices[i+2];
  const u=samples[a],v=samples[b],w=samples[d];
  const h=((u.height+v.height+w.height)/3-spec.baseY)/spec.height;
  p.fromArray(positions,a*3);q.fromArray(positions,b*3);r.fromArray(positions,d*3);
  THREE.Triangle.getNormal(p,q,r,n);
  const x=(p.x+q.x+r.x)/3;
  const channel=(u.ice+v.ice+w.ice)/3,strata=(u.strata+v.strata+w.strata)/3;
  const up=.6*n.y+.4*(slope.getY(a)+slope.getY(b)+slope.getY(d))/3;
  const exposure=clamp(.79*up-.48*n.x-.22*n.z,0,1);
  const line=spec.snowLine+.048*strata+.22*(.68-up)+.055*exposure-.32*channel;
  const retention=up+.27*channel+.29*smooth(.68,.93,h);
  const cover=smooth(line-.027,line+.03,h)*smooth(.35,.49,retention);
  const glacier=channel>.30&&h<spec.snowLine+.12;
  const bedding=h*7+x*.0037+strata*.66;
  const band=1-smooth(.08,.31,Math.abs(bedding-Math.round(bedding)));
  c.copy(rock).lerp(ledge,.12+.33*band+.27*exposure)
   .lerp(fir,.74*(1-smooth(.09,.38,h)))
   .multiplyScalar(.74+.19*exposure+.21*band-.17*channel);
  // Steeper shaded facets expose compact blue ice through the snow.
  const glaze=(1-smooth(.32,.67,up))*(1-exposure);
  frost.copy(snow).lerp(ice,glacier ? .72 : .17*(1-exposure)+.27*channel+.36*glaze);
  c.lerp(frost,cover);
  const type=cover<.46?0:glacier?2:1;
  faces[i/3]=(type<<24)|c.getHex();
 }
 indexed.dispose();
 return {positions,faces};
}

// The same sRGB conversion as Color.setHex, once per possible byte.
const linear=Float64Array.from({length:256},(_,channel)=>new THREE.Color(channel*0x010101).r);

// One sRGB swatch and one material label per face become linear GPU attributes.
// The same expansion is used for a generated scene and a precomputed one.
export function mountainFromSurface(spec,surface){
 const {positions,faces}=surface,indices=mountainIndices(spec,positions);
 const xyz=new Float32Array(3*indices.length),colors=new Float32Array(xyz.length);
 const types=new Float32Array(indices.length),normals=new Float32Array(xyz.length);
 const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),normal=new THREE.Vector3();
 for(let i=0;i<indices.length;i+=3){
  a.fromArray(positions,indices[i]*3);
  b.fromArray(positions,indices[i+1]*3);
  c.fromArray(positions,indices[i+2]*3);
  THREE.Triangle.getNormal(a,b,c,normal);
  const value=faces[i/3];
  // Snow and glacial ice need more highlight range than the rock swatches.
  // This multiplier affects diffuse reflectance, so night and weather still
  // modulate both surfaces through the normal material and atmosphere.
  const type=value>>>24;
  const gain=type===1 ? 1.9 : type===2 ? 1.32 : 1;
  const red=linear[(value>>16)&255]*gain,green=linear[(value>>8)&255]*gain,blue=linear[value&255]*gain;
  for(let k=i;k<i+3;k++){
   const src=indices[k]*3,dst=k*3;
   xyz[dst]=positions[src];xyz[dst+1]=positions[src+1];xyz[dst+2]=positions[src+2];
   colors[dst]=red;colors[dst+1]=green;colors[dst+2]=blue;
   normal.toArray(normals,dst);
   types[k]=type;
  }
 }
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.BufferAttribute(xyz,3));
 g.setAttribute('color',new THREE.BufferAttribute(colors,3));
 g.setAttribute('surfaceType',new THREE.BufferAttribute(types,1));
 g.setAttribute('normal',new THREE.BufferAttribute(normals,3));
 g.computeBoundingBox();
 g.computeBoundingSphere();
 return g;
}

export function buildMountainGeometry(spec){
 return mountainFromSurface(spec,buildMountainSurface(spec));
}
export function mountainMaterial(air){
 const m=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.96,metalness:0,flatShading:true,fog:false});
 // Altitude-dependent air perspective; snow still receives the same directional
// light as rock, so the great faces retain their scale and shadow hierarchy.
 m.onBeforeCompile=shader=>{
  shader.uniforms.horizonAir=air;
  shader.vertexShader='varying vec3 vMountainWorld;\n'+shader.vertexShader;
  shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvMountainWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
  shader.fragmentShader='uniform vec3 horizonAir;varying vec3 vMountainWorld;\n'+shader.fragmentShader;
  shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`float air=1.-exp(-length(vMountainWorld-cameraPosition)*.00046*exp(-max(0.,vMountainWorld.y)*.003));outgoingLight=mix(outgoingLight,horizonAir,air);\n#include <opaque_fragment>`);
 };m.customProgramCacheKey=()=> 'horizon-r1-mountain-air';return m;
}
