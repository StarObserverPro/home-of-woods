import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function failures(needs) {
  if (needs.plan.result !== 'success') return ['plan: ' + needs.plan.result];
  const plan = needs.plan.outputs;
  const required = new Set(['plan', ...JSON.parse(plan.specialists)]);
  if (plan.source === 'true') { required.add('route'); required.add('source'); }
  if (plan.has_browser === 'true') required.add('browser');
  const invalid = [];
  for (const job of required) {
    if (needs[job]?.result !== 'success') invalid.push(job + ': ' + (needs[job]?.result ?? 'missing'));
  }
  for (const [job, { result }] of Object.entries(needs)) {
    if (!required.has(job) && result !== 'skipped') invalid.push(job + ': unexpected ' + result);
  }
  return invalid;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const needs = JSON.parse(process.env.CI_NEEDS);
  const invalid = failures(needs);
  const lines = ['### Verification verdict', '', '| Job | Result |', '| --- | --- |',
    ...Object.entries(needs).map(([job, details]) => '| ' + job + ' | ' + details.result + ' |')];
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  if (invalid.length) throw Error(invalid.join(', '));
}
