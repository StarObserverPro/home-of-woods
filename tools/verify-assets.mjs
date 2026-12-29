import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import {ART_ICONS, NEW_ART_ICONS} from "../src/ui/art-icons.ts";
const root = new URL("../", import.meta.url);
const manifest = JSON.parse(
  await readFile(new URL("public/assets/manifest.json", root), "utf8"),
);
assert.equal(manifest.assets.filter(a=>a.batchId==='HOW-M0-R3').length, 5);
assert.equal(manifest.assets.filter(a=>a.batchId==='HOW-GATHERING-1').length, 2);
assert.equal(manifest.assets.filter(a=>a.batchId==='HOW-CHARACTERS-1').length, 4);
assert.equal(manifest.assets.filter(a=>a.batchId==='HOW-ONLINE-WORKER-1').length, 2);
assert.deepEqual(manifest.assets.filter(a=>a.batchId==='HOW-WILDLIFE-PHASE1').map(a=>a.assetId), ['how-wildlife-squirrel']);
assert.deepEqual(manifest.assets.filter(a=>a.batchId==='HOW-WILDLIFE-FOX').map(a=>a.assetId), ['how-wildlife-fox']);
assert.equal(manifest.assets.some(a=>a.assetId==='how-wildlife-hare'), false, 'retired hare is not shipped');
assert.equal(manifest.assets.filter(a=>a.batchId==='HOW-WILDLIFE-PHASE2').length, 1);
assert.equal(manifest.assets.some(a=>a.assetId==='how-wildlife-goat'), false, 'rejected model is not shipped');
assert.equal(manifest.assets.filter(a=>a.batchId==='HOW-WILDLIFE-MOUNTAIN-GOAT').length, 1);
assert.ok(manifest.worldSource,'Terrain provenance is required for this batch');
const worldBytes=await readFile(new URL(manifest.worldSource.file,root));
assert.equal(createHash('sha256').update(worldBytes).digest('hex'),manifest.worldSource.sha256,'terrain data hash');
const worldData=JSON.parse(worldBytes.toString());
const rows=(worldData.max-worldData.min)/worldData.step+1;
assert.equal(worldData.heights.length,rows*rows,'complete surface grid');
assert.ok(worldData.heights.every(Number.isFinite),'finite terrain heights');
const listed = new Set();
const workerBindings = new Map();
for (const asset of manifest.assets) {
  assert.match(asset.file, /^public\/assets\/(m0|gathering|characters|wildlife|merchant|camp)\/[a-z0-9-]+\.glb$/);
  assert.ok(!listed.has(asset.file));
  listed.add(asset.file);
  const bytes = await readFile(new URL(asset.file, root));
  assert.equal(bytes.length, asset.bytes, asset.assetId + " size");
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    asset.sha256,
    asset.assetId + " hash",
  );
  assert.equal(bytes.subarray(0, 4).toString(), "glTF");
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const gltf = JSON.parse(
    bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString(),
  );
  for (const entry of [...(gltf.buffers || []), ...(gltf.images || [])])
    assert.ok(!entry.uri, "GLB must be self-contained");
  // Keep the user-selected GLB byte-for-byte. Its imported texture factors are
  // mapped to the J01 surface profiles at runtime; the real-model surface test
  // checks every converted material. Existing normalized assets retain this gate.
  for (const material of asset.assetId==='how-character-j01'?[]:gltf.materials || [])
    assert.equal(
      material.pbrMetallicRoughness?.metallicFactor ?? 1,
      0,
      "nonmetallic palette",
    );
  if(asset.batchId==='HOW-FIELD-WARDROBE-1'){
    const base=manifest.assets.find(a=>a.assetId==='how-character-j01');
    const original=await readFile(new URL(base.file,root));
    const actor=JSON.parse(original.subarray(20,20+original.readUInt32LE(12)).toString());
    const metadata=gltf.scenes[gltf.scene??0].extras;
    assert.equal(metadata.sourceSHA256,base.sha256);
    assert.equal(asset.source.sourceSHA256,base.sha256);
    assert.equal(metadata.fitBind,actor.scenes[actor.scene??0].extras.fitBind);
    assert.equal(gltf.skins.length,1);
    const order=g=>g.skins[0].joints.map(i=>g.nodes[i].name);
    assert.deepEqual(order(gltf),order(actor));
    assert.equal(gltf.animations?.length??0,0);
    const pieces=gltf.nodes.filter(n=>n.mesh!==undefined);
    assert.ok(pieces.every(n=>n.skin===0&&n.extras?.kitSlot));
    assert.equal(pieces.filter(n=>n.extras.kitLayer==='fit-body'&&n.extras.kitFaceDeltas).length,1);
    const styles=['yard','town','trail'];
    for(const style of styles)for(const slot of ['head','neck','top','hands','back','waist','legs','feet']){
      const layers=pieces.filter(n=>n.extras.kitStyle===style&&n.extras.kitSlot===slot).map(n=>n.extras);
      for(const layer of ['base','upgrade','attachment',...(slot==='back'?['straps']:slot==='head'?['hair']:[])]){
        const variants=layers.filter(n=>n.kitLayer===layer).map(n=>n.kitFit).sort();
        assert.deepEqual(variants,slot==='waist'||slot==='neck'||layer==='straps'?[...styles].sort():[''],[style,slot,layer].join('/'));
      }
    }
  }
  if(asset.batchId==='HOW-ONLINE-WORKER-1'){
    const notice=await readFile(new URL(asset.license.evidence,root),'utf8');
    assert.ok(notice.includes(asset.sha256),'worker notice identifies the exact shipped file');
    assert.notEqual(asset.license.id,'CC0-1.0','supplied model and CMU motion retain their own rights');
    for(const source of asset.source.files??[])assert.equal(
      createHash('sha256').update(await readFile(new URL(source.file,root))).digest('hex'),source.sha256,
      'production locomotion matches the reviewed source bytes',
    );
    const metadata=gltf.scenes[gltf.scene??0].extras;
    assert.equal(metadata.fitBind,asset.metrics.fitBind,'recorded worker binding');
    workerBindings.set(asset.assetId,metadata.fitBind);
    if(asset.assetId==='how-character-j01'){
      assert.equal(metadata.wardrobeFit,'j01.fit/3');
      assert.equal(gltf.skins.length,1);assert.equal(gltf.skins[0].joints.length,50);
      assert.equal(gltf.images.length,19);
      assert.ok(gltf.images.every(image=>image.bufferView!==undefined&&image.mimeType==='image/png'));
      const parts=new Set(gltf.nodes.map(node=>node.extras?.j01Part).filter(Boolean));
      for(const part of ['shirt-indigo','shirt-canvas','trousers','under-top','under-legs','face','blink-atlas','boots','wrist','beret','hair','hair-tucked'])
        assert.ok(parts.has(part),'required worker surface: '+part);
      assert.ok(gltf.nodes.filter(node=>node.mesh!==undefined).every(node=>parts.has(node.extras?.j01Part)),
        'each worker mesh has a declared surface/wardrobe owner');
    }else{
      assert.equal(asset.assetId,'how-character-j01-locomotion');
      assert.equal(gltf.meshes?.length??0,0);assert.equal(gltf.images?.length??0,0);
      assert.deepEqual(gltf.animations.map(animation=>animation.name).sort(),asset.metrics.clips.slice().sort());
      for(const gait of ['stand','walk','run'])assert.ok(gltf.animations.some(animation=>animation.name===metadata.j01Gait.clips[gait].name));
    }
  }
  if (asset.license.id === "CC0-1.0") {
    assert.match(
      await readFile(new URL(asset.license.evidence, root), "utf8"),
      /Creative Commons Zero, CC0|CC0 1.0 Universal/,
    );
    if(asset.source.files){
      for(const source of asset.source.files)assert.equal(createHash('sha256').update(await readFile(new URL(source.file,root))).digest('hex'),source.sha256);
    }else{
      const original=await readFile(new URL('sources/kenney/'+asset.source.part,root));
      assert.equal(createHash('sha256').update(original).digest('hex'),asset.source.sha256.toLowerCase());
    }
  }
  if(asset.batchId === 'HOW-WILDLIFE-PHASE1') {
    assert.equal(gltf.skins.length, 1); assert.equal(gltf.skins[0].joints.length, 16);
    assert.deepEqual(gltf.animations.map(a=>a.name).sort(), ['idle','walk']);
    assert.equal(gltf.materials.length, 1);
    const triangles=gltf.meshes.reduce((sum,m)=>sum+m.primitives.reduce((n,p)=>n+gltf.accessors[p.indices].count/3,0),0);
    assert.ok(triangles <= 650);
  }
  if(asset.assetId==='how-merchant-wagon'){
    for(const name of ['wheelFL','wheelFR','wheelRL','wheelRR','draught'])
      assert.equal(gltf.nodes.filter(node=>node.name===name&&node.children?.length).length,1);
    assert.ok(gltf.meshes.length<=22);
  }
  if(asset.assetId==='how-merchant-donkey'){
    assert.deepEqual(gltf.animations.map(a=>a.name).sort(),['idle','walk']);
    assert.equal(gltf.skins.length,1);
    assert.equal(gltf.meshes.length,1);
    assert.equal(gltf.meshes[0].primitives.length,1);
    const primitive=gltf.meshes[0].primitives[0];
    for(const attribute of ['COLOR_0','JOINTS_0','WEIGHTS_0','NORMAL'])
      assert.ok(primitive.attributes[attribute]!==undefined,attribute);
    const joints=new Set(gltf.skins[0].joints.map(i=>gltf.nodes[i].name));
    for(const end of ['Front','Back'])for(const side of ['L','R']){
      assert.ok(joints.has('IK'+end+'Leg'+side)&&joints.has(end+'LowerLeg'+side));
    }
  }
  if(asset.assetId==='how-camp-drying-vessels'){
    for(const name of ['amber-bottle','terracotta-jar','sage-teapot'])
      assert.ok(gltf.nodes.some(node=>node.name===name&&node.children?.length));
    assert.equal(gltf.images?.length??0,0);
    const triangles=gltf.meshes.flatMap(mesh=>mesh.primitives).reduce((sum,p)=>sum+gltf.accessors[p.indices].count/3,0);
    assert.ok(triangles<=2500);
  }
  if(asset.batchId === 'HOW-WILDLIFE-FOX') {
    assert.equal(gltf.skins.length, 1);
    assert.equal(gltf.skins[0].joints.length, 19);
    assert.equal(gltf.meshes.length, 1, 'only the admitted fox LOD is shipped');
    assert.deepEqual(gltf.animations.map(a=>a.name).sort(), ['idle','run','walk']);
    const triangles=gltf.meshes.reduce((sum,m)=>sum+m.primitives.reduce((n,p)=>n+gltf.accessors[p.indices].count/3,0),0);
    assert.equal(triangles, 7300);
    const lids=gltf.nodes.flatMap((node,index)=>node.name==='Lids'?[index]:[]);
    assert.equal(lids.length, 1, 'fox has one shared eyelid bone');
    assert.ok(gltf.skins[0].joints.includes(lids[0]), 'eyelid bone belongs to the fox skin');
    for(const animation of gltf.animations) assert.equal(
      animation.channels.some(channel=>channel.target.node===lids[0]&&channel.target.path==='translation'),
      false, `${animation.name}: eyelid position is owned by the expression controller`,
    );
  }
  if(asset.batchId === 'HOW-WILDLIFE-MOUNTAIN-GOAT') {
    assert.equal(gltf.skins.length, 1);
    assert.equal(gltf.skins[0].joints.length, 21);
    assert.deepEqual(gltf.animations.map(a=>a.name).sort(),['idle','lift_front','survey','walk']);
    assert.equal(gltf.materials.length, 1);
    assert.equal(gltf.images?.length??0, 0);
    assert.equal(gltf.meshes.length, 1);
    assert.ok(gltf.meshes[0].primitives[0].attributes.JOINTS_0!==undefined);
    assert.ok(gltf.meshes[0].primitives[0].attributes.NORMAL!==undefined);
    const triangles=gltf.accessors[gltf.meshes[0].primitives[0].indices].count/3;
    assert.ok(triangles>=700&&triangles<=2500,`Mountain goat facets ${triangles}`);
  }
  if(asset.batchId === 'HOW-WILDLIFE-PHASE2') {
    assert.equal(gltf.skins.length,1);
    const stag=asset.assetId==='how-wildlife-stag';
    assert.equal(gltf.skins[0].joints.length,stag?38:16);
    assert.deepEqual(gltf.animations.map(a=>a.name).sort(),stag?['bound','graze','idle','survey','walk']:['idle','walk']);
    assert.ok(gltf.meshes.reduce((sum,m)=>sum+m.primitives.reduce((n,p)=>n+gltf.accessors[p.indices].count/3,0),0)<5000);
  }
  if(['how-character-player','how-character-visitor'].includes(asset.assetId)){
    assert.equal(gltf.skins.length,1);assert.equal(gltf.skins[0].joints.length,23);
    assert.equal(gltf.meshes.length,1);assert.equal(gltf.materials.length,1);
    for(const name of ['upperarm.r','lowerarm.r','upperleg.l','lowerleg.l','handslot.r','handslot.l'])assert.ok(gltf.nodes.some(n=>n.name===name));
    assert.ok(gltf.images.every(i=>i.bufferView!==undefined));
  }
  if(asset.assetId==='how-character-motions'){
    assert.equal(gltf.animations.length,7);
    for(const name of ['Idle_A','Walking_A','Running_A','PickUp','Waving','Melee_2H_Attack_Slice','Melee_2H_Attack_Chop'])assert.ok(gltf.animations.some(a=>a.name===name));
  }
  if (asset.assetId === "how-m0-ranger") {
    // Blender adds numeric suffixes when a separate scene shares a file with earlier models.
    // The runtime resolves these pivot prefixes; require exactly one matching pivot per limb.
    for (const name of ["leg_L", "leg_R", "arm_L", "arm_R"]) {
      const matches = gltf.nodes.filter(
        (node) => node.name?.replace(/\.\d+$/, "") === name,
      );
      assert.equal(matches.length, 1, name + " unique pivot");
      assert.ok(
        matches[0].children?.length,
        name + " has visible child meshes",
      );
    }
  }
}
assert.equal(manifest.assets.filter(a=>a.batchId==='HOW-FIELD-WARDROBE-1').length,1);
assert.equal(workerBindings.get('how-character-j01'),workerBindings.get('how-character-j01-locomotion'),
  'the published worker and locomotion share the same fitted skeleton');
