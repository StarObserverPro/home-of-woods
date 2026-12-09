import * as THREE from 'three';

type TubeOptions = {
  sides: number;
  ringSides?: (height: number) => number;
  flatten?: number;
  indent?: (angle: number, height: number) => number;
  radiusAt?: (angle: number, height: number, radius: number) => number;
};

/** Rounded section rings stay on the authored woody path. Caps have their own
 * normals, and the duplicated UV seam shares the same surface normal. */
function tube(points: THREE.Vector3[], radii: number[], options: TubeOptions) {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const rings: {start:number;sides:number}[] = [];
  let distance = 0;
  const direction = points[1].clone().sub(points[0]).normalize();
  let across = Math.abs(direction.y) > .85 ? new THREE.Vector3(1, 0, 0)
    : new THREE.Vector3(-direction.z, 0, direction.x).normalize();
  for (let ring = 0; ring < points.length; ring++) {
    const centre = points[ring];
    const sides = options.ringSides?.(centre.y) ?? options.sides;
    rings.push({start:positions.length/3,sides});
    if (ring) distance += centre.distanceTo(points[ring - 1]);
    const tangent = points[Math.min(ring + 1, points.length - 1)].clone()
      .sub(points[Math.max(ring - 1, 0)]).normalize();
    across.addScaledVector(tangent, -across.dot(tangent)).normalize();
    const rise = across.clone().cross(tangent).normalize();
    for (let side = 0; side <= sides; side++) {
      const angle = side / sides * Math.PI * 2;
      const plainRadius = radii[ring] * (1 - (options.indent?.(angle, centre.y) ?? 0));
      const radius = options.radiusAt?.(angle, centre.y, plainRadius) ?? plainRadius;
      const vertex = centre.clone().addScaledVector(across, Math.cos(angle) * radius)
        .addScaledVector(rise, Math.sin(angle) * radius * (options.flatten ?? 1));
      positions.push(...vertex.toArray());
      uvs.push(side / sides * Math.max(1, radii[0] * Math.PI * 2 / 1.8), distance / 2);
    }
  }
  for (let ring = 0; ring < points.length - 1; ring++) {
    const lower = rings[ring], upper = rings[ring+1];
    let a = 0, b = 0;
    // Joining unequal rings spends detail at the root shoulder without
    // subdividing the high trunk. Integer fractions keep shared sectors exact.
    while (a < lower.sides || b < upper.sides) {
      const nextA = (a + 1) * upper.sides, nextB = (b + 1) * lower.sides;
      const lo = lower.start + a, hi = upper.start + b;
      if (nextA === nextB) { indices.push(lo,hi,lo+1,lo+1,hi,hi+1);a++;b++; }
      else if (nextA < nextB) { indices.push(lo,hi,lo+1);a++; }
      else { indices.push(lo,hi,hi+1);b++; }
    }
  }
  for (const end of [0, points.length - 1]) {
    const cap = positions.length / 3, {start:first,sides} = rings[end];
    for (let side = 0; side < sides; side++) {
      positions.push(...positions.slice((first + side) * 3, (first + side) * 3 + 3));
      uvs.push(.5 + Math.cos(side / sides * Math.PI * 2) * .5,
        .5 + Math.sin(side / sides * Math.PI * 2) * .5);
    }
    if(options.radiusAt){
      const centre=positions.length/3;positions.push(...points[end].toArray());uvs.push(.5,.5);
      for(let side=0;side<sides;side++){
        const a=cap+side,b=cap+(side+1)%sides;
        if(end===0)indices.push(centre,a,b);else indices.push(centre,b,a);
      }
    }else for (let side = 1; side < sides - 1; side++) {
      if (end === 0) indices.push(cap, cap + side, cap + side + 1);
      else indices.push(cap, cap + side + 1, cap + side);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal'), normal = new THREE.Vector3();
  for (let ring = 0; ring < points.length; ring++) {
    const a = rings[ring].start, b = a + rings[ring].sides;
    normal.fromBufferAttribute(normals, a).add(new THREE.Vector3().fromBufferAttribute(normals, b)).normalize();
    normals.setXYZ(a, normal.x, normal.y, normal.z);normals.setXYZ(b, normal.x, normal.y, normal.z);
  }
  return geometry;
}

/** The extra rings live only in the first few metres. Broad, shallow pinches
 * reduce the original radius rather than enlarging the collision envelope. */
export function clayTrunk(points: THREE.Vector3[], radii: number[], seed: number) {
  const sections: THREE.Vector3[] = [], widths: number[] = [];
  const heights = [.45, 1.05, 1.55, 2.7, 4.1, 5.7];
  for (let ring = 0; ring < points.length - 1; ring++) {
    const a = points[ring], b = points[ring + 1];
    sections.push(a);widths.push(radii[ring]);
    for (const height of heights) if (height > a.y + 1e-4 && height < b.y - 1e-4) {
      const t = (height - a.y) / (b.y - a.y);
      sections.push(a.clone().lerp(b, t));widths.push(THREE.MathUtils.lerp(radii[ring], radii[ring + 1], t));
    }
  }
  sections.push(points.at(-1)!);widths.push(radii.at(-1)!);
  const phase = (seed % 997) * .031;
  return tube(sections, widths, {sides: 12, indent: (angle, y) => {
    const envelope = THREE.MathUtils.smoothstep(y, -.15, .45) * (1 - THREE.MathUtils.smoothstep(y, 3.8, 6.8));
    const crease = .5 + .5 * Math.cos(angle * 5 + phase + .22 * Math.sin(y * .73 + phase));
    return .055 * crease * crease * envelope;
  }});
}

/** A root is broad across its path and gently flattened vertically, while its
 * first ring remains embedded in the stem and its last ring stays buried. */
export function clayRoot(points: THREE.Vector3[], radii: number[]) {
  return tube(points, radii, {sides: 8, flatten: .72});
}

export type ClayRootPath = { points:THREE.Vector3[]; radii:number[] };

/** A single skin grows from the original root paths into the trunk. The
 * shoulder has no overlapping root caps or disconnected normal seams. */
export function clayRootedTrunk(points:THREE.Vector3[], radii:number[], seed:number, roots:ClayRootPath[]) {
  if (!roots.length) return clayTrunk(points,radii,seed);
  const radius = radii[2], shoulder = radius * 1.85;
  const lowest = Math.min(points[0].y,...roots.map(root=>root.points.at(-1)!.y));
  const heights = [...new Set([
    lowest,...[-.65,-.12,.30,.70,1.20,1.85].map(t=>radius*t),
    ...points.map(point=>point.y),.45,1.05,1.55,2.7,4.1,5.7,
  ].filter(y=>y>=lowest&&y<=points.at(-1)!.y))].sort((a,b)=>a-b);
  const sections:THREE.Vector3[]=[], widths:number[]=[];
  for (const y of heights) {
    let i = 0;while(i<points.length-2&&points[i+1].y<y)i++;
    const t = THREE.MathUtils.clamp((y-points[i].y)/(points[i+1].y-points[i].y),0,1);
    sections.push(points[i].clone().lerp(points[i+1],t).setY(y));
    widths.push(THREE.MathUtils.lerp(radii[i],radii[i+1],t));
  }
  const rootSections = heights.map(y=>roots.map(root=>{
    let i=0;while(i<root.points.length-2&&root.points[i+1].y>y)i++;
    const a=root.points[i],b=root.points[i+1],t=THREE.MathUtils.clamp((y-a.y)/(b.y-a.y),0,1);
    const centre=a.clone().lerp(b,t),width=THREE.MathUtils.lerp(root.radii[i],root.radii[i+1],t);
    return {angle:Math.atan2(centre.z,centre.x),reach:Math.hypot(centre.x,centre.z),width};
  }));
  const byHeight=new Map(heights.map((y,i)=>[y,rootSections[i]])),phase=(seed%997)*.031;
  const geometry=tube(sections,widths,{sides:12,ringSides:y=>y<=shoulder?36:12,
    indent:(angle,y)=>{
      const envelope=THREE.MathUtils.smoothstep(y,-.15,.45)*(1-THREE.MathUtils.smoothstep(y,3.8,6.8));
      const crease=.5+.5*Math.cos(angle*5+phase+.22*Math.sin(y*.73+phase));
      return .055*crease*crease*envelope;
    },
    radiusAt:(angle,y,plainRadius)=>{
      if(y>shoulder)return plainRadius;
      let result=plainRadius;
      for(const root of byHeight.get(y)!){
        const delta=Math.atan2(Math.sin(angle-root.angle),Math.cos(angle-root.angle));
        const span=THREE.MathUtils.clamp(root.width/root.reach*2.4,.16,.48);
        const lobe=Math.cos(Math.min(1,Math.abs(delta)/span)*Math.PI/2)**2;
        result=Math.max(result,plainRadius+Math.max(0,root.reach+root.width*.50-plainRadius)*lobe);
      }
      return result;
    },
  });
  geometry.userData.clayRootCollar={roots:roots.length,shoulderHeight:shoulder,radialSegments:36,upperRadialSegments:12};
  return geometry;
}

/** A short collar in a real low branch preserves both ends and its original
 * centreline. There are no unattached decorative twigs or additional draws. */
export function clayLowBranch(points: THREE.Vector3[], radii: number[]) {
  const collar = points[0].clone().lerp(points[1], .22);
  const width = THREE.MathUtils.lerp(radii[0], radii[1], .22);
  return tube([points[0], collar, ...points.slice(1)], [radii[0], width, ...radii.slice(1)], {sides: 6});
}
