import { prompt } from './fit-copy.ts'
import timberCss from '../../../src/ui/timber/theme.css?inline'
import { mountTimberTheme } from '../../../src/ui/timber/mount.ts'
import css from './fit.css?inline'
import { fresh, measure, offcut, orders, receipt, resume, stops } from './fit-plan.ts'
import type { JobKind, Stage, Setting, Plan, Draft } from './fit-plan.ts'
import { workshop } from './fit-view.ts'
import type { SkyInput } from './fit-view.ts'
import { sounds } from './fit-sound.ts'

export type FitBook = {
  active: JobKind
  bench: Draft
  rack: Draft
  patterns: Partial<Record<JobKind, Plan>>
  souvenirs?: Partial<Record<JobKind, Plan>>
  mute: boolean
}
type Host = { saved?: FitBook; save?: (draft: FitBook) => void; sky?: SkyInput }
const ico = (path: string) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="' +
  path +
  '"/></svg>'
const icons = {
  sound: 'M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8M19 5q7 7 0 14',
  mute: 'M3 9h4l5-4v14l-5-4H3ZM16 9l6 6m0-6-6 6',
  reset: 'M4 5v6h6M4 11a8 8 0 1 1 2 7',
  eye: 'M2 12q10-15 20 0-10 15-20 0ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  smaller: 'M5 12h14',
  larger: 'M5 12h14M12 5v14',
  tree: 'M12 2 6 10h3l-6 8h18l-6-8h3ZM12 18v4M6 22h12',
}
const camera = (action: string, label: string, icon: keyof typeof icons) =>
  '<button type="button" data-act="' +
  action +
  '" data-how-camera class="' +
  action +
  '" title="' +
  label +
  '" aria-label="' +
  label +
  '">' +
  ico(icons[icon]) +
  '</button>'
const button = (id: string, label: string, hot = false, selected?: boolean) =>
  '<button type="button" data-act="' +
  id +
  '" data-timber-surface="button" data-timber-tone="' +
  (hot ? 'warm' : 'dark') +
  '" data-timber-material="plank" data-timber-density="compact" ' +
  (selected === undefined ? '' : 'aria-pressed="' + selected + '"') +
  '>' +
  label +
  '</button>'
