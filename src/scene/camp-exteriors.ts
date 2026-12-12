import {createKitchenWhimsy} from './kitchen-whimsy.ts';
import type {TableLookup} from './kitchen-whimsy.ts';
import {POT_LID,GRILL_SPRING} from '../content/kitchen-whimsy.ts';
import type {InventoryState} from '../domain/inventory.ts';
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {createShadowStage} from './shadow-stage.ts';
import type {Resources} from './resources.ts';
import type {TentStructureState} from './tent/structure.ts';
import {isGrillMeal} from '../domain/food.ts';
import type {CookingJob} from '../domain/food.ts';
import type {WorkshopState} from '../domain/workshop.ts';
import {FOOD_FLATBREAD_ITEM_ID,FOOD_GRILLED_MUSHROOMS_ITEM_ID} from '../content/food.ts';
import {createOatFlatbread,OAT_FLATBREAD,setFlatbreadDoneness} from './oat-flatbread.ts';
import {createGrilledMushrooms,GRILLED_MUSHROOM_BOTTOM,setGrilledMushroomDoneness} from './grilled-mushrooms.ts';
import {campBoard,campRoundTimber} from './camp-timber.ts';
import {woodMaterial} from './wood-grain.ts';
import type {WoodFinish} from '../content/wood-grain.ts';

type Parent = THREE.Object3D;
type Point3 = [number,number,number];

