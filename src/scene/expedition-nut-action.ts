import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {EXPEDITION_PROCESSING_STANDS} from '../content/expedition-work.ts';
import {createExpeditionGood, expeditionGoodVariantForSource} from './expedition-goods.ts';
import {createExpeditionProcessedGood} from './expedition-processed-goods.ts';
import {portionBatches} from './expedition-processing-materials.ts';
import type {ProcessingBatch,ProcessingStep} from './expedition-processing-materials.ts';
import {sapAnchor,sapMesh,sapPaintedMetal,sweepSapTube,turnSapProfile} from './expedition-sap-geometry.ts';
import {workFacing,workRamp,worldPoint} from './expedition-work-props.ts';
import type {ExpeditionWorkProp} from './expedition-work-props.ts';
import type {Resources} from './resources.ts';

const rawSlots=[-.402,-.141,.120] as const;
const CHUCK_TOP=.093;
const WORK_SPAN=.238;
const WORK_START=.062;
const LEVER_OPEN=-.735;

function nutBench(resources:Resources,table:THREE.Group,groundAt:(x:number,z:number)=>number) {
  const {x,z,height,halfWidth,halfDepth}=EXPEDITION_PROCESSING_STANDS.nuts;
  const corners=[[-.468,-.272],[.468,-.272],[-.468,.272],[.468,.272]] as const;
  const at=table.localToWorld(new THREE.Vector3(x,0,z));
  const feet=corners.map(([x,z])=>groundAt(at.x+x,at.z+z));
  at.y=Math.max(...feet)+height;
  const root=new THREE.Group();root.name='forest-nut-workbench';table.add(root);
  root.position.copy(table.worldToLocal(at.clone()));
  const plank=resources.geometry('forest-nut-workbench-top',()=>new RoundedBoxGeometry(halfWidth*2,.114,halfDepth*2,2,.022));
  const surface=resources.material('#a6835a',.82),oak=resources.material('#86623e',.85);
  sapMesh(root,'nut-bench-worktop',plank,surface,[0,-.057,0]);
  const leg=resources.geometry('forest-nut-bench-trestle',()=>new RoundedBoxGeometry(.143,1,.158,1,.016));
  for(const [i,[x,z]] of corners.entries()){
    const legHeight=at.y-feet[i]-.111;
    const support=sapMesh(root,`nut-bench-foot-${i+1}`,leg,oak,[x,-.111-legHeight/2,z]);support.scale.y=legHeight;
  }
  const brace=resources.geometry('forest-nut-bench-brace',()=>new RoundedBoxGeometry(.062,.088,.578,1,.013));
  for(const x of [-.466,.466])sapMesh(root,`nut-bench-crossbar:${x}`,brace,oak,[x,-.40,0]);
  return root;
}

function nutPress(resources:Resources,root:THREE.Object3D) {
  const iron=resources.material('#515953',.53), bronze=resources.material('#9b7d51',.51);
  const plate=resources.geometry('nut-press-mount',()=>new RoundedBoxGeometry(.40,.059,.489,2,.021));
  sapMesh(root,'nut-press-bolted-board',plate,resources.material('#7d6545',.88),[.020,.0295,-.035]);
  const anvilShape=resources.geometry('nut-press-anvil',()=>turnSapProfile([
    [0,0,'#645849'],[.050,0,'#6d6758'],[.089,.012,'#6b6c60'],[.085,.047,'#878775'],
    [.073,.059,'#a59c80'],[.055,.062,'#aea389'],[.039,.043,'#665e50'],[0,.043,'#746a56'],
  ],18,.85));
  sapMesh(root,'nut-press-cupped-anvil',anvilShape,sapPaintedMetal(resources,.53,.18),[.025,.050,.029]);
  const post=resources.geometry('nut-press-clevis-post',()=>new RoundedBoxGeometry(.040,.189,.118,2,.014));
  for(const x of [-.039,.090])sapMesh(root,`nut-press-bracket:${x}`,post,iron,[x,.151,-.207]);
  const pivot=sapAnchor(root,'nut-press-lever-pivot',[.025,.231,-.207]);
  const pin=resources.geometry('nut-press-pivot-pin',()=>turnSapProfile([[0,-.107],[.018,-.107],[.023,-.093],[.023,.093],[.018,.107],[0,.107]],12).rotateZ(Math.PI/2));
  sapMesh(root,'nut-press-hinge-pin',pin,bronze,[.025,.231,-.207]);
  const leverShape=resources.geometry('nut-press-curved-lever',()=>sweepSapTube([[0,0,-.021],[0,.004,.078],[0,.006,.191],[0,.011,.278],[0,.010,.417]],.024,0,12));
  sapMesh(pivot,'nut-press-handle-arm',leverShape,iron);
  const wrap=resources.geometry('nut-press-walnut-handle',()=>turnSapProfile([
    [0,-.075],[.025,-.075],[.032,-.066],[.036,-.048],[.033,.043],[.029,.065],[.016,.076],[0,.078],
  ],16).rotateX(Math.PI/2));
  sapMesh(pivot,'nut-press-real-handgrip',wrap,resources.material('#9c7047',.81),[0,.010,.383]);
  const grip=sapAnchor(pivot,'nut-press-palm-contact',[0,.011,.383]);
  const shoe=resources.geometry('nut-press-shoe',()=>new RoundedBoxGeometry(.112,.043,.082,2,.013));
  sapMesh(pivot,'nut-press-moving-ram',shoe,iron,[0,-.037,.232]);
  const jaw=sapAnchor(pivot,'nut-press-jaw-contact',[0,-.0585,.232]);
  const foot=sapAnchor(root,'nut-press-nut-seat',[.025,CHUCK_TOP,.029]);
  const shellScoop=resources.geometry('nut-press-shell-scoop',()=>turnSapProfile([
    [0,0], [.101,0], [.133,.013], [.148,.037], [.152,.057], [.144,.065], [.133,.055], [.111,.025], [0,.022],
  ],20,.83));
  sapMesh(root,'nut-press-empty-shell-tray',shellScoop,resources.material('#aa8e57',.80),[.387,0,-.169]);
  const kernelScoop=sapMesh(root,'nut-press-peeled-kernel-tray',shellScoop,resources.material('#987754',.86),[.389,0,.129]);
  kernelScoop.scale.set(.86,.86,.83);
  return {pivot,grip,foot,jaw};
}

