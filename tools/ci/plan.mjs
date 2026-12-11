import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import { changedFiles, selectEastBankChecks } from '../verification/east-bank-plan.mjs';
import { portable } from './portable-reviews.mjs';

export const reviews = JSON.parse(readFileSync(new URL('./reviews.json', import.meta.url)));
const documentation = file => file === '.github/pull_request_template.md' ||
  (file.endsWith('.md') && (!file.includes('/') || file.startsWith('docs/')));

// During migration a change confined to the two automatic event declarations
// moves scheduling into this plan. Changes to commands, manual inputs or
// permissions still select the workflow's own topic.
export function withoutAutomaticEvents(yaml) {
  return yaml.replace(/^  (?:pull_request|workflow_call):[^\n]*\n(?:    [^\n]*\n)*/gm, '');
}

export function planFor(files, { event = 'pull_request', extra = '', triggerOnly = [], missingBase = false } = {}) {
  const selected = new Map();
  const specialists = new Set();
  const reasons = {};
  function include(topic, requestedCase, reason) {
    const description = reviews[topic];
    if (!Object.hasOwn(reviews, topic)) throw Error('Unknown review: ' + topic);
    (reasons[topic] ??= []).push(reason);
    if (description.execution === 'specialist') {
      if (requestedCase) throw Error('Select the complete specialist review: ' + topic);
      specialists.add(topic);
      return;
    }
    const cases = portable[topic].cases;
    if (requestedCase && !Object.hasOwn(cases, requestedCase)) throw Error('Unknown case: ' + topic + '/' + requestedCase);
    let required = requestedCase ? [requestedCase] : Object.keys(cases);
    if (topic === 'east-bank' && !requestedCase) {
      required = selectEastBankChecks(files, { manual: reason === 'requested', diffAvailable: !missingBase }).flows;
    }
    const previous = selected.get(topic) ?? new Set();
    required.forEach(name => previous.add(name));
    selected.set(topic, previous);
  }
  if (event === 'pull_request' || event === 'workflow_dispatch') {
    for (const [topic, rule] of Object.entries(reviews)) {
      const workflow = '.github/workflows/' + rule.workflow;
      const hit = files.find(file => rule.paths.some(pattern => posix.matchesGlob(file, pattern)) ||
        (file === workflow && !triggerOnly.includes(file) && rule.paths.length));
      if (hit || (missingBase && rule.paths.length)) include(topic, null, hit ?? 'comparison unavailable');
    }
  }
  for (const token of new Set(extra.trim().split(/[\s,]+/).filter(Boolean))) {
    const [topic, name, ...rest] = token.split('/');
    if (rest.length || name === '') throw Error('Use topic or topic/case: ' + token);
    include(topic, name, 'requested');
  }
  const browser = [...selected].map(([topic, cases]) => {
    const names = [...cases];
    const evidence = !['navigation', 'east-bank'].includes(topic) || reasons[topic].includes('requested');
    return { topic, cases: names, evidence, dist: names.some(name => portable[topic].cases[name].dist),
      minutes: 12 + names.reduce((n, name) => n + portable[topic].cases[name].minutes, 0) };
  });
  const docsOnly = files.length > 0 && files.every(documentation) && !missingBase;
  const source = !docsOnly || browser.length > 0 || specialists.size > 0;
  return { source, docsOnly, browser, specialists: [...specialists], reasons, transport: browser.some(group => group.dist) };
}

export function readChanges(base, head) {
  try {
    const files = changedFiles(base, head);
    const triggerOnly = files.filter(file => {
      if (!file.startsWith('.github/workflows/')) return false;
      try {
        const show = ref => execFileSync('git', ['show', ref + ':' + file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        return withoutAutomaticEvents(show(base)) === withoutAutomaticEvents(show(head));
      } catch { return false; }
    });
    return { files, triggerOnly, missingBase: false };
  } catch { return { files: [], triggerOnly: [], missingBase: true }; }
}

export function ticketReviews(body = '') {
  return [...body.matchAll(/^CI-Review:[ \t]*([^\r\n]*)$/gim)].map(match => match[1]).join(',');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const event = env.GITHUB_EVENT_NAME || 'pull_request';
  const payload = env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH)) : {};
  const head = env.GITHUB_SHA || 'HEAD';
  let base = env.CI_BASE || process.argv[2];
  if (env.CI_BASE && event === 'workflow_dispatch' && !/^[0-9a-f]{40}$/i.test(env.CI_BASE)) {
    throw Error('A manual comparison base must be a complete commit SHA');
  }
  if (!base && event === 'workflow_dispatch') {
    const main = payload.repository.default_branch;
    if (env.GITHUB_REF_NAME === main) base = head + '^';
    else {
      try { base = execFileSync('git', ['merge-base', head, 'refs/remotes/origin/' + main], { encoding: 'utf8' }).trim(); }
      catch { /* A missing merge base is handled conservatively below. */ }
    }
  }
  const changes = readChanges(base, head);
  const extra = [ticketReviews(payload.pull_request?.body ?? ''), env.CI_EXTRA || process.argv[3]].filter(Boolean).join(',');
  const plan = planFor(changes.files, { ...changes, event, extra });
  console.log(JSON.stringify({ head, base, missingBase: changes.missingBase, ...plan }, null, 2));
  if (env.GITHUB_OUTPUT) {
    const outputs = { source: plan.source, browser: plan.browser, specialists: plan.specialists, transport: plan.transport,
      topics: plan.browser.map(group => group.topic), has_browser: !!plan.browser.length };
    for (const [key, value] of Object.entries(outputs)) appendFileSync(env.GITHUB_OUTPUT, key + '=' + JSON.stringify(value) + '\n');
  }
  if (env.GITHUB_STEP_SUMMARY) {
    const lines = ['### Verification plan', '', 'Revision: ' + head, 'Changed paths: ' +
      (changes.missingBase ? 'base unavailable; conservative scope' : changes.files.length),
      'Source and build: ' + (plan.source ? 'required' : 'documentation only'),
      'Production build handoff: ' + (plan.transport ? 'requested by a browser case' : 'none'), ''];
    for (const group of plan.browser) lines.push('- ' + group.topic + ' — ' + group.cases.join(', '));
    for (const topic of plan.specialists) lines.push('- ' + topic + ' — specialist workflow');
    appendFileSync(env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  }
  if (!changes.missingBase && changes.files.length) execFileSync('git', ['diff', '--check', base, head, '--'], { stdio: 'inherit' });
}
