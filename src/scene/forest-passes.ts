import * as THREE from 'three';
import {boughAnchors,type BoughSource} from './bough-projection.ts';
import {FOREST_VIEW as V} from '../content/forest-detail.ts';
import type {GameState} from '../domain/state.ts';
import type {Tree} from '../world/layout.ts';
import {createTreeProfile} from './forest-profile.ts';
import {createForestMatrixCache} from './forest-matrix-cache.ts';
import type {Models} from './models.ts';
import type {Resources} from './resources.ts';
import type {ForestViewPlan} from './forest-view-plan.ts';
import type {FrameWorkQueue} from './frame-work-queue.ts';

type Forest=ReturnType<Models['createForest']>;
type Lane={mesh:THREE.InstancedMesh;rows:(THREE.Matrix4|undefined)[];next:number;shadow:boolean};

/** Each pass owns a compact matrix prefix. Mesh templates, lighting and the
 * gameplay selection objects are borrowed; no pass owns tree lifetimes. */
export function createForestPasses(forest:Forest,models:Models,r:Resources,queue:FrameWorkQueue,profiles=true){
  const matrices=createForestMatrixCache(forest.canopyTrees,queue);
  const main=new THREE.Group(),mirror=new THREE.Group(),wood=new THREE.Group();
  main.name='camp-crown-profiles';mirror.name='camp-water-profiles';wood.name='camp-wood-casters';
  mirror.visible=false;forest.group.add(main,mirror,wood);
  const material=r.own(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.82}));
  let totalWrites=0,writes=0,changes=0,profileBytes=0,matrixBytes=0,disposed=false;
  const lanes:Lane[]=[];
  function lane(parent:THREE.Group,g:THREE.BufferGeometry,mat:THREE.Material,n:number,name:string):Lane{
    const mesh=r.own(new THREE.InstancedMesh(g,mat,n));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.name=name;
    mesh.count=0;mesh.visible=false;mesh.frustumCulled=false;
    mesh.userData.forestChannel='camp';mesh.receiveShadow=parent===main;
    const result:Lane={mesh,rows:[],next:0,shadow:parent===wood};
    if(result.shadow){
      // ShadowMap reads the instance count between these hooks. The ordinary
      // draw always has zero instances, even for casters behind the player.
      mesh.castShadow=true;
      mesh.onBeforeShadow=()=>{mesh.count=result.next;};
      mesh.onAfterShadow=()=>{mesh.count=0;};
    }else mesh.userData.forestColorOnly=true;
    parent.add(mesh);lanes.push(result);matrixBytes+=mesh.instanceMatrix.array.byteLength;
    return result;
  }
  function append(l:Lane,m:THREE.Matrix4){
    const i=l.next++;
    if(l.rows[i]===m)return;
    l.rows[i]=m;l.mesh.setMatrixAt(i,m);
    // A reflection target can be held for several frames. Merge even the
    // not-yet-uploaded rows instead of accumulating an unbounded range list.
    const attr=l.mesh.instanceMatrix;
    if(attr.updateRanges.length>=attr.count){
      attr.clearUpdateRanges();attr.addUpdateRange(0,attr.count*16);
    }else attr.addUpdateRange(16*i,16);
    l.mesh.instanceMatrix.needsUpdate=true;writes++;totalWrites++;
  }
  const batches=forest.sceneryBatches.map((source,index)=>{
    const tree=source.members[0],size=source.members.length;
    const fullGeometry=models.treeGeometry(tree.kind,true,tree);
    const g=source.crownLod?.coarse??source.mesh.geometry;
    const profile=r.geometry('camp-tree-profile-'+index,()=>createTreeProfile(g,tree));
    for(const a of Object.values(profile.attributes))profileBytes+=a.array.byteLength;
    const exact=source.crownLod?.near??source.mesh.geometry;
    // Warm unique templates once. Approaching a new tree at walking speed
    // must not trigger a scan of its triangles.
    boughAnchors(fullGeometry);boughAnchors(exact);boughAnchors(g);
    return {...source,fullGeometry,
      near:fullGeometry===exact?null:lane(main,fullGeometry,forest.material,size,'near-'+source.mesh.name),
      distant:lane(main,profile,material,size,'profile-'+source.mesh.name),
      reflected:lane(mirror,profile,material,size,'reflected-'+source.mesh.name),
      // A resident tree that leaves the color frustum still casts the exact
      // same branches as its detailed selection mesh.
      residentCaster:tree.role==='managed'&&fullGeometry!==exact
        ?lane(wood,fullGeometry,material,size,'resident-wood-'+source.mesh.name):null,
      caster:lane(wood,exact,material,size,'wood-'+source.mesh.name)};
  });
  const boughSources:BoughSource[]=[];
  const reduced=new Set<string>(),hidden:THREE.Object3D[]=[],saved:THREE.Object3D[]=[],reflectionSaved:THREE.Object3D[]=[];
  const direct=new Set<string>(),delegated:THREE.InstancedMesh[]=[];
  let counts={near:0,profile:0,full:0,shadow:0,mirror:0};
  const suppress=(obj:THREE.Object3D,list:THREE.Object3D[])=>{if(obj.visible){list.push(obj);obj.visible=false;}};
  const restore=(list:THREE.Object3D[])=>{for(const obj of list)obj.visible=true;list.length=0;};
  const reflectionHooks={
    before(){
      suppress(main,reflectionSaved);suppress(wood,reflectionSaved);
      for(const b of batches){
        suppress(b.mesh,reflectionSaved);
        for(const tree of b.members){
          const obj=forest.selections.get(tree.id);if(obj&&!obj.userData.actionTree)suppress(obj,reflectionSaved);
        }
      }
      mirror.visible=true;
    },
    after(){mirror.visible=false;restore(reflectionSaved);},
  };
  function beginDraw(){
    // Shadow ownership is temporarily delegated to the dedicated wood groups.
    for(const b of batches)if(b.mesh.castShadow){delegated.push(b.mesh);b.mesh.castShadow=false;}
    for(const obj of hidden)suppress(obj,saved);
  }
  function endDraw(){
    reflectionHooks.after();
    for(const mesh of delegated)mesh.castShadow=true;
    delegated.length=0;
    // Restore both caster types even if a shadow render exited before its
    // onAfterShadow hook. Neither may draw in a later colour pass.
    for(const l of lanes)if(l.shadow)l.mesh.count=0;
    restore(saved);
  }
  function classify(tree:Tree,plan:ForestViewPlan){
    const id=tree.id,was=reduced.has(id),px=plan.pixels.get(id)??Infinity;
    const use=profiles&&!plan.fullIDs.has(id)&&px<(was?V.restoreAbove:V.profileBelow)*(.9+.2*tree.variant);
    if(use!==was){if(use)reduced.add(id);else reduced.delete(id);changes++;}
    return use;
  }
  return {
    batches,boughSources,beginDraw,endDraw,reflectionHooks,afterFrame:matrices.afterFrame,matrixFor:matrices.get,
    update(plan:ForestViewPlan,state:GameState,dt:number,compact:boolean){
      matrices.update(plan,state,dt,compact);
      writes=0;hidden.length=0;direct.clear();boughSources.length=0;
      counts={near:0,profile:0,full:0,shadow:0,mirror:0};
      for(const l of lanes)l.next=0;
      for(const b of batches)for(const tree of b.members){
        const id=tree.id,object=forest.selections.get(id),life=state.forestry.slots[id];
        if(object?.userData.actionTree||life?.status==='falling'||life?.status==='stump'||life?.status==='chopping'){
          reduced.delete(id);continue;
        }
        const visible=plan.directIDs.has(id),profile=visible&&classify(tree,plan);
        if(object&&(!visible||profile))hidden.push(object);
        if(!plan.currentIDs.has(id))continue;
        const matrix=matrices.get(id)!;
        if(visible){
          if(!profile&&plan.boughIDs?.has(id)){
            const geometry=object||plan.fullIDs.has(id)&&b.near?b.fullGeometry:b.mesh.geometry;
            boughSources.push({tree,matrix,geometry});
          }
          if(profile){append(b.distant,matrix);counts.profile++;}
          else if(object){counts.near++;}
          else if(plan.fullIDs.has(id)&&b.near){append(b.near,matrix);counts.full++;}
          else direct.add(id);
        }
        if(plan.shadowIDs.has(id)&&(!object||profile||!visible)){
          append(object&&b.residentCaster?b.residentCaster:b.caster,matrix);counts.shadow++;
        }
        if(plan.reflectionIDs.has(id)){append(b.reflected,matrix);counts.mirror++;}
      }
      for(const l of lanes){
        l.rows.length=l.next;l.mesh.visible=l.next>0;l.mesh.count=l.shadow?0:l.next;
      }
      return direct;
    },
    stats:()=>({...counts,directInstances:direct.size,profileChanges:changes,profileBytes,matrixBytes,
      matrixWrites:writes,totalMatrixWrites:totalWrites,requestedUploadBytes:writes*64,residency:matrices.stats()}),
    reset(){matrices.reset();reduced.clear();boughSources.length=0;},
    dispose(){
      if(disposed)return;disposed=true;endDraw();matrices.dispose();reduced.clear();
      for(const l of lanes){l.rows.length=0;l.mesh.removeFromParent();r.releaseOwned(l.mesh);}
      lanes.length=0;hidden.length=0;direct.clear();forest.group.remove(main,wood,mirror);
      profileBytes=matrixBytes=0;
    },
  };
}
