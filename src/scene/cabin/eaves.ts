import * as THREE from 'three';
import {CABIN_EXTERIOR,CABIN_WINDOW} from '../../content/cabin.ts';
import {CABIN} from '../../content/world.ts';
import {CABIN_DETAIL} from '../../content/cabin-detail.ts';
import {VALLEY_CLIMATE} from '../../content/weather.ts';
import type {WhimsyMode} from '../../content/whimsy-display.ts';
import type {WorkshopState} from '../../domain/workshop.ts';
import {heightAt} from '../../world/surface.ts';
import type {Resources} from '../resources.ts';
import type {WeatherVisualState} from '../weather-presentation.ts';
import {VANE_PIN,RAIN_CHAIN,dampMoss,endGrain,rainCatch,ridgeMount,weathercock} from './eaves-geometry.ts';

// The rain shader and tent both use this downwind vector. The carved head faces upstream.
const heading=-Math.atan2(.3,.8)-CABIN_EXTERIOR.yaw;
const clamp=THREE.MathUtils.clamp;
const {x,z,top,cups,step,waterMin,waterMax}=RAIN_CHAIN;
const {scale,yaw,threshold}=CABIN_EXTERIOR;
const base=(heightAt(CABIN.x+scale*(Math.cos(yaw)*x+Math.sin(yaw)*z),CABIN.z+scale*(Math.cos(yaw)*z-Math.sin(yaw)*x))
  -heightAt(CABIN.x,CABIN.z))/scale;

function pane(){
  // Just behind the crossed boards. The brighter side faces the existing wall sconce.
  const g=new THREE.PlaneGeometry(CABIN_WINDOW.width/scale,CABIN_WINDOW.height/scale,8,6);
  const uv=g.getAttribute('uv'),paint:number[]=[];
  for(let i=0;i<uv.count;i++){
    const u=uv.getX(i),v=uv.getY(i),border=Math.min(u,v,1-u,1-v);
    const warm=clamp(1-Math.hypot((u-.72)*.87,(v-.55)*1.1),0,1);
    const color=new THREE.Color('#d76a2e').lerp(new THREE.Color('#ffcf73'),warm).multiplyScalar(border<.02 ? .25 : .62+warm*.6);
    paint.push(color.r,color.g,color.b);
  }
  g.setAttribute('color',new THREE.Float32BufferAttribute(paint,3));
  return g;
}

