import * as THREE from 'three';
import {EXPEDITION_SUPPLY_TABLE,EXPEDITION_TIMBER_CRADLE} from '../content/expedition-work.ts';
import type {ExpeditionStoredBatch,ExpeditionWorkBatch,ExpeditionWorkItem} from '../content/expedition-work.ts';
import {createExpeditionWorkObject,expeditionWorkVariant} from './expedition-work-item.ts';
import {mountWorkProp} from './expedition-work-props.ts';
import type {ExpeditionWorkProp} from './expedition-work-props.ts';
import type {ExpeditionWorkTransfer} from './expedition-work-view.ts';
import type {Resources} from './resources.ts';

const items=['tree-resin','forest-seed','wood'] as const;
const storeAt=.55,liftAt=.44;

/** Sorted samples and the timber cradle expose the same stock the supply panel uses. */
export function createExpeditionSupplyStorage(resources:Resources,table:THREE.Group,groundAt:(x:number,z:number)=>number,
    onAttach?:(object:THREE.Object3D)=>void) {
  const deck=new THREE.Group();deck.name='forest-sample-sorting-tray';
  deck.position.set(0,EXPEDITION_SUPPLY_TABLE.top,.31);table.add(deck);
  const cradle=new THREE.Group();cradle.name='forest-timber-cradle';table.add(cradle);
  const layout=EXPEDITION_TIMBER_CRADLE;
  const location=table.localToWorld(new THREE.Vector3(layout.x,0,layout.z));
  const posts=[[-.87,-.21],[-.87,.21],[.87,-.21],[.87,.21]] as const;
  const heights=posts.map(([x,z])=>groundAt(location.x+x,location.z+z));
  const platform=Math.max(...heights)+.25;
  cradle.position.copy(table.worldToLocal(new THREE.Vector3(location.x,platform,location.z)));
  const box=resources.geometry('forest-supply-storage-box',()=>new THREE.BoxGeometry(1,1,1));
  function plank(host:THREE.Group,name:string,position:[number,number,number],size:[number,number,number],tint:string){
    const mesh=new THREE.Mesh(box,resources.material(tint,.88));mesh.name=name;mesh.position.set(...position);mesh.scale.set(...size);
    mesh.castShadow=mesh.receiveShadow=true;host.add(mesh);
  }
  plank(deck,'sorting-tray-base',[0,.018,0],[.51,.036,.31],'#a58250');
  for(const x of [-.245,.245])plank(deck,'sorting-tray-short-rim',[x,.044,0],[.022,.052,.31],'#896741');
  for(const z of [-.145,.145])plank(deck,'sorting-tray-long-rim',[0,.044,z],[.49,.052,.022],'#86633b');
  for(const [index,[x,z]] of posts.entries()){
    const length=platform-heights[index]+.04;
    plank(cradle,'timber-cradle-ground-support',[x,-length/2+.015,z],[.18,length,.17],index%2?'#776042':'#8d7049');
  }
  for(const x of [-.87,.87]){
    plank(cradle,'timber-cradle-cross-rail',[x,-.048,0],[.20,.096,.60],'#9b794b');
    for(const z of [-.245,.245])plank(cradle,'timber-cradle-stop',[x,.047,z],[.20,.094,.12],'#816744');
  }

  const markers=new Map<ExpeditionWorkItem,THREE.Object3D>();
  for(const [item,host,x,y,z] of [['tree-resin',deck,-.123,.036,0],['forest-seed',deck,.124,.036,0],['wood',cradle,0,0,0]] as const){
    const marker=new THREE.Object3D();marker.name=`stock-${item}`;marker.position.set(x,y,z);host.add(marker);markers.set(item,marker);
  }
  const models=new Map<string,ExpeditionWorkProp>();
  function update(batches:readonly ExpeditionStoredBatch[],transfer:ExpeditionWorkTransfer|null){
    for(const prop of models.values())prop.root.visible=false;
    for(const item of items){
      const moving=transfer?.item===item&&(transfer.kind==='store'||transfer.kind==='withdraw')?transfer:null;
      const batch=moving?.kind==='withdraw'&&moving.progress<liftAt?moving:
        batches.find(candidate=>candidate.item===item&&(!moving||moving.kind!=='store'||moving.progress>=storeAt||
          candidate.sourceId!==moving.sourceId||candidate.quantity>(moving.quantity??1)));
      if(!batch)continue;
      const key=JSON.stringify([item,expeditionWorkVariant(batch),batch.wood?.lengthMm,batch.wood?.thicknessMm]);
      let prop=models.get(key);
      if(!prop){
        prop=createExpeditionWorkObject(resources,batch,'ground');models.set(key,prop);table.add(prop.root);onAttach?.(prop.root);
      }
      prop.root.visible=true;
      mountWorkProp(prop.root,markers.get(item)!);
    }
  }
  return {update,marker:(batch:ExpeditionWorkBatch)=>markers.get(batch.item)??null};
}
