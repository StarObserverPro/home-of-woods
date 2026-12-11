import { execFileSync, execSync } from 'node:child_process';
import { planFor, readChanges } from './plan.mjs';

// The caller picks a trusted checkout. Never fetch, push or dispatch a job here.
const [reference = 'origin/main', ...extra] = process.argv.slice(2);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const base = git('merge-base', '--', reference, 'HEAD').trim();
const committed = readChanges(base, 'HEAD');
if (committed.missingBase) throw Error('Cannot read the local branch diff against ' + reference);

// Include work in progress even when HEAD is still on the base commit.
const dirty = new Set([
  ...git('diff', '--name-only', '--no-renames', '-z', 'HEAD', '--').split('\0'),
  ...git('ls-files', '--others', '--exclude-standard', '-z').split('\0'),
].filter(Boolean));
const files = [...new Set([...committed.files, ...dirty])];
const plan = planFor(files, {
  extra: extra.join(','),
  triggerOnly: committed.triggerOnly.filter(file => !dirty.has(file)),
});

console.log('Local verification against ' + base + ' (' + dirty.size + ' uncommitted paths)');
for (const group of plan.browser) console.log(group.topic + ': ' + group.cases.join(', '));
if (plan.specialists.length) console.log('Specialist workflows on GitHub: ' + plan.specialists.join(', '));
execFileSync('git', ['diff', '--check', base, '--'], { stdio: 'inherit' });
if (plan.source) {
  const run = (...args) => execFileSync(process.execPath, args, { stdio: 'inherit' });
  run('tools/ci/source.mjs', ...plan.browser.map(group => group.topic));
  execSync('npm run build', { stdio: 'inherit' });
  process.env.HOW_CI_RECORDINGS ??= '0';
  for (const group of plan.browser) run('tools/ci/browser.mjs', group.topic, ...group.cases);
}
