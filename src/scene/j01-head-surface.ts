import * as THREE from 'three';

export type J01HeadPart = 'beret' | 'hair' | 'hair-tucked';
const { smoothstep } = THREE.MathUtils;

// A long bend crosses the crown and a shorter fold lifts the opposite side.
// Both fade into the shoulder of the felt before reaching the hat band.
function beretCrownRelief(x: number, y: number, z: number) {
  const front = x + .016, side = z - .023;
  const along = .76 * front + .65 * side;
  const across = .76 * side - .65 * front;
  const bend = across + .006 - 6.6 * (along + .008) ** 2;
  const longFold = (1 - smoothstep(Math.abs(along - .013), .025, .082)) * (
    .012 * (1 - smoothstep(Math.abs(bend + .017), .001, .036)) -
    .0075 * (1 - smoothstep(Math.abs(bend - .012), .001, .023))
  );
  const backBend = front + .48 * side + .039 + 4.6 * (side + .025) ** 2;
  const shortFold = (1 - smoothstep(Math.abs(side + .039), .019, .057)) * (
    .005 * (1 - smoothstep(Math.abs(backBend + .012), .002, .026)) -
    .0045 * (1 - smoothstep(Math.abs(backBend - .008), .001, .019))
  );
  const sag = .005 * (1 - smoothstep(Math.hypot(.88 * (front - .014), side - .011), .009, .077));
  const edge = 1 - smoothstep(Math.hypot(.92 * front, .96 * side), .054, .111);
  return smoothstep(y, .990, 1.028) * edge * (longFold + shortFold - sag);
}

// The published J01 faces +X in bind space. Both cap primitives use the
// same profile so that the crown still seats on the original band.
function fitBeret(x: number, y: number, z: number, out: THREE.Vector3) {
  const shoulder = smoothstep(y, .965, 1.022);
  const crown = smoothstep(y, .97, 1.046);
  const drape = smoothstep(z, .02, .145);
  // This small island is the hat's stem. Seat it in the crown along +Y.
  const stem = y > 1.041 && Math.hypot(x + .016, z - .023) < .005;
  // Roll around the band, letting the felt hang lower on the +Z side.
  const height = y - .965 - crown * (.015 + .005 * drape) - (stem ? .0045 : 0) + beretCrownRelief(x, y, z);
  const side = (.967 - .084 * shoulder) * (z - .004 - shoulder * (.11 * (z - .004) + .004 * drape));
  const roll = .079 + .046 * shoulder;
  // Leave clearance over both temples while pulling in the free edge.
  const ease = smoothstep(Math.abs(z - .004), .046, .10) * smoothstep(y, .957, .993);
  return out.set(
    -.004 + (.985 - .06 * shoulder) * (x + .009 - shoulder * (.061 * (x + .009) + .003)),
    .965 + .006 * ease * drape + height * Math.cos(roll) - side * Math.sin(roll),
    .004 + side * Math.cos(roll) + height * Math.sin(roll) + .043 * (z - .004) * ease - .015 * smoothstep(z, .102, .147),
  );
}

function fitHair(tucked: boolean, x: number, y: number, z: number, out: THREE.Vector3) {
  const crown = smoothstep(y, .956, 1.069);
  const side = Math.abs(z - .004);
  const temple = smoothstep(side, .041, .092) * (1 - smoothstep(side, .103, .129)) *
    smoothstep(y, .914, .946) * (1 - smoothstep(y, .986, 1.016));
  const fringe = smoothstep(x, .045, .112) * smoothstep(y, .906, .947) * (1 - smoothstep(y, .965, 1.01));
  const sweep = smoothstep(z, -.059, .091);
  const nape = (1 - smoothstep(x, -.109, -.047)) * (1 - smoothstep(y, .897, .943));
  const underBand = tucked ? smoothstep(y + .12 * z, .957, .992) : 0;
  return out.set(
    x - (.046 * (x + .008) + .003) * crown - .003 * fringe - .004 * nape - .065 * (x + .008) * underBand,
    y - (.015 + .004 * sweep) * crown + (.002 + .002 * sweep) * fringe - .003 * nape - (.009 + .12 * z) * underBand,
    z + .007 * crown + (z - .004) * (.083 * temple + .024 * nape - .22 * underBand),
  );
}

