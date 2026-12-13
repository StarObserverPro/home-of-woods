import * as THREE from 'three';
import {OVERLOOK_OPTICS as O} from '../content/overlook-optics.ts';
import type {OverlookOpticsMode} from '../content/overlook-optics.ts';
import type {OrbitPose} from './anchored-overlook.ts';
import {navigationOpticsProjection,overlookBufferSize,overlookFocusBands,actorLensWeights,cameraMotionExposureScale,tiltPlaneIntercept,tiltShiftAmount} from './overlook-optics-rules.ts';

export {navigationOpticsProjection,overlookAmount} from './overlook-optics-rules.ts';

/** Call only for navigation. Borrowed cameras retain their own projection. */
export function applyNavigationOptics(camera:THREE.PerspectiveCamera,pose:Pick<OrbitPose,'elevation'|'zoom'>,mobile:boolean){
  const lens=navigationOpticsProjection(pose,camera.aspect,mobile);
  camera.fov=lens.fov;camera.zoom=lens.zoom;
  return lens;
}

const vertexShader=/* glsl */`
varying vec2 vUv;
void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}
`;

const depthFunctions=/* glsl */`
uniform sampler2D tDepth;
uniform float nearClip,farClip,amount;
uniform vec4 focusBand;
uniform vec2 radiusPx,edgeRange;
uniform float closeAmount,nearFocus;
uniform vec4 canopyBand;
uniform mat4 worldFromClip;
uniform vec2 subjectXZ,opticalCenter;
uniform vec4 tiltPlane; // gain, intercept, projected slope, radius
uniform float canopyPx;
#include <packing>
float viewDepth(float raw){return -perspectiveDepthToViewZ(raw,nearClip,farClip);}
vec2 aerialDefocus(vec2 uv,float raw,float distance){
  if(canopyPx<=.0001||amount<=.0001||raw>=.9999999)return vec2(0.);
  vec4 h=worldFromClip*vec4(uv*2.-1.,raw*2.-1.,1.);
  float span=length(h.xz/max(h.w,.000001)-subjectXZ);
  float ridge=smoothstep(canopyBand.z,canopyBand.w,span);
  float layer=smoothstep(canopyBand.x,canopyBand.y,span);
  // A headland in front of the eye keeps more local contrast than the
  // opposite slope at the same distance from camp.
  float viewWeight=.67+.33*smoothstep(.59,1.62,distance/max(nearFocus,1.));
  float canopy=amount*layer*(1.-.80*ridge)*viewWeight;
  if(tiltPlane.x<=.0001)return vec2(canopy,0.);
  // Signed distance from the plane divided by view depth. Trees on a near
  // bluff and a distant slope can share a screen row but focus differently.
  float offset=1.-tiltPlane.y/max(distance,.0001)+tiltPlane.z*(uv.y-opticalCenter.y);
  float tilt=smoothstep(.15,.66,offset)-.94*smoothstep(.20,.88,-offset);
  float outside=smoothstep(${O.tiltProtect.toFixed(1)},${O.tiltRelease.toFixed(1)},span);
  return vec2(canopy,tilt*tiltPlane.x*outside*(1.-.70*ridge));
}
float coc(float distance,float raw){
  if(raw>=.9999999)return 0.;
  float foreground=1.-smoothstep(focusBand.x,focusBand.y,distance);
  float background=smoothstep(focusBand.z,focusBand.w,distance);
  float defocus=1.-nearFocus/max(distance,.0001);
  float closeCoC=smoothstep(.38,.80,defocus)-smoothstep(.65,1.8,-defocus);
  return clamp((background-foreground)*amount+closeCoC*closeAmount,-1.,1.);
}
float edgeWeight(float centerDepth,float sampleDepth){
  float delta=abs(centerDepth-sampleDepth)/max(focusBand.x,min(centerDepth,sampleDepth));
  return 1.-smoothstep(edgeRange.x,edgeRange.y,delta);
}
`;