function makeNutResidue(resources:Resources,root:THREE.Object3D,index:number) {
  const rind=resources.geometry('nut-press-cracked-shell',()=>turnSapProfile([
    [0,0], [.026,.003], [.047,.022], [.055,.044], [.047,.050], [.038,.045], [.031,.026], [0,.013],
  ],12,.77));
  const kernel=resources.geometry('nut-press-released-kernel',()=>turnSapProfile([
    [0,0],[.027,0],[.039,.011],[.040,.035],[.031,.057],[.021,.069],[0,.076],
  ],10,.91));
  const shells=[-1,1].map(side=>sapMesh(root,`nut-shell-${index+1}:${side}`,rind,resources.material('#895331',.85)));
  const meat=sapMesh(root,`nut-kernel-${index+1}`,kernel,resources.material('#dec395',.84));
  const grip=sapAnchor(meat,`nut-kernel-${index+1}-physical-grip`,[0,.031,.024]);
  function render(fraction:number,variant:string){
    const collect=workRamp(fraction,.51,.72),lift=.078*Math.sin(Math.PI*collect);
    for(const [i,half] of shells.entries()){
      const side=i?1:-1;
      half.visible=fraction>=.51;
      const mass=variant==='beech'?.82:1;
      half.scale.set(mass,mass*.83,mass*.96);
      half.position.set(THREE.MathUtils.lerp(.024+side*.040,.350+index*.041+side*.035,collect),
        THREE.MathUtils.lerp(CHUCK_TOP,.023+index*.004,collect)+lift,THREE.MathUtils.lerp(.022,-.182+side*.039,collect));
      half.rotation.set(.63+side*.6*collect,side*index*.36,side*(.74+.69*collect));
    }
    const serve=workRamp(fraction,.723,.965);
    meat.visible=fraction>=.51;
    meat.position.set(THREE.MathUtils.lerp(.024,.350+index*.037,serve),THREE.MathUtils.lerp(CHUCK_TOP,.019,serve)+.068*Math.sin(serve*Math.PI),
      THREE.MathUtils.lerp(.029,.111+(index%2)*.052,serve));
    meat.rotation.set(serve*.25,serve*(index+1),serve*.18);
    meat.scale.setScalar(variant==='beech'?.72:.83);
  }
  return {render,prop:{root:meat,grip}};
}

