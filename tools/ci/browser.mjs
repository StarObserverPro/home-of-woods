import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { portable } from './portable-reviews.mjs';

const [topic, ...requested] = process.env.CI_TOPIC
  ? [process.env.CI_TOPIC, ...JSON.parse(process.env.CI_CASES)]
  : process.argv.slice(2);
if (!Object.hasOwn(portable, topic)) throw Error('Unknown portable topic: ' + topic);
const available = portable[topic].cases;
const cases = requested.length ? [...new Set(requested)] : Object.keys(available);
if (cases.some(name => !Object.hasOwn(available, name))) throw Error('Unknown case for ' + topic);
const folder = process.env.HOW_CI_EVIDENCE || mkdtempSync(path.join(os.tmpdir(), 'how-ci-'));
// Most original reviews let Playwright select its paired headless shell. A
// full Chrome executable is only required by the two legacy clothing probes.
const executable = process.env.HOW_BROWSER_EXECUTABLE;
console.log('Browser evidence: ' + folder);
const summary = [];
for (const name of cases) {
  const rule = available[name];
  const out = path.join(path.resolve(folder), topic, name);
  mkdirSync(out, { recursive: true });
  const env = { ...process.env, ...rule.env, [rule.output]: out,
    J01_SURFACE_ASSET: path.resolve('public/assets/characters/j01.glb') };
  if (executable) Object.assign(env, { CHROMIUM_EXECUTABLE: executable, BROWSER_PATH: executable });
  else if (topic === 'character' && ['surfaces', 'materials'].includes(name)) env.HOW_BROWSER_EXECUTABLE = chromium.executablePath();
  const start = Date.now();
  const run = (...args) => {
    const budget = Math.max(1, rule.minutes * 60000 - (Date.now() - start));
    const result = spawnSync(process.execPath, args, { env, stdio: 'inherit', timeout: budget });
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error('Exit ' + (result.status ?? result.signal) + ': ' + args[0]);
  };
  console.log('Running ' + topic + '/' + name);
  try {
    if (topic === 'cabin' && name === 'desktop') run('sandbox/cabin-interior/review-character.mjs');
    run('tools/verification/' + rule.entry + '.mjs', ...(rule.args ?? []));
    if (topic === 'creek') {
      run('tools/verification/river-shore-metrics.mjs', '--out', path.join(out, 'shore-metrics.json'),
        '--actor-report', path.join(out, 'report.json'));
    }
    summary.push('- ' + topic + '/' + name + ' passed');
  } catch (error) {
    console.error(error);
    summary.push('- ' + topic + '/' + name + ' failed');
    process.exitCode = 1;
  }
}
console.log(summary.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
