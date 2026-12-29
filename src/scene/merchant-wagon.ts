import * as THREE from 'three';
import {heightAt} from '../world/surface.ts';
import {MERCHANT_TEAM} from '../content/characters.ts';
import {caravanPose} from './caravan-route.ts';
import {createDraughtDonkey} from './merchant-donkey.ts';
import type {Models} from './models.ts';

export function createMerchantWagon(models:Models){
  const {hitch,pinHeight,reach,shaftHeight,shaftRise,shaftStation}=MERCHANT_TEAM;
  const root=new THREE.Group();
  root.name='merchant-covered-wagon';
  const wagon=models.clone('merchant-wagon');
  root.add(wagon);
  const wheels=['wheelFL','wheelFR','wheelRL','wheelRR'].map(name=>wagon.getObjectByName(name)!);
  const fork=wagon.getObjectByName('draught')!;
  const pivot=new THREE.Group(),rings=new THREE.Vector3();
  pivot.name='draught-pivot';
  pivot.position.set(0,pinHeight,hitch);
  root.add(pivot);
  // Pivot around the actual pin rather than rotating about the road surface.
  const shafts=new THREE.Group();
  pivot.add(shafts);shafts.attach(fork);
  const donkey=createDraughtDonkey(models);
  donkey.group.position.set(0,-pivot.position.y,reach);
  pivot.add(donkey.group);
  root.visible=false;
  return {
    group:root,
    update(time:number,reducedMotion=false){
      const pose=caravanPose(time);
      root.visible=!!pose;
      if(!pose)return;
      const {x,z,rolled,yaw,steer,drawn,weight}=pose;
      root.position.set(x,heightAt(x,z),z);
      root.rotation.y=yaw;
      pivot.rotation.y=steer;
      // Absolute distances preserve the same pose on a time jump or reload.
      for(const wheel of wheels)wheel.rotation.x=reducedMotion?0:(rolled-yaw*wheel.position.x)/wheel.position.y;
      donkey.update(time,drawn,weight,reducedMotion);
      pivot.worldToLocal(donkey.ringCentre(rings));
      // The tips run nearly level. The loops slide fore/aft as the chest
      // moves, so aim for the shaft height at their current reach.
      const length=Math.hypot(rings.x,rings.z);
      const height=shaftHeight+shaftRise*(length-shaftStation)-pinHeight;
      const pitch=Math.asin(height/rings.length())-Math.atan2(rings.y,length);
      shafts.rotation.set(pitch,Math.atan2(rings.x,rings.z),0,'YXZ');
    },
    dispose(){donkey.dispose();root.removeFromParent();root.clear();},
  };
}
