import {useState} from 'react';
import {Help} from './Hints.tsx';
import {TimberButton} from './timber/components.tsx';
import {WAYPOINTS} from '../content/world.ts';
import {TRAIL_RESTS,type TrailRest} from '../content/trail-rest.ts';
import {CAMP_FOREST_TRAIL,EXPEDITION_BY_ID} from '../content/forest-expedition.ts';
import {CAMP_PROPS} from '../content/scene-props.ts';
import {WORKBENCH} from '../content/workshop.ts';
import {CAMP_VISITOR} from '../content/characters.ts';
import {WOODCRAFT} from '../content/woodcraft.ts';
import {GameIcon} from './GameIcon.tsx';
import {ItemBrowser,ItemHeading,MenuAction} from './ItemBrowser.tsx';
import type {ArtIconName} from './art-icons.ts';
import type {MenuItem} from './ItemBrowser.tsx';

type Route=MenuItem&{category:'camp'|'view';note:string;rest?:TrailRest};
const routes:Route[]=[
  {id:'tent',name:'帐篷',icon:'tent',category:'camp',note:'掀开门帘，进帐篷歇歇。'},
  {id:CAMP_PROPS.logs.id,name:'原木架',icon:'log-rack',category:'camp',note:'把原木、中小料和碎柴分开存好。也可以选原木开料。'},
  {id:WOODCRAFT.id,name:'木料堆',icon:'wood-log',category:'camp',note:'在围框里摆放已入库的木料，也能把它们收回仓库。'},
  {id:WORKBENCH.id,name:'工作台',icon:'workbench',category:'camp',note:'学图纸，做家具和日用品。'},
  {id:CAMP_VISITOR.id,name:'行商',icon:'trade',category:'camp',note:'看看货车上有什么，听听路上的见闻。'},
  {id:CAMP_PROPS.altar.id,name:'祭坛',icon:'altar',category:'camp',note:'空手祈祷，或带一份鲜菌求图纸。也可以为木碗和枝扫帚祈愿。'},
  {id:'cabin',name:'旧木屋',icon:'cabin',category:'camp',note:'进屋看看，或按图纸修缮木屋。'},
  {id:CAMP_PROPS.fire.id,name:'火塘',icon:'campfire',category:'camp',note:'做顿饭，或坐下读个故事。'},
  {...CAMP_FOREST_TRAIL,icon:'forest-leaf',category:'view',note:'从小径走进山里的三片林地。'},
  ...TRAIL_RESTS.map(rest=>({id:'trail-rest.'+rest.id,name:rest.name,icon:'guest-bench' as const,category:'view' as const,
    rest,note:'坐下歇一会儿，再决定回营地还是去'+EXPEDITION_BY_ID[rest.mapId].name+'。'})),
  ...WAYPOINTS.map(w=>({...w,icon:'route' as const,category:'view' as const,caption:w.id==='home'?'山麓营地':w.name})),
];

export function Routes({nearTrail,bridgeBuilt,onChoose}:{
  nearTrail:boolean;bridgeBuilt:boolean;onChoose:(item:Route)=>void;
}){
  return <ItemBrowser label="路线" showNames items={routes} categories={[
    {id:'all',name:'全部',icon:'route'},{id:'camp',name:'营地',icon:'workbench'},{id:'view',name:'风景',icon:'camera'}
  ]} renderDetail={item=>{
    const camp=item.category==='camp',trail=item.id===CAMP_FOREST_TRAIL.id;
    const note=item.id==='east-bank'&&!bridgeBuilt?'先修桥，再去东岸林地。':
      item.id==='bridge'&&bridgeBuilt?'过桥就到溪流东岸。':item.note;
    return <>
      <ItemHeading name={item.name} icon={item.icon}/>
      {item.id==='east-bank'&&!bridgeBuilt?<p className="wood-reason">{note}</p>:
        <Help className="wood-info" label="地点说明" text={note}/>}
      <div className="wood-actions"><MenuAction icon={camp?'read':'approach'} onClick={()=>onChoose(item)}>
        {item.rest?'去歇脚':trail?(nearTrail?'进入林地':'走到小径'):camp?'查看':'前往'}
      </MenuAction></div>
    </>;
  }}/>;
}

const guide:Record<'move'|'life',[ArtIconName,string,string][]>={
  move:[
    ['approach','走动','点地面或用 WASD、方向键。按住 Shift 小跑。手机用摇杆和走跑键。'],
    ['route','寻路','停下后，鼠标指向地面可预览。点一下就会沿着金色箭头走。红叉表示走不到。自己迈步就会取消寻路。'],
    ['camera','看四周','拖动空地转镜头，滚轮或双指缩放。点「镜头」里的上下箭头调角度，按 R 复位。俯瞰时一走动，镜头就会拉回。'],
    ['forest-leaf','互动','点树木或设施，再选动作。按 Esc 或点窗口外收起。'],
  ],
  life:[
    ['axe','伐木','选好倒向，走近砍树。落斧和下锯时各点一次树干上的亮点，也可按 E。树倒稳后自动去枝、截段、分堆。'],
    ['log-rack','收运','点树桩，选「分趟运回」。也可以自己拖原木、捆小料，送到营地原木架。'],
    ['small-pack','收纳','按 B 或点「物品」查看随身材料。中途停下后，可以在这里继续收运。'],
    ['workbench','做木作','去工作台学图纸、做家具，缺材料时可以去找行商。'],
    ['campfire','吃饭','在火塘做顿正餐，吃完后，下次日出就有力气干重活了。'],
    ['tent','歇脚','天色晚了，回帐篷就能睡到日出。'],
  ],
};
export function CampGuide({page}:{page:'move'|'life'}){
  const [selected,select]=useState(0);
  const topics=guide[page], [icon,name,copy]=topics[selected];
  return <section className="field-guide" data-ui-grid="content">
    <div className="guide-topics" role="group" aria-label="操作主题" data-ui-grid="row">
      {topics.map(([symbol,title,hint],index)=><TimberButton key={title} emphasis="quiet" data-timber-selection="leaf"
        aria-pressed={selected===index} aria-description={hint} onClick={()=>select(index)}>
        <GameIcon name={symbol} size={36}/>{title}
      </TimberButton>)}
    </div>
    <div className="guide-page" aria-live="polite">
      <GameIcon name={icon} size={44}/><p><strong>{name}</strong>{copy}</p>
    </div>
  </section>;
}