const railNames = ['两副脚', '中脚偏左', '居中', '中脚偏右']
export function mountFitBench(container: HTMLElement, host: Host = {}) {
  const el = document.createElement('div')
  el.style.height = '100%'
  container.appendChild(el)
  const root = el.attachShadow({ mode: 'open' })
  const saved = host.saved
  const book: FitBook = {
    active: saved?.active === 'rack' ? 'rack' : 'bench',
    bench: resume(saved?.bench, 'bench'),
    rack: resume(saved?.rack, 'rack'),
    patterns: {},
    souvenirs: {},
    mute: !!saved?.mute,
  }
  for (const k of ['bench', 'rack'] as const) {
    const savedSign = saved?.souvenirs?.[k] ?? saved?.patterns?.[k]
    if (savedSign?.kind === k) {
      try {
        const r = receipt(savedSign)
        if (r.signFrom) book.souvenirs![k] = r.plan
      } catch {
        /* Invalid previews never earn an offcut. */
      }
    }
    const p = saved?.patterns?.[k]
    if (p?.kind === k) {
      try {
        book.patterns[k] = receipt(p).plan
      } catch {
        /* Discard an invalid pattern. */
      }
    }
  }
  root.innerHTML =
    '<style>' +
    timberCss +
    css +
    '</style><section class="fit" data-how-ui="timber" data-ui-grid-root="module">' +
    '<div class="top" data-ui-grid="row"><div class="brand">' +
    ico(icons.tree) +
    '木作间</div><div class="tabs"></div><div class="meta"></div></div>' +
    '<div class="view"><canvas aria-label="木作台，拖动调整尺寸，也可以点下方档位"></canvas><svg aria-hidden="true"></svg><div class="tools">' +
    camera('pan', '转动观察', 'eye') +
    camera('smaller', '缩小', 'smaller') +
    camera('larger', '放大', 'larger') +
    camera('reset', '复位视角', 'reset') +
    '</div><div class="read"></div><div class="sawing">齐锯中 · 一次定尺，整组下料</div><div class="swap"></div></div>' +
    '<section class="controls" data-ui-grid="content" data-timber-surface="panel"><div class="copy" aria-live="polite" data-ui-grid="notice"></div><div class="variants"></div><div class="finish" data-ui-grid="row"></div></section></section>'
  const get = <E extends Element = HTMLElement>(q: string) => root.querySelector<E>(q)!
  const ui = get('.fit'),
    canvas = get<HTMLCanvasElement>('canvas'),
    sound = sounds()
  const view = workshop(canvas, get<SVGSVGElement>('.view>svg'), host.sky ?? { hour: 14, cloud: 0.15, rain: 0 })
  const unmount = mountTimberTheme(root)
  let paused = false,
    dead = false,
    pan = false,
    help = false
  let drag: {
    x: number
    y: number
    sx: number
    sy: number
    index: number
    id: number
    camera: boolean
    pickup: ReturnType<typeof view.pickup>
    key?: Setting
    stroke: boolean
    old: Draft
  } | null = null
  const current = () => book[book.active]
  function persist() {
    host.save?.(structuredClone(book))
  }
  function field(): Setting | undefined {
    const d = current()
    if (drag?.key) return drag.key
    if (d.stage === 'done') return
    if (d.stage === 'test') return measure(d.plan).issues[0]?.at
    return d.stage
  }
  function markup() {
    const d = current(),
      p = d.plan,
      f = field(),
      m = measure(p),
      stage = d.stage,
      steps = orders[p.kind].steps as readonly Stage[]
    const focus = (root.activeElement as HTMLElement | null)?.dataset.act
    const [title, copy, go] = prompt(d, help)
    const done = stage === 'done',
      test = stage === 'test',
      failed = test && !m.ok
    const vertical = f === 'height' || f === 'shelf'
    const replace = (q: string, html: string) => {
      const e = get(q)
      if (e.dataset.prev !== html) {
        e.innerHTML = html
        e.dataset.prev = html
      }
    }
    ui.dataset.pan = String(!f || pan)
    ui.dataset.vertical = String(vertical && !pan)
    ui.dataset.stage = stage
    replace(
      '.tabs',
      (['bench', 'rack'] as const).map((k) => button(k, orders[k].name, false, p.kind === k)).join(''),
    )
    replace(
      '.meta',
      '<span>' +
        m.parts.length +
        ' 件木料</span>' +
        camera('mute', book.mute ? '打开声音' : '静音', book.mute ? 'mute' : 'sound'),
    )
    get('[data-act=pan]').setAttribute('aria-pressed', String(pan))
    get('[data-act=pan]').innerHTML = pan && f ? '调尺寸' : ico(icons.eye)
    replace(
      '.copy',
      '<h1 class="title">' + title + '</h1><p class="' + (failed ? 'fault' : '') + '">' + copy + '</p>',
    )
    const extra = done
      ? button('to-other', m.rack ? '去做换鞋凳' : '去做备餐架')
      : m.rack && (stage === 'layout' || (failed && f === 'layout'))
        ? button('swap', '锅篮换边')
        : stage === 'length' && book.patterns[p.kind]
          ? p.commission
            ? button('try', '按现尺寸试摆')
            : button('use', '用上次的样')
          : ''
    replace('.swap', extra)
    const status = done
      ? '已收工'
      : test
        ? '试装'
        : stage === 'length'
          ? '定长'
          : stage === 'height'
            ? '定高'
            : stage === 'shelf'
              ? '分层'
              : '排脚'
    replace(
      '.read',
      '<i>' +
        (done ? '✓' : steps.indexOf(stage) + 1 + ' / ' + (steps.length - 1)) +
        '</i><strong>' +
        status +
        '</strong> · ' +
        (f && !pan
          ? vertical
            ? '上下拖板'
            : f === 'length'
              ? test
                ? '拖动改板长'
                : canvas.clientWidth > 520
                  ? '左右定长，向下拉锯'
                  : '左右拖锯'
              : m.rack
                ? '左右移脚'
                : '拖任一脚'
          : '拖动看四周'),
    )
    if (f) {
      const layout = f === 'layout' && m.rack
      const label = {
        length: '板长',
        height: '台面高',
        shelf: '下层离地',
        layout: m.rack ? '支脚排法' : '每端内收',
      }[f]
      const note = {
        length:
          '每块余 ' +
          (offcut(p).restMm / 10).toFixed(1) +
          ' cm' +
          (offcut(p).sign ? ' · 够做' + m.order.token + '牌' : ''),
        height: '腿长 ' + (m.H - 7) + ' cm',
        shelf: '净高 ' + m.gap + ' cm',
        layout: '最大脚心距 ' + Math.max(...m.spans) + ' / ' + m.maxSpan + ' cm',
      }[f]
      replace(
        '.variants',
        '<div class="row" data-ui-grid="row"><strong>' +
          label +
          (layout ? '' : ' · cm') +
          '</strong><span>' +
          note +
          '</span></div><div class="scale" data-ui-grid="row">' +
          stops(p, f)
            .map((n, i) =>
              button(
                'set-' + i,
                '<b class="' + (layout ? 'word' : '') + '">' + (layout ? railNames[i] : n) + '</b>',
                false,
                p[f] === n,
              ),
            )
            .join('') +
          '</div>',
      )
    } else {
      const text = done
        ? m.parts.length + ' 件木料 · ' + d.actions + ' 次操作 · 已留样'
        : m.rack
          ? '下层净高 ' + m.gap + ' cm · ' + m.supports.length + ' 副脚'
          : '凳脚间净宽 ' + m.bays[0] + ' cm'
      replace(
        '.variants',
        '<div class="note" data-timber-surface="slot"><b>' +
          m.L +
          ' × ' +
          (m.rack ? 40 : 33.8) +
          ' × ' +
          m.H +
          ' cm</b><br>' +
          text +
          '</div>',
      )
    }
    replace(
      '.finish',
      failed
        ? button('hint', help ? '收起提示' : '想听提示') + button('edit', '回去调整', true)
        : done
          ? button('new', '重新放尺') +
            button('next', go) +
            button('job', p.commission ? '改回常款' : m.rack ? '改给小灶' : '改晾靴凳', true)
          : (stage === 'length' ? (p.commission ? button('job', '常用款') : '') : button('back', '上一步')) +
            button('next', '<b>' + go + '</b>', true),
    )
    if (focus && !root.activeElement)
      (
        root.querySelector<HTMLButtonElement>('[data-act="' + focus + '"]') ??
        root.querySelector<HTMLButtonElement>('.finish button:last-child')
      )?.focus({ preventScroll: true })
  }
  function show(effect: Parameters<typeof view.set>[1], save = true) {
    help = false
    markup()
    view.set(current(), effect, book.souvenirs?.[book.active])
    if (effect && effect !== 'none' && !book.mute) sound.play(effect)
    if (save) persist()
  }
  function choose(index: number) {
    const d = current(),
      key = field()
    if (!key) return
    const ticks = stops(d.plan, key),
      value = ticks[Math.max(0, Math.min(ticks.length - 1, index))]
    if (value === d.plan[key]) return
    d.plan[key] = value
    d.actions++
    show(d.stage === 'test' ? 'test' : 'move')
  }
  function command(action: string) {
    if (paused || dead || drag) return
    const d = current(),
      p = d.plan,
      steps = orders[p.kind].steps as readonly Stage[]
    if (action.startsWith('set-')) {
      choose(Number(action.substring(4)))
      return
    }
    if (action === 'hint') {
      help = !help
      markup()
      return
    }
    if (action === 'to-other') action = p.kind === 'rack' ? 'bench' : 'rack'
    if (action === 'job') {
      // Start from the actual dimensions just made. Keep the saved pattern intact until a new finish.
      book[p.kind] = { plan: { ...p, commission: !p.commission }, actions: 0, stage: 'length' }
      view.reset()
      show('none')
      return
    }
    if (action === 'mute') {
      book.mute = !book.mute
      sound.stop()
      persist()
      markup()
      return
    }
    if (action === 'pan') {
      if (!field()) {
        view.turn(0.35, 0)
        return
      }
      pan = !pan
      markup()
      return
    }
    if (action === 'reset') {
      view.reset()
      pan = false
      markup()
      return
    }
    if (action === 'larger' || action === 'smaller') {
      view.zoom(action === 'larger' ? 1.19 : 1 / 1.19)
      return
    }
    pan = false
    if (action === 'bench' || action === 'rack') {
      book.active = action
      view.reset()
      sound.stop()
      show('none')
      return
    }
    if (action === 'swap') {
      p.reverse = !p.reverse
      d.actions++
      show(d.stage === 'test' ? 'test' : 'move')
      return
    }
    if (action === 'new') {
      book[p.kind] = fresh(p.kind)
      view.reset()
      show('none')
      return
    }
    if (action === 'try' && p.commission && d.stage === 'length') {
      d.stage = 'test'
      d.actions++
      show('test')
      return
    }
    if (action === 'use' || (action === 'next' && d.stage === 'done')) {
      const pattern = book.patterns[p.kind] ?? p
      book[p.kind] = { stage: 'test', plan: structuredClone(pattern), actions: 1 }
      show('test')
      return
    }
    if (action === 'back' || action === 'edit') {
      const s = action === 'edit' ? field() : steps[steps.indexOf(d.stage) - 1]
      if (!s) return
      d.stage = s
      d.actions++
      sound.stop()
      show('none')
      return
    }
    if (action === 'next') {
      const was = d.stage
      if (was === 'test') {
        if (!measure(p).ok) return
        const result = receipt(p)
        book.patterns[p.kind] = result.plan
        if (result.signFrom) book.souvenirs![p.kind] = result.plan
      }
      d.actions++
      d.stage = steps[steps.indexOf(was) + 1]
      show(was === 'length' ? 'cut' : was === 'test' ? 'tap' : d.stage === 'test' ? 'test' : 'move')
    }
  }
  root.addEventListener('click', (e) => {
    const action = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act
    if (action) command(action)
  })
  ui.addEventListener('keydown', (e) => {
    if (paused || drag) return
    const key = field(),
      p = current().plan
    if (e.key === 'Escape') {
      command('reset')
      return
    }
    if (key && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      choose(stops(p, key).indexOf(p[key]) + (['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : -1))
    }
  })
  canvas.addEventListener('pointerdown', (e) => {
    if (paused || drag || e.button !== 0) return
    const key = field(),
      d = current()
    const rect = canvas.getBoundingClientRect()
    const pickup = pan ? 'move' : view.pickup(e.clientX - rect.left, e.clientY - rect.top)
    const camera = pan || (!key && pickup !== 'tap')
    drag = {
      pickup,
      key,
      stroke: false,
      id: e.pointerId,
      x: e.clientX,
      sx: e.clientX,
      y: e.clientY,
      sy: e.clientY,
      old: structuredClone(d),
      camera,
      index: key ? stops(d.plan, key).indexOf(d.plan[key]) : 0,
    }
    canvas.setPointerCapture(e.pointerId)
    if (!camera) view.hold(true)
  })
  canvas.addEventListener('pointermove', (e) => {
    if (paused || !drag || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.sx,
      dy = e.clientY - drag.sy
    if (drag.pickup === 'tap') {
      const rect = canvas.getBoundingClientRect()
      view.aim(e.clientX - rect.left, e.clientY - rect.top)
      view.stroke(Math.hypot(dx, dy) / 60)
    }
    if (!drag.camera && drag.old.stage === 'length' && Math.abs(dx) < 16 && dy > 12) drag.stroke = true
    if (drag.stroke) view.stroke(dy / 55)
    if (drag.camera) view.turn((drag.x - e.clientX) * 0.009, (e.clientY - drag.y) * 0.008)
    else if (!drag.stroke && drag.key && drag.pickup !== 'basket' && drag.pickup !== 'pot') {
      const key = drag.key
      const vertical = key === 'height' || key === 'shelf'
      const ticks = stops(drag.old.plan, key)
      const delta = vertical ? -dy : dx * (drag.pickup === 'right' ? -1 : 1)
      // A short pull takes one detent. Wider gaps after it keep fine corrections possible.
      const pitch = Math.min(54, (vertical ? canvas.clientHeight : canvas.clientWidth) / 9)
      const jump =
        Math.abs(delta) < Math.min(13, pitch * 0.44)
          ? 0
          : Math.sign(delta) * (1 + Math.floor((Math.abs(delta) - Math.min(13, pitch * 0.44)) / pitch))
      const index = Math.max(0, Math.min(ticks.length - 1, drag.index + jump))
      if (current().plan[key] !== ticks[index]) {
        current().plan[key] = ticks[index]
        show('move', false)
      }
    }
    drag.x = e.clientX
    drag.y = e.clientY
  })
  function end(cancel = false) {
    if (!drag) return
    const { old, id, camera, pickup, stroke, x, sx, y, sy } = drag
    drag = null
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    if (camera) return
    view.hold(false)
    if (!cancel) {
      if (pickup === 'tap') {
        command('next')
        return
      }
      if (pickup === 'pot' || pickup === 'basket') {
        const left = (pickup === 'pot') === old.plan.reverse
        if ((x - sx) * (left ? 1 : -1) > 22) command('swap')
        return
      }
      if (stroke && y - sy > 46 && current().plan.length === old.plan.length) {
        command('next')
        return
      }
    }
    if (cancel) {
      book[book.active] = old
      show('none', false)
    } else if (JSON.stringify(current().plan) !== JSON.stringify(old.plan)) {
      current().actions++
      if (current().stage === 'test') show('test')
      else {
        markup()
        persist()
      }
    }
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(type, (e) => {
      if (e.pointerId === drag?.id) end(type !== 'pointerup')
    })
  show('none', false)
  return {
    getDraft: () => structuredClone(book),
    setPaused(value: boolean) {
      if (dead) return
      end(true)
      paused = value
      ui.inert = value
      view.pause(value)
      sound.stop()
    },
    destroy() {
      if (dead) return
      dead = true
      end(true)
      unmount()
      sound.dispose()
      view.dispose()
      el.remove()
    },
  }
}
