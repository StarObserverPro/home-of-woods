import * as THREE from 'three';
import {heightAt} from '../world/surface.ts';
import {caravanPose} from './caravan-route.ts';
import type {Resources} from './resources.ts';

export function createMerchantWagon(r:Resources,wagon:THREE.Group) {
  const root=new THREE.Group();root.name='merchant-covered-wagon';
  root.add(wagon);
  const wheels=['wheelFL','wheelFR','wheelRL','wheelRR'].map(name=>wagon.getObjectByName(name)!);
  const dark=r.material('#60482e');
  const fur=r.material('#bca47f'),furDark=r.material('#826c4c'),nose=r.material('#e6ccaa');
  const box=(parent:THREE.Group,w:number,h:number,d:number,material:THREE.Material,x:number,y:number,z:number)=>{
    const m=new THREE.Mesh(r.geometry('merchant-box-'+w+'-'+h+'-'+d,()=>new THREE.BoxGeometry(w,h,d)),material);
    m.position.set(x,y,z);m.castShadow=m.receiveShadow=true;parent.add(m);return m;
  };
  const donkey=new THREE.Group();donkey.position.z=3.55;root.add(donkey);
  const harness=r.material('#765636',.88);
  for(const side of [-1,1]){
    const trace=box(root,.045,.045,Math.hypot(.89,1.05),harness,side*.39,.715,3.125);
    trace.rotation.x=-Math.atan2(.89,1.05);
  }
  const barrel=(parent:THREE.Group,top:number,bottom:number,height:number,material:THREE.Material,x:number,y:number,z:number,segments=7)=>{
    const m=new THREE.Mesh(r.geometry('merchant-cylinder-'+top+'-'+bottom+'-'+height,()=>new THREE.CylinderGeometry(top,bottom,height,segments)),material);
    m.position.set(x,y,z);m.castShadow=true;parent.add(m);return m;
  };
  const belly=new THREE.Mesh(r.geometry('merchant-donkey-body',()=>new THREE.SphereGeometry(.54,8,5)),fur);
  belly.name='donkey-body';belly.scale.set(1,.82,1.65);belly.position.y=1.35;donkey.add(belly);
  const bellyBand=new THREE.Mesh(r.geometry('merchant-donkey-belly-band',()=>new THREE.CylinderGeometry(1,1,.15,10).rotateX(Math.PI/2)),harness);
  bellyBand.scale.set(.55,.454,1);bellyBand.position.set(0,1.35,.10);donkey.add(bellyBand);
  const legs:{leg:THREE.Mesh;hoof:THREE.Mesh;z:number;phase:number}[]=[];
  // The belly tapers near each shoulder. Anchor the upper ends inside
  // the solid, then solve each leg from that socket to its own hoof.
  const hip=belly.position.y,ankle=.105,legLength=hip-ankle;
  for(const x of [-.245,.245])for(const z of [-.485,.485]){
    const leg=barrel(donkey,.135,.085,legLength,furDark,x,(hip+ankle)*.5,z);
    const hoof=box(donkey,.21,.17,.28,dark,x,.085,z+.02);
    leg.name='donkey-leg';hoof.name='donkey-hoof';
    legs.push({leg,hoof,z,phase:(x<0?0:.5)+(z<0?0:.25)});
  }
  const neck=barrel(donkey,.25,.32,.9,fur,.0,1.76,.68);
  neck.rotation.x=-.31;
  const head=new THREE.Group();head.position.set(0,2.08,.93);donkey.add(head);
  const skull=box(head,.47,.46,.74,fur,0,0,.08);
  skull.rotation.x=-.08;
  box(head,.42,.27,.3,nose,0,-.16,.50);
  for(const side of [-1,1]){
    const ear=barrel(head,.055,.115,.47,furDark,side*.18,.45,-.07,5);
    ear.rotation.z=side*.16;
    const eye=new THREE.Mesh(r.geometry('merchant-donkey-eye',()=>new THREE.SphereGeometry(.043,5,4)),dark);
    eye.position.set(side*.25,.08,.37);head.add(eye);
  }
  barrel(donkey,.065,.025,.72,furDark,0,1.24,-.92).rotation.x=.4;
  root.visible=false;
  return {
    group:root,
    update(time:number,reducedMotion=false){
      const pose=caravanPose(time);root.visible=!!pose;
      if(!pose)return;
      const {x,z,rolled,yaw}=pose;
      root.position.set(x,heightAt(x,z),z);
      root.rotation.y=yaw;
      // Absolute travel keeps rolling deterministic after a clock jump.
      for(const wheel of wheels)wheel.rotation.x=reducedMotion?0:(rolled-yaw*wheel.position.x)/wheel.position.y;
      const amount=reducedMotion?0:pose.weight;
      const distance=rolled-yaw*1.7;
      const sin=Math.sin(yaw),cos=Math.cos(yaw);
      for(const part of legs){
        const t=(distance/1.12+part.phase)%1;
        const offset=amount*(t<.5?.28-1.12*t:-.28*Math.cos((t-.5)*Math.PI*2));
        const along=donkey.position.z+part.z+.02+offset,side=part.hoof.position.x;
        const surface=heightAt(x+side*cos+along*sin,z-side*sin+along*cos)-root.position.y;
        const lift=surface+(t>.5?.12*amount*Math.sin((t-.5)*Math.PI*2)**2:0);
        part.hoof.position.setY(.085+lift).setZ(part.z+.02+offset);
        part.leg.position.setY((hip+ankle+lift)*.5).setZ(part.z+offset*.5);
        part.leg.rotation.x=-Math.atan2(offset,legLength-lift);
        part.leg.scale.y=Math.hypot(offset,legLength-lift)/legLength;
      }
      head.position.y=2.08+amount*.036*Math.sin(distance*4*Math.PI/1.12);
      head.rotation.y=pose.parked&&!reducedMotion?.055*Math.sin(time*.6):0;
    },
    dispose(){root.removeFromParent();root.clear();},
  };
}
