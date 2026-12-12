import type {AltarState} from './scene-props.ts';

export const ALTAR_SITE={id:'grove-altar',x:-10,z:45,radius:3.35} as const;
// Local +Z faces the uphill path. The stone footing stays in world space.
export const ALTAR_STAND={x:ALTAR_SITE.x-3,z:ALTAR_SITE.z-3} as const;
export const ALTAR_YAW=Math.atan2(ALTAR_STAND.x-ALTAR_SITE.x,ALTAR_STAND.z-ALTAR_SITE.z);
export const ALTAR_REACH=.8;
export const PRAYER_SECONDS=5.5;
export const ALTAR_LAYOUT={
  offeringSlots:[
    {id:'altar-offering-left',x:-1.1,y:1.18,z:1.29},
    {id:'altar-offering-middle',x:0,y:1.13,z:1.63},
    {id:'altar-offering-right',x:1.1,y:1.18,z:1.29},
  ],
  basinId:'grove-altar:basin',
  seed:{x:0,y:2.86,z:-.26},
  oracle:{id:'grove-altar:oracle',x:2.22,y:3.09,z:.19},
} as const;
export const isAltar=(id:string|null)=>id===ALTAR_SITE.id||id===ALTAR_LAYOUT.oracle.id||id===ALTAR_LAYOUT.basinId;
export const atAltar=(p:{x:number;z:number})=>Math.hypot(p.x-ALTAR_STAND.x,p.z-ALTAR_STAND.z)<=ALTAR_REACH;
export const OFFERING_MODES=['empty','forest','mixed'] as const;
export type OfferingMode=typeof OFFERING_MODES[number];
export const OFFERING_NAMES={empty:'空盘',forest:'鲜菌',mixed:'鲜菌与木碗'};

export const LETTERS={
  warm:{lines:['暖木墩','新图纸'],message:'神谕带来了「暖木墩」图纸。去工作台做一个，摆在火塘边吧。'},
  sturdy:{lines:['稳木墩','新图纸'],message:'神谕带来了「稳木墩」图纸。去工作台挑一块厚实的木料吧。'},
  warmAgain:{lines:['暖木墩','旧图重现'],message:'你已经学会了「暖木墩」的做法，这次没有新图纸。'},
  sturdyAgain:{lines:['稳木墩','旧图重现'],message:'你已经学会了「稳木墩」的做法，这次没有新图纸。'},
  leaves:{lines:['风过树梢','叶落盘中'],message:'一片叶子打着旋儿落在盘里。这次没有图纸。'},
  broom:{lines:['扫帚有灵','偶尔贪玩'],message:'神谕回应了枝扫帚。下回扫落叶时，留神它自己转个身。'},
  bowl:{lines:['木碗有灵','饭后谢幕'],message:'神谕回应了木碗。下次用它吃饭，吃完别急着走。'},
  spring:{lines:['林下新绿','留心脚边'],message:'树下刚冒出一朵小伞。沿着松林边走走，也许还能找到一丛。'},
  summer:{lines:['树荫正好','歇一歇吧'],message:'枝叶把日头挡住了。把木墩挪到树荫里，坐一会儿吧。'},
  autumn:{lines:['风吹叶落','扫帚醒了'],message:'风把叶子送到火塘边。趁风停了，拿把枝扫帚去看看吧。'},
  winter:{lines:['夜里风凉','围炉吃饭'],message:'炉火映在碗底，汤还冒着热气。今晚回营地吃顿热饭吧。'},
} as const;
export type LetterId=keyof typeof LETTERS;
export type ShrineNote={id:LetterId;at:number};
export type AltarActivity={
  kind:'pray'|'offer'|'broom'|'bowl'; phase:'approaching'|'working'|'answered';
  progress:number; fungus?:string;
};
export type AltarDisplay={activity?:AltarActivity;letter?:LetterId;focused?:boolean;preview?:{fungus:string;original?:string}};
const ORACLE_TEXT:Record<AltarState,{title:string;lines:readonly string[]}>={
  dormant:{title:'林间祭坛',lines:['石环沉睡','静候来人']},
  ready:{title:'盖亚手札',lines:['树下采菇','可作供品']},
  answering:{title:'盖亚手札',lines:['叶脉亮起','静听回声']},
  resting:{title:'盖亚手札',lines:['山风过处','又生新芽']},
};
export function oracleFor(state:AltarState,offering:OfferingMode,letter?:LetterId){
  if(state==='dormant')return ORACLE_TEXT.dormant;
  if(letter)return {title:'盖亚的回信',lines:LETTERS[letter].lines};
  if(state==='ready'&&offering!=='empty')return {title:'盖亚手札',lines:['供盘已满','静候回音']};
  return ORACLE_TEXT[state];
}
