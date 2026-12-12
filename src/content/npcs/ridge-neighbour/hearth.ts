import {CAMP_PROPS} from '../../scene-props.ts';
import {FOOD_SOUP_ITEM_ID,FOOD_PORRIDGE_ITEM_ID,FOOD_FLATBREAD_ITEM_ID,FOOD_GRILLED_MUSHROOMS_ITEM_ID,OAT_FLATBREAD_NAME,GRILLED_MUSHROOMS_NAME} from '../../food.ts';

export const GUEST_HEARTH={
  stand:{x:CAMP_PROPS.fire.x+2.5,z:CAMP_PROPS.fire.z-1.5},
  dinnerHour:18, tasteSeconds:4.4, fanSeconds:1.8, secondsSaved:2, invitationSeconds:30,
} as const;

export const GUEST_DISHES={
  [FOOD_SOUP_ITEM_ID]:{name:'菌菇汤',kind:'soup',thanks:'我只要半碗……嗯，碗底这几朵小的也给我吧。'},
  [FOOD_PORRIDGE_ITEM_ID]:{name:'热粥',kind:'porridge',thanks:'我娘也爱把粥熬得这么稠。她说这样下了山还热。'},
  [FOOD_FLATBREAD_ITEM_ID]:{name:OAT_FLATBREAD_NAME,kind:'flatbread',thanks:'我拿这块边儿。烤得焦，嚼起来响。'},
  [FOOD_GRILLED_MUSHROOMS_ITEM_ID]:{name:GRILLED_MUSHROOMS_NAME,kind:'grilled-mushrooms',thanks:'你听，还在滋滋响呢。得一口吃，小心别把汁洒了。'},
  'food-black-bread':{name:'黑面包',kind:'bread',thanks:'这面包得掰开闻一闻。我们那边的面包房，隔条河都闻得见。'},
} as const;
export type GuestDishId=keyof typeof GUEST_DISHES;

// Each branch is spoken by the visitor. Player lines are choices, never model commands.
export const HEARTH_TALES=[
  {subject:'半夜敲门的松果',opening:'前两夜，有人敲我家门。笃，笃笃。我一开门，脚下一颗松果。过了一会儿又敲。',answers:[
    ['你躲门后了？','嗯。我把门开了条缝。松鼠一头钻进来，直奔我挂在墙上的旧帽子。里头已经有七颗了。'],
    ['给它也敲两声。','我真敲了。门外消停了半晌，接着，哗啦一声。它把檐槽里一冬的存粮全扫下来了。'],
  ]},
  {subject:'会唱歌的矮凳',opening:'我做了把矮凳，谁坐上去都响，就我坐不响。集上有个人听了，非要把它买走。',answers:[
    ['他拿去干什么？','搁门口给他爹换鞋。他爹耳背，总说家里人出门不打招呼。这下谁也瞒不住了。'],
    ['你坐怎么不响？','我坐下去总把一只脚压在横档上。他瞧出来了，学着坐了半天，硬把价钱压下去俩铜子儿。'],
  ]},
  {subject:'山里的第二盏灯',opening:'有回我提灯走夜路，对面山坡也亮着一盏。我歇脚，它也停。我把灯往上举，它倒沉下去了。',answers:[
    ['那儿有水？','是个小水塘。我一直以为那片黑影是林子。第二天我又去看，水上浮着一只小木鞋。'],
    ['你吹熄灯试了？','吹了。那盏还亮着。有人在水塘对岸喊，别动，你再走两步就得游过来了。'],
  ]},
  {subject:'借了三回的梯子',opening:'山脚那家跟我借了三回梯子，每回都比上回少一级。我去讨说法，一进院先看见满地的鸭子。',answers:[
    ['鸭子会爬梯子？','小鸭子上不了门槛。他把横档拆下来，一层层给垫了个台阶。如今鸭子进屋比我还熟。'],
    ['梯子还你了吗？','还了。新换的横档一水儿的白桦木，干干净净。最底下那根，留了俩鸭脚印。'],
  ]},
  {subject:'一只没配对的手套',opening:'我在山口树枝上捡了只左手套，就挂在显眼的地方。隔天再去，旁边多了只右手套。',answers:[
    ['这下凑一双了。','左边是大人的，右边是小孩的。后来有人又挂了顶帽子。下雪那天，整棵树看着都暖和。'],
    ['有谁来领吗？','有个小姑娘领走了两只。左手那只是她爹的。她说上山的时候，俩人牵着的那两只手都不冷。'],
  ]},
  {subject:'渡口的木鱼',opening:'渡口有条木头刻的鱼，嘴里含着枚铜子儿。过河的人掏一枚放进去，船夫就摇头。',answers:[
    ['嫌给少了？','那钱是给忘带钱的人坐船的。谁下回过来，记得给鱼嘴里补上一枚就成。'],
    ['那钱怎么收？','鱼尾巴底下有个槽。老船夫把鱼一拎，哗啦啦的。他说那是这条鱼在下籽。'],
  ]},
] as const;
