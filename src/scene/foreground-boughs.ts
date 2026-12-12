import * as THREE from 'three';
import {FOREGROUND_BOUGHS as B} from '../content/foreground-boughs.ts';
import {createBoughProjection,type BoughFrame,type BoughSource} from './bough-projection.ts';

const vertexShader=`
attribute vec4 sampleInfo;
attribute vec3 tint;
varying vec4 style;
varying vec3 tone;
varying vec2 localUv,screen;
void main(){
  style=sampleInfo;
  tone=tint;
  localUv=uv;
  screen=position.xy;
  gl_Position=vec4(position,1.);
}`;
const fragmentShader=`
uniform sampler2D atlas;
uniform vec4 actor;
uniform float activity;
varying vec4 style;
varying vec3 tone;
varying vec2 localUv,screen;
vec4 sampleBough(float light,float blur){
  vec2 tile=vec2(style.x,light*3.+blur);
  vec2 p=clamp(localUv,vec2(.5/${B.tile}.),vec2(1.-.5/${B.tile}.));
  vec4 c=texture2D(atlas,(tile+p)/vec2(${B.columns}.,${B.rows}.));
  return vec4(c.rgb*c.a,c.a);
}
void main(){
  vec2 lo=floor(style.yz),hi=min(lo+1.,vec2(2.)),w=fract(style.yz);
  vec4 a=mix(sampleBough(lo.x,lo.y),sampleBough(lo.x,hi.y),w.y);
  vec4 b=mix(sampleBough(hi.x,lo.y),sampleBough(hi.x,hi.y),w.y);
  vec4 leaf=mix(a,b,w.x);
  float radius=length((screen-actor.xy)*actor.zw);
  float protect=mix(mix(${B.restOpacity},.59,activity),1.,smoothstep(.56,1.42,radius));
  gl_FragColor=vec4(leaf.rgb*tone,leaf.a)*(protect*style.w);
}`;

/** Isolated colour draw into the existing HDR capture. The camera depth
 * buffer can hide a twig behind a rock. The twig never owns scene depth,
 * picking, shadow maps, mirrors or a second full-screen blur. */
export function createForegroundBoughs(){
  const projection=createBoughProjection(),scene=new THREE.Scene(),g=new THREE.BufferGeometry();
  let ready=false,disposed=false,visible=false,draws=0;
  const atlas=new THREE.TextureLoader().load(new URL('./assets/bough-atlas.png',import.meta.url).href,
    ()=>{if(!disposed)ready=true;},undefined,()=>{console.warn('Foreground bough atlas unavailable');});
  atlas.flipY=false;atlas.colorSpace=THREE.SRGBColorSpace;
  atlas.generateMipmaps=false;atlas.minFilter=atlas.magFilter=THREE.LinearFilter;
  const uniforms={atlas:{value:atlas},actor:{value:new THREE.Vector4()},activity:{value:0}};
  const material=new THREE.ShaderMaterial({vertexShader,fragmentShader,uniforms,transparent:true,
    premultipliedAlpha:true,depthTest:true,depthWrite:false,toneMapped:false});
  const attr=(name:string,size:number)=>{
    const a=new THREE.BufferAttribute(new Float32Array(B.desktop*4*size),size);
    g.setAttribute(name,a);return a.setUsage(THREE.DynamicDrawUsage);
  };
  const pos=attr('position',3),uv=attr('uv',2),info=attr('sampleInfo',4),tint=attr('tint',3);
  const indices:number[]=[];
  for(let i=0;i<4*B.desktop;i+=4){
    indices.push(i,i+1,i+2,i,i+2,i+3);
    uv.setXY(i,0,1);uv.setXY(i+1,1,1);uv.setXY(i+2,1,0);uv.setXY(i+3,0,0);
  }
  g.setIndex(indices);g.setDrawRange(0,0);
  const mesh=new THREE.Mesh(g,material);
  mesh.name='near-lens-boughs';mesh.frustumCulled=false;mesh.onAfterRender=()=>{draws++;};scene.add(mesh);
  function reset(){projection.reset();visible=false;}
  return {
    update(sources:readonly BoughSource[],frame:BoughFrame){
      if(!ready||disposed){reset();return;}
      const cards=projection.project(sources,frame),p=frame.camera.projectionMatrix.elements;
      visible=!!cards.length;
      if(!visible)return;
      const body=projection.body,aspect=p[5]/p[0],focus=frame.subject.distanceTo(frame.camera.position);
      uniforms.actor.value.set(body.x,body.y-.45*p[5]/focus,focus/(B.bodyWidth*p[0]),focus/(B.bodyHeight*p[5]));
      const activity=projection.activity();
      uniforms.activity.value=activity;
      const light=(1-frame.cloud*.38)*(1-frame.night*.81);
      let j=0;
      for(const c of cards){
        const k=light*(.84+c.tone*.32);
        for(let corner=0;corner<4;corner++,j++){
          const u=uv.getX(j)-.5,v=.5-uv.getY(j);
          pos.setXYZ(j,c.x+(c.dx*u-c.dy*v)/aspect,c.y+c.dy*u+c.dx*v,c.z);
          info.setXYZW(j,c.column,c.light,c.blur,c.opacity*(.64+.27*activity));
          tint.setXYZ(j,k*(.88+.2*c.tone)*(1-frame.night*.38),k,k*(1.07-.17*c.tone+frame.night*.75));
        }
      }
      pos.needsUpdate=info.needsUpdate=tint.needsUpdate=true;g.setDrawRange(0,6*cards.length);
    },
    layer:()=>visible?scene:undefined,
    stats:()=>({ready,draws,...projection.stats()}),
    reset,
    dispose(){
      if(disposed)return;
      disposed=true;ready=false;reset();scene.clear();g.dispose();material.dispose();atlas.dispose();
    },
  };
}