// Same pixel units and optical axis in both passes. The clip transform
// is calculated once per displayed frame; no history color or velocity target.
const lensFunctions=/* glsl */`
uniform vec2 sourceTexel;
uniform float astigmatismPx,chromaPx,motionScale,motionMax;
uniform vec2 motionGatePx;
uniform mat4 previousFromCurrentClip;
vec2 fieldPosition(vec2 uv){return (uv-opticalCenter)/sourceTexel;}
float fieldHeight(vec2 p){
  vec2 corner=(vec2(.5)+abs(opticalCenter-vec2(.5)))/sourceTexel;
  return clamp(length(p)/max(1.,length(corner)),0.,1.);
}
float astigRadius(vec2 uv,float raw){
  if(raw>=.9999999)return 0.;
  float field=fieldHeight(fieldPosition(uv));
  return astigmatismPx*field*field;
}
vec2 motionVector(vec2 uv,float raw,float distance){
  if(motionScale<=0.||raw>=.9999999)return vec2(0.);
  vec4 oldClip=previousFromCurrentClip*vec4(uv*2.-1.,raw*2.-1.,1.);
  if(oldClip.w<=.00001)return vec2(0.);
  vec2 displacement=(uv-(oldClip.xy/oldClip.w*.5+.5))/sourceTexel*motionScale;
  float exposureLength=length(displacement);
  if(exposureLength<=.0001)return vec2(0.);
  float protectedFocus=1.-smoothstep(.13,.36,abs(distance/max(nearFocus,.001)-1.));
  float gate=smoothstep(motionGatePx.x,motionGatePx.y,exposureLength);
  return displacement/exposureLength*min(exposureLength,motionMax)*gate*(1.-.88*closeAmount*protectedFocus);
}
vec2 opticalOffset(vec2 uv){
  vec2 p=fieldPosition(uv);
  float field=fieldHeight(p);
  return p/max(length(p),.0001)*(.5*chromaPx*field*field*field)*sourceTexel;
}
// Square root of the positive-semidefinite 2x2 PSF covariance.
// The line exposure adds a bounded second moment to the two optical axes.
mat2 kernel(vec2 uv,float radius,float astig,vec2 motion,float signedBlur){
  vec2 p=fieldPosition(uv);
  vec2 r=length(p)>.0001?normalize(p):vec2(1.,0.);
  vec2 t=vec2(-r.y,r.x);
  float rr=radius+astig*mix(.8,.2,smoothstep(-.3,.3,signedBlur));
  float tt=radius+astig*mix(.2,.8,smoothstep(-.3,.3,signedBlur));
  float a=rr*rr*r.x*r.x+tt*tt*t.x*t.x+motion.x*motion.x*.25;
  float b=rr*rr*r.x*r.y+tt*tt*t.x*t.y+motion.x*motion.y*.25;
  float d=rr*rr*r.y*r.y+tt*tt*t.y*t.y+motion.y*motion.y*.25;
  float rootDet=sqrt(max(0.,a*d-b*b));
  float denom=sqrt(max(.000001,a+d+2.*rootDet));
  mat2 k=mat2(a+rootDet,b,b,d+rootDet)/denom;
  float maxSupport=sqrt(max(0.,.5*(a+d+sqrt((a-d)*(a-d)+4.*b*b))));
  return k*min(1.,4.2/max(maxSupport,.0001));
}
`;

