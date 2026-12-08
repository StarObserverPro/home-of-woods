import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Resources } from '../src/scene/resources.ts';
import { CHARACTER_SURFACES } from '../src/content/character-surfaces.ts';
import {
  applyCharacterSurfaces, characterMaterial, characterSurfaceKind,
  createCharacterSurfaceDebug, isKaykitHairUv, prepareCharacterSurfaceGeometry,
} from '../src/scene/character-surfaces.ts';
import { parseGeometryFile } from './glb-fixtures.ts';
import { createFieldPack, createFieldScarf, setFieldPackLayer, setFieldScarfLayer } from '../src/scene/character-equipment.ts';
import { characterGarmentCut, garmentShell } from '../src/scene/character-garment-details.ts';

test('surface maps share an owner, separate material identities, and survive a normal material clone', () => {
  const resources = new Resources();
  const canvas = characterMaterial(resources, 'canvas', '#7b8861');
  const otherDye = characterMaterial(resources, 'canvas', '#61778c');
  assert.equal(canvas, characterMaterial(resources, 'canvas', '#7b8861'));
  assert.equal(canvas.normalMap, otherDye.normalMap);
  assert.equal(canvas.roughnessMap, otherDye.roughnessMap);
  assert.equal(canvas.map!.colorSpace, THREE.SRGBColorSpace);
  assert.equal(canvas.normalMap!.colorSpace, THREE.NoColorSpace);
  assert.equal(canvas.roughnessMap!.colorSpace, THREE.NoColorSpace);
  assert.equal(canvas.normalMap!.channel, 1);
  assert.equal(canvas.normalMap!.generateMipmaps, true);
  assert.equal(canvas.normalMap!.minFilter, THREE.LinearMipmapLinearFilter);
  const skin = characterMaterial(resources, 'skin', '#d3b294');
  const hair = characterMaterial(resources, 'hair', '#282b29');
  const brass = characterMaterial(resources, 'brass', '#aa844d');
  assert.equal(skin.normalMap, null, 'skin never receives the fabric weave');
  assert.equal(hair.normalMap, null);
  assert.ok(hair.roughness < skin.roughness && skin.roughness < canvas.roughness);
  assert.equal(brass.metalness, CHARACTER_SURFACES.brass.metalness);
  assert.ok(brass.metalness > Math.max(skin.metalness, hair.metalness, canvas.metalness));
  assert.equal(brass.sheen, 0);
  assert.equal(canvas.metalness, 0);
  const indoor = canvas.clone();
  assert.equal(indoor.normalMap, canvas.normalMap);
  assert.equal(indoor.sheen, canvas.sheen);
  assert.equal(indoor.roughnessMap, canvas.roughnessMap);
  indoor.dispose();
  let released = 0;
  canvas.normalMap!.addEventListener('dispose', () => released++);
  resources.dispose(); resources.dispose();
  assert.equal(released, 1);
  assert.throws(() => characterMaterial(resources, 'canvas', '#ffffff'), /destroyed/);
});

test('rest-space cloth charts preserve all source attributes and interpolate with the same skin', () => {
  const resources = new Resources(), original = new THREE.BoxGeometry(.5, .7, .3, 2, 2, 2);
  const count = original.getAttribute('position').count;
  const indices = new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4);
  const weights = new THREE.Float32BufferAttribute(new Float32Array(count * 4), 4);
  for (let i = 0; i < count; i++) { indices.setXYZW(i, 3, 7, 0, 0); weights.setXYZW(i, .6, .4, 0, 0); }
  original.setAttribute('skinIndex', indices); original.setAttribute('skinWeight', weights);
  const before = [...original.getAttribute('position').array];
  const cloth = prepareCharacterSurfaceGeometry(resources, original, 'canvas', [1, 2, 1]);
  assert.equal(cloth, prepareCharacterSurfaceGeometry(resources, original, 'canvas', [1, 2, 1]));
  assert.equal(cloth.index!.count, original.index!.count);
  assert.equal(original.hasAttribute('uv1'), false);
  assert.deepEqual([...original.getAttribute('position').array], before);
  const actualWeights = cloth.getAttribute('skinWeight'), actualIndices = cloth.getAttribute('skinIndex');
  for (let i = 0; i < actualWeights.count; i++) {
    assert.ok(Math.abs(actualWeights.getX(i) - .6) < 1e-7);
    assert.ok(Math.abs(actualWeights.getY(i) - .4) < 1e-7);
    assert.equal(actualIndices.getX(i), 3); assert.equal(actualIndices.getY(i), 7);
  }
  for (const value of cloth.getAttribute('uv1').array) assert.ok(Number.isFinite(value));
  resources.dispose(); original.dispose();
});

