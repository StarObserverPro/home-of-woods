import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

type Point = [x: number, y: number, z: number]
type Section = [height: number, radiusX: number, radiusZ: number, centerZ?: number, centerX?: number]
type Load = 'boots' | 'pot' | 'basket' | 'sack'
const bounds: Record<Load, Point> = {
  boots: [26, 30, 29],
  pot: [38, 27, 30],
  basket: [46, 36, 30],
  sack: [28, 32, 26],
}
const tau = Math.PI * 2
const pow = (v: number, exponent: number) => Math.sign(v) * Math.abs(v) ** exponent
const brass = '#e0a548'

// Combine the decorative details into one indexed mesh per finish. A pot ear,
// lace or stalk is never a separate hit target. Each piece owns its buffers.
class Batch {
  private position: number[] = []
  private normal: number[] = []
  private color: number[] = []
  private index: number[] = []
  private add(g: THREE.BufferGeometry, color: string) {
    const p = g.getAttribute('position'),
      n = g.getAttribute('normal')
    const c = new THREE.Color(color),
      start = this.position.length / 3
    for (let i = 0; i < p.count; i++) {
      this.position.push(p.getX(i), p.getY(i), p.getZ(i))
      this.normal.push(n.getX(i), n.getY(i), n.getZ(i))
      this.color.push(c.r, c.g, c.b)
    }
    const index = g.index
    for (let i = 0; i < (index?.count ?? p.count); i++) this.index.push(start + (index ? index.getX(i) : i))
    g.dispose()
  }
  box(color: string, at: Point, size: Point, radius = 0.2, turn = 0) {
    this.add(new RoundedBoxGeometry(...size, 1, radius).rotateZ(turn).translate(...at), color)
  }
  oval(color: string, at: Point, radius: Point, turn = 0, pitch = 0) {
    this.add(
      new THREE.SphereGeometry(1, 10, 6)
        .scale(...radius)
        .rotateX(pitch)
        .rotateZ(turn)
        .translate(...at),
      color,
    )
  }
  cord(color: string, radius: number, points: Point[], closed = false, steps = points.length * 2) {
    const path = new THREE.CatmullRomCurve3(
      points.map((p) => new THREE.Vector3(...p)),
      closed,
    )
    this.add(new THREE.TubeGeometry(path, steps, radius, 6, closed), color)
  }
  // Stack ellipses or rounded rectangles. Passing a descending inner profile
  // forms an open cuff, rim or lip; use a zero-radius ring for a closed end.
  shell(color: string, sections: Section[], shape = 1, sides = 24, folds = 0) {
    const g = new THREE.BufferGeometry(),
      coords: number[] = [],
      faces: number[] = []
    sections.forEach(([y, rx, rz, z = 0, x = 0], k) => {
      for (let j = 0; j < sides; j++) {
        const a = (j * tau) / sides
        const f = 1 + folds * (0.7 * Math.sin(7 * a + 0.05 * y) + 0.4 * Math.cos(11 * a - 0.08 * y))
        coords.push(x + rx * pow(Math.cos(a), shape) * f, y, z + rz * pow(Math.sin(a), shape) * f)
        if (k === 0) continue
        const i = k * sides + j,
          next = k * sides + ((j + 1) % sides)
        faces.push(i - sides, i, next, i - sides, next, next - sides)
      }
    })
    g.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3))
    g.setIndex(faces)
    g.computeVertexNormals()
    this.add(g, color)
  }
  attach(group: THREE.Group, roughness = 0.82, metalness = 0) {
    if (!this.index.length) return
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3))
    g.setIndex(this.index)
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness }))
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
}

