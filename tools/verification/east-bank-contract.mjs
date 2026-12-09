import assert from 'node:assert/strict';

export const CASE_FRAMES = Object.freeze({
  'bridge-crossing': ['desktop-bridge-unbuilt', 'desktop-bridge-built', 'desktop-on-bridge', 'desktop-east-bank'],
  'east-gathering': ['desktop-east-gathered'],
  'haul-and-reload': ['desktop-east-carrying', 'desktop-hauling-over-bridge', 'desktop-home-partial-delivery'],
  'mobile-portrait': ['mobile-390-bridge-unbuilt', 'mobile-390-bridge-built'],
  'mobile-landscape': ['mobile-844-bridge-unbuilt', 'mobile-844-bridge-built'],
  'camp-entry': ['expanded-camp'],
});
export const CASE_CHECKPOINTS = Object.freeze({
  'bridge-crossing': ['construction', 'crossing'],
  'east-gathering': ['gathering'],
  'haul-and-reload': ['partial-delivery', 'save-committed', 'reload-restored'],
  'mobile-portrait': ['construction', 'touch-construction'],
  'mobile-landscape': ['construction', 'touch-construction'],
  'camp-entry': ['camp-entry'],
});
const all = ['bridge-crossing', 'east-gathering', 'haul-and-reload', 'mobile-portrait', 'mobile-landscape'];
export const FLOW_CASES = Object.freeze(Object.fromEntries(Object.entries({
  smoke: ['bridge-crossing'],
  travel: ['bridge-crossing', 'east-gathering'],
  haul: ['haul-and-reload'],
  mobile: ['mobile-portrait', 'mobile-landscape'],
  'haul-mobile': ['haul-and-reload', 'mobile-portrait', 'mobile-landscape'],
  all,
  legacy: ['camp-entry', ...all],
}).map(([flow, cases]) => [flow, Object.freeze(cases)])));

export function casesForFlow(flow) {
  assert.ok(Object.hasOwn(FLOW_CASES, flow), `Unknown east-bank flow: ${flow}`);
  return FLOW_CASES[flow];
}
export const coverage = Object.freeze(Object.fromEntries(Object.entries(FLOW_CASES).map(([flow, caseIds]) => {
  const frameIds = Object.freeze(caseIds.flatMap(id => CASE_FRAMES[id]));
  return [flow, Object.freeze({caseIds, frameIds, caseCount: caseIds.length, frames: frameIds.length})];
})));

export function assertCoverage(flow, evidence) {
  const expected = coverage[flow];
  casesForFlow(flow);
  assert.deepEqual(evidence.cases.map(value => value.id).sort(), [...expected.caseIds].sort(), 'Every selected case has a result');
  for (const value of evidence.cases) {
    assert.equal(value.status, 'passed', `${value.id}: ${value.failure?.message ?? value.status}`);
    assert.deepEqual(value.frames.map(frame => frame.name).sort(), [...CASE_FRAMES[value.id]].sort(), `${value.id}: required capture identities`);
    assert.deepEqual([...value.checkpoints].sort(), [...CASE_CHECKPOINTS[value.id]].sort(), `${value.id}: required behavioral checkpoints`);
  }
  assert.deepEqual(evidence.frames.map(frame => frame.name).sort(), [...expected.frameIds].sort(), 'Required captures are present exactly once');
}