const blurFragment=/* glsl */`
varying vec2 vUv;
uniform sampler2D tColor;
${depthFunctions}
${lensFunctions}
void nearCandidate(inout float nearMagnitude,inout float nearCoverage,vec2 pixelOffset){
  vec2 uv=clamp(vUv+pixelOffset*sourceTexel,sourceTexel*.5,vec2(1.)-sourceTexel*.5);
  float raw=texture2D(tDepth,uv).x;
  float candidate=max(-coc(viewDepth(raw),raw),0.);
  float reach=1.-smoothstep(.45,1.1,length(pixelOffset)/max(.0001,candidate*radiusPx.x));
  nearMagnitude=max(nearMagnitude,candidate*step(.0001,reach));
  nearCoverage=max(nearCoverage,candidate*reach);
}
void gather(inout vec3 sum,inout float total,vec2 offset,float baseWeight,float centerDepth,float nearMagnitude){
  vec2 uv=clamp(vUv+offset,sourceTexel*.5,vec2(1.)-sourceTexel*.5);
  float raw=texture2D(tDepth,uv).x;
  // A defocused foreground contour must cross its silhouette. Restrict that
  // mixing to the small, explicitly expanded near CoC. Far-only blur remains
  // bilateral, so a sharp near trunk never collects blurred mountain color.
  float weight=baseWeight*mix(edgeWeight(centerDepth,viewDepth(raw)),1.,step(.0001,nearMagnitude));
  sum+=texture2D(tColor,uv).rgb*weight;total+=weight;
}
void main(){
  float raw=texture2D(tDepth,vUv).x,distance=viewDepth(raw);
  float signedBlur=coc(distance,raw);
  float nearMagnitude=max(-signedBlur,0.),nearCoverage=nearMagnitude;
  float search=radiusPx.x*min(1.,amount+closeAmount);
  if(search>.001){
  nearCandidate(nearMagnitude,nearCoverage,search*vec2(.75,0.));
  nearCandidate(nearMagnitude,nearCoverage,search*vec2(-.75,0.));
  nearCandidate(nearMagnitude,nearCoverage,search*vec2(0.,.75));
  nearCandidate(nearMagnitude,nearCoverage,search*vec2(0.,-.75));
  nearCandidate(nearMagnitude,nearCoverage,search*vec2(.53,.53));
  nearCandidate(nearMagnitude,nearCoverage,search*vec2(-.53,.53));
  nearCandidate(nearMagnitude,nearCoverage,search*vec2(.53,-.53));
  nearCandidate(nearMagnitude,nearCoverage,search*vec2(-.53,-.53));
  }
  float radius=max(nearMagnitude*radiusPx.x,max(signedBlur,0.)*radiusPx.y);
  // Use the existing bilateral gather. Do not dilate a distant crown over
  // the edge of an in-focus tree or classify it as foreground bokeh.
  vec2 aerial=aerialDefocus(vUv,raw,distance);
  float tilt=abs(aerial.y);
  radius=max(radius,max(aerial.x*canopyPx,tilt*tiltPlane.w));
  float astig=astigRadius(vUv,raw);
  vec2 motion=motionVector(vUv,raw,distance);
  mat2 shape=kernel(vUv,radius,astig,motion,signedBlur);
  // Spread the same eight taps across two radii for wider defocus.
  float inner=mix(1.,.53,tilt),total=mix(2.,1.,tilt);
  vec3 sum=texture2D(tColor,vUv).rgb*total;
  if(max(radius,max(astig,length(motion)))>.0001){
    gather(sum,total,sourceTexel*(shape*vec2(inner,0.)),1.,distance,nearMagnitude);
    gather(sum,total,sourceTexel*(shape*vec2(-inner,0.)),1.,distance,nearMagnitude);
    gather(sum,total,sourceTexel*(shape*vec2(0.,inner)),1.,distance,nearMagnitude);
    gather(sum,total,sourceTexel*(shape*vec2(0.,-inner)),1.,distance,nearMagnitude);
    gather(sum,total,sourceTexel*(shape*vec2(.7071,.7071)),.75,distance,nearMagnitude);
    gather(sum,total,sourceTexel*(shape*vec2(-.7071,.7071)),.75,distance,nearMagnitude);
    gather(sum,total,sourceTexel*(shape*vec2(.7071,-.7071)),.75,distance,nearMagnitude);
    gather(sum,total,sourceTexel*(shape*vec2(-.7071,-.7071)),.75,distance,nearMagnitude);
  }
  // Signed CoC retains the expanded near-field coverage for the full-res pass.
  gl_FragColor=vec4(sum/total,nearCoverage>.0001?-nearCoverage:signedBlur);
}
`;

