import {addForageLitter} from './forage-litter.ts';
import {bendShoot} from './forage-motion.ts';
import {leafSpray} from './forage-fruit.ts';
import * as THREE from 'three';
import {EXPEDITION_RESOURCES,expeditionResourceItem} from '../content/expedition-resources.ts';
import type {ExpeditionId,ExpeditionPoint,ExpeditionResourceSite,ExpeditionTree} from '../content/forest-expedition.ts';
import {cachedExpeditionLayout,expeditionCanStand,expeditionHeightAt,expeditionSegmentWalkable,expeditionTreeCollisionRadius} from '../world/forest-expedition.ts';
import type {ExpeditionLayout} from '../world/forest-expedition.ts';
import {createExpeditionGood,expeditionGoodVariantForSource,registerExpeditionGatherVisual} from './expedition-goods.ts';
import type {ExpeditionGood} from './expedition-goods.ts';
import {goodsTube} from './expedition-goods-shapes.ts';
import {placeExpeditionGroundSupport} from './expedition-ground-support.ts';
import type {createExpeditionVegetation} from './expedition-vegetation.ts';
import {V,VegetationBuilder} from './expedition-vegetation-geometry.ts';
import type {Resources} from './resources.ts';

type Vegetation = ReturnType<typeof createExpeditionVegetation>;
type Ground = (x:number,z:number)=>number;
type BuiltSource = {stands?:ExpeditionPoint[];flex?:(progress:number)=>void;parts:ExpeditionGood[];stand:ExpeditionPoint;support:'ground'|'wood'};
type Make = (placement:'hand'|'ground')=>ExpeditionGood;
const UP=V(0,1,0);
const toward=(from:ExpeditionPoint,to:ExpeditionPoint)=>V(to.x-from.x,0,to.z-from.z).normalize();
const sideOf=(dir:THREE.Vector3)=>V(dir.z,0,-dir.x);
const yawOf=(dir:THREE.Vector3)=>Math.atan2(dir.x,dir.z);
const groundPoint=(point:ExpeditionPoint,ground:Ground)=>V(point.x,ground(point.x,point.z),point.z);
const offsetPoint=(point:ExpeditionPoint,direction:THREE.Vector3,amount:number)=>({x:point.x+direction.x*amount,z:point.z+direction.z*amount});
const along=(initial:THREE.Vector3,angle:number)=>initial.clone().applyAxisAngle(UP,angle);

function sideWithClearGround(layout:ExpeditionLayout,site:ExpeditionResourceSite,reach:number,radius:number,halfSpan=0){
  const phase=(site.id.length%8)*Math.PI/4;
  for(let i=0;i<8;i++){
    const direction=V(Math.sin(phase+i*Math.PI/4),0,Math.cos(phase+i*Math.PI/4));
    const point=offsetPoint(site,direction,reach),axis=sideOf(direction);
    if(expeditionSegmentWalkable(layout,offsetPoint(point,axis,-halfSpan),offsetPoint(point,axis,halfSpan),radius))return direction;
  }
  return V(Math.sin(phase),0,Math.cos(phase));
}

function standNearTree(layout:ExpeditionLayout,site:ExpeditionResourceSite,tree:ExpeditionTree,gap:number){
  const forward=toward(tree,site), reach=expeditionTreeCollisionRadius(tree)+gap;
  for(const angle of [0,.20,-.20,.42,-.42,.68,-.68]){
    const point=offsetPoint(tree,along(forward,angle),reach);
    if(Math.hypot(point.x-site.x,point.z-site.z)<2.29&&expeditionCanStand(layout,point.x,point.z)&&
      expeditionSegmentWalkable(layout,point,site,.24))return point;
  }
  return {x:site.x,z:site.z};
}

function installStem(base:THREE.Group,owner:Resources,site:ExpeditionResourceSite,build:(builder:VegetationBuilder)=>void){
  const geometry=owner.geometry('forest-good-host:'+site.id,()=>{
    const builder=new VegetationBuilder('mid');
    build(builder);
    return builder.finish()!;
  });
  const material=owner.material('#ffffff',.84);
  material.vertexColors=true;material.flatShading=true;
  const wood=new THREE.Mesh(geometry,material);
  wood.name='harvest-woody-attachment';
  wood.castShadow=wood.receiveShadow=true;
  base.add(wood);return wood;
}

