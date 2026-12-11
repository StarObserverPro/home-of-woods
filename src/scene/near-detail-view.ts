import type {Camera,Frustum,Sphere} from 'three';
import {NEAR_DETAIL} from '../content/forest-detail.ts';

/** A detached camera can still see back into the actor's neighbourhood.
 * Cap only the small decoration layer, leaving the scene camera unchanged. */
export function inDetailView(camera:Camera,frustum:Frustum,bounds:Sphere){
  const eye=camera.matrixWorld.elements,p=bounds.center;
  const dx=p.x-eye[12],dy=p.y-eye[13],dz=p.z-eye[14];
  return dx*dx+dy*dy+dz*dz<=(NEAR_DETAIL.eyeLimit+bounds.radius)**2&&frustum.intersectsSphere(bounds);
}
