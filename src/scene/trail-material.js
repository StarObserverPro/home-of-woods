import {roadEdgePadding} from '../world/ground-cover.ts';
import {ROUTES} from '../world/horizon.js';

// The route is part of the ground's own material. There is no second height
// field or ribbon mesh that can cut through an adaptive terrain triangle.
export function paintSceneryTrails(material){
 const previous=material.onBeforeCompile,priorKey=material.customProgramCacheKey.bind(material);
 const number=n=>Number(n).toFixed(5),blocks=[];
 for(const route of ROUTES){
  const lengths=route.points.slice(1).map((b,i)=>Math.hypot(b[0]-route.points[i][0],b[1]-route.points[i][1])),total=lengths.reduce((a,b)=>a+b),xs=route.points.map(p=>p[0]),zs=route.points.map(p=>p[1]);let offset=0;
  const segments=lengths.map((length,i)=>{const a=route.points[i],b=route.points[i+1],start=offset/total;offset+=length;return `{
   vec2 a=vec2(${a.map(number)}),b=vec2(${b.map(number)}),v=b-a;
   float t=clamp(dot(p-a,v)/dot(v,v),0.,1.);
   float progress=${number(start)}+t*${number(length/total)};
   float width=${number(route.width)}${route.gate?'*(1.-.70*smoothstep(.82,1.,progress))':''};
   float d=length(p-a-v*t);
   float edge=howRoadPressure(d,width,groundEdgeOffset);
   edge*=${route.gate?'(1.-smoothstep(.78,1.,progress))':'1.'};
   if(edge>mask||(edge==mask&&edge>0.&&d<bestD)){mask=edge;bestD=d;vec2 axis=v/${number(length)};routeFrame=vec4(${number(start*total)}+t*${number(length)},dot(p-a-v*t,vec2(-axis.y,axis.x)),axis);}
  }`;});
  const padding=route.width+roadEdgePadding;
  blocks.push(`if(p.x>${number(Math.min(...xs)-padding)}&&p.x<${number(Math.max(...xs)+padding)}&&p.y>${number(Math.min(...zs)-padding)}&&p.y<${number(Math.max(...zs)+padding)}){${segments.join('\n')}}`);
 }
 const glsl=`
 void sceneryTrail(vec2 p){
  float mask=0.,bestD=10000.;vec4 routeFrame=groundRoute;${blocks.join('\n')}
  if(mask>groundRoadCoverage)groundRoute=routeFrame;
  groundRoadCoverage=max(groundRoadCoverage,mask);
  groundRoadWeight=max(groundRoadWeight,mask*(.58+.42*(1.-smoothstep(.5,1.4,abs(routeFrame.y)))));
 }
 `;
 material.onBeforeCompile=function(shader,...args){
  previous.call(this,shader,...args);
  shader.fragmentShader=shader.fragmentShader.replace('#include <clipping_planes_pars_fragment>','#include <clipping_planes_pars_fragment>\n'+glsl);
  shader.fragmentShader=shader.fragmentShader.replace('#include <alphamap_fragment>','sceneryTrail(vGroundXZ);\n#include <alphamap_fragment>');
 };
 const key=priorKey();material.customProgramCacheKey=()=>`${key}-semantic-painted-trails-r5`;
 material.userData.sceneryTrails={registration:'terrain-material',routes:ROUTES.map(route=>route.id),independentRoadMeshes:0};
 return material;
}
