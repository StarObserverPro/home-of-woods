import * as THREE from 'three';
import {GUEST_DISHES,GUEST_HEARTH} from '../content/npcs/ridge-neighbour/hearth.ts';
import type {NpcVisit} from '../domain/npc-visit.ts';
import type {Resources} from './resources.ts';
import {campWoodBowl} from './camp-timber.ts';
import {woodMaterial} from './wood-grain.ts';
import {createGrilledMushrooms} from './grilled-mushrooms.ts';
import {createOatFlatbread} from './oat-flatbread.ts';
import {poseHandAt} from './seated-pose.ts';

type Serving=typeof GUEST_DISHES[keyof typeof GUEST_DISHES]['kind']|'fan';

/** A personal bowl and leaf fan travel with the guest. These are presentation props only. */
function makeHeld(r:Resources,kind:Serving){
  const root=new THREE.Group();root.name='ridge-guest:'+kind;
  const shape=(name:string,make:()=>THREE.BufferGeometry,color:string)=>{
    const mesh=new THREE.Mesh(r.geometry('guest:'+name,make),r.material(color,.82));
    mesh.receiveShadow=true;root.add(mesh);return mesh;
  };
  if(kind==='fan'){
    const blade=shape('fan',()=>new THREE.SphereGeometry(1,12,5),'#b9b96b');
    blade.scale.set(.18,.014,.232);blade.position.z=.335;
    const stem=shape('stem',()=>new THREE.CylinderGeometry(.007,.019,.5,6),'#ab7841');
    stem.rotation.x=Math.PI/2;stem.position.z=.20;
  }else if(kind==='soup'||kind==='porridge'){
    const wood=new THREE.Mesh(r.geometry('camp-life:bowl',()=>campWoodBowl(.258,.174,'meal-bowl').translate(0,-.076,0)),
      woodMaterial(r,'#bc925e',.80));
    wood.receiveShadow=true;root.add(wood);root.scale.setScalar(.78);
    const soup=shape('broth',()=>new THREE.CircleGeometry(.214,12),kind==='soup'?'#ba7838':'#ebd68c');
    soup.rotation.x=-Math.PI/2;soup.position.y=.082;
  }else if(kind==='bread'){
    const loaf=shape('loaf',()=>new THREE.SphereGeometry(.17,10,6),'#824623');loaf.scale.set(1.22,.65,.75);
    const cut=shape('crumb',()=>new THREE.CircleGeometry(.091,8),'#dfb679');cut.position.z=.128;
  }else{
    const food=kind==='flatbread'?createOatFlatbread(r):createGrilledMushrooms(r);
    food.visible=true;root.add(food);
    if(kind==='grilled-mushrooms'){
      const plate=shape('plate',()=>new THREE.CylinderGeometry(.235,.17,.032,12),'#b48352');plate.position.y=-.06;
    }
  }
  return root;
}

/** Restore the visitor's actual arm pose before each mixer sample, including a zero-dt pause. */
export function createGuestHands(r:Resources,frame:THREE.Group,body:THREE.Group){
  const props=new Map<Serving,THREE.Group>(),bones=new Map<string,THREE.Bone>();
  body.traverse(node=>{if(node instanceof THREE.Bone)bones.set(node.name,node);});
  const arms=['upperarml','lowerarml','handl','upperarmr','lowerarmr','handr'].map(name=>({bone:bones.get(name)!,q:new THREE.Quaternion()}));
  const wrist=new THREE.Vector3(),grip=new THREE.Vector3();
  let shown:THREE.Group|null=null;
  function restore(){
    if(!shown)return;
    for(const {bone,q} of arms)bone.quaternion.copy(q);
    shown.visible=false;shown=null;
  }
  function update(v:NpcVisit,reduced:boolean){
    const a=v.activity,dish=v.hearth?.served;
    if(!a?.started)return;
    const kind=a.id==='hearth:fan'?'fan':a.id==='hearth:taste'&&dish?GUEST_DISHES[dish].kind:null;
    if(!kind)return;
    let item=props.get(kind);
    if(!item){item=makeHeld(r,kind);props.set(kind,item);frame.add(item);}
    shown=item;item.visible=true;
    for(const {bone,q} of arms)q.copy(bone.quaternion);
    const t=THREE.MathUtils.clamp(1-a.remainingSeconds/(kind==='fan'?GUEST_HEARTH.fanSeconds:GUEST_HEARTH.tasteSeconds),0,1);
    if(kind==='fan'){
      const stroke=reduced?0:Math.sin(t*Math.PI*6);
      item.position.set(-.265,.65+.077*stroke,.36);
      item.rotation.set(.21-.56*stroke,0,-.09);
      poseHandAt(frame,bones,'r',wrist.set(-.288,item.position.y,.292),grip.copy(item.position));
    }else{
      const lift=reduced?.24:Math.sin(Math.PI*THREE.MathUtils.smoothstep(t,.09,.91))**2;
      // The chin projects in front of the shoulder. Lift the rim to the chin, never into the cheeks.
      const y=.61+.29*lift,z=.407+.059*lift;
      item.position.set(0,y,z);item.rotation.x=-.34*lift;
      for(const side of ['l','r'] as const){
        const sign=side==='l'?1:-1;
        poseHandAt(frame,bones,side,wrist.set(sign*.233,y-.038,z-.083),grip.set(sign*.164,y-.02,z-.015));
      }
    }
  }
  return {restore,update,held:()=>shown?.name??null,dispose(){
    restore();for(const item of props.values())item.removeFromParent();props.clear();bones.clear();
  }};
}
