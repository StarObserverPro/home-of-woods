import * as THREE from 'three';
import type {Models} from './models.ts';
import type {Resources} from './resources.ts';
import {FIELD_EQUIPMENT_FIT} from '../content/character-equipment.ts';
import type {WardrobeLook} from '../content/wardrobe-preview.ts';
import {applyCharacterSurfaces,prepareCharacterSurfaceGeometry} from './character-surfaces.ts';
import {characterGarmentCut,garmentShell} from './character-garment-details.ts';

export type EquipmentModels=Pick<Models,'clone'>;
type Top=WardrobeLook['top'];
type ScarfPart={mesh:THREE.Mesh;source:THREE.BufferGeometry};
type ScarfFit={parts:ScarfPart[];localMount:boolean;depth:number;layer:Top|null};
type PackFit={mesh:THREE.Mesh;source:THREE.BufferGeometry;localMount:boolean;
  size:readonly [number,number,number];layer:Top|null};
const scarves=new WeakMap<THREE.Object3D,ScarfFit>();
const packs=new WeakMap<THREE.Object3D,PackFit>();
const shells=new WeakMap<Resources,Map<Exclude<Top,'original'>,THREE.Mesh>>();

function fittingShell(resources:Resources,top:Exclude<Top,'original'>){
  let entries=shells.get(resources);
  if(!entries){entries=new Map();shells.set(resources,entries);}
  let shell=entries.get(top);
  if(!shell){
    const cut=characterGarmentCut(top);
    const geometry=resources.geometry('equipment:fit-shell:'+top,()=>garmentShell(cut));
    shell=new THREE.Mesh(geometry,resources.own(new THREE.MeshBasicMaterial({side:THREE.DoubleSide})));
    shell.position.y=cut.centerY;shell.updateMatrixWorld(true);entries.set(top,shell);
  }
  return shell;
}

function inheritedPart(object:THREE.Object3D){
  for(let node:THREE.Object3D|null=object;node;node=node.parent){
    if(typeof node.userData.j01Part==='string')return node.userData.j01Part as string;
  }
  return null;
}

function relativeMatrix(object:THREE.Object3D,ancestor:THREE.Object3D){
  const matrix=new THREE.Matrix4();
  for(let node:THREE.Object3D|null=object;node&&node!==ancestor;node=node.parent){
    node.updateMatrix();matrix.premultiply(node.matrix);
  }
  return matrix;
}

/** Sample the admitted shirt in its bind pose, in this pack's chest frame.
 * Using inverse binds keeps the fit independent of the pose or camera frame
 * in which an outfit is selected. Sleeve weights cannot widen the torso. */
function localPackCollider(pack:THREE.Object3D,top:Top){
  let chest:THREE.Object3D|null=pack,actor:THREE.Object3D|null=pack;
  while(chest&&!(chest instanceof THREE.Bone&&chest.name==='spine_02'))chest=chest.parent;
  while(actor&&typeof actor.userData.j01WalkDuration!=='number')actor=actor.parent;
  if(!chest||!actor)return null;
  const chestToPack=relativeMatrix(pack,chest).invert(),positions:number[]=[],indices:number[]=[];
  const selected=top==='field-shirt'?'shirt-canvas':'shirt-indigo',point=new THREE.Vector3();
  actor.traverse(mesh=>{
    if(!(mesh instanceof THREE.SkinnedMesh)||inheritedPart(mesh)!==selected)return;
    const chestIndex=mesh.skeleton.bones.indexOf(chest as THREE.Bone);
    const p=mesh.geometry.getAttribute('position'),si=mesh.geometry.getAttribute('skinIndex');
    const sw=mesh.geometry.getAttribute('skinWeight'),index=mesh.geometry.index;
    if(chestIndex<0||!si||!sw||!index)return;
    const matrix=chestToPack.clone().multiply(mesh.skeleton.boneInverses[chestIndex]!).multiply(mesh.bindMatrix);
    const offset=positions.length/3,weights:number[]=[];
    for(let i=0;i<p.count;i++){
      point.fromBufferAttribute(p,i).applyMatrix4(matrix);positions.push(point.x,point.y,point.z);
      let torso=0;
      for(let k=0;k<si.itemSize;k++){
        if(/^(spine_0[12]|Pelvis)$/.test(mesh.skeleton.bones[si.getComponent(i,k)]?.name??''))torso+=sw.getComponent(i,k);
      }
      weights.push(torso);
    }
    for(let i=0;i<index.count;i+=3){
      const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
      if((weights[a]+weights[b]+weights[c])/3>.6)indices.push(a+offset,b+offset,c+offset);
    }
  });
  if(!indices.length)return null;
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setIndex(indices);
  const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const collider=new THREE.Mesh(geometry,material);collider.updateMatrixWorld(true);
  return collider;
}