test('registered KayKit atlas splits into bounded groups without changing triangles or the shared atlas', async () => {
  const resources = new Resources(), asset = await parseGeometryFile('public/assets/characters/player.glb');
  const body = asset.scene.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;
  const originalGeometry = body.geometry, triangles = originalGeometry.index!.count / 3;
  const atlas = new THREE.Texture(), originalMaterial = new THREE.MeshStandardMaterial({ map: atlas, roughness: .74 });
  originalMaterial.name = 'Forest_player_matte'; body.material = originalMaterial;
  const summary = applyCharacterSurfaces(resources, asset.scene, 'kaykit');
  assert.equal(summary.converted, 1);
  assert.equal(body.geometry.index!.count / 3, triangles);
  assert.equal(originalGeometry.groups.length, 0);
  assert.equal(originalMaterial.roughness, .74);
  assert.ok(body.geometry.groups.length <= 8 && body.geometry.groups.length >= 6);
  assert.equal(body.geometry.groups.reduce((n, group) => n + group.count, 0), body.geometry.index!.count);
  const materials = body.material as THREE.MeshPhysicalMaterial[];
  assert.ok(materials.every(material => material.map === atlas));
  assert.ok(materials.every(material => Object.hasOwn(material.defines, 'PHYSICAL')), 'copied standard materials use the physical shader');
  assert.ok(summary.kinds.skin && summary.kinds.hair && summary.kinds.canvas && summary.kinds.twill);
  const uv = body.geometry.getAttribute('uv'), index = body.geometry.index!;
  for (const group of body.geometry.groups.filter(group => materials[group.materialIndex!].userData.characterSurface === 'hair')) {
    for (let i = group.start; i < group.start + group.count; i++) {
      const vertex = index.getX(i);
      assert.ok(isKaykitHairUv(uv.getX(vertex), uv.getY(vertex)), 'the GLB V orientation selects the actual hair strip');
    }
  }
  const resourcesBefore = resources.stats();
  applyCharacterSurfaces(resources, asset.scene, 'kaykit');
  assert.deepEqual(resources.stats(), resourcesBefore, 'a second application creates no new buffers or maps');
  resources.dispose(); originalGeometry.dispose(); originalMaterial.dispose(); atlas.dispose();
});

test('semantic clothing keeps Dye and atlas controls while mixed unknown NPC atlases remain untouched', () => {
  const resources = new Resources(), root = new THREE.Group();
  const source = new THREE.MeshStandardMaterial({ color: '#617789' }); source.name = 'Dye.上衣 · 测试';
  source.userData.clothSurface = 'wax';
  const shirt = new THREE.Mesh(new THREE.BoxGeometry(), source); root.add(shirt);
  applyCharacterSurfaces(resources, root, 'wardrobe');
  const material = shirt.material as THREE.MeshPhysicalMaterial;
  assert.ok(Object.hasOwn(material.defines, 'PHYSICAL'));
  assert.equal(material.name, source.name); assert.equal(material.color.getHexString(), source.color.getHexString());
  assert.equal(material.roughness, CHARACTER_SURFACES.wax.roughness);
  const face = new THREE.Mesh(new THREE.SphereGeometry(), new THREE.MeshPhysicalMaterial());
  face.userData.j01Part = 'face';
  const originalFace = face.geometry;
  const originalFacePosition = [...originalFace.getAttribute('position').array];
  const originalFaceIndex = [...originalFace.index!.array];
  const unknown = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const unknownSource = unknown.material;
  assert.equal(characterSurfaceKind(face, face.material, 'j01'), 'skin');
  const npc = new THREE.Group(); npc.add(face, unknown);
  applyCharacterSurfaces(resources, npc, 'np120');
  assert.equal(Array.isArray(face.material), false, 'faceBlink still receives one material and controls its original map');
  assert.equal((face.material as THREE.MeshPhysicalMaterial).normalMap, null);
  assert.equal(face.geometry, originalFace, 'kitFaceDeltas keeps the source geometry and its authored vertex indices');
  assert.deepEqual([...face.geometry.getAttribute('position').array], originalFacePosition);
  assert.deepEqual([...face.geometry.index!.array], originalFaceIndex);
  assert.equal(unknown.material, unknownSource);
  resources.dispose();
});

