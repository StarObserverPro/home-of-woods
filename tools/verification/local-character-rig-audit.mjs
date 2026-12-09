/**
 * Reproducible, texture-free audit of the published J01 and matching locomotion.
 * Explicit candidate/reference inputs remain local; no asset is rewritten.
 *
 * node tools/verification/local-character-rig-audit.mjs
 *   [--model /local/j01.glb] [--wearables /local/wearables.glb]
 *   [--reference /local/RiggedFigure.glb] [--out /tmp/local-character-rig-audit.json]
 *
 * glTF skinning ignores the ordinary mesh-node world transform. Compare actual
 * skinned world positions, never POSITION * mesh.matrixWorld. An asset's initial
 * node pose also need not be its bind pose (RiggedFigure is an example).
 * https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#skins
 * https://threejs.org/docs/pages/SkinnedMesh.html
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { Matrix4, Quaternion, Vector3, REVISION } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LOCAL_PLAYER } from '../../src/content/characters.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const options = {
  out: resolve(tmpdir(), 'local-character-rig-audit.json'),
  model: resolve(root, 'public'+LOCAL_PLAYER.url),
  wearables: undefined,
};
for (let i = 2; i < process.argv.length; i++) {
  const argument = process.argv[i];
  if (['--out', '--model', '--wearables', '--reference'].includes(argument)) {
    const value = process.argv[++i];
    if (!value || value.startsWith('--')) throw new Error(`Missing path after ${argument}`);
    options[argument.slice(2)] = resolve(value);
  }
  else if (argument === '--help') {
    console.log('node tools/verification/local-character-rig-audit.mjs [--model /local/j01.glb] [--wearables /local/wearables.glb] [--reference /local/RiggedFigure.glb] [--out /tmp/report.json]');
    process.exit(0);
  } else throw new Error(`Unknown argument: ${argument}`);
}
const paths = [options.model];
if (options.wearables) paths.push(options.wearables);
if (options.reference) paths.push(options.reference);

const identity = new Matrix4();
const maxMatrixDifference = (a, b) => Math.max(...a.elements.map((value, i) => Math.abs(value - b.elements[i])));
const positionOf = matrix => new Vector3().setFromMatrixPosition(matrix);
const nameKey = name => name.toLowerCase().replace(/[._\-\s]/g, '');
const metadataKeys = ['j01Part', 'kitSlot', 'kitStyle', 'kitLayer', 'kitFit'];
const partMetadata = node => Object.fromEntries(metadataKeys.filter(key => node.extras?.[key] !== undefined).map(key => [key, node.extras[key]]));
const partKey = node => node.extras?.j01Part ?? (node.extras?.kitSlot ? ['kitSlot', 'kitStyle', 'kitLayer', 'kitFit'].map(key => node.extras[key] || '-').join('/') : node.name ?? 'unnamed');
const stats = values => {
  if (!values.length) return { count: 0, max: null, rms: null, p95: null };
  const ordered = [...values].sort((a, b) => a - b);
  return { count: values.length, max: ordered.at(-1), rms: Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length), p95: ordered[Math.floor((values.length - 1) * .95)] };
};
const boundsOf = points => {
  const min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const point of points) { min.min(point); max.max(point); }
  return { min: min.toArray(), max: max.toArray(), size: max.sub(min).toArray() };
};

function decodeGlb(bytes) {
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) throw new Error('Invalid GLB header');
  let document, binary;
  for (let offset = 12; offset < bytes.length;) {
    const length = bytes.readUInt32LE(offset), type = bytes.readUInt32LE(offset + 4);
    if (offset + 8 + length > bytes.length) throw new Error('Truncated GLB chunk');
    const chunk = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 0x4e4f534a) document = JSON.parse(chunk.toString('utf8'));
    if (type === 0x004e4942) binary = chunk;
    offset += 8 + length;
  }
  if (!document || !binary || document.buffers?.length !== 1 || document.buffers[0].uri) throw new Error('This audit requires a self-contained, single-buffer GLB');
  if (document.meshes?.some(mesh => mesh.primitives.some(primitive => primitive.extensions?.KHR_draco_mesh_compression)) || document.bufferViews?.some(view => view.extensions?.EXT_meshopt_compression)) throw new Error('Decode compressed geometry before auditing; compressed data is not silently skipped');
  return { document, binary };
}

function geometryOnlyGlb(document, binary) {
  const copy = structuredClone(document);
  delete copy.images; delete copy.textures; delete copy.materials; delete copy.samplers;
  for (const mesh of copy.meshes ?? []) for (const primitive of mesh.primitives) delete primitive.material;
  let json = Buffer.from(JSON.stringify(copy));
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
  const output = Buffer.alloc(28 + json.length + binary.length);
  output.write('glTF'); output.writeUInt32LE(2, 4); output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(json.length, 12); output.writeUInt32LE(0x4e4f534a, 16); json.copy(output, 20);
  output.writeUInt32LE(binary.length, 20 + json.length); output.writeUInt32LE(0x004e4942, 24 + json.length); binary.copy(output, 28 + json.length);
  return output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength);
}

function readers(document, binary) {
  const types = { 5120: ['readInt8', 1, 127], 5121: ['readUInt8', 1, 255], 5122: ['readInt16LE', 2, 32767], 5123: ['readUInt16LE', 2, 65535], 5125: ['readUInt32LE', 4, 4294967295], 5126: ['readFloatLE', 4, null] };
  const sizes = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const cache = new Map();
  function data(viewIndex, byteOffset, count, componentType, width, normalized = false, packed = false) {
    const view = document.bufferViews[viewIndex], type = types[componentType];
    if (!view || view.buffer !== 0 || !type || !width) throw new Error('Unsupported accessor layout');
    const [method, bytes, divisor] = type, stride = packed ? width * bytes : view.byteStride ?? width * bytes;
    const start = (view.byteOffset ?? 0) + byteOffset;
    if (count && (byteOffset + (count - 1) * stride + width * bytes > view.byteLength || start + (count - 1) * stride + width * bytes > binary.length)) throw new Error('Accessor exceeds its buffer view');
    return Array.from({ length: count }, (_, row) => Array.from({ length: width }, (_, column) => {
      const value = binary[method](start + row * stride + column * bytes);
      return normalized && divisor ? Math.max(-1, value / divisor) : value;
    }));
  }
  function accessor(index) {
    if (cache.has(index)) return cache.get(index);
    const definition = document.accessors[index], width = sizes[definition?.type];
    if (!definition || !width) throw new Error(`Unsupported accessor ${index}`);
    const output = definition.bufferView === undefined ? Array.from({ length: definition.count }, () => Array(width).fill(0)) : data(definition.bufferView, definition.byteOffset ?? 0, definition.count, definition.componentType, width, definition.normalized);
    if (definition.sparse) {
      const sparse = definition.sparse;
      const indices = data(sparse.indices.bufferView, sparse.indices.byteOffset ?? 0, sparse.count, sparse.indices.componentType, 1, false, true);
      const values = data(sparse.values.bufferView, sparse.values.byteOffset ?? 0, sparse.count, definition.componentType, width, definition.normalized, true);
      indices.forEach(([target], row) => {
        if (target >= output.length) throw new Error('Sparse accessor index exceeds count');
        output[target] = values[row];
      });
    }
    cache.set(index, output);
    return output;
  }
  const parents = new Map(), worlds = new Map(), visiting = new Set();
  document.nodes.forEach((node, parent) => (node.children ?? []).forEach(child => {
    if (parents.has(child)) throw new Error('Node has multiple parents');
    parents.set(child, parent);
  }));
  const local = index => {
    const node = document.nodes[index];
    if (!node) throw new Error(`Missing node ${index}`);
    return node.matrix ? new Matrix4().fromArray(node.matrix) : new Matrix4().compose(new Vector3().fromArray(node.translation ?? [0, 0, 0]), new Quaternion().fromArray(node.rotation ?? [0, 0, 0, 1]), new Vector3().fromArray(node.scale ?? [1, 1, 1]));
  };
  function world(index) {
    if (worlds.has(index)) return worlds.get(index);
    if (visiting.has(index)) throw new Error('Cyclic node hierarchy');
    visiting.add(index);
    const matrix = parents.has(index) ? world(parents.get(index)).clone().multiply(local(index)) : local(index);
    visiting.delete(index); worlds.set(index, matrix); return matrix;
  }
  return { accessor, parents, world };
}

function sideName(name) {
  const match = name.toLowerCase().match(/(?:^|[._-])(l|r|left|right)(?=[._-]|$)/);
  if (!match) return null;
  return { sign: match[1] === 'l' || match[1] === 'left' ? 1 : -1, pair: name.toLowerCase().replace(/(^|[._-])(l|r|left|right)(?=[._-]|$)/, '$1{side}') };
}

function lateralPlane(skin) {
  const pairs = new Map();
  skin.bones.forEach(bone => {
    const side = sideName(bone.name);
    if (!side) return;
    const pair = pairs.get(side.pair) ?? {};
    pair[side.sign > 0 ? 'left' : 'right'] = bone.bindPosition;
    pairs.set(side.pair, pair);
  });
  const complete = [...pairs].filter(([, pair]) => pair.left && pair.right).sort(([a], [b]) => {
    const rank = key => /upperleg|thigh|leg_joint_\{side\}_1/.test(key) ? 0 : /upperarm|arm_joint_\{side\}_1/.test(key) ? 1 : 2;
    return rank(a) - rank(b) || a.localeCompare(b);
  });
  if (!complete.length) return null;
  const [pair, { left, right }] = complete[0], axis = left.clone().sub(right);
  if (axis.length() < 1e-8) return null;
  return { pair, center: left.clone().add(right).multiplyScalar(.5), axis: axis.normalize() };
}

function skinPoint(position, influences, matrices, normalized = false) {
  const result = new Vector3(), sum = influences.reduce((value, influence) => value + influence.weight, 0);
  for (const { joint, weight } of influences) {
    if (!weight) continue;
    result.addScaledVector(position.clone().applyMatrix4(matrices[joint]), normalized ? weight / sum : weight);
  }
  return result;
}

async function audit(path) {
  const bytes = await readFile(path), { document, binary } = decodeGlb(bytes), { accessor, parents, world } = readers(document, binary);
  const errors = [], warnings = [];
  const skins = (document.skins ?? []).map((definition, index) => {
    const rows = definition.inverseBindMatrices === undefined ? definition.joints.map(() => identity.elements) : accessor(definition.inverseBindMatrices);
    if (rows.length < definition.joints.length) throw new Error('Not enough inverse bind matrices');
    const inverses = rows.slice(0, definition.joints.length).map(row => new Matrix4().fromArray(row));
    inverses.forEach((matrix, joint) => {
      if (!matrix.elements.every(Number.isFinite) || Math.abs(matrix.determinant()) < 1e-12) throw new Error(`Skin ${index}, joint ${joint}: singular or non-finite inverse bind matrix`);
      if ([3, 7, 11].some(offset => Math.abs(matrix.elements[offset]) > 1e-7) || Math.abs(matrix.elements[15] - 1) > 1e-7) errors.push(`Skin ${index}, joint ${joint}: inverse bind matrix is not affine`);
    });
    const recovered = inverses.map(matrix => matrix.clone().invert());
    const jointSet = new Set(definition.joints);
    const bones = definition.joints.map((node, joint) => {
      let parent = parents.get(node);
      while (parent !== undefined && !jointSet.has(parent)) parent = parents.get(parent);
      return { name: document.nodes[node].name ?? `node_${node}`, node, parentJoint: parent === undefined ? null : document.nodes[parent].name ?? `node_${parent}`, bindPosition: positionOf(recovered[joint]), bindRotation: new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(recovered[joint])).normalize(), defaultPosition: positionOf(world(node)) };
    });
    const recoveryError = Math.max(...recovered.map((matrix, joint) => maxMatrixDifference(matrix.clone().multiply(inverses[joint]), identity)));
    if (recoveryError > 1e-7) errors.push(`Skin ${index}: inverse bind round-trip is numerically unstable (${recoveryError})`);
    return { index, bones, inverses, recovered, current: definition.joints.map((node, joint) => world(node).clone().multiply(inverses[joint])) };
  });
  if (!skins.length) errors.push('No skinned mesh was found');
  const vertices = [], primitives = [];
  document.nodes.forEach((node, nodeIndex) => {
    if (node.mesh === undefined || node.skin === undefined) return;
    const skin = skins[node.skin];
    if (!skin) throw new Error('Mesh refers to an absent skin');
    document.meshes[node.mesh].primitives.forEach((primitive, primitiveIndex) => {
      const attributes = primitive.attributes, positions = accessor(attributes.POSITION);
      const setIds = Object.keys(attributes).filter(key => /^JOINTS_\d+$/.test(key)).map(key => Number(key.slice(7))).sort((a, b) => a - b);
      if (!setIds.length || setIds.some(id => attributes[`WEIGHTS_${id}`] === undefined) || Object.keys(attributes).filter(key => /^WEIGHTS_\d+$/.test(key)).length !== setIds.length) throw new Error('Missing or unmatched JOINTS / WEIGHTS attributes');
      const sets = setIds.map(id => ({ id, joints: accessor(attributes[`JOINTS_${id}`]), weights: accessor(attributes[`WEIGHTS_${id}`]) }));
      if (sets.some(set => set.joints.length !== positions.length || set.weights.length !== positions.length)) throw new Error('Skin attribute count differs from POSITION');
      const counters = { negativeWeights: 0, nonFiniteWeights: 0, invalidJointIndices: 0, duplicateActiveJoints: 0, zeroWeightVertices: 0, weightSumOutsideGltfTolerance: 0, additionalActiveJointSets: 0 };
      const sums = [], activeHistogram = {}, restoredRaw = [], restoredNormalized = [], poseDisplacement = [], ordinaryTransformDifference = [], ownVertices = [];
      const restoredMatrices = skin.recovered.map((matrix, joint) => matrix.clone().multiply(skin.inverses[joint]));
      const morphWeights = node.weights ?? document.meshes[node.mesh].weights ?? [];
      const morphPositions = (primitive.targets ?? []).map(target => target.POSITION === undefined ? null : accessor(target.POSITION));
      positions.forEach((value, vertexIndex) => {
        if (!value.every(Number.isFinite)) throw new Error('Non-finite POSITION');
        const position = new Vector3().fromArray(value);
        morphPositions.forEach((target, targetIndex) => { if (target && morphWeights[targetIndex]) position.addScaledVector(new Vector3().fromArray(target[vertexIndex]), morphWeights[targetIndex]); });
        const influences = [];
        for (const set of sets) for (let channel = 0; channel < 4; channel++) {
          const joint = set.joints[vertexIndex][channel], weight = set.weights[vertexIndex][channel];
          if (!Number.isFinite(weight)) counters.nonFiniteWeights++;
          if (weight < 0) counters.negativeWeights++;
          if (!Number.isInteger(joint) || joint < 0 || joint >= skin.bones.length) counters.invalidJointIndices++;
          if (set.id > 0 && weight > 0) counters.additionalActiveJointSets++;
          if (weight !== 0) influences.push({ joint, weight });
        }
        const active = influences.length, sum = influences.reduce((total, influence) => total + influence.weight, 0), error = Math.abs(sum - 1);
        if (!sum) counters.zeroWeightVertices++;
        counters.duplicateActiveJoints += active - new Set(influences.map(influence => influence.joint)).size;
        if (error > 2e-7 * Math.max(1, active)) counters.weightSumOutsideGltfTolerance++;
        sums.push(error); activeHistogram[active] = (activeHistogram[active] ?? 0) + 1;
        if (!Number.isFinite(sum) || sum <= 0 || influences.some(({ joint, weight }) => joint < 0 || joint >= skin.bones.length || !Number.isInteger(joint) || weight < 0)) return;
        const current = skinPoint(position, influences, skin.current, true);
        restoredRaw.push(skinPoint(position, influences, restoredMatrices).distanceTo(position));
        restoredNormalized.push(skinPoint(position, influences, restoredMatrices, true).distanceTo(position));
        poseDisplacement.push(current.distanceTo(position));
        ordinaryTransformDifference.push(current.distanceTo(position.clone().applyMatrix4(world(nodeIndex))));
        const record = { position, current, influences, skin, nodeIndex, primitiveIndex, vertexIndex, nodeName: node.name ?? `node_${nodeIndex}`, part: partKey(node), metadata: partMetadata(node) };
        ownVertices.push(record); vertices.push(record);
      });
      for (const [kind, count] of Object.entries(counters)) if (count) errors.push(`${node.name ?? nodeIndex}/${primitiveIndex}: ${kind}=${count}${kind === 'additionalActiveJointSets' ? ' (Three.js four-influence compatibility limit, not a glTF validity rule)' : ''}`);
      primitives.push({ node: node.name ?? `node_${nodeIndex}`, nodeIndex, primitiveIndex, part: partKey(node), metadata: partMetadata(node), skin: node.skin, vertices: positions.length, triangles: (primitive.mode ?? 4) === 4 ? (primitive.indices === undefined ? positions.length : document.accessors[primitive.indices].count) / 3 : null, weights: { ...counters, sumAbsoluteError: stats(sums), activeInfluences: activeHistogram }, recoveredBindVertexError: { rawWeights: stats(restoredRaw), normalizedWeights: stats(restoredNormalized) }, defaultPoseDisplacementFromBindSpace: stats(poseDisplacement), ordinaryMeshTransformDifferenceNotAnError: stats(ordinaryTransformDifference), bindBounds: boundsOf(ownVertices.map(vertex => vertex.position)) });
    });
  });
  if (!vertices.length) errors.push('No valid skinned vertices were found');
  const bindBounds = boundsOf(vertices.map(vertex => vertex.position));
  const extent = Math.max(...bindBounds.size), margin = extent * .015;
  const sideReports = skins.map(skin => {
    const plane = lateralPlane(skin);
    if (!plane) return { skin: skin.index, available: false, reason: 'No named left/right bone pair; no geometric side assumption was substituted.' };
    const cross = [], both = [];
    for (const vertex of vertices.filter(vertex => vertex.skin === skin)) {
      const distance = vertex.position.clone().sub(plane.center).dot(plane.axis);
      let left = 0, right = 0;
      for (const { joint, weight } of vertex.influences) { const side = sideName(skin.bones[joint].name); if (side?.sign === 1) left += weight; else if (side?.sign === -1) right += weight; }
      if (left > .05 && right > .05) both.push(vertex);
      const oppositeWeight = distance > margin ? right : distance < -margin ? left : 0;
      if (oppositeWeight > .05) cross.push({ part: vertex.part, node: vertex.nodeName, primitive: vertex.primitiveIndex, vertex: vertex.vertexIndex, position: vertex.position.toArray(), lateralDistance: distance, oppositeWeight, influences: vertex.influences.map(({ joint, weight }) => ({ bone: skin.bones[joint].name, weight })) });
    }
    if (cross.length) warnings.push(`Skin ${skin.index}: ${cross.length} vertices have >5% opposite-side weight outside the midline margin; inspect the shell before calling this an error.`);
    const byPart = [...new Set(cross.map(vertex => vertex.part))].map(part => {
      const candidates = cross.filter(vertex => vertex.part === part);
      return { part, vertices: candidates.length, bounds: boundsOf(candidates.map(vertex => new Vector3().fromArray(vertex.position))), maximumOppositeWeight: Math.max(...candidates.map(vertex => vertex.oppositeWeight)), affectedBones: [...new Set(candidates.flatMap(vertex => vertex.influences.map(influence => influence.bone)))] };
    });
    return { skin: skin.index, available: true, referencePair: plane.pair, center: plane.center.toArray(), leftDirection: plane.axis.toArray(), midlineMargin: margin, weightThreshold: .05, oppositeSideVertices: cross.length, verticesUsingBothSides: both.length, byPart, worstExamples: cross.sort((a, b) => b.oppositeWeight - a.oppositeWeight).slice(0, 10) };
  });
  let engineParity = { checked: false, reason: 'Raw skin data failed validation.' };
  if (!errors.length) {
    const gltf = await new GLTFLoader().parseAsync(geometryOnlyGlb(document, binary), '');
    gltf.scene.updateMatrixWorld(true);
    const meshes = new Map();
    gltf.scene.traverse(object => {
      if (!object.isSkinnedMesh) return;
      const association = gltf.parser.associations.get(object);
      let node = association.nodes, parent = object.parent;
      while (node === undefined && parent) { node = gltf.parser.associations.get(parent)?.nodes; parent = parent.parent; }
      meshes.set(`${node}/${association.primitives ?? 0}`, object);
    });
    const differences = [];
    for (const vertex of vertices) {
      const mesh = meshes.get(`${vertex.nodeIndex}/${vertex.primitiveIndex}`);
      if (!mesh) throw new Error(`Loader did not expose skinned primitive ${vertex.nodeIndex}/${vertex.primitiveIndex}`);
      const actual = mesh.getVertexPosition(vertex.vertexIndex, new Vector3()).applyMatrix4(mesh.matrixWorld);
      differences.push(actual.distanceTo(vertex.current));
    }
    const measured = stats(differences), tolerance = Math.max(1, extent) * 1e-5;
    engineParity = { checked: true, comparison: 'GLTFLoader getVertexPosition × matrixWorld versus decoded Σ(normalized weight × jointWorld × inverseBind × POSITION)', error: measured, tolerance, passed: measured.max <= tolerance };
    if (!engineParity.passed) errors.push('Decoded glTF skinning differs from Three.js skinned world positions');
    gltf.scene.traverse(object => { if (object.isMesh) { object.geometry.dispose(); for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose(); } if (object.isSkinnedMesh) object.skeleton.dispose(); });
  }
  const parts = [...new Set(vertices.map(vertex => vertex.part))].map(part => {
    const selected = vertices.filter(vertex => vertex.part === part), sums = new Map();
    for (const vertex of selected) for (const { joint, weight } of vertex.influences) {
      const name = vertex.skin.bones[joint].name;
      sums.set(name, (sums.get(name) ?? 0) + weight);
    }
    return {
      part, metadata: selected[0].metadata, vertices: selected.length,
      nodes: [...new Set(selected.map(vertex => vertex.nodeName))],
      skinIndices: [...new Set(selected.map(vertex => vertex.skin.index))],
      bindBounds: boundsOf(selected.map(vertex => vertex.position)),
      meanWeightByBone: Object.fromEntries([...sums].sort((a, b) => b[1] - a[1]).map(([bone, sum]) => [bone, sum / selected.length])),
    };
  });
  const scene = document.scenes[document.scene ?? 0];
  return { document, accessor, vertices, skins, report: {
    file: relative(root, path), sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length,
    metadata: { fitBind: scene?.extras?.fitBind ?? null, wardrobeFit: scene?.extras?.wardrobeFit ?? null },
    vertexCount: vertices.length, vertexCountMeaning: 'POSITION records in skinned primitives, including UV/normal splits and outfit alternatives; not simultaneously visible or topologically welded vertices.',
    unskinnedMeshes: document.nodes.filter(node => node.mesh !== undefined && node.skin === undefined).map(node => ({ node: node.name, metadata: partMetadata(node), vertices: document.meshes[node.mesh].primitives.reduce((sum, primitive) => sum + document.accessors[primitive.attributes.POSITION].count, 0) })),
    bindBounds,
    skins: skins.map(skin => ({ index: skin.index, jointCount: skin.bones.length, inverseBindRecoveryMatrixError: Math.max(...skin.recovered.map((matrix, joint) => maxMatrixDifference(matrix.clone().multiply(skin.inverses[joint]), identity))), recoveryMeaning: 'Invertibility and numerical round-trip only; anatomical placement requires the model and shared-fit comparison.', bones: skin.bones.map(bone => ({ ...bone, bindPosition: bone.bindPosition.toArray(), bindRotation: bone.bindRotation.toArray(), defaultPosition: bone.defaultPosition.toArray() })) })),
    parts, primitives, sidePartition: sideReports, engineParity, errors, warnings, passed: errors.length === 0,
  } };
}

function compareSource(target, source, scale) {
  const originals = new Map(source.skins[0].bones.map(bone => [nameKey(bone.name), bone]));
  const pairs = target.skins[0].bones.flatMap(bone => originals.has(nameKey(bone.name)) ? [{ target: bone, source: originals.get(nameKey(bone.name)) }] : []);
  const points = pairs.map(pair => ({ name: pair.target.name, targetMinusSourcePosition: pair.target.bindPosition.clone().sub(pair.source.bindPosition.clone().multiplyScalar(scale)).toArray(), scaledSourceDistance: pair.target.bindPosition.distanceTo(pair.source.bindPosition.clone().multiplyScalar(scale)), bindFrameAngleRadians: pair.target.bindRotation.angleTo(pair.source.bindRotation), sameParent: (pair.target.parentJoint ? nameKey(pair.target.parentJoint) : null) === (pair.source.parentJoint ? nameKey(pair.source.parentJoint) : null) }));
  const targetCenter = new Vector3(), sourceCenter = new Vector3();
  for (const pair of pairs) { targetCenter.add(pair.target.bindPosition); sourceCenter.add(pair.source.bindPosition); }
  targetCenter.divideScalar(pairs.length || 1); sourceCenter.divideScalar(pairs.length || 1);
  let numerator = 0, denominator = 0;
  for (const pair of pairs) { const a = pair.source.bindPosition.clone().sub(sourceCenter), b = pair.target.bindPosition.clone().sub(targetCenter); numerator += a.dot(b); denominator += a.lengthSq(); }
  const fittedScale = denominator ? numerator / denominator : null;
  const tolerance = 1e-5, buckets = new Map(), weightMap = vertex => {
    const weights = new Map();
    for (const { joint, weight } of vertex.influences) { const key = nameKey(vertex.skin.bones[joint].name); weights.set(key, (weights.get(key) ?? 0) + weight); }
    return weights;
  };
  const bucketKey = coordinates => coordinates.join(',');
  const ignoredSourceNodes = new Set();
  for (const vertex of source.vertices) {
    const position = vertex.position.clone().multiplyScalar(scale), bucket = position.toArray().map(value => Math.floor(value / tolerance)), key = bucketKey(bucket);
    const list = buckets.get(key) ?? []; list.push({ position, weights: weightMap(vertex) }); buckets.set(key, list);
  }
  const weightErrors = [], positionErrors = [], unmatched = [];
  for (const vertex of target.vertices) {
    const bucket = vertex.position.toArray().map(value => Math.floor(value / tolerance)), weights = weightMap(vertex);
    let best = null;
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) for (const candidate of buckets.get(bucketKey([bucket[0] + x, bucket[1] + y, bucket[2] + z])) ?? []) {
      const distance = vertex.position.distanceTo(candidate.position);
      if (distance > tolerance) continue;
      let weightError = 0;
      for (const name of new Set([...weights.keys(), ...candidate.weights.keys()])) weightError = Math.max(weightError, Math.abs((weights.get(name) ?? 0) - (candidate.weights.get(name) ?? 0)));
      if (!best || weightError < best.weightError || (weightError === best.weightError && distance < best.distance)) best = { distance, weightError };
    }
    if (best) { positionErrors.push(best.distance); weightErrors.push(best.weightError); } else unmatched.push(vertex.position);
  }
  return { expectedScale: scale, coordinateSpace: 'Joint positions recovered from inverseBindMatrices and original POSITION values; no second mesh-node transform.', commonJoints: pairs.length, targetJointCount: target.skins[0].bones.length, fittedUniformScale: fittedScale, fittedTranslation: fittedScale === null ? null : targetCenter.clone().sub(sourceCenter.clone().multiplyScalar(fittedScale)).toArray(), scaledJointError: stats(points.map(point => point.scaledSourceDistance)), bindFrameAngleErrorRadians: stats(points.map(point => point.bindFrameAngleRadians)), parentMismatches: points.filter(point => !point.sameParent), bones: points, matchingGeometry: { positionTolerance: tolerance, ignoredSourceNodes: [...ignoredSourceNodes], matchedVertices: weightErrors.length, unmatchedVertices: unmatched.length, unmatchedBounds: unmatched.length ? boundsOf(unmatched) : null, matchedPositionError: stats(positionErrors), matchedWeightMaximumComponentError: stats(weightErrors), matchesWithWeightErrorAbove1eMinus5: weightErrors.filter(error => error > 1e-5).length, matchesWithWeightErrorAbove1eMinus4: weightErrors.filter(error => error > 1e-4).length, method: 'For coincident split vertices, choose the candidate with closest semantic bone weights. Clothing and body shapes differ; unmatched vertices are not binding errors and the nearest surface is not presumed to have identical weights.' }, comparisonOnly: true };
}

function compareSharedFit(target, wardrobe) {
  if (target.skins?.length !== 1 || wardrobe.skins?.length !== 1) return { passed: false, reason: 'The fitted J01 contract requires one shared skin per file; multiple skins are not silently compared through skin[0].' };
  const comparison = compareSource(target, wardrobe, 1);
  const targetSkin = target.skins[0], sourceSkin = wardrobe.skins[0];
  const targetIndices = new Map(targetSkin.bones.map((bone, index) => [nameKey(bone.name), index]));
  const missingBones = sourceSkin.bones.filter(bone => !targetIndices.has(nameKey(bone.name))).map(bone => bone.name);
  const sameFitSignature = Boolean(target.report.metadata.fitBind && target.report.metadata.fitBind === wardrobe.report.metadata.fitBind);
  if (missingBones.length) return { ...comparison, sameFitSignature, missingBones, passed: false };
  const matrices = sourceSkin.bones.map((bone, index) => targetSkin.recovered[targetIndices.get(nameKey(bone.name))].clone().multiply(sourceSkin.inverses[index]));
  const transferErrors = wardrobe.vertices.map(vertex => skinPoint(vertex.position, vertex.influences, matrices, true).distanceTo(vertex.position));
  const inverseMatrixDifference = Math.max(...sourceSkin.bones.map((bone, index) => maxMatrixDifference(targetSkin.inverses[targetIndices.get(nameKey(bone.name))], sourceSkin.inverses[index])));
  const tolerance = 1e-4;
  return {
    ...comparison, comparisonOnly: false, sameFitSignature, missingBones,
    maximumInverseBindMatrixElementDifference: inverseMatrixDifference,
    wardrobeBoundToPlayerBindPose: { error: stats(transferErrors), tolerance, meaning: 'Apply the player recovered bind joints to wardrobe vertices using the wardrobe own inverseBindMatrices and normalized weights. This measures the actual effect of sharing the skeleton.' },
    toleranceMeaning: '1e-4 model units for recovered joint/vertex distance; 1e-4 radians for bind-frame orientation. This is a numerical compatibility check, not a visual fit tolerance.',
    passed: sameFitSignature && comparison.commonJoints === targetSkin.bones.length && comparison.commonJoints === sourceSkin.bones.length && !comparison.parentMismatches.length && comparison.scaledJointError.max <= tolerance && comparison.bindFrameAngleErrorRadians.max <= tolerance && Math.max(...transferErrors) <= tolerance,
  };
}

async function auditMotion(target) {
  const path = resolve(root, 'public'+LOCAL_PLAYER.locomotionUrl);
  try {
    const bytes = await readFile(path), { document, binary } = decodeGlb(bytes), { accessor } = readers(document, binary);
    const scene = document.scenes[document.scene ?? 0], metadata = scene?.extras ?? {};
    const names = new Set(target.skins?.flatMap(skin => skin.bones.map(bone => bone.name)) ?? []);
    const animatedBones = new Set();
    const clips = (document.animations ?? []).map(animation => {
      for (const channel of animation.channels) animatedBones.add(document.nodes[channel.target.node].name);
      return { name: animation.name, duration: Math.max(...animation.samplers.map(sampler => accessor(sampler.input).at(-1)[0])), channels: animation.channels.length };
    });
    const unknownBones = [...animatedBones].filter(name => !names.has(name));
    const sameFitSignature = Boolean(target.report.metadata?.fitBind && target.report.metadata.fitBind === metadata.fitBind);
    const gait = metadata.j01Gait;
    const fittedGait = Boolean(gait?.neutral && gait.support && gait.walkSpeed > 0 && gait.runSpeed > 0 && gait.worldScale > 0);
    const requiredClips = ['stand', 'walk', 'run'].map(mode => ({mode, name: gait?.clips?.[mode]?.name}));
    const matchingClips = requiredClips.every(({mode, name}) => typeof name === 'string' &&
      clips.some(clip => clip.name === name && (mode === 'stand' || clip.duration > 0)));
    return {
      file: relative(root, path), sha256: createHash('sha256').update(bytes).digest('hex'),
      fitBind: metadata.fitBind ?? null, sameFitSignature, animatedBones: animatedBones.size, unknownBones, clips, fittedGait, requiredClips,
      passed: sameFitSignature && !unknownBones.length && fittedGait && matchingClips,
      scope: 'The same signature-and-bone compatibility used by the formal player loader. Does not certify walking contacts or procedural retargeting.',
    };
  } catch (error) { return { passed: false, error: error.message }; }
}

const assets = [];
for (const path of paths) {
  try { assets.push(await audit(path)); }
  catch (error) { assets.push({ report: { file: relative(root, path), passed: false, errors: [error.message], warnings: [], fatal: true } }); }
}
const sharedFit = options.wearables ? assets.slice(0, 2).every(asset => asset.skins?.[0] && asset.vertices?.length)
  ? compareSharedFit(assets[0], assets[1]) : { passed: false, reason: 'Player or explicitly supplied wardrobe failed to decode as a skinned asset.' }
  : { available: false, reason: 'No separate candidate wardrobe was requested; the formal model includes its authored clothes.' };
const reference = options.reference ? assets.at(-1) : null;
const originalReference = reference && [assets[0], reference].every(asset => asset.skins?.length === 1 && asset.vertices?.length) ? {
  ...compareSource(assets[0], reference, 1),
  meaning: 'An explicit geometric reference, not the fitted player. Different proportions and unmatched garment vertices are reported without requiring them to match.',
} : { available: false };
const motion = await auditMotion(assets[0]);
const requiredParts = ['face', 'hair', 'shirt-indigo', 'trousers', 'under-top', 'under-legs', 'boots'];
const missingParts = requiredParts.filter(part => !assets[0].report.parts?.some(candidate => candidate.part === part));
const identityCheck = { missingParts, jointCount: assets[0].report.skins?.[0]?.jointCount ?? 0, passed: !missingParts.length && assets[0].report.skins?.[0]?.jointCount === 50, meaning: 'The actual fitted J01 body, clothes and 50-joint rig are required.' };
const report = {
  schema: 'home-of-woods.local-character-rig-audit.v1', threeRevision: REVISION,
  passed: assets.every(asset => asset.report.passed) && (!options.wearables || sharedFit.passed) && motion.passed && identityCheck.passed,
  identityCheck, assets: assets.map(asset => asset.report), sharedFit, originalReference, motion,
  interpretation: [
    'The default input is the published J01. Candidate wardrobe and external reference inputs require explicit paths and are never substitutes for the formal player.',
    'Initial node poses may contain animation; displacement from stored bind-space POSITION is not by itself a binding fault.',
    'Ordinary mesh-node transforms are intentionally excluded from glTF skinned world positions. Three.js parity uses actual getVertexPosition followed by matrixWorld.',
    'Inverse-matrix recovery tests mathematical consistency, not whether the artist put a shoulder or knee in the right place.',
    'Opposite-side weights are inspection candidates. Inspect their part, position bounds, and affected bones; crotch bridges are not the same as the left knee following the right leg.',
    'An optional reference comparison distinguishes source proportions from the fitted J01. Do not replace fitted inverse bind matrices just because head or neck height differs.',
    'This audit does not certify visual deformation, shell closure, rigid accessories, gait contacts, or action IK. Inspect those actual motions separately.',
  ],
};
await mkdir(dirname(options.out), { recursive: true });
await writeFile(options.out, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ output: options.out, passed: report.passed, identityCheck, assets: report.assets.map(asset => ({ file: asset.file, vertices: asset.vertexCount, joints: asset.skins?.map(skin => skin.jointCount), passed: asset.passed, errors: asset.errors, warnings: asset.warnings, engineParityMax: asset.engineParity?.error?.max })), sharedFit: { passed: sharedFit.passed, commonJoints: sharedFit.commonJoints, maximumJointError: sharedFit.scaledJointError?.max, maximumBindFrameAngleRadians: sharedFit.bindFrameAngleErrorRadians?.max, maximumBindTransferVertexError: sharedFit.wardrobeBoundToPlayerBindPose?.error?.max, matchedVertices: sharedFit.matchingGeometry?.matchedVertices, maximumMatchedWeightError: sharedFit.matchingGeometry?.matchedWeightMaximumComponentError.max }, motion }, null, 2));
if (!report.passed) process.exitCode = 1;