function hanging(part:ExpeditionGood,parent:THREE.Group,grip:THREE.Vector3,yaw:number){
  part.root.position.copy(grip);
  part.root.rotation.y=yaw;
  parent.attach(part.root);
}

function shrubs(base:THREE.Group,harvest:THREE.Group,site:ExpeditionResourceSite,tree:ExpeditionTree,
  layout:ExpeditionLayout,ground:Ground,vegetation:Vegetation,resources:Resources,make:Make):BuiltSource|null {
  const stand=standNearTree(layout,site,tree,1.09), foot=groundPoint(stand,ground);
  const front=toward(tree,stand), across=sideOf(front), twigEnds=vegetation.fruitTwigsFor(tree);
  if(!twigEnds.length)return null;
  // A compact four-way spray grows from the front of the same real shrub template.
  const twig=twigEnds.sort((a,b)=>b.dot(front)-a.dot(front))[0];
  const origin=twig.clone().addScaledVector(front,-.012);
  const specs=[
    [.42,-.105,1.36],[.41,.121,1.48],[.34,.315,1.33],[.32,-.304,1.28],
  ];
  const count=EXPEDITION_RESOURCES[site.role].capacity;
  const targets=specs.slice(0,count).map(([reach,lateral,height])=>foot.clone().addScaledVector(front,-reach).addScaledVector(across,lateral).add(V(0,height)));
  const parts=targets.map((target,index)=>{
    const part=make('hand');hanging(part,harvest,target,yawOf(front)+index*.94);return part;
  });
  const center=foot.clone().addScaledVector(front,-.63).add(V(0,1.49)),
    middle=origin.clone().lerp(center,.50).add(V(0,.07));
  const local=(value:THREE.Vector3)=>base.worldToLocal(value.clone());
  const shoot=installStem(base,resources,site,builder=>{
    goodsTube(builder,[local(origin),local(middle),local(center)],[.041,.031,.022],'#726149',6);
    for(const [index,target] of targets.entries()){
      const knot=middle.clone().lerp(center,.65+index*.07);
      const bend=knot.clone().lerp(target,.66).add(V(0,.052));
      goodsTube(builder,[local(knot),local(bend),local(target.clone().add(V(0,.018)))],[.022,.014,.009],'#728052',5);
      const dir=across.clone().multiplyScalar(index%2?-1:1).addScaledVector(front,-.38).normalize();
      leafSpray(builder,local(bend),dir,.216+(index%2)*.044,index+2);
      leafSpray(builder,local(knot),dir.clone().addScaledVector(front,-.67),.31,index,2);
    }
  });
  return {parts,stand,support:'wood',flex:bendShoot(shoot,harvest,local(origin),local(center))};
}

function resinOnTree(base:THREE.Group,harvest:THREE.Group,site:ExpeditionResourceSite,tree:ExpeditionTree,
  layout:ExpeditionLayout,ground:Ground,vegetation:Vegetation,resources:Resources,make:Make):BuiltSource|null {
  const stand=standNearTree(layout,site,tree,.65),foot=groundPoint(stand,ground);
  const front=toward(tree,stand), across=sideOf(front);
  const contacts=[foot.clone().addScaledVector(front,-.477).addScaledVector(across,-.13).add(V(0,1.38)),
    foot.clone().addScaledVector(front,-.457).addScaledVector(across,.126).add(V(0,1.26))];
  const mounts=contacts.map(contact=>{
    const surface=vegetation.trunkSurface(tree,contact,contact.y-tree.y);
    if(!surface)return null;
    return [surface.clone().addScaledVector(front,-.030),contact.clone().addScaledVector(front,-.112).add(V(0,-.036))] as const;
  });
  if(mounts.some(mount=>mount===null))return null;
  // One bark-scarred fork extends from the actual wood toward the picking side.
  installStem(base,resources,site,builder=>{
    const start=mounts[0]![0].clone().lerp(mounts[1]![0],.46).addScaledVector(front,-.027);
    const upper=mounts[0]![1].clone().addScaledVector(front,.022), lower=mounts[1]![1].clone().addScaledVector(front,.022);
    const fork=start.clone().lerp(upper,.37).add(V(0,.034));
    const rising=fork.clone().lerp(upper,.68).add(V(0,.029));
    const lowerBend=fork.clone().lerp(lower,.58).add(V(0,-.034));
    const local=(p:THREE.Vector3)=>base.worldToLocal(p.clone());
    goodsTube(builder,[start,fork,rising,upper].map(local),[.116,.085,.065,.056],'#645542',7,'#9b7447');
    goodsTube(builder,[fork,lowerBend,lower].map(local),[.073,.063,.055],'#645542',6,'#8f6a44');
  });
  const parts=contacts.map(contact=>{
    const part=make('hand');hanging(part,harvest,contact,yawOf(front));return part;
  });
  return {parts,stand,support:'wood'};
}

