import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import tableColor from '../assets/table-color.jpg'
import tableNormal from '../assets/table-normal.jpg'
import type { Member } from './fit-plan.ts'

export function free(group: T.Object3D) {
  const materials = new Set<T.Material>(),
    geometries = new Set<T.BufferGeometry>()
  group.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Points) {
      geometries.add(o.geometry)
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m)
    }
  })
  geometries.forEach((g) => g.dispose())
  materials.forEach((m) => {
    for (const v of Object.values(m)) if (v instanceof T.Texture) v.dispose()
    m.dispose()
  })
  group.clear()
}
function seeded(n: number) {
  return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296
}
// Soft-focus forest seen through the workshop opening. Kept outside the live shadow field.
export function backdrop() {
  const c = document.createElement('canvas')
  c.width = 1536
  c.height = 1024
  const g = c.getContext('2d')!,
    r = seeded(921)
  const sky = g.createLinearGradient(0, 0, 0, 920)
  sky.addColorStop(0, '#e7d99b')
  sky.addColorStop(0.4, '#a1b998')
  sky.addColorStop(1, '#394b38')
  g.fillStyle = sky
  g.fillRect(0, 0, c.width, c.height)
  for (let j = 0; j < 5; j++) {
    g.fillStyle = ['#8da58d', '#75927b', '#536f60', '#385a4b', '#243e39'][j]
    for (let x = -40; x < 1600; x += 18 + r() * 60) {
      const h = 80 + r() * 100 + 70 * j,
        y = 185 + j * 90 + 110 * Math.sin(x * 0.005 + j) + r() * 90
      g.fillRect(x - h * 0.018, y - h, h * 0.036, h + 100)
      for (let k = 0; k < 6; k++) {
        const w = (0.05 + 0.017 * k) * h,
          top = y - h + k * h * 0.12
        g.beginPath()
        g.moveTo(x, top)
        g.lineTo(x - w, top + h * 0.27)
        g.lineTo(x + w, top + h * 0.28)
        g.closePath()
        g.fill()
      }
    }
  }
  for (const x of [-5, 165, 1235, 1400, 1500]) {
    g.fillStyle = '#273a32'
    g.fillRect(x, 0, 16 + r() * 24, 750)
  }
  for (let i = 0; i < 4100; i++) {
    const x = r() * 1700 - 100,
      y = r() * 700
    if (y < 600 - 500 * Math.pow(Math.abs(x - 770) / 770, 1.35) && r() > 0.02) continue
    g.fillStyle = ['#486940', '#687b43', '#456345', '#354f35', '#bbb857', '#a4ad59'][i % 6]
    g.beginPath()
    g.arc(x, y, 3 + r() * 18, 0, Math.PI * 2)
    g.fill()
  }
  const glow = g.createRadialGradient(450, 100, 10, 450, 100, 690)
  glow.addColorStop(0, '#fff2beaa')
  glow.addColorStop(1, '#fff2be00')
  g.fillStyle = glow
  g.fillRect(0, 0, 1500, 800)
  const out = document.createElement('canvas')
  out.width = 1536
  out.height = 1024
  const ctx = out.getContext('2d')!
  // Sunlit banks, tree shadows and the canvas of the camp tent.
  const turf = g.createLinearGradient(0, 180, 0, 760)
  turf.addColorStop(0, '#879457')
  turf.addColorStop(0.38, '#9fae56')
  turf.addColorStop(1, '#475d38')
  g.fillStyle = turf
  g.beginPath()
  g.moveTo(0, 216)
  g.quadraticCurveTo(780, 334, 1536, 182)
  g.lineTo(1536, 1024)
  g.lineTo(0, 1024)
  g.fill()
  for (let i = 0; i < 2400; i++) {
    const y = 300 + r() * 615
    g.fillStyle = ['#485f3944', '#d6d57341', '#3d623a4b', '#72883c88'][i % 4]
    g.beginPath()
    g.ellipse(r() * 1550, y, 3 + r() * 40, 3 + r() * 9, 0, 0, Math.PI * 2)
    g.fill()
  }
  for (const x of [710, 804, 1010, 1304, 1380, 1500]) {
    const y = 254 + r() * 110,
      w = 7 + r() * 26
    g.fillStyle = '#25352b66'
    g.beginPath()
    g.ellipse(x - 100, y + 12, 158, 22, -0.12, 0, 7)
    g.fill()
    g.fillStyle = '#494530'
    g.fillRect(x - w / 2, -12, w, y + 24)
    g.fillStyle = '#6f6043'
    g.fillRect(x + w / 4, 0, w / 4, y)
    for (let j = 0; j < 3; j++) {
      g.fillStyle = ['#224332', '#354d30', '#456031'][j]
      g.beginPath()
      g.moveTo(x, -130)
      g.lineTo(x - 175 + j * 27, y - 85 - j * 66)
      g.lineTo(x - 22, y - 120 - j * 66)
      g.lineTo(x + 130, y - 96 - j * 66)
      g.fill()
    }
  }
  g.save()
  g.transform(1, 0.12, -0.36, 1, 0, -30)
  g.fillStyle = '#dbcfa6'
  g.fillRect(-300, -100, 1030, 540)
  g.fillStyle = '#aaa17b'
  g.fillRect(690, -100, 40, 540)
  g.fillStyle = '#2a4142'
  g.fillRect(-260, 130, 980, 172)
  g.fillStyle = '#993e2b'
  g.fillRect(-260, 148, 980, 136)
  g.fillStyle = '#ebd6a4'
  for (let i = -1; i <= 4; i++)
    for (let n = -4; n <= 4; n++) {
      const span = 4 - Math.abs(n)
      g.fillRect(i * 168 - 14 * span, 210 + n * 14, 28 * span + 14, 14.5)
      if (span >= 3) {
        g.fillStyle = '#27373a'
        g.fillRect(i * 168 - 14 * (span - 3), 210 + n * 14, (span - 3) * 28 + 14, 14.5)
        g.fillStyle = '#ebd6a4'
      }
      g.fillRect(i * 168 + 77, 210 + n * 6, 14, 9)
    }
  g.fillStyle = '#533823'
  g.fillRect(719, -100, 20, 560)
  g.fillRect(730, 421, 26, 45)
  g.restore()
  ctx.filter = 'blur(5px)'
  ctx.drawImage(c, -20, -20, 1576, 1064)
  const texture = new T.CanvasTexture(out)
  texture.colorSpace = T.SRGBColorSpace
  return texture
}

