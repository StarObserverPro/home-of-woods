import * as THREE from 'three';
import {GROUND_PLAN} from '../content/biomes.ts';
import {groundCoverGLSL} from '../world/ground-cover.ts';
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
  let routeOffset=0;
  const roads=PATH.slice(1).map((b,i)=>{
    const a=PATH[i],length=Math.hypot(b.x-a.x,b.z-a.z),offset=routeOffset;routeOffset+=length;
    return `{vec2 a=vec2(${number(a.x)},${number(a.z)}),v=vec2(${number(b.x-a.x)},${number(b.z-a.z)});
      float t=clamp(dot(p-a,v)/dot(v,v),0.,1.);vec2 delta=p-a-v*t;float d=length(delta);
      if(d<roadD){roadD=d;vec2 axis=v/${number(length)};groundRoute=vec4(${number(offset)}+t*${number(length)},dot(delta,vec2(-axis.y,axis.x)),axis);}}`;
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
varying vec4 vGroundLandform;
vec3 groundSurfaceCover=vec3(0.);
vec4 groundRoute=vec4(0.,10000.,1.,0.);
float groundRoadCoverage=0.;
float groundRoadWeight=0.;
float groundMoistureWeight=0.;
float groundRockWeight=0.;
float patchHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float patchNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(patchHash(i),patchHash(i+vec2(1.,0.)),f.x),mix(patchHash(i+vec2(0.,1.)),patchHash(i+vec2(1.,1.)),f.x),f.y);}
${groundCoverGLSL}
vec3 groundCover(vec2 p){
 float forest=0.,clearing=0.;
 ${zones(GROUND_PLAN.woodland,'forest')}
 ${zones(GROUND_PLAN.clearings,'clearing')}
 forest*=1.-clearing;
 vec2 tiles=p/${number(GROUND_PLAN.tileSize)};
 float cellTone=patchNoise(tiles/${number(GROUND_PLAN.patternSpan)});
 vec3 meadow=mix(${rgb(GROUND_PLAN.meadow[0])},${rgb(GROUND_PLAN.meadow[1])},smoothstep(.24,.53,cellTone));
 meadow=mix(meadow,${rgb(GROUND_PLAN.meadow[2])},smoothstep(.55,.79,cellTone));
 float bedX=0.;${river}
 float bankD=abs(p.x-bedX);
 vec4 landform=clamp(vGroundLandform,0.,1.);
 // Geomorphic identity survives on flat benches and depositional toes; slope is only an outer-horizon fallback.
 float outer=smoothstep(150.,177.,max(abs(p.x),abs(p.y)));
 groundRockWeight=max(landform.x,(1.-smoothstep(.49,.73,vGroundUp))*outer);
 float soilPocket=landform.z;
 float scree=landform.y;
 groundMoistureWeight=max(landform.w*.36,(1.-smoothstep(4.3,11.,bankD))*(1.-smoothstep(${number(WORLD.waterY+.2)},${number(WORLD.waterY+3)},vGroundWorld.y)));
 float roadD=10000.;${roads}
 float coverPatch=howCoverPatch(p);
 float vergeNoise=(coverPatch-.5)*.26;
 groundRoadCoverage=1.-smoothstep(2.24+vergeNoise,2.55+vergeNoise,roadD);
 float centerWear=1.-smoothstep(.648,1.896,roadD);
 groundRoadCoverage*=howMainRoadBankMask(bankD);
 groundRoadWeight=groundRoadCoverage*(.58+.42*centerWear);
 // Organic coverage occludes the mineral surface. The material consumes separate grass/litter fields.
 groundSurfaceCover=howCoverWeights(forest,coverPatch,groundRoadCoverage,groundRockWeight,scree,soilPocket);
 vec3 soil=mix(${rgb('#94734f')},${rgb('#b2956c')},cellTone);
 vec3 litter=mix(${rgb('#665b3f')},${rgb('#94815a')},cellTone);
 vec3 cover=mix(soil,meadow,groundSurfaceCover.x);
 cover=mix(cover,litter,groundSurfaceCover.y);
 cover=mix(cover,${rgb(GROUND_PLAN.scree)}*(.89+.19*cellTone),scree);
 cover=mix(cover,${rgb('#a0aa9b')}*(.91+.14*cellTone),groundRockWeight);
 vec3 trail=mix(${rgb(PALETTE.path)},${rgb('#c5a077')},centerWear*.30);
 trail*=.94+patchNoise(vec2(groundRoute.x*.19,groundRoute.y*.52))*.12;
 return mix(cover,trail,groundRoadCoverage);
}`;
  material.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec4 groundLandform;varying vec4 vGroundLandform;varying vec2 vGroundXZ;varying float vGroundUp;varying vec3 vGroundWorld;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvGroundLandform=groundLandform;vGroundXZ=position.xz;vGroundUp=abs(normal.y);vGroundWorld=(modelMatrix*vec4(position,1.)).xyz;');
    // Geometry owns hard edges. A per-triangle normal override turns unaligned strata into repeated saw teeth.
    shader.fragmentShader=helpers+'\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb=groundCover(vGroundXZ);');
  };
  material.customProgramCacheKey=()=>`r6-semantic-ground-${JSON.stringify(GROUND_PLAN)}-${JSON.stringify(PATH)}-${JSON.stringify(RIVER_KNOTS)}`;
  material.name='layered-soil-litter-and-trail';
  return applyGroundSurface(material,r,{weights:'vec3(groundRoadWeight,groundMoistureWeight,groundRockWeight)',cover:'groundSurfaceCover',route:'groundRoute',roadCoverage:'groundRoadCoverage'});
}
