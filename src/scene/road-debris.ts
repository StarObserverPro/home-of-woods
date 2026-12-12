import * as THREE from 'three';
import {NEAR_DETAIL} from '../content/forest-detail.ts';
import {inDetailView} from './near-detail-view.ts';
import {ROAD_RELIEF as R} from '../content/road-relief.ts';
import {PATH} from '../content/world.ts';
import {heightAt,slopeAt} from '../world/surface.ts';
import {roadWashout} from '../world/road-relief.ts';
import {terrainReliefEnvelope} from '../world/terrain-relief.ts';
import {random} from '../world/layout.ts';
import {roadStoneGeometry} from './road-stone-geometry.ts';
import {rockContactSamples,embedRockContact} from './ground-rocks.ts';
import {mainRouteFrameAt} from '../world/ground-cover.ts';
import {riverX} from '../world/river.ts';
import {applyGroundSurface} from './ground-surface.ts';
import {createRockContactAtlas} from './rock-contact.ts';
import {addRockContactTints} from './rock-contact-surface.ts';
import type {Resources} from './resources.ts';


type Stone={x:number;z:number;radius:number;exposure:number;reach:number;matrix:THREE.Matrix4;color:THREE.Color;bounds:THREE.Sphere;lastFrame:number};
const quantiles=(values:number[])=>{
  values.sort((a,b)=>a-b);
  return {count:values.length,median:values[Math.floor(values.length*.5)]??0,p90:values[Math.floor(values.length*.9)]??0,max:values.at(-1)??0};
};

/** A stable vein supplies related minerals to a short wash on one side of
 * the track. Smaller pieces settle beyond its leading edge or in the tread. */
