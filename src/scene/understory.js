import {chunkKey} from '../world/regions.ts';
import * as T from 'three';
import {createNearbyGrass} from './nearby-grass.ts';
import {NEAR_DETAIL} from '../content/forest-detail.ts';
import {inDetailView} from './near-detail-view.ts';
import {groundCoverPatch,canopyMask,colonyField,SHADE_THRESHOLD} from './understory-geometry.js';
import {heightAt,pathDistance,riverX,slopeAt} from '../world/surface.ts';
import {HOME,START,CABIN,TENT,WORLD,PATH} from '../content/world.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {WOODCRAFT} from '../content/woodcraft.ts';
import {treeScaleFactor} from '../domain/forestry.ts';
import {applyGroundSurface} from './ground-surface.ts';
import {groundCoverAt,mainRouteFrameAt} from '../world/ground-cover.ts';
import {sampleGorgeLandform} from '../world/gorge-landform.ts';
import {createRockGeometry} from './rock-geometry.ts';
import {seatTerrainRock} from './terrain-rocks.ts';
import {createRockContactAtlas} from './rock-contact.ts';
import {addRockContactTints} from './rock-contact-surface.ts';
import {clayFernLeaves,clayFernRachis,clayShrubPostures,clayShrubPostureAt,clayGrassColorAt,CLAY_SHRUB_POSTURES} from './understory-clay-geometry.js';
import {createClayLitterGeometry} from './clay-floor-geometry.ts';
import {createFallenLogSupport} from './fallen-log-support.ts';
import {woodCoordinates,woodMaterial} from './wood-grain.ts';
export function createUnderstory(r,trees,selections){
let seed=731;const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
const rod=new T.CylinderGeometry(1,1,1,7),dummy=new T.Object3D();
const fernLeaves=clayFernLeaves(),fernRachis=clayFernRachis(),shrub=clayShrubPostures();
const rock=createRockGeometry('field',2,'far');rock.scale(1,.64,.85);
const moss=new T.IcosahedronGeometry(1,1);const sp=moss.attributes.position;for(let i=0;i<sp.count;i++){const x=sp.getX(i),y=sp.getY(i),z=sp.getZ(i);sp.setXYZ(i,x*(1+.17*Math.sin(y*5+z*3)),y*.72,z*(1+.13*Math.cos(x*6)));}moss.computeVertexNormals();
const fallen=createClayLitterGeometry();
// Classify the ends before displacing the split rim, then refresh its support bounds.
const broken=woodCoordinates(new T.CylinderGeometry(.83,1,1,7,1),'raw','y','understory-deadfall',(_,cut)=>cut?'split':'bark');
const bp=broken.attributes.position;for(let i=0;i<bp.count;i++){const y=bp.getY(i);bp.setY(i,y+(y>0?.12*Math.sin(bp.getX(i)*13+bp.getZ(i)*9):.04*Math.cos(bp.getX(i)*8)));}broken.computeVertexNormals();
broken.computeBoundingBox();
const logLocal=new T.Matrix4().makeRotationZ(Math.PI/2).scale(new T.Vector3(.25,1.7,.23));
const logSupport=createFallenLogSupport(broken,logLocal),logGrounding=[];
const endMatrix=new T.Matrix4(),endA=new T.Vector3(),endB=new T.Vector3(),endC=new T.Vector3(),endPoint=new T.Vector3();
// A log over a local hollow may be supported only in the middle. Reject that
// candidate if either visible end cannot find a nearby sampled ground contact.
function logEndsSupported(frame){
 endMatrix.multiplyMatrices(frame,logLocal);const positions=broken.getAttribute('position'),indices=broken.index;
 let left=Infinity,right=Infinity;
 for(let face=0;face<(indices?.count??positions.count);face+=3){
  endA.fromBufferAttribute(positions,indices?indices.getX(face):face).applyMatrix4(endMatrix);
  endB.fromBufferAttribute(positions,indices?indices.getX(face+1):face+1).applyMatrix4(endMatrix);
  endC.fromBufferAttribute(positions,indices?indices.getX(face+2):face+2).applyMatrix4(endMatrix);
  for(let u=0;u<=6;u++)for(let v=0;v<=6-u;v++){
   endPoint.copy(endA).multiplyScalar(1-(u+v)/6).addScaledVector(endB,u/6).addScaledVector(endC,v/6);
   const gap=endPoint.y-heightAt(endPoint.x,endPoint.z);
   if(endPoint.x<frame.elements[12]-.45)left=Math.min(left,gap);
   if(endPoint.x>frame.elements[12]+.45)right=Math.min(right,gap);
  }
 }
 return left<.02&&right<.02;
}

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
 let exposure=0;
 if(name==='stone')exposure=seatTerrainRock(dummy,g,{id:`understory-stone-${stoneCount}`,x,z,radius:sx,height:sy,aspect:sz/sx,yaw:ry,kind:'field',variant:2,tint:1,role:'inset',maxExposure:.13},height).maxExposure;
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
   dummy.position.y+=lift+(name==='shrub'?-.008:.004);
  }
 }
 dummy.updateMatrix();
 if(frame)dummy.matrix.premultiply(frame);
 const viewGroup=plant??makeViewGroup();
 if(name==='stone')viewGroup.stone={x,z,radius:sx};
 if(!g.boundingBox)g.computeBoundingBox();viewGroup.bounds.union(partBounds.copy(g.boundingBox).applyMatrix4(dummy.matrix));
 batches[name].items.push({matrix:dummy.matrix.clone(),host,chunk:chunkKey(frame?{x:frame.elements[12],z:frame.elements[14]}:{x,z}),tint:.88+rnd()*.24,viewGroup,
  exposure,posture:name==='shrub'?clayShrubPostureAt(x,z):0});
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

