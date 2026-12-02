import * as THREE from 'three';
import {EXPEDITION_PROCESSING_STANDS} from '../content/expedition-work.ts';
import {createExpeditionGood} from './expedition-goods.ts';
import {createExpeditionProcessedGood} from './expedition-processed-goods.ts';
import type {ProcessingBatch,ProcessingStep} from './expedition-processing-materials.ts';
import {sapAnchor,sapMesh,sapPaintedMetal,sweepSapTube,turnSapProfile} from './expedition-sap-geometry.ts';
import {mountWorkProp,placeWorkProp,workFacing,workRamp,worldPoint,worldRotation} from './expedition-work-props.ts';
import type {ExpeditionWorkProp} from './expedition-work-props.ts';
import type {Resources} from './resources.ts';

const CUT_AT=[.405,.673] as const;
const SPLIT_AT=.684;
const LOCAL_X=new THREE.Vector3(1,0,0),DOWN=new THREE.Vector3(0,-1,0);

function kindlingBlock(resources:Resources,table:THREE.Group,groundAt:(x:number,z:number)=>number) {
  const {x,z,height,halfWidth}=EXPEDITION_PROCESSING_STANDS.kindling;
  const at=table.localToWorld(new THREE.Vector3(x,0,z));
  const feet=[[0,0],[-.30,0],[.30,0],[0,-.30],[0,.30]].map(([dx,dz])=>groundAt(at.x+dx,at.z+dz));
  at.y=Math.max(...feet)+height;
  const root=new THREE.Group();root.name='forest-kindling-splitting-block';table.add(root);
  root.position.copy(table.worldToLocal(at.clone()));
  const baseY=Math.min(...feet)-at.y-.02;
  const stumpShape=resources.own(turnSapProfile([
    [0,baseY,'#5e4d3c'], [halfWidth*.83,baseY,'#665340'],[halfWidth,baseY+.065,'#796348'],
    [.37,-.31,'#69553c'],[.349,-.115,'#796346'],[.366,-.026,'#8e724f'],[.349,-.003,'#a28258'],
    [.332,0,'#d0ad79'],[.291,0,'#be975f'],[.271,0,'#c9a470'],[.224,0,'#ae8755'],[.201,0,'#c9a575'],
    [.151,0,'#b58b55'],[.108,0,'#d0a673'],[.071,0,'#a78053'],[.040,0,'#c6a273'],[0,0,'#b9905d'],
  ],18,.95));
  sapMesh(root,'kindling-wood-grain-anvil',stumpShape,sapPaintedMetal(resources,.91,0));
  const peg=resources.geometry('kindling-stock-chock',()=>turnSapProfile([
    [0,-.041],[.023,-.041],[.027,0],[.023,.047],[.017,.057],[0,.057],
  ],10));
  for(const x of [-.228,.204])sapMesh(root,`kindling-stock-stop:${x}`,peg,resources.material('#9b7f57',.88),[x,0,-.152]);
  return root;
}

function splittingHatchet(resources:Resources) {
  const root=new THREE.Group();root.name='forest-splitting-hatchet';
  const wood=resources.material('#9b6e46',.80),steel=resources.material('#69716b',.43),edgeMetal=resources.material('#9ea59c',.37);
  const handle=resources.geometry('kindling-hatchet-handle',()=>sweepSapTube([
    [-.004,0,-.009],[0,.090,.003],[0,.224,.014],[0,.390,.005],[0,.544,-.003],[0,.599,-.005],
  ],.027,0,18));
  sapMesh(root,'kindling-hatchet-carved-handle',handle,wood);
  const axe=resources.geometry('kindling-hatchet-beveled-head',()=>{
    const outline=new THREE.Shape();
    outline.moveTo(-.043,-.046);outline.lineTo(.029,-.050);outline.lineTo(.119,-.072);
    outline.quadraticCurveTo(.153,-.013,.123,.073);outline.lineTo(.027,.045);outline.lineTo(-.044,.042);outline.closePath();
    return new THREE.ExtrudeGeometry(outline,{depth:.032,curveSegments:5,bevelEnabled:true,bevelSegments:2,bevelThickness:.006,bevelSize:.006,steps:1})
      .translate(0,0,-.016).rotateY(-Math.PI/2);
  });
  sapMesh(root,'kindling-hatchet-steel-head',axe,steel,[0,.545,0]);
  const gleam=resources.geometry('kindling-hatchet-edge',()=>sweepSapTube([
    [0,.476,.124],[0,.507,.135],[0,.551,.141],[0,.585,.137],[0,.615,.126],
  ],.006,0,9,7));
  sapMesh(root,'kindling-hatchet-ground-bevel',gleam,edgeMetal);
  const grip=sapAnchor(root,'kindling-hatchet-palm-contact',[0,.169,.011]);
  const edge=sapAnchor(root,'kindling-hatchet-edge-impact',[0,.551,.144]);
  return {root,grip,edge};
}