test('J01 part, trim and legacy Fabric metadata outrank whole-slot clothing fallbacks', () => {
  const resources = new Resources(), atlas = new THREE.Texture(); atlas.name = 'NP120_B_1';
  const shared = new THREE.MeshStandardMaterial({ map: atlas, metalness: 1 }); shared.name = 'Material #112.121';
  const boots = new THREE.Mesh(new THREE.BoxGeometry(), shared); boots.userData.j01Part = 'boots';
  const hair = new THREE.Mesh(new THREE.BoxGeometry(), shared);
  hair.userData = { kitSlot: 'head', kitStyle: 'yard', kitLayer: 'hair' };
  const hairGeometry = hair.geometry, bootsGeometry = boots.geometry;
  applyCharacterSurfaces(resources, boots, 'j01'); applyCharacterSurfaces(resources, hair, 'wardrobe');
  assert.equal(boots.material.userData.characterSurface, 'leather');
  assert.equal(boots.material.metalness, 0, 'omitted glTF metalness cannot leave leather boots metallic');
  assert.equal(hair.material.userData.characterSurface, 'hair');
  assert.equal(hair.geometry, hairGeometry, 'fitted hair receives no textile chart or weave');
  assert.equal(hair.material.normalMap, null); assert.equal(hair.material.map, atlas);
  assert.equal(shared.metalness, 1, 'the shared imported atlas material is unchanged');
  const trim = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  trim.userData = { j01Part: 'shirt-indigo', fitPart: 'trim' };
  trim.material.name = 'indigo-twill · closure.020';
  assert.equal(characterSurfaceKind(trim, trim.material, 'j01'), 'horn');
  trim.material.name = 'indigo-twill · stitch.020';
  assert.equal(characterSurfaceKind(trim, trim.material, 'j01'), 'cloth');
  const legacy = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  for (const [slot, style, name, weave, expected] of [
    ['top', 'town', '布面 · 羊毛衬衣', 'canvas', 'canvas'],
    ['legs', 'trail', 'Dye.裤装 · 收口巡游裤', 'canvas', 'canvas'],
    ['feet', 'trail', '鞋靴 · 系带高靴鞋带', 'canvas', 'canvas'],
    ['neck', 'yard', '领巾 · yard 反折', 'wool', 'wool'],
  ] as const) {
    legacy.userData = { kitSlot: slot, kitStyle: style, kitLayer: 'base' };
    legacy.material.name = name; const map = new THREE.Texture(); map.name = '织纹 · ' + weave;
    legacy.material.map = map;
    assert.equal(characterSurfaceKind(legacy, legacy.material, 'wardrobe'), expected);
    map.dispose();
  }
  legacy.userData = { kitSlot: 'top', kitStyle: 'yard', kitLayer: 'fit-body' };
  legacy.material.map = null; legacy.material.name = '测量底衣 · 灰褐.043';
  assert.equal(characterSurfaceKind(legacy, legacy.material, 'wardrobe'), 'cloth');
  legacy.material.name = 'Material #112.121'; legacy.material.map = atlas;
  assert.equal(characterSurfaceKind(legacy, legacy.material, 'wardrobe'), null, 'unknown body proxies never inherit a cloth slot');
  resources.dispose(); shared.dispose(); atlas.dispose();
  for (const mesh of [trim, legacy]) { mesh.geometry.dispose(); mesh.material.dispose(); }
  hairGeometry.dispose(); bootsGeometry.dispose();
});

test('debug channels inspect original material inputs and restore the same material array', () => {
  const resources = new Resources(), geometry = new THREE.BoxGeometry();
  const canvas = characterMaterial(resources, 'canvas', '#61778c'), skin = characterMaterial(resources, 'skin', '#d1b196');
  const original = [canvas, skin], mesh = new THREE.Mesh(geometry, original);
  const debug = createCharacterSurfaceDebug(resources, mesh);
  debug.set('roughness');
  const roughness = (mesh.material as THREE.MeshBasicMaterial[])[0];
  assert.equal(roughness.map, canvas.roughnessMap);
  assert.equal(roughness.color.r, canvas.roughness);
  debug.set('normal');
  const normal = (mesh.material as THREE.MeshNormalMaterial[])[0];
  assert.equal(normal.normalMap, canvas.normalMap);
  assert.deepEqual(normal.normalScale.toArray(), canvas.normalScale.toArray());
  debug.set('albedo');
  assert.equal((mesh.material as THREE.MeshBasicMaterial[])[0].map, canvas.map);
  debug.set('identity');
  assert.equal(canvas.userData.characterSurface, 'canvas');
  debug.set('final'); assert.equal(mesh.material, original);
  debug.set('normal'); debug.dispose(); assert.equal(mesh.material, original);
  resources.dispose(); geometry.dispose();
});