export function createRoadDebris(owner:Resources){
  const group=new THREE.Group();group.name='embedded-road-shoulder-gravel';
  const randomValue=random(0x732cb91);
  let total=0;
  const segments=PATH.slice(1).map((b,i)=>{
    const a=PATH[i],length=Math.hypot(b.x-a.x,b.z-a.z),start=total;total+=length;
    return {a,length,start,tx:(b.x-a.x)/length,tz:(b.z-a.z)/length};
  });
  function at(along:number,cross:number){
    const s=segments.find(part=>along>=part.start&&along<=part.start+part.length);
    if(!s)return;
    return {x:s.a.x+s.tx*(along-s.start)-s.tz*cross,z:s.a.z+s.tz*(along-s.start)+s.tx*cross,
      yaw:Math.atan2(-s.tz,s.tx)};
  }
  const types=R.stoneTypes.map(spec=>{
    const geometry=owner.geometry('road-stone-'+spec.name,()=>roadStoneGeometry(spec.name));
    return {...spec,geometry,contact:rockContactSamples(geometry),rows:[] as Stone[]};
  });
  const veins=[];
  for(let i=0;i<total/R.hollowSpacing;i++){
    const wash=roadWashout(i),center=wash?.center??(i+.5)*R.hollowSpacing;
    const a=at(center,2),b=at(center,-2);if(!a||!b)continue;
    const downhill=heightAt(a.x,a.z)<heightAt(b.x,b.z)?1:-1;
    for(let j=0;j<9;j++){
      const side=randomValue()<.65?downhill:-downhill;
      const tread=j%3===0,gravel=tread?1.12+randomValue()*.55:1.85+randomValue()*.77;
      veins.push({along:center+(randomValue()-.5)*R.hollowSpacing,cross:side*gravel,
        run:(wash?.length??1.7)*(.24+.45*randomValue()),spread:.13+randomValue()*.42,
        spec:Math.floor(randomValue()*types.length),sweep:(randomValue()-.5)*.42});
    }
  }
  const dummy=new THREE.Object3D(),up=new THREE.Vector3(0,1,0),normal=new THREE.Vector3(),spin=new THREE.Quaternion();
  const bins=R.stoneBands.map(()=>0),zones={tread:0,shoulder:0},exposures:{tread:number[];shoulder:number[]}={tread:[],shoulder:[]};
  const occupied=new Map<number,Stone[]>();
  const cell=(i:number,j:number)=>i*4096+j;
  const grade=(x:number,z:number)=>heightAt(x,z);
  for(const [band,{quota,min,max}] of R.stoneBands.entries()){
    for(let attempt=0;attempt<quota*15&&bins[band]<quota;attempt++){
      const vein=veins[Math.floor(randomValue()*veins.length)],isolated=randomValue()<.24;
      const drift=(randomValue()+randomValue()-1)*vein.run*1.55;
      const along=isolated?randomValue()*total:vein.along+drift;
      const cross=isolated?(randomValue()-.5)*5.2:
        vein.cross+drift*vein.sweep+(randomValue()+randomValue()-1)*vein.spread*1.9;
      const sample=at(along,cross);if(!sample)continue;
      const {x,z,yaw}=sample;
      if(Math.abs(x-riverX(z))<8.2||terrainReliefEnvelope(x,z)<.30||slopeAt(x,z)>.75)continue;
      const distance=mainRouteFrameAt(x,z).distance;
      if(distance>2.98||(!band&&distance<.92))continue;
      const zone=distance<1.53?'tread':'shoulder';
      const radius=min+randomValue()*(max-min),ix=Math.floor(x/.65),iz=Math.floor(z/.65);
      let crowded=false;
      for(let i=ix-1;i<=ix+1&&!crowded;i++)for(let j=iz-1;j<=iz+1&&!crowded;j++){
        const near=occupied.get(cell(i,j));
        crowded=!!near?.some(stone=>Math.hypot(x-stone.x,z-stone.z)<(radius+stone.radius)*.88);
      }
      if(crowded)continue;
      const spec=randomValue()<.47?vein.spec:Math.floor(randomValue()*types.length);
      const type=types[spec],e=Math.max(.06,radius*.82);
      normal.set(grade(x-e,z)-grade(x+e,z),2*e,grade(x,z-e)-grade(x,z+e)).normalize();
      const rise=radius*type.thickness*(zone==='tread'?.77:1)*(.88+.30*randomValue());
      dummy.scale.set(radius,rise,radius*type.depth*(.8+.34*randomValue()));
      dummy.position.set(x,grade(x,z)-rise*(.02+.25*randomValue()),z);
      const angle=yaw+(randomValue()-.5)*(type.name==='shale'?1.7:Math.PI*2);
      dummy.quaternion.setFromUnitVectors(up,normal).multiply(spin.setFromAxisAngle(up,angle));dummy.updateMatrix();
      const cap=zone==='tread'?R.treadCap:R.shoulderCap;
      const exposure=embedRockContact(dummy,type.contact,heightAt,cap);
      if(exposure<Math.min(.005,.11*radius))continue;
      const color=new THREE.Color(type.colors[Math.floor(randomValue()*type.colors.length)]).multiplyScalar(.89+.22*randomValue());
      const stone={x,z,radius,exposure,reach:Math.floor(along/R.stoneReach),matrix:dummy.matrix.clone(),color,
        bounds:type.geometry.boundingSphere!.clone().applyMatrix4(dummy.matrix),lastFrame:-1};
      const k=cell(ix,iz);
      if(!occupied.has(k))occupied.set(k,[]);occupied.get(k)!.push(stone);
      type.rows.push(stone);
      exposures[zone].push(exposure);zones[zone]++;bins[band]++;
    }
  }
  const material=owner.own(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.84}));
  // Reaches are CPU broad-phase volumes. Draw just one compact prefix per
  // mineral, preserving the original source index for every contact tile.
  const stoneBox=new THREE.Box3();
  const batches=types.map(({name,geometry,rows})=>{
    rows.sort((a,b)=>a.reach-b.reach);
    const mesh=owner.own(new THREE.InstancedMesh(geometry,material,rows.length));
    mesh.name='road-'+name;mesh.userData.nearStone=true;
    // The ground shadow uses only the part above the support. Keep these
    // CPU samples aligned with draw slots without a GPU instance attribute.
    const nearExposure=new Float32Array(rows.length);mesh.userData.nearExposure=nearExposure;
    const spans:{start:number;end:number;box:THREE.Box3}[]=[],slots=new Int32Array(rows.length);
    rows.forEach((stone,i)=>{
      if(!i||stone.reach!==rows[i-1].reach)spans.push({start:i,end:i,box:new THREE.Box3()});
      const span=spans[spans.length-1];span.end=i+1;span.box.union(stone.bounds.getBoundingBox(stoneBox));
      mesh.setMatrixAt(i,stone.matrix);mesh.setColorAt(i,stone.color);slots[i]=i;nearExposure[i]=stone.exposure;
    });
    mesh.castShadow=false;mesh.receiveShadow=true;
    mesh.computeBoundingSphere();group.add(mesh);
    return {mesh,rows,spans,slots,nearExposure};
  });
  const atlas=createRockContactAtlas(owner,batches.map(({mesh})=>({mesh,heightAt})),{contactHeight:.10});
  const sinkActor={value:new THREE.Vector2()};
  const draws=batches.map(batch=>{
    const {mesh,rows}=batch,binding=atlas.getBinding(mesh)!;
    const tints=addRockContactTints(mesh,undefined,source=>rows[source].exposure);
    const attributes=[mesh.instanceMatrix,mesh.instanceColor!,binding.bounds,binding.tile,mesh.geometry.getAttribute('rockContactTint') as THREE.InstancedBufferAttribute];
    for(const a of attributes)a.setUsage(THREE.DynamicDrawUsage);
    return {...batch,binding,tints,attributes};
  });
  applyGroundSurface(material,owner,{kind:'stone',roadStone:true,contactTexture:atlas.texture,stoneSinkActor:sinkActor});
  group.userData={stones:zones.tread+zones.shoulder,placement:'washout-tread-and-shoulders',sizeBands:bins,zones,
    minerals:Object.fromEntries(types.map(t=>[t.name,t.rows.length])),reaches:draws.reduce((n,b)=>n+b.spans.length,0),batches:draws.length,
    exposure:{tread:quantiles(exposures.tread),shoulder:quantiles(exposures.shoulder)},contact:atlas.stats()};
  const projection=new THREE.Matrix4(),previous=new THREE.Matrix4(),frustum=new THREE.Frustum();
  let retained=zones.tread+zones.shoulder,frame=0,tested=0,visibleBatches=draws.length,writes=0;
  let lastX=NaN,lastZ=NaN,lastHeight=NaN;
  return Object.assign(group,{
    updateView(camera:THREE.PerspectiveCamera,height:number,player:{x:number;z:number}){
      camera.updateWorldMatrix(true,false);
      projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      const {x,z}=player;
      if(x===lastX&&z===lastZ&&height===lastHeight&&projection.equals(previous))return;
      sinkActor.value.set(x,z);
      previous.copy(projection);lastX=x;lastZ=z;lastHeight=height;
      frustum.setFromProjectionMatrix(projection,camera.coordinateSystem,camera.reversedDepth);
      const scale=height*Math.abs(camera.projectionMatrix.elements[5]),v=camera.matrixWorldInverse.elements;
      const limit=NEAR_DETAIL.draw**2;
      frame++;retained=0;tested=0;visibleBatches=0;
      for(const {mesh,rows,spans,slots,nearExposure,binding,tints,attributes} of draws){
        let n=0,dirty=false;
        for(const {start,end,box} of spans){
          const dx=Math.max(0,box.min.x-x,x-box.max.x),dz=Math.max(0,box.min.z-z,z-box.max.z);
          if(dx*dx+dz*dz>limit||!frustum.intersectsBox(box))continue;
          tested+=end-start;
          for(let i=start;i<end;i++){
            const stone=rows[i];
            if((stone.x-x)**2+(stone.z-z)**2>limit||!inDetailView(camera,frustum,stone.bounds))continue;
            const p=stone.bounds.center,depth=-(p.x*v[2]+p.y*v[6]+p.z*v[10]+v[14]);
            // A chip below a couple of CSS pixels is already represented by
            // the road pigment. Hysteresis is only for this screen-size test.
            if(stone.bounds.radius*scale/Math.max(camera.near,depth)<(stone.lastFrame===frame-1?2:2.6))continue;
            stone.lastFrame=frame;
            if(slots[n]!==i){
              slots[n]=i;nearExposure[n]=stone.exposure;
              mesh.setMatrixAt(n,stone.matrix);mesh.setColorAt(n,stone.color);dirty=true;writes++;
            }
            n++;
          }
        }
        if(dirty){
          mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor!.needsUpdate=true;
          binding.reorder(slots,n);tints.reorder(slots.subarray(0,n));
          // Preserve pending uploads across frames skipped by the renderer.
          for(const a of attributes){
            const size=Math.max(n*a.itemSize,a.updateRanges[0]?.count??0);
            a.clearUpdateRanges();a.addUpdateRange(0,size);
          }
        }
        if(dirty||mesh.count!==n){mesh.count=n;mesh.computeBoundingSphere();}
        mesh.visible=n>0;if(n)visibleBatches++;retained+=n;
      }
    },
    stats:()=>({...group.userData,retained,tested,visibleBatches,writes}),
  });
}
