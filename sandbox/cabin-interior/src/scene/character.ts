import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { CHARACTER, LOCAL_PLAYER } from '../../../../src/content/characters.ts';
import { DEFAULT_WARDROBE, wardrobeForMountedItems } from '../../../../src/content/wardrobe-preview.ts';
import { createStarterState } from '../../../../src/domain/state.ts';
import { loadJ01Locomotion } from '../../../../src/scene/local-character-model.ts';
import { createJ01Player } from '../../../../src/scene/j01-player.ts';
import { applyCharacterSurfaces } from '../../../../src/scene/character-surfaces.ts';
import { applySeatedLegPose, SEATED_SKIN_CLEARANCE } from '../../../../src/scene/seated-pose.ts';
import type { Resources } from '../../../../src/scene/resources.ts';

export type CabinCharacterPose = {
  x: number;
  z: number;
  facing: number;
  posture: 'standing' | 'seated' | 'resting';
  moving: boolean;
  seatY?: number;
  bedY?: number;
};

/** All heights are world units, including the existing character's 1.5 outer scale. */
export type CabinCharacterMeasurements = {
  model: string;
  asset: string;
  motion: string;
  fitBind: string;
  clips: { stand: string; walk: string; run: string };
  localPlayer: ReturnType<NonNullable<ReturnType<typeof createJ01Player>>['stats']>;
  height: number;
  width: number;
  depth: number;
  posture: CabinCharacterPose['posture'];
  supportY: number;
  skinSupportY: number;
};

type BoneRest = { bone: THREE.Bone; position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 };
const aliases: Record<string, string> = { Pelvis: 'hips', spine_01: 'spine', spine_02: 'chest' };
for (const side of ['l', 'r']) for (const [formal, pose] of [
  ['thigh', 'upperleg'], ['calf', 'lowerleg'], ['foot', 'foot'], ['ball', 'toes'],
  ['upperarm', 'upperarm'], ['lowerarm', 'lowerarm'], ['hand', 'hand'],
]) aliases[`${formal}_${side}`] = `${pose}${side}`;
const nameOf = (name: string) => aliases[name] ?? name;
const pelvisBones = new Set(['hips']);
const backBones = new Set(['hips', 'spine', 'chest']);
const headBones = new Set(['head']);
const pillowRise = .792 - .5775;
// Measured adopted bed pillow: its flat top occupies Z [-.893, -.531].
const pillowContactZ = -.67;
const bedHalfLength = 3.05 / 2;

/**
 * A small adapter around the actual game character. It owns no clock, route, input,
 * inventory, RAF or save. The host calls update once from its own scene loop.
 */
