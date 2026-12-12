import {setWoodInstanceTone} from './wood-tones.ts';
import {branchAttachment,harvestBranchGrip} from './branch-attachment.ts';
import {harvestBranchTemplate} from './harvest-branches.ts';
import {scrapGeometry,scrapMaterial} from './scrap-geometry.ts';
import {supportedScraps,supportedWood} from './camp-ground-wood.ts';
import {gatherWoodGrasp} from './camp-gather-work.ts';
import type {CampGatherWork} from './camp-gather-work.ts';
import {heightAt} from '../world/surface.ts';
import {chunkKey} from '../world/regions.ts';
import * as THREE from 'three';
import {makeTrees} from '../world/layout.ts';
import type { Resources } from './resources.ts';
import type { Models } from './models.ts';
import type { GatheringRegistry } from '../domain/gathering-registry.ts';
import type { GatheringState } from '../domain/gathering.ts';
import { RUNTIME_MODELS } from '../content/assets.ts';
import { InteractionRegistry } from './interaction-registry.ts';

export function createGatheringPresentation(r: Resources, models: Models, registry: GatheringRegistry) {
  const trees=new Map(makeTrees().map(t=>[t.id,t]));
  const group = new THREE.Group(), hits = new InteractionRegistry();
  group.name='camp-gathering';
  const proxyMaterial = r.own(new THREE.MeshBasicMaterial({ visible: false }));
  const batches: { mesh: THREE.InstancedMesh; records: { sourceId: string; matrix: THREE.Matrix4 }[]; local: THREE.Matrix4; woodTone: boolean }[] = [];
  const visibility = new Map<string, boolean>();
  const proxies=new Map<string,{root:THREE.Group;unregister:(()=>void)|null}>();
  const work=new Map<string,CampGatherWork>();
  let branchBatch=false;
  let patchCount = 0;
  for (const definition of registry.definitions.values()) {
    const spec = RUNTIME_MODELS.find(a => a.assetId === definition.assetId)!;
    let template = models.templates.get(spec.name)!;
    const branch=definition.itemId==='branch',scrap=definition.itemId==='scrap-fuel';
    if(branch){
      if(branchBatch)continue;
      branchBatch=true;
      template=harvestBranchTemplate(r,models);
    }else if(scrap){
      template=new THREE.Group();template.add(new THREE.Mesh(r.geometry('camp-split-scrap',scrapGeometry),scrapMaterial(r)));
    }
    template.updateMatrixWorld(true);
    const records: { sourceId: string; matrix: THREE.Matrix4 }[] = [];
    for (const source of registry.sources.values()) {
      const kind=registry.definitions.get(source.definitionId)!;
      if (source.definitionId !== definition.definitionId && !(branch&&kind.itemId==='branch')) continue;
      const root = new THREE.Group(); root.position.set(source.x,source.targetAnchor.y,source.z);
      const patches = source.patches ?? [{ ...source.targetAnchor, scale: 1, rotation: 0 }];
      for (const patch of patches) {
        if(branch||scrap){
          const host=source.hostRef&&trees.get(source.hostRef.slotId);
          const attachment=kind.motionTag==='gather.climb'&&host?branchAttachment(host,models):null;
          if(attachment){root.userData.branchRoot=attachment.root.toArray();root.userData.hostTree=host!.id;}
          root.position.set(0,0,0);
          const geometry=(template.children[0] as THREE.Mesh).geometry;
          const matrices=attachment?[attachment.matrix]:scrap?supportedScraps(geometry,patch,patch.rotation,heightAt,kind.yieldPerUnit):[
            supportedWood(geometry,patch,new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP,patch.rotation),
              new THREE.Vector3(1,1,1),heightAt),
          ];
          const grip=attachment?.grip??(branch?harvestBranchGrip():new THREE.Vector3(.085,0,0)).applyMatrix4(matrices[0]);
          work.set(source.sourceId,{itemId:branch?'branch':'scrap-fuel',matrices,grip,tree:attachment?host:undefined,stand:source.workStand});
          for(const matrix of matrices){
            const proxy=new THREE.Mesh(geometry,proxyMaterial);
            proxy.matrixAutoUpdate=false;proxy.matrix.copy(matrix);root.add(proxy);
            records.push({sourceId:source.sourceId,matrix});
          }
        }else{
          const dummy=new THREE.Object3D();
          dummy.position.set(patch.x,patch.y,patch.z);dummy.rotation.y=patch.rotation;dummy.scale.setScalar(patch.scale);dummy.updateMatrix();
          records.push({sourceId:source.sourceId,matrix:dummy.matrix.clone()});
          const proxy = new THREE.Mesh(r.geometry(`gather-hit-${definition.definitionId}`,()=>new THREE.SphereGeometry(definition.hitRadius,10,6)),proxyMaterial);
          proxy.position.set(patch.x-source.x,patch.y-source.targetAnchor.y+.4*patch.scale,patch.z-source.z);
          proxy.scale.set(patch.scale,.55*patch.scale,patch.scale); root.add(proxy);
        }
        patchCount++;
      }
      group.add(root);proxies.set(source.sourceId,{root,unregister:hits.register(root,source.sourceId)});
    }
    template.traverse(object=>{
      if(!(object instanceof THREE.Mesh))return;
      const mesh = r.own(new THREE.InstancedMesh(object.geometry,object.material,records.length));
      mesh.name=object.name||definition.itemId;
      const local=object.matrixWorld.clone();
      mesh.castShadow=true;mesh.receiveShadow=true;
      records.forEach((record,index)=>{mesh.setMatrixAt(index,record.matrix.clone().multiply(local));if(definition.itemId==='scrap-fuel')setWoodInstanceTone(mesh,index,record.sourceId);});
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.computeBoundingSphere();group.add(mesh);batches.push({mesh,records,local,woodTone:definition.itemId==='scrap-fuel'});
    });
  }
  let disposed = false;
  const matrix = new THREE.Matrix4();
  return {
    group, hits, work:(id:string)=>work.get(id),
    stats:()=>({ sources:registry.sources.size,patches:patchCount,batches:batches.length,hits:hits.size,drawnInstances:batches.reduce((sum,batch)=>sum+batch.mesh.count,0) }),
    update(state: GatheringState,activeChunks?:Set<string>) {
      if(disposed)return;
      const changed=new Set<string>();
      for(const source of registry.sources.values()){
        const life=state.sources[source.sourceId],a=state.action,site=work.get(source.sourceId);
        const held=site&&a?.sourceId===source.sourceId&&a.phase==='performing'&&a.progress*a.durationSeconds>=gatherWoodGrasp(site);
        const active=!activeChunks||activeChunks.has(chunkKey(source)),visible=active&&(life?.remaining??0)>0&&life.hostAvailable!==false&&!held;
        const proxy=proxies.get(source.sourceId)!;
        proxy.root.visible=!held;
        if(active&&!proxy.unregister){group.add(proxy.root);proxy.unregister=hits.register(proxy.root,source.sourceId);}
        else if(!active&&proxy.unregister){proxy.unregister();proxy.unregister=null;proxy.root.removeFromParent();}
        if(visibility.get(source.sourceId)!==visible){visibility.set(source.sourceId,visible);changed.add(source.sourceId);}
      }
      if(!changed.size)return;
      for(const batch of batches){
        if(!batch.records.some(record=>changed.has(record.sourceId)))continue;
        let count=0;
        for(const record of batch.records){
          if(!visibility.get(record.sourceId))continue;
          batch.mesh.setMatrixAt(count,matrix.copy(record.matrix).multiply(batch.local));
          // Compact transforms and their source-owned tint together; GPU slots are not identities.
          if(batch.woodTone)setWoodInstanceTone(batch.mesh,count,record.sourceId);
          count++;
        }
        batch.mesh.count=count;batch.mesh.visible=count>0;batch.mesh.instanceMatrix.needsUpdate=true;
      }
    },
    // Active chunks retain empty/host-disabled pools for inspection; unloading only removes their views.
    dispose(){if(disposed)return;disposed=true;hits.clear();group.clear();visibility.clear();proxies.clear();work.clear();},
  };
}
