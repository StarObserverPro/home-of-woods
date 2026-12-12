import {foodSurface} from './hearth-food.ts';
import * as THREE from 'three';
import type {Resources} from './resources.ts';

export const GRILLED_MUSHROOM_BOTTOM=-.046;

// Two low caps rest on their flat cut surfaces and fit the two existing hand contacts.
const caps=[
  {x:-.112,z:-.045,radiusX:.103,radiusZ:.106,phase:.5},
  {x:.112,z:.040,radiusX:.098,radiusZ:.101,phase:2.1},
] as const;
const profile=[
  {radius:.77,y:GRILLED_MUSHROOM_BOTTOM,color:'#ac723e'},
  {radius:.98,y:-.027,color:'#714124'},
  {radius:1.02,y:-.006,color:'#a25124'},
  {radius:.85,y:.035,color:'#d08b45'},
  {radius:.45,y:.061,color:'#d7a264'},
] as const;
const rawColor=new THREE.Color(1,.98,.90),grilledColor=new THREE.Color(.89,.73,.59);
const sectors=12;

function buildGrilledMushrooms(single?:0|1) {
  const positions:number[]=[],colors:number[]=[],triangles:number[]=[];
  const char=new THREE.Color('#7d3e22'),color=new THREE.Color();
  const vertex=(x:number,y:number,z:number,tone:THREE.Color)=>{
    const index=positions.length/3;
    positions.push(x,y,z);
    colors.push(tone.r,tone.g,tone.b);
    return index;
  };

  for(const source of single===undefined?caps:[caps[single]]){
    const cap=single===undefined?source:{...source,x:0,z:0};
    const bottom=vertex(cap.x,GRILLED_MUSHROOM_BOTTOM,cap.z,new THREE.Color('#b88651'));
    const rings=profile.map((section,ring)=>{
      const base=new THREE.Color(section.color);
      return Array.from({length:sectors},(_,sector)=>{
        const angle=sector/sectors*Math.PI*2;
        const edge=1+.07*Math.sin(angle*3+cap.phase)+.025*Math.cos(angle*5);
        const radius=section.radius*edge;
        const x=cap.x+Math.cos(angle)*radius*cap.radiusX;
        const z=cap.z+Math.sin(angle)*radius*cap.radiusZ;
        const y=section.y+(ring===0?0:.004*Math.sin(angle*3+cap.phase));
        color.copy(base).lerp(char,.40*Math.max(0,Math.cos(angle*4+cap.phase+ring*.55)));
        return vertex(x,y,z,color);
      });
    });
    const top=vertex(cap.x+.012,.069,cap.z-.008,new THREE.Color('#cf934f'));
    const topRing=rings[rings.length-1];
    for(let sector=0;sector<sectors;sector++){
      const next=(sector+1)%sectors;
      triangles.push(bottom,rings[0][sector],rings[0][next],top,topRing[next],topRing[sector]);
      for(let row=1;row<rings.length;row++){
        const lower=rings[row-1],upper=rings[row];
        triangles.push(lower[sector],upper[sector],upper[next],lower[sector],upper[next],lower[next]);
      }
    }
  }

  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

export function createGrilledMushrooms(r:Resources,single?:0|1){
  const geometry=r.geometry('food-grilled-mushrooms'+(single??''),()=>buildGrilledMushrooms(single));
  const material=r.own(foodSurface({roughness:.82,vertexColors:true,color:grilledColor}));
  const mesh=new THREE.Mesh(geometry,material);
  mesh.receiveShadow=true;
  mesh.visible=false;
  return mesh;
}

export function setGrilledMushroomDoneness(mesh:ReturnType<typeof createGrilledMushrooms>,progress:number){
  mesh.material.color.lerpColors(rawColor,grilledColor,progress);
}
