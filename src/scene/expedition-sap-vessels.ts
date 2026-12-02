import * as THREE from 'three';
import type {Resources} from './resources.ts';
import {sapAnchor, sapMesh, sapPaintedMetal, sweepSapTube, turnSapProfile} from './expedition-sap-geometry.ts';

const SIDES = 24;
const CAN = {floorY: .041, rimY: .399, insideBase: .194, insideRim: .236, fillY: .339};
const sapTint = '#a5c6bd';
const bottleGlass = new WeakMap<Resources, THREE.MeshStandardMaterial>();

const cavity = Array.from({length: 2}, (_, end) => Array.from({length: SIDES}, (_, i) => {
  const angle = i / SIDES * Math.PI * 2;
  const radius = end ? CAN.insideRim : CAN.insideBase;
  return new THREE.Vector3(radius * Math.cos(angle), end ? CAN.rimY : CAN.floorY, radius * Math.sin(angle));
}));

function fluidSection(shape: THREE.BufferGeometry, height: number, tilt: number) {
  const up = new THREE.Vector3(Math.sin(tilt), Math.cos(tilt), 0);
  const right = new THREE.Vector3(up.y, -up.x, 0);
  const vertices: THREE.Vector3[] = [];
  function intersect(a: THREE.Vector3, b: THREE.Vector3) {
    const da = up.dot(a) - height, db = up.dot(b) - height;
    if ((da < 0) === (db < 0)) return;
    const p = a.clone().lerp(b, da / (da - db));
    if (vertices.every(v => v.distanceToSquared(p) > 1e-10)) vertices.push(p);
  }
  for (let i = 0; i < SIDES; i++) {
    const next = (i + 1) % SIDES;
    intersect(cavity[0][i], cavity[0][next]);
    intersect(cavity[1][i], cavity[1][next]);
    intersect(cavity[0][i], cavity[1][i]);
  }
  const center = new THREE.Vector3();
  for (const vertex of vertices) center.add(vertex);
  center.divideScalar(vertices.length || 1);
  const angle = (v: THREE.Vector3) => Math.atan2(v.z - center.z, right.dot(v) - right.dot(center));
  vertices.sort((a, b) => angle(a) - angle(b));
  const position = shape.getAttribute('position'), normal = shape.getAttribute('normal');
  vertices.forEach((v, i) => {
    position.setXYZ(i, v.x, v.y, v.z);
    normal.setXYZ(i, up.x, up.y, up.z);
  });
  position.needsUpdate = normal.needsUpdate = true;
  shape.setDrawRange(0, Math.max(0, vertices.length - 2) * 3);
}

function fluidGeometry() {
  const shape = new THREE.BufferGeometry(), size = 3 * SIDES;
  for (const attribute of ['position', 'normal']) {
    shape.setAttribute(attribute, new THREE.BufferAttribute(new Float32Array(size * 3), 3).setUsage(THREE.DynamicDrawUsage));
  }
  const indices: number[] = [];
  for (let i = 1; i < size - 1; i++) indices.push(0, i + 1, i);
  shape.setIndex(indices);
  shape.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .20, 0), .35);
  return shape;
}