export async function createCabinCharacter(resources: Resources) {
  const loader = new GLTFLoader();
  const owned = new Set<object>();
  function own<T extends { dispose(): void }>(resource: T) {
    if (!owned.has(resource)) { owned.add(resource); resources.own(resource); }
  }
  function registerSource(source: THREE.Object3D) {
    source.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      own(mesh.geometry);
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        own(material);
        for (const value of Object.values(material)) {
          const texture = value as THREE.Texture | undefined;
          if (!texture?.isTexture) continue;
          own(texture);
          const bitmap = texture.source?.data as { close?: () => void } | undefined;
          if (bitmap?.close && !owned.has(bitmap)) {
            owned.add(bitmap);
            resources.own({ dispose: () => bitmap.close?.() });
          }
        }
      }
      const skinned = mesh as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh) own(skinned.skeleton);
    });
  }
  const model = await loader.loadAsync(LOCAL_PLAYER.url);
  registerSource(model.scene);
  await loadJ01Locomotion(loader, model);
  if (resources.disposed) throw new Error('木屋人物加载已取消');
  const gait = model.scene.userData.j01Gait;
  const idleClip = model.animations.find(clip => clip.name === gait.clips.stand.name);
  const walkClip = model.animations.find(clip => clip.name === gait.clips.walk.name);
  if (!idleClip || !walkClip) throw new Error('木屋缺少正式 J01 的匹配待机或行走动作');

  const root = new THREE.Group();
  root.name = 'cabin-player';
  root.scale.setScalar(CHARACTER.worldScale);
  const postureRoot = new THREE.Group();
  postureRoot.name = 'cabin-player-posture';
  root.add(postureRoot);
  applyCharacterSurfaces(resources, model.scene, 'j01');
  const owner = createJ01Player(resources, {
    templates: new Map([[LOCAL_PLAYER.model, model.scene]]),
    animations: new Map([[LOCAL_PLAYER.model, model.animations]]),
    clone: () => cloneSkeleton(model.scene) as THREE.Group,
  }, postureRoot, []);
  if (!owner?.stats().stride) throw new Error('木屋正式 J01 人物装配失败');
  const inventory = createStarterState([]).inventory;
  owner.clothes(inventory, wardrobeForMountedItems({ ...DEFAULT_WARDROBE }, inventory.instances), false);
  const body = owner.root.children[0];
  registerSource(body);
  const bones = new Map<string, THREE.Bone>();
  const rest: BoneRest[] = [];
  body.traverse(object => {
    const bone = object as THREE.Bone;
    if (bone.isBone) {
      bones.set(nameOf(bone.name), bone);
      rest.push({ bone, position: bone.position.clone(), quaternion: bone.quaternion.clone(), scale: bone.scale.clone() });
    }
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; }
    const skinned = object as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh) {
      own(skinned.skeleton);
      // Skin bounds change in the bed and seat poses. Avoid stale GLB culling.
      skinned.frustumCulled = false;
    }
  });
  const mixer = new THREE.AnimationMixer(body);
  const actions = { idle: mixer.clipAction(idleClip), walk: mixer.clipAction(walkClip) };
  let mode: keyof typeof actions = 'idle';
  actions.idle.play();
  let disposed = false;
  let time = .01;
  let distanceTime = 0;
  let previousPosition: { x: number; z: number } | undefined;
  let poseKey = '';
  let currentPosture: CabinCharacterPose['posture'] = 'standing';
  let supportY = 0;
  let skinSupportY = 0;

  function restoreBones() {
    for (const value of rest) {
      value.bone.position.copy(value.position);
      value.bone.quaternion.copy(value.quaternion);
      value.bone.scale.copy(value.scale);
    }
  }
  function sample(next: keyof typeof actions, at: number) {
    if (next !== mode) {
      actions[mode].stop();
      mode = next;
      actions[mode].reset().play();
    }
    restoreBones();
    const duration = actions[mode].getClip().duration;
    actions[mode].time = duration > 0 ? at % duration : 0;
    mixer.update(0);
    // Store the last *sampled* pose, not the bind pose. PropertyMixer may skip
    // reapplying unchanged tracks; restoring bind data before an equal-time
    // sample would otherwise leave the character in a partial T-pose.
    for (const value of rest) {
      value.position.copy(value.bone.position);
      value.quaternion.copy(value.bone.quaternion);
      value.scale.copy(value.bone.scale);
    }
  }

  /** Actual skinned vertices, in root-local coordinates; never raw accessor bounds. */
  function bounds(include?: ReadonlySet<string>, lowest?: THREE.Vector3) {
    root.updateMatrixWorld(true);
    const inverse = root.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    body.traverseVisible(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      const position = mesh.geometry.getAttribute('position');
      const indices = mesh.geometry.getAttribute('skinIndex');
      const weights = mesh.geometry.getAttribute('skinWeight');
      const skinned = mesh as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh) skinned.skeleton.update();
      const transform = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
      const order = mesh.geometry.getIndex();
      const count = order?.count ?? position.count;
      const start = mesh.geometry.drawRange.start;
      const end = Math.min(count, start + mesh.geometry.drawRange.count);
      const visited = new Set<number>();
      for (let at = start; at < end; at++) {
        const index = order ? order.getX(at) : at;
        if (visited.has(index)) continue;
        visited.add(index);
        if (include) {
          if (!skinned.isSkinnedMesh || !indices || !weights) continue;
          let dominant = 0;
          for (let slot = 1; slot < 4; slot++) {
            if (weights.getComponent(index, slot) > weights.getComponent(index, dominant)) dominant = slot;
          }
          const bone = skinned.skeleton.bones[indices.getComponent(index, dominant)];
          if (!include.has(nameOf(bone.name))) continue;
        }
        mesh.getVertexPosition(index, point);
        point.applyMatrix4(transform);
        box.expandByPoint(point);
        if (lowest && point.y < lowest.y) lowest.copy(point);
      }
    });
    if (box.isEmpty()) throw new Error('木屋人物蒙皮包络为空');
    return box;
  }

  /** Aim the shipped joints; never change the rig's bone lengths or scale. */
  function aimJoint(bone: THREE.Bone, child: THREE.Bone, direction: THREE.Vector3) {
    root.updateMatrixWorld(true);
    const from = bone.getWorldPosition(new THREE.Vector3());
    const actual = child.getWorldPosition(new THREE.Vector3()).sub(from).normalize();
    const desired = direction.clone().applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion())).normalize();
    const delta = new THREE.Quaternion().setFromUnitVectors(actual, desired);
    const world = delta.multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
    bone.quaternion.copy(bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
  }

  function supportRestingLegs() {
    const targetY = (supportY + SEATED_SKIN_CLEARANCE) / CHARACTER.worldScale;
    for (const side of ['l', 'r']) {
      const thigh = bones.get(`upperleg${side}`), shin = bones.get(`lowerleg${side}`);
      const foot = bones.get(`foot${side}`), toes = bones.get(`toes${side}`);
      if (!thigh || !shin || !foot || !toes) throw new Error('木屋人物缺少卧姿所需的腿部骨骼');
      const joints = [thigh, shin, foot], original = joints.map(joint => joint.quaternion.clone());
      const contactBones = new Set([`lowerleg${side}`, `foot${side}`]);
      const outward = side === 'l' ? 1 : -1;
      function lower(angle: number) {
        joints.forEach((joint, index) => joint.quaternion.copy(original[index]));
        // Extend the authored limbs toward the footboard and let the heels settle
        // below the hip, with toes relaxed upward instead of holding a sit pose.
        const direction = new THREE.Vector3(outward * .035, -Math.sin(angle), Math.cos(angle));
        aimJoint(thigh!, shin!, direction);
        aimJoint(shin!, foot!, direction);
        aimJoint(foot!, toes!, new THREE.Vector3(outward * .08, .88, .47));
      }
      let low = 0, high = .95;
      for (let iteration = 0; iteration < 14; iteration++) {
        const angle = (low + high) / 2;
        lower(angle);
        if (bounds(contactBones).min.y > targetY) low = angle;
        else high = angle;
      }
      // Keep the nonpenetrating side of the skin-contact bracket. This solve
      // runs only on a posture change, never in the standing animation loop.
      lower(low);
    }
  }

  function supportSeatedFeet() {
    const pelvisY = (supportY + SEATED_SKIN_CLEARANCE) / CHARACTER.worldScale;
    const floorY = .001 / CHARACTER.worldScale;
    function seatPelvis() { postureRoot.position.y += pelvisY - bounds(pelvisBones).min.y; }
    seatPelvis();
    // The formal worker has different limb proportions from the old driver.
    // Raise the thighs only as far as the actual soles require; keep the seated
    // pelvis on its surface and preserve every authored segment length.
    for (let pass = 0; pass < 2; pass++) for (const side of ['l', 'r']) {
      const thigh = bones.get(`upperleg${side}`)!, shin = bones.get(`lowerleg${side}`)!;
      const foot = bones.get(`foot${side}`)!, toes = bones.get(`toes${side}`)!;
      const sole = new Set([`foot${side}`, `toes${side}`]);
      if (bounds(sole).min.y >= floorY) continue;
      function raise(y: number) {
        aimJoint(thigh, shin, new THREE.Vector3(0, y, .95));
        aimJoint(shin, foot, new THREE.Vector3(0, -1, 0));
        aimJoint(foot, toes, new THREE.Vector3(0, -.15, 1));
        seatPelvis();
      }
      let low = -.30, high = .30;
      for (let iteration = 0; iteration < 14; iteration++) {
        const y = (low + high) / 2;
        raise(y);
        if (bounds(sole).min.y < floorY) low = y;
        else high = y;
      }
      raise(high);
    }
    seatPelvis();
  }

  function configurePosture(pose: CabinCharacterPose) {
    sample('idle', .01);
    postureRoot.position.set(0, 0, 0);
    postureRoot.rotation.set(0, 0, 0);
    const scale = CHARACTER.worldScale;
    currentPosture = pose.posture;
    supportY = pose.posture === 'seated' ? (pose.seatY ?? .58) : pose.posture === 'resting' ? (pose.bedY ?? .5775) : 0;
    if (pose.posture === 'seated') {
      applySeatedLegPose(root, bones);
      // Fit the actual J01 pelvis to the seat without stretching its skeleton.
      for (const side of ['l', 'r']) {
        const upperArm = bones.get(`upperarm${side}`);
        const forearm = bones.get(`lowerarm${side}`);
        if (upperArm) upperArm.rotation.x -= .3;
        if (forearm) forearm.rotation.x -= .4;
      }
      const contact = bounds(pelvisBones).min.y;
      postureRoot.position.y = (supportY + SEATED_SKIN_CLEARANCE) / scale - contact;
      supportSeatedFeet();
      skinSupportY = supportY + SEATED_SKIN_CLEARANCE;
    } else if (pose.posture === 'resting') {
      // +Y becomes -Z (head toward the headboard), +Z becomes +Y (face up).
      postureRoot.rotation.x = -Math.PI / 2;
      const spine = bones.get('spine'), chest = bones.get('chest');
      if (spine && chest) {
        const base = spine.quaternion.clone();
        let low = 0, high = .8;
        // Recline against the pillow. A rigid 90-degree rotation would put this
        // head through the mattress, or float its torso.
        // Bend the actual upper body while preserving all authored bone lengths.
        for (let iteration = 0; iteration < 12; iteration++) {
          const angle = (low + high) / 2;
          spine.quaternion.copy(base);
          aimJoint(spine, chest, new THREE.Vector3(0, Math.sin(angle), -Math.cos(angle)));
          if (bounds(headBones).min.y - bounds(backBones).min.y < pillowRise / scale) low = angle;
          else high = angle;
        }
        spine.quaternion.copy(base);
        aimJoint(spine, chest, new THREE.Vector3(0, Math.sin(high), -Math.cos(high)));
      }
      const back = bounds(backBones).min.y;
      postureRoot.position.y = (supportY + SEATED_SKIN_CLEARANCE) / scale - back;
      supportRestingLegs();
      const full = bounds();
      // Translation centres the preserved-size skin; no rescaling to the bed.
      postureRoot.position.x -= (full.min.x + full.max.x) / 2;
      postureRoot.position.z -= (full.min.z + full.max.z) / 2;
      const headContact = new THREE.Vector3(0, Infinity, 0);
      bounds(headBones, headContact);
      const centred = bounds();
      const shiftZ = THREE.MathUtils.clamp(
        pillowContactZ / scale - headContact.z,
        (-bedHalfLength + .03) / scale - centred.min.z,
        (bedHalfLength - .03) / scale - centred.max.z,
      );
      postureRoot.position.z += shiftZ;
      skinSupportY = supportY + SEATED_SKIN_CLEARANCE;
    } else {
      const feet = bounds().min.y;
      postureRoot.position.y = -feet;
      skinSupportY = 0;
    }
    root.updateMatrixWorld(true);
  }

  // The shipped walk clip moves its boots slightly below its authoring plane.
  // Sample actual skin once, then interpolate a tiny render-only floor offset.
  // The state/route remains on Y=0 and the original rig scale is unchanged.
  const floorSamples = 40;
  const floorOffsets = {} as Record<keyof typeof actions, { values: number[]; margin: number }>;
  for (const action of ['idle', 'walk'] as const) {
    postureRoot.position.set(0, 0, 0);
    postureRoot.rotation.set(0, 0, 0);
    const duration = actions[action].getClip().duration;
    if (duration === 0) {
      sample(action, 0);
      floorOffsets[action] = { values: [-bounds().min.y], margin: .001 / CHARACTER.worldScale };
      continue;
    }
    const values = Array.from({ length: floorSamples }, (_, index) => {
      sample(action, duration * index / floorSamples);
      return -bounds().min.y;
    });
    let margin = 0;
    // Midpoint samples bound the interpolation error. A millimetre of skin
    // clearance covers the residual between samples without a visible hover.
    for (let index = 0; index < floorSamples; index++) {
      sample(action, duration * (index + .5) / floorSamples);
      const interpolated = (values[index] + values[(index + 1) % floorSamples]) / 2;
      margin = Math.max(margin, -bounds().min.y - interpolated);
    }
    floorOffsets[action] = { values, margin: margin + .001 / CHARACTER.worldScale };
  }
  function floorOffset(action: keyof typeof actions, at: number) {
    const duration = actions[action].getClip().duration;
    if (duration === 0) return floorOffsets[action].values[0] + floorOffsets[action].margin;
    const phase = (at % duration) / duration * floorSamples;
    const index = Math.floor(phase), fraction = phase - index;
    const { values, margin } = floorOffsets[action];
    return THREE.MathUtils.lerp(values[index], values[(index + 1) % floorSamples], fraction) + margin;
  }
  configurePosture({ x: 0, z: 0, facing: 0, moving: false, posture: 'standing' });

  return {
    root,
    update(pose: CabinCharacterPose, dt: number) {
      if (disposed) return;
      const elapsed = THREE.MathUtils.clamp(dt, 0, .1);
      time += elapsed;
      if (previousPosition && pose.moving) {
        distanceTime += Math.hypot(pose.x - previousPosition.x, pose.z - previousPosition.z) / gait.walkSpeed;
      }
      previousPosition = { x: pose.x, z: pose.z };
      root.position.set(pose.x, 0, pose.z);
      root.rotation.y = pose.facing;
      const key = `${pose.posture}:${pose.seatY ?? .58}:${pose.bedY ?? .5775}`;
      if (key !== poseKey) { configurePosture(pose); poseKey = key; }
      if (pose.posture === 'standing') {
        postureRoot.rotation.set(0, 0, 0);
        const action = pose.moving ? 'walk' : 'idle';
        const at = pose.moving ? distanceTime : time;
        postureRoot.position.set(0, floorOffset(action, at), 0);
        sample(action, at);
        skinSupportY = .001;
      }
      root.updateMatrixWorld(true);
    },
    measure(): CabinCharacterMeasurements {
      const box = bounds(), size = box.getSize(new THREE.Vector3()).multiplyScalar(CHARACTER.worldScale);
      const contact = currentPosture === 'seated' ? bounds(pelvisBones) : currentPosture === 'resting' ? bounds(backBones) : box;
      skinSupportY = contact.min.y * CHARACTER.worldScale;
      return { model: 'J01 林工', asset: LOCAL_PLAYER.url, motion: LOCAL_PLAYER.locomotionUrl,
        fitBind: model.scene.userData.fitBind,
        clips: { stand: idleClip.name, walk: walkClip.name, run: gait.clips.run.name }, localPlayer: owner.stats(),
        height: size.y, width: size.x, depth: size.z, posture: currentPosture, supportY, skinSupportY };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      mixer.stopAllAction();
      mixer.uncacheRoot(body);
      owner.dispose();
      root.removeFromParent();
      // Source buffers, texture bitmaps and both skeletons belong to Resources.
      // The shared owner releases them exactly once when the sandbox unmounts.
    },
  };
}
