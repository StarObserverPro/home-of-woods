import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import { createRockGeometry } from '../src/scene/rock-geometry.ts';
import type { RockKind } from '../src/scene/rock-geometry.ts';
import { cleanMesh } from '../src/scene/cabin/geometry-quality-kit/procedural-mesh.js';
import { auditMeshData } from '../src/scene/cabin/geometry-quality-kit/mesh-topology-audit.js';

const kinds: RockKind[] = ['field', 'talus', 'river'];
const digest = (geometry: BufferGeometry) => createHash('sha256').update(
  Buffer.from(geometry.getAttribute('position').array.buffer),
).digest('hex');

function audit(geometry: BufferGeometry) {
  const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
  const verts: number[][] = [], faces: number[][] = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), normal = new Vector3();
  for (let i = 0; i < p.count; i++) {
    const v = [p.getX(i), p.getY(i), p.getZ(i)];
    assert.ok(v.every(Number.isFinite));
    assert.ok(Math.hypot(v[0], v[2]) <= 1.000001, 'rock fits its declared horizontal radius');
    assert.ok(v[1] >= -.650001 && v[1] <= .750001, 'shared burial and top reference');
    const length = Math.hypot(n.getX(i), n.getY(i), n.getZ(i));
    assert.ok(Number.isFinite(length) && Math.abs(length - 1) < 1e-5, 'finite unit normal');
    verts.push(v);
  }
  for (let i = 0; i < p.count; i += 3) {
    faces.push([i, i + 1, i + 2]);
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    b.sub(a); c.sub(a); normal.crossVectors(b, c);
    assert.ok(normal.length() > 1e-8, 'nondegenerate triangle');
    const sum = new Vector3();
    for (let j = 0; j < 3; j++) sum.add(a.fromBufferAttribute(n, i + j));
    assert.ok(normal.dot(sum) > 0, 'shading normals face the winding direction');
  }
  const result = auditMeshData(cleanMesh({ verts, faces }));
  assert.equal(result.ok, true, JSON.stringify(result.issues));
}

test('all rock families and quality tiers are closed outward solids with valid shading', () => {
  for (const kind of kinds) for (let variant = 0; variant < 3; variant++) for (const quality of ['near', 'far'] as const) {
    const geometry = createRockGeometry(kind, variant, quality);
    assert.equal(geometry.getAttribute('position').count / 3, quality === 'near' ? 320 : 120);
    assert.equal(geometry.userData.rock.kind, kind);
    assert.equal(geometry.getAttribute('color').count, geometry.getAttribute('position').count);
    audit(geometry); geometry.dispose();
  }
});

test('family/variant shape is stable and is not a copy of one shared spherical mesh', () => {
  const shapes = new Set<string>();
  for (const kind of kinds) for (let variant = 0; variant < 3; variant++) {
    const a = createRockGeometry(kind, variant), b = createRockGeometry(kind, variant);
    assert.equal(digest(a), digest(b), 'the same seed produces identical vertices');
    shapes.add(digest(a));
    assert.equal(a.userData.rock.contour, 'shared-radial-envelope');
    a.dispose(); b.dispose();
  }
  assert.equal(shapes.size, 9, 'three distinct families with three distinct shapes each');
});

test('far rocks retain near reference vertices and bounded ray silhouette error', () => {
  const material = new MeshBasicMaterial(), ray = new Raycaster(), outward = new Vector3();
  for (const kind of kinds) for (let variant = 0; variant < 3; variant++) {
    const near = createRockGeometry(kind, variant, 'near'), far = createRockGeometry(kind, variant, 'far');
    const a = new Mesh(near, material), b = new Mesh(far, material);
    a.updateMatrixWorld(); b.updateMatrixWorld();
    const nearVertices = new Set<string>(), p = near.getAttribute('position'), q = far.getAttribute('position');
    const key = (x: number, y: number, z: number) => [x, y, z].map(v => v.toFixed(5)).join(',');
    for (let i = 0; i < p.count; i++) nearVertices.add(key(p.getX(i), p.getY(i), p.getZ(i)));
    for (let i = 0; i < q.count; i++) assert.ok(nearVertices.has(key(q.getX(i), q.getY(i), q.getZ(i))), 'far vertex belongs to the exact near envelope');
    for (let i = 0; i < 96; i++) {
      const y = -.95 + 1.9 * (i + .5) / 96, angle = i * Math.PI * (3 - Math.sqrt(5));
      outward.set(Math.sqrt(1 - y * y) * Math.cos(angle), y, Math.sqrt(1 - y * y) * Math.sin(angle));
      ray.set(outward.clone().multiplyScalar(3), outward.clone().negate());
      const nearHit = ray.intersectObject(a)[0], farHit = ray.intersectObject(b)[0];
      assert.ok(nearHit && farHit, 'both qualities retain a closed visible contour');
      assert.ok(Math.abs(nearHit.distance - farHit.distance) < .10,
        `${kind}/${variant}: far radial error ${Math.abs(nearHit.distance - farHit.distance)}`);
    }
    near.dispose(); far.dispose();
  }
  material.dispose();
});


test('exterior-only riverbank hull is a 40-triangle closed subset of the existing near envelope',()=>{
  for(let variant=0;variant<3;variant++){
    const near=createRockGeometry('river',variant,'near'),far=createRockGeometry('river',variant,'far'),outer=createRockGeometry('river',variant,'horizon');
    assert.equal(near.getAttribute('position').count/3,320);assert.equal(far.getAttribute('position').count/3,120);
    assert.equal(outer.getAttribute('position').count/3,40);audit(outer);
    const positions=near.getAttribute('position'),p=outer.getAttribute('position');
    const key=(x:number,y:number,z:number)=>[x,y,z].map(v=>v.toFixed(5)).join(',');
    const reference=new Set(Array.from({length:positions.count},(_,i)=>key(positions.getX(i),positions.getY(i),positions.getZ(i))));
    for(let i=0;i<p.count;i++)assert.ok(reference.has(key(p.getX(i),p.getY(i),p.getZ(i))));
    near.dispose();far.dispose();outer.dispose();
  }
});