// Spend the finite close-detail budget around the playable camp before distant
// rows of the world roster; sorting a copy never changes persistent tree order.
const eligible=trees.filter(t=>t.role==='managed').sort((a,b)=>
 Math.hypot(a.x-HOME.x,a.z-HOME.z)-Math.hypot(b.x-HOME.x,b.z-HOME.z));
const crowns=eligible.map(t=>{const mesh=selections.get(t.id);mesh.geometry.computeBoundingBox();const b=mesh.geometry.boundingBox;return {x:t.x,z:t.z,rx:Math.max(.8,(b.max.x-b.min.x)*t.scale*.50),rz:Math.max(.8,(b.max.z-b.min.z)*t.scale*.50),id:t.id};});
const clear=(x,z,lowCover=false)=>height(x,z)>WORLD.waterY+.3&&pathDistance(x,z)>(lowCover?2.42+.60*(1-groundCoverPatch(x,z)):2.8)&&Math.abs(x-riverX(z))>WORLD.riverHalfWidth+1&&slopeAt(x,z)<(lowCover?.82:.7)&&[HOME,CABIN,TENT,...Object.values(CAMP_PROPS)].every(p=>Math.hypot(x-p.x,z-p.z)>(p===HOME?7:p===CABIN?9:p===TENT?6:(p.radius??2)+1.5))&&trees.every(t=>Math.hypot(x-t.x,z-t.z)>.8*t.scale);
const fernHosts=new Set(eligible.slice(0,18).map(t=>t.id));
const fernCounts=new Map();
let fernCount=0,grassCount=0,vergeGrassCount=0,shrubCount=0,stoneCount=0,logCount=0;
// Fixed candidate passes distribute the budget across hosts rather than exhausting it on one tree.
for(let pass=0;pass<160;pass++)for(const tree of eligible){
 if(pass>=5&&!fernHosts.has(tree.id))continue;
 const crown=crowns.find(c=>c.id===tree.id);const x=tree.x+(rnd()-.5)*crown.rx*2.4,z=tree.z+(rnd()-.5)*crown.rz*2.4;
 if(!clear(x,z))continue;const shade=canopyMask(x,z,crowns),field=colonyField(x,z,shade);
 const habitat=groundCoverAt(x,z,{...sampleGorgeLandform(x,z),canopy:shade});host=tree.id;
 if(fernCount<36&&fernHosts.has(tree.id)&&(fernCounts.get(tree.id)??0)<3&&shade>=SHADE_THRESHOLD&&habitat.fern>.05&&rnd()<field*(.35+habitat.fern*.8)){
  fern(x,z,.30+.38*field+rnd()*.1);fernCount++;fernCounts.set(tree.id,(fernCounts.get(tree.id)??0)+1);
 }
 if(pass<4&&habitat.litter>.08){put('litter',fallen,0x786342,x,height(x,z)+.025,z,.16,.15,.22,0,rnd()*6,0,true);}
 host=null;
 if(shrubCount<40&&pass===0&&habitat.shrub>.12){put('shrub',shrub,0xffffff,x,height(x,z)+.38,z,.65+rnd()*.3,.65,.6,0,rnd()*6,0,true);shrubCount++;}
 if(stoneCount<45&&pass===1){put('stone',rock,0x969d8d,x,height(x,z)+.07,z,.25+rnd()*.2,.20,.35,0,rnd()*6,0,true);stoneCount++;}
 if(logCount<12&&pass===2&&habitat.shade>.25&&habitat.moisture>.3&&habitat.roadCoverage<.1&&
   clear(x+1,z)&&clear(x-1,z)&&groundCoverAt(x+1,z).roadCoverage<.1&&groundCoverAt(x-1,z).roadCoverage<.1){
 const seated=logSupport.place(x,z,height),frame=seated.matrix;
 if(!logEndsSupported(frame))continue;
 plant=makeViewGroup();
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
// Use a bounded number of compact colonies at sunlit verges and soil pockets.
host=null;
const GRASS_BUDGET=1280;
const coverAt=(x,z)=>groundCoverAt(x,z,sampleGorgeLandform(x,z));
const colonies=[],roadCandidates=[];
const eligibleGrass=(x,z)=>{
 if(Math.abs(x-WOODCRAFT.x)<WOODCRAFT.halfX+.37&&Math.abs(z-WOODCRAFT.z)<WOODCRAFT.halfZ+.37)return null;
 if(Math.hypot(x-WOODCRAFT.stand.x,z-WOODCRAFT.stand.z)<.75)return null;
 const cover=coverAt(x,z);
 return clear(x,z,true)&&cover.grass>.28&&cover.grassPotential>.29&&cover.sunGrass>.18&&cover.roadCoverage<.60&&cover.scree<.35?cover:null;
};
// The opening follow camera must see nearby planted grass, not only a few
// distant verge strips. Respect all existing camp, path and tree clearances.
for(const radius of [4,6,8,10,13,17])for(let i=0;i<16;i++){
 if(colonies.length>=14)break;
 const angle=(i+.21*(radius%3))*Math.PI*2/16,offset=radius+.53*Math.sin(i*7.43+radius*1.8);
 const x=START.x+Math.cos(angle)*offset,z=START.z+Math.sin(angle)*offset;
 const cover=eligibleGrass(x,z);if(!cover||colonies.some(c=>Math.hypot(c.x-x,c.z-z)<1.8))continue;
 colonies.push({x,z,tx:Math.cos(angle+.6),tz:Math.sin(angle+.6),cover,road:false,camp:true});
}
for(let i=1;i<PATH.length;i++)for(const t of [.25,.65])for(const side of [-1,1]){
 const a=PATH[i-1],b=PATH[i],dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);if(length<.01)continue;
 const px=a.x+dx*t,pz=a.z+dz*t,patch=groundCoverPatch(px,pz),edge=2.76+patch*.33;
 const x=px-dz/length*side*edge,z=pz+dx/length*side*edge,cover=eligibleGrass(x,z);if(!cover)continue;
 const route=mainRouteFrameAt(x,z);roadCandidates.push({x,z,along:route.along,tx:dx/length,tz:dz/length,cover,road:true});
}
roadCandidates.sort((a,b)=>a.along-b.along);
for(let i=0;i<32&&roadCandidates.length;i++){
 const candidate=roadCandidates[Math.min(roadCandidates.length-1,Math.floor((i+.5)*roadCandidates.length/32))];
 if(colonies.every(c=>Math.hypot(c.x-candidate.x,c.z-candidate.z)>2.15))colonies.push(candidate);
}
// Sparse clearing / soil-pocket colonies give depth behind the road-edge masses.
const pocketCandidates=[];
for(let z=-105;z<=105;z+=9)for(let x=-100;x<=100;x+=9){
 const gx=x+Math.sin(z*.61+x*.27)*2.2,gz=z+Math.sin(x*.54-z*.23)*2.2;
 const cover=eligibleGrass(gx,gz);if(!cover||cover.grassPotential<.56||cover.patch<.43||pathDistance(gx,gz)<4)continue;
 pocketCandidates.push({x:gx,z:gz,tx:Math.cos(gx*.09+gz*.07),tz:Math.sin(gx*.09+gz*.07),cover,road:false});
}
pocketCandidates.sort((a,b)=>{
 const rank=c=>c.cover.grassPotential*c.cover.patch*.6+.4/(1+Math.hypot(c.x-HOME.x,c.z-HOME.z)/30);
 return rank(b)-rank(a);
});
for(const candidate of pocketCandidates){
 if(colonies.length>=56)break;
 if(colonies.every(c=>Math.hypot(c.x-candidate.x,c.z-candidate.z)>5))colonies.push(candidate);
}
const grassSeeds=[];
let grassClumps=0;
for(let pass=0;pass<28&&grassCount<GRASS_BUDGET;pass++)for(let index=0;index<colonies.length&&grassCount<GRASS_BUDGET;index++){
 const c=colonies[index],angle=pass*2.399+index*1.73+.21*Math.sin(index*17+pass*5.3),radius=Math.sqrt((pass+.35)/28);
 const along=Math.cos(angle)*radius*(c.road?1.28:1.17),across=Math.sin(angle)*radius*(c.road?.58:.86);
 const x=c.x+c.tx*along-c.tz*across,z=c.z+c.tz*along+c.tx*across,cover=eligibleGrass(x,z);if(!cover)continue;
 const edge=1-radius*.20,scale=(.90+cover.patch*.32+(.5+.5*Math.sin(index*7.3+pass*4.1))*.42)*edge;
 // Short, splayed grass around the camp keeps the actor and the work areas readable.
 const heightScale=(c.camp?.42:c.road?.51:.62)+.38*(.5+.5*Math.sin(pass*4.8+index));
 grassSeeds.push({x,z,scale,heightScale,angle,patch:cover.patch,cx:c.x,cz:c.z,tint:.94+.11*Math.cos(angle*2+index)});
 if(!c.planted){c.planted=true;grassClumps++;}
 grassCount++;if(c.road)vergeGrassCount++;
}
const grass=createNearbyGrass(r,grassSeeds,(p,transform,tint)=>{
 const {x,z,angle,scale,heightScale}=p,e=.26;
 // Keep only three terrain samples on a visited seed. The terrain and the
 // seed are immutable for this scene. A return from overview should not
 // resample all 24 roots of every blade cluster in the same frame.
 p.dx??=height(x-e,z)-height(x+e,z);
 p.dz??=height(x,z-e)-height(x,z+e);
 normal.set(p.dx,e*2,p.dz).normalize();
 transform.position.set(x,p.groundY??(height(x,z)-.008),z);
 transform.quaternion.setFromUnitVectors(up,normal).multiply(yaw.setFromAxisAngle(up,angle));
 transform.scale.set(scale,scale*heightScale,scale);
 if(p.groundY===undefined){
  transform.updateMatrix();
  const roots=grass.mesh.geometry.attributes.position;
  let lift=-Infinity;
  for(let i=0;i<roots.count;i++)if(roots.getY(i)<.001){
   support.fromBufferAttribute(roots,i).applyMatrix4(transform.matrix);
   lift=Math.max(lift,height(support.x,support.z)-support.y);
  }
  transform.position.y+=lift-.008;
  p.groundY=transform.position.y;
 }
 tint.copy(clayGrassColorAt(p.cx,p.cz,p.patch)).multiplyScalar(p.tint);
},'understory-grass');
const tuftFaces=(grass.mesh.geometry.index?.count??grass.mesh.geometry.attributes.position.count)/3;
// Keep the generated placements immutable. Visibility only changes the submitted
// prefix, with matrix and tint moving together; hidden instances never reach a draw.
const live=[],hosts=new Map(),chunks=new Map(),color=new T.Color();let capacityTriangles=0,capacityInstances=0;
const shrubPostureCounts=Object.fromEntries(CLAY_SHRUB_POSTURES.map(posture=>[posture,0]));
let morphTargetBytes=0,morphTextureBytes=0,morphTextureCount=0;
const setPosture=(mesh,proxy,index,posture)=>{
 proxy.morphTargetInfluences[0]=posture===1?1:0;proxy.morphTargetInfluences[1]=posture===2?1:0;
 mesh.setMorphAt(index,proxy);
};
const sinkActor={value:new T.Vector2()};
for(const [name,b] of Object.entries(batches)){
 const geometry=r.own(b.g.clone()),material=b.g===broken?woodMaterial(r,b.color,.85)
  :r.own(new T.MeshStandardMaterial({color:b.color,roughness:geometry.userData.clayPlant?.closed ? .90 : .85,vertexColors:geometry.hasAttribute('color'),side:geometry.userData.clayPlant?.closed?T.FrontSide:T.DoubleSide}));
 const mesh=r.own(new T.InstancedMesh(geometry,material,b.items.length));mesh.name=`understory-${name}`;mesh.receiveShadow=true;
 if(name==='stone'){
  mesh.userData.nearStone=true;
  mesh.userData.nearExposure=Float32Array.from(b.items,v=>v.exposure);
 }
 const morphProxy=geometry.morphAttributes.position?.length?new T.Mesh(geometry,material):null;
 const submitted=new Int32Array(b.items.length),trianglesPerInstance=(geometry.index?.count??geometry.attributes.position.count)/3;
 b.items.forEach((v,i)=>{
  if(!chunks.has(v.chunk))chunks.set(v.chunk,{key:v.chunk,active:true});v.chunkState=chunks.get(v.chunk);
  if(v.host&&!hosts.has(v.host))hosts.set(v.host,{id:v.host,active:true});v.hostState=v.host?hosts.get(v.host):null;
  v.viewGroup.meshes.add(mesh);
  mesh.setMatrixAt(i,v.matrix);mesh.setColorAt(i,v.tintColor??color.setScalar(v.tint));submitted[i]=i;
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
 const contactTint=contact?addRockContactTints(mesh,undefined,source=>b.items[source].exposure):null;
 if(contact)applyGroundSurface(material,r,{kind:'stone',contactTexture:contact.texture,stoneSinkActor:sinkActor});
 mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.instanceColor.setUsage(T.DynamicDrawUsage);
 mesh.computeBoundingBox();mesh.computeBoundingSphere();group.add(mesh);live.push({mesh,items:b.items,submitted,trianglesPerInstance,morphProxy,contact,contactTint});
 capacityTriangles+=trianglesPerInstance*b.items.length;capacityInstances+=b.items.length;
}
group.add(grass.mesh);
capacityInstances+=grass.capacity;capacityTriangles+=tuftFaces*grass.capacity;
new Set([rod,fernLeaves,fernRachis,rock,shrub,moss,fallen,broken]).forEach(g=>g.dispose());
for(const item of viewGroups)item.bounds.getBoundingSphere(item.sphere);
const viewProjection=new T.Matrix4(),viewFrusta=[],viewSphere=new T.Sphere(),mirrorSphere=new T.Sphere();
let viewEnabled=false,visibleGroups=viewGroups.length;
function viewFrustum(camera,index){
 camera.updateWorldMatrix(true,false);
 const result=viewFrusta[index]??(viewFrusta[index]=new T.Frustum());
 return result.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem,camera.reversedDepth);
}
function updateView(input,player){
 sinkActor.value.set(player.x,player.z);
 viewEnabled=!!input;visibleGroups=0;let changed=false;
 // Forecasts keep upstream chunks warm but must never submit forecast-only
 // plants to the current color, reflection or shadow pass.
 const cameras=input?[input.camera]:[];
 for(let i=0;i<cameras.length;i++)viewFrustum(cameras[i],i);
 const shadow=input?.shadowCamera?viewFrustum(input.shadowCamera,cameras.length):null;
 const guard=Number.isFinite(input?.guard)?Math.max(0,input.guard):2;
 const hasMirror=Number.isFinite(input?.mirrorY);
 group.updateWorldMatrix(true,false);
 for(const item of viewGroups){
  let visible=!input;
  if(input&&item.stone){
   const {x,z,radius}=item.stone;
   if((x-player.x)**2+(z-player.z)**2<=NEAR_DETAIL.draw**2){
    viewSphere.copy(item.sphere).applyMatrix4(group.matrixWorld);
    visible=inDetailView(input.camera,viewFrusta[0],viewSphere);
    if(visible&&input.viewport?.height){
     const extent=radius*input.viewport.height*Math.abs(input.camera.projectionMatrix.elements[5]);
     visible=extent>=2.5*viewSphere.center.distanceTo(input.camera.position);
    }
   }
  }else if(input){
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
return {group,chunkKeys:[...new Set([...chunks.keys(),...grass.chunkKeys])],update(state,activeChunks,activeChunksRevision,view){
 grass.update(state.player,view?.camera,view?.viewport?.height,activeChunks,activeChunksRevision);
 let changed=updateView(view,state.player);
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
    batch.mesh.setMatrixAt(count,item.matrix);batch.mesh.setColorAt(count,item.tintColor??color.setScalar(item.tint));
    if(batch.mesh.userData.nearStone)batch.mesh.userData.nearExposure[count]=item.exposure;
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
   if(batch.mesh.userData.nearStone)batch.mesh.visible=count>0;
   batch.mesh.count=count;batch.mesh.computeBoundingBox();batch.mesh.computeBoundingSphere();
  }
 }
},stats:()=>({version:'forest-clay-understory-2',ferns:fernCount,fernFronds:fernCount*7,grassTufts:grassCount,
 submittedGrass:grass.mesh.count,grass:grass.stats(),grassClumps,vergeGrassTufts:vergeGrassCount,shrubs:shrubCount,shrubPostures:shrubPostureCounts,
 morph:{targetBytes:morphTargetBytes,textureBytes:morphTextureBytes,textures:morphTextureCount},stones:stoneCount,logs:logCount,logGrounding,
 triangles:live.reduce((sum,batch)=>sum+batch.trianglesPerInstance*batch.mesh.count,tuftFaces*grass.mesh.count),capacityTriangles,
 instances:live.reduce((sum,batch)=>sum+batch.mesh.count,grass.mesh.count),capacityInstances,
 batches:live.length+1,fernHosts:fernCounts.size,shadeThreshold:SHADE_THRESHOLD,view:{enabled:viewEnabled,groups:viewGroups.length,visibleGroups}})};
}
