import test from 'node:test'
import assert from 'node:assert/strict'
import { KERF_MM } from '../src/machining.ts'
import { cutList, fresh, measure, orders, receipt, resume, settings, validPlan } from '../src/fit-plan.ts'
import type { Draft, JobKind, Member, Plan } from '../src/fit-plan.ts'

function* plans(kind: JobKind): Generator<Plan> {
  const spec = orders[kind]
  for (const length of spec.length)
    for (const height of spec.height)
      for (const shelf of spec.shelf)
        for (const layout of spec.layout)
          for (const reverse of kind === 'rack' ? [false, true] : [false])
            yield { kind, length, height, shelf, layout, reverse }
}

for (const kind of ['bench', 'rack'] as const) {
  test(kind + ': every setting is useful and every length/height has a solution on either side', () => {
    const all = [...plans(kind)]
    const good = all.filter((p) => measure(p).ok)
    for (const key of settings) {
      assert.deepEqual(new Set(good.map((p) => p[key])), new Set(orders[kind][key]), key)
    }
    for (const p of all) {
      assert.ok(good.some((q) => q.length === p.length && q.height === p.height && q.reverse === p.reverse))
      const m = measure(p)
      assert.equal(m.ok, m.objects.every((o) => o.fits) && m.spans.every((s) => s <= m.maxSpan))
      if (!m.ok) {
        assert.throws(() => receipt(p))
        continue
      }
      // Test the actual item envelopes against the frames, independently of the reported clearance.
      const footprints = m.objects.map(({ x, kind }) => {
        const half = { boots: 13, basket: 23, pot: 19 }[kind]
        assert.ok(m.bays.some((_, i) => x - half >= m.supports[i] + 2 && x + half <= m.supports[i + 1] - 2))
        assert.ok(m.gap >= { boots: 30, basket: 36, pot: 27 }[kind])
        return [x - half, x + half]
      })
      assert.ok(footprints[0][1] <= footprints[1][0])
    }
  })
}

test('bench: spreading both pairs clears the boots but can introduce a load problem', () => {
  const p = { ...fresh('bench').plan, length: 76 }
  const tooTight = measure({ ...p, layout: 11 })
  assert.ok(tooTight.tight >= 0 && !tooTight.bow)
  assert.ok(tooTight.objects.every((o) => !o.fits))
  const atLimit = measure({ ...p, layout: 9 })
  assert.ok(atLimit.ok)
  assert.deepEqual(atLimit.room, [0])
  const tooWide = measure({ ...p, layout: 5 })
  assert.ok(tooWide.objects.every((o) => o.fits))
  assert.ok(tooWide.bow > 0 && !tooWide.ok)
  assert.equal(tooWide.issues[0].at, 'layout')
})

test('rack: moving the middle frame or swapping the contents changes which bay fits', () => {
  const p = { ...fresh('rack').plan, length: 114, height: 74, shelf: 22, layout: 4 }
  assert.ok(measure(p).ok)
  const swapped = { ...p, reverse: true }
  assert.equal(measure(swapped).tight, 1)
  assert.ok(measure({ ...swapped, layout: -4 }).ok)
  const tooLow = measure({ ...p, shelf: 32, height: 66 })
  assert.ok(tooLow.low > 0 && tooLow.tight < 0)
  assert.deepEqual(
    tooLow.objects.map((o) => o.fits),
    [false, true],
  )
  assert.equal(tooLow.issues[0].at, 'shelf')
  assert.ok(measure({ ...p, layout: 0 }).bow > 0)
  assert.ok(measure({ ...p, layout: 0, length: 106 }).ok)
})

function box(m: Member) {
  const size =
    m.role === 'leg' ? [m.W, m.L, m.T] : m.role === 'cap' || m.role === 'tie' ? [m.W, m.T, m.L] : [m.L, m.T, m.W]
  return [m.x, m.y, m.z].map((v, i) => [v - size[i] / 2, v + size[i] / 2])
}

test('frame members meet on faces, support both layers and never occupy the same wood', () => {
  for (const p of [...plans('bench'), ...plans('rack')]) {
    if (p.reverse) continue
    const { parts, supports } = measure(p)
    assert.equal(parts.length, p.kind === 'bench' ? 9 : supports.length === 2 ? 15 : 19)
    const boxes = parts.map(box)
    for (const [i, m] of parts.entries()) {
      const b = boxes[i]
      if (m.role === 'leg') assert.equal(b[1][0], 0)
      let contacts = 0
      boxes.forEach((other, j) => {
        if (j === i) return
        const overlap = b.map(([lo, hi], k) => Math.min(hi, other[k][1]) - Math.max(lo, other[k][0]))
        assert.ok(overlap.some((d) => d < 1e-6))
        if (overlap[0] > 0 && overlap[2] > 0 && Math.abs(b[1][0] - other[1][1]) < 1e-6) contacts++
      })
      if (m.role === 'top' || m.role === 'lower') assert.equal(contacts, supports.length)
      if (m.role === 'cap') assert.equal(contacts, 2)
    }
  }
})

