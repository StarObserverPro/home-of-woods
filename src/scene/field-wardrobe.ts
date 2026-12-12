import {STARTER_WEAR} from '../content/wardrobe.ts';
import * as THREE from 'three';
import {clothPrint} from './cloth-print.ts';
import {canPrint,printOf,type Print,dyeOf,dyes,garmentById,garmentFinish,slotIds,styleIds,type Slot,type Style} from '../content/garments.ts';
import type {InventoryState} from '../domain/inventory.ts';
import {itemProperties} from '../domain/item-properties.ts';
import type {Resources} from './resources.ts';
import {applyCharacterSurfaces} from './character-surfaces.ts';

type Panel={slot:Slot;style:Style;fit:string;layer:string;root:THREE.Group;coats:Coat[]};
type Coat={material:THREE.MeshStandardMaterial;map:THREE.Texture|null;original:THREE.Color;dyed:THREE.Color;roughness:number;dye:boolean;metal:boolean;surface:string};
type Worn={style:Style;print:Print;dye:string;finish:ReturnType<typeof garmentFinish>;hidden:boolean};
const tintable=new Set(['cloth','canvas','wool','twill','wax','leather']);

/** Face/hand topology stays indexed to the admitted file. Boots have already
 * been separated by splitJ01BootSurfaces. Only full gloves hide the hands. */
function fitUnderlay(face:THREE.SkinnedMesh,deltas:string) {
  const shape=face.geometry,pos=shape.getAttribute('position'),fitted=pos.clone();
  for(const [i,x,y,z,dx,dy,dz] of JSON.parse(deltas) as number[][]){
    if(i>=pos.count||Math.hypot(pos.getX(i)-x,pos.getY(i)-y,pos.getZ(i)-z)>1e-5)
      throw new Error('J01 领口与衣物绑定不匹配');
    fitted.setXYZ(i,x+dx,y+dy,z+dz);
  }
  const original=shape.getIndex()!,keep:number[]=[];
  const hand=(i:number)=>Math.abs(pos.getZ(i))>.165&&pos.getY(i)>.385&&pos.getY(i)<.596;
  for(let i=0;i<original.count;i+=3){
    const a=original.getX(i),b=original.getX(i+1),c=original.getX(i+2);
    if(!hand(a)||!hand(b)||!hand(c))keep.push(a,b,c);
  }
  const covered=new THREE.Uint16BufferAttribute(keep,1);
  return (neck:boolean,gloves:boolean)=>{
    // fitWorkGloves owns the per-player copy of the face geometry.
    face.geometry.setAttribute('position',neck?fitted:pos);
    face.geometry.setIndex(gloves?covered:original);
  };
}

