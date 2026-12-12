import {CAMP_POST} from '../content/camp-post.ts';
import {HOUSING} from '../content/housing.ts';
import {lifeDayAt} from './local-clock.ts';
import {inventoryTransaction} from './inventory.ts';
import {isItemRecord} from './item-data.ts';
import {itemProperties} from './item-properties.ts';
import {canonicalInstances} from './owned-items.ts';
import type {OwnedItem} from './owned-items.ts';
import type {GameState} from './state.ts';
import type {NpcVisitEvent} from './npc-visit.ts';

type Letter={topic:string;to:'snail'|'neighbour';variant:0|1;sentAt:number;replyAt:number|null};
type Post={version:1;letter:Letter|null;last:Letter|null;round:number};
export const mountedNoteBox=(item:OwnedItem)=>item.definitionId===HOUSING.noteBox.definitionId&&
  item.location.kind==='mounted'&&item.location.hostId===HOUSING.noteBox.hostId&&item.location.slotId===HOUSING.noteBox.slotId;
export const snailPost=(item:OwnedItem)=>itemProperties(item).traits.some(t=>t.id==='housing.snail-post'&&t.value>0);
function validLetter(raw:unknown):raw is Letter{
  return isItemRecord(raw)&&CAMP_POST.topics.some(t=>t.id===raw.topic)&&(raw.to==='snail'||raw.to==='neighbour')&&
    (raw.variant===0||raw.variant===1)&&typeof raw.sentAt==='number'&&Number.isFinite(raw.sentAt)&&raw.sentAt>=0&&
    (raw.replyAt===null?raw.to==='neighbour':typeof raw.replyAt==='number'&&Number.isFinite(raw.replyAt)&&raw.replyAt>=raw.sentAt);
}
/** Preserve unrecognized records without guessing at their contents. */
export function readPost(item:OwnedItem):Post|null{
  const raw=item.post;
  if(raw===undefined)return {version:1,letter:null,last:null,round:0};
  if(!isItemRecord(raw)||raw.version!==1||typeof raw.round!=='number'||!Number.isSafeInteger(raw.round)||raw.round<0||
    raw.letter!==null&&!validLetter(raw.letter)||raw.last!==null&&(!validLetter(raw.last)||raw.last.replyAt===null))return null;
  return raw as Post;
}
export const arrived=(letter:Letter,time:number)=>letter.replyAt!==null&&time>=letter.replyAt;
function savePost(host:GameState,item:OwnedItem,post:Post){
  const inventory=inventoryTransaction(host.inventory,[]);
  inventory.instances=canonicalInstances(inventory.instances!.map(i=>i.instanceId===item.instanceId?{...i,post}:i));
  host.inventory=inventory;
}
/** Called once on actual arrival in camp. A visitor who turns back en route leaves no reply. */
export function deliverNeighbourReply(host:GameState,event:NpcVisitEvent){
  if(event.type!=='arrived'||event.visitId!==host.npcs?.['ridge-neighbour'].visit.active?.id||event.time!==host.time)return false;
  const box=host.inventory.instances?.find(mountedNoteBox);
  if(!box)return false;
  const post=readPost(box),letter=post?.letter;
  if(!post||!letter||letter.to!=='neighbour'||letter.replyAt!==null||letter.sentAt>event.time)return false;
  savePost(host,box,{...post,letter:{...letter,replyAt:event.time}});
  return true;
}
/** One pending note and the last opened reply travel with the physical box. */
export function editPost(host:GameState,item:OwnedItem,action:string){
  if(!mountedNoteBox(item))return '先把纸条箱挂到木屋门左边。';
  const post=readPost(item);
  if(!post)return '纸条上的字看不清，先照原样留着。';
  const {letter}=post;
  if(action==='open'){
    if(!letter||!arrived(letter,host.time))return '还没有回信。';
    savePost(host,item,{...post,letter:null,last:letter,round:post.round+1});
    return '拆开了回信。最近的一封会留在箱里。';
  }
  if(action==='withdraw'&&letter?.to==='neighbour'&&letter.replyAt===null){
    savePost(host,item,{...post,letter:null});
    return '收回了留给阿榆的纸条。';
  }
  if(letter)return '箱里已经有封信了。';
  if(post.last&&lifeDayAt(host.time)===lifeDayAt(post.last.sentAt))return '今天写过信了，明早再写吧。';
  const [to,id]=action.split(':');
  const topic=CAMP_POST.topics.find(t=>t.id===id);
  if((to!=='snail'&&to!=='neighbour')||!topic||action!==to+':'+id||to==='snail'&&!snailPost(item))return '这张纸条暂时寄不出去。';
  const replyAt=to==='snail'?host.time+CAMP_POST.snailSeconds:null;
  savePost(host,item,{...post,letter:{topic:id,to,variant:post.round%2===0?0:1,sentAt:host.time,replyAt}});
  return to==='snail'?'蜗牛背着信出发了。':'纸条留好了，等阿榆下次来。';
}
