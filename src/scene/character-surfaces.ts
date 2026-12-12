import * as THREE from 'three';
import {feltHeight} from './cloth-grain.ts';
import {finishGarmentPanel} from './garment-folds.ts';
import {TENT_CLOTH} from '../content/tent.ts';
import { CHARACTER_SURFACES, CHARACTER_SURFACE_TEXTURE_SIZE, CHARACTER_SURFACE_VERSION } from '../content/character-surfaces.ts';
import type { CharacterSurfaceKind } from '../content/character-surfaces.ts';
import type { Resources } from './resources.ts';
import {splitJ01BootSurfaces} from './j01-boot-surface.ts';
import {fitJ01HeadGeometry, j01HairDye, type J01HeadPart} from './j01-head-surface.ts';

export type { CharacterSurfaceKind } from '../content/character-surfaces.ts';
type Size = number | readonly [number, number, number] | THREE.Vector3Like;
type Family = 'kaykit' | 'j01' | 'np120' | 'wardrobe';
type Maps = { color: THREE.DataTexture; normal: THREE.DataTexture; roughness: THREE.DataTexture };
type Cache = {
  maps: Map<CharacterSurfaceKind, Maps>;
  plain: Map<string, THREE.MeshPhysicalMaterial>;
  variants: WeakMap<THREE.Material, Map<string, THREE.MeshPhysicalMaterial>>;
  geometry: WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>;
  kaykit: WeakMap<THREE.BufferGeometry, { geometry: THREE.BufferGeometry; kinds: (CharacterSurfaceKind | null)[] }>;
};
const caches = new WeakMap<Resources, Cache>();
const LEGACY_FABRIC_MAP = /^织纹 · (canvas|wool|wax)(?:\.\d+)?$/;

function cacheFor(resources: Resources): Cache {
  if (resources.disposed) throw new Error('Character surface resource owner destroyed');
  let cache = caches.get(resources);
  if (!cache) {
    cache = { maps: new Map(), plain: new Map(), variants: new WeakMap(), geometry: new WeakMap(), kaykit: new WeakMap() };
    caches.set(resources, cache);
  }
  return cache;
}

const byte = (value: number) => Math.round(THREE.MathUtils.clamp(value, 0, 1) * 255);
const TAU = Math.PI * 2;
/** All frequencies are integer tile periods. The same yarn crown drives the
 * normal, dye and roughness, including the wrap-around finite difference. */
