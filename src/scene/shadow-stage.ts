import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {CAMP_PROPS,DINING_SEAT,VIEWS} from '../content/scene-props.ts';
import {STUMP_SEATING} from '../content/seating.ts';
import type {WhimsyMode} from '../content/whimsy-display.ts';
import {heightAt} from '../world/surface.ts';
import type {Resources} from './resources.ts';
import type {SeatContact} from './seated-pose.ts';
import {createShadowPlay} from './shadow-plays.ts';

// One batched wooden spindle and its two ochre bindings on the outer face of
// the east post. Nothing crosses the fire's hook/grill/smoker socket.
function createRoller(r:Resources){
  const parts:THREE.BufferGeometry[]=[];
  function cylinder(x:number,y:number,z:number,length:number,radius:number,colour:number,alongX=true){
    const g=new THREE.CylinderGeometry(radius,radius,length,9);
    if(alongX)g.rotateZ(Math.PI/2);
    const c=new THREE.Color(colour),count=g.attributes.position.count;
    const colors=new THREE.BufferAttribute(new Float32Array(count*3),3);
    for(let i=0;i<count;i++)colors.setXYZ(i,c.r,c.g,c.b);
    g.setAttribute('color',colors);
    parts.push(g.translate(x,y,z));
  }
  cylinder(0,0,0,2.78,.076,0x724124);
  cylinder(0,0,0,2.40,.094,0xe2ba7d);
  for(const d of [-1,1]){
    cylinder(1.1*d,0,0,.074,.106,0x953c22);
    cylinder(1.30*d,0,0,.089,.12,0xaf652f);
  }
  cylinder(-.52,-.04,-.185,.28,.17,0x815232,false);
  const merged=mergeGeometries(parts)!;
  parts.forEach(p=>p.dispose());
  const spool=new THREE.Mesh(r.own(merged),r.own(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.87})));
  spool.receiveShadow=true;spool.name='shadow-play:rolled-linen';
  return spool;
}

export function createShadowStage(r:Resources,fitting:THREE.Group,support:THREE.Group){
  fitting.position.set(2.14,2.46,-.52);
  fitting.rotation.y=Math.PI/2;
  let mode:WhimsyMode='full',running=false,age=0,lastTick=-1,story='',act=0;
  let spool:THREE.Mesh|undefined,play:ReturnType<typeof createShadowPlay>|undefined;
  const floor=heightAt(CAMP_PROPS.fire.x,CAMP_PROPS.fire.z);
  const reset=()=>{age=0;lastTick=-1;};
  return {
    setMode(m:WhimsyMode){mode=m;},
    setPage(id:string,page:number,count:number){
      if(!Number.isSafeInteger(page)||!Number.isSafeInteger(count)||page<0||page>=count)return;
      const beat=Math.round(2*page/Math.max(1,count-1));
      if(id===story&&beat===act)return;
      story=id;act=beat;reset();
    },
    update(dt:number,reading:boolean,seat:SeatContact|null,burning:boolean,reducedMotion:boolean){
      const installed=fitting.visible&&support.visible;
      if(installed&&!spool){spool=createRoller(r);fitting.add(spool);}
      if(spool)spool.visible=installed;
      if(!reading)story='';
      const seated=seat&&Math.hypot(seat.x-DINING_SEAT.x,seat.z-DINING_SEAT.z)<STUMP_SEATING.radius;
      running=!!(installed&&reading&&seated&&burning&&mode!=='off');
      if(!running||!story){
        if(play)play.paper.visible=false;
        reset();return;
      }
      if(!play){play=createShadowPlay(r);fitting.add(play.paper);}
      play.paper.visible=true;
      // A single short gesture on each new story paragraph. Afterwards the
      // page rests without further buffer writes, even if the reader lingers.
      age=Math.min(2,age+Math.min(.1,Math.max(0,dt)));
      const tick=reducedMotion||mode==='simple'?32:Math.floor(age*16);
      if(lastTick===tick)return;
      lastTick=tick;
      play.print(story,act,tick/32);
      const unfold=THREE.MathUtils.smoothstep(tick,0,6);
      play.paper.scale.y=.38+unfold*.62;
      play.paper.position.y=-1.2*play.paper.scale.y;
    },
    frame(width:number,height:number,yaw:number=DINING_SEAT.facing-.55,elevation:number=VIEWS.meal.elevation,zoom=1){
      if(!running||width<=0||height<=0)return null;
      // The existing timber reader docks to the right, or below on phones.
      // Keep borrowed camera gesture deltas; closing the book restores the
      // navigation camera without writing a changed player pose.
      const below=width<=700&&width<height;
      const panelX=below?0:Math.min(466,width*.56),panelY=below?height*.59:0;
      const distance=7.2;
      const pixels=Math.min((width-panelX)/5.28,(height-panelY)/3.85);
      return {
        x:CAMP_PROPS.fire.x+2.38,y:floor+1.23,z:CAMP_PROPS.fire.z+.56,
        yaw:1.76+yaw-(DINING_SEAT.facing-.55),elevation:.18+elevation-VIEWS.meal.elevation,
        distance,zoom:zoom*pixels*2*distance*Math.tan(Math.PI/9)/height,
        offsetX:panelX*.5,offsetY:panelY*.5,
      };
    },
    stats:()=>({
      installed:fitting.visible&&support.visible,active:running&&!!play?.paper.visible,
      story:running?story:null,act:running?act:null,tick:lastTick,
      triangles:play?.paper.visible?play.paper.geometry.drawRange.count/3:0,
    }),
  };
}
