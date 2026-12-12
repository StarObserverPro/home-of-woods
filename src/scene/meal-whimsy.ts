import * as THREE from 'three';
import {AFTER_MEAL_WARMTH as W, FIRST_MEAL_FLOURISHES} from '../content/meal-whimsy.ts';
import type {WhimsyMode} from '../content/whimsy-display.ts';
import type {MealCommitted} from '../domain/food.ts';
import type {CharacterContactPatch} from './lighting/character-contact-shadows.ts';
import type {Resources} from './resources.ts';
import {breadYawn,type createOatFlatbread} from './oat-flatbread.ts';

const {smoothstep}=THREE.MathUtils;
const tau=2*Math.PI;
const cream=new THREE.Color('#fff4cf'),apricot=new THREE.Color('#ffbd6d'),amber=new THREE.Color('#da7140');
// Two 14-ring caps or at most a pair of 11-ring curls at each footprint.
const sides=10,ringLimit=Math.max(2*14,W.simultaneous*2*11);
const cos=Array.from({length:sides},(_,i)=>Math.cos(tau*i/sides));
const sin=Array.from({length:sides},(_,i)=>Math.sin(tau*i/sides));

/** One translucent, depth-tested batch. In the hands it is bowl-relative
 * vapour. After the meal the same buffer holds curls at planted soles. */
function createSteam(r:Resources,group:THREE.Group){
  const geometry=r.own(new THREE.BufferGeometry());
  const pos=new THREE.BufferAttribute(new Float32Array(ringLimit*sides*3),3).setUsage(THREE.DynamicDrawUsage);
  const tint=new THREE.BufferAttribute(new Float32Array(ringLimit*sides*4),4).setUsage(THREE.DynamicDrawUsage);
  const faces=new THREE.BufferAttribute(new Uint16Array(ringLimit*sides*6),1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position',pos).setAttribute('color',tint).setIndex(faces);
  const material=r.own(new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false}));
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='菌伞与脚边的暖气';mesh.visible=false;mesh.frustumCulled=false;
  mesh.matrixAutoUpdate=false;group.add(mesh);
  let rings=0,count=0;
  function ring(x:number,y:number,z:number,radius:number,tone:THREE.Color,alpha:number,start=false,flute=0){
    const base=rings++*sides;
    for(let i=0;i<sides;i++){
      const a=base+i,b=base+(i+1)%sides;
      const variation=(i%2?1:-1)*flute;
      pos.setXYZ(a,x+radius*cos[i],y+radius*variation,z+radius*sin[i]);
      tint.setXYZW(a,tone.r,tone.g,tone.b,alpha*(1+variation*2));
      if(!start){
        faces.array[count++]=a-sides;faces.array[count++]=a;faces.array[count++]=b;
        faces.array[count++]=a-sides;faces.array[count++]=b;faces.array[count++]=b-sides;
      }
    }
  }
  function commit(world:boolean){
    mesh.visible=count>0;
    if(mesh.visible){
      if(world)mesh.matrix.copy(group.matrixWorld).invert();
      else mesh.matrix.identity();
      mesh.matrixWorldNeedsUpdate=true;
      geometry.setDrawRange(0,count);
      pos.needsUpdate=tint.needsUpdate=faces.needsUpdate=true;
    }
    rings=count=0;
  }
  // Stem grows out of the soup; a fluted skirt unfurls, then the whole
  // cap thins into air. Keep it forward of the nose as the bowl tips.
  function cap(p:THREE.Vector3,t:number,side:number,scale:number,opacity:number){
    if(t<=0||t>=1)return;
    const rise=smoothstep(t,0,.74);
    const show=smoothstep(t,0,.26)*(1-smoothstep(t,.58,1))*opacity;
    const r=scale*(.03+.083*smoothstep(t,.08,.42)+.028*rise);
    const x=p.x+side*scale*(.055+.16*rise),z=p.z+.078+.045*rise;
    const y=p.y+.075+scale*(.055+.275*rise);
    for(let i=0;i<=6;i++){
      const q=i/6;
      ring(THREE.MathUtils.lerp(p.x,x,q)+side*Math.sin(q*tau)*.019*scale,
        THREE.MathUtils.lerp(p.y+.072,y,q),z-.06*(1-q),r*(.14+.18*(1-q)**2),cream,
        show*(.75-.59*(1-q)**2),i===0);
    }
    ring(x,y+.16*r,z,r*.36,cream,show*.7,false,.075);
    ring(x,y+.02*r,z,r*.85,apricot,show*.8,false,.09);
    ring(x,y+.11*r,z,r,cream,show*.88,false,.045);
    ring(x,y+.28*r,z,r*.99,amber,show*.83,false,.02);
    ring(x,y+.65*r,z,r*.72,apricot,show*.88);
    ring(x,y+.81*r,z,r*.37,cream,show*.68);
    ring(x,y+.85*r,z,0,cream,show*.5);
  }
  function curl(p:THREE.Vector3,t:number,side:number,scale:number){
    const fade=smoothstep(t,0,.16)*(1-smoothstep(t,.4,1));
    const radius=scale*(.032+.017*t);
    for(let i=0;i<=10;i++){
      const q=i/10,theta=(q*.93-t*.36)*tau;
      ring(p.x+side*scale*(.043+.072*Math.sin(theta)*q),p.y+.035+.14*t+q*scale*(.14+.25*t),
        p.z+.053*scale*q*Math.cos(theta),radius*Math.sin(q*Math.PI)**.75,q>.48?cream:apricot,fade*.72,i===0);
    }
  }
  return {cap,curl,commit,hide(){mesh.visible=false;},triangles:()=>mesh.visible?geometry.drawRange.count/3:0};
}

