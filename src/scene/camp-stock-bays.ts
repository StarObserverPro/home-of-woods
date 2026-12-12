import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {woodBatchToneSeed} from '../content/wood-tones.ts';
import type {InventoryState} from '../domain/inventory.ts';
import {isStored} from '../domain/transport-location.ts';
import {woodShape} from '../domain/woodcraft.ts';
import {campBoard} from './camp-timber.ts';
import type {Resources} from './resources.ts';
import {scrapGeometry,scrapMaterial} from './scrap-geometry.ts';
import {woodMaterial} from './wood-grain.ts';
import {setWoodInstanceTone} from './wood-tones.ts';
import {bindingLoop,poleGeometry,poleMaterial} from './wood-piles.ts';

const LIMIT=18,POLE_X=1.49,CRATE_X=-1.49;
const CRATE_FLOOR=.32,POLE_SHELF=.66;
const EDGE_UP=new THREE.Quaternion(.5,.5,.5,.5);
const Z_AXIS=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI/2);

/** The centre bay stays clear for sliding logs on and off the two sleepers.
 * Short poles rest lengthways on the right. The left crib fits two ranks of split ends. */
export function createCampStockBays(r:Resources,store:THREE.Group){
  const frame:THREE.BufferGeometry[]=[],deck:THREE.BufferGeometry[]=[],lashings:THREE.BufferGeometry[]=[];
  const plank=(parts:THREE.BufferGeometry[],size:[number,number,number],x:number,y:number,z:number)=>{
    parts.push(campBoard(size,`stock-bay:${x}:${y}:${z}`,{fitted:true,finish:parts===deck?'sawn':'weathered'}).translate(x,y,z));
  };
  for(const center of [CRATE_X,POLE_X]){
    const pole=center===POLE_X,level=pole?POLE_SHELF:CRATE_FLOOR;
    for(const side of [-1,1]){
      const z=side*(pole?.41:.67);
      plank(frame,[.87,.1,.12],center,level-.12,z);
      for(const x of [center-.39,center+.39]){
        const top=pole?1.34:.87;
        plank(frame,[.08,top,.09],x,top/2,z);
        if(pole)for(const offset of [0,.046]){
          lashings.push(new THREE.TorusGeometry(.075,.019,5,10)
            .rotateX(Math.PI/2).translate(x,level+.055+offset,z));
        }
      }
      if(!pole)plank(frame,[.81,.064,.07],center,level+.032,z+side*.06);
      plank(frame,[.055,.05,pole?1.84:1.45],center+side*.36,level+.025,0);
      if(!pole)plank(deck,[.07,.098,1.48],center+side*.4,.65,0);
    }
    for(let i=-1;i<=1;i++)plank(deck,[.218,.07,pole?1.77:1.42],center+i*.234,level-.035,0);
  }
  const batch=(parts:THREE.BufferGeometry[],material:THREE.Material,name:string)=>{
    const geometry=mergeGeometries(parts);parts.forEach(p=>p.dispose());
    if(!geometry)throw new Error('Invalid stock bay geometry');
    const mesh=new THREE.Mesh(r.own(geometry),material);mesh.name=name;
    mesh.castShadow=mesh.receiveShadow=true;store.add(mesh);
  };
  batch(frame,woodMaterial(r,'#805c40'),'stock-bay-uprights');
  batch(deck,woodMaterial(r,'#6b7565'),'stock-bay-slats');
  batch(lashings,r.material('#d6b477',.94),'stock-bay-bindings');

  const instances=(geometry:THREE.BufferGeometry,material:THREE.Material,name:string)=>{
    const mesh=r.own(new THREE.InstancedMesh(geometry,material,LIMIT));
    mesh.name=name;mesh.count=0;mesh.castShadow=mesh.receiveShadow=true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    store.add(mesh);return mesh;
  };
  const poles=instances(poleGeometry(r),poleMaterial(r),'stored-trimmed-poles');
  const splits=instances(r.geometry('camp-split-scrap',scrapGeometry),scrapMaterial(r),'stored-split-fuel');
  const dummy=new THREE.Object3D();
  let ties:THREE.Mesh|null=null,tied='';
  function bindPoles(placed:{x:number;y:number;radius:number}[],length:number){
    const key=JSON.stringify([length,placed]);
    if(key===tied)return;
    tied=key;
    if(ties){ties.removeFromParent();r.releaseOwned(ties.geometry);ties=null;}
    if(placed.length<2)return;
    const loop=bindingLoop(placed.map(({x,y,radius})=>({z:x,y,radius})),.014).rotateY(Math.PI/2);
    const bands=[.25,.75].map(u=>loop.clone().translate(POLE_X,0,.84-length*u));
    loop.dispose();
    const geometry=mergeGeometries(bands);bands.forEach(b=>b.dispose());
    if(!geometry)throw new Error('Invalid pole bindings');
    ties=new THREE.Mesh(r.own(geometry),r.material('#e0b574',.94));
    ties.name='stock-pole-lashing';ties.castShadow=ties.receiveShadow=true;
    store.add(ties);
  }
  let poleStock=0,splitStock=0;
  function update(inventory:InventoryState){
    poles.count=splits.count=poleStock=splitStock=0;
    const stems:{length:number;radius:number;seed:string}[]=[];
    for(const item of inventory.stacks){
      if(!isStored(item))continue;
      if(item.itemId==='scrap-fuel')splitStock+=item.quantity;
      if(item.itemId!=='branch'&&item.itemId!=='small-wood')continue;
      poleStock+=item.quantity;
      const {length,radius}=woodShape(item),seed=woodBatchToneSeed(item);
      for(let n=0;n<item.quantity&&stems.length<LIMIT;n++)stems.push({length,radius,seed});
    }
    // Keep lengths intact. Thicker stock needs fewer columns between the posts.
    const widest=Math.max(.055,...stems.map(s=>s.radius));
    const cols=Math.max(2,Math.min(5,Math.floor(.33/widest)));
    const rowsAbove=Math.max(0,Math.ceil((stems.length-cols)/(cols-.5)));
    const scale=Math.min(1,.78/(widest*(2+rowsAbove*Math.sqrt(3))));
    const placed:{x:number;y:number;radius:number}[]=[];
    for(let row=0;poles.count<stems.length;row++){
      const n=cols-row%2;
      let x=-widest*scale*(n-1);
      const supports=placed.slice();
      for(let i=0;i<n&&poles.count<stems.length;i++,x+=2*widest*scale){
        const stem=stems[poles.count],radius=stem.radius*scale;
        const y=supports.reduce((height,b)=>{
          const contact=(radius+b.radius)**2-(x-b.x)**2;
          return contact>0?Math.max(height,b.y+Math.sqrt(contact)):height;
        },POLE_SHELF+radius);
        placed.push({x,y,radius});
        dummy.position.set(POLE_X+x,y,.84-stem.length*.5+Math.sin(poles.count*8)*.04);
        dummy.quaternion.copy(Z_AXIS);dummy.scale.set(radius,stem.length,radius);dummy.updateMatrix();
        setWoodInstanceTone(poles,poles.count,stem.seed);
        poles.setMatrixAt(poles.count++,dummy.matrix);
      }
    }
    bindPoles(placed,Math.min(1.6,...stems.map(s=>s.length)));
    for(let i=0;i<Math.min(splitStock,LIMIT);i++){
      const row=Math.floor(i/10),col=i%5;
      dummy.position.set(CRATE_X+(col-2)*.132,CRATE_FLOOR+.13+row*.24,(i%10<5?.34:-.34)+Math.sin(i*4)*.035);
      dummy.quaternion.copy(EDGE_UP);
      if(i%2)dummy.rotateOnWorldAxis(THREE.Object3D.DEFAULT_UP,Math.PI);
      dummy.scale.set(1,1+Math.sin(i*2.3)*.06,1);dummy.updateMatrix();
      setWoodInstanceTone(splits,i,`split:${i}`);
      splits.setMatrixAt(splits.count++,dummy.matrix);
    }
    for(const mesh of [splits,poles]){
      mesh.instanceMatrix.needsUpdate=true;mesh.visible=mesh.count>0;mesh.computeBoundingSphere();
    }
  }
  return {update,stats:()=>({poleStock,poles:poles.count,splitStock,splits:splits.count})};
}
