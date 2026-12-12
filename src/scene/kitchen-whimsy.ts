import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {Resources} from './resources.ts';
import {woodCoordinates,woodMaterial} from './wood-grain.ts';
import type {CookingJob} from '../domain/food.ts';
import type {InventoryState} from '../domain/inventory.ts';
import {nearestPrepTable} from '../domain/kitchen-whimsy.ts';
import {RAIN_BEATS} from '../content/kitchen-whimsy.ts';
import type {WhimsyMode} from '../content/whimsy-display.ts';

export type TableLookup=(id:string)=>THREE.Object3D|null;
const ease=(t:number,a:number,b:number)=>THREE.MathUtils.smoothstep(t,a,b);
const unit=(n:number)=>Math.min(1,Math.max(0,n));

function batch(parts:THREE.BufferGeometry[]){
  const merged=mergeGeometries(parts);
  for(const g of parts)g.dispose();
  if(!merged)throw Error('Kitchen parts must have matching attributes');
  return merged;
}

/** The central slot leaves the hanging chain and steam vent clear. The hinge is on the outer rim. */
function makeLeaf(r:Resources){
  const geometry=r.geometry('split-pot-lid',()=>{
    const half=new THREE.Shape();
    half.absarc(0,0,.75,.105,Math.PI-.105,false);
    half.closePath();
    const leaf=new THREE.ExtrudeGeometry(half,{depth:.046,bevelSize:.014,bevelThickness:.012,bevelSegments:1,curveSegments:10})
      .rotateX(Math.PI/2).translate(0,.023,-.73);
    const handle=new THREE.BoxGeometry(.38,.07,.088).translate(0,.103,-.40).toNonIndexed();
    const feet=[-.125,.125].map(x=>new THREE.BoxGeometry(.067,.054,.077).translate(x,.059,-.40).toNonIndexed());
    return batch([leaf,handle,...feet].map((g,i)=>woodCoordinates(g,'board','x','split-lid-'+i,'worked')));
  });
  const leaf=new THREE.Mesh(geometry,woodMaterial(r,'#c68c4e'));
  leaf.name='split-lid-leaf';leaf.receiveShadow=true;
  return leaf;
}

