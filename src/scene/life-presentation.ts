import * as THREE from 'three';
import type {GameState} from '../domain/state.ts';
import type {Resources} from './resources.ts';
import {poseHandAt} from './seated-pose.ts';
import type {MealCommitted} from '../domain/food.ts';
import type {WhimsyMode} from '../content/whimsy-display.ts';
import type {RarityVfxMode} from '../content/item-vfx.ts';
import {createItemSurface} from './item-surface.ts';
import {itemProperties} from '../domain/item-properties.ts';
import {createOatFlatbread} from './oat-flatbread.ts';
import {createMealWhimsy} from './meal-whimsy.ts';
import {createGrilledMushrooms} from './grilled-mushrooms.ts';
import {campWoodBowl} from './camp-timber.ts';
import {woodMaterial} from './wood-grain.ts';

export type MealPresentationKind=MealCommitted['kind'];
export const MEAL_PRESENTATION_SECONDS=3.6;

/** Local animation progress only. The domain has already consumed one real portion. */
export function mealPresentationAt(elapsed:number,reducedMotion=false){
  const progress=THREE.MathUtils.clamp(elapsed/MEAL_PRESENTATION_SECONDS,0,1);
  const lift=reducedMotion?.6:Math.sin(Math.PI*THREE.MathUtils.smoothstep(progress,.12,.88));
  return {progress,lift,done:progress>=1};
}

/**
 * One render adapter for everyday meals and the storybook. No item state,
 * gameplay clock, DOM listener or frame scheduler is owned here. Call
 * restorePose before characters.update, then update after it. Restoring the
 * previous overlay matters when the mixer skips identical paused samples.
 */