function makeMaps(resources: Resources, kind: CharacterSurfaceKind): Maps {
  const cache = cacheFor(resources), existing = cache.maps.get(kind);
  if (existing) return existing;
  const profile = CHARACTER_SURFACES[kind], leather = profile.pattern === 'leather';
  const n = leather ? CHARACTER_SURFACE_TEXTURE_SIZE : TENT_CLOTH.fiberResolution;
  const fibers = leather ? null : feltHeight();
  const nap = kind === 'wool' ? .78 : kind === 'canvas' ? .46 : kind === 'wax' ? .24 : .34;
  const height = new Float32Array(n * n);
  const color = new Uint8Array(n * n * 4), normal = new Uint8Array(color.length), roughness = new Uint8Array(color.length);
  const fract = (x: number) => x - Math.floor(x);
  const yarn = (x: number) => Math.pow(Math.max(0, Math.sin(Math.PI * fract(x))), .75);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, a = u * 16, b = v * 16;
    const warp = yarn(a), weft = yarn(b);
    const over = (Math.floor(a) + Math.floor(b)) % 2 === 0;
    const plain = over ? warp * .78 + weft * .14 : weft * .78 + warp * .14;
    const slub = .05 * Math.sin(TAU * (u * 3 + v * 2)) + .025 * Math.sin(TAU * (u * 7 - v * 5));
    const diagonal = .5 + .5 * Math.sin(TAU * (u - v) * 16);
    const h = profile.pattern === 'twill' ? plain * .38 + diagonal * .51 + slub
      : profile.pattern === 'wool' ? plain * .27 + .22 * Math.sin(TAU * (u * 23 + v * 11)) * Math.sin(TAU * (v * 19 - u * 7)) + .37 + slub
      : profile.pattern === 'leather' ? .5 + .22 * Math.sin(TAU * (u * 9 + v * 3)) * Math.sin(TAU * (v * 11 - u * 5)) + .07 * Math.cos(TAU * (u * 27 + v * 17))
      : plain + slub;
    height[y * n + x] = THREE.MathUtils.clamp(fibers ? h * (1-nap) + fibers[y*n+x]*nap : h, 0, 1);
  }
  const at = (x: number, y: number) => height[((y + n) % n) * n + (x + n) % n];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const h = at(x, y), i = (y * n + x) * 4;
    // Small colour variation keeps the garment's authored dye and broad folds dominant.
    const value = leather ? .94 + .05*h : Math.min(1, .71 + .32*h);
    const grey = 1.055 * value ** (1/2.4) - .055;
    color.set([byte(grey), byte(grey), byte(grey), 255], i);
    const dx = (at(x + 1, y) - at(x - 1, y)) * (leather ? .85 : 1.7);
    const dy = (at(x, y + 1) - at(x, y - 1)) * (leather ? .85 : 1.7);
    const inv = 1 / Math.hypot(dx, dy, 1);
    normal.set([byte(-dx * inv * .5 + .5), byte(-dy * inv * .5 + .5), byte(inv * .5 + .5), 255], i);
    const r = byte(1 - (leather ? .13 : .17)*h);
    roughness.set([r, r, r, 255], i);
  }
  function texture(data: Uint8Array, label: string, srgb = false) {
    const map = resources.own(new THREE.DataTexture(data, n, n));
    map.name = `character-${kind}-${label}-v${CHARACTER_SURFACE_VERSION}`;
    map.userData = { characterSurfaceUv: true, characterSurfaceVersion: CHARACTER_SURFACE_VERSION };
    map.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.minFilter = THREE.LinearMipmapLinearFilter; map.magFilter = THREE.LinearFilter;
    map.generateMipmaps = true; map.anisotropy = 4;
    map.channel = 1;
    map.repeat.setScalar(1 / profile.tile);
    map.needsUpdate = true;
    return map;
  }
  const maps = { color: texture(color, 'dye', true), normal: texture(normal, 'normal'), roughness: texture(roughness, 'roughness') };
  cache.maps.set(kind, maps);
  return maps;
}

function response(resources: Resources, material: THREE.MeshPhysicalMaterial, kind: CharacterSurfaceKind) {
  const p = CHARACTER_SURFACES[kind];
  material.roughness = p.roughness; material.metalness = p.metalness;
  material.specularIntensity = p.specular; material.ior = 1.46;
  material.clearcoat = 0;
  material.sheen = p.sheen; material.sheenRoughness = p.sheenRoughness;
  // A weak neutral fibre lobe remains readable on indigo without recolouring the cloth.
  material.sheenColor.set('#c7bba8');
  if (p.pattern !== 'none') {
    const maps = makeMaps(resources, kind);
    material.map ??= maps.color;
    if (!material.normalMap) {
      material.normalMap = maps.normal;
      material.normalScale.setScalar(p.normal);
    }
    material.roughnessMap ??= maps.roughness;
  }
  material.userData = { ...material.userData, characterSurface: kind, characterSurfaceVersion: CHARACTER_SURFACE_VERSION };
  material.needsUpdate = true;
  return material;
}

/** Cached surface for explicitly authored procedural accessories. Geometry must
 * use prepareCharacterSurfaceGeometry so uv1 is expressed in model units. */
export function characterMaterial(resources: Resources, kind: CharacterSurfaceKind, color: THREE.ColorRepresentation) {
  const cache = cacheFor(resources), value = new THREE.Color(color), key = `${kind}:${value.getHexString()}`;
  let material = cache.plain.get(key);
  if (!material) {
    material = resources.own(response(resources, new THREE.MeshPhysicalMaterial({ color: value }), kind));
    material.name = `character:${kind}:${value.getHexString()}`;
    cache.plain.set(key, material);
  }
  return material;
}