function boots(b: Batch, metal: Batch, worn = false) {
  const leather = worn ? '#455d56' : '#964b2c',
    edge = worn ? '#303f38' : '#653329',
    sole = '#392d27',
    lace = worn ? '#c3ac7c' : '#efc787'
  for (const x of [-6.7, 6.7]) {
    const part = (tint: string, profile: Section[]) =>
      b.shell(
        tint,
        profile.map(([y, w, d, z]) => [y, w, d, z, x]),
        0.79,
        20,
      )
    for (const z of [-10, -6.6, 1, 4.5, 8, 11]) b.box(sole, [x, 0.62, z], [z === 11 ? 8 : 9.8, 1.24, 2.5])
    part(sole, [
      [0.8, 0, 0],
      [0.8, 5.85, 14],
      [1.6, 6.2, 14.5],
      [2.4, 6.2, 14.5],
      [2.6, 5.95, 14.4],
      [2.6, 0, 0],
    ])
    part('#c98149', [
      [2.45, 6.1, 14.44],
      [3.15, 6.1, 14.46],
      [3.3, 5.55, 13.9],
    ])
    part(leather, [
      [3, 5.8, 14],
      [5.8, 5.75, 13.9],
      [7.4, 5.35, 13.1, -0.45],
      [8.8, 5.2, 10.65, -2.6],
      [11.4, 5.22, 8.1, -5],
      [15, 5, 6.7, -6.55],
      [18, 5.05, 6.55, -6.75],
      [25.8, 5.6, 7.1, -6.45],
    ])
    // Toe cap, pull tab, padded collar and dark opening.
    part(worn ? '#544534' : '#773b2a', [
      [3.18, 5.23, 5.73, 8.55],
      [5.45, 5.18, 5.67, 8.55],
      [7.3, 4.6, 4.98, 8.38],
      [8.02, 2.9, 3.7, 7.6],
      [8.05, 0, 0, 7.6],
    ])
    part(edge, [
      [23.5, 5.57, 7.1, -6.46],
      [24.1, 5.85, 7.4, -6.5],
      [27.6, 5.96, 7.45, -6.5],
      [28.6, 5.45, 7.1, -6.5],
      [28.6, 4.36, 5.9, -6.5],
      [27.5, 3.95, 5.6, -6.5],
      [25, 3.95, 5.5, -6.5],
    ])
    part('#291f1a', [
      [25.1, 4.3, 5.85, -6.5],
      [25.1, 0, 0, -6.5],
    ])
    b.cord('#c58251', 0.69, [
      [x - 1.4, 26, -13.4],
      [x - 1.4, 29, -13.4],
      [x + 1.4, 29, -13.4],
      [x + 1.4, 26, -13.4],
    ])
    const eyelets: [number, number][] = [
      [9.3, 7.1],
      [12.4, 2.9],
      [15.9, 1.05],
      [19.9, 0.86],
      [23.75, 1.1],
    ]
    for (const side of [-1, 1]) {
      const xx = x + side * 2.62
      const seam = eyelets.map(([y, z]): Point => [xx, y, z - 0.85])
      b.cord(edge, 0.97, seam)
      for (const [i, [y, z]] of eyelets.entries()) {
        metal.oval(brass, [xx, y, z], [0.72, 0.7, 0.42])
        if (i > 0) {
          const [yy, zz] = eyelets[i - 1]
          b.cord(lace, 0.32, [
            [xx, y, z + 0.2],
            [x, (y + yy) / 2, (z + zz) / 2 + 0.62 + side * 0.21],
            [x - side * 2.62, yy, zz + 0.23],
          ])
        }
      }
      b.cord('#cf8051', 0.15, [
        [x + side * 5.4, 23.6, -7],
        [x + side * 5.15, 17, -6],
        [x + side * 5.34, 12.4, -2.9],
        [x + side * 5.68, 7, 1],
      ])
    }
    b.cord(lace, 0.3, [
      [x - 2.6, 9.35, 7.2],
      [x, 9.1, 7.8],
      [x + 2.6, 9.35, 7.2],
    ])
  }
}

function pot(b: Batch, metal: Batch) {
  const enamel = '#206166',
    rim = '#12383d',
    lid = '#f6e5bc'
  b.shell(
    enamel,
    [
      [0, 0, 0],
      [0, 11.9, 11.9],
      [0.7, 13, 13],
      [2.25, 14, 14],
      [4, 14.45, 14.45],
      [17.35, 14.52, 14.52],
      [18.7, 14.8, 14.8],
      [19, 0, 0],
    ],
    1,
    40,
  )
  b.shell(
    rim,
    [
      [17.75, 14.58, 14.58],
      [18, 15, 15],
      [19.1, 15, 15],
      [19.25, 14.55, 14.55],
    ],
    1,
    40,
  )
  b.shell(
    lid,
    [
      [19, 14.65, 14.65],
      [19.85, 14.6, 14.6],
      [20.4, 13.1, 13.1],
      [21.7, 11.6, 11.6],
      [22.65, 8, 8],
      [23.1, 4.6, 4.6],
      [23.13, 0, 0],
    ],
    1,
    40,
  )
  const ring = (r: number, y: number) =>
    Array.from({ length: 24 }, (_, i): Point => [r * Math.cos((i * tau) / 24), y, r * Math.sin((i * tau) / 24)])
  metal.cord(brass, 0.2, ring(14.62, 19.68), true)
  b.cord('#ddd197', 0.19, ring(14.52, 16.5), true)
  metal.shell(brass, [
    [23, 2.8, 2.8],
    [23.6, 2.6, 2.6],
    [24, 1.65, 1.65],
    [25.2, 1.65, 1.65],
  ])
  b.shell('#583424', [
    [24.95, 0, 0],
    [24.95, 2.8, 2.8],
    [25.55, 3.35, 3.35],
    [26.7, 3.05, 3.05],
    [27, 2.3, 2.3],
    [27, 0, 0],
  ])
  for (const sign of [-1, 1]) {
    b.cord(rim, 1, [
      [sign * 13, 14, -4.7],
      [sign * 17.4, 15.3, -4.55],
      [sign * 18, 15.45, 0],
      [sign * 17.4, 15.3, 4.55],
      [sign * 13, 14, 4.7],
    ])
    for (const z of [-4.7, 4.7]) metal.oval(brass, [sign * 13.63, 14, z], [1.25, 1.57, 1.6])
  }
}

