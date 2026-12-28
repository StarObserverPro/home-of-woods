import {CAMP_FOREST_TRAIL} from '../../content/forest-expedition.ts';
import {CAMP_VISITOR} from '../../content/characters.ts';
import type {Runtime} from '../../app/runtime.ts';
import {ItemBrowser,ItemHeading,MenuAction} from '../ItemBrowser.tsx';
import {Help} from '../Hints.tsx';
import {ValleyMap,type MapProps} from './ValleyMap.tsx';
import {places,placeNote,type Place} from './places.ts';

export function Routes({nearTrail,onChoose,previewRoute,...map}:MapProps&{
  nearTrail:boolean;onChoose:(item:Place)=>void;previewRoute:Runtime['previewRoute'];
}){
  const end=map.player.route.at(-1);
  const destination=end&&places.find(p=>p.goal&&Math.hypot(p.goal.x-end.x,p.goal.z-end.z)<.1);
  return <ItemBrowser label="路线" showNames items={places} initialId={destination?.id} categories={[
    {id:'all',name:'全部',icon:'route'},{id:'camp',name:'营地',icon:'workbench'},{id:'view',name:'风景',icon:'camera'}
  ]} companion={(selected,select)=><ValleyMap {...map} controls={{selected,select,previewRoute}}/>}
  renderDetail={item=>{
    const camp=item.category==='camp',trail=item.id===CAMP_FOREST_TRAIL.id;
    const blocked=item.id==='east-bank'&&!map.built;
    const absent=item.id===CAMP_VISITOR.id&&!map.parked;
    const note=absent?'这里是行商的停靠处，等货车停稳后就能交易。':placeNote(item,map.built);
    const target=item.goal??item.mark;
    const meters=Math.hypot(map.player.x-target.x,map.player.z-target.z);
    const distance=meters<.5?'就在这里':'直线 '+meters.toFixed(1)+' 米';
    const status=map.player.visited.includes(item.id)?'到过':item.rest?'歇脚处':camp?'营地':trail?'林地入口':'未到访';
    return <>
      <ItemHeading name={item.name} icon={item.icon} subtitle={status+' · '+distance}/>
      {(blocked||absent)&&<p className="route-note">{note}</p>}
      <div className="valley-action">
        {!blocked&&!absent&&<Help label="地点说明" text={note}/>}
        <MenuAction icon={camp||blocked?'read':'approach'} onClick={()=>onChoose(item)}>
        {item.rest?'去歇脚':trail?(nearTrail?'进入林地':'走到小径'):camp?'查看':blocked?'查看木桥':'前往'}
        </MenuAction>
      </div>
    </>;
  }}/>;
}