export function createExpeditionKindlingAction(resources:Resources,table:THREE.Group,groundAt:(x:number,z:number)=>number,onAttach?:(object:THREE.Object3D)=>void) {
  const root=kindlingBlock(resources,table,groundAt);
  const stockSeat=sapAnchor(root,'kindling-stock-on-block',[0,0,-.079]);
  const axe=splittingHatchet(resources);root.add(axe.root);
  axe.root.rotation.z=-Math.PI/2;
  const bounds=new THREE.Box3().setFromObject(axe.root,true);
  const holderTop=.300;
  const fork=resources.geometry('kindling-hatchet-fork',()=>sweepSapTube([
    [0,-.031,-.012],[0,.122,-.014],[0,.233,-.008],[0,.277,.007],[0,.278,.038],[0,.310,.062],
  ],.022,0,12));
  for(const x of [-.207,.103])sapMesh(root,`kindling-hatchet-rest-fork:${x}`,fork,resources.material('#5e6152',.64),[x,0,.219]);
  const rest=sapAnchor(root,'kindling-hatchet-parked',[-.284,holderTop-bounds.min.y,.244]);
  rest.rotation.z=-Math.PI/2;
  const raw=new Map<string,ExpeditionWorkProp>();let visibleRaw:ExpeditionWorkProp|null=null;
  const cuts=[-.151,.152].map((x,i)=>sapAnchor(root,`kindling-edge-stop-${i+1}`,[x,.075,-.080]));
  const results=[-.194,0,.194].map((x,i)=>{
    const marker=sapAnchor(root,`kindling-three-output-slot-${i+1}`,[x,0,.009]);
    marker.rotation.y=Math.PI/2+(i-1)*.10;
    const portion=createExpeditionProcessedGood(resources,'scrap-fuel');root.add(portion.root);
    return {marker,portion};
  });
  const scarShape=resources.geometry('kindling-light-axe-score',()=>turnSapProfile([[0,0],[.018,0],[.034,.002],[.031,.008],[0,.011]],12,.24));
  const scar=sapMesh(root,'kindling-fresh-score',scarShape,resources.material('#caaa7a',.88));
  let outputCount=0;

  function stageRaw(batches:readonly ProcessingBatch[]) {
    if(visibleRaw)visibleRaw.root.visible=false;
    const batch=batches.find(batch=>batch.itemId==='branch');
    if(!batch){visibleRaw=null;return null;}
    const variant=batch.wood?.straightness==='curved'?'curved':'straight';
    let prop=raw.get(variant);
    if(!prop){prop=createExpeditionGood(resources,'branch','ground',variant)!;raw.set(variant,prop);root.add(prop.root);onAttach?.(prop.root);}
    visibleRaw=prop;
    prop.root.position.copy(stockSeat.position);prop.root.quaternion.copy(stockSeat.quaternion);prop.root.visible=true;
    return prop;
  }

  function stopOnWood(prop:ExpeditionWorkProp,cut:THREE.Object3D) {
    prop.root.updateWorldMatrix(true,true);
    const x=cut.position.x;
    let hit:THREE.Vector3|null=null;
    const ray=new THREE.Raycaster();
    for(const offset of [-.015,0,.022,.044,.066,.091,.113,.137,.161]){
      const origin=root.localToWorld(new THREE.Vector3(x,.36,stockSeat.position.z+offset));
      ray.set(origin,DOWN);
      const point=ray.intersectObject(prop.root,true)[0]?.point;
      if(point&&(!hit||point.y>hit.y))hit=point;
    }
    if(hit)cut.position.copy(root.worldToLocal(hit));
  }

  function stock(batches:readonly ProcessingBatch[],finished:number,preferInput=false){
    outputCount=Math.min(results.length,finished);
    const showRaw=preferInput||outputCount===0;
    stageRaw(showRaw?batches:[]);scar.visible=false;
    mountWorkProp(axe.root,rest);
    for(const [index,{portion,marker}] of results.entries()){
      mountWorkProp(portion.root,marker);
      portion.root.visible=!showRaw&&index<outputCount;
    }
  }

  function process(batches:readonly ProcessingBatch[],p:number,player:THREE.Vector3,fallback:number):ProcessingStep {
    const branch=stageRaw(batches);
    if(branch){
      cuts.forEach(cut=>stopOnWood(branch,cut));
      branch.root.visible=p<SPLIT_AT;
    }
    scar.position.copy(cuts[0].position).y+=.001;
    scar.visible=!!branch&&p>=CUT_AT[0]&&p<SPLIT_AT;
    for(const [index,{portion,marker}] of results.entries()){
      portion.root.visible=!!branch&&p>=SPLIT_AT;
      const spread=workRamp(p,SPLIT_AT+index*.009,.839+index*.022);
      portion.root.position.set(marker.position.x*(.44+.56*spread),Math.sin(Math.PI*spread)*(.09+index*.018),
        THREE.MathUtils.lerp(stockSeat.position.z,marker.position.z,spread));
      portion.root.rotation.set(.26*Math.sin(Math.PI*spread),THREE.MathUtils.lerp(0,marker.rotation.y,spread),.16*Math.sin(Math.PI*spread));
    }
    mountWorkProp(axe.root,rest);
    const armed=p>.10&&p<.944;
    if(armed){
      const pass=p<.480?0:1;
      const start=pass===0?.16:.480,impact=CUT_AT[pass];
      const up=workRamp(p,start,start+.103),down=workRamp(p,start+.103,impact);
      const raised=up*(1-down),bounce=workRamp(p,impact+.006,impact+.052)*(1-workRamp(p,impact+.052,impact+.099));
      const edge=worldPoint(cuts[pass]);
      edge.y+=.335*raised+.045*bounce;
      edge.z+=.159*raised;
      const gripBlend=workRamp(p,.10,.167)*(1-workRamp(p,.752,.944));
      const parkedGrip=worldPoint(axe.grip),parkedRotation=worldRotation(rest);
      const striking=worldRotation(root).multiply(new THREE.Quaternion().setFromAxisAngle(LOCAL_X,-2.61+.91*raised));
      placeWorkProp(axe.root,axe.edge,edge,striking);
      if(gripBlend<1){
        const grip=parkedGrip.lerp(worldPoint(axe.grip),gripBlend);
        grip.y+=.075*Math.sin(Math.PI*gripBlend);
        placeWorkProp(axe.root,axe.grip,grip,parkedRotation.slerp(striking,gripBlend));
      }
    }
    const point=worldPoint(axe.grip);
    const weight=workRamp(p,.025,.094)*(1-workRamp(p,.932,.992));
    return {pose:{name:armed?'split-kindling':'take-kindling-hatchet',facing:workFacing(player,point,fallback)+.19,
      bend:.515-.145*Math.sin(p*Math.PI),hands:{r:{point,weight}}},
      hand:armed?axe:null,heldName:armed?'kindling-hatchet':null};
  }

  function stockMarker(item:string,storing:boolean){
    if(item==='branch')return !storing&&visibleRaw?visibleRaw.root:stockSeat;
    const slot=results[Math.max(0,Math.min(storing?outputCount:outputCount-1,results.length-1))];
    return storing?slot.marker:slot.portion.root;
  }
  stock([],0);
  return {root,stock,process,stockMarker};
}
