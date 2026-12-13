import {CREEK_BRIDGE} from '../content/regions.ts';
import * as THREE from "three";
import {createTree} from "./actions/tree.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import {geometryContactTarget} from './axe-contact.ts';
import {heightAt} from '../world/surface.ts';
import { ENABLED_RUNTIME_MODELS } from '../content/assets.ts';
import { LOCAL_CHARACTER_MODELS, LOCAL_PLAYER } from '../content/characters.ts';
import { scheduledVillager } from '../domain/village-visit.ts';
import type { Tree } from "../world/layout.ts";
import type { Resources } from "./resources.ts";
import {makeTree} from './forest-shapes.js';
import {barkUV,createBarkSurface,configureForestBark} from './bark-surface.ts';
import {treeVisual} from '../world/tree-appearance.ts';
import {usesActionTree} from '../world/tree-dimensions.ts';
import {makeCampTreeShape} from './camp-tree-shape.ts';
import {dressCampCrowns} from './camp-crown-volume.ts';
import {boughClearance,trimRoadsideBoughs} from './roadside-boughs.ts';
import {raiseRetainedCrown,renderScenicTree, type ScenicCrown} from './scenic-tree-size.ts';
import {treeCrownBounds} from './lighting/camp-shadows.ts';
import type { EntryWarmup } from '../app/entry-warmup.ts';
import {loadLocalCharacter} from './local-character-model.ts';
import {applyCharacterSurfaces} from './character-surfaces.ts';
import {applyCampWoodAsset} from './camp-wood-assets.ts';
import {createDetailedCabin} from './cabin/exterior.ts';
import {mergeTreeGeometry} from './tree-shadow-range.ts';
import {createSceneryCrownLodGeometry} from './forest-crown-lod.ts';
import type {ForestCrownLodTemplates} from './forest-crown-lod.ts';

/** Current player and any already scheduled visitor must be complete at reveal. */
export function entryCharacterModels(time: number) {
  const visitor = scheduledVillager(time);
  return new Set<string>([LOCAL_PLAYER.model, ...(visitor ? [visitor.model] : [])]);
}

