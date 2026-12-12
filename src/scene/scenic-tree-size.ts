import * as THREE from 'three';
import {rainierDensityAt} from '../content/rainier-ecology.ts';
import {bridgeClearance} from '../world/camp-woodland.ts';
import {sampleGorgeLandform} from '../world/gorge-landform.ts';
import {routeDistance} from '../world/horizon.js';
import type {Tree} from '../world/layout.ts';
import {heightAt, pathDistance, riverX, slopeAt, smooth} from '../world/surface.ts';

export type ScenicCrown = {radius:number; height:number};

/** Older decorative trees were fitted to a much smaller valley. Give their
 * silhouettes room to meet the outer stands, leaving the playable roster,
 * source templates and bridge clearances intact. This is evaluated once
 * before building any bounds, shadow sources or draw matrices. */
export function renderScenicTree(tree:Tree, crown:ScenicCrown):Tree {
  const {x,z}=tree;
  if(tree.role!=='scenery'||tree.woodland||tree.regionId||bridgeClearance(x,z))return tree;
  const bank=Math.abs(x-riverX(z)),slope=slopeAt(x,z);
  const shelter=rainierDensityAt({x,z,height:heightAt(x,z),bankDistance:bank,slope});
  const room=Math.min(
    smooth(15,31,bank),
    smooth(5,13,Math.min(pathDistance(x,z),routeDistance(x,z))),
    1-smooth(.52,1.08,slope),
    1-smooth(.16,.62,sampleGorgeLandform(x,z).exposedRock),
  );
  if(room<=0)return tree;
  // Preserve the seed's local stature differences as well as individual
  // openings inside a stand. Broad crowns reach the span limit first.
  const growth=(.58+.69*shelter+.26*tree.variant)*room;
  const scale=Math.min(tree.scale*(1+growth),5.7/crown.radius);
  return scale>tree.scale?{...tree,scale}:tree;
}

/** The standing and action adapters grow only the part above the collar.
 * Broaden each cluster around its own point on the branch. */
export function raiseRetainedCrown(root:THREE.Group,species:number,variant:number){
  root.userData.upperGrowth=1.98+.24*variant;
  const width=(species===0?1.48:1.33)+.07*variant;
  const center=new THREE.Vector3();
  for(const child of root.children){
    if(!(child instanceof THREE.Mesh)||child.name!=='crown')continue;
    const g=child.geometry as THREE.BufferGeometry;
    g.computeBoundingBox();g.boundingBox!.getCenter(center);
    g.translate(-center.x,0,-center.z).scale(width,1,width).translate(center.x,0,center.z);
  }
}
