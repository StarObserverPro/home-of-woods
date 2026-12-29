/** Check the actual publish directory after Vite, including loose files outside its bundle. */
import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {join,relative,resolve,sep} from 'node:path';
import {RUNTIME_MODELS} from '../src/content/assets.ts';
import {LOCAL_PLAYER} from '../src/content/characters.ts';

const dist=resolve(import.meta.dirname,'../dist');
const files=new Set();
const reviewOnly=/__HOW_(?:[A-Z_]+)__|__forestExpedition|__local-character|__scene-capture|__evidence\/|data-ui-grid-overlay|data-ui-grid-debug|\.scene-inspector|\.weather-options\b|character-inspection-solids|captureActionAt|stepReviewSimulation|captureScene|auditCampWood|setWeatherIntensity|\/sandbox\//;
for(const entry of await readdir(dist,{recursive:true,withFileTypes:true})){
  if(!entry.isFile())continue;
  const path=join(entry.parentPath,entry.name);
  const name=relative(dist,path).split(sep).join('/');
  assert.match(name,/^(?:index\.html|third-party-notices\.txt|licenses\/[^/]+\.txt|assets\/.+\.(?:bin|glb|png|webp|jpg|txt|js|css))$/i,'Unexpected production file: '+name);
  if(/\.(?:js|css|html)$/.test(name)){
    const code=await readFile(path,'utf8');
    const leak=code.match(reviewOnly)??(name.endsWith('.css')?code.match(/\.diagnostics\b/):null);
    assert.ok(!leak,'Development code in '+name+': '+leak?.[0]);
  }
  files.add(name);
}
const models=[...RUNTIME_MODELS.map(model=>model.url),LOCAL_PLAYER.url,LOCAL_PLAYER.locomotionUrl];
for(const name of ['index.html','third-party-notices.txt','assets/valley-atlas.webp',...models.map(url=>url.slice(1))]){
  assert.ok(files.has(name),'Missing player asset: '+name);
}
assert.deepEqual([...files].filter(path=>path.endsWith('.glb')).sort(),[...new Set(models.map(url=>url.slice(1)))].sort());
console.log('Production verified. One player entry, '+files.size+' files, no review endpoints or controls.');
