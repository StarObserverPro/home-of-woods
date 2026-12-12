import {GUEST_DISHES,GUEST_HEARTH,HEARTH_TALES} from '../content/npcs/ridge-neighbour/hearth.ts';
import type {GuestDishId} from '../content/npcs/ridge-neighbour/hearth.ts';
import {NPC_VISIT} from '../content/npc-visit.ts';
import {preparedFoodLabel} from '../content/food.ts';
import {calendarAt} from './local-clock.ts';
import {inventoryTransaction,recognizedStack,stackIdentity} from './inventory.ts';
import type {InventoryStack} from './inventory.ts';
import {isAvailableMaterial} from './transport-location.ts';
import {recordNpcDialogue,rememberNpcEvent} from './npc-memory.ts';
import type {NpcActivityTarget,NpcVisit} from './npc-visit.ts';
import type {GameState} from './state.ts';

// Only objective facts for this visit. Recall lives in the NPC's separate, fading memory.
export type GuestHearth={served?:GuestDishId;helped?:true;tale?:number;reply?:0|1};
export function validGuestHearth(raw:unknown):boolean{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return false;
  const h=raw as GuestHearth;
  return Object.keys(h).every(k=>['served','helped','tale','reply'].includes(k))&&
    (h.served===undefined||typeof h.served==='string'&&Object.hasOwn(GUEST_DISHES,h.served))&&
    (h.helped===undefined||h.helped===true)&&
    (h.tale===undefined||Number.isInteger(h.tale)&&h.tale>=0&&h.tale<HEARTH_TALES.length)&&
    (h.reply===undefined||h.tale!==undefined&&(h.reply===0||h.reply===1));
}

export const guestAtHearth=(visit:NpcVisit)=>!visit.route.length&&Math.hypot(visit.position.x-GUEST_HEARTH.stand.x,visit.position.z-GUEST_HEARTH.stand.z)<.25;
const edible=(s:InventoryStack):s is InventoryStack & {itemId:GuestDishId}=>Object.hasOwn(GUEST_DISHES,s.itemId)&&s.quantity>0&&!s.wood&&recognizedStack(s)&&isAvailableMaterial(s);
const activity=(v:NpcVisit)=>v.activity?.id==='hearth:taste'||v.activity?.id==='hearth:fan';
const declining=(visit:NpcVisit,time:number)=>visit.leaveRequested||visit.phase==='leaving'||visit.deadlineAt-time<GUEST_HEARTH.tasteSeconds;

/** The invitation can be suggested by dialogue. Only a later player action serves a portion. */
export function guestInvitation(state:GameState,free:boolean,showMenu:boolean):NpcActivityTarget{
  const v=state.npcs?.['ridge-neighbour'].visit.active;
  const reason=!free?'火塘旁有点挤，我先在外边等一会儿。':
    !v?'我还在路上呢。':v.hearth?.served?'我吃饱啦，这份你留着。':
    declining(v,state.time)?'我得趁天还看得清赶路，下回吧。':
    showMenu&&!state.inventory.stacks.some(edible)?'还没有做好的饭，我先去烤烤火吧。':'';
  return {id:'neighbour:meal',abilityId:'share-meal',label:'到火塘边等你',available:!reason,reason,
    target:GUEST_HEARTH.stand,autonomous:false,durationSeconds:GUEST_HEARTH.invitationSeconds};
}

/** Only the existing visit's short action timer runs. These are never planner or dialogue capabilities. */
export function hearthGestureTarget(visit:NpcVisit|undefined|null,free:boolean):NpcActivityTarget[]{
  const a=visit?.activity;
  if(!visit||!a||!activity(visit)&&a.id!=='hearth:wait')return [];
  return [{...a,available:free&&guestAtHearth(visit),autonomous:false}];
}

type Choice={id:string;label:string};
export type GuestHearthView={
  atFire:boolean;servings:Choice[];invite:boolean;help:Choice|null;story:Choice[];prompt:string;
};
export function hearthView(state:GameState,visit:NpcVisit,free:boolean):GuestHearthView{
  const atFire=guestAtHearth(visit);
  const view:GuestHearthView={atFire,servings:[],invite:false,help:null,story:[],prompt:''};
  if(!free||declining(visit,state.time)||activity(visit))return view;
  const h=visit.hearth??{};
  if(!atFire){
    view.invite=!h.served&&visit.activity?.abilityId!=='share-meal'&&state.inventory.stacks.some(edible);
    return view;
  }
  const prefix='hearth:'+visit.id+':';
  if(!h.served){
    // Stable selection within a particular inventory revision. The UI cycles servings instead of adding a long menu.
    const seen=new Set<string>();
    state.inventory.stacks.forEach((stack,i)=>{
      if(!edible(stack))return;
      const name=preparedFoodLabel(stack.itemId,stack.food)?.name??GUEST_DISHES[stack.itemId].name;
      if(seen.has(name))return;
      seen.add(name);view.servings.push({id:prefix+'serve:'+state.inventory.revision+':'+i,label:name});
    });
  }
  const job=state.food.cooking;
  if(!h.helped&&!job&&visit.activity?.id!=='hearth:wait')
    view.help={id:prefix+'wait',label:'下锅时搭把手？'};
  if(!h.helped&&job&&canFan(state))
    view.help={id:prefix+'fan:'+job.startedAt,label:'请他扇扇火'};
  if(h.tale!==undefined&&h.reply===undefined){
    const tale=HEARTH_TALES[h.tale];view.prompt=tale.opening;
    view.story=tale.answers.map(([label],i)=>({id:prefix+'reply:'+h.tale+':'+i,label}));
  }else if(h.tale===undefined&&(h.served||calendarAt(state.time).hour>=GUEST_HEARTH.dinnerHour)){
    view.story=[{id:prefix+'story',label:h.served?'讲讲山那边的事？':'围炉夜话'}];
  }
  return view;
}

