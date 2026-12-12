import {bakeOuterLight} from '../src/scene/outer-stands.ts';
import type {Plugin} from 'vite';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {bakeTrailLight} from './trail-light-bake.ts';
import {bakeTrailNavigation} from '../src/world/forest-expedition.ts';
import {TRAIL_RESTS} from '../src/content/trail-rest.ts';
import {buildClosedTerrain} from '../src/world/closed-terrain.ts';
import {buildApron} from '../src/world/horizon.js';
import {createTerrainSampler} from '../src/world/terrain-sampler.js';
import {makeTrees} from '../src/world/layout.ts';
import {packMountains} from '../src/scene/mountain-bake.ts';
import {packStandPlan,planStands} from '../src/scene/stand-plan.ts';

/** A build and its forest always share the same input modules. No committed
 * generated files or second editable terrain. Ordinary dev keeps live HMR. */
export function standBakePlugin():Plugin {
  const assets:{fileName:string;source:Uint8Array}[]=[];
  function bake(name:string,buffer:ArrayBuffer){
    const source=gzipSync(new Uint8Array(buffer),{level:9});
    const hash=createHash('sha256').update(source).digest('hex').slice(0,16);
    const fileName='assets/valley-'+name+'-'+hash+'.bin';
    assets.push({fileName,source});
    return fileName;
  }
  return {
    name:'valley-stand-plan',
    apply:(_,env)=>env.command==='build'||(!env.isPreview&&process.env.HOW_BAKE_STANDS==='1'),
    config(){
      assets.length=0;
      const terrain=buildClosedTerrain(),apron=buildApron(terrain),trees=makeTrees();
      try{
        const sample=createTerrainSampler([terrain,apron]),plan=planStands(sample,trees);
        plan.light=bakeOuterLight(plan,sample);
        const routes=[...new Set(TRAIL_RESTS.map(s=>s.mapId))];
        return {define:{
          __HOW_STAND_ASSET__:JSON.stringify(bake('stands',packStandPlan(plan,trees))),
          __HOW_RIDGE_ASSET__:JSON.stringify(bake('ridges',packMountains())),
          __HOW_TRAIL_LIGHT__:JSON.stringify(Object.fromEntries(routes
            .map(id=>[id,bake('light-'+id,bakeTrailLight(id))]))),
          __HOW_TRAIL_ASSETS__:JSON.stringify(Object.fromEntries(routes
            .map(id=>[id,bake('trail-'+id,bakeTrailNavigation(id))]))),
        }};
      }finally{terrain.dispose();apron.dispose();}
    },
    generateBundle(){for(const asset of assets)this.emitFile({type:'asset',...asset});},
    configureServer(server){
      for(const {fileName,source} of assets)server.middlewares.use('/'+fileName,(_req,res)=>{
        res.setHeader('Content-Type','application/octet-stream');res.end(source);
      });
    },
  };
}
