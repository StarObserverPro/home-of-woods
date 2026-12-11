import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { hostedJobs, planFor, reviews, ticketReviews, withoutAutomaticEvents } from '../tools/ci/plan.mjs';
import { portable } from '../tools/ci/portable-reviews.mjs';
import { sourceFiles } from '../tools/ci/source.mjs';
import { failures } from '../tools/ci/verdict.mjs';

const topics = plan => [...plan.browser.map(group => group.topic), ...plan.specialists].sort();
const cases = (plan, topic) => plan.browser.find(group => group.topic === topic)?.cases;
const workflow = name => readFileSync('.github/workflows/' + name, 'utf8');

test('documentation, mixed changes, main pushes and manual additions keep distinct scopes', () => {
  assert.equal(planFor(['README.md', 'docs/GAME_DESIGN.md']).source, false);
  const fox = planFor(['public/assets/wildlife/fox.glb', 'docs/WILDLIFE_GUIDE.md']);
  assert.ok(fox.source);
  assert.deepEqual(topics(fox), ['east-bank', 'fox']);
  assert.deepEqual(topics(planFor(['src/scene/create-scene.ts'], { event: 'push' })), []);
  const explicit = planFor(['README.md'], { extra: 'tent/material,wood-tone' });
  assert.deepEqual(cases(explicit, 'tent'), ['material']);
  assert.ok(explicit.source && explicit.transport);
  assert.throws(() => planFor([], { extra: 'tent/invalid' }));
  assert.throws(() => planFor([], { extra: 'constructor' }));
  assert.throws(() => planFor([], { extra: 'camera/framing' }));
});

test('a ticket only adds cases and a repeated request executes once', () => {
  const extra = ticketReviews('Planning\r\nCI-Review: tent/material, tent/material\r\nCI-Review: wood-tone\n');
  const plan = planFor(['tools/verification/tent-review.mjs'], { extra });
  assert.deepEqual(cases(plan, 'tent'), ['material', 'desktop', 'phone']);
  assert.deepEqual(cases(plan, 'wood-tone'), ['game']);
  const cloud = hostedJobs(plan.browser);
  assert.deepEqual(cloud.map(job => job.cases[0]), ['material', 'desktop', 'phone', 'game']);
  assert.equal(new Set(cloud.map(job => job.key)).size, cloud.length);
  assert.equal(cloud.at(-1).dist, false);
  assert.ok(topics(planFor(['sandbox/woodworking/.npmrc'])).includes('woodworking'));
});

test('east-bank smoke keeps the real crossing; mixed or missing ownership restores all business checks', () => {
  const first = planFor(['src/scene/environment-audio-synth.ts']);
  assert.deepEqual(cases(first, 'east-bank'), ['smoke']);
  assert.equal(first.transport, false);
  assert.deepEqual(cases(planFor(['src/scene/environment-audio-synth.ts'], { extra: 'east-bank' }), 'east-bank'),
    ['travel', 'haul', 'mobile']);
  const mixed = planFor(['src/scene/environment-audio-synth.ts', 'src/domain/carrying.ts']);
  assert.deepEqual(cases(mixed, 'east-bank'), ['travel', 'haul', 'mobile']);
  const unknown = planFor([], { missingBase: true });
  assert.deepEqual(topics(unknown), Object.keys(reviews).filter(topic => reviews[topic].paths.length).sort());
});

test('moving only automatic event declarations does not run every camera; changes to execution still do', () => {
  const body = '  workflow_dispatch:\njobs:\n  camera:\n    runs-on: ubuntu-24.04\n';
  const before = 'on:\n  pull_request:\n    paths:\n      - src/camera.ts\n' + body;
  const after = 'on:\n  workflow_call:\n' + body;
  assert.equal(withoutAutomaticEvents(before), withoutAutomaticEvents(after));
  assert.notEqual(withoutAutomaticEvents(before), withoutAutomaticEvents(after + '    steps: []\n'));
  const file = '.github/workflows/camera-controls.yml';
  assert.deepEqual(topics(planFor([file], { triggerOnly: [file] })), []);
  assert.deepEqual(topics(planFor([file])), ['camera']);
});

test('each topic has an executable entry, resolves its test files and keeps a manual fallback', () => {
  const main = workflow('verify.yml');
  for (const [topic, entry] of Object.entries(reviews)) {
    const original = workflow(entry.workflow);
    assert.match(original, /^  workflow_dispatch:/m);
    assert.doesNotMatch(original, /^  pull_request:/m, topic + ' would run twice');
    if (entry.execution === 'specialist') {
      assert.ok(main.includes('uses: ./.github/workflows/' + entry.workflow));
      assert.match(original, /^  workflow_call:/m);
    } else {
      for (const spec of Object.values(portable[topic].cases)) {
        assert.ok(existsSync('tools/verification/' + spec.entry + '.mjs'), spec.entry);
      }
      assert.ok(sourceFiles([topic]).length);
    }
  }
  const union = sourceFiles(Object.keys(portable));
  assert.equal(union.length, new Set(union).size);
});

test('a selected failure, cancellation, missing or skipped job cannot produce a passing verdict', () => {
  const needs = { plan: { result: 'success', outputs: { source: 'true', has_browser: 'true', specialists: '["camera"]' } },
    source: { result: 'success' }, browser: { result: 'success' }, camera: { result: 'success' },
    ground: { result: 'skipped' } };
  assert.deepEqual(failures(needs), []);
  for (const result of ['failure', 'cancelled', 'skipped']) {
    assert.ok(failures({ ...needs, source: { result } }).length);
    assert.ok(failures({ ...needs, browser: { result } }).length);
  }
  const incomplete = { ...needs };
  delete incomplete.camera;
  assert.ok(failures(incomplete).length);
  assert.ok(failures({ ...needs, plan: { result: 'failure' } }).length);
  assert.deepEqual(failures({ plan: { result: 'success', outputs: { source: 'false', has_browser: 'false', specialists: '[]' } },
    source: { result: 'skipped' } }), []);
});

test('the public CI uses hosted runners without dispatch or cancellation rights', () => {
  const main = workflow('verify.yml');
  assert.doesNotMatch(main, /self-hosted|actions:\s*write|needs\.route\b/);
  assert.match(main, /runs-on: .*inputs\.runner == 'hosted-linux' && 'ubuntu-24\.04' \|\| 'windows-2025'/);
  assert.match(main, /runs-on: .*inputs\.runner == 'hosted-windows' && 'windows-2025' \|\| 'ubuntu-24\.04'/);
});

test('core-only changes require successful source checks and no browser job', () => {
  const needs = {
    plan: { result: 'success', outputs: { source: 'true', has_browser: 'false', specialists: '[]' } },
    source: { result: 'success' },
    browser: { result: 'skipped' },
  };
  assert.deepEqual(failures(needs), []);
  assert.deepEqual(failures({ plan: needs.plan }), ['source: missing']);
  assert.deepEqual(failures({ ...needs, browser: { result: 'success' } }), ['browser: unexpected success']);
});
