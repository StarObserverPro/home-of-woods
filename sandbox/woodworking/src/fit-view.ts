import * as T from 'three'
import { KERF_MM } from './machining.ts'

import { createInteriorLighting } from '../../../src/scene/lighting/interior-lighting.ts'
import { createSkySample, sampleSkyLight } from '../../../src/scene/lighting/sky-light.ts'
import { makeLoad } from './fit-props.ts'
import { holdDown, makeTools } from './fit-tools.ts'
import { backdrop, createRoom, free, landing, plank, stoveCorner } from './fit-workshop.ts'
import { measure, offcut, stockLength } from './fit-plan.ts'
import type { Draft, Member, Plan } from './fit-plan.ts'

type Motion = 'cut' | 'test' | 'tap' | 'move' | 'none'
const kerf = KERF_MM / 10
const clamp = (x: number) => Math.max(0, Math.min(1, x))
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))
const seconds = { cut: 1.62, test: 0.98, tap: 1.04, move: 0.25, none: 0 }
export type SkyInput = { hour: number; cloud: number; rain: number }
export function workshop(canvas: HTMLCanvasElement, overlay: SVGSVGElement, sky: SkyInput) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8))
  renderer.toneMapping = T.ACESFilmicToneMapping
  const scene = new T.Scene(),
    bg = backdrop()
  scene.background = bg
  const camera = new T.OrthographicCamera(-10, 10, 10, -10, 0.1, 160)
  // Near-field adapter. 10 cm per scene unit, shared interior profile, one lighting sample.
  const light = createInteriorLighting(scene, new T.Vector3(-3, 6, 6))
  const sample = sampleSkyLight(createSkySample(), sky.hour, sky.cloud, sky.rain)
  sample.sunDirection.applyAxisAngle(new T.Vector3(0, 1, 0), 1.12)
  light.setSky(sample, sky.hour)
  renderer.toneMappingExposure = light.exposure * 1.18
  canvas.dataset.shadowRules = light.stats().rules
  const root = new T.Group(),
    work = new T.Group(),
    props = new T.Group()
  scene.add(root)
  root.scale.setScalar(0.1)
  root.add(work, props)
  let dead = false,
    paused = false,
    frame = 0,
    draws = 0,
    w = 0,
    h = 0,
    zoom = 1,
    angle = 0.18,
    high = 0.42
  const cleanup = createRoom(root, invalidate),
    tools = makeTools(invalidate)
  const { mallet, saw, square } = tools
  root.add(mallet, saw, square)
  const loads = {
    boots: makeLoad('boots'),
    other: makeLoad('boots', true),
    pot: makeLoad('pot'),
    basket: makeLoad('basket'),
    sack: makeLoad('sack'),
  }
  props.add(...Object.values(loads))
  const { porch, firewood } = landing(),
    stove = stoveCorner()
  const clamps = [holdDown(), holdDown()]
  root.add(porch, firewood, stove, ...clamps.map((c) => c.base))
  const mark = new T.Mesh(new T.BoxGeometry(0.22, 0.04, 9.3), new T.MeshBasicMaterial({ color: '#502c16' }))
  root.add(mark)
  const blanks: T.Mesh[] = []
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let state: Draft,
    m: ReturnType<typeof measure>,
    start = 0,
    motion: Motion = 'none'
  const off: T.Mesh[] = []
  let pegs: T.Mesh[] = [],
    tops: T.Mesh[] = [],
    pieces: { def: Member; obj: T.Mesh; from: T.Vector3 }[] = []
  let lastWidth = 0,
    boardCount = 0,
    sign: T.Group | undefined
  const vec = new T.Vector3()
  function invalidate() {
    if (!frame && !dead && !paused) frame = requestAnimationFrame(draw)
  }
  let target = -1,
    keepsake = false
  function set(d: Draft, anim: Motion = 'none', previousSign?: Plan) {
    if (anim !== 'tap') target = -1
    const prev = pieces,
      old = state
    motion = reduced.matches ? 'none' : anim
    state = structuredClone(d)
    m = measure(d.plan)
    start = performance.now()
    lastWidth = old?.plan.length || m.L
    free(work)
    blanks.length = 0
    off.length = 0
    pieces = []
    tops = []
    pegs = []
    const { H, L, rack } = m
    for (const [i, def] of m.parts.entries()) {
      const obj = plank(def, i)
      work.add(obj)
      if (def.role === 'top' || def.role === 'lower') {
        if (d.stage === 'length' || motion === 'cut') {
          const raw = plank({ ...def, L: stockLength(d.plan) }, i)
          blanks.push(raw)
          work.add(raw)
        }
        const waste = plank(
          { ...def, L: stockLength(d.plan) - L - kerf, x: stockLength(d.plan) / 2 + kerf / 2 },
          i,
        )
        off.push(waste)
        work.add(waste)
      }
      const prior = prev[i]
      const from =
        prior?.def.role === def.role && old?.plan.kind === d.plan.kind
          ? prior.obj.position.clone()
          : obj.position.clone()
      pieces.push({ def, obj, from })
      if (def.role === 'top') {
        // Longitudinal subdivisions let a loaded plank visibly bend between the supports.
        const material = obj.material
        const shaderBase = material.onBeforeCompile
        material.onBeforeCompile = (shader, renderer) => {
          shaderBase.call(material, shader, renderer)
          const bend = { value: 0 }
          obj.userData.bend = bend
          shader.uniforms.uBow = bend
          shader.vertexShader =
            'uniform float uBow;\n' +
            shader.vertexShader.replace(
              '#include <begin_vertex>',
              '#include <begin_vertex>\ntransformed.y-=uBow*pow(max(0.,1.-pow(abs(position.x)/' +
                m.supports.at(-1)!.toFixed(3) +
                ',2.)),2.);',
            )
        }
        material.customProgramCacheKey = () => 'fit-bending-v1-' + m.supports.at(-1)
        if (m.bow && d.stage === 'test') {
          // Even stations along the board, extra rings solely at the eased edges.
          const { L, T: thick, W } = def
          const geo = new T.BoxGeometry(L, thick, W, 36, 4, 4)
          const a = geo.attributes.position,
            normal = geo.attributes.normal,
            r = 0.4
          const end = new T.Vector3(L / 2 - r, thick / 2 - r, W / 2 - r),
            begin = end.clone().negate()
          const q = new T.Vector3(),
            core = new T.Vector3(),
            n = new T.Vector3()
          for (let i = 0; i < a.count; i++) {
            q.fromBufferAttribute(a, i)
            for (const k of ['x', 'y', 'z'] as const) {
              const steps = k === 'x' ? 18 : 2,
                edge = end[k] + r,
                sign = Math.sign(q[k])
              const f = Math.round((Math.abs(q[k]) / edge) * steps)
              q[k] = sign * (f === steps ? edge : (f * end[k]) / (steps - 1))
            }
            core.copy(q).clamp(begin, end)
            n.copy(q).sub(core).normalize()
            q.copy(core).addScaledVector(n, r)
            a.setXYZ(i, q.x, q.y, q.z)
            normal.setXYZ(i, n.x, n.y, n.z)
          }
          geo.clearGroups()
          obj.geometry.dispose()
          obj.geometry = geo as typeof obj.geometry
        }
        tops.push(obj)
      }
    }
    boardCount = off.length
    sign = undefined
    keepsake = !!previousSign && !offcut(d.plan).sign && d.stage === 'done'
    if (d.stage !== 'length' && (keepsake || offcut(d.plan).sign)) {
      sign = new T.Group()
      // Reuse the first physical cutoff, including its original length and grain.
      const signLength = offcut(keepsake ? previousSign! : d.plan).restMm / 10
      const face = keepsake ? plank({ ...m.parts[0], L: signLength }, 0) : off[0]
      sign.add(face)
      face.position.set(0, 0, 0)
      const ink = document.createElement('canvas')
      ink.width = 512
      ink.height = 256
      const g = ink.getContext('2d')!
      g.fillStyle = '#52290f'
      g.font = 'bold 132px "Songti SC",serif'
      g.fillText(m.order.token, 164, 175, 315)
      g.beginPath()
      for (let j = 0; j < 3; j++) {
        g.moveTo(88, 42 + j * 38)
        g.lineTo(44 - j * 8, 110 + j * 38)
        g.lineTo(132 + j * 8, 110 + j * 38)
        g.closePath()
      }
      g.fill()
      g.fillRect(81, 170, 14, 39)
      const stamp = new T.CanvasTexture(ink)
      stamp.colorSpace = T.SRGBColorSpace
      const label = new T.Mesh(
        new T.PlaneGeometry(signLength - 1, 8),
        new T.MeshBasicMaterial({ map: stamp, transparent: true, depthWrite: false }),
      )
      label.rotation.x = -Math.PI / 2
      label.position.y = 1.52
      label.name = 'stamp'
      sign.add(label)
      work.add(sign)
      // Lean the upper rear edge against the front leg and put the lower edge on the landing.
      const tilt = 1.25,
        half = m.parts[0].W / 2
      sign.userData.pose = new T.Vector3(
        m.supports[0],
        half * Math.sin(tilt) + 1.5 * Math.cos(tilt),
        (m.rack ? 19 : 16) + half * Math.cos(tilt) + 1.5 * Math.sin(tilt),
      )
    }
    const pegGeo = new T.CylinderGeometry(0.66, 0.69, 1.7, 14),
      pegMat = new T.MeshStandardMaterial({ color: '#663918', roughness: 0.67 })
    for (const x of m.supports)
      for (const top of m.parts.filter((p) => p.role === 'top')) {
        const peg = new T.Mesh(pegGeo, pegMat)
        peg.position.set(x, H - 0.8, top.z)
        peg.castShadow = peg.receiveShadow = true
        work.add(peg)
        pegs.push(peg)
      }
    for (const obj of Object.values(loads)) obj.visible = false
    invalidate()
  }
  function orient(raw: number) {
    const { rack, H } = m
    const tall = state.stage === 'test'
    const onsite = rack && m.order.leftPot && (tall || state.stage === 'done')
    const width = onsite ? 216 : rack ? 175 : 128,
      height = (rack ? 121 : 91) + (tall ? 17 : 0)
    const view =
      Math.max(
        (T.MathUtils.lerp(width, rack ? 168 : 122, raw) * h) / w,
        T.MathUtils.lerp(height, rack ? 93 : 75, raw),
      ) / zoom
    const center =
      T.MathUtils.lerp(H * 0.48 + (state.stage === 'done' ? 2 : tall ? 12 : 0), rack ? 15 : 12, raw) * 0.1
    const pitch = high + 0.19 * raw - (state.stage === 'done' ? 0.06 : 0),
      yaw = angle + 0.38 * raw + (state.stage === 'done' ? 0.16 : 0)
    bg.offset.x = (1 - bg.repeat.x) * (0.5 + yaw * 0.39)
    bg.offset.y = (1 - bg.repeat.y) * (0.78 - 0.32 * pitch)
    camera.left = ((-view * w) / h) * 0.05
    camera.right = -camera.left
    camera.top = view * 0.05
    camera.bottom = -camera.top
    const focus = onsite ? -1.1 : 0
    camera.position.set(focus + Math.sin(yaw) * 40, center + pitch * 40, Math.cos(yaw) * 40)
    camera.lookAt(focus, center, 0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
  function project(pos: number[]) {
    vec.fromArray(pos).multiplyScalar(0.1).project(camera)
    return [((vec.x + 1) * w) / 2, ((1 - vec.y) * h) / 2]
  }
  // Wide targets projected from the same camera as the model. No pixel-sized hits.
  function aim(x: number, y: number) {
    let best = Infinity
    pegs.forEach((peg, i) => {
      const [u, v] = project(peg.position.toArray())
      const dist = (u - x) ** 2 + (v - y) ** 2
      if (dist < best) {
        best = dist
        target = i
      }
    })
    invalidate()
  }
  function pickup(x: number, y: number) {
    const near = (a: number[], radius: number) => {
      const [u, v] = project(a)
      return Math.hypot(x - u, y - v) <= radius
    }
    const { H, rack, supports } = m
    if (state.stage === 'test' && m.ok) {
      const hit = pegs.some((peg) => near(peg.position.toArray(), Math.max(24, w * 0.026)))
      const hammer = [0, 8, 16, 24].some((z) =>
        near([supports.at(-1)!, H + 14, pegs.at(-1)!.position.z + z], Math.max(28, w * 0.038)),
      )
      if (hit || hammer) {
        aim(x, y)
        return 'tap'
      }
    }
    if (rack && (state.stage === 'layout' || (state.stage === 'test' && m.issues[0]?.at === 'layout'))) {
      for (const { kind } of m.objects) {
        const obj = loads[kind as 'pot' | 'basket']
        if (near([obj.position.x, obj.position.y + 14, obj.position.z], Math.max(23, Math.min(w / 10, h * 0.13))))
          return kind
      }
    }
    if (!rack && (state.stage === 'layout' || (state.stage === 'test' && m.issues[0]?.at === 'layout'))) {
      const middle = project([0, H * 0.45, 14])
      if (x > middle[0]) return 'right'
    }
    return 'move'
  }
  let holding = false,
    pull = 0
  let transition = false
  function busy(v: boolean) {
    if (transition === v) return
    transition = v
    canvas.dataset.cutting = String(v)
  }
  function dimension(a: number[], b: number[], txt: string, bad: boolean, vertical = false) {
    const point = project
    const [x, y] = point(a),
      [X, Y] = point(b)
    const dx = vertical ? 5 : 0,
      dy = vertical ? 0 : 5
    const fill = bad ? '#ffac81' : holding ? '#fffdf0' : '#fff1b6'
    const tx = Math.max(51, Math.min(w - 51, (x + X) / 2 + (vertical ? 36 : 0))),
      ty = Math.max(20, Math.min(h - 12, (y + Y) / 2 - (vertical ? 0 : 15)))
    const line = 'M' + x + ' ' + y + 'L' + X + ' ' + Y
    const tick = (u: number, v: number) => 'M' + (u - dx) + ' ' + (v - dy) + 'l' + 2 * dx + ' ' + 2 * dy
    return `<g stroke="${fill}" stroke-width="2">
      <path d="${line}${tick(x, y)}${tick(X, Y)}"/>
      <text x="${tx}" y="${ty}" stroke="#322616" stroke-width="4" paint-order="stroke" text-anchor="middle" dominant-baseline="central" fill="${fill}">${txt}</text>
    </g>`
  }
  function labels(active: boolean) {
    if (active || state.stage === 'done') {
      overlay.innerHTML = ''
      return
    }
    const { L, H, rack, supports, room, gap } = m
    let html = ''
    const stage = state.stage
    const adjust = stage === 'test' ? m.issues[0]?.at : stage
    if (stage === 'length') {
      const start = -stockLength(state.plan) / 2
      html = dimension([start, 2, 22], [start + L, 2, 22], '↔ ' + L + ' cm', false)
    } else if (adjust === 'length') {
      html = dimension([-L / 2, H + 3, 20], [L / 2, H + 3, 20], L + ' cm', true)
    } else if (adjust === 'height' || adjust === 'shelf') {
      const top = adjust === 'height' ? H : m.under ? state.plan.shelf : H - 3,
        x = L / 2 + 3
      html = dimension(
        [x, adjust === 'height' || m.under ? 0 : state.plan.shelf, 18],
        [x, top, 18],
        '↕ ' + (adjust === 'height' ? H : m.under ? state.plan.shelf : gap) + ' cm',
        stage === 'test',
        true,
      )
    } else if (stage === 'test' && m.bow) {
      html = dimension([supports[0], H + 3, 22], [supports[1], H + 3, 22], '脚心距 ' + m.spans[0] + ' cm', true)
    } else if (stage === 'layout' || !m.ok) {
      const y = rack ? H - 5 : 42
      for (let i = 0; i < m.bays.length; i++)
        html += dimension(
          [supports[i] + 2, y, 22],
          [supports[i + 1] - 2, y, 22],
          (w > 540 ? '净宽 ' : '') + m.bays[i] + ' cm',
          stage === 'test' && room[i] < 0,
        )
    }
    if (stage === 'layout' || (stage === 'test' && adjust === 'layout')) {
      for (const [i, s] of supports.entries()) {
        if (rack && (i !== 1 || supports.length !== 3)) continue
        const [x, y] = project([s, H * 0.63, rack ? 17 : 14])
        html +=
          '<text x="' +
          x +
          '" y="' +
          y +
          '" text-anchor="middle" fill="#ffe2a1" stroke="#3c2c20" paint-order="stroke" stroke-width="3" font-size="25">↔</text>'
      }
    }
    if (stage === 'test' && stove.visible) {
      const [x, y] = project([-76, 55, 8])
      html +=
        '<text x="' +
        Math.max(x, 18) +
        '" y="' +
        y +
        '" fill="#ffedbd" text-anchor="middle" stroke="#2a2415" stroke-width="3" paint-order="stroke">灶</text>'
    }
    if (stage === 'test' && !m.ok) {
      // The two jaws of the clearance gauge show where a load is being stopped.
      for (const [i, item] of m.objects.entries()) {
        if (item.fits || adjust === 'length' || m.under) continue
        const bay = m.bays.length === 1 ? 0 : i
        const y = rack ? state.plan.shelf + 15 : 10
        const points =
          item.kind === 'basket' && m.low
            ? [[item.x, H - 3, 20]]
            : [
                [supports[bay] + 2, y, rack ? 17 : 14],
                [supports[bay + 1] - 2, y, rack ? 17 : 14],
              ]
        for (const pos of points) {
          const [x, v] = project(pos)
          html +=
            '<circle cx="' +
            x +
            '" cy="' +
            v +
            '" r="8" fill="#ff703659" stroke="#ffca86" stroke-width="2"/><circle cx="' +
            x +
            '" cy="' +
            v +
            '" r="3" fill="#ffe7bb"/>'
        }
        if (!rack) break
      }
    }
    if (overlay.innerHTML !== html) overlay.innerHTML = html
  }
  function draw(now: number) {
    frame = 0
    if (dead || paused || !state || !w || !h) return
    const { H, L, rack, bow } = m,
      stage = state.stage
    const t = seconds[motion] ? clamp((now - start) / (seconds[motion] * 1000)) : 1
    const cutting = motion === 'cut' && t < 1,
      tap = motion === 'tap' && t < 1,
      moving = motion === 'move' && t < 1
    busy(cutting)
    const test = stage === 'test' || stage === 'done'
    const slide = motion === 'test' ? ease((t - 0.16) * 2.25) : 1,
      drop = motion === 'test' ? ease((t - 0.32) * 2.2) : 1
    const sag = test && bow ? Math.min(5, bow * 0.65 + 1.4) * drop : 0
    const raw = stage === 'length' ? 1 : cutting ? 1 - ease((t - 0.64) / 0.36) : 0
    const full = stockLength(state.plan),
      stack = boardCount * 3
    const slideLength = moving && stage === 'length' ? T.MathUtils.lerp(lastWidth, L, ease(t)) : L
    const cutX = slideLength - full / 2,
      stackZ = 9
    orient(raw)
    const finished = stage === 'done' && !tap
    stove.visible = m.order.leftPot && test
    porch.visible = finished || stove.visible
    cleanup.room.visible = !porch.visible
    firewood.visible = !!m.order.minShelf && stage !== 'length' && !cutting
    firewood.position.set(m.under ? 0 : -25, 0, m.under ? -38 : 0)
    mark.visible = raw === 1 && !cutting
    mark.position.set(cutX, stack + 0.024, stackZ)
    clamps.forEach(({ base, jaw }, i) => {
      base.visible = !porch.visible
      base.position.set(
        T.MathUtils.lerp((i ? 1 : -1) * (L / 2 + 19), i ? 6 : -full / 2 + 12, raw),
        0,
        T.MathUtils.lerp(-16, stackZ - 5.65, raw),
      )
      base.scale.y = T.MathUtils.lerp(0.42, rack ? 1 : 0.7, raw)
      jaw.position.y = raw ? (stack + 1.45 * (cutting ? 1 - ease(t * 10) : 1)) / base.scale.y : 0
    })
    const intact = stage === 'length' || (cutting && t < 0.48)
    blanks.forEach((blank, i) => {
      blank.visible = intact
      blank.position.set(0, stack - i * 3 - 1.5, stackZ)
    })
    for (const [i, { def, obj, from }] of pieces.entries()) {
      obj.position.set(def.x, def.y, def.z)
      if (moving) {
        obj.position.lerp(from, 1 - ease(t))
        if (def.role === 'top' || def.role === 'lower') obj.scale.x = (lastWidth + (L - lastWidth) * ease(t)) / L
      } else obj.scale.x = 1
      obj.visible = !intact
      if (stage === 'height' && (def.role === 'lower' || def.role === 'tie')) obj.visible = false
      if (i < boardCount && raw) {
        obj.position.lerp(vec.set((slideLength - full) / 2, (boardCount - i) * 3 - 1.5, stackZ), raw)
      } else if (i >= boardCount && raw) {
        // The jig closes under the top after the grouped action.
        obj.visible = raw < 0.52
        obj.scale.setScalar(Math.max(0.01, 1 - raw * 1.92))
        obj.position.y *= obj.scale.y
      } else if (i >= boardCount) obj.scale.setScalar(1)
    }
    for (const top of tops) if (top.userData.bend) top.userData.bend.value = sag
    const strike = (pegs[target] ?? pegs.at(-1)!).position
    pegs.forEach((peg) => {
      peg.visible = test && m.ok
      peg.position.y = H - 0.8 + (stage === 'test' ? 1.2 : tap ? 1.2 * (1 - ease((t - 0.36) * 18)) : 0)
    })
    const separate = cutting ? ease((t - 0.48) * 6) : 0
    for (const [i, end] of off.entries()) {
      if (i === 0 && sign) {
        sign.visible = keepsake ? finished : !intact && !stove.visible
        if (!finished) {
          sign.getObjectByName('stamp')!.visible = false
          sign.rotation.set(0, 0.18 * (1 - raw), 0)
          sign.position.set(
            T.MathUtils.lerp(L / 2 + 9, slideLength / 2 + kerf / 2 + separate * 4, raw),
            T.MathUtils.lerp(1.5, stack - 1.5, raw),
            T.MathUtils.lerp(39, stackZ - separate * 1.5, raw),
          )
        } else {
          sign.getObjectByName('stamp')!.visible = true
          sign.position.copy(sign.userData.pose)
          sign.rotation.set(1.25, 0, 0)
        }
        end.visible = !keepsake
        continue
      }
      end.visible = !intact && raw > 0.49
      end.position.set(
        slideLength / 2 + kerf / 2 + separate * (4 + i),
        stack - i * 3 - 1.5,
        stackZ - separate * (i + 1) * 1.5,
      )
    }
    saw.visible = square.visible = !porch.visible
    mallet.visible = !finished && (!stove.visible || m.ok)
    saw.rotation.set(0, 0, 0)
    if (raw > 0.5) {
      const depth = cutting ? ease((t - 0.04) / 0.42) : 0
      saw.rotation.x = cutting ? -0.07 : 0.08
      saw.position.set(
        cutX + kerf / 2,
        stack + (holding ? 1 : 2) - depth * 5.1 + (cutting ? ease((t - 0.47) * 7) * 13 : 0),
        stackZ + (cutting ? Math.sin(t * 32) * 4 : pull * 5),
      )
    } else {
      saw.rotation.set(0, -0.7, Math.PI / 2, 'YXZ')
      saw.position.set(-L / 2 - 14, 1.18, -4)
    }
    square.position.set(-L / 2 - 15, 0.07, 28)
    square.rotation.y = -1.23
    if (raw > 0.5) {
      square.rotation.y = 0
      square.position.set(-full / 2 - 5, 0.06, -23)
    } else if (stage === 'height') {
      square.rotation.y = 0
      square.position.set(-L / 2, H + 0.06, -7)
    }
    mallet.rotation.set(0, -0.44, 0)
    mallet.position.set(L / 2 + 12, 3.2, 1)
    if (raw > 0.5) {
      mallet.position.set(-full / 2 + 27, 3.2, 34)
      mallet.rotation.y = 1.39
    }
    if (tap) {
      const a =
        t <= 0.38
          ? ease(t / 0.38)
          : t < 0.68
            ? 1 - ease((t - 0.38) / 0.3) * 0.38
            : 0.62 + ease((t - 0.68) / 0.23) * 0.38
      mallet.rotation.set(-0.44 * (1 - a), 0, Math.PI / 2)
      mallet.position.set(strike.x, strike.y + 0.86 + 13 * (1 - a), strike.z)
    }
    if (stage === 'test' && m.ok) {
      mallet.visible = motion !== 'test' || t >= 0.9
      mallet.position.set(strike.x, H + (holding ? 15 : 9), strike.z)
      mallet.rotation.set(0, 0, Math.PI / 2)
      mallet.rotation.x = holding ? -0.28 + 0.32 * pull : 0
      mallet.position.y -= pull * 11
    }
    m.objects.forEach(({ kind, x, fits }, i) => {
      const obj = loads[kind === 'boots' && i ? 'other' : kind]
      obj.visible = true
      obj.visible = stage !== 'length' && !cutting && stage !== 'height' && stage !== 'shelf'
      obj.scale.set(1, 1, 1)
      if (kind === 'boots') obj.scale.set((m.order.boots - 2) / 52, i ? 0.92 : 1, 1)
      else if (kind === 'basket') obj.scale.set((m.order.basket - 2) / 46, (m.order.clearance - 2) / 36, 1)
      else obj.scale.x = (m.order.pot - 2) / 38
      // Clear the front legs during layout, then slide to the first obstruction.
      const depth = fits ? 0 : rack ? 33 : 29.7
      const parked = rack ? x : (i ? 1 : -1) * 14 + 4
      obj.position.set(
        test ? T.MathUtils.lerp(parked, x, slide) : parked,
        rack && test ? state.plan.shelf * (motion === 'test' ? ease(t * 6) : 1) : 0,
        test ? T.MathUtils.lerp(46, depth, slide) : 42,
      )
      if (test && !fits && rack) {
        const back = motion === 'test' ? ease((t - 0.72) * 4) : 1
        obj.position.z += back * 5
        obj.position.y *= 1 - back
      }
      if (test && !fits && !rack) obj.position.z -= Math.sin(slide * Math.PI) * 1.2
      obj.rotation.y = rack ? 0 : (i ? -0.13 : 0.1) * (test ? 1 - slide : 1)
    })
    loads.sack.visible = stage === 'test' && (!m.ok || (motion === 'test' && t < 0.96))
    loads.sack.position.set(0, H - sag + (1 - drop) * 12 + (m.ok ? ease((t - 0.76) * 5) * 70 : 0), 0)
    labels(cutting || tap)
    renderer.render(scene, camera)
    canvas.dataset.draws = String(++draws)
    canvas.dataset.calls = String(renderer.info.render.calls)
    canvas.dataset.triangles = String(renderer.info.render.triangles)
    canvas.dataset.motion = t < 1 ? motion : 'idle'
    if (t < 1 || draws === 1) invalidate()
    if (t === 1 && sag && tops[0].userData.bend?.value !== sag) invalidate()
  }
  const resize = new ResizeObserver(() => {
    w = canvas.clientWidth
    h = canvas.clientHeight
    if (w && h) {
      bg.repeat.set(Math.min(0.88, w / (h * 1.68)), Math.min(0.94, (h * 1.48) / w))

      renderer.setSize(w, h, false)
      invalidate()
    }
  })
  resize.observe(canvas)
  return {
    set,
    pickup,
    aim,
    hold(value: boolean) {
      holding = value
      pull = 0
      invalidate()
    },
    stroke(amount: number) {
      pull = clamp(amount)
      invalidate()
    },
    turn(a: number, b: number) {
      angle = T.MathUtils.clamp(angle + a, -0.93, 0.88)
      high = T.MathUtils.clamp(high + b, 0.22, 1.15)
      invalidate()
    },
    reset() {
      angle = 0.18
      high = 0.42
      zoom = 1
      invalidate()
    },
    zoom(x: number) {
      zoom = T.MathUtils.clamp(zoom * x, 0.8, 1.85)
      invalidate()
    },
    pause(value: boolean) {
      paused = value
      if (!paused) invalidate()
    },
    dispose() {
      dead = true
      cancelAnimationFrame(frame)
      resize.disconnect()
      light.dispose()
      cleanup.dispose()
      tools.dispose()
      free(root)
      bg.dispose()
      renderer.dispose()
    },
  }
}
