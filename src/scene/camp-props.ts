import {createShelfWork} from './preserve-work.ts';
import type {PreserveJob} from '../domain/food.ts';
import type {KitchenBeat} from './hearth-action.ts';
import {createHearthSmoke,hearthFlow} from './hearth-flow.ts';
import type {HearthAir} from './hearth-flow.ts';
import {WOOD_TONES} from '../content/wood-tones.ts';
import {setWoodInstanceTone} from './wood-tones.ts';
import {woodCoordinates,woodMaterial} from './wood-grain.ts';
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {campBoard,campRoundTimber} from './camp-timber.ts';
import {CAMP_PROPS,DINING_SEAT} from '../content/scene-props.ts';
import {LOG_SHELTER_POSTS} from '../content/weather.ts';
import type {SceneAppearance} from '../content/scene-props.ts';
import type {InventoryStack,InventoryState} from '../domain/inventory.ts';
import {stackKey} from '../domain/inventory.ts';
import {logPresentation} from '../domain/scene-props.ts';
import {isStored} from '../domain/transport-location.ts';
import {woodShape} from '../domain/woodcraft.ts';
import {heightAt} from '../world/surface.ts';
import type {Resources} from './resources.ts';
import {createFlames} from './fire.ts';
import {planStoneFoundation} from '../world/prop-foundation.ts';
import {createStoneFoundation} from './stone-foundation.ts';
import {createAltarCrown} from './altar.ts';
import {supportedWood} from './camp-ground-wood.ts';

