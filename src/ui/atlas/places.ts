import {CABIN, GIANT, TENT, WAYPOINTS, type Point} from '../../content/world.ts';
import {CAMP_PROPS} from '../../content/scene-props.ts';
import {WORKBENCH} from '../../content/workshop.ts';
import {WOODCRAFT} from '../../content/woodcraft.ts';
import {CAMP_VISITOR} from '../../content/characters.ts';
import {CAMP_FOREST_TRAIL, EXPEDITION_BY_ID} from '../../content/forest-expedition.ts';
import {TRAIL_RESTS, type TrailRest} from '../../content/trail-rest.ts';
import type {ArtIconName} from '../art-icons.ts';

/** A mark is attached to the object. A route may end beside it, on a safe stand. */
export type Place = {
  id:string; name:string; category:'camp'|'view'; note:string; icon:ArtIconName;
  mark:Point; goal?:Point; rest?:TrailRest; caption?:string; legend?:string;
};

const scenicIcons:Record<string,ArtIconName>={
  home:'tent',lookout:'camera',giant:'forest-leaf',creek:'weather-rain',bridge:'repair','east-bank':'forest-seed',
};
export const places:Place[]=[
  {id:'tent',mark:TENT,name:'帐篷',icon:'tent',category:'camp',note:'掀开门帘，进帐篷歇歇。'},
  {id:CAMP_PROPS.logs.id,mark:CAMP_PROPS.logs,name:'原木架',icon:'log-rack',category:'camp',note:'把原木、中小料和碎柴分开存好。也可以选原木开料。'},
  {id:WOODCRAFT.id,mark:WOODCRAFT,name:'木料堆',icon:'wood-log',category:'camp',note:'在围框里摆放已入库的木料，也能把它们收回仓库。'},
  {id:WORKBENCH.id,mark:WORKBENCH,name:'工作台',icon:'workbench',category:'camp',note:'学图纸，做家具和日用品。'},
  {id:CAMP_VISITOR.id,mark:CAMP_VISITOR,name:'行商',icon:'trade',category:'camp',note:'看看货车上有什么，听听路上的见闻。'},
  {id:CAMP_PROPS.altar.id,mark:CAMP_PROPS.altar,name:'祭坛',icon:'altar',category:'camp',note:'空手祈祷，或带一份鲜菌求图纸。也可以为木碗和枝扫帚祈愿。'},
  {id:'cabin',mark:CABIN,name:'旧木屋',icon:'cabin',category:'camp',note:'进屋看看，或按图纸修缮木屋。'},
  {id:CAMP_PROPS.fire.id,mark:CAMP_PROPS.fire,name:'火塘',icon:'campfire',category:'camp',note:'做顿饭，或坐下读个故事。'},
  {...CAMP_FOREST_TRAIL,mark:CAMP_FOREST_TRAIL.point,goal:CAMP_FOREST_TRAIL.point,
    icon:'route',category:'view',note:'从小径走进山里的三片林地。'},
  ...TRAIL_RESTS.map(rest=>({id:'trail-rest.'+rest.id,name:rest.name,mark:rest.seat,goal:rest.stand,
    icon:rest.id==='pass'?'guest-bench' as const:'stump-seat' as const,category:'view' as const,rest,
    note:'坐下歇一会儿，再决定回营地还是去'+EXPEDITION_BY_ID[rest.mapId].name+'。'})),
  ...WAYPOINTS.map(w=>({...w,mark:w.id==='giant'?GIANT:w,goal:w,icon:scenicIcons[w.id]??'route',category:'view' as const,
    caption:w.id==='home'?'山麓营地':w.name,
    legend:w.id==='home'?'山麓营地':w.id==='east-bank'?'东岸林':w.name})),
];

export function placeNote(place:Place,built:boolean){
  if(place.id==='east-bank')return built?'过桥往东走，林间有菌菇和可采伐的树。':'先到西岸桥头，修好木桥才能过溪。';
  if(place.id==='bridge'&&built)return '两岸已接通，可以从这里过桥。';
  return place.note;
}
