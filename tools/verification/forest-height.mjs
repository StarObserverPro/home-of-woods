// Offline comparison of generated geometry, not camera pixels. Run with
// node tools/verification/forest-height.mjs [other trusted checkout]
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=process.argv[2]??resolve(import.meta.dirname,'../..');
const source=path=>import(pathToFileURL(resolve(root,'src',path)).href);
const {buildClosedTerrain}=await source('world/closed-terrain.ts');
const {buildApron}=await source('world/horizon.js');
const {createTerrainSampler}=await source('world/terrain-sampler.js');
const {makeTrees}=await source('world/layout.ts');
const {planStands}=await source('scene/stand-plan.ts');
const {StandMeshData,addStandTree,addFringeCrown,addStandGrove}=await source('scene/outer-stand-geometry.ts');

const terrain=buildClosedTerrain(),apron=buildApron(terrain);
const sample=createTerrainSampler([terrain,apron]);
const plan=planStands(sample,makeTrees());
const roots=createHash('sha256');
const round=n=>Math.round(n*1000)/1000;
const points=[];
for(const [layer,entries] of Object.entries(plan)){
  for(const p of entries){
    const mesh=new StandMeshData();
    const seed=layer==='groups'?addStandGrove(mesh,p,p.groveRadius,sample):
      layer==='leaders'?addStandTree(mesh,p):addFringeCrown(mesh,p);
    roots.update(JSON.stringify([layer,p.i,p.j,p.x,p.y,p.z,p.kind,seed.radius]));
    // A group occupies multiple terrain triangles. Measure each top from
    // its own contact elevation rather than the centre of the tile.
    let top=seed.height;
    if(layer==='groups'){
      top=0;
      for(let i=0;i<mesh.positions.length;i+=3){
        if(mesh.normals[i+1]<.9)continue;
        const v=mesh.positions;
        top=Math.max(top,v[i+1]-sample(v[i],v[i+2]));
      }
    }
    points.push({layer,kind:p.kind,x:p.x,z:p.z,h:top});
  }
}
terrain.dispose();apron.dispose();

function spread(items){
  const heights=items.map(p=>p.h).sort((a,b)=>a-b);
  const mean=heights.reduce((a,b)=>a+b,0)/heights.length;
  const sd=Math.sqrt(heights.reduce((a,h)=>a+(h-mean)**2,0)/heights.length);
  const quantile=f=>round(heights[Math.round((heights.length-1)*f)]);
  return {count:items.length,mean:round(mean),sd:round(sd),p10:quantile(.1),median:quantile(.5),p90:quantile(.9),p99:quantile(.99),max:quantile(1)};
}

// Symmetric Pearson correlation over unordered pairs. Pairing both orders
// removes an artificial X/Z trend from the deterministic traversal.
function correlation(items,lo,hi){
  let pairs=0,sum=0,sumSq=0,product=0;
  const sorted=items.toSorted((a,b)=>a.z-b.z);
  for(let i=0;i<sorted.length;i++){
    const a=sorted[i];
    for(let j=i+1;j<sorted.length;j++){
      const b=sorted[j];
      if(b.z-a.z>=hi)break;
      const d2=(b.z-a.z)**2+(b.x-a.x)**2;
      if(d2<lo*lo||d2>=hi*hi)continue;
      pairs++;sum+=a.h+b.h;sumSq+=a.h*a.h+b.h*b.h;product+=a.h*b.h;
    }
  }
  const mean2=(sum/(2*pairs))**2;
  return {lo,hi,pairs,r:round((product/pairs-mean2)/(sumSq/(2*pairs)-mean2))};
}
const groves=points.filter(p=>p.layer==='groups');
const fringe=points.filter(p=>p.layer==='fringe'),hemlock=fringe.filter(p=>p.kind==='spruce');
const lag=items=>[[0,15],[15,30],[30,60],[60,120]].map(([lo,hi])=>correlation(items,lo,hi));
console.log(JSON.stringify({rootAndRadiusHash:roots.digest('hex'),all:spread(points),
  leaders:spread(points.filter(p=>p.layer==='leaders')),groves:spread(groves),grovePairs:lag(groves),
  fringe:spread(fringe),fringePairs:lag(fringe),hemlockFringe:spread(hemlock),hemlockPairs:lag(hemlock)},null,2));
