import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

// This is an explicit ownership list, not a blanket exemption for src/scene.
// Scene composition, input, characters, streaming and all unknown paths retain
// full business coverage. Every smoke still builds and crosses the real bridge.
const presentation = new Set([
  'src/scene/atmosphere-lite.ts',
  'src/scene/atmosphere-rules.ts',
  'src/scene/overlook-optics.ts',
  'src/scene/overlook-optics-rules.ts',
  'src/scene/ground-detail-texture.ts',
  'src/scene/ground-material.ts',
  'src/scene/ground-surface.ts',
  'src/scene/ground-rocks.ts',
  'src/scene/terrain-rocks.ts',
  'src/scene/rock-contact.ts',
  'src/scene/rock-contact-surface.ts',
  'src/scene/rock-geometry.ts',
  'src/scene/creek.ts',
  'src/scene/creek-surface.ts',
  'src/scene/creek-wet-region.ts',
  'src/scene/creek-rapids.ts',
  'src/scene/creek-foam-flow.ts',
  'src/scene/creek-foam-shape.ts',
  'src/scene/forest-crown-lod.ts',
  'src/scene/tree-shadow-range.ts',
  'src/scene/lighting/outdoor-shadows.ts',
  'src/scene/lighting/camp-shadows.ts',
  'src/scene/lighting/character-contact-shadows.ts',
  'src/scene/environment-audio.ts',
  'src/scene/environment-audio-field.ts',
  'src/scene/environment-audio-synth.ts',
  'src/scene/bell-audio.ts',
  'tests/atmosphere-lite.test.ts',
  'tests/ground-surface.test.ts',
  'tests/rock-contact.test.ts',
  'tests/rock-geometry.test.ts',
  'tests/creek-foam-flow.test.ts',
  'tests/creek-foam-shape.test.ts',
  'tests/forest-crown-lod.test.ts',
  'tests/outdoor-shadows.test.ts',
  'tests/character-contact-shadows.test.ts',
  'tests/environment-audio.test.ts',
  'tests/environment-audio-field.test.ts',
]);
const documentation = file => file.endsWith('.md') && (!file.includes('/') || file.startsWith('docs/'));
const full = (reason, files) => ({mode:'full',flows:['travel','haul','mobile'],reason,files});

export function selectEastBankChecks(files, {manual=false,diffAvailable=true}={}) {
  if(!Array.isArray(files)||files.some(file=>typeof file!=='string'||!file))return full('Invalid changed-file input; keep full coverage',[]);
  const normalized=[...new Set(files)].sort();
  if(manual)return full('Manual verification requests full business and touch coverage',normalized);
  if(!diffAvailable)return full('Changed-file comparison unavailable; keep full coverage',normalized);
  const executable=normalized.filter(file=>!documentation(file));
  if(!executable.length)return full('No executable ownership could be established; keep full coverage',normalized);
  const unclassified=executable.filter(file=>!presentation.has(file));
  if(unclassified.length)return full(`Business, integration or unclassified changes: ${unclassified.join(', ')}`,normalized);
  return {mode:'smoke',flows:['smoke'],reason:'Only explicitly registered presentation paths changed; verify real entry, construction and crossing',files:normalized};
}

export function changedFiles(base, head, cwd=process.cwd()) {
  if(!base||!head)throw new Error('Both base and head revisions are required');
  return execFileSync('git',['diff','--name-only','--no-renames','-z',base,head,'--'],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).split('\0').filter(Boolean);
}

export function makePlan({base,head,manual=false,cwd=process.cwd()}={}) {
  if(manual)return {...selectEastBankChecks([],{manual:true}),base:base??null,head:head??null};
  try{return {...selectEastBankChecks(changedFiles(base,head,cwd)),base,head};}
  catch(error){return {...selectEastBankChecks([],{diffAvailable:false}),base:base??null,head:head??null,diffError:String(error)};}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const args=process.argv.slice(2),value=name=>{const index=args.indexOf(name);return index<0?undefined:args[index+1];};
  const plan=makePlan({base:value('--base'),head:value('--head'),manual:args.includes('--manual')});
  const output=value('--output');if(output)fs.writeFileSync(output,JSON.stringify(plan,null,2)+'\n');
  if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,`mode=${plan.mode}\nflows=${JSON.stringify(plan.flows)}\n`);
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,`### East-bank checks\n\nMode: **${plan.mode}**\n\n${plan.reason}\n\nGroups: ${plan.flows.join(', ')}\n`);
  console.log(JSON.stringify(plan,null,2));
}
