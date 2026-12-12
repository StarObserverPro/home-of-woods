import * as THREE from 'three';
import {FORESTRY} from '../content/forestry.ts';
import type {TreeLife} from '../domain/forestry.ts';
import {harvestBatchId} from '../domain/harvest.ts';
import type {InventoryState} from '../domain/inventory.ts';
import {calendarAt} from '../domain/local-clock.ts';
import {transportLocation} from '../domain/transport-location.ts';
import {woodShape} from '../domain/woodcraft.ts';
import type {Tree} from '../world/layout.ts';
import {heightAt} from '../world/surface.ts';
import {ramp} from './actions/motion.js';
import {supportedWood} from './camp-ground-wood.ts';
import {crosscutBeat,endOffset,onStem,trimBeat} from './forestry-trim.ts';
import type {Resources} from './resources.ts';
import {createWoodPile} from './wood-piles.ts';

const up=new THREE.Vector3(0,1,0);
export const crownGone=trimBeat+.085;

// Like the stump and chip pool, the two shared shapes belong to the scene.
// Only their instance buffers are short-lived when a forest chunk unloads.
function brushAssets(r:Resources){
  return {
    twig:r.geometry('trim-twig',()=>new THREE.CylinderGeometry(.42,1,1,5)),bark:r.material('#816343',.9),
    leaf:r.geometry('trim-sprig',()=>new THREE.IcosahedronGeometry(1)),foliage:r.material('#ffffff',.91),
  };
}

/** Loose twigs and foliage dry on the forest floor until this stump regenerates.
 * The two small instance sets are scenery and never become another pickup. */
function brush(assets:ReturnType<typeof brushAssets>,tree:Tree,life:TreeLife){
  const group=new THREE.Group(),count=7;
  const stems=new THREE.InstancedMesh(assets.twig,assets.bark,count);
  const greens=new THREE.InstancedMesh(assets.leaf,assets.foliage,count*6);
  const season=calendarAt(life.felledAt!).seasonIndex;
  const palette=tree.kind==='pine'?['#54723d','#72863a','#415b30']:season>=2?
    ['#b79a43','#995e31','#cc7833']:['#708c37','#a9af46','#638535'];
  const dir=life.fallDirection,dummy=new THREE.Object3D();
  group.name='forestry-brush';group.add(stems,greens);
  for(const mesh of [stems,greens])mesh.receiveShadow=mesh.castShadow=true;
  for(let i=0;i<count;i++){
    const angle=tree.variant*6.28+i*2.4;
    const p=onStem(tree,dir,FORESTRY.pileOffsets.branches+Math.cos(angle)*.68,1.13+Math.sin(angle)*.42);
    const ax=Math.cos(angle+.6),az=Math.sin(angle+.6);
    const dy=heightAt(p.x+ax*.4,p.z+az*.4)-heightAt(p.x-ax*.4,p.z-az*.4);
    const along=new THREE.Vector3(ax*.8,dy,az*.8);
    dummy.position.set(p.x,heightAt(p.x,p.z)+.042,p.z);
    dummy.scale.set(.027,along.length(),.027);
    dummy.quaternion.setFromUnitVectors(up,along.normalize());dummy.updateMatrix();
    stems.setMatrixAt(i,dummy.matrix);
    for(let j=0;j<6;j++){
      const side=(j%2?1:-1),at=.06+Math.floor(j/2)*.13;
      const x=p.x+ax*at-az*side*.076,z=p.z+az*at+ax*side*.076;
      dummy.position.set(x,heightAt(x,z)+.068+.023*(i%3),z);
      dummy.rotation.set(.17,-angle-.6-side*.65,side*.29);
      dummy.scale.set(tree.kind==='pine'?.16:.13,.044,tree.kind==='pine'?.068:.094);
      dummy.updateMatrix();greens.setMatrixAt(i*6+j,dummy.matrix);
      greens.setColorAt(i*6+j,new THREE.Color(palette[(i+j)%3]));
    }
  }
  return {group,dispose(){group.removeFromParent();stems.dispose();greens.dispose();}};
}

/** The same admitted pieces as the final ground piles. Work backwards from their
 * resting transforms to assemble a single length of wood along the fall axis. */