/** A riveted and rolled tin can. Its bottom plane is y=0 and its bail stands upright. */
export function createSapCan(resources: Resources, staticFill?: 0 | 1) {
  const root = new THREE.Group(); root.name = 'birch-sap-can';
  const body = resources.geometry('birch-sap-can-body', () => turnSapProfile([
    [0, 0, '#4c6260'], [.199, 0, '#5e6f67'], [.221, .010, '#998e73'], [.229, .029, '#a09d83'],
    [.225, .047, '#384f4a'], [.231, .068, '#67817b'], [.237, .129, '#75958a'], [.238, .151, '#4c7775'],
    [.249, .168, '#658b85'], [.244, .192, '#83a19a'], [.252, .319, '#91a89c'], [.256, .361, '#93a89c'],
    [.265, .379, '#b0b7a1'], [.269, .395, '#c5c3a7'], [.263, .409, '#d7c8a6'], [.249, .413, '#aaa58c'],
    [.240, .408, '#8c9787'], [.239, .395, '#60756d'], [.231, .352, '#516861'], [.219, .146, '#587067'],
    [.205, .066, '#657b71'], [.195, CAN.floorY, '#6e7e6c'], [0, CAN.floorY, '#656f62'],
  ], SIDES));
  sapMesh(root, 'sap-can-rolled-shell', body, sapPaintedMetal(resources, .46, .25));
  const pin = resources.geometry('birch-sap-can-pin', () => turnSapProfile([
    [0, -.033], [.035, -.033], [.050, -.023], [.050, -.005], [.044, .009], [.029, .038], [.020, .043], [0, .043],
  ], 12).rotateZ(-Math.PI / 2));
  for (const side of [-1, 1]) {
    const mesh = sapMesh(root, side < 0 ? 'sap-can-left-bail-pin' : 'sap-can-right-bail-pin', pin, resources.material('#9e8c60', .46), [side * .242, .276, .023]);
    if (side < 0) mesh.rotation.y = Math.PI;
  }
  const bail = resources.geometry('birch-sap-can-bail', () => sweepSapTube([
    [-.266, .276, .023], [-.275, .347, .027], [-.248, .445, .034], [-.182, .520, .040],
    [-.078, .562, .046], [-.037, .570, .047], [.037, .570, .047], [.078, .562, .046],
    [.182, .520, .040], [.248, .445, .034], [.275, .347, .027], [.266, .276, .023],
  ], .013, 0, 24));
  sapMesh(root, 'sap-can-forged-bail', bail, resources.material('#4f5d53', .52));
  const gripShape = resources.geometry('birch-sap-can-bail-wrap', () => turnSapProfile([
    [0, -.070], [.019, -.070], [.027, -.057], [.025, -.030], [.028, 0], [.025, .030], [.027, .057], [.019, .070], [0, .070],
  ], 12).rotateZ(-Math.PI / 2));
  const grip = sapAnchor(root, 'sap-can-bail-grip', [0, .570, .047]);
  sapMesh(root, 'sap-can-bail-wrap', gripShape, resources.material('#a0714b', .88), [0, .570, .047]);
  const inlet = sapAnchor(root, 'sap-can-open-mouth', [0, CAN.rimY, 0]);
  const pourLip = sapAnchor(root, 'sap-can-left-pour-lip', [-.242, .404, 0]);
  const liquidTarget = sapAnchor(root, 'sap-can-liquid-impact', [-.084, CAN.floorY + .002, -.029]);
  const surface = staticFill === 0 ? null : staticFill === 1 ? resources.geometry('birch-sap-can-static-full', () => {
    const shape = fluidGeometry(); fluidSection(shape, CAN.fillY, 0); return shape;
  }) : resources.own(fluidGeometry());
  const liquid = surface && sapMesh(root, 'sap-can-sap', surface, resources.material(sapTint, .23));
  if (liquid) {liquid.castShadow = false; liquid.visible = staticFill === 1;}
  if (staticFill === 1) liquidTarget.position.y = CAN.fillY;
  let lastFill = -1, lastTilt = 0;
  function setFill(fraction: number, tilt = 0) {
    if (!liquid || !surface || staticFill !== undefined) return;
    const fill = THREE.MathUtils.clamp(fraction, 0, 1);
    if (fill === lastFill && tilt === lastTilt) return;
    lastFill = fill; lastTilt = tilt;
    const slope = Math.sin(tilt), rise = Math.cos(tilt);
    const foot = rise * (CAN.floorY + .002) - Math.abs(slope) * CAN.insideBase;
    const rim = rise * CAN.rimY - Math.abs(slope) * CAN.insideRim - .009;
    const height = THREE.MathUtils.lerp(foot, Math.min(rise * CAN.fillY, rim), fill);
    liquid.visible = fill > .006;
    if (liquid.visible) fluidSection(surface, height, tilt);
    liquidTarget.position.y = Math.max(CAN.floorY + .002, (height - slope * liquidTarget.position.x) / Math.max(.01, rise));
  }
  return {root, grip, inlet, pourLip, liquidTarget, setFill};
}

