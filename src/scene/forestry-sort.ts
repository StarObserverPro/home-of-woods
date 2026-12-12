import * as THREE from 'three';
import {FORESTRY,FORESTRY_TIMING as timing} from '../content/forestry.ts';
import type {TreeLife} from '../domain/forestry.ts';
import {harvestBatchId} from '../domain/harvest.ts';
import type {InventoryState} from '../domain/inventory.ts';
import {calendarAt} from '../domain/local-clock.ts';
import {transportLocation} from '../domain/transport-location.ts';
import {woodShape} from '../domain/woodcraft.ts';
import type {Tree} from '../world/layout.ts';
import {heightAt} from '../world/surface.ts';
import {campTreeDimensions} from '../world/tree-dimensions.ts';
import {ramp} from './actions/motion.js';
import {supportedWood} from './camp-ground-wood.ts';
import {axeProgress,sawDepth} from './forestry-cut.ts';
import {crosscutBeat,endOffset,onStem,trimBeat,workTargets} from './forestry-trim.ts';
import type {Resources} from './resources.ts';
import {createWoodPile} from './wood-piles.ts';

const up=new THREE.Vector3(0,1,0);
const at=(p:number)=>timing.settle.start+p*FORESTRY.sortSeconds;
const fraction=(seconds:number)=>(seconds-timing.settle.start)/FORESTRY.sortSeconds;
export const crownGone=fraction(timing.limb.end);
const gatherEnd=fraction(timing.gather.end);
const strikeInterval=timing.limb.seconds/timing.limb.count/FORESTRY.sortSeconds;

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
  const topStart=endOffset(tree)+5;
  const reach=(tree.woodland?campTreeDimensions(tree.woodland).height:6.5)*tree.scale;
  const topLength=Math.max(0,reach*.92-topStart);
  const pieces=Math.ceil(topLength/1.3);
  const stems=new THREE.InstancedMesh(assets.twig,assets.bark,count+pieces);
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
  // A long crown has a woody leader beyond the usable sections. Keep
  // its broken taper on the same line as the top that just came down.
  for(let i=0;i<pieces;i++){
    const segment=topLength/pieces;
    const point=(n:number)=>onStem(tree,dir,topStart+segment*n,.19*Math.sin(n*1.57));
    const a=point(i),b=point(i+1),radius=.095-.066*i/pieces;
    const ay=heightAt(a.x,a.z),by=heightAt(b.x,b.z);
    const axis=new THREE.Vector3(b.x-a.x,by-ay,b.z-a.z);
    dummy.position.set((a.x+b.x)*.5,(ay+by)*.5+radius*.72,(a.z+b.z)*.5);
    dummy.scale.set(radius,axis.length(),radius);
    dummy.quaternion.setFromUnitVectors(up,axis.normalize());
    dummy.updateMatrix();stems.setMatrixAt(count+i,dummy.matrix);
  }
  // Bounds must include later strikes even when the first frame draws a subset.
  stems.computeBoundingSphere();greens.computeBoundingSphere();
  return {
    group,
    pose(progress:number){
      const released=Math.ceil(axeProgress(at(progress),'limb',false).cuts*count);
      stems.count=released+(progress>=crownGone?pieces:0);
      greens.count=6*released;
    },
    dispose(){group.removeFromParent();stems.dispose();greens.dispose();},
  };
}

/** Two arcs grow down opposite sides of the log as the blade descends.
 * Only the active lot owns an instance buffer. Shared geometry never changes. */
function buckKerf(r:Resources,tree:Tree,life:TreeLife){
  const dir=life.fallDirection,cut=workTargets(tree,dir).buck;
  const centre=new THREE.Vector3(cut.x,cut.y-cut.radius,cut.z);
  const half=16,step=Math.PI/half;
  const mark=new THREE.InstancedMesh(r.geometry('buck-notch',()=>new THREE.BoxGeometry()),r.material('#513521',.9),2*half);
  mark.name='buck-kerf';mark.position.copy(centre);
  mark.rotation.y=Math.atan2(-dir.z,dir.x);
  const seat=new THREE.Object3D();
  for(let i=0;i<half;i++)for(const side of [1,-1]){
    const angle=side*(i+.5)*step;
    seat.position.set(0,cut.radius*Math.cos(angle),cut.radius*Math.sin(angle));
    seat.rotation.x=angle;
    seat.scale.set(.031,.039,step*cut.radius*1.16);
    seat.updateMatrix();mark.setMatrixAt(i*2+Number(side<0),seat.matrix);
  }
  mark.computeBoundingSphere();
  return {
    mark,centre,
    pose(progress:number){
      const depth=sawDepth((at(progress)-timing.buck.start)/timing.buck.seconds);
      mark.visible=depth>0&&progress<crosscutBeat;
      mark.count=Math.ceil(Math.acos(1-2*depth)/step)*2;
    },
  };
}

/** The same admitted pieces as the final ground piles. Work backwards from their
 * resting transforms to assemble a single length of wood along the fall axis. */