function variant(resources: Resources, source: THREE.MeshStandardMaterial, kind: CharacterSurfaceKind, family: Family, head: J01HeadPart | null = null) {
  const cache = cacheFor(resources);
  let variants = cache.variants.get(source);
  if (!variants) { variants = new Map(); cache.variants.set(source, variants); }
  const key = head ? 'j01-head:' + kind : kind;
  let material = variants.get(key);
  if (!material) {
    material = new THREE.MeshPhysicalMaterial();
    // MeshPhysicalMaterial.copy expects physical-only fields. Standard.copy
    // copies the shared glTF inputs without inventing an incompatible subclass.
    if (source instanceof THREE.MeshPhysicalMaterial) material.copy(source);
    else THREE.MeshStandardMaterial.prototype.copy.call(material, source);
    // Standard.copy resets defines to STANDARD, even when its receiver is a
    // physical material. Restore the physical shader path for sheen/specular.
    material.defines = { ...material.defines, PHYSICAL: '' };
    if (family === 'wardrobe' && LEGACY_FABRIC_MAP.test(material.map?.name ?? '')) material.map = null;
    // The built-in work shirts and trousers already carry UV0 colour atlases.
    // Use the shared cloth micro-surface on UV1 even when the old GLB also
    // supplied normal and roughness images. Closures and skin stay untouched.
    if(family==='j01'&&(kind==='twill'||kind==='canvas')){
      material.normalMap=null;material.roughnessMap=null;
    }
    response(resources, material, kind);
    if (head === 'beret') {
      const felt = makeMaps(resources, 'wool'), band = source.name.includes('帽圈');
      material.color.set(band ? '#4a4540' : '#635e57');
      material.map = felt.color;
      material.normalMap = felt.normal;
      material.roughnessMap = felt.roughness;
      material.normalScale.setScalar(band ? .072 : .135);
      material.specularIntensity = band ? .14 : .21;
      material.sheen = band ? .11 : .25;
    } else if (head) {
      const dye = j01HairDye(source.map);
      material.color.set(0xffffff);
      material.vertexColors = true;
      material.map = dye ? resources.own(dye) : null;
      material.roughness = .66;
      material.specularIntensity = .31;
    }
    // Dye names and alpha state are part of the wardrobe contract.
    material.name = source.name;
    resources.own(material); variants.set(key, material);
  }
  return material;
}

function dimensions(size: Size): [number, number, number] {
  if (typeof size === 'number') return [size, size, size];
  if (Array.isArray(size)) return [size[0], size[1], size[2]];
  const v = size as THREE.Vector3Like;
  return [v.x, v.y, v.z];
}

/** Rest-space box charts. Only vertices shared by different chart planes are
 * duplicated; position, original atlas UVs, colour, joints and weights remain
 * exact. No changing world coordinates enter the fabric lookup during a gait. */