/** A single soft-edged three-lobed puff. Billboarding in view space keeps it round when viewed from above. */
function makeCloud(r:Resources){
  const cloud=new THREE.Mesh(r.geometry('pot-puff',()=>new THREE.PlaneGeometry(1,1)),
    r.own(new THREE.ShaderMaterial({
      name:'pot-cloud',transparent:true,depthWrite:false,uniforms:{rise:{value:0}},
      vertexShader:`varying vec2 vUv;uniform float rise;
        void main(){
          vUv=uv;
          vec4 center=modelViewMatrix*vec4(0.,0.,0.,1.);
          center.xy+=position.xy*vec2(2.28,1.42)*(.47+.65*smoothstep(0.,.75,rise));
          gl_Position=projectionMatrix*center;
        }`,
      fragmentShader:`varying vec2 vUv;uniform float rise;
        void main(){
          vec2 q=(vUv-.5)*vec2(1.61,1.);
          float top=length(q-vec2(-.045,.09))-.265;
          float left=length(q-vec2(-.33,-.06))-.215;
          float right=length(q-vec2(.29,-.08))-.245;
          float base=length(q-vec2(-.04,-.105))-.19;
          float d=min(min(top,base),min(left,right));
          float alpha=(1.-smoothstep(-.10,.08+.13*rise,d))*smoothstep(0.,.12,rise)*(1.-smoothstep(.49,1.,rise));
          vec3 tint=mix(vec3(.46,.60,.64),vec3(1.,.94,.75),smoothstep(-.28,.12,q.y));
          gl_FragColor=vec4(tint,.88*alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })));
  cloud.visible=false;cloud.name='lifted-lid-cloud';
  return cloud;
}

function makeSplash(r:Resources){
  const shape=r.geometry('pot-rain-crown',()=>{
    const ring=new THREE.TorusGeometry(.153,.014,4,16).rotateX(Math.PI/2);
    const beads=[0,2,4].map(a=>new THREE.SphereGeometry(.029,5,3).scale(1,1.6,1)
      .translate(.14*Math.cos(a),.11+.03*Math.cos(a),.14*Math.sin(a)));
    return batch([ring,...beads]);
  });
  const splash=new THREE.Mesh(shape,r.own(new THREE.MeshBasicMaterial({
    color:'#c5efff',transparent:true,depthWrite:false,
  })));
  splash.name='lid-rain-crown';splash.visible=false;
  return splash;
}

/** The wooden handle stays over the cool front edge; only the metal tongue reaches between the two bars. */
function makeSpring(r:Resources,parent:THREE.Group,x:number,y:number){
  const handle=new THREE.Mesh(r.geometry('spring-handle',()=>woodCoordinates(
    new THREE.CylinderGeometry(.043,.06,.31,8),'round-board','y','spring-handle','worked').rotateX(Math.PI/2)),woodMaterial(r,'#bc824a'));
  handle.position.set(x,y-.045,1.08);handle.name='spring-grip';
  const tongue=new THREE.Mesh(r.geometry('turner-blade',()=>batch([
    new THREE.BoxGeometry(.084,.019,.60).translate(0,0,-.30),
    new THREE.CylinderGeometry(.041,.041,.15,8).rotateZ(Math.PI/2),
    new THREE.BoxGeometry(.08,.028,.07).translate(0,.02,-.51),
  ])),r.material('#be9560',.5));
  tongue.name='cake-turner';tongue.position.set(x,y-.039,.89);
  parent.add(handle,tongue);return tongue;
}

function conductor(){
  let spoon:THREE.Mesh|null=null;
  const rest=new THREE.Vector3(),original=new THREE.Quaternion(),pivot=new THREE.Vector3(),rotated=new THREE.Vector3();
  function restore(){
    if(!spoon)return;
    spoon.position.copy(rest);spoon.quaternion.copy(original);spoon=null;
  }
  return {
    restore,active:()=>!!spoon,
    beat(node:THREE.Object3D|undefined,p:number,strength:number){
      if(!(node instanceof THREE.Mesh))return;
      for(let parent:THREE.Object3D|null=node;parent;parent=parent.parent)if(!parent.visible)return;
      spoon=node;rest.copy(node.position);original.copy(node.quaternion);
      // The tabletop kit's vertices are already in table coordinates. Rotate about the handle end,
      // never about the table origin. All dimensions and rotations of the table remain usable.
      if(!node.geometry.boundingBox)node.geometry.computeBoundingBox();
      node.geometry.boundingBox.getCenter(pivot);
      pivot.x=node.geometry.boundingBox.min.x+.03;
      const lift=ease(p,.08,.16)*(1-ease(p,.67,.77));
      let tap=0;
      for(const t of RAIN_BEATS)tap=Math.max(tap,1-ease(Math.abs(p-t),0,.037));
      node.rotateZ(strength*lift*(1.12-1.02*tap));
      node.rotateY(strength*lift*.4*Math.sin(p*29));
      rotated.copy(pivot).applyQuaternion(node.quaternion);
      node.position.add(pivot.applyQuaternion(original)).sub(rotated);
      node.position.y+=lift*strength*(.12-.085*tap);
    },
  };
}

/** No timers or completion side effects. Every pose can be resampled at a held or restored world time. */
export function createKitchenWhimsy(r:Resources,lid:THREE.Group,spring:THREE.Group,flatbread:THREE.Mesh,barTop:number){
  const leaves=[1,-1].map(side=>{
    const leaf=makeLeaf(r);leaf.position.set(0,1.484,side*.73);
    leaf.rotation.order='YXZ';leaf.rotation.y=side>0?0:Math.PI;lid.add(leaf);return leaf;
  });
  const cloud=makeCloud(r),splash=makeSplash(r);
  lid.add(cloud,splash);
  const spoon=conductor(),base=flatbread.position.clone();
  const tongue=makeSpring(r,spring,base.x,barTop);
  const turnedHeight=barTop+flatbread.geometry.boundingBox!.max.y;
  let mode:WhimsyMode='full',flight=0,active=false;
  return {
    setWhimsyMode(value:WhimsyMode){mode=value;},
    restoreSpoon:spoon.restore,
    update(job:CookingJob|null,progress:number,reduced:boolean,rain:number,inventory?:InventoryState,lookup?:TableLookup){
      if(!job&&!active)return;
      active=!!job;
      spoon.restore();
      for(const leaf of leaves)leaf.rotation.x=0;
      cloud.visible=splash.visible=false;
      flatbread.position.copy(base);flatbread.rotation.x=tongue.rotation.x=flight=0;
      if(!job||mode==='off'||reduced||progress>=1)return;
      const strength=mode==='full'?1:.55,p=progress;
      if(spring.visible&&flatbread.visible){
        // Preload, flick up and fall in one arc. The domed face becomes the new bearing surface.
        flight=unit((p-.432)/.135);
        tongue.rotation.x=-.11*ease(p,.36,.421)*(1-ease(p,.421,.432))+.38*ease(p,.432,.45)*(1-ease(p,.45,.496));
        flatbread.position.y=THREE.MathUtils.lerp(base.y,turnedHeight,flight)+4*flight*(1-flight)*(.32+.31*strength);
        flatbread.rotation.x=Math.PI*flight;
        return;
      }
      if(!lid.visible||job.series==='oat-flatbread'||job.series==='grilled-mushrooms')return;
      if(job.series==='grain-porridge'&&lookup&&inventory&&p>.08&&p<.77){
        const table=nearestPrepTable(inventory);
        if(table)spoon.beat(lookup(table)?.getObjectByName('prep-wooden-spoon'),p,strength);
      }
      // On dry days the conducting spoon still has a visible response at the pot.
      if(rain>0||spoon.active())for(let i=0;i<RAIN_BEATS.length;i++){
        const t=(p-RAIN_BEATS[i])/.046;
        if(t<0||t>=1)continue;
        const wave=Math.sin(Math.PI*t),side=i%2===0?1:-1;
        leaves[i%2].rotation.x=wave*strength*.115;
        if(mode==='full'&&rain>0){
          splash.visible=true;splash.position.set(i%3===0?-.346:.346,1.54+wave*.054,.32*side);
          splash.scale.set(1.45*ease(t,0,1),wave,1.45*ease(t,0,1));
          splash.material.opacity=(.6+.37*rain)*(1-ease(t,.36,1));
        }
      }
      if(job.series==='grain-porridge')return;
      const open=ease(p,.677,.761)*(1-ease(p,.892,.997));
      if(open>0)for(const leaf of leaves)leaf.rotation.x=strength*open*1.08;
      if(mode==='full'&&p>.702){
        const rise=unit((p-.702)/.297);
        cloud.visible=rise<1;
        cloud.position.set(-.51*rise,1.56+1.78*rise,.12+.55*rise);
        cloud.material.uniforms.rise.value=rise;
      }
    },
    stats:()=>({lid:lid.visible,spring:spring.visible,open:Math.max(leaves[0].rotation.x,leaves[1].rotation.x),
      cloud:cloud.visible,conducting:spoon.active(),rain:splash.visible,flight}),
  };
}
