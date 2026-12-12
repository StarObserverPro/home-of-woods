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

function buildFlatbreadGeometry(yawn?:'closed'|'open') {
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
  // The held portion can split along its toasted front seam. The extra folds
  // remain connected when it opens. Keep the shared grill geometry untouched.
  const sections = yawn?[...profile.slice(0,2),
    {radius:.999,y:-.006,color:'#dd9b56'},
    {radius:.993,y:-.005,color:'#884321'},
    {radius:.992,y:-.004,color:'#542711'},
    {radius:1,y:-.003,color:'#eaad61'},
    ...profile.slice(2)]:profile;
  const inset=[0,0,0,.12,.25,.06,.015,0,0,0];
  const lift=[0,-.018,-.018,-.007,.038,.079,.076,.066,.047,.02];
  const rings = sections.map((section,ring) => {
    const base = new THREE.Color(section.color);
    return Array.from({length:segments},(_,segment) => {
      const angle = segment/segments*Math.PI*2;
      const irregularity = 1 + .065*Math.sin(angle*3+.4) + .033*Math.sin(angle*5-1.2);
      const open=yawn==='open'?THREE.MathUtils.smoothstep(Math.sin(angle+.36),.4,1):0;
      const radius=section.radius-open*inset[ring];
      const x = Math.cos(angle)*radius*irregularity*OAT_FLATBREAD.halfWidth;
      const z = Math.sin(angle)*radius*irregularity*OAT_FLATBREAD.halfDepth;
      // The fingers pinch the sides. Only the centre and the lip facing out
      // should puff out; expanding the entire mesh would pull it off the grip.
      const swell=yawn==='open'?Math.pow(1-section.radius,2)*.085:0;
      const y = section.y + (ring===0?0:.0025*Math.sin(angle*4+(yawn&&ring>1&&ring<6?2:ring)*.7))+
        open*lift[ring]+(ring>=7?swell:0);
      const mottles = Math.max(0,Math.sin(x*43+z*27+1.1)*Math.cos(z*42-x*10));
      color.copy(base).lerp(browning,mottles*(ring>=3?.48:.24));
      return vertex(x,y,z,color);
    });
  });
  const top = vertex(0,yawn==='open'?.119:.031,0,new THREE.Color('#e6af66'));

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
  const material = r.own(new THREE.MeshStandardMaterial({roughness:.88,vertexColors:true,color:toastedColor}));
  const mesh = new THREE.Mesh(geometry,material);
  mesh.receiveShadow = true;
  mesh.visible = false;
  return mesh;
}

export function setFlatbreadDoneness(mesh:ReturnType<typeof createOatFlatbread>,progress:number) {
  mesh.material.color.lerpColors(rawColor,toastedColor,progress);
}

/** 162 vertices on the held serving. Keep the same shader and grip while
 * opening and closing, without changing geometry shared with the grill. */
export function breadYawn(r:Resources,mesh:ReturnType<typeof createOatFlatbread>) {
  const ordinary=mesh.geometry;
  function makePose(){
    const closed=buildFlatbreadGeometry('closed'),open=buildFlatbreadGeometry('open');
    const held=r.own(closed.clone());
    held.boundingBox!.union(open.boundingBox!);
    held.boundingSphere=held.boundingBox!.getBoundingSphere(new THREE.Sphere());
    const streams=['position','normal'].map(key=>({
      start:closed.getAttribute(key).array,
      end:open.getAttribute(key).array,
      out:(held.getAttribute(key) as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage),
    }));
    return {held,streams};
  }
  let pose:ReturnType<typeof makePose>|undefined;
  let previous=0;
  return (amount:number)=>{
    if(amount===previous)return;
    previous=amount;
    if(amount<=0){mesh.geometry=ordinary;return;}
    pose??=makePose();
    mesh.geometry=pose.held;
    for(const {start,end,out} of pose.streams){
      for(let i=0;i<start.length;i++)out.array[i]=start[i]+(end[i]-start[i])*amount;
      out.needsUpdate=true;
    }
  };
}
