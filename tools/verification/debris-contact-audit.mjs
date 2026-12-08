// Read-only geometry/contact audit. Run with node --experimental-strip-types.
import * as THREE from 'three';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {Resources} from '../../src/scene/resources.ts';
import {createGorgeDebris} from '../../src/scene/gorge-debris.ts';
import {createRoadDebris} from '../../src/scene/road-debris.ts';
import {heightAt,slopeAt} from '../../src/world/surface.ts';
import {makeTrees,makeColliders} from '../../src/world/layout.ts';
import {canStand} from '../../src/domain/navigation.ts';

export function debrisContactReport(){
  const owner=new Resources(),colliders=makeColliders(makeTrees()),access={openLinks:['creek-bridge']};
  const collections=[['gorge',createGorgeDebris(owner)],['road',createRoadDebris(owner)]];
  const matrix=new THREE.Matrix4(),world=new THREE.Matrix4(),point=new THREE.Vector3();
  const center=new THREE.Vector3(),rotation=new THREE.Quaternion(),scale=new THREE.Vector3();
  // The final two interior probes are deliberately independent of the
  // production helper's uniform six-part face sampling.
  const weights=[[1,0,0],[0,1,0],[0,0,1],[.5,.5,0],[0,.5,.5],[.5,0,.5],[1/3,1/3,1/3],[.23,.31,.46],[.61,.19,.20]];
  const reports=collections.map(([name,object])=>{
    object.updateMatrixWorld(true);
    const meshes=[];object.traverse(child=>{if(child.isInstancedMesh)meshes.push(child);});
    let stones=0,samples=0,walkableSamples=0,maximum=null;
    for(const [batch,mesh] of meshes.entries()){
      const positions=mesh.geometry.getAttribute('position'),indices=mesh.geometry.index;
      const count=indices?.count??positions.count;stones+=mesh.count;
      for(let instance=0;instance<mesh.count;instance++){
        mesh.getMatrixAt(instance,matrix);world.multiplyMatrices(mesh.matrixWorld,matrix);world.decompose(center,rotation,scale);
        for(let t=0;t<count;t+=3){
          const ids=[0,1,2].map(i=>indices?indices.getX(t+i):t+i);
          const triangle=ids.map(id=>new THREE.Vector3().fromBufferAttribute(positions,id).applyMatrix4(world));
          for(const w of weights){
            point.set(0,0,0);
            for(let k=0;k<3;k++)point.addScaledVector(triangle[k],w[k]);
            samples++;
            if(!canStand({x:point.x,z:point.z},colliders,undefined,access))continue;
            walkableSamples++;
            const ground=heightAt(point.x,point.z),protrusion=point.y-ground;
            if(!maximum||protrusion>maximum.protrusion)maximum={protrusion,
              surfacePoint:{x:point.x,y:point.y,z:point.z},groundHeight:ground,groundSlope:slopeAt(point.x,point.z),
              batch,instance,center:{x:center.x,z:center.z},scaleX:scale.x};
          }
        }
      }
    }
    return {name,stones,samples,walkableSamples,maximum};
  });
  const probes=[{x:34.275062561035156,z:15.09058952331543},{x:48.81723403930664,z:20.16095542907715},{x:37.71398005166264,z:11.472281616992117}]
    .map(p=>{
      const ray=new THREE.Raycaster(new THREE.Vector3(p.x,100,p.z),new THREE.Vector3(0,-1,0));
      const hits=collections.flatMap(([,object])=>ray.intersectObject(object,true)).sort((a,b)=>a.distance-b.distance);
      return {...p,canStand:canStand(p,colliders,undefined,access),topProtrusion:hits.length?hits[0].point.y-heightAt(p.x,p.z):null};
    });
  owner.dispose();
  const limits={gorge:.09,road:.085},failures=[];
  for(const record of reports){
    if(!record.maximum||!record.walkableSamples)failures.push(`${record.name}: no walkable face samples were checked`);
    else if(record.maximum.protrusion>limits[record.name])failures.push(`${record.name}: protrusion ${record.maximum.protrusion} exceeds ${limits[record.name]}`);
  }
  for(const probe of probes)if(probe.canStand&&probe.topProtrusion!==null&&probe.topProtrusion>.09)failures.push(`previous failure point ${probe.x},${probe.z}: ${probe.topProtrusion}`);
  return {method:'Each transformed triangle: all vertices, edge midpoints, centroid and two asymmetric interior points. Ground uses final heightAt; eligibility uses canStand with existing colliders and the open bridge. This is a sampled surface audit, not a formal continuous collision proof.',collections:reports,previousFailureProbes:probes,
    validation:{limits,passed:failures.length===0,failures}};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  const report=debrisContactReport(),json=JSON.stringify(report,null,2)+'\n',out=process.argv.indexOf('--out');
  if(out>=0)writeFileSync(process.argv[out+1],json);else process.stdout.write(json);
  if(!report.validation.passed)process.exitCode=1;
}
