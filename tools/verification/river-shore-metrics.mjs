// Measure the actual bed/water intersection before presentation tessellation.
// node --experimental-strip-types tools/verification/river-shore-metrics.mjs --out /tmp/river-shore.json --actor-report /tmp/creek/report.json
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {buildClosedTerrain} from '../../src/world/closed-terrain.ts';
import {buildApron} from '../../src/world/horizon.js';
import {createRiverWaterDomain, riverWaterEdgeKey} from '../../src/world/river-water.ts';
import {LOCAL_PLAYER} from '../../src/content/characters.ts';

const root=fileURLToPath(new URL('../../',import.meta.url));
const option=name=>{const i=process.argv.indexOf(name);return i<0?null:process.argv[i+1];};
const ground=buildClosedTerrain(),apron=buildApron(ground),domain=createRiverWaterDomain(ground,apron);
const key=p=>`${Math.round(p.x*1e5)}:${Math.round(p.z*1e5)}`;
const length=(a,b)=>Math.hypot(b.x-a.x,b.z-a.z);
const quantiles=values=>{
  const sorted=[...values].sort((a,b)=>a-b),at=q=>sorted[Math.min(sorted.length-1,Math.floor(sorted.length*q))]??null;
  return {count:sorted.length,min:at(0),p10:at(.1),median:at(.5),p90:at(.9),max:at(1)};
};
try{
  const edges=new Map();
  for(const triangle of domain.triangles)for(let j=0;j<3;j++){
    const a=triangle.points[j],b=triangle.points[(j+1)%3],id=riverWaterEdgeKey(a,b),old=edges.get(id);
    if(old)old.count++;else edges.set(id,{a,b,count:1});
  }
  const boundary=[...edges.values()].filter(edge=>edge.count===1);
  const coast=boundary.filter(edge=>edge.a.depth+edge.b.depth<1e-6);
  const window={minZ:30,maxZ:80},inWindow=p=>p.z>=window.minZ&&p.z<=window.maxZ;
  const measured=coast.filter(edge=>inWindow(edge.a)&&inWindow(edge.b));
  const nodes=new Map();
  for(const edge of coast)for(const [p,q] of [[edge.a,edge.b],[edge.b,edge.a]]){
    const id=key(p),node=nodes.get(id)??{p,links:[]};node.links.push(q);nodes.set(id,node);
  }
  const corners=[];
  for(const {p,links} of nodes.values()){
    if(links.length!==2||!inWindow(p))continue;
    const [a,b]=links,la=length(a,p),lb=length(b,p);if(Math.min(la,lb)<.01)continue;
    const cosine=-((a.x-p.x)*(b.x-p.x)+(a.z-p.z)*(b.z-p.z))/(la*lb);
    corners.push({x:p.x,z:p.z,degrees:Math.acos(Math.max(-1,Math.min(1,cosine)))*180/Math.PI});
  }
  const wetOpen=boundary.filter(edge=>edge.a.depth+edge.b.depth>1e-6&&
    Math.min(edge.a.z,edge.b.z)>-719.99&&Math.max(edge.a.z,edge.b.z)<719.99);
  assert.ok(measured.length>100,'The near-shore sample must cover a substantial actual contour');
  const actorPath=option('--actor-report');
  const actor=actorPath?JSON.parse(await fs.readFile(actorPath,'utf8')).actorReference:null;
  if(actor){
    assert.ok(Number.isFinite(actor.heightWorldUnits)&&actor.heightWorldUnits>0&&actor.assets?.length,
      'Use a finite measured model height, not an assumed metre scale');
    assert.equal(actor.runtimeModel,'J01 林工','Shoreline ratios use the formal player reference');
    assert.equal(actor.asset,'public'+LOCAL_PLAYER.url,'Shoreline ratios use the published player asset');
    for(const file of [actor.asset,'public'+LOCAL_PLAYER.locomotionUrl])
      assert.ok(actor.assets.some(asset=>asset.file===file&&asset.bytes>0&&/^[a-f0-9]{64}$/.test(asset.sha256)),
        file+': the measurement records the actual asset bytes');
  }
  const lengths=measured.map(edge=>length(edge.a,edge.b));
  const result={
    sourceRevision:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
    definition:'Native intersections between the existing rendered terrain/apron triangles and the shared water level, before water subdivision. Segment length is not a lateral noise amplitude.',
    window,domain:domain.stats,shoreLengthWorldUnits:quantiles(lengths),
    cornerDeflectionDegrees:{...quantiles(corners.map(p=>p.degrees)),over2:corners.filter(p=>p.degrees>2).length,
      over5:corners.filter(p=>p.degrees>5).length,over10:corners.filter(p=>p.degrees>10).length},
    actorReference:actor?{assetId:actor.assetId,asset:actor.asset,runtimeModel:actor.runtimeModel,assets:actor.assets,
      pose:actor.pose,worldScale:actor.worldScale,heightWorldUnits:actor.heightWorldUnits}:null,
    lengthAsCharacterHeight:actor?quantiles(lengths.map(v=>v/actor.heightWorldUnits)):null,
    openWetEdges:{count:wetOpen.length,overOneMilligameUnit:wetOpen.filter(edge=>length(edge.a,edge.b)>.001).length,
      maximumLength:Math.max(0,...wetOpen.map(edge=>length(edge.a,edge.b)))},
    limits:['World units are not asserted to be metres.','Very short segments can result from a water plane crossing close to an existing terrain vertex; they are not authored micro-notches.',
      'This measures one fixed near-river window. The actual game images determine whether its silhouette reads well at the player camera.'],
  };
  const out=option('--out');if(out){await fs.mkdir(path.dirname(path.resolve(out)),{recursive:true});await fs.writeFile(out,JSON.stringify(result,null,2)+'\n');}
  console.log(JSON.stringify(result,null,2));
}finally{ground.dispose();apron.dispose();}
