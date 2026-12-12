import {bendShoot,PLUCK_AT} from './forage-motion.ts';
import {fruitGeometry,leafSpray} from './forage-fruit.ts';
import * as THREE from 'three';
import type {ExpeditionResourceSite, ExpeditionTree} from '../content/forest-expedition.ts';
import {EXPEDITION_DRIED_FRUIT_GRIP} from '../content/expedition-work.ts';
import type {createExpeditionVegetation} from './expedition-vegetation.ts';
import {V, VegetationBuilder} from './expedition-vegetation-geometry.ts';
import type {Resources} from './resources.ts';

export const BERRY_PICK_AT = PLUCK_AT;
export type BerryWorkItem = 'serviceberry' | 'dried-forest-fruit';

type BerrySourceVisual = {
  flex:(progress:number)=>void;
  support(remaining:number):THREE.Vector3;
  target(remaining: number, out: THREE.Vector3): THREE.Vector3 | null;
  orientation(remaining: number, out: THREE.Quaternion): THREE.Quaternion | null;
  update(remaining: number, detached?: boolean): void;
};
type BerryTreeGeometry = Pick<ReturnType<typeof createExpeditionVegetation>, 'fruitTwigsFor' | 'trunkSurface'>;
const berrySources = new WeakMap<THREE.Object3D, BerrySourceVisual>();
const berryGrips = new WeakMap<THREE.Group, THREE.Object3D>();
const driedColours = ['#653d49', '#79424b', '#572e39'];
const shootColour = '#84613d';
const dryingShelf = .059;
const {x:gripX,y:gripY,z:gripZ}=EXPEDITION_DRIED_FRUIT_GRIP;
const driedGrip = V(gripX,gripY,gripZ);

function mesh(resources: Resources, key: string, build: () => THREE.BufferGeometry) {
  const material = resources.material('#ffffff', .81);
  material.vertexColors = true;
  material.flatShading = true;
  const object = new THREE.Mesh(resources.geometry(key, build), material);
  object.castShadow = object.receiveShadow = true;
  return object;
}

function capMark(builder: VegetationBuilder, center: THREE.Vector3, size: number, colour: string) {
  const mark: number[] = [];
  for (let i=0; i<10; i++) {
    const a=i*Math.PI/5, b=(i+1)*Math.PI/5;
    const first=size*(i%2 ? .46 : 1), second=size*(i%2 ? 1 : .46);
    mark.push(center.x,center.y+.003,center.z,
      center.x+Math.cos(b)*second,center.y,center.z+Math.sin(b)*second,
      center.x+Math.cos(a)*first,center.y,center.z+Math.sin(a)*first);
    mark.push(center.x,center.y-.007,center.z,
      center.x+Math.cos(a)*first,center.y,center.z+Math.sin(a)*first,
      center.x+Math.cos(b)*second,center.y,center.z+Math.sin(b)*second);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(mark,3));
  builder.add(geometry,colour);
}

