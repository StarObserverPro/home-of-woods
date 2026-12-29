import {useState} from 'react';
import {TimberButton} from './timber/components.tsx';
import {GameIcon} from './GameIcon.tsx';
import type {ArtIconName} from './art-icons.ts';

const guide:Record<'move'|'life',[ArtIconName,string,string][]>={
  move:[
    ['approach','走动','点地面或用 WASD、方向键。按住 Shift 小跑。手机用摇杆和走跑键。'],
    ['route','寻路','停下后，鼠标指向地面可预览。点一下就会沿着金色箭头走。红叉表示走不到。自己迈步就会取消寻路。'],
    ['route','读地图','红箭头指向你面朝的方向。点地标或目录图标看路线，点空白收起。红色虚线是预览，金色虚线是剩下的路。'],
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