export function prepareCharacterSurfaceGeometry(resources: Resources, source: THREE.BufferGeometry, _kind?: CharacterSurfaceKind, size: Size = 1) {
  const cache = cacheFor(resources), scale = dimensions(size), key = scale.join(',');
  let entries = cache.geometry.get(source);
  if (!entries) { entries = new Map(); cache.geometry.set(source, entries); }
  const existing = entries.get(key);
  if (existing) return existing;
  const position = source.getAttribute('position'), normals = source.getAttribute('normal'), oldIndex = source.getIndex();
  if (!position) return source;
  const count = oldIndex?.count ?? position.count, ids: number[] = [], oldVertices: number[] = [], uv: number[] = [], seen = new Map<string, number>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), face = new THREE.Vector3();
  for (let i = 0; i < count; i += 3) {
    const triangle = [0, 1, 2].map(j => oldIndex ? oldIndex.getX(i + j) : i + j);
    if (normals) {
      face.set(0, 0, 0);
      for (const id of triangle) face.add(a.fromBufferAttribute(normals, id));
    } else {
      a.fromBufferAttribute(position, triangle[0]); b.fromBufferAttribute(position, triangle[1]); c.fromBufferAttribute(position, triangle[2]);
      face.crossVectors(b.sub(a), c.sub(a));
    }
    const x = Math.abs(face.x), y = Math.abs(face.y), z = Math.abs(face.z);
    const plane = x > y && x > z ? 0 : y > z ? 1 : 2;
    for (const old of triangle) {
      const hash = `${old}:${plane}`;
      let next = seen.get(hash);
      if (next === undefined) {
        next = oldVertices.length; seen.set(hash, next); oldVertices.push(old);
        const px = position.getX(old) * scale[0], py = position.getY(old) * scale[1], pz = position.getZ(old) * scale[2];
        uv.push(plane === 0 ? -pz : px, plane === 1 ? pz : py);
      }
      ids.push(next);
    }
  }
  const geometry = source.clone();
  function remap(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
    const array = new (attribute.array.constructor as typeof Float32Array)(oldVertices.length * attribute.itemSize);
    const next = new THREE.BufferAttribute(array, attribute.itemSize, attribute.normalized);
    oldVertices.forEach((old, index) => {
      for (let component = 0; component < attribute.itemSize; component++) next.setComponent(index, component, attribute.getComponent(old, component));
    });
    return next;
  }
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, remap(attribute));
  for (const [name, attributes] of Object.entries(source.morphAttributes)) {
    geometry.morphAttributes[name as keyof typeof geometry.morphAttributes] = attributes.map(remap);
  }
  geometry.setAttribute('uv1', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(ids);
  geometry.userData = { ...source.userData, characterSurfaceUv: 'rest-space', characterSurfaceVersion: CHARACTER_SURFACE_VERSION };
  resources.own(geometry); entries.set(key, geometry);
  return geometry;
}

/** The registered KayKit GLBs use glTF's top-left image orientation. This is
 * the exact hair strip written by tools/build-characters.py after V conversion. */
export function isKaykitHairUv(u: number, v: number) { return Math.abs(u - .375) < .002 && v < .22; }

function kaykitKind(u: number, v: number): CharacterSurfaceKind | null {
  if (isKaykitHairUv(u, v)) return 'hair';
  if (Math.abs(u - .125) < .002 && v < .22) return 'twill';
  if (u < .125 && v >= .22 && v < .4) return 'skin';
  if (u < .25 && v >= .4 && v < .60) return 'canvas';
  if (u > .38 && u < .5 && v >= .20 && v < .40) return 'brass';
  if (u >= .25 && u < .34 && v < .4 || u > .75 && v < .22) return 'horn';
  // These are the boot, belt and glove islands in the registered Rogue atlas.
  // New or foreign atlas islands retain the source material until identified.
  if (u > .42 && u < .47 && v > .62 && v < .80 || u > .63 && u < .85 && v > .22 && v < .4 || u > .88 && v > .5 && v < .8) return 'leather';
  return null;
}

function kaykitGeometry(resources: Resources, source: THREE.BufferGeometry) {
  const cache = cacheFor(resources), existing = cache.kaykit.get(source);
  if (existing) return existing;
  const geometry = prepareCharacterSurfaceGeometry(resources, source), uv = geometry.getAttribute('uv'), index = geometry.getIndex()!;
  const partitions = new Map<CharacterSurfaceKind | null, number[]>();
  for (let i = 0; i < index.count; i += 3) {
    const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const kind = kaykitKind(face.reduce((sum, v) => sum + uv.getX(v), 0) / 3, face.reduce((sum, v) => sum + uv.getY(v), 0) / 3);
    if (!partitions.has(kind)) partitions.set(kind, []);
    partitions.get(kind)!.push(...face);
  }
  const kinds = [...partitions.keys()], ids: number[] = [];
  geometry.clearGroups();
  for (const [materialIndex, kind] of kinds.entries()) {
    const faces = partitions.get(kind)!;
    geometry.addGroup(ids.length, faces.length, materialIndex); ids.push(...faces);
  }
  geometry.setIndex(ids);
  const result = { geometry, kinds }; cache.kaykit.set(source, result);
  return result;
}