const hairShade = new THREE.Color('#493f3b');
const hairBody = new THREE.Color('#635550');
const hairLight = new THREE.Color('#80716b');
const hairKey = new THREE.Vector3(.45, .55, -.41).normalize();

/** Keep the existing painted strand direction as a low-contrast multiplier.
 * Bounded luminance also suppresses pale texels at the atlas island edges. */
export function j01HairDye(source: THREE.Texture | null) {
  if (!source || typeof document === 'undefined') return null;
  const image = source.image;
  if (!(image instanceof HTMLImageElement || (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap))) return null;
  const size = 256, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, size, size);
  const { data } = context.getImageData(0, 0, size, size);
  for (let i = 0; i < data.length; i += 4) {
    const luma = .2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2];
    const tone = Math.round(255 * (.71 + .29 * smoothstep(luma, 52, 123)));
    data[i] = data[i + 1] = data[i + 2] = tone;
  }
  const dye = new THREE.DataTexture(new Uint8Array(data.buffer), size, size);
  dye.name = 'j01-hair-neutral-strand-dye';
  dye.wrapS = source.wrapS; dye.wrapT = source.wrapT;
  dye.offset.copy(source.offset); dye.repeat.copy(source.repeat); dye.center.copy(source.center);
  dye.rotation = source.rotation; dye.channel = source.channel; dye.flipY = source.flipY;
  dye.magFilter = THREE.LinearFilter; dye.minFilter = THREE.LinearMipmapLinearFilter;
  dye.generateMipmaps = true; dye.anisotropy = 4;
  dye.needsUpdate = true;
  return dye;
}

/** Move the authored vertices and transport their normals through the local
 * deformation. The GLB's UV seams, indices and skin weights stay intact. */
export function fitJ01HeadGeometry(source: THREE.BufferGeometry, part: J01HeadPart) {
  const geometry = source.clone();
  const positions = geometry.getAttribute('position'), normals = geometry.getAttribute('normal');
  const fit = part === 'beret' ? fitBeret : fitHair.bind(null, part === 'hair-tucked');
  const point = new THREE.Vector3(), nx = new THREE.Vector3(), ny = new THREE.Vector3(), nz = new THREE.Vector3();
  const normal = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
  const step = .00015;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    fit(x, y, z, point);
    fit(x + step, y, z, nx).sub(point);
    fit(x, y + step, z, ny).sub(point);
    fit(x, y, z + step, nz).sub(point);
    normalMatrix.set(nx.x, ny.x, nz.x, nx.y, ny.y, nz.y, nx.z, ny.z, nz.z).invert().transpose();
    normal.fromBufferAttribute(normals, i).applyMatrix3(normalMatrix).normalize();
    positions.setXYZ(i, point.x, point.y, point.z);
    normals.setXYZ(i, normal.x, normal.y, normal.z);
  }

  if (part === 'beret') {
    // Reuse the felt maps on the original cap unwrap, at a finer character scale.
    const uv = source.getAttribute('uv');
    const feltUv = new THREE.Float32BufferAttribute(uv.count * 2, 2);
    for (let i = 0; i < uv.count; i++) feltUv.setXY(i, uv.getX(i) * .057, uv.getY(i) * .051);
    geometry.setAttribute('uv1', feltUv);
  } else {
    // The lock normals place the lighter ribbon across each curved clump.
    // Broad root and nape tones stay in bind space as the head turns.
    const colors = new THREE.Uint8BufferAttribute(positions.count * 3, 3, true);
    const color = new THREE.Color();
    for (let i = 0; i < positions.count; i++) {
      const y = positions.getY(i), x = positions.getX(i), z = positions.getZ(i);
      const light = normal.fromBufferAttribute(normals, i).dot(hairKey);
      const fill = .82 * smoothstep(y + .12 * x, .87, .979) + .18 * smoothstep(light, -.55, .3);
      const arc = y + .14 * x - .15 * z;
      const ribbon = smoothstep(arc, .905, .949) * (1 - .68 * smoothstep(arc, 1.004, 1.063));
      const shine = .77 * ribbon * smoothstep(light, .16, .64);
      color.copy(hairShade).lerp(hairBody, fill).lerp(hairLight, shine);
      colors.setXYZ(i, color.r, color.g, color.b);
    }
    geometry.setAttribute('color', colors);
  }
  if (source.boundingBox) geometry.computeBoundingBox();
  if (source.boundingSphere) geometry.computeBoundingSphere();
  return geometry;
}