function basket(b: Batch, metal: Batch) {
  // The staves taper toward the base. Alternating hoops pass in front
  // and behind each stave instead of painting a grid on a solid bucket.
  const cane = '#b86e34'
  const wall = (a: number, y: number, d = 0): Point => [
    (17 + y * 0.295 + d) * pow(Math.cos(a), 0.8),
    y,
    (10 + y * 0.216 + d) * pow(Math.sin(a), 0.8),
  ]
  b.shell(
    '#8a4c24',
    [
      [0, 0, 0],
      [0, 16.7, 9.75],
      [18.95, 21.95, 13.63],
      [18.95, 21.84, 13.5],
      [13.1, 20.1, 12.38],
      [13.1, 0, 0],
    ],
    0.8,
    32,
  )
  const count = 26
  for (let i = 0; i < count; i++)
    b.cord(
      cane,
      0.68,
      [wall((i * tau) / count, 0.65), wall((i * tau) / count, 9), wall((i * tau) / count, 18)],
      false,
      2,
    )
  for (let j = 0; j < 9; j++) {
    const y = 1.3 + j * 2.02
    const line = Array.from({ length: count }, (_, i) => wall((i * tau) / count, y, (i + j) % 2 ? 0.45 : -0.35))
    b.cord(['#d79045', '#e5a557', '#d79749'][j % 3], 1.06, line, true)
  }
  for (const y of [1.05, 17.85, 19.1])
    b.cord(
      y === 17.85 ? cane : '#ecb864',
      0.95,
      Array.from({ length: 32 }, (_, i) => wall((i * tau) / 32, y)),
      true,
    )
  for (const z of [-1, 1]) {
    const grip = Array.from(
      { length: 13 },
      (_, i): Point => [
        -10 * Math.cos((i * Math.PI) / 12),
        15.3 + 19.6 * Math.sin((i * Math.PI) / 12),
        z * (12.6 - 11.53 * Math.sin((i * Math.PI) / 12) ** 3),
      ],
    )
    b.cord('#794124', 1.15, grip, false, 18)
    b.cord(
      '#e59c49',
      0.4,
      grip.map(([x, y, zz]) => [x, y, zz + z * 0.88]),
      false,
      18,
    )
    for (const x of [-10, 10]) metal.oval(brass, [x, 16, z * 12.94], [1, 0.98, 0.56])
  }
  b.box('#764227', [0, 34.56, 0], [7.4, 2.9, 4.72], 1.4)
  // Leaves, roots and two red apples are part of the test load.
  for (let i = 0; i < 6; i++) {
    const x = -14 + i * 0.9,
      a = (i - 1) * 0.21
    b.oval(
      ['#468245', '#93b44b', '#728d38'][i % 3],
      [x, 20.9 + (i % 2) * 1.06, 4.3 - i * 1.54],
      [3.6, 9.9, 2.38],
      a,
      (i % 2) * 0.7 - 0.28,
    )
  }
  for (let i = 0; i < 3; i++) {
    const z = 3.6 - i * 4.35
    b.oval(i === 1 ? '#dd6127' : '#f88925', [7 + i * 1.2, 19.55, z], [2.8, 9.75, 2.45], -0.89)
    for (const a of [-0.98, -0.18]) b.oval('#71933d', [15 + i * 1.3, 26.65, z], [1.2, 3.8, 1.28], a, 0.1 * i)
  }
  for (const x of [-4.3, 3.1]) {
    b.oval('#e4b347', [x - 1, 17.8, -5.2], [5, 5.1, 5.3])
    b.oval(x < 0 ? '#bd3d2c' : '#e9b145', [x, 20.1, 6], [4.23, 3.9, 4.16])
    b.cord('#65371a', 0.27, [
      [x, 23.4, 6],
      [x + 0.5, 25.35, 6],
    ])
    b.oval('#72872e', [x + 1.25, 24.66, 6], [1.3, 0.48, 0.84], 0.38)
  }
}