function metadata(mesh: THREE.Object3D, key: string): unknown {
  for (let current: THREE.Object3D | null = mesh; current; current = current.parent) if (current.userData[key] !== undefined) return current.userData[key];
  return undefined;
}

/** Existing material names are a compatibility path for already-exported
 * clothes. New exports carry clothSurface in glTF material extras. */
export function characterSurfaceKind(mesh: THREE.Mesh, material: THREE.Material, family: Family): CharacterSurfaceKind | null {
  const explicit = material.userData.clothSurface ?? metadata(mesh, 'clothSurface');
  if (typeof explicit === 'string' && Object.hasOwn(CHARACTER_SURFACES, explicit)) return explicit as CharacterSurfaceKind;
  const part = String(metadata(mesh, 'j01Part') ?? '');
  const name = material.name;
  // The admitted field-equipment GLBs carry no UV0/atlas. Keep their authored
  // colour factors and the scarf's vertex shading while adding uv1 microdetail.
  if (name === 'field-pack-canvas') return 'canvas';
  if (name === 'field-pack-leather') return 'leather';
  if (name === 'field-pack-buckles') return 'brass';
  if (name === 'matte-warm-linen') return 'cloth';
  // The admitted J01 shirts have separate thread and eight nonmetal button
  // primitives. Their whole-garment tag must not turn the buttons into cloth.
  const shirt = part === 'shirt-indigo' || part === 'shirt-canvas';
  if (shirt && /^(raw-canvas|indigo-twill) · closure(?:\.\d+)?$/.test(name)) return 'horn';
  if (shirt && /^(raw-canvas|indigo-twill) · stitch(?:\.\d+)?$/.test(name)) return 'cloth';
  if (part === 'boots') return 'leather';
  if (part === 'shirt-indigo' || part === 'trousers') return 'twill';
  if (part === 'shirt-canvas') return 'canvas';
  if (part === 'under-top' || part === 'under-legs') return 'cloth';
  if (part === 'beret') return 'wool';
  if (part === 'hair' || part === 'hair-tucked' || /NP120 Hair/i.test(name)) return 'hair';
  if (part === 'face' || part === 'wrist' || part === 'blink-atlas' || /NP120 Skin|complexion/i.test(name)) return 'skin';
  if (family !== 'wardrobe') return null;
  const layer = String(metadata(mesh, 'kitLayer') ?? '');
  if (layer === 'hair') return 'hair';
  // Only the known undercloth is a fabric fitting proxy. A future body/skin
  // primitive must not inherit the top slot's fabric as a fallback.
  if (layer === 'fit-body') return /测量底衣/.test(name) ? 'cloth' : null;
  // Legacy cached exports predate clothSurface. Their neutral weave image
  // names retain the exact Fabric kind, including wool folds and canvas laces.
  const legacyFabric = material instanceof THREE.MeshStandardMaterial && LEGACY_FABRIC_MAP.exec(material.map?.name ?? '')?.[1];
  if (legacyFabric) return legacyFabric as CharacterSurfaceKind;
  if (/古铜|黄铜|brass|metal|五金/i.test(name) && !/角扣/.test(name)) return 'brass';
  if (/角扣|horn/i.test(name)) return 'horn';
  if (/发|hair/i.test(name)) return 'hair';
  if (/皮|leather|护腕|袋盖|鞋靴/i.test(name)) return 'leather';
  if (/蜡|wax/i.test(name)) return 'wax';
  if (/毛|呢|wool|帽冠|帽边/i.test(name)) return 'wool';
  if (/帆布|麻|canvas|线|鞋带|衬衣/i.test(name)) return 'canvas';
  const slot = String(metadata(mesh, 'kitSlot') ?? ''), style = String(metadata(mesh, 'kitStyle') ?? '');
  if (slot === 'neck') return style === 'yard' ? 'canvas' : 'wool';
  if (slot === 'feet') return 'leather';
  if (slot === 'head') return 'wool';
  if (slot === 'back') return style === 'town' ? 'leather' : 'canvas';
  if (slot === 'hands') return style === 'yard' ? 'canvas' : 'leather';
  if (slot === 'waist') return style === 'trail' ? 'canvas' : 'leather';
  if (slot === 'top' || slot === 'legs') return style === 'town' ? 'wool' : style === 'trail' ? 'wax' : 'canvas';
  return null;
}

