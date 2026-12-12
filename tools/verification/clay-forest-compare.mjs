/** Pair actual-game captures; matching cameras are a prerequisite, not visual approval. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const [baselineDir, candidateDir, output] = process.argv.slice(2);
assert.ok(baselineDir && candidateDir && output, 'Usage: node clay-forest-compare.mjs BASELINE CANDIDATE OUTPUT.json');
const [baseline, candidate] = await Promise.all([baselineDir, candidateDir].map(async dir =>
  JSON.parse(await fs.readFile(path.join(dir, 'report.json'), 'utf8'))));
for (const report of [baseline, candidate]) {
  assert.equal(report.status, 'passed-automated', 'Both capture flows must complete');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []);
  assert.ok(report.frames.length > 0, 'Each capture flow must contain frames');
}
assert.deepEqual(candidate.inputs, baseline.inputs, 'Both revisions must consume the same capture contract');
assert.equal(candidate.suite, baseline.suite);
const baseFrames = new Map(baseline.frames.map(frame => [frame.name, frame]));
assert.equal(baseFrames.size, baseline.frames.length, 'Baseline frame names must be unique');
assert.deepEqual(candidate.frames.map(frame => frame.name).sort(), [...baseFrames.keys()].sort());

function difference(left, right, label) {
  const a = Array.isArray(left) ? left : [left], b = Array.isArray(right) ? right : [right];
  assert.equal(a.length, b.length, label);
  assert.ok(a.every(Number.isFinite) && b.every(Number.isFinite), label + ' must be finite');
  return Math.max(...a.map((value, index) => Math.abs(value - b[index])));
}
const pairs = candidate.frames.map(after => {
  const before = baseFrames.get(after.name), name = after.name;
  // Compare raw states within a format. Across the weather change, both
  // schedules are validated at capture and every common world field is hashed.
  assert.match(before.fixture.sha256, /^[0-9a-f]{64}$/);
  assert.equal(after.fixture.sha256, before.fixture.sha256, name + ': frozen world');
  if (Object.hasOwn(before.fixture.schedule, 'seed') === Object.hasOwn(after.fixture.schedule, 'seed'))
    assert.equal(after.worldSha256, before.worldSha256, name + ': worldSha256');
  for (const field of ['seed', 'gameTime', 'viewport', 'dpr', 'modes', 'preset'])
    assert.deepEqual(after[field], before[field], name + ': ' + field);
  assert.deepEqual(after.appearance, before.appearance, name + ': lighting and weather');
  assert.deepEqual(after.model, before.model, name + ': character model');
  const positionDelta = Math.max(...['position', 'target'].map(field =>
    difference(after.camera[field], before.camera[field], name + ': ' + field)));
  const lensDelta = Math.max(...['yaw', 'elevation', 'zoom', 'fov', 'aspect'].map(field =>
    difference(after.camera[field], before.camera[field], name + ': ' + field)));
  // Only ordinary follow may retain a tiny smoothing remainder. Bookmarks use
  // direct authored poses and must agree to arithmetic precision.
  const positionTolerance = name.includes('default-follow') ? 1e-4 : 1e-7;
  assert.ok(positionDelta <= positionTolerance, `${name}: position/target delta ${positionDelta}`);
  assert.ok(lensDelta <= 1e-7, `${name}: lens/angle delta ${lensDelta}`);
  return {name, worldSha256: after.worldSha256, baselineWorldSha256: before.worldSha256,
    baselineFixture: before.fixture, candidateFixture: after.fixture, viewport: after.viewport,
    exactCameraPose: positionDelta === 0 && lensDelta === 0,
    maximumPositionTargetDelta: positionDelta, maximumLensAngleDelta: lensDelta,
    positionTolerance, camera: after.camera,
    drawCalls: {baseline: before.drawCalls, candidate: after.drawCalls},
    triangles: {baseline: before.triangles, candidate: after.triangles},
    understory: {baseline: before.understory, candidate: after.understory},
    forestView: {baseline: before.forestView, candidate: after.forestView},
    streaming: {baseline: before.streaming, candidate: after.streaming},
    gpu: {baseline: before.gpu, candidate: after.gpu},
    pngSha256: {baseline: before.pngSha256, candidate: after.pngSha256}};
});
await fs.mkdir(path.dirname(path.resolve(output)), {recursive: true});
await fs.writeFile(output, JSON.stringify({status: 'paired', visualAcceptance: 'pending-image-review',
  limitation: 'Submission counts from software WebGL are not physical GPU timing. Matching inputs do not establish visual quality.',
  baselineRevision: baseline.sourceRevision, candidateRevision: candidate.sourceRevision,
  suite: candidate.suite, pairs}, null, 2));
console.log(JSON.stringify({status: 'paired', suite: candidate.suite, pairs: pairs.length}));
