import * as THREE from 'three';
import type {Point} from '../content/world.ts';
import type {FellingPreview} from '../domain/forestry.ts';
import type {Tree} from '../world/layout.ts';
import {heightAt} from '../world/surface.ts';
import {treeFootRadius} from '../world/tree-dimensions.ts';
import type {Resources} from './resources.ts';

const amber=new THREE.Color('#ffda82'),sage=new THREE.Color('#bce9ca'),umber=new THREE.Color('#463420');
const segments=18;
// A single draw for the tapered stroke, a notched arrowhead and two boot prints.
// Each is inked over a wider, dark silhouette for both sunlit ground and shade.
const capacity=2*(segments*6+6+2*(6+12));

/** Only a view of the checked lane. The boots mark the *destination* of the
 * retreat, not a straight line for the player to follow through obstacles. */
export function createFellingPreview(r:Resources) {
  const group=new THREE.Group();
  group.name='felling-ground-cues';group.visible=false;
  const geometry=r.own(new THREE.BufferGeometry());
  const positions=new THREE.BufferAttribute(new Float32Array(3*capacity),3).setUsage(THREE.DynamicDrawUsage);
  const colors=new THREE.BufferAttribute(new Float32Array(3*capacity),3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position',positions);geometry.setAttribute('color',colors);
  const material=r.own(new THREE.MeshBasicMaterial({
    vertexColors:true,transparent:true,opacity:.86,toneMapped:false,depthWrite:false,
    side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
  }));
  material.forceSinglePass=true;
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='felling-direction-and-refuge';mesh.renderOrder=5;mesh.raycast=()=>{};
  group.add(mesh);
  let previous='';
  function update(tree:Tree|null|undefined,plan:FellingPreview|null|undefined) {
    group.visible=!!tree&&!!plan;
    if(!tree||!plan)return;
    const {direction,retreat,reach}=plan;
    const key=[tree.id,tree.x,tree.z,direction.x,direction.z,retreat.x,retreat.z,reach].join('/');
    if(key===previous)return;
    previous=key;
    const start=Math.max(.65,treeFootRadius(tree)+.15);
    const head=Math.min(1.2,reach*.21);
    const span=Math.max(0,reach-head*.66-start);
    const count=Math.min(segments,Math.max(1,Math.ceil(span/.74)));
    const vx=tree.x-retreat.x,vz=tree.z-retreat.z,length=Math.hypot(vx,vz);
    let n=0;
    for(const outline of [true,false]){
      const lift=outline?.056:.069;
      function vertex(base:Point,dx:number,dz:number,along:number,across:number,color:THREE.Color){
        const x=base.x+dx*along-dz*across,z=base.z+dz*along+dx*across;
        positions.setXYZ(n,x,heightAt(x,z)+lift,z);
        const ink=outline?umber:color;
        colors.setXYZ(n++,ink.r,ink.g,ink.b);
      }
      const stroke=(d:number,w:number)=>vertex(tree,direction.x,direction.z,d,w,amber);
      const pad=outline?.029:0;
      // Dashes contour the slope independently. A thin tail widens toward the tip.
      for(let i=0;i<count;i++){
        const a=start+span*i/count-pad,b=start+span*(i+.74)/count+pad,w=.044+.04*i/count+pad;
        stroke(a,-w);stroke(a,w);stroke(b,w);stroke(b,w);stroke(b,-w);stroke(a,-w);
      }
      for(const side of [-1,1]){
        stroke(reach,0);stroke(reach-head-pad,(head*.53+pad)*side);stroke(reach-head*.62-pad,0);
      }
      if(length<.01)continue;
      for(const side of [-1,1]){
        const boot=(along:number,across:number)=>vertex(retreat,vx/length,vz/length,
          along+side*.044,side*(.16+across),sage);
        const w=.091+pad;
        boot(-.24-pad,-w);boot(-.24-pad,w);boot(-.11+pad,w);
        boot(-.11+pad,w);boot(-.11+pad,-w);boot(-.24-pad,-w);
        const toe=[[-.04-pad,-w],[-.04-pad,w],[.16,w*1.11],[.24+pad,w*.57],[.24+pad,-w*.5],[.16,-w]];
        for(const i of [0,1,2,0,2,3,0,3,4,0,4,5])boot(toe[i][0],toe[i][1]);
      }
    }
    positions.needsUpdate=colors.needsUpdate=true;
    geometry.setDrawRange(0,n);
    // Culling must not include spare vertices at the world origin.
    geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(tree.x,heightAt(tree.x,tree.z),tree.z));
    const point=new THREE.Vector3();
    for(let i=0;i<n;i++)geometry.boundingSphere.expandByPoint(point.fromBufferAttribute(positions,i));
  }
  return {group,update};
}
