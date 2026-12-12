import * as THREE from 'three';
import {OVERLOOK_OPTICS} from '../content/overlook-optics.ts';

// A moving shot needs a fresh view of the valley. Cache only the two locked
// shots, in the same linear colour and depth space as the outdoor lens.
const maxPixels=OVERLOOK_OPTICS.fellingBackdropPixels;
function makePlate(width:number,height:number){
  const target=new THREE.WebGLRenderTarget(width,height,{
    type:THREE.HalfFloatType,depthBuffer:true,stencilBuffer:false,generateMipmaps:false,
    minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,
  });
  target.texture.name='felling-backdrop';
  target.texture.colorSpace=THREE.LinearSRGBColorSpace;
  target.depthTexture=new THREE.DepthTexture(width,height,THREE.UnsignedIntType);
  const material=new THREE.ShaderMaterial({
    uniforms:{plate:{value:target.texture},zBuffer:{value:target.depthTexture}},
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`
      uniform sampler2D plate;
      uniform sampler2D zBuffer;
      void main(){
        ivec2 pixel=ivec2(gl_FragCoord.xy);
        gl_FragColor=texelFetch(plate,pixel,0);
        gl_FragDepth=texelFetch(zBuffer,pixel,0).r;
      }`,
    blending:THREE.NoBlending,depthWrite:true,depthFunc:THREE.AlwaysDepth,toneMapped:false,
  });
  const pass=new THREE.Scene(),lens=new THREE.Camera();
  const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
  quad.frustumCulled=false;pass.add(quad);
  return {target,pass,lens,dispose(){target.dispose();material.dispose();quad.geometry.dispose();}};
}

export function createFellingBackground(renderer:THREE.WebGLRenderer){
  let plate:ReturnType<typeof makePlate>|undefined;
  let key='',captures=0,reuses=0,backgroundCalls=0,liveCalls=0;
  const pose=new THREE.Matrix4(),projection=new THREE.Matrix4();
  const lights:THREE.Object3D[]=[];
  function release(){
    plate?.dispose();plate=undefined;key='';lights.length=0;
  }
  function matches(shot:string,camera:THREE.Camera){
    return !!plate&&shot===key&&pose.equals(camera.matrixWorld)&&projection.equals(camera.projectionMatrix);
  }
  function render(shot:string,scene:THREE.Scene,camera:THREE.Camera,output:THREE.WebGLRenderTarget,roots:THREE.Object3D[]){
    const {width,height}=output;
    if(!shot||!roots.length||width*height>maxPixels||renderer.xr.enabled){
      release();renderer.render(scene,camera);return;
    }
    if(plate&&(plate.target.width!==width||plate.target.height!==height))release();
    const reuse=matches(shot,camera);
    plate??=makePlate(width,height);
    const {target,pass,lens}=plate;
    const shadows=renderer.shadowMap;
    const auto=renderer.autoClear,update=shadows.autoUpdate,needed=shadows.needsUpdate;
    const bg=scene.background,mask=camera.layers.mask;
    const layers=new Map<THREE.Object3D,number>();
    function include(object:THREE.Object3D){
      if(layers.has(object)||!object.layers.test(camera.layers))return;
      layers.set(object,object.layers.mask);object.layers.enable(30);
    }
    try{
      // Keep the shadow map from the full scene at the tool prompt. A
      // shadow redraw with hidden roots makes the actor appear to float.
      shadows.autoUpdate=false;shadows.needsUpdate=false;
      if(!reuse){
        key='';lights.length=0;
        const shown=roots.filter(o=>o.visible);
        const calls=renderer.info.render.calls;
        try{
          for(const o of shown)o.visible=false;
          scene.traverseVisible(o=>{if(o instanceof THREE.Light)lights.push(o);});
          renderer.setRenderTarget(target);
          renderer.render(scene,camera);
        }finally{
          for(const o of shown)o.visible=true;
          renderer.setRenderTarget(output);
        }
        backgroundCalls=renderer.info.render.calls-calls;
        key=shot;pose.copy(camera.matrixWorld);projection.copy(camera.projectionMatrix);captures++;
      }else reuses++;
      // Restore *both* buffers. A foreground branch or rock must still
      // occlude a moving hand. The lens also needs real distances for blur.
      renderer.render(pass,lens);
      for(const root of roots)root.traverseVisible(include);
      for(const light of lights)include(light);
      camera.layers.set(30);
      scene.background=null;renderer.autoClear=false;
      const before=renderer.info.render.calls;
      renderer.render(scene,camera);
      liveCalls=renderer.info.render.calls-before;
    }finally{
      camera.layers.mask=mask;
      for(const [o,previous] of layers)o.layers.mask=previous;
      scene.background=bg;renderer.autoClear=auto;
      shadows.autoUpdate=update;shadows.needsUpdate=needed;
    }
  }
  return {render,matches,release,stats:()=>({locked:!!key,captures,reuses,backgroundCalls,liveCalls,
    bytes:plate?plate.target.width*plate.target.height*12:0})};
}
