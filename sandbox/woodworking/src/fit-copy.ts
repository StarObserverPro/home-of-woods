import type { Draft } from './fit-plan.ts'
import { measure, offcut } from './fit-plan.ts'

export function prompt(d: Draft, help: boolean) {
  const p = d.plan,
    m = measure(p),
    o = m.order
  const sign = offcut(p).sign
  switch (d.stage) {
    case 'length':
      if (p.commission)
        return m.rack
          ? ['灶在左手边', '灶旁只有 114 厘米。左边搁大锅要 42，右边留 50 放菜篮，底下还要码柴。', '齐锯 7 块板']
          : ['雨天晾靴', '檐下只空出 80 厘米。两双宽靴并排要 58 厘米，还得留出两头的脚位。', '齐锯 3 块板']
      return m.rack
        ? ['给灶边添个架子', '菜篮要 48 厘米，锅要 40 厘米。余料留够 16 厘米，可以烙块「小灶」牌。', '齐锯 7 块板']
        : ['门口缺条换鞋凳', '两双靴子并排要 54 厘米。余料留够 16 厘米，可以做块「山居」门牌。', '齐锯 3 块板']
    case 'height':
      return [
        '比一比台面高度',
        p.commission
          ? '下层离地至少 26 厘米才能放柴。上面要空出 42 厘米，面板厚 3 厘米。'
          : '下层最低离地 14 厘米。篮把和手合起来要 38 厘米，面板厚 3 厘米。',
        '齐裁架腿',
      ]
    case 'shelf':
      return [
        '给提篮留把手',
        p.commission
          ? '柴捆要下层离地至少 26 厘米。上面留 42 厘米，才伸得进手。'
          : '提篮高 36 厘米，伸手再留 2 厘米。下层抬高些，取锅能少弯点腰。',
        '装好下层',
      ]
    case 'layout':
      return m.rack
        ? [
            '给长板找个支点',
            (p.commission ? '左锅 42，右篮 50。' : '菜篮要 48 厘米，锅要 40 厘米。') +
              '相邻两脚中心相距超过 94 厘米，板会弯。',
            '上架试重',
          ]
        : [
            '凳脚往里收多少？',
            '靴子要留 ' + o.boots + ' 厘米净宽。两脚中心相距超过 64 厘米，凳面会压弯。',
            '放靴试重',
          ]
    case 'test': {
      const fault = m.issues[0]
      if (!fault)
        return [
          '合得上，也撑得住',
          m.rack
            ? '锅篮取放自如。点木销或拖槌子，一次敲紧整架。'
            : '两双靴子都进去了。点木销或拖槌子，一次敲紧整凳。',
          '敲紧木销',
        ]
      const title =
        fault.at === 'length'
          ? '比比两头的空位'
          : m.under
            ? '柴捆塞不进'
            : m.low
              ? m.low <= 2
                ? '手伸不进去'
                : '篮把碰了板'
              : o.leftPot && !p.reverse
                ? '伸手够不到锅'
                : m.bow
                  ? '板子吃不住劲'
                  : m.rack
                    ? '东西卡在架外'
                    : '靴子进不去'
      return [title, fault.message + (help ? fault.hint : '可在这里直接调整。'), '再试']
    }
    case 'done':
      return [
        p.commission
          ? m.rack
            ? '左手取锅，随手添柴'
            : '宽靴也有地方晾了'
          : m.rack
            ? '开饭前，有地方搁锅了'
            : '回屋换鞋，坐这儿吧',
        (sign ? '余料烙成了「' + o.token + '」牌。' : '') +
          (m.rack && m.supports.length === 2
            ? '省下一副脚的四根料。'
            : m.rack
              ? '台面长 ' + m.L + ' 厘米，中脚分担了重量。'
              : m.room[0]
                ? '凳脚间还余 ' + m.room[0] + ' 厘米。'
                : '两双靴子刚好放下。'),
        '照样再做',
      ]
  }
}
