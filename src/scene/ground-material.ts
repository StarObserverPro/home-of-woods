import * as THREE from 'three';
import {GROUND_PLAN} from '../content/biomes.ts';
import {PALETTE,PATH,RIVER_KNOTS,WORLD} from '../content/world.ts';
import type {Resources} from './resources.ts';
import {applyGroundSurface} from './ground-surface.ts';

const number=(v:number)=>v.toFixed(5);
const rgb=(hex:string)=>{
  const c=new THREE.Color(hex);return `vec3(${number(c.r)},${number(c.g)},${number(c.b)})`;
};
export function createGroundMaterial(r:Resources){
  const material=r.own(new THREE.MeshStandardMaterial({color:PALETTE.grass,roughness:.76,metalness:0}));
  const zones=(list:typeof GROUND_PLAN.woodland|typeof GROUND_PLAN.clearings,name:string)=>list.map(p=>
    `${name}=max(${name},(1.-smoothstep(.5,1.,length((p-vec2(${number(p.x)},${number(p.z)}))/vec2(${number(p.rx)},${number(p.rz)}))))*${number(p.weight)});`).join('\n');
  const roads=PATH.slice(1).map((b,i)=>{
    const a=PATH[i];return `roadD=min(roadD,segmentD(p,vec2(${number(a.x)},${number(a.z)}),vec2(${number(b.x)},${number(b.z)})));`;
  }).join('\n');
  const river=RIVER_KNOTS.slice(1).map((b,i)=>{
    const a=RIVER_KNOTS[i];
    const condition=i===0?`p.y<${number(b.z)}`:i===RIVER_KNOTS.length-2?`p.y>=${number(a.z)}`:`p.y>=${number(a.z)}&&p.y<${number(b.z)}`;
    return `if(${condition})bedX=${number(a.x)}+(${number(b.x-a.x)})*(p.y-(${number(a.z)}))/${number(b.z-a.z)};`;
  }).join('\n');
  const helpers=`
varying vec2 vGroundXZ;
varying float vGroundUp;
varying vec3 vGroundWorld;
float groundRoadWeight=0.;
float groundMoistureWeight=0.;
float groundRockWeight=0.;
float patchHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float patchNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(patchHash(i),patchHash(i+vec2(1.,0.)),f.x),mix(patchHash(i+vec2(0.,1.)),patchHash(i+vec2(1.,1.)),f.x),f.y);}
float segmentD(vec2 p,vec2 a,vec2 b){vec2 v=b-a;return length(p-a-v*clamp(dot(p-a,v)/dot(v,v),0.,1.));}
vec3 groundCover(vec2 p){
 float forest=0.,clearing=0.;
 ${zones(GROUND_PLAN.woodland,'forest')}
 ${zones(GROUND_PLAN.clearings,'clearing')}
 forest*=1.-clearing;
 // Preserve the authored meadow/woodland masses, with continuous boundaries at walking distance.
 vec2 tiles=p/${number(GROUND_PLAN.tileSize)};
 float cellTone=patchNoise(tiles/${number(GROUND_PLAN.patternSpan)});
 vec3 meadow=mix(${rgb(GROUND_PLAN.meadow[0])},${rgb(GROUND_PLAN.meadow[1])},smoothstep(.24,.53,cellTone));
 meadow=mix(meadow,${rgb(GROUND_PLAN.meadow[2])},smoothstep(.55,.79,cellTone));
 vec3 litter=mix(${rgb(GROUND_PLAN.understory[0])},${rgb(GROUND_PLAN.understory[1])},smoothstep(.22,.52,cellTone));
 litter=mix(litter,${rgb(GROUND_PLAN.understory[2])},smoothstep(.55,.80,cellTone));
 vec3 cover=mix(meadow,litter,forest);
 float bedX=0.;${river}
 float bankD=abs(p.x-bedX);
 cover=mix(cover,${rgb(GROUND_PLAN.verge)},(1.-smoothstep(7.,14.,bankD))*.54);
 cover=mix(cover,${rgb(GROUND_PLAN.bank)},1.-smoothstep(4.3,7.2,bankD));
 float steep=1.-smoothstep(.45,.72,vGroundUp);
 groundRockWeight=steep*.88;
 groundMoistureWeight=(1.-smoothstep(4.3,11.,bankD))*(1.-smoothstep(${number(WORLD.waterY+.2)},${number(WORLD.waterY+3)},vGroundWorld.y));
 cover=mix(cover,${rgb(GROUND_PLAN.scree)}*(.91+.13*cellTone),steep*.78);
 float roadD=10000.;${roads}
 float vergeNoise=(patchNoise(p*.65)-.5)*.24;
 float road=1.-smoothstep(2.24+vergeNoise,2.55+vergeNoise,roadD);
 float centerWear=1.-smoothstep(.7,1.9,roadD);
 groundRoadWeight=road*(.62+.38*centerWear);
 groundRockWeight*=1.-road;
 vec3 trail=mix(${rgb(PALETTE.path)},${rgb('#c5a077')},centerWear*.38);
 trail*=.94+patchNoise(p*.37)*.12;
 return mix(cover,trail,road);
}`;
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 vGroundXZ;varying float vGroundUp;varying vec3 vGroundWorld;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvGroundXZ=position.xz;vGroundUp=abs(normal.y);vGroundWorld=(modelMatrix*vec4(position,1.)).xyz;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>','#include <normal_fragment_begin>\nvec3 facet=normalize(cross(dFdx(vGroundWorld),dFdy(vGroundWorld)));facet*=gl_FrontFacing?1.:-1.;if(abs(facet.y)<.76)normal=normalize(mat3(viewMatrix)*facet);');
    shader.fragmentShader=helpers+'\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb=groundCover(vGroundXZ);');
  };
  material.customProgramCacheKey=()=>`r5-faceted-trail-${JSON.stringify(GROUND_PLAN)}-${JSON.stringify(PATH)}-${JSON.stringify(RIVER_KNOTS)}`;
  material.name='layered-soil-litter-and-trail';
  return applyGroundSurface(material,r,{weights:'vec3(groundRoadWeight,groundMoistureWeight,groundRockWeight)'});
}
