import * as THREE from 'three';
import {EXPEDITION_PROCESSING_STANDS,EXPEDITION_SUPPLY_TABLE,expeditionWorkStation} from '../content/expedition-work.ts';
import type {ExpeditionStoredBatch,ExpeditionWorkStock} from '../content/expedition-work.ts';
import {createExpeditionDryingAction} from './expedition-drying-action.ts';
import {createExpeditionNutAction} from './expedition-nut-action.ts';
import {createExpeditionKindlingAction} from './expedition-kindling-action.ts';
import {processingInputs} from './expedition-processing-materials.ts';
import type {ProcessingAction,ProcessingBatch,ProcessingStep} from './expedition-processing-materials.ts';
import type {ExpeditionWorkTransfer} from './expedition-work-view.ts';
import type {Resources} from './resources.ts';

export {createExpeditionProcessedGood} from './expedition-processed-goods.ts';
export type {ExpeditionProcessedGood} from './expedition-processed-goods.ts';

const outputs={fruit:'dried-forest-fruit',fungi:'dried-mushroom',nuts:'nut-rations',kindling:'scrap-fuel'} as const;

function processingStation(item:string){
  const station=expeditionWorkStation(item);
  if(station==='fruit'||station==='fungi'||station==='nuts'||station==='kindling')return station;
  return null;
}

/** Workbench presentation consumes one committed stock view and the current recipe's actual deltas. */
export function createExpeditionProcessing(resources:Resources,table:THREE.Group,_loose:THREE.Group,
    groundAt:(x:number,z:number)=>number,onAttach?:(object:THREE.Object3D)=>void){
  const fruit=createExpeditionDryingAction(resources,'fruit',onAttach),fungi=createExpeditionDryingAction(resources,'fungi',onAttach);
  const nuts=createExpeditionNutAction(resources,table,groundAt,onAttach),kindling=createExpeditionKindlingAction(resources,table,groundAt,onAttach);
  fruit.root.position.set(EXPEDITION_SUPPLY_TABLE.fruitX,EXPEDITION_SUPPLY_TABLE.top,EXPEDITION_SUPPLY_TABLE.fruitZ);
  const fungusStand=EXPEDITION_PROCESSING_STANDS.fungi;
  fungi.root.position.set(fungusStand.x,fungusStand.height,fungusStand.z);
  table.add(fruit.root,fungi.root);
  const displays={fruit,fungi,nuts,kindling};
  let stockSignature='';
  let handoff:{item:string;storing:boolean;marker:THREE.Object3D}|null=null;

  function benchStock(stock:ExpeditionWorkStock,transfer?:ExpeditionWorkTransfer|null,active?:ProcessingAction|null,
      storedBatches?:readonly ExpeditionStoredBatch[]){
    const showingTransfer=transfer?.kind==='store'||transfer?.kind==='withdraw'?transfer:null;
    const phase=showingTransfer&&(showingTransfer.kind==='store'?showingTransfer.progress<.55:showingTransfer.progress<.44);
    if(!showingTransfer||handoff?.item!==showingTransfer.item||handoff?.storing!==(showingTransfer.kind==='store'))handoff=null;
    const signature=JSON.stringify([storedBatches??stock,showingTransfer?.item,showingTransfer?.kind,showingTransfer?.sourceId,
      showingTransfer?.wood,showingTransfer?.quantity,phase,active?.recipeId]);
    if(signature===stockSignature)return;
    stockSignature=signature;
    const working=active?processingStation(active.recipeId):null;
    const staged:ProcessingBatch[]=storedBatches?storedBatches.map(({item,quantity,sourceId,wood})=>({itemId:item,quantity,sourceId,wood})):
      Object.entries(stock).map(([itemId,quantity])=>({itemId,quantity}));
    const transferStation=showingTransfer&&processingStation(showingTransfer.item);
    if(showingTransfer&&transferStation&&phase){
      const {item,kind,sourceId,wood}=showingTransfer;
      if(kind==='withdraw')staged.unshift({itemId:item,quantity:1,sourceId,wood});
      else{
        const batch=staged.find(record=>record.itemId===item&&(!sourceId||record.sourceId===sourceId));
        if(batch)batch.quantity=Math.max(0,batch.quantity-1);
      }
    }
    for(const station of ['fruit','fungi','nuts','kindling'] as const){
      if(station===working)continue;
      const output=outputs[station];
      const finished=staged.reduce((count,batch)=>count+(batch.itemId===output?batch.quantity:0),0);
      const materials=staged.filter(batch=>batch.quantity>0&&batch.itemId!==output&&processingStation(batch.itemId)===station);
      const showingRaw=transferStation===station&&showingTransfer!.item!==output;
      displays[station].stock(materials,finished,showingRaw);
    }
    if(showingTransfer&&transferStation&&phase){
      const {item,kind}=showingTransfer,storing=kind==='store';
      handoff={item,storing,marker:displays[transferStation].stockMarker(item,storing)};
    }
  }

  function process(action:ProcessingAction,progress:number,player:THREE.Vector3,facing:number):ProcessingStep|null {
    const batches=processingInputs(action);
    switch(action.recipeId){
      case 'dry-fruit':return {pose:fruit.process(batches,progress,player,facing),hand:null,heldName:null};
      case 'dry-mushrooms':return {pose:fungi.process(batches,progress,player,facing),hand:null,heldName:null};
      case 'prepare-nuts':return nuts.process(batches,progress,player,facing);
      case 'split-kindling':return kindling.process(batches,progress,player,facing);
      default:return null;
    }
  }

  function stockMarker(itemId:string,storing:boolean){
    if(handoff?.item===itemId&&handoff.storing===storing)return handoff.marker;
    const station=processingStation(itemId);
    return station?displays[station].stockMarker(itemId,storing):null;
  }

  return {benchStock,process,stockMarker};
}
