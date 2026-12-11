import { execFileSync } from 'node:child_process';
import { globSync, readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { portable } from './portable-reviews.mjs';

const scripts = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url))).scripts;

export function sourceFiles(topics) {
  const patterns = new Set();
  const scriptsToRun = new Set(['test:prototype']);
  for (const topic of topics) {
    const rule = portable[topic];
    for (const script of rule.testScripts ?? []) scriptsToRun.add(script);
    for (const name of rule.tests ?? []) patterns.add('tests/' + name + '.test.ts');
    for (const pattern of rule.filePatterns ?? []) patterns.add(pattern);
  }
  for (const script of scriptsToRun) {
    const command = scripts[script];
    if (!/^node --test (?:--test-concurrency=\d+ )?(?:tests\/[\w.*-]+(?: |$))+$/.test(command)) {
      throw Error('Review the native test command before combining it: ' + script);
    }
    command.split(' ').filter(arg => arg.startsWith('tests/')).forEach(file => patterns.add(file));
  }
  const files = new Set();
  for (const pattern of patterns) {
    const matches = globSync(pattern);
    if (!matches.length) throw Error('Empty test selector: ' + pattern);
    matches.forEach(file => files.add(file.replaceAll('\\', '/')));
  }
  return [...files].sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const topics = process.env.CI_TOPICS ? JSON.parse(process.env.CI_TOPICS) : process.argv.slice(2);
  if (topics.some(topic => !Object.hasOwn(portable, topic))) throw Error('Unknown source topic');
  const run = (...args) => execFileSync(process.execPath, args, { stdio: 'inherit' });
  run('tools/verify-assets.mjs');
  if (topics.some(topic => portable[topic].ui)) run('tools/verify-ui-contract.mjs');
  if (topics.some(topic => portable[topic].cabinAssets)) run('tools/verify-cabin-assets.mjs');
  if (topics.includes('character')) {
    for (const asset of ['j01.glb', 'j01-locomotion.glb']) {
      if (!statSync('public/assets/characters/' + asset).size) throw Error('Empty player asset: ' + asset);
    }
    run('node_modules/typescript/bin/tsc', '--noEmit', '-p', 'sandbox/j01-wardrobe/tsconfig.json');
    run('--check', 'tools/verification/local-character-rig-audit.mjs');
  }
  for (const entry of new Set(topics.flatMap(topic => Object.values(portable[topic].cases).map(check => check.entry)))) {
    run('--check', 'tools/verification/' + entry + '.mjs');
  }
  const files = sourceFiles(topics);
  console.log('Running ' + files.length + ' distinct native test files');
  run('--test', '--test-concurrency=4', ...files);
}
