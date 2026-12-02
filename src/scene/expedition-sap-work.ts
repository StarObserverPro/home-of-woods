import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import type {Resources} from './resources.ts';
import {sapAnchor, sapMesh, sapPaintedMetal, sweepSapTube, turnSapProfile} from './expedition-sap-geometry.ts';

export {createSapCan, createSapItemModel, createSapSpoon, createSyrupBottle} from './expedition-sap-vessels.ts';

const smooth = THREE.MathUtils.smoothstep;
const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);

export function sapCollectionPresentation(progress: number) {
  const fill = smooth(progress, .32, .72);
  return {fill, stream: smooth(progress, .32, .37) * (1 - smooth(progress, .68, .72))};
}

const sapPourAmount = (progress: number) => smooth(progress, .22, .25) * (1 - smooth(progress, .34, .36));

export function sapBoilPresentation(progress: number) {
  return {
    pouring: sapPourAmount(progress),
    poured: smooth(progress, .22, .36),
    reduced: smooth(progress, .40, .73),
    fire: smooth(progress, .33, .43) * (1 - smooth(progress, .73, .91)),
    bottled: smooth(progress, .75, .96),
  };
}

/** An accelerated drop path whose first and last ring are attached to the two actual openings. */
function makeSapFlow(resources: Resources, root: THREE.Object3D, name: string, radius: number, colour: string) {
  const rings = 12, sides = 8, geometry = resources.own(new THREE.BufferGeometry());
  const positions = new THREE.BufferAttribute(new Float32Array(rings * sides * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const normals = new THREE.BufferAttribute(new Float32Array(rings * sides * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const index: number[] = [];
  for (let ring = 1; ring < rings; ring++) for (let i = 0; i < sides; i++) {
    const below = (ring - 1) * sides, above = ring * sides, j = (i + 1) % sides;
    index.push(below + i, below + j, above + j, below + i, above + j, above + i);
  }
  geometry.setAttribute('position', positions).setAttribute('normal', normals).setIndex(index);
  const mesh = sapMesh(root, name, geometry, resources.material(colour, .27));
  mesh.visible = mesh.castShadow = mesh.receiveShadow = mesh.frustumCulled = false;
  const center = new THREE.Vector3(), direction = new THREE.Vector3(), right = new THREE.Vector3(), across = new THREE.Vector3();
  return (amount: number, time: number, from: THREE.Vector3, to: THREE.Vector3) => {
    mesh.visible = amount > .007 && from.y > to.y;
    if (!mesh.visible) return;
    direction.subVectors(to, from).normalize();
    right.crossVectors(UP, direction);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    else right.normalize();
    across.crossVectors(direction, right);
    for (let ring = 0; ring < rings; ring++) {
      const t = ring / (rings - 1);
      center.lerpVectors(from, to, t);
      center.y = THREE.MathUtils.lerp(from.y, to.y, .35 * t + .65 * t * t);
      const envelope = Math.sin(Math.PI * t);
      center.addScaledVector(right, Math.sin(time * 32 - t * 10) * radius * envelope * .48);
      const width = radius * Math.sqrt(amount) * (1 - t * .28 + Math.sin(time * 29 - t * 18) * envelope * .13);
      for (let i = 0; i < sides; i++) {
        const a = i / sides * TAU, u = Math.cos(a), v = Math.sin(a);
        const x = right.x * u + across.x * v, y = right.y * u + across.y * v, z = right.z * u + across.z * v;
        const vertex = ring * sides + i;
        positions.setXYZ(vertex, center.x + x * width, center.y + y * width, center.z + z * width);
        normals.setXYZ(vertex, x, y, z);
      }
    }
    positions.needsUpdate = normals.needsUpdate = true;
  };
}

export const BIRCH_SAP_MOUNT_HEIGHT = 1.56;

/** Local +z is out of the birch. The load is carried by the bail seat on the lower forged hook. */
export function createBirchSapWork(resources: Resources, surface: THREE.Vector3, outward: THREE.Vector3) {
  const root = new THREE.Group(); root.name = 'birch-sap-tap';
  root.position.copy(surface);
  root.rotation.y = Math.atan2(outward.x, outward.z);
  const plate = resources.geometry('birch-tap-plate', () => new RoundedBoxGeometry(.34, .47, .155, 2, .026));
  sapMesh(root, 'birch-tap-bark-embedded-plate', plate, resources.material('#485c52', .73), [0, -.067, -.041]);
  const spoutPoints = [
    [-.084, .060, -.085], [-.084, .059, .051], [-.084, .037, .190],
    [-.084, -.008, .325], [-.084, -.059, .392], [-.084, -.143, .409],
  ] as const;
  const spout = resources.geometry('birch-tap-bored-spout', () => sweepSapTube(spoutPoints, .039, .024, 18, 12));
  sapMesh(root, 'birch-tap-open-bronze-spout', spout, resources.material('#b39362', .39));
  const fitting = resources.geometry('birch-tap-seating-ring', () => turnSapProfile([
    [.039, -.025], [.060, -.025], [.069, -.012], [.070, .015], [.054, .028], [.039, .028],
  ], 14, 1, true).rotateX(Math.PI / 2));
  sapMesh(root, 'birch-tap-spout-collar', fitting, resources.material('#9a7954', .54), [-.084, .059, .026]);
  const jaw = resources.geometry('birch-tap-hook', () => sweepSapTube([
    [0, -.260, -.050], [0, -.251, .056], [0, -.225, .248], [0, -.205, .416],
    [0, -.189, .495], [0, -.187, .517], [0, -.173, .548], [0, -.132, .558],
  ], .020, 0, 20));
  sapMesh(root, 'birch-tap-iron-load-hook', jaw, resources.material('#53645a', .5));
  const brace = resources.geometry('birch-tap-hook-brace', () => sweepSapTube([
    [0, -.264, -.040], [0, -.236, .088], [0, -.221, .200],
  ], .028, 0, 8));
  sapMesh(root, 'birch-tap-hook-seating-boss', brace, resources.material('#6b795e', .57));
  const screw = resources.geometry('birch-tap-iron-pin', () => turnSapProfile([
    [0, -.11], [.023, -.11], [.023, .018], [.033, .020], [.032, .044], [.023, .053], [0, .053],
  ], 10).rotateX(Math.PI / 2));
  for (const [i, x, y] of [[1, .098, .078], [2, -.094, -.177], [3, .093, -.200]]) {
    sapMesh(root, `birch-tap-bark-rivet-${i}`, screw, resources.material('#baaa82', .54), [x, y, .019]);
  }
  const hook = sapAnchor(root, 'birch-tap-bail-contact', [0, -.140, .517]);
  const canPosition = sapAnchor(root, 'birch-tap-can-base', [0, -.710, .470]);
  const mouth = sapAnchor(root, 'birch-tap-nozzle-opening', spoutPoints[spoutPoints.length - 1]);
  const stand = sapAnchor(root, 'birch-tap-work-stance', [0, 0, 1.05]);
  const stream = makeSapFlow(resources, root, 'birch-sap-filling-stream', .015, '#d4e7d8');
  const splashShape = resources.geometry('birch-tap-surface-ripple', () => new THREE.RingGeometry(.75, 1, 16).rotateX(-Math.PI / 2));
  const splash = sapMesh(root, 'birch-sap-contact-ripple', splashShape, resources.material('#d3e5d1', .36));
  splash.visible = splash.castShadow = splash.receiveShadow = false;
  splash.scale.setScalar(.01);
  const to = new THREE.Vector3();
  function update(amount: number, time: number, impact?: THREE.Vector3) {
    if (impact) root.worldToLocal(to.copy(impact));
    else to.set(-.084, -.666, .441);
    stream(amount, time, mouth.position, to);
    splash.visible = amount > .15;
    if (!splash.visible) return;
    splash.position.copy(to); splash.position.y += .0015;
    splash.scale.setScalar(.020 + (time * 2.8 % 1) * .041 * amount);
  }
  return {root, hook, mouth, canPosition, stand, update};
}

export type BirchSapWork = ReturnType<typeof createBirchSapWork>;

const PAN_BASE = .425;
const PAN_FLOOR = PAN_BASE + .041;
const SAP_COLOUR = new THREE.Color('#a8c4b0'), GOLD_COLOUR = new THREE.Color('#b87232');
const panInner = [[.394, .215], [.381, .178], [.359, .132], [.334, .093], [.304, .064], [.266, .051], [.080, .047], [.030, .042]] as const;
const syrupDock = [.875, 0, .500] as const;

function buildSapPan(resources: Resources, root: THREE.Object3D) {
  const pan = resources.geometry('sap-stove-pan', () => turnSapProfile([
    [.034, .001, '#635342'], [.250, .001, '#4f5043'], [.283, .013, '#575145'], [.317, .038, '#665342'],
    [.362, .087, '#765a42'], [.394, .155, '#9b714a'], [.413, .204, '#ad8459'], [.421, .212, '#bd9769'],
    [.420, .222, '#d4b583'], [.407, .227, '#d6b884'],
    ...panInner.map(([radius, height], i) => [radius, height, ['#c4a06c', '#b89464', '#b8915e', '#a87d50', '#a17d53', '#9d815e', '#836c4f', '#795d40'][i]] as const),
    [.024, .034, '#73583d'], [.024, .002, '#73583d'],
  ], 30, 1, true));
  sapMesh(root, 'sap-stove-pan-hollow-and-drained', pan, sapPaintedMetal(resources, .47, .27), [0, PAN_BASE, 0]);
  for (const side of [-1, 1]) {
    const handle = resources.geometry(`sap-stove-pan-handle:${side}`, () => sweepSapTube([
      [side * .292, .592, -.234], [side * .392, .615, -.23], [side * .474, .615, -.17],
      [side * .470, .615, .088], [side * .409, .612, .143], [side * .350, .590, .166],
    ], .018));
    sapMesh(root, side > 0 ? 'sap-pan-right-riveted-handle' : 'sap-pan-left-riveted-handle', handle, resources.material('#775d40', .57));
  }
  const drainPath = [
    [0, .426, 0], [0, .396, 0], [.078, .385, .018], [.276, .375, .039], [.411, .372, .089],
    [.445, .370, .157], [.448, .370, .262], [.494, .369, .352], [.619, .368, .438], [.779, .366, .489],
    [.864, .365, .499], [syrupDock[0], .356, syrupDock[2]],
  ] as const;
  const drain = resources.geometry('sap-stove-bored-drain', () => sweepSapTube(drainPath, .026, .019, 24, 12));
  sapMesh(root, 'sap-stove-gravity-drain', drain, resources.material('#9e744a', .44));
  const valve = resources.geometry('sap-stove-stopcock-body', () => new RoundedBoxGeometry(.083, .084, .070, 1, .018));
  sapMesh(root, 'sap-stove-stopcock', valve, resources.material('#777254', .56), [.619, .368, .438]);
  const callback = sapAnchor(root, 'sap-stove-stopcock-lever-joint', [.619, .415, .438]);
  const lever = resources.geometry('sap-stove-stopcock-lever', () => new RoundedBoxGeometry(.041, .022, .107, 1, .008));
  sapMesh(callback, 'sap-stove-stopcock-tab', lever, resources.material('#ae8d59', .45), [0, 0, .043]);
  const leverGrip = sapAnchor(callback, 'sap-stove-stopcock-lever-grip', [0, .006, .082]);
  const nozzle = sapAnchor(root, 'sap-stove-syrup-drain-mouth', drainPath[drainPath.length - 1]);
  return {nozzle, valveLever: callback, leverGrip};
}

function buildSapHearth(resources: Resources, root: THREE.Object3D) {
  const stone = resources.material('#777968', .91), soot = resources.material('#575a4a', .93), iron = resources.material('#4c554f', .70);
  const pad = resources.geometry('sap-stove-heat-pad', () => new RoundedBoxGeometry(.945, .054, .778, 1, .020));
  sapMesh(root, 'sap-stove-tabletop-heat-pad', pad, stone, [0, .027, 0]);
  const side = resources.geometry('sap-stove-firebox-side', () => new RoundedBoxGeometry(.174, .279, .608, 1, .026));
  for (const sign of [-1, 1]) sapMesh(root, sign < 0 ? 'sap-stove-left-firebrick' : 'sap-stove-right-firebrick', side, stone, [sign * .325, .1935, -.006]);
  const back = resources.geometry('sap-stove-firebox-back', () => new RoundedBoxGeometry(.478, .232, .109, 1, .020));
  sapMesh(root, 'sap-stove-rear-firebrick', back, soot, [0, .170, -.253]);
  const padLeg = resources.geometry('sap-stove-trivet-foot', () => new RoundedBoxGeometry(.110, .066, .102, 1, .009));
  const rail = resources.geometry('sap-stove-trivet-crossbar', () => new RoundedBoxGeometry(.839, .027, .064, 1, .008));
  for (const z of [-.178, .178]) {
    for (const x of [-.326, .326]) sapMesh(root, `sap-stove-trivet-foot:${x},${z}`, padLeg, iron, [x, .366, z]);
    sapMesh(root, `sap-stove-pan-support:${z}`, rail, iron, [0, .4125, z]);
  }
  const ash = resources.geometry('sap-stove-ash-bed', () => new RoundedBoxGeometry(.415, .019, .454, 1, .008));
  sapMesh(root, 'sap-stove-ash-and-charcoal', ash, soot, [0, .0625, .007]);
  const logs = new THREE.Group(); logs.name = 'sap-stove-two-scrap-fuel'; root.add(logs);
  const wood = resources.geometry('sap-stove-fuel', () => turnSapProfile([
    [0, -.215, '#bca274'], [.045, -.215, '#c5ae7c'], [.060, -.204, '#947147'], [.060, -.18, '#765139'],
    [.065, .11, '#6b4831'], [.057, .191, '#987149'], [.049, .201, '#b59a6a'], [0, .202, '#baa272'],
  ], 7).rotateX(Math.PI / 2));
  for (const sign of [-1, 1]) {
    const split = sapMesh(logs, `sap-stove-fuel-stick:${sign}`, wood, sapPaintedMetal(resources, .93, 0), [sign * .098, .13, .036]);
    split.rotation.y = .15 * sign;
  }
  const flameShape = resources.geometry('sap-stove-flame', () => turnSapProfile([
    [0, 0, '#df6a24'], [.037, .013, '#fa9236'], [.052, .064, '#ffce63'], [.041, .127, '#e9882e'],
    [.024, .204, '#d06526'], [.009, .254, '#d1531d'], [0, .278, '#e16524'],
  ], 8, .79));
  const flamePaint = resources.own(new THREE.MeshBasicMaterial({vertexColors: true}));
  const flames = [-.106, .010, .115].map((x, i) => {
    const flame = sapMesh(root, `sap-stove-fire-tongue:${i}`, flameShape, flamePaint, [x, .132, .064 - i * .033]);
    flame.castShadow = flame.receiveShadow = false;
    return flame;
  });
  return {flames, logs};
}

function steamPuffs(resources: Resources, root: THREE.Object3D) {
  const side = 32, data = new Uint8Array(side * side * 4);
  for (let i = 0; i < side * side; i++) {
    const radius = Math.hypot((i % side + .5) / side * 2 - 1, (Math.floor(i / side) + .5) / side * 2 - 1);
    data.set([255, 255, 255, Math.round(Math.max(0, 1 - radius) ** 2.1 * 255)], i * 4);
  }
  const map = resources.own(new THREE.DataTexture(data, side, side));
  map.needsUpdate = true;
  return Array.from({length: 6}, (_, i) => {
    const sprite = new THREE.Sprite(resources.own(new THREE.SpriteMaterial({map, color: '#e7e1c6', depthWrite: false, transparent: true})));
    sprite.name = `sap-stove-steam:${i}`; root.add(sprite); return sprite;
  });
}

/** Heat pad, trivet, and output vessel bases share the work surface at local y=0. */
export function createSapStove(resources: Resources) {
  const root = new THREE.Group(); root.name = 'forest-sap-stove';
  const hearth = buildSapHearth(resources, root);
  const {nozzle, valveLever, leverGrip} = buildSapPan(resources, root);
  const canRest = sapAnchor(root, 'sap-stove-can-dock', [.740, 0, .105]);
  const emptyCanOutput = canRest;
  const syrupOutput = sapAnchor(root, 'sap-stove-bottle-dock', syrupDock);
  const spoonRest = sapAnchor(root, 'sap-stove-spoon-dock', [-.410, 0, .480]);
  spoonRest.rotation.y = Math.PI / 2;
  const pour = sapAnchor(root, 'sap-stove-can-pour-lip', [.170, .800, .030]);
  const pot = sapAnchor(root, 'sap-stove-liquid-impact', [0, PAN_FLOOR, 0]);
  const liquid = sapMesh(root, 'sap-stove-reducing-liquid', resources.geometry('sap-stove-liquid-disc', () => new THREE.CircleGeometry(1, 30).rotateX(-Math.PI / 2)),
    resources.own(new THREE.MeshStandardMaterial({color: SAP_COLOUR, roughness: .26, metalness: .08})), [0, PAN_FLOOR, 0]);
  liquid.castShadow = false;
  const bubShape = resources.geometry('sap-stove-bubble', () => new THREE.SphereGeometry(1, 8, 5));
  const bubbles = Array.from({length: 5}, (_, i) => {
    const bubble = sapMesh(root, `sap-stove-boiling-bubble:${i}`, bubShape, resources.material('#dbbf8c', .33));
    bubble.castShadow = false; return bubble;
  });
  const steam = steamPuffs(resources, root);
  const raw = makeSapFlow(resources, root, 'sap-stove-from-can-stream', .021, '#c3dac7');
  const amber = makeSapFlow(resources, root, 'sap-stove-to-bottle-stream', .015, '#d6964f');
  const source = new THREE.Vector3(), bottle = new THREE.Vector3();
  function refreshPour(progress: number | null, pourFrom?: THREE.Vector3) {
    const p = progress ?? 0;
    if (pourFrom) root.worldToLocal(source.copy(pourFrom));
    else source.copy(pour.position);
    raw(pourFrom ? sapPourAmount(p) : 0, p * 10, source, pot.position);
  }
  function update(progress: number | null, pourFrom?: THREE.Vector3, syrupTo?: THREE.Vector3) {
    const p = progress ?? 0, time = p * 10;
    const {poured, reduced, fire, bottled} = sapBoilPresentation(p);
    const volume = poured * (1 - .68 * reduced) * (1 - bottled);
    const localLiquidHeight = .051 + .128 * volume;
    const liquidHeight = PAN_BASE + localLiquidHeight;
    const wall = panInner.findIndex(([, height]) => height <= localLiquidHeight);
    const [lowerRadius, lowerY] = panInner[wall], [upperRadius, upperY] = panInner[wall - 1];
    const radius = THREE.MathUtils.lerp(lowerRadius, upperRadius, (localLiquidHeight - lowerY) / (upperY - lowerY)) - .0015;
    liquid.visible = volume > .003;
    liquid.position.y = liquidHeight;
    liquid.scale.set(radius, 1, radius);
    liquid.material.color.copy(SAP_COLOUR).lerp(GOLD_COLOUR, reduced);
    pot.position.y = liquid.visible ? liquidHeight : PAN_FLOOR;
    hearth.logs.visible = progress !== null && p > .22;
    hearth.flames.forEach((flame, i) => {
      const phase = time * 21 + i * 2.8;
      flame.visible = fire > .03;
      flame.scale.set(.70 + .22 * Math.sin(phase), (.54 + .38 * Math.cos(phase * .79)) * fire, .76 + .20 * Math.cos(phase));
      flame.rotation.z = .16 * Math.sin(phase * .72);
    });
    bubbles.forEach((bubble, i) => {
      const age = (time * 1.6 + i * .27) % 1, angle = i * 2.4 + Math.floor(time * 1.6 + i * .27) * .8;
      const scale = (.018 + age * .024) * fire;
      bubble.visible = volume > .03 && fire > .09 && age < .86;
      bubble.position.set(Math.cos(angle) * radius * .62, liquidHeight, Math.sin(angle) * radius * .62);
      bubble.scale.set(scale, scale * .53, scale);
    });
    steam.forEach((puff, i) => {
      const age = (time * .87 + i * .197) % 1;
      puff.visible = volume > .03 && fire > .07;
      puff.position.set(Math.sin(i * 2.93 + age * 4.0) * (.10 + age * .13), liquidHeight + age * .64, -.06 + age * .19 + Math.cos(i * 2.1) * .108);
      puff.scale.set(.14 + age * .42, .20 + age * .47, 1);
      puff.material.opacity = fire * smooth(age, 0, .15) * (1 - age) * .77;
    });
    valveLever.rotation.y = Math.PI / 2 * smooth(p, .73, .77);
    if (syrupTo) root.worldToLocal(bottle.copy(syrupTo));
    else bottle.copy(syrupOutput.position).y += .320;
    refreshPour(progress, pourFrom);
    amber(syrupTo ? smooth(p, .75, .80) * (1 - smooth(p, .92, .96)) : 0, time, nozzle.position, bottle);
  }
  update(null);
  return {root, canRest, pour, pot, emptyCanOutput, syrupOutput, spoonRest, leverGrip, refreshPour, update};
}
