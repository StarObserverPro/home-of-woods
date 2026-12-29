import {readFile, readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import type {Plugin} from 'vite';
import {RUNTIME_MODELS} from '../src/content/assets.ts';
import {LOCAL_PLAYER} from '../src/content/characters.ts';

/** The development server also serves exhibits, previews and provenance files.
 * Only ship the game inventory and its notices, never the whole public tree. */
export function playerAssets():Plugin {
  return {
    name:'player-assets',
    apply:'build',
    async buildStart(){
      const root=resolve(import.meta.dirname,'../public');
      const files=new Set([
        ...RUNTIME_MODELS.map(model=>model.url.slice(1)),
        LOCAL_PLAYER.url.slice(1),LOCAL_PLAYER.locomotionUrl.slice(1),
        'assets/valley-atlas.webp',
        'third-party-notices.txt',
      ]);
      for(const [dir,filter] of [
        ['assets/entry',/\.webp$/i],
        ['assets/ui-r1/icons',/-(64|128)\.png$/i],
        ['assets/ui-r3/icons',/-(64|128)\.png$/i],
        ['assets/licenses',/./],['licenses',/./],
      ] as const){
        for(const entry of await readdir(resolve(root,dir),{withFileTypes:true})){
          if(entry.isFile()&&filter.test(entry.name))files.add(dir+'/'+entry.name);
        }
      }
      for(const fileName of files){
        this.emitFile({type:'asset',fileName,source:await readFile(resolve(root,fileName))});
      }
    },
  };
}
