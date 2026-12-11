import * as THREE from 'three';
import {VegetationBuilder,vegetationNoise} from './expedition-vegetation-geometry.ts';

// Species colour stays dominant. Each existing template has a stable flush
// of blue-green needles or sunnier olive tips, shared by both detail tiers.
export function campLeafTint(base:THREE.Color,seed:number,conifer:boolean) {
  const cool=seed%2===0;
  const pigment=conifer ? (cool?'#397968':'#839848') : (cool?'#58965e':'#b6b552');
  return base.clone().lerp(new THREE.Color(pigment),conifer?.43:.35);
}

/** Broad pigment gradient on each closed spray. A tree-wide Y gradient
 * would turn the entire bottom whorl dark, including its exposed top. */
function shadeLobe(geometry:THREE.BufferGeometry,start:number,count:number){
  const p=geometry.getAttribute('position'),c=geometry.getAttribute('color');
  let low=Infinity,high=-Infinity;
  for(let i=start;i<start+count;i++){low=Math.min(low,p.getY(i));high=Math.max(high,p.getY(i));}
  const span=Math.max(.001,high-low);
  for(let i=start;i<start+count;i++){
    const light=THREE.MathUtils.smoothstep((p.getY(i)-low)/span,.04,.97);
    c.setXYZ(i,c.getX(i)*(.61+.91*light),c.getY(i)*(.70+.63*light),c.getZ(i)*(.92+.13*light));
  }
}

/** Use the builder's own piece boundaries, before any merges, so the
 * underside and leading shoulder of every individual fan survive packing. */
export class CampCrownBuilder extends VegetationBuilder {
  private readonly counts:number[]=[];
  override add(g:THREE.BufferGeometry,color:THREE.ColorRepresentation,bark=0){
    this.counts.push(g.index?.count??g.attributes.position.count);
    super.add(g,color,bark);
  }
  override finish(){
    const g=super.finish();
    if(g){
      let start=0;
      for(const count of this.counts){shadeLobe(g,start,count);start+=count;}
    }
    return g;
  }
}

/** Camp-only pass over the shared older species kit. The expedition kit
 * keeps its own foliage palette and plant envelope. No new faces or draws. */
export function dressCampCrowns(root:THREE.Group,species:number,seed:number){
  let slot=0;
  const needle=species<3;
  for(const mesh of root.children){
    if(!(mesh instanceof THREE.Mesh)||mesh.name!=='crown')continue;
    const g=mesh.geometry as THREE.BufferGeometry,p=g.getAttribute('position');
    const m=mesh.material as THREE.MeshStandardMaterial;
    // All lobes on this template share one material. Transfer its pigment
    // to the vertex stream exactly once before the action/standing split.
    const base=campLeafTint(m.color,seed,needle);
    const phase=vegetationNoise(seed+slot*137)*Math.PI*2;
    const tint=base.multiplyScalar(.89+.24*vegetationNoise(seed+slot*97+5));
    const c=new THREE.BufferAttribute(new Float32Array(p.count*3),3);
    g.setAttribute('color',c);
    if(species===1||species===2){
      g.computeBoundingBox();
      const box=g.boundingBox!,span=box.max.y-box.min.y;
      const centerX=(box.min.x+box.max.x)*.5,centerZ=(box.min.z+box.max.z)*.5;
      for(let i=0;i<p.count;i++){
        const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
        // Keep the leader and the centre of the cap attached to the stem.
        // Every copy of a rim point follows the same angular sweep.
        if(y>box.min.y+.1*span||Math.hypot(x-centerX,z-centerZ)<.1*span)continue;
        const a=Math.atan2(z-centerZ,x-centerX);
        const shoulder=Math.sin(3*a+phase),sweep=Math.cos(a-phase);
        const flare=.94+.105*shoulder+.09*sweep;
        p.setXYZ(i,centerX+(x-centerX)*flare,y+span*(.052+.096*shoulder-.057*sweep),centerZ+(z-centerZ)*flare);
      }
      g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
    }
    for(let i=0;i<p.count;i++)c.setXYZ(i,tint.r,tint.g,tint.b);
    shadeLobe(g,0,p.count);slot++;
  }
  for(const mesh of root.children)if(mesh instanceof THREE.Mesh&&mesh.name==='crown'){
    mesh.material.color.set(0xffffff);mesh.material.vertexColors=true;
  }
  return root;
}
