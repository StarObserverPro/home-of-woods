import {foodSurface} from './hearth-food.ts';
import * as THREE from 'three';
import type {Resources} from './resources.ts';

/** A single portion in pot/hand world units. Its flat underside sits at bottomY. */
export const OAT_FLATBREAD = {halfWidth:.205,halfDepth:.184,bottomY:-.029} as const;

// Closed rings from the flat underside, through the soft edge, to the slightly domed top.
const profile = [
  {radius:.83,y:OAT_FLATBREAD.bottomY,color:'#bf8951'},
  {radius:.99,y:-.017,color:'#bd8145'},
  {radius:1.01,y:.006,color:'#ce9755'},
  {radius:.89,y:.021,color:'#dfac65'},
  {radius:.58,y:.027,color:'#edbd73'},
  {radius:.29,y:.030,color:'#edbc74'},
] as const;
const segments = 16;
const rawColor = new THREE.Color(1,.98,.91);
const toastedColor = new THREE.Color(.94,.81,.66);

function buildFlatbreadGeometry() {
  const positions:number[] = [], colors:number[] = [], indices:number[] = [];
  const browning = new THREE.Color('#9c542a');
  const color = new THREE.Color();
  const vertex = (x:number,y:number,z:number,tone:THREE.Color) => {
    const index = positions.length/3;
    positions.push(x,y,z);
    colors.push(tone.r,tone.g,tone.b);
    return index;
  };

  const bottom = vertex(0,OAT_FLATBREAD.bottomY,0,new THREE.Color('#ad7440'));
  const rings = profile.map((section,ring) => {
    const base = new THREE.Color(section.color);
    return Array.from({length:segments},(_,segment) => {
      const angle = segment/segments*Math.PI*2;
      const irregularity = 1 + .065*Math.sin(angle*3+.4) + .033*Math.sin(angle*5-1.2);
      const x = Math.cos(angle)*section.radius*irregularity*OAT_FLATBREAD.halfWidth;
      const z = Math.sin(angle)*section.radius*irregularity*OAT_FLATBREAD.halfDepth;
      const y = section.y + (ring===0?0:.0025*Math.sin(angle*4+ring*.7));
      const mottles = Math.max(0,Math.sin(x*43+z*27+1.1)*Math.cos(z*42-x*10));
      color.copy(base).lerp(browning,mottles*(ring>=3?.48:.24));
      return vertex(x,y,z,color);
    });
  });
  const top = vertex(0,.031,0,new THREE.Color('#e6af66'));

  const lastRing = rings[rings.length-1];
  for(let segment=0;segment<segments;segment++) {
    const next = (segment+1)%segments;
    indices.push(bottom,rings[0][segment],rings[0][next]);
    indices.push(top,lastRing[next],lastRing[segment]);
    for(let section=1;section<rings.length;section++) {
      const lower = rings[section-1], upper = rings[section];
      indices.push(lower[segment],upper[segment],upper[next],lower[segment],upper[next],lower[next]);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

export function createOatFlatbread(r:Resources) {
  const geometry = r.geometry('food-oat-flatbread',buildFlatbreadGeometry);
  const material = r.own(foodSurface({roughness:.88,vertexColors:true,color:toastedColor}));
  const mesh = new THREE.Mesh(geometry,material);
  mesh.receiveShadow = true;
  mesh.visible = false;
  return mesh;
}

export function setFlatbreadDoneness(mesh:ReturnType<typeof createOatFlatbread>,progress:number) {
  mesh.material.color.lerpColors(rawColor,toastedColor,progress);
}
