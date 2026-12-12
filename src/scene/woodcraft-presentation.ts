import {WOOD_TONES} from '../content/wood-tones.ts';
import {woodToneGeometry} from './wood-tones.ts';
import {woodMaterial} from './wood-grain.ts';
import {campBoard,campRoundTimber} from './camp-timber.ts';
import {scrapGeometry,scrapMaterial} from './scrap-geometry.ts';
import * as THREE from 'three';
import { WOODCRAFT } from '../content/woodcraft.ts';
import { woodShape } from '../domain/woodcraft.ts';
import type { WoodcraftState } from '../domain/woodcraft.ts';
import type { Resources } from './resources.ts';
import { InteractionRegistry } from './interaction-registry.ts';
import { heightAt } from '../world/surface.ts';
import {createRailFireflies} from './rail-fireflies.ts';
/** Presentation only: all resting poses are physics results, never authored stack coordinates. */
export function createWoodcraftPresentation(r:Resources) {
  const group=new THREE.Group(), hits=new InteractionRegistry();group.name='camp-woodcraft';
  const floor=heightAt(WOODCRAFT.x,WOODCRAFT.z), wood=woodMaterial(r,WOOD_TONES.neutral.bark,.7);
  const {railWidth,railHeight,halfX,halfZ}=WOODCRAFT;
  const fireflies=createRailFireflies(r,floor);group.add(fireflies.mesh);
  const railGeo=r.geometry('woodcraft-rail-z',()=>campBoard([railWidth,railHeight,2*(halfZ+railWidth)],'woodcraft-rail-z'));
  const railX=r.geometry('woodcraft-rail-x',()=>campBoard([2*halfX,railHeight,railWidth],'woodcraft-rail-x'));
  const cylinder=r.geometry('woodcraft-cylinder',()=>campRoundTimber(1,1,1,'woodcraft-log'));
  const twig=r.geometry('woodcraft-twig',()=>campRoundTimber(.77,1,1,'woodcraft-twig',{kind:'branch'}));
  const frame=new THREE.Group();frame.name=WOODCRAFT.id;group.add(frame);hits.register(frame,WOODCRAFT.id);
  for(const side of [-1,1]) {
    const a=new THREE.Mesh(railGeo,wood),b=new THREE.Mesh(railX,wood);
    a.name='woodcraft-side-rail';b.name='woodcraft-end-rail';
    a.position.set(WOODCRAFT.x+side*(WOODCRAFT.halfX+WOODCRAFT.railWidth/2),floor+WOODCRAFT.railHeight/2,WOODCRAFT.z);
    b.position.set(WOODCRAFT.x,floor+WOODCRAFT.railHeight/2,WOODCRAFT.z+side*(WOODCRAFT.halfZ+WOODCRAFT.railWidth/2));
    a.castShadow=b.castShadow=a.receiveShadow=b.receiveShadow=true;frame.add(a,b);
  }
  const scrap=r.geometry('woodcraft-split-scrap',scrapGeometry),scrapSurface=scrapMaterial(r);
  const placed=new Map<string,{root:THREE.Group;unregister:()=>void}>();
  return {group,hits,setWhimsyMode:fireflies.setWhimsyMode,
    update(state:WoodcraftState,...lighting:Parameters<typeof fireflies.update>){
      fireflies.update(...lighting);
      const current=new Set(state.pieces.filter(p=>p.phase==='loose').map(p=>p.id));
      for(const p of state.pieces) {
        if(p.phase!=='loose')continue;
        let owned=placed.get(p.id);
        if(!owned) {
          const root=new THREE.Group();root.name=p.id;
          const {length,radius,fork}=woodShape(p.source),isScrap=p.source.itemId==='scrap-fuel';
          const tone=WOOD_TONES.neutral,toneSeed=p.id;
          const raw=woodMaterial(r,tone.bark,.7),cut=woodMaterial(r,tone.end,.72);
          const body=new THREE.Mesh(woodToneGeometry(r,isScrap?scrap:p.source.itemId==='branch'?twig:cylinder,toneSeed),isScrap?scrapSurface:[raw,cut,cut]);
          body.name=isScrap?'split-scrap':p.source.itemId==='branch'?'forked-branch':'log';
          if(!isScrap)body.scale.set(radius,length,radius);body.castShadow=body.receiveShadow=true;root.add(body);
          if(fork){const branch=new THREE.Mesh(woodToneGeometry(r,twig,toneSeed),[raw,cut,cut]);branch.name='woodcraft-branch-fork';branch.scale.set(radius*.7,length*.56,radius*.7);branch.position.set(length*.17,length*.19,0);branch.rotation.z=-.65;branch.castShadow=branch.receiveShadow=true;root.add(branch);}
          group.add(root);owned={root,unregister:hits.register(root,p.id)};placed.set(p.id,owned);
        }
        owned.root.position.copy(p.position);owned.root.quaternion.copy(p.rotation);
      }
      for(const [id,p] of placed)if(!current.has(id)){p.unregister();group.remove(p.root);placed.delete(id);}
    },
    point(id:string){if(id===WOODCRAFT.id)return WOODCRAFT;const root=placed.get(id)?.root;return root?{x:root.position.x,z:root.position.z}:null;},
    stats:()=>({visible:placed.size,hits:hits.size,fireflies:fireflies.stats()}),
    dispose(){placed.forEach(p=>p.unregister());placed.clear();hits.clear();group.removeFromParent();group.clear();},
  };
}