export function createCampProps(r:Resources,dryingVessels?:THREE.Group){
  const group=new THREE.Group();group.name='r5-camp-and-grove';
  const roots=new Map<string,THREE.Group>();
  for(const spec of Object.values(CAMP_PROPS)){const root=new THREE.Group();root.name=spec.id;root.userData.propId=spec.id;root.position.set(spec.x,heightAt(spec.x,spec.z),spec.z);roots.set(spec.id,root);group.add(root);}
  const fire=roots.get(CAMP_PROPS.fire.id)!,store=roots.get(CAMP_PROPS.logs.id)!,altar=roots.get(CAMP_PROPS.altar.id)!;
  const foundation=planStoneFoundation(CAMP_PROPS.altar.x,CAMP_PROPS.altar.z);
  altar.position.y=foundation.levelY;altar.add(createStoneFoundation(r,foundation));
  const mesh=(parent:THREE.Object3D,g:THREE.BufferGeometry,color:string,x=0,y=0,z=0)=>{const m=new THREE.Mesh(r.own(g),r.material(color,.78));m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;};
  const merge=(parent:THREE.Object3D,parts:THREE.BufferGeometry[],color:string)=>{const g=mergeGeometries(parts);parts.forEach(p=>p.dispose());if(!g)throw new Error('Cannot merge prop');return mesh(parent,g,color);};
  const woodMesh=(parent:THREE.Object3D,g:THREE.BufferGeometry,color:string,x=0,y=0,z=0)=>{const m=new THREE.Mesh(r.own(g),woodMaterial(r,color,.78));m.position.set(x,y,z);m.castShadow=m.receiveShadow=true;parent.add(m);return m;};
  const board=(parent:THREE.Object3D,name:string,size:[number,number,number],at:[number,number,number],color:string,
    options?:Parameters<typeof campBoard>[2])=>{
    const m=woodMesh(parent,campBoard(size,`${parent.name}:${name}:${at}`,options),color,...at);
    m.name=name;return m;
  };
  const timberBrace=(parent:THREE.Object3D,a:THREE.Vector3,b:THREE.Vector3,width:number)=>{
    const line=b.clone().sub(a),center=a.clone().lerp(b,.5);
    const brace=board(parent,'diagonal-brace',[width,line.length(),width],center.toArray(),'#886549',{axis:'y'});
    brace.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),line.normalize());
  };
  const stones:THREE.BufferGeometry[]=[];
  for(let i=0;i<11;i++){const a=i/11*Math.PI*2;stones.push(new THREE.IcosahedronGeometry(.36,0).scale(1.1,.7,.9).rotateY(a).translate(Math.cos(a)*1.15,.2,Math.sin(a)*1.15));}
  merge(fire,stones,'#8c9690');mesh(fire,new THREE.CylinderGeometry(1.04,1.1,.11,12),'#41392e',0,.06);
  const fireLogs:THREE.BufferGeometry[]=[];
  const charHeads:THREE.BufferGeometry[]=[],ashEnds:THREE.BufferGeometry[]=[];
  for(let i=0;i<5;i++){const a=i/5*Math.PI,y=.24+(i%2)*.14;
    fireLogs.push(campRoundTimber(.18,.21,1.75,`hearth:${i}`,{finish:'charred',end:'charred',sides:7})
      .rotateZ(Math.PI/2).rotateY(a).translate(0,y,0));
    for(const side of [-1,1]){const x=Math.cos(a)*.87*side,z=-Math.sin(a)*.87*side;
      charHeads.push(woodCoordinates(new THREE.IcosahedronGeometry(.22,0).scale(1,.72,.85),'board','x',`coal:${i}:${side}`,()=> 'charred').rotateY(a).translate(x,y,z));
      ashEnds.push(new THREE.RingGeometry(.13,.185,7,1,0,4.5).rotateY(a+Math.PI/2+(side<0?Math.PI:0)).translate(x*1.04,y,z*1.04));}
  }
  const mergeWood=(parts:THREE.BufferGeometry[],name:string,color:string)=>{
    const geometry=mergeGeometries(parts);parts.forEach(g=>g.dispose());
    if(!geometry)throw new Error(`Cannot merge ${name}`);
    const m=woodMesh(fire,geometry,color);m.name=name;return m;
  };
  const hearthLogs=mergeWood(fireLogs,'charred-hearth-logs','#69503a'),warmLogs=hearthLogs.material,coldLogs=woodMaterial(r,'#383c38',.83);
  mergeWood(charHeads,'blackened-charcoal-heads','#272e2b');
  const ashes=merge(fire,ashEnds,'#a4a797');ashes.name='cold-ash-on-log-ends';
  const coalMaterial=r.own(new THREE.MeshStandardMaterial({color:'#6b3520',emissive:'#ff3e09',emissiveIntensity:.5,roughness:.85}));
  const coals=new THREE.Mesh(r.own(new THREE.IcosahedronGeometry(.65,0).scale(1,.25,1)),coalMaterial);coals.position.y=.3;fire.add(coals);
  // A small low-poly drying rack; this is a single campsite station, not a new kitchen.
  const dryer=roots.get(CAMP_PROPS.dryer.id)!;
  // The unbuilt station needs a visible worksite; an invisible hit target is not discoverable.
  const dryerSite=new THREE.Group();dryerSite.name='unbuilt-drying-rack-worksite';dryer.add(dryerSite);
  for(const [x,z] of [[-.95,-.5],[.95,-.5],[-.95,.5],[.95,.5]]){
    woodMesh(dryerSite,campRoundTimber(.09,.11,.38,`dryer:stake:${x}:${z}`,{kind:'branch',sides:7}),'#b28b5e',x,.19,z).name='dryer-site-stake';
  }
  const looseTimber=campRoundTimber(.08,.08,1.7,'dryer:loose-pole',{kind:'branch',sides:7}).rotateZ(Math.PI/2).rotateY(.45);
  const loosePole=woodMesh(dryerSite,looseTimber,'#97754b');loosePole.name='dryer-loose-pole';
  supportedWood(looseTimber,CAMP_PROPS.dryer,new THREE.Quaternion(),new THREE.Vector3(1,1,1),heightAt)
    .decompose(loosePole.position,loosePole.quaternion,loosePole.scale);
  loosePole.position.sub(dryer.position);
  const dryerFrame=new THREE.Group();dryerFrame.name='built-drying-rack';dryer.add(dryerFrame);
  for(const x of [-.95,.95])for(const z of [-.5,.5]){
    const foot=heightAt(CAMP_PROPS.dryer.x+x,CAMP_PROPS.dryer.z+z)-dryer.position.y;
    const base=foot+.09,top=2.09;
    board(dryerFrame,'dryer-upright',[.14,top-base,.145],[x,(top+base)/2,z],'#856747',{axis:'y'});
    mesh(dryerFrame,new RoundedBoxGeometry(.235,.13,.23,1,.025),'#858074',x,foot+.055,z);
  }
  for(const z of [-.5,.5]){
    board(dryerFrame,'dryer-top-rail',[2.21,.16,.15],[0,2.10,z],'#b38a60');
    for(const x of [-.95,.95])timberBrace(dryerFrame,new THREE.Vector3(x,1.62,z),new THREE.Vector3(x*.66,2.05,z),.09);
  }
  for(const x of [-.95,.95]){
    board(dryerFrame,'dryer-upper-tie',[.12,.11,1.18],[x,1.98,0],'#a88056');
    board(dryerFrame,'dryer-shelf-bearer',[.15,.11,1.14],[x,.695,0],'#a88056',{fitted:true});
  }
  board(dryerFrame,'dryer-hanging-rail',[2.04,.07,.075],[0,1.95,0],'#b88d62');
  for(const z of [-.38,-.23,-.08,.08,.23,.38])
    board(dryerFrame,'dryer-shelf-slat',[2.05,.05,.115],[0,.77,z],'#bd986b',{finish:'sawn',fitted:true});
  if(dryingVessels){
    dryingVessels.position.y=.795;
    dryerFrame.add(dryingVessels);
  }
  for(const x of [-.818,.818]){
    board(dryerFrame,'shelf-extension-support',[.144,.10,1.22],[x,.598,.811],'#926645',{axis:'z'});
    timberBrace(dryerFrame,new THREE.Vector3(Math.sign(x)*.946,.31,.5),new THREE.Vector3(x,.578,1.27),.075);
  }
  for(const z of [.642,.814,.986,1.158,1.33])
    board(dryerFrame,'shelf-extension',[1.69,.05,.166],[0,.65,z],'#bf9362',{finish:'sawn',fitted:true});
  const shelfWork=createShelfWork(r,dryerFrame);
  const dryingMushrooms=new THREE.Group();dryingMushrooms.name='hung-mushrooms';dryerFrame.add(dryingMushrooms);
  for(let i=0;i<5;i++){
    const x=-.76+i*.38;
    const bunch=new THREE.Group();dryingMushrooms.add(bunch);
    mesh(bunch,new THREE.CylinderGeometry(.022,.022,.38,5),'#c7b690',x,1.77,0);
    const cap=new THREE.LatheGeometry([[0,0],[.1,0],[.165,.045],[.13,.095],[.07,.12],[0,.126]].map(([r,y])=>new THREE.Vector2(r,y)),9);
    mesh(bunch,cap,'#ac7951',x,1.51,0);
  }
  // An unobtrusive stump for voluntary evening reading beside the existing fire.
  const sitX=DINING_SEAT.x-CAMP_PROPS.fire.x,sitZ=DINING_SEAT.z-CAMP_PROPS.fire.z;
  const seatGround=heightAt(DINING_SEAT.x,DINING_SEAT.z)-heightAt(CAMP_PROPS.fire.x,CAMP_PROPS.fire.z);
  const capThickness=.04,stumpHeight=DINING_SEAT.height-capThickness;
  woodMesh(fire,campRoundTimber(.45,.51,stumpHeight,'reading-stump',{kind:'stump'}),'#86613e',sitX,seatGround+stumpHeight/2,sitZ).name='evening-reading-stump-body';
  const seatTop=woodMesh(fire,woodCoordinates(new THREE.CylinderGeometry(.43,.43,capThickness,9),'round-board','y','reading-seat'),
    '#c29a62',sitX,seatGround+DINING_SEAT.height-capThickness/2,sitZ);
  seatTop.name='evening-reading-stump';
  const coreMat=r.own(new THREE.MeshBasicMaterial({color:'#ffe7a0',transparent:true,opacity:.92,depthWrite:false}));
  const flames=createFlames(r);fire.add(flames.group);
  const fireLight=new THREE.PointLight('#ff9a42',65,18,2);fireLight.position.y=1.4;fire.add(fireLight);
  const glowMaterial=r.own(new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:{strength:{value:.14}},vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying vec2 vUv;uniform float strength;void main(){float fade=pow(max(0.,1.-length(vUv-.5)*2.),2.);gl_FragColor=vec4(.84,.32,.035,fade*strength);}'}));
  const glow=new THREE.Mesh(r.geometry('r5-warm-ground',()=>new THREE.PlaneGeometry(7.4,7.4)),glowMaterial);glow.rotation.x=-Math.PI/2;glow.position.y=.025;fire.add(glow);
  const embers=new THREE.InstancedMesh(r.geometry('r5-ember',()=>new THREE.IcosahedronGeometry(.035,0)),coreMat,16);fire.add(embers);
  const smoke=createHearthSmoke(r);fire.add(smoke.mesh);
  embers.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,1.8,0),3.1);
  let flowTime=0;
  for(const x of [-1.8,1.8])board(store,'stock-side-plank',[.18,1.9,3],[x,.9,0],'#786044');
  for(const z of [-1.4,1.4])board(store,'stock-bearer',[4,.2,.2],[0,.15,z],'#786044',{fitted:true});
  // Short stock also crosses both sleepers. The outer frame stays clear of
  // the cut ends and the ground beneath the lowest tier reads through the gaps.
  const sleeperZ=[-.48,.48],sleeperTop=.265,sleeperHeight=.23;
  for(const z of sleeperZ)board(store,'stock-sleeper',[3.55,sleeperHeight,.24],[0,sleeperTop-sleeperHeight/2,z],
    '#786044',{fitted:true});
  // The stored stock has a real roof matching the sheltered weather footprint.
  const canopy=new THREE.Group();canopy.name='log-store-rain-canopy';store.add(canopy);
  for(const post of LOG_SHELTER_POSTS){
    const foot=heightAt(CAMP_PROPS.logs.x+post.x,CAMP_PROPS.logs.z+post.z)-store.position.y-.06;
    board(canopy,'stock-canopy-post',[.14,2.58-foot,.14],[post.x,(foot+2.58)/2,post.z],'#795b3b');
    timberBrace(canopy,new THREE.Vector3(post.x,2.16,post.z),new THREE.Vector3(post.x,2.52,post.z*.64),.10);
  }
  for(const side of [-1,1])board(canopy,'stock-canopy-eave',[.16,.22,3.46],[side*1.9,2.595,0],'#856244');
  const roofAngle=Math.atan2(.55,2.2),roofLength=Math.hypot(2.2,.55);
  for(const side of [-1,1]){
    const slope=new THREE.Group();slope.name=`log-store-slope:${side}`;
    slope.position.set(side*1.1,2.925,0);slope.rotation.z=-side*roofAngle;canopy.add(slope);
    board(slope,'log-store-roof',[roofLength+.10,.09,3.6],[0,0,0],'#765c44',{axis:'x',fitted:true});
    for(let i=0;i<9;i++){
      const color=['#946f50','#896749','#9c7855'][i%3];
      board(slope,'stock-roof-board',[roofLength+.12,.065,.387],[0,.062,(i-4)*.4],color);
    }
  }
  board(canopy,'log-store-roof-ridge',[.17,.16,3.75],[0,3.23,0],'#a5855b');
  const logGeo=r.geometry('r5-stock-log',()=>campRoundTimber(.31,.33,2.6,'stored-log').rotateX(Math.PI/2));
  const capGeo=r.geometry('r5-stock-cap',()=>woodCoordinates(new THREE.CircleGeometry(.274,9),'end','z'));
  const logs=new THREE.InstancedMesh(logGeo,woodMaterial(r,WOOD_TONES.neutral.bark),18),caps=new THREE.InstancedMesh(capGeo,woodMaterial(r,WOOD_TONES.neutral.end),36);
  logs.name='stored-logs';caps.name='stored-log-cuts';logs.count=caps.count=0;store.add(logs,caps);
  const bearingProbe=new THREE.Mesh(logGeo,r.own(new THREE.MeshBasicMaterial({side:THREE.DoubleSide})));
  const bearingRay=new THREE.Raycaster(),bearingOrigin=new THREE.Vector3();
  const bearingHeights=new Map<number,number>();
  function bearingHeight(length:number,radius:number){
    let underside=bearingHeights.get(length);
    if(underside===undefined){
      bearingProbe.scale.z=length/2.6;
      bearingProbe.updateMatrixWorld();
      underside=Math.min(...sleeperZ.map(z=>{
        bearingRay.set(bearingOrigin.set(0,-1,z),THREE.Object3D.DEFAULT_UP);
        return bearingRay.intersectObject(bearingProbe)[0]?.point.y??-.33;
      }));
      bearingHeights.set(length,underside);
    }
    return sleeperTop-underside*radius/.33;
  }
  const dummy=new THREE.Object3D();
  const rackLogSlots=new Map<string,THREE.Matrix4>();
  for(let i=0;i<18;i++){
    setWoodInstanceTone(logs,i,`stored-log:${i}`);
    setWoodInstanceTone(caps,i*2,`stored-log:${i}`);setWoodInstanceTone(caps,i*2+1,`stored-log:${i}`);
  }
  function updateStock(inventory:InventoryState,maskLog:string|null){
    const stock=logPresentation(inventory),visible:{key:string;radius:number;length:number}[]=[];
    for(const stack of inventory.stacks){
      if(stack.itemId!=='wood'||!isStored(stack))continue;
      const amount=Math.min(stock.visible-visible.length,stack.quantity);
      const {radius,length}=woodShape(stack);
      visible.push(...Array<typeof visible[number]>(amount).fill({key:stackKey(stack),radius,length}));
      if(visible.length===stock.visible)break;
    }
    const masked=maskLog===null?-1:visible.map(log=>log.key).lastIndexOf(maskLog);
    let index=0;
    rackLogSlots.clear();
    bearingHeights.clear();
    const placed:{x:number;y:number;radius:number}[]=[];
    for(let row=0;row<4&&index<visible.length;row++){
      const items=visible.slice(index,index+6-row), supporting=placed.slice();
      let left=-items.reduce((sum,{radius})=>sum+radius,0);
      for(const {key,radius,length} of items){
        const x=left+radius;
        left+=2*radius;
        const y=supporting.reduce((top,log)=>{
          const height2=(log.radius+radius)**2-(log.x-x)**2;
          return height2>0?Math.max(top,log.y+Math.sqrt(height2)):top;
        },bearingHeight(length,radius));
        placed.push({x,y,radius});
        rackLogSlots.set(key,new THREE.Matrix4()
          .compose(new THREE.Vector3(x,y,0),new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI/2),
            new THREE.Vector3(radius,length,radius)));
        const radial=index===masked?0:radius/.33;
        dummy.scale.set(radial,radial,index===masked?0:length/2.6);
        dummy.position.set(x,y,0);dummy.rotation.set(0,0,0);dummy.updateMatrix();logs.setMatrixAt(index,dummy.matrix);
        dummy.scale.set(radial,radial,index===masked?0:1);
        for(let side=0;side<2;side++){
          dummy.position.set(x,y,(side?1:-1)*(length*.5+.003));dummy.rotation.set(0,side?0:Math.PI,0);
          dummy.updateMatrix();caps.setMatrixAt(index*2+side,dummy.matrix);
        }
        index++;
      }
    }
    logs.count=index;caps.count=index*2;
    logs.instanceMatrix.needsUpdate=caps.instanceMatrix.needsUpdate=true;
    logs.computeBoundingSphere();caps.computeBoundingSphere();
    return stock.quantity;
  }
  // The accepted lower octagonal stonework stays beneath the separate floating crown.
  mesh(altar,new THREE.CylinderGeometry(2.6,2.8,.25,8),'#6f8179',0,.12);
  mesh(altar,new THREE.CylinderGeometry(1.9,2.2,.34,8),'#9baa99',0,.38);
  mesh(altar,new THREE.CylinderGeometry(1.3,1.5,.38,8),'#b9bfa9',0,.72);
  const crown=createAltarCrown(r);altar.add(crown.group);
  const moss:THREE.BufferGeometry[]=[];for(let i=0;i<7;i++)moss.push(new THREE.IcosahedronGeometry(.4,0).scale(1.6,.3,1).translate(Math.cos(i*2)*2.1,.32,Math.sin(i*2)*1.7));merge(altar,moss,'#6e914d');
  const hits:THREE.Object3D[]=[crown.oracleHit];
  for(const [id,root] of roots){const s=Object.values(CAMP_PROPS).find(s=>s.id===id)!,h=id===CAMP_PROPS.altar.id?1.7:3.3,m=new THREE.Mesh(r.own(new THREE.CylinderGeometry(s.radius,s.radius,h,8)),r.own(new THREE.MeshBasicMaterial({visible:false})));m.position.y=h/2;m.userData.propId=id;root.add(m);hits.push(m);}
  let lastStock:InventoryStack[]|undefined,lastQuantity=-1,lastMask:string|null=null,disposed=false;
  return {group,hits,roots,foundation,logPlacement(key:string){
    const slot=rackLogSlots.get(key);
    if(!slot)return null;
    store.updateWorldMatrix(true,false);
    return new THREE.Matrix4().multiplyMatrices(store.matrixWorld,slot);
  },update(time:number,state:SceneAppearance,inventory:InventoryState,night:number,reduced:boolean,foodDrying=false,rackBuilt=false,maskLog:string|null=null,
    air:HearthAir={cover:'open',wind:.45,smoking:false},dryAge=0,kitchen:KitchenBeat|null=null,preserving?:PreserveJob,worldTime=0){
    if(!reduced)flowTime=time;
    if(disposed)return;const t=flowTime;
    if(lastStock!==inventory.stacks||lastMask!==maskLog){lastStock=inventory.stacks;lastMask=maskLog;lastQuantity=updateStock(inventory,maskLog);}
    dryerSite.visible=!rackBuilt;
    dryerFrame.visible=rackBuilt;
    shelfWork(preserving,worldTime,reduced,kitchen?.tool==='salt'||kitchen?.tool==='crock');
    dryingMushrooms.visible=foodDrying&&rackBuilt;
    if(dryingMushrooms.visible){
      const dry=THREE.MathUtils.smoothstep(dryAge,0,1);
      dryingMushrooms.scale.set(1,1-.18*dry,1-.30*dry);
      dryingMushrooms.position.y=1.95*(1-dryingMushrooms.scale.y);
      for(const [i,bunch] of dryingMushrooms.children.entries()){
        const reach=kitchen?.tool==='hook'&&i===2+kitchen.side?kitchen.weight*(1-kitchen.slide):0;
        bunch.position.set(0,.12*reach,.39*reach*(kitchen?.side??1));
        bunch.rotation.x=reduced?0:.011*Math.sin(t*1.63+i);
      }
    }
    hearthLogs.material=state.fire?warmLogs:coldLogs;ashes.visible=!state.fire;
    embers.visible=smoke.mesh.visible=glow.visible=state.fire;
    coalMaterial.color.set(state.fire?'#6b3520':'#303632');
    const {pulse,drift}=hearthFlow(t,air.wind);
    const open=air.cover==='open';
    coalMaterial.emissiveIntensity=state.fire?.65+pulse*.46:0;
    glowMaterial.uniforms.strength.value=(.08+night*.24)*(.87+.25*pulse);
    flames.update(t,night,reduced,state.fire,air.cover,pulse,drift);
    fireLight.position.y=open?1.22:.72;
    fireLight.intensity=state.fire?(20+night*43)*(.90+.2*pulse)*(open?1:.62):0;
    if(state.fire){
      dummy.rotation.set(0,0,0);
      for(let i=0;i<16;i++){
        const p=(t*(.41+.093*Math.sin(i*4))+i*.618)%1,a=i*2.4+p*1.78;
        const spread=open?.44+p*.22:.86+p*.22;
        dummy.position.set(Math.sin(a)*spread+drift*p*p,.54+p*(open?2.64:1.19)*(.82+.25*Math.cos(i)),
          Math.cos(a)*spread+.16*drift*p);
        const spark=(1-p)*THREE.MathUtils.smoothstep(p,0,.08)*(.68+.26*Math.sin(11*p+i));
        dummy.scale.set(spark,1.56*spark,spark);dummy.updateMatrix();embers.setMatrixAt(i,dummy.matrix);
      }
      embers.instanceMatrix.needsUpdate=true;smoke.update(t,air,drift);
    }
    crown.update(time,state,reduced);crown.oracleHit.userData.propActive=state.altar!=='dormant';
  },stats:()=>({stock:lastQuantity,logs:logs.count,logCaps:caps.count,hearth:flames.group.visible?'burning':'charcoal',flames:flames.stats(),altar:crown.stats(),foundation:{levelY:foundation.levelY,low:foundation.low,high:foundation.high,radius:foundation.radius},fireLights:1,altarLights:1,entities:[...roots.keys()],disposed}),dispose(){if(disposed)return;disposed=true;roots.clear();hits.length=0;group.removeFromParent();group.clear();}};
}

