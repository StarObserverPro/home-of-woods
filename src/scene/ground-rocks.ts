import * as THREE from 'three';

/** A bounded, asymmetric broken boulder, retaining broad faces and a recessed underside. */
export function fieldRockGeometry() {
  const geometry = new THREE.IcosahedronGeometry(1, 1), position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const shoulder = 1 + .09 * Math.sin(x * 5.7 + z * 3.1) + .06 * Math.sin(y * 7.3 - z * 4.2);
    position.setXYZ(i, x * shoulder + y * .08, Math.max(-.62, y * shoulder), z * shoulder - x * .09);
  }
  geometry.computeVertexNormals(); geometry.computeBoundingSphere(); return geometry;
}

const up = new THREE.Vector3(0, 1, 0), normal = new THREE.Vector3(), spin = new THREE.Quaternion();
/** Decorative stones share the contact sampler; an embedded base prevents a visible floating rim. */
export function placeFieldRock(object: THREE.Object3D, x: number, z: number, scale: number, yaw: number, heightAt: (x: number,z: number) => number) {
  const radius = Math.max(.25, scale * .45);
  normal.set(-(heightAt(x + radius,z) - heightAt(x - radius,z)) / (radius * 2), 1,
    -(heightAt(x,z + radius) - heightAt(x,z - radius)) / (radius * 2)).normalize();
  // Boulders follow their supporting slope without turning a steep face into a sideways spike.
  normal.lerp(up, .22).normalize();
  object.quaternion.setFromUnitVectors(up,normal).multiply(spin.setFromAxisAngle(up,yaw));
  object.position.set(x,heightAt(x,z) - scale * .12,z);
  object.scale.set(scale,scale * .65,scale * .82); object.updateMatrix();
}

/** Real face samples include interiors; centre contact alone misses a downhill corner. */
export function rockContactSamples(geometry:THREE.BufferGeometry){
  const position=geometry.getAttribute('position'),index=geometry.index,unique=new Map<string,THREE.Vector3>();
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),count=index?.count??position.count;
  for(let i=0;i<count;i+=3){
    a.fromBufferAttribute(position,index?index.getX(i):i);b.fromBufferAttribute(position,index?index.getX(i+1):i+1);c.fromBufferAttribute(position,index?index.getX(i+2):i+2);
    for(let u=0;u<=6;u++)for(let v=0;v<=6-u;v++){
      const point=a.clone().multiplyScalar(1-(u+v)/6).addScaledVector(b,u/6).addScaledVector(c,v/6);
      unique.set(point.toArray().map(n=>n.toFixed(5)).join(':'),point);
    }
  }
  return [...unique.values()];
}

/** Only small surface relief may overlap walkable ground without its own collider. */
export function embedRockContact(object:THREE.Object3D,samples:readonly THREE.Vector3[],heightAt:(x:number,z:number)=>number,
  maximumProtrusion:number,eligible:(x:number,z:number)=>boolean=()=>true){
  let excess=0;const point=new THREE.Vector3();
  for(const sample of samples){
    point.copy(sample).applyMatrix4(object.matrix);
    if(eligible(point.x,point.z))excess=Math.max(excess,point.y-heightAt(point.x,point.z)-maximumProtrusion);
  }
  if(excess>0){object.position.y-=excess;object.updateMatrix();}
}
