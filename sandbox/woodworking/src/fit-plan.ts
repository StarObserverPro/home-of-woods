// Drafts hold only decisions. Dimensions are cm on the bench and mm at the saw.
import { createPiece, executeSaw, KERF_MM, materialBalance, outerSurface } from './machining.ts'
export type JobKind = 'bench' | 'rack'
export type Setting = 'length' | 'height' | 'shelf' | 'layout'
export type Stage = Setting | 'test' | 'done'
export type Plan = {
  commission?: boolean
  kind: JobKind
  length: number
  height: number
  shelf: number
  layout: number
  reverse: boolean
}
export type Draft = { plan: Plan; stage: Stage; actions: number }
export const orders = {
  bench: {
    name: '换鞋凳',
    steps: ['length', 'layout', 'test', 'done'],
    length: [68, 72, 76, 80, 84],
    height: [42],
    shelf: [0],
    layout: [5, 7, 9, 11, 13],
  },
  rack: {
    name: '备餐架',
    steps: ['length', 'height', 'shelf', 'layout', 'test', 'done'],
    length: [106, 110, 114, 120, 124],
    height: [66, 70, 74, 78, 82],
    shelf: [14, 18, 22, 26, 32],
    // 0 omits the middle frame, 1 is the centred preset, ±4 are its offsets in cm.
    layout: [0, -4, 1, 4],
  },
} as const
export function fresh(kind: JobKind): Draft {
  return {
    plan:
      kind === 'bench'
        ? { kind, length: 76, height: 42, shelf: 0, layout: 5, reverse: false }
        : { kind, length: 114, height: 74, shelf: 22, layout: 1, reverse: false },
    stage: 'length',
    actions: 0,
  }
}
export const settings: Setting[] = ['length', 'height', 'shelf', 'layout']
export const stops = (p: Plan, k: Setting): readonly number[] => orders[p.kind][k]
export function validPlan(p: Plan) {
  return (
    !!p &&
    (p.kind === 'bench' || p.kind === 'rack') &&
    typeof p.reverse === 'boolean' &&
    (p.commission === undefined || typeof p.commission === 'boolean') &&
    settings.every((k) => stops(p, k).includes(p[k]))
  )
}
export type Member = {
  role: 'top' | 'lower' | 'leg' | 'cap' | 'tie'
  L: number
  W: number
  T: number
  x: number
  y: number
  z: number
}
export function brief(p: Plan) {
  const rack = p.kind === 'rack'
  return {
    name: p.commission ? (rack ? '灶左搁锅' : '雨天晾靴') : orders[p.kind].name,
    site: p.commission ? (rack ? 114 : 80) : stockLength(p),
    // For the larger pot and basket a central support is unavoidable.
    minimum: p.commission ? (rack ? 114 : 72) : rack ? 106 : 68,
    boots: p.commission ? 58 : 54,
    basket: p.commission ? 50 : 48,
    pot: p.commission ? 42 : 40,
    clearance: p.commission ? 42 : 38,
    leftPot: rack && !!p.commission,
    minShelf: rack && p.commission ? 26 : 0,
    token: rack ? '小灶' : '山居',
  }
}
export function measure(p: Plan) {
  if (!validPlan(p)) throw new Error('尺寸超出样架范围')
  const rack = p.kind === 'rack',
    H = p.height,
    L = p.length
  const inset = rack ? 7 : p.layout,
    end = L / 2 - inset
  const supports = rack && p.layout !== 0 ? [-end, p.layout === 1 ? 0 : p.layout, end] : [-end, end]
  const spans = supports.slice(1).map((x, i) => x - supports[i])
  const bays = spans.map((span) => span - 4)
  const gap = H - 3 - p.shelf,
    maxSpan = rack ? 94 : 64
  const parts: Member[] = []
  function layer(role: 'top' | 'lower', depth: number, n: number, level: number) {
    const W = (depth - (n - 1) * 0.4) / n
    for (let i = 0; i < n; i++)
      parts.push({ role, L, W, T: 3, x: 0, y: level - 1.5, z: (W + 0.4) * (i - (n - 1) / 2) })
  }
  layer('top', rack ? 40 : 33.8, rack ? 4 : 3, H)
  if (rack) layer('lower', 29.6, 3, p.shelf)
  for (const x of supports) {
    const z = rack ? 17 : 14
    for (const dir of [-1, 1]) parts.push({ role: 'leg', L: H - 7, W: 4, T: 4, x, y: (H - 7) / 2, z: z * dir })
    parts.push({ role: 'cap', L: z * 2 + 5, W: 4, T: 4, x, y: H - 5, z: 0 })
    if (rack) parts.push({ role: 'tie', L: 30, W: 4, T: 4, x, y: p.shelf - 5, z: 0 })
  }
  // The return visit uses the same drawing at another site, with different loads.
  const order = brief(p)
  const widths = rack ? (p.reverse ? [order.pot, order.basket] : [order.basket, order.pot]) : [order.boots]
  const required = bays.length === 1 ? [widths.reduce((a, b) => a + b)] : widths
  const room = bays.map((w, i) => w - required[i])
  const bow = Math.max(0, ...spans.map((s) => s - maxSpan))
  const low = rack ? Math.max(0, order.clearance - gap) : 0
  const under = Math.max(0, order.minShelf - p.shelf)
  const tight = room.findIndex((x) => x < 0)
  const issues: { at: Setting; message: string; hint: string }[] = []
  const excess = L - order.site
  const short = order.minimum - L
  if (excess > 0)
    issues.push({
      at: 'length',
      message: '比空位长了 ' + excess + ' 厘米。',
      hint: '把面板改到 ' + order.site + ' 厘米以内。',
    })
  if (short > 0)
    issues.push({
      at: 'length',
      message: '两边都得留出脚位，整板还短 ' + short + ' 厘米。',
      hint: '换一摞至少 ' + order.minimum + ' 厘米的试料。',
    })
  if (under)
    issues.push({
      at: 'shelf',
      message: '柴捆上面还差 ' + under + ' 厘米。',
      hint: '把下层抬到 ' + order.minShelf + ' 厘米或更高。',
    })
  const needHeight = H < order.minShelf + order.clearance + 3
  if (low)
    issues.push({
      at: needHeight ? 'height' : 'shelf',
      message: '篮把上方还差 ' + low + ' 厘米。',
      hint: needHeight ? '柴捆和篮子都要放下，台面得升高。' : '把下层放低，或把架子做高。',
    })
  if (order.leftPot && !p.reverse)
    issues.push({ at: 'layout', message: '灶在左边，锅却摆在右边。', hint: '点锅篮换边，或把锅向左拖。' })
  if (tight >= 0) {
    const where = bays.length === 1 ? '两脚之间' : tight === 0 ? '左格' : '右格'
    const deficit = room.map((r, i) => (r < 0 ? (i ? '右格' : '左格') + '差 ' + -r + ' 厘米' : '')).filter(Boolean)
    issues.push({
      at: 'layout',
      message: deficit.length === 2 ? deficit.join('，') + '。' : where + '还差 ' + -room[tight] + ' 厘米。',
      hint: rack ? (L === 106 ? '试试只用两副脚。' : '把中脚往锅那边挪。') : '把两副凳脚往外挪。',
    })
  }
  if (bow)
    issues.push({
      at: 'layout',
      message: '中间压弯了，脚心距多了 ' + bow + ' 厘米。',
      hint: rack ? '加一副脚分担重量。' : '把凳脚往里收。',
    })
  const loads = rack ? (p.reverse ? ['pot', 'basket'] : ['basket', 'pot']) : ['boots', 'boots']
  const objects = loads.map((kind, i) => {
    const x = !rack
      ? i === 0
        ? -(order.boots + 2) / 4
        : (order.boots + 2) / 4
      : bays.length === 1
        ? i === 0
          ? -widths[1] / 2
          : widths[0] / 2
        : (supports[i] + supports[i + 1]) / 2
    return {
      kind: kind as 'basket' | 'pot' | 'boots',
      x,
      fits: room[bays.length === 1 ? 0 : i] >= 0 && !(kind === 'basket' && low),
    }
  })
  return {
    rack,
    order,
    required,
    under,
    H,
    L,
    parts,
    supports,
    spans,
    bays,
    inset,
    maxSpan,
    gap,
    room,
    bow,
    low,
    tight,
    objects,
    issues,
    ok: !issues.length,
  }
}
export function resume(raw: Draft | undefined, kind: JobKind): Draft {
  if (
    !raw ||
    !validPlan(raw.plan) ||
    raw.plan.kind !== kind ||
    !Number.isSafeInteger(raw.actions) ||
    raw.actions < 0 ||
    !(orders[kind].steps as readonly string[]).includes(raw.stage) ||
    (raw.stage === 'done' && !measure(raw.plan).ok)
  )
    return fresh(kind)
  return structuredClone(raw)
}
export const stockLength = (p: Plan) => (p.kind === 'bench' ? 90 : 130)
/** A board stop is shared by each row. Rails and legs come from separate blanks. */
export function cutList(p: Plan) {
  const { parts, rack } = measure(p)
  return parts.map(({ role, L, W, T }, i) => {
    const length = role === 'leg' ? (rack ? 80 : 40) : role === 'tie' || role === 'cap' ? 40 : stockLength(p)
    const stock = { id: role + '-' + i, length: length * 10, height: T * 10, width: Math.round(W * 10) }
    // Only the flat crosscut is used. No tenon is claimed or credited here.
    const raw = createPiece({ length: L * 10, tenonLength: 20, tenonWidth: 14 }, stock)
    const piece = executeSaw(raw, {
      kind: 'saw.sweep',
      id: 'cut-' + i,
      entrySurface: outerSurface(raw, 1, 1),
      planeAxis: 0,
      fixture: 'flat',
      position: L * 10,
      wasteSide: 1,
      depth: stock.height,
      kerf: KERF_MM,
    })
    const balance = materialBalance(piece)
    if (Math.abs(balance.errorMm3) > 0.001) throw new Error('材料账不平')
    return { id: stock.id, role, mm: L * 10, restMm: stock.length - L * 10 - KERF_MM, ...balance }
  })
}
export function receipt(p: Plan) {
  if (!measure(p).ok) throw new Error('还没有试装合适')
  const cuts = cutList(p)
  const sign = offcut(p).sign ? cuts[0].id : null
  return { plan: structuredClone(p), cuts, signFrom: sign }
}

/** One face-board remnant can be kept whole as a sign, with no recutting. */
export function offcut(p: Plan) {
  const restMm = (stockLength(p) - p.length) * 10 - KERF_MM
  return { restMm, sign: restMm >= 160 }
}
