import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
const out = process.env.QA_EVIDENCE_DIR || '/tmp/how-fit-qa'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
})
try {
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
    [320, 720],
    [844, 390],
  ]) {
    const mobile = width !== 1280,
      errors = []
    const p = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
      hasTouch: mobile,
      isMobile: mobile,
      reducedMotion: mobile ? 'reduce' : 'no-preference',
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    p.on('requestfailed', (r) => errors.push(r.url().slice(0, 70)))
    await p.goto(new URL('../dist/fit.html', import.meta.url).href)
    const canvas = p.locator('canvas')
    const state = () =>
      p.evaluate(() => {
        const book = JSON.parse(localStorage.getItem('home-of-woods.fit.v1'))
        return book[book.active]
      })
    const hit = async (a) => {
      const target = p.locator('[data-act="' + a + '"]')
      if (mobile) await target.tap()
      else await target.click()
    }
    async function check(name, save = false) {
      await p.waitForTimeout(100)
      const problems = await p.locator('.fit').evaluate((node) => {
        const failures = []
        for (const el of node.querySelectorAll(
          'button,.controls,.read,.view,.title,.copy,.row,.tabs,.scale,.top',
        )) {
          const r = el.getBoundingClientRect()
          if (!r.width) continue
          if (
            (el.tagName === 'BUTTON' && (r.width < 43.99 || r.height < 43.99)) ||
            r.x < -0.1 ||
            r.right > innerWidth + 0.1 ||
            r.top < -0.1 ||
            r.bottom > innerHeight + 0.1 ||
            el.scrollWidth > el.clientWidth + 1
          )
            failures.push([el.dataset.act || el.className, r.toJSON(), el.scrollWidth, el.clientWidth])
        }
        return failures
      })
      assert.deepEqual(problems, [], width + ' ' + name + ' ' + JSON.stringify(problems))
      if (save) await p.screenshot({ path: resolve(out, width + '-' + name + '.png') })
    }
    await canvas.waitFor()
    await p.waitForTimeout(450)
    await check('start', true)
    if (width === 390 || width === 1280) {
      const scene = p.locator('.fit')
      await scene.evaluate((e) => (e.dataset.uiGridDebug = 'true'))
      await p.waitForTimeout(160)
      await p.screenshot({ path: resolve(out, width + '-guides.png') })
      await scene.evaluate((e) => delete e.dataset.uiGridDebug)
    }
    if (!mobile) {
      const c = await canvas.boundingBox()
      await p.mouse.move(c.x + c.width * 0.68, c.y + c.height * 0.41)
      await p.mouse.down()
      await p.mouse.move(c.x + c.width * 0.68 - 62, c.y + c.height * 0.41, { steps: 6 })
      await p.mouse.up()
      assert.equal((await state()).plan.length, 72)
      assert.equal((await state()).actions, 1)
    } else await hit('set-1')
    await hit('next')
    if (!mobile) await p.waitForTimeout(1760)
    await check('layout', width === 320)
    await hit('set-1')
    await hit('next')
    if (!mobile) await p.waitForTimeout(1150)
    await check('bench-fit', width === 390)
    await hit('next')
    assert.equal((await state()).stage, 'done')
    assert.equal((await state()).actions, 5)
    if (!mobile) await p.waitForTimeout(1250)
    await check('done', true)
    await p.reload()
    await canvas.waitFor()
    assert.equal(await p.locator('.fit').getAttribute('data-stage'), 'done')
    await hit('next')
    await hit('next')
    assert.equal((await state()).actions, 2)
    await hit('new')
    await hit('next')
    await hit('next')
    await check('sag', width === 320)
    assert.equal((await state()).stage, 'test')
    assert.match(await p.locator('.copy').innerText(), /压弯/)
    await hit('set-4')
    assert.doesNotMatch(await p.locator('.copy').innerText(), /往外/)
    await hit('hint')
    assert.match(await p.locator('.copy').innerText(), /往外/)
    await hit('set-2')
    await hit('next')
    assert.equal((await state()).stage, 'done')
    await hit('rack')
    await hit('next')
    await check('height')
    await hit('next')
    await check('shelf')
    await hit('next')
    await check('rack-feet', width === 844)
    await hit('next')
    assert.match(await p.locator('.copy').innerText(), /左格/)
    await check('rack-blocked', width === 390)
    await hit('set-3')
    assert.match(await p.locator('.copy').innerText(), /撑得住/)
    await hit('next')
    assert.equal((await state()).stage, 'done')
    assert.equal((await state()).actions, 6)
    if (!mobile) await p.waitForTimeout(1300)
    await check('rack-done', true)
    await hit('new')
    await hit('set-0')
    await hit('next')
    await hit('set-0')
    await hit('next')
    await hit('set-4')
    await hit('next')
    await hit('swap')
    await hit('next')
    await hit('hint')
    assert.match(await p.locator('.copy').innerText(), /放低/)
    await hit('set-1')
    await hit('hint')
    assert.match(await p.locator('.copy').innerText(), /两副脚/)
    await hit('set-0')
    await hit('next')
    assert.equal((await state()).stage, 'done')
    if (!mobile) await p.waitForTimeout(1300)
    await check('short', width === 390)
    await hit('job')
    const start = await state()
    assert.equal(start.plan.commission, true)
    assert.equal(start.plan.length, 106)
    await check('left-pot')
    // Use the previous pattern unchanged, fix the actual assembly rather than restarting.
    await hit('try')
    assert.equal((await state()).stage, 'test')
    await hit('set-2') // 114
    await hit('set-3') // shelf 26
    await hit('set-2') // height 74
    await hit('set-1') // support 4 cm left
    await check('adapted', width === 390)
    await hit('next')
    assert.equal((await state()).stage, 'done')
    assert.equal((await state()).plan.reverse, true)
    assert.equal(
      await p.evaluate(() => JSON.parse(localStorage.getItem('home-of-woods.fit.v1')).souvenirs.rack.length),
      106,
    )
    await hit('to-other')
    await hit('job')
    await hit('set-0') // 68 is too short
    await hit('next')
    await hit('set-2')
    await hit('next')
    await hit('set-2') // 76
    assert.match(await p.locator('.copy').innerText(), /还差 4/)
    await hit('set-0')
    assert.match(await p.locator('.copy').innerText(), /压弯/)
    await hit('set-1')
    assert.match(await p.locator('.copy').innerText(), /撑得住/)
    await hit('next')
    assert.equal((await state()).stage, 'done')
    await p.waitForFunction(
      () => document.querySelector('main>div').shadowRoot.querySelector('canvas').dataset.motion === 'idle',
    )
    await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const before = await canvas.getAttribute('data-draws')
    await p.waitForTimeout(250)
    assert.equal(await canvas.getAttribute('data-draws'), before)
    assert.deepEqual(errors, [])
    console.log(width + '×' + height, 'passed', await canvas.evaluate((c) => ({ ...c.dataset })))
    await p.close()
  }
} finally {
  await browser.close()
}
