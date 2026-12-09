import {chunkKey} from '../world/regions.ts';
import * as T from 'three';
import {grassTuft,groundCoverPatch,canopyMask,colonyField,SHADE_THRESHOLD} from './understory-geometry.js';
import {heightAt,pathDistance,riverX,slopeAt} from '../world/surface.ts';
import {HOME,CABIN,TENT,WORLD,PATH} from '../content/world.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {treeScaleFactor} from '../domain/forestry.ts';
import {applyGroundSurface} from './ground-surface.ts';
import {groundCoverAt,mainRouteFrameAt} from '../world/ground-cover.ts';
import {sampleGorgeLandform} from '../world/gorge-landform.ts';
import {createRockGeometry} from './rock-geometry.ts';
import {seatTerrainRock} from './terrain-rocks.ts';
import {createRockContactAtlas} from './rock-contact.ts';
import {addRockContactTints} from './rock-contact-surface.ts';
import {clayFernLeaves,clayFernRachis,clayShrubPostures,clayShrubPostureAt,CLAY_SHRUB_POSTURES} from './understory-clay-geometry.js';
import {createClayLitterGeometry} from './clay-floor-geometry.ts';
import {createFallenLogSupport} from './fallen-log-support.ts';
export function createUnderstory(r,trees,selections){
let seed=731;const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
const rod=new T.CylinderGeometry(1,1,1,7),dummy=new T.Object3D();
const grassGeometry=grassTuft(),fernLeaves=clayFernLeaves(),fernRachis=clayFernRachis(),shrub=clayShrubPostures();
const rock=createRockGeometry('field',2,'far');rock.scale(1,.64,.85);
const moss=new T.IcosahedronGeometry(1,1);const sp=moss.attributes.position;for(let i=0;i<sp.count;i++){const x=sp.getX(i),y=sp.getY(i),z=sp.getZ(i);sp.setXYZ(i,x*(1+.17*Math.sin(y*5+z*3)),y*.72,z*(1+.13*Math.cos(x*6)));}moss.computeVertexNormals();
const fallen=createClayLitterGeometry();
const broken=new T.CylinderGeometry(.83,1,1,7,1);const bp=broken.attributes.position;for(let i=0;i<bp.count;i++){const y=bp.getY(i);bp.setY(i,y+(y>0?.12*Math.sin(bp.getX(i)*13+bp.getZ(i)*9):.04*Math.cos(bp.getX(i)*8)));}broken.computeVertexNormals();
const logLocal=new T.Matrix4().makeRotationZ(Math.PI/2).scale(new T.Vector3(.25,1.7,.23));
const logSupport=createFallenLogSupport(broken,logLocal),logGrounding=[];

const group=new T.Group();group.name='integrated-understory';let batches={},host=null;
// Keep a complete plant together at the view boundary. A fern's dozens of
// leaflets share one bound with its stems; their submission cannot split apart.
const viewGroups=[];let plant=null;
const partBounds=new T.Box3();
function makeViewGroup(){const item={bounds:new T.Box3(),sphere:new T.Sphere(),visible:true,meshes:new Set()};viewGroups.push(item);return item;}
const height=heightAt;
const up=new T.Vector3(0,1,0),normal=new T.Vector3(),support=new T.Vector3(),yaw=new T.Quaternion();
function put(name,g,color,x,y,z,sx,sy,sz,rx=0,ry=0,rz=0,grounded=false,frame=null){
 if(!batches[name])batches[name]={g,color,items:[]};dummy.position.set(x,y,z);dummy.scale.set(sx,sy,sz);dummy.rotation.set(rx,ry,rz);
 if(name==='stone')seatTerrainRock(dummy,g,{id:`understory-stone-${stoneCount}`,x,z,radius:sx,height:sy,aspect:sz/sx,yaw:ry,kind:'field',variant:2,tint:1,role:'inset',maxExposure:.13},height);
 else if(grounded){
  const e=.26;normal.set(height(x-e,z)-height(x+e,z),e*2,height(x,z-e)-height(x,z+e)).normalize();
  dummy.quaternion.setFromUnitVectors(up,normal).multiply(yaw.setFromAxisAngle(up,ry));dummy.updateMatrix();
  if(grounded!=='anchor'){
   const vertices=g.getAttribute('position'),rootHeight=g.userData.clayPlant?.rootHeight;let lift=-Infinity;
   for(let i=0;i<vertices.count;i++){
    if(rootHeight!==undefined&&vertices.getY(i)>rootHeight+.001)continue;
    support.fromBufferAttribute(vertices,i).applyMatrix4(dummy.matrix);
    lift=Math.max(lift,height(support.x,support.z)-support.y);
   }
   // Living roots are slightly buried; leaf litter rests above soil.
   dummy.position.y+=lift+(['grass','shrub'].includes(name)?-.008:.004);
  }
 }
 dummy.updateMatrix();
 if(frame)dummy.matrix.premultiply(frame);
 const viewGroup=plant??makeViewGroup();
 if(!g.boundingBox)g.computeBoundingBox();viewGroup.bounds.union(partBounds.copy(g.boundingBox).applyMatrix4(dummy.matrix));
 batches[name].items.push({matrix:dummy.matrix.clone(),host,chunk:chunkKey(frame?{x:frame.elements[12],z:frame.elements[14]}:{x,z}),tint:.88+rnd()*.24,viewGroup,
  posture:name==='shrub'?clayShrubPostureAt(x,z):0});
}
function fern(x,z,size){
 const previous=plant;plant=makeViewGroup();const y=height(x,z)-.008;
 for(let f=0;f<7;f++){
  const a=f*Math.PI*2/7+rnd()*.3,scale=size*(.86+(f%3)*.08);
  put('fern',fernLeaves,0xffffff,x,y,z,scale,scale,scale,0,-a,0,'anchor');
  // A former frond consumed 12 leaflet tints. Preserve that stream so every
  // subsequent plant, litter leaf, stone and log keeps its established position.
  for(let skipped=1;skipped<12;skipped++)rnd();
  put('stem',fernRachis,0xffffff,x,y,z,scale,scale,scale,0,-a,0,'anchor');
 }
 plant=previous;
}

const eligible=trees.filter(t=>t.role==='managed');
const crowns=eligible.map(t=>{const mesh=selections.get(t.id);mesh.geometry.computeBoundingBox();const b=mesh.geometry.boundingBox;return {x:t.x,z:t.z,rx:Math.max(.8,(b.max.x-b.min.x)*t.scale*.50),rz:Math.max(.8,(b.max.z-b.min.z)*t.scale*.50),id:t.id};});
const clear=(x,z,lowCover=false)=>height(x,z)>WORLD.waterY+.3&&pathDistance(x,z)>(lowCover?2.42+.60*(1-groundCoverPatch(x,z)):2.8)&&Math.abs(x-riverX(z))>WORLD.riverHalfWidth+1&&slopeAt(x,z)<(lowCover?.82:.7)&&[HOME,CABIN,TENT,...Object.values(CAMP_PROPS)].every(p=>Math.hypot(x-p.x,z-p.z)>(p===HOME?7:p===CABIN?9:p===TENT?6:(p.radius??2)+1.5))&&trees.every(t=>Math.hypot(x-t.x,z-t.z)>.8*t.scale);
const fernHosts=new Set([...eligible].sort((a,b)=>Math.hypot(a.x-HOME.x,a.z-HOME.z)-Math.hypot(b.x-HOME.x,b.z-HOME.z)).slice(0,6).map(t=>t.id));
let fernCount=0,grassCount=0,vergeGrassCount=0,shrubCount=0,stoneCount=0,logCount=0;
// Fixed candidate passes distribute the budget across hosts rather than exhausting it on one tree.
for(let pass=0;pass<160;pass++)for(const tree of eligible){
 if(pass>=5&&!fernHosts.has(tree.id))continue;
 const crown=crowns.find(c=>c.id===tree.id);const x=tree.x+(rnd()-.5)*crown.rx*2.4,z=tree.z+(rnd()-.5)*crown.rz*2.4;
 if(!clear(x,z))continue;const shade=canopyMask(x,z,crowns),field=colonyField(x,z,shade);host=tree.id;
 if(fernCount<90&&fernHosts.has(tree.id)&&shade>=SHADE_THRESHOLD&&rnd()<field*.65){fern(x,z,.30+.38*field+rnd()*.1);fernCount++;}
 if(pass<4){put('litter',fallen,0x786342,x,height(x,z)+.025,z,.16,.15,.22,0,rnd()*6,0,true);}
 host=null;
 if(shrubCount<40&&pass===0){put('shrub',shrub,0xffffff,x,height(x,z)+.38,z,.65+rnd()*.3,.65,.6,0,rnd()*6,0,true);shrubCount++;}
 if(stoneCount<45&&pass===1){put('stone',rock,0x969d8d,x,height(x,z)+.07,z,.25+rnd()*.2,.20,.35,0,rnd()*6,0,true);stoneCount++;}
 if(logCount<12&&pass===2&&clear(x+1,z)&&clear(x-1,z)){
 plant=makeViewGroup();
 const seated=logSupport.place(x,z,height),frame=seated.matrix;
 // All four existing parts share one rigid host and one chunk. Their local
 // offsets and the four tint draws preserve the established scatter stream.
 put('log',broken,0x67503c,0,0,0,.25,1.7,.23,0,0,Math.PI/2,false,frame);
 put('hollow',rod,0x342c24,-.85,0,0,.16,.018,.14,0,0,Math.PI/2,false,frame);
 put('moss',moss,0x7f934e,0,.17,0,.45,.06,.15,0,0,0,false,frame);
 put('snag',broken,0x67503c,.2,.15,0,.05,.5,.05,.6,0,.5,false,frame);
 logGrounding.push({x,z,y:frame.elements[13],tilt:seated.tilt,contactDepth:seated.contactDepth,
  contactVertices:seated.contactVertices,terrainFaces:seated.terrainFaces,placementEvaluations:seated.placementEvaluations});logCount++;
 plant=null;
 }
}
// Spend the same 320 instances on legible colonies, not isolated points spread
// over the entire valley. Stable habitat potential selects colonies; the material
// uses the same colony field to open gaps around their living carpet.
host=null;
const coverAt=(x,z)=>groundCoverAt(x,z,sampleGorgeLandform(x,z));
const colonies=[],roadCandidates=[];
const eligibleGrass=(x,z)=>{
 const cover=coverAt(x,z);
 return clear(x,z,true)&&cover.grassPotential>.29&&cover.roadCoverage<.60&&cover.scree<.35?cover:null;
};
for(let i=1;i<PATH.length;i++)for(const t of [.25,.65])for(const side of [-1,1]){
 const a=PATH[i-1],b=PATH[i],dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);if(length<.01)continue;
 const px=a.x+dx*t,pz=a.z+dz*t,patch=groundCoverPatch(px,pz),edge=2.76+patch*.33;
 const x=px-dz/length*side*edge,z=pz+dx/length*side*edge,cover=eligibleGrass(x,z);if(!cover)continue;
 const route=mainRouteFrameAt(x,z);roadCandidates.push({x,z,along:route.along,tx:dx/length,tz:dz/length,cover,road:true});
}
roadCandidates.sort((a,b)=>a.along-b.along);
for(let i=0;i<20&&roadCandidates.length;i++){
 const candidate=roadCandidates[Math.min(roadCandidates.length-1,Math.floor((i+.5)*roadCandidates.length/20))];
 if(colonies.every(c=>Math.hypot(c.x-candidate.x,c.z-candidate.z)>2.15))colonies.push(candidate);
}
// Sparse clearing / soil-pocket colonies give depth behind the road-edge masses.
const pocketCandidates=[];
for(let z=-105;z<=105;z+=9)for(let x=-100;x<=100;x+=9){
 const gx=x+Math.sin(z*.61+x*.27)*2.2,gz=z+Math.sin(x*.54-z*.23)*2.2;
 const cover=eligibleGrass(gx,gz);if(!cover||cover.grassPotential<.56||cover.patch<.43||pathDistance(gx,gz)<4)continue;
 pocketCandidates.push({x:gx,z:gz,tx:Math.cos(gx*.09+gz*.07),tz:Math.sin(gx*.09+gz*.07),cover,road:false});
}
pocketCandidates.sort((a,b)=>b.cover.grassPotential*b.cover.patch-a.cover.grassPotential*a.cover.patch);
for(const candidate of pocketCandidates){
 if(colonies.length>=28)break;
 if(colonies.every(c=>Math.hypot(c.x-candidate.x,c.z-candidate.z)>5))colonies.push(candidate);
}
let grassClumps=0;
for(let pass=0;pass<24&&grassCount<320;pass++)for(let index=0;index<colonies.length&&grassCount<320;index++){
 const c=colonies[index],angle=pass*2.399+index*1.73,radius=Math.sqrt((pass+.35)/24);
 const along=Math.cos(angle)*radius*(c.road?1.15:.92),across=Math.sin(angle)*radius*(c.road?.48:.80);
 const x=c.x+c.tx*along-c.tz*across,z=c.z+c.tz*along+c.tx*across,cover=eligibleGrass(x,z);if(!cover)continue;
 const edge=1-radius*.25,scale=(1.02+cover.patch*.35+Math.sin(index*7.3+pass*4.1)*.12)*edge;
 put('grass',grassGeometry,0xffffff,x,height(x,z)+.01,z,scale,scale*(.90+.16*cover.patch),scale,0,angle,0,true);
 batches.grass.items.at(-1).tint=.89+c.cover.patch*.18+Math.sin(pass*3.1)*.035;
 if(!c.planted){c.planted=true;grassClumps++;}
 grassCount++;if(c.road)vergeGrassCount++;
}
// Keep the generated placements immutable. Visibility only changes the submitted
// prefix, with matrix and tint moving together; hidden instances never reach a draw.
const live=[],hosts=new Map(),chunks=new Map(),color=new T.Color();let capacityTriangles=0,capacityInstances=0;
const shrubPostureCounts=Object.fromEntries(CLAY_SHRUB_POSTURES.map(posture=>[posture,0]));
let morphTargetBytes=0,morphTextureBytes=0,morphTextureCount=0;
const setPosture=(mesh,proxy,index,posture)=>{
 proxy.morphTargetInfluences[0]=posture===1?1:0;proxy.morphTargetInfluences[1]=posture===2?1:0;
 mesh.setMorphAt(index,proxy);
};
for(const [name,b] of Object.entries(batches)){
 const geometry=r.own(b.g.clone()),material=r.own(new T.MeshStandardMaterial({color:b.color,roughness:geometry.userData.clayPlant?.closed ? .90 : .85,vertexColors:geometry.hasAttribute('color'),side:geometry.userData.clayPlant?.closed?T.FrontSide:T.DoubleSide}));
 const mesh=r.own(new T.InstancedMesh(geometry,material,b.items.length));mesh.name=`understory-${name}`;mesh.castShadow=name==='stone';mesh.receiveShadow=true;
 const morphProxy=geometry.morphAttributes.position?.length?new T.Mesh(geometry,material):null;
 const submitted=new Int32Array(b.items.length),trianglesPerInstance=(geometry.index?.count??geometry.attributes.position.count)/3;
 b.items.forEach((v,i)=>{
  if(!chunks.has(v.chunk))chunks.set(v.chunk,{key:v.chunk,active:true});v.chunkState=chunks.get(v.chunk);
  if(v.host&&!hosts.has(v.host))hosts.set(v.host,{id:v.host,active:true});v.hostState=v.host?hosts.get(v.host):null;
  v.viewGroup.meshes.add(mesh);
  mesh.setMatrixAt(i,v.matrix);mesh.setColorAt(i,color.setScalar(v.tint));submitted[i]=i;
  if(morphProxy){setPosture(mesh,morphProxy,i,v.posture);shrubPostureCounts[CLAY_SHRUB_POSTURES[v.posture]]++;}
 });
 if(morphProxy){
  mesh.morphTexture.needsUpdate=true;
  morphTargetBytes+=Object.values(geometry.morphAttributes).flat().reduce((sum,attribute)=>sum+attribute.array.byteLength,0);
  // Three.js packs two position/normal targets as RGBA32F and instance weights
  // as R32F. The 336-texel row fits the renderer's minimum texture capability.
  morphTextureBytes+=geometry.attributes.position.count*2*2*4*4+mesh.morphTexture.image.data.byteLength;
  morphTextureCount+=2;
 }
 const contact=name==='stone'?createRockContactAtlas(r,[{mesh,heightAt:height}]):null;
 const contactTint=contact?addRockContactTints(mesh):null;
 if(contact)applyGroundSurface(material,r,{kind:'stone',contactTexture:contact.texture});
 mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.instanceColor.setUsage(T.DynamicDrawUsage);
 mesh.computeBoundingBox();mesh.computeBoundingSphere();group.add(mesh);live.push({mesh,items:b.items,submitted,trianglesPerInstance,morphProxy,contact,contactTint});
 capacityTriangles+=trianglesPerInstance*b.items.length;capacityInstances+=b.items.length;
}
new Set([rod,grassGeometry,fernLeaves,fernRachis,rock,shrub,moss,fallen,broken]).forEach(g=>g.dispose());
for(const item of viewGroups)item.bounds.getBoundingSphere(item.sphere);
const viewProjection=new T.Matrix4(),viewFrusta=[],viewSphere=new T.Sphere(),mirrorSphere=new T.Sphere();
let viewEnabled=false,visibleGroups=viewGroups.length;
function viewFrustum(camera,index){
 camera.updateWorldMatrix(true,false);
 const result=viewFrusta[index]??(viewFrusta[index]=new T.Frustum());
 return result.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem,camera.reversedDepth);
}
function updateView(input){
 viewEnabled=!!input;visibleGroups=0;let changed=false;
 const cameras=input?[input.camera,...(input.forecastCameras??[])]:[];
 for(let i=0;i<cameras.length;i++)viewFrustum(cameras[i],i);
 const shadow=input?.shadowCamera?viewFrustum(input.shadowCamera,cameras.length):null;
 const guard=Number.isFinite(input?.guard)?Math.max(0,input.guard):2;
 const hasMirror=Number.isFinite(input?.mirrorY);
 group.updateWorldMatrix(true,false);
 for(const item of viewGroups){
  let visible=!input;
  if(input){
   viewSphere.copy(item.sphere).applyMatrix4(group.matrixWorld);viewSphere.radius+=guard;
   if(hasMirror){mirrorSphere.copy(viewSphere);mirrorSphere.center.y=2*input.mirrorY-viewSphere.center.y;}
   for(let i=0;i<cameras.length&&!visible;i++)visible=viewFrusta[i].intersectsSphere(viewSphere)||hasMirror&&viewFrusta[i].intersectsSphere(mirrorSphere);
   if(!visible&&shadow){
    let castsShadow=false;for(const mesh of item.meshes)if(mesh.castShadow){castsShadow=true;break;}
    if(castsShadow)visible=shadow.intersectsSphere(viewSphere);
   }
  }
  if(visible)visibleGroups++;
  if(item.visible!==visible){item.visible=visible;changed=true;}
 }
 return changed;
}
let previousChunks,previousRevision,previousState;
return {group,update(state,activeChunks,activeChunksRevision,view){
 let changed=updateView(view);
 // A supplied revision belongs to the caller's chunk set. Legacy callers can
 // mutate the same Set in place: without a revision, its small membership table
 // is checked directly, without sorting or allocating a string every frame.
 if(activeChunksRevision===undefined||activeChunks!==previousChunks||activeChunksRevision!==previousRevision||state!==previousState){
  for(const chunk of chunks.values()){
   const active=!activeChunks||activeChunks.has(chunk.key);
   if(chunk.active!==active){chunk.active=active;changed=true;}
  }
 }
 previousChunks=activeChunks;previousRevision=activeChunksRevision;previousState=state;
 // Domain state can mutate in place, or be replaced by another world at the
 // same time/revision. Check the actual visibility predicate on every update.
 for(const host of hosts.values()){
  const life=state.forestry.slots[host.id];
  const active=life?.status!=='stump'&&life?.status!=='falling'&&treeScaleFactor(life,state.time)>.75;
  if(host.active!==active){host.active=active;changed=true;}
 }
 if(!changed)return;
 for(const batch of live){
  let count=0,written=false;
  for(let source=0;source<batch.items.length;source++){
   const item=batch.items[source];if(!item.chunkState.active||!item.viewGroup.visible||(item.hostState&&!item.hostState.active))continue;
   if(batch.submitted[count]!==source){
    batch.mesh.setMatrixAt(count,item.matrix);batch.mesh.setColorAt(count,color.setScalar(item.tint));
    if(batch.morphProxy)setPosture(batch.mesh,batch.morphProxy,count,item.posture);
    batch.submitted[count]=source;written=true;
   }
   count++;
  }
  if(written){
   batch.mesh.instanceMatrix.needsUpdate=true;batch.mesh.instanceColor.needsUpdate=true;
   if(batch.morphProxy)batch.mesh.morphTexture.needsUpdate=true;
   batch.contact?.getBinding(batch.mesh)?.reorder(batch.submitted,count);
   batch.contactTint?.reorder(batch.submitted.subarray(0,count));
  }
  if(written||batch.mesh.count!==count){
   batch.mesh.count=count;batch.mesh.computeBoundingBox();batch.mesh.computeBoundingSphere();
  }
 }
},stats:()=>({version:'forest-clay-understory-2',ferns:fernCount,fernFronds:fernCount*7,grassTufts:grassCount,grassClumps,vergeGrassTufts:vergeGrassCount,shrubs:shrubCount,shrubPostures:shrubPostureCounts,
 morph:{targetBytes:morphTargetBytes,textureBytes:morphTextureBytes,textures:morphTextureCount},stones:stoneCount,logs:logCount,logGrounding,
 triangles:live.reduce((sum,batch)=>sum+batch.trianglesPerInstance*batch.mesh.count,0),capacityTriangles,
 instances:live.reduce((sum,batch)=>sum+batch.mesh.count,0),capacityInstances,
 batches:live.length,shadeThreshold:SHADE_THRESHOLD,view:{enabled:viewEnabled,groups:viewGroups.length,visibleGroups}})};
}