function loosePieces(r:Resources,tree:Tree,life:TreeLife,inventory:InventoryState){
  const group=new THREE.Group(),moves:((progress:number)=>void)[]=[];
  group.name='forestry-sorting';
  const dir=life.fallDirection;
  const stacks=inventory.stacks.filter(s=>harvestBatchId(s)===life.actionId);
  const single=stacks.find(s=>s.itemId==='wood')?.quantity===1;
  const kerf=buckKerf(r,tree,life);
  group.add(kerf.mark);
  for(const stack of stacks){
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
        moves.push(p=>{
          const tie=ramp(at(p),timing.gather.end-.35,timing.gather.end);
          mesh.visible=tie>0;mesh.scale.copy(scale);mesh.scale.x*=tie;
        });
        return;
      }
      // When there is only one sawlog, the distal end yields a small pole.
      // Keep it attached to the same cut plane until the saw breaks through.
      const tip=single&&!log&&!scrap&&i===stack.quantity-1;
      const stem=log||tip;
      const rest=mesh.position.clone(),rotation=mesh.quaternion.clone(),scale=mesh.scale.clone();
      const from=new THREE.Vector3(),initial=new THREE.Quaternion(),size=scale.clone();
      const axis=new THREE.Vector3(dir.x,0,dir.z);
      if(stem){
        const station=tip?1:i;
        const end=onStem(tree,dir,endOffset(tree)+(station===0?0:5));
        axis.y=(heightAt(end.x,end.z)+.19-kerf.centre.y)/(station===0?-2.5:2.5);
        axis.normalize();
        from.copy(kerf.centre).addScaledVector(axis,(station-.5)*2.5);
        if(tip)size.set(.18,2.5,.18);
        if(axis.dot(up.clone().applyQuaternion(rotation))<0)axis.negate();
        initial.setFromUnitVectors(up,axis);
      }else{
        const along=scrap?FORESTRY.pileOffsets.scraps-.6+i*.28:FORESTRY.pileOffsets.branches+i*.5;
        const offset=(i%2?-1:1)*(scrap?.32:.51);
        const start=onStem(tree,dir,along,offset);
        axis.applyAxisAngle(up,offset*.9);
        if(axis.dot(up.clone().applyQuaternion(rotation))<0)axis.negate();
        supportedWood(mesh.geometry,start,new THREE.Quaternion().setFromUnitVectors(up,axis),scale,heightAt)
          .decompose(from,initial,new THREE.Vector3());
      }
      from.sub(pile.position);
      const first=stem?crownGone:scrap?crosscutBeat:trimBeat+i*strikeInterval;
      const depart=crosscutBeat+((log?0:scrap?.28:.61)+i*.09)/FORESTRY.sortSeconds;
      moves.push(p=>{
        mesh.visible=p>=first;if(!mesh.visible)return;
        const slide=ramp(p,depart,gatherEnd);
        mesh.position.lerpVectors(from,rest,slide);
        mesh.quaternion.slerpQuaternions(initial,rotation,slide);
        mesh.scale.lerpVectors(size,scale,slide);
        if(!stem){
          const release=ramp((p-first)*FORESTRY.sortSeconds,0,.36);
          mesh.position.y+=(1-release)*(scrap?.07:.32);
          mesh.scale.multiplyScalar(.16+.84*release);
        }
        if(slide<=0||slide>=1)return;
        // Keep the roll close to the soil, including the two ends crossing a ridge.
        axis.copy(up).applyQuaternion(mesh.quaternion).multiplyScalar((tip?mesh.scale.y:length)*.5);
        const x=mesh.position.x+pile.position.x,z=mesh.position.z+pile.position.z;
        const floor=Math.max(heightAt(x,z),heightAt(x+axis.x,z+axis.z)-axis.y,heightAt(x-axis.x,z-axis.z)+axis.y);
        mesh.position.y=Math.max(mesh.position.y,floor+(tip?mesh.scale.x:radius)-pile.position.y)+Math.sin(slide*Math.PI)*(log?.045:.18);
      });
    });
  }
  return {
    group,
    pose(p:number){kerf.pose(p);for(const move of moves)move(p);},
    dispose(){group.removeFromParent();kerf.mark.dispose();},
  };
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
      item.pose(progress);
    },
    pieces(tree:Tree|undefined,life:TreeLife|undefined,progress:number,inventory:InventoryState){
      if(!tree||!life||progress<trimBeat||transient?.group.userData.lot!==life.actionId){
        transient?.dispose();transient=null;
      }
      if(!tree||!life||progress<trimBeat)return;
      if(!transient){
        transient=loosePieces(r,tree,life,inventory);parent.add(transient.group);
        transient.group.userData.lot=life.actionId;
      }
      transient.pose(progress);
      return transient.group;
    },
    prune(keep:(id:string)=>boolean){for(const id of litter.keys())if(!keep(id))forget(id);},
    dispose(){transient?.dispose();transient=null;for(const id of litter.keys())forget(id);},
  };
}