/** Apply once to a loaded template, before scene lighting hooks. Shared source
 * geometries/materials remain intact; copies belong to this Resources owner.
 * Unknown mixed NPC atlases are preserved instead of putting a weave on faces. */
export function applyCharacterSurfaces(resources: Resources, root: THREE.Object3D, family: Family = 'j01', textureScale: Size = 1) {
  if(family==='j01')splitJ01BootSurfaces(resources,root);
  const summary = { meshes: 0, converted: 0, skipped: 0, kinds: {} as Partial<Record<CharacterSurfaceKind, number>> };
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    summary.meshes++;
    const source = Array.isArray(object.material) ? object.material : [object.material];
    if (source.every(mat => mat.userData.characterSurfaceVersion === CHARACTER_SURFACE_VERSION)) return;
    if (family === 'kaykit' && source.length === 1 && source[0] instanceof THREE.MeshStandardMaterial && object.geometry.hasAttribute('uv')) {
      const grouped = kaykitGeometry(resources, object.geometry);
      object.geometry = grouped.geometry;
      object.material = grouped.kinds.map(kind => {
        if (!kind) return source[0];
        summary.kinds[kind] = (summary.kinds[kind] ?? 0) + 1;
        return variant(resources, source[0] as THREE.MeshStandardMaterial, kind, family);
      });
      summary.converted++; return;
    }
    const part = family === 'j01' && object instanceof THREE.SkinnedMesh ? metadata(object, 'j01Part') : null;
    const head = part === 'beret' || part === 'hair' || part === 'hair-tucked' ? part : null;
    let changed = false;
    const materials = source.map(material => {
      if (!(material instanceof THREE.MeshStandardMaterial)) return material;
      const kind = characterSurfaceKind(object, material, family);
      if (!kind) {
        // These mixed NP120 face/clothes atlases omit metallicFactor. glTF's
        // default of 1 turns the whole villager into a dark mirror in shade.
        if (family === 'np120' && root.userData.np120WalkDuration > 0 && material.map &&
            material.metalness === 1 && !material.metalnessMap) {
          const matte = resources.own(material.clone());
          matte.metalness = 0;
          changed = true;
          return matte;
        }
        return material;
      }
      changed = true; summary.kinds[kind] = (summary.kinds[kind] ?? 0) + 1;
      return variant(resources, material, kind, family, head);
    });
    if (changed) {
      const needsClothUv = materials.some(material => material instanceof THREE.MeshStandardMaterial &&
        [material.map, material.normalMap, material.roughnessMap].some(map => map?.userData.characterSurfaceUv === true));
      // J01 headwear uses its own fitted vertices and existing UV unwrap.
      // Facial fitting and blink adapters still address the original indices.
      if (head)
        object.geometry = resources.own(fitJ01HeadGeometry(object.geometry, head));
      else if (needsClothUv && !object.geometry.userData.j01BootSurfaceUvScale)
        object.geometry = prepareCharacterSurfaceGeometry(resources, object.geometry, undefined, textureScale);
      const slot = family === 'wardrobe' ? metadata(object,'kitSlot')
        : part === 'trousers' ? 'legs' : part === 'shirt-indigo' || part === 'shirt-canvas' ? 'top' : null;
      if (typeof slot === 'string' && needsClothUv && !object.geometry.userData.fabricGrain)
        finishGarmentPanel(object.geometry, materials[0].userData.characterSurface, slot,
          String(metadata(object,'kitStyle') ?? ''), materials[0].name);
      if(object.geometry.userData.garmentFold && materials[0] instanceof THREE.MeshStandardMaterial)
        materials[0].vertexColors=true;
      object.material = Array.isArray(object.material) ? materials : materials[0];
      summary.converted++;
    } else summary.skipped++;
  });
  root.userData.characterSurfaces = summary;
  return summary;
}

