// Measure actual contact triangles in frozen geographic windows, never shader roughness.
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import baseline from './terrain-landforms-baseline.json' with {type:'json'};
import {heightAt,layoutBaseHeightAt} from '../../src/world/surface.ts';
import {PATH,WORLD} from '../../src/content/world.ts';
import {TERRAIN_RELIEF} from '../../src/content/terrain-relief.ts';
import {riverX} from '../../src/world/river.ts';
import {sampleGorgeLandform} from '../../src/world/gorge-landform.ts';
import {authoredBaseHeight} from '../../src/world/terrain-layout.ts';
import {mainRouteFrameAt} from '../../src/world/ground-cover.ts';
import {terrainReliefEnvelope} from '../../src/world/terrain-relief.ts';

function linear(knots,z){
  const next=knots.findIndex(p=>p[0]>z),i=next<0?knots.length-2:Math.max(0,next-1);
  const a=knots[i],b=knots[i+1];return a[1]+(b[1]-a[1])*(z-a[0])/(b[0]-a[0]);
}
function referenceRim(z,side){
  const offset=linear(baseline.frame.rimOffsets,z);
  return linear(baseline.frame.riverKnots,z)+side*(baseline.frame.rimWidth+offset*(side>0?1:-.6));
}
export function sampleRockWindow(centerZ,side,height=heightAt,zLength=baseline.window.zLength){
  const {crossRimWidth,sampleStep,rimInset}=baseline.window;
  const centerX=referenceRim(centerZ,side)-side*rimInset,samples=[];
  for(let dz=-zLength/2;dz<=zLength/2;dz+=sampleStep){
    const row=referenceRim(centerZ+dz,side)-side*rimInset;
    for(let across=-crossRimWidth/2;across<=crossRimWidth/2;across+=sampleStep){
      const x=row+side*across,z=centerZ+dz;samples.push({x:x-centerX,z:dz,h:height(x,z)});
    }
  }
  return {center:{x:centerX,z:centerZ},samples};
}
/** The trend fit uses every sample; neither extrema nor outliers are discarded. */
export function fitHeightPlane(samples){
  let xx=0,xz=0,zz=0,x=0,z=0,y=0,xy=0,zy=0;
  for(const p of samples){xx+=p.x*p.x;xz+=p.x*p.z;zz+=p.z*p.z;x+=p.x;z+=p.z;y+=p.h;xy+=p.x*p.h;zy+=p.z*p.h;}
  const matrix=[[xx,xz,x,xy],[xz,zz,z,zy],[x,z,samples.length,y]];
  for(let k=0;k<3;k++){
    let pivot=k;for(let i=k+1;i<3;i++)if(Math.abs(matrix[i][k])>Math.abs(matrix[pivot][k]))pivot=i;
    [matrix[k],matrix[pivot]]=[matrix[pivot],matrix[k]];
    const scale=matrix[k][k];if(Math.abs(scale)<1e-12)throw new Error('Degenerate measurement window');
    for(let j=k;j<4;j++)matrix[k][j]/=scale;
    for(let i=0;i<3;i++)if(i!==k){const scale=matrix[i][k];for(let j=k;j<4;j++)matrix[i][j]-=scale*matrix[k][j];}
  }
  const [a,b,c]=matrix.map(row=>row[3]);
  const residual=samples.map(p=>p.h-a*p.x-b*p.z-c).sort((a,b)=>a-b);
  const sigmaY=Math.sqrt(residual.reduce((sum,value)=>sum+value*value,0)/residual.length);
  return {samples:samples.length,plane:{a,b,c},sigmaY,sigmaNormal:sigmaY/Math.hypot(1,a,b),
    p95p05:residual[Math.floor(residual.length*.95)]-residual[Math.floor(residual.length*.05)],
    peakToPeak:residual.at(-1)-residual[0]};
}
function pathPoint(along){
  let consumed=0;
  for(let i=1;i<PATH.length;i++){
    const a=PATH[i-1],b=PATH[i],dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
    if(consumed+length>=along||i===PATH.length-1){
      const t=Math.max(0,Math.min(1,(along-consumed)/length));
      return {x:a.x+dx*t,z:a.z+dz*t,nx:-dz/length,nz:dx/length};
    }
    consumed+=length;
  }
  throw new Error('Path is empty');
}
/** Fixed route neighborhoods; include every anchor, even partially protected ones. */
export function roadLandformReport(){
  const anchors=[{x:-35,z:25},{x:-35,z:39},{x:-30,z:52},{x:-18,z:-35}];
  return {window:{alongLength:8,crossWidth:4,sampleStep:.25,plane:baseline.window.plane},path:PATH,
    records:anchors.map(anchor=>{
      const along=mainRouteFrameAt(anchor.x,anchor.z).along,center=pathPoint(along),samples=[],previous=[],deltas=[];
      let protectedSamples=0,minEnvelope=1;
      for(let forward=-4;forward<=4;forward+=.25)for(let cross=-2;cross<=2;cross+=.25){
        const p=pathPoint(along+forward),x=p.x+p.nx*cross,z=p.z+p.nz*cross;
        const base=layoutBaseHeightAt(x,z),current=heightAt(x,z),q={x:x-center.x,z:z-center.z};
        samples.push({...q,h:current});previous.push({...q,h:base});deltas.push({...q,h:current-base});
        const envelope=terrainReliefEnvelope(x,z);minEnvelope=Math.min(minEnvelope,envelope);if(envelope<.99)protectedSamples++;
      }
      const deltaValues=deltas.map(p=>p.h);
      return {anchor,center:{x:center.x,z:center.z},along,minEnvelope,protectedSamples,
        authored:fitHeightPlane(previous),current:fitHeightPlane(samples),delta:{...fitHeightPlane(deltas),
          mean:deltaValues.reduce((s,v)=>s+v,0)/deltaValues.length,min:Math.min(...deltaValues),max:Math.max(...deltaValues)}};
    })};
}
/** A projected-area estimate of the authored bar above the actual water plane. */
export function channelLandformReport(){
  const bar=TERRAIN_RELIEF.gorge.gravelBar,step=.25,clearance=.15;
  const center={x:riverX(bar.z)+bar.side*bar.distance,z:bar.z};
  let exposed=0,insideWaterStrip=0,maxHeight=-Infinity;
  for(let z=bar.z-bar.halfLength;z<=bar.z+bar.halfLength;z+=step){
    for(let distance=Math.max(0,bar.distance-bar.halfWidth);distance<=bar.distance+bar.halfWidth;distance+=step){
      const x=riverX(z)+bar.side*distance,height=heightAt(x,z);
      if(sampleGorgeLandform(x,z).bar<=.25||height<=WORLD.waterY+clearance)continue;
      exposed++;maxHeight=Math.max(maxHeight,height);if(distance<=WORLD.riverHalfWidth)insideWaterStrip++;
    }
  }
  return {waterY:WORLD.waterY,bar:{...bar,center,centerHeight:heightAt(center.x,center.z),
    sampling:{step,minimumBarCoverage:.25,clearanceAboveWater:clearance,areaMethod:'sample count times step squared; projected world XZ area'},
    approximateExposedArea:exposed*step*step,approximateExposedAreaInsideWaterStrip:insideWaterStrip*step*step,maxSampledHeight:maxHeight}};
}
/** Same frozen centres at the along-valley block scale; no roughness-based filtering. */
export function secondaryRockScales(){
  const zLength=16,rockThreshold=.6,protectedThreshold=.01,unprotectedThreshold=.99;
  const records=baseline.records.map(previous=>{
    const {center,samples}=sampleRockWindow(previous.center.z,previous.side,heightAt,zLength);
    let exposedRock=0,rockSamples=0,envelopeSum=0,protectedSamples=0,taperedSamples=0,unprotectedSamples=0;
    for(const p of samples){
      const x=center.x+p.x,z=center.z+p.z,field=sampleGorgeLandform(x,z),envelope=terrainReliefEnvelope(x,z);
      exposedRock+=field.exposedRock;if(field.exposedRock>=rockThreshold)rockSamples++;
      envelopeSum+=envelope;
      if(envelope<=protectedThreshold)protectedSamples++;
      else if(envelope<unprotectedThreshold)taperedSamples++;
      else unprotectedSamples++;
    }
    const n=samples.length;
    return {center,side:previous.side,baseline8uEligible:previous.eligible,current:fitHeightPlane(samples),
      coverage:{exposedRockMean:exposedRock/n,exposedRockFraction:rockSamples/n},
      protection:{meanEnvelope:envelopeSum/n,fullyProtectedFraction:protectedSamples/n,taperedFraction:taperedSamples/n,unprotectedFraction:unprotectedSamples/n}};
  });
  const originalSubset=records.filter(record=>record.baseline8uEligible);
  const range=key=>({min:Math.min(...originalSubset.map(record=>record.current[key])),max:Math.max(...originalSubset.map(record=>record.current[key]))});
  return [{window:{...baseline.window,zLength,samplesPerWindow:1105},
    selection:'All 20 original candidate centres are reported. baseline8uEligible only carries the original 4x8 eligibility; extending the window does not reclassify it as fully exposed or unprotected. No selection uses measured roughness.',
    coverageDefinition:{exposedRockThreshold:rockThreshold,fullyProtectedEnvelopeAtMost:protectedThreshold,unprotectedEnvelopeAtLeast:unprotectedThreshold},
    originalEligibleSummary:{count:originalSubset.length,sigmaY:range('sigmaY'),sigmaNormal:range('sigmaNormal'),
      note:'Summary of the original eligibility subset only. Consult each extended window coverage and protection before describing it as rock or unprotected.'},records}];
}
/** Fixed transverse sections expose actual ledge width and wall/toe separation. */
export function valleyProfileReport(){
  return {halfWidth:24,sampleStep:.5,waterY:WORLD.waterY,
    coordinates:'World X offset from riverX(z), not perpendicular distance. Authored is the unmodified analytic layout baseline; final samples the visible/contact triangles.',
    records:[-2,10,22,51.5,52].map(z=>{
      const centerX=riverX(z),samples=[];
      for(let offset=-24;offset<=24;offset+=.5){const x=centerX+offset;samples.push({offset,x,authored:authoredBaseHeight(x,z),final:heightAt(x,z)});}
      return {z,riverX:centerX,samples};
    })};
}
export function terrainLandformReport(){
  return {baselineRevision:baseline.revision,currentRecipe:TERRAIN_RELIEF.version,selection:baseline.selection,window:baseline.window,frame:baseline.frame,
    records:baseline.records.map(previous=>{
      const {center,samples}=sampleRockWindow(previous.center.z,previous.side);
      return {center,side:previous.side,eligible:previous.eligible,baseline:previous,current:fitHeightPlane(samples)};
    }),roads:roadLandformReport(),channel:channelLandformReport(),secondaryScales:secondaryRockScales(),profiles:valleyProfileReport()};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  const report=terrainLandformReport(),json=JSON.stringify(report,null,2)+'\n';
  const out=process.argv.indexOf('--out');if(out>=0)writeFileSync(process.argv[out+1],json);else process.stdout.write(json);
}