for(const folder of ['m0','gathering','characters','wildlife','merchant','camp']) assert.deepEqual(
  (await readdir(new URL(`public/assets/${folder}/`, root))).sort(),
  [...listed].filter(p=>p.startsWith(`public/assets/${folder}/`)).map((path) => path.split("/").at(-1)).sort(),
);
console.log(
  `Verified ${listed.size} registered GLBs and terrain data: hashes, source licenses, embedded resources, normalized palettes and fitted worker bindings, legacy pivots, skinned characters and complete finite surface grid.`,
);
const uiFiles=new Set();
for(const [revision,icons] of [[1,ART_ICONS],[3,NEW_ART_ICONS]]){
  const folder=`public/assets/ui-r${revision}`;
  const uiManifest=JSON.parse(await readFile(new URL(`${folder}/manifest.json`,root),'utf8'));
  assert.equal(uiManifest.batch,`HOW-UI-ART-R${revision}`);
  const expected=Object.keys(icons).flatMap(id=>[64,128].map(size=>`${folder}/icons/${id}-${size}.png`));
  if(revision===1)expected.push(`${folder}/inventory-slot.png`);
  assert.deepEqual(uiManifest.files.map(asset=>asset.file).sort(),expected.sort());
  for(const asset of uiManifest.files){
    if(asset.size)assert.equal(asset.file,`${folder}/icons/${asset.id}-${asset.size}.png`);
    assert.ok(!uiFiles.has(asset.file));uiFiles.add(asset.file);
    const bytes=await readFile(new URL(asset.file,root));
    assert.equal(bytes.length,asset.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.sha256);
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    if(asset.size){assert.equal(bytes.readUInt32BE(16),asset.size);assert.equal(bytes.readUInt32BE(20),asset.size);}
    if(revision===3)assert.equal(bytes[25],6,'RGBA icon');
  }
}
console.log(`Verified ${uiFiles.size} admitted generated UI PNGs: hashes, paths and image dimensions.`);

// All nine illustrations use equal cells. Keep the cutouts transparent on the paper.
const atlas=await readFile(new URL('public/assets/valley-atlas.webp',root));
assert.equal(atlas.toString('ascii',0,4),'RIFF');
assert.equal(atlas.readUInt32LE(4)+8,atlas.length);
assert.equal(atlas.toString('ascii',8,16),'WEBPVP8X');
assert.ok(atlas[20]&0x10,'map stamps require an alpha channel');
const edge=atlas.readUIntLE(24,3)+1;
assert.equal(edge,atlas.readUIntLE(27,3)+1);
assert.equal(edge%3,0);
assert.ok(edge<=1536);
console.log(`Verified transparent valley map artwork, 3 × 3 cells at ${edge/3} px each.`);
