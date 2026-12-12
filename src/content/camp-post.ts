/** Small local correspondence. The neighbour replies in person, the courier speaks for itself. */
export const CAMP_POST = {
  snailSeconds:32,
  topics:[
    {id:'road',question:'山那边的路好走吗？',
      neighbour:['过了山脊，有段树根拱起来的路。我每回都绊一下。今天绕开了，绊在下一根上。','岔路口那棵老松倒了。现在认路，得看树根底下那块白石头。'],
      snail:['去时是下坡。回来的事，等到了坡底再想。','你管这叫条小路？我走了半天，还没过第一道车辙。']},
    {id:'supper',question:'晚饭吃了什么？',
      neighbour:['烤了一块面饼，掰开塞了热蘑菇。写这几个字的工夫，饼屑掉了半张纸。','昨晚又是粥。我把锅底最稠的那一勺留到了最后。'],
      snail:['一片叶子。我从左边吃，右边有个家伙也在吃。吃到中间才认识。','尝了尝你的信封。下回能用生菜包吗？']},
    {id:'home',question:'你家最安静的地方在哪儿？',
      neighbour:['我家檐下有张矮凳。坐上去吱一声，往后就安静了。','门后那块地板，一脚踩准了就不响。猫也知道。'],
      snail:['在家里。等我把头缩进去，门口还有两根触角在值班。','昨晚搬家了。往左挪了半片叶子，那边听不见水滴。']},
  ],
} as const;
