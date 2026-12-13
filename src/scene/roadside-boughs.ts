import * as THREE from 'three';
import {LANDSCAPE_ROUTES} from '../content/landscape-routes.ts';
import type {Tree} from '../world/layout.ts';
import {mainRouteFrameAt,routeFrameAt} from '../world/ground-cover.ts';
import {heightAt} from '../world/surface.ts';

const extensions=LANDSCAPE_ROUTES.map(r=>({
  points:r.points.map(([x,z])=>({x,z})),width:r.width,
}));

/** In source space, before the action adapter and instance transform.
 * Retain a walking shoulder around short saplings. Elsewhere leave room
 * for a pack next to the tread. Higher branches can still roof the path. */
export function boughClearance(tree:Tree,species:number,tall:boolean){
  // Background scenery beyond any walkable region uses a separate
  // enlargement pass and never shares a trail with the character.
  if(tree.role==='scenery'&&!tree.regionId)return null;
  const young=tree.woodland?.layer==='young';
  if(!young&&(tree.woodland||species!==1&&species!==2))return null;
  const {x,z,scale}=tree;
  let road=mainRouteFrameAt(x,z);
  for(const {points,width} of extensions){
    const frame=routeFrameAt(points,x,z,width);
    if(frame.distance-width<road.distance-road.width)road=frame;
  }
  const room=road.distance-road.width-(young ? 1.36 : .35);
  const reach=young ? 1.15 : (species===1 ? 2.9 : 2.6)*(tall ? 1.4 : 1);
  if(room>scale*reach)return null;
  const sign=Math.sign(road.cross)||1,dx=sign*road.tangentZ,dz=-sign*road.tangentX;
  const uphill=Math.max(0,heightAt(x+dx*road.distance,z+dz*road.distance)-heightAt(x,z));
  const angle=Math.atan2(dz,dx)+tree.variant*Math.PI*2;
  // The old kit stretches the radial cut section independently of height.
  // Use its upper radial allowance and the unstretched height for clearance.
  return {nx:Math.cos(angle),nz:Math.sin(angle),limit:Math.max(.3,room/(scale*(young ? 1 : 1.1))),
    head:(2.65+uphill)/(scale*(young ? 1 : .74)),trimTwigs:young&&tree.role==='scenery'};
}
export type BoughClearance=NonNullable<ReturnType<typeof boughClearance>>;

/** Compress only the outer reach towards the road. The tangent and the
 * opposite side retain their original span. Use the inverse transpose of
 * this smooth bend to preserve shared edge normals and crown shading. */
export function trimRoadsideBoughs(source:THREE.Group,{nx,nz,limit,head,trimTwigs}:BoughClearance){
  const normal=new THREE.Vector3(),start=limit*.57,remaining=limit-start;
  for(const mesh of source.children){
    if(!(mesh instanceof THREE.Mesh)||(mesh.name!=='crown'&&!(trimTwigs&&mesh.name==='wood-branch')))continue;
    const g=mesh.geometry as THREE.BufferGeometry,p=g.getAttribute('position'),n=g.getAttribute('normal');
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i),s=x*nx+z*nz-start;
      if(s<=0||y>=head+1.5)continue;
      const t=Math.max(0,(y-head)/1.5),weight=1-t*t*(3-2*t);
      const ratio=remaining/(remaining+s),shift=s*(1-ratio);
      p.setXYZ(i,x-nx*shift*weight,y,z-nz*shift*weight);
      normal.fromBufferAttribute(n,i);
      const forward=normal.x*nx+normal.z*nz,adjusted=forward/(1-weight+weight*ratio*ratio);
      normal.x+=nx*(adjusted-forward);normal.z+=nz*(adjusted-forward);
      normal.y-=adjusted*shift*4*t*(1-t);
      normal.normalize();n.setXYZ(i,normal.x,normal.y,normal.z);
    }
    g.computeBoundingBox();g.computeBoundingSphere();
  }
}
