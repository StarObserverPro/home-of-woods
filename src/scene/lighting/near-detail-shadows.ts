import {createForageShadows} from './forage-shadows.ts';
import * as THREE from 'three';
import {NEAR_DETAIL as D} from '../../content/forest-detail.ts';
import {GROUND_DEBUG_MODES} from '../../content/ground-surfaces.ts';
import type {Resources} from '../resources.ts';

const SIZE=384,SPAN=2*Math.ceil(D.shadow+.5),SCALE=SIZE/SPAN;
type Point={x:number;z:number};
type Blade={base:THREE.Vector3;fold:THREE.Vector3;tip:THREE.Vector3;width:number};
type TuftStamp={pixels:Uint32Array;lastUse:number};
type Batch={mesh:THREE.InstancedMesh;grass:boolean;count:number;version:number;restore:boolean;
  footprints:Float32Array;length:number;stamps:Map<number,TuftStamp>};

/** Two independent masks on the actual soil, never floating decals. Red is
 * root contact on indirect light, green is a short projection on the sun.
 * Both use max coverage, including at a crowded edge of a grass colony. */
export function createNearDetailShadows(owner:Resources,soil:THREE.Material,roots:THREE.Object3D[]){
  const forage=createForageShadows(D.shadow);
  let produce=0;
  const batches:Batch[]=[];
  for(const root of roots)root.traverse(mesh=>{
    if(!(mesh instanceof THREE.InstancedMesh)||(!mesh.userData.nearGrass&&!mesh.userData.nearStone))return;
    if(mesh.castShadow)throw new Error('A small detail must have a single shadow owner: '+mesh.name);
    batches.push({mesh,grass:!!mesh.userData.nearGrass,count:-1,version:-1,restore:false,
      footprints:new Float32Array(mesh.instanceMatrix.count*2),length:0,stamps:new Map()});
  });
  const data=new Uint8Array(SIZE*SIZE*2);
  const texture=owner.own(new THREE.DataTexture(data,SIZE,SIZE,THREE.RGFormat));
  texture.magFilter=texture.minFilter=THREE.LinearFilter;
  texture.generateMipmaps=false;texture.unpackAlignment=1;texture.needsUpdate=true;
  const frame=new THREE.Vector4(),enabled={value:0};
  const compile=soil.onBeforeCompile,key=soil.customProgramCacheKey();
  // Installed on the terrain alone, before the shared sun and AO wrappers.
  soil.customProgramCacheKey=()=>key+':near-detail-rg-v2';
  soil.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    const anchor='#include <lights_fragment_begin>';
    if(!shader.fragmentShader.includes(anchor)||!shader.uniforms.uGroundDebug)throw new Error('Missing ground lighting inputs');
    Object.assign(shader.uniforms,{howNearMask:{value:texture},howNearFrame:{value:frame},howNearEnabled:enabled});
    shader.fragmentShader=`#define HOW_NEAR_DETAIL
      uniform sampler2D howNearMask;
      uniform vec4 howNearFrame;
      uniform float howNearEnabled;
    `+shader.fragmentShader.replace(anchor,`
      vec2 howNearShade=vec2(0.);
      if(howNearEnabled>.5 && uGroundDebug!=${GROUND_DEBUG_MODES.indexOf('detail-shadow-off')}){
        vec2 delta=vSurfaceWorld.xz-howNearFrame.zw;
        float d2=dot(delta,delta);
        if(d2<${(D.shadow**2).toFixed(2)}){
          vec2 uv=(vSurfaceWorld.xz-howNearFrame.xy)/${SPAN.toFixed(1)}+.5;
          vec2 coverage=textureLod(howNearMask,uv,0.).rg;
          // Recover the planted edge after bilinear filtering. Keep some
          // linear coverage so sub-texel blade tips do not break into dots.
          howNearShade=mix(coverage,smoothstep(vec2(.10,.14),vec2(.37,.59),coverage)*vec2(.43,.78),.72)*
            (1.-smoothstep(${((D.shadow-D.fade)**2).toFixed(2)},${(D.shadow**2).toFixed(2)},d2));
        }
      }
      ${anchor}`);
  };
  soil.needsUpdate=true;

  // A feathered, oriented footprint in world XZ, clipped to its own few texels.
  function stamp(channel:0|1,x:number,z:number,dx:number,dz:number,rx:number,rz:number,opacity:number,lift:number){
    const length=Math.sqrt(dx*dx+dz*dz);
    if(length>1e-6){dx/=length;dz/=length;}else{dx=1;dz=0;}
    const cx=(x-frame.x)*SCALE+SIZE*.5-.5,cz=(z-frame.y)*SCALE+SIZE*.5-.5;
    // Penumbra is measured in world units. A nearly flush chip has a narrow
    // transition even on a large footprint. The lower bound covers a texel.
    const edge=penumbra(lift),r=Math.min(rx,rz);
    const hardness=Math.max(.65,(r+edge)/(4*edge));
    rx=(rx+edge)*SCALE;rz=(rz+edge)*SCALE;
    const ux=dx/rx,uz=dz/rx,vx=-dz/rz,vz=dx/rz;
    const extentX=Math.abs(dx)*rx+Math.abs(dz)*rz,extentZ=Math.abs(dz)*rx+Math.abs(dx)*rz;
    const left=Math.max(0,Math.ceil(cx-extentX)),right=Math.min(SIZE-1,Math.floor(cx+extentX));
    const top=Math.max(0,Math.ceil(cz-extentZ)),bottom=Math.min(SIZE-1,Math.floor(cz+extentZ));
    for(let row=top;row<=bottom;row++){
      const a=(row-cz)*uz,b=(row-cz)*vz;
      for(let col=left;col<=right;col++){
        const u=(col-cx)*ux+a,v=(col-cx)*vx+b;
        const t=Math.max(0,Math.min(1,(1-u*u-v*v)*hardness));
        const offset=(row*SIZE+col)*2+channel;
        data[offset]=Math.max(data[offset],Math.round(opacity*t*t*(3-2*t)));
      }
    }
  }
  // Distance from the receiver, independent of camera scale. Ramp the
  // transition width from the planted base up to the lifted tip.
  const penumbra=(lift:number)=>.52/SCALE+.055*lift;
  // Sparse, world-texel-aligned stamps for the currently projected tufts.
  // A half-unit scroll copies their coverage, without rerasterizing the
  // folded blades. Neither offscreen tufts nor old sun directions are kept.
  const scratch=new Uint8Array(SIZE*SIZE),touched:number[]=[];
  function stroke(x0:number,z0:number,x1:number,z1:number,r0:number,r1:number,h0:number,h1:number){
    const ax=x0*SCALE+SIZE*.5-.5,az=z0*SCALE+SIZE*.5-.5;
    const dx=(x1-x0)*SCALE,dz=(z1-z0)*SCALE,inv=1/Math.max(.001,dx*dx+dz*dz);
    const pad=(Math.max(r0,r1)+penumbra(h1))*SCALE;
    const loX=Math.max(0,Math.ceil(ax+Math.min(0,dx)-pad)),hiX=Math.min(SIZE-1,Math.floor(ax+Math.max(0,dx)+pad));
    const loZ=Math.max(0,Math.ceil(az+Math.min(0,dz)-pad)),hiZ=Math.min(SIZE-1,Math.floor(az+Math.max(0,dz)+pad));
    for(let z=loZ;z<=hiZ;z++)for(let x=loX;x<=hiX;x++){
      const u=x-ax,v=z-az,t=Math.min(1,Math.max(0,(u*dx+v*dz)*inv));
      const d=Math.sqrt((u-t*dx)**2+(v-t*dz)**2)/SCALE;
      const radius=r0+(r1-r0)*t,edge=penumbra(h0+(h1-h0)*t);
      const cover=Math.max(0,Math.min(1,.5+(radius-d)/(2*edge)));
      const offset=z*SIZE+x,value=Math.round(203*cover*cover*(3-2*cover));
      if(value>scratch[offset]){
        if(!scratch[offset])touched.push(offset);
        scratch[offset]=value;
      }
    }
  }
  let lastSunX=NaN,lastSunZ=NaN,updates=0,tufts=0,stones=0,active=false,generation=0,stampBuilds=0;
  // Quantize the light's ground displacement, not time. A frame with stable
  // content only checks batch revisions and moves the radial fade uniform.
  function update(player:Point,sun:THREE.Vector3){
    const step=12/SCALE,x=Math.round(player.x/step)*step,z=Math.round(player.z/step)*step;
    const sx=Math.round(-sun.x/Math.max(.36,sun.y)*24)/24,sz=Math.round(-sun.z/Math.max(.36,sun.y)*24)/24;
    const sunChanged=lastSunX!==sx||lastSunZ!==sz;
    let changed=forage.changed(x,z)||frame.x!==x||frame.y!==z||sunChanged,dirty=changed;
    frame.set(x,z,player.x,player.z);
    for(const b of batches){
      const n=b.mesh.visible?b.mesh.count:0,revision=b.mesh.instanceMatrix.version;
      if(b.count!==n||n>0&&b.version!==revision)dirty=true;
      b.count=n;b.version=revision;
    }
    if(!dirty)return;
    // Walking across the 9-unit draw boundary can rewrite many draw slots
    // without changing a single shadow. Compare only the inner source list.
    lastSunX=sx;lastSunZ=sz;
    for(const b of batches){
      if(sunChanged)b.stamps.clear();
      const m=b.mesh.instanceMatrix.array;
      let length=0;
      for(let j=0;j<b.count*16;j+=16){
        const px=m[j+12],pz=m[j+14];
        if((px-x)**2+(pz-z)**2>D.shadow**2)continue;
        if(b.footprints[length]!==px||b.footprints[length+1]!==pz)changed=true;
        b.footprints[length++]=px;b.footprints[length++]=pz;
      }
      if(length!==b.length)changed=true;
      b.length=length;
    }
    if(!changed)return;
    tufts=stones=0;generation++;
    for(const b of batches){
      const m=b.mesh.instanceMatrix.array;
      for(let j=0;j<b.count*16;j+=16){
        // These decoration batches are already rooted in world coordinates.
        const px=m[j+12],pz=m[j+14];
        if((px-x)**2+(pz-z)**2>D.shadow**2)continue;
        if(!tufts&&!stones)data.fill(0);
        const ax=m[j],az=m[j+2],bx=m[j+8],bz=m[j+10];
        const width=Math.sqrt(ax*ax+az*az),depth=Math.sqrt(bx*bx+bz*bz);
        // Project onto the local support plane. Its normal is the planted
        // local Y axis. Limit projection only at a grazing sun angle.
        const sy=Math.sqrt(m[j+4]**2+m[j+5]**2+m[j+6]**2);
        const inv=1/Math.max(.42*sy,m[j+5]-sx*m[j+4]-sz*m[j+6],.0001);
        const dx=m[j+4]+sx*sy*sy*inv,dz=m[j+6]+sz*sy*sy*inv;
        if(b.grass){
          tufts++;
          stamp(0,px,pz,ax,az,.123*width,.103*depth,91,0);
          const id=b.mesh.userData.nearGrassSlots[j/16],ox=Math.round(px*SCALE),oz=Math.round(pz*SCALE);
          let patch=b.stamps.get(id);
          if(!patch){
            const blades:Blade[]=b.mesh.geometry.userData.shadowBlades;
            const fx=px-ox/SCALE,fz=pz-oz/SCALE;
            for(const {base,fold,tip,width:bladeWidth} of blades){
              const x0=fx+ax*base.x+bx*base.z,z0=fz+az*base.x+bz*base.z;
              const x1=fx+ax*fold.x+bx*fold.z+dx*fold.y,z1=fz+az*fold.x+bz*fold.z+dz*fold.y;
              const x2=fx+ax*tip.x+bx*tip.z+dx*tip.y,z2=fz+az*tip.x+bz*tip.z+dz*tip.y;
              const w=bladeWidth*width;
              stroke(x0,z0,x1,z1,w*.8,w,0,fold.y*sy);
              stroke(x1,z1,x2,z2,w,.002,fold.y*sy,tip.y*sy);
            }
            const pixels=new Uint32Array(touched.length);
            for(let i=0;i<touched.length;i++){
              const p=touched[i];pixels[i]=(p<<8)|scratch[p];scratch[p]=0;
            }
            touched.length=0;patch={pixels,lastUse:generation};b.stamps.set(id,patch);stampBuilds++;
          }
          patch.lastUse=generation;
          const tx=ox-Math.round(frame.x*SCALE),tz=oz-Math.round(frame.y*SCALE);
          for(const packed of patch.pixels){
            const p=packed>>>8,x=p%SIZE+tx,z=Math.floor(p/SIZE)+tz;
            if(x<0||x>=SIZE||z<0||z>=SIZE)continue;
            const at=2*(z*SIZE+x)+1;data[at]=Math.max(data[at],packed&255);
          }
        }else{
          stones++;
          const lift=Math.max(0,b.mesh.userData.nearExposure[j/16]);
          const scale=Math.min(1,Math.max(width,depth)*18);
          const shift=.82*lift/Math.max(sy,.0001);
          // The plant transform encloses the whole stone, including its
          // buried skirt. Keep contact inside the lip and let the sun offset
          // reveal a short silhouette on the side away from the light.
          stamp(0,px,pz,ax,az,width*.86+.005,depth*.82+.005,108*scale,0);
          stamp(1,px+dx*shift,pz+dz*shift,ax,az,width*.92+.003,depth*.88+.003,196*scale,lift);
        }
      }
    }
    for(const b of batches)for(const [id,patch] of b.stamps)if(patch.lastUse!==generation)b.stamps.delete(id);
    if(!tufts&&!stones&&forage.active())data.fill(0);
    produce=forage.project(sx,sz,stamp);
    active=tufts+stones+produce>0;enabled.value=active?1:0;
    if(active){texture.needsUpdate=true;updates++;}
  }
  return {update,texture,addForage:forage.add,
    beforeReflection(){
      enabled.value=0;
      for(const b of batches){b.restore=b.mesh.visible;b.mesh.visible=false;}
    },
    afterReflection(){
      for(const b of batches)b.mesh.visible=b.restore;
      enabled.value=active?1:0;
    },
    stats:()=>({tufts,stones,produce,active,updates,stampBuilds,bytes:data.byteLength,drawRadius:D.draw,shadowRadius:D.shadow}),
  };
}
