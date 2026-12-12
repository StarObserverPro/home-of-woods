import {useState} from 'react';
import type {OwnedItem} from '../domain/owned-items.ts';
import {arrived,readPost,snailPost} from '../domain/camp-post.ts';
import {CAMP_POST} from '../content/camp-post.ts';
import {calendarAt,lifeDayAt} from '../domain/local-clock.ts';
import {MenuAction,IconTabs} from './ItemBrowser.tsx';

type Props={
  item:OwnedItem;near:boolean;time:number;disabled:boolean;occupied:boolean;
  onApproach:(id:string)=>void;onMount:(id:string)=>void;onDetach:(id:string)=>void;
  onPost:(id:string,action:string)=>void;
};
const labels=['问山路','聊晚饭','说说家'];
const topics=CAMP_POST.topics.map((t,i)=>({id:t.id,name:labels[i]}));
export function CampPost({item,near,time,disabled,occupied,onApproach,onMount,onDetach,onPost}:Props){
  const [topicId,choose]=useState<string>(topics[0].id);
  const topic=CAMP_POST.topics.find(t=>t.id===topicId)!;
  const id=item.instanceId;
  if(!near)return <MenuAction icon="approach" disabled={disabled} onClick={()=>onApproach(id)}>走近门左边</MenuAction>;
  if(item.location.kind!=='mounted')return <MenuAction disabled={disabled||occupied} onClick={()=>onMount(id)}>{occupied?'挂钩已占用':'挂上纸条箱'}</MenuAction>;
  const post=readPost(item),last=post?.last,letter=post?.letter;
  const subject=letter&&CAMP_POST.topics.find(t=>t.id===letter.topic);
  const reply=last&&CAMP_POST.topics.find(t=>t.id===last.topic);
  const canWrite=post&&!letter&&(!last||lifeDayAt(last.sentAt)!==lifeDayAt(time));
  return <div className="housing-actions" data-ui-grid="row">
    {!post&&<span>纸条上的字看不清，先照原样留着。</span>}
    {letter&&subject&&<>
      <span>「{subject.question}」</span>
      {arrived(letter,time)?<MenuAction icon="note-box" disabled={disabled} onClick={()=>onPost(id,'open')}>拆开{letter.to==='snail'?'蜗牛':'阿榆'}的回信</MenuAction>:
        letter.to==='snail'?<span role="status">蜗牛在路上了。让沙漏走一会儿吧。</span>:
          <><span>等阿榆下次来。</span><MenuAction secondary disabled={disabled} onClick={()=>onPost(id,'withdraw')}>收回纸条</MenuAction></>}
    </>}
    {!letter&&last&&reply&&<span role="status">第 {calendarAt(last.replyAt!).day} 天 · {last.to==='snail'?'蜗牛':'阿榆'}的回信<br/>{reply[last.to][last.variant]}</span>}
    {canWrite?<><IconTabs tabs={topics} value={topicId} label="纸条内容" onChange={choose}/>
      <span>「{topic.question}」</span>
      <MenuAction icon="note-box" disabled={disabled} onClick={()=>onPost(id,'neighbour:'+topicId)}>留给阿榆</MenuAction>
      {snailPost(item)&&<MenuAction disabled={disabled} onClick={()=>onPost(id,'snail:'+topicId)}>寄给蜗牛</MenuAction>}
    </>:last&&!letter&&<span>明早再写一封吧。</span>}
    <MenuAction disabled={disabled} secondary onClick={()=>onDetach(id)}>拆回仓库</MenuAction>
  </div>;
}
