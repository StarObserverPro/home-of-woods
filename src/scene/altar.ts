import * as THREE from 'three';
import {ALTAR_LAYOUT,ALTAR_SITE} from '../content/altar.ts';
import type {SceneAppearance} from '../content/scene-props.ts';
import type {Resources} from './resources.ts';
import {V,VegetationBuilder} from './expedition-vegetation-geometry.ts';
import {expeditionGoodShape} from './expedition-goods-shapes.ts';
import {campWoodBowl} from './camp-timber.ts';
import {woodMaterial} from './wood-grain.ts';
import {Carving,leaf,stoneMaterial} from './altar-stonework.ts';
import {buildScroll} from './altar-scroll.ts';

const TAU=Math.PI*2;
const {seed:heart,oracle:letter,basinId}=ALTAR_LAYOUT;
const smooth=THREE.MathUtils.smoothstep;

function floatingRing(r:Resources,root:THREE.Group,stone:THREE.Material){
  const block=new Carving(),trim=new Carving();
  block.arc(0,.82,1.03,1.43,-.189,.189,.053,5,['#334f48','#598475','#a3bba1'],true);
  trim.arc(0,.76,1.123,1.19,.183,.209,.009,5,['#965b29','#ebbb64','#ffdb8a'],true);
  // Both arcs are centred on their own radial midpoint. Offset the channel back into the block.
  const trimGeo=trim.geometry().translate((1.123+1.19)/2-1.23,0,0);
  const line=r.own(new THREE.MeshStandardMaterial({vertexColors:true,emissive:'#ffb949',roughness:.51}));
  const band=new VegetationBuilder('near');
  const jewel=V(.105,0,.195);
  band.add(leaf(V(-.045,0,.195),V(.23,0,.195),.09,.069,.03),'#ffcb60');
  for(const side of [-1,1])band.add(leaf(jewel,V(.075,side*.23,.194),.052,.043,.019),'#facb79');
  const piece=r.own(block.geometry()),inlay=r.own(trimGeo),bud=r.own(band.finish()!);
  const stones=r.own(new THREE.InstancedMesh(piece,stone,7));
  const channels=r.own(new THREE.InstancedMesh(inlay,line,7));
  const buds=r.own(new THREE.InstancedMesh(bud,line,7));
  stones.name='altar-seven-stones';channels.name='altar-inlaid-arcs';buds.name='altar-leaf-marks';
  const meshes=[stones,channels,buds],dummy=new THREE.Object3D();
  for(const mesh of meshes){
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.boundingSphere=new THREE.Sphere(V(heart.x,heart.y,heart.z),1.9);
    mesh.receiveShadow=true;root.add(mesh);
  }
  stones.castShadow=true;
  return (phase:number,power:number,asleep:boolean)=>{
    line.emissiveIntensity=asleep?0:.10+.58*power;
    for(let i=0;i<7;i++){
      const a=Math.PI/2+TAU*i/7;
      const sway=asleep?0:Math.sin(phase*1.18+i*2.71)*(1-power);
      const radius=1.23+(asleep?.03:.071+sway*.035-power*.078);
      dummy.position.set(heart.x+Math.cos(a)*radius,heart.y+Math.sin(a)*radius,heart.z+sway*.115);
      dummy.rotation.set(.04*sway,-.068*sway,a+.02*sway);
      dummy.updateMatrix();
      for(const mesh of meshes)mesh.setMatrixAt(i,dummy.matrix);
    }
    for(const mesh of meshes)mesh.instanceMatrix.needsUpdate=true;
  };
}