export function createFieldWardrobe(r:Resources,actor:THREE.Object3D,pack:THREE.Object3D,face:THREE.SkinnedMesh){
  if(!actor.userData.fitBind||actor.userData.fitBind!==pack.userData.fitBind)
    throw new Error('J01 衣箱与当前人物骨架不匹配');
  applyCharacterSurfaces(r,pack,'wardrobe');
  const panels:Panel[]=[];
  const rack=new THREE.Group();rack.name='J01 · 衣箱';
  let deltas='';
  pack.traverse(piece=>{
    const {kitSlot:slot,kitStyle:style,kitLayer:layer,kitFit:fit}=piece.userData;
    if(!slotIds.includes(slot)||!styleIds.includes(style))return;
    if(layer==='fit-body'){deltas=piece.userData.kitFaceDeltas;return;}
    const root=new THREE.Group();root.name=piece.name;root.visible=false;
    root.userData={kitSlot:slot,kitStyle:style,kitLayer:layer,kitFit:fit};
    const coats:Coat[]=[];
    piece.traverse(source=>{
      if(!(source instanceof THREE.SkinnedMesh))return;
      if(source.skeleton.bones.length!==face.skeleton.bones.length||
          source.skeleton.bones.some((b,i)=>b.name!==face.skeleton.bones[i].name))
        throw new Error('服装关节顺序与 J01 不一致');
      const mat=source.material;
      if(!(mat instanceof THREE.MeshStandardMaterial))throw new Error('衣物裁片缺少独立材质');
      const surface=mat.userData.characterSurface;
      const dye=mat.name.startsWith('Dye.'),metal=surface==='brass';
      const mutable=tintable.has(surface)||metal;
      // Per-player dye/finish only. Maps, geometry and the live skeleton are shared.
      const mesh=new THREE.SkinnedMesh(source.geometry,mutable?r.own(mat.clone()):mat);
      mesh.name=source.name;mesh.bind(face.skeleton,face.bindMatrix);
      mesh.frustumCulled=false;mesh.castShadow=mesh.receiveShadow=true;
      if(mutable)coats.push({material:mesh.material,map:mat.map,original:mat.color.clone(),dyed:mat.color.clone(),roughness:mat.roughness,dye,metal,surface});
      root.add(mesh);
    });
    if(!root.children.length)throw new Error('衣箱中缺少蒙皮裁片');
    rack.add(root);panels.push({slot,style,fit,layer,root,coats});
  });
  if(!deltas||panels.filter(p=>p.layer==='base'&&p.coats.some(c=>c.dye)).length<slotIds.length*styleIds.length)
    throw new Error('衣箱中缺少版型或领口适配');
  const underlay=fitUnderlay(face,deltas);
  actor.add(rack);
  const selected=new Map<Slot,Worn>(),active:Panel[]=[];
  let signature='',stowed=false,wet=0;
  const dark=new THREE.Color(),white=new THREE.Color('#ffffff');
  function refresh(tints?:readonly {slot:Slot;color:THREE.Color;amount:number}[]){
    for(const p of active)for(const coat of p.coats){
      if(coat.metal)continue;
      const material=coat.material;
      const absorb=coat.surface==='wax'?.19:coat.surface==='leather'?.42:coat.surface==='wool'?.7:1;
      const moisture=absorb*wet;
      dark.copy(coat.dyed);
      const tint=tints?.find(t=>p.slot===t.slot);
      if(tint&&coat.dye)dark.lerp(tint.color,tint.amount);
      material.color.copy(dark).multiplyScalar(1-moisture*.32);
      material.roughness=coat.roughness*(1-moisture*.23);
      if(material instanceof THREE.MeshPhysicalMaterial)
        material.sheenColor.copy(white).lerp(dark,.36).multiplyScalar(.54-.26*moisture);
    }
  }
  function apply(inventory:Pick<InventoryState,'instances'>,inspection:boolean){
    const worn=(inventory.instances??[]).filter(i=>i.location.kind==='mounted'&&i.location.hostId==='player');
    const key=inspection?'preview':worn.map(i=>[i.definitionId,i.dye,i.print,i.rarityId,i.hideTrim].join('/')).join('|')+'#';
    if(key===signature)return selected;
    signature=key;
    selected.clear();active.length=0;
    if(!inspection)for(const item of worn){
      const g=garmentById.get(item.definitionId);
      if(!g||item.location.kind!=='mounted'||item.location.slotId!==g.slotId)continue;
      selected.set(g.slot,{style:g.style,print:canPrint(g.slot,g.style)?printOf(item):'plain',dye:dyes[dyeOf(item)].hex,
        finish:garmentFinish(itemProperties(item).rarityId),hidden:item.hideTrim===true});
    }
    const fit=selected.get('top')?.style??'yard';
    const gloves=selected.get('hands')?.style;
    // The old belt was baked into the trouser waist. Borrow the plain woven
    // strap cut for this top, without the traveller's extra trim or key ring.
    const belt=!inspection&&worn.find(i=>i.definitionId===STARTER_WEAR[6].definitionId);
    const starterBelt:Worn|undefined=belt?{style:'trail',dye:dyes[dyeOf(belt)].hex||'#806343',
      print:printOf(belt),finish:garmentFinish('common'),hidden:true}:undefined;
    underlay(selected.has('top'),gloves==='town'||gloves==='trail');
    for(const p of panels){
      const choice=selected.get(p.slot)??(p.slot==='waist'?starterBelt:undefined);
      p.root.visible=false;
      if(!choice||choice.style!==p.style||(p.fit&&p.fit!==fit)||
        (p.layer==='upgrade'&&!choice.finish.upgrade)||
        (p.layer==='attachment'&&(!choice.finish.attachment||choice.hidden)))continue;
      p.root.visible=p.slot!=='back'||!stowed;active.push(p);
      for(const coat of p.coats){
        coat.dyed.copy(coat.original);
        if(coat.dye&&choice.dye)coat.dyed.set(choice.dye);
        const mat=coat.material;
        if(coat.dye&&coat.map instanceof THREE.DataTexture)mat.map=clothPrint(r,coat.map,choice.print);
        if(coat.metal){
          mat.color.copy(coat.original);
          if(choice.finish.trim)mat.color.set(choice.finish.trim);
          mat.roughness=choice.finish.trim?.34:coat.roughness;
        }
      }
    }
    refresh();
    return selected;
  }
  let tinted=false;
  return {
    apply,
    weather(amount:number,tint?:Parameters<typeof refresh>[0]){
      if(amount===wet&&!tint&&!tinted)return;
      wet=amount;tinted=!!tint;refresh(tint);
    },
    stow(value:boolean){
      if(stowed===value)return;
      stowed=value;
      for(const p of active)if(p.slot==='back')p.root.visible=!value;
    },
    stats:()=>({fit:selected.get('top')?.style??'yard',wet,stowed,
      worn:Object.fromEntries([...selected].map(([slot,v])=>[slot,v.style])),
      layers:active.filter(p=>p.root.visible).map(p=>[p.slot,p.style,p.layer,p.fit].join('/'))}),
    dispose(){rack.removeFromParent();rack.clear();active.length=0;panels.length=0;},
  };
}