function sack(b: Batch) {
  const fabric = '#e4c896',
    band = '#ae4930',
    cord = '#926136'
  const body: Section[] = [
    [0, 0, 0],
    [0, 10.75, 9.88],
    [1.7, 12.85, 11.78],
    [5, 13.6, 12.35],
    [12, 13.9, 12.6],
    [18, 13.6, 12.32],
    [21.2, 12.7, 11.46],
    [23.7, 10, 8.8],
    [26.3, 4.1, 3.87],
  ]
  b.shell(fabric, body, 0.86, 36, 0.024)
  for (const [i, t] of [
    [3, 1.25],
    [4.86, 0.46],
    [18.9, 0.49],
    [20.02, 1],
  ]) {
    const bandEdge = (y: number): Section => {
      const n = body.findIndex((p) => p[0] >= y)
      const [ya, wa, da] = body[n - 1],
        [yb, wb, db] = body[n]
      const q = (y - ya) / (yb - ya)
      return [y, wa + (wb - wa) * q + 0.07, da + (db - da) * q + 0.07]
    }
    b.shell(band, [bandEdge(i), bandEdge(i + t)], 0.86, 36, 0.024)
  }
  b.shell(
    fabric,
    [
      [25.8, 3.8, 3.55],
      [28.1, 3.9, 3.55],
      [31.4, 7.7, 5.6],
      [32, 6.5, 4.8],
      [31.3, 0, 0],
    ],
    1,
    36,
    0.16,
  )
  for (const y of [26.3, 27.36])
    b.cord(
      cord,
      0.61,
      Array.from(
        { length: 18 },
        (_, i): Point => [4.32 * Math.cos((i * tau) / 18), y, 3.94 * Math.sin((i * tau) / 18)],
      ),
      true,
    )
  b.oval(cord, [0.5, 26.74, 4.05], [1.48, 1.17, 1.4])
  for (const side of [-1, 1]) {
    b.cord(cord, 0.43, [
      [0, 26.7, 4.2],
      [side * 4.15, 28.2, 4.95],
      [side * 4.91, 26.5, 4.96],
      [0, 26.4, 4.2],
    ])
    b.cord(cord, 0.41, [
      [0, 26.5, 4.3],
      [side, 25.4, 7.1],
      [side * 1.6, 23.1, 10.4],
    ])
  }
  const ink = '#9f5628'
  b.cord(ink, 0.26, [
    [0, 6.21, 12.5],
    [0, 11.3, 12.75],
    [0, 15.62, 12.46],
  ])
  for (let i = 0; i < 3; i++)
    for (const s of [-1, 1]) b.oval(ink, [s * 1.53, 9.35 + i * 2.59, 12.55], [0.81, 2.22, 0.43], -s * 0.89)
  b.oval(ink, [0, 16.2, 12.61], [0.95, 1.95, 0.4])
}

/** A complete, reusable prop. Model scale is centimetres with +Z facing the
 * player. The physical envelope includes handles and vegetable tops. */
export function makeLoad(kind: Load, worn = false): THREE.Group {
  const group = new THREE.Group(),
    main = new Batch(),
    trim = new Batch()
  group.name = 'woodworking-' + kind
  const build = { boots, pot, basket, sack }[kind]
  build(main, trim, worn)
  main.attach(group, kind === 'pot' ? 0.32 : 0.82)
  trim.attach(group, 0.36, 0.43)
  const box = new THREE.Box3().setFromObject(group, true)
  const center = box.getCenter(new THREE.Vector3()),
    size = box.getSize(new THREE.Vector3())
  const scale = new THREE.Vector3(...bounds[kind]).divide(size)
  for (const child of group.children) {
    const geo = (child as THREE.Mesh).geometry
    geo.translate(-center.x, -box.min.y, -center.z)
    geo.scale(scale.x, scale.y, scale.z)
  }
  return group
}