export function createLifePresentation(r:Resources,player:THREE.Group,options:{curtainTargets?:(event:MealCommitted,state:GameState)=>{pot:THREE.Object3D|null;spoon:THREE.Object3D|null}}={}){
  const surfaces=createItemSurface(r);
  const group=new THREE.Group();group.name='camp-life-held-props';player.add(group);
  const mesh=(key:string,make:()=>THREE.BufferGeometry,color:string)=>
    new THREE.Mesh(r.geometry('camp-life:'+key,make),r.material(color,.86));
  const bowl=new THREE.Group();bowl.name='meal-wooden-bowl';
  const bowlBody=new THREE.Mesh(r.geometry('camp-life:bowl',()=>campWoodBowl(.258,.174,'meal-bowl').translate(0,-.076,0)),
    woodMaterial(r,'#bc925e',.80));
  bowlBody.name='meal-turned-wood';
  const soup=mesh('soup',()=>new THREE.CircleGeometry(.214,10),'#cd9e59');
  soup.rotation.x=-Math.PI/2;soup.position.y=.082;
  bowl.add(bowlBody,soup);group.add(bowl);
  bowl.scale.setScalar(.76);
  const bread=new THREE.Group();bread.name='meal-black-bread';
  const loaf=mesh('bread',()=>new THREE.SphereGeometry(.22,8,5),'#75523a');
  loaf.scale.set(1.25,.65,.76);
  const crumb=mesh('bread-cut',()=>new THREE.CircleGeometry(.13,7),'#d7ba80');
  crumb.position.set(0,.01,.165);bread.add(loaf,crumb);group.add(bread);
  bread.scale.setScalar(.70);
  const flatbread=createOatFlatbread(r);flatbread.name='meal-oat-flatbread';group.add(flatbread);
  const mushrooms=createGrilledMushrooms(r);mushrooms.name='meal-grilled-mushrooms';group.add(mushrooms);
  const mealProps={soup:bowl,bread,flatbread,'grilled-mushrooms':mushrooms};
  const flourishes=createMealWhimsy(r,group,bowl,flatbread);
  const book=new THREE.Group();book.name='forest-storybook';
  const cover=mesh('book-cover',()=>new THREE.BoxGeometry(.48,.038,.27),'#5c7753');
  const pages=mesh('book-pages',()=>new THREE.BoxGeometry(.44,.025,.24),'#f0dfb8');
  pages.position.y=.028;
  const spine=mesh('book-spine',()=>new THREE.BoxGeometry(.026,.038,.25),'#b29762');
  spine.position.y=.04;book.add(cover,pages,spine);group.add(book);
  const turningPage=mesh('book-page-turn',()=>new THREE.BoxGeometry(.21,.008,.23),'#fcf0d1');
  const leaf=new THREE.Group();leaf.position.y=.05;turningPage.position.x=.105;leaf.add(turningPage);book.add(leaf);
  let propMeshCount=0;
  group.traverse(node=>{if(node instanceof THREE.Mesh)propMeshCount++;});
  // Find the standard animation body, before the hidden procedural-action body.
  const body=player.children.find(child=>child!==group&&!!child.getObjectByName('hips'));
  const fittedJ01=!!player.getObjectByName('J01 林工')?.children[0]?.userData.j01Gait;
  const bones=new Map<string,THREE.Bone>();
  body?.traverse(node=>{if(node instanceof THREE.Bone)bones.set(node.name.replaceAll('.',''),node);});
  const overlay=new Map<THREE.Bone,THREE.Quaternion>();
  const objectOverlay=new Map<THREE.Object3D,{position:THREE.Vector3;quaternion:THREE.Quaternion}>(),seenMeals=new Set<string>();
  let reading=false,meal:MealPresentationKind|null=null,elapsed=0,readingTime=0,disposed=false,mealEvent:MealCommitted|null=null,whimsy:WhimsyMode='full',curtainPlaying=false;
  const turn=(id:string,axis:'x'|'y'|'z',angle:number)=>{
    const b=bones.get(id);if(!b)return;
    if(!overlay.has(b))overlay.set(b,b.quaternion.clone());
    b.rotation[axis]+=angle;
  };
  function reachHand(side:'l'|'r',wrist:THREE.Vector3,grip:THREE.Vector3,weight:number){
    for(const name of ['upperarm','lowerarm','hand']){
      const bone=bones.get(name+side);if(bone&&!overlay.has(bone))overlay.set(bone,bone.quaternion.clone());
    }
    poseHandAt(player,bones,side,wrist,grip);
    if(weight<1)for(const name of ['upperarm','lowerarm','hand']){
      const bone=bones.get(name+side);if(bone)bone.quaternion.slerp(overlay.get(bone)!,1-weight);
    }
  }
  function handsTo(halfWidth:number,y:number,z:number,gripX:number,gripY:number,gripZ:number,weight:number){
    for(const side of ['l','r'] as const){
      const sign=side==='l'?1:-1;
      reachHand(side,new THREE.Vector3(sign*halfWidth,y,z),new THREE.Vector3(sign*gripX,gripY,gripZ),weight);
    }
  }
  // The fallback rig uses its own grip sockets. Both rigs share the same
  // reach and release timing. J01 fits the visible fingers after retargeting.
  function poseTrailCup(pose:import('./trail-rest-presentation.ts').TrailCupPose,seatAmount:number){
    const {x,y,z,centered,sip,reach,support}=pose;
    const amount=THREE.MathUtils.smoothstep(seatAmount,.28,.89),mix=THREE.MathUtils.lerp;
    reachHand('r',new THREE.Vector3(-.158,.211,.178).lerp(new THREE.Vector3(
      x-mix(.025,.152,centered)-.038*Math.sin(Math.PI*centered),y+mix(.126,-.012,centered),z-.059),reach),
      new THREE.Vector3(-.113,.175,.233).lerp(new THREE.Vector3(x-.125,y+.023*(1-centered),z),reach),amount);
    reachHand('l',new THREE.Vector3(mix(.158,.139,support),mix(.201,y-.02,support),mix(.178,z-.064,support)),
      new THREE.Vector3(mix(.113,.094,support),mix(.15,y-.01,support),mix(.233,z,support)),amount);
    turn('head','x',.11*sip);
  }
  function restorePose(){
    for(const [bone,quaternion] of overlay)bone.quaternion.copy(quaternion);overlay.clear();
    for(const [object,pose] of objectOverlay){object.position.copy(pose.position);object.quaternion.copy(pose.quaternion);}objectOverlay.clear();
  }
  function cancelMeal(){
    // Releasing the camera after a *completed* meal also calls cancelMeal.
    // Only a mid-bite interruption should discard the pending afterglow.
    if(meal)flourishes.clear();
    restorePose();meal=null;mealEvent=null;curtainPlaying=false;surfaces.release(bowl);bowl.visible=bread.visible=flatbread.visible=mushrooms.visible=false;
  }
  function remember(object:THREE.Object3D){if(!objectOverlay.has(object))objectOverlay.set(object,{position:object.position.clone(),quaternion:object.quaternion.clone()});}
  const left=new THREE.Vector3(),right=new THREE.Vector3(),handCenter=new THREE.Vector3();
  function hands(){
    const a=bones.get('handl'),b=bones.get('handr');
    if(a&&b){a.getWorldPosition(left);b.getWorldPosition(right);handCenter.copy(left).add(right).multiplyScalar(.5);player.worldToLocal(handCenter);}
    else handCenter.set(0,.55,.29);
    return handCenter;
  }
  function update(state:GameState,dt:number,reducedMotion:boolean,paused=false,seatAmount=1){
    if(disposed)return;
    restorePose();
    const step=paused?0:Math.max(0,Math.min(.1,dt));
    if(meal!==null)elapsed+=step;
    if(reading)readingTime+=step;
    surfaces.update(step,reducedMotion);
    const owner=mealEvent?.bowlId?state.inventory.instances?.find(item=>item.instanceId===mealEvent!.bowlId&&item.definitionId==='vessel.wooden-bowl'&&item.location.kind==='inventory'):null;
    if(mealEvent?.bowlId&&!owner)cancelMeal();
    const canCurtain=!!mealEvent?.curtain&&!!owner&&mealEvent.curtain.ownerId===owner.instanceId&&itemProperties(owner).traits.some(trait=>trait.id==='food.curtain-call'&&trait.value>0)&&whimsy!=='off'&&!reducedMotion;
    const curtainSeconds=Math.min(1.4,mealEvent?.curtain?.durationSeconds??0);
    curtainPlaying=!!meal&&elapsed>=MEAL_PRESENTATION_SECONDS&&canCurtain&&elapsed<MEAL_PRESENTATION_SECONDS+curtainSeconds;
    const pose=mealPresentationAt(elapsed,reducedMotion);if(curtainPlaying)pose.lift=0;
    const finished=meal!==null&&pose.done&&!curtainPlaying;
    const serving=mealEvent;
    if(finished){meal=null;mealEvent=null;surfaces.release(bowl);}
    const reach=THREE.MathUtils.smoothstep(seatAmount,.12,.65);
    const inHand=reach>.98&&(!fittedJ01||seatAmount>=.84);
    const held=meal?mealProps[meal]:null;
    bowl.visible=held===bowl&&inHand;bread.visible=held===bread&&inHand;flatbread.visible=held===flatbread&&inHand;
    mushrooms.visible=held===mushrooms&&inHand;
    book.visible=reading&&held===null&&inHand;
    if(bowl.visible){bowl.userData.instanceId=owner?.instanceId??null;if(owner)surfaces.apply(bowl,owner);else surfaces.release(bowl);}
    // The pre-existing reading bowl is replaced by the book; food is only held
    // while the explicit, successful meal command is being presented.
    const oldBowl=player.getObjectByName('reading-bowl');if(oldBowl)oldBowl.visible=false;
    if(held){
      const soup=held===bowl;
      if(fittedJ01){
        const sip=THREE.MathUtils.smoothstep(pose.lift,.07,.90);
        // The published head and each actual prop keep a separate contour at
        // the mouth; the broad oat cake needs more front clearance than a loaf.
        const mouthZ=held===flatbread?.34:soup?.35:.28;
        const y=THREE.MathUtils.lerp(.41,soup?.722:.707,sip),z=THREE.MathUtils.lerp(.37,mouthZ,sip);
        const gripX=soup?.166:.156;
        held.position.set(0,y,z);held.rotation.set(soup?-.36*sip:-.13*sip,0,soup?0:.10);
        handsTo(gripX+.055,y-.022,z-.07,gripX,y-.006,z-.015,reach);
        turn('head','x',.10*sip);
      }else{
        handsTo(.28,.49+.08*pose.lift,.395+.02*pose.lift,.20,.47+.08*pose.lift,.50+.02*pose.lift,reach);
        turn('head','x',-.04*pose.lift);
        held.position.copy(hands());held.position.y-=.025;held.position.z=Math.max(.55,held.position.z+(soup?.155:.12));
        held.rotation.set(-.10*pose.lift,0,soup?0:.12);
      }
      if(curtainPlaying&&mealEvent){
        const progress=(elapsed-MEAL_PRESENTATION_SECONDS)/curtainSeconds,wave=Math.sin(Math.PI*progress),strength=whimsy==='simple'?.45:1;
        bowl.rotation.x+=wave*.10*strength;
        const targets=options.curtainTargets?.(mealEvent,state);
        if(targets?.pot){remember(targets.pot);targets.pot.rotation.x+=wave*.035*strength;}
        if(targets?.spoon){remember(targets.spoon);targets.spoon.position.y+=wave*.06*strength;}
      }
    }
    if(reading&&meal===null){
      if(fittedJ01){
        handsTo(.27,.39,.23,.209,.382,.305,reach);
        book.position.set(0,.38,.32);book.rotation.set(-.38,0,0);
        turn('head','x',.14*reach);
      }else{
        handsTo(.31,.43,.38,.24,.405,.46,reach);
        book.position.set(0,.41,.47);book.rotation.set(.25,0,0);
      }
      // Infrequent page movement is purely ambient, including at a stopped hourglass.
      const page=reducedMotion?0:Math.max(0,Math.sin(readingTime*.42));
      leaf.rotation.z=page>.985?Math.PI*(page-.985)/.015:0;
    }
    flourishes.update(serving,elapsed,finished,step,state.player.moving&&seatAmount<=.05,whimsy,reducedMotion);
    group.updateMatrixWorld(true);
  }
  bowl.visible=bread.visible=flatbread.visible=mushrooms.visible=book.visible=false;
  return {
    group,update,restorePose,poseTrailCup,
    presentMeal(kind:MealPresentationKind,event?:MealCommitted){if(disposed||event&&seenMeals.has(event.id)||event&&event.kind!==kind)return false;restorePose();flourishes.clear();if(event)seenMeals.add(event.id);mealEvent=event?structuredClone(event):null;meal=kind;elapsed=0;return true;},
    setReading(value:boolean){if(value)flourishes.clear();reading=value;readingTime=0;},
    warmFootsteps:flourishes.warmFootsteps,clearWarmth:flourishes.clear,
    isMealPlaying:()=>meal!==null,
    cancelMeal,
    // A replaced world may legitimately commit the same sequence again. Merely
    // cancelling movement must keep the duplicate-pulse guard intact.
    resetPresentationHistory(){cancelMeal();flourishes.clear();elapsed=0;seenMeals.clear();},
    setWhimsyMode(mode:WhimsyMode){whimsy=mode;if(mode==='off')flourishes.clear();},setRarityVfxMode(mode:RarityVfxMode){surfaces.setMode(mode);},
    stats:()=>({reading,meal,elapsed,heldFlatbread:flatbread.visible,heldGrilledMushrooms:mushrooms.visible,curtain:curtainPlaying,whimsy,flourishes:flourishes.stats(),owner:mealEvent?.bowlId??null,disposed,meshes:propMeshCount+Number(flourishes.hasSteam())}),
    dispose(){if(disposed)return;restorePose();flourishes.clear();surfaces.dispose();disposed=true;group.removeFromParent();group.clear();bones.clear();seenMeals.clear();},
  };
}