/** The narrow J01 shoulder loops use actual shirt triangles, never the public
 * KayKit outline. Each authored four-point section moves as a unit. Rear bag
 * anchors stay seated; the shoulder/front sweeps may settle inward or outward. */
function fittedLocalPackGeometry(resources:Resources,pack:THREE.Object3D,fit:PackFit,top:Top){
  const matrix=relativeMatrix(fit.mesh,pack),part=top==='field-shirt'?'canvas':'indigo';
  return resources.geometry('equipment:j01-pack-fit:'+pack.uuid+':'+part,()=>{
    const collider=localPackCollider(pack,top);
    if(!collider)return fit.source.clone();
    const result=fit.source.clone(),p=result.getAttribute('position'),source=fit.source.getAttribute('position');
    const inverse=matrix.clone().invert(),ray=new THREE.Raycaster(),direction=new THREE.Vector3();
    const center=new THREE.Vector3(),origin=new THREE.Vector3();
    for(let i=0;i<p.count;i+=4){
      const section=[0,1,2,3].map(j=>new THREE.Vector3().fromBufferAttribute(p,i+j).applyMatrix4(matrix));
      center.set(0,0,0);for(const point of section)center.add(point);center.multiplyScalar(.25);
      const sourceZ=([0,1,2,3].reduce((sum,j)=>sum+source.getZ(i+j),0))/4;
      const influence=THREE.MathUtils.smoothstep(sourceZ,.20,.65);
      if(influence===0)continue;
      const sourceY=([0,1,2,3].reduce((sum,j)=>sum+source.getY(i+j),0))/4;
      if(sourceY>.48&&sourceZ>.25){
        let vertical=-Infinity;
        for(const point of section){
          ray.set(new THREE.Vector3(point.x,1,point.z),new THREE.Vector3(0,-1,0));
          const hit=ray.intersectObject(collider,false).find(hit=>hit.face!.normal.y>.2);
          if(hit)vertical=Math.max(vertical,hit.point.y+.018-point.y);
        }
        if(Number.isFinite(vertical)){
          const shift=THREE.MathUtils.clamp(vertical,-.06,0)*influence;
          for(const point of section)point.y+=shift;center.y+=shift;
        }
      }
      direction.set(center.x,0,center.z).normalize();
      let correction=-Infinity;
      for(const point of section){
        origin.copy(point).addScaledVector(direction,1);
        ray.set(origin,direction.clone().negate());
        const hit=ray.intersectObject(collider,false).find(hit=>hit.face!.normal.dot(direction)>.15);
        // Lower cloth bends relative to the rigid chest mount in native idle.
        // Its measured sweep needs .018 attachment-frame units of reserve.
        const clearance=.018+.018*THREE.MathUtils.smoothstep(-center.y,.08,.35);
        if(hit)correction=Math.max(correction,hit.point.clone().sub(point).dot(direction)+clearance);
      }
      if(!Number.isFinite(correction))continue;
      const shift=THREE.MathUtils.clamp(correction,-.14,.14)*influence;
      section.forEach((point,j)=>{point.addScaledVector(direction,shift).applyMatrix4(inverse);p.setXYZ(i+j,point.x,point.y,point.z);});
    }
    collider.geometry.dispose();collider.material.dispose();
    result.computeVertexNormals();result.computeBoundingBox();result.computeBoundingSphere();return result;
  });
}

/** Source scarf panels fit their control vertices to the old shirt, but their
 * triangle interiors cut through its folds. Keep the collar seated and lift
 * only the hanging pieces. Outer layers use the very same shell as the coat. */