test('admitted field equipment keeps its silhouette and vertex colours with distinct canvas, leather, buckles and linen', async () => {
  const resources = new Resources(), loader = new GLTFLoader(), templates = new Map<string, THREE.Group>();
  for (const name of ['field-pack', 'field-scarf']) {
    const bytes = await readFile(new URL(`../public/assets/characters/${name}.glb`, import.meta.url));
    const asset = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '');
    templates.set(name, asset.scene);
    asset.scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      resources.own(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) resources.own(material);
    });
  }
  const models = { clone: (name: string) => templates.get(name)!.clone(true) };
  const sourcePack = templates.get('field-pack')!.getObjectByName('field-pack-canvas') as THREE.Mesh;
  const sourceScarf = templates.get('field-scarf')!.getObjectByName('field-scarf-wrap') as THREE.Mesh;
  const sourcePackMaterial = sourcePack.material as THREE.MeshStandardMaterial;
  const sourceScarfMaterial = sourceScarf.material as THREE.MeshStandardMaterial;
  const originalBounds = new THREE.Box3().setFromBufferAttribute(sourcePack.geometry.getAttribute('position') as THREE.BufferAttribute);
  const starter = createFieldPack(resources, models, { variant: 'starter', localMount: false });
  const travel = createFieldPack(resources, models, { variant: 'travel', localMount: false });
  const scarf = createFieldScarf(resources, models, { localMount: true });
  const parts = [
    ['field-pack-canvas', 'canvas'], ['field-pack-leather', 'leather'], ['field-pack-buckles', 'brass'],
  ] as const;
  for (const [name, kind] of parts) {
    const mesh = starter.getObjectByName(name) as THREE.Mesh;
    const material = mesh.material as THREE.MeshPhysicalMaterial;
    assert.equal(material.userData.characterSurface, kind);
    assert.ok(Object.hasOwn(material.defines, 'PHYSICAL'));
    if (kind !== 'brass') assert.ok(mesh.geometry.hasAttribute('uv1'), 'the source needs no UV0 for new mapped channels');
  }
  const smallCanvas = starter.getObjectByName('field-pack-canvas') as THREE.Mesh;
  const largeCanvas = travel.getObjectByName('field-pack-canvas') as THREE.Mesh;
  assert.equal(smallCanvas.material, largeCanvas.material, 'the two pack sizes share the same surface');
  assert.equal(smallCanvas.geometry.index!.count, sourcePack.geometry.index!.count);
  const modifiedBounds = new THREE.Box3().setFromBufferAttribute(smallCanvas.geometry.getAttribute('position') as THREE.BufferAttribute);
  assert.deepEqual(modifiedBounds, originalBounds, 'texture preparation cannot change the pack shape');
  const uvSpan = (mesh: THREE.Mesh) => {
    const uv = mesh.geometry.getAttribute('uv1');
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < uv.count; i++) { low = Math.min(low, uv.getX(i)); high = Math.max(high, uv.getX(i)); }
    return high - low;
  };
  assert.ok(Math.abs(uvSpan(largeCanvas) / uvSpan(smallCanvas) - .55 / .47) < 1e-6, 'weave density accounts for the two authored fit scales');
  const linen = scarf.getObjectByName('field-scarf-wrap') as THREE.Mesh;
  const linenMaterial = linen.material as THREE.MeshPhysicalMaterial;
  assert.equal(linenMaterial.userData.characterSurface, 'cloth');
  assert.equal(linenMaterial.vertexColors, true, 'fold and edge colours from the source scarf remain active');
  assert.equal(linen.geometry.index!.count, sourceScarf.geometry.index!.count);
  assert.equal(sourcePack.geometry.hasAttribute('uv1'), false, 'the shared admitted template stays intact');
  assert.equal(sourceScarf.geometry.hasAttribute('uv1'), false);
  assert.equal(sourcePackMaterial.userData.characterSurface, undefined);
  assert.equal(sourceScarfMaterial.userData.characterSurface, undefined);
  assert.equal(linenMaterial.color.getHexString(), sourceScarfMaterial.color.getHexString());

  const publicScarf = createFieldScarf(resources, models);
  const smallStraps = starter.getObjectByName('field-pack-shoulder-straps') as THREE.Mesh;
  const largeStraps = travel.getObjectByName('field-pack-shoulder-straps') as THREE.Mesh;
  const originalFits = new Map<THREE.Mesh, THREE.BufferGeometry>();
  publicScarf.traverse(mesh => { if (mesh instanceof THREE.Mesh) originalFits.set(mesh, mesh.geometry); });
  originalFits.set(smallStraps, smallStraps.geometry); originalFits.set(largeStraps, largeStraps.geometry);
  const privateGeometry = linen.geometry;
  scarf.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const source = templates.get('field-scarf')!.getObjectByName(mesh.name) as THREE.Mesh;
    const before = source.geometry.getAttribute('position'), after = mesh.geometry.getAttribute('position');
    for (let i = 0; i < source.geometry.index!.count; i++) {
      const a = source.geometry.index!.getX(i), b = mesh.geometry.index!.getX(i);
      for (let component = 0; component < 3; component++) assert.equal(after.getComponent(b, component), before.getComponent(a, component),
        'unverified J01 preserves every authored scarf position, including the hanging ends');
    }
  });
  setFieldScarfLayer(resources, scarf, 'work-jacket');
  assert.equal(linen.geometry, privateGeometry, 'J01 never receives the broad KayKit clothing envelope');
  const ray = new THREE.Raycaster(), direction = new THREE.Vector3();
  for (const top of ['field-shirt', 'canvas-vest', 'work-jacket'] as const) {
    setFieldScarfLayer(resources, publicScarf, top);
    setFieldPackLayer(resources, starter, top); setFieldPackLayer(resources, travel, top);
    const cut = characterGarmentCut(top);
    const shell = new THREE.Mesh(garmentShell(cut), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    shell.position.y = cut.centerY; shell.updateMatrixWorld(true);
    for (const root of [publicScarf, starter, travel]) root.updateMatrixWorld(true);
    let samples = 0;
    for (const [mesh, original] of originalFits) {
      const geometry = mesh.geometry, p = geometry.getAttribute('position'), index = geometry.index!;
      assert.equal(index.count, original.index!.count, 'fitting keeps the authored closed mesh triangle count');
      for (let i = 0; i < index.count; i += 3) {
        const vertices = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(p, index.getX(i + k)).applyMatrix4(mesh.matrixWorld));
        const center = vertices.reduce((sum, v) => sum.add(v), new THREE.Vector3()).multiplyScalar(1 / 3);
        // Check triangle interiors as well as vertices: the original scarf's
        // corner-only fit passed while the middle of its panels pierced clothes.
        for (const point of [...vertices, center]) {
          if (point.y >= cut.centerY + cut.height / 2 || point.y <= cut.centerY - cut.height / 2) continue;
          const radius = Math.hypot(point.x, point.z); if (radius < 1e-6) continue;
          direction.set(point.x / radius, 0, point.z / radius);
          ray.set(new THREE.Vector3(direction.x, point.y, direction.z), direction.clone().negate());
          const hit = ray.intersectObject(shell, false)[0]; if (!hit) continue;
          samples++;
          assert.ok(radius > Math.hypot(hit.point.x, hit.point.z), top + ': ' + mesh.name + ' clears the actual outer shell');
        }
      }
    }
    assert.ok(samples > 6000, 'both closed scarf sides and the two pack fits were sampled');
    ray.set(new THREE.Vector3(0, .09, 1), new THREE.Vector3(0, 0, -1));
    const tiedPieces = ['scarf-tail-left', 'scarf-tail-right', 'scarf-fold-overlap'].map(name =>
      ray.intersectObject(publicScarf.getObjectByName(name)!, false)[0]?.point.z);
    assert.ok(tiedPieces.every(z => z !== undefined), 'the two ends meet under the overfold');
    assert.ok(tiedPieces[1]! > tiedPieces[0]! + .002 && tiedPieces[2]! > tiedPieces[1]! + .002,
      'outer fitting keeps the authored front-to-back overlap instead of coplanar cloth at the tie');
    shell.geometry.dispose(); shell.material.dispose();
  }
  setFieldScarfLayer(resources, publicScarf, 'original');
  setFieldPackLayer(resources, starter, 'original'); setFieldPackLayer(resources, travel, 'original');
  for (const [mesh, original] of originalFits) assert.equal(mesh.geometry, original, 'restoring the original top reuses its exact cached fit');
  assert.equal(smallCanvas.geometry.index!.count, sourcePack.geometry.index!.count, 'pack body remains the admitted source silhouette');
  resources.dispose();
});