function seedPod(r:Resources,root:THREE.Group){
  const seed=new THREE.Group();seed.name='altar-levitating-seed';root.add(seed);
  const shell=new Carving();
  shell.turn([0,0,0],[[.052,-.51,'#e38b34'],[.24,-.37,'#f8b43e'],[.333,-.12,'#ffdd75'],
    [.3,.092,'#fff7af'],[.18,.286,'#fff3a3'],[.025,.504,'#fff4cc']],10,.87);
  const kernel=r.own(new THREE.MeshStandardMaterial({vertexColors:true,flatShading:true,roughness:.38,emissive:'#ffad39'}));
  seed.add(new THREE.Mesh(r.own(shell.geometry()),kernel));
  const foliage=new VegetationBuilder('near');
  foliage.add(leaf(V(),V(.42,.76,-.02),.215,.10,.109),'#92efa4');
  foliage.add(leaf(V(.01,.03,0),V(-.135,.55,-.025),.134,.06,.068),'#c1ea73');
  const blades=r.own(foliage.finish()!);
  const shellMaterial=r.own(new THREE.MeshStandardMaterial({vertexColors:true,flatShading:true,emissive:'#369d70',roughness:.6}));
  const leaves=Array.from({length:5},(_,i)=>{
    const pivot=new THREE.Group(),blade=new THREE.Mesh(blades,shellMaterial);
    pivot.rotation.y=i*TAU/5;blade.rotation.y=-Math.PI/2;blade.position.z=.085;
    pivot.position.y=-.483;pivot.add(blade);seed.add(pivot);return pivot;
  });
  const light=new THREE.PointLight('#96eec4',0,8,2);light.position.set(0,-.58,1.35);seed.add(light);
  return (phase:number,power:number,asleep:boolean,focused:boolean)=>{
    seed.position.set(heart.x,heart.y+(asleep?-.14:.058*Math.sin(phase*1.45))+.11*power,heart.z);
    seed.rotation.y=asleep?0:phase*.26;
    leaves.forEach((pivot,i)=>{pivot.rotation.x=-.11+power*.71+(asleep?0:.032*Math.sin(phase*1.6+i));});
    kernel.emissiveIntensity=asleep?0:.37+power*.53;
    shellMaterial.emissiveIntensity=asleep?0:.19+power*.43;
    light.intensity=asleep?0:(focused?2.05:1.3)+power*3.7;
  };
}

function offerings(r:Resources,group:THREE.Group,stone:THREE.Material){
  const slots=ALTAR_LAYOUT.offeringSlots.map(slot=>{
    const root=new THREE.Group();root.name=slot.id;root.userData.propId=basinId;root.position.set(slot.x,slot.y,slot.z);group.add(root);
    const contents=new THREE.Group();contents.name=slot.id+':contents';root.add(contents);
    return {root,contents};
  });
  const lamp=r.own(new THREE.MeshStandardMaterial({color:'#ffd981',emissive:'#ffb243',flatShading:true}));
  const lanterns=[0,2].map(i=>{
    const bud=new THREE.Mesh(r.geometry('altar:bud',()=>leaf(V(),V(.014,.32,0),.099,.093,.03)),lamp);
    slots[i].root.add(bud);return bud;
  });
  const fungi=slots[1].contents;
  let current:THREE.Mesh|undefined,lastItem='';
  const bowl=new THREE.Mesh(r.geometry('altar:wooden-bowl',()=>campWoodBowl(.27,.19,'offered-bowl')),woodMaterial(r,'#b97742'));
  bowl.position.y=.013;slots[2].contents.add(bowl);
  const broom=new VegetationBuilder('near');
  broom.branch([V(0,.48,0),V(.28,1.48,0)],[.042,.026],'#a36e41');
  broom.branch([V(-.06,.23,0),V(.028,.6,0)],[.19,.07],'#e3ba6f');
  broom.branch([V(.003,.5,0),V(.031,.59,0)],[.11,.09],'#84603c');
  const brush=new THREE.Mesh(r.own(broom.finish()!),stone);brush.position.y=-.218;slots[0].contents.add(brush);
  brush.userData.propId=bowl.userData.propId=basinId;
  const fallenLeaf=new THREE.Mesh(r.own(leaf(V(-.18,0,0),V(.18,0,.03),.103,.026,.01)),lamp);
  fallenLeaf.rotation.x=-Math.PI/2;slots[1].root.add(fallenLeaf);
  function update(state:SceneAppearance,power:number,reduced:boolean){
    const activity=state.activity,show=!!state.preview||state.offering!=='empty';
    const item=state.preview?.fungus??activity?.fungus??'mushroom';
    if(show&&lastItem!==item){
      const geometry=r.geometry('altar:fungus:'+item,()=>{
        const g=(expeditionGoodShape(item)??expeditionGoodShape('mushroom')!).geometry();
        g.computeBoundingBox();const b=g.boundingBox!,extent=b.getSize(V()),center=b.getCenter(V());
        g.translate(-center.x,-b.min.y,-center.z);const scale=.62/Math.max(extent.x,extent.z);
        return g.scale(scale,scale,scale);
      });
      if(current)current.geometry=geometry;
      else{current=new THREE.Mesh(geometry,stone);current.userData.propId=basinId;current.castShadow=true;fungi.add(current);}
      lastItem=item;
    }
    fungi.visible=show;
    const work=activity?.phase==='working'?activity.progress:1;
    fungi.position.y=reduced?0:.1*(1-smooth(work,0,.2));
    fungi.scale.setScalar(reduced?1:1+.08*Math.sin(smooth(work,0,.22)*Math.PI));
    slots[0].contents.visible=show&&(activity?.kind==='broom'||state.preview?.original==='tool.branch-broom');
    slots[2].contents.visible=state.offering==='mixed'||show&&(activity?.kind==='bowl'||state.preview?.original==='vessel.wooden-bowl');
    lanterns[0].visible=!slots[0].contents.visible;lanterns[1].visible=!slots[2].contents.visible;
    lamp.emissiveIntensity=state.altar==='dormant'?0:.5+power;
    fallenLeaf.visible=state.letter==='leaves'&&!show;
    const t=activity?.phase==='answered'&&!reduced?smooth(activity.progress,0,.76):1;
    fallenLeaf.position.y=.04+(1-t)*1.26;
    fallenLeaf.rotation.z=(1-t)*3.4;
  }
  return {slots:slots.map(s=>s.root),update};
}

