import {CAMERA} from '../content/world.ts';
import {OVERLOOK} from '../content/camera.ts';
import {OVERLOOK_OPTICS as O} from '../content/overlook-optics.ts';
import type {OrbitPose} from './anchored-overlook.ts';

const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
const smooth=(a:number,b:number,v:number)=>{
  const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);
};

/** No temporal state: actual and predicted navigation use precisely this lens. */
type NavigationLensPose = Pick<OrbitPose,'elevation'|'zoom'> & Partial<Pick<OrbitPose,'distance'>>;

export function overlookAmount(pose:NavigationLensPose){
  if(!Number.isFinite(pose.elevation)||!Number.isFinite(pose.zoom))return 0;
  const far=pose.distance===undefined?1:smooth(CAMERA.distance,OVERLOOK.distance,pose.distance);
  return Math.max(far*smooth(OVERLOOK.enterElevation,O.fullElevation,pose.elevation),
    1-smooth(O.fullZoom,OVERLOOK.enterZoom,pose.zoom));
}

/** Target only: the existing orbit controller advances this radius at its distanceRate. */
export function navigationDollyScale(zoom:number){
  if(!Number.isFinite(zoom))return 1;
  return 1+(O.maxDollyScale-1)*(1-smooth(O.fullZoom,OVERLOOK.enterZoom,zoom));
}

export function navigationOpticsProjection(pose:NavigationLensPose,aspect:number,mobile:boolean){
  const safeAspect=Number.isFinite(aspect)&&aspect>0?aspect:1;
  const poseZoom=Number.isFinite(pose.zoom)?Math.max(.01,pose.zoom):CAMERA.zoom;
  const amount=overlookAmount(pose);
  const defaultZoom=poseZoom*(mobile?1.45:1);
  const wideFraction=clamp((poseZoom-CAMERA.minZoom)/(CAMERA.zoom-CAMERA.minZoom),0,1);
  // The normal 16 mm panorama expands to at most 12 mm on an extra-wide
  // viewport; moving the eye farther than 2x would enter the valley shoulders.
  const minimumFocalLengthMm=clamp(O.filmLongEdgeMm/(2*Math.max(1,safeAspect)*Math.tan(O.panoramaMinVerticalFov*Math.PI/360)),
    O.wideViewportMinFocalLengthMm,O.widestFocalLengthMm);
  const authoredFocalLengthMm=(minimumFocalLengthMm+(O.overviewFocalLengthMm-minimumFocalLengthMm)*wideFraction)
    *Math.max(1,poseZoom/CAMERA.zoom);
  const baseTan=Math.tan(O.baseVerticalFov*Math.PI/360);
  const viewHeightMm=O.filmLongEdgeMm/Math.max(1,safeAspect);
  // Lifting alone must not narrow the pre-existing ground view. Preserve that
  // image-plane extent, including its ordinary zoom-in scaling, when wider.
  const groundTan=baseTan/(Math.max(CAMERA.zoom,poseZoom)*(mobile?1.45:1));
  const aerialTan=Math.max(viewHeightMm/(2*authoredFocalLengthMm),groundTan);
  const focalLengthMm=viewHeightMm/(2*aerialTan);
  // Interpolating the image-plane extent avoids two stacked camera smoothers.
  const tanHalf=baseTan/defaultZoom+(aerialTan-baseTan/defaultZoom)*amount;
  const zoom=amount===0?defaultZoom:baseTan/tanHalf;
  return {fov:O.baseVerticalFov,zoom,amount,focalLengthMm,dollyScale:navigationDollyScale(poseZoom),
    verticalFov:2*Math.atan(tanHalf)*180/Math.PI,
    horizontalFov:2*Math.atan(tanHalf*safeAspect)*180/Math.PI};
}

/** Preserve a borrowed close view's lens when the navigation owner resumes. */
export function navigationZoomForProjection(projectedZoom:number,elevation:number,aspect:number,mobile:boolean,distance=CAMERA.distance){
  let lo=CAMERA.minZoom,hi=CAMERA.maxZoom;
  for(let i=0;i<48;i++){
    const mid=(lo+hi)/2;
    if(navigationOpticsProjection({elevation,zoom:mid,distance},aspect,mobile).zoom<projectedZoom)lo=mid;else hi=mid;
  }
  return (lo+hi)/2;
}