function loosePieces(r:Resources,tree:Tree,life:TreeLife,inventory:InventoryState){
  const group=new THREE.Group(),moves:((progress:number)=>void)[]=[];
  group.name='forestry-sorting';
  const dir=life.fallDirection;
  for(const stack of inventory.stacks){
    if(harvestBatchId(stack)!==life.actionId)continue;
    const point=transportLocation(stack);
    if(point?.kind!=='ground')continue;
    const pile=createWoodPile(r,stack,point);
    pile.name='sorting-'+stack.itemId;group.add(pile);
    const log=stack.itemId==='wood',scrap=stack.itemId==='scrap-fuel';
    const {length,radius}=woodShape(stack);
    pile.children.forEach((mesh,i)=>{
      if(!(mesh instanceof THREE.Mesh))return;
      if(mesh.name==='pole-lashing'){
        const scale=mesh.scale.clone();
        moves.push(p=>{const tie=ramp(p,.8,.88);mesh.visible=tie>0;mesh.scale.copy(scale);mesh.scale.x*=tie;});
        return;
      }
      const along=log?endOffset(tree)+length*(i+.5):scrap?FORESTRY.pileOffsets.scraps-.6+i*.28:FORESTRY.pileOffsets.branches+i*.5;
      const offset=log?0:(i%2?-1:1)*(scrap?.32:.51);
      const start=onStem(tree,dir,along,offset);
      const axis=new THREE.Vector3(dir.x,0,dir.z).applyAxisAngle(up,offset*.9);
      if(axis.dot(up.clone().applyQuaternion(mesh.quaternion))<0)axis.negate();
      const rest=mesh.position.clone(),rotation=mesh.quaternion.clone();
      const from=new THREE.Vector3(),initial=new THREE.Quaternion();
      supportedWood(mesh.geometry,start,new THREE.Quaternion().setFromUnitVectors(up,axis),mesh.scale,heightAt)
        .decompose(from,initial,new THREE.Vector3());
      from.sub(pile.position);
      const first=log?crownGone:scrap?crosscutBeat:trimBeat;
      const depart=(log||scrap?crosscutBeat:trimBeat+.035)+i*.025;
      const settle=log?.93:scrap?.96:.81;
      moves.push(p=>{
        mesh.visible=p>=first;if(!mesh.visible)return;
        const slide=ramp(p,depart,settle);
        mesh.position.lerpVectors(from,rest,slide);
        mesh.quaternion.slerpQuaternions(initial,rotation,slide);
        if(slide<=0||slide>=1)return;
        // Keep the roll close to the soil, including the two ends crossing a ridge.
        axis.copy(up).applyQuaternion(mesh.quaternion).multiplyScalar(length*.5);
        const x=mesh.position.x+pile.position.x,z=mesh.position.z+pile.position.z;
        const floor=Math.max(heightAt(x,z),heightAt(x+axis.x,z+axis.z)-axis.y,heightAt(x-axis.x,z-axis.z)+axis.y);
        mesh.position.y=Math.max(mesh.position.y,floor+radius-pile.position.y)+Math.sin(slide*Math.PI)*(log?.045:.18);
      });
    });
  }
  return {group,pose(p:number){for(const move of moves)move(p);}};
}

/** At most one active pile animation. Its last frame belongs to the normal haul
 * presenter, even when a clock jump skips every frame of the trim sequence. */
export function createSorting(r:Resources,parent:THREE.Group){
  const assets=brushAssets(r);
  const litter=new Map<string,ReturnType<typeof brush>>();
  let transient:ReturnType<typeof loosePieces>|null=null;
  function forget(id:string){
    litter.get(id)?.dispose();litter.delete(id);
  }
  return {
    ground(tree:Tree,life:TreeLife,progress:number){
      if(progress<trimBeat){forget(tree.id);return;}
      let item=litter.get(tree.id);
      if(!item){item=brush(assets,tree,life);litter.set(tree.id,item);parent.add(item.group);}
      item.group.position.y=(1-ramp(progress,trimBeat,.6))*.28;
    },
    pieces(tree:Tree|undefined,life:TreeLife|undefined,progress:number,inventory:InventoryState){
      if(!tree||!life||progress<trimBeat||transient?.group.userData.lot!==life.actionId){
        transient?.group.removeFromParent();transient=null;
      }
      if(!tree||!life||progress<trimBeat)return;
      if(!transient){
        transient=loosePieces(r,tree,life,inventory);parent.add(transient.group);
        transient.group.userData.lot=life.actionId;
      }
      transient.pose(progress);
    },
    prune(keep:(id:string)=>boolean){for(const id of litter.keys())if(!keep(id))forget(id);},
    dispose(){transient?.group.removeFromParent();transient=null;for(const id of litter.keys())forget(id);},
  };
}
