/** After the J01 Blender build and readback, admit the inspected garment layers.
 * Never copy the review scene, an animation or an alternative actor. */
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=bytes=>JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
const base=readFileSync('public/assets/characters/j01.glb'), worker=json(base);
const cache='sandbox/j01-wardrobe/.cache/';
const readback=JSON.parse(readFileSync(cache+'readback.json'));
const input=readFileSync(cache+'wearables.glb'), doc=json(input);
const metadata=doc.scenes[doc.scene??0].extras;
assert.equal(metadata.sourceSHA256,hash(base));
assert.equal(metadata.fitBind,worker.scenes[worker.scene??0].extras.fitBind);
assert.equal(readback.variants,24);
assert.equal(readback.layerMeshes,doc.meshes.length);
assert.ok(readback.weightSumMaxError<1e-5);
const joints=g=>g.skins[0].joints.map(i=>g.nodes[i].name);
assert.deepEqual(joints(doc),joints(worker));
assert.ok(!doc.animations?.length);
for(const node of doc.nodes)if(node.mesh!==undefined)assert.ok(node.extras?.kitSlot&&node.skin===0);
// PBR is assigned by the shared character finish at import (including the brass).
for(const mat of doc.materials)mat.pbrMetallicRoughness.metallicFactor=0;
const jsonBytes=Buffer.from(JSON.stringify(doc));
const size=(jsonBytes.length+3)&~3, header=Buffer.alloc(20+size,32);
const tail=input.subarray(20+input.readUInt32LE(12));
input.copy(header,0,0,20);jsonBytes.copy(header,20);
header.writeUInt32LE(header.length+tail.length,8);header.writeUInt32LE(size,12);
const data=Buffer.concat([header,tail]), file='public/assets/characters/j01-wardrobe.glb';
writeFileSync(file,data);
const manifest='public/assets/manifest.json', registry=JSON.parse(readFileSync(manifest));
const assetId='how-character-j01-wardrobe';
registry.assets=registry.assets.filter(a=>a.assetId!==assetId);
registry.assets.push({assetId,batchId:'HOW-FIELD-WARDROBE-1',role:'runtime',status:'integrated',
  file,bytes:data.length,sha256:hash(data),
  source:{author:'Home of Woods',script:'sandbox/j01-wardrobe/authoring/build.py',sourceSHA256:hash(base)},
  license:{id:'Project-original-with-J01-fit',evidence:'docs/ASSET_REGISTER.md'},
  adaptation:'Three eight-slot clothing sets made for the supplied J01. Includes fitted hair and tailored layers. Source rig, hair and garment derivatives retain the J01 usage conditions.',
  integration:{loader:['src/scene/models.ts','src/scene/expedition-actor.ts'],render:'src/scene/field-wardrobe.ts',disposal:'src/scene/resources.ts'},
  metrics:{fitBind:metadata.fitBind,triangles:readback.triangles,meshes:doc.meshes.length,materials:doc.materials.length,images:doc.images?.length??0},
});
writeFileSync(manifest,JSON.stringify(registry,null,2)+'\n');
console.log(file,data.length,hash(data));