export function timber(color: string, seed: number) {
  const mat = new T.MeshStandardMaterial({ color, roughness: 0.72 })
  mat.customProgramCacheKey = () => 'fit-fibre-v1'
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWoodPhase = { value: seed * 16.617 }
    shader.vertexShader =
      'varying vec3 vStock; varying vec3 vEnd;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvStock=position; vEnd=normal;',
      )
    shader.fragmentShader =
      'varying vec3 vStock; varying vec3 vEnd;uniform float uWoodPhase;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        float a=vStock.x+uWoodPhase;
        vec2 p=vStock.yz-vec2(-6.3,3.4+1.8*sin(uWoodPhase));
        vec2 k=vec2((mod(a+18.,37.)-18.)*.32,p.y-2.3);
        float knot=exp(-dot(k,k)*.7);
        float ring=length(p*vec2(1.,.84))+.14*sin(a*.16+p.x*.34)+.04*sin(a*.42+p.y)+.7*knot;
        float freq=ring*2.45;
        float v=1.-smoothstep(.12,.72,fwidth(freq));
        float line=smoothstep(.52,.99,sin(freq*6.28318))*v;
        float pores=sin(ring*75.+sin(a*.83))*v;
        float late=.5+.5*sin(6.8*ring);
        diffuseColor.rgb*=vec3(1.09,.99,.95)*(1.02-.12*late-.15*line+.03*pores-.42*knot);
        diffuseColor.rgb*=1.-abs(vEnd.x)*.22;
      `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\nroughnessFactor+=.08*line-.08*late;',
        )
  }
  return mat
}
export function plank(m: Member, i: number) {
  const color =
    m.role === 'top'
      ? ['#dcb780', '#e3c698', '#d6b482', '#e0c392'][i % 4]
      : m.role === 'lower'
        ? '#c69861'
        : m.role === 'cap' || m.role === 'tie'
          ? '#795437'
          : ['#865f3e', '#956c41'][i % 2]
  const geo = new RoundedBoxGeometry(m.L, m.T, m.W, 3, m.role === 'top' ? 0.51 : 0.32)
  const obj = new T.Mesh(geo, timber(color, i + 1))
  if (m.role === 'leg') obj.rotation.z = Math.PI / 2
  if (m.role === 'tie' || m.role === 'cap') obj.rotation.y = Math.PI / 2
  obj.position.set(m.x, m.y, m.z)
  obj.castShadow = obj.receiveShadow = true
  return obj
}
export function createRoom(root: T.Group, draw: () => void) {
  const room = new T.Group()
  root.add(room)
  let clean = false
  const surface = new T.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88 })
  const loader = new T.TextureLoader()
  for (const [url, key] of [
    [tableColor, 'map'],
    [tableNormal, 'normalMap'],
  ] as const)
    loader.load(url, (t) => {
      if (clean) {
        t.dispose()
        return
      }
      if (key === 'map') t.colorSpace = T.SRGBColorSpace
      t.wrapS = t.wrapT = T.RepeatWrapping
      t.anisotropy = 4
      surface[key] = t
      surface.normalScale.set(0.18, 0.18)
      surface.needsUpdate = true
      draw()
    })
  function wood(w: number, h: number, d: number, x: number, y: number, z: number, mat: T.Material) {
    const o = new T.Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.55), mat)
    o.position.set(x, y, z)
    room.add(o)
    o.receiveShadow = true
    return o
  }
  const top = wood(295, 8, 142, 0, -4, -5, surface)
  // Three planks like the camp bench. Keep the working lane light and worn.
  wood(295, 8.16, 27, 0, -4.07, 8, timber('#c59968', 12))
  for (const z of [-6, 22]) wood(295, 8.25, 1.6, 0, -4.08, z, timber('#874729', 6))
  const uv = top.geometry.attributes.uv,
    pos = top.geometry.attributes.position
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + 22) / 117, (pos.getZ(i) + 44) / 117)
  const oak = timber('#67432e', 3)
  wood(300, 6, 7, 0, 2.8, -74, oak)
  wood(300, 8, 4, 0, -8, 65, oak)

  // Apron, feet, bench dogs and a low stretcher keep the work surface grounded on tall screens.
  for (const x of [-103, 103]) for (const z of [-53, 53]) wood(12, 92, 12, x, -50, z, oak)
  wood(224, 21, 6, 0, -17, 57, oak)
  wood(214, 10, 7, 0, -65, 50, oak)
  wood(200, 71, 4, 0, -58, 38, oak)
  const trim = timber('#99613d', 11)
  for (const x of [-78, -26, 26, 78]) {
    wood(51, 15, 3, x, -18, 61, trim)
    const grip = wood(14, 2.8, 3, x, -17, 64, oak)
    grip.castShadow = true
  }
  wood(920, 3, 420, 0, -98, 209, timber('#443723', 14))
  const dog = new T.MeshStandardMaterial({ color: '#25180f', roughness: 1 })
  for (let i = -6; i <= 6; i++) {
    const hole = new T.Mesh(new T.CylinderGeometry(1.1, 1.1, 0.05, 14), dog)
    hole.position.set(i * 17, 0.01, 57)
    room.add(hole)
  }
  const marks: T.BufferGeometry[] = [],
    r = seeded(61)
  for (let i = 0; i < 26; i++) {
    const x = (r() > 0.5 ? 1 : -1) * (43 + r() * 43),
      z = r() * 80 - 35
    const curve = new T.CatmullRomCurve3(
      Array.from({ length: 22 }, (_, n) => {
        const a = n * 0.4
        return new T.Vector3(0.5 * Math.sin(a), 0.66 + 0.54 * Math.cos(a), n * 0.074)
      }),
    )
    marks.push(
      new T.TubeGeometry(curve, 24, 0.105, 4, false)
        .toNonIndexed()
        .rotateY(i * 4)
        .translate(x, 0, z),
    )
  }
  const chips = new T.Mesh(mergeGeometries(marks), new T.MeshStandardMaterial({ color: '#d9aa66' }))
  chips.castShadow = chips.receiveShadow = true
  room.add(chips)
  marks.forEach((g) => g.dispose())
  return {
    room,
    dispose: () => {
      clean = true
      free(room)
      room.removeFromParent()
    },
  }
}

// A small dry landing for the final try-out. This is a preview, never a world placement.
export function landing() {
  const porch = new T.Group(),
    firewood = new T.Group()
  for (let i = 0; i < 11; i++) {
    const tile = plank({ role: 'lower', L: 320, T: 5, W: 17.8, x: 0, y: -2.5, z: -70 + i * 18 }, i)
    tile.material.color.set(['#816247', '#795f45', '#896d50'][i % 3])
    porch.add(tile)
  }
  const post = timber('#64462d', 11)
  // Keep the near edge grounded even in a tall viewport at the lowest camera pitch.
  const skirt = new T.Mesh(new RoundedBoxGeometry(318, 26, 195, 1, 0.6), post)
  skirt.position.set(0, -17, 20)
  skirt.receiveShadow = skirt.castShadow = true
  const ground = new T.Mesh(
    new T.PlaneGeometry(1800, 1500),
    new T.MeshStandardMaterial({ color: '#73863d', roughness: 1 }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.set(0, -28, 605)
  ground.receiveShadow = true
  porch.add(skirt, ground)
  for (const x of [-84, 84]) {
    const upright = new T.Mesh(new RoundedBoxGeometry(150, 10, 10, 2, 0.5), post)
    upright.rotation.z = Math.PI / 2
    upright.position.set(x, 75, -55)
    upright.receiveShadow = upright.castShadow = true
    porch.add(upright)
  }
  // A twenty-centimetre stack with room for a hand beneath the lower shelf.
  const bark = new T.MeshStandardMaterial({ color: '#643d20', roughness: 0.96 })
  const end = timber('#d1a16a', 5)
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 4 - row; i++) {
      const stick = new T.Mesh(new T.CylinderGeometry(3.4, 3.45, 26, 9), [bark, end, end])
      stick.rotation.set(Math.PI / 2, i * 2, 0)
      stick.position.set((i - (3 - row) / 2) * 7, 3.5 + row * 6.15, Math.sin(i * 5) * 0.65)
      stick.castShadow = stick.receiveShadow = true
      firewood.add(stick)
    }
  return { porch, firewood }
}

// On-site reference for the second rack: a cast iron cookstove and a pantry post.
export function stoveCorner() {
  const group = new T.Group()
  const iron = new T.MeshStandardMaterial({ color: '#304044', roughness: 0.55, metalness: 0.22 })
  const black = new T.MeshStandardMaterial({ color: '#171b1b', roughness: 0.8 })
  const trim = new T.MeshStandardMaterial({ color: '#ad8849', metalness: 0.4, roughness: 0.58 })
  const timberPost = timber('#765339', 3)
  function add(g: T.BufferGeometry, mat: T.Material, x: number, y: number, z: number) {
    const part = new T.Mesh(g, mat)
    part.castShadow = part.receiveShadow = true
    part.position.set(x, y, z)
    group.add(part)
    return part
  }
  const box = (w: number, h: number, d: number) => new RoundedBoxGeometry(w, h, d, 2, 0.75)
  for (const x of [-89, -65]) for (const z of [-26, 3]) add(box(4, 12, 5), iron, x, 6, z)
  add(box(36, 51, 40), iron, -77, 37, -12)
  add(box(40, 4, 43), black, -77, 64.5, -12)
  add(box(39, 0.85, 42), trim, -77, 62, -12)
  add(box(25, 18, 1.5), black, -77, 41, 8)
  add(box(15, 1.4, 2.5), trim, -77, 47, 10)
  for (let i = 0; i < 5; i++) add(box(2, 6, 1), black, -85 + i * 4, 22, 8)
  add(new T.CylinderGeometry(3.4, 3.4, 61, 14), black, -89, 97, -28)
  add(new T.CylinderGeometry(4, 4, 2, 14), iron, -89, 85, -28)
  for (const radius of [8, 12])
    add(new T.TorusGeometry(radius, 0.84, 6, 32), iron, -75, 67, -9).rotation.x = Math.PI / 2
  add(box(94, 7, 8), timberPost, 60.5, 47, -21).rotation.z = Math.PI / 2
  for (const y of [8, 80]) add(box(8, 4, 9), iron, 61, y, -21)
  return group
}
