import {RAINIER_CAMP,RAINIER_TREE_ARCHETYPES} from '../content/rainier-ecology.ts';
import {bakeStandSky} from './stand-light.ts';
import {createStandField,STAND_RADIUS} from './outer-stand-field.ts';
import type {StandPoint,StandSpecies} from './outer-stand-field.ts';

// Accepted roots precede the optional packed visibility stream. Ground contact for the
// individual tips still comes from the live rendered terrain triangles.
const columns=['i','j','x','y','z','extent','habitat','closure','groveRadius','treeHeight',
  'treeWidth','angle','tone','wet','groveTone','opening','age','sky'] as const;
const kinds=Object.keys(RAINIER_TREE_ARCHETYPES) as StandSpecies[];
export type CrownSite=Pick<StandPoint,typeof columns[number]|'kind'>;
export type StandRoster=readonly {x:number;z:number;role?:string}[];
export type StandPlan={light?:Uint16Array;leaders:CrownSite[];groups:CrownSite[];fringe:CrownSite[]};
export const fringeSubdivisions=2.38;
const header=8,stride=columns.length+1,format=0x48535703;

export function planStands(sample:(x:number,z:number)=>number,roster:StandRoster):StandPlan {
  const field=createStandField(sample,roster);
  const leaders:CrownSite[]=[],groups:CrownSite[]=[],fringe:CrownSite[]=[];
  // Match binary32 for both cached and local generation, even near a LOD boundary.
  function accept(p:StandPoint){
    const site={kind:p.kind} as CrownSite;
    for(const key of columns)site[key]=Math.fround(p[key]);
    return site;
  }
  for(let j=-STAND_RADIUS;j<=STAND_RADIUS;j++)for(let i=-STAND_RADIUS;i<=STAND_RADIUS;i++){
    const cell=field.point(i,j);
    if(cell.showTree){
      const p=field.emergent(cell);
      if(p.showTree)leaders.push(accept(p));
    }
    if(cell.groveEligible&&field.groveClears(cell.x,cell.z,cell.groveRadius*1.06))
      groups.push(accept(cell));
  }
  const n=Math.ceil(28*fringeSubdivisions);
  for(let j=-n;j<=n;j++)for(let i=-n;i<=n;i++){
    const p=field.point(i,j,fringeSubdivisions);
    if(p.fringeTree)fringe.push(accept(p));
  }
  const plan={leaders,groups,fringe};
  bakeStandSky(plan);
  return plan;
}

// Trees can change generation or be felled. Only the reserved footprints
// (including their role) affect the decorative field, never lifecycle state.
function footprintKey(trees:StandRoster){
  let key=2166136261;
  for(const t of trees)for(const v of [Math.round(t.x*1000),Math.round(t.z*1000),t.role==='scenery'?1:0])
    key=Math.imul(key^v,16777619);
  return key>>>0;
}

export function packStandPlan(plan:StandPlan,trees:StandRoster){
  const sets=[plan.leaders,plan.groups,plan.fringe],counts=sets.map(set=>set.length);
  const light=plan.light,lightBytes=light?.byteLength??0;
  const buffer=new ArrayBuffer((header+stride*counts.reduce((n,k)=>n+k,0))*4+lightBytes);
  new Uint32Array(buffer,0,header).set([format,RAINIER_CAMP.seed,footprintKey(trees),stride,...counts,lightBytes]);
  const values=new Float32Array(buffer,0,(buffer.byteLength-lightBytes)/4);
  let n=header;
  for(const entries of sets)for(const entry of entries){
    values[n++]=kinds.indexOf(entry.kind);
    for(const key of columns)values[n++]=entry[key];
  }
  if(light)new Uint16Array(buffer,4*n).set(light);
  return buffer;
}

export function unpackStandPlan(buffer:ArrayBuffer,trees:StandRoster):StandPlan|undefined {
  if(buffer.byteLength<header*4)return;
  const [version,seed,roster,width,a,b,c,lightBytes]=new Uint32Array(buffer,0,header);
  if(version!==format||seed!==RAINIER_CAMP.seed||roster!==footprintKey(trees)||width!==stride||
    !a||!b||!c||lightBytes%2||buffer.byteLength!==(header+(a+b+c)*stride)*4+lightBytes)return;
  const values=new Float32Array(buffer,0,(buffer.byteLength-lightBytes)/4);
  let n=header;
  const leaders:CrownSite[]=[],groups:CrownSite[]=[],fringe:CrownSite[]=[];
  for(let i=0;i<a+b+c;i++){
    const kind=kinds[values[n++]];
    if(!kind)return;
    const entry={kind} as CrownSite;
    for(const key of columns){
      const value=values[n++];
      if(!Number.isFinite(value))return;
      entry[key]=value;
    }
    (i<a?leaders:i<a+b?groups:fringe).push(entry);
  }
  if(lightBytes){
    // The render batches keep these words. Detach them from the larger
    // placement payload so the rest of that buffer can be collected.
    const light=new Uint16Array(buffer,n*4,lightBytes/2).slice();
    for(const word of light)if(word&0x8000)return;
    return {leaders,groups,fringe,light};
  }
  return {leaders,groups,fringe};
}
