import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import sawBytes from '../assets/hand-saw.glb'

// All dimensions in centimetres. Grain follows the part in its own coordinates.
function hardwood(color: string, axis: 'x' | 'z') {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.63 })
  m.customProgramCacheKey = () => 'fit-hardwood-' + axis
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec3 vWood; varying float vEnd;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vWood = position.${axis === 'x' ? 'xyz' : 'zyx'};
      vEnd = abs(normal.${axis});`,
    )
    shader.fragmentShader = 'varying vec3 vWood; varying float vEnd;\n' + shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      vec2 yz = vWood.yz - vec2(.83, -1.25);
      float phase = length(yz * vec2(.9, 1.1)) * 3.9
        + .22 * sin(vWood.x * .59 + yz.x * 1.6) + .1 * sin(vWood.x * .27 + yz.y * 2.8);
      float band = .5 - .5 * cos(phase * 6.2831853);
      float pores = sin(phase * 22.1 + vWood.x * 1.02);
      float rings = mix(.28, band * band * band, 1. - smoothstep(.1, .75, fwidth(phase)));
      float fibre = pores * (1. - smoothstep(.02, .15, fwidth(phase)));
      diffuseColor.rgb *= (1.12 - rings * .31 + fibre * .042);
      diffuseColor.rgb *= mix(vec3(1.), vec3(.84, .75, .68), vEnd * vEnd);
    `,
    )
  }
  return m
}

// The blade starts at the inside face of the fence. One texture, no per-tick geometry.
function graduations() {
  const canvas = document.createElement('canvas')
  canvas.width = 1536
  canvas.height = 192
  const c = canvas.getContext('2d')!
  const wash = c.createLinearGradient(0, 0, 0, 192)
  for (const [t, color] of [
    [0, '#b2b7ae'],
    [0.12, '#ecf2ed'],
    [0.6, '#c0cacb'],
    [1, '#edf1e7'],
  ] as const)
    wash.addColorStop(t, color)
  c.fillStyle = wash
  c.fillRect(0, 0, 1536, 192)
  c.fillStyle = '#1e302f'
  c.textAlign = 'center'
  for (let n = 1; n <= 300; n++) {
    const x = n * 4.8,
      cm = n % 10 === 0,
      half = n % 5 === 0
    const h = cm ? 51 : half ? 32 : 18
    c.fillRect(x, 0, half ? 3 : 1.4, h)
    c.fillRect(x, 192 - h, half ? 3 : 1.4, h)
    if (!cm) continue
    if (n % 50 === 0) {
      c.font = 'bold 41px sans-serif'
      c.fillStyle = '#963f26'
    } else c.font = 'bold 25px sans-serif'
    c.fillText(String(n / 10), x, 106)
    c.fillStyle = '#1e302f'
  }
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

/** Oval handle loft. The parallel-sided part passes through the eye of the head. */
function grip() {
  const sections = [
    // height along the handle, X radius, Y radius
    [-3.38, 1.32, 1.02],
    [-3.28, 1.44, 1.13],
    [3.3, 1.44, 1.13],
    [3.8, 1.52, 1.22],
    [4.5, 1.47, 1.15],
    [8, 1.21, 0.96],
    [11, 1.18, 0.95],
    [14, 1.32, 1.02],
    [20, 1.64, 1.27],
    [23.5, 1.75, 1.39],
    [25, 1.87, 1.48],
    [26, 1.86, 1.47],
    [26.65, 1.65, 1.27],
    [27, 1.2, 0.91],
  ]
  const points: number[] = [],
    indices: number[] = [],
    count = 24
  const arc = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.64)
  for (const [i, [z, rx, ry]] of sections.entries()) {
    for (let j = 0; j < count; j++) {
      const a = (j * 2 * Math.PI) / count
      points.push(6 + rx * arc(Math.cos(a)), ry * arc(Math.sin(a)), z)
      if (!i) continue
      const l = (i - 1) * count + j,
        r = (i - 1) * count + ((j + 1) % count)
      indices.push(l, r, l + count, r, r + count, l + count)
    }
  }
  const last = (sections.length - 1) * count
  for (let i = 1; i < count - 1; i++) indices.push(0, i + 1, i, last, last + i, last + i + 1)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function malletHead() {
  // A crowned head, a broad flat landing on each end and slightly swept cheeks.
  const s = new THREE.Shape()
  s.moveTo(0.2, -2.24)
  s.lineTo(0.2, 2.24)
  s.lineTo(0.8, 2.8)
  s.quadraticCurveTo(6, 3.24, 11.2, 2.8)
  s.lineTo(11.8, 2.24)
  s.lineTo(11.8, -2.24)
  s.lineTo(11.2, -2.8)
  s.quadraticCurveTo(6, -3.24, 0.8, -2.8)
  s.closePath()
  // Match the handle through the mortise. Bevels on the inner wall open outwards.
  const eye = new THREE.Path()
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12
    const arc = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.64)
    const x = 6 + arc(Math.cos(a)) * 1.64,
      y = arc(Math.sin(a)) * 1.33
    if (i) eye.lineTo(x, y)
    else eye.moveTo(x, y)
  }
  eye.closePath()
  s.holes.push(eye)
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 5.8,
    bevelSize: 0.2,
    bevelThickness: 0.2,
    bevelSegments: 3,
    curveSegments: 6,
  }).translate(0, 0, -2.9)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i)
    // The faces narrow gently towards the handle, keeping a flat central contact pad.
    const taper = Math.max(0, Math.abs(x - 6) - 2) * 0.07 * Math.max(0, z - 0.4)
    p.setX(i, x - Math.sign(x - 6) * taper)
  }
  g.computeVertexNormals()
  return g
}