function fittedScarfGeometry(resources:Resources,part:ScarfPart,top:Top){
  const {source,mesh}=part,wrap=mesh.name==='field-scarf-wrap';
  if(top==='original'&&wrap)return source;
  return resources.geometry('equipment:scarf-fit:'+source.uuid+':'+top,()=>{
    const geometry=source.clone();
    if(top==='original'){geometry.translate(0,0,.034);return geometry;}
    const shell=fittingShell(resources,top),p=geometry.getAttribute('position');
    const half=p.count/2,a=new THREE.Vector3(),b=new THREE.Vector3(),center=new THREE.Vector3();
    const direction=new THREE.Vector3(),shift=new THREE.Vector3(),ray=new THREE.Raycaster();
    // Retain the authored overlap order instead of flattening both ends and
    // the overfold onto one coplanar surface at the knot.
    const frontClearance=mesh.name==='scarf-fold-overlap'?.043:mesh.name==='scarf-tail-right'?.033:.026;
    // The admitted closed cloth shells store the two sides in matching halves.
    // Translate each pair together to retain thickness, index order and dye.
    for(let i=0;i<half;i++){
      a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+half);center.copy(a).add(b).multiplyScalar(.5);
      shift.set(0,0,wrap?0:.034);
      if(wrap){
        direction.set(center.x,0,center.z).normalize();
        ray.set(new THREE.Vector3(direction.x,center.y,direction.z),direction.clone().negate());
        const hit=ray.intersectObject(shell,false)[0];
        if(hit){
          const lift=THREE.MathUtils.clamp(Math.hypot(hit.point.x,hit.point.z)+.018-Math.hypot(center.x,center.z),0,.14);
          shift.copy(direction).multiplyScalar(lift);
        }
      }else{
        ray.set(new THREE.Vector3(center.x,center.y,1),new THREE.Vector3(0,0,-1));
        const hit=ray.intersectObject(shell,false)[0];
        if(hit)shift.z=THREE.MathUtils.clamp(Math.max(.034,hit.point.z+frontClearance-center.z),0,.14);
      }
      a.add(shift);b.add(shift);p.setXYZ(i,a.x,a.y,a.z);p.setXYZ(i+half,b.x,b.y,b.z);
    }
    geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();return geometry;
  });
}

/** Called only when the selected top changes. J01 keeps its own narrow mount;
 * absent private fit evidence is never replaced with the KayKit chest outline. */
export function setFieldScarfLayer(resources:Resources,scarf:THREE.Object3D,top:Top){
  const fit=scarves.get(scarf);if(!fit)return;
  const layer=fit.localMount?'original':top;if(fit.layer===layer)return;
  for(const part of fit.parts){
    // J01 uses separate transforms for collar, tails and fold on its own mount.
    const geometry=fit.localMount?part.source:fittedScarfGeometry(resources,part,layer);
    const materials=Array.isArray(part.mesh.material)?part.mesh.material:[part.mesh.material];
    part.mesh.geometry=materials.some(m=>m.userData.characterSurface)
      ?prepareCharacterSurfaceGeometry(resources,geometry,'cloth',[1,1,fit.depth]):geometry;
  }
  fit.layer=layer;scarf.userData.equipmentLayer=layer;
}

/** Fit only the shoulder sweeps. Pack shell, pockets and buckles keep the
 * admitted source shape; each four-vertex strap section keeps its thickness. */
export function setFieldPackLayer(resources:Resources,pack:THREE.Object3D,top:Top){
  const fit=packs.get(pack);if(!fit)return;
  const layer=fit.localMount?(top==='field-shirt'?'field-shirt':'original'):top;if(fit.layer===layer)return;
  let geometry=fit.source;
  if(fit.localMount){
    geometry=fittedLocalPackGeometry(resources,pack,fit,layer);
  }else if(layer!=='original'){
    const matrix=new THREE.Matrix4();
    for(let node:THREE.Object3D|null=fit.mesh;node&&node!==pack;node=node.parent){node.updateMatrix();matrix.premultiply(node.matrix);}
    geometry=resources.geometry('equipment:pack-fit:'+fit.source.uuid+':'+layer+':'+matrix.elements.join(','),()=>{
      const result=fit.source.clone(),p=result.getAttribute('position'),inverse=matrix.clone().invert();
      const shell=fittingShell(resources,layer),ray=new THREE.Raycaster(),direction=new THREE.Vector3(),center=new THREE.Vector3();
      for(let i=0;i<p.count;i+=4){
        const section=[0,1,2,3].map(j=>new THREE.Vector3().fromBufferAttribute(p,i+j).applyMatrix4(matrix));
        center.set(0,0,0);for(const v of section)center.add(v);center.multiplyScalar(.25);
        direction.set(center.x,0,center.z).normalize();
        ray.set(new THREE.Vector3(direction.x,center.y,direction.z),direction.clone().negate());
        const hit=ray.intersectObject(shell,false)[0];
        if(!hit)continue;
        const inner=Math.min(...section.map(v=>v.x*direction.x+v.z*direction.z));
        const lift=THREE.MathUtils.clamp(Math.hypot(hit.point.x,hit.point.z)+.024-inner,0,.16);
        section.forEach((v,j)=>{v.addScaledVector(direction,lift).applyMatrix4(inverse);p.setXYZ(i+j,v.x,v.y,v.z);});
      }
      result.computeVertexNormals();result.computeBoundingBox();result.computeBoundingSphere();return result;
    });
  }
  fit.mesh.geometry=prepareCharacterSurfaceGeometry(resources,geometry,'leather',fit.size);
  fit.layer=layer;pack.userData.equipmentLayer=layer;
}