function createCookingSteam(r:Resources){
  const geometry=r.geometry('camp-cooking-steam',()=>new THREE.PlaneGeometry(1.48,1.65).translate(0,.825,0));
  const material=r.own(new THREE.ShaderMaterial({
    name:'camp-cooking-steam',transparent:true,depthWrite:false,
    uniforms:{phase:{value:0}},
    // Keep the rise anchored to the pot. Turn only the width toward the camera.
    vertexShader:`varying vec2 steamUv;
      void main(){
        steamUv=uv;
        vec4 rising=modelViewMatrix*vec4(0.,position.y,0.,1.);
        rising.x+=position.x;
        gl_Position=projectionMatrix*rising;
      }`,
    fragmentShader:`uniform float phase;
      varying vec2 steamUv;
      void main(){
        float height=steamUv.y;
        float flow=height*8.-phase*1.6;
        float center=.50+height*height*(.16+.15*sin(flow));
        float width=mix(.07,.30,smoothstep(0.,.85,height));
        float edge=abs(steamUv.x-center)/width;
        float softEdge=1.-smoothstep(.08,1.,edge);
        float fade=smoothstep(0.,.10,height)*(1.-smoothstep(.50,1.,height));
        float density=.78+.22*cos(flow);
        gl_FragColor=vec4(.84,.90,.88,softEdge*fade*density*.64);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='cooking-pot-steam';
  mesh.visible=false;
  return mesh;
}

/**
 * Exterior fittings stay attached to the existing tent, cabin and hearth roots.
 * All parts are original, low-poly geometry; the Resources owner releases GPU data.
 * No replacement building, interior scene or independent simulation loop is created.
 */
export function createCampExteriors(r:Resources,tent:THREE.Group,cabin:THREE.Group,fire:THREE.Group,
  setTentCanvas?:(changed:boolean)=>void,setTentStructure?:(state:TentStructureState)=>void){
  const groups=new Map<string,THREE.Group>();
  const owners=[tent,cabin,fire].map(root=>{const g=new THREE.Group();g.name='exterior-fittings';root.add(g);return g;});
  const part=(id:string,parent:Parent)=>{
    const g=new THREE.Group();g.name='fitting-'+id;g.visible=false;parent.add(g);groups.set(id,g);return g;
  };
  const material=(color:string)=>r.material(color,.86);
  const box=(parent:Parent,name:string,p:Point3,s:Point3,color:string,fitted=false)=>{
    const geometry=campBoard(s,`${name}:${p}`,{fitted,finish:fitted?'sawn':'weathered'});
    const mesh=new THREE.Mesh(r.own(geometry),woodMaterial(r,color));
    mesh.name=name;mesh.position.set(...p);mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);return mesh;
  };
  const rod=(parent:Parent,name:string,a:Point3,b:Point3,width:number,color:string,finish?:WoodFinish)=>{
    const v=new THREE.Vector3(...b).sub(new THREE.Vector3(...a)),length=v.length();
    const geometry=finish
      ?campRoundTimber(width*.94,width,length,`${name}:${a}`,{finish,kind:finish==='worked'?'turned':'branch',sides:8})
      :new THREE.CylinderGeometry(width,width,length,6);
    const mesh=new THREE.Mesh(r.own(geometry),finish?woodMaterial(r,color):material(color));
    mesh.name=name;mesh.position.copy(new THREE.Vector3(...a).add(new THREE.Vector3(...b)).multiplyScalar(.5));
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());
    mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);return mesh;
  };

  // The canvas is a removable covering on the SAME tent, not a second tent mesh.
  const canvas=part('tent:canvas',owners[0]),baseCanvas:THREE.Mesh[]=[],newCanvas:THREE.Mesh[]=[];
  if(!setTentCanvas)tent.traverse(object=>{
    if(object instanceof THREE.Mesh && /^(canvas_panel|canvas_back)/.test(object.name))baseCanvas.push(object);
  });
  for(const base of baseCanvas){
    const overlay=base.clone();overlay.name='replaced-sage-canvas-'+base.name;
    overlay.material=material('#829b7a');overlay.visible=false;
    base.parent!.add(overlay);newCanvas.push(overlay);
  }
  if(!setTentCanvas){
    for(const z of [-2.25,2.25])rod(canvas,'canvas-edge-binding',[-2.5,.28,z],[0,3.88,z],.075,'#c6a575');
    rod(canvas,'canvas-front-seam',[-2.4,.25,2.53],[2.4,.25,2.53],.055,'#d5b783');
  }

  const ropes=part('tent:ropes',owners[0]);
  if(!setTentStructure)for(const x of [-1,1])for(const z of [-1,1]){
    rod(ropes,'taut-guy-line',[x*2.36,2.25,z*2.18],[x*4.03,.18,z*3.65],.047,'#ded2a5');
    rod(ropes,'wooden-tent-peg',[x*4.03,.04,z*3.65],[x*4.03,.60,z*3.65],.12,'#88643e','weathered');
  }
  const poles=part('tent:poles',owners[0]);
  if(!setTentStructure)for(const z of [-2.54,2.54]){
    rod(poles,'reinforced-side-pole',[-2.59,.21,z],[0,3.87,z],.13,'#95734b','weathered');
    rod(poles,'reinforced-side-pole',[2.59,.21,z],[0,3.87,z],.13,'#95734b','weathered');
    box(poles,'ridge-binding',[0,3.84,z],[.54,.17,.38],'#c2a079');
  }
  const ornament=part('tent:chimes',owners[0]);
  const entrySocket=tent.getObjectByName('tent:entry-right');
  if(entrySocket){
    ornament.position.copy(entrySocket.position);
    rod(ornament,'chime-loop',[0,-.12,.04],[0,-.34,.04],.024,'#e0d1aa');
    box(ornament,'chime-crossbar',[0,-.34,.04],[.49,.055,.07],'#c29f6c');
    for(const [i,x] of [-.16,0,.16].entries())
      rod(ornament,'hanging-wood-chime',[x,-.37,.04],[x,-.66-(i%2)*.12,.04],.043,'#a87b4b','worked');
  }else{
    rod(ornament,'chime-loop',[.6,3.83,2.89],[.6,3.27,2.89],.035,'#e0d1aa');
    for(const [i,x] of [-.15,.15,.45].entries())
      rod(ornament,'hanging-wood-chime',[x+.6,3.20,2.91],[x+.6,2.92-(i%2)*.15,2.91],.07,'#a87b4b','worked');
    box(ornament,'chime-crossbar',[.76,3.23,2.9],[.93,.08,.09],'#c29f6c');
  }

  // Existing cabin repair remains the prerequisite for later envelope work.
  const roof=part('cabin:roof',owners[1]);
  rod(roof,'new-ridge-cap',[0,6.20,-3.5],[0,6.20,3.55],.18,'#d3a16b','weathered');
  for(const side of [-1,1]){
    rod(roof,'new-eave-trim',[side*4.65,3.97,-3.5],[side*4.65,3.97,3.5],.16,'#c2925b','weathered');
    for(const z of [-2.5,0,2.5])rod(roof,'roof-strap',[side*3.2,4.65,z],[side*.25,6.12,z],.07,'#aa7749','sawn');
  }
  const windows=part('cabin:windows',owners[1]);
  for(const x of [1.33,3.58]){
    box(windows,'open-window-shutter',[x,2.55,3.63],[.47,1.48,.15],'#af8254');
    for(const y of [2.12,2.88])box(windows,'shutter-crossbar',[x,y,3.74],[.51,.12,.10],'#d9b17b',true);
  }
  const entry=part('cabin:entry',owners[1]);
  for(const x of [-2.02,.85])rod(entry,'porch-post',[x,.45,4.55],[x,3.58,4.55],.18,'#a87b4b','weathered');
  box(entry,'porch-canopy',[-.60,3.65,4.05],[3.40,.22,2.45],'#bf915d');
  box(entry,'house-name-board',[-.60,3.00,3.66],[1.70,.38,.12],'#e4c493',true);

  // Re-stack the hearth's original stones first; outside supports can then be mounted.
  const stones=part('camp-fire:stones',owners[2]);
  for(let i=0;i<13;i++){
    const theta=(i+.5)/13*Math.PI*2;
    const stone=new THREE.Mesh(r.own(new THREE.IcosahedronGeometry(.36,0).scale(1.14,.8,.87)),material(i%3===0?'#a5aa9e':'#858d83'));
    stone.name='raised-hearth-stone';stone.position.set(Math.cos(theta)*1.27,.48,Math.sin(theta)*1.27);stone.castShadow=stone.receiveShadow=true;stones.add(stone);
  }
  const support=part('camp-fire:support',owners[2]);
  const night=createShadowStage(r,part('camp-fire:shadow-stage',owners[2]),support);
  const beamHeight=2.60,beamRadius=.12;
  for(const x of [-1.9,1.9]){
    rod(support,'outside-fire-support',[x,.10,0],[x,beamHeight,0],.16,'#8d7050','weathered');
    rod(support,'support-brace',[x,.3,-.55],[x,2.12,0],.10,'#816044','weathered');
  }
  rod(support,'cooking-crossbeam',[-2.02,beamHeight,0],[2.02,beamHeight,0],beamRadius,'#5c625f');

  // These three parts share exactly one top socket. Unmounted parts remain owned.
  const hook=part('camp-fire:hook',owners[2]);
  rod(hook,'pot-suspension-chain',[0,2.57,0],[0,1.28,0],.035,'#4e5554');
  rod(hook,'curved-pot-hook',[0,1.27,0],[.26,1.16,0],.065,'#535956');
  const pot=part('camp-fire:pot',owners[2]);
  const potBody=new THREE.Mesh(r.own(new THREE.CylinderGeometry(.74,.62,.62,10)),material('#747b75'));
  potBody.name='cooking-pot-body';potBody.position.y=1.04;potBody.castShadow=potBody.receiveShadow=true;pot.add(potBody);
  const potRim=new THREE.Mesh(r.own(new THREE.TorusGeometry(.73,.075,4,10)),material('#adb5a6'));
  potRim.name='cooking-pot-rim';potRim.rotation.x=Math.PI/2;potRim.position.y=1.38;pot.add(potRim);
  const steam=createCookingSteam(r);
  steam.position.copy(potRim.position);
  steam.position.y+=.04;
  pot.add(steam);
  rod(pot,'cooking-pot-bail',[-.70,1.39,0],[0,1.75,0],.045,'#b9bfad');
  rod(pot,'cooking-pot-bail',[0,1.75,0],[.70,1.39,0],.045,'#b9bfad');
  const grill=part('camp-fire:grill',owners[2]);
  const frameHalfWidth=.92,frameHalfDepth=.90,frameHeight=1.40,frameRadius=.08;
  for(const x of [-frameHalfWidth,frameHalfWidth])rod(grill,'grill-frame',[x,frameHeight,-frameHalfDepth],[x,frameHeight,frameHalfDepth],frameRadius,'#646b68');
  for(const z of [-frameHalfDepth,frameHalfDepth])rod(grill,'grill-frame',[-frameHalfWidth,frameHeight,z],[frameHalfWidth,frameHeight,z],frameRadius,'#646b68');
  // Each side takes the weight at two points. Their joints enter the beam and frame, leaving the cooking area open.
  const hangers=new THREE.Group(),hangerColor='#5b605c',hangerGeometries:THREE.BufferGeometry[]=[];
  for(const x of [-frameHalfWidth,frameHalfWidth])for(const z of [-.68,.68]){
    const hanger=rod(hangers,'grill-hanger',[x,frameHeight+frameRadius*.5,z],[x,beamHeight-beamRadius*.5,0],.031,hangerColor);
    hanger.updateMatrix();
    hangerGeometries.push(hanger.geometry.applyMatrix4(hanger.matrix));
  }
  const mergedHangers=mergeGeometries(hangerGeometries);
  for(const geometry of hangerGeometries)r.releaseOwned(geometry);
  if(!mergedHangers)throw new Error('Grill hangers could not be merged');
  const grillHangers=new THREE.Mesh(r.own(mergedHangers),material(hangerColor));
  grillHangers.name='grill-hangers';grillHangers.receiveShadow=true;grill.add(grillHangers);
  const barHeight=1.43,barRadius=.033,barSpacing=.20;
  for(let i=-4;i<=4;i++)rod(grill,'removable-grill-bar',[i*barSpacing,barHeight,-.88],[i*barSpacing,barHeight,.88],barRadius,'#a0a7a0');
  const foodX=1.5*barSpacing,foodZ=.44,barTop=barHeight+barRadius;
  const flatbread=createOatFlatbread(r);
  flatbread.name='grill-oat-flatbread';
  // Warm reflected light from the coals keeps the thin edge legible in a flip.
  flatbread.material.emissive.set('#623418');
  // One slot spans the two bars beside the center flame.
  flatbread.position.set(foodX,barTop-OAT_FLATBREAD.bottomY,foodZ);
  const mushrooms=createGrilledMushrooms(r);
  mushrooms.name='grill-mushroom-caps';
  mushrooms.position.set(foodX,barTop-GRILLED_MUSHROOM_BOTTOM,foodZ);
  grill.add(flatbread,mushrooms);
  const lid=part(POT_LID,pot),spring=part(GRILL_SPRING,grill);
  const kitchen=createKitchenWhimsy(r,lid,spring,flatbread,barTop);
  const smoker=part('camp-fire:smoker',owners[2]);
  const dome=new THREE.Mesh(r.own(new THREE.CylinderGeometry(.55,1.07,.76,10)),material('#777d74'));
  dome.name='removable-smoke-hood';dome.position.y=1.69;dome.castShadow=dome.receiveShadow=true;smoker.add(dome);
  rod(smoker,'smoke-vent',[0,2.07,0],[0,2.45,0],.13,'#606862');
  box(smoker,'smoke-hood-handle',[0,2.51,0],[.52,.12,.18],'#d1b27f');

  let disposed=false,doneness=0;
  let grillRecipe:typeof FOOD_FLATBREAD_ITEM_ID|typeof FOOD_GRILLED_MUSHROOMS_ITEM_ID|null=null;
  return {
    parts:groups,night,setWhimsyMode:kitchen.setWhimsyMode,restoreSpoon:kitchen.restoreSpoon,
    update(workshop:WorkshopState,cooking:CookingJob|null=null,time=0,reducedMotion=false,rain=0,inventory?:InventoryState,lookup?:TableLookup){
      if(disposed)return;
      const fitted=(id:string)=>!!workshop.upgrades[id]&&workshop.upgrades[id].level>=1;
      for(const [id,group] of groups){
        group.visible=fitted(id)&&(id==='camp-fire:pot'
          ? workshop.mounted?.['camp-fire:top']==='camp-fire:hook'
          : !['camp-fire:hook','camp-fire:grill','camp-fire:smoker'].includes(id)||workshop.mounted?.['camp-fire:top']===id);
      }
      const cookingRecipe=cooking?.series;
      const cookingOnGrill=isGrillMeal(cookingRecipe);
      const cookingAge=cooking?Math.max(0,time-cooking.startedAt):0;
      const steamVisible=pot.visible&&hook.visible&&cooking!==null&&!cookingOnGrill;
      steam.visible=steamVisible;
      steam.material.uniforms.phase.value=steamVisible&&!reducedMotion?cookingAge:0;
      grillRecipe=grill.visible&&cookingOnGrill?cookingRecipe:null;
      flatbread.visible=grillRecipe===FOOD_FLATBREAD_ITEM_ID;
      mushrooms.visible=grillRecipe===FOOD_GRILLED_MUSHROOMS_ITEM_ID;
      doneness=grillRecipe&&cooking?Math.min(1,cookingAge/cooking.durationSeconds):0;
      if(flatbread.visible)setFlatbreadDoneness(flatbread,doneness);
      if(mushrooms.visible)setGrilledMushroomDoneness(mushrooms,doneness);
      lid.visible=lid.visible&&pot.visible&&hook.visible;
      spring.visible=spring.visible&&grill.visible;
      kitchen.update(cooking,cooking?Math.min(1,cookingAge/cooking.durationSeconds):0,reducedMotion,rain,inventory,lookup);
      const changed=fitted('tent:canvas');
      setTentCanvas?.(changed);
      setTentStructure?.({ropes:fitted('tent:ropes'),poles:fitted('tent:poles')});
      for(const mesh of baseCanvas)mesh.visible=!changed;
      for(const mesh of newCanvas)mesh.visible=changed;
    },
    stats:()=>({kitchenWhimsy:kitchen.stats(),parts:groups.size,installed:[...groups.keys()].filter(id=>groups.get(id)!.visible),
      cookingSteam:{visible:steam.visible,phase:steam.material.uniforms.phase.value as number},
      grillFood:{visible:grillRecipe!==null,doneness,recipe:grillRecipe}}),
    dispose(){if(disposed)return;disposed=true;kitchen.restoreSpoon();steam.visible=flatbread.visible=mushrooms.visible=false;grillRecipe=null;doneness=0;steam.removeFromParent();flatbread.removeFromParent();mushrooms.removeFromParent();for(const o of owners){o.removeFromParent();o.clear();}for(const o of newCanvas)o.removeFromParent();groups.clear();},
  };
}