function bottleLabel() {
  const positions: number[] = [], indices: number[] = [];
  for (let i = 0; i <= 10; i++) {
    const a = .83 + i * .148, inset = i === 0 || i === 10 ? .006 : 0;
    const x = .1396 * Math.cos(a), z = .1396 * Math.sin(a) * .83;
    positions.push(x, .090 + inset, z, x, .141 - inset, z);
    if (i) {const n = i * 2; indices.push(n - 2, n - 1, n + 1, n - 2, n + 1, n);}
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)).setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** A small corked bottle with a real neck and amber liquid inside the glass. */
export function createSyrupBottle(resources: Resources) {
  const root = new THREE.Group(); root.name = 'forest-syrup-bottle';
  const glass = resources.geometry('forest-syrup-glass', () => turnSapProfile([
    [0, 0], [.113, 0], [.133, .010], [.139, .042], [.138, .172], [.134, .207], [.110, .236], [.073, .254], [.063, .271],
    [.064, .288], [.077, .292], [.079, .308], [.070, .319], [.054, .319], [.048, .312], [.048, .269], [.063, .246],
    [.102, .223], [.117, .198], [.122, .160], [.122, .042], [.108, .029], [0, .029],
  ], 24, .83));
  let glassPaint = bottleGlass.get(resources);
  if (!glassPaint) {
    glassPaint = resources.own(new THREE.MeshStandardMaterial({color: '#ae8f5e', roughness: .25, metalness: .05,
      opacity: .43, transparent: true, depthWrite: false}));
    bottleGlass.set(resources, glassPaint);
  }
  const glassMesh = sapMesh(root, 'syrup-bottle-open-glass-shell', glass, glassPaint);
  glassMesh.castShadow = false;
  const collar = resources.geometry('forest-syrup-glass-collar', () => turnSapProfile([
    [.062, .292], [.072, .292], [.080, .299], [.080, .307], [.074, .316], [.065, .319], [.058, .314],
  ], 24, .83, true));
  sapMesh(root, 'syrup-bottle-thick-neck-rim', collar, resources.material('#937a50', .34));
  const amber = resources.geometry('forest-syrup-bottle-liquid', () => turnSapProfile([
    [0, 0, '#7b3418'], [.108, 0, '#85401c'], [.117, .095, '#9d4e1d'], [.116, .92, '#bd6a28'], [.110, .98, '#d18a38'],
    [.087, 1, '#dd9742'], [0, 1, '#e1a153'],
  ], 24, .83));
  const syrup = sapMesh(root, 'syrup-bottle-amber-fill', amber, sapPaintedMetal(resources, .36, .04), [0, .030, 0]);
  sapMesh(root, 'syrup-bottle-paper-band', resources.geometry('forest-syrup-paper-band', bottleLabel), resources.material('#d5bd81', .88));
  const corkShape = resources.geometry('forest-syrup-cork', () => turnSapProfile([
    [0, -.025, '#88603b'], [.043, -.025, '#88603b'], [.048, .008, '#a57a4a'], [.057, .016, '#966d45'],
    [.054, .031, '#b68c55'], [.043, .035, '#c09a63'], [0, .035, '#b38c57'],
  ], 14, .83));
  const cork = sapMesh(root, 'syrup-bottle-cork', corkShape, sapPaintedMetal(resources, .87, 0), [0, .314, 0]);
  const inlet = sapAnchor(root, 'syrup-bottle-neck-mouth', [0, .320, 0]);
  const grip = sapAnchor(root, 'syrup-bottle-neck-grip', [0, .256, .049]);
  const setCorked = (closed: boolean) => {cork.visible = closed;};
  function setFill(fraction: number) {
    const fill = THREE.MathUtils.clamp(fraction, 0, 1);
    syrup.visible = fill > .006;
    syrup.scale.y = Math.max(.001, fill * .169);
  }
  setFill(1);
  return {root, grip, inlet, cork, setFill, setCorked};
}

export function createSapSpoon(resources: Resources) {
  const root = new THREE.Group(); root.name = 'forest-sap-spoon';
  const bronze = sapPaintedMetal(resources, .48, .24);
  const bowlShape = resources.geometry('forest-sap-spoon-bowl', () => turnSapProfile([
    [0, 0, '#8e6640'], [.039, .006, '#a7794a'], [.063, .025, '#bb8e56'], [.075, .043, '#d3ab6a'],
    [.073, .049, '#e5c184'], [.065, .046, '#c59a5e'], [.055, .033, '#be9b62'], [.031, .020, '#b18a56'], [0, .018, '#af8750'],
  ], 18, 1.25));
  sapMesh(root, 'sap-spoon-shaped-bowl', bowlShape, bronze);
  const shank = resources.geometry('forest-sap-spoon-shank', () => sweepSapTube([
    [0, .038, .066], [0, .053, .119], [0, .065, .191], [0, .071, .263], [0, .076, .366],
  ], .013));
  sapMesh(root, 'sap-spoon-bronze-shank', shank, resources.material('#b18551', .49));
  const wood = resources.geometry('forest-sap-spoon-wood', () => turnSapProfile([
    [0, -.070], [.015, -.070], [.019, -.051], [.022, -.006], [.021, .027], [.025, .059], [.017, .071], [0, .075],
  ], 12).rotateX(Math.PI / 2));
  const grip = sapAnchor(root, 'sap-spoon-wood-grip', [0, .073, .291]);
  sapMesh(root, 'sap-spoon-wood-handle', wood, resources.material('#825935', .77), [0, .073, .291]);
  const bowl = sapAnchor(root, 'sap-spoon-bowl-contact', [0, .030, 0]);
  return {root, grip, bowl};
}

/** Static world inventory uses the same vessels and meshes as the action props. */
export function createSapItemModel(resources: Resources, itemId: 'sap-can' | 'sap-filled-can' | 'forest-syrup'): THREE.Group {
  if (itemId === 'forest-syrup') return createSyrupBottle(resources).root;
  return createSapCan(resources, itemId === 'sap-filled-can' ? 1 : 0).root;
}
