import * as THREE from 'three';
import type {Resources} from './resources.ts';
import {DEFAULT_WARDROBE, WARDROBE_OPTIONS, WARDROBE_SLOTS, resolveWardrobe} from '../content/wardrobe-preview.ts';
import type {WardrobeLook, WardrobeSlot} from '../content/wardrobe-preview.ts';
import {createFieldPack,setFieldPackLayer} from './character-equipment.ts';
import type {EquipmentModels} from './character-equipment.ts';
import type {CharacterSurfaceKind} from '../content/character-surfaces.ts';
import {characterMaterial,prepareCharacterSurfaceGeometry,isKaykitHairUv} from './character-surfaces.ts';
import {foldedGarment,characterGarmentCut,garmentShell,garmentFront,garmentWelts,garmentButtons} from './character-garment-details.ts';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';

/** Low-poly modular accessories and bone-following clothing, without another skeleton or mixer.
 * Everything is an optional cover over the reviewed KayKit model; the original remains selectable.
 * This does NOT claim cloth simulation or the skinning fidelity of a fully tailored garment.
 */
export function createCharacterWardrobe(resources:Resources, actor:THREE.Object3D, models:EquipmentModels, packMount?:THREE.Object3D) {
  const bones=new Map<string,THREE.Bone>();
  for(const name of ['head','chest','hips','upperarml','upperarmr','lowerarml','lowerarmr',
    'upperlegl','upperlegr','lowerlegl','lowerlegr','footl','footr']) {
    const found=actor.getObjectByName(name);
    if(!(found instanceof THREE.Bone))throw new Error('Missing wardrobe-compatible KayKit bone: '+name);
    bones.set(name,found);
  }
  type Part={root:THREE.Group; slot:WardrobeSlot;variant:string};
  const parts:Part[]=[];
  let look:WardrobeLook={...DEFAULT_WARDROBE},disposed=false;
  let hairTail:THREE.Group|null=null,travelPack:THREE.Group|null=null;
  const trouserDetailsUnderBoots:THREE.Mesh[]=[];
  const fringesUnderBeanie:THREE.Mesh[]=[];
  // The reviewed export joins hair, clothes, belt pouch and boots into one skin.
  // Covers hide only their replaced source faces on this actor's geometry copy;
  // the shared GLB, material groups and the other animation driver stay intact.
  const skinned=actor.getObjectByProperty('isSkinnedMesh',true) as THREE.SkinnedMesh|undefined;
  const originalGeometry=skinned?.geometry;
  const sourceVariants=new Map<string,THREE.BufferGeometry>();
  let hiddenBaseHairFaces=0;
  function coverSource(hideHair:boolean,top:WardrobeLook['top'],footwear:WardrobeLook['footwear']){
    if(!skinned||!originalGeometry)return;
    const hideFeet=footwear!=='original';
    if(!hideHair&&top==='original'&&!hideFeet){skinned.geometry=originalGeometry;return;}
    const key=String(hideHair)+':'+top+':'+hideFeet;
    let covered=sourceVariants.get(key);
    if(!covered){
      const uv=originalGeometry.getAttribute('uv'),index=originalGeometry.getIndex();
      if(!uv||!index)return;
      const kept:number[]=[],groups:THREE.BufferGeometry['groups']=[];
      let filteredHairFaces=0;
      const isHair=(i:number)=>isKaykitHairUv(uv.getX(i),uv.getY(i));
      const cut=top==='original'?null:characterGarmentCut(top),positions=originalGeometry.getAttribute('position');
      const joints=originalGeometry.getAttribute('skinIndex'),weights=originalGeometry.getAttribute('skinWeight');
      const chestIndex=skinned.skeleton.bones.indexOf(bones.get('chest')!);
      const toChest=new THREE.Matrix4().multiplyMatrices(skinned.skeleton.boneInverses[chestIndex],skinned.bindMatrix);
      const torso=new Set(skinned.skeleton.bones.map((b,i)=>['hips','spine','chest'].includes(b.name)?i:-1));
      const feet=new Set(skinned.skeleton.bones.map((b,i)=>/^(foot|toes)[lr]$/.test(b.name)?i:-1));
      const upperArms=new Set(skinned.skeleton.bones.map((b,i)=>/^upperarm[lr]$/.test(b.name)?i:-1));
      const coverSleeves=top==='field-shirt'||top==='work-jacket';
      const y=new Float32Array(positions.count),torsoWeight=new Float32Array(positions.count),footWeight=new Float32Array(positions.count),armWeight=new Float32Array(positions.count),v=new THREE.Vector3();
      if(cut||hideFeet)for(let i=0;i<positions.count;i++){
        y[i]=v.fromBufferAttribute(positions,i).applyMatrix4(toChest).y;
        for(let j=0;j<4;j++){
          if(torso.has(joints.getComponent(i,j)))torsoWeight[i]+=weights.getComponent(i,j);
          if(feet.has(joints.getComponent(i,j)))footWeight[i]+=weights.getComponent(i,j);
          if(upperArms.has(joints.getComponent(i,j)))armWeight[i]+=weights.getComponent(i,j);
        }
      }
      for(const group of originalGeometry.groups.length?originalGeometry.groups:[{start:0,count:index.count,materialIndex:0}]){
        const start=kept.length;
        for(let i=group.start;i<group.start+group.count;i+=3){
          const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
          if(hideHair&&isHair(a)&&isHair(b)&&isHair(c)){filteredHairFaces++;continue;}
          if(hideFeet&&(footWeight[a]+footWeight[b]+footWeight[c])/3>.5)continue;
          if(coverSleeves&&(armWeight[a]+armWeight[b]+armWeight[c])/3>.6)continue;
          // Replaced torso cloth, belts and the joined pouch must not poke
          // through a tailored cover. Arms/neck/legs keep their original skin.
          const cy=(y[a]+y[b]+y[c])/3;
          if(cut&&(torsoWeight[a]+torsoWeight[b]+torsoWeight[c])/3>.6&&
              cy>cut.centerY-cut.height*.5-.025&&cy<cut.centerY+cut.height*.5+.025)continue;
          kept.push(a,b,c);
        }
        if(kept.length>start)groups.push({start,count:kept.length-start,materialIndex:group.materialIndex});
      }
      covered=resources.own(originalGeometry.clone());
      hiddenBaseHairFaces=Math.max(hiddenBaseHairFaces,filteredHairFaces);
      covered.setIndex(kept);
      covered.clearGroups();
      for(const group of groups)covered.addGroup(group.start,group.count,group.materialIndex);
      sourceVariants.set(key,covered);
    }
    skinned.geometry=covered;
  }
  const bone=(name:string)=>bones.get(name)!;
  const cylinder=(top:number,bottom:number,height:number,segments=9)=>
    resources.geometry('wardrobe:cy:'+ [top,bottom,height,segments].join(','),()=>
      new THREE.CylinderGeometry(top,bottom,height,segments,1));
  const clothShell=(top:number,bottom:number,height:number,fold=.006)=>
    resources.geometry('wardrobe:fold:'+ [top,bottom,height,fold].join(','),()=>foldedGarment(top,bottom,height,fold));
  const ellipsoid=()=>resources.geometry('wardrobe:sph',()=>new THREE.SphereGeometry(1,10,7));
  const hairCap=()=>resources.geometry('wardrobe:hair-cap:fitted',()=>{
    // Face opens above the brows; the back descends towards the nape. The
    // original joined hair covers part of the skull, so a full scalp is needed.
    const geometry=new THREE.SphereGeometry(1,16,10,0,Math.PI*2,0,2.35),p=geometry.getAttribute('position');
    for(let i=0;i<p.count;i++){
      const phi=Math.atan2(p.getZ(i),p.getX(i)),t=Math.acos(THREE.MathUtils.clamp(p.getY(i),-1,1))/2.35;
      const front=(Math.sin(phi)+1)*.5,theta=THREE.MathUtils.lerp(2.35,1.43,front)*t;
      p.setXYZ(i,.57*Math.cos(phi)*Math.sin(theta),.45+.48*Math.cos(theta),.53*Math.sin(phi)*Math.sin(theta));
    }
    geometry.computeVertexNormals();return geometry;
  });
  function mount(slot:WardrobeSlot,variant:string,to:string) {
    if(!Object.hasOwn(WARDROBE_OPTIONS[slot],variant))throw Error('Unknown wardrobe variant: '+variant);
    const root=new THREE.Group();root.name='wardrobe:'+slot+':'+variant+':'+to;
    const parent=slot==='back'&&packMount?packMount:bone(to);
    parent.add(root);parts.push({root,slot,variant});return root;
  }
  function put(root:THREE.Group,geo:THREE.BufferGeometry,color:string,
      pos:[number,number,number],size?:[number,number,number],kind:CharacterSurfaceKind='canvas'){
    const shape=size?resources.geometry('wardrobe:scaled:'+geo.uuid+':'+size.join(','),()=>geo.clone().scale(...size)):geo;
    const m=new THREE.Mesh(prepareCharacterSurfaceGeometry(resources,shape,kind),characterMaterial(resources,kind,color));
    m.position.set(...pos);
    m.castShadow=true;m.receiveShadow=true;root.add(m);return m;
  }
  function topVariant(id:WardrobeLook['top'],fabric:string,longSleeve:boolean,vest=false,hem=false) {
    if(id==='original')return;
    const torso=mount('top',id,'chest');
    const kind:CharacterSurfaceKind=longSleeve?'twill':vest?'canvas':'cloth';
    const cut=characterGarmentCut(id),bottom=cut.centerY-cut.height*.5;
    const edge=new THREE.Color(fabric).multiplyScalar(.84).getStyle();
    const facing=new THREE.Color(fabric).lerp(new THREE.Color('#b8b39e'),.13).getStyle();
    put(torso,resources.geometry('wardrobe:fitted-shell:'+id,()=>garmentShell(cut)),fabric,[0,cut.centerY,0],undefined,kind);
    put(torso,cylinder(.302,.307,.038,16),'#c7b99a',[0,.266,0],[1,1,.94],'cloth');
    put(torso,resources.geometry('wardrobe:front:'+id,()=>garmentFront(cut,vest)),facing,[0,0,0],undefined,kind);
    put(torso,resources.geometry('wardrobe:welt:'+id,()=>garmentWelts(cut,vest)),edge,[0,0,0],undefined,kind);
    put(torso,resources.geometry('wardrobe:buttons:'+id,()=>garmentButtons(cut)),'#73604a',[0,0,0],undefined,'horn');
    if(hem)put(torso,cylinder(.444,.440,.045,16),edge,[0,bottom+.02,0],[1,1,.875],kind);
    if(!vest)for(const side of ['l','r']){
      const upper=mount('top',id,'upperarm'+side);
      put(upper,clothShell(.179,.174,.32,.003),fabric,[0,.095,0],undefined,kind);
      if(longSleeve){
        const lower=mount('top',id,'lowerarm'+side);
        put(lower,clothShell(.143,.137,.265,.004),fabric,[0,.117,0],undefined,kind);
        put(lower,cylinder(.146,.143,.037,12),edge,[0,.232,0],undefined,kind);
      }else put(upper,cylinder(.180,.177,.032,12),edge,[0,.239,0],undefined,kind);
    }
  }
  topVariant('field-shirt','#708364',false);
  topVariant('canvas-vest','#b2996f',false,true);
  topVariant('work-jacket','#617784',true,false,true);

  function trousers(id:WardrobeLook['bottom'],fabric:string,patched:boolean) {
    if(id==='original')return;
    const belt=mount('bottom',id,'hips');
    put(belt,cylinder(.30,.30,.065,12),'#70533d',[0,.065,0],undefined,'leather');
    for(const side of ['l','r']){
      const upper=mount('bottom',id,'upperleg'+side);
      put(upper,clothShell(.151,.137,.24,.003),fabric,[0,.112,0],undefined,'canvas');
      const lower=mount('bottom',id,'lowerleg'+side);
      put(lower,clothShell(.137,.128,.24,.004),fabric,[0,.11,0],undefined,'canvas');
      trouserDetailsUnderBoots.push(put(lower,cylinder(.14,.136,.026,12),new THREE.Color(fabric).multiplyScalar(.82).getStyle(),[0,.215,0],undefined,'canvas'));
      if(patched)trouserDetailsUnderBoots.push(put(lower,resources.geometry('wardrobe:rounded-patch',()=>new RoundedBoxGeometry(.18,.14,.018,2,.006)),'#9b896c',[0,.08,-.135],undefined,'twill'));
    }
  }
  trousers('field-trousers','#756b54',false);
  trousers('patched-trousers','#656c5e',true);

  function footVariant(id:WardrobeLook['footwear'],fabric:string,high:boolean){
    if(id==='original')return;
    for(const side of ['l','r']){
      const foot=mount('footwear',id,'foot'+side);
      put(foot,ellipsoid(),fabric,[0,.105,.025],[.17,.24,.19],'leather');
      if(high)put(mount('footwear',id,'lowerleg'+side),
        cylinder(.148,.140,.23,12),fabric,[0,.095,0],undefined,'leather');
    }
  }
  footVariant('shoes','#5a4334',false);
  footVariant('boots','#413a33',true);

  function hairVariant(id:WardrobeLook['hair']) {
    if(id==='original')return;
    const root=mount('hair',id,'head');
    const shade='#292928';
    put(root,hairCap(),shade,[0,0,0],undefined,'hair');
    if(id==='cropped'){
      fringesUnderBeanie.push(put(root,ellipsoid(),shade,[0,.51,.405],[.41,.105,.13],'hair'));
    }else if(id==='swept'){
      const fringe=put(root,ellipsoid(),shade,[.065,.62,.425],[.365,.105,.105],'hair');
      fringe.rotation.z=-.24;
      fringesUnderBeanie.push(fringe);
    }else if(id==='bun'){
      put(root,ellipsoid(),shade,[0,.55,-.48],[.22,.22,.20],'hair');
    }else if(id==='ponytail'){
      const tail=new THREE.Group();tail.name='tail-tip';tail.position.set(0,.45,-.46);root.add(tail);
      put(tail,ellipsoid(),shade,[0,-.20,-.05],[.19,.32,.17],'hair');
      hairTail=tail;
    }
  }
  for(const id of ['cropped','swept','bun','ponytail'] as const)hairVariant(id);

  {
    const straw=mount('headwear','straw','head');
    put(straw,cylinder(.74,.74,.042,16),'#d2b374',[0,.79,0],[1,1,.92]);
    put(straw,cylinder(.46,.53,.35,12),'#d2b374',[0,.95,0],[1,1,.92]);
    put(straw,cylinder(.532,.532,.045,12),'#826647',[0,.814,0],[1,1,.92],'leather');
    const cap=mount('headwear','cap','head');
    put(cap,ellipsoid(),'#647889',[0,.68,-.01],[.56,.245,.50]);
    put(cap,ellipsoid(),'#596d80',[0,.55,.46],[.45,.045,.29]);
    const beanie=mount('headwear','beanie','head');
    put(beanie,ellipsoid(),'#af684f',[0,.74,-.02],[.61,.31,.56],'wool');
    put(beanie,cylinder(.59,.59,.13,16),'#a15d49',[0,.54,-.02],[1,1,.95],'wool');
  }

  {
    const pack=mount('back','pack','chest');
    travelPack=createFieldPack(resources,models,{variant:'travel',localMount:!!packMount});pack.add(travelPack);
    // Exact item-local-motion anchors; trait X93 remains planned, so no automatic bow animation.
    for(const side of ['left','right'] as const){
      const wing=new THREE.Group();wing.name='bow-'+side;
      wing.position.set(side==='left'?-.045:.045,.04,packMount ? .44 : -.44);pack.add(wing);
    }
  }

  function apply(next:WardrobeLook){
    if(disposed)return;
    look=resolveWardrobe(next);
    coverSource(look.hair!=='original',look.top,look.footwear);
    if(travelPack)setFieldPackLayer(resources,travelPack,look.top);
    // A tall leather shaft is the outer layer; patches/cuffs stay on the
    // trousers beneath it and return when shorter shoes are selected.
    for(const detail of trouserDetailsUnderBoots)detail.visible=look.footwear!=='boots';
    // A pulled-down knit hat tucks the separate front lock underneath its cuff.
    // Keep the scalp and side hair; restore the selected fringe after removal.
    for(const fringe of fringesUnderBeanie)fringe.visible=look.headwear!=='beanie';
    for(const p of parts)p.root.visible=look[p.slot]===p.variant;
  }
  apply(DEFAULT_WARDROBE);
  return {
    apply,
    setBackpackStowed(value:boolean){if(!disposed&&travelPack)travelPack.visible=!value;},
    update(seconds:number,moving:boolean,reducedMotion:boolean){
      if(disposed)return;
      const swing=moving&&!reducedMotion?Math.sin(seconds*7)*.075:0;
      if(hairTail)hairTail.rotation.z=look.hair==='ponytail'?swing:0;
    },
    stats:()=>({look:{...look},parts:parts.length,hiddenBaseHairFaces,disposed}),
    dispose(){
      if(disposed)return;disposed=true;
      if(skinned&&originalGeometry)skinned.geometry=originalGeometry;
      for(const geometry of sourceVariants.values())resources.releaseOwned(geometry);
      sourceVariants.clear();
      for(const p of parts){p.root.removeFromParent();p.root.clear();}
      parts.length=0;trouserDetailsUnderBoots.length=0;fringesUnderBeanie.length=0;hairTail=null;travelPack=null;
      // Other geometries and materials are cached by the scene Resources owner.
    },
  };
}