type Patch=Pick<CharacterContactPatch,'id'|'center'|'lift'>;

export function createMealWhimsy(r:Resources,group:THREE.Group,bowl:THREE.Group,flatbread:ReturnType<typeof createOatFlatbread>){
  const yawn=breadYawn(r,flatbread);
  let steam:ReturnType<typeof createSteam>|undefined;
  const tracks=Array.from({length:W.simultaneous},()=>({point:new THREE.Vector3(),age:W.lifetime as number,side:1}));
  let remaining=0,issued=0,lastSide=0,walking=false,quiet=false,opening=0,caps=0;
  const last=new THREE.Vector3();
  function clear(){
    remaining=issued=lastSide=opening=caps=0;walking=false;
    for(const track of tracks)track.age=W.lifetime;
    steam?.hide();yawn(0);
  }
  function update(event:MealCommitted|null,elapsed:number,finished:boolean,dt:number,moving:boolean,mode:WhimsyMode,reduced:boolean){
    if(!event&&!remaining)return;
    if(mode==='off'||reduced){if(remaining||opening||caps)clear();return;}
    quiet=mode==='simple';
    if(remaining>0){
      remaining-=dt;walking=moving&&dt>0;
      for(const track of tracks)track.age+=dt;
      if(remaining<=0)clear();
    }
    const serving=event?.firstMealOfDay?FIRST_MEAL_FLOURISHES.get(event.itemId):undefined;
    if(!serving)return;
    if(finished){
      clear();
      if(serving.warm)remaining=W.seconds;
      return;
    }
    if(serving.yawn&&flatbread.visible){
      // A long intake, a moment held open and a quick exhale as the hands lower.
      opening=smoothstep(elapsed,2.03,2.77)*(1-smoothstep(elapsed,2.91,3.42))*(quiet?.55:1);
      yawn(opening);
    }
    if(serving.cap&&bowl.visible){
      const t=(elapsed-.90)/1.84;
      if(t>0&&t<1){
        steam??=createSteam(r,group);
        steam.cap(bowl.position,t,1,1,quiet?.7:1);
        const second=(t-.21)*1.27;
        caps=!quiet&&second>0&&second<1?2:1;
        if(caps===2)steam.cap(bowl.position,second,-1,.62,.8);
        steam.commit(false);
      }else if(caps){caps=0;steam?.hide();}
    }
  }
  // Called after posing, reusing the same ground contacts that cast the sole
  // shadows. No proxy footprints while sitting, turning in place or airborne.
  function warmFootsteps(contacts:readonly Patch[]){
    if(remaining<=0)return;
    if(walking&&issued<(quiet?W.quietSteps:W.steps)){
      for(const {id,center,lift} of contacts){
        const side=id==='player:foot:l'?1:id==='player:foot:r'?-1:0;
        if(!side||side===lastSide||lift>.065||issued&&center.distanceToSquared(last)<.28)continue;
        const track=tracks.find(s=>s.age>=W.lifetime);
        if(!track)break;
        track.point.copy(center);track.side=lastSide=side;track.age=0;
        last.copy(center);issued++;break;
      }
    }
    let active=0;
    for(const {point,side,age} of tracks){
      if(age>=W.lifetime)continue;
      active++;
      steam??=createSteam(r,group);
      steam.curl(point,age/W.lifetime,side,quiet?.74:1);
      if(!quiet&&age>.10)steam.curl(point,(age-.10)/(W.lifetime-.10),-side,.63);
    }
    if(active)steam!.commit(true);
    else if(issued>=(quiet?W.quietSteps:W.steps))clear();
    else steam?.hide();
  }
  return {update,warmFootsteps,clear,hasSteam:()=>!!steam,
    stats:()=>({caps,opening,warm:remaining>0,steps:issued,triangles:steam?.triangles()??0})};
}
