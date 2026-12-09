/** Node geometry check. Browser screenshots still cover materials and interaction. */
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { parseGeometryFile } from '../../tests/glb-fixtures.ts';
import { Resources } from '../../src/scene/resources.ts';
import { CHARACTER, LOCAL_PLAYER } from '../../src/content/characters.ts';
import { SEATED_SKIN_CLEARANCE } from '../../src/scene/seated-pose.ts';
import { createCabinCharacter } from './src/scene/character.ts';

const originalLoader = GLTFLoader.prototype.loadAsync;
GLTFLoader.prototype.loadAsync = async url => {
  assert.ok([LOCAL_PLAYER.url, LOCAL_PLAYER.locomotionUrl].includes(url));
  return parseGeometryFile('public' + url);
};
const resources = new Resources();
let actor;
const report = { model: 'J01 林工', frames: [], errors: [], limits: ['Geometry only; no image decoding, shader or screenshot evidence.'] };
function skinBounds() {
  const groups = { body: null, pelvis: new Set(['Pelvis']), back: new Set(['Pelvis', 'spine_01', 'spine_02']),
    head: new Set(['head']), feet: new Set(['foot_l', 'ball_l', 'foot_r', 'ball_r']) };
  const boxes = Object.fromEntries(Object.keys(groups).map(key => [key, new THREE.Box3()]));
  actor.root.updateMatrixWorld(true);
  const inverse = actor.root.matrixWorld.clone().invert(), point = new THREE.Vector3();
  actor.root.traverseVisible(mesh => {
    if (!(mesh instanceof THREE.SkinnedMesh)) return;
    mesh.skeleton.update();
    const index = mesh.geometry.getIndex(), position = mesh.geometry.getAttribute('position');
    const weights = mesh.geometry.getAttribute('skinWeight'), joints = mesh.geometry.getAttribute('skinIndex');
    const end = Math.min(index?.count ?? position.count, mesh.geometry.drawRange.start + mesh.geometry.drawRange.count);
    const seen = new Set();
    for (let at = mesh.geometry.drawRange.start; at < end; at++) {
      const vertex = index ? index.getX(at) : at;
      if (seen.has(vertex)) continue;
      seen.add(vertex);
      let dominant = 0;
      for (let slot = 1; slot < 4; slot++) if (weights.getComponent(vertex, slot) > weights.getComponent(vertex, dominant)) dominant = slot;
      const bone = mesh.skeleton.bones[joints.getComponent(vertex, dominant)].name;
      mesh.getVertexPosition(vertex, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse).multiplyScalar(CHARACTER.worldScale);
      assert.ok(point.toArray().every(Number.isFinite));
      for (const [key, allowed] of Object.entries(groups)) if (!allowed || allowed.has(bone)) boxes[key].expandByPoint(point);
    }
  });
  return boxes;
}
try {
  actor = await createCabinCharacter(resources);
  const originalBones = new Map();
  actor.root.traverse(bone => { if (bone instanceof THREE.Bone) originalBones.set(bone, { position: bone.position.clone(), scale: bone.scale.clone() }); });
  const standing = actor.measure();
  assert.equal(standing.model, report.model);
  assert.equal(standing.asset, LOCAL_PLAYER.url);
  assert.equal(standing.motion, LOCAL_PLAYER.locomotionUrl);
  assert.ok(standing.localPlayer.stride);
  for (const facing of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) for (const posture of ['seated', 'resting', 'standing']) {
    actor.update({ x: 1.7, z: -2.3, facing, posture, moving: false, seatY: .58, bedY: .5775 }, .016);
    const boxes = skinBounds(), measured = actor.measure();
    for (const [bone, source] of originalBones) {
      assert.ok(bone.position.distanceTo(source.position) < 1e-6, `${posture} changed ${bone.name} length`);
      assert.ok(bone.scale.distanceTo(source.scale) < 1e-6, `${posture} stretched ${bone.name}`);
    }
    if (posture === 'seated') {
      assert.ok(Math.abs(boxes.pelvis.min.y - (.58 + SEATED_SKIN_CLEARANCE)) < .005, 'Pelvis contacts the stool');
      assert.ok(boxes.feet.min.y >= -.005, 'Seated soles stay above the floor');
    } else if (posture === 'resting') {
      assert.ok(Math.abs(boxes.back.min.y - (.5775 + SEATED_SKIN_CLEARANCE)) < .005, 'Back contacts the mattress');
      assert.ok(Math.abs(boxes.head.min.y - (.792 + SEATED_SKIN_CLEARANCE)) < .005, 'Head contacts the pillow');
      assert.ok(boxes.body.min.y >= .5775 - .005, 'Visible skin stays above the mattress');
      assert.ok(boxes.body.min.z >= -3.05 / 2 && boxes.body.max.z <= 3.05 / 2, 'Original-size body fits the bed');
    } else {
      assert.ok(Math.abs(measured.height - standing.height) < .001, 'Standing proportions recover');
      assert.ok(Math.abs(boxes.feet.min.y) < .005, 'Standing soles remain grounded');
    }
    report.frames.push({ facing, posture, height: measured.height, supportY: measured.skinSupportY,
      headY: boxes.head.min.y, feetY: boxes.feet.min.y });
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  actor?.dispose(); resources.dispose(); GLTFLoader.prototype.loadAsync = originalLoader;
}