test('each cut accounts for its blank, all retained stock, one kerf and one offcut', () => {
  for (const p of [...plans('bench'), ...plans('rack')]) {
    if (p.reverse || !measure(p).ok) continue
    const { parts } = measure(p)
    const { cuts } = receipt(p)
    assert.equal(cuts.length, parts.length)
    assert.equal(new Set(cuts.map((c) => c.id)).size, cuts.length)
    cuts.forEach((cut, i) => {
      const m = parts[i],
        section = Math.round(m.W * 10) * Math.round(m.T * 10)
      assert.equal(cut.role, m.role)
      assert.equal(cut.mm, m.L * 10)
      assert.equal(cut.retainedMm3, cut.mm * section)
      assert.equal(cut.sawdustMm3, KERF_MM * section)
      assert.ok(cut.restMm > 0)
      assert.equal(cut.offcutsMm3, cut.restMm * section)
      assert.equal(cut.stockMm3, cut.retainedMm3 + cut.offcutsMm3 + cut.sawdustMm3)
    })
  }
})

test('resume preserves independent draft decisions, rejects invalid stages and rechecks finished work', () => {
  const trial: Draft = {
    plan: { ...fresh('rack').plan, length: 114, layout: -4, reverse: true, shelf: 22, height: 74 },
    stage: 'test',
    actions: 8,
  }
  const restored = resume(JSON.parse(JSON.stringify(trial)), 'rack')
  assert.deepEqual(trial, restored)
  assert.deepEqual(cutList(restored.plan), receipt(trial.plan).cuts)
  const done: Draft = { ...trial, stage: 'done' }
  assert.deepEqual(resume(done, 'rack'), done)
  restored.plan.reverse = false
  assert.equal(trial.plan.reverse, true)
  assert.deepEqual(resume({ ...restored, stage: 'done' }, 'rack'), fresh('rack'))
  assert.deepEqual(resume(trial, 'bench'), fresh('bench'))
  assert.deepEqual(resume({ ...fresh('bench'), stage: 'shelf' }, 'bench'), fresh('bench'))
  assert.deepEqual(resume({ ...trial, actions: -1 }, 'rack'), fresh('rack'))
  for (const length of [NaN, Infinity, -1, 0]) {
    const plan = { ...trial.plan, length }
    assert.ok(!validPlan(plan))
    assert.throws(() => cutList(plan))
    assert.deepEqual(resume({ ...trial, plan }, 'rack'), fresh('rack'))
  }
})

test('only one sign is reserved and it must really fit beyond the kerf', () => {
  const p = { ...fresh('rack').plan, layout: 4 }
  const cut = receipt(p)
  assert.equal(cut.cuts[0].restMm, 159)
  assert.equal(cut.signFrom, null)
  const small = receipt({ ...p, length: 110 })
  assert.equal(small.cuts[0].restMm, 199)
  assert.equal(small.signFrom, small.cuts[0].id)
})

test('return visits have physical solutions, valid receipts and no dead end in on-site corrections', () => {
  for (const kind of ['rack', 'bench'] as const) {
    const all = [...plans(kind)].map((p) => ({ ...p, commission: true }))
    const good = all.filter((p) => measure(p).ok)
    assert.ok(good.length > 0 && good.length < all.length)
    for (const p of all) {
      const m = measure(p)
      const expected =
        kind === 'bench'
          ? p.length <= 80 && m.bays[0] >= 58 && m.spans[0] <= 64
          : p.length <= 114 &&
            p.reverse &&
            p.shelf >= 26 &&
            m.gap >= 42 &&
            m.bays.length === 2 &&
            m.bays[0] >= 42 &&
            m.bays[1] >= 50
      assert.equal(m.ok, expected)
      if (m.ok) {
        assert.deepEqual(receipt(p).plan, p)
        continue
      }
      assert.throws(() => receipt(p))
      // Walk every possible correction that acts on the currently offered control.
      const seen = new Set<string>()
      const queue = [p]
      while (queue.length) {
        const q = queue.shift()!,
          key = JSON.stringify(q)
        if (seen.has(key)) continue
        seen.add(key)
        const issue = measure(q).issues[0]
        if (!issue) {
          queue.length = 0
          seen.add('complete')
          break
        }
        for (const x of orders[kind][issue.at]) queue.push({ ...q, [issue.at]: x })
        if (kind === 'rack' && issue.at === 'layout') queue.push({ ...q, reverse: !q.reverse })
      }
      assert.ok(seen.has('complete'), JSON.stringify(p))
    }
  }
})

test('a repeat can start from the old drawing but cannot inherit success or a second plaque', () => {
  const old = { ...fresh('rack').plan, length: 110, layout: 4 }
  const used = receipt(old)
  assert.ok(used.signFrom)
  const again = { ...used.plan, commission: true }
  assert.equal(measure(again).issues[0].at, 'length')
  const changed = { ...again, length: 114, layout: -4, reverse: true, shelf: 26 }
  assert.equal(receipt(changed).signFrom, null)
  assert.equal(used.plan.length, 110)
  assert.ok(!validPlan({ ...old, commission: 'yes' } as unknown as Plan))
})
