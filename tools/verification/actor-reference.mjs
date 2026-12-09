/** Measured formal player shared by the live terrain and creek reviews. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import * as THREE from 'three';

export function assertActorReference(characters, reference, label = 'player') {
  assert.equal(reference.runtimeModel, 'J01 林工', label + ': the reference is the formal worker');
  assert.equal(characters?.model, reference.runtimeModel, label + ': actual player matches the measured asset');
  assert.ok(characters.localPlayer?.stride, label + ': the formal player and fitted native locomotion are active');
}

export async function measureActorReference(root) {
  root = path.resolve(root);
  // The review script can be run against another checkout. Measure its owner,
  // configuration and assets together, never the invoking checkout's player.
  const source = file => import(pathToFileURL(path.join(root, file)).href);
  const {LOCAL_PLAYER} = await source('src/content/characters.ts');
  assert.ok(LOCAL_PLAYER?.url && LOCAL_PLAYER.locomotionUrl,
    'This checkout has no published J01 player and cannot be a formal-player comparison baseline');
  const [{localCharacterModels, localCharacterPath}, {createCharacters}, {createStarterState}] = await Promise.all([
    source('tests/local-character-fixture.ts'), source('src/scene/characters.ts'), source('src/domain/state.ts'),
  ]);
  const asset = 'public' + LOCAL_PLAYER.url;
  assert.equal(path.resolve(localCharacterPath), path.join(root, asset),
    'The scale reference must use the published J01 bytes, not a local candidate override');
  assert.notEqual(process.env.VITE_J01_LOCAL_OVERRIDE, '1', 'The live review must load the same published J01');
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'public/assets/manifest.json'), 'utf8'));
  const assets = await Promise.all([asset, 'public' + LOCAL_PLAYER.locomotionUrl,
    'public/assets/characters/field-pack.glb', 'public/assets/characters/field-scarf.glb'].map(async file => {
    const entry = manifest.assets.find(item => item.file === file);
    assert.ok(entry, file + ': admitted runtime asset');
    assert.equal(entry.role, 'runtime'); assert.equal(entry.status, 'integrated');
    const bytes = await fs.readFile(path.join(root, file));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    assert.equal(bytes.length, entry.bytes, file + ': admitted byte length');
    assert.equal(sha256, entry.sha256, file + ': admitted SHA-256');
    return {assetId:entry.assetId, file, bytes:bytes.length, sha256};
  }));
  const {resources, models, gltf} = await localCharacterModels();
  let actor;
  try {
    actor = createCharacters(resources, models, [], new Map(), () => undefined);
    const state = createStarterState([]);
    actor.update(state, true, 0); actor.present(0, true, false);
    const runtimeModel = 'J01 林工', characters = actor.stats();
    assertActorReference(characters, {runtimeModel}, 'Measured player');
    assert.equal(characters.localPlayer.nativePose, 'idle', 'Measure the fitted standing pose');
    const native = actor.player.getObjectByName(runtimeModel);
    assert.ok(native, 'The formal player owner must contain its visible native model');
    actor.player.updateMatrixWorld(true);
    const origin = actor.player.getWorldPosition(new THREE.Vector3());
    const scale = native.getWorldScale(new THREE.Vector3());
    assert.ok(scale.toArray().every(value => Number.isFinite(value) && value > 0));
    assert.ok(Math.abs(scale.x - scale.y) < 1e-9 && Math.abs(scale.z - scale.y) < 1e-9,
      'The formal player uses a uniform world scale');
    const bounds = new THREE.Box3(), point = new THREE.Vector3();
    let meshes = 0, vertices = 0;
    // Box3.setFromObject also includes hidden clothing and the blink atlas.
    // Read only the actual dressed mesh vertices after skinning and morphs.
    native.traverseVisible(mesh => {
      if (!mesh.isMesh) return;
      if (mesh.isSkinnedMesh) mesh.skeleton.update();
      const geometry = mesh.geometry, positions = geometry.getAttribute('position');
      if (!positions) return;
      meshes++;
      const index = geometry.index, count = index?.count ?? positions.count;
      const start = geometry.drawRange.start, end = Math.min(count, start + geometry.drawRange.count);
      for (let i = start; i < end; i++) {
        mesh.getVertexPosition(index ? index.getX(i) : i, point);
        bounds.expandByPoint(point.applyMatrix4(mesh.matrixWorld).sub(origin)); vertices++;
      }
    });
    const height = bounds.max.y - bounds.min.y;
    assert.ok(meshes > 0 && vertices > 0 && [...bounds.min.toArray(), ...bounds.max.toArray()].every(Number.isFinite));
    assert.ok(Number.isFinite(height) && height > 0, 'Measure a finite positive character height');
    return {assetId:LOCAL_PLAYER.model, asset, runtimeModel, assets,
      pose:gltf.scene.userData.j01Gait.clips.stand.name + ' via createCharacters at time 0; starter wardrobe; reduced motion',
      worldScale:scale.y, bounds:{min:bounds.min.toArray(), max:bounds.max.toArray()}, heightWorldUnits:height,
      visibleMeshes:meshes, sampledVertices:vertices,
      limitation:'Visible skinned geometry in the actual player owner, relative to the player root. Final visibility and small live idle-pose differences still need image review.'};
  } finally { actor?.dispose(); resources.dispose(); }
}
