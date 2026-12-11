import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import {CREEK_BRIDGE} from '../content/regions.ts';
import {bridgeHeightAt,onBridge} from '../world/traversal.ts';
import {heightAt} from '../world/surface.ts';
import {travelAccess,bridgeOpen} from '../world/regions.ts';
import type {GameState} from '../domain/state.ts';
import type {Resources} from './resources.ts';
import {InteractionRegistry} from './interaction-registry.ts';
import {createSign} from './wayfinding-sign.ts';
import {woodCoordinates,woodMaterial} from './wood-grain.ts';
import {beveledTimber} from './beveled-timber.ts';
import {campBoard} from './camp-timber.ts';

export function buildBridgeDeck(){
  const {west,east,width}=CREEK_BRIDGE,length=east.x-west.x;
  const count=48,parts:THREE.BufferGeometry[]=[],halfBoard=length/count*.48;
  for(let i=0;i<count;i++){
    const x=west.x+(i+.5)*length/count;
    // The bank can reach the deck near a railing before it reaches the middle.
    // Subdivide those boards so the geometry follows the changing grade.
    const overBank=[x-halfBoard,x,x+halfBoard].some(wx=>{
      const middle=bridgeHeightAt(wx,west.z);
      return Array.from({length:11},(_,j)=>west.z+width*(j/10-.5))
        .some(z=>Math.abs(middle-bridgeHeightAt(wx,z))>.002);
    });
    const timber=overBank?new THREE.BoxGeometry(1,1,1,6,1,36).toNonIndexed():beveledTimber(1,1,1,.024);
    const normal=timber.getAttribute('normal');
    const geometry=woodCoordinates(timber,'board','z',i,(j,cut)=>cut?'cut':normal.getY(j)>.8?'tread':'weathered');
    const position=geometry.getAttribute('position');
    for(let j=0;j<position.count;j++){
      const wx=x+position.getX(j)*length/count*.96,wz=west.z+position.getZ(j)*width;
      position.setXYZ(j,wx,bridgeHeightAt(wx,wz)+(position.getY(j)-.5)*.26,wz);
    }
    geometry.computeVertexNormals();parts.push(geometry);
  }
  const geometry=mergeGeometries(parts,false)!;
  parts.forEach(part=>part.dispose());
  return geometry;
}

/** Original modular timber bridge. Every plank and the walking surface share one profile. */
export function createCreekBridge(r:Resources){
  const group=new THREE.Group(),built=new THREE.Group(),hits=new InteractionRegistry();
  group.name=CREEK_BRIDGE.id;built.name='creek-bridge-deck';group.add(built);
  const {west,east,width}=CREEK_BRIDGE,length=east.x-west.x;
  const timber=woodMaterial(r,'#8c6442'),plank=woodMaterial(r,'#b28b61'),end=woodMaterial(r,'#bf9a69');
  function beam(parent:THREE.Group,a:THREE.Vector3,b:THREE.Vector3,thickness:number,material=timber){
    const delta=b.clone().sub(a),length=delta.length(),seed=`bridge:${a.toArray()}:${b.toArray()}`;
    if(length<1e-5)return;
    const make=()=>campBoard([thickness,length,thickness],seed,{axis:'y'});
    const mesh=new THREE.Mesh(parent===built?make():r.geometry(seed,make),material);
    mesh.position.copy(a).add(b).multiplyScalar(.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());
    mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);
  }
  const deck=r.geometry('creek-bridge-planks',buildBridgeDeck);
  const boards=new THREE.Mesh(deck,plank);boards.name='bridge-deck-planks';boards.castShadow=boards.receiveShadow=true;built.add(boards);
  for(const side of [-1,1]){
    const z=west.z+side*(width/2-.1);
    for(let i=0;i<9;i++){
      const x=west.x+i*length/8,y=bridgeHeightAt(x,z);
      beam(built,new THREE.Vector3(x,y-.4,z),new THREE.Vector3(x,y+1.27,z),i===0||i===8?.29:.21,end);
      if(i){const px=west.x+(i-1)*length/8,py=bridgeHeightAt(px,z);
        beam(built,new THREE.Vector3(px,py+1.08,z),new THREE.Vector3(x,y+1.08,z),.19);
        beam(built,new THREE.Vector3(px,py+.51,z),new THREE.Vector3(x,y+.51,z),.11);
        beam(built,new THREE.Vector3(px,py-.4,z),new THREE.Vector3(x,y-.4,z),.32);
        if(i%2)beam(built,new THREE.Vector3(px,py+.51,z),new THREE.Vector3(x,y+1.08,z),.10);
      }
      if(i%2===0)beam(built,new THREE.Vector3(x,heightAt(x,z)-.4,z),new THREE.Vector3(x,y-.25,z),.34);
    }
  }
  // Merge static beams by material rather than adding one draw call per railing/post.
  for(const material of [timber,end]){
    const pieces=built.children.filter((o):o is THREE.Mesh=>o instanceof THREE.Mesh&&o.material===material),parts=pieces.map(mesh=>{mesh.updateMatrix();return mesh.geometry.clone().applyMatrix4(mesh.matrix);});
    const geometry=r.geometry(`bridge-beams-${material.uuid}`,()=>mergeGeometries(parts,false)!);
    parts.forEach(g=>g.dispose());pieces.forEach(mesh=>{mesh.geometry.dispose();mesh.removeFromParent();});
    const mesh=new THREE.Mesh(geometry,material);mesh.name=material===end?'bridge-posts':'bridge-rails-and-beams';mesh.castShadow=mesh.receiveShadow=true;built.add(mesh);
  }
  const site=createSign(r,'跨溪木桥');site.position.set(west.x-1,heightAt(west.x-1,west.z-3),west.z-3);group.add(site);
  const unregister=hits.register(site,CREEK_BRIDGE.id);
  const stakes=new THREE.Group();stakes.name='bridge-construction-stakes';group.add(stakes);
  for(const z of [west.z-width/2,west.z+width/2])beam(stakes,new THREE.Vector3(west.x-.7,heightAt(west.x-.7,z),z),new THREE.Vector3(west.x-.7,heightAt(west.x-.7,z)+.8,z),.15);
  const point=(x:number,z:number)=>onBridge(x,z)?{x,y:bridgeHeightAt(x,z),z}:null;
  return {group,built,hits,point,
    update(state:GameState){built.visible=bridgeOpen(travelAccess(state));stakes.visible=!built.visible;},
    dispose(){unregister();hits.clear();group.clear();group.removeFromParent();},
  };
}