export class Models {
  barkSurface:ReturnType<typeof createBarkSurface>;
  shapeTemplates=new Map<string,THREE.Group>();
  private readonly shapes=new WeakMap<Tree,ReturnType<typeof treeVisual>&{clearance:ReturnType<typeof boughClearance>}>();
  private shapeFor(tree:Tree){
    let shape=this.shapes.get(tree);
    if(!shape){
      const v=treeVisual(tree),clearance=boughClearance(tree,v.species,!!v.tall);
      shape={...v,clearance,key:clearance ? v.key+'-verge-'+tree.id : v.key};
      this.shapes.set(tree,shape);
    }
    return shape;
  }
  sourceForTree(tree:Tree,distant=false){
    const visual=this.shapeFor(tree),key=`${visual.key}-${distant}`;let source=this.shapeTemplates.get(key);
    if (!source) {
      source = tree.woodland ? makeCampTreeShape(tree.woodland,visual.seed,distant) :
        dressCampCrowns(makeTree(visual.species,visual.seed,distant?1:2),visual.species,visual.seed);
      if(visual.tall)raiseRetainedCrown(source,visual.species,visual.variant);
      if(visual.clearance)trimRoadsideBoughs(source,visual.clearance);
      source.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        this.r.own(o.geometry);
        if (!distant && o.name === 'trunk') {
          const bark = o.material as THREE.MeshStandardMaterial;
          bark.map = this.barkSurface.map;
          bark.normalMap = this.barkSurface.normalMap;
        }
        const materials = Array.isArray(o.material) ? o.material : [o.material];
        materials.forEach(material => this.r.own(material));
      });
      this.shapeTemplates.set(key,source);
    }
    return source;
  }
  templates = new Map<string, THREE.Group>();
  animations = new Map<string, THREE.AnimationClip[]>();
  private r: Resources;
  private loadAbort = new AbortController();
  private deferredCharacters: Array<() => Promise<void>> = [];
  private deferredLoad: Promise<void> | null = null;
  private deferredPending = 0;
  private deferredTotal = 0;
  constructor(r: Resources) {
    this.r = r;
    this.barkSurface=createBarkSurface(r);
  }
  async load(entry?: EntryWarmup, initialTime = 0) {
    entry?.signal.throwIfAborted();
    this.loadAbort.signal.throwIfAborted();
    const loader = new GLTFLoader(new THREE.LoadingManager());
    const abortLoads = () => loader.manager.abort();
    const abortEntry = () => this.loadAbort.abort(entry?.signal.reason);
    entry?.signal.addEventListener('abort', abortEntry, { once: true });
    this.loadAbort.signal.addEventListener('abort', abortLoads, { once: true });
    let failed = false;
    const register=(name:string,gltf:GLTF)=>{
      gltf.scene.traverse((o) => {
        if (o instanceof THREE.SkinnedMesh) this.r.own(o.skeleton);
        if (o instanceof THREE.Mesh) {
          this.r.own(o.geometry);
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => {
            this.r.own(m);
            for(const value of Object.values(m))if(value instanceof THREE.Texture)this.r.own(value);
          });
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      if (!failed && !this.r.disposed && !this.loadAbort.signal.aborted){
        if(name==='ranger'||name==='visitor')applyCharacterSurfaces(this.r,gltf.scene,'kaykit');
        else if(name==='j01')applyCharacterSurfaces(this.r,gltf.scene,'j01');
        else if(name.startsWith('villager-'))applyCharacterSurfaces(this.r,gltf.scene,'np120');
        applyCampWoodAsset(this.r,name,gltf.scene);
        // The authored cabin still owns the envelope and repair anchors. Compile
        // close-view construction before cloning, batching and indoor casters.
        this.templates.set(name,name==='cabin'?createDetailedCabin(this.r,gltf.scene):gltf.scene);
        this.animations.set(name,gltf.animations);
      }
    };
    const runtime = ENABLED_RUNTIME_MODELS.map(spec => {
      const optional = 'optional' in spec && spec.optional;
      return {
        optional,
        async load() {
          try {
            register(spec.name, await loader.loadAsync(spec.url));
          } catch (error) {
            if (!optional) throw error;
            if (!entry?.signal.aborted) console.warn(`Optional wildlife unavailable: ${spec.name}`, error);
          }
        },
      };
    });
    const characterModels = import.meta.env?.DEV ? LOCAL_CHARACTER_MODELS : [LOCAL_PLAYER.model];
    const local = characterModels.map(name => ({name,load:async () => {
      try {
        const model=await loadLocalCharacter(loader,name,this.loadAbort.signal);
        if(model)register(name,model);
      } catch (error) {
        if(name===LOCAL_PLAYER.model)throw error;
        if (!this.loadAbort.signal.aborted) console.warn(`Local character unavailable: ${name}`, error);
      }
    }}));
    const firstCharacters = entryCharacterModels(initialTime);
    this.deferredCharacters = entry ? local.filter(job => !firstCharacters.has(job.name)).map(job => job.load) : [];
    this.deferredTotal = this.deferredPending = this.deferredCharacters.length;
    async function loadBatch(tasks: Array<() => Promise<void>>) {
      let loaded = 0;
      await Promise.all(tasks.map(async load => {
        await load();
        loaded++;
        if (!failed && !entry?.signal.aborted) entry?.progress(loaded / tasks.length);
      }));
    }
    try {
      if (entry) {
        await entry.stage('campModels');
        await loadBatch(runtime.filter(job => !job.optional).map(job => job.load));
        await entry.stage('wildlifeModels');
        await loadBatch([...runtime.filter(job => job.optional).map(job => job.load), ...local.filter(job => firstCharacters.has(job.name)).map(job => job.load)]);
        entry.signal.throwIfAborted();
      } else {
        await loadBatch([...runtime.map(job => job.load), ...local.map(job => job.load)]);
      }
    } catch (error) {
      failed = true;
      this.templates.clear();
      this.animations.clear();
      throw error;
    } finally {
      entry?.signal.removeEventListener('abort', abortEntry);
    }
  }
  loadDeferredCharacters(onLoaded: () => void = () => {}) {
    if (!this.deferredLoad) this.deferredLoad = (async () => {
      while (this.deferredCharacters.length && !this.r.disposed && !this.loadAbort.signal.aborted) {
        // One optional file at a time, yielding between parses. Do not launch
        // four unrelated skins against the first visible frame's GPU work.
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        if (this.r.disposed || this.loadAbort.signal.aborted) break;
        await this.deferredCharacters.shift()!();
        this.deferredPending = Math.max(0, this.deferredPending - 1);
        if (!this.r.disposed && !this.loadAbort.signal.aborted) onLoaded();
      }
    })();
    return this.deferredLoad;
  }
  loadStats() {
    return {loaded:[...this.templates.keys()],deferredCharacters:this.deferredTotal,pendingCharacters:this.deferredPending,aborted:this.loadAbort.signal.aborted};
  }
  clone(name: string) {
    const source=this.templates.get(name);
    if(!source)throw new Error(`Missing model ${name}`);
    const object=cloneSkeleton(source) as THREE.Group;
    object.traverse(o=>{if(o instanceof THREE.SkinnedMesh)this.r.own(o.skeleton);});
    return object;
  }
  trunkContact(tree:Tree,root:THREE.Object3D){
    const dynamic=root.userData.actionTree as ReturnType<typeof createTree>|undefined;
    const collar=dynamic?.root.getObjectByName('cut-collar') as THREE.Mesh|undefined;
    if(collar){collar.updateWorldMatrix(true,false);return geometryContactTarget(collar.geometry,collar.matrixWorld);}
    const geometry=this.r.geometry(`contact-${treeVisual(tree).key}`,()=>{
      const parts=createTree(this.sourceForTree(tree),tree.kind);parts.root.updateMatrixWorld(true);
      const collar=parts.root.getObjectByName('cut-collar') as THREE.Mesh;
      const g=collar.geometry.clone().applyMatrix4(collar.matrixWorld);parts.dispose();return g;
    });root.updateWorldMatrix(true,false);return geometryContactTarget(geometry,root.matrixWorld);
  }

  clear(){this.loadAbort.abort();this.deferredCharacters=[];this.deferredPending=0;this.shapeTemplates.clear();this.templates.clear();this.animations.clear();}
  staticClone(name: string) {
    const source = this.templates.get(name)!;
    source.updateMatrixWorld(true);
    const groups = new Map<
      THREE.Material,
      { material: THREE.Material; parts: THREE.BufferGeometry[]; sourceParts: string[] }
    >();
    source.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const material = o.material as THREE.Material;
        if (!groups.has(material))
          groups.set(material, { material, parts: [], sourceParts: [] });
        const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
        g.deleteAttribute("uv");
        groups.get(material)!.parts.push(g);
        if(import.meta.env?.DEV&&o.name)groups.get(material)!.sourceParts.push(o.name);
      }
    });
    const root = new THREE.Group();
    root.name = name;
    let index = 0;
    groups.forEach(({ material, parts, sourceParts }) => {
      const geometry = this.r.geometry(`static-${name}-${index++}`, () => {
        const merged = mergeGeometries(parts, false);
        if (!merged) throw new Error("Static model merge failed");
        return merged;
      });
      parts.forEach((p) => p.dispose());
      const mesh = new THREE.Mesh(geometry, material);
      if(import.meta.env?.DEV&&sourceParts.length){
        mesh.name=material.name||name;
        mesh.userData.campWoodSourceParts=sourceParts;
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
    });
    return root;
  }
  treeGeometry(kind: "pine" | "broadleaf", medium=true, tree?:Tree,distant=false) {
    return this.r.geometry(`merged-${kind}-${medium}-${tree?this.shapeFor(tree).key:"legacy"}-${distant}`, () =>
      this.packTreeGeometry(kind,medium,tree,distant,tree?this.sourceForTree(tree,distant):this.templates.get(kind)!));
  }
  private packTreeGeometry(kind:"pine"|"broadleaf",medium:boolean,tree:Tree|undefined,distant:boolean,source:THREE.Group){
      const composed=medium&&(!tree||usesActionTree(tree))?createTree(source,kind,{staticOnly:true}):null;composed?.update(0,'climb',true,false);
      const treeRoot=composed?.root??source;treeRoot.updateMatrixWorld(true);
      const parts: THREE.BufferGeometry[] = [];
      treeRoot.traverse((o) => {
        let shown=true;for(let parent:THREE.Object3D|null=o;parent;parent=parent.parent)shown=shown&&parent.visible;
        if (shown && o instanceof THREE.Mesh) {
          const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
          const material=o.material as THREE.MeshStandardMaterial;
          const isBark=!!material.map;
          // Wood cut faces need solid shadows even when they have no bark texture.
          const isCrown=/crown|tier|leaf/i.test(o.name);
          g.setAttribute('shadowSolidWeight',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(isCrown?0:1),1));
          if(distant){g.deleteAttribute("uv");g.deleteAttribute('barkWeight');}
          else {barkUV(g,isBark);
            g.setAttribute('barkWeight',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(isBark?1:0),1));
          }
          if (!material.vertexColors || !g.hasAttribute('color')) {
            const count = g.getAttribute('position').count, values = new Float32Array(count * 3);
            for (let i = 0; i < count; i++) material.color.toArray(values, i * 3);
            g.setAttribute('color',new THREE.BufferAttribute(values,3));
          }
          parts.push(g);
        }
      });
      try {
        return mergeTreeGeometry(parts);
      } finally {
        parts.forEach(g=>g.dispose());composed?.dispose();
      }
  }

  /** Local scenic coarse crowns consume a distant camp template only once.
   * Do not register a second persistent full tree (wood plus crown) merely
   * to copy its crown into the actual drawable geometry. Existing shared
   * templates, if any, are borrowed rather than released. */
  private sceneryCoarseCrown(near:THREE.BufferGeometry,tree:Tree){
    const visual=this.shapeFor(tree);
    const borrowed=this.shapeTemplates.get(`${visual.key}-true`);
    if(!tree.woodland)throw new Error('Local scenic crown requires a camp tree form');
    const source=borrowed??makeCampTreeShape(tree.woodland,visual.seed,true);
    if(!borrowed&&visual.clearance)trimRoadsideBoughs(source,visual.clearance);
    const owned=new Set<THREE.BufferGeometry|THREE.Material>();
    if(!borrowed)source.traverse(o=>{
      if(!(o instanceof THREE.Mesh))return;
      owned.add(o.geometry);
      for(const material of Array.isArray(o.material)?o.material:[o.material])owned.add(material);
    });
    let packed:THREE.BufferGeometry|undefined;
    try{
      packed=this.packTreeGeometry(tree.kind,true,tree,true,source);
      return createSceneryCrownLodGeometry(near,packed);
    }finally{
      packed?.dispose();
      for(const resource of owned)resource.dispose();
    }
  }
  createForest(trees: Tree[],streaming=false) {
    // The visible roster also feeds canopy occlusion; bridge-cleared scenery cannot leave a shadow.
    // Managed trees retain their gameplay identity and can switch between near and distant views.
    const scenicCrowns=new Map<string,ScenicCrown>(),byShape=new Map<THREE.BufferGeometry,ScenicCrown>();
    const canopyTrees=trees.filter(t=>t.role!=='scenery'||!(Math.abs(t.z-CREEK_BRIDGE.west.z)<CREEK_BRIDGE.width/2+2&&t.x>CREEK_BRIDGE.west.x&&t.x<CREEK_BRIDGE.east.x+6)).map(tree=>{
      if(tree.woodland||(tree.role!=='scenery'&&!treeVisual(tree).tall))return tree;
      const geometry=this.treeGeometry(tree.kind,true,tree,true);
      let crown=byShape.get(geometry);
      if(!crown){
        const {min,max}=treeCrownBounds(geometry);
        crown={radius:(max.x-min.x+max.z-min.z)/4,height:(max.y+min.y)/2};
        byShape.set(geometry,crown);
      }
      scenicCrowns.set(tree.id,crown);
      return renderScenicTree(tree,crown);
    });
    const group = new THREE.Group(),
      selections = new Map<string, THREE.Object3D>();
    const material = this.r.own(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.65,
        metalness: 0,
      }),
    );
    configureForestBark(material,this.barkSurface);
    const sceneryMaterial = this.r.own(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.82,
        metalness: 0,
      }),
    );
    const mappings = new Map<THREE.Object3D, string[]>();
    const sceneryBatches:{mesh:THREE.InstancedMesh;members:Tree[];crownLod?:ForestCrownLodTemplates}[]=[];
    for (const kind of ["pine", "broadleaf"] as const) {
      const far = canopyTrees.filter(t=>t.kind===kind&&(t.role==='scenery'||streaming&&t.role==='managed'));
      const byShape=new Map<string,Tree[]>();
      for(const tree of far){
        const key=this.shapeFor(tree).key;
        let members=byShape.get(key);
        if(!members)byShape.set(key,members=[]);
        members.push(tree);
      }
      for(const [key,members] of byShape){
        const localScenery=members[0].role==='scenery'&&!!members[0].woodland&&!members[0].regeneration;
        const geometry=this.treeGeometry(kind,true,members[0],!localScenery);
        let crownLod:ForestCrownLodTemplates|undefined;
        if(localScenery&&streaming){
          const coarse=this.r.geometry(`scenery-crown-lod-${key}`,()=>
            this.sceneryCoarseCrown(geometry,members[0]));
          geometry.computeBoundingSphere();
          crownLod={near:geometry,coarse,bounds:geometry.boundingSphere!.clone().union(coarse.boundingSphere!)};
        }
        const instances=this.r.own(new THREE.InstancedMesh(geometry,localScenery?material:sceneryMaterial,members.length));
        const dummy=new THREE.Object3D();members.forEach((t,i)=>{dummy.position.set(t.x,heightAt(t.x,t.z),t.z);dummy.rotation.y=t.variant*Math.PI*2;dummy.scale.setScalar(t.scale);dummy.updateMatrix();instances.setMatrixAt(i,dummy.matrix);});
        instances.name=`scenic-shape-${key}`;instances.castShadow=instances.receiveShadow=true;
        instances.computeBoundingSphere();
        if(crownLod){
          const sphere=new THREE.Sphere(),matrix=new THREE.Matrix4();instances.boundingSphere!.makeEmpty();
          members.forEach((_,i)=>{instances.getMatrixAt(i,matrix);instances.boundingSphere!.union(sphere.copy(crownLod.bounds).applyMatrix4(matrix));});
        }
        group.add(instances);sceneryBatches.push({mesh:instances,members,crownLod});
      }
      const near = trees.filter((t) => t.kind === kind && t.role !== "scenery");
      near.forEach((t) => {
        const mesh = new THREE.Mesh(this.treeGeometry(kind,true,t), material);
        mesh.name = t.id;
        mesh.position.set(t.x, heightAt(t.x,t.z), t.z);
        mesh.rotation.y = t.variant * Math.PI * 2;
        mesh.scale.setScalar(t.scale);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
        selections.set(t.id, mesh);
        mappings.set(mesh, [t.id]);
      });
    }
    return { group, selections, mappings, material,sceneryBatches,canopyTrees,scenicCrowns };
  }
}
