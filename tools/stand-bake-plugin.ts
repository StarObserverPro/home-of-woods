import type {Plugin} from 'vite';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {buildClosedTerrain} from '../src/world/closed-terrain.ts';
import {buildApron} from '../src/world/horizon.js';
import {createTerrainSampler} from '../src/world/terrain-sampler.js';
import {makeTrees} from '../src/world/layout.ts';
import {packStandPlan,planStands} from '../src/scene/stand-plan.ts';

/** A build and its forest always share the same input modules. No committed
 * generated files or second editable terrain. Ordinary dev keeps live HMR. */
export function standBakePlugin():Plugin {
  let source:Uint8Array,fileName:string;
  return {
    name:'valley-stand-plan',
    apply:(_,env)=>env.command==='build'||(!env.isPreview&&process.env.HOW_BAKE_STANDS==='1'),
    config(){
      const terrain=buildClosedTerrain(),apron=buildApron(terrain),trees=makeTrees();
      try{
        const plan=planStands(createTerrainSampler([terrain,apron]),trees);
        source=gzipSync(new Uint8Array(packStandPlan(plan,trees)),{level:9});
      }finally{terrain.dispose();apron.dispose();}
      const hash=createHash('sha256').update(source).digest('hex').slice(0,16);
      fileName='assets/valley-stands-'+hash+'.bin';
      return {define:{__HOW_STAND_ASSET__:JSON.stringify(fileName)}};
    },
    generateBundle(){this.emitFile({type:'asset',fileName,source});},
    configureServer(server){
      server.middlewares.use('/'+fileName,(_req,res)=>{
        res.setHeader('Content-Type','application/octet-stream');res.end(source);
      });
    },
  };
}