function directWoodHit(mesh:THREE.Object3D,at:THREE.Vector3,outward:THREE.Vector3){
  return new THREE.Raycaster(at.clone().addScaledVector(outward,1.5),outward.clone().negate(),0,3).intersectObject(mesh)[0]?.point;
}

function fungiOnWood(base:THREE.Group,harvest:THREE.Group,site:ExpeditionResourceSite,tree:ExpeditionTree|undefined,
    layout:ExpeditionLayout,ground:Ground,vegetation:Vegetation,make:Make):BuiltSource|null {
  const ear=site.role==='wood-ear';
  const substrate=site.substrate;
  if(!substrate)return null;
  const onTrunk=substrate==='standing-trunk';
  if(onTrunk&&!tree)return null;
  const stand=tree&&onTrunk?standNearTree(layout,site,tree,.615):{x:site.x,z:site.z};
  const foot=groundPoint(stand,ground);
  const stump=substrate==='stump';
  const towardWood=tree&&onTrunk?toward(stand,tree):sideWithClearGround(layout,site,.90,.31,stump?0:1.72);
  const outward=towardWood.clone().negate(),across=sideOf(outward);
  const plantPoint=offsetPoint(stand,towardWood,.90);
  const log=onTrunk?null:vegetation.createFeature({id:site.id+'-host',kind:substrate,x:0,y:0,z:0,
    radius:stump?.54:.46,length:3.65,height:stump?.84:1.24},'mid');
  if(log){placeExpeditionGroundSupport(log,plantPoint,yawOf(outward),ground);base.attach(log);}
  const wood=log?.getObjectByName(substrate+'-wood');
  const parts:ExpeditionGood[]=[];
  const gripY=ear?.112:.057,gripZ=ear?.156:.112;
  for(const [i,lateral] of [-.22,0,.20].entries()){
    const direction=onTrunk?along(outward,(i-1)*.19):outward;
    const location=groundPoint(plantPoint,ground).addScaledVector(across,lateral).add(V(0,stump?.39+i*.06:.31+i*.07));
    const floorY=foot.y+[1.29,1.42,1.34][i];
    const contact=onTrunk?vegetation.trunkSurface(tree!,foot.clone().addScaledVector(direction,.70),floorY-tree!.y):
      wood&&directWoodHit(wood,location,direction);
    if(!contact)return null;
    const grip=contact.clone().addScaledVector(direction,gripZ-.018).add(V(0,gripY));
    const part=make('hand');
    // One conk or rosette starts inside the wood so the cut surface remains joined.
    hanging(part,harvest,grip,yawOf(direction));
    parts.push(part);
  }
  return {parts,stand,support:'wood'};
}

function timberSource(base:THREE.Group,harvest:THREE.Group,site:ExpeditionResourceSite,
    ground:Ground,vegetation:Vegetation,make:Make):BuiltSource {
  const stand={x:site.x,z:site.z},center=site.groundOutput!;
  const axis=V(Math.cos(center.yaw),0,-Math.sin(center.yaw));
  const cut=make('ground');
  const length=EXPEDITION_RESOURCES['long-timber'].woodSpec!.lengthMm*.001;
  placeExpeditionGroundSupport(cut.root,center,center.yaw,ground);
  harvest.attach(cut.root);
  const rootPoint=offsetPoint(center,axis,-(length*.5+.41));
  const plate=vegetation.createFeature({id:site.id+'-root',kind:'root-plate',x:0,y:0,z:0,rotation:0,radius:.52,height:1.06},'mid');
  placeExpeditionGroundSupport(plate,rootPoint,center.yaw+Math.PI,ground);
  base.attach(plate);
  return {parts:[cut],stand,support:'ground'};
}