function canFan(state:GameState){
  const job=state.food.cooking;
  return job&&job.startedAt+job.durationSeconds-state.time>GUEST_HEARTH.secondsSaved+GUEST_HEARTH.fanSeconds;
}
function fan(state:GameState,v:NpcVisit){
  const job=state.food.cooking!,topic='fan-fire',memoryId=v.id+':'+topic;
  const npc=state.npcs!['ridge-neighbour'];
  const memory=rememberNpcEvent(npc.memory,{id:memoryId,day:calendarAt(state.time).day,kind:'shared-activity',
    topic,gist:'在营地帮主人照看过炉火。',details:[{id:'detail',text:'我拿蒲扇扇了扇火。'}]});
  const message='往旁边挪挪，别让灰扑着。';
  // Keep the original inputs and completion handler. There is still time on the fire.
  state.food={...state.food,cooking:{...job,durationSeconds:job.durationSeconds-GUEST_HEARTH.secondsSaved}};
  npc.memory=memory;v.hearth={...v.hearth,helped:true};v.lastMessage=message;v.phase='activity';v.attention='engaged';
  v.activity={id:'hearth:fan',abilityId:topic,label:'在帮忙扇火',target:{...v.position},
    remainingSeconds:GUEST_HEARTH.fanSeconds,shared:true,started:true};
  return {ok:true as const,message,events:[],memoryId};
}
/** Prior consent belongs to the short wait activity. Walking off, a blocked stand or departure cancels it. */
export function assistPendingMeal(state:GameState){
  const v=state.npcs?.['ridge-neighbour'].visit.active;
  if(v?.activity?.id!=='hearth:wait'||v.hearth?.helped||declining(v,state.time)||!guestAtHearth(v)||!canFan(state))return;
  return fan(state,v);
}

export function chooseHearthAction(state:GameState,id:string,free:boolean,focused:boolean){
  const fail=(message:string)=>({ok:false as const,message,events:[]});
  const npc=state.npcs?.['ridge-neighbour'],v=npc?.visit.active;
  if(!npc||!v||!guestAtHearth(v)||Math.hypot(state.player.x-v.position.x,state.player.z-v.position.z)>NPC_VISIT.interactionReach)
    return fail('先到火塘边来。');
  if(focused||state.workshop.job||state.forestry.active||
      [state.gathering.action,state.ritual].some(action=>action&&['approaching','performing'].includes(action.phase)))
    return fail('你先忙手上的活。');
  if(declining(v,state.time))return fail('我得赶路了，下回吧。');
  const choices=hearthView(state,v,free);
  const serving=choices.servings.find(s=>s.id===id);
  const h:GuestHearth={...v.hearth};
  const day=calendarAt(state.time).day;
  let inventory=state.inventory,food=state.food,memory=npc.memory;
  let player:string,message:string,topic:string,gist:string,detail:string;
  let gesture:'taste'|'wait'|undefined;
  if(serving){
    const stack=inventory.stacks[Number(id.split(':').at(-1))];
    if(!stack||!edible(stack))return fail('这份先留着吧。');
    inventory=inventoryTransaction(inventory,[{...stackIdentity(stack),delta:-1}]);
    h.served=stack.itemId;gesture='taste';
    player='尝尝这份'+serving.label+'。';message=GUEST_DISHES[stack.itemId].thanks;
    topic='share-meal';gist='在营地的火塘边吃过主人留给我的饭。';detail='那天吃的是'+serving.label+'。';
  }else if(choices.help?.id===id){
    player='搭把手，帮我扇两下？';
    if(food.cooking)return {...fan(state,v),player};
    gesture='wait';message='行，你先下锅。我在这儿等一会儿。';
    topic=gist=detail='';
  }else{
    const choice=choices.story.findIndex(s=>s.id===id);if(choice<0)return fail('刚才那件事已经过去了。');
    player=choices.story[choice].label;
    if(h.tale===undefined){
      h.tale=(Math.abs(state.seed)%HEARTH_TALES.length+v.index-1)%HEARTH_TALES.length;
      message=HEARTH_TALES[h.tale].opening;
    }else{
      h.reply=choice===0?0:1;
      message=HEARTH_TALES[h.tale].answers[h.reply][1];
    }
    topic=h.reply===undefined?'':'hearth-tale';gist='和主人在火塘边聊起山那边的趣事。';
    detail='说到'+HEARTH_TALES[h.tale].subject+'，主人问：“'+player+'”';
  }
  const memoryId=topic?v.id+':'+topic:'';
  if(memoryId)memory=rememberNpcEvent(memory,{id:memoryId,day,kind:'shared-activity',topic,gist,importance:2,details:[{id:'detail',text:detail}]});
  memory=recordNpcDialogue(memory,{day,player,npc:message});
  // No scene callback, text prompt or autonomous action can charge the host.
  Object.assign(state,{inventory,food});npc.memory=memory;
  v.hearth=h;v.lastMessage=message;v.attention='engaged';
  v.activity=gesture?{
    id:'hearth:'+gesture,abilityId:gesture==='taste'?'share-meal':'wait-to-help',label:gesture==='taste'?'在吃你留的饭':'在等你下锅',
    target:{...v.position},remainingSeconds:gesture==='taste'?GUEST_HEARTH.tasteSeconds:GUEST_HEARTH.invitationSeconds,shared:true,started:true,
  }:null;
  v.phase=gesture?'activity':'waiting';
  return {ok:true as const,message,player,events:[],memoryId};
}