export function overlookFocusBands(focusDistance:number){
  const focus=Number.isFinite(focusDistance)?Math.max(1,focusDistance):110;
  return {focus,nearFull:focus*O.nearFullFocusRatio,nearSharp:focus*O.nearSharpFocusRatio,
    farSharp:focus*O.farSharpFocusRatio,farFull:focus*O.farFullFocusRatio};
}

/** Signed normalized blur: negative foreground, positive far field, zero sky/sharp band. */
export function overlookCoC(viewDepth:number,focusDistance:number,amount=1,sky=false){
  if(sky||!Number.isFinite(viewDepth)||viewDepth<=0||!Number.isFinite(amount)||amount<=0)return 0;
  const b=overlookFocusBands(focusDistance);
  return (smooth(b.farSharp,b.farFull,viewDepth)-(1-smooth(b.nearFull,b.nearSharp,viewDepth)))
    *clamp(Number.isFinite(amount)?amount:0,0,1);
}

/** Horizontal world distance to the subject, not screen height or focus depth. */
export function canopyDefocus(distance:number,actorDistance:number,relativeDepth=1){
  if(!Number.isFinite(distance))return 0;
  return actorLensWeights(actorDistance).panorama*smooth(O.canopyStart,O.canopyFull,distance)
    *(1-.8*smooth(O.canopyFalloff,O.canopyEnd,distance))*(.67+.33*smooth(.59,1.62,relativeDepth));
}

/** The optical axis of the current, terrain-adjusted camera drives both
 * directions of travel. A level telephoto view keeps the original lens. */
export function tiltShiftAmount(actorDistance:number,sinPitch:number){
  if(!Number.isFinite(actorDistance)||!Number.isFinite(sinPitch))return 0;
  return smooth(O.tiltStart,O.tiltFull,actorDistance)*smooth(O.tiltStartSin,O.tiltFullSin,sinPitch);
}

/** In eye space a positive view depth d is -Z. The plane through the subject
 * satisfies d + slope*y = intercept. The shader divides by d before gating. */
export function tiltPlaneIntercept(subjectDepth:number,subjectViewY:number){
  return subjectDepth+O.tiltSlope*subjectViewY;
}

export function overlookBufferSize(width:number,height:number,compact:boolean){
  const w=Math.max(1,Math.round(Number.isFinite(width)?width:1));
  const h=Math.max(1,Math.round(Number.isFinite(height)?height:1));
  const scale=compact?O.compactBlurScale:O.blurScale;
  const blurWidth=Math.max(1,Math.ceil(w*scale)),blurHeight=Math.max(1,Math.ceil(h*scale));
  // RGBA16F scene + DEPTH_COMPONENT24 (budgeted as 32 bits), RGBA16F blur.
  return {width:w,height:h,blurWidth,blurHeight,estimatedBytes:w*h*12+blurWidth*blurHeight*8};
}

/** Perspective depth is non-linear; mirror of packing.glsl's reconstruction. */
export function perspectiveViewDistance(depth:number,near:number,far:number){
  return near*far/(far-(far-near)*clamp(depth,0,1));
}

/** Optical weights use actual eye-to-actor distance, independent of subject depth. */
export function actorLensWeights(distance:number){
  if(!Number.isFinite(distance)||distance<=0)return {close:0,astigmatism:0,panorama:0};
  const outside=smooth(O.closeLensStart,O.closeLensEnd,distance);
  return {close:1-outside,astigmatism:outside,panorama:smooth(O.panoramaStart,O.panoramaEnd,distance)};
}

/** Signed artistic reciprocal-depth CoC; keep the actor and nearby work plane clear. */
export function closeLensCoC(depth:number,focus:number,sky=false){
  if(sky||!Number.isFinite(depth)||!Number.isFinite(focus)||depth<=0||focus<=0)return 0;
  const defocus=1-focus/depth;
  return smooth(.38,.80,defocus)-smooth(.65,1.8,-defocus);
}

/** Full exposure length, not radius, in actual render pixels. */
export function cameraMotionLengthPx(speedPxPerSecond:number,compact=false){
  if(!Number.isFinite(speedPxPerSecond)||speedPxPerSecond<=0)return 0;
  return Math.min(O.motionMaxLengthPx*(compact ? .8 : 1),speedPxPerSecond*O.motionExposureSeconds)
    *smooth(O.motionDeadzonePxPerSecond,O.motionFullPxPerSecond,speedPxPerSecond);
}
export function cameraMotionExposureScale(seconds:number){
  return Number.isFinite(seconds)&&seconds>=.002&&seconds<=O.motionMaxFrameSeconds
    ? O.motionExposureSeconds/seconds:0;
}