/** Both inventory variants use the same admitted pack, in a single +Z-forward
 * character frame. Templates and GPU resources remain owned by Models/Resources.
 */
export function createFieldPack(resources:Resources,models:EquipmentModels,
    options:{variant:'starter'|'travel';localMount:boolean}):THREE.Group{
  const root=new THREE.Group();root.name='fitted-field-pack';
  const asset=models.clone('field-pack');
  const travel=options.variant==='travel';
  const fit=FIELD_EQUIPMENT_FIT[options.localMount?'local':'kaykit'][options.variant];
  asset.scale.setScalar(fit.height);
  asset.position.set(0,fit.y,fit.z);
  const straps=asset.getObjectByName('field-pack-shoulder-straps');
  const strapSource=straps instanceof THREE.Mesh?straps.geometry:null;
  if(straps){
    straps.scale.set('strapWidth' in fit?fit.strapWidth:1,'strapHeight' in fit?fit.strapHeight:1,fit.strapDepth);
    applyCharacterSurfaces(resources,straps,'wardrobe',[fit.height*straps.scale.x,fit.height*straps.scale.y,fit.height*fit.strapDepth]);
  }
  // Bake only the known fit scale into rest-space texture coordinates. The
  // source shape, authored colours and live attachment transforms stay intact.
  applyCharacterSurfaces(resources,asset,'wardrobe',fit.height);
  root.add(asset);
  // This existing J01 mount was authored for an old +Z-facing travel-pack box.
  // Cancel that adapter locally; never reverse the shared asset or the live rig.
  if(travel&&options.localMount)root.rotation.y=Math.PI;
  root.userData={equipment:'backpack',asset:'how-character-field-pack',variant:options.variant};
  if(straps instanceof THREE.Mesh&&strapSource)packs.set(root,{mesh:straps,source:strapSource,
    localMount:options.localMount,size:[fit.height*straps.scale.x,fit.height*straps.scale.y,fit.height*fit.strapDepth],
    layer:options.localMount?null:'original'});
  return root;
}

export function createFieldScarf(resources:Resources,models:EquipmentModels,options:{localMount?:boolean}={}):THREE.Group{
  const scarf=models.clone('field-scarf');
  scarf.name='fitted-field-scarf';
  const fit=FIELD_EQUIPMENT_FIT[options.localMount?'local':'kaykit'].scarf;
  scarf.scale.z=fit.depth;scarf.position.y=fit.y;
  // Seat the linen wrap between the J01 straps. Only the hanging panels
  // need clearance above the shirt pockets. Keep the fold on the outside.
  if('width' in fit){
    scarf.scale.x=fit.width;
    for(const name of ['scarf-tail-left','scarf-tail-right','scarf-fold-overlap']){
      const panel=scarf.getObjectByName(name);
      if(panel)panel.position.z=fit.tail+(name==='scarf-fold-overlap'?fit.knotLift:0);
    }
  }
  const parts:ScarfPart[]=[];scarf.traverse(mesh=>{if(mesh instanceof THREE.Mesh)parts.push({mesh,source:mesh.geometry});});
  scarves.set(scarf,{parts,localMount:!!options.localMount,depth:fit.depth,layer:null});
  setFieldScarfLayer(resources,scarf,'original');
  applyCharacterSurfaces(resources,scarf,'wardrobe',[scarf.scale.x,1,fit.depth]);
  scarf.userData={...scarf.userData,equipment:'scarf',asset:'how-character-field-scarf'};
  return scarf;
}
