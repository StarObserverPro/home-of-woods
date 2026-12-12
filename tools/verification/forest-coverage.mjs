// Node 24: node tools/verification/forest-coverage.mjs [other trusted checkout]
// Vertical silhouettes of the actual indexed stands + middle-distance camp
// profiles. This measures occupied plan area, not stem counts or rendered
// screen pixels. No camera occlusion, shadows, terrain depth or LOD selection.
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=process.argv[2]??resolve(import.meta.dirname,'../..');
const source=path=>import(pathToFileURL(resolve(root,'src',path)).href);
const {makeTrees}=await source('world/layout.ts');
const {regionAt}=await source('world/regions.ts');
const {buildClosedTerrain}=await source('world/closed-terrain.ts');
const {buildApron,riverX,riverY,routeDistance}=await source('world/horizon.js');
const {createTerrainSampler}=await source('world/terrain-sampler.js');
const {sampleGorgeLandform}=await source('world/gorge-landform.ts');
const {createOuterStands}=await source('scene/outer-stands.ts');
const {Models}=await source('scene/models.ts');
const {Resources}=await source('scene/resources.ts');
const {createTreeProfile}=await source('scene/forest-profile.ts');
const {WORLD_SEED}=await source('content/world.ts');

const terrain=buildClosedTerrain(),apron=buildApron(terrain);
const sample=createTerrainSampler([terrain,apron]),roster=makeTrees(),r=new Resources();
const models=new Models(r),forest=models.createForest(roster,true);
const stands=createOuterStands(r,sample,roster);
apron.computeBoundingBox();
const half=Math.ceil(apron.boundingBox.max.x),side=2*half;
const mask=new Uint8Array(side*side);
const CAMP=1,RICH=2,CHEAP=4;

// Bitwise union at 1 u pixel centres, front-facing triangles as seen from
// above. Overlaps are counted only once, including across individual batches.
function stamp(g,flag,first,count,tree){
  const p=g.getAttribute('position'),index=g.index;
  const yaw=(tree?.variant??0)*2*Math.PI,size=tree?.scale??1;
  const c=Math.cos(yaw)*size,s=Math.sin(yaw)*size;
  const ox=(tree?.x??0)+half-.5,oz=(tree?.z??0)+half-.5;
  const X=new Float64Array(p.count),Z=new Float64Array(p.count);
  for(let i=0;i<p.count;i++){
    X[i]=ox+p.getX(i)*c+p.getZ(i)*s;
    Z[i]=oz+p.getZ(i)*c-p.getX(i)*s;
  }
  for(let j=first;j<first+count;j+=3){
    const a=index?index.getX(j):j,b=index?index.getX(j+1):j+1,d=index?index.getX(j+2):j+2;
    const dx=X[b]-X[a],dz=Z[b]-Z[a],ex=X[d]-X[a],ez=Z[d]-Z[a],area=dx*ez-ex*dz;
    if(area>=-1e-8)continue;
    const x0=Math.max(0,Math.ceil(Math.min(X[a],X[b],X[d]))),x1=Math.min(side-1,Math.floor(Math.max(X[a],X[b],X[d])));
    const z0=Math.max(0,Math.ceil(Math.min(Z[a],Z[b],Z[d]))),z1=Math.min(side-1,Math.floor(Math.max(Z[a],Z[b],Z[d])));
    for(let iz=z0;iz<=z1;iz++)for(let ix=x0;ix<=x1;ix++){
      const x=ix-X[a],z=iz-Z[a],u=x*ez-z*ex,v=z*dx-x*dz;
      if(u<=0&&v<=0&&u+v>=area)mask[iz*side+ix]|=flag;
    }
  }
}

for(const mesh of stands.children){
  const g=mesh.geometry,tile=mesh.userData.stand;
  const fine=tile.richTriangles*3,coarse=tile.cheapTriangles*3;
  stamp(g,RICH,0,fine);
  stamp(g,CHEAP,g.index.count-coarse,coarse);
}
for(const batch of forest.sceneryBatches){
  const g=createTreeProfile(batch.crownLod?.coarse??batch.mesh.geometry,batch.members[0]);
  for(const tree of batch.members)stamp(g,CAMP,0,g.getAttribute('position').count,tree);
  g.dispose();
}

// Use square distance to expose a break at the ±150 u terrain boundary. Keep
// natural clearings in the denominator. Exclude registered gameplay regions,
// roads, the creek, exposed rock, the wet valley floor and cliffs. The same
// independent sample set is used regardless of which roots were accepted.
const edges=[75,90,105,120,135,150,165,180,200,220,240,280,320,400,500,600,800,1000,1200,1400,1560];
const bands=edges.slice(1).map((hi,i)=>({
  lo:edges[i],hi,step:hi<=240?1:hi<=400?2:8,samples:0,rich:0,cheap:0,bothSources:0,
}));
for(const b of bands){
  for(let z=-b.hi+.5;z<b.hi;z+=b.step){
    const river=riverX(z);
    for(let x=-b.hi+.5;x<b.hi;x+=b.step){
      const extent=Math.max(Math.abs(x),Math.abs(z)),bank=Math.abs(x-river);
      if(extent<b.lo||bank<18)continue;
      if(extent<=150&&(regionAt(x,z)||sampleGorgeLandform(x,z).exposedRock>.60))continue;
      if(extent<=270&&routeDistance(x,z)<5.8)continue;
      if(bank<70&&sample(x,z)<riverY(z)+2.6)continue;
      if(Math.hypot(sample(x+2,z)-sample(x-2,z),sample(x,z+2)-sample(x,z-2))*.25>1.15)continue;
      const flag=mask[(z+half-.5)*side+x+half-.5];
      b.samples++;
      if(flag&(CAMP|RICH))b.rich++;
      if(flag&(CAMP|CHEAP))b.cheap++;
      if((flag&CAMP)&&(flag&RICH))b.bothSources++;
    }
  }
  for(const key of ['rich','cheap','bothSources'])b[key+'Pct']=Math.round(10000*b[key]/b.samples)/100;
}
const round=n=>Math.round(100*n)/100;
const summary=[[75,120],[120,150],[150,180],[180,240],[240,320],[320,400],[400,800],[800,1400],[1400,1560]].map(([lo,hi])=>{
  const group=bands.filter(b=>b.lo>=lo&&b.hi<=hi);
  const sum=key=>group.reduce((n,b)=>n+b[key]*b.step*b.step,0);
  return {lo,hi,step:group[0].step,richPct:round(100*sum('rich')/sum('samples')),cheapPct:round(100*sum('cheap')/sum('samples'))};
});
const maxLodDeltaPoints=round(Math.max(...bands.filter(b=>b.hi<=240).map(b=>100*Math.abs(b.rich-b.cheap)/b.samples)));
const seeds=stands.userData.canopySeeds;
// Hash all three layers at full resolution before any eligibility filters.
const maskSha256=createHash('sha256').update(mask).digest('hex');
console.log(JSON.stringify({worldSeed:WORLD_SEED,outerSeed:stands.userData.stands.seed,
  staticCanopySeeds:seeds.length,coincidentSeeds:seeds.length-new Set(seeds.map(p=>p.x+':'+p.z)).size,
  maskSha256,summary,maxLodDeltaPoints,bands},null,2));
models.clear();r.dispose();terrain.dispose();apron.dispose();