/** Bring the weathered scan into the same oiled walnut / brass / satin steel palette.
 * The prepared mesh retains three separate vertex runs. Keep its UVs, wear and normals. */
function finishSaw(mesh: THREE.Mesh) {
  const m = mesh.material
  const count = mesh.geometry.getAttribute('position').count
  if (!(m instanceof THREE.MeshStandardMaterial) || count !== 2323) return
  const parts = new Uint8Array(count)
  parts.fill(1, 1150, 1460) // rivets
  parts.fill(2, 1460) // grip
  mesh.geometry.setAttribute('toolPart', new THREE.BufferAttribute(parts, 1))
  m.customProgramCacheKey = () => 'fit-saw-v1'
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float toolPart; varying float vTool;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n vTool = toolPart;',
    )
    shader.fragmentShader = 'varying float vTool;\n' + shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
      vec3 finish = vTool < .5 ? vec3(.54,.61,.64) :
        vTool < 1.5 ? vec3(.93,.52,.14) : vec3(.32,.097,.035);
      diffuseColor.rgb = finish * (.72 + min(.65, dot(diffuseColor.rgb,vec3(.48,.91,.26))));
    `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, vTool > 1.5 ? .68 : .4, .72);
    `,
      )
  }
}

export function makeTools(invalidate: () => void) {
  const saw = new THREE.Group(),
    mallet = new THREE.Group(),
    square = new THREE.Group()
  saw.name = '横截手锯'
  mallet.name = '榉木槌'
  square.name = '木柄角尺'
  const brass = new THREE.MeshStandardMaterial({ color: '#efb756', roughness: 0.39, metalness: 0.35 })
  const dark = hardwood('#77412a', 'z')
  const add = (parent: THREE.Group, name: string, g: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(g, material)
    mesh.name = name
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  // +Z towards the wrist. The left striking face is centred at the local origin.
  add(mallet, '槌头', malletHead(), hardwood('#dc9a54', 'x'))
  add(mallet, '贯穿木柄', grip(), hardwood('#9d522d', 'z'))
  add(
    mallet,
    '楔',
    new RoundedBoxGeometry(0.31, 1.91, 0.16, 2, 0.05).translate(6, 0, -3.39),
    hardwood('#f5c171', 'x'),
  )

  // Outer corner at (0,0,0), flat on the table. The fence projects below the steel rule.
  const fence = new THREE.Shape()
  fence.moveTo(0.13, -0.13)
  fence.lineTo(0.13, -17.26)
  fence.lineTo(2.86, -17.26)
  fence.lineTo(2.86, -15.9)
  fence.bezierCurveTo(2.86, -14.5, 2.38, -14.8, 2.38, -11.4)
  fence.lineTo(2.38, -10.2)
  fence.bezierCurveTo(2.38, -7, 2.86, -7.4, 2.86, -6.2)
  fence.lineTo(2.86, -0.13)
  fence.closePath()
  const stock = new THREE.ExtrudeGeometry(fence, {
    depth: 1.34,
    bevelSize: 0.13,
    bevelThickness: 0.13,
    bevelSegments: 2,
    curveSegments: 6,
  })
    .rotateX(-Math.PI / 2)
    .translate(0, 0.13, 0)
  add(square, '胡桃木柄', stock, dark)
  add(square, '黄铜护尾', new RoundedBoxGeometry(3, 1.6, 0.64, 2, 0.12).translate(1.5, 0.8, 17.68), brass)
  add(square, '黄铜靠山', new RoundedBoxGeometry(0.22, 1.55, 17.4, 1, 0.04).translate(0.11, 0.8, 8.7), brass)
  const pin = new THREE.CylinderGeometry(0.33, 0.37, 0.09, 16)
  for (const z of [1.1, 3.1, 15.85]) add(square, '铜铆钉', pin, brass).position.set(1.52, 1.625, z)

  const ruler = new THREE.Shape()
  ruler.moveTo(2.85, -0.04)
  ruler.lineTo(34.5, -0.04)
  ruler.lineTo(34.96, -0.5)
  ruler.lineTo(34.96, -3.5)
  ruler.lineTo(34.5, -3.96)
  ruler.lineTo(2.85, -3.96)
  ruler.closePath()
  const hole = new THREE.Path()
  hole.absarc(34, -2, 0.48, 0, 2 * Math.PI)
  ruler.holes.push(hole)
  const steel = new THREE.ExtrudeGeometry(ruler, {
    depth: 0.19,
    bevelSize: 0.04,
    bevelThickness: 0.04,
    bevelSegments: 1,
    curveSegments: 10,
  })
    .rotateX(-Math.PI / 2)
    .translate(0, 0.705, 0)
  const pos = steel.getAttribute('position'),
    uv = steel.getAttribute('uv')
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - 3) / 32, 1 - pos.getZ(i) / 4)
  add(
    square,
    '刻度尺身',
    steel,
    new THREE.MeshStandardMaterial({ map: graduations(), roughness: 0.44, metalness: 0.24 }),
  )

  function release(root: THREE.Object3D) {
    const materials = new Set<THREE.Material>(),
      geometry = new Set<THREE.BufferGeometry>()
    const textures = new Set<THREE.Texture>()
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      geometry.add(o.geometry)
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m)
    })
    for (const m of materials) {
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) textures.add(value)
      m.dispose()
    }
    for (const g of geometry) g.dispose()
    for (const t of textures) {
      t.dispose()
      if (typeof ImageBitmap !== 'undefined' && t.image instanceof ImageBitmap) t.image.close()
    }
    root.clear()
  }

  let disposed = false
  // The bundled Poly Haven mesh is 240 units along +X. Centre its tooth run (x≈78..234)
  // on the origin, then align it to the board across Z. Grip points towards +Z.
  const bytes = sawBytes.buffer.slice(sawBytes.byteOffset, sawBytes.byteOffset + sawBytes.byteLength)
  void new GLTFLoader().parseAsync(bytes as ArrayBuffer, '').then(({ scene }) => {
    if (disposed) return release(scene)
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        finishSaw(o)
        o.castShadow = o.receiveShadow = true
      }
    })
    scene.scale.setScalar(0.205)
    scene.rotation.y = Math.PI / 2
    scene.position.z = 156 * 0.205
    saw.add(scene)
    invalidate()
  })

  return {
    mallet,
    square,
    saw,
    dispose() {
      if (disposed) return
      disposed = true
      for (const tool of [saw, mallet, square]) {
        tool.removeFromParent()
        release(tool)
      }
    },
  }
}