export function createCabinEaves(r:Resources,cabin:THREE.Object3D){
  const group=new THREE.Group();
  group.name='cabin-eaves';cabin.add(group);
  const wood=r.own(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.78}));
  const mossMaterial=r.own(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.96}));
  const dry=new THREE.Color(1,.84,.67),damp=new THREE.Color(.63,1,.77);
  const part=(name:string,shape:THREE.BufferGeometry,material=wood)=>{
    const mesh=new THREE.Mesh(r.own(shape),material);
    mesh.name=name;mesh.receiveShadow=true;mesh.visible=false;group.add(mesh);
    return mesh;
  };
  const seat=part('cabin:vane:ridge-pin',ridgeMount());
  const bird=part('fitting-cabin:vane',weathercock());
  bird.position.set(...VANE_PIN);
  const basin=part('fitting-cabin:rain-chain',rainCatch(base));
  const tufts=part('cabin:stone-moss',dampMoss(),mossMaterial);
  const pegs=part('cabin:reclaimed-end-grain',endGrain());
  const light=r.own(new THREE.MeshBasicMaterial({vertexColors:true}));
  const windowGlow=new THREE.Mesh(r.own(pane()),light);
  windowGlow.name='cabin:wall-lamp-through-boards';windowGlow.visible=false;group.add(windowGlow);
  windowGlow.position.set(CABIN_WINDOW.x/scale,threshold.y+(CABIN_WINDOW.bottom+CABIN_WINDOW.height/2)/scale,3.368);

  // A feathered local glow on the boards and sill. It uses the same sconce,
  // with no extra point light, shadow map or post-processing pass.
  const fade=r.own(new THREE.PlaneGeometry(2.55,2.18,10,8)),uv=fade.getAttribute('uv'),falloff:number[]=[];
  for(let i=0;i<uv.count;i++){
    const radius=Math.hypot(uv.getX(i)-.50,uv.getY(i)-.50);
    falloff.push(1,.42,.105,1-THREE.MathUtils.smoothstep(radius,.08,.50));
  }
  fade.setAttribute('color',new THREE.Float32BufferAttribute(falloff,4));
  const spillLight=new THREE.Mesh(fade,r.own(new THREE.MeshBasicMaterial({
    vertexColors:true,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,
  })));
  spillLight.raycast=()=>{};
  spillLight.name='cabin:window-spill';spillLight.visible=false;group.add(spillLight);
  spillLight.position.copy(windowGlow.position);spillLight.position.z=3.643;

  const pool=part('cabin:rainwater',new THREE.CircleGeometry(1,14).rotateX(-Math.PI/2),
    r.own(new THREE.MeshStandardMaterial({color:'#719ca4',metalness:.18,roughness:.24})));
  const sparkle=r.own(new THREE.MeshStandardMaterial({color:'#9ed6e3',emissive:'#5c879a',roughness:.29}));
  const drops=r.own(new THREE.InstancedMesh(r.own(new THREE.IcosahedronGeometry(1)),sparkle,cups+1));
  drops.name='cabin:rain-chain:beads';
  drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  drops.boundingSphere=new THREE.Sphere(new THREE.Vector3(x,top/2,z),top/2+.12);
  const ripple=new THREE.Mesh(r.own(new THREE.RingGeometry(.89,1,16).rotateX(-Math.PI/2)),sparkle);
  ripple.name='cabin:rain-chain:ripple';
  drops.visible=ripple.visible=false;
  drops.raycast=ripple.raycast=()=>{};
  group.add(drops,ripple);
  const matrix=new THREE.Matrix4();
  const nearCenter=cabin.position.clone();nearCenter.y+=3*scale;
  let mode:WhimsyMode='full',disposed=false;
  function spill(rain:number,time:number){
    // One moving bead per gap. Stagger its release, accelerate down to the next
    // open cup, then start the bottom ripple at the same instant as impact.
    const phase=time*1.34,fall=.73;
    for(let i=0;i<=cups;i++){
      const u=(phase+1-i*.173)%1;
      const from=top-step*i,to=i===cups?pool.position.y:from-step+.156;
      const t=Math.min(u/fall,1),radius=u<fall ? .022+.016*rain : 0;
      matrix.makeScale(radius,radius*(1.13+t*1.78),radius);
      matrix.setPosition(x+.031,from-(from-to)*t*t,z+.023);
      drops.setMatrixAt(i,matrix);
      if(i===cups){
        const age=(u+1-fall)%1;
        ripple.visible=age<.74;
        ripple.position.set(x+.031,to+.008,z+.023);
        ripple.scale.setScalar(.044+.40*age);
      }
    }
    drops.instanceMatrix.needsUpdate=true;
  }
  return {
    group,
    setWhimsyMode(value:WhimsyMode){mode=value;},
    update(workshop:WorkshopState,weather:Pick<WeatherVisualState,'wind'|'rain'|'wetness'>,night:number,
      lamp:boolean,time:number,camera:THREE.Vector3,reduced:boolean){
      if(disposed)return;
      const d2=nearCenter.distanceToSquared(camera);
      group.visible=d2<86*86;
      if(!group.visible)return;
      const close=d2<34*34,full=mode==='full'&&!reduced&&close;
      const repaired=(workshop.upgrades.cabin?.level??0)>0;
      pegs.visible=close&&repaired;
      tufts.visible=close;
      // Wet cushions brighten and push out from the stonework. The attachment
      // plane stays put, so the cushions cannot drift away from the foundation.
      if(close){
        const wet=weather.wetness;
        mossMaterial.color.lerpColors(dry,damp,wet);
        tufts.scale.z=.85+wet*.34;
        tufts.position.z=CABIN_DETAIL.foundation.halfDepth*(1-tufts.scale.z);
      }
      windowGlow.visible=lamp;
      spillLight.visible=lamp&&close&&night>.02;
      spillLight.material.opacity=night*.19;
      if(lamp){
        const breathing=full ? .018*Math.sin(time*2.4)+.012*Math.sin(time*5.1):0;
        light.color.setScalar(.38+night*(.72+breathing));
      }
      seat.visible=bird.visible=repaired&&(workshop.upgrades['cabin:vane']?.level??0)>0;
      if(bird.visible){
        const strength=weather.wind;
        const tug=full?strength*(Math.sin(time*2.6)*.13+Math.sin(time*4.77)*.062):0;
        bird.rotation.y=heading*THREE.MathUtils.smoothstep(strength,.04,.41)+tug;
        // The bearing permits a short double nod in gusts, never a spinning propeller.
        const beat=time%11.6;
        const nod=(p:number)=>Math.max(0,1-Math.abs(beat-p)*5);
        bird.rotation.z=full&&strength>=VALLEY_CLIMATE.windy
          ?strength*(.25*nod(.53)**2+.18*nod(.92)**2):0;
      }
      basin.visible=d2<54*54&&repaired&&(workshop.upgrades['cabin:rain-chain']?.level??0)>0;
      // A decorative catchment follows the valley's saved accumulated moisture.
      // Its surface is not an additional stock of drinkable water.
      const fill=clamp(weather.wetness,0,1);
      pool.visible=basin.visible&&(fill>.015||weather.rain>.025);
      drops.visible=pool.visible&&full&&weather.rain>.025;
      ripple.visible=false;
      if(pool.visible){
        pool.position.set(x,base+waterMin+(waterMax-waterMin)*fill,z);
        pool.scale.setScalar(.378+.061*fill);
        if(drops.visible)spill(weather.rain,time);
      }
    },
    stats(){
      let draws=0,triangles=0;
      group.traverseVisible(object=>{
        if(!(object instanceof THREE.Mesh))return;
        draws++;
        triangles+=(object.geometry.index?.count??object.geometry.getAttribute('position').count)/3*
          (object instanceof THREE.InstancedMesh?object.count:1);
      });
      return {
        draws,triangles,lamp:group.visible&&windowGlow.visible,moss:group.visible&&tufts.visible,
        grain:group.visible&&pegs.visible,weathercock:group.visible&&bird.visible,yaw:bird.rotation.y,nod:bird.rotation.z,
        catchment:group.visible&&basin.visible,waterDepth:group.visible&&pool.visible?pool.position.y-base-.11:0,
        movingDrops:group.visible&&drops.visible?drops.count:0,
      };
    },
    dispose(){
      if(disposed)return;
      disposed=true;group.visible=false;group.removeFromParent();group.clear();
    },
  };
}