/** Tapered shoots and pedicels have closed caps facing away from their segment paths. */
function twig(points: THREE.Vector3[], radii: number[], sides: number) {
  const positions:number[]=[], faces:number[]=[];
  const rotation=new THREE.Quaternion(),up=V(0,1,0);
  for(const [ring,point] of points.entries()){
    const direction=points[Math.min(ring+1,points.length-1)].clone().sub(points[Math.max(0,ring-1)]).normalize();
    rotation.setFromUnitVectors(up,direction);
    for(let i=0;i<sides;i++){
      const angle=i*Math.PI*2/sides, radius=radii[ring];
      positions.push(...V(Math.cos(angle)*radius,0,Math.sin(angle)*radius).applyQuaternion(rotation).add(point).toArray());
    }
  }
  const firstCap=positions.length/3, last=(points.length-1)*sides;
  positions.push(...points[0].toArray(),...points[points.length-1].toArray());
  for(let i=0;i<sides;i++){
    const next=(i+1)%sides;
    faces.push(firstCap,i,next,firstCap+1,last+next,last+i);
    for(let ring=0;ring<points.length-1;ring++){
      const a=ring*sides+i,b=ring*sides+next;
      faces.push(a,a+sides,b,b,a+sides,b+sides);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
}

/** A closed, beveled oval profile. A zero radius at an end becomes one cap vertex. */
function ovalProfile(rings: readonly (readonly [number, number])[], x: number, z: number, sides: number, closed: boolean) {
  const positions:number[]=[], triangles:number[]=[], offsets:number[]=[];
  for (const [radius,y] of rings) {
    offsets.push(positions.length/3);
    for (let i=0; i<(radius ? sides : 1); i++) {
      const angle=i*Math.PI*2/sides;
      positions.push(Math.cos(angle)*x*radius,y,Math.sin(angle)*z*radius);
    }
  }
  for(let ring=0; ring<rings.length-(closed?0:1); ring++){
    const next=(ring+1)%rings.length, a=offsets[ring], b=offsets[next];
    for(let i=0; i<sides; i++){
      const j=(i+1)%sides;
      if(!rings[ring][0])triangles.push(a,b+i,b+j);
      else if(!rings[next][0])triangles.push(a+i,b,a+j);
      else triangles.push(a+i,b+i,a+j,a+j,b+i,b+j);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

function driedPortion() {
  const builder=new VegetationBuilder('mid');
  // The dried fruit rests in a folded leaf scoop with a continuous, doubled rim.
  builder.add(ovalProfile([[0,.003],[.52,0],[.86,.022],[1,.065],[.94,.074],[.84,.055],[.55,.026],[0,.024]],
    .181,.125,16,false),'#a48652');
  const portions=[V(-.085,.045,-.021),V(.005,.046,-.046),V(.092,.049,-.021),V(-.044,.043,.043),V(.046,.043,.036)];
  for (const [index,at] of portions.entries()) {
    const skin=new THREE.IcosahedronGeometry(1,1), vertices=skin.getAttribute('position');
    for(let i=0;i<vertices.count;i++){
      const point=V().fromBufferAttribute(vertices,i);
      const angle=Math.atan2(point.z,point.x);
      const ripple=1+.12*Math.cos(angle*5+index*1.7+point.y*3);
      const size=.050+(index%3)*.004;
      vertices.setXYZ(i,at.x+point.x*size*ripple,at.y+point.y*.022*ripple,at.z+point.z*size*ripple*.84);
    }
    skin.computeVertexNormals();
    builder.add(skin,driedColours[index%driedColours.length]);
    capMark(builder,at.clone().add(V(0,.022,0)),.019,'#3d2330');
  }
  return builder.finish()!;
}

/** Hand origin is the visible grasp datum. Ground origin is the lowest support plane. */
export function createBerryWorkItem(resources: Resources, item: BerryWorkItem, placement: 'hand' | 'ground') {
  const root=new THREE.Group();
  root.name=item==='serviceberry'?'serviceberry-cluster':'dried-berry-portion';
  const fresh=item==='serviceberry';
  const object=mesh(resources,item,fresh?()=>fruitGeometry('serviceberry'):driedPortion);
  root.add(object);
  if(fresh&&placement==='ground'){
    object.rotation.z=Math.PI*.40;
    const bounds=new THREE.Box3().setFromObject(object,true);
    object.position.y=-bounds.min.y;
  }else if(placement==='hand'&&!fresh)object.position.copy(driedGrip).negate();
  const grip=new THREE.Object3D();
  if(!fresh)grip.position.copy(driedGrip);
  object.add(grip);
  berryGrips.set(root,grip);
  return root;
}

export function berryWorkItemGrip(model: THREE.Group, point: THREE.Vector3, orientation?: THREE.Quaternion) {
  const grip=berryGrips.get(model)!;
  if(orientation)grip.getWorldQuaternion(orientation);
  return grip.getWorldPosition(point);
}

// Offsets are relative to the legal stand point and its existing ground height.
const clusterSites=[
  {ahead:.54,side:-.145,height:1.50},
  {ahead:.59,side:.14,height:1.475},
  {ahead:.425,side:.40,height:1.36},
  {ahead:.40,side:-.39,height:1.40},
];

/** Mount a low fruiting branch on actual visible wood. The leaf-bearing shoot remains when picked. */
export function mountBerrySource(base: THREE.Group, harvest: THREE.Group, site: ExpeditionResourceSite,
    tree: ExpeditionTree, vegetation: BerryTreeGeometry, resources: Resources) {
  const fromTree=V(site.x-tree.x,0,site.z-tree.z).normalize();
  const side=V(-fromTree.z,0,fromTree.x), approach=V(site.x,site.y,site.z);
  const highTwigs=vegetation.fruitTwigsFor(tree).sort((a,b)=>b.dot(fromTree)-a.dot(fromTree));
  const upperTwig=highTwigs[0];
  const wood=vegetation.trunkSurface(tree,approach,site.y+1.78-tree.y);
  if(!wood||!upperTwig)return false;

  base.position.set(tree.x,tree.y,tree.z);
  base.updateMatrixWorld(true);
  const local=(point: THREE.Vector3)=>base.worldToLocal(point);
  const root=local(wood.addScaledVector(fromTree,-.052));
  const contact=(ahead: number, lateral: number, y: number)=>local(
    approach.clone().addScaledVector(fromTree,-ahead).addScaledVector(side,lateral).add(V(0,y,0)));
  const branching=contact(.99, THREE.MathUtils.clamp(side.dot(upperTwig.clone().sub(approach)), -.22, .22),1.64);
  const crownTip=contact(.59,.06,1.56);
  const elbow=root.clone().lerp(branching,.46).add(V(0,.32,0)).addScaledVector(side,-.13);
  const grips=clusterSites.map(point=>contact(point.ahead,point.side,point.height));
  const supports=[contact(.47,.18,1.615),contact(.423,.403,1.596),contact(.226,.535,1.535),contact(.532,-.067,1.615)];
  const clusters=grips.map((grip,index)=>{
    const model=createBerryWorkItem(resources,'serviceberry','hand');
    model.position.copy(grip);
    model.rotation.y=Math.atan2(fromTree.x,fromTree.z)+index*.74;
    harvest.add(model);
    return model;
  });
  const branch=mesh(resources,`berry-shoot:${site.id}`,()=>{
    const shoot=new VegetationBuilder('mid');
    shoot.add(twig([root,elbow,branching,crownTip],[.088,.062,.040,.016],6),shootColour);
    // Two lateral forks give the free hand a real bearing surface. Their
    // four knots stay reachable as the worker turns to successive bunches.
    shoot.add(twig([crownTip,supports[0],supports[1],supports[2]],[.025,.021,.016,.008],5),shootColour);
    shoot.add(twig([crownTip,supports[3],grips[3].clone().add(V(0,.024))],[.025,.018,.008],5),shootColour);
    leafSpray(shoot,supports[2],side,.224,7,2);
    // Rear forks carry most of the foliage. Leave windows around the hanging fruit.
    for(let i=0;i<5;i++){
      const start=elbow.clone().lerp(branching,.18*i);
      const dir=side.clone().multiplyScalar(i%2?1:-1).addScaledVector(fromTree,.35+i*.1);
      const end=start.clone().addScaledVector(dir,.36+.096*(i%3)).add(V(0,.13+.18*(i%2)));
      const bend=start.clone().lerp(end,.54).add(V(0,.078));
      shoot.add(twig([start,bend,end],[.03,.018,.006],5),'#80633e');
      leafSpray(shoot,bend,dir,.42,i+3,3);
      if(i%2===1)leafSpray(shoot,start,dir.clone().negate(),.33,i+8);
      leafSpray(shoot,end,dir,.42,i);
    }
    for(const [index,grip] of grips.entries()){
      const joint=branching.clone().lerp(crownTip,.28+(index%2)*.33);
      const arc=joint.clone().lerp(grip,.48).add(V(0,.09,0)), stem=grip.clone().add(V(0,.022,0));
      shoot.add(twig([joint,arc,stem],[.026,.019,.010],5),shootColour);
      const dir=side.clone().multiplyScalar(grip.clone().sub(joint).dot(side)<0?-1:1).addScaledVector(fromTree,.38);
      leafSpray(shoot,arc,dir,.26+(index%2)*.058,index+4,2);
    }
    return shoot.finish()!;
  });
  branch.name='reachable-serviceberry-shoot';
  base.add(branch);

  const visibleIndex=(remaining: number)=>clusters.length-Math.trunc(remaining);
  berrySources.set(harvest,{
    flex:bendShoot(branch,harvest,root,crownTip),
    support:remaining=>branch.localToWorld(supports[visibleIndex(remaining)].clone()),
    target(remaining,out){
      const active=clusters[visibleIndex(remaining)];
      return active?.getWorldPosition(out)??null;
    },
    orientation(remaining,out){
      const active=clusters[visibleIndex(remaining)];
      return active?.getWorldQuaternion(out)??null;
    },
    update(remaining,detached=false){
      const active=visibleIndex(remaining);
      for(const [index,cluster] of clusters.entries())cluster.visible=index>=active+(detached?1:0);
    },
  });
  return true;
}

export function berrySourceVisual(harvest: THREE.Object3D) {
  return berrySources.get(harvest)??null;
}

function dryingSieve() {
  const builder=new VegetationBuilder('mid');
  const rim=ovalProfile([[.93,.026],[1,.043],[1,.110],[.966,.133],[.917,.133],[.881,.108],[.889,.065],[.90,.047]],
    .506,.317,24,true);
  builder.add(rim,'#ad7b47');
  for(let i=-6;i<=6;i++){
    const x=i*.068, length=.55*Math.sqrt(1-(x/.496)**2)+.022;
    const strip=new THREE.BoxGeometry(.038,.018,length);
    strip.translate(x,dryingShelf-.009,0);
    builder.add(strip,i%2?'#a98754':'#caab70');
  }
  for(let i=-4;i<=4;i++){
    const z=i*.064, length=.93*Math.sqrt(1-(z/.315)**2)+.008;
    const strip=new THREE.BoxGeometry(length,.018,.038);
    strip.translate(0,.040,z);
    builder.add(strip,i%2?'#987645':'#b69961');
  }
  for(const x of [-.27,.27]){
    const skid=new THREE.BoxGeometry(.063,.036,.46);
    skid.translate(x,.018,0);
    builder.add(skid,'#86603b');
  }
  return builder.finish()!;
}

/** Both drying stations share the same supported, woven sieve and usable weave height. */
export function createExpeditionDryingSieve(resources: Resources) {
  const root=new THREE.Group();
  const sieve=mesh(resources,'serviceberry-sieve',dryingSieve);
  root.add(sieve);
  return {root,sieve,floor:dryingShelf};
}

/** The caller places the origin on the counter and supplies committed counts and recipe progress. */
export function createBerryDryingRack(resources: Resources) {
  const {root}=createExpeditionDryingSieve(resources);root.name='serviceberry-drying-sieve';
  // Rest the lowest berry of each tilted bunch on a woven strip.
  const fresh=[-.205,.020,.235].map((x,index)=>{
    const item=createBerryWorkItem(resources,'serviceberry','ground');
    item.position.set(x,dryingShelf,.165);item.rotation.y=Math.PI/2+(index-1)*.16;
    root.add(item);return item;
  });
  const dried=[-.204,.204].map((x,index)=>{
    const item=createBerryWorkItem(resources,'dried-forest-fruit','ground');
    item.position.set(x,dryingShelf,.055);item.rotation.y=(index?-.15:.24);
    root.add(item);return item;
  });
  const rackMaterial=resources.own((fresh[0].children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material.clone());
  for(const item of fresh)(item.children[0] as THREE.Mesh).material=rackMaterial;
  const ripe=new THREE.Color('#ffffff'),drying=new THREE.Color('#ad735f');
  const gripPoint=V();
  let freshCount=0,driedCount=0;
  function update(freshAmount:number,driedAmount:number,progress:number|null, hideOutput=false, showFresh=false){
    freshCount=THREE.MathUtils.clamp(Math.trunc(freshAmount),0,fresh.length);
    driedCount=THREE.MathUtils.clamp(Math.trunc(driedAmount),0,dried.length);
    const active=progress!==null, phase=THREE.MathUtils.clamp(progress??0,0,1);
    const shrink=THREE.MathUtils.smoothstep(phase,0,1);
    rackMaterial.color.lerpColors(ripe,drying,shrink);
    const displayFresh=active||showFresh||driedCount===0;
    for(const [index,item] of fresh.entries()){
      item.visible=displayFresh&&(active||index<freshCount);
      item.scale.set(1-shrink*.17,1-shrink*.54,1-shrink*.17);
    }
    for(const [index,item] of dried.entries())item.visible=!displayFresh&&index<driedCount-(hideOutput?1:0);
  }
  const itemAt=(stage:'input'|'output',slot?:number)=>stage==='output'?
    dried[Math.max(0,driedCount-1)]:fresh[THREE.MathUtils.clamp(slot??freshCount,0,fresh.length-1)];
  update(0,0,null);
  return {root,update,
    target(stage:'input'|'output',out:THREE.Vector3,slot?:number){
      return berryWorkItemGrip(itemAt(stage,slot),out);
    },
    orientation(stage:'input'|'output',out:THREE.Quaternion,slot?:number){
      berryWorkItemGrip(itemAt(stage,slot),gripPoint,out);
      return out;
    },
  };
}
