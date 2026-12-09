import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { LOCAL_PLAYER } from '../../src/content/characters.ts';

async function readAsset(url) {
  const bytes = await readFile(new URL('../../public' + url, import.meta.url));
  const document = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  return { url, sha256: createHash('sha256').update(bytes).digest('hex'),
    metadata: document.scenes[document.scene ?? 0].extras };
}
const [model, motion] = await Promise.all([readAsset(LOCAL_PLAYER.url), readAsset(LOCAL_PLAYER.locomotionUrl)]);
assert.ok(model.metadata.fitBind);
assert.equal(model.metadata.fitBind, motion.metadata.fitBind);
export const publishedPlayerReference = {
  model: 'J01 林工', asset: model.url, motion: motion.url, fitBind: model.metadata.fitBind,
  assets: [model, motion].map(({ url, sha256 }) => ({ url, sha256 })),
  clips: Object.fromEntries(['stand', 'walk', 'run'].map(mode => [mode, motion.metadata.j01Gait.clips[mode].name])),
  worldScale: motion.metadata.j01Gait.worldScale,
};
export function assertPublishedPlayer(state, { candidate } = {}) {
  for (const key of ['model', 'asset', 'motion', 'fitBind']) assert.equal(state[key], publishedPlayerReference[key], key);
  assert.deepEqual(state.clips, publishedPlayerReference.clips, 'Use the matching published stand/walk/run clips');
  assert.ok(state.localPlayer?.stride, 'The formal J01 owner must have native locomotion');
  assert.ok(Math.abs(state.worldScale - publishedPlayerReference.worldScale) < 1e-8, 'Preserve the published world scale');
  assert.equal(state.joints, 50, 'Preserve the authored skeleton');
  if (candidate !== undefined) assert.equal(state.candidate, candidate, 'Candidate garments remain explicit');
  return state;
}
export async function waitForPublishedPlayer(page, options) {
  await page.waitForFunction(() => document.querySelector('main')?.dataset.failure || window.wardrobePreview?.stats().samples > 0);
  const failure = await page.locator('main').getAttribute('data-failure');
  if (failure) throw new Error(failure);
  return assertPublishedPlayer(await page.evaluate(() => window.wardrobePreview.stats()), options);
}