export function createExpeditionNutAction(resources:Resources,table:THREE.Group,groundAt:(x:number,z:number)=>number,onAttach?:(object:THREE.Object3D)=>void){
  const root=nutBench(resources,table,groundAt),press=nutPress(resources,root);
  const output=[-.171,.164].map((x,i)=>{
    const marker=sapAnchor(root,`nut-rations-slot-${i+1}`,[x,0,.208]);
    const ration=createExpeditionProcessedGood(resources,'nut-rations');marker.add(ration.root);
    return {marker,ration};
  });
  const raw=rawSlots.map((x,i)=>({
    seat:sapAnchor(root,`nut-raw-slot-${i+1}`,[x,0,.238]), variants:new Map<string,ExpeditionWorkProp>(),
    residue:makeNutResidue(resources,root,i),
    current:null as ExpeditionWorkProp|null,currentHeight:0,
  }));
  raw.forEach(({seat},index)=>{seat.rotation.y=(index-1)*.19;});
  const heights=new Map<string,number>();
  let rawCount=0,outputCount=0;

  function inputs(batches:readonly ProcessingBatch[],p:number|null){
    const portions=portionBatches(batches,raw.length);rawCount=portions.length;
    for(const [index,slot] of raw.entries()){
      const record=portions[index],local=p===null?-1:(p-WORK_START)/WORK_SPAN-index;
      if(slot.current)slot.current.root.visible=false;
      slot.current=null;
      const variant=record?.sourceId?expeditionGoodVariantForSource(record.sourceId)??'hazel':'hazel';
      slot.residue.render(record?local:-1,variant);
      if(!record)continue;
      let prop=slot.variants.get(variant);
      if(!prop){
        prop=createExpeditionGood(resources,'forest-nut','ground',variant)!;
        if(!heights.has(variant))heights.set(variant,new THREE.Box3().setFromObject(prop.root,true).max.y);
        slot.variants.set(variant,prop);root.add(prop.root);onAttach?.(prop.root);
      }
      slot.current=prop;
      const load=workRamp(local,.02,.245),flatten=workRamp(local,.398,.51);
      prop.root.visible=local<.51;
      prop.root.position.copy(slot.seat.position).lerp(press.foot.position,load);
      prop.root.position.y+=Math.sin(Math.PI*load)*.075;
      prop.root.rotation.set(0,slot.seat.rotation.y+.1*load,0);
      prop.root.scale.set(1+.08*flatten,1-.62*flatten,1+.08*flatten);
      slot.currentHeight=heights.get(variant)!*prop.root.scale.y;
    }
  }

  function stock(batches:readonly ProcessingBatch[],finished:number,preferInput=false){
    outputCount=Math.min(output.length,finished);
    const showRaw=preferInput||outputCount===0;
    inputs(showRaw?batches:[],null);press.pivot.rotation.x=LEVER_OPEN;
    for(const [i,{ration}] of output.entries())ration.root.visible=!showRaw&&i<outputCount;
  }

  function process(batches:readonly ProcessingBatch[],p:number,player:THREE.Vector3,fallback:number):ProcessingStep {
    inputs(batches,p);
    output.forEach(({ration})=>{ration.root.visible=false;});
    const scaled=(p-WORK_START)/WORK_SPAN,index=Math.min(raw.length-1,Math.max(0,Math.floor(scaled))),local=scaled-index;
    const slot=raw[index],portion=slot.current;
    // The rounded jaw meets the compressed top of this actual hazel or beech portion.
    const nutTop=CHUCK_TOP+(portion?slot.currentHeight:.04);
    let open=LEVER_OPEN,closed=.19;
    for(let i=0;i<14;i++){
      const angle=(open+closed)/2;
      const jawY=press.pivot.position.y+press.jaw.position.y*Math.cos(angle)-press.jaw.position.z*Math.sin(angle);
      if(jawY>nutTop)open=angle;else closed=angle;
    }
    const pressWeight=workRamp(local,.29,.399)*(1-workRamp(local,.526,.690));
    press.pivot.rotation.x=THREE.MathUtils.lerp(LEVER_OPEN,(open+closed)/2,pressWeight);
    const loading=!!portion&&local<.251;
    const sorting=!!portion&&local>=.679&&local<1;
    const point=worldPoint(loading?portion.grip:sorting?slot.residue.prop.grip:press.grip);
    const weight=loading?workRamp(local,-.13,.035)*(1-workRamp(local,.231,.25)):
      sorting?workRamp(local,.678,.722)*(1-workRamp(local,.963,1)):
      workRamp(local,.249,.319)*(1-workRamp(local,.617,.679));
    const hand=loading&&local>=.03&&local<.23?portion:sorting&&local>=.723&&local<.965?slot.residue.prop:null;
    return {pose:{name:loading?'place-nut-in-press':sorting?'sort-nut-kernel':'crack-forest-nut',facing:workFacing(player,point,fallback)+.29,
      bend:loading?.24:sorting?.36:.16,hands:{r:{point,weight}}},hand,heldName:hand?(loading?'forest-nut':'forest-nut-kernel'):null};
  }

  function stockMarker(item:string,storing:boolean){
    if(item==='nut-rations'){
      const slot=output[Math.max(0,Math.min(storing?outputCount:outputCount-1,output.length-1))];
      return storing?slot.marker:slot.ration.root;
    }
    if(!storing&&raw[0].current)return raw[0].current.root;
    return raw[storing?Math.min(rawCount,raw.length-1):0].seat;
  }
  stock([],0);
  return {root,stock,process,stockMarker};
}