export type CharacterSurfaceDebugMode = 'final' | 'albedo' | 'roughness' | 'normal' | 'identity';
const IDENTITY_COLORS: Record<CharacterSurfaceKind, string> = {
  cloth: '#d7caa5', canvas: '#c9914d', twill: '#507ea8', wool: '#b77995', wax: '#7b9860',
  leather: '#8a573a', skin: '#f3b89b', hair: '#493d68', horn: '#9b9892', brass: '#ebc34c', rubber: '#424951',
};

/** Frozen-pose inspection helper. It swaps whole materials without changing
 * the physical source or any lighting hook. The caller owns pause/camera and
 * can inspect the same character and geometry in the actual scene pipeline. */
export function createCharacterSurfaceDebug(resources: Resources, root: THREE.Object3D) {
  const entries: { mesh: THREE.Mesh; original: THREE.Material | THREE.Material[] }[] = [];
  root.traverse(object => { if (object instanceof THREE.Mesh) entries.push({ mesh: object, original: object.material }); });
  const cache = new Map<THREE.Material, Map<CharacterSurfaceDebugMode, THREE.Material>>();
  let disposed = false;
  function debug(source: THREE.Material, mode: Exclude<CharacterSurfaceDebugMode, 'final'>) {
    let variants = cache.get(source);
    if (!variants) { variants = new Map(); cache.set(source, variants); }
    let material = variants.get(mode);
    const physical = source instanceof THREE.MeshStandardMaterial ? source : null;
    if (!material) {
      const shared = { side: source.side, transparent: source.transparent, opacity: source.opacity,
        alphaTest: source.alphaTest, depthWrite: source.depthWrite, toneMapped: false };
      material = mode === 'normal' ? new THREE.MeshNormalMaterial(shared) : new THREE.MeshBasicMaterial(shared);
      material.name = `${source.name || 'character'}:debug:${mode}`;
      resources.own(material); variants.set(mode, material);
    }
    if (material instanceof THREE.MeshNormalMaterial) {
      material.normalMap = physical?.normalMap ?? null;
      material.normalMapType = physical?.normalMapType ?? THREE.TangentSpaceNormalMap;
      if (physical) material.normalScale.copy(physical.normalScale);
      material.flatShading = physical?.flatShading ?? false;
    } else if (material instanceof THREE.MeshBasicMaterial) {
      if (mode === 'albedo') {
        material.color.copy(physical?.color ?? new THREE.Color('#ffffff'));
        material.map = physical?.map ?? null; material.vertexColors = physical?.vertexColors ?? false;
        material.alphaMap = physical?.alphaMap ?? null;
      } else if (mode === 'roughness') {
        material.color.setScalar(physical?.roughness ?? 1);
        material.map = physical?.roughnessMap ?? null;
        material.vertexColors = false;
      } else {
        const kind = source.userData.characterSurface as CharacterSurfaceKind | undefined;
        material.color.set(kind && IDENTITY_COLORS[kind] || '#858585');
        material.map = null; material.vertexColors = false;
      }
    }
    material.needsUpdate = true;
    return material;
  }
  function set(mode: CharacterSurfaceDebugMode) {
    if (disposed) return;
    for (const { mesh, original } of entries) {
      mesh.material = mode === 'final' ? original : Array.isArray(original)
        ? original.map(material => debug(material, mode)) : debug(original, mode);
    }
  }
  return {
    set,
    dispose() {
      if (disposed) return;
      set('final'); disposed = true;
      for (const variants of cache.values()) for (const material of variants.values()) resources.releaseOwned(material);
      cache.clear(); entries.length = 0;
    },
  };
}