export function createAltarCrown(r:Resources){
  const group=new THREE.Group();group.name='altar-forest-shrine';
  const stone=stoneMaterial(r);
  const moveRing=floatingRing(r,group,stone),movePod=seedPod(r,group);
  const {slots,update:updateOfferings}=offerings(r,group,stone);
  const {group:oracle,paper,ink}=buildScroll(r,stone);group.add(oracle);
  const sparks=r.own(new THREE.InstancedMesh(r.geometry('altar:pollen',()=>new THREE.OctahedronGeometry(.032)),
    r.own(new THREE.MeshBasicMaterial({color:'#ffe28a'})),24));
  sparks.boundingSphere=new THREE.Sphere(V(0,2.8,.53),2.52);
  const dummy=new THREE.Object3D();group.add(sparks);
  // A convex proxy for each intent. Neither the empty air above the altar nor
  // the forest visible between the two side branches is a pick target.
  const invisible=r.own(new THREE.MeshBasicMaterial({visible:false}));
  const proxy=(size:THREE.Vector3,position:THREE.Vector3,id:string)=>{
    const mesh=new THREE.Mesh(r.own(new THREE.SphereGeometry(1,12,8)),invisible);mesh.position.copy(position);mesh.scale.copy(size);
    mesh.userData.propId=id;group.add(mesh);return mesh;
  };
  const heartHit=proxy(V(1.54,1.57,.47),V(heart.x,heart.y,heart.z),ALTAR_SITE.id);
  const dishHit=proxy(V(1.6,.53,.77),V(0,1.11,1.49),basinId);
  let phase=0,currentState='ready',currentOffering='empty',lastPose='';
  return {group,oracleHit:paper,oracleAnchor:oracle,hits:[oracle,heartHit,dishHit,...slots.map(slot=>slot.children[0])],slots,
    update(time:number,state:SceneAppearance,reduced:boolean){
      if(!reduced)phase=time;
      const activity=state.activity,asleep=state.altar==='dormant',focused=!!state.focused;
      currentState=state.altar;currentOffering=state.offering;
      ink.draw(state);
      const working=state.altar==='answering';
      const progress=activity?.progress??.73;
      const power=working?(reduced?1:smooth(progress,.08,.71)):activity?.phase==='answered'?(reduced?.22:1-smooth(progress,0,.88)):focused?.13:0;
      updateOfferings(state,power,reduced);
      const pose=[phase,power,asleep,focused,reduced,state.altar,activity?.phase].join('/');
      if(pose===lastPose)return;
      lastPose=pose;moveRing(phase,power,asleep);movePod(phase,power,asleep,focused);
      oracle.visible=!asleep;
      oracle.position.y=letter.y+(reduced?0:.034*Math.sin(phase*1.18)+.125*power);
      oracle.rotation.z=reduced?0:.017*Math.sin(phase*.78);
      sparks.visible=!reduced&&(working||activity?.phase==='answered')&&power>.01;
      if(!sparks.visible)return;
      for(let i=0;i<sparks.count;i++){
        const t=(progress*1.42+i*.618)%1,a=i*2.4+t*4.7;
        const radius=working?.13+.42*Math.sin(t*Math.PI):.35+t*.96;
        const point=working?1.42+t*1.43:2.6+t*1.7;
        dummy.position.set(Math.cos(a)*radius,point,(working?1.58*(1-t):0)+heart.z*t+Math.sin(a)*radius*.44);
        dummy.scale.setScalar(Math.sin(t*Math.PI)*power);dummy.updateMatrix();sparks.setMatrixAt(i,dummy.matrix);
      }
      sparks.instanceMatrix.needsUpdate=true;
    },
    stats(){
      let meshes=0,triangles=0;
      group.traverse(o=>{if(o instanceof THREE.Mesh){
        meshes++;triangles+=(o.geometry.index?.count??o.geometry.getAttribute('position').count)/3*(o instanceof THREE.InstancedMesh?o.count:1);
      }});
      return {fragments:7,offeringSlots:slots.length,offering:currentOffering,oracleState:currentState,oracleAnchor:oracle.position.toArray(),
        textRevision:ink.revision(),meshes,triangles,visualTime:phase};
    }};
}