const compositeFragment=/* glsl */`
varying vec2 vUv;
uniform sampler2D tColor,tBlur;
uniform vec2 blurSize;
uniform int debugMode;
${depthFunctions}
${lensFunctions}
void upsample(inout vec3 sum,inout float total,inout float nearCoverage,vec2 pixel,float bilinearWeight,float distance,float centerCoC){
  vec2 uv=(clamp(pixel,vec2(0.),blurSize-1.)+.5)/blurSize;
  vec4 sampleValue=texture2D(tBlur,uv);
  float sampleNear=max(-sampleValue.a,0.);
  float sampleDepth=viewDepth(texture2D(tDepth,uv).x);
  float weight=bilinearWeight*mix(edgeWeight(distance,sampleDepth),1.,step(.0001,sampleNear+max(-centerCoC,0.)));
  sum+=sampleValue.rgb*weight;total+=weight;
  nearCoverage+=sampleNear*bilinearWeight;
}
void main(){
  float raw=texture2D(tDepth,vUv).x,distance=viewDepth(raw);
  float signedBlur=coc(distance,raw);
  vec2 aerial=aerialDefocus(vUv,raw,distance);
  vec3 sharp=texture2D(tColor,vUv).rgb;
  if(debugMode==1){
    float value=log2(1.+distance)/log2(1.+farClip);
    gl_FragColor=vec4(raw>=.9999999?vec3(0.):vec3(value),1.);
  }else if(debugMode==2){
    gl_FragColor=vec4(max(0.,-min(signedBlur,aerial.y))*vec3(.08,.35,1.)+max(0.,max(signedBlur,aerial.y))*vec3(1.,.25,.035)+aerial.x*vec3(.05,.76,.26),1.);
  }else{
    if(chromaPx>.001){
      vec2 offset=opticalOffset(vUv);
      sharp.r=texture2D(tColor,clamp(vUv+offset,sourceTexel*.5,vec2(1.)-sourceTexel*.5)).r;
      sharp.b=texture2D(tColor,clamp(vUv-offset,sourceTexel*.5,vec2(1.)-sourceTexel*.5)).b;
    }
    vec2 pixel=vUv*blurSize-.5,base=floor(pixel),f=fract(pixel);
    vec3 sum=vec3(0.);float total=0.,nearCoverage=0.;
    upsample(sum,total,nearCoverage,base,(1.-f.x)*(1.-f.y),distance,signedBlur);
    upsample(sum,total,nearCoverage,base+vec2(1.,0.),f.x*(1.-f.y),distance,signedBlur);
    upsample(sum,total,nearCoverage,base+vec2(0.,1.),(1.-f.x)*f.y,distance,signedBlur);
    upsample(sum,total,nearCoverage,base+vec2(1.,1.),f.x*f.y,distance,signedBlur);
    vec3 blurred=total>.00001?sum/total:sharp;
    // A broad focused zone retains the exact full-resolution source.
    float opticalWeight=smoothstep(0.,.4,max(abs(signedBlur),nearCoverage));
    opticalWeight=max(opticalWeight,max(.80*aerial.x,.97*abs(aerial.y)));
    float movingWeight=smoothstep(.25,1.5,length(motionVector(vUv,raw,distance))*.5);
    float astigWeight=.65*smoothstep(.2,1.2,astigRadius(vUv,raw));
    gl_FragColor=vec4(mix(sharp,blurred,max(opticalWeight,max(movingWeight,astigWeight))),1.);
    #include <tonemapping_fragment>
  }
  #include <colorspace_fragment>
}
`;

export type OverlookFrame={amount:number;focusDistance:number;compact?:boolean;tiltSubjectY?:number;
  foreground?:THREE.Scene;subject?:{x:number;z:number};actorDistance?:number;nearFocusDistance?:number;motion?:boolean;historyKey?:string};

/**
 * One full-resolution HDR scene/depth capture, one half-resolution bilateral
 * gather with bounded foreground CoC expansion, one depth-aware output
 * composite. No scene-depth redraw or RAF.
 * Scene materials write linear HDR in the target; the final material owns the
 * renderer's tone mapping and output transfer exactly once. DOM HUD and the
 * existing weather lens are composed afterwards by their respective owners.
 */
