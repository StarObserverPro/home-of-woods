import {WOOD_TONES} from '../content/wood-tones.ts';
import {woodToneGeometry} from './wood-tones.ts';
import {woodMaterial} from './wood-grain.ts';
import {campRoundTimber} from './camp-timber.ts';
import * as THREE from 'three';
import {createTree} from './actions/tree.js';
import {CUT,ramp} from './actions/motion.js';
import {createSorting,crownGone} from './forestry-sort.ts';
import {crosscutBeat,endOffset,onStem,trimBeat,trimProgress} from './forestry-trim.ts';
import type {Models} from './models.ts';
import {FORESTRY} from '../content/forestry.ts';
import type {GameState} from '../domain/state.ts';
import {treeScaleFactor} from '../domain/forestry.ts';
import type {Tree} from '../world/layout.ts';
import {heightAt} from '../world/surface.ts';
import {campTreeDimensions,treeFootRadius,treeTrunkRadius,usesActionTree} from '../world/tree-dimensions.ts';
import type {Resources} from './resources.ts';

type ForestryPresentationOptions={
  models:Models; resources:Resources; forestGroup:THREE.Group; trees:Tree[];
  selections:Map<string,THREE.Object3D>;
  bindTreeSurface?:(root:THREE.Object3D)=>void;
};
const fallingLength = (tree:Tree) => (tree.woodland ? campTreeDimensions(tree.woodland).height : tree.kind==='pine'?6.6:6.4)*tree.scale;
/** Presentation only: consumes committed world state; no timers, rewards or gameplay writes. */
export function createForestryPresentation({models,resources:r,forestGroup,trees,selections,bindTreeSurface}:ForestryPresentationOptions){
  let disposed=false;
  const sortingGroup=new THREE.Group();sortingGroup.name='forestry-ground-work';forestGroup.add(sortingGroup);
  const sorting=createSorting(r,sortingGroup);
  const dynamic=new Map<string,ReturnType<typeof createTree>>();
  const treeById=new Map(trees.map(t=>[t.id,t])),stumps=new Map<string,THREE.Group>();
  const baseRotations=new Map<string,THREE.Quaternion>();
  selections.forEach((o,id)=>baseRotations.set(id,o.quaternion.clone()));
  const stumpGeometry=r.geometry('forestry-stump-r4',()=>campRoundTimber(1,.95,.5,'forestry-stump',{kind:'stump',sides:10}));
  const chips=new THREE.InstancedMesh(r.geometry('forestry-woodchip-r4',()=>new THREE.BoxGeometry(.13,.07,.1)),r.material('#d9b07a',.78),18);
  chips.name='forestry-hit-chips';chips.visible=false;chips.frustumCulled=false;forestGroup.add(chips);
  const dummy=new THREE.Object3D(),rotation=new THREE.Quaternion(),axis=new THREE.Vector3();
  const chipOrigin=new THREE.Vector3();let chipTree:string|null=null;
  const getStump=(tree:Tree)=>{
    let root=stumps.get(tree.id);if(root)return root;
    root=new THREE.Group();root.name=tree.id;root.userData.forestryRole='stump';
    const tone=WOOD_TONES.neutral,bark=woodMaterial(r,tone.bark,.72),cutWood=woodMaterial(r,tone.end,.78);
    const trunk=new THREE.Mesh(woodToneGeometry(r,stumpGeometry,tree.id),[bark,cutWood,cutWood]);trunk.name='harvest-stump';trunk.position.y=.25;trunk.castShadow=true;trunk.receiveShadow=true;root.add(trunk);
    root.position.set(tree.x,heightAt(tree.x,tree.z),tree.z);const radius=treeFootRadius(tree);root.scale.set(radius,tree.scale,radius);
    forestGroup.add(root);stumps.set(tree.id,root);bindTreeSurface?.(root);return root;
  };
  const pickTargets:THREE.Object3D[]=[];
  function update(state:GameState,reducedMotion=false){
    if(disposed)return;
    pickTargets.length=0;
    for(const [id,parts] of dynamic)if(!selections.has(id)){parts.dispose();dynamic.delete(id);}
    for(const [id,stump] of stumps)if(!selections.has(id)){stump.removeFromParent();stumps.delete(id);}

    const action=state.forestry.active,lot=action?.phase==='sorting'?action:null;
    const site=lot&&selections.has(lot.treeId)?treeById.get(lot.treeId):undefined;
    const lifeAtSite=site?state.forestry.slots[site.id]:undefined;
    const progress=lifeAtSite?trimProgress(state.time,lifeAtSite):0;
    const pose=reducedMotion?(progress<.5?0:1):progress;
    sorting.prune(id=>selections.has(id)&&state.forestry.slots[id]?.status==='stump');
    sorting.pieces(site,lifeAtSite,pose,state.inventory);
    let impactTree:Tree|undefined,impactAge=Infinity;
    for(const [id,object] of selections){
      const tree=treeById.get(id)!,life=state.forestry.slots[id];
      const status=life?.status??'standing',factor=treeScaleFactor(life,state.time);
      const ground=heightAt(tree.x,tree.z);
      const landingAge=life?.felledAt!=null?state.time-(life.felledAt+FORESTRY.impactSeconds):Infinity;
      const resting=status==='stump'&&tree===site&&pose<crownGone;
      if(status==='stump')sorting.ground(tree,life,tree===site?pose:1);
      if(resting&&landingAge<.58&&landingAge<impactAge){impactTree=tree;impactAge=landingAge;}
      object.visible=status!=='stump'||resting;object.userData.forestrySelectable=status!=='falling'&&status!=='stump';
      object.position.set(tree.x,ground,tree.z);object.quaternion.copy(baseRotations.get(id)!);object.scale.setScalar(tree.scale*factor);
      const gather=state.gathering.action,climbing=gather?.phase==='performing'&&gather.motionTag==='gather.climb'&&gather.sourceId===`gather.${id}.branches`;
      if(tree.role==='managed' && usesActionTree(tree) && (climbing||status==='chopping'||status==='falling'||status==='stump')){
        let parts=dynamic.get(id);
        if(!parts){const yaw=Math.atan2(-life.fallDirection.z,life.fallDirection.x);const source=models.sourceForTree(tree).clone(true);source.rotation.y=tree.variant*Math.PI*2-yaw;parts=createTree(source,tree.kind);dynamic.set(id,parts);forestGroup.add(parts.root);object.userData.actionTree=parts;
          parts.root.name=id;parts.root.position.set(tree.x,ground,tree.z);parts.root.scale.setScalar(tree.scale);
          parts.root.rotation.y=yaw;
          parts.setGround((x,z)=>{const wx=tree.x+tree.scale*(x*Math.cos(yaw)+z*Math.sin(yaw)),wz=tree.z+tree.scale*(-x*Math.sin(yaw)+z*Math.cos(yaw));return (heightAt(wx,wz)-ground)/tree.scale;});
          bindTreeSurface?.(parts.root);
        }
        const elapsed=climbing?state.time-gather!.startedAt!:status==='chopping'?Math.min(2.14,(state.time-state.forestry.active!.startedAt)/FORESTRY.chopSeconds*2.14):CUT.fallStart+(state.time-life.felledAt!)/FORESTRY.impactSeconds*(CUT.impact-CUT.fallStart);
        // Remove the canopy in place as the first cut releases the branches.
        const width=resting?1-.97*ramp(pose,trimBeat,crownGone):1;
        parts.crown.scale.set(width,1,width);
        if(status!=='stump'||resting||parts.upper.visible)parts.update(elapsed,climbing?'climb':'fell',reducedMotion,false);
        parts.upper.visible=status!=='stump'||resting;
        object.visible=false;object.userData.forestrySelectable=false;parts.root.userData.forestryRole=status==='stump'?'stump':'tree';if(status!=='falling')pickTargets.push(parts.root);
        continue;
      }else if(dynamic.has(id)){dynamic.get(id)!.dispose();dynamic.delete(id);delete object.userData.actionTree;}
      if((status==='falling'||resting)&&life?.felledAt!==null&&life?.felledAt!==undefined){
        const p=THREE.MathUtils.clamp((state.time-life.felledAt)/FORESTRY.impactSeconds,0,1),dir=life.fallDirection;
        const length=fallingLength(tree);
        const targetRise=heightAt(tree.x+dir.x*length,tree.z+dir.z*length)-ground+1.1*tree.scale;
        const finalAngle=THREE.MathUtils.clamp(Math.atan2(length,targetRise),1.05,Math.PI/2+.08);
        const angle=finalAngle*Math.pow(p,reducedMotion?1:1.6),pivot=.42*tree.scale;
        axis.set(dir.z,0,-dir.x).normalize();rotation.setFromAxisAngle(axis,angle);object.quaternion.premultiply(rotation);
        object.position.set(tree.x-dir.x*pivot*Math.sin(angle),ground+pivot*(1-Math.cos(angle)),tree.z-dir.z*pivot*Math.sin(angle));
      }else if(status==='chopping'&&!reducedMotion){
        const phase=((state.time-(state.forestry.active?.startedAt??state.time))/ (FORESTRY.chopSeconds/FORESTRY.hits))%1;
        const wobble=phase>.58?Math.sin((phase-.58)*26)*.022*Math.max(0,1-(phase-.58)/.42):0;
        axis.set(life?.fallDirection.z??1,0,-(life?.fallDirection.x??0)).normalize();rotation.setFromAxisAngle(axis,wobble);object.quaternion.premultiply(rotation);
      }
      object.updateWorldMatrix(true,false);
      if(object.userData.forestrySelectable&&object.visible)pickTargets.push(object);
      if(status==='falling'||status==='stump'){
        const stump=getStump(tree);stump.visible=true;stump.updateWorldMatrix(true,true);if(status==='stump')pickTargets.push(stump);
      }else if(stumps.has(id))stumps.get(id)!.visible=false;
    }
    chips.visible=false;chips.position.set(0,0,0);chipTree=null;
    if(action&&!reducedMotion){
      const tree=treeById.get(action.treeId)!,life=state.forestry.slots[action.treeId],cycle=FORESTRY.chopSeconds/FORESTRY.hits;
      const elapsed=state.time-action.startedAt,stroke=Math.min(FORESTRY.hits-1,Math.floor(elapsed/cycle-.58));
      const age=lot?(progress-(progress>=crosscutBeat?crosscutBeat:trimBeat))*FORESTRY.sortSeconds:elapsed-(stroke+.58)*cycle;
      if(stroke>=0&&age>=0&&age<.48){
        const dir=life.fallDirection,radius=tree.regeneration?treeTrunkRadius(tree):treeFootRadius(tree);
        const {x:bx,z:bz}=onStem(tree,dir,lot?endOffset(tree)+.28:-radius);
        const by=lot?heightAt(bx,bz)+2*radius:heightAt(tree.x,tree.z)+(tree.regeneration?CUT.height*tree.scale:1.2);
        chipOrigin.set(bx,by,bz);chipTree=tree.id;
        for(let i=0;i<18;i++){
          const vx=-dir.x*1.8+Math.sin(i*2.4)*2.1,vz=-dir.z*1.8+Math.cos(i*1.8)*2;
          dummy.position.set(bx+vx*age,by+(1.8+(i%5)*.25)*age-5.5*age*age,bz+vz*age);
          dummy.rotation.set(i+age*8,i*.3+age*5,age*9);dummy.scale.setScalar((.75+(i%3)*.25)*(1-age/.48));dummy.updateMatrix();chips.setMatrixAt(i,dummy.matrix);
        }
        chips.instanceMatrix.needsUpdate=true;chips.visible=true;
      }
    }
    if(!chips.visible&&impactTree&&!reducedMotion){
      // Reuse the hit pool for a low, short-lived landing scatter; no new particles or clock.
      const tree=impactTree,dir=state.forestry.slots[tree.id].fallDirection;
      const length=fallingLength(tree);
      const bx=tree.x+dir.x*length*.7,bz=tree.z+dir.z*length*.7;
      for(let i=0;i<18;i++){
        const angle=i*2.4,spread=.25+(i%5)*.16+impactAge*(1.8+(i%3)*.6);
        const x=bx+Math.sin(angle)*spread,z=bz+Math.cos(angle)*spread;
        dummy.position.set(x,heightAt(x,z)+.12+Math.max(0,(1.2+(i%3)*.18)*impactAge-3.4*impactAge*impactAge),z);
        dummy.rotation.set(i+impactAge*4,i*.3+impactAge*3,impactAge*5);
        const size=(.7+(i%4)*.15)*(1-impactAge/.58);dummy.scale.set(size,size*.45,size);dummy.updateMatrix();chips.setMatrixAt(i,dummy.matrix);
      }
      chips.instanceMatrix.needsUpdate=true;chips.visible=true;
    }
  }
  return{
    update,sortingGroup,
    alignContact(impact:{treeId:string;point:THREE.Vector3}|null){if(impact&&chips.visible&&chipTree===impact.treeId)chips.position.copy(impact.point).sub(chipOrigin);},
    getPickTargets:()=>pickTargets,
    dispose(){
      if(disposed)return;disposed=true;chips.removeFromParent();chips.dispose();
      sorting.dispose();sortingGroup.removeFromParent();
      dynamic.forEach(o=>o.dispose());dynamic.clear();
      stumps.forEach(o=>o.removeFromParent());stumps.clear();pickTargets.length=0;baseRotations.clear();treeById.clear();
      // Geometry and materials belong to the scene's Resources owner, not this adapter.
    },
  };
}
