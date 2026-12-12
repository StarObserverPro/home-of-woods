import assert from 'node:assert/strict';

// In these uncut camp fixtures each visible tree has exactly one colour
// representation. Shadow and reflection passes can draw the same tree again.
export function assertForestSubmission({streaming, forestView}, label) {
  const {near, full, profile, directInstances} = forestView.passes;
  for (const count of [near, full, profile, directInstances]) {
    assert.ok(Number.isInteger(count) && count >= 0, `${label}: invalid tree count`);
  }
  assert.ok(streaming.detailTrees > 0, `${label}: resident forest is populated`);
  assert.equal(forestView.ready, true, `${label}: all requested trees are ready`);
  assert.equal(streaming.sceneryInstances, directInstances, `${label}: scenery batch count matches its colour pass`);
  // At full height every visible tree can be represented by its crown profile.
  assert.ok(directInstances + full + profile > 0, `${label}: scenery is populated`);
  assert.equal(near + full + profile + directInstances, forestView.direct,
    `${label}: colour passes account for every tree in the camera view`);
}