// Blue cast-iron hold-downs echo the two vises on the outdoor workbench.
// Local origin is the back edge of the stock, with the jaw reaching over +Z.
export function holdDown() {
  const base = new THREE.Group(),
    jaw = new THREE.Group()
  const enamel = new THREE.MeshStandardMaterial({ color: '#234b58', roughness: 0.53, metalness: 0.22 })
  const steel = new THREE.MeshStandardMaterial({ color: '#9cabb0', roughness: 0.4, metalness: 0.48 })
  const pad = hardwood('#cb8c52', 'x')
  function part(parent: THREE.Group, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) {
    const obj = new THREE.Mesh(g, m)
    obj.position.set(x, y, z)
    obj.castShadow = obj.receiveShadow = true
    parent.add(obj)
    return obj
  }
  const bar = (w: number, h: number, d: number) => new RoundedBoxGeometry(w, h, d, 2, 0.27)
  part(base, bar(6, 2, 6), enamel, 0, 1, -4)
  part(base, bar(3, 30, 3), enamel, 0, 15, -4)
  part(base, bar(3.6, 1.2, 3.6), steel, 0, 30, -4)
  part(jaw, bar(5, 4.2, 12), enamel, 0, 6, -0.6)
  part(jaw, bar(5.4, 0.85, 4), pad, 0, 0.45, 3)
  part(jaw, new THREE.CylinderGeometry(2, 1.9, 1.2, 16), steel, 0, 1.5, 3)
  part(jaw, new THREE.CylinderGeometry(0.8, 0.8, 10, 12), steel, 0, 6, 3)
  part(jaw, bar(8, 0.9, 1), steel, 0, 11, 3)
  for (const x of [-4, 4]) part(jaw, new THREE.SphereGeometry(0.8, 12, 8), enamel, x, 11, 3)
  base.add(jaw)
  return { base, jaw }
}
