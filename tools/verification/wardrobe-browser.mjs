/** Run the active wardrobe's existing formal-player review from a clean checkout. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';

const root=path.resolve(fileURLToPath(new URL('../..',import.meta.url)));
const out=path.resolve(process.env.CHARACTER_EVIDENCE_DIR ?? path.join(os.tmpdir(),'how-j01-wardrobe'));
const origin='http://127.0.0.1:5296';
assert.ok(out!==root&&!out.startsWith(root+path.sep),'Keep browser evidence outside the source tree');
await mkdir(out,{recursive:true});
let server,review,serverLog='';
const stop=()=>{review?.kill('SIGTERM');server?.kill('SIGTERM');};
process.on('SIGTERM',stop);process.on('SIGINT',stop);
try {
  server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--config','sandbox/j01-wardrobe/vite.config.mts',
    '--configLoader','runner','--host','127.0.0.1','--port','5296','--strictPort'],
    {cwd:root,env:{...process.env},stdio:['ignore','pipe','pipe']});
  for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{serverLog+=chunk;});
  let ready=false;
  for(let i=0;i<90;i++) {
    if(server.exitCode!==null)throw Error('Wardrobe server exited before readiness: '+serverLog);
    try {const response=await fetch(origin,{signal:AbortSignal.timeout(1000)});if(response.ok){ready=true;break;}}
    catch { /* Vite is still starting. */ }
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  assert.ok(ready,'The formal-player wardrobe must start from the checked-out public assets');
  review=spawn(process.execPath,['sandbox/j01-wardrobe/review.mjs'],{cwd:root,stdio:'inherit',env:{...process.env,
    J01_WARDROBE_REVIEW_URL:origin,J01_WARDROBE_REVIEW_CANDIDATE:'0',J01_WARDROBE_EVIDENCE_DIR:out}});
  const code=await new Promise((resolve,reject)=>{review.once('error',reject);review.once('exit',(code,signal)=>resolve(code??(signal?1:0)));});
  assert.equal(code,0,'The formal-player wardrobe browser review must complete');
} finally {
  stop();await writeFile(path.join(out,'server.log'),serverLog);
  process.off('SIGTERM',stop);process.off('SIGINT',stop);
}