function groundSource(harvest:THREE.Group,site:ExpeditionResourceSite,layout:ExpeditionLayout,ground:Ground,make:Make):BuiltSource {
  const stand={x:site.x,z:site.z},front=sideWithClearGround(layout,site,.40,.22),
    across=sideOf(front), branch=site.role==='branch'||site.role==='curved-branch';
  // Keep distinct stipe bases and fan the buttons away from the centre.
  const poses=site.role==='soil-fungus'?[[.27,-.29,.42],[.56,-.075,1.28],[.22,.092,3.81],[.436,.369,3.23]]:branch?[[.24,-.12,.10],[.48,.12,.10],[.36,.01,.10]]:[[.336,-.196,.16],[.370,.181,1.76],[.365,-.323,2.91],[.363,.315,.83]];
  const parts=poses.slice(0,EXPEDITION_RESOURCES[site.role].capacity).map(([reach,lateral,yaw],index)=>{
    const point=V(stand.x,0,stand.z).addScaledVector(front,reach).addScaledVector(across,lateral);
    const part=make('ground');
    if(site.role==='soil-fungus')part.root.scale.setScalar([1.06,.80,.69,.97][index]);
    placeExpeditionGroundSupport(part.root,point,yawOf(front)+yaw,ground);
    harvest.attach(part.root);
    return part;
  });
  if(site.role!=='soil-fungus')return {parts,stand,support:'ground'};
  // Approach from the open side of each portion. A foot next to the first
  // stem must not land on the remaining caps. Keep the registered site as
  // a fallback where the terrain does not admit the wider stance.
  const roots=parts.map(p=>p.root.getWorldPosition(V()));
  const stands=roots.map((cap,index)=>{
    let best:ExpeditionPoint=stand,clearance=-Infinity;
    for(const angle of [0,.42,-.42,.85,-.85,1.3,-1.3]){
      const candidate=offsetPoint(cap,along(front,angle),-.606);
      if(!expeditionCanStand(layout,candidate.x,candidate.z)||!expeditionSegmentWalkable(layout,candidate,site,.24))continue;
      let score=.78;
      for(let i=index+1;i<roots.length;i++)score=Math.min(score,Math.hypot(candidate.x-roots[i].x,candidate.z-roots[i].z));
      score-=Math.abs(angle)*.12;
      if(score>clearance){best=candidate;clearance=score;}
    }
    return best;
  });
  return {parts,stand,stands,support:'ground'};
}

export function mountExpeditionGoods(site:ExpeditionResourceSite,mapId:ExpeditionId,base:THREE.Group,harvest:THREE.Group,
  tree:ExpeditionTree|undefined,vegetation:Vegetation,resources:Resources){
  const itemId=expeditionResourceItem(site.role,mapId),variant=expeditionGoodVariantForSource(site.id);
  const layout=cachedExpeditionLayout(mapId), ground=(x:number,z:number)=>expeditionHeightAt(mapId,x,z);
  const make:Make=placement=>createExpeditionGood(resources,itemId,placement,variant)!;
  let visual:BuiltSource|null;
  if(site.role==='berry'||site.role==='nut'&&tree?.kind==='hazel')
    visual=tree?shrubs(base,harvest,site,tree,layout,ground,vegetation,resources,make):null;
  else if(site.role==='resin')visual=tree?resinOnTree(base,harvest,site,tree,layout,ground,vegetation,resources,make):null;
  else if(site.substrate)visual=fungiOnWood(base,harvest,site,tree,layout,ground,vegetation,make);
  else if(site.role==='long-timber')visual=timberSource(base,harvest,site,ground,vegetation,make);
  else visual=groundSource(harvest,site,layout,ground,make);
  if(!visual)return false;
  const {parts,stand,support}=visual;
  if(site.role==='soil-fungus')addForageLitter(base,resources,site.id,parts.map(p=>p.root.getWorldPosition(V())),ground);
  registerExpeditionGatherVisual(harvest,parts,{stand,support,itemId,variant,stands:visual.stands,flex:visual.flex});
  return true;
}