export function createOverlookOptics(renderer:THREE.WebGLRenderer,mode:OverlookOpticsMode='final'){
  let enabled=mode!=='off',debugMode:OverlookOpticsMode=mode,disposed=false,active=false,frames=0;
  let capture:THREE.WebGLRenderTarget|null=null,blur:THREE.WebGLRenderTarget|null=null;
  let size=overlookBufferSize(1,1,false),lastFocus=110,lastAmount=0;
  let lastWeights=actorLensWeights(0),lastMotionScale=0,lastChroma=0,lastAstig=0;
  let historyAt:number|null=null,historyKey='',historyWidth=0,historyHeight=0;
  const previousVP=new THREE.Matrix4(),currentVP=new THREE.Matrix4(),inverseVP=new THREE.Matrix4();
  const resetMotion=()=>{historyAt=null;lastMotionScale=0;};
  const supported=renderer.extensions.has('EXT_color_buffer_float');
  const drawingSize=new THREE.Vector2(),savedViewport=new THREE.Vector4(),savedScissor=new THREE.Vector4();
  const uniforms={
    tColor:{value:null as THREE.Texture|null},tDepth:{value:null as THREE.Texture|null},tBlur:{value:null as THREE.Texture|null},
    canopyBand:{value:new THREE.Vector4(O.canopyStart,O.canopyFull,O.canopyFalloff,O.canopyEnd)},
    tiltPlane:{value:new THREE.Vector4(0,0,0,0)},
    worldFromClip:{value:inverseVP},subjectXZ:{value:new THREE.Vector2()},canopyPx:{value:0},
    nearClip:{value:.1},farClip:{value:3200},amount:{value:0},focusBand:{value:new THREE.Vector4()},
    radiusPx:{value:new THREE.Vector2()},edgeRange:{value:new THREE.Vector2(O.edgeRelativeStart,O.edgeRelativeEnd)},
    closeAmount:{value:0},nearFocus:{value:14},astigmatismPx:{value:0},chromaPx:{value:0},motionScale:{value:0},motionMax:{value:O.motionMaxLengthPx as number},
    motionGatePx:{value:new THREE.Vector2(O.motionDeadzonePxPerSecond*O.motionExposureSeconds,O.motionFullPxPerSecond*O.motionExposureSeconds)},
    opticalCenter:{value:new THREE.Vector2(.5,.5)},previousFromCurrentClip:{value:new THREE.Matrix4()},
    sourceTexel:{value:new THREE.Vector2(1,1)},blurSize:{value:new THREE.Vector2(1,1)},debugMode:{value:0},
  };
  const gatherMaterial=new THREE.ShaderMaterial({name:'overlook-depth-aware-gather',uniforms,vertexShader,fragmentShader:blurFragment,depthTest:false,depthWrite:false,toneMapped:false});
  const compositeMaterial=new THREE.ShaderMaterial({name:'overlook-depth-aware-output',uniforms,vertexShader,fragmentShader:compositeFragment,depthTest:false,depthWrite:false,toneMapped:true});
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,2,0,0,2],2));
  const triangle=new THREE.Mesh(geometry,gatherMaterial);triangle.frustumCulled=false;
  const passScene=new THREE.Scene();passScene.add(triangle);
  const passCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);

  const resize=(width:number,height:number,compact=false)=>{
    if(disposed||!supported)return;
    size=overlookBufferSize(width,height,compact);
    // ResizeObserver may run before the first aerial frame. Keep that path free
    // of framebuffer allocations, just like ordinary amount-zero navigation.
    if(!capture&&!active)return;
    if(!capture){
      capture=new THREE.WebGLRenderTarget(size.width,size.height,{type:THREE.HalfFloatType,depthBuffer:true,stencilBuffer:false,generateMipmaps:false});
      capture.texture.name='overlook-linear-hdr';capture.texture.colorSpace=THREE.LinearSRGBColorSpace;
      capture.depthTexture=new THREE.DepthTexture(size.width,size.height,THREE.UnsignedIntType);
      capture.depthTexture.name='overlook-scene-depth';
      blur=new THREE.WebGLRenderTarget(size.blurWidth,size.blurHeight,{type:THREE.HalfFloatType,depthBuffer:false,stencilBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,generateMipmaps:false});
      blur.texture.name='overlook-filtered-hdr-signed-coc';blur.texture.colorSpace=THREE.LinearSRGBColorSpace;
      uniforms.tColor.value=capture.texture;uniforms.tDepth.value=capture.depthTexture;uniforms.tBlur.value=blur.texture;
    }else{
      capture.setSize(size.width,size.height);blur!.setSize(size.blurWidth,size.blurHeight);
    }
    uniforms.sourceTexel.value.set(1/size.width,1/size.height);
    uniforms.blurSize.value.set(size.blurWidth,size.blurHeight);
  };

  // A trip keeps the valley state but never samples its screen buffers.
  // The next active frame allocates at the then-current viewport size.
  function releaseTargets(){
    capture?.dispose();blur?.dispose();capture=null;blur=null;
    uniforms.tColor.value=uniforms.tDepth.value=uniforms.tBlur.value=null;
    active=false;resetMotion();
  }

  return {
    releaseTargets,
    setEnabled(value:boolean){if(enabled!==value)resetMotion();enabled=value;if(value&&debugMode==='off')debugMode='final';if(!value)active=false;},
    setMode(value:OverlookOpticsMode){if(value!==debugMode)resetMotion();debugMode=value;enabled=value!=='off';},
    resetMotion,
    suspend(){active=false;lastAmount=0;lastWeights=actorLensWeights(0);lastChroma=lastAstig=0;resetMotion();},
    resize,
    render(scene:THREE.Scene,camera:THREE.PerspectiveCamera,frame:OverlookFrame,drawCapture?:(output:THREE.WebGLRenderTarget)=>void){
      if(disposed)return;
      lastAmount=THREE.MathUtils.clamp(Number.isFinite(frame.amount)?frame.amount:0,0,1);
      lastFocus=overlookFocusBands(frame.focusDistance).focus;
      const distanceDriven=frame.actorDistance!==undefined;
      lastWeights=actorLensWeights(frame.actorDistance??0);
      const panorama=distanceDriven?lastWeights.panorama:lastAmount;
      const compactScale=frame.compact ? .8 : 1;
      lastChroma=lastWeights.close*O.chromaticSeparationPx*compactScale;
      lastAstig=lastWeights.astigmatism*O.astigmatismRadiusPx*compactScale;
      renderer.getDrawingBufferSize(drawingSize);
      camera.updateMatrixWorld(true);
      currentVP.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      const now=performance.now(),key=frame.historyKey??'';
      const stableHistory=historyAt!==null&&key===historyKey&&historyWidth===drawingSize.x&&historyHeight===drawingSize.y;
      const changed=!currentVP.equals(previousVP);
      lastMotionScale=stableHistory&&changed&&frame.motion&&historyAt!==null
        ? cameraMotionExposureScale((now-historyAt)/1000):0;
      if(panorama>.0001||lastMotionScale>0)inverseVP.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
      if(lastMotionScale>0){
        uniforms.previousFromCurrentClip.value.multiplyMatrices(previousVP,inverseVP);
      }
      previousVP.copy(currentVP);historyAt=now;historyKey=key;historyWidth=drawingSize.x;historyHeight=drawingSize.y;
      active=supported&&enabled&&(panorama>.0001||lastWeights.close>.0001||lastAstig>.001||lastMotionScale>0||debugMode==='depth'||debugMode==='coc');
      if(!active){renderer.render(scene,camera);return;}
      const requested=overlookBufferSize(drawingSize.x,drawingSize.y,!!frame.compact);
      if(!capture||size.width!==requested.width||size.height!==requested.height||size.blurWidth!==requested.blurWidth||size.blurHeight!==requested.blurHeight)
        resize(drawingSize.x,drawingSize.y,!!frame.compact);
      const bands=overlookFocusBands(lastFocus);
      uniforms.focusBand.value.set(bands.nearFull,bands.nearSharp,bands.farSharp,bands.farFull);
      uniforms.nearClip.value=camera.near;uniforms.farClip.value=camera.far;uniforms.amount.value=panorama;
      uniforms.closeAmount.value=lastWeights.close;
      uniforms.nearFocus.value=Number.isFinite(frame.nearFocusDistance)?Math.max(.5,frame.nearFocusDistance!):lastFocus;
      uniforms.chromaPx.value=lastChroma;uniforms.astigmatismPx.value=lastAstig;uniforms.motionScale.value=lastMotionScale;
      uniforms.motionMax.value=O.motionMaxLengthPx*compactScale;
      uniforms.opticalCenter.value.set(.5-.5*camera.projectionMatrix.elements[8],.5-.5*camera.projectionMatrix.elements[9]);
      const pixelRatio=renderer.getPixelRatio();
      uniforms.subjectXZ.value.set(frame.subject?.x??0,frame.subject?.z??0);
      uniforms.canopyPx.value=frame.subject?(frame.compact?O.compactCanopyRadiusPx:O.canopyRadiusPx)*pixelRatio:0;
      const plane=uniforms.tiltPlane.value;
      if(frame.subject&&frame.tiltSubjectY!==undefined&&Number.isFinite(frame.tiltSubjectY)){
        const view=camera.matrixWorldInverse.elements;
        const eyeY=view[1]*frame.subject.x+view[5]*frame.tiltSubjectY+view[9]*frame.subject.z+view[13];
        plane.set(tiltShiftAmount(frame.actorDistance??0,camera.matrixWorld.elements[9]),
          tiltPlaneIntercept(uniforms.nearFocus.value,eyeY),2*O.tiltSlope/camera.projectionMatrix.elements[5],
          (frame.compact?O.compactTiltRadiusPx:O.tiltRadiusPx)*pixelRatio);
      }else plane.set(0,0,0,0);
      uniforms.radiusPx.value.set(
        THREE.MathUtils.lerp((frame.compact?O.compactNearRadiusPx:O.nearRadiusPx)*pixelRatio,O.closeNearRadiusPx*compactScale,lastWeights.close),
        THREE.MathUtils.lerp((frame.compact?O.compactFarRadiusPx:O.farRadiusPx)*pixelRatio,O.closeFarRadiusPx*compactScale,lastWeights.close));
      uniforms.debugMode.value=debugMode==='depth'?1:debugMode==='coc'?2:0;
      const previousTarget=renderer.getRenderTarget(),previousAutoClear=renderer.autoClear,previousScissorTest=renderer.getScissorTest();
      renderer.getViewport(savedViewport);renderer.getScissor(savedScissor);
      try{
        renderer.autoClear=true;renderer.setScissorTest(false);
        renderer.setRenderTarget(capture);
        if(drawCapture&&capture)drawCapture(capture);else renderer.render(scene,camera);
        if(debugMode==='final'){
          if(frame.foreground){
            renderer.autoClear=false;renderer.render(frame.foreground,camera);renderer.autoClear=true;
          }
          triangle.material=gatherMaterial;renderer.setRenderTarget(blur);renderer.render(passScene,passCamera);
        }
        triangle.material=compositeMaterial;renderer.setRenderTarget(previousTarget);
        renderer.setViewport(savedViewport);renderer.setScissor(savedScissor);renderer.setScissorTest(previousScissorTest);
        renderer.render(passScene,passCamera);frames++;
      }finally{
        renderer.setRenderTarget(previousTarget);renderer.setViewport(savedViewport);renderer.setScissor(savedScissor);
        renderer.setScissorTest(previousScissorTest);renderer.autoClear=previousAutoClear;
      }
    },
    stats(){return {enabled,mode:debugMode,active,supported,frames,amount:lastAmount,focusDistance:lastFocus,
      lensWeights:lastWeights,chromaticSeparationPx:lastChroma,astigmatismRadiusPx:lastAstig,motionExposureScale:lastMotionScale,
      motionMaxLengthPx:uniforms.motionMax.value,nearFocusDistance:uniforms.nearFocus.value,
      tiltShiftAmount:active?uniforms.tiltPlane.value.x:0,tiltRadiusPx:active?uniforms.tiltPlane.value.x*uniforms.tiltPlane.value.w:0,
      canopyRadiusPx:active?uniforms.canopyPx.value*uniforms.amount.value:0,focusBand:overlookFocusBands(lastFocus),targets:capture?2:0,sceneResolution:capture?[size.width,size.height]:null,
      blurResolution:blur?[size.blurWidth,size.blurHeight]:null,estimatedBytes:capture?size.estimatedBytes:0,
      sceneFormat:'RGBA16F + depth24',blurFormat:'RGBA16F (RGB + signed CoC)',samples:0,
      extraFullscreenPasses:active?(debugMode==='final'?2:1):0,blurTaps:9,nearCoCDepthTaps:8,
      depthPrepass:false,disposed};},
    dispose(){
      if(disposed)return;disposed=true;active=false;
      releaseTargets();
      geometry.dispose();gatherMaterial.dispose();compositeMaterial.dispose();passScene.clear();
    },
  };
}
